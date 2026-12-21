# 13.2 Report Export Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A finished scan can be downloaded as a CSV or a PDF report from two buttons on its results page.

**Architecture:** A new store method gives one scan's report data (scan, findings with aliases and `remediation`, unchecked packages). Pure functions in `backend/src/modules/reports/` turn it into CSV text, or into a PDF content model that a small pdfkit renderer draws. `GET /api/scans/:scanId/report?format=csv|pdf` sends the file. The frontend fetches it and saves it through a temporary link.

**Tech Stack:** Express 5 + TypeScript + Prisma + Vitest (backend), pdfkit 0.21.0, React 19 + Testing Library (frontend).

**Spec:** `docs/superpowers/specs/2026-12-19-report-export-design.md`

## Global Constraints

- **Git.** The user commits. Each task ends by handing over its `git add` list, not by committing.
- **Report storage.** No migration, and no report files are written. The `Report` table stays unused (D47).
- **Dependencies.**
  - `pdfkit` is pinned at exactly `0.21.0`, with `@types/pdfkit` `0.17.7` as a dev dependency. No other new dependency.
  - The fonts are `Geist-Regular.ttf` and `Geist-Bold.ttf` from the `geist` npm package 1.10.0 (`dist/fonts/geist-sans/`), copied with its `LICENSE.txt` (OFL-1.1) into `backend/assets/fonts/`. Don't install `geist`, because it expects Next.js.
- **CSV format.**
  - Columns, in this order: `severity,package,version,direct,dev,advisory,aliases,summary,affected_range,fixed_version,path,suggested_fix,advisory_url`.
  - UTF-8 with a BOM (`﻿`), CRLF line ends, and RFC 4180 quoting (a cell with `"`, `,`, CR or LF is quoted, and `"` is doubled).
  - A missing value is an empty cell. `aliases` is joined with `; `, and `path` is `via` joined with ` > `.
- **CSV formula rule.** A cell starting with `=`, `+`, `-`, `@`, a tab or a CR gets a leading `'` before quoting. This applies to every cell, whatever the column.
- **Filename.** `depguard-<slug>-<yyyy-mm-dd>.<csv|pdf>`. The slug is the project name lowercased, with every run of characters outside `a-z0-9` turned into `-`, `-` trimmed at both ends, and at most 50 characters (trimmed again). It becomes `report` when nothing is left. The date is the scan's `createdAt` in UTC.
- **Response headers.**
  - `Content-Type: text/csv; charset=utf-8` or `application/pdf`.
  - `Content-Disposition: attachment; filename="<filename>"`.
  - `Cache-Control: no-store`.
- **Errors.**
  - **400:** `{ error: "Invalid input", details: [{ field: "format", message: "Use csv or pdf." }] }` when `format` is missing, given twice, or not exactly `csv` or `pdf`.
  - **404:** `{ error: "Not found" }`.
  - **409:** `{ error: "The report is available once the scan has finished (completed or partial)." }` for PENDING, RUNNING and FAILED.
- **Exact copy:** the strings in Task 2 and Task 3 are the report's wording.

## Review Focus

1. **Formula-like values.** A package or summary such as `=HYPERLINK("http://x","y")`, `+1`, `-2+3`, `@SUM(A1)` or a leading tab must open in a spreadsheet as text. Pinned in Task 2.
2. **Unsafe project names.** A name with quotes, a CR/LF, `/`, non-ASCII, or nothing usable (`"; x="`, `Café ☕`, `☕☕`) gives a safe header (`depguard-caf-…`, `depguard-report-…`). Pinned in Task 2, and in Task 4 through the header.
3. **Non-Latin text in the PDF.** A summary with CJK or emoji (`原型污染 😀`) must give a PDF, not a 500. Pinned in Task 3.
4. **Long reports.** A scan with 120 findings gives several pages, each with "Page N of M". Pinned in Task 3.
5. **Empty reports.** A scan with no findings gives a CSV with only the header row, and a PDF with "No known vulnerabilities were found in the checked packages." Pinned in Tasks 2 and 3.

---

### Task 1: Report data from the store

