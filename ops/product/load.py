"""HTTP 부하 측정(AT-053): 제품 서버(실제 PostgreSQL·cheroot)에 동시 사용자 N명이 초안 저장·검색을 반복한다.

임시 데이터 폴더·합성 계정만 쓴다. 실행: backend/.venv/Scripts/python ops/product/load.py [사용자수] [반복수]
결과: 저장·검색 p50/p95/최대(ms), 오류 수. 제안 목표: 저장·번호 검색 p95 1초 이하(PRD 초기 측정 목표).
"""
import json
import shutil
import statistics
import sys
import tempfile
import threading
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from smoke import Browser, eln, start, stop  # noqa: E402

PASSWORD = "synthetic-Load-user-2026"  # 합성 시험 계정 전용


def pct(values, p):
    return round(sorted(values)[max(0, int(len(values) * p / 100) - 1)] * 1000) if values else None


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    users, rounds, port = int(sys.argv[1]) if len(sys.argv) > 1 else 10, int(sys.argv[2]) if len(sys.argv) > 2 else 30, 18091
    tmp = Path(tempfile.mkdtemp(prefix="eln-load-"))
    try:
        data = tmp / "data"
        eln("init", "--data", str(data), "--port", str(port), "--admin-login", "smoke", "--admin-name", "부하 관리자")
        proc = start(data, port)
        try:
            base = f"http://127.0.0.1:{port}"
            admin = Browser(base)
            assert admin.call("POST", "/api/v1/auth/login", {"login_name": "smoke", "password": "synthetic-Smoke-admin-2026"})[0] == 200
            project = admin.call("POST", "/api/v1/projects", {"code": "LOAD", "name": "부하 측정"}, key="p")[1]["data"]["id"]
            # 연구원 N명: 계정 발급 → 링크로 암호 설정 → 프로젝트 Author 권한
            for i in range(users):
                made = admin.call("POST", "/api/v1/users", {"login_name": f"load{i}", "display_name": f"연구원{i}"}, key=f"u{i}")[1]["data"]
                Browser(base).call("POST", "/api/v1/auth/password-reset/complete", {**made["setup"], "new_password": PASSWORD})
                g = admin.call("GET", f"/api/v1/users/{made['id']}/permission-grants")[1]["data"]
                grants = g["grants"] + [{"action": "notes.create", "scope_type": "PROJECT", "scope_id": project, "ownership": "ANY"}] + [
                    {"action": a, "scope_type": "PROJECT", "scope_id": project, "ownership": "SELF"} for a in ("notes.edit", "notes.draft.read")]
                status, res = admin.call("PUT", f"/api/v1/users/{made['id']}/permission-grants",
                                         {"grants": grants, "expected_authz_epoch": g["authz_epoch"], "reason": "부하 측정"}, key=f"g{i}")
                assert status == 200, (status, res)
            saves, searches, errors = [], [], []
            lock = threading.Lock()
            barrier = threading.Barrier(users)

            def worker(i):
                b = Browser(base)
                assert b.call("POST", "/api/v1/auth/login", {"login_name": f"load{i}", "password": PASSWORD})[0] == 200
                status, created = b.call("POST", "/api/v1/notes", {"project_id": project, "work_date": "2026-10-20"}, key=f"n{i}")
                assert status == 201, (status, created)
                etag = created["data"]["etag"]
                barrier.wait()
                for r in range(rounds):
                    t = time.perf_counter()
                    status, res = b.call("PATCH", f"/api/v1/notes/{created['data']['note_id']}/draft",
                                         {"title": f"부하 {i}-{r}", "result_summary": "점도 1200 cP " * 20}, key=f"s{i}-{r}", if_match=etag)
                    dt = time.perf_counter() - t
                    with lock:
                        (saves if status == 200 else errors).append(dt if status == 200 else (status, res))
                    if status == 200:
                        etag = res["data"]["etag"]
                    t = time.perf_counter()
                    status, _ = b.call("GET", f"/api/v1/search?q=LOAD-{(r % users) + 1:04d}")
                    dt = time.perf_counter() - t
                    with lock:
                        (searches if status == 200 else errors).append(dt if status == 200 else (status, "search"))

            started = time.perf_counter()
            threads = [threading.Thread(target=worker, args=(i,)) for i in range(users)]
            for t in threads:
                t.start()
            for t in threads:
                t.join()
            elapsed = time.perf_counter() - started
            result = {"users": users, "rounds": rounds, "seconds": round(elapsed, 1),
                      "save_ms": {"p50": pct(saves, 50), "p95": pct(saves, 95), "max": pct(saves, 100), "n": len(saves)},
                      "search_ms": {"p50": pct(searches, 50), "p95": pct(searches, 95), "max": pct(searches, 100), "n": len(searches)},
                      "errors": len(errors), "first_errors": [str(e)[:200] for e in errors[:3]],
                      "save_mean_ms": round(statistics.mean(saves) * 1000) if saves else None}
            print(json.dumps(result, ensure_ascii=False, indent=2))
        finally:
            stop(data, proc)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    main()
