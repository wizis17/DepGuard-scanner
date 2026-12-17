/// <reference types="node" />
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/** Tracker 12.5, style guide v2 §4 and §10: every text colour passes WCAG AA in both themes. */
// Read from disk: the test setup turns CSS imports off. Tests run from frontend/.
const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8')

/** The custom properties set in the first block whose selector matches. */
function tokens(selector: RegExp): Record<string, string> {
  const match = selector.exec(css)
  if (!match) throw new Error(`no block ${selector}`)
  const body = css.slice(match.index + match[0].length, css.indexOf('}', match.index))
  return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})/g)].map((m) => [m[1]!, m[2]!.toLowerCase()]))
}

const light = tokens(/:root \{/)
const dark = tokens(/:root\[data-theme='dark'\] \{/)
const darkBySystem = tokens(/:root:not\(\[data-theme='light'\]\) \{/)

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi! + 0.05) / (lo! + 0.05)
}

/** Text colour → the backgrounds it is used on (style guide §4, §8). */
const PAIRS: [string, string][] = [
  ['ink', 'paper'],
  ['ink', 'surface'],
  ['ink', 'sunken'],
  ['muted', 'paper'],
  ['muted', 'surface'],
  ['muted', 'sunken'],
  ['brand', 'surface'],
  ['brand', 'paper'],
  ['brand', 'brand-soft'],
  ['action-ink', 'action'],
  ['ok', 'surface'],
  ['ok', 'ok-soft'],
  ['danger', 'surface'],
  ['danger', 'danger-soft'],
  ...['critical', 'high', 'medium', 'low', 'unknown'].flatMap((s): [string, string][] => [
    [`sev-${s}`, 'surface'],
    [`sev-${s}`, `sev-${s}-soft`],
  ]),
]

describe('colour contrast of the design tokens (tracker 12.5)', () => {
  for (const [name, theme] of [
    ['light', light],
    ['dark', dark],
  ] as const) {
    it(`passes WCAG AA (4.5 : 1) for every text colour on its backgrounds, ${name}`, () => {
      const failing = PAIRS.filter(([fg, bg]) => {
        expect(theme[fg], `${name} --${fg}`).toBeDefined()
        expect(theme[bg], `${name} --${bg}`).toBeDefined()
        return contrast(theme[fg]!, theme[bg]!) < 4.5
      }).map(([fg, bg]) => `${fg} on ${bg}: ${contrast(theme[fg]!, theme[bg]!).toFixed(2)}`)
      expect(failing).toEqual([])
    })
  }

  it('gives the system dark mode the same colours as the chosen dark mode', () => {
    expect(darkBySystem).toEqual(dark)
  })
})
