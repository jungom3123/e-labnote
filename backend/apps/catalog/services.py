"""자료 식별자와 관계 (FR-009). 코드는 앞뒤 공백 제거·유니코드 NFC만 정규화한다(앞자리 0·대소문자·하이픈 보존)."""
from uuid import UUID

from django.db import IntegrityError, transaction

from apps.audit.services import append_event
from apps.authorization.policy import SYSTEM
from apps.authorization.services import authorize
from apps.catalog.models import (
    Collection, DocumentLotLink, ExecutionMaterial, ExecutionRecord, Experiment, Formulation,
    FormulationComponent, FormulationVersion, Material, MaterialLot, MeasurementResult, Sample,
    SourceDocument, SourceDocumentVersion,
)
from apps.core.contracts import ActorContext, CommandMeta, ResourceRef, VersionRef
from apps.core.errors import StateConflictError, ValidationFailedError
from apps.core.idempotency import run_once
from apps.core.validation import date_or_none, decimal_text, get_or_404 as _get, item_key, norm_code, norm_key, text, uuid_of  # noqa: F401
from apps.measurements.models import MeasurementItem
from apps.projects.models import Project


def _unique_create(model, fields_msg, **kw):
    try:
        with transaction.atomic():
            return model.objects.create(**kw)
    except IntegrityError:
        raise ValidationFailedError(fields=fields_msg)


# ---- 권한 헬퍼 ----

def _coll_target(coll: Collection) -> ResourceRef:
    """PROJECT 범위 묶음은 그 프로젝트(Author 검사), 나머지는 묶음 자체(만든 사람 검사)."""
    return ResourceRef("project", coll.project_id) if coll.scope == "PROJECT" else ResourceRef("collection", coll.id)


def creator_of(created_action: str, resource_id):
    """자료(템플릿·배합)의 소유자 = 등록 감사기록(추가 전용)의 행위자. 버전이 없어도 정해지고 바뀌지 않는다."""
    from apps.audit.models import AuditEvent

    return AuditEvent.objects.filter(action=created_action, resource_id=resource_id).values_list("actor_id", flat=True).first()


def table_owner(table: Collection):
    """배합표 소유자 = 표 생성·복사 감사기록의 행위자(T35 creator_of). 옛 기본 표는 프로젝트 만든 사람, 그것도 없으면 None(= Author 누구나)."""
    return (creator_of("formulation_table.created", table.id) or creator_of("formulation_table.copied", table.id)
            or table.project.created_by_id)


def formulation_owner(f: Formulation):
    """배합의 소유자. 배합표의 행은 표 소유자(행 단위 소유자 없음), 그 밖은 등록 감사기록 행위자."""
    return table_owner(f.collection) if f.collection.is_formulation_table else creator_of("formulation.registered", f.id)


def _collection(actor, coll_id, action) -> Collection:
    coll = _get(Collection, coll_id, "collection_id")
    authorize(actor, action, _coll_target(coll))
    return coll


def _plain_collection(actor, coll_id) -> Collection:
    """자료 등록용 묶음. 프로젝트 배합표는 표 끝점(소유자·번호 규칙)으로만 쓴다(T29)."""
    coll = _collection(actor, coll_id, "catalog.manage")
    if coll.is_formulation_table:
        raise ValidationFailedError(fields={"collection_id": "배합표에는 배합표 화면에서만 추가할 수 있습니다."})
    return coll


def _project_read(actor, project_id) -> Project:
    p = _get(Project, project_id, "project_id")
    authorize(actor, "notes.read", ResourceRef("project", p.id))
    return p


def _project_write(actor, project_id) -> Project:
    p = _get(Project, project_id, "project_id")
    authorize(actor, "notes.create", ResourceRef("project", p.id))
    if p.status != "ACTIVE":
        raise StateConflictError("진행 중인 프로젝트에서만 등록할 수 있습니다.")
    return p


def _audit(actor, action, rtype, rid, meta):
    append_event(actor, action, ResourceRef(rtype, rid), meta)


# ---- 자료 묶음 ----