**Files:**
- Modify: `backend/src/modules/scans/scan-store.ts` (types and the `getReport` method on `ScanStore`)
- Modify: `backend/src/modules/scans/prisma-scan-store.ts`, `backend/src/test/memory-project-store.ts`
- Test: `backend/src/modules/scans/prisma-scan-results.db.test.ts`, `backend/src/modules/scans/scan-results.routes.test.ts` (memory store through its test helpers, or a new `scan-report.store.test.ts` beside it)

**Interfaces:**
- Consumes: `suggestFix(finding, shortestPath)` (D46), `pathsTo`, `compareFindings`.
- Produces (in `scan-store.ts`):
```ts
export interface ReportFinding extends FindingRow { aliases: string[]; remediation: Remediation }
export interface UncheckedPackage { name: string; version: string; reason: string }
export interface ScanReport { scan: ScanDetail; findings: ReportFinding[]; unchecked: UncheckedPackage[] }
// on ScanStore:
getReport(scanId: string, userId: string): Promise<ScanReport | null>;
```
- **Rules:**
  - Findings come in `compareFindings` order.
  - `remediation` is `suggestFix(row, shortestPath)`, where the shortest path is `pathsTo(path, graph, 1).paths[0]`, the same path `via` comes from.
  - `unchecked` lists the packages with an `uncheckedReason`, in `compareDependencies` order.
  - The method returns `null` when the scan isn't the user's.

- [ ] **Step 1: Write the failing tests.**
  - **DB test:** on the existing PARTIAL fixture scan, `getReport(scanId, alice)` gives:
    - `scan.status` `"PARTIAL"`;
    - the 4 findings in the same order as `listFindings`;
    - the qs finding with `remediation.kind` `"override"` and `parent: null` (no paths are recorded on this fixture);
    - `unchecked` equal to `[{ name: "ms", version: "2.0.0", reason: "OSV answered HTTP 503" }]`.
  - **DB test, ownership:** `getReport(scanId, bob)` and `getReport(randomUUID(), alice)` are `null`.
  - **Memory-store test:** after the npm-basic upload with the two findings used in `finding-detail.routes.test.ts`, ms has `aliases: ["CVE-2017-20162"]` and a scoped override under `debug`, and lodash has `remediation.command` `"npm install lodash@4.17.21"`.
- [ ] **Step 2: Run** `cd backend && npx vitest run src/modules/scans`. Expected: FAIL, `getReport` is not a function.
- [ ] **Step 3: Implement** `getReport` in both stores. In Prisma, use one query for the scan's findings (with `vulnerability.aliases`) and its dependencies, plus `getScan` for the totals.
- [ ] **Step 4: Run** `npx vitest run src/modules/scans` and `npx tsc --noEmit`. Expected: all pass with `depguard-db` up.
- [ ] **Step 5: Hand over:** `git add backend/src/modules/scans backend/src/test`.

### Task 2: CSV, suggested-fix text and filename

**Files:**
- Create: `backend/src/modules/reports/report-text.ts`, `backend/src/modules/reports/report-csv.ts`
- Test: `backend/src/modules/reports/report-text.test.ts`, `backend/src/modules/reports/report-csv.test.ts`

**Interfaces:**
- Consumes: `ScanReport`, `ReportFinding` (Task 1), `Remediation` (D46).
- Produces:
```ts
// report-text.ts
export function fixText(remediation: Remediation): string;
export function reportFilename(projectName: string, createdAt: Date, ext: "csv" | "pdf"): string;
export const SEVERITY_LABEL: Record<Severity, string>; // "Critical" … "Unknown"
// report-csv.ts
export function buildCsv(report: ScanReport): string;
```
- **`fixText`:**

  | Remediation | Text |
  | --- | --- |
  | upgrade with a command | the command |
  | upgrade with `command: null` | ``Upgrade ${packageName} to ${fixedVersion} or later`` |
  | override with an override | ``${override} in the root package.json, then npm install`` |
  | override with `override: null` | ``Upgrade ${packageName} to ${fixedVersion} or later`` |
  | none | `""` |

- **CSV row values:**
  - `severity` is the enum value (`CRITICAL`).
  - `direct` and `dev` are `true` or `false`.
  - `advisory` is `osvId`.
  - `advisory_url` is `https://osv.dev/vulnerability/<osvId>` (use `osvUrl`).

