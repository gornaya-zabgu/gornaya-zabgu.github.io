@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

echo ===============================================================
echo   Горная академия ЗабГУ — Обновление новостей и фотоленты
echo ===============================================================
if "%VK_SERVICE_TOKEN%"=="" (
  echo [Инфо] Ключ VK_SERVICE_TOKEN не задан — обновятся только новости zabgu.ru.
) else (
  echo [Инфо] Локальный ключ VK_SERVICE_TOKEN найден в Windows.
)
echo.

set "PY_EXE=%LOCALAPPDATA%\Programs\Python\Python312\python.exe"
if exist "%PY_EXE%" goto run_py

for /f "delims=" %%P in ('py -3 -c "import sys; print(sys.executable)" 2^>nul') do set "PY_EXE=%%P"
if exist "%PY_EXE%" goto run_py

for /f "delims=" %%P in ('where python 2^>nul') do set "PY_EXE=%%P"
if exist "%PY_EXE%" goto run_py

goto run_ps

:run_py
"%PY_EXE%" -B scripts\sync-news.py --download-images
goto done

:run_ps
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\sync-news.ps1 -DownloadImages

:done
echo.
if %errorlevel% equ 0 (
  echo [Готово] Лента новостей и 6 свежих фото проверены. Обновите страницу в браузере (Ctrl + F5).
) else (
  echo [Ошибка] Не удалось завершить синхронизацию (код %errorlevel%).
)
pause
