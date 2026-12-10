import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { fakeServer } from '../test/fake-server'
import { renderAt } from '../test/render-app'

const emptyStateHeading = () => screen.findByRole('heading', { name: 'Create your first project' })
const listHeading = () => screen.findByRole('heading', { name: 'Projects', level: 1 })

describe('projects list (/projects)', () => {
  it('creates the first project from the empty state and opens it', async () => {
    const server = fakeServer({ signedIn: true })
    const user = renderAt('/projects')
    await emptyStateHeading()

    await user.type(screen.getByLabelText('Project name'), 'shop-api')
    await user.type(screen.getByLabelText('Description (optional)'), 'Orders and payments API')
    await user.click(screen.getByRole('button', { name: 'Create project' }))

    expect(await screen.findByRole('heading', { name: 'shop-api', level: 1 })).toBeInTheDocument()
    expect(screen.getByText('Orders and payments API')).toBeInTheDocument()
    expect(server.projectNames()).toEqual(['shop-api'])
  })

  it('shows the field message from the server and keeps the user on the form', async () => {
    fakeServer({ signedIn: true })
    const user = renderAt('/projects')
    await emptyStateHeading()

    await user.type(screen.getByLabelText('Project name'), '   ')
    await user.click(screen.getByRole('button', { name: 'Create project' }))

    const name = screen.getByLabelText('Project name')
    expect(await screen.findByText('Enter a project name')).toBeInTheDocument()
    expect(name).toHaveAttribute('aria-invalid', 'true')
    expect(name).toHaveFocus()
  })

  it('lists existing projects, newest first, with their last scan', async () => {
    fakeServer({
      signedIn: true,
      projects: [
        { name: 'older-app' },
        {
          name: 'shop-api',
          description: 'Orders',
          scans: [{ status: 'COMPLETED', sourceFileName: 'package-lock.json', createdAt: '2026-12-01T14:32:00Z', completedAt: '2026-12-01T14:33:00Z' }],
        },
      ],
    })
    renderAt('/projects')
    await listHeading()

    const items = within(screen.getByRole('list', { name: 'Your projects' })).getAllByRole('listitem')
    expect(items.map((item) => within(item).getByRole('link').textContent)).toEqual(['shop-api', 'older-app'])
    expect(items[0]).toHaveTextContent('Last scan')
    expect(items[1]).toHaveTextContent('Not scanned yet')
  })

  it('opens the create form from "New project" when projects exist', async () => {
    const server = fakeServer({ signedIn: true, projects: [{ name: 'older-app' }] })
    const user = renderAt('/projects')
    await listHeading()
    expect(screen.queryByLabelText('Project name')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'New project' }))
    await user.type(screen.getByLabelText('Project name'), 'second-app')
    await user.click(screen.getByRole('button', { name: 'Create project' }))

    expect(await screen.findByRole('heading', { name: 'second-app', level: 1 })).toBeInTheDocument()
    expect(server.projectNames()).toEqual(['older-app', 'second-app'])
  })

  it('says when projects cannot be loaded, shows what is down, and tries again', async () => {
    const server = fakeServer({ signedIn: true, projects: [{ name: 'shop-api' }] })
    server.override('GET /api/projects', () => 'network-error')
    server.override('GET /api/health', () => 'network-error')
    const user = renderAt('/projects')

    expect(await screen.findByRole('alert')).toHaveTextContent("Can't load your projects.")
    expect(await screen.findByText("Can't reach the API")).toBeInTheDocument()

    server.override('GET /api/projects', () => server.json(200, { projects: [] }))
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await emptyStateHeading()).toBeInTheDocument()
  })
})

