# RAILCORE INDIA — Six COA Modules Documentation

Each COA module executes a genuine Python simulation engine under `backend/app/simulator/`.

---

## Module 1: Cache Memory Hierarchy (`backend/app/simulator/cache/simulator.py`)

- **Purpose:** Evaluate 2-level CPU cache behavior (private or shared L1 + shared L2 + Main RAM) on deterministic ticketing traces.
- **Inputs:** `CacheConfig` (`size_kb`, `block_size_bytes`, `associativity`, `mapping_policy`, `replacement_policy`, `write_policy`, `hit_latency_cycles` for L1 & L2, `ram_latency_cycles`, `base_cpi`, `mem_accesses_per_instruction`, `private_l1_per_thread`, `random_seed`) + `WorkloadConfig`.
- **Outputs:** `l1` and `l2` geometry (`num_blocks`, `num_sets`, `offset_bits`, `index_bits`, `tag_bits`), hits/misses/hit ratio/miss ratio, `evictions`, `write_backs`, `write_through_writes`, `ram_accesses`, `amat_cycles`, `estimated_cpi`, `total_stall_cycles`, `total_execution_cycles`, and step-by-step `trace_sample`.
- **Algorithms:** Direct Mapped (`assoc=1`), Set Associative (`1 < assoc < num_blocks`), Fully Associative (`assoc=num_blocks`); `FIFO`, `LRU` (`OrderedDict.move_to_end`), seeded `RANDOM`; `WRITE_THROUGH` and `WRITE_BACK` with dirty bit tracking on eviction and write-allocate on miss.
- **Assumptions & Limitations:** Assumes uniform latency within each memory hierarchy level and write-allocate on cache misses; models single unified L1/L2 (not split I-cache/D-cache).
- **Demo:** Open `/cache`, select a preset or configure L1/L2 geometry, click **Run Cache Simulation** or **Compare Mapping Policies**.

---

## Module 2: Virtual Memory & TLB (`backend/app/simulator/virtual_memory/simulator.py`)

- **Purpose:** Model 32-bit virtual-to-physical page translation, Translation Lookaside Buffer (TLB) caching, and physical frame page replacement, plus integrated VA -> PA -> Cache execution (`services/memory_pipeline.py`).
- **Inputs:** `VirtualMemoryConfig` (`page_size_bytes`, `tlb_entries`, `physical_frames`, `replacement_policy` FIFO/LRU, `tlb_replacement_policy`, `tlb_hit_cycles`, `page_table_walk_cycles`, `page_fault_penalty_cycles`).
- **Outputs:** `tlb_hits`, `tlb_misses`, `tlb_hit_ratio`, `page_table_hits`, `page_faults`, `page_fault_rate`, `frame_evictions`, `dirty_evictions`, `effective_access_time_cycles` (EMAT), snapshots of TLB / Page Table / Physical Frames, and `replacement_history`.
- **Algorithms:** Single-level page table mapping `VPN -> PFN` preserving lower `offset_bits` identically; TLB shootdown of evicted VPN on page-frame replacement.
- **Assumptions & Limitations:** Models single-level page tables (rather than 4-level radix walk) and bills strictly translation/paging cycles (cache/RAM access latencies are separated into `CacheHierarchySimulator`).
- **Demo:** Open `/virtual-memory`, adjust TLB entries or physical frames, click **Run VM Simulation**, **Compare FIFO vs LRU**, or **Run VA -> PA -> Cache**.

---

## Module 3: IEEE 754 Single-Precision Fare Arithmetic (`backend/app/simulator/floating_point/simulator.py`)

- **Purpose:** Demonstrate single-precision `float32` bit encoding and numerical drift versus exact 50-digit `Decimal` financial arithmetic.
- **Inputs:** `base_fare`, `gst_percent`, `tatkal_percent`, `cancellation_percent`, `batch_bookings`, optional scalar `inspect_value` (default demo inputs: `₹1245.50`, `5%`, `30%`, `25%`, `1,000` bookings — illustrative parameters only, not official Indian Railways tariffs).
- **Outputs:** Exact Decimal vs quantized `float32` for every stage (`Base Fare`, `GST Amount`, `Tatkal Surcharge`, `Total Payable`, `Cancellation Deduction`, `Refund Value`), `batch_abs_error`, `batch_relative_error_pct`, full 32-bit breakdown (`sign_bit`, `exponent_bits`, `exponent_biased`, `exponent_unbiased`, `mantissa_bits`, `hex_repr`, classification), plus overflow/subnormal/flush-to-zero diagnostics.
- **Assumptions & Limitations:** Quantizes every operand and binary operation individually to IEEE 754 binary32 via Python `struct.Struct(">f")`.
- **Demo:** Open `/arithmetic`, click **Evaluate binary32 Fare** or test scalar edge presets (`-0.0`, `1e-40`, `+Inf`, `NaN`).