- [ ] **Step 1: Write the failing tests.**
  - **`fixText`:** one case per row of the table above, with the exact strings.
  - **`reportFilename`:**

    | Project name | createdAt | ext | Filename |
    | --- | --- | --- | --- |
    | `"shop-api"` | `2026-12-01T23:30:00Z` | `csv` | `depguard-shop-api-2026-12-01.csv` |
    | `'My "Shop" API\r\n/v2'` | | | `depguard-my-shop-api-v2-…` |
    | `"Café ☕"` | | | `depguard-caf-…` |
    | `"☕☕"` | | | `depguard-report-…` |
    | 80 × `"a"` | | | a slug of 50 `a`s |
  - **`buildCsv`, layout:**
    - The text starts with the BOM and then the exact header line.
    - Rows are separated by `\r\n`.
    - A finding with no summary, range or fix gives empty cells, never `null` or `N/A`.
  - **`buildCsv`, quoting:** a summary `He said "hi", then\nleft` becomes `"He said ""hi"", then\nleft"`.
  - **`buildCsv`, formula rule:** `=HYPERLINK("http://x","y")` (as a package name), `+1`, `-2+3`, `@SUM(A1)` and `\tx` (as summaries) each come out starting with `'`. The quoted cell is `"'=HYPERLINK(""http://x"",""y"")"`.
  - **`buildCsv`, ms row:** the ms finding from Task 1 gives `path` `debug > ms`, `aliases` `CVE-2017-20162`, and `suggested_fix` starting with `"overrides": { "debug"`, quoted.
  - **`buildCsv`, no findings:** a report with no findings is exactly the BOM plus the header plus `\r\n`.
- [ ] **Step 2: Run** `npx vitest run src/modules/reports`. Expected: FAIL, the module is not found.
- [ ] **Step 3: Implement** the three functions. They are pure, with no I/O.
- [ ] **Step 4: Run the same command.** Expected: all pass.
- [ ] **Step 5: Hand over:** `git add backend/src/modules/reports`.

### Task 3: PDF content and renderer

**Files:**
- Create: `backend/src/modules/reports/report-content.ts`, `backend/src/modules/reports/report-pdf.ts`, `backend/assets/fonts/Geist-Regular.ttf`, `Geist-Bold.ttf`, `LICENSE.txt`
- Modify: `backend/package.json` (`pdfkit` `0.21.0`, dev `@types/pdfkit` `0.17.7`)
- Test: `backend/src/modules/reports/report-content.test.ts`, `backend/src/modules/reports/report-pdf.test.ts`

**Interfaces:**
- Consumes: `ScanReport` (Task 1), `fixText` and `SEVERITY_LABEL` (Task 2).
- Produces:
```ts
// report-content.ts
export interface ReportRow { severity: string; pkg: string; kind: string; advisory: string; range: string; fixed: string; fix: string }
export interface ReportContent {
  title: string; scanLine: string; packagesLine: string; source: string;
  totals: { label: string; count: number }[]; rows: ReportRow[]; empty: string | null;
  unchecked: string[]; footer: string;
}
export function reportContent(report: ScanReport): ReportContent;
// report-pdf.ts
export function renderPdf(content: ReportContent, options?: { compress?: boolean }): Promise<Buffer>; // compress defaults to true; tests pass false
```
- **Exact copy:**

  | Field | Text |
  | --- | --- |
  | `title` | ``Security report: ${projectName}`` |
  | `scanLine` | ``Scan of ${d MMM yyyy, HH:mm} UTC · ${sourceFileName} · ${Completed \| Partial: some packages were not checked}`` (e.g. `Scan of 1 Dec 2026, 14:32 UTC`) |
  | `packagesLine` | ``${total} packages scanned (${direct} direct), ${unchecked} not checked, ${skipped} skipped`` |
  | `source` | `Advisory data from OSV, fetched at scan time.` |
  | `totals` | the five labels Critical, High, Medium, Low, Unknown with their counts |
  | `empty` | `No known vulnerabilities were found in the checked packages.` when there are no findings, else `null` |
  | `footer` | `Known, published vulnerabilities only. Severity and fixed versions are as stated by each advisory; "Not provided" means the advisory has none.` |

- **Each row:**
  - `severity` is the label.
  - `pkg` is `name@version`.
  - `kind` is `Direct` or `Transitive`, plus `, dev only` for a dev package.
  - `advisory` is the osvId, plus ` (alias, alias)` when there are aliases.
  - `range` is the range or `Not given`.
  - `fixed` is the fixed version or `Not provided`.
  - `fix` is `fixText`.
