import { describe, expect, it } from 'vitest'
import shared from '../../test-fixtures/upload-checks.json'
import { checkChosenFile, findJsonSyntaxError, LOCKFILE_V1_NEEDS_MANIFEST, type Slot } from './scan-files'

interface Case {
  name: string
  slot: Slot
  fileName: string
  text: string
  message: string | null
  lockfileVersion?: number
}

// Shared with the backend tests, so the browser's pre-check and the server always agree.
const cases = shared.cases as Case[]

/** A file that reports `bytes` as its size without allocating them. */
function fileOfSize(name: string, bytes: number, text = '{"lockfileVersion":3,"packages":{}}') {
  const file = new File([text], name)
  Object.defineProperty(file, 'size', { value: bytes })
  return file
}

describe('checkChosenFile (test-fixtures/upload-checks.json)', () => {
  it.each(cases.map((c) => [`${c.slot}: ${c.name}`, c] as const))('%s', async (_label, c) => {
    const result = await checkChosenFile(c.slot, new File([c.text], c.fileName))
    if (c.message === null) {
      expect(result).toEqual({ ok: true, lockfileVersion: c.lockfileVersion ?? null })
    } else {
      expect(result).toEqual({ ok: false, message: c.message })
    }
  })

  it('asks for package.json with a lockfile version 1 in the same words as the server', () => {
    expect(LOCKFILE_V1_NEEDS_MANIFEST).toBe(shared.lockfileV1WithoutManifest.message)
  })
})

describe('checkChosenFile (browser-only checks)', () => {
  it('names the size of a file over 5 MB', async () => {
    expect(await checkChosenFile('lockfile', fileOfSize('package-lock.json', 7.4 * 1024 * 1024))).toEqual({
      ok: false,
      message: 'This file is 7.4 MB. The limit is 5 MB.',
    })
  })

  it('accepts exactly 5 MB', async () => {
    expect(await checkChosenFile('lockfile', fileOfSize('package-lock.json', 5 * 1024 * 1024))).toEqual({
      ok: true,
      lockfileVersion: 3,
    })
  })

  it('rejects bytes that are not UTF-8 text', async () => {
    const binary = new Uint8Array([0x7b, 0x22, 0x61, 0x22, 0x3a, 0x22, 0xff, 0x22, 0x7d]) // {"a":"\xff"}
    expect(await checkChosenFile('lockfile', new File([binary], 'package-lock.json'))).toEqual({
      ok: false,
      message: "This file isn't a text file.",
    })
  })
})

describe('findJsonSyntaxError', () => {
  it('handles very deep nesting without running out of stack', () => {
    expect(findJsonSyntaxError('['.repeat(200_000))).toEqual({ line: 1, found: null })
  })
})
