import { Link } from 'react-router'
import { Logo } from '../components/Logo'
import { linkClass } from './AuthCard'

export function NotFoundPage() {
  return (
    <main className="grid min-h-dvh place-items-center px-4">
      <div className="grid max-w-sm gap-3 text-center">
        <div className="justify-self-center">
          <Logo />
        </div>
        <h1 className="mt-3 text-2xl font-extrabold tracking-tight">Page not found</h1>
        <p className="text-muted">This address doesn't match any page in DepGuard.</p>
        <Link to="/projects" className={linkClass}>
          Go to your projects
        </Link>
      </div>
    </main>
  )
}
