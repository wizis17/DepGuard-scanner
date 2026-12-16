import type { ScanDetail } from './api/projects'

/**
 * The line under the title (style guide §7): what needs attention, from the counts already on
 * the page. Never anything new.
 */
export function attentionLine(scan: ScanDetail): string {
  const { CRITICAL: critical, HIGH: high } = scan.severityCounts
  const parts = [critical > 0 ? `${critical} critical` : '', high > 0 ? `${high} high` : ''].filter(Boolean)
  if (parts.length > 0) return `${parts.join(' and ')} ${critical + high === 1 ? 'finding needs' : 'findings need'} attention`
  if (scan.findingCount > 0) return 'No critical or high findings'
  return scan.status === 'COMPLETED' ? 'No known advisories' : 'No known advisories in the packages that could be checked'
}
