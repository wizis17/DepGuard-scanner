# 14.1 Controlled Test Set Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ten npm projects with known right answers, checked against DepGuard's real parser, OSV client, matcher and scan runner on every CI run.

**Architecture:** Fixtures and expected answers are plain files in `test-fixtures/evaluation/`. A test helper runs one case through the real code with an in-memory store; only `fetch` is replaced, by one that serves saved OSV answers. 14.2 passes the real `fetch` instead.

**Tech Stack:** Vitest, TypeScript, Node scripts. No new packages, no migration.

**Spec:** `docs/superpowers/specs/2026-12-23-controlled-test-set-design.md`

## Global Constraints

- Expected values come from `https://api.github.com/advisories?ecosystem=npm&affects=<name>@<version>`, never from DepGuard or OSV.
- Lockfiles are real npm output (`npm install --package-lock-only --ignore-scripts`). Only the two broken ones are made by hand, and the README says so.
- No app code changes. The user does all Git.

## Review Focus

1. A package missing from the saved answers must not look clean: the run ends `PARTIAL`. Task 2.
2. A typo in a `notAffected` line would pass silently: the package must be in the lockfile and the saved record must name it. Task 2.
3. A withdrawn advisory whose range still includes the version (`braces` 3.0.3, GHSA-vfj7-8cjw-p6xm) is not reported. Task 2.
4. An advisory with no fix (`ip` 2.0.1) gives `fixedVersion: null`, never a made-up version. Task 1 data, Task 2 test.
5. A git dependency next to a vulnerable one: the finding is reported and the scan is `PARTIAL`. Task 1 data, Task 2 test.

### Task 1: Projects, expected answers, saved OSV answers

**Files:**
- Create: `test-fixtures/evaluation/<case>/{package.json,package-lock.json,expected.json}` for `vulnerable`, `patched`, `partly-patched`, `multiple`, `transitive`, `no-fix`, `no-match`, `git-dependency`, `cut-off`, `no-packages`
- Create: `backend/scripts/save-evaluation-osv.mjs`, npm script `eval:save-osv`
- Create (by the script): `test-fixtures/evaluation/osv/answers.json`, `test-fixtures/evaluation/osv/records/<id>.json`
- Modify: `test-fixtures/README.md`

**Interfaces:** `expected.json` is `{ kind, about, sourceCheckedOn, packages, status, findings[], notAffected[], skipped[] }`, or `{ kind, about, rejected: { field, mentions } }`. `answers.json` is `{ savedOn, answers: { "<name>@<version>": [{ id, modified }] } }`.

- [x] Make the projects and write the expected answers from GitHub's data
- [x] Write the script; run it; 26 packages and 17 records are saved

### Task 2: Run the set through DepGuard

**Files:**
- Create: `backend/src/test/evaluation-set.ts`
- Test: `backend/src/test/evaluation-set.test.ts`

**Interfaces (used by 14.2):**
```ts
loadEvaluationCases(): EvaluationCase[]
savedOsvFetch(without?: string): typeof fetch   // `without`: leave one "<name>@<version>" out
runEvaluationCase(c: EvaluationCase, fetch: typeof globalThis.fetch): Promise<EvaluationResult>
```

- [x] Tests first: every case equals its expected answer; the guide's six kinds are present; no `notAffected` line is reported and the matcher says `not-affected` for it; each such line names a real package and record; a missing saved answer gives `PARTIAL`
- [x] See them fail, write the helper, see them pass
- [x] Plant bugs in copies of the matcher and runner; each must fail the set
- [x] Full backend suite, typecheck; daily report, tracker, guide D51
