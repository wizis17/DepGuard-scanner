import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { fakeServer } from '../test/fake-server'
import { renderAt } from '../test/render-app'

const sidebar = () => screen.getByRole('navigation', { name: 'Main' })

describe('signed-in frame and sidebar (style guide v2, tracker 12.5)', () => {
  it('lists Projects, the sample report and GitHub, marks the current page, and shows who is signed in', async () => {
    fakeServer({ signedIn: true, projects: [{ name: 'shop-api' }] })
    renderAt('/projects')
    await screen.findByRole('heading', { name: 'Projects', level: 1 })

    expect(within(sidebar()).getByRole('link', { name: 'Projects' })).toHaveAttribute('aria-current', 'page')
    expect(within(sidebar()).getByRole('link', { name: 'Sample report' })).toHaveAttribute('href', '/sample')
    expect(within(sidebar()).getByRole('link', { name: 'GitHub' })).toHaveAttribute('href', 'https://github.com/wizis17/DepGuard-scanner')
    // No project open: no project section.
    expect(within(sidebar()).queryByRole('link', { name: 'Overview' })).not.toBeInTheDocument()
    expect(screen.getByText('Tang KavTheng')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument()
  })

  it("adds the open project's pages, and they lead to them", async () => {
    const server = fakeServer({ signedIn: true, projects: [{ name: 'shop-api' }] })
    const projectId = server.projectIds()[0]!
    const user = renderAt(`/projects/${projectId}`)
    await screen.findByRole('heading', { name: 'shop-api', level: 1 })

    expect(within(sidebar()).getByText('shop-api')).toBeInTheDocument()
    expect(within(sidebar()).getByRole('link', { name: 'Overview' })).toHaveAttribute('aria-current', 'page')
    expect(within(sidebar()).getByRole('link', { name: 'Projects' })).not.toHaveAttribute('aria-current')

    await user.click(within(sidebar()).getByRole('link', { name: 'Scan history' }))
    expect(await screen.findByRole('heading', { name: 'Scan history', level: 1 })).toBeInTheDocument()
    expect(within(sidebar()).getByRole('link', { name: 'Scan history' })).toHaveAttribute('aria-current', 'page')

    // Back to all projects: the project's own links go away again.
    await user.click(within(sidebar()).getByRole('link', { name: 'Projects' }))
    await screen.findByRole('heading', { name: 'Projects', level: 1 })
    expect(within(sidebar()).queryByText('shop-api')).not.toBeInTheDocument()
    expect(within(sidebar()).queryByRole('link', { name: 'Overview' })).not.toBeInTheDocument()
  })

  it('opens and closes the sidebar from the menu button on small screens', async () => {
    fakeServer({ signedIn: true })
    const user = renderAt('/projects')
    const menu = await screen.findByRole('button', { name: 'Menu' })

    expect(menu).toHaveAttribute('aria-expanded', 'false')
    await user.click(menu)
    expect(screen.getByRole('button', { name: 'Close menu' })).toHaveAttribute('aria-expanded', 'true')
    await user.click(within(sidebar()).getByRole('link', { name: 'Projects' }))
    expect(screen.getByRole('button', { name: 'Menu' })).toHaveAttribute('aria-expanded', 'false')
  })
})
