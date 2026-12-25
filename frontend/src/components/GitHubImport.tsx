import { useEffect, useEffectEvent, useId, useState, type FormEvent } from 'react'
import type { Providers } from '../api/auth'
import {
  connectUrl,
  disconnectGitHub,
  findLockfiles,
  getConnection,
  listRepos,
  startGitHubScan,
  type GitHubConnection,
  type GitHubResult,
  type LockfileList,
  type RepoListItem,
} from '../api/github'
import type { ScanSummary, ScanWarning } from '../api/projects'
import { formatDateTime } from '../format'
import { primaryButton, secondaryButton } from './button-styles'
import { FormAlert, TextField } from './form'
import { useScanRepo } from './scan-repo-context'

const EXPIRED = 'Your GitHub connection has expired. Connect again.'
const TRUNCATED = 'This repository is too big to search, so only the root lockfile is offered.'

interface GitHubImportProps {
  projectId: string
  providers: Providers
  /** Said once after coming back from GitHub (?github=…), until the person moves on. */
  notice: string | null
  onNoticeDone(): void
  onQueued(scan: ScanSummary): void
  onSignedOut(): void
  onProjectGone(): void
}

type Failure = Exclude<GitHubResult<unknown>, { ok: true }>

/**
 * "From GitHub" on the project page (tracker 13.4, D49): paste a public repo link (any account),
 * or pick one of your own public repos once GitHub is connected; then a lockfile; then a normal scan.
 */
