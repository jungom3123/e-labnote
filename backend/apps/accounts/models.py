import uuid

from django.conf import settings
from django.contrib.auth.base_user import AbstractBaseUser, BaseUserManager
from django.db import models


class UserManager(BaseUserManager):
    def create_user(self, login_name, display_name, password=None, **extra):
        user = self.model(login_name=login_name, display_name=display_name, **extra)
        user.set_password(password)  # None이면 사용 불가 암호(초기 설정 전)
        user.save()
        from apps.authorization.services import grant_default_author

        grant_default_author(user)
        return user

    def create_superuser(self, login_name, display_name, password=None, **extra):
        from apps.authorization.services import grant_bootstrap_admin

        user = self.create_user(login_name, display_name, password, **extra)
        grant_bootstrap_admin(user)
        return user


class User(AbstractBaseUser):
    """사용자는 삭제하지 않고 비활성화한다. 과거 작성자·감사 참조를 보존한다."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    login_name = models.CharField(max_length=150, unique=True)
    display_name = models.CharField(max_length=150)
    initials = models.CharField(max_length=5, blank=True, default="")  # 보고서 번호 앞(A-84). 대문자로 저장, 빈 값 = 아직 없음
    avatar = models.TextField(blank=True, default="")  # 프로필 사진 data URL(T56). 빈 값 = 이름 첫 글자
    is_active = models.BooleanField(default=True)
    authz_epoch = models.IntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    objects = UserManager()

    USERNAME_FIELD = "login_name"
    REQUIRED_FIELDS = ["display_name"]

    class Meta:
        constraints = [models.UniqueConstraint(fields=["initials"], condition=~models.Q(initials=""), name="uniq_user_initials")]

    def delete(self, *args, **kwargs):
        raise PermissionError("사용자는 삭제하지 않고 비활성화한다.")


class AuthenticationEvent(models.Model):
    """서명 직전 재인증 근거. 암호·토큰 본문은 저장하지 않는다."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(User, on_delete=models.PROTECT, related_name="+")
    kind = models.CharField(max_length=10)  # REAUTH
    session_key = models.CharField(max_length=64)
    occurred_at = models.DateTimeField(auto_now_add=True)


class HomeLayout(models.Model):
    """홈 런처 아이콘 순서·숨김(사용자별 UI 설정). 권한·표시 조건과 무관하다."""

    user = models.OneToOneField(settings.AUTH_USER_MODEL, primary_key=True, on_delete=models.PROTECT, related_name="+")
    order = models.JSONField(default=list)  # 레지스트리 ID 문자열 목록
    hidden = models.JSONField(default=list)  # 레지스트리 ID 문자열 목록
    shortcuts = models.JSONField(null=True, default=None)  # 사이드바 바로 가기 0~5개(T56). null이면 홈 앞 5개
    updated_at = models.DateTimeField(auto_now=True)
