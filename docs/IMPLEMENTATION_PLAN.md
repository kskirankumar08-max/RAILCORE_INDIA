# RAILCORE INDIA — Master Reconciled Implementation Plan

> **Project Title:** RAILCORE INDIA — Simulation and Evaluation of Cache-Memory Hierarchy and Interfacing for Indian Rail Ticketing Servers
> **Course:** Computer Organization and Architecture (COA)
> **Status:** **Phases 1–6 Completed & Verified** (`Full COA Simulation Suite`, `Light SaaS 11-Route Redesign`, `Cinematic Train`, `20-Hub India Network`, `Pytest`, `Vitest`, `Playwright E2E`, `Windows PowerShell Scripts`, and `Complete Documentation`).

---

## 1. Reconciliation Baseline & Architectural Decisions

### 1.1 Preserved Phase 1 Foundation (Source of Truth)
Phase 1 files, SQLite schema, and automated tests are **locked and preserved**:
- **Backend (`backend/`):** `app/core/config.py`, `app/db/database.py` (`sqlite3` with `experiments`, `experiment_results`, `hub_metrics`), `app/db/repository.py`, `app/models/experiment.py`, `app/schemas/*`, `app/simulator/workload/*` (`10` hubs, deterministic SHA-256 traced generator), `app/api/v1/endpoints/{health,workload,experiments}.py`, `app/main.py` (`/ws/simulation`), and `14` passing `pytest` tests.
- **Frontend (`frontend/`):** React 19 + TypeScript 7 + Vite 8 shell, `src/api/client.ts`, `src/api/wsClient.ts`, `src/types/api.ts`, `src/components/layout/`, `src/features/network-map/HubNetworkPreview.tsx`, `CommandOverviewPage.tsx`, `ExperimentsPage.tsx`.

### 1.2 Conflicts Resolved (Master Spec vs. Phase 1)
1. **Phase Ordering:** Preserves the **6-phase implementation order** while mapping all 8 Master Prompt workstreams cleanly into Phases 2–6.
2. **Primary Visual Theme:** Phase 1 bootstrapped with a dark slate theme. Per Master Spec Part 4, Phase 5 (and new Phase 2–4 lab UIs) will transition the primary dashboard shell to the **light SaaS railway theme** (`#F5F7FC` background, `#FFFFFF` cards, `#15243A` Railway Navy, `#303C80` Deep Indigo, `#3978F6` Electric Blue, `#12B8A6` Teal, `#25B887` Emerald, `#F5A623` Saffron, `#FF765E` Coral, `#8B6CEF` Violet), while keeping the **India Railway Map & Cinematic Train Hero** on a cinematic dark `#15243A` canvas.
3. **API Routes & Directory Paths:** Phase 1 uses `app/api/v1/endpoints/` and `app/db/`. All existing Phase 1 routes (`/api/v1/health`, `/api/v1/meta`, `/api/v1/workload/*`, `/api/v1/experiments/*`) remain intact; Master Spec endpoints (`/api/v1/config/defaults`, `/api/v1/network`, `/api/v1/workloads/generate`, `/api/v1/simulations/*`, `/api/v1/cache/simulate`, `/api/v1/memory/simulate`, `/api/v1/arithmetic/calculate`, `/api/v1/io/compare`, `/api/v1/parallel/simulate`) will be added alongside them in Phases 2–4.
4. **Persistence Engine:** Phase 1 uses native `sqlite3` (`backend/app/db/`) rather than SQLAlchemy. To avoid overwriting working Phase 1 schema/tests, `sqlite3` remains the persistence layer across all phases.
5. **Frontend Libraries Added in Phase 2–5:** Install `react-router-dom`, `lucide-react`, `recharts`, `motion` (Framer Motion), `tailwindcss` (v4 Vite plugin or PostCSS), plus `vitest`, `@testing-library/react`, and `playwright` in Phase 6.
6. **Simulation Defaults (Part 15 Alignment):** Phase 1 `schemas/coa.py` used preliminary defaults (32 KB L1, 64B L1 block, 32 frames). Phases 2–4 will align defaults with the COA report (16 KB 4-way 32B L1, 256 KB 8-way 64B L2, 1-cycle L1 hit, `8 + B/16` L2 latency, `80 + B/4` RAM latency, 4 KB page, 64 frames, 16 TLB entries, Peak Zipf 2,000-train workload, 200,000 accesses, seed 42, 10% serial fraction) via `/api/v1/config/defaults` without breaking Phase 1 schema validation tests.

### 1.3 Explicitly Out of Scope
- Real-time official Indian Railways data, live train running feeds, or official reservation APIs (must show label: `"Illustrative railway network — simulated routes, not live railway operations."`).
- Railway operational management features (timetabling/scheduling, crew/loco allocation, Kavach/ATP signaling, operational disruption recovery).

