import { Link, Navigate } from 'react-router'
import type { Finding } from '../api/projects'
import { useAuth } from '../auth/auth-context'
import { card, primaryButton, secondaryButton } from '../components/button-styles'
import { FindingsTable, KeyNumbers, SeverityCard } from '../components/ScanResults'
import { SeverityBadge } from '../components/SeverityBadge'
import { sampleReport } from '../sample/sample-report'

const { scan, findings } = sampleReport

/** The most severe finding of a package in the sample, for the lockfile excerpt. */
const worstOf = (name: string) => findings.find((f) => f.packageName === name)!

/** Two real entries of the sample lockfile, with the line that makes each vulnerable. */
const EXCERPT: { finding: Finding; resolved: string; extra: string }[] = [
  { finding: worstOf('lodash'), resolved: 'https://registry.npmjs.org/lodash/-/lodash-4.17.20.tgz', extra: '"license": "MIT"' },
  { finding: worstOf('qs'), resolved: 'https://registry.npmjs.org/qs/-/qs-6.7.0.tgz', extra: '"engines": { "node": ">=0.6" }' },
]

const STEPS = [
  { title: 'Upload lockfile', text: 'Drop in package-lock.json, and optionally package.json. Nothing is installed or run.' },
  { title: 'Match against OSV', text: 'Every package and exact version is checked against published advisories in the OSV database.' },
  { title: 'Fix what matters first', text: 'Findings are sorted by severity, with the version that fixes each one when the advisory gives it.' },
]

const FEATURES = [
  { title: 'Direct and transitive scan', text: 'Every package in the lockfile, including the ones your dependencies pull in.' },
  { title: 'Grouped by severity', text: 'Critical to Low as the advisory states it. Missing severity is shown as Unknown, never guessed.' },
  { title: 'Fixed-version guidance', text: 'The version that fixes each advisory, and how the package gets into your project.' },
  { title: 'Scan history and compare', text: 'See which findings are new and which you resolved since the last scan.' },
]

function Excerpt() {
  return (
    <figure aria-label="package-lock.json" className={`${card} overflow-hidden text-sm`}>
      <figcaption className="flex justify-between border-b border-rule px-5 py-3 font-mono text-xs text-muted">
        <span>package-lock.json</span>
        <span>{`${EXCERPT.length} of ${scan.findingCount} findings`}</span>
      </figcaption>
      {EXCERPT.map(({ finding, resolved, extra }) => (
        <div key={finding.id} className="grid border-b border-rule last:border-b-0 sm:grid-cols-[1fr_14rem]">
          <pre className="overflow-x-auto bg-sunken/50 px-5 py-4 font-mono text-xs leading-6">
            {`"node_modules/${finding.packageName}": {\n`}
            <mark className="bg-transparent text-ink">
              <span className="border-l-2 border-sev-high pl-1 font-semibold">{`  "version": "${finding.version}",`}</span>
            </mark>
            {`\n  "resolved": "${resolved}",\n  ${extra}\n},`}
          </pre>
          <div className="grid content-start gap-1.5 border-t border-rule px-5 py-4 sm:border-t-0 sm:border-l">
            <span>
              <SeverityBadge severity={finding.severity} />
            </span>
            <span className="font-mono text-xs">{finding.osvId}</span>
            <span className="text-[13px]">{finding.summary}</span>
            {!finding.isDirect && finding.via && finding.via.length > 1 && (
              <span className="text-xs text-muted">via {finding.via.slice(0, -1).join(' › ')}</span>
            )}
            {finding.fixedVersion && <span className="text-xs font-semibold">Fixed in {finding.fixedVersion}</span>}
          </div>
        </div>
      ))}
    </figure>
  )
}

/**
 * / — the public landing page (tracker 12.3, wireframe 1, style v2), for visitors. A signed-in user
 * goes straight to their projects (D45). All its data is the stored demo scan (D43).
 */
