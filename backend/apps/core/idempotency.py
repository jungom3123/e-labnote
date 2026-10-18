import hashlib
import json

from django.db import IntegrityError, transaction

from apps.core.contracts import ActorContext, CommandMeta, MutationResult
from apps.core.errors import IdempotencyMismatchError
from apps.core.models import IdempotencyRecord


def payload_hash(payload) -> str:
    raw = json.dumps(payload, sort_keys=True, ensure_ascii=False, default=str)
    return hashlib.sha256(raw.encode()).hexdigest()


def run_once(actor: ActorContext, action: str, target_key: str, meta: CommandMeta, payload, fn) -> MutationResult:
    """같은 (행위자·동작·대상·요청키)는 한 번만 적용한다.

    fn() -> (resource_id, version). 권한 검사는 호출자가 이 함수보다 먼저 한다.
    """
    digest = payload_hash(payload)
    key = dict(actor_id=actor.user_id, action=action, target_key=target_key, request_key=meta.idempotency_key)

    def replay(rec):
        if rec.payload_hash != digest:
            raise IdempotencyMismatchError()
        return MutationResult(rec.outcome_id, rec.outcome_version, replayed=True)

    existing = IdempotencyRecord.objects.filter(**key).first()
    if existing:
        return replay(existing)
    try:
        with transaction.atomic():
            resource_id, version = fn()
            IdempotencyRecord.objects.create(
                **key, payload_hash=digest, outcome_id=resource_id, outcome_version=version
            )
    except IntegrityError:
        # 동시에 같은 키가 먼저 기록됨 → fn 결과는 롤백되고 기존 결과를 돌려준다.
        return replay(IdempotencyRecord.objects.get(**key))
    return MutationResult(resource_id, version, replayed=False)
