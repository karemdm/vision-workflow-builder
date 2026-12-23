"""Server-Sent Events endpoint: replay after reconnect, live events and keep-alive comments."""

import asyncio
from collections.abc import AsyncIterator

from fastapi import APIRouter, Depends, Header
from fastapi.responses import StreamingResponse

from vision_workflow_builder.web.broker import EventBroker, format_sse
from vision_workflow_builder.web.dependencies import get_broker

RESYNC_EVENT_TYPE = "resync"
KEEP_ALIVE_SECONDS = 15.0
POLL_SECONDS = 0.1
KEEP_ALIVE_FRAME = ": keep-alive\n\n"

router = APIRouter(prefix="/api/v1")


def parse_last_event_id(value: str | None) -> int | None:
    """Parse a ``Last-Event-ID`` header.

    Args:
        value: Header value.

    Returns:
        The id, or ``None`` when missing or invalid.
    """
    if value is None or not value.strip().isdigit():
        return None
    return int(value.strip())


async def stream_events(
    broker: EventBroker,
    last_id: int | None,
    keep_alive: float = KEEP_ALIVE_SECONDS,
    poll: float = POLL_SECONDS,
) -> AsyncIterator[str]:
    """Yield SSE frames: replay after ``last_id``, then live events and keep-alive comments.

    Without ``last_id`` the stream starts at the current end of the log. The stream ends when the
    broker is closed.

    Args:
        broker: Event source.
        last_id: Last event id the client has seen, if reconnecting.
        keep_alive: Seconds of silence before a comment frame is sent.
        poll: Seconds between checks for new events.

    Yields:
        SSE frames as text.
    """
    cursor = broker.latest_id() if last_id is None else last_id
    if cursor > broker.latest_id():
        # The client saw ids from before a server restart: start over from the current end.
        cursor = broker.latest_id()
        yield f"event: {RESYNC_EVENT_TYPE}\ndata: {{}}\n\n"
    idle = 0.0
    while True:
        broker.flush_due()
        closing = broker.closed
        events, gap = broker.events_after(cursor)
        if gap:
            yield f"event: {RESYNC_EVENT_TYPE}\ndata: {{}}\n\n"
        for event in events:
            cursor = event.id
            yield format_sse(event)
        if closing:
            return
        idle = 0.0 if events else idle + poll
        if idle >= keep_alive:
            idle = 0.0
            yield KEEP_ALIVE_FRAME
        await asyncio.sleep(poll)


@router.get("/events")
async def get_events(
    broker: EventBroker = Depends(get_broker),  # noqa: B008
    last_event_id: str | None = Header(default=None),
) -> StreamingResponse:
    """Stream server events (SSE) with ``Last-Event-ID`` replay.

    Args:
        broker: The event broker.
        last_event_id: ``Last-Event-ID`` header sent by the browser on reconnect.

    Returns:
        A ``text/event-stream`` response.
    """
    stream = stream_events(broker, parse_last_event_id(last_event_id))
    headers = {"Cache-Control": "no-cache", "X-Accel-Buffering": "no"}
    return StreamingResponse(stream, media_type="text/event-stream", headers=headers)
