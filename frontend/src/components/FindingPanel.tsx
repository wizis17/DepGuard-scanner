import { Fragment, useEffect, useRef, useState } from 'react'
import { getFinding, type ApiResult, type FindingDetail, type PathStep, type Remediation, type Severity } from '../api/projects'
import { secondaryButton } from './button-styles'
import { FormAlert } from './form'
import { SeverityBadge } from './SeverityBadge'

type Load = { status: 'loading' } | { status: 'not-found' } | { status: 'failed' } | { status: 'ready'; finding: FindingDetail }

const LABELS: Record<Severity, string> = { CRITICAL: 'Critical', HIGH: 'High', MEDIUM: 'Medium', LOW: 'Low', UNKNOWN: 'Unknown' }

/** Where the panel gets a finding: the API, or the stored sample on /sample (12.3). */
export type FetchFinding = (findingId: string) => Promise<ApiResult<FindingDetail>>

async function loadFinding(findingId: string, sessionEnded: () => void, fetchFinding: FetchFinding): Promise<Load> {
  const result = await fetchFinding(findingId)
  if (result.ok) return { status: 'ready', finding: result.value }
  if (result.kind === 'signed-out') sessionEnded()
  return result.kind === 'not-found' ? { status: 'not-found' } : { status: 'failed' }
}

/** Severity as the advisory gives it (D34), never guessed (D3). */
function severityText(f: FindingDetail): string {
  if (f.severitySource === 'none' || f.severity === 'UNKNOWN') return 'Unknown. The advisory gives no severity or CVSS.'
  if (f.severitySource === 'cvss') return `${LABELS[f.severity]}, from the CVSS score ${f.cvssScore}`
  return f.cvssScore !== null ? `${LABELS[f.severity]}, CVSS score ${f.cvssScore}` : LABELS[f.severity]
}

function stepText(step: PathStep, projectName: string) {
  if (step.kind === 'project') return projectName
  if (step.kind === 'folder') return step.folder
  return step.version ? `${step.name}@${step.version}` : step.name
}

/**
 * "github.com/substack/minimist/commit/… (fix)": where a reference goes, from its own URL. The
 * path is kept (shortened), since an advisory often has a dozen links on the same site.
 */
function referenceLabel({ type, url }: { type: string; url: string }) {
  let place = url
  try {
    const { host, pathname } = new URL(url)
    const path = pathname.replace(/\/$/, '')
    place = host + (path.length > 40 ? `${path.slice(0, 39)}…` : path)
  } catch {
    // Not a URL the browser can read; show it as given.
  }
  return `${place} (${type.toLowerCase()})`
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[8rem_1fr] sm:gap-3">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  )
}

const Code = ({ children }: { children: React.ReactNode }) => <code className="font-mono">{children}</code>

/** A command or package.json entry, as plain selectable text (no copy button). */
const Command = ({ children }: { children: string }) => (
  <pre className="overflow-x-auto rounded-lg border border-rule bg-surface-2 px-3 py-2 font-mono text-sm">{children}</pre>
)

/** What to tell the developer, from the backend's advice (tracker 13.1, wireframe 7). */
function fixSteps(remediation: Exclude<Remediation, { kind: 'none' }>) {
  const { packageName: name, fixedVersion: fixed } = remediation
  if (remediation.kind === 'upgrade') {
    if (remediation.command === null)
      return (
        <p>
          Upgrade <Code>{name}</Code> to {fixed} or later.
        </p>
      )
    return (
      <>
        <p>Upgrade to a fixed version:</p>
        <Command>{remediation.command}</Command>
      </>
    )
  }
  if (remediation.override === null || remediation.command === null)
    return (
      <p>
        Upgrade <Code>{name}</Code> to {fixed} or later. DepGuard shows no command because the package name or version contains characters npm
        doesn't allow.
      </p>
    )
  const { parent } = remediation
  return (
    <>
      {parent !== null ? (
        <p>
          You don't install <Code>{name}</Code> yourself; <Code>{parent}</Code> brings it in. Check whether a newer <Code>{parent}</Code> uses{' '}
          <Code>{name}</Code> {fixed} or later. Otherwise force the version under <Code>{parent}</Code> with an override in your project's root{' '}
          <Code>package.json</Code>:
        </p>
      ) : (
        <p>
          <Code>{name}</Code> comes in through another package. Force a fixed version with an override in your project's root <Code>package.json</Code>:
        </p>
      )}
      <Command>{`${remediation.override}\n${remediation.command}`}</Command>
      {/* npm takes one override per package, so several findings on one copy need the highest fix. */}
      <p className="text-sm">
        If other findings for <Code>{name}</Code> give a higher fixed version, use the highest one.
      </p>
    </>
  )
}

/** Nothing when the advisory gives no fix: the "Fixed version" row already says "Not provided". */
function SuggestedFix({ remediation }: { remediation: Remediation }) {
  if (remediation.kind === 'none') return null
  return (
    <section aria-labelledby="fix-title" className="grid gap-2">
      <h3 id="fix-title" className="font-semibold">
        Suggested fix
      </h3>
      {fixSteps(remediation)}
      <p className="text-sm text-muted">
        Review before upgrading. Read the advisory and the changelog and run your tests; a new version can change behaviour. DepGuard never changes
        your project.
      </p>
    </section>
  )
}

