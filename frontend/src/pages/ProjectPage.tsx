import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { getProviders, type Providers } from '../api/auth'
import {
  deleteProject,
  getProject,
  updateProject,
  type ApiFailure,
  type ProjectDetail,
  type ProjectInput,
} from '../api/projects'
import { useAuth } from '../auth/auth-context'
import { card, cardHead, dangerButton, iconTile, pageSummary, pageTitle, secondaryButton } from '../components/button-styles'
import { FormAlert } from '../components/form'
import { ProjectForm } from '../components/ProjectForm'
import { GitHubImport } from '../components/GitHubImport'
import { connectNotice } from '../components/github-notice'
import { ScanSourceLine } from '../components/ScanSourceLine'
import { ScanUpload } from '../components/ScanUpload'
import { findingSummary, formatDateTime, scanStatusLabel } from '../format'
import { useCurrentProject } from '../components/current-project'
import { linkClass } from './AuthCard'

type Load =
  | { status: 'loading' }
  | { status: 'not-found' }
  | { status: 'failed' }
  | { status: 'ready'; project: ProjectDetail }

type Mode = 'view' | 'edit' | 'confirm-delete'

type Source = 'upload' | 'github'


/** How often the page asks for news while a scan is queued or running (guide D6: 202 + polling). */
const SCAN_REFRESH_MS = 2000

