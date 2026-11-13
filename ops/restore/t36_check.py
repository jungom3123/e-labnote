# T36(A-89) 구버전 데이터 호환 단언. test_upgrade.sh가 2A(마이그레이션)·2B(백업 복원) 둘 다에서 `manage.py shell -c`로 실행한다.
# 환경변수: LABEL(보고용 이름), FACTS(구버전에서 뽑은 사실 JSON 경로)
import json
import os

from django.db.models import Count

from apps.assets.models import Asset, AssetVersion
from apps.audit.models import AuditEvent
from apps.authorization.models import PermissionGrant
from apps.catalog.models import ExecutionFormulation, Formulation, FormulationTable, Material
from apps.notes.models import DraftCheckpoint
from apps.projects.models import Project
from apps.reviews.models import InternalAttestation
from apps.templates.models import Template

label = os.environ["LABEL"]
facts = json.load(open(os.environ["FACTS"], encoding="utf-8"))


def need(ok, msg):
    if not ok:
        raise SystemExit(f"FAIL: {label} {msg}")


# ① 배합표가 아닌 묶음의 배합은 표 없이 남고, 그 버전을 쓰던 옛 실험 차시가 그대로 읽힌다
old = Formulation.objects.get(code="DRILL-F1")
need(old.table_id is None, "DRILL-F1의 table이 NULL이 아니다")
need(ExecutionFormulation.objects.filter(formulation_version__formulation=old).exists(), "DRILL-F1 버전을 쓰던 차시 연결이 사라졌다")
# ② 배합표가 아닌 묶음은 모두 사라지고 배합표로 남지 않는다(OLD_REF에는 배합표가 없다)
need(FormulationTable.objects.count() == 0, "배합표가 아닌 묶음이 FormulationTable로 남았다")
# ③ CLOSED는 모두 ARCHIVED(감사기록 건수 = CLOSED였던 프로젝트 수)
need(not Project.objects.exclude(status__in=["ACTIVE", "ARCHIVED"]).exists(), "CLOSED가 남았다")
need(AuditEvent.objects.filter(action="project.lifecycle_changed", before_ref="CLOSED", after_ref="ARCHIVED").count() == facts["closed"], "CLOSED 이관 감사기록 건수가 다르다")
# ④ 같은 코드 원료는 둘 다 남고 코드가 서로 다르다(뒤의 것에 옛 묶음 이름)
dup = list(Material.objects.filter(code__startswith="DUP-1").order_by("code").values_list("code", flat=True))
need(len(dup) == 2 and len(set(dup)) == 2 and "DUP-1" in dup and any("(" in c for c in dup), f"같은 코드 원료 정리가 다르다 {dup}")
need(AuditEvent.objects.filter(action="material.code_deduplicated").count() == 1, "원료 코드 정리 감사기록이 1건이 아니다")
need(Material.objects.count() == facts["materials"], "원료 수가 바뀌었다")
# ⑤ 서명·체크포인트 행 수와 ⑥ 원본 버전 수가 같다
need(InternalAttestation.objects.count() == facts["attestations"], "서명 행 수가 다르다")
need(DraftCheckpoint.objects.count() == facts["checkpoints"], "체크포인트 행 수가 다르다")
need(AssetVersion.objects.count() == facts["asset_versions"], "원본 버전 수가 다르다")
# 템플릿 기본은 연구실에 하나(LAB 묶음의 것)
need(list(Template.objects.filter(is_default=True).values_list("name", flat=True)) == ["연구실 기본"], "기본 템플릿 이관이 다르다")
need(Template.objects.count() == facts["templates"], "템플릿 수가 바뀌었다")
# '실험 첨부' 묶음의 원본은 for_experiment
need(list(Asset.objects.filter(for_experiment=True).values_list("display_name", flat=True)) == ["실험첨부.png"], "for_experiment 이관이 다르다")
need(not PermissionGrant.objects.filter(scope_type="COLLECTION").exists(), "COLLECTION grant가 남았다")
print(f"PASS: {label} T36 이관 단언 통과")
