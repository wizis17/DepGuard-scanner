import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LockfileParseError, parseLockfile, readLockfile } from "./lockfile.js";

const fixtureFile = (name: string, file: string) =>
  readFileSync(new URL(`../../../../test-fixtures/${name}/${file}`, import.meta.url), "utf8");
const fixture = (name: string) => fixtureFile(name, "package-lock.json");

/** Builds lockfile v3 text from a hand-written "packages" map. */
const lock = (packages: Record<string, unknown>, lockfileVersion: unknown = 3) =>
  JSON.stringify({ name: "app", version: "1.0.0", lockfileVersion, requires: true, packages });

describe("parseLockfile — package names", () => {
  it("reports the real package name for an npm alias, so advisories for it are not missed", () => {
    const { dependencies: deps } = parseLockfile(
      lock({
        "": { dependencies: { "my-lodash": "npm:lodash@4.17.20" } },
        "node_modules/my-lodash": { name: "lodash", version: "4.17.20" },
      }),
    );

    expect(deps).toEqual([
      { name: "lodash", version: "4.17.20", isDirect: true, isDev: false, path: "node_modules/my-lodash", requiredBy: [""] },
    ]);
  });
});

describe("parseLockfile — entries that are not installed third-party packages", () => {
  it("skips workspace links and workspace source folders", () => {
    const { dependencies: deps, skipped } = parseLockfile(
      lock({
        "": { name: "monorepo", workspaces: ["packages/*"] },
        "node_modules/ws-a": { resolved: "packages/ws-a", link: true },
        "node_modules/lodash": { version: "4.17.21" },
        "packages/ws-a": { name: "ws-a", version: "0.1.0", dependencies: { lodash: "4.17.21" } },
      }),
    );

    expect(deps.map((d) => d.path)).toEqual(["node_modules/lodash"]);
    expect(skipped).toEqual([]); // a link is our own code, not an unchecked package
  });

  it("reports an installed package without a version as skipped instead of dropping it silently", () => {
    const { dependencies, skipped } = parseLockfile(
      lock({
        "": { dependencies: { broken: "*", ok: "1.0.0" } },
        "node_modules/broken": { resolved: "https://registry.npmjs.org/broken/-/broken.tgz" },
        "node_modules/ok": { version: "1.0.0" },
      }),
    );

    expect(dependencies.map((d) => d.name)).toEqual(["ok"]);
    expect(skipped).toEqual([{ path: "node_modules/broken", reason: "missing version" }]);
  });
});

describe("parseLockfile — direct vs transitive", () => {
  it("marks a nested copy of a direct dependency's name as transitive", () => {
    const { dependencies: deps } = parseLockfile(
      lock({
        "": { name: "app", version: "1.0.0", dependencies: { lodash: "^4.17.21", a: "1.0.0" } },
        "node_modules/a": { version: "1.0.0", dependencies: { lodash: "3.10.1" } },
        "node_modules/a/node_modules/lodash": { version: "3.10.1" },
        "node_modules/lodash": { version: "4.17.21" },
      }),
    );

    expect(deps).toEqual([
      { name: "a", version: "1.0.0", isDirect: true, isDev: false, path: "node_modules/a", requiredBy: [""] },
      { name: "lodash", version: "3.10.1", isDirect: false, isDev: false, path: "node_modules/a/node_modules/lodash", requiredBy: ["node_modules/a"] },
      { name: "lodash", version: "4.17.21", isDirect: true, isDev: false, path: "node_modules/lodash", requiredBy: [""] },
    ]);
  });

  it("treats root optionalDependencies and peerDependencies as direct", () => {
    const { dependencies: deps } = parseLockfile(
      lock({
        "": { optionalDependencies: { fsevents: "2.3.3" }, peerDependencies: { react: "18.3.1" } },
        "node_modules/fsevents": { version: "2.3.3", optional: true },
        "node_modules/react": { version: "18.3.1", peer: true },
      }),
    );

    expect(deps.map((d) => [d.name, d.isDirect])).toEqual([
      ["fsevents", true],
      ["react", true],
    ]);
  });
});

