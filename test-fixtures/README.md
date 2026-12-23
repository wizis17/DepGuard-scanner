# Test fixtures

Small npm projects with known contents, used by the automated tests and the evaluation (guide §14). Each fixture's lockfile is real. It was generated with:

```bash
npm install --package-lock-only --ignore-scripts
```

That command only resolves versions. It downloads no package code and runs no scripts, so `node_modules/` is never created.

Never edit a `package-lock.json` by hand. To change a fixture, edit its `package.json` and regenerate the lockfile.

## Fixtures

### `npm-basic`

Generated 2026-11-26 with npm 11.17.0, lockfileVersion 3.

| Package | Version | Direct | Dev | Why it is here |
| --- | --- | --- | --- | --- |
| `lodash` | 4.17.20 | yes | no | Version with published advisories (e.g. CVE-2021-23337, fixed in 4.17.21) → future evaluation case 1 |
| `debug` | 2.6.9 | yes | no | Brings in a transitive dependency |
| `ms` | 2.0.0 | no | no | Transitive (via `debug`) → future evaluation case 4 |
| `@types/ms` | 0.7.34 | yes | yes | Scoped name and dev flag |

**Expected parser output:** these 4 packages, with nothing skipped.

**OSV lookup (`querybatch`, 2026-12-13):** `lodash` 4.17.20 → GHSA-29mw-wpgm-hmr9, GHSA-35jh-r3h4-6jhm, GHSA-r5fr-rjxr-66jc, GHSA-xxjr-mmjv-4gpg. `debug` 2.6.9, `ms` 2.0.0 and `@types/ms` 0.7.34 → none. These are the advisories OSV lists for those versions; the matching engine (week 10) checks each affected range itself before anything is shown as a finding. Advisory data changes over time, so compare against the date above.

### `npm-workspaces`

Generated 2026-12-10 with npm 11.17.0, lockfileVersion 3. A monorepo with two workspaces, `packages/web` and `packages/api`, which declare their own dependencies. It checks that "direct" follows each workspace and Node's lookup rule, not only the root `package.json` (tracker 7.2).

| Package | Version | Lockfile key | Direct | Why it is here |
| --- | --- | --- | --- | --- |
| `debug` | 2.6.9 | `node_modules/debug` | yes (root) | Declared by the root |
| `lodash` | 4.17.20 | `node_modules/lodash` | yes (`packages/api`) | Declared by a workspace and hoisted to the root's `node_modules` |
| `ms` | 2.0.0 | `node_modules/ms` | no | Transitive (via `debug`). `packages/web` also declares `ms`, but Node gives it its own copy below |
| `ms` | 2.1.3 | `packages/web/node_modules/ms` | yes (`packages/web`) | A workspace's own copy, nested because the root already has another version |

