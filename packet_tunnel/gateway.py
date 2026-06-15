"""
Gateway connection, handshake, and client-server socket APIs over SSL TCP.
"""

import ssl
import asyncio
import json
import uuid
import logging
from typing import Any
from collections.abc import Callable, Awaitable
from packet_tunnel.packet import (
    Packet,
    decode_packet,
    encode_packet,
    VERSION_CONTROL,
    VERSION_PADDING,
    DEFAULT_CONTROL_DSCP,
)
from packet_tunnel.bunch import BunchAccumulator
from packet_tunnel.protocol import TunnelStream, Protocol, Devnull, Log, Echo

logger = logging.getLogger("packet_tunnel.gateway")

class GatewayTunnel:
    """
    Manages a single tunnel connection session (either Client or Server end).
    """
    def __init__(
        self,
        reader: asyncio.StreamReader,
        writer: asyncio.StreamWriter,
        max_bunch_size: int = 1460,
    ):
        self.reader = reader
        self.writer = writer
        self.max_bunch_size = max_bunch_size

        # Create 14 separate stream pairs for packet versions 1 to 14
        self.streams: dict[int, TunnelStream] = {}
        for version in range(1, 15):
            self.streams[version] = TunnelStream(version, self.write_packet)

        # Buffer for incoming raw bytes
        self._recv_buf = bytearray()
        self.accumulator: BunchAccumulator | None = None
        self._read_task: asyncio.Task | None = None
        self.protocol_runner: Protocol | None = None
        self._closed = False

    async def initialize(self, padding_mode: int, sync_timeout: float):
        """Initialize the BunchAccumulator with selected options."""
        self.accumulator = BunchAccumulator(
            flush_callback=self._send_raw_bunch,
            max_bunch_size=self.max_bunch_size,
            padding_mode=padding_mode,
            sync_timeout=sync_timeout,
        )

    async def _send_raw_bunch(self, data: bytes):
        """Send a compiled bunch directly over the SSL socket."""
        try:
            self.writer.write(data)
            await self.writer.drain()
        except Exception as e:
            logger.debug(f"Socket send failed: {e}")
            await self.close()
            raise e

    async def write_packet(self, packet: Packet):
        """Queue a packet to be bunch-buffered and sent."""
        if self._closed or not self.accumulator:
            return
        await self.accumulator.add_packet(packet)

    def start_reading(self):
        """Spawn the asynchronous background receive and dispatch loop."""
        self._read_task = asyncio.create_task(self._read_loop())

    async def _read_loop(self):
        try:
            while not self._closed:
                # Read chunks of data
                chunk = await self.reader.read(4096)
                if not chunk:
                    # Connection closed by peer
                    logger.debug("Socket reader EOF reached. Tunnel closing.")
                    break

                self._recv_buf.extend(chunk)

                # Decode as many packets as possible from current receive buffer
                while len(self._recv_buf) > 0:
                    packet, consumed = decode_packet(bytes(self._recv_buf))
                    if consumed == 0:
                        # Need more data for a complete packet
                        break

                    # Slice out parsed packet bytes
                    del self._recv_buf[:consumed]

                    if packet is None:
                        # Corrupted or unparseable packet consumed, skip
                        continue

                    # Hand over packet to appropriate streams or drop
                    await self._dispatch_packet(packet)

        except asyncio.CancelledError:
            pass
        except Exception as e:
            logger.error(f"Error in tunnel read loop: {e}")
        finally:
            await self.close()

    async def _dispatch_packet(self, packet: Packet):
        if packet.version == VERSION_PADDING:
            # Version 15 is Padding and always drops
            return

        if packet.version == VERSION_CONTROL:
            # Route/control actions can be taken, but for running tunnel, control packet
            # handling remains inside initial handshake. We can log custom messages as debug.
            logger.debug(f"Received mid-session Control packet: DSCP={packet.dscp}, Payload={packet.payload!r}")
            return

        # Route generic versions (1-14) to corresponding stream queue
        if 1 <= packet.version <= 14:
            stream = self.streams.get(packet.version)
            if stream:
                await stream.queue.put(packet)

    async def close(self):
        if self._closed:
            return
        self._closed = True

        logger.debug("Shutting down tunnel session.")

        if self.protocol_runner:
            await self.protocol_runner.stop()

        if self.accumulator:
            await self.accumulator.close()

        if self._read_task:
            self._read_task.cancel()
            self._read_task = None

        try:
            self.writer.close()
            await self.writer.wait_closed()
        except Exception:
            pass


