# frontend/src/ - app code

## OVERVIEW
108 files / ~12k LOC: shell in `main.tsx`, one kebab-case folder per feature. Score ~19 (>20 files, >5 subdirs, rule-enforcing design tests).

## STRUCTURE
```
src/
├── main.tsx          # App shell: Feedback + Gate, TopBar, TabSidebar, SidebarDrawer, Workspace; hash routing useHash()
├── styles.css        # ALL styling: Flat Five tokens + global classes (728 lines)
├── api/client.ts     # api, ApiError, newRequestKey, etagOf
├── design/           # rule tests: tokens.test.ts (AT-149), captions.test.ts (AT-231), tone.test.ts (AT-199)
└── features/         # formulation-table, daily-notes, workspace, nav, feedback, home, auth, operations, analytics, ...
```

## WHERE TO LOOK
| Need | Use (import count) |
|------|-----|
| HTTP call | `api` (34) + `newRequestKey()` (27) for idempotent writes, `etagOf` for If-Match, `ApiError` (14) |
| Error / notice | `showError` (34), `banner`, `snackbar` from `features/feedback/feedback.ts` |
| Async button | `LoadingButton` (23), `useSubmitKey` (8), `useRun` for async/polling |
| Confirm | `ConfirmDialog` (11) |
| Explanatory text | `Hint` (17) from `features/nav`, or `.field-msg` |
| Page frame | `PageHead` (16), `IconButton` (14) from `features/nav` |
| Tabs / panes | `useTab` from `features/workspace/Workspace` |
| Home tiles | `LAUNCHER`, `LauncherItem`, `LauncherIcon` (17) |
| Work date | `seoulDay` |

## CONVENTIONS
- Tokens only (see root `DESIGN.md`): colors `--c-bg/text/line/point/danger` + `color-mix` derivatives, `--space-*`, `--gap-section`/`--gap-group`, `--radius` 6px, 4-step type scale, Pretendard. No new value without asking.
- Styles go in `styles.css` by role; TSX uses class names, not inline px/hex.
- Korean UI copy uses soft endings (~예요/~해요/~하세요). AT-199 fails on 습니다/입니다/합니다/됩니다/십시오.
- Required marks come from CSS `*`; literal "(필수)"/"(선택)" fails AT-198.
- `<small>`, `.caption`, `.help` only via the allowlist in `design/captions.test.ts` (each entry needs a reason).
- Unauthenticated = `403 AUTHENTICATION_REQUIRED`, not 401 (`features/auth/session.ts`).
- Menu/capability hiding is convenience; null caps = no permissions. Server decides.
- Echo server-provided storage location strings unchanged (`OperationsPage.tsx`, no normalization).
- Shared UI lives in `feedback`, `nav`, `api`; never copy a primitive into a feature folder.

## ANTI-PATTERNS
- `box-shadow`, extra radius values, new colors (one accent only).
- Raw px in TSX. Known debt: `FormulationTablePage.tsx` (1), `Workspace.tsx` (2).
- Adding react-router, React Query/SWR, or CSS-in-JS.
- `<details>` collapsing, repeating the same text twice on a screen, empty-state sentences next to visible empty areas.
- Hand-rolled fetch without `newRequestKey` on writes (breaks server idempotency).

## NOTES
- Hotspots: `styles.css` (728, 289 raw px - drift risk), `features/formulation-table/FormulationTablePage.tsx` (597), `features/analytics/ComparisonPage.tsx` (520).
