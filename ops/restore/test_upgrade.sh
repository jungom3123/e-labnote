#!/usr/bin/env bash
# 구버전 데이터 호환 시험 (AT-055). OLD_REF(기본: MVP 시험 증빙 커밋) 코드로 만든 DB·백업 세트를
# 현재 코드로 (A) 그대로 마이그레이션하고 (B) 마이그레이션 실패 시 복구 경로인 '격리 새 환경 복원'을 한다.
# 두 경로 모두 개정본·서명·검토 결정 지문이 같고 현재 코드로 열람·비교·검색·내보내기·복사가 되어야 한다.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OLD_REF="${OLD_REF:-0ed92b5498c63af94c2412cb9265854ba85065b6}"  # MVP 시험 증빙 커밋
if [ -n "${PYTHON:-}" ]; then PY="$PYTHON"
elif [ -x "$ROOT/backend/.venv/Scripts/python.exe" ]; then PY="$ROOT/backend/.venv/Scripts/python.exe"
else PY="$ROOT/backend/.venv/bin/python"; fi
WORK="$(mktemp -d)"
OLD="$WORK/old-code"
cleanup() { git -C "$ROOT" worktree remove --force "$OLD" >/dev/null 2>&1 || true; rm -rf "$WORK"; }
trap cleanup EXIT
export DJANGO_DEBUG=1 PYTHONIOENCODING=utf-8 DJANGO_SECRET_KEY="upgrade-drill-not-a-real-secret"
HERE="$ROOT/ops/restore"

old() { (cd "$OLD/backend" && "$PY" manage.py "$@"); }
new() { (cd "$ROOT/backend" && "$PY" manage.py "$@"); }

echo "== 1. 구버전($OLD_REF) 코드로 합성 데이터·백업 세트 생성"
git -C "$ROOT" worktree add --detach "$OLD" "$OLD_REF" >/dev/null
export SQLITE_PATH="$WORK/old.sqlite3" ASSET_ROOT="$WORK/old-assets" FACTS="$WORK/facts.json"
old migrate --noinput -v 0
old seed_synthetic
# 옛 실험·수행(차시)·배합 버전 합성 데이터: 0006 이관 확인이 빈 검사가 되지 않게 한다(T30)
old shell -c "
from apps.accounts.models import User
from apps.catalog.models import Collection, ExecutionRecord, Experiment, Formulation, FormulationVersion, MeasurementResult, Sample
from apps.projects.models import Project
admin, p = User.objects.get(login_name='drill-admin'), Project.objects.first()
c = Collection.objects.create(scope='PROJECT', name='drill', project=p)
v = FormulationVersion.objects.create(formulation=Formulation.objects.create(collection=c, code='DRILL-F1', name='x'), version_no=1, registration_status='REFERENCE_ONLY', created_by=admin)
e = Experiment.objects.create(project=p, code='0077', title='옛 실험', created_by=admin)
[ExecutionRecord.objects.create(experiment=e, formulation_version=v, executed_date=d, created_by=admin) for d in ('2026-10-02', '2026-10-01')]
# 연결될 항목이 없는 옛 측정 결과(0007 item 보정·복원 보정 확인, T31)
smp = Sample.objects.create(experiment=e, code='S-DRILL')
MeasurementResult.objects.create(sample=smp, metric_name='드릴점도', unit='cP', value_text='1', value_decimal=1, value_status='MEASURED')
MeasurementResult.objects.create(sample=smp, metric_name='드릴점도', unit='cP', value_status='NOT_MEASURED')
# 옛 대표 실험 LINKED 초안 1건·NONE 초안 1건(프로젝트에 묶인 옛 노트): notes 0005 이관·복원 보정 확인(T32)
from apps.notes.models import Note, NoteWorkingCopy
for seq, state, ref in ((900, 'LINKED', e), (901, 'NONE', None)):
    n = Note.objects.create(project=p, seq=seq, display_number=f'DRILL-{seq:04d}', author_user=admin, responsible_user=admin)
    NoteWorkingCopy.objects.create(note=n, work_date='2026-10-03', updated_by=admin, primary_experiment_state=state, primary_experiment=ref,
                                   experiment_none_reason='ONE_OFF' if state == 'NONE' else None)
