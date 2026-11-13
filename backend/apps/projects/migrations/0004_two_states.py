"""T36(A-89·A-102): 프로젝트 상태를 진행·보관 둘로 줄인다. CLOSED는 모두 ARCHIVED로 옮기고(열린 검토가 있어도),
참여자 표(ProjectMembership)를 지운다. 되돌릴 수 없다(백업 필수)."""
from django.db import migrations, models

REASON = "T36: CLOSED 상태 삭제(A-89)"


def closed_to_archived(apps, schema_editor):
    Project = apps.get_model("projects", "Project")
    AuditEvent = apps.get_model("audit", "AuditEvent")
    codes = []
    for p in Project.objects.filter(status="CLOSED").order_by("code"):
        Project.objects.filter(id=p.id).update(status="ARCHIVED", row_version=p.row_version + 1)
        AuditEvent.objects.create(actor=None, action="project.lifecycle_changed", resource_type="project", resource_id=p.id,
                                  before_ref="CLOSED", after_ref="ARCHIVED", request_id="migration:t36", reason=REASON)
        codes.append(p.code)
    if codes:
        print(f"\n[T36] CLOSED -> ARCHIVED: {', '.join(codes)} (Manager가 필요하면 복원한다)")


class Migration(migrations.Migration):
    dependencies = [
        ("projects", "0003_formulation_format"),
        ("reviews", "0001_initial"),
        ("notes", "0005_report"),
        ("audit", "0001_initial"),
    ]

    operations = [
        migrations.RunPython(closed_to_archived, migrations.RunPython.noop),
        migrations.RemoveConstraint(model_name="project", name="project_status"),
        migrations.AddConstraint(
            model_name="project",
            constraint=models.CheckConstraint(condition=models.Q(status__in=["ACTIVE", "ARCHIVED"]), name="project_status"),
        ),
        migrations.DeleteModel(name="ProjectMembership"),
    ]
