import { Link, Outlet } from 'react-router'
import { useAuth } from '../auth/auth-context'
import { secondaryButton } from './button-styles'
import { Logo } from './Logo'
import { SettingsMenu } from './SettingsMenu'

/** The project's source code (wireframe 1 links to it from the header and footer). */
export const REPOSITORY_URL = 'https://github.com/wizis17/DepGuard-scanner'

/**
 * Header and footer of the public pages, / and /sample (tracker 12.3, wireframe 1). Anyone can
 * open them; a signed-in user gets "Your projects" where others get "Sign in".
 */
export function PublicLayout() {
  const { state } = useAuth()
  const signedIn = state.status === 'signed-in'

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="relative z-10 flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-rule bg-surface px-5 py-3">
        <Link to="/" aria-label="DepGuard, home">
          <Logo />
        </Link>
        <nav aria-label="Main" className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
          <Link to="/#how-it-works" className="hover:text-ink">
            How it works
          </Link>
          <Link to="/sample" className="hover:text-ink">
            Sample report
          </Link>
          <a href={REPOSITORY_URL} className="hover:text-ink" target="_blank" rel="noopener noreferrer">
            GitHub
          </a>
        </nav>
        <div className="ml-auto flex items-center gap-3">
          <SettingsMenu />
          {signedIn ? (
            <Link to="/projects" className={secondaryButton}>
              Your projects
            </Link>
          ) : (
            <Link to="/sign-in" className={secondaryButton}>
              Sign in
            </Link>
          )}
        </div>
      </header>

      <div className="flex-1">
        <Outlet />
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-rule bg-surface px-5 py-4 text-sm text-muted">
        <p>DepGuard Scanner · Advisory data from OSV.dev</p>
        <a href={REPOSITORY_URL} className="hover:text-ink" target="_blank" rel="noopener noreferrer">
          wizis17/DepGuard-scanner
        </a>
      </footer>
    </div>
  )
}
