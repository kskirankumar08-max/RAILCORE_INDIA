import pytest
from pydantic import ValidationError

from app.schemas.coa import CacheLevelConfig, ParallelConfig
from app.schemas.common import MappingPolicy
from app.schemas.workload import WorkloadConfig


def test_cache_level_rejects_non_power_of_two_block_size() -> None:
    with pytest.raises(ValidationError):
        CacheLevelConfig(size_kb=32, block_size_bytes=48, associativity=4, mapping_policy=MappingPolicy.SET_ASSOCIATIVE)


def test_parallel_config_accepts_only_1_2_4_8_threads() -> None:
    for valid in (1, 2, 4, 8):
        cfg = ParallelConfig(thread_count=valid)
        assert cfg.thread_count == valid
    with pytest.raises(ValidationError):
        ParallelConfig(thread_count=6)  # type: ignore[arg-type]


def test_workload_config_bounds() -> None:
    with pytest.raises(ValidationError):
        WorkloadConfig(booking_count=0)
    with pytest.raises(ValidationError):
        WorkloadConfig(thread_count=16)
