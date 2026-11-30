"""홈 런처 아이콘 순서·숨김(사용자별 UI 설정). 권한과 무관하며 감사기록을 남기지 않는다."""
from apps.accounts.models import HomeLayout
from apps.core.contracts import ActorContext, CommandMeta
from apps.core.errors import ValidationFailedError

# frontend/src/features/home/registry.ts 와 같아야 한다(AT-083이 전체 ID PUT으로 확인).
LAUNCHER_IDS = ("daily", "search", "templates", "reviews", "notifications", "projects",
                "catalog", "formulations", "analytics", "permissions", "audit", "operations", "overview", "tickets")


def normalize(order, hidden):
    known = set(LAUNCHER_IDS)
    order = [i for i in order if i in known]
    return order + [i for i in LAUNCHER_IDS if i not in order], [i for i in hidden if i in known]


def get_layout(actor: ActorContext) -> dict:
    row = HomeLayout.objects.filter(user_id=actor.user_id).first()
    order, hidden = normalize(row.order, row.hidden) if row else normalize([], [])
    return {"order": order, "hidden": hidden}


def _check(value) -> str | None:
    if not isinstance(value, list):
        return "화면 ID 목록이어야 해요."
    for i in value:
        if not isinstance(i, str) or i not in LAUNCHER_IDS:
            return f"알 수 없는 화면 ID: {i}"
    for n, i in enumerate(value):
        if i in value[:n]:
            return f"같은 화면이 두 번 있어요: {i}"
    return None


def set_layout(actor: ActorContext, data: object, meta: CommandMeta) -> dict:
    if not isinstance(data, dict):
        raise ValidationFailedError(fields={"body": "본문은 order와 hidden을 담은 객체여야 해요."})
    errors = {k: m for k in ("order", "hidden") if (m := _check(data.get(k)))}
    extra = sorted(set(data) - {"order", "hidden"})
    if extra:
        errors["body"] = f"알 수 없는 항목: {extra[0]}"
    if errors:
        raise ValidationFailedError(fields=errors)
    order, hidden = normalize(data["order"], data["hidden"])
    HomeLayout.objects.update_or_create(user_id=actor.user_id, defaults={"order": order, "hidden": hidden})
    return {"order": order, "hidden": hidden}