"
# T36: CLOSED 프로젝트(열린 검토 없음 1개, 있음 1개)·참여자 1행 — 모두 ARCHIVED로 이관되는지 확인
old shell -c "
from apps.accounts.models import User
from apps.notes.models import NoteRevision
from apps.projects.models import Project, ProjectMembership
from apps.reviews.models import ReviewRequest
admin = User.objects.get(login_name='drill-admin')
c1 = Project.objects.create(code='OLDCLS', name='옛 종료', status='CLOSED', created_by=admin)
c2 = Project.objects.create(code='OLDCLS2', name='옛 종료(열린 검토)', status='CLOSED', created_by=admin)
ProjectMembership.objects.create(project=c1, user=admin)
rr = ReviewRequest.objects.first()
Project.objects.filter(id=rr.note_revision.note.project_id).update(status='CLOSED')  # 승인 끝난 시드 프로젝트도 종료 상태
"
# T36: 묶음 해체 이관 확인용 합성 데이터(OLD_REF에는 배합표 열이 없어 배합표는 만들 수 없다 — ID 보존은 pytest 이관 시험이 맡는다) — 같은 코드 원료 둘(서로 다른 묶음), 개인·연구실 기본 템플릿, '실험 첨부' 묶음의 원본
old shell -c "
import json, os
from apps.accounts.models import User
from apps.assets.models import Asset, AssetVersion
from apps.catalog.models import Collection, Formulation, Material
from apps.notes.models import DraftCheckpoint
from apps.projects.models import Project
from apps.reviews.models import InternalAttestation
from apps.templates.models import Template
admin, p = User.objects.get(login_name='drill-admin'), Project.objects.get(code='DRILL')
mine = Collection.objects.create(scope='PERSONAL', owner_user=admin, name='개인묶음')
lab = Collection.objects.create(scope='LAB', name='연구실')
attach = Collection.objects.create(scope='LAB', name='실험 첨부')
Material.objects.create(collection=mine, code='DUP-1', name='원료 A')
Material.objects.create(collection=lab, code='DUP-1', name='원료 B')
Template.objects.create(collection=mine, name='개인 기본', is_default=True)
Template.objects.create(collection=lab, name='연구실 기본', is_default=True)
Asset.objects.create(collection=attach, owner_user=admin, display_name='실험첨부.png')
facts = {'closed': Project.objects.filter(status='CLOSED').count(), 'materials': Material.objects.count(),
         'attestations': InternalAttestation.objects.count(), 'checkpoints': DraftCheckpoint.objects.count(),
         'asset_versions': AssetVersion.objects.count(), 'templates': Template.objects.count()}
json.dump(facts, open(os.environ['FACTS'], 'w', encoding='utf-8'))
"
old backup_create --target "$WORK/backup"
FINGERPRINT_OUT="$WORK/before.json" old shell -c "$(cat "$HERE/fingerprint.py")"

echo "== 2A. 같은 DB를 현재 코드로 마이그레이션"
cp "$WORK/old.sqlite3" "$WORK/upgraded.sqlite3"; cp -r "$WORK/old-assets" "$WORK/upgraded-assets"
export SQLITE_PATH="$WORK/upgraded.sqlite3" ASSET_ROOT="$WORK/upgraded-assets"
new migrate --noinput -v 0
new shell -c "from apps.authorization.models import PermissionGrant as G; n = G.objects.filter(action='role.manager', user__is_active=True).count(); print('role.manager rows:', n); raise SystemExit(0 if n else 'FAIL: 0004 적용 뒤 Manager가 없다(createsuperuser 필요)')"
new shell -c "from apps.catalog.models import MeasurementResult as M; t = M.objects.filter(metric_name='드릴점도').count(); n = M.objects.filter(item__isnull=True).count(); raise SystemExit(0 if n == 0 and t == 2 else f'FAIL: item 미연결 측정 결과 {n}건 (드릴점도 {t}건)')"
new shell -c "from apps.catalog.models import FormulationTable as C; bad = C.objects.exclude(table_position=1, table_role='').count(); raise SystemExit(0 if bad == 0 else f'FAIL: 0005 적용 뒤 기존 배합표 기본값이 다르다 {bad}건')"
new shell -c "from apps.catalog.models import Experiment as E, ExecutionRecord as X, ExecutionFormulation as F; seeded = E.objects.count() + X.objects.count(); bad = E.objects.exclude(status='SUBMITTED').count() + X.objects.filter(run_no=0).count() + X.objects.filter(formulation_version__isnull=False).exclude(id__in=F.objects.values('execution_id')).count(); raise SystemExit(0 if seeded > 0 and bad == 0 and E.objects.filter(code='0077').exists() else f'FAIL: 0006 적용 뒤 옛 실험·차시 이관 누락 {bad}건 (시드 {seeded}건)')"
new shell -c "from apps.notes.models import Note as N, NoteExperiment as X, NoteWorkingCopy as W; from apps.accounts.models import User as U; from django.db.models import Count; linked = X.objects.filter(note__display_number='DRILL-0900', experiment__code='0077').count(); none = W.objects.filter(note__display_number='DRILL-0901', no_experiments=True).count(); kept = N.objects.filter(display_number__in=['DRILL-0900', 'DRILL-0901'], project__isnull=False).count(); dups = N.objects.values('display_number').annotate(c=Count('id')).filter(c__gt=1).count(); ini = U.objects.exclude(initials='').count(); ok = linked == 1 and X.objects.count() == 1 and none == 1 and kept == 2 and dups == 0 and ini == 0; raise SystemExit(0 if ok else f'FAIL: 2A 적용 뒤 notes 0005 이관이 다르다 linked={linked} none={none} project유지={kept} 번호중복={dups} 이니셜있는계정={ini}')"
LABEL="2A 적용 뒤" new shell -c "$(cat "$HERE/t36_check.py")"
new shell -c "from apps.projects.models import Project as P; from apps.audit.models import AuditEvent as A; n = P.objects.filter(status='ARCHIVED').count(); ev = A.objects.filter(action='project.lifecycle_changed', before_ref='CLOSED', after_ref='ARCHIVED').count(); raise SystemExit(0 if n == 3 and ev == 3 and P.objects.filter(code__in=['OLDCLS', 'OLDCLS2']).count() == 2 and not P.objects.exclude(status__in=['ACTIVE', 'ARCHIVED']).exists() else f'FAIL: 2A 적용 뒤 CLOSED 이관이 다르다 archived={n} 감사={ev}')"
FINGERPRINT_OUT="$WORK/upgraded.json" new shell -c "$(cat "$HERE/fingerprint.py")"
cmp "$WORK/before.json" "$WORK/upgraded.json" || { echo "FAIL: 마이그레이션 뒤 개정본·서명·검토 결정이 바뀌었다"; exit 1; }
new shell -c "$(cat "$HERE/read_check.py")"

