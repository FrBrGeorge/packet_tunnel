# Packet Tunneling Gateway

Packet Tunneling Gateway is a high-performance, modern Python `asyncio` networking library (compatible with Python 3.12+) that compiles, buffers, and transmits raw IPv4/IPv6 and custom structured packets over robust SSL TCP tunnels. 

Adhering to strict side-channel mitigation principles, packets of varying priority levels (DSCP) are accumulated into cohesive "Bunches" designed to fit standard maximum segment sizes (MSS). Dynamic padding algorithms (such as closely fit padding) are supported to obfuscate packet length variations.

---

## Features

- **Secured over SSL TCP**: Standard secure socket layer asyncio client-server gateway.
- **Zero-Metadata Raw Support**: Raw IPv4 and IPv6 packets are processed directly from headers, keeping transmission overhead clean.
- **Micro-Buffering Stacking Engine**: Packets aggregate in memory, sending immediately when size/timers expire or high priority DSCP is flagged.
- **Dynamic Obfuscative Padding**: Modes include no padding, random sizing, and exact TCP fitting padding.
- **14 Segregated Channels**: Tunnel logic isolates traffic into 14 distinct stream pairs aligned with packet headers.
- **Cascaded Modularity**: Extensible OOP protocol hierarchy (`Protocol` -> `Devnull` -> `Log` -> `Echo`).

---

## Installation

Install using setuptools directly from the package directory:

```bash
pip install .
```

The test suite has zero external dependencies because it uses Python's standard library `unittest` module. No additional package installations are required to run the tests!

---

## Code Quickstart

### 1. Server Startup
Start an SSL tunnel server. Ready-made handlers execute handshakes and load selected protocols dynamically:

```python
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
```

### 2. Client Connection
Establishing the secure tunnel initiates a Control metadata handshake, negotiating packet and sync requirements before returning an operational tunnel handler:

```python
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
```

### 3. Example Flood Client
An example flood client script is included to test throughput and live logging:

```bash
python -m packet_tunnel.flood_client --host 127.0.0.1 --port 8443 --count 50 --delay 0.05
```

---

## API Summary

- `start_tunnel_server(...)`: Boots an asyncio SSL TCP Server.
- `connect_tunnel_client(...)`: Connects client and handles initial handshake.
- `GatewayTunnel`: Session object, exposes `.streams` (dictionary mapping `1..14` standard versions to a `TunnelStream` pair).
- `TunnelStream`:
  - `.read() -> Coroutine[Packet]`: Waits and returns next parsed packet of specified Version.
  - `.write(payload, dscp) -> Coroutine[None]`: Serializes data, adds to local bunch, and triggers flush checks.
- `Protocol / Devnull / Log / Echo`: Reusable message handlers that stack on top of each other.

---

## Unit Testing
Run tests using Python's integrated unittest module:

```bash
python -m unittest discover -s tests
```
