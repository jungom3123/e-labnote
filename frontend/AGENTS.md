# frontend/ - React 18 + Vite 6 SPA, tooling and tests

## OVERVIEW
Build, lint, unit and e2e setup for the web client. Score ~20 (48 e2e files, custom oxlint plugin, two-server Playwright harness). App code conventions: `src/AGENTS.md`.

## STRUCTURE
```
frontend/
├── src/                 # app code (see src/AGENTS.md)
├── tests/e2e/           # 45 Playwright specs + helpers.ts, e2e-user.ts, start-backend.mjs
├── tools/oxlint/        # anti-slop jsPlugin (18 rules) + vendored eslint-stylistic padding rule
├── oxlint.config.ts     # loads ./tools/oxlint/anti-slop/index.ts via jsPlugins
├── playwright.config.ts # Chromium only, workers: 1, two webServers
├── vite.config.ts       # proxies /api -> http://127.0.0.1:8000 (changeOrigin false)
└── vitest.config.ts     # unit tests: src/**/*.test.ts only
```

## WHERE TO LOOK
| Task | Location |
|------|----------|
| e2e login / API setup | `tests/e2e/helpers.ts`: `loginAs`, `apiCall`, `newReport`, `openScreen`, `setRoles`, `createProject`, `submitVia`, `decideVia` |
| e2e accounts | `tests/e2e/e2e-user.ts` (`E2E_USER`, `E2E_MEMBER`, synthetic; initials RSC / MBR) |
| e2e backend boot | `tests/e2e/start-backend.mjs`: fresh SQLite DB, migrate, createsuperuser, run_worker + runserver on :8000 |
| New lint rule | `tools/oxlint/anti-slop/` + enable in `oxlint.config.ts` |

## CONVENTIONS
- Specs import from `./helpers` (44 of 45). Use `apiCall` for setup: it sends CSRF + `Idempotency-Key` and moves `__ifMatch` from body into `If-Match`.
- Prefer API setup over UI clicks; drive the UI only for the behavior under test.
- `workers: 1` and `reuseExistingServer: false`: e2e owns ports 8000 and 5173; stop local dev servers first.
- Dependencies are pinned and few (tiptap 3.32, floating-ui, pretendard). No router, no query library, no CSS-in-JS.
- TypeScript strict, `noEmit`, `allowImportingTsExtensions`; `tsc` also checks `tests/`.

## ANTI-PATTERNS
- Adding npm dependencies without approval (plan-wide constraint).
- New `waitForTimeout` / `setTimeout` sleeps in specs. Known debt: 13 `waitForTimeout` in 9 specs plus raw `setTimeout` in autosave, exports, feedback, home-launcher specs - do not copy them; await locators/responses instead.
- Raising `test.setTimeout` to hide slowness (existing: coach-marks 180s, report-page 45s).
- Editing `tools/oxlint/anti-slop/vendor/eslint-stylistic/padding-line-options.d.ts` (generated, DO NOT EDIT).
- `@ts-ignore`, `eslint-disable`, `as any` (currently zero; keep it).
- Putting Playwright specs under `src/` or Vitest tests under `tests/e2e/`.

## COMMANDS
```bash
cd frontend
npm run dev          # vite
npm run typecheck    # tsc --noEmit
npm run lint         # oxlint
npm run test:unit    # vitest run
npm run test:e2e     # playwright test (boots backend + vite)
npx playwright test tests/e2e/<file>.spec.ts
npm run build        # tsc --noEmit && vite build
```

## NOTES
- Hotspot: `tests/e2e/home-launcher.spec.ts` (831 lines, 3 sleeps).
- e2e needs `backend/.venv` present; start-backend.mjs exits the process on failure.