---

## Module 4: I/O Interfacing & DMA (`backend/app/simulator/io_controller/simulator.py`)

- **Purpose:** Compare CPU overhead, bus contention, and elapsed transfer cycles across Programmed I/O, Interrupt-Driven I/O, Cycle-Stealing DMA, and Burst DMA.
- **Inputs:** `IOSimulationConfig` (`transfer_size_bytes` default `4096`, `word_size_bytes` `4`, `device_cycles_per_word` `100`, `cpu_setup_cycles` `0`, `isr_overhead_cycles_per_word` `44`, `dma_setup_completion_cycles` `300`, `dma_cycle_steal_cycles_per_word` `1`, `cpu_clock_mhz` `3000.0`).
- **Outputs:** Per-mode `total_transfer_cycles`, `cpu_busy_cycles`, `interrupt_overhead_cycles`, `dma_overhead_cycles`, `bus_contention_cycles`, `useful_cpu_cycles_available`, `cpu_cycles_saved_vs_pio`, `cpu_availability_pct`, `effective_throughput_mbps`, size scaling across `512 B`–`256 KB`, and deterministic `best_cpu_efficiency_mode`.
- **Assumptions & Limitations:** Assumes fixed per-word device delivery interval and uniform bus-steal cost without multi-channel DMA arbitration conflicts.
- **Demo:** Open `/io`, choose block size presets (`512 B` vs `64 KB`), click **Compare PIO vs Interrupt vs DMA**.

---

## Module 5: Parallel Processing & Multi-Core Cache (`backend/app/simulator/parallel/simulator.py`)

- **Purpose:** Evaluate `1, 2, 4, 8` booking cores with independent private L1 caches, shared L2 contention, write-invalidate coherence, and theoretical Amdahl's Law limits.
- **Inputs:** `ParallelConfig` (`thread_count` in `{1,2,4,8}`, `base_cpi`, `coherence_penalty_cycles` `18`, `critical_section_fraction` `0.10`, `sync_barrier_cycles_per_thread` `120`, `cpu_clock_mhz` `3000.0`).
- **Outputs:** Per-core L1 hit/miss/eviction/write-back/`coherence_invalidations`/`coherence_dirty_writebacks`/`shared_l2_contention_cycles`, shared L2 hits/misses, and 1–8 core `scaling_curve` comparing `theoretical_amdahl_speedup` vs `modelled_speedup`.
- **Assumptions & Limitations:** Simplified snoop-invalidate coherence with dirty peer L1 write-back flush to shared L2 (full MESI E/S/O transitions are not modelled); rotating round-robin L2 arbitration; hybrid analytical Amdahl weighting rather than cycle-accurate RTL core execution.
- **Demo:** Open `/parallel`, adjust `Serial Fraction (1 - P)` or `Coherence Penalty`, click **Run 1/2/4/8-Core Simulation**.

---

## Module 6: Performance Analytics (`backend/app/simulator/metrics/analytics.py`, `backend/app/services/simulation_runner.py`)

- **Purpose:** Orchestrate full 6-module runs, cooperative background jobs, 8 comparative sweep charts, SQLite KPI aggregations, side-by-side experiment comparison, and RFC-4180 CSV export.
- **Inputs:** `UnifiedSimulationRequest` (`workload`, `cache`, `vm`, `io_mode`, `parallel`, `persist`, `experiment_name`) or `WorkloadConfig` for sweeps.
- **Outputs:** Aggregated SQLite KPIs (`avg_l1_hit_ratio`, `avg_l2_hit_ratio`, `avg_tlb_hit_ratio`, `avg_amat_cycles`, `avg_effective_cpi`, `total_page_faults`, `avg_io_cpu_utilization`, `avg_parallel_speedup`), `cycle_breakdown` (`base_compute_cycles + cache_stall_cycles + vm_stall_cycles + io_cpu_cycles + coherence_stall_cycles == total_cpu_cycles`), 8 sweep charts, RFC-4180 escaped CSV exports, and printable summaries.
- **Demo:** Open `/analytics`, click **Generate All 8 Comparative Charts** or launch **Run Full 6-Module Simulation (Background)** and inspect/export runs in `/experiments`.
