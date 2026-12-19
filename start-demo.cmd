@echo off
setlocal
cd /d "%~dp0"
docker info >nul 2>&1 || docker desktop start --timeout 120 || goto failed
set "ATTENDANCE_INTEGRATION_URL=https://attendance:3000/v2/integration"
docker compose up -d --no-build --pull never --wait --wait-timeout 120 || goto failed
if /i "%~1"=="--no-browser" exit /b 0
start "" "http://127.0.0.1:38081/"
start "" "http://127.0.0.1:38082/"
exit /b 0

:failed
echo Demo startup failed. Check Docker Desktop and the service status below.
docker compose ps -a
if /i not "%~1"=="--no-browser" pause
exit /b 1
