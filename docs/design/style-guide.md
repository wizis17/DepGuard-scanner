# DepGuard style guide, version 2

Status: **proposed, 2026-12-16**, not built yet. Built in tracker step 12.5 (after 12.4, before 13.1), so the remediation and export screens are made in this style directly instead of being restyled later. Guide decision D44.

This guide replaces the *visual* part of the wireframes (`docs/wireframes`, step 4.1): colours, type, shapes and components. The wireframes' page layouts, routes, contents and rules (D3 "never invent", D16, D36–D43) still hold.

## 1. Where the style comes from

A dashboard shot the student supplied as the target look (a clinic "patient flow" concept). From it DepGuard takes the **style**: a warm, calm, mostly grey interface; one large rounded app frame; a left sidebar with grouped links; a strip of key numbers in one card; filter chips as rounded pills; white cards with soft shadows; small tinted status pills; and compact text. DepGuard does **not** take its name, logo, icons or its board of columns (findings don't move through stages, so the results stay a table).

## 2. Four decisions (D44)

| # | Decision | Why |
| --- | --- | --- |
| 1 | **Accent stays blue** (`brand`). From the reference DepGuard takes the shapes, not its green: the current page in the sidebar is a filled pill in soft blue, and the main button on a screen is **dark** (`action`), like the reference's "+ New" | In DepGuard green already means "clean scan" (`ok`); using it for navigation or buttons would blur that meaning |
| 2 | **Severity colours stay reserved for severity** (Critical, High, Medium, Low, Unknown), never for buttons, links, navigation or decoration. `danger` stays for form errors only | A glance at a page must never mislead about risk (guide §11, D3) |
| 3 | **Every text colour passes WCAG AA (4.5 : 1)**, in both themes, including the soft grey labels the reference uses; checked by numbers (§4) | The reference's lightest greys are too faint to read; the calm look stays, the faintness doesn't |
| 4 | **Dark mode stays**, with a dark value for every colour, checked the same way | It exists today (step 4.1) and users who choose it keep it |

And one rule from the student: **the landing page and the results dashboard stay clean.** They keep exactly their current sections and content (12.1, 12.3); the new style changes how they look, never adds widgets, charts or extra numbers.

## 3. Principles

1. **Calm by default, colour with meaning.** Grey and white carry the layout; colour appears only for severity, status, the accent (links, focus, current page) and the main action.
2. **Words before colour.** Every pill, tile and badge has a written label; colour never carries meaning alone.
3. **Compact but readable.** 14 px body text, 13 px for secondary lines, never below 12 px.
4. **One frame, cards inside.** The signed-in app sits in one rounded frame; content is grouped into white cards.
5. **No new information without a step.** Restyling never adds data to a page (see the "clean" rule above).

## 4. Colours

Names are the token names in `frontend/src/index.css` (new ones marked *new*). Ratios are WCAG contrast, computed for this guide on 2026-12-16.

### Light

| Token | Value | Used for |
| --- | --- | --- |
| `canvas` *new* | `#ECEAE6` | Behind the app frame (warm grey) |
| `paper` | `#F6F5F3` | Inside the frame: page background, sidebar |
| `surface` | `#FFFFFF` | Cards, tables, panel |
| `sunken` *new* (replaces `surface-2`) | `#EFEEEB` | Inactive chips, table header, code blocks, notes |
| `ink` | `#1C1B19` | Text |
| `muted` | `#5E5B55` | Secondary text, labels |
| `rule` | `#E4E2DE` | Borders and dividers (not for text) |
| `brand` | `#2747D9` | Links, focus ring, selection, current page text |
| `brand-soft` | `#E8ECFC` | Current page pill, informational notes |
| `action` *new* / `action-ink` *new* | `#1C1B19` / `#FFFFFF` | The main button on a screen |
| `ok` / `ok-soft` *new* | `#1F7A4D` / `#E4F3EA` | "Completed, no findings" only |
| `danger` / `danger-soft` | `#B42332` / `#FCEBED` | Form errors only |
| `sev-critical` / `-soft` *new* | `#B4123C` / `#FCE9EE` | Severity |
| `sev-high` (changed from `#C2410C`) / `-soft` | `#B93D0B` / `#FDEDE4` | Severity |
| `sev-medium` (changed from `#9A5B05`) / `-soft` | `#8F5404` / `#FBF0DC` | Severity |
| `sev-low` (changed from `#3F7366`) / `-soft` | `#3B6D61` / `#E5F0EC` | Severity |
| `sev-unknown` (changed from `#6B7280`) / `-soft` | `#5F6672` / `#EEEFF1` | Severity |

Four severity colours are slightly darker than today: on the new soft pill backgrounds the old values would fail or barely pass (old Unknown `#6B7280` on its soft: 4.2; old High `#C2410C`: 4.54).

Contrast, light (lowest first): ok on ok-soft 4.6 · sev-high on its soft 4.9 · sev-unknown on its soft 5.0 · sev-low on its soft 5.1 · ok on surface 5.3 · sev-medium on its soft 5.4 · sev-high on surface 5.6 · muted on sunken 5.8 · sev-critical on its soft 5.8 · brand on brand-soft 6.0 · muted on paper 6.2 · muted on surface 6.8 · brand on surface 7.0 · ink on paper 15.8 · action-ink on action 17.2. **All pass AA.**

### Dark

| Token | Value | Token | Value |
| --- | --- | --- | --- |
| `canvas` | `#0C0D0F` | `ok` / `ok-soft` | `#62C998` / `#16301F` |
| `paper` | `#141518` | `danger` / `danger-soft` | `#FF7A88` / `#3A1A20` |
| `surface` | `#1C1D21` | `sev-critical` / `-soft` | `#FF7090` / `#3A1620` |
| `sunken` | `#24262B` | `sev-high` / `-soft` | `#FF9663` / `#3A2014` |
| `ink` | `#ECEAE6` | `sev-medium` / `-soft` | `#E8B955` / `#352A12` |
| `muted` | `#A6A29B` | `sev-low` / `-soft` | `#8CC7B6` / `#17302A` |
| `rule` | `#2E3036` | `sev-unknown` / `-soft` | `#AAB0BB` / `#2A2D33` |
| `brand` / `brand-soft` | `#8EA2FF` / `#232A47` | `action` / `action-ink` | `#ECEAE6` / `#141518` |

Contrast, dark: lowest 5.9 (brand on brand-soft); muted on surface 6.6; every severity on its soft 6.1–7.7. **All pass AA.**

## 5. Type, spacing, shapes

| Thing | Value |
| --- | --- |
| Fonts | Hanken Grotesk (text) and Martian Mono (package names, versions, advisory ids), as now |
| Page title | 22 px, weight 650 |
| Section title | 15 px, weight 600 |
| Body / secondary / label | 14 px / 13 px / 12 px (never smaller) |
| Key numbers (tiles) | 24 px, weight 700, tabular figures |
| Spacing | 4 px steps; card padding 16–20 px; gap between cards 16 px |
| Radius | App frame 20 px · cards 16 px · inputs and buttons 10 px · chips and pills fully round |
| Shadow | Cards: `0 1px 2px rgb(28 27 25 / 4%), 0 1px 1px rgb(28 27 25 / 3%)` · panel: `0 12px 32px rgb(28 27 25 / 12%)` · none in dark mode (borders instead) |
| Focus | 2 px `brand` outline, 2 px offset, on everything that can be focused |
| Motion | 150 ms for hover and pressed states; none if the user prefers reduced motion |

## 6. Layout

**Signed-in pages** (projects, project, history, results): `canvas` behind one rounded `paper` frame with 16 px margin (none on phones).

- **Sidebar** (240 px, `paper`): logo and "DepGuard"; groups with small `muted` headings: *Workspace* (Projects), *This project* when inside one (Overview, Scan history), *Explore* (Sample report); at the bottom Help (GitHub) and the user (initials, name, Sign out). Current page: `brand-soft` pill, `brand` text. Counts (e.g. projects) as small `sunken` badges.
- **Top bar** (inside the frame): page title and breadcrumb on the left; search later if needed; the page's main action as a dark button (e.g. "+ New scan", "+ New project"); nothing else.
- **Below 1024 px** the sidebar becomes a menu button in the top bar; below 640 px the frame has no margin or radius.

**Public pages** (`/`, `/sample`, sign-in, sign-up): no sidebar, no frame. The current simple header stays (logo, How it works, Sample report, GitHub, Sign in / Your projects), in the new colours and shapes.

## 7. Components

| Component | Look |
| --- | --- |
| Main button | `action` background, `action-ink` text, 10 px radius, 40 px high, optional leading "+" |
| Secondary button | `surface`, 1 px `rule` border, `ink` text |
| Danger button | `danger`, only to confirm something that can't be undone |
| Link | `brand`, underline on hover |
| Card | `surface`, 16 px radius, card shadow, 16–20 px padding |
| **Stats strip** (key numbers) | One card divided into cells by thin `rule` lines. Each cell: a small `sunken` icon tile, a `muted` label, the number. Severity cells show the number in its severity colour with the label written out; "Packages scanned" adds "N direct, M transitive". This replaces the separate tiles of 12.1; same numbers, nothing added |
| **Filter chips** | Fully round pills. Inactive: `sunken` background, `ink` text. Active: `action` background, `action-ink` text. The count sits in a small round badge inside the chip. Same filters as now (All, Critical and High, Direct only, Has a fix) |
| Search box | `surface`, 1 px `rule`, 10 px radius, leading search icon |
| Severity pill | `sev-*-soft` background, `sev-*` text and dot, label written out ("High") |
| Status pill | Neutral (`sunken`/`muted`) for Queued, Running, Partial, Failed; `ok-soft`/`ok` only for "Completed" with no findings |
| Table | Inside a card; header row `sunken`, 12 px `muted` labels; rows separated by `rule`; mono for package@version and ids. Below 768 px rows stack as cards (as now) |
| Note | `sunken` (neutral) or `brand-soft` (information) background, 12 px radius, bold first line. Never amber: amber is too close to Medium severity |
| Side panel (finding detail) | `surface`, left radius 20 px, panel shadow, 32 rem wide; full screen on phones (as now) |
| Empty state | A short sentence in a card; no illustrations |

## 8. Page by page

| Page | What changes | What stays |
| --- | --- | --- |
| Landing `/` (clean) | Colours, type, rounded cards for the lockfile excerpt and honesty notes, stats strip for the sample's numbers, dark "Get started" | Every section, its text and its order (12.3); no sidebar |
| Sample `/sample` | Same as the results page | Real stored scan, note, panel (D43) |
| Sign in / sign up | Centred card on `canvas` | Fields, messages (D16) |
| Projects | Sidebar and frame; projects as cards | Contents |
| Project | Upload card; recent scans in a card with pills | Upload rules, refresh (D36) |
| History | Table in a card; New / Resolved / Not checked as three cards | Compare rules (D37) |
| Results dashboard `/scans/:id` (clean) | Stats strip, filter chips, table card, panel | Exactly the same numbers, filters, columns, totals and notes as 12.1–12.2; no charts or extra numbers |

## 9. Accessibility checks for 12.5

- Contrast: the values in §4, rechecked by a small test that reads `index.css` and fails under 4.5 : 1.
- Colour never alone: every severity and status has its word.
- Focus visible on every link, button, chip and row link; the panel's Close keeps focus (12.2).
- Each page checked at 1280 px and 390 px, light and dark, with no horizontal scroll.
- Text still fits at 200 % zoom.

## 10. How 12.5 will be done

1. Tokens in `index.css` (light and dark) and the contrast test.
2. Shared styles: buttons, chips, pills, cards (`button-styles.ts` and small components).
3. Signed-in frame with sidebar and top bar (`AppLayout`).
4. Pages one at a time, landing and dashboard last, checking that their tests pass unchanged (same content).
5. Browser check of every page (both widths, both themes), screenshots for the report.

Not in scope: new features, charts, a board of columns, new icons beyond a small set for the sidebar and the stats strip.
