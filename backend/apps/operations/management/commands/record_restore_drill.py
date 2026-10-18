import json

from django.core.management.base import BaseCommand

from apps.operations.services import record_restore_drill


class Command(BaseCommand):
    help = "격리 환경 복구 시험 증빙을 운영 DB에 기록한다"

    def add_arguments(self, parser):
        parser.add_argument("--evidence", required=True)

    def handle(self, *args, evidence, **kwargs):
        with open(evidence, encoding="utf-8") as f:
            data = json.load(f)
        self.stdout.write(f"restore drill {record_restore_drill(data.get('backup_id', ''), data)}")
