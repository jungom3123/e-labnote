#!/usr/bin/env bash
# 새 환경 실제 복원 시험 (AT-045, AT-046). 운영 DB·원본을 건드리지 않는 임시 디렉터리에서만 실행한다.
# 원본 환경과 대상 환경은 서로 다른 SQLite 파일·원본 디렉터리·비밀키를 쓴다(키가 백업에 없어도 복원됨을 확인).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
BACKEND="$ROOT/backend"
if [ -n "${PYTHON:-}" ]; then PY="$PYTHON"
elif [ -x "$BACKEND/.venv/Scripts/python.exe" ]; then PY="$BACKEND/.venv/Scripts/python.exe"
else PY="$BACKEND/.venv/bin/python"; fi
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
export DJANGO_DEBUG=1 PYTHONIOENCODING=utf-8

manage() { (cd "$BACKEND" && "$PY" manage.py "$@"); }

echo "== 1. 원본 환경: 합성 데이터 생성"
export DJANGO_SECRET_KEY="source-$RANDOM-$RANDOM-not-a-real-secret" SQLITE_PATH="$WORK/source.sqlite3" ASSET_ROOT="$WORK/source-assets"
manage migrate --noinput -v 0
manage seed_synthetic

echo "== 2. 일관된 백업 세트 생성"
manage backup_create --target "$WORK/backup"

echo "== 3. 격리된 새 환경에 복원"
export DJANGO_SECRET_KEY="target-$RANDOM-$RANDOM-not-a-real-secret" SQLITE_PATH="$WORK/target.sqlite3" ASSET_ROOT="$WORK/target-assets"
manage backup_restore --source "$WORK/backup"
manage restore_verify --source "$WORK/backup" --evidence "$WORK/evidence.json"

echo "== 4. 불완전 세트는 복원을 거부해야 한다"
cp -r "$WORK/backup" "$WORK/broken"
victim="$(find "$WORK/broken/files/objects" -type f | head -1)"
chmod u+w "$victim"; printf 'tampered' > "$victim"
export SQLITE_PATH="$WORK/target2.sqlite3" ASSET_ROOT="$WORK/target2-assets"
if manage backup_restore --source "$WORK/broken" >/dev/null 2>&1; then
  echo "FAIL: 해시가 다른 백업 세트가 복원되었다"; exit 1
fi
echo "PASS: 변조된 세트 복원 거부"

echo "== 5. 증빙을 원본(운영 가정) 환경에 기록"
export DJANGO_SECRET_KEY="source-record-not-a-real-secret" SQLITE_PATH="$WORK/source.sqlite3" ASSET_ROOT="$WORK/source-assets"
manage record_restore_drill --evidence "$WORK/evidence.json"
if [ -n "${EVIDENCE_OUT:-}" ]; then cp "$WORK/evidence.json" "$EVIDENCE_OUT"; fi
echo "복구 시험 통과"
