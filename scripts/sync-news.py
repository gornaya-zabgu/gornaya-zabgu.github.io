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
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FEED_PATH = ROOT / "data" / "news-feed.js"
IMG_DIR = ROOT / "assets" / "img" / "news"
FEED_PREFIX = "window.GA_NEWS_FEED = "
MAX_ITEMS = 15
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
    r"(горн(?:ая|ой|ую|ый|ого|ое|ых|ым|ом|як|оруд|одоб)|мосг|недропольз|рудник|карьер|"
    r"маркшейд|обогащен|геолог|удокан|быстрин|ппгхо|росатом\s*недр|хиагд|мангазе|"
    r"case-in|металлы\s+будущ|минеральн(?:ое|ого)\s+сырь|авдеев|шумилов)",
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
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def http_get_utf8(url: str, timeout: int = 20) -> str:
    return http_get_bytes(url, timeout=timeout).decode("utf-8", errors="replace")


def load_feed() -> dict:
    if not FEED_PATH.exists():
        return {"updatedAt": "", "updatedLabel": "", "sources": ["vk.com/mosg_mining", "zabgu.ru"], "items": []}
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
    return data


def save_feed(feed: dict) -> None:
    FEED_PATH.parent.mkdir(parents=True, exist_ok=True)
    payload = FEED_PREFIX + json.dumps(feed, ensure_ascii=False, indent=2) + ";\n"
    FEED_PATH.write_text(payload, encoding="utf-8")


def fetch_vk_items(existing_keys: set[str]) -> list[dict]:
    token = os.environ.get("VK_SERVICE_TOKEN", "").strip()
    if not token:
        print("[VK] Токен VK_SERVICE_TOKEN не задан — пропуск синхронизации ВКонтакте.")
        return []

    params = urllib.parse.urlencode(
        {"domain": VK_DOMAIN, "count": 15, "v": "5.199", "access_token": token}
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

    items = []
    for post in payload.get("response", {}).get("items", []):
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

        photo_url = None
        for att in attachments:
            if att.get("type") == "photo":
                sizes = att.get("photo", {}).get("sizes") or []
                preferred = [s for s in sizes if (s.get("width") or 0) <= 1280]
                chosen = max(preferred or sizes, key=lambda s: s.get("width") or 0, default=None)
                if chosen and chosen.get("url"):
                    photo_url = chosen["url"]
                    break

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
        if re.search(r"(©|ЗабГУ|Версия для слабовидящих|Поделиться|Все новости|Приёмная комиссия)", txt):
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

            raw_title = strip_html(m_head.group(1))
            if not MINING_RE.search(f"{raw_title} {key}"):
                continue

            seen_batch.add(key)
            day_num = int(m_day.group(1))
            mon_abbr = m_day.group(2).upper()
            year_num = int(m_year.group(1))
            mon_num = ZABGU_MONTHS.get(mon_abbr)
            if not mon_num:
                continue

            post_date = dt.date(year_num, mon_num, day_num)
            img_url = "assets/img/corpus-hall-ga.jpg"
            if m_img:
                img_rel = html.unescape(m_img.group(1)).strip()
                img_url = urllib.parse.urljoin(f"{ZABGU_BASE}/php/", img_rel)

            full_title, summary, details = fetch_zabgu_detail(full_url, raw_title)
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


def download_item_image(item: dict) -> bool:
    img = item.get("image") or {}
    src = (img.get("src") or "").strip()
    if not (src.startswith("http://") or src.startswith("https://")):
        return False

    ext = ".jpg"
    parsed_path = urllib.parse.urlparse(src).path.lower()
    if parsed_path.endswith(".png"):
        ext = ".png"
    elif parsed_path.endswith(".webp"):
        ext = ".webp"

    IMG_DIR.mkdir(parents=True, exist_ok=True)
    target = IMG_DIR / f"{item['id']}{ext}"
    try:
        raw_bytes = http_get_bytes(src, timeout=25)
        if len(raw_bytes) < 1000:
            return False
        target.write_bytes(raw_bytes)
        img["fallbackSrc"] = src
        img["src"] = f"assets/img/news/{target.name}"
        return True
    except Exception as exc:
        print(f"[IMG] Не удалось скачать картинку для {item['id']}: {exc}", file=sys.stderr)
        return False


def main() -> int:
    parser = argparse.ArgumentParser(description="Sync ЗабГУ & МОСГ news feed into data/news-feed.js")
    parser.add_argument("--download-images", action="store_true", help="Cache remote news images under assets/img/news/")
    parser.add_argument("--touch", action="store_true", help="Update timestamp even when no new articles were added")
    args = parser.parse_args()

    feed = load_feed()
    existing_items: list[dict] = list(feed.get("items") or [])
    existing_keys = {canonical_key(item.get("sourceUrl", "")) for item in existing_items}

    new_items = fetch_vk_items(existing_keys) + fetch_zabgu_items(existing_keys)

    images_cached = 0
    if args.download_images:
        for item in new_items + existing_items:
            if download_item_image(item):
                images_cached += 1

    if not new_items and images_cached == 0 and not args.touch:
        print("[Sync] Новых записей не найдено — data/news-feed.js актуален.")
        return 0

    merged = new_items + existing_items
    merged.sort(key=lambda x: (x.get("isoDate", ""), x.get("id", "")), reverse=True)
    feed["items"] = merged[:MAX_ITEMS]

    now_chita = dt.datetime.now(CHITA_TZ)
    feed["updatedAt"] = now_chita.isoformat(timespec="seconds")
    feed["updatedLabel"] = format_ru_date(now_chita.date())
    save_feed(feed)

    print(f"[Sync] Обновлён data/news-feed.js: всего={len(feed['items'])}, новых={len(new_items)}, скачано фото={images_cached}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
