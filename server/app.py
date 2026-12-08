"""HTTP server + REST API for Горная академия ЗабГУ Личный кабинет."""

import argparse
from http import HTTPStatus
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import sys
import threading
import urllib.parse
import webbrowser

if __package__ in (None, ''):
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from server.db import CabinetDB
from server.schedule_sync import (
    ZABGU_SCHEDULE_URL,
    import_group_schedule_text,
    sync_group_from_zabgu,
)

MAX_BODY_BYTES = 256 * 1024  # 256 KB
SESSION_COOKIE_NAME = 'ga_session'
SESSION_MAX_AGE = 7 * 24 * 60 * 60
CSRF_HEADER_VALUE = 'GA-Cabinet'

BLOCKED_PREFIX_SEGMENTS = frozenset({
    'server',
    'scripts',
    'node_modules',
    '__pycache__',
})

BLOCKED_EXTENSIONS = frozenset({
    '.db', '.db-wal', '.db-shm', '.sqlite', '.sqlite3',
    '.py', '.pyc', '.pyo',
    '.bat', '.ps1', '.sh', '.cmd',
    '.env', '.log', '.bak', '.tmp', '.md',
})

MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.ico': 'image/x-icon',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
}


class CabinetHTTPServer(ThreadingHTTPServer):
    """ThreadingHTTPServer carrying shared DB wrapper and root path."""

    allow_reuse_address = True

    def __init__(self, server_address, handler_cls, db, root_dir, schedule_fetcher=None):
        self.db = db
        self.root_dir = Path(root_dir).resolve()
        self.schedule_fetcher = schedule_fetcher or sync_group_from_zabgu
        super().__init__(server_address, handler_cls)


