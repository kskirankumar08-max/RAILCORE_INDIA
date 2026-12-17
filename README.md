# RAILCORE INDIA

**Simulation and Evaluation of Cache-Memory Hierarchy and Interfacing for Indian Rail Ticketing Servers**

RAILCORE INDIA is a full-stack Computer Organization and Architecture (COA) simulation and visualization platform built with **Python + FastAPI + SQLite** and **React + TypeScript + Vite + Recharts + Motion + React Router**.

> *Illustrative railway network — simulated routes, not live railway operations.*
> Ticketing workloads, fare arithmetic examples, hardware timings, and train animations are deterministic engineering models for COA evaluation.

## COA modules

1. **Cache memory hierarchy** — L1/L2/RAM, mapping and replacement policies, write policies, AMAT and CPI.
2. **Virtual memory and TLB** — address translation, page tables, page faults and replacement policies.
3. **IEEE 754 arithmetic** — float32 representation and fare precision analysis against Decimal.
4. **I/O and DMA** — programmed I/O, interrupt-driven I/O, cycle-stealing DMA and burst DMA.
5. **Parallel processing** — 1/2/4/8 cores, private L1 caches, shared L2 and coherence modelling.
6. **Workload and analytics** — illustrative 20-hub network, workload generation, comparative metrics, experiment history and CSV exports.

## Technology

- Frontend: React 19, TypeScript, Vite, React Router, Recharts, Motion.
- Backend: Python, FastAPI, Pydantic and SQLite.
- Tests: pytest, Vitest and Playwright.

## Run locally on Windows

```powershell
# From the repository root
powershell.exe -ExecutionPolicy Bypass -File .\scripts\setup.ps1
powershell.exe -ExecutionPolicy Bypass -File .\scripts\start-dev.ps1
```

Open `http://localhost:5173`. The backend API is at `http://localhost:8000`, with Swagger docs at `http://localhost:8000/docs`.

## Production build

```powershell
cd frontend
npm.cmd ci
npm.cmd run build
```

The compiled frontend is generated in `frontend/dist`.

## Public deployment

See [DEPLOYMENT.md](DEPLOYMENT.md) for the single-service Docker deployment instructions for Render. The Render Blueprint starts on the free plan; see the documented limits before relying on persistent experiment history.

## Project documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Module documentation](docs/MODULE_DOCUMENTATION.md)
- [API documentation](docs/API_DOCUMENTATION.md)
- [Simulation formulas](docs/SIMULATION_FORMULAS.md)
- [User guide](docs/USER_GUIDE.md)
- [Implementation plan](docs/IMPLEMENTATION_PLAN.md)
