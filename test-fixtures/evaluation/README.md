# Controlled test set (tracker 14.1, guide §14)

Ten small npm projects whose right answer is known before DepGuard sees them. `backend/src/test/evaluation-set.test.ts` runs them through DepGuard's real file checks, parser, OSV client, matcher and scan run on every test run.

| Project | What it tests | Expected |
| --- | --- | --- |
| `vulnerable` | Three packages, each at a version with one published advisory. | COMPLETED, 3 findings |
| `patched` | The same three packages at versions where those advisories are fixed. | COMPLETED, 0 findings |
| `partly-patched` | lodash 4.17.21 fixes two older advisories, but two later ones affect it. | COMPLETED, 2 findings |
| `multiple` | Vulnerable and clean packages together, one of them a devDependency; several advisories for one package. ws 8.9.0 sorts after its fix 8.17.1 when compared as text. | COMPLETED, 8 findings |
| `transitive` | The project installs only mkdirp; mkdirp brings in the vulnerable minimist (held at 1.2.5 with overrides). | COMPLETED, 1 finding |
| `no-fix` | An advisory with no fixed version: the fixed version must stay empty, never invented. | COMPLETED, 1 finding |
| `no-match` | Three packages with no published advisory. | COMPLETED, 0 findings |
| `git-dependency` | One package comes from GitHub, so it cannot be checked; the other one is vulnerable. | PARTIAL, 1 finding |
| `cut-off` | The lockfile of "vulnerable", cut off halfway, as after a broken download. | Refused |
| `no-packages` | The lockfile of "vulnerable" without its "packages" section. | Refused |

## Where the expected answers come from

Each `expected.json` was written on 2026-12-23 from GitHub's advisory database, asked for every package in every lockfile (`https://api.github.com/advisories?ecosystem=npm&affects=<name>@<version>`). They were **not** taken from DepGuard or OSV. Never change an expected answer to make a test pass: open the advisory first.

- A finding is counted by advisory id. Two advisories that name each other as aliases are two findings.
- The affected range isn't compared as text: GitHub writes `<= 4.17.23` where OSV has "fixed in 4.18.0".
- `notAffected` lists advisories that must not be reported. GitHub also has a withdrawn one for `lodash` 4.17.21 (GHSA-8p5q-j9m2-g8wr); OSV gave no record for it, so it isn't listed.
- OSV gets its npm advisories from GitHub, so agreement shows that DepGuard reads and matches published data correctly, not that the data is complete.

## Measuring

`npm run eval:measure` in `backend/` (tracker 14.2) runs the set against live OSV and the local test database, times scans of three sizes and saves a dated page in [`docs/evaluation`](../../docs/evaluation/). It needs `depguard-db` running and takes about a minute and a half. It never changes an expected answer.

## Hand check

To be filled in by the student before the results are used in the thesis: open each link and compare the version range, severity and fixed version.

### Must be found

