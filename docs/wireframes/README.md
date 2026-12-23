# DepGuard Scanner — UI wireframes

Tracker step **4.1**, created 2026-12-01. Nine screens in the order a developer uses them, all showing the same sample project (`shop-api`).

**How to view**

- **On GitHub:** the screenshots below. GitHub shows `.html` files as source code, so use the PNGs there.
- **Interactive, with light/dark switch:** open [`index.html`](index.html) in a browser (double-click it locally). Each screen has a notes column with its route, API endpoint, states and open questions.

## Screens

| # | Screen | Route | API (guide §15) | Built in |
| --- | --- | --- | --- | --- |
| 1 | [Landing page](#1-landing-page) | `/`, `/sample` | none (static) | Week 12 (optional) |
| 2 | [Sign in / sign up](#2-sign-in-and-sign-up) | `/sign-in`, `/sign-up` | `POST /api/auth/login`, `POST /api/auth/register`, `GET /api/auth/me` | Week 5 (5.1, 5.2) |
| 3 | [First project (empty state)](#3-first-project) | `/projects` | `GET /api/projects`, `POST /api/projects` | Week 6 (6.1) |
| 4 | [Project page and upload](#4-project-page-and-upload) | `/projects/:projectId` | `GET /api/projects/:id`, `POST /api/projects/:id/scans` | Week 6 (6.2, 6.3) |
| 5 | [Scan in progress](#5-scan-in-progress) | `/scans/:scanId` (while running) | `GET /api/scans/:id` (poll every 2 s) | Weeks 9–11 |
| 6 | [Results dashboard](#6-results-dashboard) | `/scans/:scanId` | `GET /api/scans/:id`, `/findings`, `/dependencies` | Week 12 (12.1) |
| 7 | [Finding detail](#7-finding-detail) | `/scans/:scanId?finding=…` | `GET /api/findings/:findingId` | Weeks 12–13 (12.2, 13.1) |
| 8 | [Scan history](#8-scan-history) | `/projects/:projectId/history` | `GET /api/projects/:id`, `GET /api/scans/:id/compare?with=` | Week 11 (11.2) |
| 9 | [Export report](#9-export-report) | `/scans/:scanId/export` (not built: two download buttons on screen 6, D47) | `GET /api/scans/:id/report?format=pdf\|csv` | Built 2026-12-19 (13.2) |

## Design rules

| Rule | Why |
| --- | --- |
| Severity has its own colour scale (Critical crimson, High orange, Medium ochre, Low sage, Unknown grey with a dashed outline). The brand colour (cobalt) is never used for severity. | A button or link must never look like a finding. Unknown looks different from Low because it means "not provided", not "not serious". |
| Package names, versions, advisory ids and dependency paths use a monospace font (Martian Mono). Everything else uses Hanken Grotesk. | Versions such as `4.17.20` vs `4.17.21` must be easy to compare. |
| Severity, CVSS and fixed version come only from the advisory. Missing values show "Unknown" / "Not provided". | Guide §11 and decision D3. |
| Findings sort by severity, then direct before transitive, then name. There is no invented risk score. | Guide §11. |
| Every error says what happened and how to fix it. | The upload messages reuse the parser's errors from step 3.4. |
| Light and dark mode; desktop first, and every screen reflows on a 390 px phone. | Brief. |

## Changes from the original brief

| Brief said | Wireframe shows | Reason |
| --- | --- | --- |
| Product name "DeepScan" | DepGuard | Project name |
| Upload `package.json` and `package-lock.json` | Lockfile required, `package.json` optional | API §15 |
| Scan steps include "validate" | Validate is already done when the progress screen opens | Files that fail validation get a 400 and never create a scan (guide §10) |
| Suggested upgrade command for every finding | A command for direct packages; "upgrade the parent or add an `overrides` entry" for transitive ones | `npm install qs@6.7.3` doesn't replace a `qs` that `express` installs |

## Built differently from the wireframes

| Screen | Wireframe shows | Built | Reason |
| --- | --- | --- | --- |
| 2 Sign in | "Continue with GitHub" button and "or" divider | Removed at first (D15); built in 13.3 (D48), shown only when the server has a GitHub OAuth app; also on sign-up | Guide D15, D48 |
| 2 Sign in, 401 | Password field marked red | No field marked; only the message box | The message must not suggest which field is wrong (guide D16) |
| 2 Sign up | "At least 12 characters." | "At least 8 characters." | Matches the API rule (8–128, guide §15). The error replaces the hint, so the rule is not shown twice |
| 3 Header | Initials only | Initials and a "Sign out" button | Sign-out needed a place before the account menu exists |
| 5 and 6 | Progress at `/scans/:scanId/progress` with live steps; results at `/scans/:scanId` | One route, `/scans/:scanId`: status while queued or running, results once finished | Guide D38 |
| 6 Results | "Comes from" with the dependency chain; "Export report" button | The chain since 12.2 ("Direct", or e.g. "debug › ms"; "Transitive" for scans from before 12.2); an "Export report" menu (PDF or CSV) since 13.2 | Guide D40, D41, D47 |
| 6 Results, phone | A separate list | The same table, its rows stacked as cards below 768 px, so each finding is in the page once | Screen readers and tests read one list |
| 1 Landing | Sample with made-up dates and counts (142 packages, 11 findings); "CSV and PDF export" under What you get | A real scan of `test-fixtures/npm-sample` (54 packages, 23 findings); "CSV and PDF export" listed since 13.2 was built, "Fixed-version guidance" mentions the dependency paths | Guide D43 |
| 9 Export | A separate export page with PDF/CSV choice, "Include" options and a preview | One "Export report" menu on the results page (PDF or CSV), fixed contents (summary, findings with fixes; no package list) | Guide D47: the guide fixes the contents, so options and a preview would double the work |
| 7 Finding detail | `?finding=qs-GHSA-…` (name and advisory); "Suggested fix" box | `?finding=<finding id>` (unique even for two copies of a package); the suggested fix is built (13.1, D46): an upgrade command, or an `overrides` entry naming the parent for a transitive package, as text only; the advisory's own links are listed under "More about this advisory" | Guide D42 |

## Open decisions found while designing

These also appear in guide Appendix A, under open decisions.

| Decision | Options | Decide by |
| --- | --- | --- |
| "Continue with GitHub" sign-in | **Decided 2026-12-07: dropped for the MVP** (guide D15). **Reopened and built 2026-12-19** (guide D48, tracker 13.3): the button and divider are on sign-in and sign-up when GitHub is set up | — |
| Scan a GitHub repository | **Added and built 2026-12-21** (guide D49, tracker 13.4), not in the wireframes: screen 4 gets "Upload files" and "From GitHub" tabs; "From GitHub" has a repo link and branch, "Find lockfiles", a lockfile choice and "Scan", plus "Your repos" once GitHub is connected | — |
| Scan a repo from the Projects page | **Added and built 2026-12-22** (guide D50, tracker 13.5), not in the wireframes: screen 3 gets "Scan a repo" next to "+ New project" (a dialog with "Your repos" or "Connect GitHub", and a pasted link), and a card linked to a repo shows `owner/repo · branch` and "Scan now". Mockup reviewed as a claude.ai artifact ("DepGuard Scan a Repo"). 13.6: the sidebar gets "Scan a repo" under *Workspace*, and the user card a GitHub line (`@login` or "Connect GitHub") | — |
| Live scan steps on screen 5 | **Decided 2026-12-15: status only** (guide D38) | — |
| "Scan again" | **Decided 2026-12-15: re-check an earlier scan's saved packages** against today's OSV data (guide D39, tracker 12.4). Built 2026-12-18: a dark "Scan again" button on the results page and on a failed scan | — |
| Dependency path ("Comes from") | **Decided 2026-12-15: the parser records who requires each package** (guide D40), at the start of 12.2 | — |

## Sample data

The advisories are real GitHub/OSV ids for these package versions (e.g. lodash 4.17.20 → GHSA-35jh-r3h4-6jhm, High, fixed in 4.17.21). The scan dates, counts and history are made up for the wireframe. Re-check every id, severity and fixed version against OSV before reusing them in the test set (step 14.1).

## 1. Landing page

![Landing page](screens/01-landing.png)

## 2. Sign in and sign up

![Sign in and sign up, with error states](screens/02-sign-in.png)

## 3. First project

![First project empty state](screens/03-first-project.png)

## 4. Project page and upload

![Project page with upload and inline validation error](screens/04-upload.png)

## 5. Scan in progress

![Scan in progress, retrying, partial and failed states](screens/05-scan-progress.png)

## 6. Results dashboard

![Results dashboard, desktop and phone](screens/06-results.png)

## 7. Finding detail

![Finding detail side panel](screens/07-finding-detail.png)

## 8. Scan history

![Scan history with new and resolved findings](screens/08-history.png)

## 9. Export report

![Export report with PDF and CSV preview](screens/09-export.png)
