# RAILCORE INDIA — Simulation Formulas & Timing Assumptions

Every equation below matches the active Python implementation in `backend/app/simulator/` and `backend/app/services/`. Theoretical equations and modelled hybrid metrics are explicitly separated.

---

## 1. Cache Memory Hierarchy (`simulator/cache/simulator.py`)

### 1.1 32-Bit Address Decomposition
For capacity $C$ (bytes), block size $B$ (bytes, power of 2), and associativity $A$ ($1$ for direct-mapped, $A = \text{Blocks}$ for fully associative, $1 < A < \text{Blocks}$ for set-associative):

$$\text{Blocks} = \frac{C}{B}, \quad \text{Sets} = \frac{\text{Blocks}}{A}$$

$$\text{OffsetBits} = \log_2(B), \quad \text{IndexBits} = \log_2(\text{Sets}), \quad \text{TagBits} = 32 - \text{IndexBits} - \text{OffsetBits}$$

### 1.2 Default Report Latencies (`schemas/coa.py`, `api/v1/endpoints/health.py`)
- $T_{\text{L1}} = 1\text{ cycle}$ (16 KB, 32 B block, 4-way, LRU, Write-Back)
- $T_{\text{L2}} = 8 + \frac{B_{\text{L2}}}{16} = 12\text{ cycles}$ for $B_{\text{L2}} = 64\text{ B}$ (256 KB, 64 B block, 8-way, LRU, Write-Back)
- $T_{\text{RAM}} = 80 + \frac{B_{\text{L2}}}{4} = 96\text{ cycles}$

### 1.3 Multi-Level AMAT & Estimated CPI
$$\text{MR}_{\text{L1}} = \frac{\text{Misses}_{\text{L1}}}{\text{TotalAccesses}}, \quad \text{MR}_{\text{L2,local}} = \frac{\text{Misses}_{\text{L2}}}{\text{Hits}_{\text{L2}} + \text{Misses}_{\text{L2}}}$$

$$\text{AMAT} = T_{\text{L1}} + \text{MR}_{\text{L1}} \times \left(T_{\text{L2}} + \text{MR}_{\text{L2,local}} \times T_{\text{RAM}}\right)$$

$$\text{Estimated CPI} = \text{BaseCPI} + \left(\text{MemAccessesPerInstruction}\right) \times \max\left(0, \text{AMAT} - T_{\text{L1}}\right)$$

*Write Policies:* Write-allocate is used on misses. Write-Back tracks a per-block dirty bit and incurs downstream write-back latency on dirty eviction (and in multi-core mode, on dirty peer L1 coherence invalidation). Write-Through forwards every write immediately to the lower memory level.

---

## 2. Virtual Memory & TLB (`simulator/virtual_memory/simulator.py`)

For 32-bit virtual addresses with power-of-2 page size $P$ (default `4096` bytes, 16 TLB entries, 64 physical frames):

$$\text{OffsetBits} = \log_2(P), \quad \text{VPN} = \lfloor \text{VA} / P \rfloor, \quad \text{Offset} = \text{VA} \bmod P$$

$$\text{PA} = (\text{PFN} \ll \text{OffsetBits}) \mid \text{Offset}$$

Page-offset bits are preserved identically from VA to PA.

### Translation & Paging Penalty Accounting
- **TLB Hit:** $T_{\text{TLB}}$ cycles (default `1` cycle).
- **TLB Miss & Page Table Hit:** $T_{\text{TLB}} + T_{\text{walk}}$ cycles (default `1 + 20 = 21` cycles).
- **TLB Miss & Page Fault:** $T_{\text{TLB}} + T_{\text{walk}} + T_{\text{fault}}$ cycles (default `1 + 20 + 2500 = 2521` cycles), allocating a free frame or evicting a resident frame via FIFO/LRU and shooting down any evicted VPN from the TLB.

$$\text{EMAT}_{\text{VM}} = \frac{\text{TotalVMStallCycles}}{\text{TotalTranslations}}$$

*No Double-Counting Rule:* `VirtualMemorySimulator` computes strictly address translation and paging overhead; `memory_pipeline.py` passes the translated physical addresses to `CacheHierarchySimulator` so data cache/RAM access latency is billed once by the cache simulator.

---

## 3. IEEE 754 Single-Precision Arithmetic (`simulator/floating_point/simulator.py`)

Uses IEEE 754 binary32 encoding/decoding via Python `struct.Struct(">f")` / `struct.Struct(">I")`:
- **Bit Layout:** `1` Sign bit $s$, `8` Biased Exponent bits $E$ (bias $127$), `23` Mantissa bits $f$.
- **Normal Value:** $(-1)^s \times 2^{E - 127} \times (1 + f / 2^{23})$ for $1 \le E \le 254$.
- **Subnormal Value:** $(-1)^s \times 2^{-126} \times (f / 2^{23})$ for $E = 0, f \neq 0$.
- **Specials:** $\pm 0$ ($E=0, f=0$), $\pm\infty$ ($E=255, f=0$), `NaN` ($E=255, f \neq 0$).

Quantized arithmetic helpers (`f32_add`, `f32_sub`, `f32_mul`, `f32_div`) round operands and every intermediate result to binary32, then measure absolute and relative error against exact 50-digit `Decimal` calculation for demonstration railway fares (`₹1245.50` base, `5%` GST, `30%` Tatkal, `25%` cancellation, and sequential batch summation over $N$ bookings).

---

## 4. I/O Interfacing & DMA (`simulator/io_controller/simulator.py`)

