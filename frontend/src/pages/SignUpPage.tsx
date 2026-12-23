import { useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { signUp, type AuthFailure } from '../api/auth'
import { useAuth } from '../auth/auth-context'
import { byField } from '../components/field-errors'
import { FormAlert, SubmitButton, TextField } from '../components/form'
import { GitHubButton } from '../components/GitHubButton'
import { AuthCard, linkClass } from './AuthCard'

const FIELDS = ['name', 'email', 'password'] as const

export function SignUpPage() {
  const { signedIn } = useAuth()
  const [values, setValues] = useState({ name: '', email: '', password: '' })
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<AuthFailure | null>(null)
  const refs = {
    name: useRef<HTMLInputElement>(null),
    email: useRef<HTMLInputElement>(null),
    password: useRef<HTMLInputElement>(null),
  }

  const fieldErrors: Record<string, string> =
    failure?.kind === 'invalid'
      ? byField(failure.details)
      : failure?.kind === 'email-taken'
        ? { email: 'An account with this email already exists.' }
        : {}

  const set = (field: (typeof FIELDS)[number]) => (value: string) => setValues((v) => ({ ...v, [field]: value }))

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    const result = await signUp(values)
    setBusy(false)
    if (result.ok) return signedIn(result.user) // the guard then opens /projects

    setFailure(result)
    const errors = result.kind === 'invalid' ? byField(result.details) : result.kind === 'email-taken' ? { email: '' } : {}
    const first = FIELDS.find((field) => field in errors)
    if (first) refs[first].current?.focus()
  }

  return (
    <AuthCard
      title="Create your account"
      footer={
        <>
          Have an account?{' '}
          <Link to="/sign-in" className={linkClass}>
            Sign in
          </Link>
        </>
      }
    >
      <GitHubButton />
      <form noValidate onSubmit={submit} className="grid gap-4">
        {failure?.kind === 'rate-limited' && <FormAlert title={failure.message} />}
        {failure?.kind === 'unavailable' && (
          <FormAlert title="Can't reach DepGuard.">Check your connection and try again in a moment.</FormAlert>
        )}

        <TextField
          ref={refs.name}
          label="Name"
          name="name"
          autoComplete="name"
          value={values.name}
          onChange={set('name')}
          error={fieldErrors.name}
        />
        <TextField
          ref={refs.email}
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          value={values.email}
          onChange={set('email')}
          error={fieldErrors.email}
          errorAction={
            failure?.kind === 'email-taken' && (
              <Link to="/sign-in" className={linkClass}>
                Sign in instead
              </Link>
            )
          }
        />
        <TextField
          ref={refs.password}
          label="Password"
          name="password"
          type="password"
          autoComplete="new-password"
          value={values.password}
          onChange={set('password')}
          error={fieldErrors.password}
          hint="At least 8 characters."
        />
        <SubmitButton busy={busy} busyLabel="Creating account…">
          Create account
        </SubmitButton>
      </form>
    </AuthCard>
  )
}