---

## 2. Reconciled COA Module Specifications & Formulas

### Module 1: Cache Memory Hierarchy (`backend/app/simulator/cache/`)
- **Hierarchy:** Private L1 caches (per thread/core) + Shared L2 cache + Main Memory (RAM).
- **Mapping:** Direct Mapped, Set Associative (2/4/8-way, etc.), Fully Associative.
- **Replacement:** `FIFO`, `LRU`, `RANDOM` (seeded for deterministic reproducibility).
- **Write Policies:** `WRITE_THROUGH`, `WRITE_BACK` (dirty-bit tracking & write-back on eviction).
- **32-bit Address Decomposition:**
  - $\text{Blocks} = \text{CacheSize} / \text{BlockSize}$, $\text{Sets} = \text{Blocks} / \text{Associativity}$
  - $\text{OffsetBits} = \log_2(\text{BlockSize})$, $\text{IndexBits} = \log_2(\text{Sets})$, $\text{TagBits} = 32 - \text{IndexBits} - \text{OffsetBits}$
  - Strict validation rejecting non-powers-of-2 and impossible associativity values.
- **Report Defaults & Formulas:**
  - $T_{\text{L1}} = 1$ cycle; $T_{\text{L2}} = 8 + B_{\text{L2}}/16$ cycles; $T_{\text{RAM}} = 80 + B_{\text{L2}}/4$ cycles.
  - $\text{AMAT} = T_{\text{L1}} + \text{MR}_{\text{L1}} \times \left(T_{\text{L2}} + \text{MR}_{\text{L2,local}} \times T_{\text{RAM}}\right)$
  - $\text{CPI} = \text{BaseCPI} + (\text{Memory accesses per instruction}) \times (\text{AMAT} - T_{\text{L1}})$

### Module 2: Virtual Memory & TLB (`backend/app/simulator/virtual_memory/`)
- **Features:** 32-bit VA → PA translation preserving `Page Offset`, Page Table (`VPN → PFN`), configurable TLB (`FIFO` / `LRU` replacement), physical frames (`64` default), page fault handling, and `FIFO` / `LRU` page replacement.
- **Integration Rule (No Double-Counting):** VM computes translation & page-fault penalties (`TLB hit`, `Page Table walk`, `Page fault`), then passes resulting physical addresses to the physical Cache hierarchy without double-counting RAM access penalties.
- **Outputs:** TLB hits/misses/hit ratio, page faults/rate, frame evictions, replacement history, and Effective Memory Access Time (EMAT).

### Module 3: IEEE 754 Arithmetic (`backend/app/simulator/floating_point/`)
- **Engine:** Uses Python `struct` (`>f` / `<f`) for 32-bit IEEE 754 `float32` representation: 1-bit Sign, 8-bit Exponent (Bias 127), 23-bit Fraction/Mantissa, binary & hex representations.
- **Interactive Railway Fare Calculator (Illustrative Demo Assumptions):**
  - Default inputs: Base fare `₹1245.50`, GST `5%`, Tatkal surcharge `30%`, Cancellation charge `25%` (clearly labelled as demonstration assumptions, not official IRCTC/IR charges).
  - Computes: GST amount, Tatkal surcharge, Total payable, Cancellation deduction, Refund value, plus multi-booking accumulation drift (`float32` vs high-precision `Decimal` reference, absolute error, overflow/underflow/negative/invalid input guards).

### Module 4: I/O Interfacing & DMA (`backend/app/simulator/io_controller/`)
- **Three Modes:** Programmed I/O (polling), Interrupt-Driven I/O (ISR overhead), and DMA (**Burst DMA** & **Cycle-Stealing DMA**).
- **Documented Report Defaults:**
  - Block size: `4 KB`, Word size: `4 bytes` (`1,024` words/block)
  - Device delivery rate: `1 word / 100 cycles`
  - ISR overhead: `44 CPU cycles / word`
  - DMA setup + completion interrupt overhead: `300 cycles`
  - Cycle stealing: `1 bus cycle / word`
- **Outputs:** Total elapsed transfer cycles, CPU busy cycles, interrupt overhead, bus contention cycles (clearly separated from CPU execution time), CPU utilization, CPU cycles saved, and relative efficiency.

