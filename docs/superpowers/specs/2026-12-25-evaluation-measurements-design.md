# 14.2 Evaluation measurements: short design

Approved 2026-12-25 (option A). Tracker step 14.2, guide §14.

## Intent

The thesis needs dated numbers for detection coverage, false positives and scan time, from a run that anyone can repeat with one command.

## Goals

- `npm run eval:measure` (in `backend/`) runs the ten projects of 14.1 and the timed scans through DepGuard's real file checks, parser, OSV client, matcher, scan run and database stores, against **live OSV** and the local Docker **test database**.
- **Coverage** = expected findings found ÷ expected findings.
- **False positives** = findings that aren't in the expected answers, and how many of the listed "must not report" advisories were reported.
- **Scan time** = from reading the files to the finished scan in the database, for about 6, 54 and 404 packages, 10 runs each, one at a time. "First scan" fetches every advisory record; "repeat scan" uses the records already kept. Median, fastest and slowest are given.
- A dated page and the raw data in `docs/evaluation/`. An earlier result is never overwritten.

## Rules

- Results are counts, never "accuracy": the set is small and hand-picked (guide §14).
- OSV down for a package: the run is **incomplete**. Its findings are "not measured", not "missed", no coverage is given, and a timed run with an unchecked package is left out.
- OSV's data changed: the differences are listed with the advisory's publication date. The expected answers are never changed by the command.
- The command only accepts a database whose name ends in `_test` or `_ci`, and removes the account, scans and advisories it added.

## Non-goals

- Changes to the app; security tests (14.3); the user test (15.2). No hosting: everything runs on local Docker.

## Approaches

| Approach | Trade-off |
| --- | --- |
| **A. One command on the real scan code, live OSV and test database (chosen)** | Repeatable, includes the database; leaves out the browser and HTTP |
| B. Through the running website | The page refreshes every 2 s, so times would be less exact |
| C. In memory only, as in 14.1 | Simplest, but the times leave out the database |

## Limits to state in the thesis

- Times depend on the machine, the internet connection and OSV that day. The upload itself and the page's 2 s refresh aren't included.
- OSV's npm data comes from GitHub, so coverage is against published advisories, not against every real vulnerability.
- Dependency paths are checked by 14.1 on every test run, not here.
