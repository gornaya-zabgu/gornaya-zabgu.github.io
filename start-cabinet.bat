@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

set "HOST=127.0.0.1"
set "PORT=8080"
if /i "%~1"=="--lan" set "HOST=0.0.0.0"
if not "%GA_PORT%"=="" set "PORT=%GA_PORT%"

set "PY_EXE=%LOCALAPPDATA%\Programs\Python\Python312\python.exe"
if exist "%PY_EXE%" goto run_server

for /f "delims=" %%P in ('py -3 -c "import sys; print(sys.executable)" 2^>nul') do set "PY_EXE=%%P"
if exist "%PY_EXE%" goto run_server

for /f "delims=" %%P in ('where python 2^>nul') do set "PY_EXE=%%P"
if exist "%PY_EXE%" goto run_server

echo [ERROR] Python 3 not found.
echo Install via: winget install --id Python.Python.3.12 --scope user
pause
exit /b 1

:run_server
set "PYTHONUTF8=1"
"%PY_EXE%" -B server\app.py --host "%HOST%" --port "%PORT%" --open-browser
echo.
echo Server stopped (exit code %errorlevel%).
pause
