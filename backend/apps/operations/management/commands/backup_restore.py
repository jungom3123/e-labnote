from django.core.management import call_command
from django.core.management.base import BaseCommand

from apps.operations.backup import restore_backup


class Command(BaseCommand):
    help = "격리된 새 환경에 백업 세트를 복원한다(운영 DB를 덮어쓰지 않음)"

    def add_arguments(self, parser):
        parser.add_argument("--source", required=True)

    def handle(self, *args, source, **kwargs):
        call_command("migrate", interactive=False, verbosity=0)
        self.stdout.write(str(restore_backup(source)))