- **`unchecked`:** one entry per package, ``${name}@${version}: ${reason}``.
- **Renderer:**
  - The PDF is A4 with `bufferPages: true`, and its `info.Title` is the title.
  - Both Geist fonts are registered from `new URL("../../../assets/fonts/…", import.meta.url)`, which works from `src/` and `dist/`.
  - Findings are drawn as a table whose header repeats on each page.
  - The footer and ``Page ${n} of ${m}`` go on every page after layout.
  - Missing glyphs must not throw.

- [ ] **Step 1: Write the failing tests.**
  - **`reportContent`, exact copy:** on a PARTIAL report with one transitive dev finding with aliases and one finding without range or fix, every field above equals the exact copy. This includes `Not given`, `Not provided`, `Transitive, dev only` and the unchecked line.
  - **`reportContent`, empty report:** `empty` is set and `rows` is `[]`.
  - **`renderPdf`, valid file:** the buffer starts with `%PDF-` and contains `%%EOF`.
  - **`renderPdf`, page count:** 120 rows, with `{ compress: false }`, give more than one page. Count the matches of `/\/Type \/Page\b(?!s)/g`.
  - **`renderPdf`, non-Latin text:** a row with `原型污染 😀` resolves.
  - **`renderPdf`, empty content:** content with `empty` set resolves.
- [ ] **Step 2: Run** `npx vitest run src/modules/reports`. Expected: the new tests FAIL.
- [ ] **Step 3: Install** `npm install --save-exact pdfkit@0.21.0` and `npm install -D --save-exact @types/pdfkit@0.17.7`. **Copy** the fonts: `npm pack geist@1.10.0` in the scratchpad, extract it, and copy the two TTFs and `LICENSE.txt`.
- [ ] **Step 4: Implement** `reportContent`, then `renderPdf`.
- [ ] **Step 5: Run** `npx vitest run src/modules/reports` and `npx tsc --noEmit`. Expected: all pass.
- [ ] **Step 6: Hand over:** `git add backend/package.json backend/package-lock.json backend/assets backend/src/modules/reports`.

### Task 4: `GET /api/scans/:scanId/report`

**Files:**
- Modify: `backend/src/modules/scans/scans.routes.ts`
- Test: `backend/src/modules/scans/scan-report.routes.test.ts` (new, in the style of `scan-again.routes.test.ts`)

**Interfaces:**
- Consumes: `store.getReport` (Task 1), `buildCsv` and `reportFilename` (Task 2), `reportContent` and `renderPdf` (Task 3).
- Order: session (401), then `owned` (404), then format (400), then `getReport` (404 if gone since the check), then status (409), then the file.

- [ ] **Step 1: Write the failing tests.**
  - **401 and 404:** a request without a session gives 401. Bob asking for Alice's scan, an unknown UUID or a non-UUID gives 404 `{ error: "Not found" }`.
  - **400:** a missing `format`, `format=xml`, `format=PDF` and `format=csv&format=pdf` each give 400 with the exact body.
  - **409:** a PENDING scan (just uploaded) and a FAILED scan (`finishScan` with `FAILED`) each give 409 with the exact message.
  - **CSV:** on the finished npm-basic scan, `format=csv` gives 200 with `text/csv; charset=utf-8`, `Cache-Control: no-store`, a `Content-Disposition` ending in `.csv"`, and a body that is the BOM, the header line and 2 finding rows, each ending in CRLF.
  - **PDF:** `format=pdf` gives 200 with `application/pdf` and a body starting with `%PDF-`.
  - **Filename:** a project named `Café "API"` gives `filename="depguard-caf-api-<date>.csv"`.
- [ ] **Step 2: Run** `npx vitest run src/modules/scans/scan-report.routes.test.ts`. Expected: FAIL (404 for every route).
- [ ] **Step 3: Implement** the route.
- [ ] **Step 4: Run** the full backend suite `npx vitest run`, then `npx tsc --noEmit`. Expected: all pass with the DB up.
- [ ] **Step 5: Hand over:** `git add backend/src/modules/scans`.

### Task 5: Download buttons and landing feature

