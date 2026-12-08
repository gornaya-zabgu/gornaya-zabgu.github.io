"""End-to-end automated test suite for Горная академия ЗабГУ Личный кабинет server."""

from http.cookiejar import CookieJar
import json
import os
from pathlib import Path
import secrets
import shutil
import tempfile
import threading
import unittest
import urllib.error
import urllib.parse
import urllib.request

from server.app import create_server
from server.db import CabinetDB
from server import manage_admin

ROOT_DIR = Path(__file__).resolve().parent.parent


class _NoRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class CabinetClient:
    """Stateful HTTP test client with automatic cookie persistence."""

    def __init__(self, base_url):
        self.base_url = base_url.rstrip('/')
        self.cj = CookieJar()
        self.opener = urllib.request.build_opener(
            urllib.request.HTTPCookieProcessor(self.cj),
            _NoRedirectHandler(),
        )

    def raw_request(self, method, path, body_bytes=None, headers=None):
        hdrs = dict(headers or {})
        req = urllib.request.Request(
            self.base_url + path,
            data=body_bytes,
            headers=hdrs,
            method=method,
        )
        try:
            with self.opener.open(req, timeout=10) as resp:
                return resp.status, dict(resp.headers), resp.read()
        except urllib.error.HTTPError as exc:
            return exc.code, dict(exc.headers), exc.read()

    def api(self, method, path, payload=None, include_csrf=True, extra_headers=None):
        headers = dict(extra_headers or {})
        raw_body = None
        if method in ('POST', 'PATCH', 'PUT', 'DELETE') and include_csrf:
            headers['X-Requested-With'] = 'GA-Cabinet'
        if payload is not None:
            headers['Content-Type'] = 'application/json; charset=utf-8'
            raw_body = json.dumps(payload).encode('utf-8')
        status, resp_hdrs, raw = self.raw_request(method, path, body_bytes=raw_body, headers=headers)
        parsed = None
        if raw:
            try:
                parsed = json.loads(raw.decode('utf-8'))
            except Exception:
                parsed = raw.decode('utf-8', errors='replace')
        return status, resp_hdrs, parsed


