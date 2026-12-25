# Evaluation measurements, 2026-12-25

Made by `npm run eval:measure` (tracker 14.2, guide §14). Don't edit the numbers by hand: run it again. The raw data is in the `.json` file with the same name.

| | |
| --- | --- |
| Measured | 2026-12-25T07:33:17.132Z |
| DepGuard version | 0119d26 |
| Machine | 13th Gen Intel(R) Core(TM) i7-13650HX, 16 GB memory, Windows_NT 10.0.26300, Node v26.4.0 |
| Advisory data | Live OSV (api.osv.dev): 364 requests, 0 failed (DepGuard tries up to 3 times) |
| Database | Local PostgreSQL test database in Docker |

## Detection

| Measure | Result |
| --- | --- |
| Expected findings that were found (coverage) | 16 of 16 (100%) |
| Findings that were not expected | 0 |
| Advisories that must not be reported, but were | 0 of 7 |
| Broken files refused for the right reason | 2 of 2 |

| Project | Expected | Found | Not expected | As expected |
| --- | --- | --- | --- | --- |
| `cut-off` | Refused | Refused | – | Yes |
| `git-dependency` | 1 | 1 | 0 | Yes |
| `multiple` | 8 | 8 | 0 | Yes |
| `no-fix` | 1 | 1 | 0 | Yes |
| `no-match` | 0 | 0 | 0 | Yes |
| `no-packages` | Refused | Refused | – | Yes |
| `partly-patched` | 2 | 2 | 0 | Yes |
| `patched` | 0 | 0 | 0 | Yes |
| `transitive` | 1 | 1 | 0 | Yes |
| `vulnerable` | 3 | 3 | 0 | Yes |

### Differences from the expected answers

None.

## Scan time

| Lockfile | Packages | Findings | Scan | Runs | Median | Fastest | Slowest |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `vulnerable` (small) | 6 | 3 | First | 10 | 0.76 s | 0.70 s | 4.95 s |
| `vulnerable` (small) | 6 | 3 | Repeat | 10 | 0.42 s | 0.41 s | 0.97 s |
| `npm-sample` (Express API) | 54 | 23 | First | 10 | 2.12 s | 1.97 s | 6.49 s |
| `npm-sample` (Express API) | 54 | 23 | Repeat | 10 | 0.50 s | 0.44 s | 0.77 s |
| DepGuard's own backend | 404 | 2 | First | 10 | 1.26 s | 1.11 s | 1.88 s |
| DepGuard's own backend | 404 | 2 | Repeat | 10 | 0.78 s | 0.70 s | 1.64 s |

Runs left out because OSV gave no answer for some package: 0.

## How it was measured

- **Coverage** = expected findings found ÷ expected findings. A finding is one (package, version, advisory). Severity and fixed version are compared too, and listed above when they differ.
- **Expected answers** were written from GitHub's advisory database before the run, never from DepGuard (`test-fixtures/evaluation/README.md`).
- **Scan time** runs from reading the two files to the finished scan in the database, one scan at a time. A *first* scan fetches every advisory record from OSV; a *repeat* scan uses the records already kept in the database. The sizes take turns, after the detection scans, so the program and the connection to OSV are already warmed up.

## Limits

- The set is small and hand-picked, so these are counts for this set, not a general score for every npm project.
- OSV's npm data comes from GitHub: this shows that DepGuard reads and matches published advisories, not that every vulnerability is published.
- Times depend on this machine, its internet connection and OSV at that moment. The upload itself and the page's 2-second refresh aren't included.
