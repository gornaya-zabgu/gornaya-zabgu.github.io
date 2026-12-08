"""End-to-end automated test suite for Горная академия ЗабГУ Личный кабинет server."""

from http.cookiejar import CookieJar
import json
import os
from pathlib import Path
import shutil
import tempfile
import threading
import unittest
import urllib.error
import urllib.parse
import urllib.request

from server.app import create_server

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

    def api(self, method, path, payload=None, include_csrf=True):
        headers = {}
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
        self.server = create_server(
            host='127.0.0.1',
            port=0,
            db_path=self.db_path,
            root_dir=ROOT_DIR,
            schedule_fetcher=self._mock_schedule_fetcher,
        )
        port = self.server.server_address[1]
        self.base_url = f'http://127.0.0.1:{port}'
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=5)
        shutil.rmtree(self.tmp_dir, ignore_errors=True)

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
                        'teacher': 'Проф. Тестов А.А.',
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
                        'teacher': 'Доц. Тестов Б.Б.',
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
            '/start-cabinet.bat',
            '/server/backup-db.ps1',
            '/CABINET_SERVER_README.md',
            '/../index.html',
            '/js/%2e%2e/server/app.py',
        ):
            st, _, _ = client.raw_request('GET', forbidden_path)
            self.assertEqual(st, 404, f'Expected 404 for {forbidden_path}, got {st}')

    def test_auth_csrf_body_limit_and_role_escalation_protection(self):
        c = CabinetClient(self.base_url)

        st, _, data = c.api('GET', '/api/health')
        self.assertEqual(st, 200)
        self.assertTrue(data['ok'])

        st, _, me = c.api('GET', '/api/auth/me')
        self.assertEqual(st, 200)
        self.assertFalse(me['authenticated'])

        # Missing CSRF header rejected on mutating endpoints
        st, _, _ = c.api('POST', '/api/auth/login', {'email': 'student@test.local', 'password': 'TestStudent2026!'}, include_csrf=False)
        self.assertEqual(st, 403)

        # Oversized body (>256 KB) rejected cleanly with 413
        big_payload = {'email': 'a@test.local', 'password': 'x' * (270 * 1024)}
        st, _, _ = c.api('POST', '/api/auth/login', big_payload)
        self.assertEqual(st, 413)

        # Wrong password -> 401
        st, _, _ = c.api('POST', '/api/auth/login', {'email': 'student@test.local', 'password': 'WrongPassword'})
        self.assertEqual(st, 401)

        # Self-registration MUST ignore client role='admin' and force 'student'
        st, hdrs, reg = c.api('POST', '/api/auth/register', {
            'email': 'newbie@test.local',
            'password': 'SafePassword123',
            'full_name': 'Новый Студент (тест)',
            'study_group': 'ГТИ-23',
            'role': 'admin',
        })
        self.assertEqual(st, 201)
        self.assertEqual(reg['user']['role'], 'student')
        self.assertNotIn('password_hash', reg['user'])
        self.assertIn('HttpOnly', hdrs.get('Set-Cookie', ''))

        # Duplicate registration -> 409
        st, _, _ = c.api('POST', '/api/auth/register', {
            'email': 'newbie@test.local',
            'password': 'SafePassword123',
            'full_name': 'Дубль',
        })
        self.assertEqual(st, 409)

        # Profile update cannot elevate role
        st, _, prof = c.api('PATCH', '/api/auth/profile', {
            'full_name': 'Обновлённый Студент (тест)',
            'study_group': 'ОГР-23-1',
            'role': 'admin',
        })
        self.assertEqual(st, 200)
        self.assertEqual(prof['user']['role'], 'student')
        self.assertEqual(prof['user']['study_group'], 'ОГР-23-1')

        # Logout clears session
        st, _, _ = c.api('POST', '/api/auth/logout', {})
        self.assertEqual(st, 200)
        st, _, me2 = c.api('GET', '/api/auth/me')
        self.assertFalse(me2['authenticated'])

    def test_admin_rbac_and_last_admin_guard(self):
        stud = CabinetClient(self.base_url)
        st, _, _ = stud.api('POST', '/api/auth/login', {'email': 'student@test.local', 'password': 'TestStudent2026!'})
        self.assertEqual(st, 200)
        st, _, _ = stud.api('GET', '/api/admin/users')
        self.assertEqual(st, 403)

        adm = CabinetClient(self.base_url)
        st, _, _ = adm.api('POST', '/api/auth/login', {'email': 'admin@test.local', 'password': 'TestAdmin2026!'})
        self.assertEqual(st, 200)
        st, _, lst = adm.api('GET', '/api/admin/users')
        self.assertEqual(st, 200)
        self.assertGreaterEqual(len(lst['users']), 4)

        admin_row = next(u for u in lst['users'] if u['email'] == 'admin@test.local')
        student_row = next(u for u in lst['users'] if u['email'] == 'student@test.local')

        # Cannot demote or deactivate sole active admin
        st, _, _ = adm.api('PATCH', f"/api/admin/users/{admin_row['id']}", {'role': 'student'})
        self.assertEqual(st, 400)
        st, _, _ = adm.api('PATCH', f"/api/admin/users/{admin_row['id']}", {'is_active': False})
        self.assertEqual(st, 400)

        # Admin promotes & disables student -> student session immediately revoked
        st, _, upd = adm.api('PATCH', f"/api/admin/users/{student_row['id']}", {'role': 'mosg', 'is_active': False})
        self.assertEqual(st, 200)
        self.assertEqual(upd['user']['role'], 'mosg')
        self.assertFalse(upd['user']['is_active'])

        st, _, stud_me = stud.api('GET', '/api/auth/me')
        self.assertEqual(st, 200)
        self.assertFalse(stud_me['authenticated'])

    def test_schedule_sync_waf_preservation_and_dean_import(self):
        stud = CabinetClient(self.base_url)
        stud.api('POST', '/api/auth/login', {'email': 'student@test.local', 'password': 'TestStudent2026!'})

        # Initial demo cache present
        st, _, s0 = stud.api('GET', '/api/schedule?group=' + urllib.parse.quote('ОГР-23-1'))
        self.assertEqual(st, 200)
        initial_count = len(s0['lessons'])
        self.assertGreaterEqual(initial_count, 4)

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
            'csv_text': 'Понедельник;08:30-10:05;Тест;Лекция;09-101;Преп',
        })
        self.assertEqual(st, 403)

        mosg = CabinetClient(self.base_url)
        mosg.api('POST', '/api/auth/login', {'email': 'mosg@test.local', 'password': 'TestMosg2026!'})
        st, _, _ = mosg.api('POST', '/api/schedule/import', {
            'group': 'ОГР-23-1',
            'csv_text': 'Понедельник;08:30-10:05;Тест;Лекция;09-101;Преп',
        })
        self.assertEqual(st, 403)

        # Dean can import CSV/TSV
        dean = CabinetClient(self.base_url)
        dean.api('POST', '/api/auth/login', {'email': 'dean@test.local', 'password': 'TestDean2026!'})
        st, _, imp = dean.api('POST', '/api/schedule/import', {
            'group': 'ОГР-23-1',
            'csv_text': 'День;Время;Дисциплина;Тип;Аудитория;Преподаватель\nВторник;10:15-11:50;Обогащение руд;Лекция;09-404;Доц. Иванова (тест)',
        })
        self.assertEqual(st, 200)
        self.assertEqual(imp['imported_count'], 1)
        self.assertEqual(imp['lessons'][0]['source'], 'dean_import')

    def test_portfolio_and_certificates_isolation_and_workflows(self):
        stud_a = CabinetClient(self.base_url)
        stud_a.api('POST', '/api/auth/login', {'email': 'student@test.local', 'password': 'TestStudent2026!'})

        stud_b = CabinetClient(self.base_url)
        st, _, _ = stud_b.api('POST', '/api/auth/register', {
            'email': 'student_b@test.local',
            'password': 'StudentBPass123',
            'full_name': 'Второй Студент (тест)',
            'study_group': 'ГТИ-23',
        })
        self.assertEqual(st, 201)

        mosg = CabinetClient(self.base_url)
        mosg.api('POST', '/api/auth/login', {'email': 'mosg@test.local', 'password': 'TestMosg2026!'})

        dean = CabinetClient(self.base_url)
        dean.api('POST', '/api/auth/login', {'email': 'dean@test.local', 'password': 'TestDean2026!'})

        # Portfolio isolation & verification RBAC
        st, _, ach = stud_a.api('POST', '/api/achievements', {
            'title': 'Победа на олимпиаде по геомеханике (тест)',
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
            'purpose': 'Тестовая заявка',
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
        dean2.api('POST', '/api/auth/login', {'email': 'dean@test.local', 'password': 'TestDean2026!'})
        st, _, persisted_certs = dean2.api('GET', '/api/certificates')
        self.assertEqual(st, 200)
        matched = [c for c in persisted_certs['certificates'] if c['id'] == cert_id]
        self.assertEqual(len(matched), 1)
        self.assertEqual(matched[0]['status'], 'ready')


if __name__ == '__main__':
    unittest.main(verbosity=2)
