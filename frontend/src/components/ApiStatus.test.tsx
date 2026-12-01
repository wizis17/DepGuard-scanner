import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ApiStatus } from './ApiStatus'

function stubFetch(answers: Record<string, number | 'network-error'>) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const answer = answers[String(input)]
    if (answer === undefined || answer === 'network-error') throw new TypeError('Failed to fetch')
    return new Response('{}', { status: answer })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

describe('<ApiStatus />', () => {
  it('shows a checking message, then that the API and database are connected', async () => {
    stubFetch({ '/api/health': 200, '/api/health/db': 200 })

    render(<ApiStatus />)

    expect(screen.getByText('Checking the API…')).toBeInTheDocument()
    expect(await screen.findByText('API connected')).toBeInTheDocument()
    expect(screen.getByText('Database connected')).toBeInTheDocument()
  })

  it('tells the developer how to start the backend when the API is down', async () => {
    stubFetch({ '/api/health': 'network-error' })

    render(<ApiStatus />)

    expect(await screen.findByText("Can't reach the API")).toBeInTheDocument()
    expect(screen.getByText('cd backend && npm run dev')).toBeInTheDocument()
    expect(screen.queryByText('Database connected')).not.toBeInTheDocument()
  })

  it('tells the developer how to start the database when only the database is down', async () => {
    stubFetch({ '/api/health': 200, '/api/health/db': 503 })

    render(<ApiStatus />)

    expect(await screen.findByText('Database unreachable')).toBeInTheDocument()
    expect(screen.getByText('npm run db:up')).toBeInTheDocument()
  })

  it('checks again when "Check again" is pressed', async () => {
    const fetchMock = stubFetch({ '/api/health': 'network-error' })
    render(<ApiStatus />)
    await screen.findByText("Can't reach the API")

    stubFetch({ '/api/health': 200, '/api/health/db': 200 })
    await userEvent.click(screen.getByRole('button', { name: 'Check again' }))

    expect(await screen.findByText('API connected')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
