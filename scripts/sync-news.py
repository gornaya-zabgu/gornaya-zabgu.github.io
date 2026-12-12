#!/usr/bin/env python3
"""Syncs verified news from VK (vk.com/mosg_mining) and zabgu.ru into data/news-feed.js.

Uses Python 3 standard library only (zero external dependencies).
Usage:
  python3 scripts/sync-news.py [--download-images] [--touch]
Environment:
  VK_SERVICE_TOKEN  Optional VK API service token for wall.get on vk.com/mosg_mining.
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import html
import io
import json
import os
import re
import shutil
import ssl
import subprocess
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FEED_PATH = ROOT / "data" / "news-feed.js"
IMG_DIR = ROOT / "assets" / "img" / "news"
GALLERY_DIR = ROOT / "assets" / "img" / "gallery"
FEED_PREFIX = "window.GA_NEWS_FEED = "
MAX_ITEMS = 15
MAX_GALLERY_ITEMS = 6
GALLERY_MAX_WIDTH = 960
NEWS_MAX_WIDTH = 1080
JPEG_QUALITY = 78
RECOMPRESS_THRESHOLD_BYTES = 160 * 1024
MAX_ZABGU_DETAIL_PROBES = 8
ZABGU_FRESH_DAYS = 14
IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp"}
VK_DOMAIN = "mosg_mining"
VK_OWNER_ID = "-106344971"
ZABGU_BASE = "https://zabgu.ru"
USER_AGENT = "ZabguMiningAcademySync/1.0 (+https://zabgu.ru)"
CHITA_TZ = dt.timezone(dt.timedelta(hours=9))

RU_MONTHS_GEN = {
    1: "января",
    2: "февраля",
    3: "марта",
    4: "апреля",
    5: "мая",
    6: "июня",
    7: "июля",
    8: "августа",
    9: "сентября",
    10: "октября",
    11: "ноября",
    12: "декабря",
}

ZABGU_MONTHS = {
    "ЯНВ": 1,
    "ФЕВ": 2,
    "МАР": 3,
    "АПР": 4,
    "МАЙ": 5,
    "МАЯ": 5,
    "ИЮН": 6,
    "ИЮЛ": 7,
    "АВГ": 8,
    "СЕН": 9,
    "ОКТ": 10,
    "НОЯ": 11,
    "ДЕК": 12,
}

MINING_RE = re.compile(
    r"(горн(?:ая|ой|ую|ый|ого|ое|ых|ым|ом|як|оруд|одоб)|горнопромышл|мосг|недропольз|рудник|карьер|"
    r"маркшейд|обогащен|геолог|удокан|быстрин|ппгхо|приаргунск|росатом\s*недр|хиагд|мангазе|"
    r"норникел|харанорск|золото\s+дельмачик|геомикс|case-in|металлы\s+будущ|"
    r"минеральн(?:ое|ого)\s+сырь|авдеев|шумилов)",
    re.IGNORECASE,
)

CAT_CAREER_RE = re.compile(
    r"(ваканс|карьер|практик|стажировк|трудоустр|работодател|день\s+карьер|набор)",
    re.IGNORECASE,
)
CAT_PARTNERS_RE = re.compile(
    r"(быстрин|удокан|росатом|ппгхо|хиагд|мангазе|алрос|суэк|ареал|highland|"
    r"micromine|полюс|соглашен|базов(?:ая|ую)\s+кафедр|партн[её]р)",
    re.IGNORECASE,
)
CAT_SCIENCE_RE = re.compile(
    r"(наук|конференц|case-in|кейс|рнф|грант|исследован|металлы\s+будущ|"
    r"лаборатор|ноц|компас|форум|приоритет)",
    re.IGNORECASE,
)

GAL_SPORT_RE = re.compile(
    r"(спорт|спартакиад|волейбол|баскетбол|дартс|турнир|залинг|футбол|матч|соревнован|гонк|туризм)",
    re.IGNORECASE,
)
GAL_CULTURE_RE = re.compile(
    r"(хор|концерт|сцен|снег|варвар|творч|музык|танц|фестивал|песн|выступлен)",
    re.IGNORECASE,
)
GAL_TECH_RE = re.compile(
    r"(?:(?<![А-Яа-яЁёA-Za-z0-9_])ит(?![А-Яа-яЁёA-Za-z0-9_])|имк|наук|case-in|компас|чемпионат|музей|инженер|игр|хакатон|цифров|лаборатор)",
    re.IGNORECASE,
)
GAL_POSTER_RE = re.compile(
    r"(приглашае|жд[её]м\s+вас|регистрац|запись\s+открыта|открыт\s+набор|анонс|афиш|успей|приходи|"
    r"начало\s+в\s+\d|состоится|вход\s+свободн|открытк|поздравля|ищет\s+(?:добрых\s+)?хозяев|отдадим|пристро)",
    re.IGNORECASE,
)
GAL_PET_RE = re.compile(r"(ищет\s+(?:добрых\s+)?хозяев|отдадим|пристро)", re.IGNORECASE)


def classify_gallery_category(text: str) -> str:
    if GAL_SPORT_RE.search(text):
        return "Спорт"
    if GAL_CULTURE_RE.search(text):
        return "Творчество и Хор"
    if GAL_TECH_RE.search(text):
        return "ИТ и наука"
    return "Общежитие и традиции"


def format_ru_date(d: dt.date) -> str:
    return f"{d.day} {RU_MONTHS_GEN[d.month]} {d.year}"


def truncate_words(text: str, max_len: int) -> str:
    clean = re.sub(r"\s+", " ", text).strip()
    if len(clean) <= max_len:
        return clean
    cut = clean[: max_len - 1].rsplit(" ", 1)[0].rstrip(" ,;:-")
    return (cut or clean[: max_len - 1]) + "…"


def strip_html(raw: str) -> str:
    text = re.sub(r"<br\s*/?>", "\n", raw, flags=re.IGNORECASE)
    text = re.sub(r"</p\s*>", "\n", text, flags=re.IGNORECASE)
    text = re.sub(r"<[^>]+>", " ", text)
    text = html.unescape(text).replace("\xa0", " ")
    text = re.sub(r"[ \t\r\f\v]+", " ", text)
    text = re.sub(r"\n\s*\n+", "\n", text)
    return text.strip()


def clean_vk_text(text: str) -> str:
    text = re.sub(r"\[(?:club|public|id|https?://)[^|\]]+\|([^\]]+)\]", r"\1", text)
    text = re.sub(r"\r\n?", "\n", text)
    lines = []
    for line in text.split("\n"):
        cleaned = re.sub(r"\s+", " ", line).strip()
        if cleaned and not re.fullmatch(r"(?:#[\wА-Яа-яЁё_]+\s*)+", cleaned):
            lines.append(cleaned)
    return "\n".join(lines).strip()


def classify_category(text: str) -> str:
    if CAT_CAREER_RE.search(text):
        return "Карьера"
    if CAT_PARTNERS_RE.search(text):
        return "Партнёры"
    if CAT_SCIENCE_RE.search(text):
        return "Наука"
    return "Студенты"


def canonical_key(source_url: str) -> str:
    url = html.unescape(source_url or "").strip()
    m_vk = re.search(r"wall(-?\d+_\d+)", url)
    if m_vk:
        return f"vk:wall{m_vk.group(1)}"
    m_zabgu = re.search(r"open_news\.php\?[^#]*\bquery=([^&]+)", url)
    if m_zabgu:
        slug = urllib.parse.unquote_plus(m_zabgu.group(1)).strip().lower()
        return f"zabgu:{slug}"
    return url.lower()


def http_get_bytes(url: str, timeout: int = 20) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.read()
    except Exception as exc:
        low = str(exc).lower()
        is_ssl = (
            isinstance(exc, ssl.SSLError)
            or isinstance(getattr(exc, "reason", None), ssl.SSLError)
            or "certificate_verify_failed" in low
            or "ssl" in low
            or "handshake" in low
        )
        curl_bin = (shutil.which("curl.exe") or shutil.which("curl")) if is_ssl else None
        if not curl_bin:
            raise
        proc = subprocess.run(
            [
                curl_bin,
                "-sSL",
                "--connect-timeout", "8",
                "--max-time", str(max(5, int(timeout))),
                "-A", USER_AGENT,
                url,
            ],
            capture_output=True,
            timeout=int(timeout) + 5,
        )
        if proc.returncode != 0:
            raise
        return proc.stdout


def http_get_utf8(url: str, timeout: int = 20) -> str:
    return http_get_bytes(url, timeout=timeout).decode("utf-8", errors="replace")


def load_feed() -> dict:
    if not FEED_PATH.exists():
        return {
            "updatedAt": "",
            "updatedLabel": "",
            "sources": ["vk.com/mosg_mining", "zabgu.ru"],
            "items": [],
            "gallery": [],
        }
    raw = FEED_PATH.read_text(encoding="utf-8-sig").strip()
    if raw.startswith(FEED_PREFIX):
        raw = raw[len(FEED_PREFIX) :].strip()
    if raw.endswith(";"):
        raw = raw[:-1].strip()
    data = json.loads(raw)
    if not isinstance(data, dict):
        raise ValueError("Invalid news-feed.js JSON object")
    data.setdefault("sources", ["vk.com/mosg_mining", "zabgu.ru"])
    data.setdefault("items", [])
    data.setdefault("gallery", [])
    return data


def save_feed(feed: dict) -> None:
    FEED_PATH.parent.mkdir(parents=True, exist_ok=True)
    payload = FEED_PREFIX + json.dumps(feed, ensure_ascii=False, indent=2) + ";\n"
    FEED_PATH.write_text(payload, encoding="utf-8")


def _select_vk_photo_url(attachments: list[dict], max_pref_width: int = NEWS_MAX_WIDTH) -> str | None:
    for att in attachments or []:
        if att.get("type") == "photo":
            sizes = att.get("photo", {}).get("sizes") or []
            preferred = [s for s in sizes if 0 < (s.get("width") or 0) <= max_pref_width]
            if preferred:
                chosen = max(preferred, key=lambda s: s.get("width") or 0)
            else:
                chosen = min(sizes, key=lambda s: s.get("width") or 99999, default=None)
            if chosen and chosen.get("url"):
                return chosen["url"]
    return None


def fetch_vk_wall_posts(count: int = 25) -> list[dict]:
    token = os.environ.get("VK_SERVICE_TOKEN", "").strip()
    if not token:
        print("[VK] Токен VK_SERVICE_TOKEN не задан — пропуск синхронизации ВКонтакте.")
        return []

    params = urllib.parse.urlencode(
        {"domain": VK_DOMAIN, "count": count, "v": "5.199", "access_token": token}
    )
    url = f"https://api.vk.com/method/wall.get?{params}"
    try:
        payload = json.loads(http_get_utf8(url))
    except Exception as exc:
        print(f"[VK] Ошибка запроса VK API: {exc}", file=sys.stderr)
        return []

    if "error" in payload:
        msg = payload["error"].get("error_msg", "unknown VK error")
        print(f"[VK] Ошибка VK API: {msg}", file=sys.stderr)
        return []

    return list(payload.get("response", {}).get("items", []) or [])


def build_vk_news_items(posts: list[dict], existing_keys: set[str]) -> list[dict]:
    items = []
    for post in posts:
        if post.get("marked_as_ads") == 1:
            continue
        post_id = post.get("id")
        if not post_id:
            continue

        source_url = f"https://vk.com/wall{VK_OWNER_ID}_{post_id}"
        if canonical_key(source_url) in existing_keys:
            continue

        raw_text = (post.get("text") or "").strip()
        attachments = post.get("attachments") or []
        if not raw_text and post.get("copy_history"):
            first_copy = post["copy_history"][0]
            raw_text = (first_copy.get("text") or "").strip()
            attachments = attachments or first_copy.get("attachments") or []

        cleaned = clean_vk_text(raw_text)
        if len(cleaned) < 25:
            continue

        lines = cleaned.split("\n")
        title = truncate_words(re.sub(r"^[⚡🔥📣🎓⛏️💚✨\s]+", "", lines[0]).strip(), 115)
        body_text = " ".join(lines[1:]).strip() if len(lines) > 1 else cleaned
        summary = truncate_words(body_text or cleaned, 210)
        details = truncate_words(cleaned.replace("\n", " "), 900)
        photo_url = _select_vk_photo_url(attachments, NEWS_MAX_WIDTH)

        ts = int(post.get("date") or 0)
        post_dt = dt.datetime.fromtimestamp(ts, tz=CHITA_TZ).date() if ts else dt.datetime.now(CHITA_TZ).date()
        item_id = f"vk-{post_id}"

        items.append(
            {
                "id": item_id,
                "isoDate": post_dt.isoformat(),
                "date": format_ru_date(post_dt),
                "category": classify_category(cleaned),
                "title": title,
                "summary": summary,
                "details": details,
                "image": {
                    "src": photo_url or "assets/img/mosg-hardhats.jpg",
                    "fallbackSrc": photo_url or "assets/img/mosg-hardhats.jpg",
                    "alt": title,
                },
                "sourceLabel": f"МОСГ ВК (wall{VK_OWNER_ID}_{post_id})",
                "sourceUrl": source_url,
            }
        )

    print(f"[VK] Получено новых релевантных записей: {len(items)}")
    return items


def _select_vk_gallery_photo_url(
    attachments: list[dict], max_pref_width: int = NEWS_MAX_WIDTH
) -> tuple[str | None, int, int, int]:
    candidates: list[tuple[str, int, int]] = []
    for att in attachments or []:
        if att.get("type") != "photo":
            continue
        sizes = att.get("photo", {}).get("sizes") or []
        preferred = [s for s in sizes if 0 < (s.get("width") or 0) <= max_pref_width]
        if preferred:
            chosen = max(preferred, key=lambda s: s.get("width") or 0)
        else:
            chosen = min(sizes, key=lambda s: s.get("width") or 99999, default=None)
        if chosen and chosen.get("url"):
            candidates.append((chosen["url"], int(chosen.get("width") or 0), int(chosen.get("height") or 0)))

    if not candidates:
        return None, 0, 0, 0

    for url, w, h in candidates:
        if w > 0 and h > 0 and w > h:
            return url, w, h, len(candidates)

    first_url, first_w, first_h = candidates[0]
    return first_url, first_w, first_h, len(candidates)


def _is_live_gallery_post(
    post: dict,
    cleaned_text: str,
    photo_count: int,
    width: int,
    height: int,
) -> bool:
    if photo_count <= 0:
        return False
    if GAL_PET_RE.search(cleaned_text):
        return False
    if photo_count >= 2:
        return True
    if not post.get("attachments") and bool(post.get("copy_history")):
        return False
    if GAL_POSTER_RE.search(cleaned_text):
        return False
    if width > 0 and height > 0 and width < height * 1.1:
        return False
    return True


def _extract_vk_post_id(item: dict) -> int:
    raw_id = str(item.get("id") or "")
    m_id = re.search(r"(\d+)$", raw_id)
    if m_id:
        return int(m_id.group(1))
    src_url = str(item.get("sourceUrl") or "")
    m_url = re.search(r"wall-\d+_(\d+)", src_url)
    if m_url:
        return int(m_url.group(1))
    return 0


def build_vk_gallery_items(
    posts: list[dict], existing_gallery_keys: set[str], min_post_id: int = 0
) -> list[dict]:
    items = []
    seen_urls: set[str] = set()
    for post in posts:
        if post.get("marked_as_ads") == 1:
            continue
        post_id = post.get("id")
        if not post_id:
            continue
        try:
            numeric_id = int(post_id)
        except (TypeError, ValueError):
            numeric_id = 0
        if min_post_id > 0 and numeric_id > 0 and numeric_id <= min_post_id:
            continue

        source_url = f"https://vk.com/wall{VK_OWNER_ID}_{post_id}"
        key = canonical_key(source_url)
        if key in existing_gallery_keys or key in seen_urls:
            continue

        raw_text = (post.get("text") or "").strip()
        attachments = post.get("attachments") or []
        if not attachments and post.get("copy_history"):
            first_copy = post["copy_history"][0]
            attachments = first_copy.get("attachments") or []
            if not raw_text:
                raw_text = (first_copy.get("text") or "").strip()

        photo_url, width, height, photo_count = _select_vk_gallery_photo_url(attachments, NEWS_MAX_WIDTH)
        cleaned = clean_vk_text(raw_text)
        if not photo_url or not _is_live_gallery_post(post, cleaned, photo_count, width, height):
            continue

        seen_urls.add(key)
        first_line = cleaned.split("\n")[0] if cleaned else ""
        title_clean = re.sub(r"^[⚡🔥📣🎓⛏️💚✨📸🎬🏆\s]+", "", first_line).strip()
        title = truncate_words(title_clean, 95) if title_clean else "Фотохроника МОСГ"
        ts = int(post.get("date") or 0)
        post_dt = dt.datetime.fromtimestamp(ts, tz=CHITA_TZ).date() if ts else dt.datetime.now(CHITA_TZ).date()

        items.append(
            {
                "id": f"gal-vk-{post_id}",
                "isoDate": post_dt.isoformat(),
                "date": format_ru_date(post_dt),
                "category": classify_gallery_category(cleaned or title),
                "title": title,
                "sourceLabel": "ВКонтакте · МОСГ",
                "sourceUrl": source_url,
                "src": photo_url,
                "fallbackSrc": photo_url,
                "objectPosition": "50% 28%",
                "alt": title,
            }
        )

    print(f"[VK] Получено новых фото для фотоленты: {len(items)}")
    return items


def fetch_vk_items(existing_keys: set[str]) -> list[dict]:
    return build_vk_news_items(fetch_vk_wall_posts(count=15), existing_keys)


def fetch_zabgu_detail(detail_url: str, fallback_title: str) -> tuple[str, str, str]:
    try:
        doc = http_get_utf8(detail_url)
    except Exception:
        note = "Подробная информация опубликована на официальном портале ЗабГУ (zabgu.ru)."
        return fallback_title, note, note

    title = fallback_title
    for pat in (
        r"<h1[^>]*>([\s\S]*?)</h1>",
        r'<div[^>]+class=["\'][^"\']*headline[^"\']*["\'][^>]*>([\s\S]*?)</div>',
    ):
        m = re.search(pat, doc, flags=re.IGNORECASE)
        if m:
            candidate = strip_html(m.group(1))
            if len(candidate) > len(title.rstrip(".")) and len(candidate) >= 12:
                title = truncate_words(candidate, 130)
                break

    paragraphs = []
    for pm in re.finditer(r"<p[^>]*>([\s\S]*?)</p>", doc, flags=re.IGNORECASE):
        txt = strip_html(pm.group(1))
        if len(txt) < 45:
            continue
        if re.search(r"(©|Версия для слабовидящих|Поделиться|Все новости|Приёмная комиссия|Политика конфиденциальности)", txt):
            continue
        paragraphs.append(txt)
        if len(" ".join(paragraphs)) >= 900:
            break

    if not paragraphs:
        note = "Новость опубликована на официальном портале ЗабГУ (zabgu.ru)."
        return title, note, note

    summary = truncate_words(paragraphs[0], 210)
    details = truncate_words(" ".join(paragraphs), 900)
    return title, summary, details


def fetch_zabgu_items(existing_keys: set[str]) -> list[dict]:
    items = []
    seen_batch: set[str] = set()
    now_chita_date = dt.datetime.now(CHITA_TZ).date()
    detail_probes = 0

    for page in range(1, 4):
        list_url = f"{ZABGU_BASE}/php/news.php?category=1&news_page={page}"
        try:
            page_html = http_get_utf8(list_url)
        except Exception as exc:
            print(f"[ZabGU] Не удалось загрузить страницу {page}: {exc}", file=sys.stderr)
            continue

        blocks = re.split(r'<div\s+class=["\']preview_new(?:_end)?["\']>', page_html)
        for block in blocks[1:]:
            chunk = block[:3500]
            m_href = re.search(r'href=["\']([^"\']*open_news\.php\?[^"\']+)["\']', chunk)
            m_head = re.search(r'<div\s+class=["\']headline["\']>([\s\S]*?)</div>', chunk)
            m_img = re.search(r'<img[^>]+src=["\']([^"\']+)["\'][^>]*class=["\']img_news["\']', chunk)
            if not m_img:
                m_img = re.search(r'<img[^>]+class=["\']img_news["\'][^>]*src=["\']([^"\']+)["\']', chunk)
            m_day = re.search(r'<p\s+class=["\']day["\']>\s*(\d{1,2})\s*([А-ЯЁ]{3})\s*</p>', chunk, re.IGNORECASE)
            m_year = re.search(r'<p\s+class=["\']yearInTileNewsOnPageWithAllNews["\']>\s*(\d{4})\s*</p>', chunk)

            if not (m_href and m_head and m_day and m_year):
                continue

            rel_href = html.unescape(m_href.group(1)).strip()
            full_url = urllib.parse.urljoin(f"{ZABGU_BASE}/php/", rel_href)
            key = canonical_key(full_url)
            if key in existing_keys or key in seen_batch:
                continue

            day_num = int(m_day.group(1))
            mon_abbr = m_day.group(2).upper()
            year_num = int(m_year.group(1))
            mon_num = ZABGU_MONTHS.get(mon_abbr)
            if not mon_num:
                continue

            post_date = dt.date(year_num, mon_num, day_num)
            raw_title = strip_html(m_head.group(1))
            seen_batch.add(key)

            title_match = bool(MINING_RE.search(f"{raw_title} {key}"))
            is_fresh = (now_chita_date - post_date).days <= ZABGU_FRESH_DAYS

            if title_match:
                full_title, summary, details = fetch_zabgu_detail(full_url, raw_title)
            elif page <= 2 and is_fresh and detail_probes < MAX_ZABGU_DETAIL_PROBES:
                detail_probes += 1
                full_title, summary, details = fetch_zabgu_detail(full_url, raw_title)
                if not MINING_RE.search(f"{full_title} {summary} {details}"):
                    continue
            else:
                continue

            img_url = "assets/img/corpus-hall-ga.jpg"
            if m_img:
                img_rel = html.unescape(m_img.group(1)).strip()
                img_url = urllib.parse.urljoin(f"{ZABGU_BASE}/php/", img_rel)

            slug_hash = hashlib.sha1(key.encode("utf-8")).hexdigest()[:8]
            item_id = f"zabgu-{post_date.strftime('%Y%m%d')}-{slug_hash}"

            items.append(
                {
                    "id": item_id,
                    "isoDate": post_date.isoformat(),
                    "date": format_ru_date(post_date),
                    "category": classify_category(f"{full_title} {summary}"),
                    "title": full_title,
                    "summary": summary,
                    "details": details,
                    "image": {
                        "src": img_url,
                        "fallbackSrc": img_url,
                        "alt": full_title,
                    },
                    "sourceLabel": "ЗабГУ (zabgu.ru)",
                    "sourceUrl": full_url,
                }
            )

    print(f"[ZabGU] Найдено новых новостей по горному профилю: {len(items)}")
    return items


def compress_image_bytes(
    raw_bytes: bytes, max_width: int = GALLERY_MAX_WIDTH, quality: int = JPEG_QUALITY
) -> tuple[bytes, str]:
    """Resize down to max_width and re-encode as progressive JPEG via Pillow or Windows System.Drawing."""
    if not raw_bytes or len(raw_bytes) < 1000:
        return raw_bytes, ""

    try:
        from PIL import Image, ImageOps
    except ImportError:
        Image = None
        ImageOps = None

    if Image is not None:
        try:
            with Image.open(io.BytesIO(raw_bytes)) as im:
                im = ImageOps.exif_transpose(im)
                orig_w, orig_h = im.size
                was_resized = max_width > 0 and orig_w > max_width
                if was_resized:
                    new_h = max(1, round(orig_h * (max_width / orig_w)))
                    resample = getattr(getattr(Image, "Resampling", Image), "LANCZOS", Image.BICUBIC)
                    im = im.resize((max_width, new_h), resample)
                if im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info):
                    bg = Image.new("RGB", im.size, (255, 255, 255))
                    rgba = im.convert("RGBA")
                    bg.paste(rgba, mask=rgba.split()[-1])
                    im = bg
                elif im.mode != "RGB":
                    im = im.convert("RGB")
                buf = io.BytesIO()
                im.save(buf, format="JPEG", quality=quality, optimize=True, progressive=True)
                out_bytes = buf.getvalue()
                if len(out_bytes) >= 1000 and (len(out_bytes) < len(raw_bytes) or was_resized):
                    return out_bytes, ".jpg"
        except Exception as exc:
            print(f"[IMG] Ошибка сжатия Pillow: {exc}", file=sys.stderr)
        return raw_bytes, ""

    if sys.platform == "win32":
        ps_script = (
            "$ErrorActionPreference='Stop';"
            "Add-Type -AssemblyName System.Drawing;"
            "$srcPath=$env:GA_SRC_IMG; $dstPath=$env:GA_DST_IMG;"
            "$maxW=[int]$env:GA_MAX_W; $qual=[int64]$env:GA_QUAL;"
            "$bytes=[System.IO.File]::ReadAllBytes($srcPath);"
            "$ms=New-Object System.IO.MemoryStream(,$bytes);"
            "$img=$null; $bmp=$null; $g=$null; $encParams=$null;"
            "try {"
            "  $img=[System.Drawing.Image]::FromStream($ms);"
            "  $w=$img.Width; $h=$img.Height; $resized=0;"
            "  if ($maxW -gt 0 -and $w -gt $maxW) { $h=[int][math]::Max(1,[math]::Round($h*($maxW/[double]$w))); $w=$maxW; $resized=1 };"
            "  $bmp=New-Object System.Drawing.Bitmap($w,$h,[System.Drawing.Imaging.PixelFormat]::Format24bppRgb);"
            "  $g=[System.Drawing.Graphics]::FromImage($bmp);"
            "  $g.Clear([System.Drawing.Color]::White);"
            "  $g.InterpolationMode=[System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic;"
            "  $g.SmoothingMode=[System.Drawing.Drawing2D.SmoothingMode]::HighQuality;"
            "  $g.PixelOffsetMode=[System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality;"
            "  $g.DrawImage($img,0,0,$w,$h);"
            "  $codec=[System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' } | Select-Object -First 1;"
            "  $encParams=New-Object System.Drawing.Imaging.EncoderParameters(1);"
            "  $encParams.Param[0]=New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality,$qual);"
            "  $bmp.Save($dstPath,$codec,$encParams);"
            "  Write-Output \"RESIZED=$resized\""
            "} finally {"
            "  if ($encParams) { $encParams.Dispose() };"
            "  if ($g) { $g.Dispose() };"
            "  if ($bmp) { $bmp.Dispose() };"
            "  if ($img) { $img.Dispose() };"
            "  if ($ms) { $ms.Dispose() };"
            "}"
        )
        try:
            with tempfile.TemporaryDirectory() as tmpdir:
                src_file = Path(tmpdir) / "src.img"
                dst_file = Path(tmpdir) / "dst.jpg"
                src_file.write_bytes(raw_bytes)
                env = os.environ.copy()
                env["GA_SRC_IMG"] = str(src_file)
                env["GA_DST_IMG"] = str(dst_file)
                env["GA_MAX_W"] = str(max_width)
                env["GA_QUAL"] = str(quality)
                proc = subprocess.run(
                    ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", ps_script],
                    env=env,
                    capture_output=True,
                    text=True,
                    timeout=30,
                )
                if proc.returncode == 0 and dst_file.exists():
                    out_bytes = dst_file.read_bytes()
                    was_resized = "RESIZED=1" in (proc.stdout or "")
                    if len(out_bytes) >= 1000 and (len(out_bytes) < len(raw_bytes) or was_resized):
                        return out_bytes, ".jpg"
        except Exception as exc:
            print(f"[IMG] Ошибка сжатия System.Drawing: {exc}", file=sys.stderr)

    return raw_bytes, ""


def _cache_remote_image(
    img_dict: dict,
    target_dir: Path,
    rel_prefix: str,
    item_id: str,
    max_width: int,
    quality: int,
) -> bool:
    src = (img_dict.get("src") or "").strip()
    if not (src.startswith("http://") or src.startswith("https://")):
        return False

    ext = ".jpg"
    parsed_path = urllib.parse.urlparse(src).path.lower()
    if parsed_path.endswith(".png"):
        ext = ".png"
    elif parsed_path.endswith(".webp"):
        ext = ".webp"

    target_dir.mkdir(parents=True, exist_ok=True)
    try:
        raw_bytes = http_get_bytes(src, timeout=25)
        if len(raw_bytes) < 1000:
            return False
        out_bytes, new_ext = compress_image_bytes(raw_bytes, max_width=max_width, quality=quality)
        if new_ext:
            ext = new_ext
        target = target_dir / f"{item_id}{ext}"
        for stale_ext in IMAGE_EXTS:
            old_variant = target_dir / f"{item_id}{stale_ext}"
            if old_variant != target and old_variant.exists():
                old_variant.unlink()
        target.write_bytes(out_bytes)
        img_dict["fallbackSrc"] = src
        img_dict["src"] = f"{rel_prefix}/{target.name}"
        return True
    except Exception as exc:
        print(f"[IMG] Не удалось скачать картинку для {item_id}: {exc}", file=sys.stderr)
        return False


def download_item_image(item: dict) -> bool:
    img = item.get("image") or {}
    rel_dir = f"assets/img/{IMG_DIR.name}"
    return _cache_remote_image(img, IMG_DIR, rel_dir, item["id"], NEWS_MAX_WIDTH, JPEG_QUALITY)


def download_gallery_image(item: dict) -> bool:
    rel_dir = f"assets/img/{GALLERY_DIR.name}"
    return _cache_remote_image(item, GALLERY_DIR, rel_dir, item["id"], GALLERY_MAX_WIDTH, JPEG_QUALITY)


def recompress_local_image(img_dict: dict, max_width: int, quality: int = JPEG_QUALITY, force: bool = False) -> bool:
    rel = (img_dict.get("src") or "").strip().replace("\\", "/")
    allowed_prefixes = (f"assets/img/{IMG_DIR.name}/", f"assets/img/{GALLERY_DIR.name}/")
    if not rel.startswith(allowed_prefixes):
        return False

    src_path = (ROOT / rel).resolve()
    img_root = (ROOT / "assets" / "img").resolve()
    try:
        src_path.relative_to(img_root)
    except ValueError:
        return False
    if not src_path.is_file():
        return False

    orig_size = src_path.stat().st_size
    if not force and orig_size <= RECOMPRESS_THRESHOLD_BYTES:
        return False

    raw_bytes = src_path.read_bytes()
    out_bytes, new_ext = compress_image_bytes(raw_bytes, max_width=max_width, quality=quality)
    if new_ext != ".jpg":
        return False
    if not force and len(out_bytes) >= orig_size:
        return False

    dst_path = src_path.with_suffix(".jpg")
    dst_path.write_bytes(out_bytes)
    if dst_path != src_path and src_path.exists():
        src_path.unlink()
    img_dict["src"] = str(dst_path.relative_to(ROOT)).replace("\\", "/")
    return True


def prune_unused_images(directory: Path, active_rel_paths: set[str]) -> int:
    img_root = (ROOT / "assets" / "img").resolve()
    resolved_dir = directory.resolve()
    if not resolved_dir.is_dir():
        return 0
    if resolved_dir.parent != img_root or resolved_dir.name not in ("news", "gallery"):
        return 0

    removed = 0
    for entry in resolved_dir.iterdir():
        if not entry.is_file() or entry.suffix.lower() not in IMAGE_EXTS:
            continue
        rel = f"assets/img/{resolved_dir.name}/{entry.name}"
        if rel not in active_rel_paths:
            entry.unlink()
            removed += 1
    return removed


def main() -> int:
    parser = argparse.ArgumentParser(description="Sync ЗабГУ & МОСГ news and fresh gallery into data/news-feed.js")
    parser.add_argument("--download-images", action="store_true", help="Cache and compress remote images under assets/img/")
    parser.add_argument("--recompress", action="store_true", help="Recompress oversized local cached images in place")
    parser.add_argument("--touch", action="store_true", help="Update timestamp even when no new articles were added")
    args = parser.parse_args()

    feed = load_feed()
    existing_items: list[dict] = list(feed.get("items") or [])
    existing_gallery: list[dict] = list(feed.get("gallery") or [])
    existing_keys = {canonical_key(item.get("sourceUrl", "")) for item in existing_items}
    existing_gallery_keys = {canonical_key(item.get("sourceUrl", "")) for item in existing_gallery}

    min_gallery_post_id = (
        max((_extract_vk_post_id(g) for g in existing_gallery), default=0)
        if len(existing_gallery) >= MAX_GALLERY_ITEMS
        else 0
    )

    vk_posts = fetch_vk_wall_posts(count=25)
    new_items = build_vk_news_items(vk_posts, existing_keys) + fetch_zabgu_items(existing_keys)
    new_gallery = build_vk_gallery_items(vk_posts, existing_gallery_keys, min_post_id=min_gallery_post_id)

    merged_items = new_items + existing_items
    merged_items.sort(key=lambda x: (x.get("isoDate", ""), x.get("id", "")), reverse=True)
    final_items = merged_items[:MAX_ITEMS]

    merged_gallery = new_gallery + existing_gallery
    merged_gallery.sort(key=lambda x: (x.get("isoDate", ""), x.get("id", "")), reverse=True)
    final_gallery = merged_gallery[:MAX_GALLERY_ITEMS]

    images_cached = 0
    images_compressed = 0
    if args.download_images:
        for item in final_items:
            if download_item_image(item):
                images_cached += 1
        for g_item in final_gallery:
            if download_gallery_image(g_item):
                images_cached += 1

    if args.download_images or args.recompress:
        for item in final_items:
            if recompress_local_image(item.get("image") or {}, NEWS_MAX_WIDTH, JPEG_QUALITY, force=args.recompress):
                images_compressed += 1
        for g_item in final_gallery:
            if recompress_local_image(g_item, GALLERY_MAX_WIDTH, JPEG_QUALITY, force=args.recompress):
                images_compressed += 1

    pruned = 0
    if final_items:
        active_news_paths = {
            ((it.get("image") or {}).get("src") or "").replace("\\", "/")
            for it in final_items
        }
        pruned += prune_unused_images(IMG_DIR, active_news_paths)
    if final_gallery:
        active_gallery_paths = {
            (g.get("src") or "").replace("\\", "/")
            for g in final_gallery
        }
        pruned += prune_unused_images(GALLERY_DIR, active_gallery_paths)

    if not new_items and not new_gallery and images_cached == 0 and images_compressed == 0 and pruned == 0 and not args.touch:
        print("[Sync] Новых записей и фото не найдено — data/news-feed.js актуален.")
        return 0

    feed["items"] = final_items
    feed["gallery"] = final_gallery

    now_chita = dt.datetime.now(CHITA_TZ)
    feed["updatedAt"] = now_chita.isoformat(timespec="seconds")
    feed["updatedLabel"] = format_ru_date(now_chita.date())
    save_feed(feed)

    print(
        f"[Sync] Обновлён data/news-feed.js: новостей={len(final_items)} (+{len(new_items)}), "
        f"фотолента={len(final_gallery)} (+{len(new_gallery)}), "
        f"скачано={images_cached}, сжато={images_compressed}, удалено старых={pruned}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
