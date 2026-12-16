import { useState, type ReactNode } from 'react'
import { Link, NavLink, Outlet } from 'react-router'
import { useAuth } from '../auth/auth-context'
import { initials } from '../auth/initials'
import { ProjectContext, type CurrentProject } from './current-project'
import { FormAlert } from './form'
import { Logo } from './Logo'
import { REPOSITORY_URL } from './PublicLayout'

const navItem = ({ isActive }: { isActive: boolean }) =>
  `flex items-center gap-3 rounded-full px-3 py-2.5 text-[15px] ${isActive ? 'bg-action text-action-ink' : 'text-ink hover:bg-sunken'}`

function Icon({ d }: { d: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" className="size-5 flex-none" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      {d}
    </svg>
  )
}

const icons = {
  projects: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="2" />
      <rect x="14" y="3" width="7" height="7" rx="2" />
      <rect x="3" y="14" width="7" height="7" rx="2" />
      <rect x="14" y="14" width="7" height="7" rx="2" />
    </>
  ),
  overview: <path d="M4 7h16M4 12h16M4 17h10" />,
  history: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 8v4l3 2" />
    </>
  ),
  sample: (
    <>
      <path d="M6 3h9l3 3v15H6z" />
      <path d="M9 11h6M9 15h6" />
    </>
  ),
  github: <path d="M9 19c-4 1-4-2-6-2m12 4v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.2 4.2 0 0 0-.1-3.2s-1.1-.3-3.5 1.3a12 12 0 0 0-6.2 0C6.5 2.8 5.4 3.1 5.4 3.1a4.2 4.2 0 0 0-.1 3.2A4.6 4.6 0 0 0 4 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21" />,
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <p className="truncate px-3 pb-1.5 text-[13px] font-medium text-muted">{title}</p>
      {children}
    </div>
  )
}

/**
 * Frame for every signed-in page (style guide v2 §7, tracker 12.5): the app sits in one rounded
 * frame with a sidebar (Projects, the open project's pages, Sample report, GitHub, the user and
 * Sign out). Below 1024 px the sidebar opens from a Menu button.
 */
export function AppLayout() {
  const { state, signOut } = useAuth()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [project, setProject] = useState<CurrentProject>(null)

  if (state.status !== 'signed-in') return null // RequireAuth wraps this layout
  const { user } = state
  const close = () => setMenuOpen(false)

  async function handleSignOut() {
    setBusy(true)
    setFailed(false)
    const ok = await signOut() // on success RequireAuth sends us to /sign-in
    if (!ok) {
      setBusy(false)
      setFailed(true)
    }
  }

  return (
    <ProjectContext value={setProject}>
      <div className="min-h-dvh bg-canvas lg:p-4">
        <div className="min-h-dvh bg-paper lg:grid lg:min-h-[calc(100dvh-2rem)] lg:grid-cols-[248px_1fr] lg:overflow-hidden lg:rounded-[20px] lg:border lg:border-rule">
          {/* Below 1024 px: a top bar with the logo and the menu button. */}
          <header className="flex h-14 items-center gap-3 border-b border-rule bg-paper px-4 lg:hidden">
            <Link to="/projects" aria-label="DepGuard, your projects" onClick={close}>
              <Logo />
            </Link>
            <button
              type="button"
              aria-expanded={menuOpen}
              aria-controls="sidebar"
              onClick={() => setMenuOpen((open) => !open)}
              className="ml-auto h-9 rounded-[10px] border border-rule bg-surface px-3.5 text-sm font-semibold"
            >
              {menuOpen ? 'Close menu' : 'Menu'}
            </button>
          </header>

          <aside
            id="sidebar"
            className={`${menuOpen ? 'fixed inset-x-0 top-14 bottom-0 z-30 flex' : 'hidden'} flex-col gap-6 overflow-y-auto border-r border-rule bg-paper px-4 py-5 lg:static lg:flex`}
          >
            <Link to="/projects" aria-label="DepGuard, your projects" className="hidden items-center gap-3 px-1.5 lg:flex">
              <Logo subtitle />
            </Link>

            <nav aria-label="Main" className="grid gap-6">
              <Group title="Workspace">
                <NavLink to="/projects" end className={navItem} onClick={close}>
                  <Icon d={icons.projects} />
                  Projects
                </NavLink>
              </Group>
              {project && (
                <Group title={project.name}>
                  <NavLink to={`/projects/${encodeURIComponent(project.id)}`} end className={navItem} onClick={close}>
                    <Icon d={icons.overview} />
                    Overview
                  </NavLink>
                  <NavLink to={`/projects/${encodeURIComponent(project.id)}/history`} className={navItem} onClick={close}>
                    <Icon d={icons.history} />
                    Scan history
                  </NavLink>
                </Group>
              )}
              <Group title="Explore">
                <NavLink to="/sample" className={navItem} onClick={close}>
                  <Icon d={icons.sample} />
                  Sample report
                </NavLink>
                <a href={REPOSITORY_URL} target="_blank" rel="noopener noreferrer" className={navItem({ isActive: false })}>
                  <Icon d={icons.github} />
                  GitHub
                </a>
              </Group>
            </nav>

            <div className="mt-auto grid gap-3 rounded-2xl border border-rule bg-surface p-3">
              <div className="flex items-center gap-3">
              <span
                aria-hidden="true"
                title={`${user.name} (${user.email})`}
                className="grid size-9 flex-none place-items-center rounded-full bg-sunken text-xs font-bold"
              >
                {initials(user.name)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="sr-only">Signed in as </span>
                <span className="block truncate text-sm font-semibold">{user.name}</span>
                <span className="block truncate text-xs text-muted">{user.email}</span>
              </span>
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                disabled={busy}
                className="h-9 rounded-[10px] border border-rule text-sm font-semibold hover:bg-sunken disabled:opacity-50"
              >
                Sign out
              </button>
            </div>
          </aside>

          <div className="min-w-0 lg:overflow-y-auto">
            {failed && (
              <div className="mx-auto max-w-2xl px-4 pt-6 sm:px-6">
                <FormAlert title="Couldn't sign out.">DepGuard can't be reached, so you are still signed in. Try again.</FormAlert>
              </div>
            )}
            <Outlet />
          </div>
        </div>
      </div>
    </ProjectContext>
  )
}
