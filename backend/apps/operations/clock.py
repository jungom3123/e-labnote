"""서버 시간 점검(SNTP). 운영 화면에 서버 시각과 기준 시간 서버의 차이를 보여준다.

시점인증이 아니다 — 시각 차이를 알리는 운영 점검일 뿐이다. 응답이 없으면 '미점검'이다(정상으로 보이지 않는다).
"""
import socket
import struct
import time

NTP_EPOCH = 2208988800  # 1900-01-01 → 1970-01-01
MAX_OFFSET_SECONDS = 2.0  # 설계 제안: 이보다 차이가 크면 경고
_cache: dict = {}  # server → (측정 시각, 결과). 운영 화면을 열 때마다 네트워크를 기다리지 않게 5분 보관한다
CACHE_SECONDS = 300


class Unsynchronized(Exception):
    pass


def ntp_offset(server: str, timeout: float = 1.5) -> float:
    """서버 시각 - 이 PC 시각(초). 응답 없음은 OSError, 시간 서버 자체가 미동기화면 Unsynchronized."""
    host, _, port = server.rpartition(":") if server.count(":") == 1 else (server, "", "")
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.settimeout(timeout)
        t0 = time.time()
        s.sendto(b"\x23" + bytes(47), (host or server, int(port or 123)))  # LI 0, 버전 4, 클라이언트
        data, _ = s.recvfrom(512)
        t3 = time.time()
    if len(data) < 48:
        raise OSError("짧은 NTP 응답")
    if data[0] >> 6 == 3:
        raise Unsynchronized()
    secs, frac = struct.unpack("!II", data[40:48])
    return secs - NTP_EPOCH + frac / 2**32 - (t0 + t3) / 2


def check(server: str) -> dict:
    hit = _cache.get(server)
    if hit and time.monotonic() - hit[0] < CACHE_SECONDS:
        return hit[1]
    try:
        offset = ntp_offset(server)
        result = {"status": "OK" if abs(offset) <= MAX_OFFSET_SECONDS else "WARN", "offset_seconds": round(offset, 3)}
    except Unsynchronized:
        result = {"status": "WARN", "offset_seconds": None, "error": "시간 서버가 동기화되지 않았다고 응답했습니다."}
    except (OSError, ValueError):
        result = {"status": "UNCHECKED", "offset_seconds": None, "error": "시간 서버에 연결하지 못했습니다."}
    _cache[server] = (time.monotonic(), result)
    return result
