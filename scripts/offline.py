"""HTTP client for isolated tests and local demonstrations."""

import asyncio
import socket
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI


async def poll_workers() -> None:
    # In network-restricted runners, asyncio's cross-thread wakeup can be disabled.
    while True:
        await asyncio.sleep(0.005)


@asynccontextmanager
async def offline_client(app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    timer = None
    try:
        reader, writer = socket.socketpair()
        with reader, writer:
            writer.send(b"x")
    except PermissionError:
        timer = asyncio.create_task(poll_workers())
    try:
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app), base_url="http://offline/api/v1/"
            ) as client,
        ):
            yield client
    finally:
        if timer is not None:
            timer.cancel()
            await asyncio.gather(timer, return_exceptions=True)
