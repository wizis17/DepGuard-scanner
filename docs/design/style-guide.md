# DepGuard style guide, version 2

Status: **built, 2026-12-16** in tracker step 12.5 (done before 12.4 at the student's request), so the remediation and export screens are made in this style directly instead of being restyled later. Guide decision D44.

**Preview:** [`style-preview.html`](style-preview.html), the results dashboard of the real sample scan (12.3) in this style; open it in a browser.

This guide replaces the *visual* part of the wireframes (`docs/wireframes`, step 4.1): colours, type, shapes and components. The wireframes' page layouts, routes, contents and rules (D3 "never invent", D16, D36–D43) still hold.

## 1. Where the style comes from

Two dashboard shots the student chose as the target look. The second leads; the first adds what a long list of findings needs.

- **Main look (a property-maintenance dashboard):** large, light-weight numbers with a small context pill beside them; a page title with one summary line; a calm grey sidebar where the current page is a **black pill**; counts in small outlined round badges; cards with a header row (outlined icon tile, title, an action on the right) and a divider; generous white space and larger text.
- **For findings (a clinic patient-flow dashboard):** filter chips as rounded pills with counts, the active one filled dark; a compact table in a card; small tinted status pills.

DepGuard takes the **style** only: not the names, logos, icons, the hexagon map, the line chart or the board of columns. Charts need real data behind them (D3); the only real candidate, findings per scan over time on the history page, would be a new feature and is not part of this restyle.

## 2. Four decisions (D44)

| # | Decision | Why |
| --- | --- | --- |
| 1 | **Accent stays blue** (`brand`) for links, focus and selection. The current page in the sidebar and the main button on a screen are **black** (`action`), as in the main reference | In DepGuard green already means "clean scan" (`ok`); black marks "you are here" and "do this" without competing with green or the severity colours |
| 2 | **Severity colours stay reserved for severity** (Critical, High, Medium, Low, Unknown), never for buttons, links, navigation or decoration. `danger` stays for form errors only | A glance at a page must never mislead about risk (guide §11, D3) |
| 3 | **Every text colour passes WCAG AA (4.5 : 1)**, in both themes, including the soft grey labels the reference uses; checked by numbers (§4) | The reference's lightest greys are too faint to read; the calm look stays, the faintness doesn't |
| 4 | **Dark mode stays**, with a dark value for every colour, checked the same way. A **System / Light / Dark** switch, in a small Settings panel behind a gear at the top right of every page (signed-in top bar and public header), lets a user override the computer's setting; the choice is kept in that browser and applied before the page is drawn (added 2026-12-16) | It exists today (step 4.1) and users who choose it keep it; someone whose computer is dark may still want a light dashboard, or the other way round |

And one rule from the student: **the landing page and the results dashboard stay clean.** They keep exactly their current sections and content (12.1, 12.3); the new style changes how they look, never adds widgets, charts or extra numbers. A summary line or a context pill may only restate numbers the page already has (e.g. "1 critical and 9 high findings need attention").

## 3. Principles

1. **Calm by default, colour with meaning.** Grey and white carry the layout; colour appears only for severity, status, the accent (links, focus, current page) and the main action.
2. **Words before colour.** Every pill, tile and badge has a written label; colour never carries meaning alone.
3. **Generous, with dense lists.** Large titles and numbers and plenty of space around them; tables and chips stay compact. Never below 12 px.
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
| Fonts | Geist (text) and Geist Mono (package names, versions, advisory ids), self-hosted variable fonts from `@fontsource-variable` (changed 2026-12-17, was Hanken Grotesk and Martian Mono). Geist Mono has no width axis, so the old narrowing is gone; inline code is 0.9em. `style-preview.html` and the wireframes still show the old fonts |
| Page title | 40 px, weight 500, letter spacing -0.02 em |
| Summary line under the title | 16 px, `muted`, the key part in `ink` |
| Key numbers | 48 px, weight 400, tabular figures; in a card 34 px |
| Card title | 18 px, weight 500 |
| Body / table / secondary / label | 15 px / 14 px / 13 px / 12 px (never smaller) |
| Spacing | 4 px steps; page padding 32 px; card padding 20 px; 26 px between blocks |
| Radius | App frame 20 px · cards 16 px · icon tiles and buttons 10 px · chips, pills, sidebar items fully round |
| Shadow | Cards: `0 1px 2px rgb(28 27 25 / 4%), 0 1px 1px rgb(28 27 25 / 3%)` · panel: `0 12px 32px rgb(28 27 25 / 12%)` · none in dark mode (borders instead) |
| Focus | 2 px `brand` outline, 2 px offset, on everything that can be focused |
| Motion | 150 ms for hover and pressed states; none if the user prefers reduced motion |

## 6. Structure: who sees what

The restyle keeps DepGuard's page structure exactly as built (guards in `frontend/src/auth/guards.tsx`, routes in `App.tsx`). Style may change how a page looks, never who can open it or where a link goes.

| Visitor | Can open | Look |
| --- | --- | --- |
| No account, or signed out | Landing `/`, sample report `/sample`, sign in `/sign-in`, sign up `/sign-up` | Public header (logo, How it works, Sample report, GitHub, Sign in); no sidebar |
| Signed in | Projects `/projects`, a project `/projects/:id`, its history `/projects/:id/history`, a scan's results `/scans/:id` (finding panel `?finding=`) | App frame with sidebar |
| Signed in, opening `/` | Goes straight to their projects (D45): the landing page is for newcomers; nothing of it is shown while the session is being checked, so it never flashes | — |
| Signed in, opening `/sample` | Stays open; the header offers "Your projects" instead of "Sign in"; also reachable from the sidebar (Sample report) | Public header |

```mermaid
flowchart LR
  L["Landing /"] --> S["Sample report /sample"]
  L --> SI["Sign in / sign up"]
  S --> SI
  SI --> P["Projects"]
  P --> PR["Project: upload, recent scans"]
  PR --> R["Results dashboard /scans/:id"]
  PR --> H["Scan history"]
  H --> R
  R --> F["Finding panel ?finding="]
```

- A signed-out visitor who opens a signed-in page (e.g. a shared results link) is sent to sign in and brought back to that page afterwards.
- A signed-in user who opens sign in or sign up goes to their projects (or the page they came for).
- The public pages never show anyone's data: the sample is a demo project made for it (D43), and only its advisory data from OSV is real.

## 7. Layout

**Signed-in pages** (projects, project, history, results): `canvas` behind one rounded `paper` frame with 16 px margin (none on phones).

- **Sidebar** (248 px, `paper`): a black logo tile and "DepGuard / Dependency scanner" (the mark: four blades turning around an open centre with four needles to the corners, drawn by `frontend/scripts/make-logo-mark.mjs`; single colour, so it follows the theme; also the favicon); groups with small `muted` headings: *Workspace* (Projects, and "Scan a repo" with the GitHub mark, a button that opens the dialog; tracker 13.6), the project's name when inside one (Overview, Latest scan, Scan history); at the bottom the user card (initials, name and email cut with "…" when long; a GitHub line, `@login` or a "Connect GitHub" link, only when connecting is set up (tracker 13.6); Sign out). No *Explore* group (decided 2026-12-16 after building it): the sample report and the repository are for visitors and stay on the public pages; a new user with no projects gets "See a sample report" under the create form. Current page: **black pill** (`action`) with white text and icon. Counts (projects, findings) in small outlined round badges.
- **Top row** (inside the frame): breadcrumb on the left; on the right a rounded search field where the page has one (results: "Search package or advisory") and the page's main action as a black button ("+ New scan", "+ New project").
- **Page header**: the title (40 px) and one summary line made from the page's own numbers.
- **Below 1024 px** the sidebar becomes a menu button in the top bar; below 640 px the frame has no margin or radius.

**Public pages** (`/`, `/sample`, sign-in, sign-up): no sidebar, no frame. The current simple header stays (logo, How it works, Sample report, GitHub, Sign in / Your projects), in the new colours and shapes.

## 8. Components

| Component | Look |
| --- | --- |
| Main button | `action` background, `action-ink` text, 10 px radius, 40 px high, optional leading "+" |
| Secondary button | `surface`, 1 px `rule` border, `ink` text |
| Danger button | `danger`, only to confirm something that can't be undone |
| Link | `brand`, underline on hover |
| Card | `surface`, 16 px radius, card shadow, 16–20 px padding |
| **Key numbers** | A row without a card: `muted` label, then the number (48 px) with a small context pill beside it ("● 1 critical" in its severity tint, "4 direct · 50 transitive" neutral). Results: Findings, Packages scanned, Have a fix; all already on the page |
| **Card header** | Outlined 38 px icon tile, title (18 px), on the right a short `muted` note and/or a round outlined action button (↗); a `rule` line under it |
| **Severity card** | Five cells (Critical … Unknown): label, then the count (34 px) in its severity colour; under them one thin bar split by the same counts. This replaces the separate tiles of 12.1; same numbers |
| **Filter chips** | Fully round pills. Inactive: `sunken` background, `ink` text. Active: `action` background, `action-ink` text. The count sits in a small round badge inside the chip. Same filters as now (All, Critical and High, Direct only, Has a fix) |
| Search box | `surface`, 1 px `rule`, 10 px radius, leading search icon |
| Severity pill | `sev-*-soft` background, `sev-*` text and dot, label written out ("High") |
| Status pill | Neutral (`sunken`/`muted`) for Queued, Running, Partial, Failed; `ok-soft`/`ok` only for "Completed" with no findings |
| Table | Inside a card; header row `sunken`, 12 px `muted` labels; rows separated by `rule`; mono for package@version and ids. Below 768 px rows stack as cards (as now) |
| Note | `sunken` (neutral) or `brand-soft` (information) background, 12 px radius, bold first line. Never amber: amber is too close to Medium severity |
| Side panel (finding detail) | `surface`, left radius 20 px, panel shadow, 32 rem wide; full screen on phones (as now) |
| Empty state | A short sentence in a card; no illustrations |

## 9. Page by page

| Page | What changes | What stays |
| --- | --- | --- |
| Landing `/` (clean) | Colours, larger type, rounded cards for the honesty notes, the severity card for the sample's numbers. **Decoration** (revised 2026-12-17: a cutting mat and then a blueprint were built and dropped after review, they looked boxed-in and heavy): a centred, text-only first screen that fills the window height from 640 px up (on phones it keeps its own height), headline 72 px on wide screens, and a centred "How it works" heading over its centred steps (badge, headline, one paragraph, the two buttons; changed 2026-12-17 when the lockfile card and its floating chips were removed at the owner's request) on a faint dot grid, with the logo mark as a large watermark (6 % opacity) turning slowly behind it; round icon discs on a dashed line for the three steps, icon tiles on the feature cards, icons on the two note cards (ordinary cards on the slightly darker tint, not inverted; changed 2026-12-17 because they were white in dark mode and black in light). All icons are line icons in the text colour and hidden from screen readers. Movement only when the computer allows it (`motion-safe`). Normal tokens only: no blue background, no extra contrast exceptions; links and focus stay as everywhere else | Every section, its text and its order (12.3); no sidebar |
| Sample `/sample` | Same as the results page | Real stored scan, note, panel (D43) |
| Sign in / sign up | Centred card on `canvas` | Fields, messages (D16) |
| Projects | Sidebar and frame; a greeting title ("Good afternoon") with the number of projects; projects as cards | Contents |
| Project | Upload card; recent scans in a card with pills | Upload rules, refresh (D36) |
| History | Table in a card; New / Resolved / Not checked as three cards | Compare rules (D37) |
| Results dashboard `/scans/:id` (clean) | Title and summary line, key numbers row, severity card, findings card with chips and table, panel (see the preview) | Exactly the same numbers, filters, columns, totals and notes as 12.1–12.2; no charts or extra numbers |

## 10. Accessibility checks for 12.5

- Contrast: the values in §4, rechecked by a small test that reads `index.css` and fails under 4.5 : 1.
- Colour never alone: every severity and status has its word.
- Focus visible on every link, button, chip and row link; the panel's Close keeps focus (12.2).
- Each page checked at 1280 px and 390 px, light and dark, with no horizontal scroll.
- Text still fits at 200 % zoom.

## 11. How 12.5 will be done

1. Tokens in `index.css` (light and dark) and the contrast test.
2. Shared styles: buttons, chips, pills, cards (`button-styles.ts` and small components).
3. Signed-in frame with sidebar and top bar (`AppLayout`).
4. Pages one at a time, landing and dashboard last, checking that their tests pass unchanged (same content).
5. Browser check of every page (both widths, both themes), screenshots for the report.

Not in scope: new features, charts, a board of columns, new icons beyond a small set for the sidebar and the stats strip.
