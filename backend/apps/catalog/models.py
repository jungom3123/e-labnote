"""출처 추적용 자료 모델 (데이터 모델 §4). 재고 수량·입출고·보관 위치는 범위 밖이라 두지 않는다."""
import uuid

from django.conf import settings
from django.db import models
from django.db.models import Q

from apps.core.models import ImmutableModel


def _id():
    return models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)


class Collection(models.Model):
    """자료 권한 범위. 공개 자료실 범위는 없다."""

    id = _id()
    scope = models.CharField(max_length=10)  # PERSONAL/PROJECT/LAB
    name = models.CharField(max_length=200)
    owner_user = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.PROTECT, related_name="+")
    project = models.ForeignKey("projects.Project", null=True, on_delete=models.PROTECT, related_name="+")
    is_formulation_table = models.BooleanField(default=False)  # 프로젝트 배합표(T16·T22)
    table_columns = models.JSONField(default=list)  # 배합표 열 [{id, name, kind: NUMBER/TEXT, material_id?}] (화면 구성, 값은 버전에 고정)
    table_unit = models.CharField(max_length=4, blank=True)  # 숫자 열 단위 % / g (A-23)
    table_role = models.CharField(max_length=50, blank=True, default="")  # 상도·하도 등 표 역할(T29, 번호에는 넣지 않는다)
    table_code = models.CharField(max_length=10, null=True, blank=True)  # 표 코드(번호 `약어-표코드-NNN`). 옛 기본 표는 NULL, 만든 뒤 바꾸지 않는다
    table_position = models.IntegerField(default=1)  # 프로젝트 안 표 순서. 가장 작은 표가 기본 표

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=Q(scope="PERSONAL", owner_user__isnull=False, project__isnull=True)
                | Q(scope="PROJECT", project__isnull=False, owner_user__isnull=True)
                | Q(scope="LAB", owner_user__isnull=True, project__isnull=True),
                name="collection_scope_shape",
            )
        ]


def default_slots():
    return [{"id": "s1", "name": ""}]


class Experiment(models.Model):
    """실험 기록(T30). 초안(DRAFT)은 만든 사람만, 제출(SUBMITTED) 뒤에는 로그인 전원이 본다. VOID = 폐기한 초안(기록은 남김)."""

    id = _id()
    project = models.ForeignKey("projects.Project", on_delete=models.PROTECT, related_name="experiments")
    code = models.CharField(max_length=100)
    title = models.CharField(max_length=300, blank=True)
    status = models.CharField(max_length=20, default="DRAFT")
    work_date = models.DateField(null=True, blank=True)  # 실험일(번호의 날짜 부분). 옛 행은 NULL
    purpose = models.TextField(blank=True, default="")
    method = models.TextField(blank=True, default="")
    conclusion = models.TextField(blank=True, default="")
    slots = models.JSONField(default=default_slots)  # 배합 칸 [{id, name}]
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    row_version = models.IntegerField(default=0)
    run_seq = models.IntegerField(default=0)  # 마지막으로 발급한 차시 번호(차시를 지워도 번호를 다시 쓰지 않는다)
    # T31 결과 표의 열: 고정한 측정 템플릿 버전 + 실험에서 더 넣은 항목 ID(순서 보존)
    measurement_template_version = models.ForeignKey("measurements.MeasurementTemplateVersion", null=True, on_delete=models.PROTECT, related_name="+")
    extra_item_ids = models.JSONField(default=list)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["project", "code"], name="uniq_experiment_code"),
            models.CheckConstraint(condition=Q(status__in=["DRAFT", "SUBMITTED", "VOID"]), name="experiment_status"),
        ]


class Material(models.Model):
    id = _id()
    collection = models.ForeignKey(Collection, on_delete=models.PROTECT, related_name="materials")
    code = models.CharField(max_length=100)
    name = models.CharField(max_length=300)
    supplier_name = models.CharField(max_length=200, blank=True)
    grade = models.CharField(max_length=100, blank=True)
    aliases = models.JSONField(default=list)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["collection", "code"], name="uniq_material_code")]


