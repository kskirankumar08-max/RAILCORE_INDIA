# RAILCORE INDIA — REST & WebSocket API Documentation

All HTTP endpoints are mounted under `/api/v1` (interactive OpenAPI docs at `http://localhost:8000/docs` and ReDoc at `http://localhost:8000/redoc`).

---

## 1. Health, Metadata & Defaults

| Method & Path | Description | Response Schema |
|---|---|---|
| `GET /api/v1/health` | Service status & SQLite table availability (`experiments` check) | `HealthResponse` (`status`, `db_status`, `version`, `db_path`) |
| `GET /api/v1/meta` | Project metadata, `current_phase`, and 6 module descriptors | `MetaResponse` |
| `GET /api/v1/config/defaults` | Authoritative COA report defaults for workload, cache, VM, IEEE 754, I/O, and parallel modules | JSON object (`workload`, `cache`, `virtual_memory`, `vm`, `floating_point`, `io`, `parallel`) |
| `WS /ws/simulation` | WebSocket heartbeat (`{"type": "ping"}` → `{"type": "pong", "status": "ready"}`) | JSON message |

---

## 2. Network Topology & Workloads

| Method & Path | Description | Request / Response |
|---|---|---|
| `GET /api/v1/workload/topology` | Connected 20-hub, 29-edge (6-colour), 17-train Indian simulation topology | `NetworkTopologyResponse` |
| `GET /api/v1/network` | Alias for `/api/v1/workload/topology` | `NetworkTopologyResponse` |
| `POST /api/v1/workload/generate` | Deterministic booking, memory (`READ`/`WRITE`), fare, and I/O generator with full-trace SHA-256 `trace_digest` | Body: `WorkloadGenerateRequest` → `WorkloadTraceResponse` |
| `POST /api/v1/workloads/generate` | Alias for `/api/v1/workload/generate` (supports `normal`, `peak`, `tatkal_burst`, `mixed`, `sequential_scan`, `random_pnr`) | Body: `WorkloadGenerateRequest` → `WorkloadTraceResponse` |

---

## 3. Module 1 & 2 — Cache Memory, Virtual Memory & Integrated Pipeline

| Method & Path | Description | Request / Response |
|---|---|---|
| `POST /api/v1/cache/simulate` | Simulate private/shared L1 + shared L2 + RAM with 32-bit Tag/Index/Offset trace | Body: `CacheSimulationRequest` → `CacheSimulationResult` |
| `POST /api/v1/cache/compare` | Sweep multiple cache configurations against identical deterministic trace | Body: `CacheComparisonRequest` → `CacheComparisonResponse` |
| `POST /api/v1/virtual-memory/simulate` | Simulate 32-bit VA→PA translation, TLB, page table, and FIFO/LRU page replacement | Body: `VirtualMemoryRequest` → `VirtualMemoryResult` |
| `POST /api/v1/memory/simulate` | Alias for `/api/v1/virtual-memory/simulate` | Body: `VirtualMemoryRequest` → `VirtualMemoryResult` |
| `POST /api/v1/virtual-memory/compare` | Compare FIFO vs LRU page replacement on identical virtual trace | Body: `VirtualMemoryRequest` → `VirtualMemoryComparisonResponse` |
| `POST /api/v1/memory-pipeline/simulate` | Run VA→PA translation cleanly into physical L1/L2 cache simulation | Body: `MemoryPipelineRequest` → `MemoryPipelineResult` |

---

## 4. Module 3 & 4 — IEEE 754 Arithmetic & I/O Interfacing

