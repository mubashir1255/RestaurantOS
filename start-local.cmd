@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 22 or newer first.
  pause
  exit /b 1
)
if not exist node_modules (
  call npm.cmd install
  if errorlevel 1 goto failed
)
call npm.cmd run setup
if errorlevel 1 goto failed
call npm.cmd run dev
goto end
:failed
echo Setup did not complete. Read the error above and README.md.
pause
:end
