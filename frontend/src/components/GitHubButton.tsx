import { useEffect, useState } from 'react'
import { getProviders } from '../api/auth'
import { secondaryButton } from './button-styles'
import { GitHubMark } from './GitHubMark'

/**
 * Tracker 13.3 (D48, wireframe 2): "Continue with GitHub" and an "or" divider above the form.
 * Nothing is shown until the server says GitHub sign-in is set up. A plain link, not a fetch:
 * the browser itself goes to GitHub and comes back to the server's callback.
 */
export function GitHubButton() {
  const [github, setGithub] = useState(false)

  useEffect(() => {
    let current = true
    void getProviders().then((providers) => {
      if (current) setGithub(providers.github)
    })
    return () => {
      current = false
    }
  }, [])

  if (!github) return null
  return (
    <div className="mb-5 grid gap-5">
      <a href="/api/auth/github" className={`${secondaryButton} h-11 w-full gap-2.5`}>
        <GitHubMark />
        Continue with GitHub
      </a>
      <div className="flex items-center gap-3 text-sm text-muted">
        <span className="h-px flex-1 bg-rule" aria-hidden="true" />
        or
        <span className="h-px flex-1 bg-rule" aria-hidden="true" />
      </div>
    </div>
  )
}
