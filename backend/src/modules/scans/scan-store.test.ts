import { describe, expect, it } from "vitest";
import { compareDependencies, type DependencyRow } from "./scan-store.js";

const row = (name: string, isDirect: boolean, path: string): DependencyRow => ({
  id: path,
  name,
  version: "1.0.0",
  isDirect,
  isDev: false,
  path,
});

describe("compareDependencies", () => {
  it("sorts by name in code-point order, the same on every machine and database", () => {
    // Old npm names may contain capitals (JSONStream). A locale sort would put them among the j's,
    // and glibc's en_US collation would also move "@types/ms" among the t's.
    const names = ["zod", "JSONStream", "@types/ms", "ansi"].map((name) => row(name, true, `node_modules/${name}`));

    expect(names.sort(compareDependencies).map((d) => d.name)).toEqual(["@types/ms", "JSONStream", "ansi", "zod"]);
  });

  it("puts the direct copy of a package before nested copies, then orders by path", () => {
    const rows = [
      row("ms", false, "node_modules/z/node_modules/ms"),
      row("ms", false, "node_modules/a/node_modules/ms"),
      row("ms", true, "node_modules/ms"),
    ];

    expect(rows.sort(compareDependencies).map((d) => d.path)).toEqual([
      "node_modules/ms",
      "node_modules/a/node_modules/ms",
      "node_modules/z/node_modules/ms",
    ]);
  });
});
