import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { fakeServer } from './test/fake-server'
import { renderAt } from './test/render-app'

const signInHeading = () => screen.findByRole('heading', { name: 'Sign in' })
// A user with no projects sees the "Create your first project" screen (wireframe 03).
const projectsHeading = () => screen.findByRole('heading', { name: 'Create your first project' })

describe('route guard', () => {
  it('sends a signed-out visitor from a protected page to sign in', async () => {
    fakeServer()
    renderAt('/projects')
    expect(await signInHeading()).toBeInTheDocument()
  })

  it('shows protected pages to a signed-in user, with their initials in the header', async () => {
    fakeServer({ signedIn: true })
    renderAt('/projects')
    expect(await projectsHeading()).toBeInTheDocument()
    expect(screen.getByTitle('Tang KavTheng (kavtheng@example.com)')).toHaveTextContent('TK')
  })

  it('sends a signed-in user away from the sign-in and sign-up pages', async () => {
    fakeServer({ signedIn: true })
    renderAt('/sign-up')
    expect(await projectsHeading()).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Create your account' })).not.toBeInTheDocument()
  })

  it('does not show the sign-in form while the session is still being checked', () => {
    fakeServer({ signedIn: true })
    renderAt('/sign-in')
    expect(screen.getByText('Loading…')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Sign in' })).not.toBeInTheDocument()
  })

  it('opens projects from the root path for a signed-in user; the landing page is for visitors (tracker 12.3)', async () => {
    fakeServer({ signedIn: true })
    renderAt('/')
    expect(await projectsHeading()).toBeInTheDocument()
  })

  it('shows a not-found page for unknown paths', async () => {
    fakeServer()
    renderAt('/no-such-page')
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument()
  })
})

describe('sign in page', () => {
  it('signs in and opens projects', async () => {
    const server = fakeServer()
    const user = renderAt('/sign-in')
    await signInHeading()

    await user.type(screen.getByLabelText('Email'), 'kavtheng@example.com')
    await user.type(screen.getByLabelText('Password'), 'correct-horse-1')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await projectsHeading()).toBeInTheDocument()
    expect(server.session?.email).toBe('kavtheng@example.com')
  })

  it('shows one message for a wrong email or password, without saying which', async () => {
    fakeServer()
    const user = renderAt('/sign-in')
    await signInHeading()

    await user.type(screen.getByLabelText('Email'), 'kavtheng@example.com')
    await user.type(screen.getByLabelText('Password'), 'wrong-password')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Email or password is incorrect.')
    expect(screen.getByLabelText('Email')).toHaveValue('kavtheng@example.com')
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
  })

  it('shows the field message from the server under the field', async () => {
    const server = fakeServer()
    server.override('POST /api/auth/login', () =>
      server.json(400, { error: 'Invalid input', details: [{ field: 'email', message: 'Enter a valid email address' }] }),
    )
    const user = renderAt('/sign-in')
    await signInHeading()

    await user.type(screen.getByLabelText('Email'), 'not-an-email')
    await user.type(screen.getByLabelText('Password'), 'x')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    const email = screen.getByLabelText('Email')
    expect(await screen.findByText('Enter a valid email address')).toBeInTheDocument()
    expect(email).toHaveAttribute('aria-invalid', 'true')
    expect(email).toHaveAccessibleDescription('Enter a valid email address')
    expect(email).toHaveFocus()
  })

  it('shows the rate-limit message', async () => {
    const server = fakeServer()
    server.override('POST /api/auth/login', () =>
      server.json(429, { error: 'Too many attempts. Try again in 15 minutes.' }),
    )
    const user = renderAt('/sign-in')
    await signInHeading()

    await user.type(screen.getByLabelText('Email'), 'kavtheng@example.com')
    await user.type(screen.getByLabelText('Password'), 'anything')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Too many attempts. Try again in 15 minutes.')
  })

  it('says so when the server cannot be reached', async () => {
    const server = fakeServer()
    server.override('POST /api/auth/login', () => 'network-error')
    const user = renderAt('/sign-in')
    await signInHeading()

    await user.type(screen.getByLabelText('Email'), 'kavtheng@example.com')
    await user.type(screen.getByLabelText('Password'), 'anything')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('alert')).toHaveTextContent("Can't reach DepGuard.")
  })

  it('links to the sign-up page', async () => {
    fakeServer()
    const user = renderAt('/sign-in')
    await signInHeading()
    await user.click(screen.getByRole('link', { name: 'Create one' }))
    expect(await screen.findByRole('heading', { name: 'Create your account' })).toBeInTheDocument()
  })
})

