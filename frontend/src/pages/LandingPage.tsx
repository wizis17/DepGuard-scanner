import { useEffect } from 'react'
import { Link, Navigate, useLocation } from 'react-router'
import { useAuth } from '../auth/auth-context'
import { card, iconTile, primaryButton, secondaryButton } from '../components/button-styles'
import { LOGO_MARK_PATH } from '../components/logo-mark'
import { FindingsTable, KeyNumbers, SeverityCard } from '../components/ScanResults'
import { sampleReport } from '../sample/sample-report'

const { scan, findings } = sampleReport

/** Line icons (24 x 24, drawn with the text colour). Decoration only: always inside aria-hidden. */
const ICONS = {
  upload: (
    <>
      <path d="M12 15V4M7.5 8.5 12 4l4.5 4.5" />
      <path d="M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4" />
    </>
  ),
  match: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5M8 11l2 2 4-4" />
    </>
  ),
  fix: <path d="M14.7 6.3a4 4 0 0 0-5.4 5.2L4 16.8V20h3.2l5.3-5.3a4 4 0 0 0 5.2-5.4l-2.6 2.6-2.4-.6-.6-2.4z" />,
  layers: (
    <>
      <path d="m12 3 9 5-9 5-9-5z" />
      <path d="m3 13 9 5 9-5" />
    </>
  ),
  bars: <path d="M5 20V11M12 20V4M19 20v-6" />,
  arrowUp: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 16V8M8.5 11.5 12 8l3.5 3.5" />
    </>
  ),
  history: (
    <>
      <path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1L3.5 8.5" />
      <path d="M3.5 3.5v5h5M12 7.5V12l3 2" />
    </>
  ),
  code: (
    <>
      <path d="M6 3h9l4 4v14H6z" />
      <path d="m10 12-2 2 2 2M14 12l2 2-2 2" />
    </>
  ),
  download: (
    <>
      <path d="M12 4v11M7.5 10.5 12 15l4.5-4.5" />
      <path d="M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4" />
    </>
  ),
  shieldInfo: (
    <>
      <path d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6z" />
      <path d="M12 11v5M12 8h.01" />
    </>
  ),
}

function Icon({ name, className = 'size-5' }: { name: keyof typeof ICONS; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[name]}
    </svg>
  )
}

const STEPS = [
  { icon: 'upload', title: 'Upload lockfile', text: 'Drop in package-lock.json, and optionally package.json. Nothing is installed or run.' },
  { icon: 'match', title: 'Match against OSV', text: 'Every package and exact version is checked against published advisories in the OSV database.' },
  { icon: 'fix', title: 'Fix what matters first', text: 'Findings are sorted by severity, with the version that fixes each one when the advisory gives it.' },
] as const

const FEATURES = [
  { icon: 'layers', title: 'Direct and transitive scan', text: 'Every package in the lockfile, including the ones your dependencies pull in.' },
  { icon: 'bars', title: 'Grouped by severity', text: 'Critical to Low as the advisory states it. Missing severity is shown as Unknown, never guessed.' },
  { icon: 'arrowUp', title: 'Fixed-version guidance', text: 'The version that fixes each advisory, and how the package gets into your project.' },
  { icon: 'history', title: 'Scan history and compare', text: 'See which findings are new and which you resolved since the last scan.' },
  { icon: 'download', title: 'CSV and PDF export', text: 'Download a scan as a PDF to share or attach to a review, or as a CSV for spreadsheets.' },
] as const

/** The logo mark, very faint and turning slowly, behind the first screen. Decoration only. */
function Watermark() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
      <svg
        viewBox="0 0 200 200"
        className="absolute top-1/2 left-1/2 size-[640px] max-w-none -translate-x-1/2 -translate-y-1/2 text-ink opacity-[0.06] motion-safe:animate-spin-slow"
        fill="currentColor"
      >
        <path d={LOGO_MARK_PATH} />
      </svg>
    </div>
  )
}

/** A soft dot grid behind the hero, fading out at the edges. */
const dots = {
  backgroundImage: 'radial-gradient(color-mix(in srgb, var(--ink) 16%, transparent) 1.2px, transparent 1.2px)',
  backgroundSize: '22px 22px',
  maskImage: 'radial-gradient(ellipse 60% 80% at 50% 45%, black 25%, transparent 75%)',
}

/**
 * / — the public landing page (tracker 12.3, wireframe 1, style v2), for visitors. A signed-in user
 * goes straight to their projects (D45). All its data is the stored demo scan (D43). Icons and the
 * turning logo are decoration, hidden from screen readers; the motion
 * stops when the visitor asks for reduced motion.
 */
