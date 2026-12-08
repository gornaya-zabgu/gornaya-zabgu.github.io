@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

set "PY_EXE=%LOCALAPPDATA%\Programs\Python\Python312\python.exe"
if exist "%PY_EXE%" goto run_tunnel

for /f "delims=" %%P in ('py -3 -c "import sys; print(sys.executable)" 2^>nul') do set "PY_EXE=%%P"
if exist "%PY_EXE%" goto run_tunnel

for /f "delims=" %%P in ('where python 2^>nul') do set "PY_EXE=%%P"
if exist "%PY_EXE%" goto run_tunnel

echo [ERROR] Python 3 not found.
echo Install via: winget install --id Python.Python.3.12 --scope user
pause
exit /b 1

:run_tunnel
set "PYTHONUTF8=1"
"%PY_EXE%" -B server\tunnel_runner.py
echo.
pause
