"""T36 — FR-009, FR-027 / AT-142 (A-89·A-103·A-104): 자료 묶음 없는 자료실. 원료 코드 유일, 실험 첨부 표시, 배합표 감사기록 이름."""
import io

import pytest

from tests import files
from tests.conftest import actor_for, meta
from tests.integration.test_experiments import attach_file, ex, make
from tests.integration.test_submission import world  # noqa: F401

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def _assets(settings, tmp_path):
    settings.ASSET_ROOT = tmp_path / "assets"
    settings.ASSET_SCAN_COMMAND = None


def upload(user, name, data, asset_id=None, for_experiment=False):
    from apps.assets import services as assets
    from apps.assets.contracts import UploadInput
    from apps.jobs.worker import run_until_idle

    a = actor_for(user)
    uid = assets.begin_upload(a, UploadInput(name, len(data), asset_id, for_experiment), meta())
    assets.write_upload_content(a, uid, io.BytesIO(data))
    assets.complete_upload(a, uid, meta())
    run_until_idle()
    return assets.upload_result(a, uid)


def test_material_code_is_unique_in_the_lab(world):
    from apps.catalog import services as cat
    from apps.core.errors import ValidationFailedError

    a = actor_for(world.writer)
    cat.register_material(a, {"code": "M-1", "name": "수지"}, meta())
    with pytest.raises(ValidationFailedError) as e:
        cat.register_material(actor_for(world.reviewer), {"code": "M-1", "name": "다른 사람"}, meta())
    assert e.value.fields == {"code": "이미 있는 원료 코드입니다."}


def test_public_assets_list_hides_experiment_attachments_and_filters_by_name(world):
    from apps.assets import services as assets
    from apps.assets.models import Asset

    eid = make(world.writer, world, work_date="2026-04-01")
    public = upload(world.writer, "공개 결과.txt", b"hello")
    hidden = attach_file(world.writer, eid)
    assert Asset.objects.get(id=public["asset_id"]).for_experiment is False
    assert Asset.objects.get(versions__id=hidden).for_experiment is True
    listed = assets.list_assets(actor_for(world.reviewer))
    assert [x["id"] for x in listed] == [public["asset_id"]] and listed[0]["display_name"] == "공개 결과.txt" and listed[0]["version_id"] == public["version_id"]
    assert assets.list_assets(actor_for(world.writer)) == listed  # 올린 사람도 실험 첨부는 자료실 목록에 없다
    assert assets.list_assets(actor_for(world.reviewer), "없는 이름") == []
    assert [x["id"] for x in assets.list_assets(actor_for(world.reviewer), "결과")] == [public["asset_id"]]


def test_new_version_keeps_the_asset_flag_and_attach_requires_experiment_asset(world):
    from apps.assets.models import Asset
    from apps.core.errors import ValidationFailedError

    eid = make(world.writer, world, work_date="2026-04-01")
    first = upload(world.writer, "공개.txt", b"v1")
    again = upload(world.writer, "공개.txt", b"v2", asset_id=first["asset_id"], for_experiment=True)  # 기존 원본의 새 버전은 값을 바꾸지 못한다
    assert Asset.objects.get(id=again["asset_id"]).for_experiment is False
    with pytest.raises(ValidationFailedError) as e:  # 전원 공개 원본을 초안 실험에 붙여 숨김 규칙을 흐리지 않는다
        ex().add_attachment(actor_for(world.writer), eid, {"asset_version_id": first["version_id"]}, meta())
    assert "asset_version_id" in e.value.fields
    own = attach_file(world.writer, eid, "첨부.png", files.PNG)
    assert ex().add_attachment(actor_for(world.writer), eid, {"asset_version_id": own}, meta())["attachments"]


def test_formulation_table_audit_events_use_the_new_resource_type(world):
    from apps.audit.models import AuditEvent
    from apps.imports import table

    tb = table.create_table(actor_for(world.writer), world.project, {"name": "하도", "role": "하도", "code": "L"}, meta())
    ev = AuditEvent.objects.get(action="formulation_table.created", resource_id=tb["id"])
    assert ev.resource_type == "formulation_table"
