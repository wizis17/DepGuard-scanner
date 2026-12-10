/**
 * Finds where JSON text first breaks the grammar (RFC 8259), for messages such as
 * `line 14: unexpected "}"`. JSON.parse can't be used for this: its messages differ between
 * engines and often give no position. Only called after JSON.parse has failed.
 *
 * Iterative (an explicit stack, no recursion), so deeply nested input can't overflow.
 * Keep in step with frontend/src/scan-files.ts; test-fixtures/upload-checks.json tests both.
 */

export interface JsonSyntaxError {
  line: number;
  /** The character found where the grammar didn't allow it; null if the text ended too soon. */
  found: string | null;
}

class StopAt {
  constructor(readonly position: number) {}
}

type State = "value" | "value-or-]" | "key" | "key-or-}" | "colon" | ",-or-}" | ",-or-]" | "end";

const isDigit = (c: string | undefined) => c !== undefined && c >= "0" && c <= "9";
const isHex = (c: string | undefined) => c !== undefined && /^[0-9a-fA-F]$/.test(c);

export function findJsonSyntaxError(text: string): JsonSyntaxError | null {
  const n = text.length;
  const containers: ("{" | "[")[] = [];
  let i = 0;
  let state: State = "value";

  const skipSpace = () => {
    while (i < n && (text[i] === " " || text[i] === "\t" || text[i] === "\n" || text[i] === "\r")) i++;
  };
  const afterValue = (): State => {
    const top = containers[containers.length - 1];
    return top === "{" ? ",-or-}" : top === "[" ? ",-or-]" : "end";
  };
  const expect = (ok: boolean) => {
    if (!ok) throw new StopAt(i);
  };

  function scanString() {
    i++; // opening quote
    for (;;) {
      if (i >= n) throw new StopAt(i);
      const c = text[i]!;
      if (c === '"') return void i++;
      if (c < " ") throw new StopAt(i); // raw control characters must be escaped
      if (c === "\\") {
        i++;
        const e = text[i];
        if (e === "u") {
          for (let k = 0; k < 4; k++) {
            i++;
            expect(i < n && isHex(text[i]));
          }
        } else {
          expect(i < n && e !== undefined && '"\\/bfnrt'.includes(e));
        }
      }
      i++;
    }
  }

  function scanNumber() {
    if (text[i] === "-") i++;
    if (text[i] === "0") i++;
    else {
      expect(i < n && isDigit(text[i]));
      while (isDigit(text[i])) i++;
    }
    if (text[i] === ".") {
      i++;
      expect(i < n && isDigit(text[i]));
      while (isDigit(text[i])) i++;
    }
    if (text[i] === "e" || text[i] === "E") {
      i++;
      if (text[i] === "+" || text[i] === "-") i++;
      expect(i < n && isDigit(text[i]));
      while (isDigit(text[i])) i++;
    }
  }

  function scanLiteral(word: string) {
    for (const c of word) {
      expect(i < n && text[i] === c);
      i++;
    }
  }

  /** A value starts at c: opens a container, or reads a whole string, number or literal. */
  function scanValue(c: string): State {
    if (c === "{") {
      containers.push("{");
      i++;
      return "key-or-}";
    }
    if (c === "[") {
      containers.push("[");
      i++;
      return "value-or-]";
    }
    if (c === '"') scanString();
    else if (c === "-" || isDigit(c)) scanNumber();
    else if (c === "t") scanLiteral("true");
    else if (c === "f") scanLiteral("false");
    else if (c === "n") scanLiteral("null");
    else throw new StopAt(i);
    return afterValue();
  }

  try {
    for (;;) {
      skipSpace();
      if (state === "end") {
        if (i < n) throw new StopAt(i);
        return null;
      }
      if (i >= n) throw new StopAt(i);
      const c = text[i]!;

      if ((state === "value-or-]" && c === "]") || (state === "key-or-}" && c === "}")) {
        i++;
        containers.pop();
        state = afterValue();
      } else if (state === "value" || state === "value-or-]") {
        state = scanValue(c);
      } else if (state === "key" || state === "key-or-}") {
        expect(c === '"');
        scanString();
        state = "colon";
      } else if (state === "colon") {
        expect(c === ":");
        i++;
        state = "value";
      } else {
        // after a value inside an object (",-or-}") or an array (",-or-]")
        const close: "}" | "]" = state === ",-or-}" ? "}" : "]";
        if (c === ",") {
          i++;
          state = close === "}" ? "key" : "value";
        } else {
          expect(c === close);
          i++;
          containers.pop();
          state = afterValue();
        }
      }
    }
  } catch (stop) {
    if (!(stop instanceof StopAt)) throw stop;
    return locate(text, stop.position);
  }
}

function locate(text: string, position: number): JsonSyntaxError {
  let line = 1;
  for (let k = 0; k < position && k < text.length; k++) if (text[k] === "\n") line++;
  const codePoint = position < text.length ? text.codePointAt(position) : undefined;
  return { line, found: codePoint === undefined ? null : String.fromCodePoint(codePoint) };
}

/** `line 14: unexpected "}"`, for "This file isn't valid JSON (…)." */
export function describeJsonError({ line, found }: JsonSyntaxError): string {
  if (found === null) return `line ${line}: the file ends too soon`;
  if (found === "\n" || found === "\r") return `line ${line}: unexpected line break`;
  if (found === "\t") return `line ${line}: unexpected tab`;
  if (found < " " || found === "\u007f") return `line ${line}: unexpected control character`;
  return `line ${line}: unexpected ${found === '"' ? `'"'` : `"${found}"`}`;
}
