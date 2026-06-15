# Packet Tunneling Gateway Protocol Specification (v1.0)

This document details the lightweight, high-performance, self-delimiting wire framing protocol utilized by the Packet Tunneling Gateway. Under SSL TCP, this framing allows both structured custom payloads and raw, unframed IP layer packets to coexist securely with low overhead.

---

## 1. Physical Framing Structure
The stream consists of zero or more self-delimiting binary blocks called **Packets**. Packets are directly concatenated into **Bunches** (up to TCP segment size limit) and written directly over SSL TCP. 

The receiver identifies the packet boundaries by inspecting the first byte of each incoming block, extracting the **Version** (first nibble), and looking up the corresponding length calculator:

| Version Category | Packet Version | First Byte Layout | Packet Length Calculation |
| :--- | :--- | :--- | :--- |
| **Control** | `0` | `0x00` - `0x0F` | Derived from a 14-bit length header in byte 1 and 2. |
| **Message** | `1` | `0x10` - `0x1F` | Derived from a 14-bit length header in byte 1 and 2. |
| **Custom Versions** | `2`, `3`, `7`-`14` | Var | Derived from a 14-bit length header in byte 1 and 2. |
| **Raw IPv4** | `4` | `0x40` - `0x4F` | Extracted from the IPv4 header's 16-bit **Total Length** field (bytes 2 and 3). |
| **Raw IPv6** | `6` | `0x60` - `0x6F` | Extracted from the IPv6 header's 16-bit **Payload Length** field (bytes 4 and 5) plus standard 40-byte IPv6 header offset. |
| **Padding** | `15` | `0xF0` - `0xFF` | Derived from a 14-bit length header in byte 1 and 2. |

---

## 2. Packet Specifications

### A. Raw IPv4 Packets (Version 4)
Transmitted as-is without any extra headers or encapsulations.
- **Header Structure**: Standard IPv4 header.
- **Length**: Extracted from **Total Length** in octets 2-3 of the raw header:
  `Length = (Byte[2] << 8) | Byte[3]`
- **DSCP Extraction**: Obtained from the 6 high-order bits of the Type of Service (TOS) octet (Byte 1):
  `DSCP = Byte[1] >> 2`

### B. Raw IPv6 Packets (Version 6)
Transmitted as-is without extra encapsulation.
- **Header Structure**: Standard IPv6 header (40 bytes fixed).
- **Length**: Cumulative IPv6 payload length is fields 4-5. Total packet size:
  `Length = ((Byte[4] << 8) | Byte[5]) + 40`
- **DSCP Extraction**: Extracted from the Traffic Class (represented across bits 4-11):
  `TrafficClass = ((Byte[0] & 0x0F) << 4) | (Byte[1] >> 4)`
  `DSCP = TrafficClass >> 2`

### C. Structured Custom Packets (Versions 0, 1, 2, 3, 7-15)
Uses a compact 3-byte header to prefix custom data:

```
 0                   1                   2                   3
 0 1 2 3 4 5 6 7 8 9 0 1 2 3 4 5 6 7 8 9 0 1 2 3 4 5 6 7 8 9 0 1
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
|Version|   DSCP (high 4)       |DSCP |     Payload Length (14-bit)     |
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
|    Payload Length (cntd)      |         Payload Data ...      |
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
```

1. **Byte 0**:
   - `Bits 4-7`: Packet Version (0-15).
   - `Bits 0-3`: High-order 4 bits of the 6-bit DSCP priority value.
2. **Byte 1**:
   - `Bits 6-7`: Low-order 2 bits of the 6-bit DSCP priority value.
   - `Bits 0-5`: High-order 6 bits of the 14-bit unsigned Payload Length.
3. **Byte 2**:
   - `Bits 0-7`: Low-order 8 bits of the 14-bit unsigned Payload Length.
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
2. **Immediate Send DSCP**: Packet contains any high-priority DSCP flag (`DSCP >= 32`, including CS4/CS5/CS6/EF class, also Control and Message packets).
3. **Queue Full (Size Exhaustion)**: Sum of packet sizes exceeds MSS if adding the next packet. The current bunch is flushed first, and the new packet is placed in a fresh bunch.
4. **Sync Timer Expiry**: An active timer (ticks since the first packet entered the queue) expires.
5. **Stacking turned off**: Sync timeout configuration is explicitly `0` (packet stacking disabled; immediate delivery).

---

## 4. Padding Modes

When a bunch is pushed or flushed, if remaining space is greater than or equal to 3 bytes, Padding packets (Version 15) are calculated and appended to the bunch before writing to the network:

- **Mode 0 (No Padding)**: No padding packet added.
- **Mode 1 (Random Size Padding)**: A padding packet is generated with total size $P$ randomized between 3 bytes and the remaining space limit:
  `3 <= P <= (MaxBunchSize - CurrentBunchSize)`
- **Mode 2 (Closely Fit Padding)**: A padding packet is generated of exact size to fill the remaining space to hit the maximum bunch size marker exactly:
  `P = MaxBunchSize - CurrentBunchSize`

---

## 5. Session Handshake Sequence

1. **Connection**: Client establishes TCP SSL connection.
2. **Client Request**: Client transmits a **Request Control Packet (Version 0)** containing handshake parameters in UTF-8 JSON:
   ```json
   {
     "padding_mode": 2,
     "sync_timeout": 0.5,
     "protocol": "Echo",
     "filter": 0,
     "ID": "ClientA"
   }
   ```
   *Any field (except protocol Name) can be `null` to let the server decide.*
3. **Server Response**: Server verifies protocol selection, generates missing configurations, instantiates the Protocol and sends a **Reply Control Packet (Version 0)**:
   ```json
   {
     "padding_mode": 2,
     "sync_timeout": 0.5,
     "protocol": "Echo",
     "filter": 0,
     "ID": "EchoServer-ab89f1"
   }
   ```
   *No fields will be null in the reply.*
4. **Session Activation**: Both parties apply resolved settings to their BunchAccumulators and launch the background tasks to tend all 14 active packet version streams.
