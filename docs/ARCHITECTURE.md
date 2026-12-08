# RAILCORE INDIA — System Architecture

## 1. Overview & Purpose

**RAILCORE INDIA** (*Simulation and Evaluation of Cache-Memory Hierarchy and Interfacing for Indian Rail Ticketing Servers*) is an interactive Computer Organization and Architecture (COA) evaluation platform. It pairs deterministic Python hardware/system simulators and SQLite experiment persistence with a Light SaaS React + TypeScript dashboard themed around an illustrative 20-hub Indian railway network.

> **Simulation Boundary Disclaimer:**  
> *Illustrative railway network — simulated routes, not live railway operations.*  
> All booking traces, passenger fares, cache timings, DMA timings, and train animations are synthetic COA engineering models. The platform does not connect to official Indian Railways or IRCTC feeds.

---

## 2. Repository Architecture

```text
RAILCORE_INDIA/
├── backend/
│   ├── app/
│   │   ├── api/v1/endpoints/       # FastAPI REST endpoints (v1)
│   │   ├── core/config.py          # Pydantic settings (RAILCORE_* env vars)
│   │   ├── db/database.py          # SQLite schema, WAL mode, busy_timeout
│   │   ├── db/repository.py        # ExperimentRepository + atomic save_experiment_bundle
│   │   ├── models/experiment.py    # Dataclasses mapped from SQLite rows
│   │   ├── schemas/                # Strict Pydantic v2 request/response schemas
│   │   ├── services/
│   │   │   ├── memory_pipeline.py  # Integrated VA -> PA -> Cache orchestrator
│   │   │   └── simulation_runner.py# Unified 6-module runner + background job manager
│   │   └── simulator/
│   │       ├── cache/simulator.py  # Single & multi-core L1/L2/RAM cache simulator
│   │       ├── virtual_memory/     # 32-bit Paged VM & TLB simulator
│   │       ├── floating_point/     # IEEE 754 binary32 fare & drift engine
│   │       ├── io_controller/      # PIO, Interrupt I/O, DMA Cycle-Steal & Burst
│   │       ├── parallel/           # 1/2/4/8-core coherence + Amdahl scaling
│   │       ├── metrics/analytics.py# Aggregations, 8 sweeps, RFC-4180 CSV export
│   │       └── workload/           # 20-hub 6-corridor topology + SHA-256 generator
│   └── tests/                      # Pytest unit & integration test suite
├── frontend/
│   ├── src/
│   │   ├── api/                    # Fetch REST client & WebSocket client
│   │   ├── components/
│   │   │   ├── charts/             # Recharts wrappers (Bar, Line, Donut)
│   │   │   ├── common/             # MetricCard, SectionCard, StatusBadge
│   │   │   ├── layout/             # AppShell & responsive React Router Sidebar
│   │   │   └── railway/            # CinematicTrainHero (SVG + Motion + CSS)
│   │   ├── features/               # 6 COA Labs + IndiaRailwayMap
│   │   ├── pages/                  # Overview, Network, Workload, Experiments, About, 404
│   │   ├── routes/routeConfig.ts   # Reconciled 11-route registry
│   │   ├── styles/tokens.css       # Light SaaS design tokens + Railway Navy accents
│   │   └── types/api.ts            # Mirrored TypeScript API contracts
│   ├── tests/                      # Vitest + React Testing Library unit suite
│   └── e2e/                        # Playwright real-browser end-to-end suite
├── docs/                           # Architecture, API, Formula, Module & User docs
├── scripts/                        # Windows PowerShell setup.ps1 & start-dev.ps1
├── .env.example                    # Optional RAILCORE_* backend environment template
└── README.md
```

---

## 3. Data & Simulation Flow

1. **Deterministic Workload Generation (`workload/generator.py`):**
   - Given `(seed, booking_count, pattern, train_count=2000, hot_train_fraction=0.10, hot_request_share=0.719, ...)`, generates synthetic booking events, five ticketing operation types (`seat_map_query`, `pnr_enquiry`, `ticket_booking`, `fare_table_access`, `refund_request`), 32-bit virtual memory access traces (`READ`/`WRITE`), fare inputs, and I/O byte transfer requests.
   - Hashes every generated memory operation in binary packed form (`_hash_op_parts`) via SHA-256 to compute a full-trace `trace_digest`.
2. **Modular Hardware Evaluation:**
   - **VA -> PA -> Cache Integration (`memory_pipeline.py`):** Translates virtual addresses through the TLB and Page Table (`VirtualMemorySimulator`), preserving page offsets and recording translation/page-fault stalls separately, then feeds physical addresses into `CacheHierarchySimulator` without double-counting RAM access latencies.
   - **Floating-Point & I/O Evaluation:** `IEEE754FareSimulator` quantizes fare steps using Python `struct` (`>f`) and compares against 50-digit `Decimal`; `IOControllerSimulator` models PIO, Interrupt I/O, Cycle-Stealing DMA, and Burst DMA timing.
   - **Multi-Core Coherence (`parallel/simulator.py`):** Distributes bookings round-robin across `1, 2, 4, 8` cores with independent private L1 caches, snoop write-invalidate (including dirty peer L1 write-backs to shared L2), and rotating round-robin shared L2 port arbitration.
3. **Unified Runner & Background Jobs (`services/simulation_runner.py`):**
   - Executes all six modules on one workload trace, scales I/O size to workload I/O bytes, honors the requested `io_mode`, and produces reconciled `cycle_breakdown` and `cpi_breakdown` objects.
   - Background jobs run inside a `ThreadPoolExecutor(max_workers=2)` with thread-safe `queued -> running -> committing -> completed / cancelled / failed` lifecycle transitions and a pre-commit cancellation checkpoint.
4. **SQLite Persistence (`db/database.py`, `db/repository.py`):**
   - Uses native Python `sqlite3` with `PRAGMA journal_mode = WAL;`, `PRAGMA busy_timeout = 5000;`, `PRAGMA foreign_keys = ON;`.
   - Stores `experiments`, `experiment_results`, and `hub_metrics` atomically inside `save_experiment_bundle()` using a single transaction so cancelled or failed jobs leave zero partial rows.
5. **Visualization Layer (Frontend):**
   - Route-split React 19 + TypeScript application (`React.lazy` + `Suspense` + Rolldown vendor chunks for Recharts, Motion, React Router, and Lucide).
   - Uses the Light SaaS visual system (`#F5F7FC` / `#FFFFFF` / `#15243A`) while framing the **Cinematic Passenger Train Hero** and **20-Hub India Railway Network Map** on a Railway Navy `#15243A` canvas.
