import os

from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError


class Command(BaseCommand):
    help = "빈 설치에 첫 관리자 계정을 만든다(암호는 ELN_ADMIN_PASSWORD 환경변수로 받는다 — 명령줄·로그에 남기지 않음)"

    def add_arguments(self, parser):
        parser.add_argument("--login", required=True)
        parser.add_argument("--name", required=True)

    def handle(self, *args, login, name, **kwargs):
        from apps.accounts.models import User

        if User.objects.exists():
            raise CommandError("이미 사용자가 있습니다. 첫 관리자는 빈 설치에서만 만듭니다.")
        password = os.environ.get("ELN_ADMIN_PASSWORD", "")
        try:
            validate_password(password, User(login_name=login, display_name=name))
        except ValidationError as e:
            raise CommandError("암호 조건: " + " ".join(e.messages))
        User.objects.create_superuser(login, name, password)
        self.stdout.write(f"관리자 {login} 생성")
