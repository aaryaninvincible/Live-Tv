@echo off
setlocal
cd /d %~dp0

if not exist node_modules (
  echo Installing dependencies...
  npm install
)

echo Starting Live TV server...
start "Live TV" cmd /c "npm start"

REM Open browser to the app
start "" "http://localhost:5175/"
endlocal