def create_collection(actor: ActorContext, data: dict, meta: CommandMeta) -> UUID:
    scope = data.get("scope")
    name = text(data.get("name"), "name", max_len=200)
    kw = {"scope": scope, "name": name}
    if scope == "PERSONAL":
        kw["owner_user_id"] = actor.user_id
    elif scope == "PROJECT":
        project = _get(Project, data.get("project_id"), "project_id")
        authorize(actor, "projects.update", ResourceRef("project", project.id), owner_id=project.created_by_id)
        kw["project"] = project
    elif scope == "LAB":
        authorize(actor, "permissions.manage", SYSTEM)
    else:
        raise ValidationFailedError(fields={"scope": "PERSONAL/PROJECT/LAB 중 하나여야 합니다."})

    def apply():
        coll = Collection.objects.create(**kw)
        _audit(actor, "collection.created", "collection", coll.id, meta)
        return coll.id, 0

    return run_once(actor, "collections.create", "-", meta, {"scope": scope, "name": name, "p": str(data.get("project_id"))}, apply).resource_id


def list_collections(actor: ActorContext) -> list:
    rows = Collection.objects.all()
    return [
        {"id": str(c.id), "scope": c.scope, "name": c.name, "project_id": str(c.project_id) if c.project_id else None}
        for c in rows.order_by("scope", "name")
    ]


# ---- 실험 (프로젝트 범위) ----

def _experiment_view(e: Experiment) -> dict:
    return {"id": str(e.id), "project_id": str(e.project_id), "code": e.code, "title": e.title,
            "registration_status": e.registration_status, "row_version": e.row_version}


def register_experiment(actor: ActorContext, data: dict, meta: CommandMeta) -> UUID:
    project = _project_write(actor, data.get("project_id"))
    code, title = norm_code(data.get("code")), text(data.get("title"), "title")

    def apply():
        e = _unique_create(
            Experiment, {"code": "이 프로젝트에 이미 등록된 실험번호입니다."},
            project=project, code=code, title=title, created_by_id=actor.user_id,
        )
        _audit(actor, "experiment.registered", "experiment", e.id, meta)
        return e.id, 0

    return run_once(actor, "experiments.create", f"{project.id}:{code}", meta, {"title": title}, apply).resource_id


def list_experiments(actor: ActorContext, project_id) -> list:
    project = _project_read(actor, project_id)
    return [_experiment_view(e) for e in Experiment.objects.filter(project=project).order_by("code")]


def get_experiment(actor: ActorContext, experiment_id) -> dict:
    e = _get(Experiment, experiment_id, "experiment_id")
    authorize(actor, "notes.read", ResourceRef("project", e.project_id))
    return _experiment_view(e)


def update_experiment(actor: ActorContext, experiment_id, title, expected_version: int, meta: CommandMeta):
    """제목만 수정한다. 과거 노트 스냅샷의 당시 표시값은 바뀌지 않는다."""
    e = _get(Experiment, experiment_id, "experiment_id")
    authorize(actor, "notes.create", ResourceRef("project", e.project_id))
    title = text(title, "title")

    def apply():
        locked = Experiment.objects.select_for_update().get(id=e.id)
        if locked.row_version != expected_version:
            raise StateConflictError()
        locked.title = title
        locked.row_version += 1
        locked.save(update_fields=["title", "row_version"])
        _audit(actor, "experiment.updated", "experiment", e.id, meta)
        return e.id, locked.row_version

    return run_once(actor, "experiments.update", str(e.id), meta, {"title": title, "v": expected_version}, apply)


# ---- 원료·로트 ----

def register_material(actor: ActorContext, data: dict, meta: CommandMeta) -> UUID:
    coll = _plain_collection(actor, data.get("collection_id"))
    code = norm_code(data.get("code"))
    fields = dict(
        name=text(data.get("name"), "name"),
        supplier_name=text(data.get("supplier_name"), "supplier_name", required=False, max_len=200),
        grade=text(data.get("grade"), "grade", required=False, max_len=100),
        aliases=[str(a).strip() for a in (data.get("aliases") or []) if str(a).strip()],
    )

    def apply():
        m = _unique_create(Material, {"code": "이 자료실에 이미 있는 원료 코드입니다."}, collection=coll, code=code, **fields)
        _audit(actor, "material.registered", "material", m.id, meta)
        return m.id, 0

    return run_once(actor, "materials.create", f"{coll.id}:{code}", meta, fields, apply).resource_id