describe("parseLockfile — invalid input", () => {
  it.each([
    ["text that is not JSON", "{ not json", "This file isn't valid JSON."],
    ["a JSON array", "[]", "This file must contain a JSON object, like the files npm writes."],
    ["JSON null", "null", "This file must contain a JSON object, like the files npm writes."],
    ["a package.json (no lockfileVersion)", JSON.stringify({ name: "app", dependencies: {} }), "This is a package.json, not a package-lock.json."],
    ["another JSON file", JSON.stringify({ compilerOptions: {} }), "This isn't a package-lock.json (no lockfileVersion field)."],
    ["a lockfile whose packages is not an object", lock(["node_modules/x"] as unknown as Record<string, unknown>), 'no "packages" section'],
    ["lockfile v1 without its package.json", JSON.stringify({ lockfileVersion: 1, dependencies: { a: { version: "1.0.0" } } }), "Lockfile version 1 needs package.json"],
    ["lockfile v1 whose dependencies is not an object", JSON.stringify({ lockfileVersion: 1, dependencies: ["a"] }), 'no "dependencies" section'],
  ])("rejects %s with a LockfileParseError", (_label, text, message) => {
    expect(() => parseLockfile(text)).toThrow(LockfileParseError);
    expect(() => parseLockfile(text)).toThrow(message);
  });

  it("skips an entry that is not an object instead of crashing", () => {
    const { dependencies, skipped } = parseLockfile(
      lock({
        "node_modules/bad": null,
        "node_modules/ok": { version: "1.0.0" },
      }),
    );

    expect(dependencies.map((d) => d.name)).toEqual(["ok"]);
    expect(skipped).toEqual([{ path: "node_modules/bad", reason: "malformed entry" }]);
  });
});

describe("parseLockfile — direct dependencies of workspaces and linked folders (tracker 7.2)", () => {
  it("marks a workspace's dependency as direct, also when npm hoists it to the root", () => {
    const { dependencies: deps } = parseLockfile(
      lock({
        "": { workspaces: ["packages/*"] },
        "node_modules/api": { resolved: "packages/api", link: true },
        "node_modules/lodash": { version: "4.17.20" },
        "packages/api": { name: "api", version: "1.0.0", dependencies: { lodash: "4.17.20" } },
      }),
    );

    expect(deps.map((d) => [d.path, d.isDirect])).toEqual([["node_modules/lodash", true]]);
  });

  it("follows Node's lookup: the workspace's own copy is direct, a hoisted copy of the same name is not", () => {
    const { dependencies: deps } = parseLockfile(
      lock({
        "": { workspaces: ["packages/*"], dependencies: { debug: "2.6.9" } },
        "node_modules/debug": { version: "2.6.9", dependencies: { ms: "2.0.0" } },
        "node_modules/ms": { version: "2.0.0" },
        "packages/web": { name: "web", version: "1.0.0", dependencies: { ms: "2.1.3" } },
        "packages/web/node_modules/ms": { version: "2.1.3" },
      }),
    );

    expect(deps.map((d) => [d.path, d.isDirect])).toEqual([
      ["node_modules/debug", true],
      ["node_modules/ms", false],
      ["packages/web/node_modules/ms", true],
    ]);
  });

  it("counts a workspace's devDependencies, optionalDependencies and peerDependencies as direct", () => {
    const { dependencies: deps } = parseLockfile(
      lock({
        "": { workspaces: ["packages/*"] },
        "node_modules/vitest": { version: "4.0.0", dev: true },
        "node_modules/fsevents": { version: "2.3.3", optional: true },
        "node_modules/react": { version: "19.0.0", peer: true },
        "packages/ui": {
          version: "1.0.0",
          devDependencies: { vitest: "^4.0.0" },
          optionalDependencies: { fsevents: "2.3.3" },
          peerDependencies: { react: "^19.0.0" },
        },
      }),
    );

    expect(deps.map((d) => [d.name, d.isDirect])).toEqual([
      ["vitest", true],
      ["fsevents", true],
      ["react", true],
    ]);
  });

  it("does not look in the project's node_modules for a folder outside the project (file: link)", () => {
    // Node resolves from ../shared upwards (../shared/node_modules, ../node_modules), never into ./node_modules.
    const { dependencies: deps } = parseLockfile(
      lock({
        "": { dependencies: { shared: "file:../shared" } },
        "node_modules/shared": { resolved: "../shared", link: true },
        "node_modules/chalk": { version: "5.0.0" },
        "../shared": { version: "1.0.0", dependencies: { chalk: "^5.0.0", semver: "^7.0.0" } },
        "../shared/node_modules/semver": { version: "7.6.0" },
      }),
    );

    expect(deps.map((d) => [d.path, d.isDirect])).toEqual([
      ["node_modules/chalk", false],
      ["../shared/node_modules/semver", true],
    ]);
  });
});