class MaterialLot(models.Model):
    id = _id()
    material = models.ForeignKey(Material, on_delete=models.PROTECT, related_name="lots")
    supplier_lot_code = models.CharField(max_length=100)
    received_date = models.DateField(null=True)
    notes = models.TextField(blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["material", "supplier_lot_code"], name="uniq_lot_code")]


def code_key(code: str) -> str:
    """공백만 다른 번호는 같은 번호(D-18). 앞자리 0·대소문자는 보존한다."""
    return "".join(str(code).split())


class Formulation(models.Model):
    id = _id()
    collection = models.ForeignKey(Collection, on_delete=models.PROTECT, related_name="formulations")
    code = models.CharField(max_length=100)
    code_key = models.CharField(max_length=100)
    seq = models.IntegerField(default=0)  # 표에 들어온 순서. ‘이전 행’ 판정 기준(D-23)
    name = models.CharField(max_length=300)
    active = models.BooleanField(default=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["collection", "code"], name="uniq_formulation_code"),
            models.UniqueConstraint(fields=["collection", "code_key"], name="uniq_formulation_code_key"),
        ]

    def save(self, *args, **kwargs):
        self.code_key = code_key(self.code)
        if not self.seq:
            c = Collection.objects.filter(id=self.collection_id).values("project_id", "is_formulation_table").first()
            scope = {"collection__project_id": c["project_id"], "collection__is_formulation_table": True}                 if c and c["project_id"] and c["is_formulation_table"] else {"collection_id": self.collection_id}  # 배합표 seq는 프로젝트 범위(T29)
            last = Formulation.objects.filter(**scope).aggregate(m=models.Max("seq"))["m"]
            self.seq = (last or 0) + 1
        super().save(*args, **kwargs)


class FormulationVersion(ImmutableModel):
    """REFERENCE_ONLY: 번호만 등록(내용 없음). STRUCTURED: 사용자가 확인한 구성 표."""

    id = _id()
    formulation = models.ForeignKey(Formulation, on_delete=models.PROTECT, related_name="versions")
    version_no = models.IntegerField()
    registration_status = models.CharField(max_length=20)
    frozen_metadata = models.JSONField(default=dict)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["formulation", "version_no"], name="uniq_formulation_version"),
            models.CheckConstraint(condition=Q(registration_status__in=["REFERENCE_ONLY", "STRUCTURED"]), name="fv_status"),
        ]


class FormulationComponent(ImmutableModel):
    id = _id()
    formulation_version = models.ForeignKey(FormulationVersion, on_delete=models.PROTECT, related_name="components")
    material = models.ForeignKey(Material, null=True, on_delete=models.PROTECT, related_name="+")
    row_order = models.IntegerField()
    amount_text = models.CharField(max_length=50)  # 입력 원문(정밀도·앞자리 0 보존)
    amount_decimal = models.DecimalField(max_digits=30, decimal_places=10, null=True)
    unit = models.CharField(max_length=30)
    display_text = models.CharField(max_length=300, blank=True)


class SourceDocument(models.Model):
    TYPES = ["SDS", "MSDS", "TDS", "COA", "RAW", "OTHER"]

    id = _id()
    collection = models.ForeignKey(Collection, on_delete=models.PROTECT, related_name="documents")
    type = models.CharField(max_length=10)
    title = models.CharField(max_length=300)
    material = models.ForeignKey(Material, null=True, on_delete=models.PROTECT, related_name="documents")
    supplier_name = models.CharField(max_length=200, blank=True)


class SourceDocumentVersion(ImmutableModel):
    id = _id()
    document = models.ForeignKey(SourceDocument, on_delete=models.PROTECT, related_name="versions")
    revision_code = models.CharField(max_length=50)
    issued_date = models.DateField(null=True)
    source_kind = models.CharField(max_length=20, default="MANUAL_ENTRY")  # MANUAL_ENTRY/FILE
    asset_version_id = models.UUIDField(null=True)  # T06 원본 버전 연결
    created_at = models.DateTimeField(auto_now_add=True)


class DocumentLotLink(models.Model):
    document_version = models.ForeignKey(SourceDocumentVersion, on_delete=models.PROTECT, related_name="lot_links")
    material_lot = models.ForeignKey(MaterialLot, on_delete=models.PROTECT, related_name="document_links")

    class Meta:
        constraints = [models.UniqueConstraint(fields=["document_version", "material_lot"], name="uniq_doc_lot")]