### Module 5: Parallel Processing (`backend/app/simulator/parallel/`)
- **Threads:** `1`, `2`, `4`, `8` concurrent booking threads with **private L1 caches** and **shared L2 cache + RAM**, deterministic interleaving, and shared-cache contention modeling.
- **Theoretical vs. Simulated Speed-up (Amdahl's Law):**
  $$\text{Speed-up}(N) = \frac{1}{(1 - f) + \frac{f}{N}}, \quad f_{\text{serial}} = 0.10\text{ (default)}$$
  - Wait note: using standard Amdahl notation where serial fraction $s = 0.10$ ($p = 0.90$ parallelizable): $S(N) = \frac{1}{s + (1-s)/N}$ — both the formula and 10% serial work default will be explicitly documented in `docs/SIMULATION_FORMULAS.md`.

### Module 6: Workload Extensions & Performance Analytics (`workload/` + `metrics/`)
- **Workload Modes (Phase 4/2 enhancement preserving Phase 1):** Add `Normal` and `Peak` modes alongside existing patterns, supporting seat-map queries, PNR enquiries, ticket bookings, fare table lookups, and refunds across `2,000` trains using a **Zipf-like popularity distribution** (top `10%` hot trains receive `71.9%` of seat-map requests) and configurable access counts up to `200,000+` accesses.
- **Analytics:** Aggregated hit/miss ratios, AMAT, CPI breakdown, TLB/page-fault stats, I/O comparison, parallel speedup curves, and multi-experiment comparison.

---

## 3. Six-Phase Implementation Roadmap

### Phase 1: Foundation, SQLite, Schemas, Workload Generator & App Shell — **COMPLETED**
- Preserved intact (`14/14` backend tests passing, `tsc -b && vite build` passing).

### Phase 2: Cache Memory Hierarchy & Virtual Memory Labs (Modules 1 & 2) — **COMPLETED**
- **Frontend Stack Setup:** Installed `lucide-react` and `recharts` (`motion`, `react-router-dom`, and `tailwindcss` remain scheduled for Phase 5's 10-page light-theme redesign).
- **Backend:**
  - Implemented `backend/app/simulator/cache/simulator.py` (L1/L2/RAM, Direct/Set/Fully-Associative, FIFO/LRU/deterministic RANDOM, Write-Through/Write-Back, dirty-bit eviction, private-L1/shared-L2 support, 32-bit TAG/INDEX/OFFSET, AMAT & CPI).
  - Implemented `backend/app/simulator/virtual_memory/simulator.py` and `backend/app/services/memory_pipeline.py` (VA→PA translation, offset preservation, TLB + replacement, Page Table, page faults, FIFO/LRU page replacement, EMAT, and clean VA→PA→Cache integration).
  - Added `/api/v1/config/defaults`, `/api/v1/cache/simulate`, `/api/v1/cache/compare`, `/api/v1/virtual-memory/simulate`, `/api/v1/memory/simulate`, `/api/v1/virtual-memory/compare`, and `/api/v1/memory-pipeline/simulate`, persisting runs to SQLite.
- **Frontend:**
  - Built reusable Recharts wrappers (`COABarChart`, `COADonutBreakdown`) under `frontend/src/components/charts/`.
  - Built **Cache Memory Lab (`CacheMemoryLabPage`)** and **Virtual Memory Lab (`VirtualMemoryLabPage`)**.
- **Verification (TDD):** 28/28 `pytest` tests passing + `tsc -b && vite build` passing.

### Phase 3: IEEE 754 Arithmetic & I/O Interfacing Labs (Modules 3 & 4) — **COMPLETED**
- **Backend:**
  - Implemented `backend/app/simulator/floating_point/simulator.py` using `struct` (`>f`/`>I`), supporting quantized binary32 fare/GST/Tatkal/cancellation calculations (`₹1245.50` default demo), batch accumulation drift vs `Decimal`, special values (`0`, `-0`, subnormal, `inf`, `nan`), and overflow/underflow/validation guards (`/api/v1/arithmetic/calculate`, `/api/v1/floating-point/simulate`, `/api/v1/arithmetic/inspect`).
  - Implemented `backend/app/simulator/io_controller/simulator.py` modeling PIO, Interrupt-Driven I/O (`44` cycles/word ISR), Burst DMA, and Cycle-Stealing DMA (`300` setup/completion, `1` bus cycle/word) (`/api/v1/io/simulate`, `/api/v1/io/compare`).
- **Frontend:**
  - Built **IEEE 754 Fare Lab (`IEEE754FareLabPage`)** and **I/O Interfacing & DMA Lab (`IOInterfacingLabPage`)**.
- **Verification (TDD):** 42/42 `pytest` tests passing + `tsc -b && vite build` passing.

### Phase 4: Parallel Processing, Workload Zipf Upgrade & Performance Analytics (Modules 5 & 6) — **COMPLETED**
- **Backend:**
  - Extended `backend/app/simulator/workload/generator.py` with `Normal` / `Peak` Zipf (`2,000` trains, top `10%` → `71.9%` hot share, 5 ticketing ops, `200,000`-access support, `/api/v1/workloads/generate`) preserving all Phase 1 tests.
  - Implemented `backend/app/simulator/parallel/simulator.py` + `CacheHierarchySimulator.simulate_multicore` (`1/2/4/8` cores, independent private L1s with write invalidation coherence + shared L2, deterministic interleaving, Amdahl's Law vs measured speedup, `/api/v1/parallel/simulate`).
  - Implemented `backend/app/simulator/metrics/analytics.py` & `backend/app/services/simulation_runner.py` (`/api/v1/simulations/run`, `/api/v1/simulations/jobs/*`, `/api/v1/simulations/compare`, `/api/v1/analytics/overview`, `/api/v1/analytics/sweeps`, `/api/v1/experiments/export/csv`, `/api/v1/experiments/{id}/export`).
- **Frontend:**
  - Built reusable `COALineChart`, **Parallel Processing Lab (`ParallelProcessingLabPage`)**, and **Performance Analytics Dashboard (`PerformanceAnalyticsPage`)** with 8 comparative chart views, background job runner, SQLite comparison, CSV export, and printable summary.
- **Verification (TDD):** 60/60 `pytest` tests passing + `tsc -b && vite build` passing.

### Phase 5: Light-Theme Brand Redesign, Cinematic Hero Train & 20-Hub India Network — **COMPLETED**
- **Light SaaS Design System & Reconciled 11-Page Navigation (`react-router-dom`):**
  - Apply Master Spec Part 4 light palette (`#F5F7FC` canvas, `#FFFFFF` cards, `#15243A` Railway Navy, `#303C80`, `#3978F6`, `#12B8A6`, `#25B887`, `#F5A623`, `#FF765E`, `#8B6CEF`) across all **11 distinct application routes** (reconciling the original spec's stated 10-page headline with its 11 distinct functional destinations so Performance Analytics, Workload Generator, Experiments & Results, and About Project each retain dedicated non-duplicate pages, plus `*` 404 fallback):
    1. `/` — Overview Dashboard
    2. `/network` — India Railway Network
    3. `/cache` — Cache Memory Lab
    4. `/virtual-memory` — Virtual Memory Lab
    5. `/arithmetic` — IEEE 754 Fare Arithmetic Lab
    6. `/io` — I/O Interfacing and DMA Lab
    7. `/parallel` — Parallel Processing Lab
    8. `/analytics` — Performance Analytics
    9. `/workload` — Workload Generator
    10. `/experiments` — Experiments & Results
    11. `/about` — About Project
- **Cinematic Animated Passenger Train Hero (`frontend/src/components/railway/`):**
  - Multi-coach SVG + Motion Indian passenger locomotive & coaches, **rotating spoked wheels**, tracks/sleepers, animated headlight/lighting, moving parallax background, `prefers-reduced-motion` support, and pause/resume/speed controls.
- **20-Hub Interactive India Railway Network (`/api/v1/network`):**
  - Expand schematic topology to all **20 hubs** (New Delhi, Mumbai, Chennai, Kolkata, Bengaluru, Hyderabad, Ahmedabad, Pune, Jaipur, Lucknow, Bhopal, Nagpur, Patna, Guwahati, Bhubaneswar, Visakhapatnam, Kochi, Thiruvananthapuram, Varanasi, Jammu) with **6 regional route colours**, zoom & pan, searchable stations, animated train markers with staggered speeds & tooltips, graph connectivity test, and disclaimer `"Illustrative railway network — simulated routes, not live railway operations."`
- **Overview Dashboard:** 8 top KPI cards + main interactive visualizations wired strictly to Python simulation results (plus clearly labelled deterministic sample/demo state when no run is active).

### Phase 6: QA (Vitest + Playwright + Pytest), Documentation & Windows Scripts — **COMPLETED**
- **Automated Tests:**
  - Backend: Full `pytest -v` covering all 25 backend test categories in Master Spec Part 20.
  - Frontend: `vitest` + `@testing-library/react` suite + `tsc -b` + `vite build`.
  - Browser E2E: `Playwright` verification of dashboard, India map, train animation, navigation, simulation execution, SQLite persistence, and mobile responsiveness.
- **Documentation (`docs/` & `README.md`):**
  - `README.md`, `docs/ARCHITECTURE.md`, `docs/MODULE_DOCUMENTATION.md`, `docs/API_DOCUMENTATION.md`, `docs/SIMULATION_FORMULAS.md`, `docs/USER_GUIDE.md`, and `.env.example`.
- **Windows Setup & Dev Scripts (`scripts/`):**
  - `scripts/setup.ps1` (verifies Python/Node, creates `.venv`, installs backend & frontend deps using `npm.cmd`, initializes SQLite).
  - `scripts/start-dev.ps1` (launches backend `:8000` and frontend `:5173` in separate PowerShell processes and prints URLs including `/docs`).
