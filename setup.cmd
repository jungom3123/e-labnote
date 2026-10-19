@echo off
chcp 65001 >nul
rem 케미존 ELN 서버 설치(이 폴더 안에만 설치한다. 시스템 설정은 바꾸지 않는다)
setlocal
cd /d "%~dp0"
where py >nul 2>nul && (set "PY=py -3.10") || (set "PY=python")
%PY% -c "import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)" 2>nul
if errorlevel 1 (
  echo Python 3.10 이상이 필요합니다. https://www.python.org/downloads/ 에서 설치한 뒤 다시 실행하세요.
  exit /b 1
)
if not exist backend\.venv\Scripts\python.exe (
  echo [1/3] 가상 환경 만들기
  %PY% -m venv backend\.venv || exit /b 1
)
echo [2/3] 서버 구성요소 설치
backend\.venv\Scripts\python.exe -m pip install --disable-pip-version-check -q -r backend\requirements-runtime.txt || exit /b 1
if exist frontend\dist\index.html (
  echo [3/3] 화면 파일 확인 완료
) else (
  where npm >nul 2>nul || (echo 화면 파일^(frontend\dist^)이 없습니다. 배포본을 받거나 Node.js 설치 후 다시 실행하세요. & exit /b 1)
  echo [3/3] 화면 파일 만들기
  pushd frontend && call npm ci --no-audit --no-fund && call npm run build & popd
  if not exist frontend\dist\index.html exit /b 1
)
echo.
echo 설치 완료. 다음 단계:
echo   eln init --data "데이터폴더"     (처음 한 번)
echo   eln start --data "데이터폴더"
