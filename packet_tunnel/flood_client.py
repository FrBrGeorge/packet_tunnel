"""
Example flood client implementation.
Sends a rapid sequence of random packets over the tunnel and logs any returned traffic.
"""

import ssl
import asyncio
import random
import logging
import argparse
from packet_tunnel.packet import (
    Packet,
    VERSION_MESSAGE,
    VERSION_IPV4,
    VERSION_IPV6,
)
from packet_tunnel.gateway import connect_tunnel_client

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")
logger = logging.getLogger("packet_tunnel.flood_client")

async def receive_and_log_traffic(tunnel):
    """
    Log all traffic incoming on the tunnel's 14 stream pairs.
    """
    async def tend_stream(stream):
        try:
            while True:
                packet = await stream.read()
                payload_str = ""
                if packet.version == VERSION_MESSAGE:
                    try:
                        payload_str = f" | '{packet.payload.decode('utf-8')}'"
                    except:
                        pass
                logger.info(
                    f"[Incoming Stream] Received Packet: Version={packet.version}, "
                    f"DSCP={packet.dscp}, Size={len(packet.payload)} bytes{payload_str}"
                )
        except asyncio.CancelledError:
            pass

    tasks = []
    for version, stream in tunnel.streams.items():
        task = asyncio.create_task(tend_stream(stream))
        tasks.append(task)

    try:
        await asyncio.gather(*tasks)
    except asyncio.CancelledError:
        pass
    finally:
        for t in tasks:
            t.cancel()


async def run_flood_client(
    host: str,
    port: int,
    ssl_context: ssl.SSLContext | None,
    count: int = 50,
    delay: float = 0.05,
    padding_mode: int = 1,
    sync_timeout: float = 0.2,
    protocol: str = "Echo",
    filter_version: int = 0,
):
    """
    Create connection, spawn receiver logger, flood tunnel with random version/dscp/payload packets.
    """
    logger.info(f"Connecting flood client to {host}:{port} with protocol={protocol} ...")
    tunnel = await connect_tunnel_client(
        host=host,
        port=port,
        ssl_context=ssl_context,
        padding_mode=padding_mode,
        sync_timeout=sync_timeout,
        protocol=protocol,
        protocol_options={"filter": filter_version, "ID": "FloodClient"},
    )

    # Spawn receiver to log responses
    logger.info("Spawning incoming tunnel traffic logging receiver...")
    recv_task = asyncio.create_task(receive_and_log_traffic(tunnel))

    logger.info(f"Starting flood transmission of {count} packets...")
    try:
        for i in range(1, count + 1):
            # Select random version (1 to 14)
            # Mix standard (Message=1, IPv4=4, IPv6=6) with custom/experimental types
            version = random.choice([1, 2, 4, 6, 8, 12])
            
            # Select random DSCP (0 to 63)
            # Include some high priority ones (>=32) and some low priority
            dscp = random.choice([0, 8, 16, 32, 40, 46, 56])

            if version == VERSION_MESSAGE:
                payload = f"Flood message number {i}".encode("utf-8")
            elif version == VERSION_IPV4:
                # Mock standard 20-byte IPv4 packet header + small random payload
                # First byte: Version=4, IHL=5 (0x45)
                # Next bytes: TOS, Total Length etc.
                mock_ip = bytearray(24)
                mock_ip[0] = 0x45
                mock_ip[1] = dscp << 2 # TOS
                mock_ip[2:4] = (24).to_bytes(2, "big") # Total Length
                mock_ip[20:] = b"RAW4"
                payload = bytes(mock_ip)
            elif version == VERSION_IPV6:
                # Mock standard 40-byte IPv6 packet header
                mock_ip = bytearray(44)
                mock_ip[0] = 0x60 # Version=6
                # Traffic Class top bits...
                mock_ip[0] = 0x60 | ((dscp >> 2) & 0x0F)
                mock_ip[1] = ((dscp & 0x03) << 6)
                mock_ip[4:6] = (4).to_bytes(2, "big") # Payload length = 4
                mock_ip[40:] = b"RAW6"
                payload = bytes(mock_ip)
            else:
                # Custom packets
                payload = f"Custom payload {i} / Version {version}".encode("utf-8")

            # Write packet over appropriate stream version
            stream = tunnel.streams[version]
            logger.info(f"[Outgoing Send] Pumping Packet: Version={version}, DSCP={dscp}, size={len(payload)}")
            await stream.write(payload, dscp=dscp)

            if delay > 0:
                await asyncio.sleep(delay)

        # Give it a moment to receive remaining echoes
        await asyncio.sleep(1.0)

    finally:
         logger.info("Flood client complete. Shutting down tunnel connection (Condition 1).")
         await tunnel.close()
         recv_task.cancel()
         await recv_task


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Packet Tunnel Flood Client Client.")
    parser.add_argument("--host", default="127.0.0.1", help="Server host")
    parser.add_argument("--port", type=int, default=8443, help="Server port")
    parser.add_argument("--count", type=int, default=30, help="Number of packets to send")
    parser.add_argument("--delay", type=float, default=0.08, help="Delay between packets in seconds")
    parser.add_argument("--padding", type=int, default=1, choices=[0, 1, 2], help="Padding mode")
    parser.add_argument("--timeout", type=float, default=0.2, help="Stacking sync timeout")
    parser.add_argument("--protocol", default="Echo", help="Server protocol")
    parser.add_argument("--filter", type=int, default=0, help="Echo protocol filter")

    args = parser.parse_args()

    # Create unverified SSL context for local connection example
    ssl_context = ssl.create_default_context()
    ssl_context.check_hostname = False
    ssl_context.verify_mode = ssl.CERT_NONE

    asyncio.run(
        run_flood_client(
            host=args.host,
            port=args.port,
            ssl_context=ssl_context,
            count=args.count,
            delay=args.delay,
            padding_mode=args.padding,
            sync_timeout=args.timeout,
            protocol=args.protocol,
            filter_version=args.filter,
        )
    )