function Details({ finding, projectName }: { finding: FindingDetail; projectName: string }) {
  const titleId = 'finding-title'
  const count = finding.paths.length
  return (
    <>
      <div className="grid gap-2">
        <span>
          <SeverityBadge severity={finding.severity} />
        </span>
        <h2 id={titleId} className="text-2xl leading-tight font-medium tracking-tight">
          {finding.summary ?? finding.osvId}
        </h2>
      </div>

      <dl className="grid gap-3">
        <Row label="Package">
          <span className="font-mono">
            {finding.packageName}@{finding.version}
          </span>{' '}
          <span className="rounded-full bg-sunken px-2 py-0.5 text-xs text-muted">
            {finding.isDirect ? 'Direct dependency' : 'Transitive'}
            {finding.isDev ? ', dev only' : ''}
          </span>
        </Row>
        <Row label="Advisory">
          <a href={finding.advisoryUrl} target="_blank" rel="noopener noreferrer" className="font-mono text-brand underline">
            {finding.osvId}
            <span className="sr-only"> (opens osv.dev)</span>
          </a>
          {finding.aliases.length > 0 && <span className="block text-sm text-muted">Also {finding.aliases.join(', ')}</span>}
        </Row>
        <Row label="Severity">
          <span className="block">{severityText(finding)}</span>
          {finding.cvssVector && <span className="block break-all font-mono text-xs text-muted">{finding.cvssVector}</span>}
        </Row>
        <Row label="Affected range">
          {finding.affectedRange ? (
            <span className="font-mono">{finding.affectedRange}</span>
          ) : (
            <span className="text-muted">OSV lists this version as affected; the advisory's record gives no range for it.</span>
          )}
        </Row>
        <Row label="Fixed version">
          {finding.fixedVersion ? (
            <span className="font-mono">{finding.fixedVersion}</span>
          ) : (
            <span className="text-muted">Not provided. The advisory lists no fixed version; check it for workarounds.</span>
          )}
        </Row>
      </dl>

      <section aria-labelledby="paths-title" className="grid gap-2">
        <h3 id="paths-title" className="font-semibold">
          {finding.pathsRecorded
            ? `How it gets into your project (${count} ${count === 1 ? 'path' : 'paths'}${finding.morePaths ? ', and more' : ''})`
            : 'How it gets into your project'}
        </h3>
        {finding.pathsRecorded ? (
          <ul aria-label="Paths" className="grid gap-2">
            {finding.paths.map((path, i) => (
              <li key={i} className="rounded-lg border border-rule bg-surface-2 px-3 py-2 font-mono text-sm">
                {path.map((step, j) => (
                  <Fragment key={j}>
                    {j > 0 && <span className="text-muted"> › </span>}
                    <span className={j === path.length - 1 ? 'font-bold' : ''}>{stepText(step, projectName)}</span>
                  </Fragment>
                ))}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">
            Paths weren't recorded for this scan: it was made before DepGuard traced them. Upload the lockfile again to see them.
          </p>
        )}
      </section>

      <SuggestedFix remediation={finding.remediation} />

      {finding.references.length > 0 && (
        <section aria-labelledby="references-title" className="grid gap-2">
          <h3 id="references-title" className="font-semibold">
            More about this advisory
          </h3>
          <ul className="grid gap-1 text-sm">
            {finding.references.map((ref) => (
              <li key={ref.url}>
                <a href={ref.url} target="_blank" rel="noopener noreferrer" className="break-all text-brand underline">
                  {referenceLabel(ref)}
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}

/**
 * Tracker 12.2, wireframe 7. A panel over the results; on a phone it covers the screen. The
 * page keeps `?finding=` in the URL, so a finding can be linked and survives a refresh.
 */
export function FindingPanel({
  findingId,
  projectName,
  onClose,
  sessionEnded,
  fetchFinding = getFinding,
}: {
  findingId: string
  projectName: string
  onClose: () => void
  sessionEnded: () => void
  fetchFinding?: FetchFinding
}) {
  // Kept with the finding it belongs to, so opening another one shows "Loading…" until it arrives.
  const [loaded, setLoaded] = useState<{ id: string; load: Load } | null>(null)
  const closeButton = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    let current = true
    void loadFinding(findingId, sessionEnded, fetchFinding).then((load) => {
      if (current) setLoaded({ id: findingId, load })
    })
    return () => {
      current = false
    }
  }, [findingId, sessionEnded, fetchFinding])

  useEffect(() => {
    closeButton.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const load: Load = loaded && loaded.id === findingId ? loaded.load : { status: 'loading' }

  return (
    <aside
      role="dialog"
      aria-labelledby={load.status === 'ready' ? 'finding-title' : undefined}
      aria-label={load.status === 'ready' ? undefined : 'Finding'}
      className="fixed inset-0 z-20 grid content-start gap-5 overflow-y-auto bg-surface px-6 py-5 md:inset-y-0 md:left-auto md:right-0 md:w-[32rem] md:rounded-l-[20px] md:border-l md:border-rule md:shadow-[0_12px_32px_rgb(28_27_25/12%)] dark:shadow-none"
    >
      <div className="flex justify-end">
        <button ref={closeButton} type="button" className={secondaryButton} onClick={onClose}>
          Close
        </button>
      </div>
      {load.status === 'loading' && (
        <p role="status" className="text-muted">
          Loading finding…
        </p>
      )}
      {load.status === 'not-found' && <p>This finding was not found. It may belong to another scan.</p>}
      {load.status === 'failed' && (
        <div className="grid gap-3">
          <FormAlert title="Can't load this finding.">Check your connection and try again.</FormAlert>
          <div>
            <button
              type="button"
              className={secondaryButton}
              onClick={() => {
                setLoaded(null)
                void loadFinding(findingId, sessionEnded, fetchFinding).then((next) => setLoaded({ id: findingId, load: next }))
              }}
            >
              Try again
            </button>
          </div>
        </div>
      )}
      {load.status === 'ready' && <Details finding={load.finding} projectName={projectName} />}
    </aside>
  )
}
