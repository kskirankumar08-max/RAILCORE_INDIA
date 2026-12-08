from pathlib import Path
from app.db.database import init_db
from app.db.repository import ExperimentRepository
from app.schemas.common import ModuleType


def test_sqlite_schema_and_experiment_crud(tmp_path: Path) -> None:
    db_path = tmp_path / "test_railcore.db"
    init_db(db_path)
    repo = ExperimentRepository(db_path)

    created = repo.create_experiment(
        name="Baseline Cache Sweep",
        description="Phase 1 repository test",
        module=ModuleType.WORKLOAD,
        seed=101,
        config={"booking_count": 50, "pattern": "mixed"},
    )
    assert created.id
    assert created.name == "Baseline Cache Sweep"
    assert created.seed == 101
    assert created.status == "created"

    fetched = repo.get_experiment(created.id)
    assert fetched is not None
    assert fetched.config == {"booking_count": 50, "pattern": "mixed"}

    updated = repo.update_experiment_status(created.id, "completed")
    assert updated is not None
    assert updated.status == "completed"

    items, total = repo.list_experiments(limit=10, offset=0, module=ModuleType.WORKLOAD)
    assert total == 1
    assert len(items) == 1
    assert items[0].id == created.id


def test_save_results_hub_metrics_and_cascade_delete(tmp_path: Path) -> None:
    db_path = tmp_path / "test_cascade.db"
    init_db(db_path)
    repo = ExperimentRepository(db_path)

    exp = repo.create_experiment(
        name="Cascade Test",
        description="",
        module=ModuleType.CACHE,
        seed=42,
        config={"l1_kb": 32},
    )

    res = repo.save_result(
        experiment_id=exp.id,
        l1_hit_ratio=0.91,
        l2_hit_ratio=0.82,
        tlb_hit_ratio=0.95,
        page_faults=3,
        amat_cycles=4.12,
        effective_cpi=1.85,
        total_cpu_cycles=125000,
        fare_precision_error=0.004,
        io_cpu_utilization=94.5,
        parallel_speedup=3.12,
        metrics={"custom_metric": 123},
    )
    assert res.experiment_id == exp.id
    assert res.metrics["custom_metric"] == 123

    repo.save_hub_metrics(
        exp.id,
        [
            {
                "hub_code": "NDLS",
                "corridor_id": "NDLS-CSMT",
                "booking_count": 25,
                "memory_accesses": 400,
                "io_bytes": 12800,
                "avg_fare_inr": 2450.5,
            }
        ],
    )

    results = repo.get_results_for_experiment(exp.id)
    hubs = repo.get_hub_metrics(exp.id)
    assert len(results) == 1
    assert len(hubs) == 1
    assert hubs[0].hub_code == "NDLS"

    deleted = repo.delete_experiment(exp.id)
    assert deleted is True
    assert repo.get_experiment(exp.id) is None
    assert repo.get_results_for_experiment(exp.id) == []
    assert repo.get_hub_metrics(exp.id) == []
