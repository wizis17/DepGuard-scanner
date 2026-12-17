# HANDOFF: DepGuard Scanner (17 Dec 2026)

Repo `D:\inde-work\DepGuard-scanner`, branch `feature/12-dashboard`, PRs to `main`. Windows, no Python (use node scripts for doc edits).

## Rules from the user
- The user does all Git: give commands and commit/PR messages only. No `Co-Authored-By` or "Generated with" lines.
- Leave `.env`, `migration_lock.toml` and this file out of commits. Keep the user's email private.
- After each step update the daily report, tracker and notes. Don't stop their dev servers (:5173, :4000) or the DB.

## Goal
Step 12.5 "Visual refresh to style guide v2" (D44), built before 12.4: black pill and buttons, big light numbers, icon-tile cards, severity bar, dark mode, theme switch, new logo, new landing look.

## What's done (all verified 17 Dec)
- Whole app restyled; sidebar frame; System / Light / Dark switch behind a Settings gear; new logo mark.
- Landing rewritten: centred text-only first screen (lockfile card and floating chips removed 17 Dec at the user's request) on a dot grid with a turning logo watermark; icon steps and features.
- Frontend 194 tests, oxlint, `tsc -b` and build clean. Mutation checks 31/31 (landing icon gap closed).
- Landing checked in the browser at 1847 dark, 1280 light, 390 light (old version also with reduced motion).
- Stale blueprint / cutting-mat text removed from the docs.
- Landing: first screen fills the window; "How it works" centred; its header link now scrolls; notes are normal cards; short footer; "Back to home" on sign-in/up (17 Dec, checked at 1860x1070, 1366x768, 390).
- Fonts changed to Geist + Geist Mono (17 Dec; packages swapped in `frontend/package.json`; checked at 1280 and 390 px).

## Files changed (uncommitted)
- App code: `frontend/src/` (pages, `AppLayout`, `ScanUpload`, `button-styles.ts`, `index.css`, `Logo`, `PublicLayout`, and their tests), `index.html`, `public/favicon.svg`.
- New: `theme.ts`, `ThemeSwitch.tsx`, `SettingsMenu.tsx`, `logo-mark.ts`, `theme-switch.test.tsx`, `public/theme-init.js`, `scripts/make-logo-mark.mjs`.
- Docs: tracker, `docs/design/style-guide.md`, `docs/reports/daily/P20-Daily-2026-12-16.md`, `frontend/README.md`. No backend or migration changes.

## Decisions made
- D44 style v2: blue only for links and focus, severity colours reserved, text at least 4.5:1 (tested), dark mode kept.
- D45: signed-in users skip the landing page. Theme is kept per browser in `localStorage`.
- Sidebar has no Explore group. Landing uses icons, dot grid and watermark, after the user rejected a cutting mat and a blueprint.
- 12.5 was built before 12.4 because the user wanted to see the new style.

## What's left
1. Ask the user if the landing and design are done; then give ONE commit command (stage `frontend/src frontend/public frontend/scripts frontend/index.html frontend/README.md docs`).
2. 12.4 "Scan again" (D39), then the week-12 PR, then the W06 weekly report (due Fri 18 Dec).
3. User-only: "[fill in]" commit and CI cells in daily report 16 Dec.

## Known bugs / gaps
- No failing tests or known defects.
- Signed-in pages were last checked in the browser on 16 Dec, not after the landing rewrite (which didn't touch them).
- Not run this week: e2e, `npm audit`. The preview of `/` shows a 502 on `/api/auth/me` when no backend runs; expected.
