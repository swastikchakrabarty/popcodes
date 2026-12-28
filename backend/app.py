from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from starlette.exceptions import HTTPException
from starlette.responses import JSONResponse

from backend.api import (
    actions,
    agents,
    auctions,
    executions,
    governance,
    health,
    ledger,
    registry,
    tasks,
    traces,
)
from backend.boundary import Boundary, failure
from backend.config import Settings, now_ms
from backend.database.session import make_engine
from backend.exceptions import Problem
from backend.schemas.responses import Failure
from backend.services.execution_control import ExecutionControl


def create_app(config: Settings | None = None, *, clock: Callable[[], int] = now_ms) -> FastAPI:
    settings = config or Settings()
    engine = make_engine(settings)

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        try:
            yield
        finally:
            engine.dispose()

    app = FastAPI(
        title="AegisMesh",
        version="1.0.0",
        lifespan=lifespan,
        responses={code: {"model": Failure} for code in (400, 401, 403, 404, 409, 413, 422, 500)},
    )
    app.state.settings = settings
    app.state.clock = clock
    app.state.engine = engine
    app.state.execution_control = ExecutionControl()
    app.add_middleware(Boundary)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["Content-Type", "Last-Event-ID"],
        expose_headers=["X-Request-ID"],
    )

    @app.exception_handler(RequestValidationError)
    async def invalid(request: Request, _: RequestValidationError) -> JSONResponse:
        return failure(request, Problem(422, "invalid_schema", "Request failed schema validation"))

    @app.exception_handler(HTTPException)
    async def routing_error(request: Request, exc: HTTPException) -> JSONResponse:
        return failure(
            request, Problem(exc.status_code, "http_error", "Resource or method unavailable")
        )

    @app.get("/", include_in_schema=False)
    def root() -> dict[str, str]:
        return {
            "status": "ok",
            "service": "AegisMesh",
            "health": "/health",
            "docs": "/docs",
            "openapi": "/openapi.json",
            "api_prefix": "/api/v1",
            "control_room": "http://127.0.0.1:3000",
        }

    app.include_router(health.router)
    for router in (
        health.router,
        registry.router,
        tasks.router,
        auctions.router,
        executions.router,
        governance.router,
        agents.router,
        actions.router,
        ledger.router,
        traces.router,
    ):
        app.include_router(router, prefix="/api/v1")
    return app
