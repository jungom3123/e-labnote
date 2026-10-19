import os
from pathlib import Path

from django.core.exceptions import ImproperlyConfigured

BASE_DIR = Path(__file__).resolve().parent.parent

# 제품 실행(`python -m eln start`)은 ELN_DATA_DIR의 eln.json에서 비밀값·DB·저장 위치를 읽는다.
ELN = None
if os.environ.get("ELN_DATA_DIR"):
    from eln.config import load as _load_eln

    ELN = _load_eln(os.environ["ELN_DATA_DIR"])

DEBUG = ELN is None and os.environ.get("DJANGO_DEBUG") == "1"
SECRET_KEY = ELN.secret_key if ELN else os.environ.get("DJANGO_SECRET_KEY", "")
if not SECRET_KEY:
    raise ImproperlyConfigured("DJANGO_SECRET_KEY 환경변수가 필요하다. 저장소에 넣지 않는다.")
ALLOWED_HOSTS = list(ELN.allowed_hosts) if ELN else [h for h in os.environ.get("DJANGO_ALLOWED_HOSTS", "").split(",") if h]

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

if ELN:
    from eln.postgres import django_database

    DATABASES = {"default": django_database(ELN)}
elif os.environ.get("POSTGRES_DB"):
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
# 브라우저가 HTTPS로 접속하는가. 제품 실행은 eln.json(인증서·프록시)으로, 그 밖에는 DEBUG가 아니면 HTTPS로 본다.
HTTPS = ELN.https if ELN else not DEBUG
TRANSPORT = ELN.transport if ELN else ("https" if HTTPS else "http-dev")
SESSION_COOKIE_SECURE = HTTPS
SESSION_COOKIE_AGE = 8 * 3600
SESSION_EXPIRE_AT_BROWSER_CLOSE = True
CSRF_COOKIE_SECURE = HTTPS
CSRF_COOKIE_SAMESITE = "Lax"
CSRF_FAILURE_VIEW = "apps.core.errors.csrf_failure"
SECURE_CONTENT_TYPE_NOSNIFF = True
X_FRAME_OPTIONS = "DENY"
SECURE_REFERRER_POLICY = "same-origin"
SECURE_CROSS_ORIGIN_OPENER_POLICY = "same-origin"
if HTTPS:
    SECURE_SSL_REDIRECT = not (ELN and ELN.tls)  # 직접 TLS면 HTTP 포트 자체가 없다
    SECURE_HSTS_SECONDS = 3600
if ELN is None and not DEBUG or ELN and ELN.behind_proxy:
    # 프록시가 붙인 헤더만 믿는다. 직접 서비스할 때 믿으면 누구나 HTTPS인 척할 수 있다.
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": ["apps.core.auth.CsrfSessionAuthentication"],
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "DEFAULT_PARSER_CLASSES": ["rest_framework.parsers.JSONParser"],
    "EXCEPTION_HANDLER": "apps.core.errors.exception_handler",
    "UNAUTHENTICATED_USER": None,
}

LOGIN_RATE_LIMIT = (5, 15 * 60)  # (실패 횟수, 초)

# 원본 저장 (O-12 임시 기준: 50 MiB, 승인된 형식 목록). 웹 공개 경로 밖 비공개 디렉터리.
ASSET_ROOT = ELN.assets if ELN else Path(os.environ.get("ASSET_ROOT", BASE_DIR / "var" / "assets"))
ASSET_MAX_BYTES = 50 * 1024 * 1024
ASSET_MAX_UNZIPPED_BYTES = 200 * 1024 * 1024
# 외부 악성코드 검사 명령(예: clamdscan --no-summary). 미설정이면 구조 검사만 하고 엔진을 structural-v1로 기록한다.
_scan = ELN.asset_scan_command if ELN else os.environ.get("ASSET_SCAN_COMMAND")
from eln.config import split_command  # noqa: E402

ASSET_SCAN_COMMAND = split_command(_scan) if _scan else None
# 운영 화면 서버 시간 점검(SNTP). 비어 있으면 '미점검'으로 표시한다.
TIME_SERVER = ELN.time_server if ELN else os.environ.get("ELN_TIME_SERVER", "")

# 제품 정보·화면(빌드한 프론트) 제공
from eln import __version__ as APP_VERSION  # noqa: E402

WEB_ROOT = Path(os.environ.get("ELN_WEB_ROOT", BASE_DIR.parent / "frontend" / "dist"))
if ELN:
    BACKUP_ROOT = ELN.backups
    ELN.logs.mkdir(parents=True, exist_ok=True)
    LOGGING = {
        "version": 1,
        "disable_existing_loggers": False,
        "formatters": {"plain": {"format": "%(asctime)s %(levelname)s %(name)s %(message)s"}},
        "handlers": {"file": {"class": "logging.handlers.RotatingFileHandler", "filename": str(ELN.logs / "eln.log"),
                              "maxBytes": 10 * 1024 * 1024, "backupCount": 10, "encoding": "utf-8", "formatter": "plain"}},
        "root": {"handlers": ["file"], "level": "INFO"},
        "loggers": {"django.request": {"level": "WARNING"}},
    }
