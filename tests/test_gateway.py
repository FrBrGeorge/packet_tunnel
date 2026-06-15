"""
Unit and Integration Tests for Packet Tunneling Gateway.
Fully implements testing using standard unittest and asyncio.
"""

import asyncio
import unittest
import json
from packet_tunnel.packet import (
    Packet,
    encode_packet,
    decode_packet,
    parse_packet_length,
    VERSION_MESSAGE,
    VERSION_IPV4,
    VERSION_IPV6,
    VERSION_PADDING,
)
from packet_tunnel.bunch import BunchAccumulator
from packet_tunnel.gateway import (
    GatewayTunnel,
    start_tunnel_server,
    connect_tunnel_client,
)

class TestPacketCoding(unittest.TestCase):
    def test_custom_packet_coding(self):
        # Create custom message packet
        payload = b"Tunneling Test Message"
        pkt = Packet(version=VERSION_MESSAGE, dscp=40, payload=payload)
        
        encoded = encode_packet(pkt)
        
        # Header should be 3 bytes, plus 22 bytes payload = 25 bytes
        self.assertEqual(len(encoded), 25)
        
        # Decode and verify
        decoded, consumed = decode_packet(encoded)
        self.assertEqual(consumed, 25)
        self.assertIsNotNone(decoded)
        self.assertEqual(decoded.version, VERSION_MESSAGE)
        self.assertEqual(decoded.dscp, 40)
        self.assertEqual(decoded.payload, payload)

    def test_raw_ip_packet_coding(self):
        # Mock simple 20-byte IPv4 packet
        raw_ipv4_header = bytearray(20)
        raw_ipv4_header[0] = 0x45 # Version = 4
        raw_ipv4_header[1] = 46 << 2 # DSCP = 46 (TOS)
        raw_ipv4_header[2:4] = (20).to_bytes(2, "big") # Total Length
        
        pkt = Packet(version=VERSION_IPV4, dscp=46, payload=bytes(raw_ipv4_header))
        encoded = encode_packet(pkt)
        self.assertEqual(len(encoded), 20)
        
        decoded, consumed = decode_packet(encoded)
        self.assertEqual(consumed, 20)
        self.assertIsNotNone(decoded)
        self.assertEqual(decoded.version, VERSION_IPV4)
        self.assertEqual(decoded.dscp, 46)


class TestBunchingConditions(unittest.IsolatedAsyncioTestCase):
    async def test_condition_high_priority_dscp_flush(self):
        """Condition 2: High priority DSCP requires immediate sending."""
        flushed_data = []
        async def mock_flush(data: bytes):
            flushed_data.append(data)

        # 1. Low priority packets (e.g. DSCP 10) shouldn't flush immediately with sync timeout (stacking on)
        accumulator = BunchAccumulator(
            flush_callback=mock_flush,
            max_bunch_size=1000,
            padding_mode=0,
            sync_timeout=10.0,
        )
        
        low_pkt = Packet(version=2, dscp=10, payload=b"low")
        await accumulator.add_packet(low_pkt)
        self.assertEqual(len(flushed_data), 0) # No flush yet because timeout is big and DSCP is low

        # 2. High priority packet (e.g. DSCP 40 or is_high_priority) should flush immediately
        high_pkt = Packet(version=VERSION_MESSAGE, dscp=40, payload=b"high") # version 1 always high priority
        await accumulator.add_packet(high_pkt)
        self.assertEqual(len(flushed_data), 1) # Flushed immediately!
        
        await accumulator.close()

    async def test_condition_no_space_flush(self):
        """Condition 3: No space in the bunch to accumulate next package."""
        flushed_data = []
        async def mock_flush(data: bytes):
            flushed_data.append(data)

        # Small segment size of 30 bytes
        accumulator = BunchAccumulator(
            flush_callback=mock_flush,
            max_bunch_size=30,
            padding_mode=0,
            sync_timeout=10.0,
        )

        # Each of these custom packets has a 3-byte header and 10 bytes payload = 13 bytes total
        pkt1 = Packet(version=2, dscp=10, payload=b"1234567890")
        pkt2 = Packet(version=2, dscp=10, payload=b"1234567890")
        
        await accumulator.add_packet(pkt1) # Size: 13
        await accumulator.add_packet(pkt2) # Size: 26 (fits in 30)
        self.assertEqual(len(flushed_data), 0)
        
        # This third packet makes size 39, which exceeds 30
        pkt3 = Packet(version=2, dscp=10, payload=b"1234567890")
        await accumulator.add_packet(pkt3)
        
        # It should trigger flushing the first two packets first!
        self.assertEqual(len(flushed_data), 1)
        self.assertEqual(len(flushed_data[0]), 26) # contains pkt1 and pkt2
        
        await accumulator.close()

    async def test_condition_sync_timeout_flush(self):
        """Condition 4: Sync timeout expired without new packets."""
        flushed_data = []
        async def mock_flush(data: bytes):
            flushed_data.append(data)

        accumulator = BunchAccumulator(
            flush_callback=mock_flush,
            max_bunch_size=1000,
            padding_mode=0,
            sync_timeout=0.1, # Short timeout
        )

        pkt = Packet(version=2, dscp=10, payload=b"low")
        await accumulator.add_packet(pkt)
        self.assertEqual(len(flushed_data), 0)
        
        # Wait for timeout to expire
        await asyncio.sleep(0.15)
        self.assertEqual(len(flushed_data), 1)
        
        await accumulator.close()

    async def test_condition_stacking_turned_off(self):
        """Condition 5: Sync timeout is 0 (immediate send/stacking off)."""
        flushed_data = []
        async def mock_flush(data: bytes):
            flushed_data.append(data)

        accumulator = BunchAccumulator(
            flush_callback=mock_flush,
            max_bunch_size=1000,
            padding_mode=0,
            sync_timeout=0.0, # Off
        )

        pkt = Packet(version=2, dscp=10, payload=b"low")
        await accumulator.add_packet(pkt)
        self.assertEqual(len(flushed_data), 1) # Flushed immediately
        
        await accumulator.close()


