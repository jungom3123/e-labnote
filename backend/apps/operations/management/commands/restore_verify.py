import json

from django.core.management.base import BaseCommand, CommandError

from apps.operations.backup import verify_restore


class Command(BaseCommand):
    help = "복원된 환경을 명세와 대조하고 증빙 JSON을 남긴다"

    def add_arguments(self, parser):
        parser.add_argument("--source", required=True)
        parser.add_argument("--evidence", required=True)

    def handle(self, *args, source, evidence, **kwargs):
        result = verify_restore(source)
        with open(evidence, "w", encoding="utf-8") as f:
            json.dump(result, f, ensure_ascii=False, indent=2)
        for c in result["checks"]:
            self.stdout.write(f"{'PASS' if c['ok'] else 'FAIL'} {c['name']}")
        if result["status"] != "SUCCESS":
            raise CommandError("복구 검증 실패")