| Method & Path | Description | Request / Response |
|---|---|---|
| `POST /api/v1/arithmetic/calculate` | Quantized binary32 vs 50-digit Decimal fare/GST/Tatkal/cancellation & batch drift | Body: `ArithmeticCalculateRequest` → `ArithmeticCalculateResult` |
| `POST /api/v1/floating-point/simulate` | Alias for `/api/v1/arithmetic/calculate` | Body: `ArithmeticCalculateRequest` → `ArithmeticCalculateResult` |
| `GET /api/v1/arithmetic/inspect?value=<float>` | Inspect Sign, 8-bit Exponent, 23-bit Mantissa, hex, and special class (`zero`, `negative zero`, `subnormal`, `infinity`, `nan`) | Query `value` → `IEEE754Breakdown` |
| `POST /api/v1/io/simulate` | Simulate a single I/O mode (`programmed_io`, `interrupt_driven`, `dma_cycle_stealing`, `dma_burst`) | Body: `IOSimulateRequest` → `IOModeMetrics` |
| `POST /api/v1/io/compare` | Compare all 4 I/O modes across byte sizes + return CPU efficiency winner & rationale | Body: `IOSimulateRequest` → `IOComparisonResponse` |

---

## 5. Module 5 & 6 — Parallel Processing, Unified Runner & Analytics

| Method & Path | Description | Request / Response |
|---|---|---|
| `POST /api/v1/parallel/simulate` | Run 1/2/4/8-core private L1 + rotating shared L2 scaling & Amdahl comparison | Body: `ParallelRequest` → `ParallelResult` |
| `POST /api/v1/simulations/run` | Run synchronous 6-module unified simulation honoring `io_mode` with reconciled `cycle_breakdown` | Body: `UnifiedSimulationRequest` → `UnifiedSimulationResult` |
| `POST /api/v1/simulations/jobs` | Enqueue async background unified simulation (`HTTP 202 Accepted`) | Body: `UnifiedSimulationRequest` → `SimulationJobStatus` |
| `GET /api/v1/simulations/jobs/{job_id}` | Poll background job state (`queued`, `running`, `committing`, `completed`, `cancelled`, `failed`) | `SimulationJobStatus` (or `404`) |
| `POST /api/v1/simulations/jobs/{job_id}/cancel` | Cooperatively cancel queued/running job before DB commit; returns `completed` unchanged if already committed | `SimulationJobStatus` (or `404`) |
| `GET /api/v1/simulations` | Alias listing persisted experiments (optional `?module=`) | `ExperimentListResponse` |
| `POST /api/v1/simulations/compare` | Compare multiple persisted SQLite experiments side by side | Body: `ExperimentCompareRequest` → `{count, items}` |
| `GET /api/v1/simulations/{experiment_id}` | Alias returning detailed experiment + results + hub metrics | `ExperimentDetailResponse` (or `404`) |
| `GET /api/v1/analytics/overview` | Aggregate KPIs across SQLite experiments (`avg_l1_hit_ratio`, etc., `null` when empty) | `AnalyticsOverviewResponse` |
| `POST /api/v1/analytics/sweeps` | Execute 8 comparative parameter sweep charts for the Analytics UI | Body: `WorkloadConfig` → `AnalyticsEightChartsResponse` |

---

## 6. SQLite Experiment History & Exports

| Method & Path | Description | Response / Status |
|---|---|---|
| `POST /api/v1/experiments` | Create manual experiment record | `201 Created` (`ExperimentResponse`) |
| `GET /api/v1/experiments` | Paginated experiment list (`?limit=&offset=&module=`) | `ExperimentListResponse` |
| `GET /api/v1/experiments/export/csv` | Export all persisted experiments as RFC-4180 escaped `text/csv` | `200 OK` (`Content-Disposition: attachment`) |
| `GET /api/v1/experiments/{id}/export?format=csv\|json` | Export single persisted experiment as CSV or JSON (`format` validated) | `200 OK` or `400`/`404` |
| `GET /api/v1/experiments/{id}` | Retrieve experiment details, `experiment_results`, and `hub_metrics` | `ExperimentDetailResponse` or `404` |
| `DELETE /api/v1/experiments/{id}` | Delete experiment and cascade-delete result & hub rows | `204 No Content` or `404` |

---

## 7. Validation & Error Responses
- Invalid sizes, non-power-of-two cache parameters, non-finite inputs where forbidden, invalid thread counts (must be `1, 2, 4, or 8`), or bad enum fields return `HTTP 422 Unprocessable Entity` from FastAPI / Pydantic v2.
- Missing experiments, simulation details, or job IDs return `HTTP 404 Not Found` with `{"detail": "..."}`.
