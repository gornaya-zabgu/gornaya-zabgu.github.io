"""Launch local GA Cabinet server (if needed) + Cloudflare Quick Tunnel HTTPS link."""

import argparse
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request

if __package__ in (None, ''):
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from server.db import CabinetDB

ROOT_DIR = Path(__file__).resolve().parent.parent
TRYCLOUDFLARE_RE = re.compile(r'https://[a-z0-9-]+\.trycloudflare\.com', re.IGNORECASE)


def _configure_stdio():
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    if hasattr(sys.stderr, 'reconfigure'):
        sys.stderr.reconfigure(encoding='utf-8', errors='replace')


def find_cloudflared():
    """Find installed cloudflared executable across common Windows paths."""
    local_bin = ROOT_DIR / 'server' / 'bin' / 'cloudflared.exe'
    candidates = [
        str(local_bin),
        shutil.which('cloudflared') or '',
        r'C:\Program Files (x86)\cloudflared\cloudflared.exe',
        r'C:\Program Files\cloudflared\cloudflared.exe',
        os.path.join(os.environ.get('LOCALAPPDATA', ''), 'Microsoft', 'WinGet', 'Links', 'cloudflared.exe'),
    ]
    for path in candidates:
        if path and Path(path).is_file():
            return str(Path(path).resolve())
    return None


def is_cabinet_health_ok(port):
    """Return True if our local cabinet server already responds cleanly on port."""
    url = f'http://127.0.0.1:{port}/api/health'
    try:
        with urllib.request.urlopen(url, timeout=1.5) as resp:
            if resp.status != 200:
                return False
            data = json.loads(resp.read().decode('utf-8'))
            return bool(data.get('ok') and data.get('mode') == 'server')
    except Exception:
        return False


def main(argv=None):
    _configure_stdio()
    parser = argparse.ArgumentParser(description='Запуск временного HTTPS-туннеля для Личного кабинета')
    parser.add_argument('--port', type=int, default=int(os.environ.get('GA_PORT', '8080')))
    parser.add_argument('--db', default=os.environ.get('GA_DB_PATH', ''))
    args = parser.parse_args(argv)

    cf_exe = find_cloudflared()
    if not cf_exe:
        print('[Ошибка] Программа cloudflared не найдена.', file=sys.stderr, flush=True)
        print('Установите командой: winget install --id Cloudflare.cloudflared', file=sys.stderr, flush=True)
        return 1

    db = CabinetDB(db_path=args.db or None)
    if not db.has_active_admin():
        print('!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!', flush=True)
        print('  [Внимание] В локальной базе ещё не создан администратор!', flush=True)
        print('  Сначала закройте окно и запустите create-admin.bat,', flush=True)
        print('  чтобы задать логин и пароль главного администратора.', flush=True)
        print('!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!\n', flush=True)

    server_proc = None
    tunnel_proc = None

    try:
        if is_cabinet_health_ok(args.port):
            print(f'Локальный сервер кабинета уже запущен на http://127.0.0.1:{args.port}.', flush=True)
        else:
            print(f'Запускаю локальный сервер кабинета на 127.0.0.1:{args.port}...', flush=True)
            env = os.environ.copy()
            env['PYTHONUTF8'] = '1'
            if args.db:
                env['GA_DB_PATH'] = args.db
            cmd = [
                sys.executable,
                '-B',
                str(ROOT_DIR / 'server' / 'app.py'),
                '--host',
                '127.0.0.1',
                '--port',
                str(args.port),
            ]
            server_proc = subprocess.Popen(cmd, cwd=str(ROOT_DIR), env=env)
            deadline = time.monotonic() + 15.0
            while time.monotonic() < deadline:
                if server_proc.poll() is not None:
                    print('[Ошибка] Локальный сервер завершился раньше времени.', file=sys.stderr, flush=True)
                    return 1
                if is_cabinet_health_ok(args.port):
                    break
                time.sleep(0.35)
            else:
                print('[Ошибка] Сервер не ответил на /api/health за 15 секунд.', file=sys.stderr, flush=True)
                return 1

        print('Подключаю защищённый HTTPS-туннель Cloudflare...', flush=True)
        tunnel_proc = subprocess.Popen(
            [
                cf_exe,
                'tunnel',
                '--no-autoupdate',
                '--url',
                f'http://127.0.0.1:{args.port}',
            ],
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding='utf-8',
            errors='replace',
            bufsize=1,
        )

        printed_banner = False
        for line in tunnel_proc.stdout:
            clean = line.rstrip('\r\n')
            match = TRYCLOUDFLARE_RE.search(clean)
            if match and not printed_banner:
                printed_banner = True
                public_url = match.group(0)
                print('\n===============================================================', flush=True)
                print('  ВРЕМЕННАЯ ССЫЛКА ДЛЯ ПРОВЕРКИ С ЛЮБОГО ТЕЛЕФОНА / ПК:', flush=True)
                print(f'  {public_url}/#cabinet', flush=True)
                print('---------------------------------------------------------------', flush=True)
                print('  Пока это окно открыто — кабинет доступен по ссылке выше.', flush=True)
                print('  Закроете это окно или нажмёте Ctrl+C — доступ сразу исчезнет.', flush=True)
                print('===============================================================\n', flush=True)
            elif 'ERR' in clean or 'failed' in clean.lower():
                print(f'[cloudflared] {clean}', flush=True)

        return tunnel_proc.wait()
    except KeyboardInterrupt:
        print('\nОстановка туннеля и сервера...', flush=True)
        return 0
    finally:
        if tunnel_proc and tunnel_proc.poll() is None:
            tunnel_proc.terminate()
            try:
                tunnel_proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                tunnel_proc.kill()
        if server_proc and server_proc.poll() is None:
            server_proc.terminate()
            try:
                server_proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                server_proc.kill()


if __name__ == '__main__':
    raise SystemExit(main())
