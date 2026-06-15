"""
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
]
