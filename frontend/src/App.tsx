import { ApiStatus } from './components/ApiStatus'

function Logo() {
  return (
    <span className="inline-flex items-center gap-2 font-extrabold tracking-tight">
      <svg viewBox="0 0 24 24" className="size-5" aria-hidden="true">
        <rect x="2.5" y="2.5" width="19" height="19" rx="5" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="M8 8.5h5.5a3.5 3.5 0 0 1 0 7H8z" fill="none" stroke="currentColor" strokeWidth="2" />
        <circle cx="17.5" cy="6.5" r="2" className="fill-brand" />
      </svg>
      DepGuard
    </span>
  )
}

export default function App() {
  return (
    <div className="min-h-dvh">
      <header className="flex h-13 items-center border-b border-rule bg-surface px-5">
        <Logo />
      </header>

      <main className="mx-auto grid max-w-2xl gap-6 px-4 py-10 sm:px-6">
        <div className="grid gap-2">
          <h1 className="text-3xl font-extrabold tracking-tight">DepGuard Scanner</h1>
          <p className="max-w-[60ch] text-muted">
            Find known vulnerabilities in your npm dependencies. This is the initial application (tracker step 4.2): it
            only checks that the frontend can reach the API and the database. The screens in{' '}
            <code className="text-sm">docs/wireframes</code> are built from week 5 on.
          </p>
        </div>
        <ApiStatus />
      </main>
    </div>
  )
}