class CabinetRequestHandler(BaseHTTPRequestHandler):
    """Serves portal static files cleanly and handles /api/* endpoints."""

    server_version = 'GACabinet/1.0'

    def log_message(self, format, *args):
        # Suppress noisy access logs during automated tests unless GA_VERBOSE_LOG=1
        if os.environ.get('GA_VERBOSE_LOG') == '1':
            super().log_message(format, *args)

    # --- Low-level HTTP helpers ---

    def _send_json(self, status_code, payload, extra_headers=None):
        raw = json.dumps(payload, ensure_ascii=False).encode('utf-8')
        self.send_response(status_code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(raw)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        if extra_headers:
            for k, v in extra_headers:
                self.send_header(k, v)
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(raw)

    def _send_error_json(self, status_code, message):
        self._send_json(status_code, {'error': message})

    def _send_not_found(self):
        raw = b'404 Not Found'
        self.send_response(HTTPStatus.NOT_FOUND)
        self.send_header('Content-Type', 'text/plain; charset=utf-8')
        self.send_header('Content-Length', str(len(raw)))
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(raw)

    def _read_json_body(self):
        length_header = self.headers.get('Content-Length')
        if length_header is None:
            return {}
        try:
            content_len = int(length_header)
        except ValueError:
            raise ValueError('Некорректный заголовок Content-Length.')
        if content_len < 0:
            raise ValueError('Некорректный заголовок Content-Length.')
        if content_len > MAX_BODY_BYTES:
            # Drain a bounded chunk so Windows TCP clients reliably read HTTP 413 instead of RST
            remaining = min(content_len, 1024 * 1024)
            while remaining > 0:
                chunk = self.rfile.read(min(remaining, 65536))
                if not chunk:
                    break
                remaining -= len(chunk)
            self.close_connection = True
            raise OverflowError('Размер тела запроса превышает 256 КБ.')
        if content_len == 0:
            return {}
        raw = self.rfile.read(content_len)
        if len(raw) > MAX_BODY_BYTES:
            raise OverflowError('Размер тела запроса превышает 256 КБ.')
        try:
            data = json.loads(raw.decode('utf-8'))
        except (UnicodeDecodeError, json.JSONDecodeError):
            raise ValueError('Тело запроса должно быть корректным JSON.')
        if not isinstance(data, dict):
            raise ValueError('Ожидался JSON-объект.')
        return data

    def _get_session_token(self):
        cookie_header = self.headers.get('Cookie')
        if not cookie_header:
            return ''
        cookie = SimpleCookie()
        try:
            cookie.load(cookie_header)
        except Exception:
            return ''
        morsel = cookie.get(SESSION_COOKIE_NAME)
        return morsel.value if morsel else ''

    def _build_session_cookie_header(self, token_value, max_age):
        attrs = [
            f'{SESSION_COOKIE_NAME}={token_value}',
            'HttpOnly',
            'SameSite=Lax',
            'Path=/',
            f'Max-Age={max_age}',
        ]
        if (self.headers.get('X-Forwarded-Proto') or '').lower() == 'https':
            attrs.append('Secure')
        return ('Set-Cookie', '; '.join(attrs))

    def _current_user(self):
        return self.server.db.get_user_by_session(self._get_session_token())

    def _require_auth(self):
        user = self._current_user()
        if not user:
            self._send_error_json(HTTPStatus.UNAUTHORIZED, 'Требуется вход в личный кабинет.')
            return None
        return user

    def _require_csrf(self):
        header_val = (self.headers.get('X-Requested-With') or '').strip()
        if header_val != CSRF_HEADER_VALUE:
            self._send_error_json(
                HTTPStatus.FORBIDDEN,
                'Отсутствует защитный заголовок X-Requested-With.',
            )
            return False
        return True

    # --- Dispatch ---

    def do_GET(self):
        self._dispatch('GET')

    def do_HEAD(self):
        self._dispatch('HEAD')

    def do_POST(self):
        self._dispatch('POST')

    def do_PATCH(self):
        self._dispatch('PATCH')

    def do_DELETE(self):
        self._dispatch('DELETE')

    def _dispatch(self, method):
        parsed = urllib.parse.urlsplit(self.path)
        raw_path = parsed.path or '/'

        if raw_path == '/api' or raw_path.startswith('/api/'):
            if method in ('POST', 'PUT', 'PATCH', 'DELETE'):
                if not self._require_csrf():
                    return
            self._handle_api(method, raw_path, urllib.parse.parse_qs(parsed.query))
            return

        if method not in ('GET', 'HEAD'):
            self._send_error_json(HTTPStatus.METHOD_NOT_ALLOWED, 'Метод не поддерживается.')
            return

        self._handle_static(raw_path)

    # --- Static file serving with strict allow/deny checks ---

    def _handle_static(self, raw_path):
        decoded = urllib.parse.unquote(raw_path)
        if '\x00' in decoded or '\\' in decoded:
            self._send_not_found()
            return

        rel = decoded.lstrip('/')
        if rel == '':
            rel = 'index.html'

        parts = [p for p in rel.split('/') if p]
        if not parts:
            self._send_not_found()
            return

        for idx, seg in enumerate(parts):
            if seg in ('.', '..') or seg.startswith('.'):
                self._send_not_found()
                return
            if idx == 0 and seg.lower() in BLOCKED_PREFIX_SEGMENTS:
                self._send_not_found()
                return
            if seg.lower() == '__pycache__':
                self._send_not_found()
                return

        target = (self.server.root_dir / Path(*parts)).resolve()
        try:
            target.relative_to(self.server.root_dir)
        except ValueError:
            self._send_not_found()
            return

        if not target.is_file():
            self._send_not_found()
            return

        suffix = target.suffix.lower()
        if suffix in BLOCKED_EXTENSIONS:
            self._send_not_found()
            return

        if target.name.lower() == 'index.html' and target.parent == self.server.root_dir:
            html = target.read_text(encoding='utf-8')
            marker = '</head>'
            injection = '  <script>window.GA_SERVER_MODE = true;</script>\n</head>'
            if marker in html:
                html = html.replace(marker, injection, 1)
            else:
                html = '<script>window.GA_SERVER_MODE = true;</script>\n' + html
            body = html.encode('utf-8')
            self.send_response(HTTPStatus.OK)
            self.send_header('Content-Type', MIME_TYPES['.html'])
            self.send_header('Content-Length', str(len(body)))
            self.send_header('Cache-Control', 'no-store')
            self.send_header('X-Content-Type-Options', 'nosniff')
            self.end_headers()
            if self.command != 'HEAD':
                self.wfile.write(body)
            return

        content_type = MIME_TYPES.get(suffix, 'application/octet-stream')
        data = target.read_bytes()
        self.send_response(HTTPStatus.OK)
        self.send_header('Content-Type', content_type)
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'public, max-age=300')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(data)

    # --- API routes ---

    def _handle_api(self, method, path, query):
        db = self.server.db
        try:
            body = {}
            if method in ('POST', 'PATCH', 'PUT'):
                body = self._read_json_body()

            if path == '/api/health' and method == 'GET':
                self._send_json(
                    HTTPStatus.OK,
                    {
                        'ok': True,
                        'mode': 'server',
                        'db_ready': True,
                        'sqlite_version': db.get_sqlite_version(),
                    },
                )
                return

            if path == '/api/auth/me' and method == 'GET':
                user = self._current_user()
                self._send_json(
                    HTTPStatus.OK,
                    {
                        'authenticated': bool(user),
                        'user': user,
                        'has_admin': db.has_active_admin(),
                    },
                )
                return

            if path == '/api/auth/login' and method == 'POST':
                user, err = db.authenticate_user(body.get('email'), body.get('password'))
                if not user:
                    status = (
                        HTTPStatus.FORBIDDEN
                        if err and 'отключена' in err
                        else HTTPStatus.UNAUTHORIZED
                    )
                    self._send_error_json(status, err or 'Ошибка авторизации.')
                    return
                token = db.create_session(user['id'], self.headers.get('User-Agent', ''))
                self._send_json(
                    HTTPStatus.OK,
                    {'user': user},
                    extra_headers=[self._build_session_cookie_header(token, SESSION_MAX_AGE)],
                )
                return

            if path == '/api/auth/register' and method == 'POST':
                # Role is ALWAYS ignored from client body and forced to 'student' inside register_student.
                try:
                    user = db.register_student(
                        email=body.get('email'),
                        password=body.get('password'),
                        full_name=body.get('full_name'),
                        study_group=body.get('study_group', ''),
                        department=body.get('department', ''),
                        phone=body.get('phone', ''),
                    )
                except LookupError as exc:
                    self._send_error_json(HTTPStatus.CONFLICT, str(exc))
                    return
                token = db.create_session(user['id'], self.headers.get('User-Agent', ''))
                self._send_json(
                    HTTPStatus.CREATED,
                    {'user': user},
                    extra_headers=[self._build_session_cookie_header(token, SESSION_MAX_AGE)],
                )
                return

            if path == '/api/auth/logout' and method == 'POST':
                db.delete_session(self._get_session_token())
                self._send_json(
                    HTTPStatus.OK,
                    {'ok': True},
                    extra_headers=[self._build_session_cookie_header('', 0)],
                )
                return

            if path == '/api/auth/profile' and method == 'PATCH':
                user = self._require_auth()
                if not user:
                    return
                updated = db.update_own_profile(
                    user['id'],
                    full_name=body.get('full_name'),
                    study_group=body.get('study_group'),
                    department=body.get('department'),
                    phone=body.get('phone'),
                )
                self._send_json(HTTPStatus.OK, {'user': updated})
                return

            if path == '/api/auth/password' and method == 'POST':
                user = self._require_auth()
                if not user:
                    return
                ok, err = db.change_own_password(
                    user['id'],
                    body.get('current_password', ''),
                    body.get('new_password', ''),
                )
                if not ok:
                    self._send_error_json(HTTPStatus.UNAUTHORIZED, err or 'Неверный текущий пароль.')
                    return
                self._send_json(HTTPStatus.OK, {'ok': True})
                return

            # --- Admin users ---

            if path == '/api/admin/users' and method == 'GET':
                user = self._require_auth()
                if not user:
                    return
                if user['role'] != 'admin':
                    self._send_error_json(HTTPStatus.FORBIDDEN, 'Доступ разрешён только администратору.')
                    return
                role_filter = (query.get('role', [''])[0] or '').strip()
                self._send_json(HTTPStatus.OK, {'users': db.list_users(role_filter)})
                return

            if path == '/api/admin/users' and method == 'POST':
                user = self._require_auth()
                if not user:
                    return
                if user['role'] != 'admin':
                    self._send_error_json(HTTPStatus.FORBIDDEN, 'Доступ разрешён только администратору.')
                    return
                try:
                    created = db.admin_create_user(body)
                except LookupError as exc:
                    self._send_error_json(HTTPStatus.CONFLICT, str(exc))
                    return
                self._send_json(HTTPStatus.CREATED, {'user': created})
                return

            if path.startswith('/api/admin/users/') and method == 'PATCH':
                user = self._require_auth()
                if not user:
                    return
                if user['role'] != 'admin':
                    self._send_error_json(HTTPStatus.FORBIDDEN, 'Доступ разрешён только администратору.')
                    return
                try:
                    target_id = int(path.rsplit('/', 1)[-1])
                except ValueError:
                    self._send_error_json(HTTPStatus.BAD_REQUEST, 'Некорректный ID пользователя.')
                    return
                updated = db.admin_update_user(target_id, body)
                self._send_json(HTTPStatus.OK, {'user': updated})
                return

            if path.startswith('/api/admin/users/') and method == 'DELETE':
                user = self._require_auth()
                if not user:
                    return
                if user['role'] != 'admin':
                    self._send_error_json(HTTPStatus.FORBIDDEN, 'Доступ разрешён только администратору.')
                    return
                try:
                    target_id = int(path.rsplit('/', 1)[-1])
                except ValueError:
                    self._send_error_json(HTTPStatus.BAD_REQUEST, 'Некорректный ID пользователя.')
                    return
                db.admin_delete_user(target_id, user['id'])
                self._send_json(HTTPStatus.OK, {'ok': True})
                return

            # --- Module 1: Schedule sync & import ---

            if path == '/api/schedule' and method == 'GET':
                user = self._require_auth()
                if not user:
                    return
                group = (query.get('group', [''])[0] or user.get('study_group') or 'ОГР-23-1').strip()
                self._send_json(HTTPStatus.OK, db.get_schedule(group))
                return

            if path == '/api/schedule/sync' and method == 'POST':
                user = self._require_auth()
                if not user:
                    return
                group = (body.get('group') or user.get('study_group') or 'ОГР-23-1').strip().upper()
                if not group:
                    raise ValueError('Укажите учебную группу.')
                sync_res = self.server.schedule_fetcher(group)
                if sync_res.get('ok') and sync_res.get('lessons'):
                    data = db.save_schedule_lessons(
                        group_name=group,
                        lessons=sync_res['lessons'],
                        source='zabgu_live',
                        source_url=sync_res.get('source_url') or ZABGU_SCHEDULE_URL,
                        status=sync_res.get('status') or 'synced',
                        message=sync_res.get('message') or 'Расписание обновлено.',
                    )
                else:
                    data = db.record_schedule_sync_status(
                        group_name=group,
                        source_url=sync_res.get('source_url') or ZABGU_SCHEDULE_URL,
                        status=sync_res.get('status') or 'fallback',
                        message=sync_res.get('message') or 'Использован сохранённый кэш.',
                    )
                self._send_json(HTTPStatus.OK, {'sync': sync_res, **data})
                return

            if path == '/api/schedule/import' and method == 'POST':
                user = self._require_auth()
                if not user:
                    return
                if user['role'] not in ('teacher', 'admin'):
                    self._send_error_json(
                        HTTPStatus.FORBIDDEN,
                        'Ручной импорт расписания доступен только деканату/преподавателю и администратору.',
                    )
                    return
                group = (body.get('group') or '').strip().upper()
                lessons = import_group_schedule_text(group, body.get('csv_text', ''))
                data = db.save_schedule_lessons(
                    group_name=group,
                    lessons=lessons,
                    source='dean_import',
                    source_url=ZABGU_SCHEDULE_URL,
                    status='dean_imported',
                    message=f'Загружено занятий через импорт деканата: {len(lessons)}.',
                )
                self._send_json(
                    HTTPStatus.OK,
                    {'imported_count': len(lessons), **data},
                )
                return

            # --- Module 2: Portfolio & PGAS achievements ---

            if path == '/api/achievements' and method == 'GET':
                user = self._require_auth()
                if not user:
                    return
                uid_raw = (query.get('user_id', [''])[0] or '').strip()
                uid_filter = int(uid_raw) if uid_raw.isdigit() else None
                ver_filter = (query.get('verified', [''])[0] or '').strip() or None
                items = db.list_achievements(
                    user,
                    filter_user_id=uid_filter,
                    filter_verified=ver_filter,
                )
                self._send_json(HTTPStatus.OK, {'achievements': items})
                return

            if path == '/api/achievements' and method == 'POST':
                user = self._require_auth()
                if not user:
                    return
                created = db.create_achievement(user['id'], body)
                self._send_json(HTTPStatus.CREATED, {'achievement': created})
                return

            if path.startswith('/api/achievements/') and path.endswith('/verify') and method == 'PATCH':
                user = self._require_auth()
                if not user:
                    return
                if user['role'] not in ('teacher', 'mosg', 'admin'):
                    self._send_error_json(
                        HTTPStatus.FORBIDDEN,
                        'Подтверждать достижения могут только преподаватель/деканат, МОСГ или администратор.',
                    )
                    return
                parts = path.strip('/').split('/')
                try:
                    ach_id = int(parts[2])
                except (IndexError, ValueError):
                    self._send_error_json(HTTPStatus.BAD_REQUEST, 'Некорректный ID достижения.')
                    return
                verified = bool(body.get('verified', True))
                updated = db.verify_achievement(ach_id, user['id'], verified)
                self._send_json(HTTPStatus.OK, {'achievement': updated})
                return

            if path.startswith('/api/achievements/') and method == 'DELETE':
                user = self._require_auth()
                if not user:
                    return
                try:
                    ach_id = int(path.rsplit('/', 1)[-1])
                except ValueError:
                    self._send_error_json(HTTPStatus.BAD_REQUEST, 'Некорректный ID достижения.')
                    return
                db.delete_achievement(ach_id, user)
                self._send_json(HTTPStatus.OK, {'ok': True})
                return

            # --- Module 3: Dean's office certificates (каб. 09-413) ---

            if path == '/api/certificates' and method == 'GET':
                user = self._require_auth()
                if not user:
                    return
                items = db.list_certificates(user)
                self._send_json(HTTPStatus.OK, {'certificates': items})
                return

            if path == '/api/certificates' and method == 'POST':
                user = self._require_auth()
                if not user:
                    return
                created = db.create_certificate_request(user['id'], body)
                self._send_json(HTTPStatus.CREATED, {'certificate': created})
                return

            if path.startswith('/api/certificates/') and method == 'PATCH':
                user = self._require_auth()
                if not user:
                    return
                try:
                    cert_id = int(path.rsplit('/', 1)[-1])
                except ValueError:
                    self._send_error_json(HTTPStatus.BAD_REQUEST, 'Некорректный ID заявки.')
                    return
                updated = db.update_certificate_request(cert_id, user, body)
                self._send_json(HTTPStatus.OK, {'certificate': updated})
                return

            self._send_error_json(HTTPStatus.NOT_FOUND, 'Маршрут API не найден.')
        except OverflowError as exc:
            self._send_error_json(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, str(exc))
        except ValueError as exc:
            self._send_error_json(HTTPStatus.BAD_REQUEST, str(exc))
        except PermissionError as exc:
            self._send_error_json(HTTPStatus.FORBIDDEN, str(exc))
        except LookupError as exc:
            self._send_error_json(HTTPStatus.NOT_FOUND, str(exc))


