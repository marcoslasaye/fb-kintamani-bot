@echo off
cd /d "%~dp0"
node publicar.js
if errorlevel 1 pause
