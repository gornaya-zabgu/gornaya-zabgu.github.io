"""SQLite storage, scrypt authentication, sessions, and domain queries for GA Cabinet."""

from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import os
from pathlib import Path
import secrets
import sqlite3

VALID_ROLES = ('student', 'teacher', 'mosg', 'admin')
VALID_ACH_CATEGORIES = ('study', 'science', 'sport', 'culture', 'social')
VALID_CERT_STATUSES = ('submitted', 'in_progress', 'ready', 'issued', 'rejected', 'cancelled')
DEAN_PROCESSABLE_STATUSES = ('submitted', 'in_progress', 'ready', 'issued', 'rejected')
SESSION_TTL_DAYS = 7

DEFAULT_DB_PATH = Path(__file__).resolve().parent / 'data' / 'cabinet.db'


def utc_now_iso():
    """Return current UTC timestamp in ISO-8601 format."""
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def hash_password(password):
    """Hash a plaintext password using salted hashlib.scrypt."""
    if not isinstance(password, str) or len(password) < 6:
        raise ValueError('Пароль должен содержать не менее 6 символов.')
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(
        password.encode('utf-8'),
        salt=salt,
        n=2 ** 14,
        r=8,
        p=1,
        dklen=32,
    )
    return f'scrypt${salt.hex()}${digest.hex()}'


def verify_password(password, encoded_hash):
    """Verify plaintext password against stored scrypt hash in constant time."""
    if not password or not encoded_hash or not encoded_hash.startswith('scrypt$'):
        return False
    parts = encoded_hash.split('$')
    if len(parts) != 3:
        return False
    try:
        salt = bytes.fromhex(parts[1])
        expected = bytes.fromhex(parts[2])
    except ValueError:
        return False
    actual = hashlib.scrypt(
        password.encode('utf-8'),
        salt=salt,
        n=2 ** 14,
        r=8,
        p=1,
        dklen=len(expected),
    )
    return hmac.compare_digest(actual, expected)


def hash_session_token(token):
    """Hash raw session token before storing or looking up in SQLite."""
    return hashlib.sha256(token.encode('utf-8')).hexdigest()


