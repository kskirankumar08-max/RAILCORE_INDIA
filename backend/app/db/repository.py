from datetime import datetime, timezone
import json
from pathlib import Path
import sqlite3
from typing import Any
from uuid import uuid4

from app.db.database import db_session
from app.models.experiment import (
    ExperimentRecord,
    ExperimentResultRecord,
    HubMetricRecord,
)
from app.schemas.common import ModuleType


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _row_to_experiment(row: sqlite3.Row) -> ExperimentRecord:
    return ExperimentRecord(
        id=row["id"],
        name=row["name"],
        description=row["description"],
        module=row["module"],
        seed=row["seed"],
        config=json.loads(row["config_json"]),
        status=row["status"],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


def _row_to_result(row: sqlite3.Row) -> ExperimentResultRecord:
    return ExperimentResultRecord(
        id=row["id"],
        experiment_id=row["experiment_id"],
        l1_hit_ratio=row["l1_hit_ratio"],
        l2_hit_ratio=row["l2_hit_ratio"],
        tlb_hit_ratio=row["tlb_hit_ratio"],
        page_faults=row["page_faults"],
        amat_cycles=row["amat_cycles"],
        effective_cpi=row["effective_cpi"],
        total_cpu_cycles=row["total_cpu_cycles"],
        fare_precision_error=row["fare_precision_error"],
        io_cpu_utilization=row["io_cpu_utilization"],
        parallel_speedup=row["parallel_speedup"],
        metrics=json.loads(row["metrics_json"]),
        created_at=row["created_at"],
    )


def _row_to_hub_metric(row: sqlite3.Row) -> HubMetricRecord:
    return HubMetricRecord(
        id=row["id"],
        experiment_id=row["experiment_id"],
        hub_code=row["hub_code"],
        corridor_id=row["corridor_id"],
        booking_count=row["booking_count"],
        memory_accesses=row["memory_accesses"],
        io_bytes=row["io_bytes"],
        avg_fare_inr=row["avg_fare_inr"],
    )


class ExperimentRepository:
    """SQLite persistence repository for COA simulation experiments and results."""

    def __init__(self, db_path: str | Path) -> None:
        self.db_path = Path(db_path)

    def create_experiment(
        self,
        *,
        name: str,
        description: str,
        module: ModuleType | str,
        seed: int,
        config: dict[str, Any],
        status: str = "created",
    ) -> ExperimentRecord:
        exp_id = str(uuid4())
        now = _utc_now_iso()
        module_val = module.value if isinstance(module, ModuleType) else module
        with db_session(self.db_path) as conn:
            conn.execute(
                """
                INSERT INTO experiments (id, name, description, module, seed, config_json, status, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (exp_id, name, description, module_val, seed, json.dumps(config), status, now, now),
            )
            row = conn.execute("SELECT * FROM experiments WHERE id = ?", (exp_id,)).fetchone()
            assert row is not None
            return _row_to_experiment(row)

    def get_experiment(self, experiment_id: str) -> ExperimentRecord | None:
        with db_session(self.db_path) as conn:
            row = conn.execute("SELECT * FROM experiments WHERE id = ?", (experiment_id,)).fetchone()
            return _row_to_experiment(row) if row is not None else None

    def list_experiments(
        self,
        *,
        limit: int = 25,
        offset: int = 0,
        module: ModuleType | str | None = None,
    ) -> tuple[list[ExperimentRecord], int]:
        where_clause = ""
        params: list[Any] = []
        if module is not None:
            module_val = module.value if isinstance(module, ModuleType) else module
            where_clause = "WHERE module = ?"
            params.append(module_val)

        with db_session(self.db_path) as conn:
            total_row = conn.execute(
                f"SELECT COUNT(*) AS cnt FROM experiments {where_clause}",
                tuple(params),
            ).fetchone()
            total = int(total_row["cnt"]) if total_row is not None else 0

            rows = conn.execute(
                f"""
                SELECT * FROM experiments
                {where_clause}
                ORDER BY created_at DESC
                LIMIT ? OFFSET ?
                """,
                tuple([*params, limit, offset]),
            ).fetchall()
            return [_row_to_experiment(r) for r in rows], total

    def update_experiment_status(self, experiment_id: str, status: str) -> ExperimentRecord | None:
        now = _utc_now_iso()
        with db_session(self.db_path) as conn:
            cur = conn.execute(
                "UPDATE experiments SET status = ?, updated_at = ? WHERE id = ?",
                (status, now, experiment_id),
            )
            if cur.rowcount == 0:
                return None
            row = conn.execute("SELECT * FROM experiments WHERE id = ?", (experiment_id,)).fetchone()
            return _row_to_experiment(row) if row is not None else None

    def delete_experiment(self, experiment_id: str) -> bool:
        with db_session(self.db_path) as conn:
            cur = conn.execute("DELETE FROM experiments WHERE id = ?", (experiment_id,))
            return cur.rowcount > 0

    def save_result(
        self,
        *,
        experiment_id: str,
        metrics: dict[str, Any],
        l1_hit_ratio: float | None = None,
        l2_hit_ratio: float | None = None,
        tlb_hit_ratio: float | None = None,
        page_faults: int | None = None,
        amat_cycles: float | None = None,
        effective_cpi: float | None = None,
        total_cpu_cycles: int | None = None,
        fare_precision_error: float | None = None,
        io_cpu_utilization: float | None = None,
        parallel_speedup: float | None = None,
    ) -> ExperimentResultRecord:
        res_id = str(uuid4())
        now = _utc_now_iso()
        with db_session(self.db_path) as conn:
            conn.execute(
                """
                INSERT INTO experiment_results (
                    id, experiment_id, l1_hit_ratio, l2_hit_ratio, tlb_hit_ratio,
                    page_faults, amat_cycles, effective_cpi, total_cpu_cycles,
                    fare_precision_error, io_cpu_utilization, parallel_speedup,
                    metrics_json, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    res_id,
                    experiment_id,
                    l1_hit_ratio,
                    l2_hit_ratio,
                    tlb_hit_ratio,
                    page_faults,
                    amat_cycles,
                    effective_cpi,
                    total_cpu_cycles,
                    fare_precision_error,
                    io_cpu_utilization,
                    parallel_speedup,
                    json.dumps(metrics),
                    now,
                ),
            )
            row = conn.execute("SELECT * FROM experiment_results WHERE id = ?", (res_id,)).fetchone()
            assert row is not None
            return _row_to_result(row)

    def get_results_for_experiment(self, experiment_id: str) -> list[ExperimentResultRecord]:
        with db_session(self.db_path) as conn:
            rows = conn.execute(
                "SELECT * FROM experiment_results WHERE experiment_id = ? ORDER BY created_at DESC",
                (experiment_id,),
            ).fetchall()
            return [_row_to_result(r) for r in rows]

    def save_hub_metrics(self, experiment_id: str, hub_rows: list[dict[str, Any]]) -> None:
        if not hub_rows:
            return
        with db_session(self.db_path) as conn:
            conn.executemany(
                """
                INSERT INTO hub_metrics (
                    experiment_id, hub_code, corridor_id,
                    booking_count, memory_accesses, io_bytes, avg_fare_inr
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                [
                    (
                        experiment_id,
                        row["hub_code"],
                        row.get("corridor_id"),
                        row["booking_count"],
                        row["memory_accesses"],
                        row["io_bytes"],
                        row["avg_fare_inr"],
                    )
                    for row in hub_rows
                ],
            )

    def get_hub_metrics(self, experiment_id: str) -> list[HubMetricRecord]:
        with db_session(self.db_path) as conn:
            rows = conn.execute(
                "SELECT * FROM hub_metrics WHERE experiment_id = ? ORDER BY booking_count DESC",
                (experiment_id,),
            ).fetchall()
            return [_row_to_hub_metric(r) for r in rows]

    def save_experiment_bundle(
        self,
        *,
        name: str,
        description: str,
        module: ModuleType | str,
        seed: int,
        config: dict[str, Any],
        status: str,
        metrics: dict[str, Any],
        l1_hit_ratio: float | None = None,
        l2_hit_ratio: float | None = None,
        tlb_hit_ratio: float | None = None,
        page_faults: int | None = None,
        amat_cycles: float | None = None,
        effective_cpi: float | None = None,
        total_cpu_cycles: int | None = None,
        fare_precision_error: float | None = None,
        io_cpu_utilization: float | None = None,
        parallel_speedup: float | None = None,
        hub_rows: list[dict[str, Any]] | None = None,
    ) -> tuple[ExperimentRecord, ExperimentResultRecord]:
        """Atomically persist experiment metadata, result metrics, and hub metrics in one transaction."""
        exp_id = str(uuid4())
        res_id = str(uuid4())
        now = _utc_now_iso()
        module_val = module.value if isinstance(module, ModuleType) else module

        with db_session(self.db_path) as conn:
            conn.execute(
                """
                INSERT INTO experiments (id, name, description, module, seed, config_json, status, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (exp_id, name, description, module_val, seed, json.dumps(config), status, now, now),
            )
            conn.execute(
                """
                INSERT INTO experiment_results (
                    id, experiment_id, l1_hit_ratio, l2_hit_ratio, tlb_hit_ratio,
                    page_faults, amat_cycles, effective_cpi, total_cpu_cycles,
                    fare_precision_error, io_cpu_utilization, parallel_speedup,
                    metrics_json, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    res_id,
                    exp_id,
                    l1_hit_ratio,
                    l2_hit_ratio,
                    tlb_hit_ratio,
                    page_faults,
                    amat_cycles,
                    effective_cpi,
                    total_cpu_cycles,
                    fare_precision_error,
                    io_cpu_utilization,
                    parallel_speedup,
                    json.dumps(metrics),
                    now,
                ),
            )
            if hub_rows:
                conn.executemany(
                    """
                    INSERT INTO hub_metrics (
                        experiment_id, hub_code, corridor_id,
                        booking_count, memory_accesses, io_bytes, avg_fare_inr
                    ) VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    [
                        (
                            exp_id,
                            row["hub_code"],
                            row.get("corridor_id"),
                            row["booking_count"],
                            row["memory_accesses"],
                            row["io_bytes"],
                            row["avg_fare_inr"],
                        )
                        for row in hub_rows
                    ],
                )
            exp_row = conn.execute("SELECT * FROM experiments WHERE id = ?", (exp_id,)).fetchone()
            res_row = conn.execute("SELECT * FROM experiment_results WHERE id = ?", (res_id,)).fetchone()
            assert exp_row is not None and res_row is not None
            return _row_to_experiment(exp_row), _row_to_result(res_row)
