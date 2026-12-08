"""Schedule synchronization with zabgu.ru/schedule and CSV/TSV dean import."""

from html.parser import HTMLParser
import json
import re
import urllib.error
import urllib.parse
import urllib.request

ZABGU_SCHEDULE_URL = 'https://zabgu.ru/schedule'

DAY_NAMES = [
    'Понедельник',
    'Вторник',
    'Среда',
    'Четверг',
    'Пятница',
    'Суббота',
]

DAY_ALIASES = {
    'понедельник': 0, 'пн': 0, 'mon': 0, 'monday': 0, '0': 0, '1': 0,
    'вторник': 1, 'вт': 1, 'tue': 1, 'tuesday': 1, '2': 1,
    'среда': 2, 'ср': 2, 'wed': 2, 'wednesday': 2, '3': 2,
    'четверг': 3, 'чт': 3, 'thu': 3, 'thursday': 3, '4': 3,
    'пятница': 4, 'пт': 4, 'fri': 4, 'friday': 4, '5': 4,
    'суббота': 5, 'сб': 5, 'sat': 5, 'saturday': 5, '6': 5,
}

WAF_HINTS = (
    'cloudflare',
    'ddos',
    'anti-bot',
    'challenge',
    'jschallenge',
    'captcha',
    'доступ временно ограничен',
    'проверка браузера',
)

TIME_RE = re.compile(r'\b([01]?\d|2[0-3]):[0-5]\d(?:\s*[–-]\s*([01]?\d|2[0-3]):[0-5]\d)?\b')


def normalize_day(value):
    """Map day name, abbreviation, or numeric weekday to (day_index, day_name)."""
    if isinstance(value, int) and 0 <= value <= 5:
        return value, DAY_NAMES[value]
    text = str(value or '').strip().lower()
    if text in DAY_ALIASES:
        idx = DAY_ALIASES[text]
        return idx, DAY_NAMES[idx]
    for idx, full in enumerate(DAY_NAMES):
        if full.lower() in text:
            return idx, full
    return None, ''


class _TextExtractor(HTMLParser):
    """Collect text blocks and embedded JSON scripts from HTML."""

    def __init__(self):
        super().__init__()
        self.lines = []
        self.json_blobs = []
        self._in_json_script = False
        self._skip_text = False
        self._current_script = []

    def handle_starttag(self, tag, attrs):
        tag_l = tag.lower()
        attr_map = {k.lower(): (v or '') for k, v in attrs}
        if tag_l == 'script':
            self._skip_text = True
            script_type = attr_map.get('type', '').lower()
            script_id = attr_map.get('id', '').lower()
            if 'json' in script_type or script_id in ('__next_data__', '__nuxt_data__'):
                self._in_json_script = True
                self._current_script = []
        elif tag_l == 'style':
            self._skip_text = True
        elif tag_l in ('tr', 'div', 'p', 'li', 'h1', 'h2', 'h3', 'h4', 'td', 'th', 'br'):
            self.lines.append('\n')

    def handle_endtag(self, tag):
        tag_l = tag.lower()
        if tag_l == 'script':
            if self._in_json_script:
                blob = ''.join(self._current_script).strip()
                if blob:
                    self.json_blobs.append(blob)
            self._in_json_script = False
            self._skip_text = False
        elif tag_l == 'style':
            self._skip_text = False
        elif tag_l in ('td', 'th'):
            self.lines.append(' | ')
        elif tag_l in ('tr', 'div', 'p', 'li'):
            self.lines.append('\n')

    def handle_data(self, data):
        if self._in_json_script:
            self._current_script.append(data)
        elif not self._skip_text and data:
            self.lines.append(data)


def _walk_json_lessons(node, target_group_lower, current_day=None, collected=None):
    if collected is None:
        collected = []
    if isinstance(node, list):
        for item in node:
            _walk_json_lessons(item, target_group_lower, current_day, collected)
        return collected
    if not isinstance(node, dict):
        return collected

    day_candidate = (
        node.get('day_name')
        or node.get('day')
        or node.get('weekday')
        or node.get('dayOfWeek')
    )
    day_idx, day_name = normalize_day(day_candidate)
    active_day = (day_idx, day_name) if day_idx is not None else current_day

    subj = node.get('subject') or node.get('discipline') or node.get('title') or node.get('name')
    slot = node.get('slot_time') or node.get('time') or node.get('period') or node.get('timeRange')
    group_val = str(node.get('group') or node.get('group_name') or node.get('groupName') or '').lower()

    if subj and slot and active_day is not None:
        if not group_val or target_group_lower in group_val:
            collected.append(
                {
                    'day_index': active_day[0],
                    'day_name': active_day[1],
                    'slot_time': str(slot).strip()[:40],
                    'subject': str(subj).strip()[:180],
                    'lesson_type': str(node.get('lesson_type') or node.get('type') or 'Занятие').strip()[:60],
                    'room': str(node.get('room') or node.get('auditorium') or node.get('cabinet') or '').strip()[:60],
                    'teacher': str(node.get('teacher') or node.get('lecturer') or '').strip()[:120],
                    'subgroup': str(node.get('subgroup') or 'Вся группа').strip()[:60],
                    'week_type': str(node.get('week_type') or node.get('week') or 'Каждая неделя').strip()[:60],
                }
            )

    for v in node.values():
        if isinstance(v, (dict, list)):
            _walk_json_lessons(v, target_group_lower, active_day, collected)
    return collected