The `node_modules/@fixture/web` and `node_modules/@fixture/api` entries are links to the workspaces (the user's own code), so they are not packages to scan.

**Expected parser output:** these 4 packages, with nothing skipped.

### `npm-v1`

Generated 2026-12-10 with npm 6.14.18 (the last npm 6), lockfileVersion 1, because only npm 6 writes this format:

```bash
npx -y npm@6.14.18 install --package-lock-only --ignore-scripts --no-audit --no-fund
```

A v1 lockfile is a nested `dependencies` tree with no entry for the project itself, so it can't say which packages are direct. DepGuard therefore needs `package.json` with it (tracker 7.3); the parser takes the direct dependencies from there.

| Package | Version | Path (as npm 7+ would write it) | Direct | Dev | Why it is here |
| --- | --- | --- | --- | --- | --- |
| `@types/ms` | 0.7.34 | `node_modules/@types/ms` | yes | yes | Scoped name and dev flag |
| `debug` | 2.6.9 | `node_modules/debug` | yes | no | Has its own nested copy of `ms` |
| `ms` | 2.0.0 | `node_modules/debug/node_modules/ms` | no | no | Nested in the tree: transitive, via `debug` |
| `lodash` | 4.17.20 | `node_modules/lodash` | yes | no | Same version as in `npm-basic` |
| `ms` | 2.1.3 | `node_modules/ms` | yes | no | Direct, so `debug` had to get its own `ms` |
| `lodash` | 4.17.15 | `node_modules/old-lodash` | yes | no | npm alias (`"old-lodash": "npm:lodash@4.17.15"`): v1 writes the version as `npm:lodash@4.17.15` |

**Expected parser output:** these 6 packages, with nothing skipped.

### `npm-v2`

Generated 2026-12-12 with npm 11.17.0 and `--lockfile-version 2`. The same project as `npm-basic`, written in the format npm 7 and 8 used by default: the `packages` map plus the old v1 `dependencies` tree, kept for npm 6. The parser reads only `packages`, the part npm itself reads (tracker 8.1).

**Expected parser output:** exactly the same as `npm-basic`: 4 packages, nothing skipped.

### `npm-edge-cases`

Generated 2026-12-12 with npm 11.17.0, lockfileVersion 3. Real npm output for parser edge cases (tracker 8.1); 20 entries.

| Package | What npm wrote | Expected |
| --- | --- | --- |
| `is-number` 7.0.0 | Declared as `github:jonschlinkert/is-number#7.0.0`; `resolved` is `git+ssh://…#98e8ff1…` | **Skipped**, "not from the npm registry": the version comes from the repository's own `package.json`, so the code may differ from the npm release `7.0.0` |
| `pg-cloudflare` 1.1.1 | `devOptional: true` | Direct, **not dev**: it is a devDependency, but also an optional dependency of `pg`, so it ships in production |
| `react` 18.3.1 | `peer: true` | Transitive, not dev: npm installed it by itself because `react-dom` needs it as a peer |
| `@types/ms` 0.7.34 | Key `node_modules/types-node-alias`, `name: "@types/ms"` | Direct, under its real scoped name |
| `pg`, `react-dom` | | Direct |
| the 13 others (`pg-*`, `postgres-*`, `js-tokens`, `loose-envify`, `scheduler`, `xtend`) | | Transitive |

**Expected parser output:** 19 packages; `node_modules/is-number` in the skipped list.

### `osv-records/`

Real OSV advisory records, saved exactly as `GET https://api.osv.dev/v1/vulns/{id}` returned them, for tests that must not depend on the network (tracker 9.2, and the matcher, 10.1).

| File | Fetched | What it shows |
| --- | --- | --- |
| `GHSA-35jh-r3h4-6jhm.json` | 2026-12-15 | Command Injection in lodash (CVE-2021-23337). One advisory listing several packages (`lodash`, `lodash-es`, …), each with its own range (`introduced 0`, `fixed 4.17.21` for lodash); CVSS 3.1 vector; `modified` with nanoseconds |
| `GHSA-5rqg-jm4f-cqx7.json` | 2026-12-15 | colors (sabotaged release). `introduced 1.4.1`, `last_affected 1.4.2` (1.4.2 still affected), plus a second colors entry that only lists the pre-release `1.4.44-liberty-2`; GitHub label HIGH, no CVSS vector |
| `GHSA-9x64-5r7x-2q53.json` | 2026-12-15 | flatmap-stream (malicious). No range at all, only `versions: ["0.1.1"]` |
| `MAL-2025-20690.json` | 2026-12-15 | flatmap-stream from the OpenSSF malicious-packages list. `introduced 0` and nothing else (every version); no severity of any kind |
| `GHSA-67hx-6x53-jw92.json` | 2026-12-15 | Babel arbitrary code execution. Two entries for `@babel/traverse` in one advisory (`<7.23.2`, and `>=8.0.0-alpha.0 <8.0.0-alpha.4`), plus `babel-traverse` with no fix |
| `GHSA-8hfj-j24r-96c4.json` | 2026-12-15 | moment path traversal. npm `moment` `<2.29.2`, plus NuGet's `Moment.js` with an `ECOSYSTEM` range and a full versions list (another ecosystem, must be ignored) |
| `GHSA-c59h-r6p8-q9wc.json` | 2026-12-15 | next. `introduced 0.9.9`, `fixed 13.4.20-canary.13`: a fix in a pre-release, so canary versions must be ordered by SemVer; GitHub label LOW, no CVSS vector |
| `GHSA-3h52-269p-cp9r.json` | 2026-12-15 | next dev-server information exposure. Two entries for `next`: a `SEMVER` range `>=15.0.0 <15.2.2`, and an `ECOSYSTEM` range written `introduced 13.0` (a shortened version), `fixed 14.2.30`. OSV reads 13.0 as 13.0.0 (tracker 10.3, D35) |

Never edit these by hand; fetch them again and update the date.

### `npm-sample`

Made 2026-12-16 with npm 11.17.0, lockfileVersion 3, by `npm install --package-lock-only --ignore-scripts` (nothing installed or run). An older Express API, "shop-api": `express` 4.17.1, `lodash` 4.17.20, `mkdirp` 0.5.5, `semver` 5.7.1, with `minimist` pinned to 1.2.5 through `overrides` (as in wireframe 6). 54 packages, 4 direct. Express 4.17.1 pins its own dependencies, so `body-parser` 1.19.0, `qs` 6.7.0, `cookie` 0.4.0 and `send` 0.17.1 are real transitive packages.

It is the public sample report (tracker 12.3, guide D43): scanned through DepGuard on 2026-12-16, it gave 23 findings (1 Critical, 9 High, 7 Medium, 6 Low) in 10 packages, stored in `frontend/src/sample/sample-report.data.json`. To refresh the sample: upload both files to a project, then save `GET /api/scans/:id`, `/findings` and each `GET /api/findings/:id` in the same shape, with ids replaced by `sample-1` … (the sample's own tests check the counts and that no database ids are left).

### `evaluation/`

The controlled test set (tracker 14.1): ten projects with expected answers. See [evaluation/README.md](evaluation/README.md).

### `npm-out-of-sync`

Made 2026-12-12 with npm 11.17.0, lockfileVersion 3. The lockfile is real npm output for `debug` 2.6.9, `lodash` 4.17.20 and `ms` 2.0.0 (dependencies) and `@types/ms` 0.7.34 (devDependencies). Afterwards `package.json` was edited **without** running `npm install`, as happens in real projects: `express` added, `lodash` raised to `^4.17.21`, `debug` removed, `ms` moved to devDependencies. It tests the package.json check (tracker 8.2).

npm itself refuses this pair: `npm ci` stops with "can only install packages when your package.json and package-lock.json … are in sync", listing `Missing: express@… from lock file` and `Invalid: lock file's lodash@4.17.20 does not satisfy lodash@…`.

**Expected warnings** (one per package, by name): `debug` is in the lockfile but no longer in package.json; `express` is in package.json but not in the lockfile; `lodash`: package.json asks for `^4.17.21`, the lockfile has 4.17.20; `ms` is in devDependencies in package.json but in dependencies in the lockfile. The parser output is unchanged: the lockfile's 4 packages.