| Project | Package | Advisory | Severity | Fixed in | Checked (date) |
| --- | --- | --- | --- | --- | --- |
| `vulnerable` | minimist 1.2.5 | [GHSA-xvch-5gv4-984h](https://github.com/advisories/GHSA-xvch-5gv4-984h) | CRITICAL | 1.2.6 | |
| `vulnerable` | braces 3.0.2 | [GHSA-grv7-fg5c-xmjg](https://github.com/advisories/GHSA-grv7-fg5c-xmjg) | HIGH | 3.0.3 | |
| `vulnerable` | json5 2.2.1 | [GHSA-9c47-m6qq-7p4h](https://github.com/advisories/GHSA-9c47-m6qq-7p4h) | HIGH | 2.2.2 | |
| `partly-patched` | lodash 4.17.21 | [GHSA-r5fr-rjxr-66jc](https://github.com/advisories/GHSA-r5fr-rjxr-66jc) | HIGH | 4.18.0 | |
| `partly-patched` | lodash 4.17.21 | [GHSA-xxjr-mmjv-4gpg](https://github.com/advisories/GHSA-xxjr-mmjv-4gpg) | MEDIUM | 4.17.23 | |
| `multiple` | ws 8.9.0 | [GHSA-37g9-w4hg-h9qr](https://github.com/advisories/GHSA-37g9-w4hg-h9qr) | HIGH | 8.23.0 | |
| `multiple` | ws 8.9.0 | [GHSA-96hv-2xvq-fx4p](https://github.com/advisories/GHSA-96hv-2xvq-fx4p) | HIGH | 8.21.0 | |
| `multiple` | ws 8.9.0 | [GHSA-58qx-3vcg-4xpx](https://github.com/advisories/GHSA-58qx-3vcg-4xpx) | MEDIUM | 8.20.1 | |
| `multiple` | ws 8.9.0 | [GHSA-3h5v-q93c-6h6q](https://github.com/advisories/GHSA-3h5v-q93c-6h6q) | HIGH | 8.17.1 | |
| `multiple` | semver 7.5.1 | [GHSA-rfgr-cjwv-66j6](https://github.com/advisories/GHSA-rfgr-cjwv-66j6) | MEDIUM | 7.8.6 | |
| `multiple` | semver 7.5.1 | [GHSA-c2qf-rxjj-qqgw](https://github.com/advisories/GHSA-c2qf-rxjj-qqgw) | HIGH | 7.5.2 | |
| `multiple` | tough-cookie 4.1.2 | [GHSA-72xf-g2v4-qvf3](https://github.com/advisories/GHSA-72xf-g2v4-qvf3) | MEDIUM | 4.1.3 | |
| `multiple` | word-wrap 1.2.3 | [GHSA-j8xg-fqg3-53r7](https://github.com/advisories/GHSA-j8xg-fqg3-53r7) | MEDIUM | 1.2.4 | |
| `transitive` | minimist 1.2.5 | [GHSA-xvch-5gv4-984h](https://github.com/advisories/GHSA-xvch-5gv4-984h) | CRITICAL | 1.2.6 | |
| `no-fix` | ip 2.0.1 | [GHSA-2p57-rm9w-gvfp](https://github.com/advisories/GHSA-2p57-rm9w-gvfp) | HIGH | none | |
| `git-dependency` | minimist 1.2.5 | [GHSA-xvch-5gv4-984h](https://github.com/advisories/GHSA-xvch-5gv4-984h) | CRITICAL | 1.2.6 | |

### Must not be reported

| Project | Package | Advisory | Why | Checked (date) |
| --- | --- | --- | --- | --- |
| `vulnerable` | braces 3.0.2 | [GHSA-vfj7-8cjw-p6xm](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm) | withdrawn | |
| `patched` | minimist 1.2.8 | [GHSA-xvch-5gv4-984h](https://github.com/advisories/GHSA-xvch-5gv4-984h) | fixed | |
| `patched` | braces 3.0.3 | [GHSA-grv7-fg5c-xmjg](https://github.com/advisories/GHSA-grv7-fg5c-xmjg) | fixed | |
| `patched` | json5 2.2.3 | [GHSA-9c47-m6qq-7p4h](https://github.com/advisories/GHSA-9c47-m6qq-7p4h) | fixed | |
| `patched` | braces 3.0.3 | [GHSA-vfj7-8cjw-p6xm](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm) | withdrawn | |
| `partly-patched` | lodash 4.17.21 | [GHSA-35jh-r3h4-6jhm](https://github.com/advisories/GHSA-35jh-r3h4-6jhm) | fixed | |
| `partly-patched` | lodash 4.17.21 | [GHSA-29mw-wpgm-hmr9](https://github.com/advisories/GHSA-29mw-wpgm-hmr9) | fixed | |

## Files

- Lockfiles are real npm 11.17.0 output (`npm install --package-lock-only --ignore-scripts`). Two are broken on purpose: `cut-off` is the first half of the `vulnerable` lockfile, and `no-packages` is the same file without its `packages` section.
- `osv/` holds OSV's answers for these packages, saved on 2026-12-23, so the tests need no network. To refresh them, run `npm run eval:save-osv` in `backend/`. If a test fails afterwards, the published data changed: check the advisory, then update `expected.json` and its date.
