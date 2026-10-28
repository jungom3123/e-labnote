import time

from django.core.management.base import BaseCommand

from apps.jobs.worker import run_until_idle


class Command(BaseCommand):
    help = "DB 작업 큐 worker (검사·추출 등)"

    def add_arguments(self, parser):
        parser.add_argument("--once", action="store_true", help="대기 작업만 처리하고 종료")
        parser.add_argument("--interval", type=float, default=2.0)

    def handle(self, *args, once=False, interval=2.0, **kwargs):
        from apps.operations.backup import recover_interrupted_backup

        recover_interrupted_backup()
        while True:
            run_until_idle()
            if once:
                return
            time.sleep(interval)