class CabinetServerTests(unittest.TestCase):
    def setUp(self):
        self.tmp_dir = Path(tempfile.mkdtemp(prefix='ga_cab_test_'))
        self.db_path = self.tmp_dir / 'test_cabinet.db'
        self.fetcher_behavior = 'waf_503'
        self.creds = {
            'admin': secrets.token_urlsafe(12),
            'dean': secrets.token_urlsafe(12),
            'mosg': secrets.token_urlsafe(12),
            'student': secrets.token_urlsafe(12),
        }
        self.emails = {
            'admin': 'root-admin@example.local',
            'dean': 'dean@example.local',
            'mosg': 'mosg@example.local',
            'student': 'student@example.local',
        }

        self.server = create_server(
            host='127.0.0.1',
            port=0,
            db_path=self.db_path,
            root_dir=ROOT_DIR,
            schedule_fetcher=self._mock_schedule_fetcher,
        )
        self.initial_has_admin = self.server.db.has_active_admin()

        self.server.db.upsert_admin_account(
            email=self.emails['admin'],
            password=self.creds['admin'],
            full_name='Главный Администратор',
        )
        self.server.db.admin_create_user({
            'email': self.emails['dean'],
            'password': self.creds['dean'],
            'role': 'teacher',
            'full_name': 'Сотрудник Деканата',
            'department': 'Деканат 09-413',
        })
        self.server.db.admin_create_user({
            'email': self.emails['mosg'],
            'password': self.creds['mosg'],
            'role': 'mosg',
            'full_name': 'Активист МОСГ',
            'study_group': 'ГТИ-23',
        })
        self.server.db.admin_create_user({
            'email': self.emails['student'],
            'password': self.creds['student'],
            'role': 'student',
            'full_name': 'Студент Тестовый',
            'study_group': 'ОГР-23-1',
        })

        port = self.server.server_address[1]
        self.base_url = f'http://127.0.0.1:{port}'
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=5)
        shutil.rmtree(self.tmp_dir, ignore_errors=True)

    def _login(self, client, account_key, extra_headers=None):
        return client.api(
            'POST',
            '/api/auth/login',
            {'email': self.emails[account_key], 'password': self.creds[account_key]},
            extra_headers=extra_headers,
        )

    def _mock_schedule_fetcher(self, group):
        if self.fetcher_behavior == 'live_ok':
            return {
                'ok': True,
                'status': 'synced',
                'http_status': 200,
                'source_url': f'https://zabgu.ru/schedule?group={group}',
                'message': f'Синхронизировано занятий: 2 ({group}).',
                'lessons': [
                    {
                        'day_index': 0,
                        'day_name': 'Понедельник',
                        'slot_time': '08:30-10:05',
                        'subject': 'Живое расписание: Маркшейдерия',
                        'lesson_type': 'Лекция',
                        'room': '09-401',
                        'teacher': 'Кафедра маркшейдерии',
                        'subgroup': 'Вся группа',
                        'week_type': 'Каждая неделя',
                    },
                    {
                        'day_index': 2,
                        'day_name': 'Среда',
                        'slot_time': '10:15-11:50',
                        'subject': 'Живое расписание: Аэрология карьеров',
                        'lesson_type': 'Практика',
                        'room': '09-302',
                        'teacher': 'Кафедра БЖД',
                        'subgroup': 'Вся группа',
                        'week_type': 'Каждая неделя',
                    },
                ],
            }
        return {
            'ok': False,
            'status': 'waf_blocked',
            'http_status': 503,
            'source_url': 'https://zabgu.ru/schedule',
            'message': 'Портал zabgu.ru/schedule вернул 503 WAF; сохранён кэш.',
            'lessons': [],
        }

    def test_static_serving_and_security_blocks(self):
        client = CabinetClient(self.base_url)

        status, hdrs, body = client.raw_request('GET', '/')
        self.assertEqual(status, 200)
        html = body.decode('utf-8')
        self.assertIn('window.GA_SERVER_MODE = true;', html)
        self.assertIn('js/cabinet-server-ui.js', html)
        self.assertEqual(hdrs.get('Cache-Control'), 'no-store')

        # Disk index.html remains untouched (GitHub Pages shows maintenance screen)
        disk_html = (ROOT_DIR / 'index.html').read_text(encoding='utf-8')
        self.assertNotIn('GA_SERVER_MODE', disk_html)

        # Sensitive files & directories blocked with 404
        for forbidden_path in (
            '/server/db.py',
            '/server/data/cabinet.db',
            '/.git/HEAD',
            '/.gitignore',
            '/.gitattributes',
            '/start-cabinet.bat',
            '/create-admin.bat',
            '/start-public-tunnel.bat',
            '/server/backup-db.ps1',
            '/CABINET_SERVER_README.md',
            '/../index.html',
            '/js/%2e%2e/server/app.py',
        ):
            st, _, _ = client.raw_request('GET', forbidden_path)
            self.assertEqual(st, 404, f'Expected 404 for {forbidden_path}, got {st}')

    def test_fresh_db_has_no_users_and_manage_admin_purges_legacy(self):
        self.assertFalse(self.initial_has_admin)

        cli_db_path = self.tmp_dir / 'fresh_cli.db'
        cli_db = CabinetDB(db_path=cli_db_path)
        self.assertFalse(cli_db.has_active_admin())
        self.assertEqual(len(cli_db.list_users()), 0)

        # Insert an old legacy demo user row to verify --purge-demo cleanup
        legacy_pw = secrets.token_urlsafe(12)
        cli_db.admin_create_user({
            'email': 'old-demo@test.local',
            'password': legacy_pw,
            'role': 'admin',
            'full_name': 'Старый Демо',
        })
        self.assertEqual(cli_db.list_legacy_demo_emails(), ['old-demo@test.local'])

        env_var = 'GA_TEST_ADM_SECRET'
        secret_pw = secrets.token_urlsafe(14)
        os.environ[env_var] = secret_pw
        try:
            rc = manage_admin.main([
                '--db', str(cli_db_path),
                '--email', 'boss@example.local',
                '--name', 'Секретный Администратор',
                '--password-env', env_var,
                '--purge-demo',
            ])
        finally:
            os.environ.pop(env_var, None)

        self.assertEqual(rc, 0)
        self.assertEqual(cli_db.list_legacy_demo_emails(), [])
        self.assertTrue(cli_db.has_active_admin())
        auth_user, err = cli_db.authenticate_user('boss@example.local', secret_pw)
        self.assertIsNone(err)
        self.assertEqual(auth_user['role'], 'admin')

    def test_auth_csrf_password_change_and_https_cookie(self):
        c = CabinetClient(self.base_url)

        st, _, data = c.api('GET', '/api/health')
        self.assertEqual(st, 200)
        self.assertTrue(data['ok'])

        st, _, me = c.api('GET', '/api/auth/me')
        self.assertEqual(st, 200)
        self.assertFalse(me['authenticated'])
        self.assertTrue(me['has_admin'])

        # Missing CSRF header rejected on mutating endpoints
        st, _, _ = c.api(
            'POST',
            '/api/auth/login',
            {'email': self.emails['student'], 'password': self.creds['student']},
            include_csrf=False,
        )
        self.assertEqual(st, 403)

        # Oversized body (>256 KB) rejected cleanly with 413
        big_payload = {'email': 'a@example.local', 'password': 'x' * (270 * 1024)}
        st, _, _ = c.api('POST', '/api/auth/login', big_payload)
        self.assertEqual(st, 413)

        # Wrong password -> 401
        st, _, _ = c.api('POST', '/api/auth/login', {'email': self.emails['student'], 'password': 'WrongPassword'})
        self.assertEqual(st, 401)

        # Reverse proxy HTTPS check (X-Forwarded-Proto: https -> Secure cookie flag)
        c_https = CabinetClient(self.base_url)
        st_h, hdrs_h, _ = c_https.api(
            'POST',
            '/api/auth/login',
            {'email': self.emails['student'], 'password': self.creds['student']},
            extra_headers={'X-Forwarded-Proto': 'https'},
        )
        self.assertEqual(st_h, 200)
        self.assertIn('HttpOnly', hdrs_h.get('Set-Cookie', ''))
        self.assertIn('Secure', hdrs_h.get('Set-Cookie', ''))

        # Self-registration MUST ignore client role='admin' and force 'student'
        reg_pw = secrets.token_urlsafe(12)
        st, hdrs, reg = c.api(
            'POST',
            '/api/auth/register',
            {
                'email': 'newbie@example.local',
                'password': reg_pw,
                'full_name': 'Новый Студент',
                'study_group': 'ГТИ-23',
                'role': 'admin',
            },
        )
        self.assertEqual(st, 201)
        self.assertEqual(reg['user']['role'], 'student')
        self.assertNotIn('password_hash', reg['user'])
        self.assertIn('HttpOnly', hdrs.get('Set-Cookie', ''))

        # Duplicate registration -> 409
        st, _, _ = c.api('POST', '/api/auth/register', {
            'email': 'newbie@example.local',
            'password': reg_pw,
            'full_name': 'Дубль',
        })
        self.assertEqual(st, 409)

        # Profile update cannot elevate role
        st, _, prof = c.api('PATCH', '/api/auth/profile', {
            'full_name': 'Обновлённый Студент',
            'study_group': 'ОГР-23-1',
            'role': 'admin',
        })
        self.assertEqual(st, 200)
        self.assertEqual(prof['user']['role'], 'student')

        # Own password change workflow
        st, _, _ = c.api('POST', '/api/auth/password', {'current_password': 'wrong', 'new_password': 'NewPass123!'})
        self.assertEqual(st, 401)

        new_reg_pw = secrets.token_urlsafe(12)
        st, _, _ = c.api('POST', '/api/auth/password', {'current_password': reg_pw, 'new_password': new_reg_pw})
        self.assertEqual(st, 200)

        # Logout & verify old password fails while new password works
        st, _, _ = c.api('POST', '/api/auth/logout', {})
        self.assertEqual(st, 200)
        st, _, me2 = c.api('GET', '/api/auth/me')
        self.assertFalse(me2['authenticated'])
        st, _, _ = c.api('POST', '/api/auth/login', {'email': 'newbie@example.local', 'password': reg_pw})
        self.assertEqual(st, 401)
        st, _, _ = c.api('POST', '/api/auth/login', {'email': 'newbie@example.local', 'password': new_reg_pw})
        self.assertEqual(st, 200)

    def test_admin_rbac_password_reset_delete_and_last_admin_guard(self):
        stud = CabinetClient(self.base_url)
        st, _, _ = self._login(stud, 'student')
        self.assertEqual(st, 200)
        st, _, _ = stud.api('GET', '/api/admin/users')
        self.assertEqual(st, 403)
        st, _, _ = stud.api('DELETE', '/api/admin/users/1')
        self.assertEqual(st, 403)

        adm = CabinetClient(self.base_url)
        st, _, _ = self._login(adm, 'admin')
        self.assertEqual(st, 200)
        st, _, lst = adm.api('GET', '/api/admin/users')
        self.assertEqual(st, 200)
        self.assertGreaterEqual(len(lst['users']), 4)

        admin_row = next(u for u in lst['users'] if u['email'] == self.emails['admin'])
        student_row = next(u for u in lst['users'] if u['email'] == self.emails['student'])

        # Cannot demote, deactivate, or delete sole active admin
        st, _, _ = adm.api('PATCH', f"/api/admin/users/{admin_row['id']}", {'role': 'student'})
        self.assertEqual(st, 400)
        st, _, _ = adm.api('PATCH', f"/api/admin/users/{admin_row['id']}", {'is_active': False})
        self.assertEqual(st, 400)
        st, _, _ = adm.api('DELETE', f"/api/admin/users/{admin_row['id']}")
        self.assertEqual(st, 400)

        # Admin changes student role + resets password -> student active session immediately invalidated
        reset_pw = secrets.token_urlsafe(12)
        st, _, upd = adm.api('PATCH', f"/api/admin/users/{student_row['id']}", {
            'role': 'mosg',
            'new_password': reset_pw,
        })
        self.assertEqual(st, 200)
        self.assertEqual(upd['user']['role'], 'mosg')

        st, _, stud_me = stud.api('GET', '/api/auth/me')
        self.assertEqual(st, 200)
        self.assertFalse(stud_me['authenticated'])

        # Student can log in with reset password
        st, _, _ = stud.api('POST', '/api/auth/login', {'email': self.emails['student'], 'password': reset_pw})
        self.assertEqual(st, 200)

        # Admin deletes student account
        st, _, _ = adm.api('DELETE', f"/api/admin/users/{student_row['id']}")
        self.assertEqual(st, 200)
        st, _, _ = stud.api('POST', '/api/auth/login', {'email': self.emails['student'], 'password': reset_pw})
        self.assertEqual(st, 401)

    def test_schedule_sync_waf_preservation_and_dean_import(self):
        stud = CabinetClient(self.base_url)
        self._login(stud, 'student')

        # Initial demo cache present
        st, _, s0 = stud.api('GET', '/api/schedule?group=' + urllib.parse.quote('ОГР-23-1'))
        self.assertEqual(st, 200)
        self.assertGreaterEqual(len(s0['lessons']), 4)

        # Live sync success overwrites cache cleanly
        self.fetcher_behavior = 'live_ok'
        st, _, s1 = stud.api('POST', '/api/schedule/sync', {'group': 'ОГР-23-1'})
        self.assertEqual(st, 200)
        self.assertEqual(len(s1['lessons']), 2)
        self.assertEqual(s1['lessons'][0]['source'], 'zabgu_live')

        # WAF 503 fallback MUST preserve previously synced lessons
        self.fetcher_behavior = 'waf_503'
        st, _, s2 = stud.api('POST', '/api/schedule/sync', {'group': 'ОГР-23-1'})
        self.assertEqual(st, 200)
        self.assertFalse(s2['sync']['ok'])
        self.assertEqual(len(s2['lessons']), 2)

        # Student & MOSG blocked from manual CSV import
        st, _, _ = stud.api('POST', '/api/schedule/import', {
            'group': 'ОГР-23-1',
            'csv_text': 'Понедельник;08:30-10:05;Дисциплина;Лекция;09-101;Преп',
        })
        self.assertEqual(st, 403)

        mosg = CabinetClient(self.base_url)
        self._login(mosg, 'mosg')
        st, _, _ = mosg.api('POST', '/api/schedule/import', {
            'group': 'ОГР-23-1',
            'csv_text': 'Понедельник;08:30-10:05;Дисциплина;Лекция;09-101;Преп',
        })
        self.assertEqual(st, 403)

        # Dean can import CSV/TSV
        dean = CabinetClient(self.base_url)
        self._login(dean, 'dean')
        st, _, imp = dean.api('POST', '/api/schedule/import', {
            'group': 'ОГР-23-1',
            'csv_text': 'День;Время;Дисциплина;Тип;Аудитория;Преподаватель\nВторник;10:15-11:50;Обогащение руд;Лекция;09-404;Кафедра ОПИ',
        })
        self.assertEqual(st, 200)
        self.assertEqual(imp['imported_count'], 1)
        self.assertEqual(imp['lessons'][0]['source'], 'dean_import')

    def test_portfolio_and_certificates_isolation_and_workflows(self):
        stud_a = CabinetClient(self.base_url)
        self._login(stud_a, 'student')

        stud_b = CabinetClient(self.base_url)
        st, _, _ = stud_b.api('POST', '/api/auth/register', {
            'email': 'student_b@example.local',
            'password': secrets.token_urlsafe(12),
            'full_name': 'Второй Студент',
            'study_group': 'ГТИ-23',
        })
        self.assertEqual(st, 201)

        mosg = CabinetClient(self.base_url)
        self._login(mosg, 'mosg')

        dean = CabinetClient(self.base_url)
        self._login(dean, 'dean')

        # Portfolio isolation & verification RBAC
        st, _, ach = stud_a.api('POST', '/api/achievements', {
            'title': 'Победа на олимпиаде по геомеханике',
            'category': 'science',
            'points': 15,
        })
        self.assertEqual(st, 201)
        ach_id = ach['achievement']['id']
        self.assertFalse(ach['achievement']['verified'])

        # Student B does NOT see Student A's achievement
        st, _, b_achs = stud_b.api('GET', '/api/achievements')
        self.assertEqual(st, 200)
        self.assertEqual(len(b_achs['achievements']), 0)

        # Student A cannot self-verify
        st, _, _ = stud_a.api('PATCH', f'/api/achievements/{ach_id}/verify', {'verified': True})
        self.assertEqual(st, 403)

        # MOSG can verify
        st, _, ver = mosg.api('PATCH', f'/api/achievements/{ach_id}/verify', {'verified': True})
        self.assertEqual(st, 200)
        self.assertTrue(ver['achievement']['verified'])

        # Student cannot delete verified achievement
        st, _, _ = stud_a.api('DELETE', f'/api/achievements/{ach_id}')
        self.assertEqual(st, 403)

        # Certificate isolation & state transitions
        st, _, cert = stud_a.api('POST', '/api/certificates', {
            'cert_type': 'Справка об обучении (стандартная)',
            'copies': 2,
            'delivery_method': 'Кабинет 09-413',
            'purpose': 'По месту требования',
        })
        self.assertEqual(st, 201)
        cert_id = cert['certificate']['id']
        self.assertEqual(cert['certificate']['status'], 'submitted')

        # Student B cannot view or cancel Student A's certificate
        st, _, b_certs = stud_b.api('GET', '/api/certificates')
        self.assertEqual(len(b_certs['certificates']), 0)
        st, _, _ = stud_b.api('PATCH', f'/api/certificates/{cert_id}', {'status': 'cancelled'})
        self.assertEqual(st, 403)

        # Student A cannot set status to 'ready'
        st, _, _ = stud_a.api('PATCH', f'/api/certificates/{cert_id}', {'status': 'ready'})
        self.assertEqual(st, 403)

        # Dean processes certificate to 'ready' with comment
        st, _, ready_res = dean.api('PATCH', f'/api/certificates/{cert_id}', {
            'status': 'ready',
            'dean_comment': 'Готово в каб. 09-413',
        })
        self.assertEqual(st, 200)
        self.assertEqual(ready_res['certificate']['status'], 'ready')
        self.assertEqual(ready_res['certificate']['dean_comment'], 'Готово в каб. 09-413')

        # Student cannot cancel after dean moved status out of 'submitted'
        st, _, _ = stud_a.api('PATCH', f'/api/certificates/{cert_id}', {'status': 'cancelled'})
        self.assertEqual(st, 403)

        # Student CAN cancel a fresh 'submitted' certificate
        st, _, c2 = stud_a.api('POST', '/api/certificates', {'cert_type': 'Выписка оценок', 'copies': 1})
        self.assertEqual(st, 201)
        st, _, cancelled = stud_a.api('PATCH', f"/api/certificates/{c2['certificate']['id']}", {'status': 'cancelled'})
        self.assertEqual(st, 200)
        self.assertEqual(cancelled['certificate']['status'], 'cancelled')

        # Persistence across server/DB reopen on the same sqlite file
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=5)
        self.server = create_server(host='127.0.0.1', port=0, db_path=self.db_path, root_dir=ROOT_DIR)
        port2 = self.server.server_address[1]
        self.base_url = f'http://127.0.0.1:{port2}'
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

        dean2 = CabinetClient(self.base_url)
        self._login(dean2, 'dean')
        st, _, persisted_certs = dean2.api('GET', '/api/certificates')
        self.assertEqual(st, 200)
        matched = [c for c in persisted_certs['certificates'] if c['id'] == cert_id]
        self.assertEqual(len(matched), 1)
        self.assertEqual(matched[0]['status'], 'ready')


if __name__ == '__main__':
    unittest.main(verbosity=2)
