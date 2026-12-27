"""Bound incoming JSON and avoid reflecting rejected request data or exception text."""

import json
import logging
from uuid import uuid4

from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from backend.core.canonical import canonical
from backend.exceptions import Problem
from backend.schemas.responses import Error, Failure

MAX_BYTES = 128 * 1024
logger = logging.getLogger(__name__)


def failure(request: Request, error: Problem) -> JSONResponse:
    result = Failure(
        request_id=request.state.request_id, error=Error(code=error.code, message=error.message)
    )
    return JSONResponse(result.model_dump(), status_code=error.status)


def unique_object(pairs: list[tuple[str, object]]) -> dict[str, object]:
    obj = dict(pairs)
    if len(obj) != len(pairs):
        raise ValueError("Duplicate object member")
    return obj


async def checked_body(request: Request) -> bytes:
    data = bytearray()
    async for chunk in request.stream():
        if len(data) + len(chunk) > MAX_BYTES:
            raise Problem(413, "body_too_large", "Request exceeds 128 KiB")
        data.extend(chunk)
    if request.headers.get("content-type", "").split(";")[0].strip().lower() != "application/json":
        raise Problem(400, "invalid_content_type", "Expected application/json")
    try:
        parsed = json.loads(data.decode("utf-8"), object_pairs_hook=unique_object)
        canonical(parsed)
    except (ValueError, RecursionError) as exc:
        raise Problem(400, "invalid_json", "Invalid or unsupported JSON") from exc
    return bytes(data)


class Boundary:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        request = Request(scope, receive)
        request.state.request_id = uuid4().hex
        started = False

        async def respond(message: Message) -> None:
            nonlocal started
            if message["type"] == "http.response.start":
                started = True
                message["headers"].append((b"x-request-id", request.state.request_id.encode()))
            await send(message)

        try:
            reader = receive
            if request.method == "POST":
                body = await checked_body(request)
                consumed = False

                async def buffered() -> Message:
                    nonlocal consumed
                    if consumed:
                        return await receive()
                    consumed = True
                    return {"type": "http.request", "body": body}

                reader = buffered
            await self.app(scope, reader, respond)
        except Problem as error:
            await failure(request, error)(scope, receive, respond)
        except Exception as exc:
            logger.error("request_id=%s failure=%s", request.state.request_id, type(exc).__name__)
            if started:
                raise
            internal = Problem(500, "internal_error", "Internal server error")
            await failure(request, internal)(scope, receive, respond)
