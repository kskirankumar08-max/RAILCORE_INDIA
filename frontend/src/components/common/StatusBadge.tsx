import type { ReactNode } from 'react'

export type BadgeTone = 'ok' | 'info' | 'pending' | 'error'

interface StatusBadgeProps {
  tone: BadgeTone
  children: ReactNode
}

export function StatusBadge({ tone, children }: StatusBadgeProps) {
  return <span className={`badge badge-${tone}`}>{children}</span>
}
