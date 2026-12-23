import { useState } from 'react'
import { useNavigate } from 'react-router'
import { findLockfiles, startGitHubScan, type GitHubResult } from '../api/github'
import type { LinkedRepo } from '../api/projects'
import { primaryButton } from './button-styles'

type Failure = Exclude<GitHubResult<unknown>, { ok: true }>

/**
 * "Scan now" on a project card (tracker 13.5): reads the same lockfile from the same branch of the
 * project's repo at its newest commit, starts the scan and opens it.
 */
export function ScanNow({ projectId, repo, onSignedOut }: { projectId: string; repo: LinkedRepo; onSignedOut(): void }) {
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function fail(result: Failure) {
    setBusy(false)
    if (result.kind === 'signed-out') return onSignedOut()
    if (result.kind === 'not-found') return setError('This project no longer exists. Reload the page.')
    if (result.kind === 'message') return setError(result.text)
    setError(result.details[0]?.message ?? "GitHub didn't answer. Try again.")
  }

  async function scan() {
    setBusy(true)
    setError(null)
    const found = await findLockfiles(projectId, { repo: repo.repo, branch: repo.ref })
    if (!found.ok) return fail(found)
    if (!found.value.lockfiles.includes(repo.path)) {
      setBusy(false)
      return setError(`${repo.path} is no longer in ${repo.ref}.`)
    }
    const { commit } = found.value
    const result = await startGitHubScan(projectId, { repo: found.value.repo, branch: found.value.branch, commit, path: repo.path })
    if (!result.ok) return fail(result)
    navigate(`/scans/${result.value.scan.id}`)
  }

  return (
    <>
      <button type="button" className={`${primaryButton} h-10 px-4 text-sm`} disabled={busy} onClick={scan}>
        {busy ? 'Starting…' : 'Scan now'}
      </button>
      {error && (
        <p role="alert" className="basis-full text-sm text-danger">
          {error}
        </p>
      )}
    </>
  )
}
