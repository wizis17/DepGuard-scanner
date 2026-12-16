import { card } from '../components/button-styles'
import type { ReactNode } from 'react'
import { Logo } from '../components/Logo'

/** The centred card used by sign-in and sign-up (wireframe 02). */
export function AuthCard({ title, intro, children, footer }: { title: string; intro?: string; children: ReactNode; footer: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center px-4 py-10">
      <div className={`${card} w-full max-w-sm p-7 sm:p-8`}>
        <Logo />
        <h1 className="mt-5 text-3xl font-medium tracking-tight">{title}</h1>
        {intro && <p className="mt-1.5 text-muted">{intro}</p>}
        <div className="mt-6">{children}</div>
        <p className="mt-6 text-center text-sm text-muted">{footer}</p>
      </div>
    </main>
  )
}

export const linkClass = 'font-semibold text-brand underline underline-offset-2'
