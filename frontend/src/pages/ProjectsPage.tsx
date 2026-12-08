import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { createProject, listProjects, type ApiFailure, type Project, type ProjectInput } from '../api/projects'
import { useAuth } from '../auth/auth-context'
import { ApiStatus } from '../components/ApiStatus'
import { primaryButton, secondaryButton } from '../components/button-styles'
import { FormAlert } from '../components/form'
import { ProjectForm } from '../components/ProjectForm'
import { formatDateTime } from '../format'

type Load = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; projects: Project[] }

/** /projects: "Create your first project" when empty (wireframe 03), otherwise the list. */
export function ProjectsPage() {
  const { sessionEnded } = useAuth()
  const navigate = useNavigate()
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [creating, setCreating] = useState(false)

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
      <main className="mx-auto max-w-2xl px-4 py-10 sm:px-6">
        <p role="status" className="text-muted">
          Loading projects…
        </p>
      </main>
    )
  }

  if (load.status === 'failed') {
    return (
      <main className="mx-auto grid max-w-2xl gap-5 px-4 py-10 sm:px-6">
        <h1 className="text-3xl font-extrabold tracking-tight">Projects</h1>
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

  if (load.projects.length === 0) {
    return (
      <main className="mx-auto max-w-md px-4 py-12 sm:px-0">
        <div className="grid size-14 place-items-center rounded-xl bg-brand-soft text-brand" aria-hidden="true">
          <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
            <path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H10l2 2.5h6.5A2.5 2.5 0 0 1 21 10v7.5a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z" />
          </svg>
        </div>
        <h1 className="mt-6 text-2xl font-extrabold tracking-tight">Create your first project</h1>
        <p className="mt-2 mb-6 text-muted">A project holds the scans of one app, so you can see what changed between scans.</p>
        <ProjectForm submitLabel="Create project" busyLabel="Creating…" onSubmit={create} />
      </main>
    )
  }

  return (
    <main className="mx-auto grid max-w-2xl gap-6 px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl font-extrabold tracking-tight">Projects</h1>
        {!creating && (
          <button type="button" className={primaryButton} onClick={() => setCreating(true)}>
            New project
          </button>
        )}
      </div>

      {creating && (
        <section aria-labelledby="new-project-title" className="rounded-xl border border-rule bg-surface p-5 sm:p-6">
          <h2 id="new-project-title" className="mb-4 text-lg font-bold">
            New project
          </h2>
          <ProjectForm submitLabel="Create project" busyLabel="Creating…" onSubmit={create}>
            <button type="button" className={secondaryButton} onClick={() => setCreating(false)}>
              Cancel
            </button>
          </ProjectForm>
        </section>
      )}

      <ul aria-label="Your projects" className="overflow-hidden rounded-xl border border-rule bg-surface">
        {load.projects.map((project) => (
          <li key={project.id} className="border-b border-rule last:border-b-0">
            <div className="grid gap-1 px-5 py-4 sm:grid-cols-[1fr_auto] sm:items-baseline sm:gap-6">
              <div className="min-w-0">
                <Link to={`/projects/${project.id}`} className="font-bold break-words hover:text-brand hover:underline">
                  {project.name}
                </Link>
                {project.description && <p className="mt-0.5 truncate text-sm text-muted">{project.description}</p>}
              </div>
              <p className="text-sm text-muted">
                {project.lastScanAt ? `Last scan ${formatDateTime(project.lastScanAt)}` : 'Not scanned yet'}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </main>
  )
}
