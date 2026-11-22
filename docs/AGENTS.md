# docs/ - Korean product, decision, design and test docs

## OVERVIEW
Source of truth for scope and contracts (33 Markdown files, ~13k lines). Score ~16, distinct domain: prose with strict ID/status rules; code follows these docs.

## STRUCTURE
```
docs/
├── product/          # prd.md (FR-/NFR-), functional-spec.md (SC- screens, state transitions)
├── decisions/        # decision-log.md: ch.1 확정 (A-), ch.2 설계 제안 (D-), ch.3 결정 필요 (O-)
├── design/           # architecture.md, data-model.md, api-and-permissions.md + per-task tNN-*-spec.md
├── plans/            # implementation-plan.md (T01~T50 + work logs), traceability.md (FR->T->AT), sketch-pages-plan.md
├── testing/          # acceptance-and-operations.md (AT-, backup/restore/deploy)
├── references/       # sources.md (S01~S10)
├── release-evidence/ # dated test evidence
└── superpowers/plans/# dated execution plans
```

## WHERE TO LOOK
| Question | File |
|----------|------|
| Endpoint, permission code, 412/409 rules | `design/api-and-permissions.md` (most referenced: 21 files) |
| Entity, numbering, immutable records | `design/data-model.md` |
| Module boundaries, session/CSRF, upload defense | `design/architecture.md` |
| Minimal permissions (roles, owner checks) | `design/t35-minimal-permissions-spec.md` |
| A task's screen design | `design/tNN-*-spec.md` (status line says 구현 YYYY-MM-DD or 구현 전/미구현) |
| Which AT covers a FR | `plans/traceability.md` |

## CONVENTIONS
- Line 2 of every doc: `> 상태 · 갱신일 · 관련 문서` (variants exist; keep the three parts).
- Item status only 확정 / 설계 제안 / 결정 필요; 결정 필요 carries an interim rule and decision date.
- Decision ranges written `A-101~A-105`; code docstrings cite the same IDs.
- Superseded items: strike through (`~~...~~`) + 대체됨/폐지, keep the number.
- Implementation deviations go in the spec's closing 편차 chapter.
- Task work logs: blockquote under the T entry in `implementation-plan.md`.
- Scope/requirement change = same change edits `product/prd.md`, `decisions/decision-log.md`, `plans/traceability.md`.
- Source links: `../references/sources.md#s04`.

## ANTI-PATTERNS
- Writing a 설계 제안 as 확정, or recording an unconfirmed fact as a user decision.
- Reusing or renumbering IDs, including retired AT numbers (AT-031, AT-055, AT-074, AT-080, AT-138, AT-143 ...).
- Claiming a test passed that was not run; acceptance product tests are still unrun.
- Numbers for performance/RPO/RTO without "제안 목표" before measurement.
- Updating `traceability.md` without `implementation-plan.md` (both record AT replacements).
- Documenting unbuilt features as menus/APIs or feature flags.

## NOTES
- Stale reference: specs mention `ops/restore/test_upgrade.sh` (~27x) but A-105 deleted it; only `ops/restore/test_restore.sh` exists.
- Large files - read in ranges: `design/t48-experiment-formulation-select-spec.md` (1514, unimplemented), `design/t38-t42-flat-ux-spec.md` (716), `plans/implementation-plan.md` (662).
- `data-model.md` mixes struck-out history with current rules; read the unstruck text.
- Shell commands in docs are bash (`.sh`); this workstation is Windows PowerShell.
