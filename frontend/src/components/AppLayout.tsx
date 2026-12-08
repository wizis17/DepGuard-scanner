import { useState } from 'react'
import { Link, Outlet } from 'react-router'
import { useAuth } from '../auth/auth-context'
import { initials } from '../auth/initials'
import { FormAlert } from './form'
import { Logo } from './Logo'

/** Header for every signed-in page (wireframe 03): logo, Projects, the user's initials, Sign out. */
export function AppLayout() {
  const { state, signOut } = useAuth()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  if (state.status !== 'signed-in') return null // RequireAuth wraps this layout
  const { user } = state

  async function handleSignOut() {
    setBusy(true)
    setFailed(false)
    const ok = await signOut() // on success RequireAuth sends us to /sign-in
    if (!ok) {
      setBusy(false)
      setFailed(true)
    }
  }

  return (
    <div className="min-h-dvh">
      <header className="flex h-13 items-center gap-6 border-b border-rule bg-surface px-5">
        <Link to="/projects" aria-label="DepGuard, your projects">
          <Logo />
        </Link>
        <nav aria-label="Main">
          <Link to="/projects" className="text-sm font-semibold">
            Projects
          </Link>
        </nav>
        <div className="ml-auto flex items-center gap-3">
          <span
            aria-hidden="true"
            title={`${user.name} (${user.email})`}
            className="grid size-8 place-items-center rounded-full bg-brand-soft text-xs font-bold text-brand"
          >
            {initials(user.name)}
          </span>
          <span className="sr-only">Signed in as {user.name}</span>
          <button
            type="button"
            onClick={handleSignOut}
            disabled={busy}
            className="h-9 rounded-lg border border-rule bg-surface px-3.5 text-sm font-semibold disabled:opacity-50"
          >
            Sign out
          </button>
        </div>
      </header>

      {failed && (
        <div className="mx-auto max-w-2xl px-4 pt-6 sm:px-6">
          <FormAlert title="Couldn't sign out.">DepGuard can't be reached, so you are still signed in. Try again.</FormAlert>
        </div>
      )}

      <Outlet />
    </div>
  )
}
