"""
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
            raise e
