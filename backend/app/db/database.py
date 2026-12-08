from contextlib import contextmanager
from pathlib import Path
import sqlite3
from typing import Iterator

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS experiments (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    module TEXT NOT NULL,
    seed INTEGER NOT NULL,
    config_json TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'created',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_experiments_created_at
    ON experiments (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_experiments_module
    ON experiments (module);

CREATE TABLE IF NOT EXISTS experiment_results (
    id TEXT PRIMARY KEY,
    experiment_id TEXT NOT NULL,
    l1_hit_ratio REAL,
    l2_hit_ratio REAL,
    tlb_hit_ratio REAL,
    page_faults INTEGER,
    amat_cycles REAL,
    effective_cpi REAL,
    total_cpu_cycles INTEGER,
    fare_precision_error REAL,
    io_cpu_utilization REAL,
    parallel_speedup REAL,
    metrics_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (experiment_id) REFERENCES experiments(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_results_experiment_id
    ON experiment_results (experiment_id);

CREATE TABLE IF NOT EXISTS hub_metrics (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    experiment_id TEXT NOT NULL,
    hub_code TEXT NOT NULL,
    corridor_id TEXT,
    booking_count INTEGER NOT NULL,
    memory_accesses INTEGER NOT NULL,
    io_bytes INTEGER NOT NULL,
    avg_fare_inr REAL NOT NULL,
    FOREIGN KEY (experiment_id) REFERENCES experiments(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_hub_metrics_experiment_id
    ON hub_metrics (experiment_id);
"""


def get_connection(db_path: str | Path) -> sqlite3.Connection:
    """Open a SQLite connection with row factory, busy timeout, and foreign keys enabled."""
    conn = sqlite3.connect(str(db_path), timeout=15.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA busy_timeout = 5000;")
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


@contextmanager
def db_session(db_path: str | Path) -> Iterator[sqlite3.Connection]:
    """Context manager yielding a SQLite connection and committing/closing cleanly."""
    conn = get_connection(db_path)
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db(db_path: str | Path) -> None:
    """Create parent directory if needed and initialize the RAILCORE SQLite schema."""
    path = Path(db_path)
    path.parent.mkdir(parents=True, exist_ok=True)
    with db_session(path) as conn:
        conn.execute("PRAGMA journal_mode = WAL;")
        conn.executescript(SCHEMA_SQL)


def check_db_health(db_path: str | Path) -> bool:
    """Verify SQLite connectivity and schema availability."""
    try:
        with db_session(db_path) as conn:
            row = conn.execute(
                "SELECT name FROM sqlite_master WHERE type='table' AND name='experiments';"
            ).fetchone()
            return row is not None
    except sqlite3.Error:
        return False
