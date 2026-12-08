from fastapi import APIRouter

from app.api.v1.endpoints.analytics import router as analytics_router
from app.api.v1.endpoints.cache import router as cache_router
from app.api.v1.endpoints.experiments import router as experiments_router
from app.api.v1.endpoints.floating_point import router as floating_point_router
from app.api.v1.endpoints.health import router as health_router
from app.api.v1.endpoints.io_controller import router as io_controller_router
from app.api.v1.endpoints.parallel import router as parallel_router
from app.api.v1.endpoints.virtual_memory import router as virtual_memory_router
from app.api.v1.endpoints.workload import router as workload_router

api_router = APIRouter()
api_router.include_router(health_router)
api_router.include_router(workload_router)
api_router.include_router(cache_router)
api_router.include_router(virtual_memory_router)
api_router.include_router(floating_point_router)
api_router.include_router(io_controller_router)
api_router.include_router(parallel_router)
api_router.include_router(analytics_router)
api_router.include_router(experiments_router)
