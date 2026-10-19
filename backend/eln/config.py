"""데이터 폴더 설정(eln.json).

데이터 폴더 구조:
    eln.json   설정·비밀값(이 파일이 있는 폴더 권한으로 보호한다. 저장소·메일로 옮기지 않는다)
    pgdata/    PostgreSQL 데이터
    assets/    원본 파일(웹 공개 경로 밖)
    backups/   자동 백업 세트(기본값. 다른 디스크로 바꾸는 것을 권장)
    logs/      서버·DB 로그
    tls/       LAN 공개 시 인증서(cert.pem, key.pem)
"""
import ipaddress
import json
import secrets
from dataclasses import dataclass, field
from pathlib import Path

CONFIG_NAME = "eln.json"
LOCAL_HOSTS = ("127.0.0.1", "localhost", "::1")
MAX_BACKUP_PATH = 150  # 260 - 백업 안 파일 경로 약 100자 - 여유


class ConfigError(Exception):
    pass


@dataclass
class Config:
    data_dir: Path
    secret_key: str
    db_port: int
    db_password: str
    db_super_password: str
    bind: str = "127.0.0.1"
    port: int = 8080
    allowed_hosts: list = field(default_factory=lambda: ["localhost", "127.0.0.1"])
    allow_insecure_lan: bool = False  # 인증서 없이 LAN에 여는 것은 명시적으로 허용해야만 한다
    behind_proxy: bool = False  # HTTPS 역방향 프록시 뒤일 때만 X-Forwarded-Proto를 믿는다
    backup_dir: str = "backups"
    backup_hour: int = 2  # 매일 이 시각(서버 현지 시각)에 자동 백업
    backup_keep: int = 14  # 성공한 백업 세트를 최근 N개 남긴다
    asset_scan_command: str = ""  # `eln scanner`로 설정. 예: "C:/Program Files/ClamAV/clamdscan.exe" --no-summary
    time_server: str = "pool.ntp.org"  # 운영 화면 서버 시간 점검용 NTP 서버. 빈 값이면 점검하지 않는다

    # ---- 경로 ----
    @property
    def pgdata(self) -> Path:
        return self.data_dir / "pgdata"

    @property
    def assets(self) -> Path:
        return self.data_dir / "assets"

    @property
    def logs(self) -> Path:
        return self.data_dir / "logs"

    @property
    def backups(self) -> Path:
        p = Path(self.backup_dir)
        return p if p.is_absolute() else self.data_dir / p

    @property
    def tls_cert(self) -> Path:
        return self.data_dir / "tls" / "cert.pem"

    @property
    def tls_key(self) -> Path:
        return self.data_dir / "tls" / "key.pem"

    @property
    def tls(self) -> bool:
        return self.tls_cert.exists() and self.tls_key.exists()

    @property
    def https(self) -> bool:
        """브라우저가 HTTPS로 접속하는가(직접 TLS 또는 HTTPS 프록시)."""
        return self.tls or self.behind_proxy

    @property
    def local_only(self) -> bool:
        return self.bind in LOCAL_HOSTS or _is_loopback(self.bind)

    @property
    def transport(self) -> str:
        if self.https:
            return "https"
        return "http-local" if self.local_only else "http-lan-insecure"

    def validate(self) -> None:
        if not (1 <= self.port <= 65535 and 1 <= self.db_port <= 65535):
            raise ConfigError("port·db_port는 1~65535여야 합니다.")
        if not 0 <= self.backup_hour <= 23 or self.backup_keep < 1:
            raise ConfigError("backup_hour는 0~23, backup_keep은 1 이상이어야 합니다.")
        if not self.https and not self.local_only and not self.allow_insecure_lan:
            raise ConfigError(
                f"bind={self.bind}: 이 PC 밖에 서버를 열려면 tls/cert.pem·tls/key.pem을 두거나 HTTPS 프록시(behind_proxy)를 쓰세요. "
                "시험 목적으로 암호화 없이 열려면 allow_insecure_lan을 true로 바꿉니다(비권장)."
            )
        if self.tls and self.behind_proxy:
            raise ConfigError("tls 인증서와 behind_proxy를 함께 쓰지 않습니다. 하나만 고르세요.")
        # Windows 기본 경로 한도 260자: 백업 파일은 '백업 폴더\시각\files\objects\xx\64자 해시'(약 +100자)
        if len(str(self.backups)) > MAX_BACKUP_PATH:
            raise ConfigError(f"백업 폴더 경로가 {len(str(self.backups))}자로 너무 깁니다(최대 {MAX_BACKUP_PATH}자). "
                              "데이터 폴더나 backup_dir를 D:\\ELN-data처럼 짧은 경로로 두세요.")

    def to_json(self) -> dict:
        keys = ("secret_key", "db_port", "db_password", "db_super_password", "bind", "port", "allowed_hosts",
                "allow_insecure_lan", "behind_proxy", "backup_dir", "backup_hour", "backup_keep", "asset_scan_command", "time_server")
        return {"format": 1, **{k: getattr(self, k) for k in keys}}


def split_command(command: str) -> list:
    """설정의 명령 문자열을 인자 목록으로. Windows 경로의 역슬래시를 살리고 "공백 포함 경로"의 따옴표만 벗긴다."""
    import shlex

    return [a[1:-1] if len(a) > 1 and a[0] == a[-1] == '"' else a for a in shlex.split(command, posix=False)]


def _is_loopback(host: str) -> bool:
    try:
        return ipaddress.ip_address(host).is_loopback
    except ValueError:
        return False


def config_path(data_dir) -> Path:
    return Path(data_dir) / CONFIG_NAME


def free_port(start=54329) -> int:
    """DB 내부 포트: start부터 이 PC에서 비어 있는 첫 포트."""
    import socket

    for port in range(start, start + 200):
        with socket.socket() as s:
            if s.connect_ex(("127.0.0.1", port)) != 0:
                return port
    raise ConfigError("비어 있는 DB 포트를 찾지 못했습니다.")


def create(data_dir, port=8080, db_port=None) -> Config:
    """새 데이터 폴더용 설정을 만든다. 이미 있으면 덮어쓰지 않는다."""
    db_port = db_port or free_port()
    data_dir = Path(data_dir).resolve()
    if config_path(data_dir).exists():
        raise ConfigError(f"이미 설정이 있습니다: {config_path(data_dir)}")
    cfg = Config(data_dir=data_dir, secret_key=secrets.token_urlsafe(50), db_port=db_port,
                 db_password=secrets.token_urlsafe(24), db_super_password=secrets.token_urlsafe(24), port=port)
    cfg.validate()
    data_dir.mkdir(parents=True, exist_ok=True)
    save(cfg)
    return cfg


def save(cfg: Config) -> None:
    path = config_path(cfg.data_dir)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(cfg.to_json(), ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(path)


def load(data_dir) -> Config:
    data_dir = Path(data_dir).resolve()
    path = config_path(data_dir)
    if not path.exists():
        raise ConfigError(f"설정 파일이 없습니다: {path}. 먼저 `eln init`을 실행하세요.")
    raw = json.loads(path.read_text(encoding="utf-8"))
    if raw.pop("format", None) != 1:
        raise ConfigError("알 수 없는 설정 형식입니다.")
    known = set(Config.__dataclass_fields__) - {"data_dir"}
    unknown = set(raw) - known
    if unknown:
        raise ConfigError(f"알 수 없는 설정 키: {', '.join(sorted(unknown))}")
    cfg = Config(data_dir=data_dir, **raw)
    cfg.validate()
    return cfg