describe('leaving the sign-in and sign-up pages without an account', () => {
  const landing = () => screen.findByRole('heading', { name: 'Know what’s vulnerable in your npm tree', level: 1 })

  it('offers a way back to the landing page from sign-up', async () => {
    fakeServer()
    const user = renderAt('/sign-up')
    await screen.findByRole('heading', { name: 'Create your account' })

    await user.click(screen.getByRole('link', { name: 'Back to home' }))

    expect(await landing()).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Create your account' })).not.toBeInTheDocument()
  })

  it('offers the same way back from sign-in', async () => {
    fakeServer()
    const user = renderAt('/sign-in')
    await signInHeading()

    expect(screen.getByRole('link', { name: 'Back to home' })).toHaveAttribute('href', '/')
    await user.click(screen.getByRole('link', { name: 'Back to home' }))

    expect(await landing()).toBeInTheDocument()
  })
})

describe('sign up page', () => {
  it('creates the account and opens projects signed in', async () => {
    const server = fakeServer()
    const user = renderAt('/sign-up')
    await screen.findByRole('heading', { name: 'Create your account' })

    await user.type(screen.getByLabelText('Name'), 'Sok Dara')
    await user.type(screen.getByLabelText('Email'), 'dara@example.com')
    await user.type(screen.getByLabelText('Password'), 'long-enough-pw')
    await user.click(screen.getByRole('button', { name: 'Create account' }))

    expect(await projectsHeading()).toBeInTheDocument()
    expect(screen.getByTitle('Sok Dara (dara@example.com)')).toHaveTextContent('SD')
    expect(server.session?.email).toBe('dara@example.com')
  })

  it('tells the user the password rule before they submit', async () => {
    fakeServer()
    renderAt('/sign-up')
    await screen.findByRole('heading', { name: 'Create your account' })
    expect(screen.getByLabelText('Password')).toHaveAccessibleDescription('At least 8 characters.')
  })

  it('marks the email field and offers sign-in when the email is taken', async () => {
    fakeServer()
    const user = renderAt('/sign-up')
    await screen.findByRole('heading', { name: 'Create your account' })

    await user.type(screen.getByLabelText('Name'), 'Someone')
    await user.type(screen.getByLabelText('Email'), 'KavTheng@example.com')
    await user.type(screen.getByLabelText('Password'), 'long-enough-pw')
    await user.click(screen.getByRole('button', { name: 'Create account' }))

    const email = screen.getByLabelText('Email')
    expect(await screen.findByText('An account with this email already exists.')).toBeInTheDocument()
    expect(email).toHaveAttribute('aria-invalid', 'true')

    await user.click(screen.getByRole('link', { name: 'Sign in instead' }))
    expect(await signInHeading()).toBeInTheDocument()
  })

  it('shows a message under every invalid field', async () => {
    const server = fakeServer()
    server.override('POST /api/auth/register', () =>
      server.json(400, {
        error: 'Invalid input',
        details: [
          { field: 'name', message: 'Enter your name' },
          { field: 'password', message: 'Password must be at least 8 characters' },
        ],
      }),
    )
    const user = renderAt('/sign-up')
    await screen.findByRole('heading', { name: 'Create your account' })

    await user.type(screen.getByLabelText('Email'), 'dara@example.com')
    await user.type(screen.getByLabelText('Password'), 'short')
    await user.click(screen.getByRole('button', { name: 'Create account' }))

    expect(await screen.findByText('Enter your name')).toBeInTheDocument()
    expect(screen.getByLabelText('Name')).toHaveFocus()
    // The error replaces the hint, so the same rule is not shown twice.
    expect(screen.getByLabelText('Password')).toHaveAccessibleDescription('Password must be at least 8 characters')
    expect(screen.queryByText('At least 8 characters.')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Email')).not.toHaveAttribute('aria-invalid', 'true')
  })
})

describe('sign out', () => {
  it('ends the session on the server and returns to sign in', async () => {
    const server = fakeServer({ signedIn: true })
    const user = renderAt('/projects')
    await projectsHeading()

    await user.click(screen.getByRole('button', { name: 'Sign out' }))

    expect(await signInHeading()).toBeInTheDocument()
    expect(server.requests).toContain('POST /api/auth/logout')
    expect(server.session).toBeNull()
  })

  it('stays signed in and says so when the server cannot be reached', async () => {
    const server = fakeServer({ signedIn: true })
    server.override('POST /api/auth/logout', () => 'network-error')
    const user = renderAt('/projects')
    await projectsHeading()

    await user.click(screen.getByRole('button', { name: 'Sign out' }))

    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't sign out.")
    expect(screen.getByRole('heading', { name: 'Create your first project' })).toBeInTheDocument()
  })
})
