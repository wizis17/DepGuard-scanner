import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { fakeServer } from '../test/fake-server'
import { renderAt } from '../test/render-app'

/** A signed-out visitor; `github` says whether the server has GitHub sign-in set up. */
function visitor(github: boolean) {
  const server = fakeServer()
  if (github) server.override('GET /api/auth/providers', () => server.json(200, { github: true }))
  return server
}

const githubLink = () => screen.findByRole('link', { name: 'Continue with GitHub' })

describe('"Continue with GitHub" (tracker 13.3, D48)', () => {
  it.each([
    ['/sign-in', 'Sign in'],
    ['/sign-up', 'Create your account'],
  ])('is offered on %s, above an "or" divider, when GitHub is set up', async (path, heading) => {
    visitor(true)
    renderAt(path)
    await screen.findByRole('heading', { name: heading })

    const link = await githubLink()
    expect(link).toHaveAttribute('href', '/api/auth/github')
    expect(link.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByText('or')).toBeInTheDocument()
  })

  it.each(['/sign-in', '/sign-up'])('is not offered on %s when GitHub is not set up', async (path) => {
    const server = visitor(false)
    renderAt(path)

    await waitFor(() => expect(server.requests).toContain('GET /api/auth/providers'))
    expect(screen.queryByRole('link', { name: 'Continue with GitHub' })).not.toBeInTheDocument()
    expect(screen.queryByText('or')).not.toBeInTheDocument()
  })

  it.each([
    ['existing-account', 'An account with this email already exists. Sign in with your password.'],
    ['no-email', 'Your GitHub account has no verified email. Add one on GitHub, or sign up with a password.'],
    ['cancelled', 'GitHub sign-in was cancelled.'],
    ['rate-limited', 'Too many sign-in attempts. Try again in 15 minutes.'],
    ['failed', "GitHub sign-in didn't work. Try again."],
    ['weird', "GitHub sign-in didn't work. Try again."],
  ])('says why a GitHub sign-in came back (%s)', async (reason, message) => {
    visitor(true)
    renderAt(`/sign-in?github=${reason}`)

    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText(message)).toBeInTheDocument()
  })

  it('shows no GitHub message on a plain sign-in page', async () => {
    visitor(true)
    renderAt('/sign-in')
    await githubLink()

    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
