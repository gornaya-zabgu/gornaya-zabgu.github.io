"""Unit tests for scripts/sync-news.py (6-photo VK gallery, compression, pruning)."""

import importlib.util
import json
from pathlib import Path
import struct
import sys
import tempfile
import unittest
from unittest import mock

REPO_ROOT = Path(__file__).resolve().parent.parent
SYNC_SCRIPT_PATH = REPO_ROOT / 'scripts' / 'sync-news.py'


def _load_sync_module():
    spec = importlib.util.spec_from_file_location('sync_news_mod', SYNC_SCRIPT_PATH)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def _make_patterned_bmp(width: int, height: int) -> bytes:
    """Create a valid uncompressed 24-bit BMP image in pure Python."""
    row_stride = (width * 3 + 3) & ~3
    pad = b'\x00' * (row_stride - width * 3)
    block_a = bytearray()
    block_b = bytearray()
    for x in range(width):
        if (x // 48) % 2 == 0:
            block_a.extend((40, 110, 15))
            block_b.extend((210, 235, 225))
        else:
            block_a.extend((180, 130, 60))
            block_b.extend((65, 95, 145))
    row_a = bytes(block_a) + pad
    row_b = bytes(block_b) + pad
    band_a = row_a * 40
    band_b = row_b * 40
    pixel_rows = bytearray()
    y = 0
    while y < height:
        chunk = min(40, height - y)
        src_row = row_a if ((y // 40) % 2 == 0) else row_b
        if chunk == 40:
            pixel_rows.extend(band_a if ((y // 40) % 2 == 0) else band_b)
        else:
            pixel_rows.extend(src_row * chunk)
        y += chunk

    pixel_bytes = bytes(pixel_rows)
    file_size = 54 + len(pixel_bytes)
    file_hdr = struct.pack('<2sIHHI', b'BM', file_size, 0, 0, 54)
    dib_hdr = struct.pack('<IiiHHIIiiII', 40, width, height, 1, 24, 0, len(pixel_bytes), 2835, 2835, 0, 0)
    return file_hdr + dib_hdr + pixel_bytes


class SyncNewsTests(unittest.TestCase):
    def setUp(self):
        self.sn = _load_sync_module()
        self.tmpdir = tempfile.TemporaryDirectory()
        self.root = Path(self.tmpdir.name)
        self.feed_path = self.root / 'data' / 'news-feed.js'
        self.img_dir = self.root / 'assets' / 'img' / 'news'
        self.gal_dir = self.root / 'assets' / 'img' / 'gallery'
        self.img_dir.mkdir(parents=True, exist_ok=True)
        self.gal_dir.mkdir(parents=True, exist_ok=True)

        self._orig_paths = (
            self.sn.ROOT,
            self.sn.FEED_PATH,
            self.sn.IMG_DIR,
            self.sn.GALLERY_DIR,
        )
        self.sn.ROOT = self.root
        self.sn.FEED_PATH = self.feed_path
        self.sn.IMG_DIR = self.img_dir
        self.sn.GALLERY_DIR = self.gal_dir

    def tearDown(self):
        self.sn.ROOT, self.sn.FEED_PATH, self.sn.IMG_DIR, self.sn.GALLERY_DIR = self._orig_paths
        self.tmpdir.cleanup()

    def test_build_vk_gallery_filters_ads_no_photo_and_keeps_one_per_post(self):
        posts = [
            {
                'id': 5001,
                'date': 1764000000,
                'marked_as_ads': 1,
                'text': 'Реклама курса',
                'attachments': [{'type': 'photo', 'photo': {'sizes': [{'width': 800, 'url': 'https://example.org/ad.jpg'}]}}],
            },
            {
                'id': 5002,
                'date': 1764000100,
                'text': 'Текстовый анонс без картинок, минимум 25 символов длиной.',
                'attachments': [],
            },
            {
                'id': 5003,
                'date': 1764000200,
                'text': '⚡ Спартакиада Горной академии по волейболу!\nПобеда команды факультета.',
                'attachments': [
                    {
                        'type': 'photo',
                        'photo': {
                            'sizes': [
                                {'width': 320, 'url': 'https://example.org/320.jpg'},
                                {'width': 960, 'url': 'https://example.org/960.jpg'},
                                {'width': 2560, 'url': 'https://example.org/2560.jpg'},
                            ]
                        },
                    },
                    {
                        'type': 'photo',
                        'photo': {'sizes': [{'width': 800, 'url': 'https://example.org/second.jpg'}]},
                    },
                ],
            },
            {
                'id': 5004,
                'date': 1764000300,
                'text': '',
                'copy_history': [
                    {
                        'text': 'Концерт Хора Горной академии на главной сцене',
                        'attachments': [{'type': 'photo', 'photo': {'sizes': [{'width': 1024, 'url': 'https://example.org/choir.jpg'}]}}],
                    }
                ],
            },
        ]

        items = self.sn.build_vk_gallery_items(posts, set())
        self.assertEqual(len(items), 2)
        by_id = {x['id']: x for x in items}
        self.assertNotIn('gal-vk-5001', by_id)
        self.assertNotIn('gal-vk-5002', by_id)
        self.assertEqual(by_id['gal-vk-5003']['src'], 'https://example.org/960.jpg')
        self.assertEqual(by_id['gal-vk-5003']['category'], 'Спорт')
        self.assertEqual(by_id['gal-vk-5004']['src'], 'https://example.org/choir.jpg')
        self.assertEqual(by_id['gal-vk-5004']['category'], 'Творчество и Хор')

    def test_compress_image_bytes_downscales_wide_image_to_jpg(self):
        bmp = _make_patterned_bmp(1600, 1000)
        out_bytes, ext = self.sn.compress_image_bytes(bmp, max_width=960, quality=78)
        self.assertEqual(ext, '.jpg')
        self.assertTrue(out_bytes.startswith(b'\xff\xd8'))
        self.assertLess(len(out_bytes), len(bmp) // 10)
        self.assertGreaterEqual(len(out_bytes), 1000)

    def test_prune_removes_displaced_gallery_and_news_files_safely(self):
        root_hero = self.root / 'assets' / 'img' / 'keep-hero.jpg'
        root_hero.write_bytes(b'hero-image-bytes')

        # Attempting to prune parent assets/img root must refuse
        self.assertEqual(self.sn.prune_unused_images(self.root / 'assets' / 'img', set()), 0)
        self.assertTrue(root_hero.exists())

        # Seed existing feed with 6 older gallery items & 1 displaced news item
        old_gal = []
        for idx in range(100, 106):
            fpath = self.gal_dir / f'gal-vk-{idx}.jpg'
            fpath.write_bytes(b'old-gal')
            old_gal.append({
                'id': f'gal-vk-{idx}',
                'isoDate': f'2026-10-{idx - 90:02d}',
                'date': f'{idx - 90} октября 2026',
                'category': 'Спорт',
                'title': f'Событие {idx}',
                'sourceLabel': 'ВКонтакте · МОСГ',
                'sourceUrl': f'https://vk.com/wall-106344971_{idx}',
                'src': f'assets/img/gallery/gal-vk-{idx}.jpg',
                'fallbackSrc': f'https://example.org/{idx}.jpg',
                'objectPosition': '50% 28%',
                'alt': f'Событие {idx}',
            })

        displaced_news_img = self.img_dir / 'vk-old-90.jpg'
        kept_news_img = self.img_dir / 'vk-keep-99.jpg'
        displaced_news_img.write_bytes(b'old-news')
        kept_news_img.write_bytes(b'keep-news')

        existing_news = [
            {
                'id': f'vk-keep-{n}',
                'isoDate': f'2026-11-{n:02d}' if n <= 15 else '2026-11-15',
                'date': '15 ноября 2026',
                'category': 'Студенты',
                'title': f'Новость {n}',
                'summary': 'Описание новости',
                'details': 'Подробности новости',
                'image': {
                    'src': 'assets/img/news/vk-keep-99.jpg' if n == 15 else 'assets/img/corpus-hall-ga.jpg',
                    'fallbackSrc': 'assets/img/corpus-hall-ga.jpg',
                    'alt': f'Новость {n}',
                },
                'sourceLabel': 'МОСГ ВК',
                'sourceUrl': f'https://vk.com/wall-106344971_{900 + n}',
            }
            for n in range(1, 16)
        ]
        # Replace oldest news entry with displaced img so a single newer item evicts it
        existing_news[0]['isoDate'] = '2026-10-01'
        existing_news[0]['image']['src'] = 'assets/img/news/vk-old-90.jpg'

        self.sn.save_feed({'updatedAt': '', 'updatedLabel': '', 'sources': ['vk.com/mosg_mining'], 'items': existing_news, 'gallery': old_gal})

        new_posts = [
            {
                'id': 200,
                'date': 1797000000,
                'text': 'Новейшее событие в Горной академии с фотографией для всех студентов!',
                'attachments': [{'type': 'photo', 'photo': {'sizes': [{'width': 800, 'url': 'https://example.org/200.jpg'}]}}],
            },
            {
                'id': 201,
                'date': 1797001000,
                'text': 'Ещё одна свежая фотография из корпуса на Кастринской улице.',
                'attachments': [{'type': 'photo', 'photo': {'sizes': [{'width': 800, 'url': 'https://example.org/201.jpg'}]}}],
            },
        ]

        def _fake_dl_item(item):
            src = (item.get('image') or {}).get('src', '')
            if not src.startswith(('http://', 'https://')):
                return False
            target = self.img_dir / f"{item['id']}.jpg"
            target.write_bytes(b'new-img')
            item['image']['src'] = f"assets/img/news/{target.name}"
            return True

        def _fake_dl_gal(item):
            src = item.get('src', '')
            if not src.startswith(('http://', 'https://')):
                return False
            target = self.gal_dir / f"{item['id']}.jpg"
            target.write_bytes(b'new-gal')
            item['src'] = f"assets/img/gallery/{target.name}"
            return True

        with mock.patch.object(self.sn, 'fetch_vk_wall_posts', return_value=new_posts), \
             mock.patch.object(self.sn, 'fetch_zabgu_items', return_value=[]), \
             mock.patch.object(self.sn, 'download_item_image', side_effect=_fake_dl_item), \
             mock.patch.object(self.sn, 'download_gallery_image', side_effect=_fake_dl_gal), \
             mock.patch.object(sys, 'argv', ['sync-news.py', '--download-images']):
            rc = self.sn.main()

        self.assertEqual(rc, 0)
        saved = self.sn.load_feed()
        self.assertEqual(len(saved['gallery']), 6)
        self.assertEqual(len(saved['items']), 15)
        self.assertTrue((self.gal_dir / 'gal-vk-200.jpg').exists())
        self.assertTrue((self.gal_dir / 'gal-vk-201.jpg').exists())
        # Oldest 2 gallery photos (100, 101) should have been pruned
        self.assertFalse((self.gal_dir / 'gal-vk-100.jpg').exists())
        self.assertFalse((self.gal_dir / 'gal-vk-101.jpg').exists())
        self.assertTrue((self.gal_dir / 'gal-vk-105.jpg').exists())
        # Displaced news image removed, kept image preserved, root image untouched
        self.assertFalse(displaced_news_img.exists())
        self.assertTrue(kept_news_img.exists())
        self.assertTrue(root_hero.exists())

    def test_empty_vk_response_keeps_existing_gallery_intact(self):
        sample_gal = []
        for idx in range(1, 7):
            f = self.gal_dir / f'gal-vk-{idx}.jpg'
            f.write_bytes(b'cached-gal')
            sample_gal.append({
                'id': f'gal-vk-{idx}',
                'isoDate': f'2026-11-0{idx}',
                'date': f'{idx} ноября 2026',
                'category': 'Спорт',
                'title': f'Кадр {idx}',
                'sourceLabel': 'ВКонтакте · МОСГ',
                'sourceUrl': f'https://vk.com/wall-106344971_{idx}',
                'src': f'assets/img/gallery/gal-vk-{idx}.jpg',
                'fallbackSrc': f'https://example.org/{idx}.jpg',
                'objectPosition': '50% 28%',
                'alt': f'Кадр {idx}',
            })
        self.sn.save_feed({'updatedAt': '', 'updatedLabel': '', 'sources': ['vk.com/mosg_mining'], 'items': [], 'gallery': sample_gal})

        with mock.patch.object(self.sn, 'fetch_vk_wall_posts', return_value=[]), \
             mock.patch.object(self.sn, 'fetch_zabgu_items', return_value=[]), \
             mock.patch.object(sys, 'argv', ['sync-news.py', '--download-images']):
            rc = self.sn.main()

        self.assertEqual(rc, 0)
        saved = self.sn.load_feed()
        self.assertEqual(len(saved['gallery']), 6)
        for idx in range(1, 7):
            self.assertTrue((self.gal_dir / f'gal-vk-{idx}.jpg').exists())


if __name__ == '__main__':
    unittest.main()
