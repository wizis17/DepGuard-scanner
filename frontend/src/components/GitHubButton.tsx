import { useEffect, useState } from 'react'
import { getProviders } from '../api/auth'
import { secondaryButton } from './button-styles'

/** GitHub's mark (Octicons, MIT), as GitHub asks sign-in buttons to show it. */
const GITHUB_MARK =
  'M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z'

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
        <svg viewBox="0 0 16 16" className="size-[18px]" fill="currentColor" aria-hidden="true">
          <path d={GITHUB_MARK} />
        </svg>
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