**Files:**
- Modify: `frontend/src/api/projects.ts` (`downloadReport`)
- Create: `frontend/src/lib/save-file.ts` (or wherever small helpers live: check `src/` first)
- Modify: `frontend/src/pages/ScanPage.tsx`, `frontend/src/test/fake-server.ts` (default route `GET /api/scans/:id/report`), `frontend/src/pages/LandingPage.tsx` (`FEATURES`)
- Test: `frontend/src/pages/report-download.test.tsx` (new), `frontend/src/api/projects.test.ts`, `frontend/src/pages/landing.test.tsx`

**Interfaces:**
- Consumes: the endpoint from Task 4.
- Produces:
```ts
export type ReportFormat = 'csv' | 'pdf'
export function downloadReport(scanId: string, format: ReportFormat, fetchImpl?: typeof fetch): Promise<ApiResult<{ blob: Blob; filename: string }>>
export function saveFile(blob: Blob, filename: string): void
```
- `filename` comes from the `filename="…"` part of `Content-Disposition`, or `depguard-report.<format>` when that part is missing.
- Errors map like `request`: 401 is `signed-out`, 404 is `not-found`, 409 is `conflict`, and anything else (or a network error) is `unavailable`.
- **Buttons:**
  - "Download PDF" and "Download CSV" use `secondaryButton`, in the results action row before "New scan".
  - They are shown only when the status is `COMPLETED` or `PARTIAL`.
  - The clicked button reads "Preparing…" and both are disabled while it waits.
- **Errors:** they show in a `FormAlert` titled "Couldn't download the report." with these messages:

  | Failure | Message |
  | --- | --- |
  | not-found | `This scan no longer exists.` |
  | conflict | `The report is available once the scan has finished.` |
  | unavailable | `Can't download the report. Check your connection and try again.` |
  | signed-out | calls `sessionEnded()` |

- **Landing feature:** `{ title: 'CSV and PDF export', text: 'Download a scan as a PDF to share or attach to a review, or as a CSV for spreadsheets.' }`, with an existing icon or a new `download` icon in the same style.

- [ ] **Step 1: Write the failing tests.**
  - **Buttons shown:** both buttons on a completed scan and on a partial scan. Neither on a running scan or a failed scan.
  - **PDF download:**
    - Stub `URL.createObjectURL` and `revokeObjectURL`, and spy on `HTMLAnchorElement.prototype.click`.
    - Clicking "Download PDF" sends `GET /api/scans/<id>/report?format=pdf`.
    - The link's `download` is the server's filename. The object URL is revoked.
  - **Waiting:** "Preparing…" shows while the answer is held, and a second click sends nothing.
  - **409:** shows the conflict message.
  - **401:** returns to sign-in.
  - **API unit tests:** `downloadReport` reads the filename, and uses the fallback without the header.
  - **Landing:** the "CSV and PDF export" heading is present.
- [ ] **Step 2: Run** `cd frontend && npx vitest run src/pages/report-download.test.tsx src/api src/pages/landing.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run`, `npx tsc -b`, `npx oxlint`. Expected: all pass and clean.
- [ ] **Step 5: Hand over:** `git add frontend/src`.

### Task 6: Docs

**Files:**
- Modify:
  - `docs/project_20_dependency_vulnerability_dashboard_guide.md`:
    - the §15 report row gets *(implemented, 13.2, D47)*;
    - the §10 `Report` row notes it is unused (D47);
    - new D47: built on request with no stored files, pdfkit and Geist, the CSV formula rule, approach B over wireframe 9;
    - the open decision "Report PDF library" is closed.
  - `docs/Project 20 Progress Tracker.md`: tick 13.2 with evidence.
  - `docs/wireframes/README.md`: rows 6, 9 and 1 updated (built as two buttons, no export page; landing lists export).
  - `docs/reports/daily/P20-Daily-2026-12-19.md`: add 13.2, with the dependency added and its `npm audit` result.

- [ ] **Step 1: Run** `cd backend && npm audit --omit=dev` and note the result. Expected: only the known `effect` advisories (D18), and nothing from pdfkit.
- [ ] **Step 2: Write the docs** from real test counts.
- [ ] **Step 3: Hand over:** the `git add docs` list and a commit message, `feat(reports): CSV and PDF report export (step 13.2, D47)`, with no attribution lines.