def parse_schedule_payload(raw_text, group_name, content_type=''):
    """Attempt to extract lessons for group_name from JSON or HTML payload."""
    target_lower = (group_name or '').strip().lower()
    stripped = (raw_text or '').lstrip()

    if 'json' in (content_type or '').lower() or stripped.startswith('{') or stripped.startswith('['):
        try:
            data = json.loads(raw_text)
            lessons = _walk_json_lessons(data, target_lower)
            if lessons:
                return lessons, False
        except json.JSONDecodeError:
            pass

    parser = _TextExtractor()
    parser.feed(raw_text or '')

    for blob in parser.json_blobs:
        try:
            data = json.loads(blob)
            lessons = _walk_json_lessons(data, target_lower)
            if lessons:
                return lessons, False
        except json.JSONDecodeError:
            continue

    lines = [re.sub(r'\s+', ' ', ln).strip(' |') for ln in ''.join(parser.lines).splitlines()]
    lines = [ln for ln in lines if ln]

    is_empty_spa = (
        '<div id="root"></div>' in (raw_text or '').lower()
        or '<div id="app"></div>' in (raw_text or '').lower()
        or len(lines) <= 4
    )

    current_day = None
    lessons = []
    for ln in lines:
        d_idx, d_name = normalize_day(ln)
        if d_idx is not None and len(ln) <= 32:
            current_day = (d_idx, d_name)
            continue
        m_time = TIME_RE.search(ln)
        if m_time and current_day is not None:
            parts = [p.strip() for p in ln.split('|') if p.strip()]
            slot_time = m_time.group(0).replace(' ', '')
            subject = ''
            room = ''
            teacher = ''
            lesson_type = 'Занятие'
            for part in parts:
                if m_time.group(0) in part and len(part) <= 20:
                    continue
                if not subject:
                    subject = re.sub(TIME_RE, '', part).strip(' —–-')
                elif not room and re.search(r'\d{2}-\d{2,3}|ауд\.?|каб\.?', part, re.I):
                    room = part
                elif not teacher:
                    teacher = part
            if subject:
                lessons.append(
                    {
                        'day_index': current_day[0],
                        'day_name': current_day[1],
                        'slot_time': slot_time[:40],
                        'subject': subject[:180],
                        'lesson_type': lesson_type,
                        'room': room[:60],
                        'teacher': teacher[:120],
                        'subgroup': 'Вся группа',
                        'week_type': 'Каждая неделя',
                    }
                )

    return lessons, is_empty_spa