def list_materials(actor: ActorContext, collection_id=None, q=None) -> list:
    """collection_id가 있으면 그 자료실, 없으면 전체. q는 코드·이름·별칭 부분 일치(공백·대소문자 무시), 최대 20건(T29)."""
    if collection_id:
        qs = Material.objects.filter(collection=_collection(actor, collection_id, "catalog.read"))
    else:
        authorize(actor, "catalog.read", SYSTEM)
        qs = Material.objects.all()
    rows = qs.order_by("name" if q or not collection_id else "code", "code")
    key = norm_key(q)
    if key:
        # shortcut: 원료 전체 로드 후 파이썬 필터(연구실 규모 수백 건 전제), 수천 건을 넘으면 code·name DB 검색으로 바꾼다
        rows = [m for m in rows if any(key in norm_key(v) for v in (m.code, m.name, *m.aliases))][:20]
    elif not collection_id:
        # shortcut: 자료실·검색어 없는 전체 조회는 이름순 50건만(호출하는 화면 없음), 필요해지면 페이지 나누기
        rows = rows[:50]
    return [
        {"id": str(m.id), "code": m.code, "name": m.name, "supplier_name": m.supplier_name, "grade": m.grade,
         "aliases": m.aliases, "collection_id": str(m.collection_id)}
        for m in rows
    ]


def register_lot(actor: ActorContext, data: dict, meta: CommandMeta) -> UUID:
    material = _get(Material, data.get("material_id"), "material_id")
    authorize(actor, "catalog.manage", _coll_target(material.collection))
    code = norm_code(data.get("supplier_lot_code"), "supplier_lot_code")
    received = date_or_none(data.get("received_date"), "received_date")
    notes = text(data.get("notes"), "notes", required=False, max_len=2000)

    def apply():
        lot = _unique_create(
            MaterialLot, {"supplier_lot_code": "이미 등록된 로트입니다."},
            material=material, supplier_lot_code=code, received_date=received, notes=notes,
        )
        _audit(actor, "material_lot.registered", "material_lot", lot.id, meta)
        return lot.id, 0

    return run_once(actor, "lots.create", f"{material.id}:{code}", meta, {"r": str(received), "n": notes}, apply).resource_id


def list_lots(actor: ActorContext, material_id) -> list:
    material = _get(Material, material_id, "material_id")
    authorize(actor, "catalog.read", ResourceRef("collection", material.collection_id))
    return [
        {"id": str(lot.id), "supplier_lot_code": lot.supplier_lot_code,
         "received_date": lot.received_date.isoformat() if lot.received_date else None}
        for lot in material.lots.order_by("supplier_lot_code")
    ]


def trace_lot(actor: ActorContext, lot_id) -> dict:
    """로트 ↔ 문서(COA 등) ↔ 실험 수행."""
    lot = _get(MaterialLot, lot_id, "lot_id")
    authorize(actor, "catalog.read", ResourceRef("collection", lot.material.collection_id))
    docs = [
        {"document_version_id": str(link.document_version_id), "type": link.document_version.document.type,
         "revision_code": link.document_version.revision_code}
        for link in lot.document_links.select_related("document_version__document")
    ]
    executions = [
        {"execution_id": str(em.execution_id), "experiment_code": em.execution.experiment.code,
         "executed_date": em.execution.executed_date.isoformat()}
        for em in lot.executions.select_related("execution__experiment")
    ]
    return {"id": str(lot.id), "material_code": lot.material.code, "supplier_lot_code": lot.supplier_lot_code,
            "documents": docs, "executions": executions}


# ---- 배합 ----

def register_formulation(actor: ActorContext, data: dict, meta: CommandMeta) -> UUID:
    coll = _plain_collection(actor, data.get("collection_id"))
    code, name = norm_code(data.get("code")), text(data.get("name"), "name")

    def apply():
        f = _unique_create(Formulation, {"code": "이 자료실에 이미 있는 배합 코드입니다."}, collection=coll, code=code, name=name)
        _audit(actor, "formulation.registered", "formulation", f.id, meta)
        return f.id, 0

    return run_once(actor, "formulations.create", f"{coll.id}:{code}", meta, {"name": name}, apply).resource_id


