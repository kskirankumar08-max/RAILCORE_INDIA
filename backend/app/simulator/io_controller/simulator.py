from app.schemas.coa import (
    IOComparisonResponse,
    IOModeMetrics,
    IOSimulationConfig,
    IOTransferSizePoint,
)
from app.schemas.common import IOMode


def _format_size_label(num_bytes: int) -> str:
    if num_bytes >= 1024 * 1024:
        return f"{num_bytes // (1024 * 1024)} MB"
    if num_bytes >= 1024:
        return f"{num_bytes // 1024} KB"
    return f"{num_bytes} B"


class IOControllerSimulator:
    """Simulates Programmed I/O, Interrupt-Driven I/O, Cycle-Stealing DMA, and Burst DMA."""

    def __init__(self, config: IOSimulationConfig) -> None:
        self.config = config

    def simulate_mode(self, mode: IOMode, *, experiment_id: str | None = None) -> IOModeMetrics:
        cfg = self.config
        word_count = cfg.transfer_size_bytes // cfg.word_size_bytes
        device_transfer_cycles = word_count * cfg.device_cycles_per_word
        pio_busy_ref = cfg.cpu_setup_cycles + device_transfer_cycles

        interrupt_overhead = 0
        dma_overhead = 0
        bus_contention = 0

        if mode == IOMode.PROGRAMMED_IO:
            label = "Programmed I/O (Polling)"
            total_cycles = pio_busy_ref
            cpu_busy = pio_busy_ref
            useful_cpu = 0
        elif mode == IOMode.INTERRUPT_DRIVEN:
            label = "Interrupt-Driven I/O"
            interrupt_overhead = word_count * cfg.isr_overhead_cycles_per_word
            cpu_busy = cfg.cpu_setup_cycles + interrupt_overhead
            total_cycles = cfg.cpu_setup_cycles + word_count * max(
                cfg.device_cycles_per_word, cfg.isr_overhead_cycles_per_word
            )
            useful_cpu = max(0, total_cycles - cpu_busy)
        elif mode == IOMode.DMA_CYCLE_STEALING:
            label = "DMA (Cycle Stealing)"
            dma_overhead = cfg.dma_setup_completion_cycles
            cpu_busy = cfg.cpu_setup_cycles + dma_overhead
            bus_contention = word_count * cfg.dma_cycle_steal_cycles_per_word
            total_cycles = cfg.cpu_setup_cycles + dma_overhead + word_count * max(
                cfg.device_cycles_per_word, cfg.dma_cycle_steal_cycles_per_word
            )
            useful_cpu = max(0, total_cycles - cpu_busy - bus_contention)
        else:  # IOMode.DMA_BURST
            label = "DMA (Burst Mode)"
            dma_overhead = cfg.dma_setup_completion_cycles
            cpu_busy = cfg.cpu_setup_cycles + dma_overhead
            bus_contention = word_count * cfg.dma_cycle_steal_cycles_per_word
            total_cycles = cfg.cpu_setup_cycles + dma_overhead + device_transfer_cycles + bus_contention
            useful_cpu = max(0, total_cycles - cpu_busy - bus_contention)

        cpu_availability = (useful_cpu / total_cycles * 100.0) if total_cycles > 0 else 0.0
        saved_vs_pio = pio_busy_ref - cpu_busy
        rel_eff = pio_busy_ref / max(1, cpu_busy)

        elapsed_sec = total_cycles / (cfg.cpu_clock_mhz * 1_000_000.0)
        megabytes = cfg.transfer_size_bytes / (1024.0 * 1024.0)
        throughput_mbps = (megabytes / elapsed_sec) if elapsed_sec > 0 else 0.0

        return IOModeMetrics(
            experiment_id=experiment_id,
            mode=mode,
            label=label,
            total_bytes=cfg.transfer_size_bytes,
            word_count=word_count,
            total_transfer_cycles=total_cycles,
            cpu_busy_cycles=cpu_busy,
            interrupt_overhead_cycles=interrupt_overhead,
            dma_overhead_cycles=dma_overhead,
            bus_contention_cycles=bus_contention,
            useful_cpu_cycles_available=useful_cpu,
            cpu_cycles_saved_vs_pio=saved_vs_pio,
            cpu_availability_pct=round(cpu_availability, 2),
            relative_efficiency_vs_pio=round(rel_eff, 2),
            effective_throughput_mbps=round(throughput_mbps, 4),
        )

    def compare_all(self, *, experiment_id: str | None = None) -> IOComparisonResponse:
        methods = [
            self.simulate_mode(IOMode.PROGRAMMED_IO),
            self.simulate_mode(IOMode.INTERRUPT_DRIVEN),
            self.simulate_mode(IOMode.DMA_CYCLE_STEALING),
            self.simulate_mode(IOMode.DMA_BURST),
        ]

        raw_sizes = [512, 4096, 16384, 65536, 262144]
        if self.config.transfer_size_bytes not in raw_sizes:
            raw_sizes.append(self.config.transfer_size_bytes)
        raw_sizes = sorted(
            {s for s in raw_sizes if s >= self.config.word_size_bytes and s % self.config.word_size_bytes == 0}
        )

        size_scaling: list[IOTransferSizePoint] = []
        for size_b in raw_sizes:
            sub_sim = IOControllerSimulator(self.config.model_copy(update={"transfer_size_bytes": size_b}))
            pio = sub_sim.simulate_mode(IOMode.PROGRAMMED_IO)
            intr = sub_sim.simulate_mode(IOMode.INTERRUPT_DRIVEN)
            dma_cs = sub_sim.simulate_mode(IOMode.DMA_CYCLE_STEALING)
            dma_b = sub_sim.simulate_mode(IOMode.DMA_BURST)
            size_scaling.append(
                IOTransferSizePoint(
                    transfer_size_bytes=size_b,
                    size_label=_format_size_label(size_b),
                    pio_cpu_busy_cycles=pio.cpu_busy_cycles,
                    interrupt_cpu_busy_cycles=intr.cpu_busy_cycles,
                    dma_cycle_steal_cpu_busy_cycles=dma_cs.cpu_busy_cycles,
                    dma_cycle_steal_bus_cycles=dma_cs.bus_contention_cycles,
                    dma_burst_cpu_busy_cycles=dma_b.cpu_busy_cycles,
                )
            )

        # Deterministic ranking:
        # 1. Lowest cpu_busy_cycles
        # 2. Lowest bus_contention_cycles
        # 3. Lowest total_transfer_cycles
        best = min(
            methods,
            key=lambda m: (m.cpu_busy_cycles, m.bus_contention_cycles, m.total_transfer_cycles),
        )
        pio_ref = methods[0]

        if best.mode in {IOMode.DMA_CYCLE_STEALING, IOMode.DMA_BURST}:
            explanation = (
                f"{best.label} ranks highest in CPU efficiency ({best.cpu_busy_cycles:,} CPU busy cycles; "
                f"{best.cpu_availability_pct:.2f}% CPU availability) because DMA setup+completion "
                f"({self.config.dma_setup_completion_cycles} cycles) is amortized across {best.word_count:,} words, "
                f"saving {best.cpu_cycles_saved_vs_pio:,} CPU cycles vs PIO. Note: elapsed transfer time is "
                f"{best.total_transfer_cycles:,} cycles vs {pio_ref.total_transfer_cycles:,} cycles for PIO."
            )
        elif best.mode == IOMode.INTERRUPT_DRIVEN:
            explanation = (
                f"{best.label} ranks highest in CPU efficiency ({best.cpu_busy_cycles:,} CPU busy cycles; "
                f"{best.cpu_availability_pct:.2f}% CPU availability) because for {self.config.transfer_size_bytes} bytes "
                f"({best.word_count} words), total ISR overhead ({best.interrupt_overhead_cycles} cycles) is lower than "
                f"DMA setup+completion ({self.config.dma_setup_completion_cycles} cycles) and completes in {best.total_transfer_cycles:,} cycles."
            )
        else:
            explanation = (
                f"{best.label} has the lowest combined CPU+bus cost ({best.cpu_busy_cycles:,} CPU cycles) "
                f"for the configured parameters."
            )

        return IOComparisonResponse(
            experiment_id=experiment_id,
            config=self.config,
            methods=methods,
            size_scaling=size_scaling,
            best_cpu_efficiency_mode=best.mode,
            explanation=explanation,
            timing_assumptions={
                "word_size_bytes": self.config.word_size_bytes,
                "device_cycles_per_word": self.config.device_cycles_per_word,
                "isr_overhead_cycles_per_word": self.config.isr_overhead_cycles_per_word,
                "dma_setup_completion_cycles": self.config.dma_setup_completion_cycles,
                "dma_cycle_steal_cycles_per_word": self.config.dma_cycle_steal_cycles_per_word,
                "selection_rule": "Ranks lowest cpu_busy_cycles, then lowest bus_contention_cycles, then lowest total_transfer_cycles.",
                "cycle_stealing_model": "Cycle stealing overlaps bus access with device delivery when possible; if bus-steal cost exceeds the device interval, the per-word interval extends via max(device_cycles_per_word, dma_cycle_steal_cycles_per_word).",
                "burst_dma_model": "Burst DMA transfers the device data first and then incurs the contiguous bus-transfer interval.",
                "separation_note": "CPU execution overhead (cpu_busy_cycles) is tracked separately from memory bus contention cycles (bus_contention_cycles) and total elapsed transfer time.",
            },
        )
