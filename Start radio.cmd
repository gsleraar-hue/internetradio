@echo off
cd /d "%~dp0"
start "Radio" /min node server.js
timeout /t 1 /nobreak >nul
start "" msedge --app=http://localhost:8820
