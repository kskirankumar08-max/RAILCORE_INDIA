from pathlib import Path
import pytest
from pydantic import ValidationError

from app.core.config import settings
from app.db.database import init_db
from app.db.repository import ExperimentRepository
from app.schemas.coa import IOSimulationConfig
from app.schemas.common import IOMode
from app.simulator.io_controller.simulator import IOControllerSimulator


def test_invalid_io_configs_rejected() -> None:
    with pytest.raises(ValidationError):
        IOSimulationConfig(transfer_size_bytes=4097, word_size_bytes=4)  # not word aligned
    with pytest.raises(ValidationError):
        IOSimulationConfig(transfer_size_bytes=0)
    with pytest.raises(ValidationError):
        IOSimulationConfig(isr_overhead_cycles_per_word=0)


def test_programmed_io_calculations_default_4kb() -> None:
    cfg = IOSimulationConfig()
    sim = IOControllerSimulator(cfg)
    pio = sim.simulate_mode(IOMode.PROGRAMMED_IO)

    assert pio.word_count == 1024
    assert pio.total_transfer_cycles == 102_400
    assert pio.cpu_busy_cycles == 102_400
    assert pio.useful_cpu_cycles_available == 0
    assert pio.cpu_availability_pct == 0.0
    assert pio.bus_contention_cycles == 0


def test_interrupt_driven_io_calculations_default_4kb() -> None:
    cfg = IOSimulationConfig()
    sim = IOControllerSimulator(cfg)
    intr = sim.simulate_mode(IOMode.INTERRUPT_DRIVEN)

    assert intr.total_transfer_cycles == 102_400
    assert intr.interrupt_overhead_cycles == 1024 * 44
    assert intr.cpu_busy_cycles == 1024 * 44
    assert intr.useful_cpu_cycles_available == 102_400 - (1024 * 44)
    assert intr.cpu_cycles_saved_vs_pio == 102_400 - (1024 * 44)
    assert intr.cpu_availability_pct == pytest.approx(56.0, rel=1e-3)


def test_dma_cycle_stealing_and_burst_calculations() -> None:
    cfg = IOSimulationConfig()
    sim = IOControllerSimulator(cfg)

    dma_cs = sim.simulate_mode(IOMode.DMA_CYCLE_STEALING)
    assert dma_cs.dma_overhead_cycles == 300
    assert dma_cs.cpu_busy_cycles == 300
    assert dma_cs.bus_contention_cycles == 1024
    assert dma_cs.total_transfer_cycles == 300 + 102_400
    assert dma_cs.useful_cpu_cycles_available == (300 + 102_400) - 300 - 1024
    assert dma_cs.cpu_availability_pct > 98.0

    dma_burst = sim.simulate_mode(IOMode.DMA_BURST)
    assert dma_burst.dma_overhead_cycles == 300
    assert dma_burst.cpu_busy_cycles == 300
    assert dma_burst.bus_contention_cycles == 1024
    assert dma_burst.total_transfer_cycles == 300 + 102_400 + 1024


def test_small_vs_large_transfer_comparison_and_winner_selection() -> None:
    # 16 bytes -> 4 words: Interrupt-Driven (176 CPU busy) must win over DMA (300 CPU busy)
    small_cmp = IOControllerSimulator(IOSimulationConfig(transfer_size_bytes=16)).compare_all()
    assert small_cmp.best_cpu_efficiency_mode == IOMode.INTERRUPT_DRIVEN

    # 4 KB -> 1024 words: DMA Cycle Stealing (300 CPU, 1024 bus, 102700 elapsed) wins over Burst (103724 elapsed)
    med_cmp = IOControllerSimulator(IOSimulationConfig(transfer_size_bytes=4096)).compare_all()
    assert med_cmp.best_cpu_efficiency_mode == IOMode.DMA_CYCLE_STEALING

    # 256 KB -> 65536 words: DMA Cycle Stealing wins
    large_cmp = IOControllerSimulator(IOSimulationConfig(transfer_size_bytes=262144)).compare_all()
    assert large_cmp.best_cpu_efficiency_mode == IOMode.DMA_CYCLE_STEALING
    assert len(large_cmp.size_scaling) >= 4
    assert "selection_rule" in large_cmp.timing_assumptions
    assert "cycle_stealing_model" in large_cmp.timing_assumptions
    assert "burst_dma_model" in large_cmp.timing_assumptions


def test_isr_overhead_exceeding_device_cycles() -> None:
    # 16 bytes = 4 words; dev=50c/word, ISR=120c/word -> elapsed extends to 4 * 120 = 480
    cfg = IOSimulationConfig(
        transfer_size_bytes=16,
        word_size_bytes=4,
        device_cycles_per_word=50,
        isr_overhead_cycles_per_word=120,
    )
    intr = IOControllerSimulator(cfg).simulate_mode(IOMode.INTERRUPT_DRIVEN)
    assert intr.total_transfer_cycles == 480
    assert intr.cpu_busy_cycles == 480
    assert intr.useful_cpu_cycles_available == 0


def test_dma_cycle_steal_exceeding_device_cycles_extends_elapsed_time() -> None:
    # 16 bytes = 4 words; dev=10c/word, steal=25c/word -> per-word interval extends to max(10, 25)=25
    # total = 0 + 300 + 4 * 25 = 400; cpu_busy = 300; bus_contention = 100
    cfg = IOSimulationConfig(
        transfer_size_bytes=16,
        word_size_bytes=4,
        device_cycles_per_word=10,
        dma_setup_completion_cycles=300,
        dma_cycle_steal_cycles_per_word=25,
    )
    dma_cs = IOControllerSimulator(cfg).simulate_mode(IOMode.DMA_CYCLE_STEALING)
    assert dma_cs.bus_contention_cycles == 100
    assert dma_cs.total_transfer_cycles == 400
    assert dma_cs.cpu_busy_cycles == 300
    assert dma_cs.useful_cpu_cycles_available == 0

    # Burst DMA still runs device first (40) then burst bus (100): 300 + 40 + 100 = 440
    dma_burst = IOControllerSimulator(cfg).simulate_mode(IOMode.DMA_BURST)
    assert dma_burst.total_transfer_cycles == 440


def test_io_persistence_records_actual_selected_mode(tmp_path: Path) -> None:
    from fastapi.testclient import TestClient
    from app.main import create_app

    db_file = tmp_path / "io_persist.db"
    settings.sqlite_db_path = str(db_file)
    init_db(db_file)
    client = TestClient(create_app())
    repo = ExperimentRepository(db_file)

    # /io/simulate with persist=True for PROGRAMMED_IO must persist PROGRAMMED_IO
    sim_res = client.post(
        "/api/v1/io/simulate",
        json={"mode": "programmed_io", "io": {"transfer_size_bytes": 4096}, "persist": True},
    )
    assert sim_res.status_code == 200

    # /io/compare at 16 B must persist Interrupt-Driven (the actual winner), NOT hardcoded DMA
    cmp_res = client.post(
        "/api/v1/io/compare",
        json={"io": {"transfer_size_bytes": 16}, "persist": True},
    )
    assert cmp_res.status_code == 200
    cmp_body = cmp_res.json()
    assert cmp_body["best_cpu_efficiency_mode"] == "interrupt_driven"
    exp_id = cmp_body["experiment_id"]
    assert exp_id is not None

    results = repo.get_results_for_experiment(exp_id)
    assert len(results) == 1
    assert results[0].io_cpu_utilization == 56.0
    assert results[0].total_cpu_cycles == 400
