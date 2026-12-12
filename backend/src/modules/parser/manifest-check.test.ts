import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { compareWithManifest } from "./manifest-check.js";

const fixture = (name: string, file: string) =>
  JSON.parse(readFileSync(new URL(`../../../../test-fixtures/${name}/${file}`, import.meta.url), "utf8")) as Record<string, unknown>;

/** A lockfile v3 whose root entry records `root` and whose node_modules holds `installed`. */
function lock(root: Record<string, unknown>, installed: Record<string, string>, name = "app") {
  const packages: Record<string, unknown> = { "": { name, ...root } };
  for (const [pkg, version] of Object.entries(installed)) packages[`node_modules/${pkg}`] = { version };
  return { name, lockfileVersion: 3, packages };
}

describe("compareWithManifest (tracker 8.2)", () => {
  it("finds nothing when package.json and the lockfile match (real npm output)", () => {
    expect(compareWithManifest(fixture("npm-basic", "package-lock.json"), fixture("npm-basic", "package.json"))).toEqual([]);
  });

  it("lists every difference npm ci complains about, one per package (real npm output)", () => {
    // package.json was edited after `npm install`: express added, lodash raised, debug removed,
    // ms moved to devDependencies. `npm ci` refuses this pair (see test-fixtures/README.md).
    const warnings = compareWithManifest(fixture("npm-out-of-sync", "package-lock.json"), fixture("npm-out-of-sync", "package.json"));

    expect(warnings).toEqual([
      { package: "debug", message: '"debug" is in the lockfile but no longer in package.json.' },
      { package: "express", message: "\"express\" is in package.json but not in the lockfile, so it wasn't scanned." },
      { package: "lodash", message: '"lodash": package.json asks for ^4.17.21, but the lockfile has 4.17.20.' },
      { package: "ms", message: '"ms" is in devDependencies in package.json, but in dependencies in the lockfile.' },
    ]);
  });

  it("accepts a changed range that the installed version still satisfies, as npm does", () => {
    const warnings = compareWithManifest(
      lock({ dependencies: { lodash: "^4.17.0" } }, { lodash: "4.17.21" }),
      { name: "app", dependencies: { lodash: "^4.17.20" } },
    );
    expect(warnings).toEqual([]);
  });

  it("checks the range inside an npm alias against the real package's version", () => {
    const lockfile = lock({ dependencies: { "old-lodash": "npm:lodash@^4.17.0" } }, {});
    lockfile.packages["node_modules/old-lodash"] = { name: "lodash", version: "4.17.15" };

    expect(compareWithManifest(lockfile, { name: "app", dependencies: { "old-lodash": "npm:lodash@^4.17.10" } })).toEqual([]);
    expect(compareWithManifest(lockfile, { name: "app", dependencies: { "old-lodash": "npm:lodash@^4.17.20" } })).toEqual([
      { package: "old-lodash", message: '"old-lodash": package.json asks for npm:lodash@^4.17.20, but the lockfile has 4.17.15.' },
    ]);
  });

  it("compares sources that aren't version ranges (git, tags) as written", () => {
    const lockfile = lock(
      { dependencies: { fork: "github:me/fork#v1", next: "latest" } },
      { fork: "1.0.0", next: "15.0.0" },
    );

    expect(compareWithManifest(lockfile, { name: "app", dependencies: { fork: "github:me/fork#v1", next: "latest" } })).toEqual([]);
    expect(compareWithManifest(lockfile, { name: "app", dependencies: { fork: "github:me/fork#v2", next: "latest" } })).toEqual([
      { package: "fork", message: '"fork": package.json asks for github:me/fork#v2, but the lockfile was made for github:me/fork#v1.' },
    ]);
  });

  it("warns first when the two files name different projects", () => {
    const warnings = compareWithManifest(lock({ dependencies: { a: "1.0.0" } }, { a: "1.0.0" }, "shop-api"), {
      name: "shop-web",
      dependencies: { a: "1.0.0", b: "1.0.0" },
    });

    expect(warnings[0]).toEqual({
      package: null,
      message: 'package.json is for "shop-web", but the lockfile is for "shop-api". Check that both files come from the same project.',
    });
    expect(warnings).toHaveLength(2);
  });

  it("checks a lockfile v1 for missing packages and versions, the two things it can show", () => {
    const lockfile = { name: "app", lockfileVersion: 1, dependencies: { lodash: { version: "4.17.20" }, ms: { version: "2.0.0" } } };

    expect(compareWithManifest(lockfile, { name: "app", dependencies: { lodash: "^4.17.21", express: "^5.0.0" } })).toEqual([
      { package: "express", message: "\"express\" is in package.json but not in the lockfile, so it wasn't scanned." },
      { package: "lodash", message: '"lodash": package.json asks for ^4.17.21, but the lockfile has 4.17.20.' },
    ]);
    // ms is only in the lockfile: in v1 that is normal (a transitive package), so no warning.
  });

  it("ignores fields that aren't objects of strings instead of crashing", () => {
    const lockfile = lock({ dependencies: { a: "1.0.0" } }, { a: "1.0.0" });
    expect(() => compareWithManifest(lockfile, { name: 42, dependencies: "a", devDependencies: { b: 7 } })).not.toThrow();
    expect(compareWithManifest({ lockfileVersion: 3 }, { dependencies: { a: "1" } })).toEqual([]); // not a usable lockfile
  });
});
