import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, NavLink, Outlet } from 'react-router'
import { getProviders } from '../api/auth'
import { connectUrl, getConnection } from '../api/github'
import { useAuth } from '../auth/auth-context'
import { initials } from '../auth/initials'
import { ProjectContext, type CurrentProject } from './current-project'
import { FormAlert } from './form'
import { GitHubMark } from './GitHubMark'
import { Logo } from './Logo'
import { ScanRepoContext } from './scan-repo-context'
import { ScanRepoDialog } from './ScanRepoDialog'
import { SettingsMenu } from './SettingsMenu'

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
}

/** The GitHub line under the user (tracker 13.6): absent until known, and when connecting isn't set up. */
type GitHubLine = null | { setUp: false } | { setUp: true; login: string | null }

async function readGitHubLine(): Promise<GitHubLine> {
  if (!(await getProviders()).githubConnect) return { setUp: false }
  const result = await getConnection()
  if (!result.ok) return { setUp: false }
  return { setUp: true, login: result.value.connected ? result.value.login : null }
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
 * frame with a sidebar (Projects, "Scan a repo", the open project's pages, the user, their GitHub
 * connection and Sign out; the sample and the repository stay on the public pages). Below 1024 px
 * the sidebar opens from a Menu button. "Scan a repo" (tracker 13.5, 13.6) is hosted here so the
 * sidebar and any page can open it.
 */
export function AppLayout() {
  const { state, signOut, sessionEnded } = useAuth()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [project, setProject] = useState<CurrentProject>(null)
  const [scanRepo, setScanRepo] = useState<{ notice: string | null } | null>(null)
  const [closedCount, setClosedCount] = useState(0)
  const [github, setGithub] = useState<GitHubLine>(null)
  const [githubVersion, setGithubVersion] = useState(0)
  const opener = useRef<HTMLElement | null>(null)
  const signedIn = state.status === 'signed-in'

  // Read again after the dialog closes, or a page says GitHub changed (connected or disconnected).
  useEffect(() => {
    if (!signedIn) return
    let current = true
    void readGitHubLine().then((line) => {
      if (current) setGithub(line)
    })
    return () => {
      current = false
    }
  }, [signedIn, closedCount, githubVersion])

  const openScanRepo = useCallback((notice: string | null = null) => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setMenuOpen(false)
    setScanRepo({ notice })
  }, [])

  const closeScanRepo = useCallback(() => {
    setScanRepo(null)
    setClosedCount((count) => count + 1)
    opener.current?.focus()
  }, [])

  const githubChanged = useCallback(() => setGithubVersion((version) => version + 1), [])
  const scanRepoControls = useMemo(() => ({ open: openScanRepo, closedCount, githubChanged }), [openScanRepo, closedCount, githubChanged])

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
      <ScanRepoContext value={scanRepoControls}>
        <div className="min-h-dvh bg-canvas lg:p-4">
          <div className="min-h-dvh bg-paper lg:grid lg:min-h-[calc(100dvh-2rem)] lg:grid-cols-[248px_1fr] lg:overflow-hidden lg:rounded-[20px] lg:border lg:border-rule">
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
                  <button type="button" className={`${navItem({ isActive: false })} w-full text-left`} onClick={() => openScanRepo()}>
                    <GitHubMark className="size-5 flex-none" />
                    Scan a repo
                  </button>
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
              </nav>

              <div className="mt-auto grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 rounded-2xl border border-rule bg-surface p-3">
                {/* Long names and emails are cut with "…"; hovering shows them in full. */}
                <div className="flex min-w-0 items-center gap-3" title={`${user.name} (${user.email})`}>
                  <span aria-hidden="true" className="grid size-9 flex-none place-items-center rounded-full bg-sunken text-xs font-bold">
                    {initials(user.name)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="sr-only">Signed in as </span>
                    <span className="block truncate text-sm font-semibold">{user.name}</span>
                    <span className="block truncate text-xs text-muted">{user.email}</span>
                  </span>
                </div>
                {github?.setUp && (
                  <div className="flex min-w-0 items-center gap-2 border-t border-rule pt-2.5 text-[13px]">
                    <GitHubMark className="size-4 flex-none" />
                    {github.login ? (
                      <span className="min-w-0 truncate" title={`GitHub connected as @${github.login}`}>
                        <span className="sr-only">GitHub connected as </span>@{github.login}
                      </span>
                    ) : (
                      <a href={connectUrl()} className="font-semibold text-brand underline-offset-2 hover:underline">
                        Connect GitHub
                      </a>
                    )}
                  </div>
                )}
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
              {/* The top bar: Settings on every screen; below 1024 px also the logo and the menu button. */}
              <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-rule bg-paper px-4 lg:border-b-0 lg:px-8">
                <Link to="/projects" aria-label="DepGuard, your projects" onClick={close} className="lg:hidden">
                  <Logo />
                </Link>
                <div className="ml-auto flex items-center gap-2">
                  <SettingsMenu />
                  <button
                    type="button"
                    aria-expanded={menuOpen}
                    aria-controls="sidebar"
                    onClick={() => setMenuOpen((open) => !open)}
                    className="h-9 rounded-[10px] border border-rule bg-surface px-3.5 text-sm font-semibold lg:hidden"
                  >
                    {menuOpen ? 'Close menu' : 'Menu'}
                  </button>
                </div>
              </header>
              {failed && (
                <div className="mx-auto max-w-2xl px-4 pt-6 sm:px-6">
                  <FormAlert title="Couldn't sign out.">DepGuard can't be reached, so you are still signed in. Try again.</FormAlert>
                </div>
              )}
              <Outlet />
            </div>
          </div>
        </div>
        {scanRepo && <ScanRepoDialog notice={scanRepo.notice} onClose={closeScanRepo} onSignedOut={sessionEnded} />}
      </ScanRepoContext>
    </ProjectContext>
  )
}
