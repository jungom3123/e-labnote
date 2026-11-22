# backend/ - Django 5.2 + DRF API

## OVERVIEW
Server for the ELN: 19 Django apps under `apps/`, settings in `config/`. Score ~22 (60+ app modules, 19 module boundaries, highest fan-in in repo).

## STRUCTURE
```
backend/
├── apps/core/           # contracts, errors, idempotency, validation, auth, middleware - imported 372x
├── apps/authorization/  # authorize(), policy.py RULES/SYSTEM/POLICY_VERSION, mode_policy.py
├── apps/audit/          # append-only AuditEvent + append_event()
├── apps/catalog/        # experiments, formulations, results, numbering (largest app)
├── apps/notes/          # reports(노트): drafts, revisions, submission, body JSON
├── apps/imports/        # paste/table import (table.py 596 lines)
├── apps/operations/     # backup/restore, MaintenanceMiddleware, mgmt commands
├── apps/jobs/           # BackgroundJob queue; worker = `manage.py run_worker`
├── config/              # settings.py (env-driven), settings_test.py, urls.py
└── tests/               # see tests/AGENTS.md
```

## WHERE TO LOOK
| Task | Location |
|------|----------|
| New write endpoint | `apps/<app>/services.py` (logic) + thin `api.py` |
| Input/output dataclasses | `apps/<app>/contracts.py`, shared ones in `apps/core/contracts.py` |
| Permission rule | `apps/authorization/policy.py` `RULES` (unknown action = deny) |
| Error codes / HTTP mapping | `apps/core/errors.py` (`DomainError` subclasses, `exception_handler`) |
| Lookups | `apps/core/validation.py` (`get_or_404`, `uuid_of`, `date_or_none`, `norm_code`) |
| Maintenance 503 gate | `apps/operations/middleware.py` (only place; do not re-check in APIs) |
| Search index refresh | `apps/search/indexing.py` (`index_draft`, `index_revision`) |
| Management commands | `apps/operations/management/commands/` (backup_create, backup_restore, restore_verify, record_restore_drill, seed_synthetic) |

## CONVENTIONS
- Service signature: `fn(actor: ActorContext, ..., meta: CommandMeta)`; writes return `MutationResult(resource_id, version, replayed)`.
- Write order: `authorize(actor, action, ResourceRef|SYSTEM, owner_id=)` FIRST, then `run_once(actor, action, target_key, meta, payload, fn)` (`fn() -> (id, version)`), then `append_event(...)` inside the same transaction.
- `authorize` reads roles from DB every request; revocation applies on the next request. Roles: manager / approver / author; Author and Approver are exclusive.
- Reads hide existence: missing and forbidden both raise `NotFoundError`.
- Validation lives in services (`ValidationFailedError(fields=...)`), not DRF serializers. `IntegrityError` on unique fields is converted to `ValidationFailedError`.
- Concurrency: `select_for_update` + `row_version` -> `StateConflictError`; note drafts use ETag `"draft-{note_id}-{version}"` (missing = 400, mismatch = 412). No force-overwrite path.
- Work date uses `ZoneInfo("Asia/Seoul")`; record timestamps are server time.
- Size caps in module constants: `TEXT_FIELDS`, `MAX_BODY_BYTES`, `MAX_PASTE_BYTES` (1 MB).
- Docstrings cite decision IDs, e.g. `(FR-026, A-22·A-27, D-18)`. Keep doing it.
- Error messages are Korean class attributes (`status`, `code`, `message`).

## ANTI-PATTERNS
- Permission checks in DRF permission classes or only in the UI. Server service layer is the gate.
- Calling `run_once` before `authorize` (`run_once` docstring: caller authorizes first).
- New ORM access from `api.py`; keep `.objects` in services/models.
- Updating/deleting `AuditEvent`, submitted revisions, or stored asset bytes (`apps/assets/storage`).
- Broad `except Exception` without `# noqa: BLE001` and a recorded failure state.
- Adding new cross-module imports of underscore helpers. Known debt: `catalog.services._project_write` (used by `imports.table`), `notes.services._can/_view/_readable_draft/_require_editable` (used by `notes.submission`).
- Known debt: circular import `notes.services` <-> `notes.submission` (bottom-of-file import, line ~477); keep import order intact.
- Raw SQL outside `apps/operations` backup/maintenance paths.

## COMMANDS
```bash
cd backend && .venv/Scripts/python -m pytest -q          # SQLite
$env:ELN_TEST_PG=1; .venv/Scripts/python -m pytest -q    # embedded PostgreSQL (pgserver)
.venv/Scripts/python manage.py makemigrations --check --dry-run
.venv/Scripts/python manage.py run_worker                # background jobs
.venv/Scripts/pip install -r requirements.lock
```

## NOTES
- `dev.sqlite3`, `e2e.sqlite3` are local binary DBs; never diff or commit changes.
- Hotspots: `catalog/experiments.py` (719), `imports/table.py` (596), `notes/services.py` (480). `catalog.models` (77 refs) and `notes.models` (70 refs) changes ripple everywhere; check migrations together.
