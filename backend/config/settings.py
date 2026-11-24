import os
import shlex
from pathlib import Path

from django.core.exceptions import ImproperlyConfigured

BASE_DIR = Path(__file__).resolve().parent.parent

DEBUG = os.environ.get("DJANGO_DEBUG") == "1"
SECRET_KEY = os.environ.get("DJANGO_SECRET_KEY", "")
if not SECRET_KEY:
    raise ImproperlyConfigured("DJANGO_SECRET_KEY 환경변수가 필요하다. 저장소에 넣지 않는다.")
ALLOWED_HOSTS = [h for h in os.environ.get("DJANGO_ALLOWED_HOSTS", "").split(",") if h]

INSTALLED_APPS = [
    "django.contrib.contenttypes",
    "django.contrib.auth",
    "django.contrib.sessions",
    "rest_framework",
    "apps.core",
    "apps.accounts",
    "apps.audit",
    "apps.authorization",
    "apps.projects",
    "apps.catalog",
    "apps.measurements",
    "apps.templates",
    "apps.jobs",
    "apps.assets",
    "apps.notes",
    "apps.reviews",
    "apps.notifications",
    "apps.comments",
    "apps.search",
    "apps.exports",
    "apps.operations",
    "apps.imports",
    "apps.analytics",
    "apps.tickets",
    "apps.mentions",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "apps.core.middleware.NoStoreApiMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "apps.operations.middleware.MaintenanceMiddleware",
    "apps.accounts.middleware.SessionModeMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"
TEMPLATES = []

if os.environ.get("POSTGRES_DB"):
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.postgresql",
            "NAME": os.environ["POSTGRES_DB"],
            "USER": os.environ.get("POSTGRES_USER", ""),
            "PASSWORD": os.environ.get("POSTGRES_PASSWORD", ""),
            "HOST": os.environ.get("POSTGRES_HOST", "127.0.0.1"),
            "PORT": os.environ.get("POSTGRES_PORT", "5432"),
        }
    }
else:
    # ponytail: 로컬 개발·시험 기본값. 동시성 시험(T08~)과 운영은 PostgreSQL 필수.
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.sqlite3",
            "NAME": os.environ.get("SQLITE_PATH", BASE_DIR / "dev.sqlite3"),
            # 여러 프로세스(웹·worker)가 동시에 쓸 때 교착 대신 잠금을 기다린다
            "OPTIONS": {"transaction_mode": "IMMEDIATE", "timeout": 20},
        }
    }

AUTH_USER_MODEL = "accounts.User"
AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator", "OPTIONS": {"min_length": 12}},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]
PASSWORD_RESET_TIMEOUT = 24 * 3600

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
LANGUAGE_CODE = "ko-kr"
TIME_ZONE = "UTC"
USE_TZ = True

# 세션·쿠키 보안 (NFR-002)
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = "Lax"
SESSION_COOKIE_SECURE = not DEBUG
SESSION_COOKIE_AGE = 8 * 3600
SESSION_EXPIRE_AT_BROWSER_CLOSE = True
CSRF_COOKIE_SECURE = not DEBUG
CSRF_COOKIE_SAMESITE = "Lax"
CSRF_FAILURE_VIEW = "apps.core.errors.csrf_failure"
SECURE_CONTENT_TYPE_NOSNIFF = True
X_FRAME_OPTIONS = "DENY"
if not DEBUG:
    SECURE_SSL_REDIRECT = True
    SECURE_HSTS_SECONDS = 3600
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": ["apps.core.auth.CsrfSessionAuthentication"],
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "DEFAULT_PARSER_CLASSES": ["rest_framework.parsers.JSONParser"],
    "EXCEPTION_HANDLER": "apps.core.errors.exception_handler",
    "UNAUTHENTICATED_USER": None,
}

# 백업 저장 위치 허용 목록(쉼표 구분). 비면 Windows 드라이브에서 운영 디스크를 뺀 목록을 쓴다(시험·Linux CI용 지정).
BACKUP_TARGETS = [p.strip() for p in os.environ.get("BACKUP_TARGETS", "").split(",") if p.strip()]

LOGIN_RATE_LIMIT = (5, 15 * 60)  # (실패 횟수, 초)

# 원본 저장 (O-12 임시 기준: 50 MiB, 승인된 형식 목록). 웹 공개 경로 밖 비공개 디렉터리.
ASSET_ROOT = Path(os.environ.get("ASSET_ROOT", BASE_DIR / "var" / "assets"))
ASSET_MAX_BYTES = 50 * 1024 * 1024
ASSET_MAX_UNZIPPED_BYTES = 200 * 1024 * 1024
# 외부 악성코드 검사 명령(예: clamdscan --no-summary). 미설정이면 구조 검사만 하고 엔진을 structural-v1로 기록한다.
ASSET_SCAN_COMMAND = shlex.split(os.environ["ASSET_SCAN_COMMAND"]) if os.environ.get("ASSET_SCAN_COMMAND") else None
