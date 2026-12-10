import { describe, expect, it } from 'vitest'
import { formatFileSize } from './format'

describe('formatFileSize', () => {
  it.each([
    [0, '0 bytes'],
    [1023, '1023 bytes'],
    [3 * 1024, '3 KB'],
    [212 * 1024 + 300, '212 KB'],
    [5 * 1024 * 1024, '5 MB'],
    [7.4 * 1024 * 1024, '7.4 MB'],
  ])('%d bytes is "%s"', (bytes, text) => {
    expect(formatFileSize(bytes)).toBe(text)
  })
})
