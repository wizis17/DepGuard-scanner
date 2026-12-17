import { Fragment, useState, type ReactNode } from 'react'
import { Link, type To } from 'react-router'
import type { Finding, ScanDetail, Severity } from '../api/projects'
import { card, cardHead, chip, chipCount, iconTile, pill } from './button-styles'
import { SeverityBadge } from './SeverityBadge'

type Filter = 'all' | 'critical-high' | 'direct' | 'has-fix'

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

const SEVERITIES: { severity: Severity; label: string; text: string; bar: string }[] = [
  { severity: 'CRITICAL', label: 'Critical', text: 'text-sev-critical', bar: 'bg-sev-critical' },
  { severity: 'HIGH', label: 'High', text: 'text-sev-high', bar: 'bg-sev-high' },
  { severity: 'MEDIUM', label: 'Medium', text: 'text-sev-medium', bar: 'bg-sev-medium' },
  { severity: 'LOW', label: 'Low', text: 'text-sev-low', bar: 'bg-sev-low' },
  { severity: 'UNKNOWN', label: 'Unknown', text: 'text-sev-unknown', bar: 'bg-sev-unknown' },
]

const FILTERS: { id: Filter; label: string; keep: (f: Finding) => boolean }[] = [
  { id: 'all', label: 'All', keep: () => true },
  { id: 'critical-high', label: 'Critical and High', keep: (f) => f.severity === 'CRITICAL' || f.severity === 'HIGH' },
  { id: 'direct', label: 'Direct only', keep: (f) => f.isDirect },
  { id: 'has-fix', label: 'Has a fix', keep: (f) => f.fixedVersion !== null },
]

function matchesSearch(finding: Finding, query: string) {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return [finding.packageName, `${finding.packageName}@${finding.version}`, finding.osvId, finding.summary ?? ''].some((text) =>
    text.toLowerCase().includes(q),
  )
}

function CardIcon({ children }: { children: ReactNode }) {
  return (
    <span className={iconTile} aria-hidden="true">
      <svg viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="1.6">
        {children}
      </svg>
    </span>
  )
}

const shield = <path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6l7-3z" />

/** "Comes from" (wireframe 6): Direct, or the shortest chain into the project (D40). */
function ComesFrom({ finding }: { finding: Finding }) {
  if (finding.isDirect || !finding.via || finding.via.length < 2) {
    return (
      <span className="inline-block rounded-full border border-rule px-2 py-px text-xs text-muted">
        {finding.isDirect ? 'Direct' : 'Transitive'}
      </span>
    )
  }
  const via = finding.via
  return (
    <span className="whitespace-nowrap font-mono text-xs">
      {via.map((name, i) => (
        <Fragment key={i}>
          {i > 0 && <span className="text-muted"> › </span>}
          <span className={i === via.length - 1 ? 'font-semibold' : 'text-muted'}>{name}</span>
        </Fragment>
      ))}
    </span>
  )
}

/**
 * The key numbers (style guide §8): a big number with a small pill beside it. Only numbers the
 * page already has: findings (and the most severe group), packages scanned, findings with a fix.
 */
export function KeyNumbers({ scan, withFix }: { scan: ScanDetail; withFix?: number }) {
  const worst = SEVERITIES.find((s) => s.severity !== 'UNKNOWN' && scan.severityCounts[s.severity] > 0)
  return (
    <div className="flex flex-wrap gap-x-16 gap-y-5">
      <div>
        <p className="text-[15px] text-muted">Findings</p>
        <p className="mt-1 flex items-center gap-3">
          <span className="text-5xl leading-none font-normal tracking-tight tabular-nums">{scan.findingCount}</span>
          {worst && (
            <span className={`${pill} bg-sev-${worst.severity.toLowerCase()}-soft ${worst.text}`}>
              <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
              {`${scan.severityCounts[worst.severity]} ${worst.label.toLowerCase()}`}
            </span>
          )}
        </p>
      </div>
      <div role="group" aria-label="Packages scanned">
        <p className="text-[15px] text-muted">Packages scanned</p>
        <p className="mt-1 flex items-center gap-3">
          <span className="text-5xl leading-none font-normal tracking-tight tabular-nums">{scan.packages.total}</span>
          <span className={pill}>{`${scan.packages.direct} direct, ${scan.packages.total - scan.packages.direct} transitive`}</span>
        </p>
      </div>
      {withFix !== undefined && scan.findingCount > 0 && (
        <div>
          <p className="text-[15px] text-muted">Have a fix</p>
          <p className="mt-1 flex items-center gap-3">
            <span className="text-5xl leading-none font-normal tracking-tight tabular-nums">{withFix}</span>
            <span className={pill}>{withFix === scan.findingCount ? 'all findings' : `of ${scan.findingCount}`}</span>
          </p>
        </div>
      )}
    </div>
  )
}

