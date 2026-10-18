import os

os.environ.setdefault("DJANGO_SECRET_KEY", "test-only-not-a-secret")
os.environ.setdefault("DJANGO_DEBUG", "1")

from config.settings import *  # noqa: E402,F401,F403

PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]  # 시험 속도용

if os.environ.get("ELN_TEST_PG") == "1":
    # 로컬 실제 PostgreSQL(pgserver 내장 바이너리)로 시험. 동시성·제약 시험은 이 모드로도 돌린다.
    import shutil
    from pathlib import Path

    import pgserver
    import tzdata

    from config.settings import BASE_DIR

    # Windows용 pgserver 배포본에는 시간대 DB가 없다 → 같은 TZif 형식인 tzdata 패키지 파일을 채운다
    _tzdir = Path(pgserver.__file__).parent / "pginstall" / "share" / "postgresql" / "timezone"
    if not _tzdir.exists():
        shutil.copytree(Path(tzdata.__file__).parent / "zoneinfo", _tzdir)

    _pg = pgserver.get_server(BASE_DIR / "var" / "pgdata", cleanup_mode=None)
    _uri = _pg.get_uri()  # postgresql://postgres:@127.0.0.1:PORT/postgres
    _host, _port = _uri.split("@")[1].split("/")[0].split(":")
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.postgresql",
            "NAME": "postgres", "USER": "postgres", "PASSWORD": "", "HOST": _host, "PORT": _port,
        }
    }
