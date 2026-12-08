import { useAuth } from '../auth/auth-context'
import { ApiStatus } from '../components/ApiStatus'

/** Placeholder until step 6.1 builds the project list and "Create your first project" (wireframe 03). */
export function ProjectsPage() {
  const { state } = useAuth()
  const name = state.status === 'signed-in' ? state.user.name : ''

  return (
    <main className="mx-auto grid max-w-2xl gap-6 px-4 py-10 sm:px-6">
      <div className="grid gap-2">
        <h1 className="text-3xl font-extrabold tracking-tight">Projects</h1>
        <p className="max-w-[60ch] text-muted">
          You're signed in as {name}. Creating projects and uploading lockfiles come next (week 6).
        </p>
      </div>
      <ApiStatus />
    </main>
  )
}