class ExecutionRecord(models.Model):
    """실제 수행 기록. 작성만으로 재고를 차감하지 않는다."""

    id = _id()
    experiment = models.ForeignKey(Experiment, on_delete=models.PROTECT, related_name="executions")
    formulation_version = models.ForeignKey(FormulationVersion, null=True, on_delete=models.PROTECT, related_name="+")
    executed_date = models.DateField()
    record_status = models.CharField(max_length=20, default="RECORDED")
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    run_no = models.IntegerField(default=0)  # 차시 번호(실험 안에서 유일, 지워도 다시 쓰지 않는다)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["experiment", "run_no"], name="uniq_run_no")]


class ExecutionFormulation(models.Model):
    """차시 x 배합 칸 = 배합 버전 하나(T30). 행이 없으면 빈 칸."""

    execution = models.ForeignKey(ExecutionRecord, on_delete=models.PROTECT, related_name="formulations")
    slot_id = models.CharField(max_length=10)
    formulation_version = models.ForeignKey(FormulationVersion, on_delete=models.PROTECT, related_name="+")

    class Meta:
        constraints = [models.UniqueConstraint(fields=["execution", "slot_id"], name="uniq_run_slot")]


class ExperimentAttachment(models.Model):
    """실험 첨부. 연결을 지워도 원본 바이트는 남는다."""

    id = _id()
    experiment = models.ForeignKey(Experiment, on_delete=models.PROTECT, related_name="attachments")
    asset_version = models.ForeignKey("assets.AssetVersion", on_delete=models.PROTECT, related_name="+")
    caption = models.CharField(max_length=200, blank=True)
    added_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    added_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["experiment", "asset_version"], name="uniq_experiment_attachment")]


class ExecutionMaterial(models.Model):
    execution = models.ForeignKey(ExecutionRecord, on_delete=models.PROTECT, related_name="materials")
    material_lot = models.ForeignKey(MaterialLot, on_delete=models.PROTECT, related_name="executions")
    actual_value = models.CharField(max_length=50)
    unit = models.CharField(max_length=30)


class Sample(models.Model):
    id = _id()
    experiment = models.ForeignKey(Experiment, on_delete=models.PROTECT, related_name="samples")
    execution = models.ForeignKey(ExecutionRecord, null=True, on_delete=models.PROTECT, related_name="samples")
    code = models.CharField(max_length=100)
    description = models.TextField(blank=True)
    is_table = models.BooleanField(default=False)  # T31 결과 표가 만든 시료(차시당 하나). 옛 시료·옛 끝점 시료는 False

    class Meta:
        constraints = [models.UniqueConstraint(fields=["experiment", "code"], name="uniq_sample_code")]


class MeasurementResult(models.Model):
    STATUSES = ["MEASURED", "NOT_MEASURED", "BELOW_LIMIT", "ABOVE_LIMIT", "INVALID"]

    id = _id()
    sample = models.ForeignKey(Sample, on_delete=models.PROTECT, related_name="measurements")
    metric_name = models.CharField(max_length=200)
    item = models.ForeignKey("measurements.MeasurementItem", on_delete=models.PROTECT, related_name="results")
    value_text = models.CharField(max_length=50, blank=True)
    value_decimal = models.DecimalField(max_digits=30, decimal_places=10, null=True)
    unit = models.CharField(max_length=30)
    value_status = models.CharField(max_length=20)
    method = models.CharField(max_length=200, blank=True)
    conditions = models.JSONField(default=dict)
    source_version_id = models.UUIDField(null=True)
    source_locator = models.CharField(max_length=200, blank=True)
    origin_key = models.CharField(max_length=200, blank=True)

    class Meta:
        constraints = [
            # 값 없음 상태를 숫자(0 포함)로 대체하지 않는다. 글자·기호 값은 원문(value_text)으로 남긴다(A-81, T31)
            models.CheckConstraint(
                condition=(~Q(value_status="MEASURED") | ~Q(value_text=""))
                & (~Q(value_status__in=["NOT_MEASURED", "INVALID"]) | Q(value_decimal__isnull=True)),
                name="measurement_value_status",
            )
        ]
