# 14.1 Controlled test set: short design

Approved 2026-12-23 (option C). Tracker step 14.1, guide §14 and objective 7.

## Intent

The thesis has to show that the scanner gives right answers, not only that it runs. That needs small npm projects whose right answer is known before DepGuard sees them.

## Goals

- Ten small projects in `test-fixtures/evaluation/`, covering the guide's six kinds: vulnerable, patched, multiple, transitive, malformed or incomplete, no match. Two more kinds were added: *partly patched* and *no fix*.
- Each has an `expected.json`, written from GitHub's advisory database and never from DepGuard's or OSV's output. I check each line by hand before the numbers are used in the thesis.
- An expected finding is one (package, version, advisory), with its severity, fixed version and the way it gets in. "Patched" is always said about a named advisory: `lodash` 4.17.21 fixes CVE-2021-23337 but has two later advisories.
- `notAffected` lists the advisories DepGuard must not report, with the reason (`fixed` or `withdrawn`). These are the false-positive cases.
- OSV's answers are saved with the set, so CI gives the same result every day.

## Non-goals

- Coverage, false-positive rate, scan time and the dated live run: 14.2, using the same loader.
- Security tests: 14.3. No change to the app itself.

## Approaches

| Approach | Trade-off |
| --- | --- |
| A. Live OSV only | Real, but new advisories change the result from week to week |
| B. Saved answers only | Repeatable, but doesn't show the real service works |
| **C. Both (chosen)** | Saved answers for CI (this step), a dated live run for the thesis (14.2); differences are reported as data changes |

## How it is counted

- By advisory id, as OSV and DepGuard do. Two advisories that name each other as aliases count as two.
- The affected range isn't compared as text: GitHub writes `<= 4.17.23` where OSV has "fixed in 4.18.0". The advisory, severity and fixed version are compared.

## Limits to state in the thesis

- OSV gets its npm advisories from GitHub, so GitHub isn't a fully separate source. The test shows that DepGuard reads and matches published data correctly, not that the data is complete.
- The set is small and hand-picked. It gives counts, not a general accuracy figure (guide §14).
