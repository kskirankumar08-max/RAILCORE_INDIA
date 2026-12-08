import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { CinematicTrainHero } from '../src/components/railway/CinematicTrainHero'

function stubReducedMotion(reduced: boolean) {
  vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => ({
    matches: query === '(prefers-reduced-motion: reduce)' ? reduced : false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }) as MediaQueryList)
}

describe('Cinematic Animated Passenger Train Hero', () => {
  it('supports Pause, Resume, and speed controls with wheel freeze when paused', () => {
    stubReducedMotion(false)
    const { container } = render(
      <MemoryRouter>
        <CinematicTrainHero totalExperiments={4} avgL1HitRatio={0.85} avgSpeedup={2.75} />
      </MemoryRouter>,
    )

    expect(screen.getByText('MOVING 1×')).toBeInTheDocument()
    const wheels = container.querySelectorAll('.train-anim-wheel')
    expect(wheels.length).toBeGreaterThanOrEqual(10)
    expect(wheels[0]).not.toHaveClass('train-paused')

    // Pause freezes wheel rotation and switches button to Resume
    const pauseBtn = screen.getByRole('button', { name: /Pause train animation/i })
    fireEvent.click(pauseBtn)
    expect(screen.getByText('PAUSED')).toBeInTheDocument()
    expect(wheels[0]).toHaveClass('train-paused')

    // Resume restarts movement
    const resumeBtn = screen.getByRole('button', { name: /Resume train animation/i })
    fireEvent.click(resumeBtn)
    expect(screen.getByText('MOVING 1×')).toBeInTheDocument()
    expect(wheels[0]).not.toHaveClass('train-paused')

    // Speed adjustment updates speed badge & wheel animation duration
    const speed25Btn = screen.getByRole('button', { name: '2.5×' })
    fireEvent.click(speed25Btn)
    expect(speed25Btn).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('MOVING 2.5×')).toBeInTheDocument()
  })

  it('respects prefers-reduced-motion: reduce by disabling motion', () => {
    stubReducedMotion(true)
    const { container } = render(
      <MemoryRouter>
        <CinematicTrainHero totalExperiments={null} avgL1HitRatio={null} avgSpeedup={null} />
      </MemoryRouter>,
    )

    expect(screen.getByText('Reduced Motion Active')).toBeInTheDocument()
    expect(screen.getByText('PAUSED')).toBeInTheDocument()
    const wheel = container.querySelector('.train-anim-wheel')
    expect(wheel).toHaveClass('train-paused')
    const playBtn = screen.getByRole('button', { name: /Play train animation/i })
    expect(playBtn).toBeDisabled()
  })
})
