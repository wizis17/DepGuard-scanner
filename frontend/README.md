# DepGuard frontend

React 19 + TypeScript + Vite + Tailwind CSS 4. Tests use Vitest and Testing Library.

## Run it

Start the database and the backend first (see the root [README](../README.md)), then:

```bash
cd frontend
npm install
npm run dev        # http://localhost:5173
```

In development, Vite forwards every `/api/...` request to the backend on `http://localhost:4000` (see `vite.config.ts`). The browser only talks to `localhost:5173`, so no CORS setup is needed.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server with hot reload |
| `npm test` | Run the tests once |
| `npm run test:watch` | Re-run tests on save |
| `npm run lint` | Oxlint |
| `npm run typecheck` | TypeScript, no build |
| `npm run build` | Typecheck and production build into `dist/` |

## Pages and sign-in

| Path | Page | Who can open it |
| --- | --- | --- |
| `/sign-in`, `/sign-up` | Sign in, create account (wireframe 02) | Signed-out visitors; a signed-in user is sent to `/projects` |
| `/projects` | Projects list, or "Create your first project" (wireframe 03) | Signed-in users; others are sent to `/sign-in` |
| `/projects/:projectId` | Project page: upload, recent scans with status and findings, edit and delete (wireframe 04) | The project's owner |
| `/projects/:projectId/history` | Scan history: new and resolved findings between scans (wireframe 08) | The project's owner |
| `/scans/:scanId` | A scan: its status while it runs, then the results with severity tiles, filters and findings (wireframes 05, 06) | The owner of the scan's project |
| `/` | Landing page (wireframe 01): what DepGuard does, with the demo project's numbers | Visitors; a signed-in user goes to `/projects` (D45) |
| `/sample` | Public sample report: the results page with a stored scan of a demo project (guide D43), no account needed | Anyone |
| anything else | Page not found | Anyone |

The session is an `httpOnly` cookie set by the backend, so the page can't read it. On load, `AuthProvider` asks `GET /api/auth/me` who is signed in; until it answers, guarded pages show "Loading…". Routing uses React Router 8 (`react-router`; the old `react-router-dom` package no longer exists).

## Layout

| Path | Contents |
| --- | --- |
| `src/App.tsx` | The routes |
| `src/api/` | Calls to the backend API (one file per resource) |
| `src/auth/` | Who is signed in (`AuthProvider`, `useAuth`) and the route guards |
| `src/pages/` | One component per page |
| `src/components/` | Shared UI: signed-in frame with sidebar (`AppLayout`), public header, form fields, upload, results dashboard parts, finding panel, severity badge; shared looks (buttons, cards, chips, pills, page title) in `button-styles.ts` |
| `src/index.css` | Design tokens from `docs/design/style-guide.md` (style v2, D44): colours (light and dark), severity scale, fonts. `src/theme-contrast.test.ts` fails if any text colour drops below WCAG AA (4.5 : 1) or the two dark-mode blocks differ |
| `src/test/setup.ts` | Test setup (jest-dom matchers, cleanup) |
| `src/test/fake-server.ts` | In-memory stand-in for the backend API (auth, projects, uploads, history), used by the page tests |

Page tests (`src/App.test.tsx`, `src/pages/*.test.tsx`) render the whole app at a URL with a fake server, then use it as a person would: type, click, read the result. They run in UTC so dates read the same on every machine.

Severity colours (`sev-critical` … `sev-unknown`) are only for showing a finding's severity, never for buttons or links. Form errors use the separate `danger` colour. Blue (`brand`) is for links and focus only; the main button on a screen is the dark `action` colour. Blue (`brand`) is for links and focus only; the main button on a screen is the dark `action` colour. Blue (`brand`) is for links and focus only; the main button on a screen is the dark `action` colour. Blue (`brand`) is for links and focus only; the main button on a screen is the dark `action` colour.
