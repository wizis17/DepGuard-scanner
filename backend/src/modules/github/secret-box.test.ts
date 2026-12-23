import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createSecretBox, readTokenKey } from "./secret-box.js";

describe("secret box for stored GitHub tokens (tracker 13.4, D49)", () => {
  const box = createSecretBox(randomBytes(32));

  it("round-trips a token", () => {
    expect(box.open(box.seal("gho_abc"))).toBe("gho_abc");
  });

  it("never contains the plain text", () => {
    expect(box.seal("gho_abc")).not.toContain("gho_abc");
  });

  it("seals the same text differently each time (fresh IV)", () => {
    expect(box.seal("gho_abc")).not.toBe(box.seal("gho_abc"));
  });

  it("refuses a tampered value", () => {
    const sealed = box.seal("gho_abc");
    const parts = sealed.split(".");
    const last = parts[3]!;
    parts[3] = (last[0] === "A" ? "B" : "A") + last.slice(1);
    expect(() => box.open(parts.join("."))).toThrow();
  });

  it("refuses a value sealed with another key", () => {
    const other = createSecretBox(randomBytes(32));
    expect(() => box.open(other.seal("gho_abc"))).toThrow();
  });

  it.each(["", "gho_abc", "v2.a.b.c", "v1.a.b"])("refuses the malformed value %j", (value) => {
    expect(() => box.open(value)).toThrow();
  });

  it("needs a 32-byte key", () => {
    expect(() => createSecretBox(randomBytes(16))).toThrow(RangeError);
  });
});

describe("readTokenKey", () => {
  it("reads a 32-byte base64 key", () => {
    expect(readTokenKey(randomBytes(32).toString("base64"))?.length).toBe(32);
  });

  it.each(["abc", randomBytes(31).toString("base64"), randomBytes(33).toString("base64"), "not base64 at all!!"])(
    "refuses %j",
    (value) => {
      expect(readTokenKey(value)).toBeNull();
    },
  );
});