/** Counts per severity with one bar split by them (style guide §8); also on the landing page. */
export function SeverityCard({ scan }: { scan: ScanDetail }) {
  return (
    <section aria-labelledby="by-severity" className={card}>
      <div className={cardHead}>
        <CardIcon>{shield}</CardIcon>
        <h2 id="by-severity" className="text-lg font-medium">
          By severity
        </h2>
        <p className="ml-auto text-[13px] text-muted">As the advisories state it, never guessed</p>
      </div>
      <div className="grid grid-cols-2 gap-5 px-5 pt-5 pb-2 sm:grid-cols-5">
        {SEVERITIES.map((s) => (
          <div key={s.severity} role="group" aria-label={s.label}>
            <p className="text-sm text-muted">{s.label}</p>
            {/* A zero is grey: only groups that have findings draw the eye. */}
            <p className={`text-[34px] leading-tight font-normal tabular-nums ${scan.severityCounts[s.severity] > 0 ? s.text : 'text-muted'}`}>
              {scan.severityCounts[s.severity]}
            </p>
          </div>
        ))}
      </div>
      <div aria-hidden="true" className="mx-5 mt-2 mb-5 flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-sunken">
        {SEVERITIES.filter((s) => scan.severityCounts[s.severity] > 0).map((s) => (
          <span key={s.severity} className={s.bar} style={{ flex: scan.severityCounts[s.severity] }} />
        ))}
      </div>
    </section>
  )
}

/**
 * The findings table (wireframe 6), for use inside a card. Below md its rows stack as cards
 * (phone), so each finding is in the page once. A package opens its finding panel (12.2).
 */