describe("parseLockfile — lockfile v1, the npm 6 dependencies tree (tracker 7.3)", () => {
  /** Lockfile v1 text from a hand-written "dependencies" tree. */
  const v1 = (dependencies: Record<string, unknown>) => JSON.stringify({ name: "app", lockfileVersion: 1, requires: true, dependencies });
  const manifest = (dependencies: Record<string, string>) => ({ name: "app", dependencies });

  it("takes direct dependencies from package.json, because a v1 lockfile has no root entry", () => {
    const { dependencies: deps } = parseLockfile(
      v1({
        debug: { version: "2.6.9", requires: { ms: "2.0.0" } },
        ms: { version: "2.0.0" }, // hoisted, but only debug needs it
      }),
      manifest({ debug: "2.6.9" }),
    );

    expect(deps).toEqual([
      { name: "debug", version: "2.6.9", isDirect: true, isDev: false, path: "node_modules/debug", requiredBy: [""] },
      // v1 lists what a package needs under "requires" (tracker 12.2, D40).
      { name: "ms", version: "2.0.0", isDirect: false, isDev: false, path: "node_modules/ms", requiredBy: ["node_modules/debug"] },
    ]);
  });

  it("gives nested copies the same paths as lockfile v2/v3, and never marks them direct", () => {
    const { dependencies: deps } = parseLockfile(
      v1({
        a: { version: "1.0.0", dependencies: { lodash: { version: "3.10.1" } } },
        lodash: { version: "4.17.21" },
      }),
      manifest({ a: "1.0.0", lodash: "^4.17.21" }),
    );

    expect(deps.map((d) => [d.path, d.isDirect])).toEqual([
      ["node_modules/a", true],
      ["node_modules/a/node_modules/lodash", false],
      ["node_modules/lodash", true],
    ]);
  });

  it("reports the real package name and version for an npm alias", () => {
    const { dependencies: deps } = parseLockfile(
      v1({ "@scope/old-lodash": { version: "npm:lodash@4.17.15" }, "my-types": { version: "npm:@types/ms@0.7.34" } }),
      manifest({ "@scope/old-lodash": "npm:lodash@4.17.15", "my-types": "npm:@types/ms@0.7.34" }),
    );

    expect(deps.map((d) => [d.name, d.version, d.path])).toEqual([
      ["lodash", "4.17.15", "node_modules/@scope/old-lodash"],
      ["@types/ms", "0.7.34", "node_modules/my-types"],
    ]);
  });

  it("skips local folders, and reports git or tarball sources and bad entries instead of hiding them", () => {
    const { dependencies, skipped } = parseLockfile(
      v1({
        local: { version: "file:../local" },
        fork: { version: "git+https://github.com/someone/fork.git#0123abc", from: "git+https://github.com/someone/fork.git" },
        tarball: { version: "https://example.com/pkg-1.0.0.tgz" },
        noversion: { resolved: "https://registry.npmjs.org/noversion/-/noversion-1.0.0.tgz" },
        bad: "1.0.0",
        ok: { version: "1.0.0" },
      }),
      manifest({}),
    );

    expect(dependencies.map((d) => d.name)).toEqual(["ok"]);
    expect(skipped).toEqual([
      { path: "node_modules/fork", reason: "not from the npm registry" },
      { path: "node_modules/tarball", reason: "not from the npm registry" },
      { path: "node_modules/noversion", reason: "missing version" },
      { path: "node_modules/bad", reason: "malformed entry" },
    ]);
  });

  /** A chain `depth` packages deep, ending in "leaf". */
  const chain = (depth: number) => {
    let tree: Record<string, unknown> = { leaf: { version: "1.0.0" } };
    for (let i = 0; i < depth; i++) tree = { [`p${i}`]: { version: "1.0.0", dependencies: tree } };
    return tree;
  };

  it("reads a tree far deeper than real ones (1,000 levels)", () => {
    const { dependencies } = readLockfile({ lockfileVersion: 1, dependencies: chain(1_000) }, manifest({}));

    expect(dependencies).toHaveLength(1_001);
    expect(dependencies.at(-1)?.path).toMatch(/^node_modules\/p999\/node_modules\/p998\/.*\/node_modules\/leaf$/);
  });

  it("rejects a nesting bomb instead of building gigabytes of paths", () => {
    // 20,000 levels is under 1 MB of JSON, but its paths would add up to about 3 billion characters.
    const started = performance.now();
    expect(() => readLockfile({ lockfileVersion: 1, dependencies: chain(20_000) }, manifest({}))).toThrow(
      new LockfileParseError("This lockfile is nested too deeply to read."),
    );
    expect(performance.now() - started).toBeLessThan(2_000);
  });

  it("accepts a v1 lockfile that lists no packages", () => {
    expect(parseLockfile(JSON.stringify({ name: "empty", lockfileVersion: 1 }), manifest({}))).toEqual({ dependencies: [], skipped: [] });
  });
});

