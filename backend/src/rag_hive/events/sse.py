"""Server-Sent Events framing."""

import asyncio
from collections.abc import AsyncIterator

from rag_hive.events.schema import AgentEvent, agent_event_adapter

KEEPALIVE = ": keepalive\n\n"
"""An SSE comment: clients ignore it, but it stops proxies from closing a silent stream."""


def format_sse(event: AgentEvent) -> str:
    """Render `event` as one SSE frame.

    The frame's `id` is the event's `seq`, so a reconnecting `EventSource` sends it back as
    `Last-Event-ID` and the stream resumes after it. The SSE `event` name is the event `type`.
    """
    data = agent_event_adapter.dump_json(event).decode()
    return f"id: {event.seq}\nevent: {event.type}\ndata: {data}\n\n"


async def sse_frames(
    events: AsyncIterator[AgentEvent], keepalive_seconds: float
) -> AsyncIterator[str]:
    """Render `events` as SSE frames, with a comment after each `keepalive_seconds` of silence."""

    async def read() -> AgentEvent | None:
        """Wait for the next event. None at the end of the stream."""
        return await anext(events, None)

    pending = asyncio.create_task(read())
    try:
        while True:
            # Unlike `wait_for`, `wait` leaves the read running when the time is up.
            done, _ = await asyncio.wait({pending}, timeout=keepalive_seconds)
            if not done:
                yield KEEPALIVE
                continue
            event = pending.result()
            if event is None:
                return
            yield format_sse(event)
            pending = asyncio.create_task(read())
    finally:
        pending.cancel()
