# RAILCORE INDIA

**Simulation and Evaluation of Cache-Memory Hierarchy and Interfacing for Indian Rail Ticketing Servers**

RAILCORE INDIA is a complete full-stack Computer Organization and Architecture (COA) simulation and visualization platform built with **Python 3.14 + FastAPI + SQLite** and **React 19 + TypeScript + Vite + Recharts + Motion + React Router**.

> *Illustrative railway network — simulated routes, not live railway operations.*  
> All ticketing workloads, fare arithmetic examples, hardware timings, and train animations are deterministic engineering models for COA evaluation.

---

## Core Features & Modules

1. **Cache Memory Hierarchy** (`backend/app/simulator/cache/`) — Private/shared L1 + shared L2 + RAM, Direct/Set/Fully-Associative mapping, FIFO/LRU/Random replacement, Write-Through/Write-Back with dirty tracking, 32-bit Tag/Index/Offset decomposition, AMAT & CPI.
2. **Virtual Memory & TLB** (`backend/app/simulator/virtual_memory/`, `backend/app/services/memory_pipeline.py`) — 32-bit VA→PA translation, offset preservation, TLB & Page Table walk, FIFO/LRU page replacement, EMAT, and non-double-counted VA→PA→Cache integration.
3. **IEEE 754 Fare Arithmetic** (`backend/app/simulator/floating_point/`) — `struct`-verified 32-bit `float32` representation (Sign, Exponent, Mantissa), intermediate quantization, accumulation drift vs 50-digit `Decimal`, subnormal/overflow/special diagnostics.
4. **I/O Interfacing & DMA** (`backend/app/simulator/io_controller/`) — Programmed I/O, Interrupt-Driven I/O, Cycle-Stealing DMA, and Burst DMA timing & CPU availability comparisons across `512 B`–`256 KB`.
5. **Parallel Processing** (`backend/app/simulator/parallel/`) — `1, 2, 4, 8` cores with independent private L1s, snoop write-invalidate (including dirty peer L1 write-backs to shared L2), rotating round-robin shared L2 arbitration, and Amdahl vs cache-aware modelled speedup.
6. **Workload Generator & Performance Analytics** (`backend/app/simulator/workload/`, `backend/app/simulator/metrics/`) — 20-hub 6-corridor topology, Normal & Peak Zipf (`2,000` trains, top 10% hot share ~71.9%), full-trace SHA-256 hashing, 8 comparative sweeps, cancellable async jobs, SQLite persistence, and RFC-4180 CSV exports.
7. **Light SaaS Experience + Cinematic Train & 20-Hub Map** — 11-route React Router UI (`#F5F7FC`/`#FFFFFF`/`#15243A`), route lazy-loading, GPU-friendly animated passenger train with spoked wheels & `prefers-reduced-motion` support, and interactive zoom/pan/searchable 20-hub India map.

---

## Quick Start on Windows

```powershell
# 1. Automated setup (checks Python/Node, creates .venv, installs deps, initializes SQLite)
powershell.exe -ExecutionPolicy Bypass -File .\scripts\setup.ps1

# 2. Launch both backend (:8000) and frontend (:5173) cleanly
powershell.exe -ExecutionPolicy Bypass -File .\scripts\start-dev.ps1
```

Or run manually:
```powershell
# Backend
cd D:\RAILCORE_WORKSPACE\RAILCORE_INDIA\backend
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000

# Frontend (new terminal)
cd D:\RAILCORE_WORKSPACE\RAILCORE_INDIA\frontend
npm.cmd run dev -- --host 127.0.0.1 --port 5173
```

---

## Automated Testing Commands

```powershell
# Backend pytest suite
cd D:\RAILCORE_WORKSPACE\RAILCORE_INDIA\backend
.\.venv\Scripts\python.exe -m pytest -v

# Frontend TypeScript check, Vitest unit suite, production build & Playwright E2E
cd D:\RAILCORE_WORKSPACE\RAILCORE_INDIA\frontend
npx.cmd tsc --noEmit
npm.cmd test
npm.cmd run build
npm.cmd run test:e2e
```

---

## Documentation Index

- [Architecture Overview](docs/ARCHITECTURE.md)
- [Six COA Modules Reference](docs/MODULE_DOCUMENTATION.md)
- [REST & WebSocket API Reference](docs/API_DOCUMENTATION.md)
- [Simulation Formulas & Timing Assumptions](docs/SIMULATION_FORMULAS.md)
- [User Guide](docs/USER_GUIDE.md)
- [Master Reconciled Implementation Plan](docs/IMPLEMENTATION_PLAN.md)
- [Environment Configuration Template](.env.example)
