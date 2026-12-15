# Project 20 Progress Tracker

Created Nov 6, 2026 · Updated Dec 15, 2026

## Where the project stands

Phase 1 is finished: everything up to week 4 is merged (PR #1–#7) and `main` is tagged `v0.1-design` (3 Dec). Week 5 (login) is done and merged (PR #8, 8 Dec). Week 6 (projects and file upload) was finished early and merged (PR #9, 10 Dec); `main` is tagged `v0.2-auth-upload`. Week 7 (lockfile parser) is merged (PR #11, 12 Dec): uploads save the lockfile's packages (7.1), workspace dependencies count as direct (7.2), and npm 6 lockfiles (v1) are read together with package.json (7.3). Week 8 is merged (PR #12, 13 Dec): parser edge cases are covered (8.1) and a package.json that no longer matches the lockfile is reported (8.2). Week 9 (OSV) is merged (PR #13 and #14, 15 Dec): the OSV batch client (9.1), full advisory records kept in the database (9.2), and the scan run that ends `COMPLETED` or `PARTIAL` with the unchecked packages listed (9.3). Week 10 (matching) is merged (PR #15, 15 Dec) and `main` is tagged `v0.3-detection`: the range matcher (10.1), the fixed version and severity (10.2), and the tests for vulnerable, boundary and patched versions (10.3), checked against OSV's own answers (280/280). Findings are now saved and scans run for real: an upload goes Queued → Running → Completed/Partial on the project page with the number of findings, and scans cut off by a server restart are run again (D36, which also finishes 11.1 early). Week 11 continues on `feature/11-scan-history`: the scan history page with new and resolved findings between scans (11.2) is done. About two weeks ahead of the roadmap. The open items are from weeks 1–2. Update this table every Friday together with the weekly report.

| Item | Now |
| --- | --- |
| Current week | Week 5 of 16 just ended (7–11 Dec) by the calendar; work is on week 8. Week 1 started Mon 9 Nov 2026 |
| Current phase | Phase 2 — Core build |
| Current step | Week-11 PR (11.2), then week 12: dashboard (12.1) and finding detail (12.2); decide "Scan again" first. Catch up on 1.1–1.3, 2.2, 2.3 |
| Next milestone | OSV API integration (week 9), Jan 8, 2027; then tag `v0.3-detection` after week 10 |
| Final submission | Week 16, due Feb 26, 2027 |
| Already done | Proposal (PDF); backend, Docker PostgreSQL, Prisma migration, CI (PR #1); report templates (PR #2); parser prototype and system design in guide (PR #3, #4); UI wireframes (`docs/wireframes`); frontend with API status page and CI job (PR #6, #7); tag `v0.1-design`; sign-in, sessions and ownership check (PR #8); project CRUD, lockfile upload and upload error messages (PR #9); tag `v0.2-auth-upload`; lockfile parser connected to uploads, workspaces and npm 6 lockfiles (PR #11); parser edge cases and package.json vs lockfile warnings (PR #12); OSV batch client, advisory cache and scan run (PR #13, #14); OSV range matcher (`feature/10-matcher`) |
| Blockers | Supervisor approval and official report format not yet confirmed (1.1–1.3) |
| Latest reports | Weekly: [W05](reports/weekly/P20-Weekly-W05-2026-12-11.md), [W04](reports/weekly/P20-Weekly-W04-2026-12-04.md), [W03](reports/weekly/P20-Weekly-W03-2026-11-27.md) · Daily: [7 Dec](reports/daily/P20-Daily-2026-12-07.md), [8 Dec](reports/daily/P20-Daily-2026-12-08.md), [9 Dec](reports/daily/P20-Daily-2026-12-09.md), [10 Dec](reports/daily/P20-Daily-2026-12-10.md), [11 Dec](reports/daily/P20-Daily-2026-12-11.md), [12 Dec](reports/daily/P20-Daily-2026-12-12.md), [13 Dec](reports/daily/P20-Daily-2026-12-13.md), [15 Dec](reports/daily/P20-Daily-2026-12-15.md) · All: [daily/](reports/daily/), [weekly/](reports/weekly/) |

Status key: **Not started** → **In progress** → **Done**; use **Blocked** when waiting on someone, **Skipped** for optional items dropped from scope.

## 16-week phase tracker

One row per roadmap week; change Status as work moves and paste the proof (commit, file, screenshot) in Evidence.

| Week | Dates (2026–27) | Phase | Deliverable | Status | Evidence |
| --- | --- | --- | --- | --- | --- |
| 1 | 9–13 Nov | Research and design | Approved problem and scope | In progress | Waiting for supervisor confirmation (1.1–1.3) |
| 2 | 16–20 Nov | Research and design | Proposal draft and literature review | In progress | Proposal done: `docs/DepGuard Scanner — Project Proposal.pdf` (`ccae893`); requirements list and literature review not yet drafted |
| 3 | 23–27 Nov | Research and design | Design document (architecture, ERD, UML, workflow) | Done | Guide §5, §9, §10, §15, Appendix A (`fe51f1c`); parser prototype (`4511366`); merged in PR #3 and #4 |
| 4 | 30 Nov–4 Dec | Research and design | Wireframes, project setup, database migrations | Done | Backend, Prisma migration, Docker, CI: PR #1. Wireframes `421d1f7` (4.1) and frontend + CI job `2c8fde9` (4.2): PR #6. Weekly report W04: PR #7. Tag `v0.1-design` on `613a987`, 2026-12-03 |
| 5 | 7–11 Dec | Core build | Working login and authorization | Done | Weekly report [W05](reports/weekly/P20-Weekly-W05-2026-12-11.md). Merged in PR #8 (`cd889a6`), 2026-12-08. Sign-in API with 31 new tests (password 5, token 7, routes 19), commit `4025730`; sign-in/sign-up pages, route guard and sign-out with 33 new frontend tests, `d3992de`, 2026-12-07; ownership check with 23 tests (10 on a real test database), 2026-12-08 (`feature/5-auth`) |
| 6 | 14–18 Dec | Core build | Project management and file upload | Done | Done early (8–9 Dec); merged in PR #9 (`24a4a0e`), 2026-12-10; tag `v0.2-auth-upload`. Project CRUD `95459d6` (backend 71 → 97 tests, frontend 42 → 66); upload `8b4f1a4` (backend 142, frontend 89); error messages `368cf39` (backend 199, frontend 125) |
| 7 | 21–25 Dec | Core build | npm manifest and lockfile parser | Done | Done early (10 Dec); merged in PR #11 (`d2c2847`), 2026-12-12. 7.1 packages saved per scan and `GET /api/scans/:scanId/dependencies`, `6c65028` (backend 212 tests), 2026-12-10; 7.2 direct dependencies of workspaces, monorepo fixture (backend 217 tests); 7.3 lockfile v1 with package.json, npm 6 fixture (backend 231, frontend 130 tests), 2026-12-10 (`feature/7-lockfile-parser`) |
| 8 | 28 Dec–1 Jan | Core build | Parser edge cases and tests | Done | Done early (12 Dec); merged in PR #12 (`3ca9e29`), 2026-12-13. 8.2 package.json vs lockfile warnings, `npm-out-of-sync` fixture (backend 258, frontend 134 tests). 8.1 edge cases: git and local-tarball sources reported as unchecked, empty package names, dev/devOptional/peer flags, bundled and scoped-in-scoped packages; real fixtures `npm-v2` and `npm-edge-cases` (backend 248 tests), 2026-12-12 (`feature/8-parser-edge-cases`) |
| 9 | 4–8 Jan | Core build | OSV API integration | Done | Done early (13–15 Dec); merged in PR #13 and #14, 2026-12-15. 9.1 OSV batch client with real-API check, `fbf42d8` (backend 280 tests), 2026-12-13; 9.2 advisory records kept in the database, `fb8de45`, migration `vulnerability_record` (backend 303 tests); 9.3 scan run with `PARTIAL` results and unchecked packages listed, `f217966`, migration `scan_run_results` (backend 320 tests), 2026-12-15 (`feature/9-osv-client`) |
| 10 | 11–15 Jan | Core build | Affected-version matching engine | Done | Done early (15 Dec); merged in PR #15 (`ebfb5ad`), tag `v0.3-detection`. 10.1 range matcher following the OSV spec, 24 tests on 7 real advisory records (backend 344 tests), `d9324f6`; 10.2 fixed version and severity (GitHub label, else CVSS 3 score, else Unknown), backend 397 tests, `1c1dc4b`; 10.3 boundary tests and a comparison with OSV's own answers (280/280 pairs, 275 fixed versions), 43/43 planted bugs caught, backend 406 tests, `225e775`; findings saved and scans started after upload, resumed at server start, project page follows the scan (D36), backend 421 and frontend 138 tests, 23/23 planted bugs caught, checked in the browser with real OSV, 2026-12-15 (`feature/10-matcher`) |
| 11 | 18–22 Jan | Core build | Findings storage and scan history | Done | Done early. 11.1 with week 10 (D36, PR #15); 11.2 scan history and compare, backend 448 and frontend 146 tests, 28/28 planted bugs caught, checked in the browser, 2026-12-15 (`feature/11-scan-history`); PR not opened yet |
| 12 | 25–29 Jan | Interface and report | Dashboard and finding details | Not started |  |
| 13 | 1–5 Feb | Interface and report | Remediation display and report export | Not started |  |
| 14 | 8–12 Feb | Evaluate and ship | Security, integration and evaluation tests | Not started |  |
| 15 | 15–19 Feb | Evaluate and ship | Deployed MVP and user feedback | Not started |  |
| 16 | 22–26 Feb | Evaluate and ship | Final report, presentation, rehearsal | Not started |  |

Weeks 7 and 8 fall over the year-end holidays; move them if your university closes.

## Step-by-step checklist

Tick each step when its evidence exists; the first unticked step is your current step. Step numbers match the week they belong to.

### Phase 1 — Research and design (weeks 1–4)

- [ ] 1.1 Get the official proposal and final-report format from the supervisor
- [ ] 1.2 Confirm the topic is accepted as a software engineering / security project
- [ ] 1.3 Agree on npm-only MVP and OSV as the data source
- [ ] 1.4 Research SCA concepts and vulnerability databases (OSV, NVD, GitHub Advisory, OWASP Dependency-Check)
- [x] 2.1 Write one-page proposal: problem, objectives, scope, method, expected output — proposal PDF, `ccae893`
- [ ] 2.2 List functional and non-functional requirements and use cases — use cases done (guide §5); requirements list still to do
- [ ] 2.3 Draft literature review comparing existing tools — tool comparison table in the proposal; draft still to do
- [x] 3.1 Draw use-case diagram and activity diagram — guide §5 and §9, `fe51f1c`
- [x] 3.2 Draw system architecture and ERD — guide §8 and §10, `fe51f1c`
- [x] 3.3 Define REST API endpoints and scan status values — guide §15 and §10, `fe51f1c`
- [x] 3.4 Build a tiny parser prototype and test it on a real `package-lock.json` — `backend/src/modules/parser`, `4511366`, 13 tests
- [x] 4.1 Create UI wireframes (login, projects, upload, dashboard, finding detail, report) — 9 screens in [`docs/wireframes`](wireframes/README.md), 2026-12-01
- [x] 4.2 Set up repo: React + TypeScript, Express + TypeScript, Tailwind — backend PR #1; frontend PR #6 (status page, 9 tests, CI job), 2026-12-01
- [x] 4.3 Set up PostgreSQL, Prisma schema and first migration — PR #1, migration `20261124131355_init`
- [x] 4.4 Add Docker Compose for local development — PR #1, `docker-compose.yml`

### Phase 2 — Core build (weeks 5–11)

- [x] 5.1 Register and login endpoints with password hashing (bcrypt or argon2) — argon2id, rate-limited, `backend/src/modules/auth`, `feature/5-auth`, 2026-12-07
- [x] 5.2 Session or JWT handling and protected routes — JWT in `httpOnly` cookie, `requireAuth`, `/me`, `/logout` (backend); React Router, sign-in/sign-up pages (wireframe 02), route guard, sign-out (frontend), `feature/5-auth`, 2026-12-07
- [x] 5.3 Ownership check middleware for projects, scans, findings, reports — `requireOwner` + Prisma ownership queries, 23 tests incl. 10 against a real test database with two users; reports and dependencies covered through their scan; `feature/5-auth`, 2026-12-08
- [x] 6.1 Project CRUD (API and UI) — create, list, rename, delete; another user's project gives the same 404; sign-in returns to the page you came from; 26 backend + 24 frontend tests, `95459d6`, 2026-12-08, PR #9
- [x] 6.2 File upload: .json only, 5 MB limit, defensive JSON parse — `POST /api/projects/:projectId/scans` (multer, in memory, never stored); ownership checked before the body is read; 45 backend + 23 frontend tests, `8b4f1a4`, 2026-12-09, PR #9
- [x] 6.3 Clear validation error messages for wrong or malformed files — JSON errors with line numbers, wrong file in the wrong box, lockfile v1; browser and server share `test-fixtures/upload-checks.json`; 57 backend + 36 frontend tests, `368cf39`, 2026-12-09, PR #9
- [x] 7.1 Parse lockfile v2/v3 `packages` section (names and exact versions) — parsed on upload and saved as Dependency rows in the scan's transaction; unreadable entries listed as `skipped`; `GET /api/scans/:scanId/dependencies`; 13 new tests (5 on a real database, one with 10,000 packages), `6c65028`, 2026-12-10
- [x] 7.2 Mark direct vs transitive using root dependencies — reviewed: the prototype only read the root, so workspace dependencies showed as transitive. Now every own folder (root, workspaces, `file:` links) counts, and the copy Node really loads is the one marked direct; real monorepo fixture `test-fixtures/npm-workspaces`; 5 new tests, 7/7 planted bugs caught, 2026-12-10 (`feature/7-lockfile-parser`)
- [x] 7.3 Support lockfile v1 `dependencies` tree — the tree is turned into the v2/v3 `packages` map, so one loop reads every version; `package.json` is required with a v1 lockfile (it has no root entry, so only `package.json` says what is direct), checked in the browser and on the server; aliases, git/tarball sources (reported as skipped) and local folders handled; nesting-bomb limit; real npm 6 fixture `test-fixtures/npm-v1`; backend 231, frontend 130 tests; 12/12 planted bugs caught; checked in the browser with the real database, 2026-12-10 (`feature/7-lockfile-parser`)
- [x] 8.1 Unit tests for parser edge cases (scoped names, links, missing versions, dev deps) — reviewed against npm's lockfile format and two new real fixtures (`npm-v2`, `npm-edge-cases`). Found and fixed: v2/v3 packages from git or a local tarball were checked as if they were the npm release with that number; now reported as skipped ("not from the npm registry"), as v1 already did. An entry with an empty package name is now "malformed". Pinned: dev, dev+optional, devOptional (ships, so not dev), optional and peer flags; bundled packages; public and private registries; scoped inside scoped; empty/number/null versions; v2 read from `packages`. 17 new tests, 9/9 planted bugs caught; 2026-12-12 (`feature/8-parser-edge-cases`)
- [x] 8.2 Cross-check package.json against lockfile and warn if out of date — same rules as `npm ci`: a declared package that isn't installed, or an installed version outside the declared range (npm's own `semver` library, so a changed range that still fits gives no warning); v2/v3 also name packages removed or moved since, and files from two different projects. Warnings don't stop the scan: the 202 returns them and the upload panel lists them with "run npm install, then upload both again". Real fixture `test-fixtures/npm-out-of-sync`, which `npm ci` also rejects. `semver` 7.8.6 added (no dependencies, no install scripts, published by npm). Backend 258, frontend 134 tests; 12/12 planted bugs caught; checked in the browser with the real database, 2026-12-12 (`feature/8-parser-edge-cases`)
- [x] 9.1 OSV `querybatch` client with chunking, 10 s timeout, retry with backoff — `backend/src/modules/osv/osv-client.ts`. Checked against the real API first: 1,000 queries per request is the limit (1,001 gets HTTP 400; not in OSV's documentation), a package with no advisories is `{}`. Batches of 1,000 one at a time, each name and version asked once, extra pages followed (at most 20 requests per batch), 10 s per request, 3 tries with 1 s and 2 s waits for 429/5xx/network/time-out/unreadable answers (400 not retried), answers checked with `zod`. A package without a usable answer comes back "not checked" with the reason, never as clean (D29). 22 tests plus one against the real API (`OSV_LIVE=1`); 20/20 planted bugs caught; backend 280 tests. Run on the fixtures against `api.osv.dev`: `lodash` 4.17.20 has 4 advisories. Scans don't call it yet (9.3), 2026-12-13 (`feature/9-osv-client`)
- [x] 9.2 Fetch full advisory records from `/v1/vulns/{id}` and cache them — `getVulnerability(id)` in the OSV client (same time limit and retries; id encoded; record checked with `zod`, other fields kept as sent) and `advisory-cache.ts`: a kept copy is used while OSV's `modified` date isn't newer, compared as times because the batch answer has microseconds and the record nanoseconds; each advisory fetched once, at most 5 at a time; an out-of-date copy is never used when OSV can't send the new one (D30). Kept in `vulnerabilities` with the whole record in a new JSONB `record` column (migration `20261214183422_vulnerability_record`). Real record fixture `test-fixtures/osv-records/`. 23 new tests (6 on a real database) plus a real-API test; 20/20 planted bugs caught; backend 303 tests. End to end on `npm-v1`: second run 1 request instead of 6, 558 ms instead of 1,424 ms, 2026-12-15 (`feature/9-osv-client`)
- [x] 9.3 Handle outages: mark scan partial and list unchecked packages — scan run `scan-runner.ts`: `PENDING` → `RUNNING` → OSV batch lookup → advisory records → `COMPLETED`, or `PARTIAL` when a package couldn't be checked or the upload skipped entries; no packages or an unexpected error → `FAILED` (safe message, details only in the log); a scan starts only once. Skipped entries and package.json warnings now kept on `Scan`, a reason per unchecked package on `Dependency`, shown by `GET /api/scans/:scanId/dependencies` (migration `20261214184954_scan_run_results`, D31). Not started after uploads until the matcher exists (D32). 17 new tests (8 on a real database); 18/18 planted bugs caught; backend 320 tests. End to end with real OSV and a simulated outage on the development database, 2026-12-15 (`feature/9-osv-client`)
- [x] 10.1 Semver range matcher for OSV affected ranges and events — `backend/src/modules/matcher/match-advisory.ts`, following the OSV spec's own evaluation (schema 1.9.3). Planned from 206 real npm advisories: reads every entry for the exact npm package name (one advisory listed `@babel/traverse` twice), `versions` lists, `SEMVER` and `ECOSYSTEM` ranges with `introduced`/`fixed`/`last_affected`, ranges with no fix, events in any order; versions ordered by SemVer 2.0 including pre-releases (`semver.satisfies` would miss `13.4.19-canary.1` below a fix in `13.4.20-canary.13`); `GIT` ranges skipped, withdrawn advisories never match. Says which range the version is in, written as npm writes ranges (`<4.17.21`, `>=1.4.1 <=1.4.2`, `*`). A version or range it can't compare gives "cannot tell" with the reason, never "not affected" (D33). 6 more real records in `test-fixtures/osv-records`; 24 tests; backend 344 tests, 2026-12-15 (`feature/10-matcher`)
- [x] 10.2 Extract fixed version and severity; show Unknown when missing — fixed version from the matcher: the highest fix among the ranges the installed version is in, none ("Not provided") when a range has no fix, ends at `last_affected`, or the version only matched a list. Severity (`matcher/severity.ts`): GitHub's reviewed label (MODERATE → MEDIUM), else the CVSS 3.0/3.1 base score from the vector (`matcher/cvss.ts`, FIRST's formula, checked against 10 published scores), else `UNKNOWN`; CVSS 4.0 vectors kept but not scored. Saved in `vulnerabilities.severity` and `cvssVector` whenever an advisory is saved; the 5 advisories already in the development database were re-saved once. On 80 real records, the computed group matched GitHub's label 57/57. Found and fixed while testing: a label or CVSS value such as "constructor" was read as a built-in JavaScript property (D34). 53 new tests (1 on a real database); backend 397 tests, 2026-12-15 (`feature/10-matcher`)
- [x] 10.3 Unit tests: vulnerable, boundary and patched versions — first compared the matcher with OSV's own version filter on 39 real package versions: of 280 (package, advisory) pairs OSV listed, 279 matched; the one miss was a real advisory written `introduced 13.0` (next, GHSA-3h52-269p-cp9r), which OSV reads as 13.0.0. Fixed (shortened versions padded with zeros) and found a second bug while adding boundary tests: `introduced` and `fixed` on the same version gave a different answer depending on their order (D35). Boundary tests added: pre-release of the fix (still affected), build metadata, pre-release of the introduced version (not affected), same-version events in both orders, two introduced in a row, a fix before anything was introduced, `introduced 0` listed last. After the fixes: 280/280 pairs, and at 275 fixed versions neither OSV nor DepGuard reports the advisory. Mutation check on the matcher, severity, CVSS and advisory store: 43/43 planted bugs caught (one gap closed with a test, one redundant condition removed). Fixture `GHSA-3h52-269p-cp9r.json`; 9 new tests; backend 406 tests, 2026-12-15 (`feature/10-matcher`)
- [x] 11.1 Save scan, dependency inventory and findings — done early with week 10 (D36). The scan and its packages were already saved on upload (7.1); now the scan run starts in the background after the 202, matches each advisory OSV lists against the installed version and saves one finding per (package, advisory) with its range and fixed version, in the transaction that finishes the scan. A finding whose record doesn't confirm OSV is kept without range or fix and logged; withdrawn advisories are left out. At server start, scans left `RUNNING` are queued again and every waiting scan runs, oldest first, one at a time. The project page shows "N findings" next to each finished scan, keeps green for a completed scan with none, and refreshes every 2 s while a scan is queued or running. 15 new backend tests (4 on a real database), 4 new frontend tests; 23/23 planted bugs caught. In the browser on the development database: `npm-basic` went Queued → "4 findings · Completed" without a reload (0.7 s); a scan set back to `RUNNING` ran again after a restart; the 2 scans uploaded earlier today were run at the restart (6 vite findings each), 2026-12-15 (`feature/10-matcher`)
- [x] 11.2 Scan history list and compare (new vs resolved findings) — history page `/projects/:projectId/history` (wireframe 8), reached from "Scan history" on the project page: every scan with status, findings, "since previous" (+new −resolved, "First scan", packages not checked) and packages; choosing a scan compares it with the finished scan before it: New and Resolved lists with severity, package@version, advisory id and the reason (new in the lockfile, changed to/from a version, same version so the advisory data changed, not checked before). A finding whose package the newer scan couldn't check is listed apart, never as resolved (D37). `GET /api/scans/:scanId/compare?with=` (400 bad `with`, 404 other project or user, 409 unfinished) and a new `GET /api/projects/:projectId/history`. Also fixed: the D36 finding count used the form-error colour, now neutral. Backend 448 (27 new, 4 on a real database), frontend 146 (8 new); 28/28 planted bugs caught (one test added for SemVer order); in the browser with real OSV: `npm-basic`, then the same lockfile with lodash 4.17.21 → "+0 new −2 resolved", both "Changed to 4.17.21", and the 2 advisories still open in 4.17.21 not counted, 2026-12-15 (`feature/11-scan-history`)

### Phase 3 — Interface and report (weeks 12–13)

- [ ] 12.1 Dashboard: summary tiles by severity, findings table, filters
- [ ] 12.2 Finding detail: advisory, affected range, fixed version, dependency path, source link
- [ ] 13.1 Remediation guidance and suggested upgrade command (never auto-modify)
- [ ] 13.2 Export report as CSV and PDF

### Phase 4 — Evaluate and ship (weeks 14–16)

- [ ] 14.1 Build controlled test set: vulnerable, patched, multiple, transitive, malformed, no-match
- [ ] 14.2 Record expected outcomes and measure coverage, false positives, scan time
- [ ] 14.3 Security tests: ownership, file validation, secrets, error handling
- [ ] 15.1 Deploy with Docker to a hosting platform
- [ ] 15.2 Short user test and feedback questionnaire
- [ ] 15.3 Fix issues found in testing
- [ ] 16.1 Finish thesis chapters 1–6 and appendix (reports, test evidence)
- [ ] 16.2 Screenshots and demo video
- [ ] 16.3 Presentation slides and rehearsal
- [ ] 16.4 Submit final package

## MVP definition of done

The MVP is ready for evaluation when all eleven items below are ticked (guide §19).

- [x] A user can sign in and manage their own projects
- [x] A user can upload valid npm dependency files
- [x] The parser extracts expected direct and transitive dependencies
- [ ] The scanner queries OSV successfully and handles API errors
- [ ] Affected versions are matched correctly against advisory data
- [ ] Findings show traceable source information and do not invent missing severity or fixed versions
- [ ] Scan history is saved and viewable
- [ ] A report can be exported
- [ ] Vulnerable, patched, transitive, malformed and no-match test cases have been evaluated
- [ ] Project ownership, file validation, secrets and error handling have been tested
- [ ] The thesis documents the design, implementation, test method, results and limitations
