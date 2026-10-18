#!/usr/bin/env bash
# 운영 백업 실행(점검 모드 → DB·원본·명세 → 검증). BACKUP_ROOT는 운영 저장소와 분리된 권한의 위치여야 한다.
set -euo pipefail
: "${BACKUP_ROOT:?BACKUP_ROOT(분리된 백업 위치)가 필요하다}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PY="${PYTHON:-$ROOT/backend/.venv/bin/python}"
cd "$ROOT/backend"
"$PY" manage.py backup_create --target "$BACKUP_ROOT/$(date -u +%Y%m%dT%H%M%SZ)"
