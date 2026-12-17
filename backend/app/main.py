from contextlib import asynccontextmanager
from pathlib import Path
from typing import AsyncIterator

from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from app.api.v1.router import api_router
from app.core.config import settings
from app.db.database import init_db


REPOSITORY_ROOT = Path(__file__).resolve().parents[2]
FRONTEND_DIST = REPOSITORY_ROOT / "frontend" / "dist"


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

    # In a production container, Vite's compiled output is copied to frontend/dist.
    # Local development continues to use the Vite dev server and its /api and /ws proxies.
    index_file = FRONTEND_DIST / "index.html"
    assets_dir = FRONTEND_DIST / "assets"
    if index_file.is_file():
        if assets_dir.is_dir():
            application.mount(
                "/assets",
                StaticFiles(directory=assets_dir),
                name="frontend-assets",
            )

        @application.get("/", include_in_schema=False)
        async def serve_frontend_root() -> FileResponse:
            return FileResponse(index_file)

        @application.get("/{full_path:path}", include_in_schema=False)
        async def serve_frontend_route(full_path: str) -> FileResponse:
            # Never turn an unknown API URL into HTML; preserve proper API 404s.
            if full_path == "api" or full_path.startswith("api/"):
                raise HTTPException(status_code=404, detail="Not Found")

            # Serve files placed at the Vite dist root (for example favicon files).
            requested_file = (FRONTEND_DIST / full_path).resolve()
            dist_root = FRONTEND_DIST.resolve()
            if requested_file.is_relative_to(dist_root) and requested_file.is_file():
                return FileResponse(requested_file)

            # React Router handles client-side paths such as /cache and /analytics.
            return FileResponse(index_file)

    return application


app = create_app()