describe('project page (/projects/:projectId)', () => {
  it('shows the project, its scans and a link back to the list', async () => {
    const server = fakeServer({
      signedIn: true,
      projects: [
        {
          name: 'shop-api',
          description: 'Orders',
          scans: [{ status: 'PARTIAL', sourceFileName: 'package-lock.json', createdAt: '2026-11-25T16:40:00Z', completedAt: null }],
        },
      ],
    })
    const user = renderAt(`/projects/${server.projectIds()[0]}`)

    expect(await screen.findByRole('heading', { name: 'shop-api', level: 1 })).toBeInTheDocument()
    const scans = screen.getByRole('list', { name: 'Recent scans' })
    expect(within(scans).getByText('Partial')).toBeInTheDocument()

    await user.click(within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByRole('link', { name: 'Projects' }))
    expect(await listHeading()).toBeInTheDocument()
  })

  it('says "No scans yet" for a new project', async () => {
    const server = fakeServer({ signedIn: true, projects: [{ name: 'shop-api' }] })
    renderAt(`/projects/${server.projectIds()[0]}`)
    expect(await screen.findByText('No scans yet.')).toBeInTheDocument()
  })

  it('shows "Project not found" for an unknown or someone else\'s project', async () => {
    fakeServer({ signedIn: true })
    renderAt('/projects/00000000-0000-4000-8000-999999999999')
    expect(await screen.findByRole('heading', { name: 'Project not found' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to projects' })).toBeInTheDocument()
  })

  it('renames the project and changes its description', async () => {
    const server = fakeServer({ signedIn: true, projects: [{ name: 'shop-api', description: 'Orders' }] })
    const user = renderAt(`/projects/${server.projectIds()[0]}`)
    await screen.findByRole('heading', { name: 'shop-api', level: 1 })

    await user.click(screen.getByRole('button', { name: 'Edit' }))
    const name = screen.getByLabelText('Project name')
    expect(name).toHaveValue('shop-api')
    await user.clear(name)
    await user.type(name, 'shop-api-v2')
    await user.clear(screen.getByLabelText('Description (optional)'))
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(await screen.findByRole('heading', { name: 'shop-api-v2', level: 1 })).toBeInTheDocument()
    expect(screen.getByText('No description')).toBeInTheDocument()
    expect(server.projectNames()).toEqual(['shop-api-v2'])
  })

  it('keeps the old name when editing is cancelled', async () => {
    const server = fakeServer({ signedIn: true, projects: [{ name: 'shop-api' }] })
    const user = renderAt(`/projects/${server.projectIds()[0]}`)
    await screen.findByRole('heading', { name: 'shop-api', level: 1 })

    await user.click(screen.getByRole('button', { name: 'Edit' }))
    await user.type(screen.getByLabelText('Project name'), '-changed')
    await user.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(screen.getByRole('heading', { name: 'shop-api', level: 1 })).toBeInTheDocument()
    expect(server.projectNames()).toEqual(['shop-api'])
  })

  it('asks before deleting, then deletes and returns to the list', async () => {
    const server = fakeServer({ signedIn: true, projects: [{ name: 'shop-api' }] })
    const user = renderAt(`/projects/${server.projectIds()[0]}`)
    await screen.findByRole('heading', { name: 'shop-api', level: 1 })

    await user.click(screen.getByRole('button', { name: 'Delete project' }))
    expect(server.projectNames()).toEqual(['shop-api']) // nothing deleted yet
    const confirm = screen.getByRole('group', { name: 'Delete shop-api?' })
    expect(confirm).toHaveTextContent("This can't be undone.")

    await user.click(within(confirm).getByRole('button', { name: 'Delete project' }))

    expect(await emptyStateHeading()).toBeInTheDocument()
    expect(server.projectNames()).toEqual([])
  })

  it('does not delete when the confirmation is cancelled', async () => {
    const server = fakeServer({ signedIn: true, projects: [{ name: 'shop-api' }] })
    const user = renderAt(`/projects/${server.projectIds()[0]}`)
    await screen.findByRole('heading', { name: 'shop-api', level: 1 })

    await user.click(screen.getByRole('button', { name: 'Delete project' }))
    await user.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(screen.queryByRole('group', { name: 'Delete shop-api?' })).not.toBeInTheDocument()
    expect(server.projectNames()).toEqual(['shop-api'])
  })
})

describe('signing in again', () => {
  it('returns to the page the visitor asked for after signing in', async () => {
    const server = fakeServer({ projects: [{ name: 'shop-api' }] })
    const user = renderAt(`/projects/${server.projectIds()[0]}`)
    await screen.findByRole('heading', { name: 'Sign in' })

    await user.type(screen.getByLabelText('Email'), 'kavtheng@example.com')
    await user.type(screen.getByLabelText('Password'), 'correct-horse-1')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('heading', { name: 'shop-api', level: 1 })).toBeInTheDocument()
  })

  it('sends the user to sign in when the session expires, then back to where they were', async () => {
    const server = fakeServer({ signedIn: true, projects: [{ name: 'shop-api' }] })
    const user = renderAt('/projects')
    await listHeading()

    server.expireSession()
    await user.click(screen.getByRole('link', { name: 'shop-api' }))

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    await user.type(screen.getByLabelText('Email'), 'kavtheng@example.com')
    await user.type(screen.getByLabelText('Password'), 'correct-horse-1')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('heading', { name: 'shop-api', level: 1 })).toBeInTheDocument()
  })
})
