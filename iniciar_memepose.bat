@echo off
REM ============================================================
REM  MemePose - Lanzador para stream
REM  1. Levanta el servidor local (puerto 8080)
REM  2. Abre el detector en una ventana de Chrome dedicada, con
REM     la ralentizacion de segundo plano DESACTIVADA, para que la
REM     deteccion siga funcionando aunque la ventana quede detras
REM     de OBS o del juego.
REM ============================================================
cd /d "%~dp0"

REM Servidor local (si el puerto ya esta en uso, se reutiliza el existente)
netstat -ano | findstr /R /C:":8080 .*LISTENING" >nul
if errorlevel 1 (
  start "MemePose - servidor" /min python -m http.server 8080
  timeout /t 2 /nobreak >nul
)

set "CHROME=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME%" set "CHROME=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME%" set "CHROME=%LocalAppData%\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME%" (
  echo No se encontro Chrome. Abre http://localhost:8080 manualmente.
  pause
  exit /b 1
)

REM Perfil propio: obliga a abrir un proceso nuevo de Chrome (si no, los flags se ignoran)
start "" "%CHROME%" ^
  --user-data-dir="%LocalAppData%\MemePose\chrome-perfil" ^
  --app=http://localhost:8080 ^
  --disable-background-timer-throttling ^
  --disable-renderer-backgrounding ^
  --disable-backgrounding-occluded-windows ^
  --no-first-run
