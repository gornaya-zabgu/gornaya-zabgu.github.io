"""Launch local GA Cabinet server (if needed) + public HTTPS tunnel (localhost.run via SSH)."""

import argparse
import json
import os
from pathlib import Path
import queue
import re
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request

if __package__ in (None, ''):
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from server.db import CabinetDB

ROOT_DIR = Path(__file__).resolve().parent.parent

ANSI_RE = re.compile(r'\x1b\[[0-9;]*[A-Za-z]')
LHR_RE = re.compile(r'https://[a-z0-9.-]+\.lhr\.life', re.IGNORECASE)
SERVEO_RE = re.compile(r'https://[a-z0-9.-]+\.serveousercontent\.com', re.IGNORECASE)
TRYCF_RE = re.compile(r'https://[a-z0-9-]+\.trycloudflare\.com', re.IGNORECASE)


def _configure_stdio():
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    if hasattr(sys.stderr, 'reconfigure'):
        sys.stderr.reconfigure(encoding='utf-8', errors='replace')


def find_ssh():
    """Locate built-in Windows OpenSSH or PATH ssh.exe."""
    candidates = [
        shutil.which('ssh') or '',
        r'C:\Windows\System32\OpenSSH\ssh.exe',
    ]
    for path in candidates:
        if path and Path(path).is_file():
            return str(Path(path).resolve())
    return None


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


def wait_for_dns(url, timeout=8.0):
    """Wait briefly until the assigned public tunnel hostname resolves in DNS."""
    host = url.split('://', 1)[1].split('/', 1)[0]
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            socket.gethostbyname(host)
            return True
        except OSError:
            time.sleep(0.4)
    return False


def _stop_proc(proc):
    if not proc or proc.poll() is not None:
        return
    proc.terminate()
    try:
        proc.wait(timeout=4)
    except subprocess.TimeoutExpired:
        proc.kill()


def _reader_thread(pipe, out_queue):
    try:
        for line in pipe:
            out_queue.put(line)
    finally:
        out_queue.put(None)


def _start_tunnel_attempt(provider_name, cmd, pattern, port, timeout=15.0):
    """Start tunnel process and wait up to timeout seconds for a public URL."""
    proc = subprocess.Popen(
        cmd,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        encoding='utf-8',
        errors='replace',
        bufsize=1,
    )
    q = queue.Queue()
    threading.Thread(target=_reader_thread, args=(proc.stdout, q), daemon=True).start()

    public_url = None
    recent_lines = []
    deadline = time.monotonic() + timeout

    while time.monotonic() < deadline:
        try:
            item = q.get(timeout=0.3)
        except queue.Empty:
            if proc.poll() is not None:
                break
            continue
        if item is None:
            break
        clean = ANSI_RE.sub('', item).strip()
        if clean:
            recent_lines.append(clean)
            if len(recent_lines) > 12:
                recent_lines.pop(0)
        m = pattern.search(clean)
        if m:
            public_url = m.group(0)
            break

    if not public_url:
        _stop_proc(proc)
        tail = '; '.join(recent_lines[-3:]) if recent_lines else 'нет ответа от туннеля'
        print(f'[{provider_name}] Не удалось получить ссылку ({tail}).', flush=True)
        return None, None, None

    dns_ok = wait_for_dns(public_url, timeout=8.0)
    if not dns_ok:
        print(f'[Внимание] Имя {public_url} пока не обновилось в DNS, подождите пару секунд перед открытием.', flush=True)

    print('\n===============================================================', flush=True)
    print('  ВРЕМЕННАЯ ССЫЛКА ДЛЯ ПРОВЕРКИ С ЛЮБОГО ТЕЛЕФОНА / ПК:', flush=True)
    print(f'  Для другого устройства: {public_url}/#cabinet', flush=True)
    print(f'  На этом компьютере:     http://localhost:{port}/#cabinet', flush=True)
    print('---------------------------------------------------------------', flush=True)
    print('  Пока это окно открыто — кабинет доступен по ссылке выше.', flush=True)
    print('  Закроете окно или нажмёте Ctrl+C — доступ сразу исчезнет.', flush=True)
    print('===============================================================\n', flush=True)
    return proc, q, public_url