/** /projects/:projectId — the project, upload, its scans, edit and delete (wireframe 4). */
export function ProjectPage() {
  const { projectId = '' } = useParams()
  const { sessionEnded } = useAuth()
  const navigate = useNavigate()
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  // The sidebar shows this project's pages (style guide §7).
  useCurrentProject(load.status === 'ready' ? { id: load.project.id, name: load.project.name } : null)
  const [mode, setMode] = useState<Mode>('view')
  const [deleting, setDeleting] = useState(false)
  const [deleteFailed, setDeleteFailed] = useState(false)
  // Tracker 13.4: upload files, or read them from a GitHub repo. Coming back from GitHub opens GitHub.
  const [searchParams, setSearchParams] = useSearchParams()
  const githubParam = searchParams.get('github')
  const [notice, setNotice] = useState(() => connectNotice(githubParam))
  const noticeDone = useCallback(() => setNotice(null), [])
  const [source, setSource] = useState<Source>(githubParam === null ? 'upload' : 'github')
  const [providers, setProviders] = useState<Providers>({ github: false, githubConnect: false })
  // A tab is made when it is first opened, then kept (hidden), so chosen files and a pasted link are
  // still there after a look at the other tab. GitHub is asked for nothing until its tab is opened.
  const [opened, setOpened] = useState<Source[]>([source])
  const tabs = useRef<Record<Source, HTMLButtonElement | null>>({ upload: null, github: null })

  function openTab(next: Source) {
    if (next === source) return
    setSource(next)
    setOpened((current) => (current.includes(next) ? current : [...current, next]))
    noticeDone()
  }

  /** Left and right arrows move between the two tabs (WAI-ARIA tabs pattern). */
  function switchTab(event: KeyboardEvent) {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
    event.preventDefault()
    const next: Source = source === 'upload' ? 'github' : 'upload'
    openTab(next)
    tabs.current[next]?.focus()
  }

  useEffect(() => {
    // Said once; a reload or a shared link shouldn't say it again.
    if (githubParam !== null) setSearchParams({}, { replace: true })
  }, [githubParam, setSearchParams])

  useEffect(() => {
    let current = true
    void getProviders().then((next) => {
      if (current) setProviders(next)
    })
    return () => {
      current = false
    }
  }, [])

  const fetchProject = useCallback(async (): Promise<Load> => {
    const result = await getProject(projectId)
    if (result.ok) return { status: 'ready', project: result.value }
    if (result.kind === 'signed-out') sessionEnded()
    return result.kind === 'not-found' ? { status: 'not-found' } : { status: 'failed' }
  }, [projectId, sessionEnded])

  useEffect(() => {
    let current = true
    void fetchProject().then((next) => {
      if (current) setLoad(next)
    })
    return () => {
      current = false
    }
  }, [fetchProject])

  // While a scan is queued or running, ask again every 2 s; stop once none is (D36).
  const scanInProgress =
    load.status === 'ready' && load.project.scans.some((scan) => scan.status === 'PENDING' || scan.status === 'RUNNING')
  useEffect(() => {
    if (!scanInProgress) return
    let current = true
    let asking = false
    const timer = setInterval(async () => {
      if (asking) return
      asking = true
      const next = await fetchProject()
      asking = false
      // A refresh that fails keeps what is shown; the next one tries again.
      if (current && next.status !== 'failed') setLoad(next)
    }, SCAN_REFRESH_MS)
    return () => {
      current = false
      clearInterval(timer)
    }
  }, [scanInProgress, fetchProject])

  if (load.status === 'loading') {
    return (
      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-8">
        <p role="status" className="text-muted">
          Loading project…
        </p>
      </main>
    )
  }

  if (load.status === 'not-found') {
    return (
      <main className="mx-auto grid max-w-6xl gap-3 px-4 py-10 sm:px-8">
        <h1 className="text-3xl font-medium tracking-tight">Project not found</h1>
        <p className="text-muted">It may have been deleted, or the link is wrong.</p>
        <Link to="/projects" className={linkClass}>
          Back to projects
        </Link>
      </main>
    )
  }

  if (load.status === 'failed') {
    return (
      <main className="mx-auto grid max-w-6xl gap-4 px-4 py-10 sm:px-8">
        <FormAlert title="Can't load this project.">Check your connection and try again.</FormAlert>
        <div>
          <button
            type="button"
            className={secondaryButton}
            onClick={() => {
              setLoad({ status: 'loading' })
              void fetchProject().then(setLoad)
            }}
          >
            Try again
          </button>
        </div>
      </main>
    )
  }

  const { project } = load

  async function save(values: ProjectInput): Promise<ApiFailure | null> {
    const result = await updateProject(project.id, values)
    if (result.ok) {
      setLoad({ status: 'ready', project: { ...project, ...result.value } })
      setMode('view')
      return null
    }
    if (result.kind === 'signed-out') sessionEnded()
    return result
  }

  async function confirmDelete() {
    setDeleting(true)
    setDeleteFailed(false)
    const result = await deleteProject(project.id)
    // not-found: it is already gone, which is what the user wanted.
    if (result.ok || result.kind === 'not-found') return navigate('/projects', { replace: true })
    if (result.kind === 'signed-out') return sessionEnded()
    setDeleting(false)
    setDeleteFailed(true)
  }

  return (
    <main className="mx-auto grid max-w-6xl gap-8 px-4 py-7 sm:px-8">
      <div className="grid gap-4">
        <nav aria-label="Breadcrumb" className="text-sm text-muted">
          <Link to="/projects" className="hover:text-ink hover:underline">
            Projects
          </Link>
          <span aria-hidden="true"> / </span>
          <span aria-current="page" className="font-semibold text-ink">
            {project.name}
          </span>
        </nav>

        {mode === 'edit' ? (
          <section aria-labelledby="edit-title" className={`${card} p-5 sm:p-6`}>
            <h1 id="edit-title" className="mb-4 text-lg font-medium">
              Edit project
            </h1>
            <ProjectForm
              initial={{ name: project.name, description: project.description ?? '' }}
              submitLabel="Save changes"
              busyLabel="Saving…"
              onSubmit={save}
            >
              <button type="button" className={secondaryButton} onClick={() => setMode('view')}>
                Cancel
              </button>
            </ProjectForm>
          </section>
        ) : (
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <h1 className={`${pageTitle} break-words`}>{project.name}</h1>
              <p className={pageSummary}>
                {project.description ? <span>{project.description}</span> : <span className="italic">No description</span>}
                {` · ${project.scans.length === 1 ? '1 scan' : `${project.scans.length} scans`}`}
              </p>
            </div>
            {mode === 'view' && (
              <div className="flex gap-2">
                <button type="button" className={secondaryButton} onClick={() => setMode('edit')}>
                  Edit
                </button>
                <button type="button" className={secondaryButton} onClick={() => setMode('confirm-delete')}>
                  Delete project
                </button>
              </div>
            )}
          </div>
        )}

        {mode === 'confirm-delete' && (
          <div
            role="group"
            aria-labelledby="delete-title"
            className="grid gap-3 rounded-2xl border border-danger/40 bg-danger-soft p-5"
          >
            <h2 id="delete-title" className="font-bold">
              Delete {project.name}?
            </h2>
            <p className="text-sm">
              Its scans, findings and reports are deleted too. This can't be undone.
            </p>
            {deleteFailed && <FormAlert title="Can't reach DepGuard.">Nothing was deleted. Try again.</FormAlert>}
            <div className="flex flex-wrap gap-2">
              <button type="button" className={dangerButton} disabled={deleting} onClick={confirmDelete}>
                {deleting ? 'Deleting…' : 'Delete project'}
              </button>
              <button type="button" className={secondaryButton} disabled={deleting} onClick={() => setMode('view')}>
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Side by side when the screen is wide enough for both; stacked otherwise. */}
      <div className="grid items-start gap-8 2xl:grid-cols-[3fr_2fr]">
        <div className="grid gap-4">
          <div role="tablist" aria-label="Scan from" className="inline-flex w-fit gap-1 rounded-xl bg-sunken p-1" onKeyDown={switchTab}>
            {(
              [
                ['upload', 'Upload files'],
                ['github', 'From GitHub'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                ref={(el) => {
                  tabs.current[key] = el
                }}
                type="button"
                role="tab"
                id={`tab-${key}`}
                aria-selected={source === key}
                aria-controls={`panel-${key}`}
                tabIndex={source === key ? 0 : -1}
                onClick={() => openTab(key)}
                className={`rounded-lg px-3.5 py-1.5 text-sm font-semibold ${source === key ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink'}`}
              >
                {label}
              </button>
            ))}
          </div>
          <div role="tabpanel" id="panel-upload" aria-labelledby="tab-upload" hidden={source !== 'upload'}>
            {opened.includes('upload') && (
              <ScanUpload
                projectId={project.id}
                onQueued={(scan) => setLoad({ status: 'ready', project: { ...project, scans: [scan, ...project.scans] } })}
                onSignedOut={sessionEnded}
                onProjectGone={() => setLoad({ status: 'not-found' })}
              />
            )}
          </div>
          <div role="tabpanel" id="panel-github" aria-labelledby="tab-github" hidden={source !== 'github'}>
            {opened.includes('github') && (
              <GitHubImport
                projectId={project.id}
                providers={providers}
                notice={notice}
                onNoticeDone={noticeDone}
                onQueued={(scan) => setLoad({ status: 'ready', project: { ...project, scans: [scan, ...project.scans] } })}
                onSignedOut={sessionEnded}
                onProjectGone={() => setLoad({ status: 'not-found' })}
              />
            )}
          </div>
        </div>

        <section aria-labelledby="scans-title" className={`${card} overflow-hidden`}>
          <div className={cardHead}>
            <span className={iconTile} aria-hidden="true">
              <svg viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="1.6">
                <circle cx="12" cy="12" r="8" />
                <path d="M12 8v4l3 2" />
              </svg>
            </span>
            <h2 id="scans-title" className="flex-1 text-lg font-medium">
              Recent scans
            </h2>
            <Link to={`/projects/${encodeURIComponent(project.id)}/history`} className={linkClass}>
              Scan history
            </Link>
          </div>
          {project.scans.length === 0 ? (
            <p className="px-5 py-4 text-muted">No scans yet.</p>
          ) : (
            <ul aria-labelledby="scans-title">
              {project.scans.map((scan) => {
                const found = findingSummary(scan)
                return (
                  <li
                    key={scan.id}
                    className="grid grid-cols-[1fr_auto] items-center gap-4 border-b border-rule px-5 py-3.5 last:border-b-0"
                  >
                    <span className="grid min-w-0">
                      <Link to={`/scans/${encodeURIComponent(scan.id)}`} className="justify-self-start hover:underline">
                        {formatDateTime(scan.createdAt)}
                      </Link>
                      <ScanSourceLine source={scan.source} sourceFileName={scan.sourceFileName} className="truncate font-mono text-xs text-muted" />
                    </span>
                    <span className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
                      {found && (
                        <span className={`text-sm ${scan.findingCount > 0 ? 'font-semibold text-ink' : 'text-muted'}`}>{found}</span>
                      )}
                      {/* Green only for a completed scan that found nothing: findings are never an all-clear. */}
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[13px] font-medium ${
                          scan.status === 'COMPLETED' && scan.findingCount === 0 ? 'bg-ok-soft text-ok' : 'bg-sunken text-muted'
                        }`}
                      >
                        {scanStatusLabel[scan.status]}
                      </span>
                    </span>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      </div>
    </main>
  )
}