def list_formulations(actor: ActorContext, collection_id) -> list:
    coll = _collection(actor, collection_id, "catalog.read")
    return [
        {"id": str(f.id), "code": f.code, "name": f.name, "active": f.active,
         "latest_version": f.versions.order_by("-version_no").values_list("version_no", flat=True).first()}
        for f in Formulation.objects.filter(collection=coll).order_by("code")
    ]


def create_formulation_version(actor: ActorContext, formulation_id, data: dict, meta: CommandMeta) -> VersionRef:
    f = _get(Formulation, formulation_id, "formulation_id")
    authorize(actor, "catalog.manage", _coll_target(f.collection), owner_id=formulation_owner(f))
    status = data.get("registration_status")
    components = data.get("components") or []
    if status not in ("REFERENCE_ONLY", "STRUCTURED"):
        raise ValidationFailedError(fields={"registration_status": "REFERENCE_ONLY 또는 STRUCTURED"})
    if status == "REFERENCE_ONLY" and components:
        raise ValidationFailedError(fields={"components": "번호만 등록하는 버전에는 구성을 넣지 않습니다."})
    if status == "STRUCTURED" and not components:
        raise ValidationFailedError(fields={"components": "정식 배합 버전에는 구성이 필요합니다."})
    rows = []
    for i, c in enumerate(components):
        c = c if isinstance(c, dict) else {}
        material = None
        if c.get("material_id"):
            material = _get(Material, c["material_id"], f"components.{i}.material_id")
            if material.collection_id != f.collection_id:
                authorize(actor, "catalog.read", ResourceRef("collection", material.collection_id))
        raw, d = decimal_text(c.get("amount"), f"components.{i}.amount")
        rows.append(dict(material=material, row_order=i, amount_text=raw, amount_decimal=d,
                         unit=text(c.get("unit"), f"components.{i}.unit", max_len=30),
                         display_text=text(c.get("display_text"), "display_text", required=False)))
    metadata = data.get("metadata") if isinstance(data.get("metadata"), dict) else {}

    def apply():
        Formulation.objects.select_for_update().get(id=f.id)  # 버전 번호 경쟁 방지
        no = (f.versions.order_by("-version_no").values_list("version_no", flat=True).first() or 0) + 1
        v = FormulationVersion.objects.create(
            formulation=f, version_no=no, registration_status=status, frozen_metadata=metadata, created_by_id=actor.user_id
        )
        for r in rows:
            FormulationComponent.objects.create(formulation_version=v, **r)
        _audit(actor, "formulation.version_created", "formulation_version", v.id, meta)
        return v.id, no

    payload = {"s": status, "c": [{k: str(v) for k, v in r.items()} for r in rows], "m": metadata}
    r = run_once(actor, "formulations.version", str(f.id), meta, payload, apply)
    return VersionRef(r.resource_id, r.version)


def list_formulation_versions(actor: ActorContext, formulation_id) -> list:
    f = _get(Formulation, formulation_id, "formulation_id")
    authorize(actor, "catalog.read", ResourceRef("collection", f.collection_id))
    return [
        {"id": str(v.id), "version_no": v.version_no, "registration_status": v.registration_status,
         "components": [
             {"material_id": str(c.material_id) if c.material_id else None, "amount": c.amount_text, "unit": c.unit,
              "display_text": c.display_text}
             for c in v.components.order_by("row_order")
         ]}
        for v in f.versions.order_by("version_no")
    ]


# ---- 문서 (SDS/TDS/COA 등) ----