Let $W = \lfloor \text{TransferBytes} / \text{WordBytes} \rfloor$ (default `4096 / 4 = 1024` words), $D = \text{device\_cycles\_per\_word}$ (`100`), $S_{\text{cpu}} = \text{cpu\_setup\_cycles}$ (`0`), $I = \text{isr\_overhead\_cycles\_per\_word}$ (`44`), $K_{\text{dma}} = \text{dma\_setup\_completion\_cycles}$ (`300`), and $B_{\text{steal}} = \text{dma\_cycle\_steal\_cycles\_per\_word}$ (`1`).

| Mode | CPU Busy Cycles | Bus Contention Cycles | Total Elapsed Transfer Cycles |
|---|---|---|---|
| **Programmed I/O** | $S_{\text{cpu}} + W \cdot D$ | $0$ | $S_{\text{cpu}} + W \cdot D$ |
| **Interrupt-Driven** | $S_{\text{cpu}} + W \cdot I$ | $0$ | $S_{\text{cpu}} + W \cdot \max(D, I)$ |
| **DMA (Cycle Stealing)** | $S_{\text{cpu}} + K_{\text{dma}}$ | $W \cdot B_{\text{steal}}$ | $S_{\text{cpu}} + K_{\text{dma}} + W \cdot \max(D, B_{\text{steal}})$ |
| **DMA (Burst)** | $S_{\text{cpu}} + K_{\text{dma}}$ | $W \cdot B_{\text{steal}}$ | $S_{\text{cpu}} + K_{\text{dma}} + W \cdot D + W \cdot B_{\text{steal}}$ |

$$\text{UsefulCPU} = \max(0, \text{TotalTransferCycles} - \text{CPUBusy} - \text{BusContention})$$

$$\text{CPUAvailability}(\%) = \frac{\text{UsefulCPU}}{\text{TotalTransferCycles}} \times 100$$

*Winner Ranking Rule (`compare_all`):* Modes are ranked deterministically by `(cpu_busy_cycles, bus_contention_cycles, total_transfer_cycles)` ascending so tiny transfers where ISR overhead is below DMA setup+completion select Interrupt-Driven I/O without inflation from slow transfer intervals.

---

## 5. Parallel Processing & Multi-Core Cache (`simulator/parallel/simulator.py`)

### 5.1 Theoretical Amdahl's Law
For serial fraction $s = \text{critical\_section\_fraction}$ (`0.10` default) and parallelizable fraction $P = 1 - s$ (`0.90`):

$$S_{\text{Amdahl}}(N) = \frac{1}{(1 - P) + \frac{P}{N}}, \quad E_{\text{Amdahl}}(N) = \frac{S_{\text{Amdahl}}(N)}{N} \times 100\%$$

### 5.2 Modelled Multi-Core Execution Cycles
`ParallelProcessingSimulator` explicitly labels its scaling curve as a **hybrid trace-simulated cache/coherence + analytical Amdahl weighting model** (not a discrete-event execution simulator):
- Bookings are mapped round-robin across $N \in \{1, 2, 4, 8\}$ cores, each with an independent private L1 cache and one shared L2 + RAM.
- Shared L2 port arbitration rotates round-robin per round: `cid = (round_idx + offset) % N`, charging contention penalty $2 \times (\text{ports\_used} - 1)$ when multiple cores probe L2 in the same window.
- On a write, peer private L1 lines are snooped and invalidated; dirty peer lines under write-back flush to shared L2 before invalidation (`coherence_dirty_writebacks`) and charge `coherence_penalty_cycles` (`18` default) once per invalidated peer copy.
- For each core $i$: $C_{\text{core},i} = \text{round}(\text{Inst}_i \times \text{BaseCPI}) + \text{MemStall}_i$.
- For $N > 1$:
  $$T_{\text{model}}(N) = \text{round}\!\left(s \sum_i C_{\text{core},i} + P \max_i C_{\text{core},i} + (N - 1) \cdot T_{\text{barrier}}\right)$$
  $$\text{Modelled Speedup}(N) = \frac{T_{\text{model}}(1)}{T_{\text{model}}(N)}, \quad \text{Modelled Efficiency}(N) = \frac{\text{Modelled Speedup}(N)}{N} \times 100\%$$

---

## 6. Unified 6-Module Cycle & CPI Reconciliation (`services/simulation_runner.py`)

In `run_unified_simulation`, every CPU cycle in `total_cpu_cycles` equals the exact sum of the five non-overlapping `cycle_breakdown` components:

$$\text{TotalCPUCycles} = C_{\text{compute}} + C_{\text{cache\_stall}} + C_{\text{vm\_stall}} + C_{\text{io\_cpu}} + C_{\text{coherence}}$$

where:
- $C_{\text{compute}} = \text{round}(\text{EstInstructions} \times \text{BaseCPI})$, $\text{EstInstructions} = \text{len(trace)} / \text{MemAccessesPerInst}$
- $C_{\text{cache\_stall}} = \text{round}(\text{len(trace)} \times \max(0, \text{AMAT} - T_{\text{L1}}))$
- $C_{\text{vm\_stall}} = \text{TotalVMStallCycles}$
- $C_{\text{io\_cpu}} = \text{CPUBusy}_{\text{selected\_mode}} + \text{BusContention}_{\text{selected\_mode}}$ (excluding overlapped device wait time; full transfer elapsed cycles reported separately in `io_elapsed_transfer_cycles`)
- $C_{\text{coherence}} = \text{Invalidations} \cdot T_{\text{coh}} + \text{DirtyCoherenceWB} \cdot T_{\text{L2}}$
- $\text{EffectiveCPI} = \text{TotalCPUCycles} / \text{EstInstructions}$
