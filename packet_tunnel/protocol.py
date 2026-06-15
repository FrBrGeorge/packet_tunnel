"""
Tunnel protocol implementations.
Defines base Protocol, Devnull, Log, and Echo protocols, and exposes 14 stream pairs of the tunnel.
"""

import asyncio
import logging
from packet_tunnel.packet import Packet, VERSION_MESSAGE

logger = logging.getLogger("packet_tunnel.protocol")

class TunnelStream:
    """
    Represents one of the 14 stream pairs inside the tunnel corresponding to a single Packet Version.
    """
    def __init__(self, version: int, tunnel_write_callback):
        self.version = version
        self.queue: asyncio.Queue[Packet] = asyncio.Queue()
        self._tunnel_write_callback = tunnel_write_callback

    async def read(self) -> Packet:
        """Read the next packet arriving on this stream version."""
        return await self.queue.get()

    async def write(self, payload: bytes, dscp: int = 0):
        """Write payload with DSCP over this stream version."""
        packet = Packet(self.version, dscp, payload)
        await self._tunnel_write_callback(packet)


class Protocol:
    """
    Base gateway protocol class.
    Must tend all 14 stream pairs, dropping unsupported or unhandled inputs.
    """
    def __init__(self):
        self._tasks: list[asyncio.Task] = []
        self.streams: dict[int, TunnelStream] = {}

    async def start(self, streams: dict[int, TunnelStream]):
        """
        Start tending all 14 stream pairs.
        """
        self.streams = streams
        for version, stream in self.streams.items():
            task = asyncio.create_task(self.tend_stream(stream))
            self._tasks.append(task)

    async def tend_stream(self, stream: TunnelStream):
        """
        Tend a stream. Read packets continuously and handle them.
        """
        try:
            while True:
                packet = await stream.read()
                await self.handle_packet(packet, stream)
        except asyncio.CancelledError:
            pass
        except Exception as e:
            logger.error(f"Error tending stream version {stream.version}: {e}")

    async def handle_packet(self, packet: Packet, stream: TunnelStream):
        """Override in subclasses to build custom behaviors."""
        # Base protocol drops everything by default
        pass

    async def stop(self):
        """Stop all background tending tasks."""
        for task in self._tasks:
            task.cancel()
        await asyncio.gather(*self._tasks, return_exceptions=True)
        self._tasks.clear()


class Devnull(Protocol):
    """
    Devnull protocol drops data from all streams.
    """
    async def handle_packet(self, packet: Packet, stream: TunnelStream):
        # Simply drop/discard the packet
        pass


class Log(Devnull):
    """
    Log protocol logs all packets metadata on DEBUG level
    and Message packets content on INFO level.
    """
    def __init__(self, log_id: str | None = None):
        super().__init__()
        self.log_id = log_id or "LogProtocol"

    async def handle_packet(self, packet: Packet, stream: TunnelStream):
        # Log metadata on DEBUG
        prefix = f"[{self.log_id}] " if self.log_id else ""
        logger.debug(
            f"{prefix}Packet Metadata: Version={packet.version}, "
            f"DSCP={packet.dscp}, PayloadLength={len(packet.payload)} bytes"
        )

        # Log Message packet content on INFO
        if packet.version == VERSION_MESSAGE:
            try:
                msg_content = packet.payload.decode("utf-8")
                logger.info(f"{prefix}Message content: {msg_content}")
            except Exception as e:
                logger.info(f"{prefix}Message raw/corrupt content: {packet.payload!r} (error: {e})")

        # Let parent handle packet (Devnull: drops it)
        await super().handle_packet(packet, stream)


class Echo(Log):
    """
    Echo protocol.
    If filter is 0, server sends all incoming packages back (except 0 and 15).
    Otherwise, only packets where Version == filter are sent back.
    Includes a server-generated ID used in logs.
    """
    def __init__(self, filter_version: int = 0, server_id: str = "EchoServer"):
        # Log class inherits from Devnull, we propagate logging ID
        super().__init__(log_id=server_id)
        self.filter_version = filter_version
        self.server_id = server_id

    async def handle_packet(self, packet: Packet, stream: TunnelStream):
        # Log packet using Log protocol first (on DEBUG/INFO levels)
        await super().handle_packet(packet, stream)

        # Echo logic
        # 0 & 15 packets are intercepted outside generic stream handling, but let's confirm
        if packet.version in (0, 15):
            return

        should_echo = False
        if self.filter_version == 0:
            should_echo = True
        elif packet.version == self.filter_version:
            should_echo = True

        if should_echo:
            logger.debug(f"[{self.server_id}] Echoing back packet Version={packet.version}")
            # Send back on the same stream pair!
            await stream.write(packet.payload, dscp=packet.dscp)
