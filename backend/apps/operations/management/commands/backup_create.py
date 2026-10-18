import time

from django.core.management.base import BaseCommand, CommandError

from apps.operations.backup import create_backup
from apps.operations.models import MaintenanceState


class Command(BaseCommand):
    help = "점검 모드에서 일관된 백업 세트(DB·원본·명세)를 만든다"

    def add_arguments(self, parser):
        parser.add_argument("--target", required=True, help="비어 있는 백업 디렉터리(운영 저장소와 분리된 위치)")
        parser.add_argument("--wait", type=int, default=60, help="실행 중 작업이 끝나길 기다릴 최대 초")

    def handle(self, *args, target, wait, **kwargs):
        from apps.jobs.models import BackgroundJob

        MaintenanceState.objects.update_or_create(id=1, defaults={"active": True, "reason": "backup"})
        try:
            deadline = time.monotonic() + wait
            while BackgroundJob.objects.filter(status="RUNNING").exists():
                if time.monotonic() > deadline:
                    raise CommandError("실행 중인 작업이 끝나지 않아 백업을 중단했다")
                time.sleep(1)
            bset = create_backup(target)
        finally:
            MaintenanceState.objects.filter(id=1).update(active=False)
        self.stdout.write(f"backup {bset.id} {bset.status} assets={bset.asset_count} missing={bset.missing_count}")
        if bset.status != "SUCCESS":
            raise CommandError(f"백업 세트가 {bset.status} 상태 — 유효 복구 지점으로 쓰지 않는다")
