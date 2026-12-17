/// <reference types="node" />
import { screen, within } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { fakeServer } from '../test/fake-server'
import { renderAt } from '../test/render-app'

const STORAGE_KEY = 'depguard-theme'
const theme = () => document.documentElement.dataset.theme

/** The theme switch lives in the Settings panel behind the gear at the top. */
async function openTheme(user: ReturnType<typeof renderAt>) {
  await user.click(await screen.findByRole('button', { name: 'Settings' }))
  return screen.getByRole('group', { name: 'Theme' })
}

afterEach(() => {
  localStorage.clear()
  delete document.documentElement.dataset.theme
})

describe('theme switch: System, Light, Dark (style guide v2 §4)', () => {
  it('follows the system until a choice is made, then keeps the choice on this device', async () => {
    fakeServer({ signedIn: true })
    const user = renderAt('/projects')
    const group = await openTheme(user)

    expect(within(group).getByRole('button', { name: 'System' })).toHaveAttribute('aria-pressed', 'true')
    expect(theme()).toBeUndefined()

    await user.click(within(group).getByRole('button', { name: 'Dark' }))
    expect(theme()).toBe('dark')
    expect(localStorage.getItem(STORAGE_KEY)).toBe('dark')
    expect(within(group).getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(group).getByRole('button', { name: 'System' })).toHaveAttribute('aria-pressed', 'false')

    await user.click(within(group).getByRole('button', { name: 'Light' }))
    expect(theme()).toBe('light')

    await user.click(within(group).getByRole('button', { name: 'System' }))
    expect(theme()).toBeUndefined()
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
  })

  it('shows the saved choice when the app opens', async () => {
    localStorage.setItem(STORAGE_KEY, 'light')
    fakeServer({ signedIn: true })
    const user = renderAt('/projects')
    const group = await openTheme(user)

    expect(within(group).getByRole('button', { name: 'Light' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('ignores a saved value it does not know', async () => {
    localStorage.setItem(STORAGE_KEY, 'purple')
    fakeServer({ signedIn: true })
    const user = renderAt('/projects')
    const group = await openTheme(user)

    expect(within(group).getByRole('button', { name: 'System' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('is also offered to visitors on the public pages', async () => {
    fakeServer({ signedIn: false })
    const user = renderAt('/sample')
    const group = await openTheme(user)

    await user.click(within(group).getByRole('button', { name: 'Dark' }))
    expect(theme()).toBe('dark')
  })
})

describe('settings panel behind the gear at the top', () => {
  it('opens from the gear, and closes on Escape with focus back on the gear', async () => {
    fakeServer({ signedIn: true })
    const user = renderAt('/projects')
    const gear = await screen.findByRole('button', { name: 'Settings' })

    expect(gear).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('group', { name: 'Theme' })).not.toBeInTheDocument()

    await user.click(gear)
    expect(gear).toHaveAttribute('aria-expanded', 'true')
    const group = screen.getByRole('group', { name: 'Theme' })

    // From inside the panel: closing it must not leave focus nowhere.
    await user.click(within(group).getByRole('button', { name: 'Light' }))
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('group', { name: 'Theme' })).not.toBeInTheDocument()
    expect(gear).toHaveFocus()
  })

  it('stays open while choosing, and closes on a click outside it or on the gear again', async () => {
    fakeServer({ signedIn: true, projects: [{ name: 'shop-api' }] })
    const user = renderAt('/projects')
    const group = await openTheme(user)

    await user.click(within(group).getByRole('button', { name: 'Dark' }))
    expect(screen.getByRole('group', { name: 'Theme' })).toBeInTheDocument()

    await user.click(screen.getByRole('heading', { name: 'Projects', level: 1 }))
    expect(screen.queryByRole('group', { name: 'Theme' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Settings' }))
    await user.click(screen.getByRole('button', { name: 'Settings' }))
    expect(screen.queryByRole('group', { name: 'Theme' })).not.toBeInTheDocument()
  })
})

describe('theme-init.js, run before the page is drawn', () => {
  const run = () => new Function(readFileSync(resolve(process.cwd(), 'public/theme-init.js'), 'utf8'))()

  it('applies a saved light or dark choice, and nothing else', () => {
    localStorage.setItem(STORAGE_KEY, 'dark')
    run()
    expect(theme()).toBe('dark')

    localStorage.setItem(STORAGE_KEY, 'light')
    run()
    expect(theme()).toBe('light')

    delete document.documentElement.dataset.theme
    localStorage.setItem(STORAGE_KEY, '"><script>')
    run()
    expect(theme()).toBeUndefined()
  })
})
