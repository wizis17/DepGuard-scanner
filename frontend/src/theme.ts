import { useCallback, useState } from 'react'

/**
 * Light, dark, or whatever the computer uses (style guide v2 §4). The choice is kept in this
 * browser only; "system" is stored as nothing. `public/theme-init.js` applies it before the page
 * is drawn; this module keeps the switch and the page in step afterwards.
 */
export type ThemeChoice = 'system' | 'light' | 'dark'

const STORAGE_KEY = 'depguard-theme'

export function savedTheme(): ThemeChoice {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    return saved === 'light' || saved === 'dark' ? saved : 'system'
  } catch {
    return 'system'
  }
}

function applyTheme(choice: ThemeChoice) {
  const root = document.documentElement
  if (choice === 'system') delete root.dataset.theme
  else root.dataset.theme = choice
  try {
    if (choice === 'system') localStorage.removeItem(STORAGE_KEY)
    else localStorage.setItem(STORAGE_KEY, choice)
  } catch {
    // Storage blocked: the choice still holds until the page is reloaded.
  }
}

export function useTheme(): [ThemeChoice, (choice: ThemeChoice) => void] {
  const [choice, setChoice] = useState(savedTheme)
  const choose = useCallback((next: ThemeChoice) => {
    applyTheme(next)
    setChoice(next)
  }, [])
  return [choice, choose]
}