def _build_provider_attempts(provider, port):
    ssh_exe = find_ssh()
    cf_exe = find_cloudflared()
    attempts = []

    if provider in ('auto', 'localhost.run') and ssh_exe:
        attempts.append((
            'localhost.run',
            [
                ssh_exe,
                '-T',
                '-o', 'StrictHostKeyChecking=no',
                '-o', 'UserKnownHostsFile=NUL',
                '-o', 'BatchMode=yes',
                '-o', 'ServerAliveInterval=30',
                '-o', 'ServerAliveCountMax=3',
                '-R', f'80:127.0.0.1:{port}',
                'nokey@localhost.run',
            ],
            LHR_RE,
        ))

    if provider in ('auto', 'serveo') and ssh_exe:
        attempts.append((
            'serveo.net',
            [
                ssh_exe,
                '-T',
                '-o', 'StrictHostKeyChecking=no',
                '-o', 'UserKnownHostsFile=NUL',
                '-o', 'BatchMode=yes',
                '-o', 'ServerAliveInterval=30',
                '-R', f'80:127.0.0.1:{port}',
                'serveo.net',
            ],
            SERVEO_RE,
        ))

    if provider == 'cloudflare' and cf_exe:
        attempts.append((
            'cloudflare',
            [
                cf_exe,
                'tunnel',
                '--no-autoupdate',
                '--protocol', 'http2',
                '--url', f'http://127.0.0.1:{port}',
            ],
            TRYCF_RE,
        ))

    return attempts, ssh_exe, cf_exe


def main(argv=None):
    _configure_stdio()
    parser = argparse.ArgumentParser(description='Запуск временного HTTPS-туннеля для Личного кабинета')
    parser.add_argument('--port', type=int, default=int(os.environ.get('GA_PORT', '8080')))
    parser.add_argument('--db', default=os.environ.get('GA_DB_PATH', ''))
    parser.add_argument(
        '--provider',
        choices=('auto', 'localhost.run', 'serveo', 'cloudflare'),
        default='auto',
    )
    args = parser.parse_args(argv)

    attempts, ssh_exe, cf_exe = _build_provider_attempts(args.provider, args.port)
    if not attempts:
        if args.provider == 'cloudflare' and not cf_exe:
            print('[Ошибка] Программа cloudflared не найдена.', file=sys.stderr, flush=True)
        elif not ssh_exe:
            print('[Ошибка] Не найден клиент ssh.exe (OpenSSH в Windows).', file=sys.stderr, flush=True)
        else:
            print('[Ошибка] Не найдено ни одного доступного клиента для туннеля.', file=sys.stderr, flush=True)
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

        out_q = None
        for provider_name, cmd, pattern in attempts:
            print(f'Подключаю защищённый HTTPS-туннель ({provider_name})...', flush=True)
            tunnel_proc, out_q, public_url = _start_tunnel_attempt(
                provider_name,
                cmd,
                pattern,
                args.port,
                timeout=15.0,
            )
            if tunnel_proc and public_url:
                break

        if not tunnel_proc:
            print('[Ошибка] Не удалось поднять внешний HTTPS-туннель ни через один доступный провайдер.', file=sys.stderr, flush=True)
            return 1

        while True:
            try:
                item = out_q.get(timeout=1.0)
            except queue.Empty:
                if tunnel_proc.poll() is not None:
                    break
                continue
            if item is None:
                break
            clean = ANSI_RE.sub('', item).strip()
            if clean and ('error' in clean.lower() or 'err' in clean.lower() or 'disconnect' in clean.lower()):
                print(f'[tunnel] {clean}', flush=True)

        return tunnel_proc.wait()
    except KeyboardInterrupt:
        print('\nОстановка туннеля и сервера...', flush=True)
        return 0
    finally:
        _stop_proc(tunnel_proc)
        _stop_proc(server_proc)


if __name__ == '__main__':
    raise SystemExit(main())