def register_document(actor: ActorContext, data: dict, meta: CommandMeta) -> UUID:
    coll = _plain_collection(actor, data.get("collection_id"))
    dtype = data.get("type")
    if dtype not in SourceDocument.TYPES:
        raise ValidationFailedError(fields={"type": "문서 종류를 선택하세요."})
    material = None
    if data.get("material_id"):
        material = _get(Material, data["material_id"], "material_id")
        authorize(actor, "catalog.read", ResourceRef("collection", material.collection_id))
    title = text(data.get("title"), "title")
    supplier = text(data.get("supplier_name"), "supplier_name", required=False, max_len=200)

    def apply():
        d = SourceDocument.objects.create(collection=coll, type=dtype, title=title, material=material, supplier_name=supplier)
        _audit(actor, "document.registered", "source_document", d.id, meta)
        return d.id, 0

    return run_once(actor, "documents.create", str(coll.id), meta, {"t": dtype, "title": title, "m": str(material and material.id)}, apply).resource_id


def add_document_version(actor: ActorContext, document_id, data: dict, meta: CommandMeta) -> UUID:
    doc = _get(SourceDocument, document_id, "document_id")
    authorize(actor, "catalog.manage", _coll_target(doc.collection))
    revision = text(data.get("revision_code"), "revision_code", max_len=50)
    issued = date_or_none(data.get("issued_date"), "issued_date")
    lots = [_get(MaterialLot, x, "lot_ids") for x in (data.get("lot_ids") or [])]
    for lot in lots:
        authorize(actor, "catalog.read", ResourceRef("collection", lot.material.collection_id))
    asset_version = None
    if data.get("asset_version_id"):
        from apps.assets.models import AssetVersion

        asset_version = _get(AssetVersion, data["asset_version_id"], "asset_version_id")
        authorize(actor, "assets.read", ResourceRef("collection", asset_version.asset.collection_id))
        if asset_version.scan.state != "CLEAN":
            raise ValidationFailedError(fields={"asset_version_id": "안전 검사를 통과한 원본만 연결할 수 있습니다."})

    def apply():
        v = SourceDocumentVersion.objects.create(
            document=doc, revision_code=revision, issued_date=issued,
            source_kind="FILE" if asset_version else "MANUAL_ENTRY",
            asset_version_id=asset_version.id if asset_version else None,
        )
        for lot in lots:
            DocumentLotLink.objects.create(document_version=v, material_lot=lot)
        _audit(actor, "document.version_added", "source_document_version", v.id, meta)
        return v.id, 0

    payload = {"r": revision, "i": str(issued), "l": sorted(str(x.id) for x in lots), "a": str(asset_version and asset_version.id)}
    return run_once(actor, "documents.version", str(doc.id), meta, payload, apply).resource_id


def list_documents(actor: ActorContext, collection_id) -> list:
    coll = _collection(actor, collection_id, "catalog.read")
    return [
        {"id": str(d.id), "type": d.type, "title": d.title, "material_id": str(d.material_id) if d.material_id else None,
         "versions": [{"id": str(v.id), "revision_code": v.revision_code, "source_kind": v.source_kind,
                       "issued_date": v.issued_date.isoformat() if v.issued_date else None}
                      for v in d.versions.order_by("created_at")]}
        for d in SourceDocument.objects.filter(collection=coll).order_by("type", "title")
    ]


# ---- 수행·시료·측정 (실험의 프로젝트 범위) ----

def _experiment_write(actor, experiment_id) -> Experiment:
    e = _get(Experiment, experiment_id, "experiment_id")
    _project_write(actor, e.project_id)
    return e


def record_execution(actor: ActorContext, data: dict, meta: CommandMeta) -> UUID:
    e = _experiment_write(actor, data.get("experiment_id"))
    executed = date_or_none(data.get("executed_date"), "executed_date")
    if executed is None:
        raise ValidationFailedError(fields={"executed_date": "수행일을 입력하세요."})
    fv = None
    if data.get("formulation_version_id"):
        fv = _get(FormulationVersion, data["formulation_version_id"], "formulation_version_id")
        authorize(actor, "catalog.read", ResourceRef("collection", fv.formulation.collection_id))
    materials = []
    for i, m in enumerate(data.get("materials") or []):
        m = m if isinstance(m, dict) else {}
        lot = _get(MaterialLot, m.get("material_lot_id"), f"materials.{i}.material_lot_id")
        authorize(actor, "catalog.read", ResourceRef("collection", lot.material.collection_id))
        raw, _ = decimal_text(m.get("actual_value"), f"materials.{i}.actual_value")
        materials.append((lot, raw, text(m.get("unit"), f"materials.{i}.unit", max_len=30)))

    def apply():
        ex = ExecutionRecord.objects.create(experiment=e, formulation_version=fv, executed_date=executed, created_by_id=actor.user_id)
        for lot, raw, unit in materials:
            ExecutionMaterial.objects.create(execution=ex, material_lot=lot, actual_value=raw, unit=unit)
        _audit(actor, "execution.recorded", "execution", ex.id, meta)
        return ex.id, 0

    payload = {"d": str(executed), "fv": str(fv and fv.id), "m": [(str(lot.id), raw, unit) for lot, raw, unit in materials]}
    return run_once(actor, "executions.create", str(e.id), meta, payload, apply).resource_id


