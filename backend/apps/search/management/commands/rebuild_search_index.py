from django.core.management.base import BaseCommand

from apps.search.indexing import rebuild_all


class Command(BaseCommand):
    help = "원본 기록(개정본·초안·추출본)에서 검색 색인을 다시 만든다"

    def handle(self, *args, **kwargs):
        self.stdout.write(f"색인 문서 {rebuild_all()}건")