describe("parseLockfile — edge cases (tracker 8.1)", () => {
  it.each([
    ["git over ssh", "git+ssh://git@github.com/jonschlinkert/is-number.git#98e8ff1da1a89f93d1397a24d7413ed15421c139"],
    ["git over https", "git+https://github.com/someone/fork.git#0123abc"],
    ["a GitHub shortcut", "github:someone/fork#0123abc"],
    ["a local tarball", "file:vendor/left-pad-1.3.0.tgz"],
  ])("reports a package installed from %s as unchecked: its version number isn't an npm release", (_label, resolved) => {
    const { dependencies, skipped } = parseLockfile(
      lock({ "": { dependencies: { fork: "*" } }, "node_modules/fork": { version: "7.0.0", resolved } }),
    );

    expect(dependencies).toEqual([]);
    expect(skipped).toEqual([{ path: "node_modules/fork", reason: "not from the npm registry" }]);
  });

  it("checks packages from the public registry, a private registry, or bundled inside another package", () => {
    const { dependencies, skipped } = parseLockfile(
      lock({
        "node_modules/public": { version: "1.0.0", resolved: "https://registry.npmjs.org/public/-/public-1.0.0.tgz" },
        "node_modules/private": { version: "2.0.0", resolved: "https://npm.example.com/private/-/private-2.0.0.tgz" },
        "node_modules/public/node_modules/bundled": { version: "3.0.0", inBundle: true },
      }),
    );

    expect(dependencies.map((d) => `${d.name}@${d.version}`)).toEqual(["public@1.0.0", "private@2.0.0", "bundled@3.0.0"]);
    expect(skipped).toEqual([]);
  });

  it.each([
    ["dev", { dev: true }, true],
    ["dev and optional (an optional dependency of a dev dependency)", { dev: true, optional: true }, true],
    ["devOptional (also an optional dependency of a production package, so it ships)", { devOptional: true }, false],
    ["optional", { optional: true }, false],
    ["peer (installed by npm for another package)", { peer: true }, false],
  ])("marks a %s package's dev flag correctly", (_label, flags, isDev) => {
    const { dependencies } = parseLockfile(lock({ "node_modules/x": { version: "1.0.0", ...flags } }));
    expect(dependencies[0]?.isDev).toBe(isDev);
  });

  it("reads a scoped package nested inside another scoped package", () => {
    const { dependencies } = parseLockfile(
      lock({
        "": { dependencies: { "@a/outer": "1.0.0" } },
        "node_modules/@a/outer": { version: "1.0.0" },
        "node_modules/@a/outer/node_modules/@b/inner": { version: "2.0.0" },
      }),
    );

    expect(dependencies.map((d) => [d.name, d.isDirect])).toEqual([
      ["@a/outer", true],
      ["@b/inner", false],
    ]);
  });

  it("reports an entry with an empty package name as malformed", () => {
    const { dependencies, skipped } = parseLockfile(lock({ "node_modules/": { version: "1.0.0" }, "node_modules/a/node_modules/": { version: "1.0.0" } }));

    expect(dependencies).toEqual([]);
    expect(skipped).toEqual([
      { path: "node_modules/", reason: "malformed entry" },
      { path: "node_modules/a/node_modules/", reason: "malformed entry" },
    ]);
  });

  it.each([
    ["an empty string", ""],
    ["a number", 1],
    ["null", null],
  ])("reports a version that is %s as missing", (_label, version) => {
    const { skipped } = parseLockfile(lock({ "node_modules/x": { version } }));
    expect(skipped).toEqual([{ path: "node_modules/x", reason: "missing version" }]);
  });
});

