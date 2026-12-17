import { card } from '../components/button-styles'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { Logo } from '../components/Logo'

/** The centred card used by sign-in and sign-up (wireframe 02). A visitor without an account can go back to the landing page. */
export function AuthCard({ title, intro, children, footer }: { title: string; intro?: string; children: ReactNode; footer: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center px-4 py-10">
      <div className="w-full max-w-sm">
        <Link to="/" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted underline-offset-2 hover:text-ink hover:underline">
          <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M19 12H5M11 6l-6 6 6 6" />
          </svg>
          Back to home
        </Link>
        <div className={`${card} p-7 sm:p-8`}>
          <Logo />
          <h1 className="mt-5 text-3xl font-medium tracking-tight">{title}</h1>
          {intro && <p className="mt-1.5 text-muted">{intro}</p>}
          <div className="mt-6">{children}</div>
          <p className="mt-6 text-center text-sm text-muted">{footer}</p>
        </div>
      </div>
    </main>
  )
}

export const linkClass = 'font-semibold text-brand underline underline-offset-2'