export function LandingPage() {
  const { state } = useAuth()
  const { hash, key } = useLocation()
  // The header's "How it works" link is /#how-it-works: the router changes the address but does not scroll. `key` is new on every click, even on the same link.
  const visible = state.status === 'signed-out'
  useEffect(() => {
    if (visible && hash) document.getElementById(hash.slice(1))?.scrollIntoView()
  }, [visible, hash, key])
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
    <main>
      <div className="relative isolate overflow-x-clip">
        <div aria-hidden="true" className="absolute inset-0 -z-10" style={dots} />
        <section className="relative mx-auto flex max-w-4xl flex-col justify-center px-4 py-16 text-center sm:min-h-[calc(100dvh-4.25rem)] sm:px-6 sm:py-20">
          <Watermark />
          <div className="grid justify-items-center gap-6">
            <p className="inline-flex items-center gap-2 rounded-full border border-rule bg-surface px-3 py-1 text-[13px] text-muted">
              <svg viewBox="0 0 200 200" className="size-4 text-ink" fill="currentColor" aria-hidden="true">
                <path d={LOGO_MARK_PATH} />
              </svg>
              For npm lockfiles · Advisory data from OSV
            </p>
            <h1 className="text-[40px] leading-[1.05] font-medium tracking-tight sm:text-[56px] lg:text-[72px]">Know what’s vulnerable in your npm tree</h1>
            <p className="max-w-2xl text-lg text-pretty text-muted lg:text-xl">
              Drop in your <code className="font-mono text-ink">package-lock.json</code>. DepGuard checks every direct and transitive package
              against OSV’s database of known vulnerabilities, sorts what it finds by severity and shows which version fixes each one.
            </p>
            <div className="flex flex-wrap justify-center gap-3">
              <Link to="/sign-up" className={primaryButton}>
                Get started
              </Link>
              <Link to="/sample" className={`${secondaryButton} h-11`}>
                See a sample report
              </Link>
            </div>
          </div>
        </section>
      </div>

      <div className="mx-auto grid max-w-6xl gap-24 px-4 pt-8 pb-20 sm:px-6">
        <section id="how-it-works" aria-labelledby="how-title" className="grid scroll-mt-6 gap-10">
          <h2 id="how-title" className="text-center text-3xl font-medium tracking-tight">
            How it works
          </h2>
          <ol aria-labelledby="how-title" className="relative grid gap-10 sm:grid-cols-3 sm:gap-8">
            {/* The dashed path joining the three steps. */}
            <span aria-hidden="true" className="absolute top-7 right-[16%] left-[16%] hidden border-t-2 border-dashed border-rule sm:block" />
            {STEPS.map((step, i) => (
              <li key={step.title} className="relative grid content-start justify-items-start gap-2 sm:justify-items-center sm:text-center">
                <span aria-hidden="true" className="grid size-14 place-items-center rounded-full border border-rule bg-surface text-ink shadow-[0_0_0_8px_var(--paper)]">
                  <Icon name={step.icon} className="size-6" />
                </span>
                <span aria-hidden="true" className="mt-2 text-xs font-semibold tracking-wide text-muted uppercase">
                  Step {i + 1}
                </span>
                <h3 className="text-lg font-medium">{step.title}</h3>
                <p className="max-w-xs text-sm text-muted">{step.text}</p>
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
          <ul className="grid gap-5 sm:grid-cols-2">
            {FEATURES.map((feature) => (
              <li key={feature.title} className={`${card} flex items-start gap-4 p-6`}>
                <span aria-hidden="true" className={iconTile}>
                  <Icon name={feature.icon} />
                </span>
                <div className="grid gap-1.5">
                  <h3 className="text-lg font-medium">{feature.title}</h3>
                  <p className="text-[15px] text-muted">{feature.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section aria-label="What DepGuard does and does not do" className="grid gap-5 sm:grid-cols-2">
          <div className="flex items-start gap-4 rounded-2xl border border-rule bg-sunken p-6">
            <span aria-hidden="true" className={iconTile}>
              <Icon name="code" />
            </span>
            <div className="grid gap-2">
              <h2 className="text-lg font-medium">Files are parsed, never executed</h2>
              <p className="text-[15px] text-muted">Your lockfile is read as JSON. DepGuard never installs packages or runs scripts from your project.</p>
            </div>
          </div>
          <div className="flex items-start gap-4 rounded-2xl border border-rule bg-sunken p-6">
            <span aria-hidden="true" className={iconTile}>
              <Icon name="shieldInfo" />
            </span>
            <div className="grid gap-2">
              <h2 className="text-lg font-medium">Detects known advisories only</h2>
              <p className="text-[15px] text-muted">
                Results come from published OSV advisories. A clean scan means no known issue, not that the code is safe.
              </p>
            </div>
          </div>
        </section>
      </div>
    </main>
  )
}