echo "== 2B. 복구 경로: 구버전 백업 세트를 현재 코드의 격리 새 환경에 복원"
export SQLITE_PATH="$WORK/restored.sqlite3" ASSET_ROOT="$WORK/restored-assets"
new migrate --noinput -v 0
new backup_restore --source "$WORK/backup"
new restore_verify --source "$WORK/backup" --evidence "$WORK/evidence.json" || { cat "$WORK/evidence.json" 2>/dev/null | head -c 1500; exit 1; }
new shell -c "from apps.catalog.models import Experiment as E, ExecutionRecord as X, ExecutionFormulation as F; e = E.objects.get(code='0077'); runs = list(X.objects.filter(experiment=e).order_by('run_no')); ok = e.status == 'SUBMITTED' and [r.run_no for r in runs] == list(range(1, len(runs) + 1)) and len(runs) == 2 and e.run_seq == 2 and F.objects.filter(execution__experiment=e, slot_id='s1').count() == 2 and E.objects.exclude(status='SUBMITTED').count() == 0; raise SystemExit(0 if ok else f'FAIL: 복원(2B) 뒤 옛 실험 변환이 다르다 status={e.status} runs={[r.run_no for r in runs]} run_seq={e.run_seq}')"
new shell -c "from apps.catalog.models import MeasurementResult as M; t = M.objects.filter(metric_name='드릴점도', value_status__in=['MEASURED', 'NOT_MEASURED']).count(); n = M.objects.filter(item__isnull=True).count(); raise SystemExit(0 if n == 0 and t == 2 else f'FAIL: item 미연결 측정 결과 {n}건 (드릴점도 {t}건)')"
new shell -c "from apps.notes.models import Note as N, NoteExperiment as X, NoteWorkingCopy as W; from apps.accounts.models import User as U; from django.db.models import Count; linked = X.objects.filter(note__display_number='DRILL-0900', experiment__code='0077').count(); none = W.objects.filter(note__display_number='DRILL-0901', no_experiments=True).count(); kept = N.objects.filter(display_number__in=['DRILL-0900', 'DRILL-0901'], project__isnull=False).count(); dups = N.objects.values('display_number').annotate(c=Count('id')).filter(c__gt=1).count(); ini = U.objects.exclude(initials='').count(); ok = linked == 1 and X.objects.count() == 1 and none == 1 and kept == 2 and dups == 0 and ini == 0; raise SystemExit(0 if ok else f'FAIL: 복원(2B) 뒤 notes 0005 이관이 다르다 linked={linked} none={none} project유지={kept} 번호중복={dups} 이니셜있는계정={ini}')"
LABEL="복원(2B) 뒤" new shell -c "$(cat "$HERE/t36_check.py")"
new shell -c "from apps.projects.models import Project as P; from apps.audit.models import AuditEvent as A; n = P.objects.filter(status='ARCHIVED').count(); ev = A.objects.filter(action='project.lifecycle_changed', before_ref='CLOSED', after_ref='ARCHIVED').count(); raise SystemExit(0 if n == 3 and ev == 3 and P.objects.filter(code__in=['OLDCLS', 'OLDCLS2']).count() == 2 and not P.objects.exclude(status__in=['ACTIVE', 'ARCHIVED']).exists() else f'FAIL: 복원(2B) 뒤 CLOSED 이관이 다르다 archived={n} 감사={ev}')"
FINGERPRINT_OUT="$WORK/restored.json" new shell -c "$(cat "$HERE/fingerprint.py")"
cmp "$WORK/before.json" "$WORK/restored.json" || { echo "FAIL: 복원 뒤 개정본·서명·검토 결정이 바뀌었다"; exit 1; }
new shell -c "$(cat "$HERE/read_check.py")"
echo "구버전 데이터 호환 시험 통과"
