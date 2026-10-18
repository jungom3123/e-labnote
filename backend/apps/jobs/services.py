from django.db import IntegrityError, transaction

from apps.core.contracts import JobRef
from apps.jobs.models import BackgroundJob


def enqueue(kind: str, payload: dict, unique_key: str, max_attempts: int = 5) -> JobRef:
    """업무 변경과 같은 트랜잭션에서 호출한다. 같은 unique_key는 기존 작업을 돌려준다."""
    existing = BackgroundJob.objects.filter(unique_key=unique_key).first()
    if existing is None:
        try:
            with transaction.atomic():
                existing = BackgroundJob.objects.create(kind=kind, payload=payload, unique_key=unique_key, max_attempts=max_attempts)
        except IntegrityError:
            existing = BackgroundJob.objects.get(unique_key=unique_key)
    return JobRef(existing.id, existing.status)
