"""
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
    return Packet(VERSION_PADDING, dscp, bytes(random_payload))