def instantiate_protocol(name: str, options: dict[str, Any]) -> Protocol:
    """Instantiate a protocol by its selection name."""
    name_lower = name.lower()
    if name_lower == "devnull":
        return Devnull()
    elif name_lower == "log":
        return Log(log_id=options.get("ID"))
    elif name_lower == "echo":
        filter_val = options.get("filter", 0)
        srv_id = options.get("ID") or f"Echo-{uuid.uuid4().hex[:6]}"
        return Echo(filter_version=filter_val, server_id=srv_id)
    else:
        # Default fallback to Devnull if protocol is unsupported
        logger.warning(f"Unsupported protocol selection: '{name}'. Falling back to Devnull.")
        return Devnull()


# Server Implementation API
async def handle_server_connection(
    reader: asyncio.StreamReader,
    writer: asyncio.StreamWriter,
    default_padding_mode: int,
    default_sync_timeout: float,
    on_tunnel_ready: Callable[[GatewayTunnel], None] | None = None,
):
    """
    Callback handler for standard server accepted connections.
    Carries out the handshake (receiving Client's requested configuration,
    filling None values, and replying with Server-resolved settings).
    """
    tunnel = GatewayTunnel(reader, writer)
    try:
        # 1. Read first packet (MUST be Control request)
        # We read incrementally until we parse a packet
        raw_handshake = bytearray()
        handshake_packet = None
        while len(raw_handshake) < 16384:
            chunk = await reader.read(1024)
            if not chunk:
                break
            raw_handshake.extend(chunk)
            packet, consumed = decode_packet(bytes(raw_handshake))
            if consumed > 0:
                handshake_packet = packet
                break

        if handshake_packet is None or handshake_packet.version != VERSION_CONTROL:
            raise RuntimeError("Invalid handshake: First packet must be a Version 0 Control packet.")

        # Parse request options
        try:
            req_data = json.loads(handshake_packet.payload.decode("utf-8"))
        except Exception as e:
            raise RuntimeError(f"Failed to parse Control payload JSON: {e}")

        # 2. Resolve None values
        pad_mode = req_data.get("padding_mode")
        if pad_mode is None:
            pad_mode = default_padding_mode

        sync_to = req_data.get("sync_timeout")
        if sync_to is None:
            sync_to = default_sync_timeout

        protocol_name = req_data.get("protocol", "Devnull")

        # Set up protocol options
        protocol_options = {
            "filter": req_data.get("filter", 0),
            "ID": req_data.get("ID"),
        }
        if not protocol_options["ID"]:
            protocol_options["ID"] = f"Conn-{uuid.uuid4().hex[:6]}"

        # 3. Create reply Control packet
        reply_data = {
            "padding_mode": pad_mode,
            "sync_timeout": sync_to,
            "protocol": protocol_name,
            "filter": protocol_options["filter"],
            "ID": protocol_options["ID"],
        }
        reply_payload = json.dumps(reply_data).encode("utf-8")
        reply_packet = Packet(VERSION_CONTROL, DEFAULT_CONTROL_DSCP, reply_payload)

        # 4. Initialize Tunnel & Accumulator on resolved parameters
        await tunnel.initialize(padding_mode=pad_mode, sync_timeout=sync_to)

        # Send Reply immediately before starting read loops
        # Wrap it inside a temporary flush to avoid delays
        writer.write(encode_packet(reply_packet))
        await writer.drain()

        # 5. Instantiate requested protocol
        protocol_instance = instantiate_protocol(protocol_name, protocol_options)
        tunnel.protocol_runner = protocol_instance

        # Start tending and listening
        await protocol_instance.start(tunnel.streams)
        tunnel.start_reading()

        if on_tunnel_ready:
            on_tunnel_ready(tunnel)

        # Stand by keeping tasks alive
        while not tunnel._closed:
            await asyncio.sleep(1)

    except Exception as e:
        logger.error(f"Server connection setup failed: {e}")
        await tunnel.close()