def create_server(host='127.0.0.1', port=8080, db_path=None, root_dir=None, schedule_fetcher=None):
    """Instantiate configured CabinetHTTPServer instance."""
    resolved_root = Path(root_dir) if root_dir else Path(__file__).resolve().parent.parent
    db = CabinetDB(db_path=db_path)
    return CabinetHTTPServer(
        (host, int(port)),
        CabinetRequestHandler,
        db=db,
        root_dir=resolved_root,
        schedule_fetcher=schedule_fetcher,
    )


def main():
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    if hasattr(sys.stderr, 'reconfigure'):
        sys.stderr.reconfigure(encoding='utf-8', errors='replace')

    parser = argparse.ArgumentParser(description='Локальный сервер Личного кабинета Горной академии ЗабГУ')
    parser.add_argument('--host', default=os.environ.get('GA_HOST', '127.0.0.1'))
    parser.add_argument('--port', type=int, default=int(os.environ.get('GA_PORT', '8080')))
    parser.add_argument('--db', default=os.environ.get('GA_DB_PATH', ''))
    parser.add_argument('--open-browser', action='store_true', help='Открыть кабинет в браузере после запуска')
    args = parser.parse_args()

    os.environ.setdefault('GA_VERBOSE_LOG', '1')
    try:
        server = create_server(host=args.host, port=args.port, db_path=args.db or None)
    except OSError as exc:
        print(
            f'[Ошибка] Не удалось запустить сервер на {args.host}:{args.port}: {exc}',
            file=sys.stderr,
            flush=True,
        )
        print(
            f'Возможно, сервер уже запущен — проверьте http://localhost:{args.port}/#cabinet '
            'или задайте другой порт через переменную GA_PORT.',
            file=sys.stderr,
            flush=True,
        )
        sys.exit(1)

    actual_port = server.server_address[1]
    cabinet_url = f'http://localhost:{actual_port}/#cabinet'
    print('===============================================================', flush=True)
    print('  Горная академия ЗабГУ — Сервер Личного кабинета', flush=True)
    print(f'  Адрес в браузере: {cabinet_url}', flush=True)
    if args.host == '0.0.0.0':
        print(f'  Режим локальной сети (--lan): доступ на порт {actual_port}', flush=True)
    print(f'  SQLite база данных: {server.db.db_path}', flush=True)
    print('  Не закрывайте это окно, пока пользуетесь кабинетом.', flush=True)
    print('  Для остановки нажмите Ctrl+C.', flush=True)
    print('===============================================================', flush=True)

    if args.open_browser and os.environ.get('GA_NO_BROWSER') != '1':
        timer = threading.Timer(0.8, lambda: webbrowser.open(cabinet_url))
        timer.daemon = True
        timer.start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\nОстановка сервера...', flush=True)
    finally:
        server.server_close()


if __name__ == '__main__':
    main()
