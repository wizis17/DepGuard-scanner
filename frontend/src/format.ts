import type { ScanStatus } from './api/projects'

const dateTime = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

/** "1 Dec 2026, 14:32" in the viewer's time zone (wireframe format). */
export function formatDateTime(iso: string): string {
  return dateTime.format(new Date(iso))
}

export const scanStatusLabel: Record<ScanStatus, string> = {
  PENDING: 'Waiting',
  RUNNING: 'Running',
  COMPLETED: 'Completed',
  PARTIAL: 'Partial',
  FAILED: 'Failed',
}