describe("parseLockfile — real fixture", () => {
  it("lists every installed package with its exact version, direct/transitive and dev flags", () => {
    const { dependencies: deps } = parseLockfile(fixture("npm-basic"));

    // Hand-checked against test-fixtures/npm-basic/package-lock.json
    expect(deps).toEqual([
      { name: "@types/ms", version: "0.7.34", isDirect: true, isDev: true, path: "node_modules/@types/ms", requiredBy: [""] },
      { name: "debug", version: "2.6.9", isDirect: true, isDev: false, path: "node_modules/debug", requiredBy: [""] },
      { name: "lodash", version: "4.17.20", isDirect: true, isDev: false, path: "node_modules/lodash", requiredBy: [""] },
      { name: "ms", version: "2.0.0", isDirect: false, isDev: false, path: "node_modules/ms", requiredBy: ["node_modules/debug"] },
    ]);
  });

  it("reads a real lockfile v2 from its packages section, with the same result as v3", () => {
    // v2 also carries the old v1 tree; the "packages" map is the one npm itself reads.
    expect(parseLockfile(fixture("npm-v2"))).toEqual(parseLockfile(fixture("npm-basic")));
    expect(parseLockfile(fixture("npm-v2")).dependencies).toHaveLength(4);
  });

  it("handles a peer installed by npm, a devOptional package, a git dependency and a scoped alias (real npm 11 output)", () => {
    const { dependencies, skipped } = parseLockfile(fixture("npm-edge-cases"));

    // Hand-checked against test-fixtures/npm-edge-cases (see its README entry). None is dev-only:
    // pg-cloudflare is a devDependency, but also an optional dependency of pg, so it ships.
    expect(dependencies.map((d) => `${d.name}@${d.version}${d.isDirect ? " direct" : ""}${d.isDev ? " dev" : ""}`)).toEqual([
      "js-tokens@4.0.0",
      "loose-envify@1.4.0",
      "pg@8.13.1 direct",
      "pg-cloudflare@1.1.1 direct",
      "pg-connection-string@2.14.1",
      "pg-int8@1.0.1",
      "pg-pool@3.14.0",
      "pg-protocol@1.16.1",
      "pg-types@2.2.0",
      "pgpass@1.0.6",
      "postgres-array@2.0.0",
      "postgres-bytea@1.0.1",
      "postgres-date@1.0.7",
      "postgres-interval@1.2.0",
      "react@18.3.1",
      "react-dom@18.3.1 direct",
      "scheduler@0.23.2",
      "@types/ms@0.7.34 direct",
      "xtend@4.0.2",
    ]);
    expect(skipped).toEqual([{ path: "node_modules/is-number", reason: "not from the npm registry" }]);
  });

  it("reads a real npm 6 lockfile (v1) together with its package.json", () => {
    const parsed = parseLockfile(fixture("npm-v1"), JSON.parse(fixtureFile("npm-v1", "package.json")));

    // Hand-checked against test-fixtures/npm-v1 (see its README entry)
    expect(parsed).toEqual({
      dependencies: [
        { name: "@types/ms", version: "0.7.34", isDirect: true, isDev: true, path: "node_modules/@types/ms", requiredBy: [""] },
        { name: "debug", version: "2.6.9", isDirect: true, isDev: false, path: "node_modules/debug", requiredBy: [""] },
        { name: "ms", version: "2.0.0", isDirect: false, isDev: false, path: "node_modules/debug/node_modules/ms", requiredBy: ["node_modules/debug"] },
        { name: "lodash", version: "4.17.20", isDirect: true, isDev: false, path: "node_modules/lodash", requiredBy: [""] },
        { name: "ms", version: "2.1.3", isDirect: true, isDev: false, path: "node_modules/ms", requiredBy: [""] },
        { name: "lodash", version: "4.17.15", isDirect: true, isDev: false, path: "node_modules/old-lodash", requiredBy: [""] },
      ],
      skipped: [],
    });
  });

  it("marks each workspace's own dependencies as direct in a real npm monorepo lockfile", () => {
    const parsed = parseLockfile(fixture("npm-workspaces"));

    // Hand-checked against test-fixtures/npm-workspaces (see its README entry)
    expect(parsed).toEqual({
      dependencies: [
        { name: "debug", version: "2.6.9", isDirect: true, isDev: false, path: "node_modules/debug", requiredBy: [""] },
        { name: "lodash", version: "4.17.20", isDirect: true, isDev: false, path: "node_modules/lodash", requiredBy: ["packages/api"] },
        { name: "ms", version: "2.0.0", isDirect: false, isDev: false, path: "node_modules/ms", requiredBy: ["node_modules/debug"] },
        { name: "ms", version: "2.1.3", isDirect: true, isDev: false, path: "packages/web/node_modules/ms", requiredBy: ["packages/web"] },
      ],
      skipped: [],
    });
  });
});