class TestPaddingModes(unittest.IsolatedAsyncioTestCase):
    async def test_padding_mode_closely_fit(self):
        """Verifies Mode 2: closely fit padding fills the segment exactly."""
        flushed_data = []
        async def mock_flush(data: bytes):
            flushed_data.append(data)

        accumulator = BunchAccumulator(
            flush_callback=mock_flush,
            max_bunch_size=40,
            padding_mode=2, # Closely fit
            sync_timeout=0.0, # Immediate
        )

        # 3-byte header + 7-byte payload = 10 bytes size
        pkt = Packet(version=2, dscp=10, payload=b"1234567")
        await accumulator.add_packet(pkt)
        
        # Flushed data should be exactly 40 bytes!
        self.assertEqual(len(flushed_data), 1)
        self.assertEqual(len(flushed_data[0]), 40)
        
        # Verify the second packet in the flushed bunch is a padding packet (Version 15, size=30)
        first_pkt, consumed = decode_packet(flushed_data[0])
        self.assertEqual(consumed, 10)
        
        padding_data = flushed_data[0][consumed:]
        pad_pkt, pad_consumed = decode_packet(padding_data)
        self.assertIsNotNone(pad_pkt)
        self.assertEqual(pad_pkt.version, VERSION_PADDING)
        self.assertEqual(len(pad_pkt.payload), 27) # 30 - 3 = 27
        self.assertEqual(pad_consumed, 30)

        await accumulator.close()


class TestGatewayClientServer(unittest.IsolatedAsyncioTestCase):
    async def test_multiclient_client_server_echo(self):
        """
        Integration test: Launch an active server, connect multiple clients running in parallel,
        exchange Echo requests and verify responses.
        We run on raw TCP (ssl_context=None) for local integration convenience.
        """
        # 1. Start Server
        server = await start_tunnel_server(
            host="127.0.0.1",
            port=0, # Random free port
            ssl_context=None,
            default_padding_mode=0,
            default_sync_timeout=0.1,
        )
        
        host, port = server.sockets[0].getsockname()
        
        # Define a helper client flow
        async def run_client_echo_test(client_id: int):
            # Connect Client
            client_tunnel = await connect_tunnel_client(
                host=host,
                port=port,
                ssl_context=None,
                padding_mode=2, # Client desires closely fit
                sync_timeout=0.1,
                protocol="Echo",
                protocol_options={"filter": 0, "ID": f"Client-Test-{client_id}"}
            )
            
            # Send an Echo payload through Stream Version 3
            payload = f"Hello from client {client_id}".encode("utf-8")
            stream = client_tunnel.streams[3]
            await stream.write(payload, dscp=40)
            
            # Read response
            response_pkt = await asyncio.wait_for(stream.read(), timeout=1.0)
            self.assertEqual(response_pkt.version, 3)
            self.assertEqual(response_pkt.payload, payload)
            
            # Close Client
            await client_tunnel.close()

        # 2. Spawn multiple clients concurrently
        await asyncio.gather(
            run_client_echo_test(1),
            run_client_echo_test(2),
            run_client_echo_test(3),
        )

        # 3. Shutdown Server
        server.close()
        await server.wait_closed()


if __name__ == "__main__":
    unittest.main()
