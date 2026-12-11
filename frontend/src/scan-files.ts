/**
 * The upload checks, run in the browser as soon as a file is chosen, so mistakes show before
 * anything is sent (tracker 6.3, wireframe 4). The server repeats them and is the authority:
 * backend/src/modules/scan-files/check-file.ts. test-fixtures/upload-checks.json is run by
 * both test suites, so the two give the same message for the same file.
 */

/** Per file, same as the API (guide §15). */
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024

export type Slot = 'lockfile' | 'manifest'

export type FileCheck = { ok: true; lockfileVersion: number | null } | { ok: false; message: string }

/**
 * Checked across both files when "Start scan" is pressed: a lockfile v1 doesn't say which packages
 * are direct, so package.json must come with it (tracker 7.3). Same text as the server.
 */
export const LOCKFILE_V1_NEEDS_MANIFEST =
  "Your package-lock.json is version 1, which doesn't say which packages you added yourself. Choose your package.json here too."

/** package.json is optional, so its problems say how to go on without it. */
const WITHOUT_MANIFEST = ' Fix it, or remove it to scan the lockfile alone.'
const MANIFEST_KEYS = ['dependencies', 'devDependencies', 'scripts', 'version', 'name']

const utf8 = new TextDecoder('utf-8', { fatal: true })

export async function checkChosenFile(slot: Slot, file: File): Promise<FileCheck> {
  if (!/\.json$/i.test(file.name)) return fail('Only .json files can be uploaded.')
  if (file.size > MAX_UPLOAD_BYTES) return fail(`This file is ${formatMegabytes(file.size)}. The limit is 5 MB.`)

  const content = (message: string) => fail(slot === 'manifest' ? message + WITHOUT_MANIFEST : message)
  let text: string
  try {
    text = utf8.decode(await file.arrayBuffer())
  } catch {
    return content("This file isn't a text file.")
  }
  if (text.trim() === '') return content('This file is empty.')

  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    const where = findJsonSyntaxError(text)
    return content(where ? `This file isn't valid JSON (${describeJsonError(where)}).` : "This file isn't valid JSON.")
  }
  if (typeof json !== 'object' || json === null || Array.isArray(json)) {
    return content('This file must contain a JSON object, like the files npm writes.')
  }
  const object = json as Record<string, unknown>

  if (slot === 'manifest') {
    return 'lockfileVersion' in object
      ? fail('This is a package-lock.json, not a package.json. Choose package.json here, or remove it.')
      : { ok: true, lockfileVersion: null }
  }

  if (typeof object.lockfileVersion !== 'number') {
    if (!('lockfileVersion' in object) && MANIFEST_KEYS.some((key) => key in object)) {
      return fail('This is a package.json, not a package-lock.json. Choose package-lock.json here.')
    }
    return fail("This isn't a package-lock.json (no lockfileVersion field).")
  }
  if (isObject(object.packages)) return { ok: true, lockfileVersion: object.lockfileVersion }
  // Lockfile v1 (npm 6): a "dependencies" tree, left out when the project has none (tracker 7.3).
  if (object.lockfileVersion === 1) {
    return object.dependencies === undefined || isObject(object.dependencies)
      ? { ok: true, lockfileVersion: 1 }
      : fail('This isn\'t a valid package-lock.json (no "dependencies" section).')
  }
  return fail('This isn\'t a valid package-lock.json (no "packages" section).')
}

const isObject = (value: unknown) => typeof value === 'object' && value !== null && !Array.isArray(value)

const fail = (message: string): FileCheck => ({ ok: false, message })