describe("parseLockfile — who requires each package (tracker 12.2, D40)", () => {
  const requiredBy = (packages: Record<string, unknown>) =>
    Object.fromEntries(parseLockfile(lock(packages)).dependencies.map((d) => [d.path, d.requiredBy]));

  it("records every folder or package that loads this copy, sorted, so the paths to it can be traced", () => {
    expect(
      requiredBy({
        "": { dependencies: { debug: "2.6.9" } },
        "packages/web": { dependencies: { debug: "2.6.9" } },
        "node_modules/web": { link: true, resolved: "packages/web" },
        "node_modules/express": { version: "4.17.1", dependencies: { debug: "2.6.9" } },
        "node_modules/debug": { version: "2.6.9" },
      }),
    ).toEqual({ "node_modules/express": [], "node_modules/debug": ["", "node_modules/express", "packages/web"] });
  });

  it("follows Node's lookup: a nested copy is required by the package it is nested in, not the hoisted one", () => {
    expect(
      requiredBy({
        "": { dependencies: { a: "1.0.0", ms: "2.1.3" } },
        "node_modules/a": { version: "1.0.0", dependencies: { ms: "2.0.0" } },
        "node_modules/a/node_modules/ms": { version: "2.0.0" },
        "node_modules/ms": { version: "2.1.3" },
      }),
    ).toEqual({ "node_modules/a": [""], "node_modules/a/node_modules/ms": ["node_modules/a"], "node_modules/ms": [""] });
  });

  it("counts optional and peer requirements of a package, but not its devDependencies (npm doesn't install those)", () => {
    expect(
      requiredBy({
        "": { dependencies: { a: "1.0.0" } },
        "node_modules/a": {
          version: "1.0.0",
          dependencies: { b: "1" },
          optionalDependencies: { c: "1" },
          peerDependencies: { d: "1" },
          devDependencies: { e: "1" },
        },
        "node_modules/b": { version: "1.0.0" },
        "node_modules/c": { version: "1.0.0" },
        "node_modules/d": { version: "1.0.0" },
        "node_modules/e": { version: "1.0.0" },
      }),
    ).toEqual({
      "node_modules/a": [""],
      "node_modules/b": ["node_modules/a"],
      "node_modules/c": ["node_modules/a"],
      "node_modules/d": ["node_modules/a"],
      "node_modules/e": [],
    });
  });

  it("doesn't list a package as its own requirer when it names itself", () => {
    expect(requiredBy({ "": { dependencies: { a: "1" } }, "node_modules/a": { version: "1.0.0", dependencies: { a: "1" } } })).toEqual({
      "node_modules/a": [""],
    });
  });

  it("keeps a requirer that is itself skipped (e.g. from git), and ignores a requirement that isn't installed", () => {
    expect(
      requiredBy({
        "": { dependencies: { fork: "github:me/fork" } },
        "node_modules/fork": { version: "1.0.0", resolved: "git+ssh://git@github.com/me/fork.git#abc", dependencies: { ms: "2.0.0", missing: "1" } },
        "node_modules/ms": { version: "2.0.0" },
      }),
    ).toEqual({ "node_modules/ms": ["node_modules/fork"] });
  });
});

