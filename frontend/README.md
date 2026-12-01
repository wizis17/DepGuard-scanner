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

## Layout

| Path | Contents |
| --- | --- |
| `src/api/` | Calls to the backend API (one file per resource) |
| `src/components/` | UI pieces; each has a `*.test.tsx` next to it |
| `src/index.css` | Design tokens from `docs/wireframes`: colours (light and dark), severity scale, fonts |
| `src/test/setup.ts` | Test setup (jest-dom matchers, cleanup) |

Severity colours (`sev-critical` … `sev-unknown`) are only for showing a finding's severity, never for buttons or links.
