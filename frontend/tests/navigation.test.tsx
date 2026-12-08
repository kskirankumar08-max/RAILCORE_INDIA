import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { apiClient } from '../src/api/client'
import App from '../src/App'
import { APP_ROUTES } from '../src/routes/routeConfig'
import { MOCK_TOPOLOGY_20_HUBS } from './fixtures/mockTopology'

function mockBaselineApis() {
  vi.spyOn(apiClient, 'getHealth').mockResolvedValue({
    status: 'ok',
    service: 'railcore-india-backend',
    version: '0.1.0',
    db_status: 'ok',
    db_path: 'railcore.db',
  })
  vi.spyOn(apiClient, 'getMeta').mockResolvedValue({
    project: 'RAILCORE INDIA',
    title: 'RAILCORE INDIA',
    version: '0.1.0',
    current_phase: 6,
    modules: [],
  })
  vi.spyOn(apiClient, 'getNetwork').mockResolvedValue(MOCK_TOPOLOGY_20_HUBS)
  vi.spyOn(apiClient, 'getAnalyticsOverview').mockResolvedValue({
    total_experiments: 0,
    completed_results: 0,
    avg_l1_hit_ratio: null,
    avg_l2_hit_ratio: null,
    avg_tlb_hit_ratio: null,
    avg_amat_cycles: null,
    avg_effective_cpi: null,
    total_page_faults: 0,
    avg_io_cpu_utilization: null,
    avg_parallel_speedup: null,
    recent_experiments: [],
  })
  vi.spyOn(apiClient, 'listExperiments').mockResolvedValue({ total: 0, items: [] })
}

describe('Application Navigation & Router Architecture', () => {
  it.each(APP_ROUTES)('renders route $path ($label) and updates document.title', async (route) => {
    mockBaselineApis()
    render(
      <MemoryRouter initialEntries={[route.path]}>
        <App />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(document.title).toBe(route.title)
    })

    const activeLink = screen.getByRole('link', { name: new RegExp(route.label, 'i') })
    expect(activeLink).toHaveClass('active')
    expect(activeLink).toHaveAttribute('aria-current', 'page')
  })

  it('renders 404 Not Found view for unknown routes', async () => {
    mockBaselineApis()
    render(
      <MemoryRouter initialEntries={['/unknown/page-xyz']}>
        <App />
      </MemoryRouter>,
    )

    expect(
      await screen.findByText(/404 — Simulation Route Not Found/i, {}, { timeout: 4000 }),
    ).toBeInTheDocument()
    expect(document.title).toContain('404 Not Found')
  })

  it('navigates between pages via sidebar links and closes mobile drawer with Escape', async () => {
    mockBaselineApis()
    render(
      <MemoryRouter initialEntries={['/']}>
        <App />
      </MemoryRouter>,
    )

    const toggleBtn = screen.getByRole('button', { name: /Toggle navigation menu/i })
    fireEvent.click(toggleBtn)
    const aside = screen.getByRole('complementary', { name: /Primary Navigation/i })
    expect(aside).toHaveClass('open')

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(aside).not.toHaveClass('open')

    fireEvent.click(screen.getByRole('link', { name: /About Project/i }))
    expect(
      await screen.findByText(/Reconciled Application Route Inventory/i, {}, { timeout: 4000 }),
    ).toBeInTheDocument()
  })
})
