@echo off
chcp 65001 >nul
rem 케미존 ELN 서버 명령. 예) eln start --data "D:\ELN-data"
if not exist "%~dp0backend\.venv\Scripts\python.exe" (
  echo 먼저 setup.cmd 를 실행하세요.
  exit /b 1
)
set "PYTHONPATH=%~dp0backend"
"%~dp0backend\.venv\Scripts\python.exe" -m eln %*
