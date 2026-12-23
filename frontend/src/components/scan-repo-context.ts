import { createContext, use } from 'react'

/** "Scan a repo" lives in the app frame, so the sidebar and any page can open it (tracker 13.6). */
export interface ScanRepoControls {
  /** Opens the dialog; `notice` is said once at its top (after coming back from GitHub). */
  open(notice?: string | null): void
  /** Goes up each time the dialog closes, so a page can reload what the dialog may have made. */
  closedCount: number
  /** Something else connected or disconnected GitHub; the sidebar reads its GitHub line again. */
  githubChanged(): void
}

export const ScanRepoContext = createContext<ScanRepoControls>({ open: () => {}, closedCount: 0, githubChanged: () => {} })

export const useScanRepo = () => use(ScanRepoContext)
