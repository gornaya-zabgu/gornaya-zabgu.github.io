@echo off
chcp 65001 >nul
setlocal

cd /d "%~dp0"

set "HOST=127.0.0.1"
set "PORT=8080"
if /i "%~1"=="--lan" set "HOST=0.0.0.0"
if not "%GA_PORT%"=="" set "PORT=%GA_PORT%"

set "PY_EXE="
if exist "%LOCALAPPDATA%\Programs\Python\Python312\python.exe" (
  set "PY_EXE=%LOCALAPPDATA%\Programs\Python\Python312\python.exe"
) else (
  where python >nul 2>nul && set "PY_EXE=python"
)

if "%PY_EXE%"=="" (
  for /f "delims=" %%P in ('py -3 -c "import sys; print(sys.executable)" 2^>nul') do set "PY_EXE=%%P"
)

if "%PY_EXE%"=="" (
  echo [Ошибка] Python 3.12 не найден.
  echo Установите командой: winget install --id Python.Python.3.12 --scope user
  pause
  exit /b 1
)

echo ===============================================================
echo   Горная академия ЗабГУ — Сервер Личного кабинета
echo   Адрес: http://localhost:%PORT%/#cabinet
if /i "%HOST%"=="0.0.0.0" echo   Режим локальной сети (--lan): порт %PORT%
echo   Остановить сервер: Ctrl+C в этом окне
echo ===============================================================

start "" cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:%PORT%/#cabinet"
"%PY_EXE%" -B server\app.py --host "%HOST%" --port "%PORT%"
if errorlevel 1 (
  echo.
  echo Сервер завершился с ошибкой.
  pause
)
