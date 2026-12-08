"""Interactive & scripted setup tool for the single local secret administrator."""

import argparse
import getpass
import os
from pathlib import Path
import sys

if __package__ in (None, ''):
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from server.db import CabinetDB


def _configure_stdio():
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    if hasattr(sys.stderr, 'reconfigure'):
        sys.stderr.reconfigure(encoding='utf-8', errors='replace')


def _prompt_password():
    while True:
        try:
            pw1 = getpass.getpass('Пароль администратора (не менее 8 символов, ввод скрыт): ')
            pw2 = getpass.getpass('Повторите пароль: ')
        except Exception:
            pw1 = input('Пароль администратора (не менее 8 символов): ').strip()
            pw2 = input('Повторите пароль: ').strip()
        if pw1 != pw2:
            print('[Ошибка] Пароли не совпадают. Попробуйте снова.\n')
            continue
        if len(pw1) < 8:
            print('[Ошибка] Пароль должен содержать минимум 8 символов.\n')
            continue
        return pw1


def main(argv=None):
    _configure_stdio()
    parser = argparse.ArgumentParser(
        description='Создание или обновление единственного локального администратора ЛК'
    )
    parser.add_argument('--email', default='')
    parser.add_argument('--name', default='')
    parser.add_argument('--department', default='Горная академия ЗабГУ')
    parser.add_argument('--password-env', default='')
    parser.add_argument('--purge-demo', action='store_true')
    parser.add_argument('--db', default=os.environ.get('GA_DB_PATH', ''))
    args = parser.parse_args(argv)

    db = CabinetDB(db_path=args.db or None)
    interactive = not (args.email and args.password_env)

    if interactive:
        print('===============================================================')
        print('  Настройка секретного администратора Личного кабинета')
        print(f'  База данных: {db.db_path}')
        print('  Учётные данные сохраняются ТОЛЬКО локально (в .gitignore).')
        print('===============================================================')

    email = args.email.strip()
    if not email:
        email = input('Email администратора: ').strip()

    full_name = args.name.strip()
    if not full_name:
        if interactive:
            entered_name = input('ФИО или имя администратора [Администратор портала]: ').strip()
            full_name = entered_name or 'Администратор портала'
        else:
            full_name = 'Администратор портала'

    if args.password_env:
        password = os.environ.get(args.password_env, '')
        if not password:
            print(f'[Ошибка] Переменная окружения {args.password_env} пуста.', file=sys.stderr)
            return 1
    else:
        password = _prompt_password()

    purge_demo = bool(args.purge_demo)
    legacy_emails = db.list_legacy_demo_emails()
    if interactive and legacy_emails and not purge_demo:
        print(f'\nНайдены старые демо-аккаунты: {", ".join(legacy_emails)}')
        ans = input('Удалить старые тестовые аккаунты из базы? [Д/н]: ').strip().lower()
        purge_demo = ans in ('', 'д', 'да', 'y', 'yes')

    try:
        user, purged_count = db.upsert_admin_account(
            email=email,
            password=password,
            full_name=full_name,
            department=args.department,
            purge_demo_accounts=purge_demo,
        )
    except ValueError as exc:
        print(f'[Ошибка] {exc}', file=sys.stderr)
        return 1

    print('\n[Готово] Главный администратор сохранён локально:')
    print(f'  Email: {user["email"]}')
    print(f'  Имя:   {user["full_name"]}')
    print(f'  Роль:  {user["role"]}')
    if purged_count:
        print(f'  Удалено старых *@test.local аккаунтов: {purged_count}')
    print('  Пароль сохранён в виде солёного scrypt-хэша в локальной базе SQLite.')
    print('  В GitHub ни логин, ни пароль не попадают.')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
