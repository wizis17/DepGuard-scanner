# 13.2 Report export — short design

Approved 2026-12-19 (approach B). Tracker step 13.2, guide §9 step 10 and §15, use case UC8, wireframe 9.

## Intent

After a scan, a developer wants to share the results with their team or attach them to a review, outside DepGuard. They download the scan as a PDF (to read and attach) or a CSV (one row per finding, for spreadsheets and other tools).

## Goals

- Two buttons on the results page of a finished scan: "Download PDF" and "Download CSV".
- `GET /api/scans/:scanId/report?format=csv|pdf` returns the file. It returns 400 for a missing or bad format, 404 for another user's scan or an unknown id (same answer, guide §15), and 409 while the scan is queued or running, or when it failed.
- The report says plainly when severity, a range or a fixed version is missing (guide §9 step 10, D3). It never guesses.
- The suggested fix comes from the same `suggestFix` as the panel (D46).

## Non-goals

- The wireframe 9 export page, with its "Include" options and preview (approach A, not picked).
- The full package list in the PDF.
- Export on `/sample`, which has no backend.
- Saving report files. Each report is built when it is asked for.

## Anti-goals

- **A CSV cell that runs as a formula.** Package names come from the uploaded lockfile and summaries from OSV. A cell starting with `=`, `+`, `-`, `@`, a tab or a carriage return gets a leading `'` (the OWASP rule). This applies only to the CSV, and the PDF shows text as given.
- **A filename header built from raw input.** The project name is user input, so only `a-z`, `0-9` and `-` from it are used.

## Approaches

1. **Wireframe 9 as drawn.** A separate `/scans/:id/export` page with format choice, "Include" options and a preview. This is about twice the frontend work, and the API needs options.
2. **Two download buttons on the results page, fixed contents (picked).** The report contents are already set by the guide: scan details, findings and fix notes. This drops the preview and the package-list option.

The PDF library was an open decision. Three options were considered:
- **pdfkit (picked).** It is pure JavaScript, draws on the server and streams. It is small, with no headless browser.
- **Headless Chromium printing an HTML page.** It renders well, but it is a ~150 MB browser on the server.
- **Browser print.** The API couldn't return a PDF.

## The design

- **Data.** Everything is already stored, so there is no migration. The guide's `Report` table (which has `filePath`) stays unused, and D47 records this. A store method gives one scan's report data in one call: the scan, and each finding with its aliases, summary, range, fix, shortest path and `remediation`, in the results table's order (`compareFindings`). For a partial scan it also gives the unchecked packages with their reasons.
- **CSV.** UTF-8 with a BOM, so Excel reads it as UTF-8. It is quoted per RFC 4180.
  - **Columns:** `severity,package,version,direct,dev,advisory,aliases,summary,affected_range,fixed_version,path,suggested_fix,advisory_url`.
  - **Cell values:** `aliases` is joined with `; `. `path` is the shortest path's package names joined with ` > `. A missing value is an empty cell (wireframe 9).
  - **Suggested fix text:**
    - A command when there is one.
    - The override followed by `then npm install`.
    - `Upgrade to X or later` when there is no command.
    - Empty for `none`.
- **PDF.** A4, with an embedded font.
  - **Title:** "Security report: <project>".
  - **Scan line:** scan date and time, file name, packages scanned (direct, unchecked and skipped counts), and "Advisory data from OSV, fetched at scan time".
  - **Severity totals.**
  - **Findings table:** severity, package@version, direct or transitive (and dev), advisory id with aliases, affected range, fixed version ("Not provided" when there is none) and suggested fix.
  - **Partial scan:** a "Not checked" list with reasons.
  - **No findings:** "No known vulnerabilities were found in the checked packages."
  - **Footer on each page:** the wireframe's note ("Known, published vulnerabilities only. Severity and fixed versions are as stated by each advisory…") and "Page N of M".
- **Response.**
  - **Headers:** `Content-Type` is `text/csv; charset=utf-8` or `application/pdf`, with `Content-Disposition: attachment; filename="depguard-<project>-<yyyy-mm-dd>.<ext>"`.
  - **Filename:** the project part is the slug of the name, or `report` when nothing is left. The date is the scan's creation date in UTC.
- **Frontend.**
  - **Buttons:** both sit next to "Scan again" on a completed or partial scan, quiet style. They are not shown while the scan is running or when it failed.
  - **Download:** each button fetches the file and saves it through a temporary link, so errors show on the page like the other actions do. The button reads "Preparing…" while it waits. A signed-out session goes to sign-in, as elsewhere.
- **Landing page.** "CSV and PDF export" joins the feature list, because it is now built (D45).
- **Docs.** Guide §15 row, D47 (no stored files, pdfkit, CSV formula rule, approach B), tracker 13.2, wireframes README row 9, open decision "Report PDF library" closed.

## Left to the builder

- **Font.** Pick a free (OFL) font file shipped with the backend. A character the font lacks must not break the PDF.
- **Layout.** Exact PDF layout and column widths, within the content above.
