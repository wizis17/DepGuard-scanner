import { Navigate, Outlet, useLocation, type Location } from 'react-router'
import { useAuth } from './auth-context'

function CheckingSession() {
  return (
    <p role="status" className="grid min-h-dvh place-items-center text-muted">
      Loading…
    </p>
  )
}

/** Where to go after signing in: the page the visitor asked for, if it was one of ours. */
function returnPath(state: unknown): string {
  const from = (state as { from?: Partial<Location> } | null)?.from
  const path = `${from?.pathname ?? ''}${from?.search ?? ''}`
  // Only paths inside this app ("/projects/..."), never "//other.site".
  return path.startsWith('/') && !path.startsWith('//') && path !== '/sign-in' && path !== '/sign-up'
    ? path
    : '/projects'
}

/** Pages behind sign-in. Signed-out visitors go to /sign-in and come back here afterwards. */
export function RequireAuth() {
  const { state } = useAuth()
  const location = useLocation()
  if (state.status === 'checking') return <CheckingSession />
  if (state.status === 'signed-out') return <Navigate to="/sign-in" replace state={{ from: location }} />
  return <Outlet />
}

/** Sign-in and sign-up. A signed-in user goes to the page they wanted, or their projects. */
export function SignedOutOnly() {
  const { state } = useAuth()
  const location = useLocation()
  if (state.status === 'checking') return <CheckingSession />
  if (state.status === 'signed-in') return <Navigate to={returnPath(location.state)} replace />
  return <Outlet />
}
