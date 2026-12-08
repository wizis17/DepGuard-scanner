import { describe, expect, it } from 'vitest'
import { initials } from './initials'

describe('initials', () => {
  it('takes the first letter of the first and last word', () => {
    expect(initials('Tang KavTheng')).toBe('TK')
    expect(initials('  ada   lovelace byron ')).toBe('AB')
  })

  it('uses one letter for a one-word name', () => {
    expect(initials('kavtheng')).toBe('K')
  })

  it('handles letters outside ASCII as whole characters', () => {
    expect(initials('Élodie Ōta')).toBe('ÉŌ')
  })
})
