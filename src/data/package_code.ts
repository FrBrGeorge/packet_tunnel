export interface CodeFile {
  name: string;
  path: string;
  language: string;
  content: string;
  description: string;
}

export const pythonPackageFiles: CodeFile[] = [
  {
    name: "pyproject.toml",
    path: "pyproject.toml",
    language: "toml",
    description: "Standard package configuration using setuptools and declaring dependencies.",
    content: `[build-system]
requires = ["setuptools>=61.0.0", "wheel"]
build-backend = "setuptools.build_meta"

[project]
name = "packet-tunnel-gateway"
dynamic = ["version"]
description = "A high-performance Python asyncio packet tunneling protocol gateway over SSL TCP."
readme = "README.md"
requires-python = ">=3.12"
license = "MIT"
authors = [
    { name = "Fr. Br. George", email = "frbrgeorge@gmail.com" }
]
classifiers = [
    "Programming Language :: Python :: 3",
    "Programming Language :: Python :: 3.12",
    "License :: OSI Approved :: MIT License",
    "Operating System :: OS Independent",
    "Topic :: System :: Networking",
    "Framework :: AsyncIO"
]
dependencies = []

[tool.setuptools]
packages = ["packet_tunnel"]

[tool.setuptools.dynamic]
version = {attr = "packet_tunnel.__version__"}`
  },
  {
    name: "PROTOCOL.md",
    path: "PROTOCOL.md",
    language: "markdown",
    description: "Detailed binary layout of IPv4/IPv6 headers and custom handshakes.",
    content: `# Packet Tunneling Gateway Protocol Specification (v1.0)

This document details the lightweight, high-performance, self-delimiting wire framing protocol utilized by the Packet Tunneling Gateway. Under SSL TCP, this framing allows both structured custom payloads and raw, unframed IP layer packets to coexist securely with low overhead.

---

## 1. Physical Framing Structure
The stream consists of zero or more self-delimiting binary blocks called **Packets**. Packets are directly concatenated into **Bunches** (up to TCP segment size limit) and written directly over SSL TCP. 

The receiver identifies the packet boundaries by inspecting the first byte of each incoming block, extracting the **Version** (first nibble), and looking up the corresponding length calculator:

| Version Category | Packet Version | First Byte Layout | Packet Length Calculation |
| :--- | :--- | :--- | :--- |
| **Control** | \`0\` | \`0x00\` - \`0x0F\` | Derived from a 14-bit length header in byte 1 and 2. |
| **Message** | \`1\` | \`0x10\` - \`0x1F\` | Derived from a 14-bit length header in byte 1 and 2. |
| **Custom Versions** | \`2\`, \`3\`, \`7\`-\`14\` | Var | Derived from a 14-bit length header in byte 1 and 2. |
| **Raw IPv4** | \`4\` | \`0x40\` - \`0x4F\` | Extracted from the IPv4 header's 16-bit **Total Length** field (bytes 2 and 3). |
| **Raw IPv6** | \`6\` | \`0x60\` - \`0x6F\` | Extracted from the IPv6 header's 16-bit **Payload Length** field (bytes 4 and 5) plus standard 40-byte IPv6 header offset. |
| **Padding** | \`15\` | \`0xF0\` - \`0xFF\` | Derived from a 14-bit length header in byte 1 and 2. |

---

## 2. Packet Specifications

### A. Raw IPv4 Packets (Version 4)
Transmitted as-is without any extra headers or encapsulations.
- **Header Structure**: Standard IPv4 header.
- **Length**: Extracted from **Total Length** in octets 2-3 of the raw header:
  \`Length = (Byte[2] << 8) | Byte[3]\`
- **DSCP Extraction**: Obtained from the 6 high-order bits of the Type of Service (TOS) octet (Byte 1):
  \`DSCP = Byte[1] >> 2\`

### B. Raw IPv6 Packets (Version 6)
Transmitted as-is without extra encapsulation.
- **Header Structure**: Standard IPv6 header (40 bytes fixed).
- **Length**: Cumulative IPv6 payload length is fields 4-5. Total packet size:
  \`Length = ((Byte[4] << 8) | Byte[5]) + 40\`
- **DSCP Extraction**: Extracted from the Traffic Class (represented across bits 4-11):
  \`TrafficClass = ((Byte[0] & 0x0F) << 4) | (Byte[1] >> 4)\`
  \`DSCP = TrafficClass >> 2\`

### C. Structured Custom Packets (Versions 0, 1, 2, 3, 7-15)
Uses a compact 3-byte header to prefix custom data:

\`\`\`
 0                   1                   2                   3
 0 1 2 3 4 5 6 7 8 9 0 1 2 3 4 5 6 7 8 9 0 1 2 3 4 5 6 7 8 9 0 1
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
|Version|   DSCP (high 4)       |DSCP |     Payload Length (14-bit)     |
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
|    Payload Length (cntd)      |         Payload Data ...      |
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
\`\`\`

1. **Byte 0**:
   - \`Bits 4-7\`: Packet Version (0-15).
   - \`Bits 0-3\`: High-order 4 bits of the 6-bit DSCP priority value.
2. **Byte 1**:
   - \`Bits 6-7\`: Low-order 2 bits of the 6-bit DSCP priority value.
   - \`Bits 0-5\`: High-order 6 bits of the 14-bit unsigned Payload Length.
3. **Byte 2**:
   - \`Bits 0-7\`: Low-order 8 bits of the 14-bit unsigned Payload Length.
4. **Bytes 3+**: Raw payload payload data.

Standard Special Structured Packets:
- **Control (Version 0)**: Exchanged during Handshake and configuration setups. Payload is JSON.
- **Message (Version 1)**: Simple end-to-end user string text payload (UTF-8).
- **Padding (Version 15)**: Pure random bytes, used solely to obfuscate TCP segment size, automatically dropped immediately upon parsing.

---

## 3. The Bunching Mechanism
To obscure side-channel timing analysis and elevate performance, packets are queued into an memory "Bunch accumulator" up to the target segment size (defaults to **1460 bytes**, regular Ethernet MSS).

A compiled bunch is flushed or pushed over the TCP connection when any of these conditions are satisfied:

1. **Peer Closes**: Connection teardown flushes any residual queue immediately.
2. **Immediate Send DSCP**: Packet contains any high-priority DSCP flag (\`DSCP >= 32\`, including CS4/CS5/CS6/EF class, also Control and Message packets).
3. **Queue Full (Size Exhaustion)**: Sum of packet sizes exceeds MSS if adding the next packet. The current bunch is flushed first, and the new packet is placed in a fresh bunch.
4. **Sync Timer Expiry**: An active timer (ticks since the first packet entered the queue) expires.
5. **Stacking turned off**: Sync timeout configuration is explicitly \`0\` (packet stacking disabled; immediate delivery).

---

## 4. Padding Modes

When a bunch is pushed or flushed, if remaining space is greater than or equal to 3 bytes, Padding packets (Version 15) are calculated and appended to the bunch before writing to the network:

- **Mode 0 (No Padding)**: No padding packet added.
- **Mode 1 (Random Size Padding)**: A padding packet is generated with total size $P$ randomized between 3 bytes and the remaining space limit:
  \`3 <= P <= (MaxBunchSize - CurrentBunchSize)\`
- **Mode 2 (Closely Fit Padding)**: A padding packet is generated of exact size to fill the remaining space to hit the maximum bunch size marker exactly:
  \`P = MaxBunchSize - CurrentBunchSize\`

---

## 5. Session Handshake Sequence

1. **Connection**: Client establishes TCP SSL connection.
2. **Client Request**: Client transmits a **Request Control Packet (Version 0)** containing handshake parameters in UTF-8 JSON:
   \`\`\`json
   {
     "padding_mode": 2,
     "sync_timeout": 0.5,
     "protocol": "Echo",
     "filter": 0,
     "ID": "ClientA"
   }
   \`\`\`
   *Any field (except protocol Name) can be \`null\` to let the server decide.*
3. **Server Response**: Server verifies protocol selection, generates missing configurations, instantiates the Protocol and sends a **Reply Control Packet (Version 0)**:
   \`\`\`json
   {
     "padding_mode": 2,
     "sync_timeout": 0.5,
     "protocol": "Echo",
     "filter": 0,
     "ID": "EchoServer-ab89f1"
   }
   \`\`\`
   *No fields will be null in the reply.*
4. **Session Activation**: Both parties apply resolved settings to their BunchAccumulators and launch the background tasks to tend all 14 active packet version streams.`
  },
  {
    name: "README.md",
    path: "README.md",
    language: "markdown",
    description: "The core instruction guide detailing project layout and standard commands.",
    content: `# Packet Tunneling Gateway

Packet Tunneling Gateway is a high-performance Python \`asyncio\` networking library that compiles, buffers, and transmits raw IPv4/IPv6 and custom structured packets over robust SSL TCP tunnels. 

Adhering to strict side-channel mitigation principles, packets of varying priority levels (DSCP) are accumulated into cohesive "Bunches" designed to fit standard maximum segment sizes (MSS). Dynamic padding algorithms (such as closely fit padding) are supported to obfuscate packet length variations.

---

## Features

- **Secured over SSL TCP**: Standard secure socket layer asyncio client-server gateway.
- **Zero-Metadata Raw Support**: Raw IPv4 and IPv6 packets are processed directly from headers, keeping transmission overhead clean.
- **Micro-Buffering Stacking Engine**: Packets aggregate in memory, sending immediately when size/timers expire or high priority DSCP is flagged.
- **Dynamic Obfuscative Padding**: Modes include no padding, random sizing, and exact TCP fitting padding.
- **14 Segregated Channels**: Tunnel logic isolates traffic into 14 distinct stream pairs aligned with packet headers.
- **Cascaded Modularity**: Extensible OOP protocol hierarchy (\`Protocol\` -> \`Devnull\` -> \`Log\` -> \`Echo\`).

---

## Installation

Install using setup tools directly from the package directory:

\`\`\`bash
pip install .
\`\`\`

The test suite has zero external dependencies because it uses Python's standard library \`unittest\` module. No additional package installations are required to run the tests!

---

## Code Quickstart

### 1. Server Startup
Start an SSL tunnel server. Ready-made handlers execute handshakes and load selected protocols dynamically:

\`\`\`python
import asyncio
import ssl
from packet_tunnel import start_tunnel_server

async def main():
    # Build your SSL context
    ssl_context = ssl.create_default_context(ssl.Purpose.CLIENT_AUTH)
    ssl_context.load_cert_chain(certfile="server.crt", keyfile="server.key")
    
    # Start the server on port 8443
    server = await start_tunnel_server(
        host="0.0.0.0",
        port=8443,
        ssl_context=ssl_context,
        default_padding_mode=2, # Default closely fit padding
        default_sync_timeout=0.5 # Default 500ms aggregation timer
    )
    
    async with server:
        await server.serve_forever()

if __name__ == "__main__":
    asyncio.run(main())
\`\`\`

### 2. Client Connection
Establishing the secure tunnel initiates a Control metadata handshake, negotiating packet and sync requirements before returning an operational tunnel handler:

\`\`\`python
import asyncio
import ssl
from packet_tunnel import connect_tunnel_client

async def run_client():
    ssl_context = ssl.create_default_context(ssl.Purpose.SERVER_AUTH)
    # For self-signed certificates:
    ssl_context.check_hostname = False
    ssl_context.verify_mode = ssl.CERT_NONE
    
    # Establish tunnel requesting Echo protocol
    tunnel = await connect_tunnel_client(
        host="127.0.0.1",
        port=8443,
        ssl_context=ssl_context,
        padding_mode=2,       # Demand closely fit padding
        sync_timeout=0.1,     # Flush client queue every 100ms
        protocol="Echo",      # Connect to server Echo engine
        protocol_options={"filter": 0, "ID": "ClientA"}
    )
    
    # Write message payload through Stream pair 3
    # DSCP 40 (CS5) will trigger an immediate flush
    await tunnel.streams[3].write(b"Hello over stream 3!", dscp=40)
    
    # Read the echoed response
    response_packet = await tunnel.streams[3].read()
    print("Received echo:", response_packet.payload.decode('utf-8'))
    
    await tunnel.close()

asyncio.run(run_client())
\`\`\`

### 3. Example Flood Client
An example flood client script is included to test throughput and live logging:

\`\`\`bash
python -m packet_tunnel.flood_client --host 127.0.0.1 --port 8443 --count 50 --delay 0.05
\`\`\`

---

## API Summary

- \`start_tunnel_server(...)\`: Boots an asyncio SSL TCP Server.
- \`connect_tunnel_client(...)\`: Connects client and handles initial handshake.
- \`GatewayTunnel\`: Session object, exposes \`.streams\` (dictionary mapping \`1..14\` standard versions to a \`TunnelStream\` pair).
- \`TunnelStream\`:
  - \`.read() -> Coroutine[Packet]\`: Waits and returns next parsed packet of specified Version.
  - \`.write(payload, dscp) -> Coroutine[None]\`: Serializes data, adds to local bunch, and triggers flush checks.
- \`Protocol / Devnull / Log / Echo\`: Reusable message handlers that stack on top of each other.

---

## Unit Testing
Run tests using Python's integrated unittest module:

\`\`\`bash
python -m unittest discover -s tests
\`\`\`\n`
  },
  {
    name: "packet_tunnel/__init__.py",
    path: "packet_tunnel/__init__.py",
    language: "python",
    description: "Initializes the package namespace and exposes primary classes & helper functions.",
    content: `"""
Packet Tunneling Gateway.
A high-performance Python asyncio packet tunneling protocol package.
"""

__version__ = "0.0.1"

from packet_tunnel.packet import (
    Packet,
    decode_packet,
    encode_packet,
    VERSION_CONTROL,
    VERSION_MESSAGE,
    VERSION_IPV4,
    VERSION_IPV6,
    VERSION_PADDING,
)
from packet_tunnel.bunch import BunchAccumulator
from packet_tunnel.protocol import (
    TunnelStream,
    Protocol,
    Devnull,
    Log,
    Echo,
)
from packet_tunnel.gateway import (
    GatewayTunnel,
    start_tunnel_server,
    connect_tunnel_client,
)

__all__ = [
    "Packet",
    "decode_packet",
    "encode_packet",
    "VERSION_CONTROL",
    "VERSION_MESSAGE",
    "VERSION_IPV4",
    "VERSION_IPV6",
    "VERSION_PADDING",
    "BunchAccumulator",
    "TunnelStream",
    "Protocol",
    "Devnull",
    "Log",
    "Echo",
    "GatewayTunnel",
    "start_tunnel_server",
    "connect_tunnel_client",
]`
  },
  {
    name: "packet_tunnel/packet.py",
    path: "packet_tunnel/packet.py",
    language: "python",
    description: "Implements lower-level binary framing codecs for IP headers and custom packing protocols.",
    content: `"""
Binary Packet Definitions and Coding/Decoding.
Handles raw IPv4, raw IPv6, and structured packets (Control, Message, Padding, Custom).
"""

import random
import json

# Constants
VERSION_CONTROL = 0
VERSION_MESSAGE = 1
VERSION_IPV4 = 4
VERSION_IPV6 = 6
VERSION_PADDING = 15

# High priority DSCP threshold (e.g. CS4/CS5/CS6/EF class, >= 32 or custom)
# We specify that Control & Message always have high priority DSCP (e.g., 40 = CS5 / 46 = EF)
HIGH_PRIORITY_DSCP_THRESHOLD = 32
DEFAULT_CONTROL_DSCP = 46  # EF (Expedited Forwarding)
DEFAULT_MESSAGE_DSCP = 40  # CS5

class Packet:
    def __init__(self, version: int, dscp: int, payload: bytes):
        self.version = version
        self.dscp = dscp & 0x3F  # 6-bit DSCP
        self.payload = payload

    def is_high_priority(self) -> bool:
        """Control, Message, or any high DSCP packet requires immediate sending."""
        if self.version in (VERSION_CONTROL, VERSION_MESSAGE):
            return True
        return self.dscp >= HIGH_PRIORITY_DSCP_THRESHOLD

    def __repr__(self) -> str:
        return f"Packet(Version={self.version}, DSCP={self.dscp}, PayloadSize={len(self.payload)})"


def parse_packet_length(data: bytes) -> int | None:
    """
    Determine the total size in bytes of the packet at the start of raw data,
    without fully parsing or consuming it. Returns None if data is too short.
    """
    if len(data) == 0:
        return None

    version = data[0] >> 4

    if version == VERSION_IPV4:
        if len(data) < 4:
            return None
        # IPv4 total length is at bytes 2 and 3
        total_len = int.from_bytes(data[2:4], "big")
        return total_len if total_len >= 20 else 20
    elif version == VERSION_IPV6:
        if len(data) < 40:
            return None
        # IPv6 payload length is at bytes 4 and 5; total length is payload + 40
        payload_len = int.from_bytes(data[4:6], "big")
        return payload_len + 40
    else:
        # Non-IP packets (such as Control=0, Message=1, Padding=15, Custom)
        # Using a 3-byte header:
        # Byte 0: (version << 4) | (dscp >> 2) (using top 4 bits of DSCP)
        # Byte 1: ((dscp & 0x03) << 6) | (payload_length >> 8) (using bottom 2 bits of DSCP, top 6 of length)
        # Byte 2: payload_length & 0xFF (bottom 8 bits of length)
        if len(data) < 3:
            return None
        
        payload_len = ((data[1] & 0x3F) << 8) | data[2]
        return payload_len + 3


def decode_packet(data: bytes) -> tuple[Packet | None, int]:
    """
    Parse a single packet from the start of the data.
    Returns:
        (Packet object or None if invalid/incomplete, bytes_consumed)
    """
    expected_len = parse_packet_length(data)
    if expected_len is None or len(data) < expected_len:
        return None, 0

    packet_data = data[:expected_len]
    version = packet_data[0] >> 4

    try:
        if version == VERSION_IPV4:
            # IPv4 parsing
            # DSCP is the high 6 bits of Type of Service (Byte 1)
            dscp = packet_data[1] >> 2
            payload = packet_data
            return Packet(version, dscp, payload), expected_len

        elif version == VERSION_IPV6:
            # IPv6 parsing
            # Traffic class comprises high 4 bits of offset 0 and high 4 bits of offset 1.
            # Traffic Class is: ((data[0] & 0x0F) << 4) | (data[1] >> 4)
            # DSCP is first 6 bits of Traffic Class
            traffic_class = ((packet_data[0] & 0x0F) << 4) | (packet_data[1] >> 4)
            dscp = traffic_class >> 2
            payload = packet_data
            return Packet(version, dscp, payload), expected_len

        else:
            # Non-IP structure
            # Header Byte 0: (version << 4) | (dscp >> 2)
            # Header Byte 1: ((dscp & 0x03) << 6) | (payload_len >> 8)
            # Header Byte 2: (payload_len & 0xFF)
            dscp_high = (packet_data[0] & 0x0F) << 2
            dscp_low = packet_data[1] >> 6
            dscp = dscp_high | dscp_low

            payload_len = ((packet_data[1] & 0x3F) << 8) | packet_data[2]
            payload = packet_data[3:3+payload_len]
            return Packet(version, dscp, payload), expected_len

    except Exception:
        # If parsing fails due to malformed header values
        return None, expected_len  # consume corrupted data to prevent blocking


def encode_packet(packet: Packet) -> bytes:
    """
    Serialize a Packet object into bytes.
    """
    if packet.version in (VERSION_IPV4, VERSION_IPV6):
        # Raw IPv4/IPv6 are transmitted as-is, DSCP represents values in their own headers.
        # We can optionally patch the headers to match packet.dscp if desired, but 
        # usually they are already standard. Let's make sure we patch DSCP in the packet
        # to ensure the serialized bytes reflect the DSCP field accurately!
        data = bytearray(packet.payload)
        if packet.version == VERSION_IPV4 and len(data) >= 20:
            # TOS is index 1. Write DSCP in top 6 bits of TOS.
            data[1] = (data[1] & 0x03) | (packet.dscp << 2)
        elif packet.version == VERSION_IPV6 and len(data) >= 40:
            # Traffic class is at bytes 0 and 1. DSCP is top 6 of traffic class.
            # Get existing flow label and lower parts of TC.
            tc = packet.dscp << 2
            data[0] = (data[0] & 0xF0) | (tc >> 4)
            data[1] = (data[1] & 0x0F) | ((tc & 0x0F) << 4)
        return bytes(data)
    else:
        # Non-IP structured framing
        # Limit payload length to 14-bit (16383 bytes)
        payload_len = len(packet.payload) & 0x3FFF
        header = bytearray(3)
        header[0] = (packet.version << 4) | ((packet.dscp >> 2) & 0x0F)
        header[1] = (((packet.dscp & 0x03) << 6) | (payload_len >> 8)) & 0xFF
        header[2] = payload_len & 0xFF
        return bytes(header) + packet.payload


def generate_padding(size: int, dscp: int = 0) -> Packet:
    """
    Generate a Padding (Version 15) packet of a target total size (including 3-byte header).
    Target size must be >= 3.
    """
    if size < 3:
        size = 3
    payload_len = size - 3
    random_payload = bytearray(random.getrandbits(8) for _ in range(payload_len))
    return Packet(VERSION_PADDING, dscp, bytes(random_payload))`
  },
  {
    name: "packet_tunnel/bunch.py",
    path: "packet_tunnel/bunch.py",
    language: "python",
    description: "The core bunch accumulation, padding generation, and timer flusher core.",
    content: `"""
Bunch Accumulator and Padding logic.
Provides buffering of outgoing packets up to TCP segment size with timers, immediate DSCP sending, and padding strategies.
"""

import asyncio
import random
import logging
from collections.abc import Callable, Awaitable
from packet_tunnel.packet import (
    Packet,
    encode_packet,
    generate_padding,
    VERSION_PADDING,
)

logger = logging.getLogger("packet_tunnel.bunch")

class BunchAccumulator:
    def __init__(
        self,
        flush_callback: Callable[[bytes], Awaitable[None]],
        max_bunch_size: int = 1460,
        padding_mode: int = 0,
        sync_timeout: float = 0.5,
    ):
        """
        Args:
            flush_callback: Coroutine to call when sending a serialized bunch
            max_bunch_size: Target TCP segment size (default 1460)
            padding_mode: 0 = none, 1 = random size, 2 = closely fit
            sync_timeout: Seconds to wait before flushing; 0 means stacking is turned off (immediate send)
        """
        self.flush_callback = flush_callback
        self.max_bunch_size = max_bunch_size
        self.padding_mode = padding_mode
        self.sync_timeout = sync_timeout

        self.packets: list[Packet] = []
        self._timer_task: asyncio.Task | None = None
        self._lock = asyncio.Lock()
        self._closed = False

    def update_config(self, padding_mode: int | None, sync_timeout: float | None):
        """Update configurations after initial handshake."""
        if padding_mode is not None:
            self.padding_mode = padding_mode
        if sync_timeout is not None:
            self.sync_timeout = sync_timeout
        logger.debug(f"Updated accumulator config: padding_mode={self.padding_mode}, sync_timeout={self.sync_timeout}")

    async def add_packet(self, packet: Packet):
        """Add a packet to the current bunch, flushing if conditions are met."""
        async with self._lock:
            if self._closed:
                raise RuntimeError("Accumulator is closed")

            packet_bytes = encode_packet(packet)
            packet_len = len(packet_bytes)
            current_size = sum(len(encode_packet(p)) for p in self.packets)

            # Condition 3: Check if there's no space in the bunch to accumulate this package
            if current_size + packet_len > self.max_bunch_size:
                logger.debug("Condition 3 met: No space in bunch for next packet. Flushing current bunch first.")
                await self._flush_unlocked(reason="no_space")
                current_size = 0

            # Accumulate the packet
            self.packets.append(packet)
            current_size += packet_len

            # Condition 5: Packet stacking is turned off (sync timeout 0)
            if self.sync_timeout <= 0:
                logger.debug("Condition 5 met: Sync timeout is 0 (stacking off). Immediate flush.")
                await self._flush_unlocked(reason="stacking_off")
                return

            # Condition 2: DSCP flag / standard version requires immediate sending
            if packet.is_high_priority():
                logger.debug(f"Condition 2 met: High-priority packet (Version={packet.version}, DSCP={packet.dscp}) requires immediate sending.")
                await self._flush_unlocked(reason="high_priority")
                return

            # Manage Timer (Condition 4: Sync timeout is set)
            if self.sync_timeout > 0:
                if self._timer_task is None:
                    # Start the timeout countdown on the first packet of a bunch
                    self._timer_task = asyncio.create_task(self._wait_and_flush(self.sync_timeout))

    async def _wait_and_flush(self, timeout: float):
        try:
            await asyncio.sleep(timeout)
            async with self._lock:
                if self.packets:
                    logger.debug(f"Condition 4 met: Sync timeout of {timeout}s passed. Flushing bunch.")
                    await self._flush_unlocked(reason="sync_timeout")
        except asyncio.CancelledError:
            pass
        finally:
            self._timer_task = None

    async def close(self):
        """Flush remaining packets (Condition 1: peer or self closes) and cancel active timers."""
        async with self._lock:
            if self._closed:
                return
            self._closed = True
            if self._timer_task:
                self._timer_task.cancel()
                self._timer_task = None
            if self.packets:
                logger.debug("Condition 1 met: Closing connection. Flushing remaining accumulated packets.")
                await self._flush_unlocked(reason="close")

    async def _flush_unlocked(self, reason: str):
        if not self.packets:
            return

        # Cancel any pending timer task
        if self._timer_task:
            self._timer_task.cancel()
            self._timer_task = None

        # Calculate current subtotal size
        serialized_packets = [encode_packet(p) for p in self.packets]
        bunch_size = sum(len(b) for b in serialized_packets)
        remaining_space = self.max_bunch_size - bunch_size

        # Append Padding packets (Version 15) if enough space exists (at least 3 bytes header)
        if remaining_space >= 3:
            if self.padding_mode == 1:
                # Mode 1: Random size padding
                pad_size = random.randint(3, remaining_space)
                padding_pkt = generate_padding(pad_size)
                serialized_packets.append(encode_packet(padding_pkt))
                logger.debug(f"Added random size padding: size={pad_size}")
            elif self.padding_mode == 2:
                # Mode 2: Closely fit padding
                pad_size = remaining_space
                padding_pkt = generate_padding(pad_size)
                serialized_packets.append(encode_packet(padding_pkt))
                logger.debug(f"Added closely fit padding: size={pad_size}")

        # Concatenate and transmit entire bunch over SSL TCP
        raw_bunch = b"".join(serialized_packets)
        self.packets.clear()

        try:
            await self.flush_callback(raw_bunch)
        except Exception as e:
            logger.error(f"Failed to flush bunch raw data: {e}")
            raise e`
  },
  {
    name: "packet_tunnel/protocol.py",
    path: "packet_tunnel/protocol.py",
    language: "python",
    description: "Defines the 14 virtual stream interfaces and cascaded protocol classes (Devnull, Log, Echo).",
    content: `"""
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
`
  },
  {
    name: "packet_tunnel/gateway.py",
    path: "packet_tunnel/gateway.py",
    language: "python",
    description: "Orchestrates socket client-server creation, secure handshakes, and dispatching packets.",
    content: `"""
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

    return tunnel`
  },
  {
    name: "packet_tunnel/flood_client.py",
    path: "packet_tunnel/flood_client.py",
    language: "python",
    description: "An active flood testing script capable of sending large volumes of randomly structured frames.",
    content: `"""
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
    ...`
  },
  {
    name: "tests/test_gateway.py",
    path: "tests/test_gateway.py",
    language: "python",
    description: "Multi-client unit test suite checking all conditions, pacing timeouts, and buffers.",
    content: `"""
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
    unittest.main()`
  }
];
