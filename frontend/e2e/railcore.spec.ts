import { expect, test } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const SCREENSHOT_DIR = path.resolve(__dirname, '../../docs/screenshots')

const ROUTES = [
  { path: '/', titlePart: 'Overview Dashboard' },
  { path: '/network', titlePart: 'India Railway Network' },
  { path: '/cache', titlePart: 'Cache Memory Lab' },
  { path: '/virtual-memory', titlePart: 'Virtual Memory & TLB Lab' },
  { path: '/arithmetic', titlePart: 'IEEE 754 Fare Arithmetic Lab' },
  { path: '/io', titlePart: 'I/O & DMA Interfacing Lab' },
  { path: '/parallel', titlePart: 'Parallel Processing Lab' },
  { path: '/analytics', titlePart: 'Performance Analytics' },
  { path: '/workload', titlePart: 'Workload Generator' },
  { path: '/experiments', titlePart: 'Experiments & Results' },
  { path: '/about', titlePart: 'About RAILCORE INDIA' },
]

test.beforeAll(() => {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true })
})

test.describe('RAILCORE INDIA End-to-End Browser QA', () => {
  test('navigates all 11 routes, refreshes direct URLs, handles 404, and produces zero console/API errors', async ({ page }) => {
    const consoleErrors: string[] = []
    const pageErrors: string[] = []
    const apiFailures: string[] = []

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text())
      }
    })
    page.on('pageerror', (err) => {
      pageErrors.push(err.message)
    })
    page.on('response', (res) => {
      if (res.url().includes('/api/v1/') && res.status() >= 400) {
        apiFailures.push(`${res.status()} ${res.url()}`)
      }
    })

    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    await expect(page.getByText('API: ok')).toBeVisible()
    await expect(page.getByText('SQLite: ok')).toBeVisible()

    for (const r of ROUTES) {
      await page.goto(r.path)
      await expect(page).toHaveTitle(new RegExp(r.titlePart))
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      )
      expect(overflow).toBeLessThanOrEqual(2)
    }

    // Direct URL browser refresh preservation
    await page.goto('/network')
    await page.reload()
    await expect(page.getByText('Connected: 20/20 Hubs')).toBeVisible()

    // 404 fallback
    await page.goto('/nonexistent-route-phase6')
    await expect(page.getByText(/404 — Simulation Route Not Found/i)).toBeVisible()

    expect(consoleErrors).toEqual([])
    expect(pageErrors).toEqual([])
    expect(apiFailures).toEqual([])
  })

  test('verifies cinematic train Play/Pause/Resume, speed controls, reduced-motion, and captures Overview screenshot', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')

    await expect(page.getByText('MOVING 1×')).toBeVisible()
    await page.getByRole('button', { name: /Pause train animation/i }).click()
    await expect(page.getByText('PAUSED')).toBeVisible()

    const wheelPausedState = await page
      .locator('.train-anim-wheel')
      .first()
      .evaluate((el) => getComputedStyle(el).animationPlayState)
    expect(wheelPausedState).toBe('paused')

    await page.getByRole('button', { name: /Resume train animation/i }).click()
    await expect(page.getByText('MOVING 1×')).toBeVisible()

    await page.getByRole('button', { name: '2.5×' }).click()
    await expect(page.getByText('MOVING 2.5×')).toBeVisible()

    // Run unified 6-module snapshot backed by Python + SQLite
    await page.getByRole('button', { name: /Run 6-Module Simulation Snapshot/i }).click()
    await expect(page.getByText(/Saved Run:/i)).toBeVisible({ timeout: 20_000 })

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '01-overview-desktop.png'), fullPage: false })

    // Verify prefers-reduced-motion: reduce
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.reload()
    await expect(page.getByText('Reduced Motion Active')).toBeVisible()
    await expect(page.getByTestId('cinematic-train-hero').getByText('PAUSED', { exact: true })).toBeVisible()
  })

  test('verifies 20-hub India Railway Network search, zoom/pan/reset, corridor legend, and overlay load', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/network')

    await expect(
      page.getByText('Illustrative railway network — simulated routes, not live railway operations.'),
    ).toBeVisible()
    await expect(page.getByText('Connected: 20/20 Hubs')).toBeVisible()

    for (const group of [
      'Northern Trunk',
      'Western High-Density',
      'Central Diamond',
      'Eastern & Northeast',
      'East Coast Coromandel',
      'Southern Peninsula',
    ]) {
      await expect(page.getByRole('button', { name: new RegExp(group, 'i') })).toBeVisible()
    }

    // Search & station selection
    const search = page.getByRole('searchbox', { name: /Search railway hub station/i })
    await search.fill('Kochi')
    await expect(page.getByText('1/20')).toBeVisible()
    await expect(page.getByText('Ernakulam Junction (ERS)')).toBeVisible()
    await search.fill('')

    // Overlay real workload stats
    await page.getByRole('button', { name: /Overlay Simulated Load/i }).click()
    await expect(page.getByText(/Overlay Digest:/i)).toBeVisible({ timeout: 15_000 })

    // Zoom & reset
    await page.getByRole('button', { name: /Zoom in India map/i }).click()
    await expect(page.getByRole('button', { name: /Reset map zoom and pan/i })).toContainText('135%')

    // Pan drag on SVG canvas
    const svg = page.getByRole('img', { name: /Interactive 20-hub India railway network map/i })
    const box = await svg.boundingBox()
    if (box) {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      await page.mouse.down()
      await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2 + 25)
      await page.mouse.up()
    }

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '02-india-network-20hubs.png'), fullPage: false })
    await page.getByRole('button', { name: /Reset map zoom and pan/i }).click()
    await expect(page.getByRole('button', { name: /Reset map zoom and pan/i })).toContainText('100%')
  })

  test('executes all 6 COA modules + Workload Generator + SQLite persistence end-to-end', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })

    // Workload Generator: Normal + Peak modes + optional arrival rate
    await page.goto('/workload')
    await page.locator('#wl-pattern').selectOption('normal')
    await page.locator('#wl-arrival-rate').fill('250')
    await page.getByRole('button', { name: /Generate Workload Trace/i }).click()
    await expect(page.getByText(/normal mode/i)).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText('250.0 req/s')).toBeVisible()
    await page.locator('#wl-pattern').selectOption('peak')
    await page.locator('#wl-arrival-rate').fill('')
    await page.getByRole('button', { name: /Generate Workload Trace/i }).click()
    await expect(page.getByText(/peak mode/i)).toBeVisible({ timeout: 15_000 })

    // Module 1: Cache Lab
    await page.goto('/cache')
    await page.getByRole('button', { name: /Run Cache Simulation/i }).click()
    await expect(page.getByText(/AMAT \(Cycles\)/i)).toBeVisible()
    await expect(page.getByText(/32-Bit Address Decomposition/i)).toBeVisible({ timeout: 15_000 })
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '03-cache-lab.png'), fullPage: false })

    // Module 2: Virtual Memory Lab (static + storage I/O mode)
    await page.goto('/virtual-memory')
    await page.getByRole('button', { name: /Run VM Simulation/i }).click()
    await expect(page.getByText(/TLB Hit Ratio/i)).toBeVisible({ timeout: 15_000 })
    await page.locator('#vm-io-storage-toggle').check()
    await page.locator('#vm-storage-io-mode').selectOption('dma_cycle_stealing')
    await page.getByRole('button', { name: /Run VM Simulation/i }).click()
    await expect(page.getByText(/Simulated secondary-storage activity via Python I\/O controller/i)).toBeVisible({ timeout: 15_000 })

    // Module 3: IEEE 754 Fare Arithmetic Lab
    await page.goto('/arithmetic')
    await page.getByRole('button', { name: /Evaluate binary32 Fare/i }).click()
    await expect(page.getByText(/Binary32 vs Exact Decimal Component Comparison/i)).toBeVisible({ timeout: 15_000 })

    // Module 4: I/O & DMA Lab
    await page.goto('/io')
    await page.getByRole('button', { name: /Compare PIO vs Interrupt vs DMA/i }).click()
    await expect(page.getByText(/Detailed I\/O & DMA Comparison Table/i)).toBeVisible({ timeout: 15_000 })

    // Module 5: Parallel Processing Lab
    await page.goto('/parallel')
    await page.getByRole('button', { name: /Run 1\/2\/4\/8-Core Simulation/i }).click()
    await expect(page.getByText(/Theoretical Amdahl vs Modelled Multi-Core Speedup/i)).toBeVisible({ timeout: 15_000 })

    // Module 6: Performance Analytics + 8 comparative sweeps + SQLite history
    await page.goto('/analytics')
    await page.getByRole('button', { name: /Generate All 8 Comparative Charts/i }).click()
    await expect(page.getByText(/8\. Parallel Thread Scaling/i)).toBeVisible({ timeout: 25_000 })
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '04-performance-analytics.png'), fullPage: false })

    // Experiments & Results verifies persisted records from earlier unified run
    await page.goto('/experiments')
    await expect(page.getByText(/Overview Snapshot/i).first()).toBeVisible({ timeout: 15_000 })
  })

  test('verifies tablet and mobile responsive viewports without overflow and functional drawer', async ({ page }) => {
    // Tablet 820x1024
    await page.setViewportSize({ width: 820, height: 1024 })
    await page.goto('/')
    const tabletOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    )
    expect(tabletOverflow).toBeLessThanOrEqual(2)

    // Narrow mobile 390x844
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/')
    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    )
    expect(mobileOverflow).toBeLessThanOrEqual(2)

    const menuBtn = page.getByRole('button', { name: /Toggle navigation menu/i })
    await expect(menuBtn).toBeVisible()
    await menuBtn.click()
    await expect(page.getByRole('complementary', { name: /Primary Navigation/i })).toHaveClass(/open/)
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '05-mobile-drawer.png'), fullPage: false })
    await page.getByRole('button', { name: /Close navigation drawer/i }).click()
  })
})
