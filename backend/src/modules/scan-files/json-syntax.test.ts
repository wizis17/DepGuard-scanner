import { describe, expect, it } from "vitest";
import { describeJsonError, findJsonSyntaxError } from "./json-syntax.js";

describe("findJsonSyntaxError", () => {
  it.each([
    ["an object", '{"a": [1, -2.5e3, true, false, null, "x\\n\\u00e9"], "b": {}}'],
    ["a bare string", '"text"'],
    ["a number", "0"],
    ["surrounding whitespace", " \t\r\n{} \n"],
    ["nested empty containers", "[[], {}, [{}]]"],
  ])("returns null for valid JSON: %s", (_label, text) => {
    expect(() => JSON.parse(text)).not.toThrow();
    expect(findJsonSyntaxError(text)).toBeNull();
  });

  it.each([
    ['{"a": 1,}', 1, "}"],
    ["[1, 2,]", 1, "]"],
    ['{\n  "a": 1\n  "b": 2\n}', 3, '"'],
    ['{"a" 1}', 1, "1"],
    ["{a: 1}", 1, "a"],
    ["[01]", 1, "1"],
    ["[1.]", 1, "]"],
    ["[1e]", 1, "]"],
    ["[-]", 1, "]"],
    ["[+1]", 1, "+"],
    ['["\\x"]', 1, "x"],
    ['["\\u12g4"]', 1, "g"],
    ["[nul]", 1, "]"],
    ["{}\n\n{}", 3, "{"],
    ["\n\n  }", 3, "}"],
    ['["tab\there"]', 1, "\t"],
  ])("finds the first error in %j at line %i", (text, line, found) => {
    expect(() => JSON.parse(text)).toThrow();
    expect(findJsonSyntaxError(text)).toEqual({ line, found });
  });

  it.each([
    ["", 1],
    ["{", 1],
    ['{\n"a": [1,\n', 3],
    ['["unterminated', 1],
    ['["\\u12', 1],
    ["[tr", 1],
  ])("reports %j as ending too soon at line %i", (text, line) => {
    expect(findJsonSyntaxError(text)).toEqual({ line, found: null });
  });

  it("handles very deep nesting without running out of stack", () => {
    const deep = "[".repeat(200_000);
    expect(findJsonSyntaxError(deep)).toEqual({ line: 1, found: null });
    expect(findJsonSyntaxError(`${"[".repeat(200_000)}${"]".repeat(200_000)}`)).toBeNull();
  });

  it("reports a whole character, not half of an emoji", () => {
    expect(findJsonSyntaxError("[1 😀]")).toEqual({ line: 1, found: "😀" });
  });
});

describe("describeJsonError", () => {
  it.each([
    [{ line: 14, found: "}" }, 'line 14: unexpected "}"'],
    [{ line: 3, found: '"' }, "line 3: unexpected '\"'"],
    [{ line: 2, found: "\n" }, "line 2: unexpected line break"],
    [{ line: 2, found: "\r" }, "line 2: unexpected line break"],
    [{ line: 1, found: "\t" }, "line 1: unexpected tab"],
    [{ line: 1, found: "\u0001" }, "line 1: unexpected control character"],
    [{ line: 9, found: null }, "line 9: the file ends too soon"],
  ])("describes %j as %j", (error, text) => {
    expect(describeJsonError(error)).toBe(text);
  });
});