export function LandingPage() {
  const { state } = useAuth()
  // Until the session is known, show nothing of the page, so a signed-in user never sees it flash.
  if (state.status === 'checking') {
    return (
      <p role="status" className="grid min-h-[50dvh] place-items-center text-muted">
        Loading…
      </p>
    )
  }
  if (state.status === 'signed-in') return <Navigate to="/projects" replace />

  return (
    <main className="mx-auto grid max-w-6xl gap-20 px-4 py-14 sm:px-6">
      <section className="grid items-center gap-10 lg:grid-cols-2">
        <div className="grid gap-6">
          <h1 className="text-[40px] leading-[1.05] font-medium tracking-tight sm:text-[54px]">Find known vulnerabilities in your npm dependencies</h1>
          <p className="text-lg text-muted">
            Upload your <code className="font-mono text-ink">package-lock.json</code>. DepGuard lists every direct and transitive package,
            checks each exact version against the OSV database and shows which version fixes each problem.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link to="/sign-up" className={primaryButton}>
              Get started
            </Link>
            <Link to="/sample" className={`${secondaryButton} h-11`}>
              See a sample report
            </Link>
          </div>
        </div>
        <Excerpt />
      </section>

      <section id="how-it-works" aria-labelledby="how-title" className="grid scroll-mt-6 gap-8">
        <h2 id="how-title" className="text-3xl font-medium tracking-tight">
          How it works
        </h2>
        <ol className="grid gap-5 sm:grid-cols-3">
          {STEPS.map((step, i) => (
            <li key={step.title} className={`${card} grid content-start gap-2 p-6`}>
              <span aria-hidden="true" className="grid size-9 place-items-center rounded-full bg-action text-sm font-semibold text-action-ink">
                {i + 1}
              </span>
              <h3 className="mt-2 text-lg font-medium">{step.title}</h3>
              <p className="text-sm text-muted">{step.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="example-title" className="grid gap-6">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <div>
            <h2 id="example-title" className="text-3xl font-medium tracking-tight">
              What a scan looks like
            </h2>
            <p className="mt-2 text-muted">A demo project (a small Express API, {scan.packages.total} packages) scanned by DepGuard.</p>
          </div>
          <Link to="/sample" className="text-sm font-semibold text-brand hover:underline">
            See the full sample report
          </Link>
        </div>
        <KeyNumbers scan={scan} />
        <SeverityCard scan={scan} />
        <div className={`${card} overflow-hidden`}>
          <FindingsTable
            findings={findings.slice(0, 3)}
            linkTo={(finding) => ({ pathname: '/sample', search: `?finding=${encodeURIComponent(finding.id)}` })}
          />
        </div>
      </section>

      <section aria-labelledby="features-title" className="grid gap-8">
        <h2 id="features-title" className="text-3xl font-medium tracking-tight">
          What you get
        </h2>
        <ul className="grid gap-x-10 gap-y-6 sm:grid-cols-2">
          {FEATURES.map((feature) => (
            <li key={feature.title} className="grid gap-1.5 border-t border-rule pt-5">
              <h3 className="text-lg font-medium">{feature.title}</h3>
              <p className="text-[15px] text-muted">{feature.text}</p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-label="What DepGuard does and does not do" className="grid gap-5 sm:grid-cols-2">
        <div className={`${card} grid gap-2 p-6`}>
          <h2 className="text-lg font-medium">Files are parsed, never executed</h2>
          <p className="text-[15px] text-muted">Your lockfile is read as JSON. DepGuard never installs packages or runs scripts from your project.</p>
        </div>
        <div className={`${card} grid gap-2 p-6`}>
          <h2 className="text-lg font-medium">Detects known advisories only</h2>
          <p className="text-[15px] text-muted">
            Results come from published OSV advisories. A clean scan means no known issue, not that the code is safe.
          </p>
        </div>
      </section>
    </main>
  )
}
