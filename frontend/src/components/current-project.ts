import { createContext, use, useLayoutEffect } from 'react'

/** The project the page is showing, so the sidebar can offer its own links (style guide v2 §7). */
export type CurrentProject = { id: string; name: string } | null

export const ProjectContext = createContext<(project: CurrentProject) => void>(() => {})

/** Pages inside a project call this; the sidebar then shows "Overview" and "Scan history" for it. */
export function useCurrentProject(project: CurrentProject) {
  const setProject = use(ProjectContext)
  const id = project?.id
  const name = project?.name
  // Before paint, so the sidebar never shows the page without its project section.
  useLayoutEffect(() => {
    setProject(id && name ? { id, name } : null)
    return () => setProject(null)
  }, [setProject, id, name])
}
