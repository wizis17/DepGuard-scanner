import type { Severity } from '../api/projects'

const LABELS: Record<Severity, string> = {
  CRITICAL: 'Critical',
  HIGH: 'High',
  MEDIUM: 'Medium',
  LOW: 'Low',
  UNKNOWN: 'Unknown',
}

// Severity colours are only for a finding's severity (style guide §2). The label is always
// written out, so the colour is never the only way to tell.
const STYLES: Record<Severity, string> = {
  CRITICAL: 'bg-sev-critical-soft text-sev-critical',
  HIGH: 'bg-sev-high-soft text-sev-high',
  MEDIUM: 'bg-sev-medium-soft text-sev-medium',
  LOW: 'bg-sev-low-soft text-sev-low',
  UNKNOWN: 'bg-sev-unknown-soft text-sev-unknown',
}

export function SeverityBadge({ severity }: { severity: Severity }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[13px] font-medium ${STYLES[severity]}`}>
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {LABELS[severity]}
    </span>
  )
}
