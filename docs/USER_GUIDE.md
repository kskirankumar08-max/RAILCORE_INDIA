# RAILCORE INDIA — User Guide

## 1. Prerequisites (Windows)
- **Windows 10 / 11** with PowerShell (`powershell.exe` or `pwsh.exe`)
- **Python 3.11+** (tested on Python 3.14.5)
- **Node.js 20+ LTS** with `npm.cmd`

> **PowerShell Tip:** Always run `npm.cmd` (not bare `npm`) if your Windows ExecutionPolicy restricts `.ps1` scripts. Both `scripts/setup.ps1` and `scripts/start-dev.ps1` handle this automatically.

---

## 2. One-Command Setup & Launch

From the project root (`D:\RAILCORE_WORKSPACE\RAILCORE_INDIA`):

```powershell
# 1. Verify tools, create backend/.venv, install backend & frontend deps, initialize SQLite
powershell.exe -ExecutionPolicy Bypass -File .\scripts\setup.ps1

# 2. Launch FastAPI (:8000) and Vite (:5173) together (Ctrl+C stops both cleanly)
powershell.exe -ExecutionPolicy Bypass -File .\scripts\start-dev.ps1
```

Once `[READY]` appears, open:
- **Application Dashboard:** `http://localhost:5173`
- **Backend API Root:** `http://localhost:8000/api/v1/health`
- **Swagger / OpenAPI Docs:** `http://localhost:8000/docs`

---

## 3. Navigating the 11 Application Views

1. **Overview Dashboard (`/`)** — Watch the animated Indian passenger express train hero (Play/Pause/Resume & `0.5×`–`2.5×` speed controls), inspect 8 live COA KPIs backed by SQLite, preview the 20-hub India map, and run a 1-click **6-Module Simulation Snapshot**.
2. **India Railway Network (`/network`)** — Explore the 20 connected Indian railway hubs across 6 regional corridor colours. Use mouse drag or touch to pan, scroll or `+`/`-` to zoom, search stations (`e.g. Kochi`), filter by corridor legend, or click **Overlay Simulated Load** to map generated booking traffic onto stations.
   *(Notice: "Illustrative railway network — simulated routes, not live railway operations.")*
3. **Cache Memory Lab (`/cache`)** — Configure L1/L2 capacity, block size, associativity, FIFO/LRU/Random replacement, and Write-Back/Write-Through; step through individual 32-bit `TAG | INDEX | OFFSET` accesses and sweep mapping policies.
4. **Virtual Memory Lab (`/virtual-memory`)** — Inspect 32-bit VA→PA translation, TLB entries, page table rows, physical frame occupancy, FIFO vs LRU page faults, and run integrated VA→PA→Cache pipelines.
5. **IEEE 754 Arithmetic (`/arithmetic`)** — Evaluate quantized binary32 fare/GST/Tatkal/cancellation calculations vs exact Decimal and inspect special values (`-0.0`, `1e-40`, `+Inf`, `NaN`).
6. **I/O & DMA Interfacing (`/io`)** — Compare PIO, Interrupt-Driven I/O, Burst DMA, and Cycle-Stealing DMA across `512 B` to `256 KB` transfers.
7. **Parallel Processing (`/parallel`)** — Compare `1, 2, 4, 8` booking cores with private L1 invalidation coherence and rotating shared L2 arbitration against Amdahl's theoretical curve.
8. **Performance Analytics (`/analytics`)** — Launch cancellable background 6-module runs, generate all 8 comparative sweep charts, compare persisted runs, and export CSVs.
9. **Workload Generator (`/workload`)** — Generate Normal or Peak Zipf (`2,000` trains, top 10% receiving ~71.9% demand) traces up to `200,000+` accesses, filter by specific hubs, inspect all 5 ticketing operations, and optionally save to SQLite.
10. **Experiments & Results (`/experiments`)** — Search, filter, inspect hub/result tables, compare multiple runs side-by-side, print summary reports, export RFC-4180 CSVs, or delete records.
11. **About Project (`/about`)** — Quick reference of system formulas, tech stack, and route inventory.

---

## 4. Troubleshooting
- **Port 8000 or 5173 already in use:** Stop any prior terminal windows running Uvicorn/Vite, or inspect with `netstat -ano | findstr :8000`.
- **`npm.ps1` execution policy error:** Run `npm.cmd run build` / `npm.cmd run dev` instead of `npm ...`.
- **Resetting SQLite DB:** Stop the backend, delete `backend\railcore.db` (and any `-wal`/`-shm` files), and restart — `init_db` recreates the schema automatically.
