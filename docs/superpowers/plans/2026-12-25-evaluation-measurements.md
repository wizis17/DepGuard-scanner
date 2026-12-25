# 14.2 Evaluation Measurements Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One command that measures coverage, false positives and scan time, and saves a dated result.

**Architecture:** `evaluation-score.ts` is pure (compare, count, summarise, write the page). `evaluation-scan.ts` runs one scan through the real code and the test database. `scripts/measure-evaluation.ts` joins them with live OSV and saves the result.

**Tech Stack:** TypeScript, tsx, Prisma, Vitest. No new packages, no migration.

**Spec:** `docs/superpowers/specs/2026-12-25-evaluation-measurements-design.md`

## Global Constraints

- No app code changes. The user does all Git. *(One exception while building: the full test runs showed that saving a scan gave up after 5 s; the limit is now 30 s, see the 25 Dec daily report.)*
- Only the test database (`testDatabaseUrl()`); remove what was added.
- `expected.json` files are never written.

## Review Focus

1. OSV doesn't answer for a package with an expected finding: "not measured", never "missed", and no coverage figure. Tasks 1 and 2.
2. OSV lists a new advisory: shown as unexpected with its publication date. Task 1.
3. Right advisory, wrong severity or fixed version: listed as a difference. Task 1.
4. A second run on the same day keeps the first result. Task 3.
5. A failure halfway still removes the account and its scans. Task 2.

### Task 1: Scoring and the results page

**Files:** Create `backend/src/test/evaluation-score.ts`; Test `backend/src/test/evaluation-score.test.ts`

**Interfaces (produces):**
```ts
type ScanOutcome = { rejected: FieldProblem[] } | { packages: number; status: string; findings: ReportedFinding[]; unchecked: string[] }
scoreCase(c: Pick<EvaluationCase, "name" | "expected">, outcome: ScanOutcome): CaseScore
totals(scores: CaseScore[]): Totals
summarizeTimes(ms: number[]): { runs: number; median: number; fastest: number; slowest: number } | null
renderReport(m: Measurement): string
```

- [x] Tests first, see them fail, implement, see them pass

### Task 2: One scan through the database

**Files:** Create `backend/src/test/evaluation-scan.ts`; Test `backend/src/test/evaluation-scan.db.test.ts`

**Interfaces (produces):**
```ts
withEvaluationScans<T>(prisma: PrismaClient, work: (scan: EvaluationScan) => Promise<T>): Promise<T>
type EvaluationScan = (files: { lockfile: Buffer; manifest?: Buffer }, options: { fetch: typeof fetch; useKept: boolean }) => Promise<{ ms: number; outcome: ScanOutcome }>
```

- [x] Tests first: all ten projects score full marks with OSV's saved answers; an unanswered package is "not measured"; `useKept` decides whether records are fetched again; everything is removed afterwards, also after an error

### Task 3: The command, the run and the documents

**Files:** Create `backend/scripts/measure-evaluation.ts`; Modify `backend/package.json` (`eval:measure`); Create (by the command) `docs/evaluation/measurement-<date>.{md,json}`

- [x] Short run (`--runs=1`, saved to a scratch folder), then the real run
- [x] Full backend suite, typecheck
- [x] Test set README, daily report, tracker, guide (D52), weekly report W07, handoff