class CabinetDB:
    """Thread-safe SQLite database wrapper using per-operation WAL connections."""

    def __init__(self, db_path=None):
        self.db_path = Path(db_path or os.environ.get('GA_DB_PATH') or DEFAULT_DB_PATH)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_schema()
        self._seed_if_empty()

    @contextmanager
    def connect(self):
        conn = sqlite3.connect(str(self.db_path), timeout=10.0)
        conn.row_factory = sqlite3.Row
        conn.execute('PRAGMA journal_mode=WAL;')
        conn.execute('PRAGMA foreign_keys=ON;')
        conn.execute('PRAGMA busy_timeout=5000;')
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def _init_schema(self):
        with self.connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS users (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
                    password_hash TEXT NOT NULL,
                    role TEXT NOT NULL CHECK (role IN ('student', 'teacher', 'mosg', 'admin')),
                    full_name TEXT NOT NULL,
                    study_group TEXT NOT NULL DEFAULT '',
                    department TEXT NOT NULL DEFAULT '',
                    position_title TEXT NOT NULL DEFAULT '',
                    phone TEXT NOT NULL DEFAULT '',
                    is_active INTEGER NOT NULL DEFAULT 1,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS sessions (
                    token_hash TEXT PRIMARY KEY,
                    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    created_at TEXT NOT NULL,
                    expires_at TEXT NOT NULL,
                    last_seen_at TEXT NOT NULL,
                    user_agent TEXT NOT NULL DEFAULT ''
                );

                CREATE TABLE IF NOT EXISTS achievements (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    title TEXT NOT NULL,
                    category TEXT NOT NULL CHECK (category IN ('study', 'science', 'sport', 'culture', 'social')),
                    event_date TEXT NOT NULL DEFAULT '',
                    level TEXT NOT NULL DEFAULT '',
                    points INTEGER NOT NULL DEFAULT 0,
                    description TEXT NOT NULL DEFAULT '',
                    document_ref TEXT NOT NULL DEFAULT '',
                    verified INTEGER NOT NULL DEFAULT 0,
                    verified_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
                    verified_at TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS certificate_requests (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    cert_type TEXT NOT NULL,
                    copies INTEGER NOT NULL DEFAULT 1,
                    delivery_method TEXT NOT NULL DEFAULT 'Кабинет 09-413',
                    purpose TEXT NOT NULL DEFAULT '',
                    status TEXT NOT NULL CHECK (status IN ('submitted', 'in_progress', 'ready', 'issued', 'rejected', 'cancelled')),
                    dean_comment TEXT NOT NULL DEFAULT '',
                    processed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS schedule_cache (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    group_name TEXT NOT NULL,
                    day_index INTEGER NOT NULL CHECK (day_index BETWEEN 0 AND 5),
                    day_name TEXT NOT NULL,
                    slot_time TEXT NOT NULL,
                    subject TEXT NOT NULL,
                    lesson_type TEXT NOT NULL DEFAULT 'Лекция',
                    room TEXT NOT NULL DEFAULT '',
                    teacher TEXT NOT NULL DEFAULT '',
                    subgroup TEXT NOT NULL DEFAULT 'Вся группа',
                    week_type TEXT NOT NULL DEFAULT 'Каждая неделя',
                    source TEXT NOT NULL DEFAULT 'seed',
                    fetched_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS schedule_sync_meta (
                    group_name TEXT PRIMARY KEY,
                    source TEXT NOT NULL,
                    source_url TEXT NOT NULL,
                    status TEXT NOT NULL,
                    message TEXT NOT NULL DEFAULT '',
                    last_synced_at TEXT NOT NULL
                );
                """
            )

    def _seed_if_empty(self):
        with self.connect() as conn:
            count = conn.execute('SELECT COUNT(*) AS cnt FROM users').fetchone()['cnt']
            if count > 0:
                return
            now = utc_now_iso()
            seed_users = [
                (
                    'student@test.local',
                    hash_password('TestStudent2026!'),
                    'student',
                    'Алексей Горный (тест)',
                    'ОГР-23-1',
                    'Кафедра открытых горных работ',
                    'Студент 3 курса',
                    '+7 (900) 000-01-01',
                ),
                (
                    'dean@test.local',
                    hash_password('TestDean2026!'),
                    'teacher',
                    'Елена Смирнова (тест)',
                    '',
                    'Деканат Горной академии (каб. 09-413)',
                    'Сотрудник деканата / преподаватель',
                    '+7 (900) 000-02-02',
                ),
                (
                    'mosg@test.local',
                    hash_password('TestMosg2026!'),
                    'mosg',
                    'Дмитрий Рудников (тест)',
                    'ГТИ-23',
                    'Молодёжное объединение студентов-горняков',
                    'Активист / куратор ПГАС',
                    '+7 (900) 000-03-03',
                ),
                (
                    'admin@test.local',
                    hash_password('TestAdmin2026!'),
                    'admin',
                    'Иван Администратор (тест)',
                    '',
                    'Горная академия ЗабГУ',
                    'Администратор портала',
                    '+7 (900) 000-04-04',
                ),
            ]
            for row in seed_users:
                conn.execute(
                    """
                    INSERT INTO users (
                        email, password_hash, role, full_name, study_group,
                        department, position_title, phone, is_active, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
                    """,
                    (*row, now, now),
                )

            student_id = conn.execute(
                "SELECT id FROM users WHERE email = 'student@test.local'"
            ).fetchone()['id']
            dean_id = conn.execute(
                "SELECT id FROM users WHERE email = 'dean@test.local'"
            ).fetchone()['id']
            mosg_id = conn.execute(
                "SELECT id FROM users WHERE email = 'mosg@test.local'"
            ).fetchone()['id']

            conn.executemany(
                """
                INSERT INTO achievements (
                    user_id, title, category, event_date, level, points,
                    description, document_ref, verified, verified_by, verified_at, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                [
                    (
                        student_id,
                        'Отличная успеваемость по результатам весенней сессии',
                        'study',
                        '2026-06-25',
                        'Университетский',
                        15,
                        'Средний балл 4.9 без академических задолженностей.',
                        'Ведомость зачётки (тестовые данные)',
                        1,
                        dean_id,
                        now,
                        now,
                    ),
                    (
                        student_id,
                        'Призёр конференции «Кулагинские чтения» — секция геотехнологии',
                        'science',
                        '2026-11-18',
                        'Всероссийский',
                        20,
                        'Доклад по оптимизации отвалообразования на угольных разрезах Забайкалья.',
                        'Диплом II степени (тестовый номер №042)',
                        1,
                        mosg_id,
                        now,
                        now,
                    ),
                    (
                        student_id,
                        'Волонтёр профориентационной площадки «Ночь в университете»',
                        'social',
                        '2026-10-14',
                        'Академический',
                        8,
                        'Сопровождение школьников на стенде минералогии (корпус 09).',
                        'Благодарность МОСГ (на проверке)',
                        0,
                        None,
                        '',
                        now,
                    ),
                ],
            )

            conn.executemany(
                """
                INSERT INTO certificate_requests (
                    user_id, cert_type, copies, delivery_method, purpose,
                    status, dean_comment, processed_by, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                [
                    (
                        student_id,
                        'Справка об обучении (стандартная)',
                        1,
                        'Кабинет 09-413',
                        'По месту требования (социальная защита)',
                        'ready',
                        'Справка подписана, заберите в каб. 09-413 в приёмные часы (09:00–17:00).',
                        dean_id,
                        now,
                        now,
                    ),
                    (
                        student_id,
                        'Выписка из зачётной ведомости',
                        1,
                        'Скан PDF + оригинал в 09-413',
                        'Подача документов на повышенную стипендию (ПГАС)',
                        'in_progress',
                        'Проверяем оценки за прошедший семестр.',
                        dean_id,
                        now,
                        now,
                    ),
                ],
            )

            sample_schedule = [
                ('ОГР-23-1', 0, 'Понедельник', '08:30–10:05', 'Технология открытой разработки месторождений', 'Лекция', '09-401', 'Доц. Петров А.В. (тест)', 'Вся группа', 'Каждая неделя'),
                ('ОГР-23-1', 0, 'Понедельник', '10:15–11:50', 'Процессы открытых горных работ', 'Практика', '09-302', 'Доц. Петров А.В. (тест)', 'Вся группа', 'Каждая неделя'),
                ('ОГР-23-1', 1, 'Вторник', '08:30–10:05', 'Геомеханика и устойчивость бортов карьеров', 'Лекция', '09-415', 'Проф. Николаев С.И. (тест)', 'Вся группа', 'Каждая неделя'),
                ('ОГР-23-1', 2, 'Среда', '12:15–13:50', 'Буровзрывные работы на карьерах', 'Лабораторная', '09-208', 'Ст. преп. Волков К.Д. (тест)', 'Подгруппа 1', 'Чётная неделя'),
                ('ОГР-23-1', 3, 'Четверг', '10:15–11:50', 'Проектирование горных предприятий', 'Практика', '09-305', 'Доц. Смирнова Е.Н. (тест)', 'Вся группа', 'Каждая неделя'),
                ('ОГР-23-1', 4, 'Пятница', '08:30–10:05', 'Экономика и безопасность горного производства', 'Лекция', '09-401', 'Доц. Морозова О.Л. (тест)', 'Вся группа', 'Каждая неделя'),
                ('ГТИ-23', 0, 'Понедельник', '10:15–11:50', 'Прикладная информатика в горном деле', 'Лабораторная', '09-310', 'Доц. Орлов И.М. (тест)', 'Вся группа', 'Каждая неделя'),
                ('ГТИ-23', 2, 'Среда', '08:30–10:05', 'Геоинформационные системы маркшейдерии', 'Лекция', '09-404', 'Доц. Орлов И.М. (тест)', 'Вся группа', 'Каждая неделя'),
                ('ГТИ-23', 4, 'Пятница', '12:15–13:50', 'Численное моделирование массивов пород', 'Практика', '09-310', 'Ст. преп. Громов П.С. (тест)', 'Вся группа', 'Каждая неделя'),
            ]
            conn.executemany(
                """
                INSERT INTO schedule_cache (
                    group_name, day_index, day_name, slot_time, subject,
                    lesson_type, room, teacher, subgroup, week_type, source, fetched_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'seed', ?)
                """,
                [(*item, now) for item in sample_schedule],
            )
            conn.executemany(
                """
                INSERT INTO schedule_sync_meta (group_name, source, source_url, status, message, last_synced_at)
                VALUES (?, 'seed', 'https://zabgu.ru/schedule', 'cached_demo', ?, ?)
                """,
                [
                    ('ОГР-23-1', 'Загружен демонстрационный кэш группы ОГР-23-1. Нажмите «Синхронизировать с ЗабГУ» для обновления.', now),
                    ('ГТИ-23', 'Загружен демонстрационный кэш группы ГТИ-23. Нажмите «Синхронизировать с ЗабГУ» для обновления.', now),
                ],
            )

    @staticmethod
    def sanitize_user(row):
        if row is None:
            return None
        d = dict(row)
        d.pop('password_hash', None)
        d['is_active'] = bool(d.get('is_active', 1))
        return d

    def get_sqlite_version(self):
        with self.connect() as conn:
            row = conn.execute('SELECT sqlite_version() AS ver').fetchone()
            return row['ver'] if row else 'unknown'

    def authenticate_user(self, email, password):
        normalized = (email or '').strip().lower()
        if not normalized or not password:
            return None, 'Введите email и пароль.'
        with self.connect() as conn:
            row = conn.execute(
                'SELECT * FROM users WHERE lower(email) = ?',
                (normalized,),
            ).fetchone()
            if not row or not verify_password(password, row['password_hash']):
                return None, 'Неверный email или пароль.'
            if not row['is_active']:
                return None, 'Учётная запись отключена администратором.'
            return self.sanitize_user(row), None

    def register_student(self, email, password, full_name, study_group='', department='', phone=''):
        normalized = (email or '').strip().lower()
        name = (full_name or '').strip()
        if '@' not in normalized or '.' not in normalized.split('@')[-1]:
            raise ValueError('Укажите корректный email адрес.')
        if len(name) < 3:
            raise ValueError('Укажите ФИО полностью (минимум 3 символа).')
        pw_hash = hash_password(password)
        now = utc_now_iso()
        with self.connect() as conn:
            existing = conn.execute(
                'SELECT id FROM users WHERE lower(email) = ?',
                (normalized,),
            ).fetchone()
            if existing:
                raise LookupError('Пользователь с таким email уже зарегистрирован.')
            cur = conn.execute(
                """
                INSERT INTO users (
                    email, password_hash, role, full_name, study_group,
                    department, position_title, phone, is_active, created_at, updated_at
                ) VALUES (?, ?, 'student', ?, ?, ?, 'Студент', ?, 1, ?, ?)
                """,
                (
                    normalized,
                    pw_hash,
                    name[:120],
                    (study_group or '').strip()[:40],
                    (department or '').strip()[:120],
                    (phone or '').strip()[:40],
                    now,
                    now,
                ),
            )
            row = conn.execute('SELECT * FROM users WHERE id = ?', (cur.lastrowid,)).fetchone()
            return self.sanitize_user(row)

    def create_session(self, user_id, user_agent=''):
        raw_token = secrets.token_urlsafe(32)
        token_digest = hash_session_token(raw_token)
        now_dt = datetime.now(timezone.utc).replace(microsecond=0)
        expires_dt = now_dt + timedelta(days=SESSION_TTL_DAYS)
        with self.connect() as conn:
            conn.execute(
                'DELETE FROM sessions WHERE expires_at <= ?',
                (now_dt.isoformat(),),
            )
            conn.execute(
                """
                INSERT INTO sessions (token_hash, user_id, created_at, expires_at, last_seen_at, user_agent)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (
                    token_digest,
                    user_id,
                    now_dt.isoformat(),
                    expires_dt.isoformat(),
                    now_dt.isoformat(),
                    (user_agent or '')[:200],
                ),
            )
        return raw_token

    def get_user_by_session(self, raw_token):
        if not raw_token:
            return None
        token_digest = hash_session_token(raw_token)
        now_iso = utc_now_iso()
        with self.connect() as conn:
            row = conn.execute(
                """
                SELECT u.*, s.expires_at
                FROM sessions s
                JOIN users u ON u.id = s.user_id
                WHERE s.token_hash = ?
                """,
                (token_digest,),
            ).fetchone()
            if not row:
                return None
            if row['expires_at'] <= now_iso or not row['is_active']:
                conn.execute('DELETE FROM sessions WHERE token_hash = ?', (token_digest,))
                return None
            conn.execute(
                'UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?',
                (now_iso, token_digest),
            )
            user_dict = dict(row)
            user_dict.pop('expires_at', None)
            return self.sanitize_user(user_dict)

    def delete_session(self, raw_token):
        if not raw_token:
            return
        with self.connect() as conn:
            conn.execute('DELETE FROM sessions WHERE token_hash = ?', (hash_session_token(raw_token),))

    def update_own_profile(self, user_id, full_name=None, study_group=None, department=None, phone=None):
        with self.connect() as conn:
            current = conn.execute('SELECT * FROM users WHERE id = ?', (user_id,)).fetchone()
            if not current:
                return None
            new_name = (full_name if full_name is not None else current['full_name']).strip()[:120]
            if len(new_name) < 3:
                raise ValueError('ФИО должно содержать минимум 3 символа.')
            new_group = (study_group if study_group is not None else current['study_group']).strip()[:40]
            new_dept = (department if department is not None else current['department']).strip()[:120]
            new_phone = (phone if phone is not None else current['phone']).strip()[:40]
            now = utc_now_iso()
            conn.execute(
                """
                UPDATE users
                SET full_name = ?, study_group = ?, department = ?, phone = ?, updated_at = ?
                WHERE id = ?
                """,
                (new_name, new_group, new_dept, new_phone, now, user_id),
            )
            updated = conn.execute('SELECT * FROM users WHERE id = ?', (user_id,)).fetchone()
            return self.sanitize_user(updated)

    # --- Admin user & role management ---

    def list_users(self, role_filter=''):
        with self.connect() as conn:
            if role_filter and role_filter in VALID_ROLES:
                rows = conn.execute(
                    'SELECT * FROM users WHERE role = ? ORDER BY id ASC',
                    (role_filter,),
                ).fetchall()
            else:
                rows = conn.execute('SELECT * FROM users ORDER BY id ASC').fetchall()
            return [self.sanitize_user(r) for r in rows]

    def admin_create_user(self, data):
        email = (data.get('email') or '').strip().lower()
        password = data.get('password') or ''
        role = (data.get('role') or 'student').strip()
        full_name = (data.get('full_name') or '').strip()[:120]
        if '@' not in email:
            raise ValueError('Некорректный email.')
        if role not in VALID_ROLES:
            raise ValueError('Недопустимая роль пользователя.')
        if len(full_name) < 3:
            raise ValueError('Укажите ФИО (минимум 3 символа).')
        pw_hash = hash_password(password)
        now = utc_now_iso()
        with self.connect() as conn:
            if conn.execute('SELECT id FROM users WHERE lower(email) = ?', (email,)).fetchone():
                raise LookupError('Пользователь с таким email уже существует.')
            cur = conn.execute(
                """
                INSERT INTO users (
                    email, password_hash, role, full_name, study_group,
                    department, position_title, phone, is_active, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
                """,
                (
                    email,
                    pw_hash,
                    role,
                    full_name,
                    (data.get('study_group') or '').strip()[:40],
                    (data.get('department') or '').strip()[:120],
                    (data.get('position_title') or '').strip()[:120],
                    (data.get('phone') or '').strip()[:40],
                    now,
                    now,
                ),
            )
            row = conn.execute('SELECT * FROM users WHERE id = ?', (cur.lastrowid,)).fetchone()
            return self.sanitize_user(row)

    def admin_update_user(self, target_user_id, data):
        with self.connect() as conn:
            current = conn.execute('SELECT * FROM users WHERE id = ?', (target_user_id,)).fetchone()
            if not current:
                raise LookupError('Пользователь не найден.')

            new_role = data.get('role', current['role'])
            if new_role not in VALID_ROLES:
                raise ValueError('Недопустимая роль.')

            if 'is_active' in data:
                new_active = 1 if bool(data['is_active']) else 0
            else:
                new_active = current['is_active']

            if current['role'] == 'admin' and current['is_active'] == 1:
                if new_role != 'admin' or new_active == 0:
                    active_admins = conn.execute(
                        "SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin' AND is_active = 1"
                    ).fetchone()['cnt']
                    if active_admins <= 1:
                        raise ValueError('Нельзя понизить или отключить единственного активного администратора.')

            new_name = (data.get('full_name') if 'full_name' in data else current['full_name']).strip()[:120]
            if len(new_name) < 3:
                raise ValueError('ФИО должно содержать минимум 3 символа.')

            now = utc_now_iso()
            conn.execute(
                """
                UPDATE users
                SET role = ?, is_active = ?, full_name = ?, study_group = ?,
                    department = ?, position_title = ?, phone = ?, updated_at = ?
                WHERE id = ?
                """,
                (
                    new_role,
                    new_active,
                    new_name,
                    (data.get('study_group') if 'study_group' in data else current['study_group']).strip()[:40],
                    (data.get('department') if 'department' in data else current['department']).strip()[:120],
                    (data.get('position_title') if 'position_title' in data else current['position_title']).strip()[:120],
                    (data.get('phone') if 'phone' in data else current['phone']).strip()[:40],
                    now,
                    target_user_id,
                ),
            )
            if new_active == 0:
                conn.execute('DELETE FROM sessions WHERE user_id = ?', (target_user_id,))
            updated = conn.execute('SELECT * FROM users WHERE id = ?', (target_user_id,)).fetchone()
            return self.sanitize_user(updated)

    # --- Module 1: Schedule cache & sync metadata ---

    def get_schedule(self, group_name):
        group = (group_name or 'ОГР-23-1').strip().upper()
        with self.connect() as conn:
            lessons = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT id, group_name, day_index, day_name, slot_time, subject,
                           lesson_type, room, teacher, subgroup, week_type, source, fetched_at
                    FROM schedule_cache
                    WHERE upper(group_name) = ?
                    ORDER BY day_index ASC, slot_time ASC, id ASC
                    """,
                    (group,),
                ).fetchall()
            ]
            meta_row = conn.execute(
                'SELECT * FROM schedule_sync_meta WHERE upper(group_name) = ?',
                (group,),
            ).fetchone()
            groups_rows = conn.execute(
                """
                SELECT DISTINCT group_name FROM (
                    SELECT group_name FROM schedule_cache
                    UNION
                    SELECT group_name FROM schedule_sync_meta
                ) ORDER BY group_name ASC
                """
            ).fetchall()
            return {
                'group': group,
                'lessons': lessons,
                'sync_meta': dict(meta_row) if meta_row else None,
                'available_groups': [r['group_name'] for r in groups_rows],
            }

    def save_schedule_lessons(self, group_name, lessons, source, source_url, status, message):
        group = (group_name or '').strip().upper()
        if not group:
            raise ValueError('Укажите учебную группу.')
        now = utc_now_iso()
        with self.connect() as conn:
            conn.execute('DELETE FROM schedule_cache WHERE upper(group_name) = ?', (group,))
            for lesson in lessons:
                conn.execute(
                    """
                    INSERT INTO schedule_cache (
                        group_name, day_index, day_name, slot_time, subject,
                        lesson_type, room, teacher, subgroup, week_type, source, fetched_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        group,
                        int(lesson.get('day_index', 0)),
                        lesson.get('day_name', 'Понедельник'),
                        lesson.get('slot_time', ''),
                        lesson.get('subject', ''),
                        lesson.get('lesson_type', 'Занятие'),
                        lesson.get('room', ''),
                        lesson.get('teacher', ''),
                        lesson.get('subgroup', 'Вся группа'),
                        lesson.get('week_type', 'Каждая неделя'),
                        source,
                        now,
                    ),
                )
            conn.execute(
                """
                INSERT INTO schedule_sync_meta (group_name, source, source_url, status, message, last_synced_at)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(group_name) DO UPDATE SET
                    source = excluded.source,
                    source_url = excluded.source_url,
                    status = excluded.status,
                    message = excluded.message,
                    last_synced_at = excluded.last_synced_at
                """,
                (group, source, source_url, status, message, now),
            )
        return self.get_schedule(group)

    def record_schedule_sync_status(self, group_name, source_url, status, message):
        """Record sync attempt outcome while preserving previously cached lessons."""
        group = (group_name or '').strip().upper()
        now = utc_now_iso()
        with self.connect() as conn:
            existing = conn.execute(
                'SELECT source FROM schedule_sync_meta WHERE upper(group_name) = ?',
                (group,),
            ).fetchone()
            preserved_source = existing['source'] if existing else 'cache_preserved'
            conn.execute(
                """
                INSERT INTO schedule_sync_meta (group_name, source, source_url, status, message, last_synced_at)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(group_name) DO UPDATE SET
                    source_url = excluded.source_url,
                    status = excluded.status,
                    message = excluded.message,
                    last_synced_at = excluded.last_synced_at
                """,
                (group, preserved_source, source_url, status, message, now),
            )
        return self.get_schedule(group)

    # --- Module 2: Portfolio & PGAS achievements ---

    def list_achievements(self, viewer, filter_user_id=None, filter_verified=None):
        query = """
            SELECT a.*,
                   u.full_name AS author_name,
                   u.study_group AS author_group,
                   v.full_name AS verifier_name
            FROM achievements a
            JOIN users u ON u.id = a.user_id
            LEFT JOIN users v ON v.id = a.verified_by
            WHERE 1 = 1
        """
        params = []
        if viewer['role'] == 'student':
            query += ' AND a.user_id = ?'
            params.append(viewer['id'])
        elif filter_user_id is not None:
            query += ' AND a.user_id = ?'
            params.append(filter_user_id)

        if filter_verified in ('0', '1', 0, 1, True, False):
            val = 1 if str(filter_verified) in ('1', 'True', 'true') else 0
            query += ' AND a.verified = ?'
            params.append(val)

        query += ' ORDER BY a.created_at DESC, a.id DESC'
        with self.connect() as conn:
            rows = conn.execute(query, params).fetchall()
            result = []
            for r in rows:
                item = dict(r)
                item['verified'] = bool(item['verified'])
                result.append(item)
            return result

    def create_achievement(self, user_id, data):
        title = (data.get('title') or '').strip()[:180]
        category = (data.get('category') or 'study').strip()
        if len(title) < 3:
            raise ValueError('Укажите название достижения (минимум 3 символа).')
        if category not in VALID_ACH_CATEGORIES:
            raise ValueError('Недопустимая категория портфолио.')
        try:
            points = max(0, min(100, int(data.get('points', 5))))
        except (TypeError, ValueError):
            raise ValueError('Баллы ПГАС должны быть целым числом от 0 до 100.')
        now = utc_now_iso()
        with self.connect() as conn:
            cur = conn.execute(
                """
                INSERT INTO achievements (
                    user_id, title, category, event_date, level, points,
                    description, document_ref, verified, verified_by, verified_at, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, '', ?)
                """,
                (
                    user_id,
                    title,
                    category,
                    (data.get('event_date') or '').strip()[:30],
                    (data.get('level') or '').strip()[:60],
                    points,
                    (data.get('description') or '').strip()[:500],
                    (data.get('document_ref') or '').strip()[:160],
                    now,
                ),
            )
            row = conn.execute(
                """
                SELECT a.*, u.full_name AS author_name, u.study_group AS author_group, '' AS verifier_name
                FROM achievements a JOIN users u ON u.id = a.user_id
                WHERE a.id = ?
                """,
                (cur.lastrowid,),
            ).fetchone()
            item = dict(row)
            item['verified'] = bool(item['verified'])
            return item

    def verify_achievement(self, ach_id, verifier_id, verified):
        now = utc_now_iso() if verified else ''
        v_by = verifier_id if verified else None
        v_flag = 1 if verified else 0
        with self.connect() as conn:
            existing = conn.execute('SELECT id FROM achievements WHERE id = ?', (ach_id,)).fetchone()
            if not existing:
                raise LookupError('Достижение не найдено.')
            conn.execute(
                'UPDATE achievements SET verified = ?, verified_by = ?, verified_at = ? WHERE id = ?',
                (v_flag, v_by, now, ach_id),
            )
            row = conn.execute(
                """
                SELECT a.*, u.full_name AS author_name, u.study_group AS author_group, v.full_name AS verifier_name
                FROM achievements a
                JOIN users u ON u.id = a.user_id
                LEFT JOIN users v ON v.id = a.verified_by
                WHERE a.id = ?
                """,
                (ach_id,),
            ).fetchone()
            item = dict(row)
            item['verified'] = bool(item['verified'])
            return item

    def delete_achievement(self, ach_id, requester):
        with self.connect() as conn:
            row = conn.execute('SELECT * FROM achievements WHERE id = ?', (ach_id,)).fetchone()
            if not row:
                raise LookupError('Достижение не найдено.')
            if requester['role'] != 'admin':
                if row['user_id'] != requester['id']:
                    raise PermissionError('Можно удалять только собственные записи портфолио.')
                if row['verified']:
                    raise PermissionError('Подтверждённое достижение может удалить только администратор.')
            conn.execute('DELETE FROM achievements WHERE id = ?', (ach_id,))
            return True

    # --- Module 3: Dean's office certificate requests ---

    def list_certificates(self, viewer):
        query = """
            SELECT c.*,
                   u.full_name AS student_name,
                   u.study_group AS student_group,
                   u.email AS student_email,
                   p.full_name AS processor_name
            FROM certificate_requests c
            JOIN users u ON u.id = c.user_id
            LEFT JOIN users p ON p.id = c.processed_by
            WHERE 1 = 1
        """
        params = []
        if viewer['role'] not in ('teacher', 'admin'):
            query += ' AND c.user_id = ?'
            params.append(viewer['id'])
        query += ' ORDER BY c.created_at DESC, c.id DESC'
        with self.connect() as conn:
            return [dict(r) for r in conn.execute(query, params).fetchall()]

    def create_certificate_request(self, user_id, data):
        cert_type = (data.get('cert_type') or '').strip()[:140]
        if len(cert_type) < 3:
            raise ValueError('Выберите или укажите тип справки.')
        try:
            copies = int(data.get('copies', 1))
        except (TypeError, ValueError):
            raise ValueError('Количество экземпляров должно быть числом.')
        if copies < 1 or copies > 10:
            raise ValueError('Количество экземпляров: от 1 до 10.')
        delivery = (data.get('delivery_method') or 'Кабинет 09-413').strip()[:100]
        purpose = (data.get('purpose') or '').strip()[:300]
        now = utc_now_iso()
        with self.connect() as conn:
            cur = conn.execute(
                """
                INSERT INTO certificate_requests (
                    user_id, cert_type, copies, delivery_method, purpose,
                    status, dean_comment, processed_by, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, 'submitted', '', NULL, ?, ?)
                """,
                (user_id, cert_type, copies, delivery, purpose, now, now),
            )
            row = conn.execute(
                """
                SELECT c.*, u.full_name AS student_name, u.study_group AS student_group,
                       u.email AS student_email, '' AS processor_name
                FROM certificate_requests c
                JOIN users u ON u.id = c.user_id
                WHERE c.id = ?
                """,
                (cur.lastrowid,),
            ).fetchone()
            return dict(row)

    def update_certificate_request(self, cert_id, actor, data):
        with self.connect() as conn:
            current = conn.execute(
                'SELECT * FROM certificate_requests WHERE id = ?',
                (cert_id,),
            ).fetchone()
            if not current:
                raise LookupError('Заявка на справку не найдена.')

            requested_status = (data.get('status') or current['status']).strip()
            now = utc_now_iso()

            if actor['role'] in ('teacher', 'admin'):
                if requested_status not in DEAN_PROCESSABLE_STATUSES:
                    raise ValueError('Недопустимый статус заявки для деканата.')
                comment = (
                    data['dean_comment']
                    if 'dean_comment' in data and data['dean_comment'] is not None
                    else current['dean_comment']
                ).strip()[:400]
                conn.execute(
                    """
                    UPDATE certificate_requests
                    SET status = ?, dean_comment = ?, processed_by = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (requested_status, comment, actor['id'], now, cert_id),
                )
            else:
                if current['user_id'] != actor['id']:
                    raise PermissionError('Нельзя изменять чужие заявки на справки.')
                if requested_status != 'cancelled' or current['status'] != 'submitted':
                    raise PermissionError('Студент может отменить только свою заявку в статусе «Подана».')
                conn.execute(
                    """
                    UPDATE certificate_requests
                    SET status = 'cancelled', updated_at = ?
                    WHERE id = ?
                    """,
                    (now, cert_id),
                )

            updated = conn.execute(
                """
                SELECT c.*, u.full_name AS student_name, u.study_group AS student_group,
                       u.email AS student_email, p.full_name AS processor_name
                FROM certificate_requests c
                JOIN users u ON u.id = c.user_id
                LEFT JOIN users p ON p.id = c.processed_by
                WHERE c.id = ?
                """,
                (cert_id,),
            ).fetchone()
            return dict(updated)