export function GitHubImport({ projectId, providers, notice, onNoticeDone, onQueued, onSignedOut, onProjectGone }: GitHubImportProps) {
  const [connection, setConnection] = useState<GitHubConnection | null>(null)
  const [repos, setRepos] = useState<RepoListItem[] | 'failed' | null>(null)
  const [filter, setFilter] = useState('')
  const [repo, setRepo] = useState('')
  const [branch, setBranch] = useState('')
  const [fieldErrors, setFieldErrors] = useState<{ repo?: string; branch?: string }>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [found, setFound] = useState<LockfileList | null>(null)
  const [chosen, setChosen] = useState('')
  const [busy, setBusy] = useState<'find' | 'scan' | 'disconnect' | null>(null)
  const [queued, setQueued] = useState(false)
  const [warnings, setWarnings] = useState<ScanWarning[]>([])
  const reposTitle = useId()
  const lockfilesTitle = useId()
  // The sidebar shows the GitHub connection too (tracker 13.6), and its "Scan a repo" can disconnect it.
  const { githubChanged, closedCount } = useScanRepo()

  /** The person's repos, or why there are none: an expired connection is offered again, the rest can be retried. */
  function showRepos(list: GitHubResult<RepoListItem[]>) {
    if (list.ok) return setRepos(list.value)
    if (list.kind === 'signed-out' || (list.kind === 'message' && list.text === EXPIRED)) return fail(list, false)
    setRepos('failed')
  }

  const reposLoaded = useEffectEvent(showRepos)

  // Read when the tab opens, and again after the "Scan a repo" window closes.
  useEffect(() => {
    if (!providers.githubConnect) return
    let current = true
    void getConnection().then(async (result) => {
      if (!current || !result.ok) return
      setConnection(result.value)
      if (!result.value.connected) return setRepos(null)
      const list = await listRepos()
      if (current) reposLoaded(list)
    })
    return () => {
      current = false
    }
  }, [providers.githubConnect, closedCount])

  async function retryRepos() {
    setRepos(null)
    showRepos(await listRepos())
  }

  function forgetConnection() {
    setConnection({ connected: false })
    setRepos(null)
    onNoticeDone()
    githubChanged()
  }

  /** Shows a failed request where it belongs. `forProject`: a 404 means the project is gone. */
  function fail(result: Failure, forProject: boolean) {
    if (result.kind === 'signed-out') return onSignedOut()
    if (result.kind === 'not-found') return forProject ? onProjectGone() : setFormError("GitHub didn't answer. Try again.")
    if (result.kind === 'message') {
      if (result.text === EXPIRED) forgetConnection()
      return setFormError(result.text)
    }
    const next: { repo?: string; branch?: string } = {}
    for (const { field, message } of result.details) {
      if (field === 'repo' || field === 'branch') next[field] ??= message
      else setFormError(message)
    }
    setFieldErrors(next)
  }

  function clearResults() {
    setFound(null)
    setFieldErrors({})
    setFormError(null)
    setQueued(false)
    setWarnings([])
  }

  async function find(event: FormEvent) {
    event.preventDefault()
    clearResults()
    setBusy('find')
    const result = await findLockfiles(projectId, { repo, branch })
    setBusy(null)
    if (!result.ok) return fail(result, true)
    setFound(result.value)
    setChosen(result.value.lockfiles[0] ?? '')
  }

  async function scan() {
    if (!found || !chosen) return
    setFormError(null)
    setBusy('scan')
    const result = await startGitHubScan(projectId, { repo: found.repo, branch: found.branch, commit: found.commit, path: chosen })
    setBusy(null)
    if (!result.ok) return fail(result, true)
    setFound(null)
    setQueued(true)
    setWarnings(result.value.warnings)
    onQueued(result.value.scan)
  }

  async function disconnect() {
    setBusy('disconnect')
    const result = await disconnectGitHub()
    setBusy(null)
    if (!result.ok) return fail(result, false)
    forgetConnection()
  }

  const shown = (Array.isArray(repos) ? repos : []).filter((r) => r.fullName.toLowerCase().includes(filter.trim().toLowerCase()))
  const onlyOne = found?.lockfiles.length === 1

  return (
    <section aria-labelledby="github-title" className="grid gap-4">
      <h2 id="github-title" className="sr-only">
        Scan a GitHub repository
      </h2>
      {notice && (
        <p role="status" className="rounded-lg border border-rule bg-surface-2 px-4 py-2.5 text-sm font-semibold">
          {notice}
        </p>
      )}

      {providers.githubConnect && connection?.connected === true && (
        <div className="grid gap-3 rounded-xl border border-rule bg-surface p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <h3 id={reposTitle} className="font-semibold">
              Your repos
            </h3>
            <span className="flex flex-wrap items-center gap-3 text-sm text-muted">
              <span>Connected as @{connection.login}</span>
              <button type="button" className={secondaryButton} disabled={busy !== null} onClick={disconnect}>
                Disconnect
              </button>
            </span>
          </div>
          {repos === null ? (
            <p className="text-sm text-muted">Loading your repos…</p>
          ) : repos === 'failed' ? (
            <p className="text-sm text-muted">
              Can't load your repos.{' '}
              <button type="button" className="font-semibold text-brand underline-offset-2 hover:underline" onClick={retryRepos}>
                Try again
              </button>
            </p>
          ) : repos.length === 0 ? (
            <p className="text-sm text-muted">No public repositories on this GitHub account.</p>
          ) : (
            <>
              <TextField label="Filter your repos" name="github-filter" autoComplete="off" value={filter} onChange={setFilter} />
              <ul aria-labelledby={reposTitle} className="grid max-h-64 overflow-y-auto rounded-lg border border-rule">
                {shown.map((r) => (
                  <li key={r.fullName} className="border-b border-rule last:border-b-0">
                    <button
                      type="button"
                      className="grid w-full gap-0.5 px-3 py-2.5 text-left hover:bg-sunken"
                      onClick={() => {
                        setRepo(r.fullName)
                        setBranch(r.defaultBranch)
                        clearResults()
                      }}
                    >
                      <span className="font-mono text-sm break-all">{r.fullName}</span>
                      <span className="text-xs text-muted">{r.pushedAt ? `Pushed ${formatDateTime(r.pushedAt)}` : 'Never pushed'}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}

      <form onSubmit={find} className="grid gap-3 rounded-xl border border-rule bg-surface p-4 sm:p-5" noValidate>
        <TextField
          label="Repository link"
          name="github-repo"
          autoComplete="off"
          value={repo}
          onChange={(value) => {
            setRepo(value)
            clearResults()
          }}
          error={fieldErrors.repo}
          hint="A public repository, like https://github.com/owner/repo."
        />
        <TextField
          label="Branch (optional)"
          name="github-branch"
          autoComplete="off"
          value={branch}
          onChange={(value) => {
            setBranch(value)
            clearResults()
          }}
          error={fieldErrors.branch}
          hint="Leave empty for the default branch."
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted">DepGuard reads package-lock.json and package.json; nothing is installed or run.</p>
          <button type="submit" className={secondaryButton} disabled={busy !== null || repo.trim() === ''}>
            {busy === 'find' ? 'Looking…' : 'Find lockfiles'}
          </button>
        </div>
      </form>

      {found && (
        <div className="grid gap-3 rounded-xl border border-rule bg-surface p-4 sm:p-5">
          <p className="text-sm text-muted">
            <span className="font-mono text-ink">{found.repo}</span> · {found.branch} · {found.commit.slice(0, 7)}
          </p>
          {found.truncated && <p className="text-sm text-muted">{TRUNCATED}</p>}
          {!onlyOne && (
            <fieldset className="grid gap-2">
              <legend id={lockfilesTitle} className="mb-1 text-sm font-semibold">
                Lockfile
              </legend>
              {found.lockfiles.map((path) => (
                <label key={path} className="flex items-center gap-2.5 font-mono text-sm break-all">
                  <input type="radio" name="github-lockfile" value={path} checked={chosen === path} onChange={() => setChosen(path)} />
                  {path}
                </label>
              ))}
            </fieldset>
          )}
          <div>
            <button type="button" className={primaryButton} disabled={busy !== null || !chosen} onClick={scan}>
              {busy === 'scan' ? 'Starting…' : onlyOne ? `Scan ${chosen}` : 'Scan'}
            </button>
          </div>
        </div>
      )}

      {formError && <FormAlert title={formError} />}

      {providers.githubConnect && connection?.connected === false && (
        <p className="text-sm text-muted">
          <a href={connectUrl(projectId)} className="font-semibold text-brand underline-offset-2 hover:underline">
            Connect GitHub
          </a>{' '}
          to pick from your own repos.
        </p>
      )}

      <p role="status" className="text-sm font-semibold text-ok empty:hidden">
        {queued ? 'Scan queued. It is listed under Recent scans.' : ''}
      </p>
      {warnings.length > 0 && (
        <div role="note" className="rounded-lg border border-rule bg-surface-2 px-4 py-3 text-sm">
          <p className="font-semibold">package.json and package-lock.json don't match</p>
          <ul className="mt-1 list-disc pl-5">
            {warnings.map((warning) => (
              <li key={warning.message}>{warning.message}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
