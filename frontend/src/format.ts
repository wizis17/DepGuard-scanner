import type { ScanStatus, ScanSummary } from './api/projects'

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

/** "3 KB", "212 KB", "7.4 MB": binary units, as file managers show them. */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, '')} MB`
}

/**
 * What a finished scan found, next to its status (D36); null while it runs or if it failed.
 * A partial scan's "no findings" only covers the packages that could be checked.
 */
export function findingSummary({ status, findingCount }: Pick<ScanSummary, 'status' | 'findingCount'>): string | null {
  if (status !== 'COMPLETED' && status !== 'PARTIAL') return null
  if (findingCount > 0) return `${findingCount} ${findingCount === 1 ? 'finding' : 'findings'}`
  return status === 'COMPLETED' ? 'No findings' : 'No findings in the packages checked'
}

/** Labels from guide §10. */
export const scanStatusLabel: Record<ScanStatus, string> = {
  PENDING: 'Queued',
  RUNNING: 'Running',
  COMPLETED: 'Completed',
  PARTIAL: 'Partial',
  FAILED: 'Failed',
}