def sync_group_from_zabgu(group_name, timeout=12, url_opener=None):
    """Fetch schedule from zabgu.ru/schedule with graceful WAF/SPA fallback."""
    group = (group_name or '').strip().upper()
    if not group:
        raise ValueError('Укажите учебную группу для синхронизации.')

    query = urllib.parse.urlencode({'group': group})
    target_url = f'{ZABGU_SCHEDULE_URL}?{query}'
    req = urllib.request.Request(
        target_url,
        headers={
            'User-Agent': (
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) '
                'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
            ),
            'Accept': 'text/html,application/json;q=0.9,*/*;q=0.8',
            'Accept-Language': 'ru-RU,ru;q=0.9,en-US;q=0.7',
        },
    )
    opener = url_opener or urllib.request.urlopen

    try:
        with opener(req, timeout=timeout) as resp:
            status_code = getattr(resp, 'status', 200)
            content_type = resp.headers.get('Content-Type', '') if hasattr(resp, 'headers') else ''
            body = resp.read(1024 * 1024).decode('utf-8', errors='replace')
    except urllib.error.HTTPError as exc:
        code = exc.code
        try:
            body_preview = exc.read(8192).decode('utf-8', errors='replace').lower()
        except Exception:
            body_preview = ''
        is_waf = code in (403, 429, 503) or any(h in body_preview for h in WAF_HINTS)
        status = 'waf_blocked' if is_waf else 'http_error'
        msg = (
            f'Портал ЗабГУ (zabgu.ru/schedule) вернул код HTTP {code} '
            '(защита от ботов / временное ограничение). Локальный кэш сохранён; '
            'преподаватель или деканат может загрузить расписание через импорт таблицы.'
        )
        return {
            'ok': False,
            'status': status,
            'http_status': code,
            'source_url': ZABGU_SCHEDULE_URL,
            'message': msg,
            'lessons': [],
        }
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        return {
            'ok': False,
            'status': 'network_error',
            'http_status': None,
            'source_url': ZABGU_SCHEDULE_URL,
            'message': (
                f'Не удалось подключиться к zabgu.ru/schedule ({exc}). '
                'Локальный кэш расписания сохранён без изменений.'
            ),
            'lessons': [],
        }

    low = body.lower()
    if any(h in low for h in WAF_HINTS) and 'расписан' not in low:
        return {
            'ok': False,
            'status': 'waf_blocked',
            'http_status': status_code,
            'source_url': ZABGU_SCHEDULE_URL,
            'message': (
                'Страница zabgu.ru/schedule запросила JS-проверку браузера. '
                'Сохранённый локальный кэш оставлен без изменений; используйте ручной импорт или откройте сайт ЗабГУ напрямую.'
            ),
            'lessons': [],
        }

    lessons, is_empty_spa = parse_schedule_payload(body, group, content_type=content_type)
    if lessons:
        return {
            'ok': True,
            'status': 'synced',
            'http_status': status_code,
            'source_url': target_url,
            'message': f'Синхронизировано занятий с zabgu.ru/schedule: {len(lessons)}.',
            'lessons': lessons,
        }

    if is_empty_spa:
        msg = (
            'Портал zabgu.ru/schedule отдал клиентское SPA-приложение без прямых данных группы. '
            'Локальный кэш расписания сохранён; используйте импорт CSV/TSV из деканата.'
        )
        fail_status = 'spa_unavailable'
    else:
        msg = (
            f'На странице zabgu.ru/schedule занятия для группы {group} не распознаны. '
            'Локальный кэш расписания сохранён без изменений.'
        )
        fail_status = 'not_found'

    return {
        'ok': False,
        'status': fail_status,
        'http_status': status_code,
        'source_url': ZABGU_SCHEDULE_URL,
        'message': msg,
        'lessons': [],
    }


def import_group_schedule_text(group_name, raw_text):
    """Parse dean-provided CSV/TSV lines into normalized lessons for group_name."""
    group = (group_name or '').strip().upper()
    if not group:
        raise ValueError('Укажите учебную группу для импорта.')
    lines = [ln.strip() for ln in (raw_text or '').splitlines() if ln.strip()]
    if not lines:
        raise ValueError('Вставьте хотя бы одну строку расписания.')

    sample = lines[0]
    if '\t' in sample:
        delimiter = '\t'
    elif ';' in sample:
        delimiter = ';'
    else:
        delimiter = ','

    lessons = []
    for idx, line in enumerate(lines):
        cols = [c.strip() for c in line.split(delimiter)]
        if idx == 0 and cols and cols[0].lower() in ('день', 'day', 'день недели'):
            continue
        if len(cols) < 3:
            raise ValueError(
                f'Строка {idx + 1}: требуется минимум 3 поля (День{delimiter} Время{delimiter} Дисциплина).'
            )
        day_idx, day_name = normalize_day(cols[0])
        if day_idx is None:
            raise ValueError(f'Строка {idx + 1}: не распознан день недели «{cols[0]}».')
        slot_time = cols[1][:40]
        subject = cols[2][:180]
        if not slot_time or not subject:
            raise ValueError(f'Строка {idx + 1}: время и дисциплина обязательны.')
        lessons.append(
            {
                'day_index': day_idx,
                'day_name': day_name,
                'slot_time': slot_time,
                'subject': subject,
                'lesson_type': (cols[3] if len(cols) > 3 and cols[3] else 'Занятие')[:60],
                'room': (cols[4] if len(cols) > 4 else '')[:60],
                'teacher': (cols[5] if len(cols) > 5 else '')[:120],
                'subgroup': (cols[6] if len(cols) > 6 and cols[6] else 'Вся группа')[:60],
                'week_type': (cols[7] if len(cols) > 7 and cols[7] else 'Каждая неделя')[:60],
            }
        )

    if not lessons:
        raise ValueError('Не найдено ни одной строки с занятиями после заголовка.')
    return lessons
