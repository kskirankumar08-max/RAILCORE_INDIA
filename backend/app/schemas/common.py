from enum import Enum
from pydantic import BaseModel, Field


class ModuleType(str, Enum):
    WORKLOAD = "workload"
    CACHE = "cache"
    VIRTUAL_MEMORY = "virtual_memory"
    FLOATING_POINT = "floating_point"
    IO_CONTROLLER = "io_controller"
    PARALLEL = "parallel"
    UNIFIED = "unified"


class MappingPolicy(str, Enum):
    DIRECT_MAPPED = "direct_mapped"
    SET_ASSOCIATIVE = "set_associative"
    FULLY_ASSOCIATIVE = "fully_associative"


class ReplacementPolicy(str, Enum):
    FIFO = "fifo"
    LRU = "lru"
    RANDOM = "random"


class WritePolicy(str, Enum):
    WRITE_THROUGH = "write_through"
    WRITE_BACK = "write_back"


class PageReplacementPolicy(str, Enum):
    FIFO = "fifo"
    LRU = "lru"


class IOMode(str, Enum):
    PROGRAMMED_IO = "programmed_io"
    INTERRUPT_DRIVEN = "interrupt_driven"
    DMA_CYCLE_STEALING = "dma_cycle_stealing"
    DMA_BURST = "dma_burst"


class WorkloadPattern(str, Enum):
    MIXED = "mixed"
    TATKAL_BURST = "tatkal_burst"
    SEQUENTIAL_SCAN = "sequential_scan"
    RANDOM_PNR = "random_pnr"
    NORMAL = "normal"
    PEAK = "peak"


class MemoryOperation(str, Enum):
    READ = "READ"
    WRITE = "WRITE"


class HealthResponse(BaseModel):
    status: str
    service: str
    version: str
    db_status: str
    db_path: str


class ModuleDescriptor(BaseModel):
    id: str
    name: str
    phase: int
    implemented: bool
    summary: str


class MetaResponse(BaseModel):
    project: str
    title: str
    version: str
    current_phase: int
    modules: list[ModuleDescriptor]
