@echo off
chcp 65001 >nul
title SLC Campanas SMS
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  Falta instalar Node.js. Se abrira la pagina para descargarlo.
  echo  Instala la version LTS, luego vuelve a abrir este archivo.
  start https://nodejs.org/es/download
  pause
  exit /b
)
if not exist node_modules (
  echo.
  echo  Instalando por primera vez, espera 1 o 2 minutos...
  call npm install --omit=dev --no-audit --no-fund
)
start "" cmd /c "timeout /t 3 >nul & start http://localhost:3000"
node server.js
pause
