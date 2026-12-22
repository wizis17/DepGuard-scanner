import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { createProject, listProjects, type ApiFailure, type Project, type ProjectInput } from '../api/projects'
import { useAuth } from '../auth/auth-context'
import { ApiStatus } from '../components/ApiStatus'
import { card, iconTile, pageSummary, pageTitle, primaryButton, secondaryButton } from '../components/button-styles'
import { FormAlert } from '../components/form'
import { GitHubMark } from '../components/GitHubMark'
import { connectNotice } from '../components/github-notice'
import { ProjectForm } from '../components/ProjectForm'
import { ScanNow } from '../components/ScanNow'
import { ScanRepoDialog } from '../components/ScanRepoDialog'
import { formatDateTime } from '../format'
import { linkClass } from './AuthCard'

type Load = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; projects: Project[] }

/** /projects: "Create your first project" when empty (wireframe 03), otherwise the list; "Scan a repo" on both (tracker 13.5). */
export function ProjectsPage() {
  const { state, sessionEnded } = useAuth()
  const navigate = useNavigate()
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [creating, setCreating] = useState(false)
  // Coming back from GitHub's "Connect" page opens "Scan a repo" again, with what happened.
  const [searchParams, setSearchParams] = useSearchParams()
  const githubParam = searchParams.get('github')
  const [scanRepo, setScanRepo] = useState(() => (githubParam === null ? null : { notice: connectNotice(githubParam) }))
  const opener = useRef<HTMLElement | null>(null)

  useEffect(() => {
    // Said once; a reload or a shared link shouldn't say it again.
    if (githubParam !== null) setSearchParams({}, { replace: true })
  }, [githubParam, setSearchParams])

  const fetchProjects = useCallback(async () => {
    const result = await listProjects()
    if (result.ok) return { status: 'ready', projects: result.value } as const
    if (result.kind === 'signed-out') sessionEnded()
    return { status: 'failed' } as const
  }, [sessionEnded])

  useEffect(() => {
    let current = true
    void fetchProjects().then((next) => {
      if (current) setLoad(next)
    })
    return () => {
      current = false
    }
  }, [fetchProjects])

  function openScanRepo() {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setScanRepo({ notice: null })
  }

  const closeScanRepo = useCallback(() => {
    setScanRepo(null)
    opener.current?.focus()
    // A project made in the dialog whose scan didn't start should show up behind it.
    void fetchProjects().then(setLoad)
  }, [fetchProjects])

  async function create(values: ProjectInput): Promise<ApiFailure | null> {
    const result = await createProject(values)
    if (result.ok) {
      navigate(`/projects/${result.value.id}`)
      return null
    }
    if (result.kind === 'signed-out') sessionEnded()
    return result
  }

  if (load.status === 'loading') {
    return (
      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-8">
        <p role="status" className="text-muted">
          Loading projects…
        </p>
      </main>
    )
  }

  if (load.status === 'failed') {
    return (
      <main className="mx-auto grid max-w-6xl gap-5 px-4 py-10 sm:px-8">
        <h1 className={pageTitle}>Projects</h1>
        <FormAlert title="Can't load your projects.">The status below shows which part isn't answering.</FormAlert>
        <div>
          <button
            type="button"
            className={secondaryButton}
            onClick={() => {
              setLoad({ status: 'loading' })
              void fetchProjects().then(setLoad)
            }}
          >
            Try again
          </button>
        </div>
        <ApiStatus />
      </main>
    )
  }

  const dialog = scanRepo && <ScanRepoDialog projects={load.projects} notice={scanRepo.notice} onClose={closeScanRepo} onSignedOut={sessionEnded} />

  if (load.projects.length === 0) {
    return (
      <main className="mx-auto max-w-md px-4 py-12 sm:px-0">
        <div className="grid size-14 place-items-center rounded-2xl border border-rule bg-surface text-ink" aria-hidden="true">
          <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
            <path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H10l2 2.5h6.5A2.5 2.5 0 0 1 21 10v7.5a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z" />
          </svg>
        </div>
        <h1 className="mt-6 text-3xl font-medium tracking-tight">Create your first project</h1>
        <p className="mt-2 mb-6 text-muted">A project holds the scans of one app, so you can see what changed between scans.</p>
        <ProjectForm submitLabel="Create project" busyLabel="Creating…" onSubmit={create} />
        <div className="my-5 flex items-center gap-3 text-sm text-muted">
          <span className="h-px flex-1 bg-rule" aria-hidden="true" />
          or
          <span className="h-px flex-1 bg-rule" aria-hidden="true" />
        </div>
        <button type="button" className={`${secondaryButton} h-11 w-full gap-2.5`} onClick={openScanRepo}>
          <GitHubMark />
          Scan a GitHub repo
        </button>
        <p className="mt-6 text-sm text-muted">
          Want to see what a scan shows first?{' '}
          <Link to="/sample" className={linkClass}>
            See a sample report
          </Link>
        </p>
        {dialog}
      </main>
    )
  }

  const latest = load.projects.map((p) => p.lastScanAt).filter((d): d is string => d !== null).sort().at(-1)
  const count = load.projects.length
  const firstName = state.status === 'signed-in' ? state.user.name.split(' ')[0] : ''

  return (
    <main className="mx-auto grid max-w-6xl gap-7 px-4 py-7 sm:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[15px] text-muted">{firstName ? `${greeting()}, ${firstName}` : greeting()}</p>
          <h1 className={pageTitle}>Projects</h1>
          <p className={pageSummary}>
            {`${count} ${count === 1 ? 'project' : 'projects'}`}
            {latest && ` · last scan ${formatDateTime(latest)}`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <button type="button" className={`${secondaryButton} h-11 gap-2`} onClick={openScanRepo}>
            <GitHubMark />
            Scan a repo
          </button>
          {!creating && (
            <button type="button" className={primaryButton} onClick={() => setCreating(true)}>
              <span aria-hidden="true">+</span> New project
            </button>
          )}
        </div>
      </div>

      {creating && (
        <section aria-labelledby="new-project-title" className={`${card} max-w-2xl p-5 sm:p-6`}>
          <h2 id="new-project-title" className="mb-4 text-lg font-medium">
            New project
          </h2>
          <ProjectForm submitLabel="Create project" busyLabel="Creating…" onSubmit={create}>
            <button type="button" className={secondaryButton} onClick={() => setCreating(false)}>
              Cancel
            </button>
          </ProjectForm>
        </section>
      )}

      <ul aria-label="Your projects" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {load.projects.map((project) => (
          <li key={project.id} aria-labelledby={`project-${project.id}`} className={`${card} grid content-start gap-4 p-5`}>
            <div className="flex items-center gap-3">
              <span className={iconTile} aria-hidden="true">
                <svg viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="1.6">
                  <path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H10l2 2.5h6.5A2.5 2.5 0 0 1 21 10v7.5a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z" />
                </svg>
              </span>
              <div className="grid min-w-0 gap-0.5">
                <Link id={`project-${project.id}`} to={`/projects/${project.id}`} className="text-lg font-medium break-words hover:underline">
                  {project.name}
                </Link>
                {project.linkedRepo && (
                  <span className="flex items-start gap-1.5 font-mono text-[13px] break-words text-muted">
                    <GitHubMark className="mt-[3px] size-3.5 flex-none" />
                    {repoLine(project.linkedRepo)}
                  </span>
                )}
              </div>
            </div>
            {project.description && <p className="-mt-1 line-clamp-2 text-sm text-muted">{project.description}</p>}
            <div className="flex min-h-10 flex-wrap items-center justify-between gap-2.5 border-t border-rule pt-3">
              <p className="text-[13px] text-muted">{project.lastScanAt ? `Last scan ${formatDateTime(project.lastScanAt)}` : 'Not scanned yet'}</p>
              {project.linkedRepo && <ScanNow projectId={project.id} repo={project.linkedRepo} onSignedOut={sessionEnded} />}
            </div>
          </li>
        ))}
      </ul>
      {dialog}
    </main>
  )
}

/** "octo/shop · main", plus the folder when the lockfile isn't at the root. */
function repoLine({ repo, ref, path }: { repo: string; ref: string; path: string }) {
  const folder = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''
  return [repo, ref, folder].filter(Boolean).join(' · ')
}

/** "Good morning" … by the viewer's clock (style guide §9). */
function greeting(now = new Date()) {
  const hour = now.getHours()
  return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
}
