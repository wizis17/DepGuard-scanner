import { useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { signIn, type AuthFailure } from '../api/auth'
import { useAuth } from '../auth/auth-context'
import { byField } from '../components/field-errors'
import { FormAlert, SubmitButton, TextField } from '../components/form'
import { AuthCard, linkClass } from './AuthCard'

export function SignInPage() {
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
      <form noValidate onSubmit={submit} className="grid gap-4">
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
