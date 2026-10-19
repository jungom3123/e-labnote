"""제품 수명주기 실제 시험: init → start → HTTP 로그인·기록 → backup(+복구 시험) → stop → 새 폴더로 restore → start → 같은 기록 확인.

임시 폴더와 합성 계정만 쓴다. 실행: backend/.venv/Scripts/python ops/product/smoke.py
"""
import http.cookiejar
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

# 배포 묶음 시험: ELN_BACKEND=<묶음>/app/backend 로 묶음 코드를 쓴다
BACKEND = Path(os.environ.get("ELN_BACKEND") or Path(__file__).resolve().parents[2] / "backend")
PASSWORD = "synthetic-Smoke-admin-2026"  # 합성 시험 계정 전용


def eln(*args, check=True, **kw):
    res = subprocess.run([sys.executable, "-m", "eln", *args], cwd=BACKEND, env={**os.environ, "ELN_ADMIN_PASSWORD": PASSWORD},
                         capture_output=True, text=True, encoding="utf-8", errors="replace", **kw)
    if check and res.returncode != 0:
        raise SystemExit(f"eln {args[0]} 실패:\n{res.stdout}\n{res.stderr}")
    return res


class Browser:
    def __init__(self, base):
        self.base, self.jar = base, http.cookiejar.CookieJar()
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.jar))

    def call(self, method, path, body=None, key=None, if_match=None, raw=None):
        csrf = next((c.value for c in self.jar if c.name == "csrftoken"), None)
        if csrf is None and method != "GET":
            self.call("GET", "/api/v1/auth/csrf")
            csrf = next(c.value for c in self.jar if c.name == "csrftoken")
        headers = {"Content-Type": "application/json", "Origin": self.base, "Referer": self.base + "/"}
        if csrf:
            headers["X-CSRFToken"] = csrf
        if key:
            headers["Idempotency-Key"] = key
        if if_match:
            headers["If-Match"] = if_match
        if raw is not None:
            headers["Content-Type"] = "application/octet-stream"
        payload = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
        req = urllib.request.Request(self.base + path, data=payload, method=method, headers=headers)
        try:
            with self.opener.open(req, timeout=30) as r:
                raw = r.read()
                return r.status, json.loads(raw) if raw else None
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read() or b"null")


def start(data, port):
    proc = subprocess.Popen([sys.executable, "-m", "eln", "start", "--data", str(data)], cwd=BACKEND,
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(90):
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/v1/health", timeout=2) as r:
                if json.loads(r.read())["db"] == "ok":
                    return proc
        except OSError:
            time.sleep(1)
    proc.kill()
    raise SystemExit("서버가 90초 안에 응답하지 않았다")


def stop(data, proc):
    eln("stop", "--data", str(data))
    proc.wait(60)
    assert proc.returncode == 0, proc.returncode
    assert "false" in eln("status", "--data", str(data), check=False).stdout.split('"db_running":')[1][:8], "DB가 남아 있다"


def upload_and_scan(b) -> str:
    """원본 업로드 → 작업 처리기의 검사 완료(CLEAN)까지. 검사 엔진 이름을 돌려준다(Windows: Defender 자동 연결)."""
    status, coll = b.call("POST", "/api/v1/collections", {"scope": "PERSONAL", "name": "시험 원본"}, key="smoke-c")
    assert status == 201, (status, coll)
    content = "합성 측정 원본: 점도 1200 cP\n".encode()
    status, up = b.call("POST", "/api/v1/assets/uploads", {"collection_id": coll["data"]["id"], "filename": "측정원본.txt",
                                                            "byte_size": len(content)}, key="smoke-u")
    assert status == 201, (status, up)
    uid = up["data"]["id"]
    assert b.call("PUT", f"/api/v1/assets/uploads/{uid}/content", raw=content)[0] == 204
    status, done = b.call("POST", f"/api/v1/assets/uploads/{uid}/complete", key="smoke-uc")
    assert status == 200, (status, done)
    path = f"/api/v1/assets/{done['data']['asset_id']}/versions/{done['data']['version_id']}"
    for _ in range(60):
        v = b.call("GET", path)[1]["data"]
        if v["scan_state"] != "PENDING":
            break
        time.sleep(1)
    assert v["scan_state"] == "CLEAN", v
    return v["scan_engine"]


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    tmp = Path(tempfile.mkdtemp(prefix="eln-smoke-"))
    port = 18090
    try:
        data = tmp / "data"
        eln("init", "--data", str(data), "--port", str(port), "--admin-login", "smoke", "--admin-name", "시험 관리자")
        proc = start(data, port)
        try:
            b = Browser(f"http://127.0.0.1:{port}")
            status, _ = b.call("POST", "/api/v1/auth/login", {"login_name": "smoke", "password": PASSWORD})
            assert status == 200, status
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/", timeout=10) as r:
                assert r.status == 200 and b'id="root"' in r.read()
            status, made = b.call("POST", "/api/v1/projects", {"code": "SMOKE", "name": "수명주기 시험"}, key="smoke-p")
            assert status == 201, (status, made)
            project = made["data"]["id"]  # 프로젝트 생성자는 그 프로젝트의 관리+Author
            status, created = b.call("POST", "/api/v1/notes", {"project_id": project, "work_date": "2026-10-20"}, key="smoke-1")
            assert status == 201, (status, created)
            note = created["data"]["note_id"]
            print("PASS 설치·실행·로그인·노트 생성")
            print("PASS 원본 업로드·검사", upload_and_scan(b))
            backup = json.loads(eln("backup", "--data", str(data)).stdout)
            assert backup["backup"] == "SUCCESS" and backup["drill"] == "SUCCESS", backup
            print("PASS 백업·복구 시험")
        finally:
            stop(data, proc)
        print("PASS 종료(DB 포함)")

        restored = tmp / "restored"
        eln("restore", "--data", str(restored), "--from", backup["target"], "--like", str(data))
        proc = start(restored, port)
        try:
            b = Browser(f"http://127.0.0.1:{port}")
            assert b.call("POST", "/api/v1/auth/login", {"login_name": "smoke", "password": PASSWORD})[0] == 200
            status, _ = b.call("GET", f"/api/v1/notes/{note}/draft")
            assert status == 200, status
            print("PASS 새 폴더 복원 후 같은 계정·노트")
        finally:
            stop(restored, proc)
        print("제품 수명주기 시험 통과")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    main()