def register_sample(actor: ActorContext, data: dict, meta: CommandMeta) -> UUID:
    e = _experiment_write(actor, data.get("experiment_id"))
    code = norm_code(data.get("code"))
    execution = None
    if data.get("execution_id"):
        execution = _get(ExecutionRecord, data["execution_id"], "execution_id")
        if execution.experiment_id != e.id:
            raise ValidationFailedError(fields={"execution_id": "같은 실험의 수행 기록만 연결할 수 있습니다."})
    desc = text(data.get("description"), "description", required=False, max_len=2000)

    def apply():
        s = _unique_create(Sample, {"code": "이 실험에 이미 있는 시료번호입니다."}, experiment=e, execution=execution, code=code, description=desc)
        _audit(actor, "sample.registered", "sample", s.id, meta)
        return s.id, 0

    return run_once(actor, "samples.create", f"{e.id}:{code}", meta, {"x": str(execution and execution.id), "d": desc}, apply).resource_id


def record_measurement(actor: ActorContext, data: dict, meta: CommandMeta) -> UUID:
    sample = _get(Sample, data.get("sample_id"), "sample_id")
    _project_write(actor, sample.experiment.project_id)
    status = data.get("value_status")
    if status not in MeasurementResult.STATUSES:
        raise ValidationFailedError(fields={"value_status": "값 상태를 선택하세요."})
    has_value = str(data.get("value") or "").strip() != ""
    if status == "MEASURED" and not has_value:
        raise ValidationFailedError(fields={"value": "측정값을 입력하세요."})
    if status != "MEASURED" and has_value:
        raise ValidationFailedError(fields={"value": "측정하지 않은 결과에는 값을 넣지 않습니다(0으로 대체 금지)."})
    raw, d = decimal_text(data.get("value"), "value") if has_value else ("", None)
    fields = dict(
        metric_name=text(data.get("metric_name"), "metric_name", max_len=200),
        unit=text(data.get("unit"), "unit", max_len=30),
        method=text(data.get("method"), "method", required=False, max_len=200),
        conditions=data.get("conditions") if isinstance(data.get("conditions"), dict) else {},
        source_locator=text(data.get("source_locator"), "source_locator", required=False, max_len=200),
    )

    item = MeasurementItem.objects.filter(key=item_key(fields["metric_name"], fields["unit"])).first()  # 요청키 payload에는 넣지 않는다

    def apply():
        m = MeasurementResult.objects.create(sample=sample, value_status=status, value_text=raw, value_decimal=d, item=item, **fields)
        _audit(actor, "measurement.recorded", "measurement", m.id, meta)
        return m.id, 0

    return run_once(actor, "measurements.create", str(sample.id), meta, {"s": status, "v": raw, **fields}, apply).resource_id


def list_samples(actor: ActorContext, experiment_id) -> list:
    e = _get(Experiment, experiment_id, "experiment_id")
    authorize(actor, "notes.read", ResourceRef("project", e.project_id))
    return [
        {"id": str(s.id), "code": s.code, "execution_id": str(s.execution_id) if s.execution_id else None,
         "measurements": [
             {"id": str(m.id), "metric_name": m.metric_name, "value": m.value_text or None, "unit": m.unit,
              "value_status": m.value_status, "method": m.method,
              "item_id": str(m.item_id) if m.item_id else None}
             for m in s.measurements.order_by("metric_name")
         ]}
        for s in e.samples.order_by("code")
    ]