export function FindingsTable({
  findings,
  linkTo = (finding) => ({ search: `?finding=${encodeURIComponent(finding.id)}` }),
}: {
  findings: Finding[]
  /** Where a package opens its finding; the landing page sends it to /sample. */
  linkTo?: (finding: Finding) => To
}) {
  return (
    <table className="block w-full text-left md:table">
      <caption className="sr-only">Findings</caption>
      <thead className="hidden bg-sunken text-xs text-muted md:table-header-group">
        <tr>
          <th scope="col" className="px-5 py-2.5 font-medium">
            Severity
          </th>
          <th scope="col" className="px-5 py-2.5 font-medium">
            Package
          </th>
          <th scope="col" className="px-5 py-2.5 font-medium">
            Advisory
          </th>
          <th scope="col" className="px-5 py-2.5 font-medium">
            Comes from
          </th>
          <th scope="col" className="px-5 py-2.5 font-medium">
            Fixed in
          </th>
        </tr>
      </thead>
      <tbody className="block md:table-row-group">
        {findings.map((finding) => (
          <tr key={finding.id} className="grid gap-1 border-t border-rule px-5 py-3.5 first:border-t-0 md:table-row md:px-0 md:py-0 md:first:border-t">
            <td className="align-top md:px-5 md:py-3.5">
              <SeverityBadge severity={finding.severity} />
            </td>
            <td className="align-top font-mono text-sm whitespace-nowrap md:px-5 md:py-3.5">
              <Link to={linkTo(finding)} className="hover:underline">
                {finding.packageName}@{finding.version}
              </Link>
            </td>
            <td className="align-top text-sm md:px-5 md:py-3.5">
              <span className="block font-mono text-xs text-muted">{finding.osvId}</span>
              {finding.summary && <span className="block">{finding.summary}</span>}
            </td>
            <td className="align-top md:px-5 md:py-3.5">
              <ComesFrom finding={finding} />
            </td>
            <td className="align-top text-sm md:px-5 md:py-3.5">
              <span className="text-muted md:hidden">Fixed in </span>
              {finding.fixedVersion ? <span className="font-mono">{finding.fixedVersion}</span> : <span className="text-muted">Not provided</span>}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** A finished scan's results (tracker 12.1, restyled in 12.5): note, key numbers, severity, findings. */
export function ScanResults({ scan, findings }: { scan: ScanDetail; findings: Finding[] }) {
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')

  const shown = findings.filter((f) => FILTERS.find((x) => x.id === filter)!.keep(f) && matchesSearch(f, query))
  const affectedPackages = new Set(findings.map((f) => `${f.packageName}@${f.version} ${f.path ?? ''}`)).size
  const clean = Math.max(0, scan.packages.total - affectedPackages - scan.packages.unchecked)

  return (
    <>
      {scan.status === 'PARTIAL' && (
        <div role="note" aria-label="Partial scan" className="grid gap-1 rounded-2xl border border-rule bg-sunken px-5 py-4">
          <p className="font-semibold">Partial scan</p>
          {scan.packages.unchecked > 0 && (
            <p className="text-sm">
              {plural(scan.packages.unchecked, "package couldn't be checked", "packages couldn't be checked")}: OSV gave no usable answer, so
              they are not shown as clean.
            </p>
          )}
          {scan.packages.skipped > 0 && (
            <p className="text-sm">
              {plural(scan.packages.skipped, 'lockfile entry was skipped', 'lockfile entries were skipped')} (for example, packages not from
              the npm registry).
            </p>
          )}
        </div>
      )}

      <KeyNumbers scan={scan} withFix={findings.filter((f) => f.fixedVersion !== null).length} />
      <SeverityCard scan={scan} />

      {findings.length === 0 ? (
        <p className={`${card} px-5 py-4`}>
          {scan.status === 'COMPLETED'
            ? `No known advisories for these ${scan.packages.total} packages.`
            : 'No known advisories in the packages that could be checked.'}
        </p>
      ) : (
        <section aria-label="Findings list" className={`${card} overflow-hidden`}>
          <div className={cardHead}>
            <CardIcon>
              <path d="M4 6h16M4 12h16M4 18h16" />
            </CardIcon>
            <h2 className="text-lg font-medium">Findings</h2>
            <p className="ml-auto text-[13px] text-muted">Most severe first, then direct packages</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 px-5 py-3.5">
            {FILTERS.map((option) => {
              const count = findings.filter(option.keep).length
              const on = filter === option.id
              return (
                <button key={option.id} type="button" aria-pressed={on} onClick={() => setFilter(option.id)} className={chip(on)}>
                  {option.label} <span className={chipCount(on)}>{count}</span>
                </button>
              )
            })}
            <input
              type="search"
              aria-label="Search package or advisory"
              placeholder="Search package or advisory"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="min-w-0 basis-full rounded-full border border-rule bg-surface px-4 py-2 text-sm sm:ml-auto sm:max-w-xs sm:flex-1 sm:basis-auto"
            />
          </div>

          {shown.length === 0 ? (
            <p className="border-t border-rule px-5 py-4 text-muted">No findings match.</p>
          ) : (
            <FindingsTable findings={shown} />
          )}
          <p className="border-t border-rule px-5 py-3.5 text-[13px] text-muted">
            {`${plural(findings.length, 'finding', 'findings')} in ${plural(affectedPackages, 'package', 'packages')}. ${plural(
              clean,
              'package has',
              'packages have',
            )} no known advisory.`}
          </p>
        </section>
      )}
    </>
  )
}
