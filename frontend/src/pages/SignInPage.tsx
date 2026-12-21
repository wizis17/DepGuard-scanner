import { useRef, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router'
import { signIn, type AuthFailure } from '../api/auth'
import { useAuth } from '../auth/auth-context'
import { byField } from '../components/field-errors'
import { FormAlert, SubmitButton, TextField } from '../components/form'
import { GitHubButton } from '../components/GitHubButton'
import { AuthCard, linkClass } from './AuthCard'

/** Why a GitHub sign-in sent the person back here (`?github=`, set by the server's callback, D48). */
const GITHUB_MESSAGES: Record<string, string> = {
  'existing-account': 'An account with this email already exists. Sign in with your password.',
  'no-email': 'Your GitHub account has no verified email. Add one on GitHub, or sign up with a password.',
  cancelled: 'GitHub sign-in was cancelled.',
  'rate-limited': 'Too many sign-in attempts. Try again in 15 minutes.',
}
const GITHUB_FAILED = "GitHub sign-in didn't work. Try again."

export function SignInPage() {
  const [params] = useSearchParams()
  const githubReason = params.get('github')
  const { signedIn } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<AuthFailure | null>(null)
  const emailRef = useRef<HTMLInputElement>(null)
  const passwordRef = useRef<HTMLInputElement>(null)

  const fieldErrors = failure?.kind === 'invalid' ? byField(failure.details) : {}

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    const result = await signIn(email, password)
    setBusy(false)
    if (result.ok) return signedIn(result.user) // the guard then opens /projects

    setFailure(result)
    if (result.kind === 'invalid') {
      const errors = byField(result.details)
      ;(errors.email ? emailRef : errors.password ? passwordRef : null)?.current?.focus()
    }
  }

  return (
    <AuthCard
      title="Sign in"
      intro="Scan your npm projects for known vulnerabilities."
      footer={
        <>
          No account?{' '}
          <Link to="/sign-up" className={linkClass}>
            Create one
          </Link>
        </>
      }
    >
      <GitHubButton />
      <form noValidate onSubmit={submit} className="grid gap-4">
        {githubReason !== null && failure === null && (
          <FormAlert title={Object.hasOwn(GITHUB_MESSAGES, githubReason) ? GITHUB_MESSAGES[githubReason]! : GITHUB_FAILED} />
        )}
        {failure?.kind === 'wrong-credentials' && (
          // Same message for an unknown email and a wrong password: it must not reveal which
          // emails have accounts (guide D16), so no single field is marked.
          <FormAlert title="Email or password is incorrect.">Check both and try again.</FormAlert>
        )}
        {failure?.kind === 'rate-limited' && <FormAlert title={failure.message} />}
        {failure?.kind === 'unavailable' && (
          <FormAlert title="Can't reach DepGuard.">Check your connection and try again in a moment.</FormAlert>
        )}

        <TextField
          ref={emailRef}
          label="Email"
          name="email"
          type="email"
          autoComplete="username"
          value={email}
          onChange={setEmail}
          error={fieldErrors.email}
        />
        <TextField
          ref={passwordRef}
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={setPassword}
          error={fieldErrors.password}
        />
        <SubmitButton busy={busy} busyLabel="Signing in…">
          Sign in
        </SubmitButton>
      </form>
    </AuthCard>
  )
}
