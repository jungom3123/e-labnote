# backend/tests/ - pytest-django suite

## OVERVIEW
60 test files in 4 suites sharing one fixture hub. Score ~15, distinct domain (own conftest, DB-vendor gating, security suite).

## STRUCTURE
```
tests/
├── conftest.py     # Api client, make_user, actor_for, meta, new_experiment, ensure_item
├── files.py        # synthetic docx / pdf / PNG bytes for upload tests
├── integration/    # ~40 files; test_reports.py is 800 lines
├── security/       # ~22 files; test_permissions.py, test_auth.py
├── concurrency/    # parallel-transaction races (PostgreSQL only)
└── performance/    # load tests (run in CI PostgreSQL job)
```

## WHERE TO LOOK
| Need | Use |
|------|-----|
| HTTP-level test | `api` fixture -> `Api()`; `.login(name)`, `.post(path, body, key=...)`. CSRF is enforced for real. |
| User with roles | `make_user(admin=, approver=, initials=)` - starts as Author like prod; `approver=True` removes Author |
| Service-level test | `actor_for(user)` + `meta(key=None, reason="시험")` passed to `apps.<app>.services` |
| Experiment fixture data | `new_experiment(user, project, submit=True)` |
| Legacy measurement items | `ensure_item(actor, name, unit)` |
| Permission matrix | `security/test_permissions.py` |

## CONVENTIONS
- Synthetic data only: `TEST_PASSWORD = "synthetic-Pass-1234"`, Korean placeholder names ("합성 사용자"). Never paste real research data, accounts, or tokens.
- Idempotency: pass `key=` on API calls / `meta(key=...)` to test replay; omit for a fresh random key.
- Login rotates the CSRF token; `Api.login` refreshes it - do not cache the old token.
- Parallel tests: mark `pg_only` or skip unless `connection.vendor == "postgresql"` (see `test_draft_conflicts.py`, `test_formulation_tables.py`, `test_review_races.py`).
- Settings: `config.settings_test` via `pyproject.toml` `[tool.pytest.ini_options]`; no pytest.ini.
- `_clear_cache` is autouse; tests must not depend on cache state from another test.

## ANTI-PATTERNS
- Fixed sleeps or timing-based waits for concurrency; synchronize on DB state or threads/events.
- Bypassing CSRF (`csrf=False`) except in tests that assert CSRF rejection.
- Granting roles by editing `PermissionGrant` ad hoc when `make_user` flags cover it.
- Asserting Korean message prose; assert `code` / status / fields.
- Editing `conftest.py` helpers casually: `actor_for` is used in 51 files, `meta` in 50.

## COMMANDS
```bash
.venv/Scripts/python -m pytest tests/security -q
.venv/Scripts/python -m pytest tests/integration/test_reports.py -q
$env:ELN_TEST_PG=1; .venv/Scripts/python -m pytest tests -q -s   # includes concurrency + performance
```