describe("parseLockfile — a lockfile crafted to make the lookups explode (tracker 12.2)", () => {
  /** Deep nesting where every level needs thousands of packages: each lookup walks the whole depth. */
  function crafted(depth: number, names: number) {
    const requires = Object.fromEntries(Array.from({ length: names }, (_, i) => [`n${i}`, "1"]));
    const packages: Record<string, unknown> = { "": { dependencies: { p0: "1" } } };
    let path = "";
    for (let d = 0; d < depth; d++) {
      path += `${path ? "/" : ""}node_modules/p${d}`;
      // Each level also needs the next one, nested inside it.
      packages[path] = { version: "1.0.0", dependencies: { ...requires, [`p${d + 1}`]: "1" } };
    }
    return lock(packages);
  }

  it("stops tracing who requires what instead of taking minutes, and still reads every package", () => {
    const started = performance.now();
    const { dependencies } = parseLockfile(crafted(200, 2000));

    expect(performance.now() - started).toBeLessThan(3000);
    expect(dependencies).toHaveLength(200);
    expect(dependencies.every((d) => d.requiredBy.length === 0)).toBe(true);
  });

  it("still traces a normal lockfile in full", () => {
    const { dependencies } = parseLockfile(crafted(5, 20));
    expect(dependencies.map((d) => d.requiredBy)).toEqual([
      [""],
      ["node_modules/p0"],
      ["node_modules/p0/node_modules/p1"],
      ["node_modules/p0/node_modules/p1/node_modules/p2"],
      ["node_modules/p0/node_modules/p1/node_modules/p2/node_modules/p3"],
    ]);
  });
});