/** "7.4 MB" (binary megabytes, one decimal), for the size message. */
function formatMegabytes(bytes: number) {
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, '')} MB`
}

export interface JsonSyntaxError {
  line: number
  /** The character found where the grammar didn't allow it; null if the text ended too soon. */
  found: string | null
}

class StopAt {
  readonly position: number
  constructor(position: number) {
    this.position = position
  }
}

type State = 'value' | 'value-or-]' | 'key' | 'key-or-}' | 'colon' | ',-or-}' | ',-or-]' | 'end'

const isDigit = (c: string | undefined) => c !== undefined && c >= '0' && c <= '9'
const isHex = (c: string | undefined) => c !== undefined && /^[0-9a-fA-F]$/.test(c)

/**
 * Where JSON text first breaks the grammar (RFC 8259). Browsers' JSON.parse messages differ
 * and Safari's give no position, so this finds it. Iterative, so deep nesting can't overflow.
 * Same algorithm as backend/src/modules/scan-files/json-syntax.ts.
 */
export function findJsonSyntaxError(text: string): JsonSyntaxError | null {
  const n = text.length
  const containers: ('{' | '[')[] = []
  let i = 0
  let state: State = 'value'

  const skipSpace = () => {
    while (i < n && (text[i] === ' ' || text[i] === '\t' || text[i] === '\n' || text[i] === '\r')) i++
  }
  const afterValue = (): State => {
    const top = containers[containers.length - 1]
    return top === '{' ? ',-or-}' : top === '[' ? ',-or-]' : 'end'
  }
  const expect = (ok: boolean) => {
    if (!ok) throw new StopAt(i)
  }

  function scanString() {
    i++ // opening quote
    for (;;) {
      if (i >= n) throw new StopAt(i)
      const c = text[i]!
      if (c === '"') return void i++
      if (c < ' ') throw new StopAt(i) // raw control characters must be escaped
      if (c === '\\') {
        i++
        const e = text[i]
        if (e === 'u') {
          for (let k = 0; k < 4; k++) {
            i++
            expect(i < n && isHex(text[i]))
          }
        } else {
          expect(i < n && e !== undefined && '"\\/bfnrt'.includes(e))
        }
      }
      i++
    }
  }

  function scanNumber() {
    if (text[i] === '-') i++
    if (text[i] === '0') i++
    else {
      expect(i < n && isDigit(text[i]))
      while (isDigit(text[i])) i++
    }
    if (text[i] === '.') {
      i++
      expect(i < n && isDigit(text[i]))
      while (isDigit(text[i])) i++
    }
    if (text[i] === 'e' || text[i] === 'E') {
      i++
      if (text[i] === '+' || text[i] === '-') i++
      expect(i < n && isDigit(text[i]))
      while (isDigit(text[i])) i++
    }
  }

  function scanLiteral(word: string) {
    for (const c of word) {
      expect(i < n && text[i] === c)
      i++
    }
  }

  /** A value starts at c: opens a container, or reads a whole string, number or literal. */
  function scanValue(c: string): State {
    if (c === '{') {
      containers.push('{')
      i++
      return 'key-or-}'
    }
    if (c === '[') {
      containers.push('[')
      i++
      return 'value-or-]'
    }
    if (c === '"') scanString()
    else if (c === '-' || isDigit(c)) scanNumber()
    else if (c === 't') scanLiteral('true')
    else if (c === 'f') scanLiteral('false')
    else if (c === 'n') scanLiteral('null')
    else throw new StopAt(i)
    return afterValue()
  }

  try {
    for (;;) {
      skipSpace()
      if (state === 'end') {
        if (i < n) throw new StopAt(i)
        return null
      }
      if (i >= n) throw new StopAt(i)
      const c = text[i]!

      if ((state === 'value-or-]' && c === ']') || (state === 'key-or-}' && c === '}')) {
        i++
        containers.pop()
        state = afterValue()
      } else if (state === 'value' || state === 'value-or-]') {
        state = scanValue(c)
      } else if (state === 'key' || state === 'key-or-}') {
        expect(c === '"')
        scanString()
        state = 'colon'
      } else if (state === 'colon') {
        expect(c === ':')
        i++
        state = 'value'
      } else {
        // after a value inside an object (',-or-}') or an array (',-or-]')
        const close: '}' | ']' = state === ',-or-}' ? '}' : ']'
        if (c === ',') {
          i++
          state = close === '}' ? 'key' : 'value'
        } else {
          expect(c === close)
          i++
          containers.pop()
          state = afterValue()
        }
      }
    }
  } catch (stop) {
    if (!(stop instanceof StopAt)) throw stop
    return locate(text, stop.position)
  }
}

function locate(text: string, position: number): JsonSyntaxError {
  let line = 1
  for (let k = 0; k < position && k < text.length; k++) if (text[k] === '\n') line++
  const codePoint = position < text.length ? text.codePointAt(position) : undefined
  return { line, found: codePoint === undefined ? null : String.fromCodePoint(codePoint) }
}

/** `line 14: unexpected "}"`, for "This file isn't valid JSON (…)." */
export function describeJsonError({ line, found }: JsonSyntaxError): string {
  if (found === null) return `line ${line}: the file ends too soon`
  if (found === '\n' || found === '\r') return `line ${line}: unexpected line break`
  if (found === '\t') return `line ${line}: unexpected tab`
  if (found < ' ' || found === '\u007f') return `line ${line}: unexpected control character`
  return `line ${line}: unexpected ${found === '"' ? `'"'` : `"${found}"`}`
}
