import { Fragment, useState } from 'react'
import { Link, type To } from 'react-router'
import type { Finding, ScanDetail, Severity } from '../api/projects'
import { SeverityBadge } from './SeverityBadge'

type Filter = 'all' | 'critical-high' | 'direct' | 'has-fix'

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

const TILES: { severity: Severity; label: string; border: string; text: string }[] = [
  { severity: 'CRITICAL', label: 'Critical', border: 'border-l-sev-critical', text: 'text-sev-critical' },
  { severity: 'HIGH', label: 'High', border: 'border-l-sev-high', text: 'text-sev-high' },
  { severity: 'MEDIUM', label: 'Medium', border: 'border-l-sev-medium', text: 'text-sev-medium' },
  { severity: 'LOW', label: 'Low', border: 'border-l-sev-low', text: 'text-sev-low' },
  { severity: 'UNKNOWN', label: 'Unknown', border: 'border-l-sev-unknown border-dashed', text: 'text-sev-unknown' },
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

/** "Comes from" (wireframe 6): Direct, or the shortest chain into the project (D40). */
function ComesFrom({ finding }: { finding: Finding }) {
  if (finding.isDirect || !finding.via || finding.via.length < 2) {
    return (
      <span className="rounded border border-rule px-1.5 py-0.5 text-xs text-muted">{finding.isDirect ? 'Direct' : 'Transitive'}</span>
    )
  }
  const via = finding.via
  return (
    <span className="font-mono text-xs">
      {via.map((name, i) => (
        <Fragment key={i}>
          {i > 0 && <span className="text-muted"> › </span>}
          <span className={i === via.length - 1 ? 'font-bold' : 'text-muted'}>{name}</span>
        </Fragment>
      ))}
    </span>
  )
}

/** Counts per severity and packages scanned (wireframe 6); also on the landing page. */
export function SeverityTiles({ scan }: { scan: ScanDetail }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      {TILES.map((tile) => (
        <div
          key={tile.severity}
          role="group"
          aria-label={tile.label}
          className={`grid gap-1 rounded-xl border border-rule border-l-4 bg-surface px-4 py-3 ${tile.border}`}
        >
          <span className={`text-2xl font-extrabold ${tile.text}`}>{scan.severityCounts[tile.severity]}</span>
          <span className="text-sm font-semibold">{tile.label}</span>
        </div>
      ))}
      <div role="group" aria-label="Packages scanned" className="col-span-2 grid gap-1 rounded-xl border border-rule bg-surface px-4 py-3 sm:col-span-1">
        <span className="text-2xl font-extrabold">{scan.packages.total}</span>
        <span className="text-sm font-semibold">Packages scanned</span>
        <span className="text-xs text-muted">{`${scan.packages.direct} direct, ${scan.packages.total - scan.packages.direct} transitive`}</span>
      </div>
    </div>
  )
}

/**
 * The findings table (wireframe 6). One table; below md its rows stack as cards (phone), so each
 * finding is in the page once. A package opens the finding panel through `?finding=` (12.2).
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
    <div className="overflow-hidden rounded-xl border border-rule bg-surface">
      <table className="block w-full text-left md:table">
        <caption className="sr-only">Findings</caption>
        <thead className="hidden border-b border-rule text-sm text-muted md:table-header-group">
          <tr>
            <th scope="col" className="px-4 py-3 font-semibold">
              Severity
            </th>
            <th scope="col" className="px-4 py-3 font-semibold">
              Package
            </th>
            <th scope="col" className="px-4 py-3 font-semibold">
              Advisory
            </th>
            <th scope="col" className="px-4 py-3 font-semibold">
              Comes from
            </th>
            <th scope="col" className="px-4 py-3 font-semibold">
              Fixed in
            </th>
          </tr>
        </thead>
        <tbody className="block md:table-row-group">
          {findings.map((finding) => (
            <tr key={finding.id} className="grid gap-1 border-b border-rule px-4 py-3 last:border-b-0 md:table-row md:px-0 md:py-0">
              <td className="md:px-4 md:py-3">
                <SeverityBadge severity={finding.severity} />
              </td>
              <td className="font-mono text-sm md:px-4 md:py-3">
                <Link to={linkTo(finding)} className="hover:underline">
                  {finding.packageName}@{finding.version}
                </Link>
              </td>
              <td className="md:px-4 md:py-3">
                <span className="block font-mono text-xs text-muted">{finding.osvId}</span>
                {finding.summary && <span className="block text-sm">{finding.summary}</span>}
              </td>
              <td className="md:px-4 md:py-3">
                <ComesFrom finding={finding} />
              </td>
              <td className="text-sm md:px-4 md:py-3">
                <span className="text-muted md:hidden">Fixed in </span>
                {finding.fixedVersion ? <span className="font-mono">{finding.fixedVersion}</span> : <span className="text-muted">Not provided</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** A finished scan's results: partial-scan note, tiles, search and filters, table, totals (tracker 12.1). */
export function ScanResults({ scan, findings }: { scan: ScanDetail; findings: Finding[] }) {
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')

  const shown = findings.filter((f) => FILTERS.find((x) => x.id === filter)!.keep(f) && matchesSearch(f, query))
  const affectedPackages = new Set(findings.map((f) => `${f.packageName}@${f.version} ${f.path ?? ''}`)).size
  const clean = Math.max(0, scan.packages.total - affectedPackages - scan.packages.unchecked)

  return (
    <>
      {scan.status === 'PARTIAL' && (
        <div role="note" aria-label="Partial scan" className="grid gap-1 rounded-xl border border-rule bg-surface-2 px-5 py-4">
          <p className="font-bold">Partial scan</p>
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

      <SeverityTiles scan={scan} />

      {findings.length === 0 ? (
        <p className="rounded-xl border border-rule bg-surface px-5 py-4">
          {scan.status === 'COMPLETED'
            ? `No known advisories for these ${scan.packages.total} packages.`
            : 'No known advisories in the packages that could be checked.'}
        </p>
      ) : (
        <section aria-label="Findings list" className="grid gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              aria-label="Search package or advisory"
              placeholder="Search package or advisory"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="min-w-0 basis-full rounded-lg border border-rule bg-surface px-3 py-2 text-sm sm:max-w-sm sm:flex-1 sm:basis-auto"
            />
            {FILTERS.map((option) => {
              const count = findings.filter(option.keep).length
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={filter === option.id}
                  onClick={() => setFilter(option.id)}
                  className={`rounded-full border px-3 py-1 text-sm ${
                    filter === option.id ? 'border-ink font-semibold text-ink' : 'border-rule text-muted hover:text-ink'
                  }`}
                >
                  {`${option.label} ${count}`}
                </button>
              )
            })}
          </div>

          {shown.length === 0 ? (
            <p className="rounded-xl border border-rule bg-surface px-5 py-4 text-muted">No findings match.</p>
          ) : (
            <FindingsTable findings={shown} />
          )}
          <p className="text-sm text-muted">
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
