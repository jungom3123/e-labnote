# PROJECT KNOWLEDGE BASE

**Generated:** 2026-11-22
**Commit:** 4c79ec0
**Branch:** feat/frontend-polish

## OVERVIEW
Chemizone ELN (케미존 전자연구노트): internal electronic lab notebook for a small chemistry lab. Django 5.2 + DRF backend (SQLite dev / PostgreSQL prod), React 18 + TypeScript + Vite frontend, Korean UI and Korean docs.

`CLAUDE.md` is the authoritative project rulebook (Korean): current phase, 10 invariant rules, out-of-scope list, doc-writing rules. Read it before any change. This file only adds what an agent needs to act.

## STRUCTURE
```
chemizone_eln_docs/
├── backend/      # Django apps, service layer -> backend/AGENTS.md
│   └── tests/    # pytest fixtures, pg_only gating -> backend/tests/AGENTS.md
├── frontend/     # npm scripts, Playwright, oxlint plugin -> frontend/AGENTS.md
│   └── src/      # shell, routing, shared primitives -> frontend/src/AGENTS.md
├── docs/         # PRD, decisions, specs, plans -> docs/AGENTS.md
├── ops/          # backup/restore scripts, secret scan, dev compose (no AGENTS.md)
├── .github/workflows/ci.yml
├── DESIGN.md     # Flat Five UI tokens/rules
└── CLAUDE.md     # rulebook (Korean)
```

## WHERE TO LOOK
| Task | Location | Notes |
|------|----------|-------|
| Scope / priority call | `docs/product/prd.md`, `docs/decisions/decision-log.md` | Conflict order: PRD > decisions > functional spec > design > plan/tests |
| Endpoint, permission code, error | `docs/design/api-and-permissions.md` | Most-referenced doc (21 files) |
| Tables, constraints, versions | `docs/design/data-model.md` | |
| Per-task spec (T28~T50) | `docs/design/t*-spec.md` | Linked from CLAUDE.md status line |
| Backup / restore / release | `ops/runbooks/backup-restore.md`, `ops/runbooks/release.md` | |
| Policy / roles | `backend/apps/authorization/policy.py` | `POLICY_VERSION = "2026-11-13.1"` |
| Maintenance mode | `operations.middleware.MaintenanceMiddleware` | 503 on unsafe `/api/` methods |
| Frontend entry / routing | `frontend/src/main.tsx` | Hash routing, no router lib |
| Backend entry | `backend/manage.py`, `backend/config/urls.py` | Worker: `manage.py run_worker` (separate process) |

## CODE MAP
| Symbol | Type | Location | Refs | Role |
|--------|------|----------|------|------|
| `ValidationFailedError` | class | `apps.core` | 124 | Domain validation error -> 4xx |
| `NotFoundError` | class | `apps.core` | 52 | |
| `PermissionDeniedError` | class | `apps.core` | 46 | |
| `ActorContext` | class | `apps.core` | 40 | Who is acting; passed to services |
| `StateConflictError` | class | `apps.core` | 38 | State-transition conflict |
| `AuditEvent` / `append_event` | model / fn | `apps.audit` | 38 / 23 | Append-only audit trail |
| `Note` / `NoteRevision` | models | `notes.models` | 47 / 31 | Report + immutable revisions |
| `Experiment` | model | `catalog.models` | 30 | |
| `authorize` / `SYSTEM` | fn / actor | `apps.authorization` | 24 / 14 | Server-side default-deny check |
| `run_once` | fn | `apps.core` | 18 | Idempotency-Key dedupe |
| `run_until_idle` | fn | `apps.jobs` | 25 | Drain job queue (tests) |
| `api` / `ApiError` | fn / class | frontend `src` | 34 / 14 | Fetch wrapper |
| `showError` / `newRequestKey` | fn | frontend `src` | 34 / 27 | Error banner / idempotency key |
| `LoadingButton` / `PageHead` | components | frontend `src` | 23 / 16 | Shared primitives |

Module fan-in: `apps.core` 372 imports, `catalog.models` 77, `notes.models` 70.

## CONVENTIONS
- Idempotency spans the stack: frontend `newRequestKey` -> `Idempotency-Key` header -> backend `run_once`.
- Optimistic concurrency: `etagOf` -> `If-Match` -> backend 412 on mismatch.
- Unauthenticated API returns 403 `AUTHENTICATION_REQUIRED`, not 401.
- Roles: manager / approver / author; Author and Approver are mutually exclusive.
- Settings `config.settings`; tests `config.settings_test` (pyproject). Secrets from env (`DJANGO_SECRET_KEY`).
- `.gitattributes` enforces `eol=lf`.

## ANTI-PATTERNS (THIS PROJECT)
- Never overwrite submitted revisions, original file bytes, or audit records; corrections are new revisions.
- Never rely on UI hiding for security; every request is authorized server-side.
- Never build menus/APIs for unimplemented features or fake them with feature flags.
- Never put real research data, passwords, or tokens in repo or logs; tests use synthetic data only.
- Never reuse or renumber IDs (`FR-`, `T`, `A-`, `D-`, `O-`, ...); never write a proposal as 확정.
- Out-of-scope requests (inventory quantities, external sharing, TSA, AI search, device integration, realtime co-editing, offline sync): confirm first.

## UNIQUE STYLES
- Docs: Korean, UTF-8, kebab-case filenames, `> 상태 · 갱신일 · 관련 문서` line under the title.
- Work unit = one T-task: failing test -> confirm fail -> minimal impl -> regression -> one commit.
- Scope/requirement changes update PRD, decision log, and traceability in the same change.

## COMMANDS
```bash
# backend (Windows venv; macOS/Linux use .venv/bin/)
cd backend && .venv/Scripts/python -m pytest -q
$env:ELN_TEST_PG=1; .venv/Scripts/python -m pytest -q      # PowerShell, embedded PostgreSQL (pgserver)
# migration check / install: see backend/AGENTS.md
# frontend
cd frontend && npm run typecheck && npm run lint && npm run test:unit
cd frontend && npm run test:e2e        # single: npx playwright test tests/e2e/<file>.spec.ts
cd frontend && npm run build           # tsc --noEmit && vite build
# ops
python ops/ci/secret_scan.py
bash ops/restore/test_restore.sh       # needs PYTHON
BACKUP_ROOT=... bash ops/backup/backup.sh
docker compose -f ops/compose.dev.yml up -d   # needs POSTGRES_PASSWORD
```

## NOTES
- CI (`.github/workflows/ci.yml`): matrix SQLite + PostgreSQL 18; PG job runs `pytest tests -q -s` incl. concurrency/load; migration drift check; restore drill on SQLite only.
- Release order (`release.md`): migrate -> web -> `run_worker` -> `createsuperuser` for first admin; `DJANGO_DEBUG` unset in prod, HTTPS proxy in front.
- Root `.gitignore` only excludes `.review-board/`; `backend/dev.sqlite3` and `backend/e2e.sqlite3` are local binaries, never commit them.
- Known debt: e2e specs use fixed sleeps (13 `waitForTimeout` in 9 specs plus raw `setTimeout`); replace with event/state waits when touching them.
- Known debt: docs still reference `ops/restore/test_upgrade.sh` (~27x), deleted by A-105; treat as stale.
- Known debt: `CLAUDE.md` itself lacks the required `> 상태 · 갱신일 · 관련 문서` line.
- Hotspots >500 lines: `catalog/experiments.py` 719, `imports/table.py` 596, `src/styles.css` 728, `FormulationTablePage.tsx` 597, `ComparisonPage.tsx` 520, `docs/plans/implementation-plan.md` 662.
