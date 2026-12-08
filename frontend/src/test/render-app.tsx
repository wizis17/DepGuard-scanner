import { render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import App from '../App'
import { AuthProvider } from '../auth/AuthContext'

/** Renders the whole app at `path`, as main.tsx does but with an in-memory router. */
export function renderAt(path: string, options: Parameters<typeof userEvent.setup>[0] = {}) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  )
  return userEvent.setup(options)
}
