import { useEffect, useEffectEvent, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { useNavigate } from 'react-router'
import { getProviders } from '../api/auth'
import {
  connectUrl,
  disconnectGitHub,
  findRepoLockfiles,
  getConnection,
  listRepos,
  startGitHubScan,
  type GitHubConnection,
  type GitHubResult,
  type LockfileList,
  type RepoListItem,
} from '../api/github'
import { createProject, listProjects, type ApiFailure, type Project } from '../api/projects'
import { formatDateTime } from '../format'
import { primaryButton, secondaryButton } from './button-styles'
import { FormAlert, TextField } from './form'
import { GitHubMark } from './GitHubMark'

const EXPIRED = 'Your GitHub connection has expired. Connect again.'
const TRUNCATED = 'This repository is too big to search, so only the root lockfile is offered.'
const ROOT_LOCKFILE = 'package-lock.json'
/** The busy and choice key of the pasted link; repo rows use their "owner/name". */
const LINK = '#link'
/** The repo list itself, for a failure that isn't about one repo. */
const REPOS = '#repos'

type Failure = Exclude<GitHubResult<unknown>, { ok: true }>
type Choice = { key: string; list: LockfileList; chosen: string }
/** null while asking the server; `setUp: false` when the server has no GitHub app for connecting. */
type Account = null | { setUp: false } | { setUp: true; connection: GitHubConnection }

const sameRepo = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** The project already fed from this repo and lockfile, if there is one (newest first, as listed). */
const linkedProject = (projects: Project[], repo: string, path: string) =>
  projects.find((p) => p.linkedRepo && sameRepo(p.linkedRepo.repo, repo) && p.linkedRepo.path === path)

/** "shop" for the root lockfile, "monorepo (apps/web)" for one in a folder. */
function projectNameFor(repo: string, path: string) {
  const name = repo.slice(repo.indexOf('/') + 1)
  const folder = path === ROOT_LOCKFILE ? '' : path.slice(0, -`/${ROOT_LOCKFILE}`.length)
  return (folder ? `${name} (${folder})` : name).slice(0, 100)
}

interface ScanRepoDialogProps {
  /** Said once after coming back from GitHub (?github=…), until the person disconnects. */
  notice: string | null
  onClose(): void
  onSignedOut(): void
}

/**
 * "Scan a repo" (tracker 13.5; opened from the sidebar or the Projects page, 13.6): pick one of
 * your repos, or paste a public link; DepGuard finds the lockfile, makes a project named after the
 * repo (or uses the one already linked to it), starts the scan and opens it. Nothing is made for a
 * repo that can't be scanned.
 */
export function ScanRepoDialog({ notice: firstNotice, onClose, onSignedOut }: ScanRepoDialogProps) {
  const navigate = useNavigate()
  const [notice, setNotice] = useState(firstNotice)
  // The user's projects, for the "project X" hints; scan() waits for the full list (projectsLoad).
  const [projects, setProjects] = useState<Project[]>([])
  const projectsLoad = useRef<Promise<Project[] | null> | null>(null)
  const [account, setAccount] = useState<Account>(null)
  const [repos, setRepos] = useState<RepoListItem[] | 'failed' | null>(null)
  const [filter, setFilter] = useState('')
  const [link, setLink] = useState('')
  const [linkError, setLinkError] = useState<string | undefined>()
  const [formError, setFormError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [choice, setChoice] = useState<Choice | null>(null)
  // A project made here whose scan then didn't start is used again, not made twice.
  const made = useRef(new Map<string, string>())
  const panel = useRef<HTMLElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  const reposTitle = useId()
  const linkId = useId()
  // Escape closes with the newest onClose, without re-running the effect (and moving focus) each render.
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  }, [onClose])

  useEffect(() => {
    closeButton.current?.focus()
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') close.current()
    }
    window.addEventListener('keydown', onKey)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
    }
  }, [])

  const reposLoaded = useEffectEvent(showRepos)

  useEffect(() => {
    let current = true
    const load = listProjects().then((result) => (result.ok ? result.value : null))
    projectsLoad.current = load
    void load.then((list) => {
      if (current && list) setProjects(list)
    })
    void (async () => {
      const providers = await getProviders()
      if (!current) return
      if (!providers.githubConnect) return setAccount({ setUp: false })
      const result = await getConnection()
      if (!current) return
      // The connection can't be read: offer the link only, as when connecting isn't set up.
      if (!result.ok) return setAccount({ setUp: false })
      setAccount({ setUp: true, connection: result.value })
      if (!result.value.connected) return
      const list = await listRepos()
      if (current) reposLoaded(list)
    })()
    return () => {
      current = false
    }
  }, [])

  /** The person's repos, or why there are none: an expired connection is offered again, the rest can be retried. */
  function showRepos(list: GitHubResult<RepoListItem[]>) {
    if (list.ok) return setRepos(list.value)
    if (list.kind === 'signed-out' || (list.kind === 'message' && list.text === EXPIRED)) return fail(list, REPOS)
    setRepos('failed')
  }

  function forgetConnection() {
    setAccount({ setUp: true, connection: { connected: false } })
    setRepos(null)
    setNotice(null)
  }

  /** Tab and Shift+Tab stay inside the dialog. */
  function keepFocus(event: KeyboardEvent) {
    if (event.key !== 'Tab' || !panel.current) return
    const focusable = [...panel.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled])')]
    const first = focusable[0]
    const last = focusable.at(-1)
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last?.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first?.focus()
    }
  }

  /** Shows a failed request where it belongs: under the link when it was the link, else at the bottom. */
  function fail(result: Failure | ({ ok: false } & ApiFailure), key: string) {
    setBusy(null)
    if (result.kind === 'signed-out') return onSignedOut()
    if (result.kind === 'message') {
      if (result.text === EXPIRED) forgetConnection()
      return setFormError(result.text)
    }
    if (result.kind === 'invalid') {
      const repoProblem = result.details.find((d) => d.field === 'repo')
      if (repoProblem && key === LINK) return setLinkError(repoProblem.message)
      return setFormError(result.details[0]?.message ?? "GitHub didn't answer. Try again.")
    }
    // not-found (a project deleted meanwhile), conflict or no answer at all.
    setFormError("That didn't work. Try again.")
  }

  async function find(key: string, repo: string) {
    setBusy(key)
    setChoice(null)
    setFormError(null)
    setLinkError(undefined)
    const found = await findRepoLockfiles({ repo })
    if (!found.ok) return fail(found, key)
    const [first, ...others] = found.value.lockfiles
    if (others.length === 0 && first) return scan(key, found.value, first)
    setBusy(null)
    setChoice({ key, list: found.value, chosen: first ?? '' })
  }

  async function scan(key: string, list: LockfileList, path: string) {
    setBusy(key)
    setFormError(null)
    const madeKey = `${list.repo.toLowerCase()}|${path}`
    // Waits for the list, so a quick click never makes a second project for a linked repo.
    const mine = await projectsLoad.current
    if (!mine) {
      setBusy(null)
      return setFormError("Can't load your projects. Close this and try again.")
    }
    let projectId = linkedProject(mine, list.repo, path)?.id ?? made.current.get(madeKey)
    if (!projectId) {
      const created = await createProject({ name: projectNameFor(list.repo, path), description: '' })
      if (!created.ok) return fail(created, key)
      projectId = created.value.id
      made.current.set(madeKey, projectId)
    }
    const result = await startGitHubScan(projectId, { repo: list.repo, branch: list.branch, commit: list.commit, path })
    if (!result.ok) return fail(result, key)
    navigate(`/scans/${result.value.scan.id}`)
  }

  async function disconnect() {
    setBusy('#disconnect')
    const result = await disconnectGitHub()
    if (!result.ok) return fail(result, '#disconnect')
    setBusy(null)
    forgetConnection()
    setChoice(null)
  }

  async function retryRepos() {
    setRepos(null)
    showRepos(await listRepos())
  }

  function submitLink(event: FormEvent) {
    event.preventDefault()
    if (link.trim() === '') return setLinkError('Paste a GitHub repository link, like https://github.com/owner/repo.')
    void find(LINK, link)
  }

  const connection = account?.setUp ? account.connection : null
  const shown = Array.isArray(repos) ? repos.filter((r) => r.fullName.toLowerCase().includes(filter.trim().toLowerCase())) : []
  const lockfileChoice = (key: string) =>
    choice?.key === key && (
      <LockfileChoice
        choice={choice}
        busy={busy !== null}
        onChoose={(chosen) => setChoice({ ...choice, chosen })}
        onScan={() => void scan(key, choice.list, choice.chosen)}
        onCancel={() => setChoice(null)}
      />
    )

  return (
    <div className="fixed inset-0 z-30 overflow-y-auto bg-[rgb(28_27_25/42%)] px-4 py-6 sm:py-12">
      <section
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={keepFocus}
        className="mx-auto grid w-full max-w-[580px] rounded-[20px] border border-rule bg-surface shadow-[0_24px_60px_rgb(28_27_25/22%)] dark:shadow-none"
      >
        <div className="flex items-center justify-between gap-3 border-b border-rule px-5 py-4 sm:px-6">
          <h2 id={titleId} className="text-[22px] font-semibold">
            Scan a repo
          </h2>
          <button ref={closeButton} type="button" className={secondaryButton} onClick={onClose}>
            Close
          </button>
        </div>

        <div className="grid gap-4 px-5 py-5 sm:px-6">
          {notice && (
            <p role="status" className="rounded-lg border border-rule bg-surface-2 px-4 py-2.5 text-sm font-semibold">
              {notice}
            </p>
          )}

          {account === null && <p className="text-sm text-muted">Checking GitHub…</p>}

          {connection?.connected === true && (
            <div className="grid gap-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 id={reposTitle} className="font-semibold">
                  Your repos
                </h3>
                <span className="flex flex-wrap items-center gap-1.5 text-sm text-muted">
                  <span>Connected as @{connection.login}</span>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    className="font-semibold text-brand underline-offset-2 hover:underline disabled:opacity-50"
                    disabled={busy !== null}
                    onClick={disconnect}
                  >
                    Disconnect
                  </button>
                </span>
              </div>
              {repos === null && <p className="text-sm text-muted">Loading your repos…</p>}
              {repos === 'failed' && (
                <p className="text-sm text-muted">
                  Can't load your repos.{' '}
                  <button type="button" className="font-semibold text-brand underline-offset-2 hover:underline" onClick={retryRepos}>
                    Try again
                  </button>
                </p>
              )}
              {Array.isArray(repos) && repos.length === 0 && <p className="text-sm text-muted">No public repositories on this GitHub account.</p>}
              {Array.isArray(repos) && repos.length > 0 && (
                <>
                  <TextField label="Filter your repos" name="scan-repo-filter" autoComplete="off" value={filter} onChange={setFilter} />
                  <ul aria-labelledby={reposTitle} className="grid max-h-[min(20rem,45vh)] overflow-y-auto rounded-xl border border-rule">
                    {shown.map((r) => {
                      const project = projects.find((p) => p.linkedRepo && sameRepo(p.linkedRepo.repo, r.fullName))
                      const open = choice?.key === r.fullName
                      return (
                        <li key={r.fullName} className={`grid gap-3 border-b border-rule px-3.5 py-3 last:border-b-0 ${open ? 'bg-surface-2' : ''}`}>
                          <div className="flex flex-wrap items-center justify-between gap-2.5">
                            <span className="grid min-w-0 gap-0.5">
                              <span className="font-mono text-sm break-all">{r.fullName}</span>
                              <span className="text-[13px] text-muted">
                                {r.pushedAt ? `Pushed ${formatDateTime(r.pushedAt)}` : 'Never pushed'} ·{' '}
                                {project ? (
                                  <>
                                    project <strong className="font-semibold text-ink">{project.name}</strong>
                                  </>
                                ) : (
                                  'new project'
                                )}
                              </span>
                            </span>
                            {!open && (
                              <button
                                type="button"
                                aria-label={`Scan ${r.fullName}`}
                                className={secondaryButton}
                                disabled={busy !== null}
                                onClick={() => void find(r.fullName, r.fullName)}
                              >
                                {busy === r.fullName ? 'Starting…' : 'Scan'}
                              </button>
                            )}
                          </div>
                          {lockfileChoice(r.fullName)}
                        </li>
                      )
                    })}
                  </ul>
                </>
              )}
            </div>
          )}

          {connection?.connected === false && (
            <div className="grid gap-3 rounded-xl border border-rule bg-surface-2 p-4">
              <div className="flex items-center gap-3">
                <span className="grid size-10 flex-none place-items-center rounded-[10px] bg-action text-action-ink" aria-hidden="true">
                  <GitHubMark className="size-5" />
                </span>
                <h3 className="font-semibold">Pick from your own repos</h3>
              </div>
              <p className="text-sm text-muted">
                Connect GitHub once to list your public repos here. DepGuard asks for read-only access and never uses it to sign you in.
              </p>
              <div>
                <a href={connectUrl()} className={primaryButton}>
                  Connect GitHub
                </a>
              </div>
            </div>
          )}

          {connection !== null && (
            <div className="flex items-center gap-3 text-[13px] text-muted">
              <span className="h-px flex-1 bg-rule" aria-hidden="true" />
              or paste a public link
              <span className="h-px flex-1 bg-rule" aria-hidden="true" />
            </div>
          )}

          <form onSubmit={submitLink} className="grid gap-3" noValidate>
            {/* The form's own field (not TextField), so the button sits beside the box, above any message. */}
            <div className="grid gap-1.5">
              <label htmlFor={linkId} className="text-sm font-semibold">
                Repository link
              </label>
              <div className="flex flex-wrap gap-2.5">
                <input
                  id={linkId}
                  name="scan-repo-link"
                  autoComplete="off"
                  placeholder="https://github.com/owner/repo"
                  value={link}
                  onChange={(event) => {
                    setLink(event.target.value)
                    setLinkError(undefined)
                    if (choice?.key === LINK) setChoice(null)
                  }}
                  aria-invalid={linkError ? true : undefined}
                  aria-describedby={`${linkId}-${linkError ? 'error' : 'hint'}`}
                  className="h-11 min-w-0 flex-[1_1_12rem] rounded-[10px] border border-rule bg-surface px-3.5 text-ink outline-offset-0 aria-invalid:border-danger aria-invalid:ring-2 aria-invalid:ring-danger-soft"
                />
                {choice?.key !== LINK && (
                  <button
                    type="submit"
                    aria-label="Scan link"
                    className={connection?.connected ? `${secondaryButton} h-11` : primaryButton}
                    disabled={busy !== null}
                  >
                    {busy === LINK ? 'Starting…' : 'Scan'}
                  </button>
                )}
              </div>
              {linkError ? (
                <p id={`${linkId}-error`} className="text-sm text-danger">
                  {linkError}
                </p>
              ) : (
                <p id={`${linkId}-hint`} className="text-sm text-muted">
                  Works for any public repo, connected or not.
                </p>
              )}
            </div>
            {lockfileChoice(LINK)}
          </form>

          {formError && <FormAlert title={formError} />}
        </div>

        <p className="border-t border-rule px-5 pt-3.5 pb-5 text-[13px] text-muted sm:px-6">
          DepGuard reads package-lock.json and package.json; nothing is installed or run. Scanning a repo makes a project for it, or uses
          the project already linked to it.
        </p>
      </section>
    </div>
  )
}

function LockfileChoice({
  choice,
  busy,
  onChoose,
  onScan,
  onCancel,
}: {
  choice: Choice
  busy: boolean
  onChoose(path: string): void
  onScan(): void
  onCancel(): void
}) {
  const { lockfiles, truncated } = choice.list
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-1.5 text-sm font-semibold">{`${lockfiles.length} lockfiles found. Which one?`}</legend>
      {truncated && <p className="text-sm text-muted">{TRUNCATED}</p>}
      {lockfiles.map((path) => (
        <label key={path} className="flex min-h-8 items-center gap-2.5 font-mono text-sm break-all">
          <input type="radio" name={`lockfile-${choice.key}`} value={path} checked={choice.chosen === path} onChange={() => onChoose(path)} className="size-[18px] flex-none" />
          {path}
        </label>
      ))}
      <div className="mt-1 flex gap-2">
        <button type="button" className={primaryButton} disabled={busy || !choice.chosen} onClick={onScan}>
          {busy ? 'Starting…' : 'Scan'}
        </button>
        <button type="button" className={secondaryButton} disabled={busy} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </fieldset>
  )
}
