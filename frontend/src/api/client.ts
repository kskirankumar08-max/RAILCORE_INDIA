import type {
  AnalyticsEightChartsResponse,
  AnalyticsOverviewResponse,
  ArithmeticCalculateRequest,
  ArithmeticCalculateResult,
  CacheComparisonRequest,
  CacheComparisonResponse,
  CacheSimulationRequest,
  CacheSimulationResult,
  DefaultConfigResponse,
  ExperimentCreate,
  ExperimentDetailResponse,
  ExperimentListResponse,
  ExperimentResponse,
  HealthResponse,
  IEEE754Breakdown,
  IOComparisonResponse,
  IOModeMetrics,
  IOSimulateRequest,
  MemoryPipelineRequest,
  MemoryPipelineResult,
  MetaResponse,
  ModuleType,
  NetworkTopologyResponse,
  ParallelRequest,
  ParallelResult,
  SimulationJobStatus,
  UnifiedSimulationRequest,
  UnifiedSimulationResult,
  VirtualMemoryComparisonResponse,
  VirtualMemoryRequest,
  VirtualMemoryResult,
  WorkloadConfig,
  WorkloadGenerateRequest,
  WorkloadTraceResponse,
} from '../types/api'

export class ApiClientError extends Error {
  status: number
  detail: string

  constructor(status: number, detail: string) {
    super(`API Error ${status}: ${detail}`)
    this.name = 'ApiClientError'
    this.status = status
    this.detail = detail
  }
}

const API_BASE = '/api/v1'

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    ...init,
  })

  if (!response.ok) {
    let detail = response.statusText
    try {
      const errBody = (await response.json()) as { detail?: string | Array<{ msg?: string }> }
      if (typeof errBody.detail === 'string') {
        detail = errBody.detail
      } else if (Array.isArray(errBody.detail) && errBody.detail.length > 0) {
        detail = errBody.detail.map((d) => d.msg ?? 'Validation error').join('; ')
      }
    } catch {
      // Ignore non-JSON error bodies
    }
    throw new ApiClientError(response.status, detail)
  }

  if (response.status === 204) {
    return undefined as T
  }

  return (await response.json()) as T
}

export const apiClient = {
  getHealth(): Promise<HealthResponse> {
    return request<HealthResponse>('/health')
  },

  getMeta(): Promise<MetaResponse> {
    return request<MetaResponse>('/meta')
  },

  getDefaults(): Promise<DefaultConfigResponse> {
    return request<DefaultConfigResponse>('/config/defaults')
  },

  getTopology(): Promise<NetworkTopologyResponse> {
    return request<NetworkTopologyResponse>('/workload/topology')
  },

  getNetwork(): Promise<NetworkTopologyResponse> {
    return request<NetworkTopologyResponse>('/network')
  },

  generateWorkload(payload: WorkloadGenerateRequest): Promise<WorkloadTraceResponse> {
    return request<WorkloadTraceResponse>('/workload/generate', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  simulateCache(payload: CacheSimulationRequest): Promise<CacheSimulationResult> {
    return request<CacheSimulationResult>('/cache/simulate', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  compareCache(payload: CacheComparisonRequest): Promise<CacheComparisonResponse> {
    return request<CacheComparisonResponse>('/cache/compare', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  simulateVirtualMemory(payload: VirtualMemoryRequest): Promise<VirtualMemoryResult> {
    return request<VirtualMemoryResult>('/virtual-memory/simulate', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  compareVirtualMemory(payload: VirtualMemoryRequest): Promise<VirtualMemoryComparisonResponse> {
    return request<VirtualMemoryComparisonResponse>('/virtual-memory/compare', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  simulateMemoryPipeline(payload: MemoryPipelineRequest): Promise<MemoryPipelineResult> {
    return request<MemoryPipelineResult>('/memory-pipeline/simulate', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  calculateArithmetic(payload: ArithmeticCalculateRequest): Promise<ArithmeticCalculateResult> {
    return request<ArithmeticCalculateResult>('/arithmetic/calculate', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  inspectFloat32(value: number): Promise<IEEE754Breakdown> {
    const serialized = Object.is(value, -0) ? '-0' : String(value)
    return request<IEEE754Breakdown>(`/arithmetic/inspect?value=${encodeURIComponent(serialized)}`)
  },

  simulateIO(payload: IOSimulateRequest): Promise<IOModeMetrics> {
    return request<IOModeMetrics>('/io/simulate', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  compareIO(payload: IOSimulateRequest): Promise<IOComparisonResponse> {
    return request<IOComparisonResponse>('/io/compare', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  simulateParallel(payload: ParallelRequest): Promise<ParallelResult> {
    return request<ParallelResult>('/parallel/simulate', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  runUnifiedSimulation(payload: UnifiedSimulationRequest): Promise<UnifiedSimulationResult> {
    return request<UnifiedSimulationResult>('/simulations/run', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  submitSimulationJob(payload: UnifiedSimulationRequest): Promise<SimulationJobStatus> {
    return request<SimulationJobStatus>('/simulations/jobs', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  getSimulationJob(jobId: string): Promise<SimulationJobStatus> {
    return request<SimulationJobStatus>(`/simulations/jobs/${encodeURIComponent(jobId)}`)
  },

  cancelSimulationJob(jobId: string): Promise<SimulationJobStatus> {
    return request<SimulationJobStatus>(`/simulations/jobs/${encodeURIComponent(jobId)}/cancel`, {
      method: 'POST',
    })
  },

  getAnalyticsOverview(): Promise<AnalyticsOverviewResponse> {
    return request<AnalyticsOverviewResponse>('/analytics/overview')
  },

  runAnalyticsSweeps(payload: WorkloadConfig): Promise<AnalyticsEightChartsResponse> {
    return request<AnalyticsEightChartsResponse>('/analytics/sweeps', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  compareExperiments(experimentIds: string[]): Promise<{ count: number; items: ExperimentDetailResponse[] }> {
    return request<{ count: number; items: ExperimentDetailResponse[] }>('/simulations/compare', {
      method: 'POST',
      body: JSON.stringify({ experiment_ids: experimentIds }),
    })
  },

  getExportCsvUrl(experimentId?: string): string {
    return experimentId
      ? `${API_BASE}/experiments/${encodeURIComponent(experimentId)}/export?format=csv`
      : `${API_BASE}/experiments/export/csv`
  },

  listExperiments(params?: {
    limit?: number
    offset?: number
    module?: ModuleType
  }): Promise<ExperimentListResponse> {
    const query = new URLSearchParams()
    if (params?.limit !== undefined) query.set('limit', String(params.limit))
    if (params?.offset !== undefined) query.set('offset', String(params.offset))
    if (params?.module !== undefined) query.set('module', params.module)
    const suffix = query.toString() ? `?${query.toString()}` : ''
    return request<ExperimentListResponse>(`/experiments${suffix}`)
  },

  createExperiment(payload: ExperimentCreate): Promise<ExperimentResponse> {
    return request<ExperimentResponse>('/experiments', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  getExperiment(experimentId: string): Promise<ExperimentDetailResponse> {
    return request<ExperimentDetailResponse>(`/experiments/${encodeURIComponent(experimentId)}`)
  },

  deleteExperiment(experimentId: string): Promise<void> {
    return request<void>(`/experiments/${encodeURIComponent(experimentId)}`, {
      method: 'DELETE',
    })
  },
}
