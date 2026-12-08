from contextlib import asynccontextmanager
from typing import AsyncIterator

from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.v1.router import api_router
from app.core.config import settings
from app.db.database import init_db


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    """Ensure SQLite database schema exists on startup."""
    init_db(settings.sqlite_db_path)
    yield


def create_app() -> FastAPI:
    """Create and configure the FastAPI application instance."""
    application = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        docs_url="/docs",
        redoc_url="/redoc",
        lifespan=lifespan,
    )
    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    @application.exception_handler(ValueError)
    async def value_error_handler(_: Request, exc: ValueError) -> JSONResponse:
        return JSONResponse(status_code=422, content={"detail": str(exc)})

    application.include_router(api_router, prefix=settings.api_v1_prefix)

    @application.websocket("/ws/simulation")
    async def simulation_websocket(websocket: WebSocket) -> None:
        """WebSocket channel for Phase 1 handshake and future live telemetry streams."""
        await websocket.accept()
        try:
            while True:
                payload = await websocket.receive_json()
                msg_type = payload.get("type")
                if msg_type == "ping":
                    await websocket.send_json({"type": "pong", "status": "ready", "phase": 1})
                else:
                    await websocket.send_json(
                        {
                            "type": "ack",
                            "received": msg_type,
                            "status": "ready",
                        }
                    )
        except WebSocketDisconnect:
            return

    return application


app = create_app()
