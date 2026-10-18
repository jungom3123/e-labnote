import uuid

from django.contrib.auth.base_user import AbstractBaseUser, BaseUserManager
from django.db import models


class UserManager(BaseUserManager):
    def create_user(self, login_name, display_name, password=None, **extra):
        user = self.model(login_name=login_name, display_name=display_name, **extra)
        user.set_password(password)  # None이면 사용 불가 암호(초기 설정 전)
        user.save()
        return user

    def create_superuser(self, login_name, display_name, password=None, **extra):
        return self.create_user(login_name, display_name, password, is_system_admin=True, **extra)


class User(AbstractBaseUser):
    """사용자는 삭제하지 않고 비활성화한다. 과거 작성자·감사 참조를 보존한다."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    login_name = models.CharField(max_length=150, unique=True)
    display_name = models.CharField(max_length=150)
    is_active = models.BooleanField(default=True)
    # ponytail: T02 이전 임시 관리자 표시. T02에서 users.manage grant로 판정을 옮기고 부트스트랩 용도로만 남긴다.
    is_system_admin = models.BooleanField(default=False)
    authz_epoch = models.IntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    objects = UserManager()

    USERNAME_FIELD = "login_name"
    REQUIRED_FIELDS = ["display_name"]

    def delete(self, *args, **kwargs):
        raise PermissionError("사용자는 삭제하지 않고 비활성화한다.")