async def start_tunnel_server(
    host: str,
    port: int,
    ssl_context: ssl.SSLContext | None,
    default_padding_mode: int = 0,
    default_sync_timeout: float = 0.5,
) -> asyncio.Server:
    """
    Start the SSL TCP server listening for client connections.
    """
    server_cb = lambda r, w: handle_server_connection(
        r, w, default_padding_mode, default_sync_timeout
    )
    server = await asyncio.start_server(server_cb, host, port, ssl=ssl_context)
    logger.info(f"Tunnel Server running on {host}:{port}")
    return server


# Client Implementation API
async def connect_tunnel_client(
    host: str,
    port: int,
    ssl_context: ssl.SSLContext | None,
    padding_mode: int | None = None,
    sync_timeout: float | None = None,
    protocol: str = "Devnull",
    protocol_options: dict[str, Any] | None = None,
) -> GatewayTunnel:
    """
    Connect to a gateway server over SSL, execute handshake Control protocol,
    and return an active GatewayTunnel ready for generic communication.
    """
    reader, writer = await asyncio.open_connection(host, port, ssl=ssl_context)
    tunnel = GatewayTunnel(reader, writer)

    options = protocol_options or {}

    # 1. Prepare and send Request Control packet
    req_data = {
        "padding_mode": padding_mode,
        "sync_timeout": sync_timeout,
        "protocol": protocol,
        "filter": options.get("filter", 0),
        "ID": options.get("ID"),
    }
    req_payload = json.dumps(req_data).encode("utf-8")
    req_packet = Packet(VERSION_CONTROL, DEFAULT_CONTROL_DSCP, req_payload)

    # Send Request directly to server
    writer.write(encode_packet(req_packet))
    await writer.drain()

    # 2. Read Server's Reply Control Packet
    raw_reply = bytearray()
    reply_packet = None
    while len(raw_reply) < 16384:
        chunk = await reader.read(1024)
        if not chunk:
            break
        raw_reply.extend(chunk)
        packet, consumed = decode_packet(bytes(raw_reply))
        if consumed > 0:
            reply_packet = packet
            # Retain anything left in buffer
            tunnel._recv_buf.extend(raw_reply[consumed:])
            break

    if reply_packet is None or reply_packet.version != VERSION_CONTROL:
        writer.close()
        await writer.wait_closed()
        raise RuntimeError("Handshake failed: Did not receive reply Control packet from server.")

    # Parse resolved configs
    reply_data = json.loads(reply_packet.payload.decode("utf-8"))
    final_padding_mode = reply_data["padding_mode"]
    final_sync_timeout = reply_data["sync_timeout"]

    # Initialize client-side accumulator based on Server resolved settings
    await tunnel.initialize(padding_mode=final_padding_mode, sync_timeout=final_sync_timeout)

    # Spawn read loop
    tunnel.start_reading()

    # Optionally, standard clients can spawn their own protocol runner to handle reply messages
    # We load Devnull by default on client to quietly trend receiving streams unless overridden
    client_protocol = Devnull()
    tunnel.protocol_runner = client_protocol
    await client_protocol.start(tunnel.streams)

    logger.info(f"Connected to Tunnel Server at {host}:{port} with "
                f"Padding Mode={final_padding_mode}, Sync Timeout={final_sync_timeout}s, Protocol={protocol}")

    return tunnel
