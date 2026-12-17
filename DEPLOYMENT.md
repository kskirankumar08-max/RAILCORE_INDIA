# RAILCORE INDIA — Render Deployment

This repository can be deployed as one Docker-based Render web service. The container builds the Vite frontend and serves it from FastAPI, so the website, REST API, Swagger documentation, and WebSocket endpoint share one origin.

## Deploy

1. Push the deployment branch or merge it into `main`.
2. In Render, choose **New → Blueprint** and connect this GitHub repository.
3. Render detects `render.yaml`; review the `railcore-india` web service and create it.
4. Wait for the Docker build and deployment to finish.
5. Open the generated `https://...onrender.com` URL.
6. Verify the dashboard, run a cache simulation, open a client-side route directly (for example `/cache`), and check `/api/v1/health`.

The service uses the Singapore region in `render.yaml`. Change the region before creating the service if another supported region is preferable.

## Important free-tier limitation

The Blueprint starts with Render's free web-service plan. Free instances can spin down when idle and their filesystem is ephemeral. SQLite data (saved experiments and analytics history) may be lost after redeploys, restarts, or spin-down. This is suitable for a public academic demo where users can run simulations, but it is not durable storage.

For durable SQLite history, attach a paid Render persistent disk and set:

```text
RAILCORE_SQLITE_DB_PATH=/var/data/railcore.db
```

with the disk mounted at `/var/data`. Alternatively migrate to a managed persistent database before treating the service as production storage.

## Architecture

- Frontend: Vite production assets served by FastAPI.
- API: `/api/v1/*`.
- WebSocket: `/ws/simulation`.
- API docs: `/docs`.
- Health check: `/api/v1/health`.

No public CORS allowlist or frontend API base URL is required because both frontend and backend use the same origin.
