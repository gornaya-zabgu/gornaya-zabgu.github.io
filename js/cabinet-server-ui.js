/* =========================================================
   Горная академия ЗабГУ — Серверный Личный кабинет (SPA UI)
   Работает через локальный Python + SQLite сервер (XMLHttpRequest).
   На GitHub Pages и file:// не активируется (GA_SERVER_MODE = false).
   ========================================================= */

(function () {
  'use strict';

  var ROLE_LABELS = {
    student: 'Студент',
    teacher: 'Преподаватель / деканат',
    mosg: 'Активист / МОСГ',
    admin: 'Администратор'
  };

  var ACH_CATEGORIES = {
    study: 'Учёба',
    science: 'Наука',
    sport: 'Спорт',
    culture: 'Творчество и культура',
    social: 'Общественная / МОСГ'
  };

  var CERT_STATUS_META = {
    submitted: { label: 'Подана', cls: 'warn' },
    in_progress: { label: 'В работе (09-413)', cls: 'info' },
    ready: { label: 'Готова к выдаче', cls: 'ok' },
    issued: { label: 'Выдана', cls: 'muted' },
    rejected: { label: 'Отклонена', cls: 'err' },
    cancelled: { label: 'Отменена студентом', cls: 'muted' }
  };

  var CERT_TYPES = [
    'Справка об обучении (стандартная)',
    'Справка для военкомата (приложение №4)',
    'Справка о размере стипендии / доходах',
    'Выписка из зачётной ведомости',
    'Справка-вызов на учебную сессию'
  ];

  var DAY_NAMES = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'];

  var state = {
    initialized: false,
    loadingAuth: true,
    hasAdmin: true,
    user: null,
    authMode: 'login',
    authError: '',
    authBusy: false,
    tab: 'schedule',
    loginForm: { email: '', password: '' },
    regForm: {
      email: '',
      password: '',
      full_name: '',
      study_group: 'ОГР-23-1',
      department: 'Горная академия ЗабГУ',
      phone: ''
    },
    schedule: {
      group: 'ОГР-23-1',
      dayFilter: 'all',
      lessons: [],
      sync_meta: null,
      available_groups: ['ОГР-23-1', 'ГТИ-23'],
      loading: false,
      syncing: false,
      notice: '',
      importOpen: false,
      importGroup: 'ОГР-23-1',
      importCsv: ''
    },
    portfolio: {
      items: [],
      loading: false,
      filter: 'all',
      form: {
        title: '',
        category: 'study',
        event_date: '2026-12-08',
        level: 'Университетский',
        points: '10',
        document_ref: '',
        description: ''
      }
    },
    certificates: {
      items: [],
      loading: false,
      form: {
        cert_type: CERT_TYPES[0],
        copies: '1',
        delivery_method: 'Кабинет 09-413',
        purpose: ''
      },
      draftStatuses: {},
      draftComments: {}
    },
    profileForm: {
      full_name: '',
      study_group: '',
      department: '',
      phone: '',
      saving: false
    },
    passwordForm: {
      current_password: '',
      new_password: '',
      saving: false
    },
    admin: {
      users: [],
      loading: false,
      roleFilter: 'all',
      draftRoles: {},
      draftActive: {},
      draftPasswords: {},
      showCreate: false,
      newUser: {
        email: '',
        password: '',
        full_name: '',
        role: 'teacher',
        study_group: '',
        department: '',
        position_title: '',
        phone: ''
      }
    }
  };

  var apiRef = null;

  function esc(val) {
    if (window.GA_RENDER && typeof window.GA_RENDER.esc === 'function') {
      return window.GA_RENDER.esc(val);
    }
    return String(val === null || val === undefined ? '' : val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function apiRequest(method, url, body, cb) {
    var xhr = new XMLHttpRequest();
    xhr.open(method, url, true);
    xhr.withCredentials = true;
    if (method !== 'GET' && method !== 'HEAD') {
      xhr.setRequestHeader('X-Requested-With', 'GA-Cabinet');
    }
    if (body !== null && body !== undefined) {
      xhr.setRequestHeader('Content-Type', 'application/json; charset=utf-8');
    }
    xhr.onreadystatechange = function () {
      if (xhr.readyState !== 4) return;
      var parsed = null;
      if (xhr.responseText) {
        try {
          parsed = JSON.parse(xhr.responseText);
        } catch (err) {
          parsed = null;
        }
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        cb(null, parsed || {}, xhr.status);
      } else {
        var msg = (parsed && parsed.error) ? parsed.error : ('Ошибка сервера (HTTP ' + xhr.status + ')');
        cb(msg, parsed || {}, xhr.status);
      }
    };
    xhr.onerror = function () {
      cb('Нет связи с локальным сервером ЛК.', null, 0);
    };
    xhr.send(body !== null && body !== undefined ? JSON.stringify(body) : null);
  }

  function formatIso(iso) {
    if (!iso) return '—';
    return String(iso).replace('T', ' ').replace('+00:00', ' UTC').slice(0, 19);
  }

  function applyAuthenticatedUser(user) {
    state.user = user || null;
    if (user) {
      var group = user.study_group || state.schedule.group || 'ОГР-23-1';
      state.schedule.group = group;
      state.schedule.importGroup = group;
      state.profileForm.full_name = user.full_name || '';
      state.profileForm.study_group = user.study_group || '';
      state.profileForm.department = user.department || '';
      state.profileForm.phone = user.phone || '';
      if (state.tab === 'admin' && user.role !== 'admin') {
        state.tab = 'schedule';
      }
    } else {
      state.tab = 'schedule';
      state.schedule.lessons = [];
      state.portfolio.items = [];
      state.certificates.items = [];
      state.admin.users = [];
    }
    syncHeaderBtn(window.location.hash === '#cabinet' ? 'cabinet' : '');
  }

  function refreshAllModules() {
    if (!state.user) return;
    loadSchedule(state.schedule.group);
    loadPortfolio();
    loadCertificates();
    if (state.user.role === 'admin') {
      loadAdminUsers();
    }
  }

  function rerenderIfVisible() {
    if (!apiRef) return;
    var hash = (window.location.hash || '').replace('#', '');
    if (hash === 'cabinet') {
      apiRef.render();
    }
  }

  function loadSchedule(groupName) {
    if (!state.user) return;
    var grp = (groupName || state.schedule.group || 'ОГР-23-1').trim().toUpperCase();
    state.schedule.group = grp;
    state.schedule.loading = true;
    apiRequest('GET', '/api/schedule?group=' + encodeURIComponent(grp), null, function (err, data) {
      state.schedule.loading = false;
      if (!err && data) {
        state.schedule.lessons = data.lessons || [];
        state.schedule.sync_meta = data.sync_meta || null;
        if (data.available_groups && data.available_groups.length) {
          state.schedule.available_groups = data.available_groups;
        }
      }
      rerenderIfVisible();
    });
  }

  function loadPortfolio() {
    if (!state.user) return;
    state.portfolio.loading = true;
    var qs = '';
    if (state.user.role !== 'student' && state.portfolio.filter !== 'all') {
      qs = '?verified=' + (state.portfolio.filter === 'verified' ? '1' : '0');
    }
    apiRequest('GET', '/api/achievements' + qs, null, function (err, data) {
      state.portfolio.loading = false;
      if (!err && data) {
        state.portfolio.items = data.achievements || [];
      }
      rerenderIfVisible();
    });
  }

  function loadCertificates() {
    if (!state.user) return;
    state.certificates.loading = true;
    apiRequest('GET', '/api/certificates', null, function (err, data) {
      state.certificates.loading = false;
      if (!err && data) {
        state.certificates.items = data.certificates || [];
        state.certificates.items.forEach(function (c) {
          if (!(c.id in state.certificates.draftStatuses)) {
            state.certificates.draftStatuses[c.id] = c.status;
          }
          if (!(c.id in state.certificates.draftComments)) {
            state.certificates.draftComments[c.id] = c.dean_comment || '';
          }
        });
      }
      rerenderIfVisible();
    });
  }

  function loadAdminUsers() {
    if (!state.user || state.user.role !== 'admin') return;
    state.admin.loading = true;
    var qs = state.admin.roleFilter !== 'all' ? ('?role=' + encodeURIComponent(state.admin.roleFilter)) : '';
    apiRequest('GET', '/api/admin/users' + qs, null, function (err, data) {
      state.admin.loading = false;
      if (!err && data) {
        state.admin.users = data.users || [];
        state.admin.users.forEach(function (u) {
          state.admin.draftRoles[u.id] = u.role;
          state.admin.draftActive[u.id] = Boolean(u.is_active);
          state.admin.draftPasswords[u.id] = '';
        });
      }
      rerenderIfVisible();
    });
  }

  function init(api) {
    apiRef = api;
    if (state.initialized) return;
    state.initialized = true;
    state.loadingAuth = true;
    apiRequest('GET', '/api/auth/me', null, function (err, data) {
      state.loadingAuth = false;
      state.hasAdmin = (data && typeof data.has_admin === 'boolean') ? data.has_admin : true;
      if (!err && data && data.authenticated && data.user) {
        applyAuthenticatedUser(data.user);
        refreshAllModules();
      } else {
        applyAuthenticatedUser(null);
      }
      syncHeaderBtn((window.location.hash || '').replace('#', ''));
      rerenderIfVisible();
    });
  }

  function syncHeaderBtn(route) {
    var btn = document.getElementById('btn-account');
    if (!btn) return;
    btn.classList.toggle('is-active', route === 'cabinet');
    var labelEl = btn.querySelector('.cab-srv-btn-label') || btn.querySelector('span:last-of-type');
    var text = 'Вход в ЛК';
    if (state.user) {
      text = String(state.user.full_name || 'Кабинет').split(' ')[0];
      btn.setAttribute('title', 'Личный кабинет: ' + state.user.full_name);
      btn.setAttribute('aria-label', 'Личный кабинет: ' + state.user.full_name);
    } else {
      btn.setAttribute('title', 'Личный кабинет (тестовый сервер)');
      btn.setAttribute('aria-label', 'Вход в Личный кабинет');
    }
    if (labelEl) {
      labelEl.classList.add('cab-srv-btn-label');
      labelEl.textContent = text;
    } else {
      var span = document.createElement('span');
      span.className = 'cab-srv-btn-label';
      span.textContent = text;
      btn.appendChild(span);
    }
  }

  /* =========================================================
     Rendering helpers
     ========================================================= */

  function renderAuthScreen() {
    var setupNotice = !state.hasAdmin
      ? '<div class="cab-srv-alert is-info"><strong>Первичная настройка:</strong> главный администратор ещё не создан. На компьютере с сервером запустите <code>create-admin.bat</code> и задайте логин/пароль.</div>'
      : '';

    var loginPane =
      '<form class="cab-form-card panel cab-srv-auth-card" data-srv-form="login">' +
      '  <div class="cab-form-title">Вход в Личный кабинет</div>' +
      '  <p class="cab-srv-muted">Введите email и пароль, выданные администратором или полученные при регистрации студента.</p>' +
      '  <div class="cab-field">' +
      '    <label for="srv-login-email">Email</label>' +
      '    <input id="srv-login-email" type="email" required autocomplete="username" data-srv-bind="loginForm.email" value="' + esc(state.loginForm.email) + '" placeholder="email@example.ru">' +
      '  </div>' +
      '  <div class="cab-field">' +
      '    <label for="srv-login-pass">Пароль</label>' +
      '    <input id="srv-login-pass" type="password" required autocomplete="current-password" data-srv-bind="loginForm.password" value="' + esc(state.loginForm.password) + '" placeholder="Введите пароль">' +
      '  </div>' +
      (state.authError ? '<div class="cab-srv-alert is-err">' + esc(state.authError) + '</div>' : '') +
      '  <div class="cab-srv-actions-row">' +
      '    <button type="submit" class="btn btn-primary"' + (state.authBusy ? ' disabled' : '') + '>' + (state.authBusy ? 'Вход...' : 'Войти в кабинет') + '</button>' +
      '  </div>' +
      '</form>';

    var regPane =
      '<form class="cab-form-card panel cab-srv-auth-card" data-srv-form="register">' +
      '  <div class="cab-form-title">Самостоятельная регистрация студента</div>' +
      '  <p class="cab-srv-muted">Новым аккаунтам автоматически присваивается роль «Студент». Роли деканата и МОСГ назначает администратор.</p>' +
      '  <div class="cab-form-row">' +
      '    <div class="cab-field">' +
      '      <label for="srv-reg-name">ФИО полностью *</label>' +
      '      <input id="srv-reg-name" type="text" required data-srv-bind="regForm.full_name" value="' + esc(state.regForm.full_name) + '" placeholder="Иванов Иван Иванович">' +
      '    </div>' +
      '    <div class="cab-field">' +
      '      <label for="srv-reg-group">Учебная группа</label>' +
      '      <input id="srv-reg-group" type="text" data-srv-bind="regForm.study_group" value="' + esc(state.regForm.study_group) + '" placeholder="ОГР-23-1">' +
      '    </div>' +
      '  </div>' +
      '  <div class="cab-form-row">' +
      '    <div class="cab-field">' +
      '      <label for="srv-reg-email">Email *</label>' +
      '      <input id="srv-reg-email" type="email" required data-srv-bind="regForm.email" value="' + esc(state.regForm.email) + '" placeholder="student@example.ru">' +
      '    </div>' +
      '    <div class="cab-field">' +
      '      <label for="srv-reg-pass">Пароль (от 6 символов) *</label>' +
      '      <input id="srv-reg-pass" type="password" required minlength="6" data-srv-bind="regForm.password" value="' + esc(state.regForm.password) + '" placeholder="Придумайте пароль">' +
      '    </div>' +
      '  </div>' +
      '  <div class="cab-form-row">' +
      '    <div class="cab-field">' +
      '      <label for="srv-reg-dept">Кафедра / направление</label>' +
      '      <input id="srv-reg-dept" type="text" data-srv-bind="regForm.department" value="' + esc(state.regForm.department) + '">' +
      '    </div>' +
      '    <div class="cab-field">' +
      '      <label for="srv-reg-phone">Телефон (для справок)</label>' +
      '      <input id="srv-reg-phone" type="text" data-srv-bind="regForm.phone" value="' + esc(state.regForm.phone) + '" placeholder="+7 (900) 000-00-00">' +
      '    </div>' +
      '  </div>' +
      (state.authError ? '<div class="cab-srv-alert is-err">' + esc(state.authError) + '</div>' : '') +
      '  <div class="cab-srv-actions-row">' +
      '    <button type="submit" class="btn btn-primary"' + (state.authBusy ? ' disabled' : '') + '>' + (state.authBusy ? 'Регистрация...' : 'Создать аккаунт студента') + '</button>' +
      '  </div>' +
      '</form>';

    return (
      '<section class="page-hero">' +
      '  <div class="container">' +
      '    <div class="breadcrumbs"><a href="#home" data-route-link="home">Главная</a> <span>/</span> <span>Личный кабинет</span></div>' +
      '    <span class="eyebrow">Сервер · SQLite</span>' +
      '    <h1>Личный кабинет Горной академии ЗабГУ</h1>' +
      '    <p class="hero-lead">Расписание с zabgu.ru, портфолио достижений ПГАС и онлайн-заказ справок в деканат (каб. 09-413).</p>' +
      '  </div>' +
      '</section>' +
      '<section class="section">' +
      '  <div class="container cab-srv-auth-wrap">' +
      '    <div class="cab-srv-privacy-note panel">' +
      '      <strong>Защита данных:</strong> база данных хранится только на сервере, пароли защищены солёным хэшем <code>scrypt</code>, а сессии работают через <code>HttpOnly</code>-cookie.' +
      '    </div>' +
      setupNotice +
      '    <div class="cab-tabs-bar">' +
      '      <button type="button" class="cab-tab-btn' + (state.authMode === 'login' ? ' is-active' : '') + '" data-srv-action="auth-mode" data-mode="login">Вход</button>' +
      '      <button type="button" class="cab-tab-btn' + (state.authMode === 'register' ? ' is-active' : '') + '" data-srv-action="auth-mode" data-mode="register">Регистрация студента</button>' +
      '    </div>' +
      (state.authMode === 'login' ? loginPane : regPane) +
      '  </div>' +
      '</section>'
    );
  }

  function renderScheduleTab() {
    var s = state.schedule;
    var user = state.user;
    var canImport = user && (user.role === 'teacher' || user.role === 'admin');
    var dayBtns = '<button type="button" class="cab-tab-btn' + (s.dayFilter === 'all' ? ' is-active' : '') + '" data-srv-action="sch-day" data-day="all">Вся неделя</button>';
    DAY_NAMES.forEach(function (name, idx) {
      dayBtns += '<button type="button" class="cab-tab-btn' + (String(s.dayFilter) === String(idx) ? ' is-active' : '') + '" data-srv-action="sch-day" data-day="' + idx + '">' + esc(name) + '</button>';
    });

    var filtered = s.lessons.filter(function (item) {
      return s.dayFilter === 'all' || String(item.day_index) === String(s.dayFilter);
    });

    var lessonsHtml = '';
    if (s.loading) {
      lessonsHtml = '<div class="panel cab-srv-empty">Загрузка расписания...</div>';
    } else if (!filtered.length) {
      lessonsHtml = '<div class="panel cab-srv-empty">Для группы <strong>' + esc(s.group) + '</strong> на выбранный день занятий в кэше нет.</div>';
    } else {
      lessonsHtml = '<div class="cab-srv-list">' + filtered.map(function (ls) {
        return (
          '<article class="cab-lesson-card panel">' +
          '  <div class="cab-lesson-time">' +
          '    <span class="cab-srv-day-tag">' + esc(ls.day_name) + '</span>' +
          '    <strong>' + esc(ls.slot_time) + '</strong>' +
          '  </div>' +
          '  <div class="cab-lesson-body">' +
          '    <div class="cab-lesson-head">' +
          '      <span class="cab-badge">' + esc(ls.lesson_type || 'Занятие') + '</span>' +
          (ls.week_type ? '<span class="cab-srv-week-pill">' + esc(ls.week_type) + '</span>' : '') +
          '    </div>' +
          '    <h4>' + esc(ls.subject) + '</h4>' +
          '    <div class="cab-lesson-meta">' +
          (ls.room ? '<span>Ауд. ' + esc(ls.room) + '</span>' : '') +
          (ls.teacher ? '<span>' + esc(ls.teacher) + '</span>' : '') +
          (ls.subgroup ? '<span>' + esc(ls.subgroup) + '</span>' : '') +
          '    </div>' +
          '  </div>' +
          '</article>'
        );
      }).join('') + '</div>';
    }

    var groupOptions = '';
    var seen = {};
    s.available_groups.concat([s.group]).forEach(function (g) {
      var up = String(g || '').trim().toUpperCase();
      if (!up || seen[up]) return;
      seen[up] = true;
      groupOptions += '<option value="' + esc(up) + '">' + esc(up) + '</option>';
    });

    var metaHtml = s.sync_meta
      ? ('<div class="cab-srv-sync-meta">' +
        '<div><strong>Статус кэша:</strong> ' + esc(s.sync_meta.message) + '</div>' +
        '<div class="cab-srv-muted">Обновлено: ' + esc(formatIso(s.sync_meta.last_synced_at)) + ' · Источник: ' + esc(s.sync_meta.source) + '</div>' +
        '</div>')
      : '<div class="cab-srv-sync-meta"><div class="cab-srv-muted">Кэш для этой группы ещё не загружен. Нажмите «Синхронизировать с zabgu.ru».</div></div>';

    var importBlock = '';
    if (canImport) {
      importBlock =
        '<div class="cab-srv-import-wrap">' +
        '  <button type="button" class="btn btn-outline btn-sm" data-srv-action="toggle-import">' + (s.importOpen ? 'Скрыть импорт деканата' : 'Ручной импорт расписания (деканат CSV/TSV)') + '</button>' +
        (s.importOpen ? (
          '<form class="cab-form-card panel cab-srv-mt" data-srv-form="schedule-import">' +
          '  <div class="cab-form-title">Импорт расписания из таблицы (резерв при блокировке zabgu.ru)</div>' +
          '  <div class="cab-field">' +
          '    <label for="srv-imp-group">Группа</label>' +
          '    <input id="srv-imp-group" type="text" required data-srv-bind="schedule.importGroup" value="' + esc(s.importGroup) + '" placeholder="ОГР-23-1">' +
          '  </div>' +
          '  <div class="cab-field">' +
          '    <label for="srv-imp-csv">Строки (разделитель <code>;</code> или Tab: День;Время;Дисциплина;Тип;Аудитория;Преподаватель)</label>' +
          '    <textarea id="srv-imp-csv" rows="5" required data-srv-bind="schedule.importCsv" placeholder="Понедельник;08:30-10:05;Геотехнология;Лекция;09-401;Доц. Петров А.В.">' + esc(s.importCsv) + '</textarea>' +
          '  </div>' +
          '  <div class="cab-srv-actions-row"><button type="submit" class="btn btn-primary btn-sm">Сохранить расписание группы</button></div>' +
          '</form>'
        ) : '') +
        '</div>';
    }

    return (
      '<div class="cab-srv-module">' +
      '  <div class="panel cab-form-card">' +
      '    <div class="cab-srv-sch-controls">' +
      '      <form class="cab-srv-inline-form" data-srv-form="schedule-load">' +
      '        <div class="cab-field">' +
      '          <label for="srv-sch-group">Учебная группа</label>' +
      '          <input id="srv-sch-group" list="srv-group-list" type="text" data-srv-bind="schedule.group" value="' + esc(s.group) + '" placeholder="Например, ОГР-23-1">' +
      '          <datalist id="srv-group-list">' + groupOptions + '</datalist>' +
      '        </div>' +
      '        <button type="submit" class="btn btn-outline">Показать</button>' +
      '        <button type="button" class="btn btn-primary" data-srv-action="sch-sync"' + (s.syncing ? ' disabled' : '') + '>' + (s.syncing ? 'Синхронизация...' : 'Синхронизировать с zabgu.ru') + '</button>' +
      '        <a href="https://zabgu.ru/schedule" target="_blank" rel="noopener" class="btn btn-outline">Открыть zabgu.ru/schedule ↗</a>' +
      '      </form>' +
      '    </div>' +
      metaHtml +
      (s.notice ? '<div class="cab-srv-alert is-info">' + esc(s.notice) + '</div>' : '') +
      importBlock +
      '  </div>' +
      '  <div class="cab-tabs-bar">' + dayBtns + '</div>' +
      lessonsHtml +
      '</div>'
    );
  }

  function renderPortfolioTab() {
    var p = state.portfolio;
    var user = state.user;
    var canVerify = user && (user.role === 'teacher' || user.role === 'mosg' || user.role === 'admin');
    var verifiedItems = p.items.filter(function (i) { return i.verified; });
    var verifiedPoints = verifiedItems.reduce(function (sum, i) { return sum + Number(i.points || 0); }, 0);
    var pendingCount = p.items.length - verifiedItems.length;

    var catOptions = Object.keys(ACH_CATEGORIES).map(function (key) {
      return '<option value="' + key + '"' + (p.form.category === key ? ' selected' : '') + '>' + esc(ACH_CATEGORIES[key]) + '</option>';
    }).join('');

    var filterBar = canVerify
      ? (
        '<div class="cab-tabs-bar">' +
        '  <button type="button" class="cab-tab-btn' + (p.filter === 'all' ? ' is-active' : '') + '" data-srv-action="ach-filter" data-val="all">Все достижения</button>' +
        '  <button type="button" class="cab-tab-btn' + (p.filter === 'pending' ? ' is-active' : '') + '" data-srv-action="ach-filter" data-val="pending">На проверке</button>' +
        '  <button type="button" class="cab-tab-btn' + (p.filter === 'verified' ? ' is-active' : '') + '" data-srv-action="ach-filter" data-val="verified">Подтверждённые</button>' +
        '</div>'
      )
      : '';

    var cardsHtml = p.loading
      ? '<div class="panel cab-srv-empty">Загрузка портфолио...</div>'
      : (!p.items.length
        ? '<div class="panel cab-srv-empty">Достижений пока нет. Добавьте первое достижение через форму выше.</div>'
        : '<div class="cab-srv-list">' + p.items.map(function (item) {
            var catLabel = ACH_CATEGORIES[item.category] || item.category;
            var statusTag = item.verified
              ? '<span class="cab-srv-badge is-ok">Подтверждено ✓' + (item.verifier_name ? ' (' + esc(item.verifier_name) + ')' : '') + '</span>'
              : '<span class="cab-srv-badge is-warn">На проверке</span>';
            var canDelete = (user.role === 'admin') || (item.user_id === user.id && !item.verified);
            return (
              '<article class="cab-ach-card panel">' +
              '  <div class="cab-ach-head">' +
              '    <div>' +
              '      <span class="cab-badge">' + esc(catLabel) + '</span> ' +
              (item.level ? '<span class="cab-srv-week-pill">' + esc(item.level) + '</span> ' : '') +
              statusTag +
              '    </div>' +
              '    <strong class="cab-srv-points">+' + esc(item.points) + ' балл. ПГАС</strong>' +
              '  </div>' +
              '  <h4>' + esc(item.title) + '</h4>' +
              (canVerify ? '<div class="cab-srv-muted">Студент: <strong>' + esc(item.author_name) + '</strong>' + (item.author_group ? ' · ' + esc(item.author_group) : '') + '</div>' : '') +
              (item.description ? '<p>' + esc(item.description) + '</p>' : '') +
              '  <div class="cab-srv-meta-row">' +
              (item.event_date ? '<span>Дата: ' + esc(item.event_date) + '</span>' : '') +
              (item.document_ref ? '<span>Подтверждение: ' + esc(item.document_ref) + '</span>' : '') +
              '  </div>' +
              '  <div class="cab-srv-actions-row">' +
              (canVerify
                ? ('<button type="button" class="btn ' + (item.verified ? 'btn-outline' : 'btn-primary') + ' btn-sm" data-srv-action="ach-verify" data-id="' + item.id + '" data-next="' + (item.verified ? '0' : '1') + '">' +
                  (item.verified ? 'Снять подтверждение' : 'Подтвердить ✓') + '</button>')
                : '') +
              (canDelete
                ? ('<button type="button" class="btn btn-outline btn-sm" data-srv-action="ach-delete" data-id="' + item.id + '">Удалить</button>')
                : '') +
              '  </div>' +
              '</article>'
            );
          }).join('') + '</div>');

    return (
      '<div class="cab-srv-module">' +
      '  <div class="cab-metrics-row">' +
      '    <div class="panel cab-metric-card"><div class="cab-metric-val">' + esc(p.items.length) + '</div><div class="cab-metric-lbl">Записей в выборке</div></div>' +
      '    <div class="panel cab-metric-card"><div class="cab-metric-val">' + esc(verifiedItems.length) + '</div><div class="cab-metric-lbl">Подтверждено</div></div>' +
      '    <div class="panel cab-metric-card"><div class="cab-metric-val">' + esc(pendingCount) + '</div><div class="cab-metric-lbl">Ожидают проверки</div></div>' +
      '    <div class="panel cab-metric-card"><div class="cab-metric-val">' + esc(verifiedPoints) + '</div><div class="cab-metric-lbl">Подтверждённых баллов ПГАС</div></div>' +
      '  </div>' +
      '  <form class="panel cab-form-card" data-srv-form="ach-create">' +
      '    <div class="cab-form-title">Добавить достижение в портфолио</div>' +
      '    <div class="cab-form-row">' +
      '      <div class="cab-field">' +
      '        <label for="srv-ach-title">Название достижения *</label>' +
      '        <input id="srv-ach-title" type="text" required data-srv-bind="portfolio.form.title" value="' + esc(p.form.title) + '" placeholder="Призёр хакатона / конференции">' +
      '      </div>' +
      '      <div class="cab-field">' +
      '        <label for="srv-ach-cat">Номинация ПГАС</label>' +
      '        <select id="srv-ach-cat" data-srv-bind="portfolio.form.category">' + catOptions + '</select>' +
      '      </div>' +
      '    </div>' +
      '    <div class="cab-form-row cab-srv-row-3">' +
      '      <div class="cab-field">' +
      '        <label for="srv-ach-date">Дата события</label>' +
      '        <input id="srv-ach-date" type="date" data-srv-bind="portfolio.form.event_date" value="' + esc(p.form.event_date) + '">' +
      '      </div>' +
      '      <div class="cab-field">' +
      '        <label for="srv-ach-level">Уровень</label>' +
      '        <input id="srv-ach-level" type="text" data-srv-bind="portfolio.form.level" value="' + esc(p.form.level) + '" placeholder="Всероссийский / Университетский">' +
      '      </div>' +
      '      <div class="cab-field">' +
      '        <label for="srv-ach-pts">Ожидаемые баллы ПГАС</label>' +
      '        <input id="srv-ach-pts" type="number" min="0" max="100" data-srv-bind="portfolio.form.points" value="' + esc(p.form.points) + '">' +
      '      </div>' +
      '    </div>' +
      '    <div class="cab-form-row">' +
      '      <div class="cab-field">' +
      '        <label for="srv-ach-doc">Подтверждающий документ (номер/описание)</label>' +
      '        <input id="srv-ach-doc" type="text" data-srv-bind="portfolio.form.document_ref" value="' + esc(p.form.document_ref) + '" placeholder="Грамота №... / протокол МОСГ">' +
      '      </div>' +
      '      <div class="cab-field">' +
      '        <label for="srv-ach-desc">Комментарий</label>' +
      '        <input id="srv-ach-desc" type="text" data-srv-bind="portfolio.form.description" value="' + esc(p.form.description) + '" placeholder="Краткое описание вклада">' +
      '      </div>' +
      '    </div>' +
      '    <div class="cab-srv-actions-row"><button type="submit" class="btn btn-primary">Отправить в портфолио</button></div>' +
      '  </form>' +
      filterBar +
      cardsHtml +
      '</div>'
    );
  }

  function renderCertificatesTab() {
    var c = state.certificates;
    var user = state.user;
    var isDean = user && (user.role === 'teacher' || user.role === 'admin');

    var typeOptions = CERT_TYPES.map(function (t) {
      return '<option value="' + esc(t) + '"' + (c.form.cert_type === t ? ' selected' : '') + '>' + esc(t) + '</option>';
    }).join('');

    var rowsHtml = '';
    if (c.loading) {
      rowsHtml = '<div class="panel cab-srv-empty">Загрузка заявок...</div>';
    } else if (!c.items.length) {
      rowsHtml = '<div class="panel cab-srv-empty">Заявок на справки пока нет.</div>';
    } else if (isDean) {
      rowsHtml = '<div class="cab-srv-list">' + c.items.map(function (item) {
        var meta = CERT_STATUS_META[item.status] || { label: item.status, cls: 'muted' };
        var selStatus = c.draftStatuses[item.id] || item.status;
        var selComment = (c.draftComments[item.id] !== undefined) ? c.draftComments[item.id] : (item.dean_comment || '');
        var statusOpts = ['submitted', 'in_progress', 'ready', 'issued', 'rejected'].map(function (st) {
          var lbl = (CERT_STATUS_META[st] && CERT_STATUS_META[st].label) || st;
          return '<option value="' + st + '"' + (selStatus === st ? ' selected' : '') + '>' + esc(lbl) + '</option>';
        }).join('');
        return (
          '<article class="cab-app-card panel">' +
          '  <div class="cab-ach-head">' +
          '    <div><strong>#' + esc(item.id) + ' · ' + esc(item.cert_type) + '</strong> (' + esc(item.copies) + ' экз.)</div>' +
          '    <span class="cab-srv-badge is-' + meta.cls + '">' + esc(meta.label) + '</span>' +
          '  </div>' +
          '  <div class="cab-srv-meta-row">' +
          '    <span>Студент: <strong>' + esc(item.student_name) + '</strong>' + (item.student_group ? ' (' + esc(item.student_group) + ')' : '') + '</span>' +
          '    <span>Получение: ' + esc(item.delivery_method) + '</span>' +
          '    <span>Подана: ' + esc(formatIso(item.created_at)) + '</span>' +
          '  </div>' +
          (item.purpose ? '<div class="cab-srv-muted">Цель: ' + esc(item.purpose) + '</div>' : '') +
          '  <div class="cab-srv-dean-controls">' +
          '    <select class="cab-inline-select" data-srv-cert-status="' + item.id + '">' + statusOpts + '</select>' +
          '    <input type="text" class="cab-inline-select cab-srv-comment-input" data-srv-cert-comment="' + item.id + '" value="' + esc(selComment) + '" placeholder="Комментарий деканата (напр. заберите в каб. 09-413)">' +
          '    <button type="button" class="btn btn-primary btn-sm" data-srv-action="cert-save" data-id="' + item.id + '">Сохранить</button>' +
          '  </div>' +
          '</article>'
        );
      }).join('') + '</div>';
    } else {
      rowsHtml = '<div class="cab-srv-list">' + c.items.map(function (item) {
        var meta = CERT_STATUS_META[item.status] || { label: item.status, cls: 'muted' };
        return (
          '<article class="cab-app-card panel">' +
          '  <div class="cab-ach-head">' +
          '    <div><strong>Заявка #' + esc(item.id) + ' · ' + esc(item.cert_type) + '</strong> (' + esc(item.copies) + ' экз.)</div>' +
          '    <span class="cab-srv-badge is-' + meta.cls + '">' + esc(meta.label) + '</span>' +
          '  </div>' +
          '  <div class="cab-srv-meta-row">' +
          '    <span>Способ получения: ' + esc(item.delivery_method) + '</span>' +
          '    <span>Подана: ' + esc(formatIso(item.created_at)) + '</span>' +
          '  </div>' +
          (item.purpose ? '<div class="cab-srv-muted">Назначение: ' + esc(item.purpose) + '</div>' : '') +
          (item.dean_comment ? '<div class="cab-srv-alert is-info"><strong>Ответ деканата:</strong> ' + esc(item.dean_comment) + '</div>' : '') +
          (item.status === 'submitted'
            ? '<div class="cab-srv-actions-row"><button type="button" class="btn btn-outline btn-sm" data-srv-action="cert-cancel" data-id="' + item.id + '">Отменить заявку</button></div>'
            : '') +
          '</article>'
        );
      }).join('') + '</div>';
    }

    return (
      '<div class="cab-srv-module">' +
      '  <div class="panel cab-srv-privacy-note">' +
      '    <strong>Деканат Горной академии (каб. 09-413, ул. Баргузинская, 49а):</strong> заявки на справки изолированы — студенты видят только свои обращения, сотрудники деканата и администратор обрабатывают общую очередь.' +
      '  </div>' +
      '  <form class="panel cab-form-card" data-srv-form="cert-create">' +
      '    <div class="cab-form-title">Заказать справку в деканат</div>' +
      '    <div class="cab-form-row cab-srv-row-3">' +
      '      <div class="cab-field">' +
      '        <label for="srv-cert-type">Вид справки</label>' +
      '        <select id="srv-cert-type" data-srv-bind="certificates.form.cert_type">' + typeOptions + '</select>' +
      '      </div>' +
      '      <div class="cab-field">' +
      '        <label for="srv-cert-copies">Экземпляров</label>' +
      '        <input id="srv-cert-copies" type="number" min="1" max="10" data-srv-bind="certificates.form.copies" value="' + esc(c.form.copies) + '">' +
      '      </div>' +
      '      <div class="cab-field">' +
      '        <label for="srv-cert-deliv">Способ получения</label>' +
      '        <select id="srv-cert-deliv" data-srv-bind="certificates.form.delivery_method">' +
      '          <option value="Кабинет 09-413"' + (c.form.delivery_method === 'Кабинет 09-413' ? ' selected' : '') + '>Кабинет 09-413 (лично)</option>' +
      '          <option value="Скан PDF + оригинал в 09-413"' + (c.form.delivery_method === 'Скан PDF + оригинал в 09-413' ? ' selected' : '') + '>Скан PDF + оригинал в 09-413</option>' +
      '        </select>' +
      '      </div>' +
      '    </div>' +
      '    <div class="cab-field">' +
      '      <label for="srv-cert-purpose">Куда требуется / примечание</label>' +
      '      <input id="srv-cert-purpose" type="text" data-srv-bind="certificates.form.purpose" value="' + esc(c.form.purpose) + '" placeholder="Например, в отдел соцзащиты / на работу">' +
      '    </div>' +
      '    <div class="cab-srv-actions-row"><button type="submit" class="btn btn-primary">Подать заявку в 09-413</button></div>' +
      '  </form>' +
      rowsHtml +
      '</div>'
    );
  }

  function renderProfileTab() {
    var u = state.user;
    var f = state.profileForm;
    var pf = state.passwordForm;
    return (
      '<div class="cab-srv-module">' +
      '  <form class="panel cab-form-card" data-srv-form="profile-save">' +
      '    <div class="cab-form-title">Данные профиля</div>' +
      '    <div class="cab-srv-meta-row">' +
      '      <span>Email: <strong>' + esc(u.email) + '</strong></span>' +
      '      <span>Роль в системе: <strong>' + esc(ROLE_LABELS[u.role] || u.role) + '</strong> (изменяется администратором)</span>' +
      '    </div>' +
      '    <div class="cab-form-row">' +
      '      <div class="cab-field">' +
      '        <label for="srv-prof-name">ФИО *</label>' +
      '        <input id="srv-prof-name" type="text" required data-srv-bind="profileForm.full_name" value="' + esc(f.full_name) + '">' +
      '      </div>' +
      '      <div class="cab-field">' +
      '        <label for="srv-prof-group">Учебная группа (для расписания)</label>' +
      '        <input id="srv-prof-group" type="text" data-srv-bind="profileForm.study_group" value="' + esc(f.study_group) + '">' +
      '      </div>' +
      '    </div>' +
      '    <div class="cab-form-row">' +
      '      <div class="cab-field">' +
      '        <label for="srv-prof-dept">Кафедра / подразделение</label>' +
      '        <input id="srv-prof-dept" type="text" data-srv-bind="profileForm.department" value="' + esc(f.department) + '">' +
      '      </div>' +
      '      <div class="cab-field">' +
      '        <label for="srv-prof-phone">Контактный телефон</label>' +
      '        <input id="srv-prof-phone" type="text" data-srv-bind="profileForm.phone" value="' + esc(f.phone) + '">' +
      '      </div>' +
      '    </div>' +
      '    <div class="cab-srv-actions-row"><button type="submit" class="btn btn-primary"' + (f.saving ? ' disabled' : '') + '>' + (f.saving ? 'Сохранение...' : 'Сохранить профиль') + '</button></div>' +
      '  </form>' +
      '  <form class="panel cab-form-card" data-srv-form="password-change">' +
      '    <div class="cab-form-title">Смена пароля</div>' +
      '    <div class="cab-form-row">' +
      '      <div class="cab-field">' +
      '        <label for="srv-pw-cur">Текущий пароль *</label>' +
      '        <input id="srv-pw-cur" type="password" required autocomplete="current-password" data-srv-bind="passwordForm.current_password" value="' + esc(pf.current_password) + '">' +
      '      </div>' +
      '      <div class="cab-field">' +
      '        <label for="srv-pw-new">Новый пароль (от 6 символов) *</label>' +
      '        <input id="srv-pw-new" type="password" required minlength="6" autocomplete="new-password" data-srv-bind="passwordForm.new_password" value="' + esc(pf.new_password) + '">' +
      '      </div>' +
      '    </div>' +
      '    <div class="cab-srv-actions-row"><button type="submit" class="btn btn-outline"' + (pf.saving ? ' disabled' : '') + '>' + (pf.saving ? 'Обновление...' : 'Изменить пароль') + '</button></div>' +
      '  </form>' +
      '</div>'
    );
  }

  function renderAdminTab() {
    var a = state.admin;
    var roleFilterBtns = ['all', 'student', 'teacher', 'mosg', 'admin'].map(function (r) {
      var lbl = r === 'all' ? 'Все роли' : ROLE_LABELS[r];
      return '<button type="button" class="cab-tab-btn' + (a.roleFilter === r ? ' is-active' : '') + '" data-srv-action="adm-filter" data-role="' + r + '">' + esc(lbl) + '</button>';
    }).join('');

    var createForm = '';
    if (a.showCreate) {
      var nu = a.newUser;
      var newRoleOpts = ['student', 'teacher', 'mosg', 'admin'].map(function (r) {
        return '<option value="' + r + '"' + (nu.role === r ? ' selected' : '') + '>' + esc(ROLE_LABELS[r]) + '</option>';
      }).join('');
      createForm =
        '<form class="panel cab-form-card" data-srv-form="adm-create">' +
        '  <div class="cab-form-title">Создать учётную запись с заданной ролью</div>' +
        '  <div class="cab-form-row">' +
        '    <div class="cab-field"><label>ФИО *</label><input type="text" required data-srv-bind="admin.newUser.full_name" value="' + esc(nu.full_name) + '"></div>' +
        '    <div class="cab-field"><label>Email *</label><input type="email" required data-srv-bind="admin.newUser.email" value="' + esc(nu.email) + '"></div>' +
        '  </div>' +
        '  <div class="cab-form-row cab-srv-row-3">' +
        '    <div class="cab-field"><label>Роль</label><select data-srv-bind="admin.newUser.role">' + newRoleOpts + '</select></div>' +
        '    <div class="cab-field"><label>Пароль *</label><input type="password" required minlength="6" data-srv-bind="admin.newUser.password" value="' + esc(nu.password) + '"></div>' +
        '    <div class="cab-field"><label>Группа (если студент)</label><input type="text" data-srv-bind="admin.newUser.study_group" value="' + esc(nu.study_group) + '"></div>' +
        '  </div>' +
        '  <div class="cab-form-row">' +
        '    <div class="cab-field"><label>Кафедра / отдел</label><input type="text" data-srv-bind="admin.newUser.department" value="' + esc(nu.department) + '"></div>' +
        '    <div class="cab-field"><label>Должность</label><input type="text" data-srv-bind="admin.newUser.position_title" value="' + esc(nu.position_title) + '"></div>' +
        '  </div>' +
        '  <div class="cab-srv-actions-row"><button type="submit" class="btn btn-primary btn-sm">Создать пользователя</button></div>' +
        '</form>';
    }

    var tableRows = a.users.map(function (u) {
      var curRole = a.draftRoles[u.id] || u.role;
      var curActive = (u.id in a.draftActive) ? a.draftActive[u.id] : Boolean(u.is_active);
      var curPass = a.draftPasswords[u.id] || '';
      var isSelf = state.user && u.id === state.user.id;
      var roleOpts = ['student', 'teacher', 'mosg', 'admin'].map(function (r) {
        return '<option value="' + r + '"' + (curRole === r ? ' selected' : '') + '>' + esc(ROLE_LABELS[r]) + '</option>';
      }).join('');
      return (
        '<tr>' +
        '  <td><strong>' + esc(u.full_name) + '</strong><div class="cab-srv-muted">' + esc(u.email) + '</div></td>' +
        '  <td data-label="Группа / отдел">' + esc(u.study_group || u.department || '—') + '</td>' +
        '  <td data-label="Роль"><select class="cab-inline-select" data-srv-adm-role="' + u.id + '">' + roleOpts + '</select></td>' +
        '  <td data-label="Активен"><label class="cab-srv-chk"><input type="checkbox" data-srv-adm-active="' + u.id + '"' + (curActive ? ' checked' : '') + '> <span>' + (curActive ? 'Да' : 'Отключён') + '</span></label></td>' +
        '  <td data-label="Сброс пароля"><input type="password" class="cab-inline-select" data-srv-adm-pass="' + u.id + '" value="' + esc(curPass) + '" placeholder="Новый пароль (опц.)"></td>' +
        '  <td data-label="Действие"><div class="cab-srv-actions-row"><button type="button" class="btn btn-primary btn-sm" data-srv-action="adm-save" data-id="' + u.id + '">Применить</button>' +
        (!isSelf ? '<button type="button" class="btn btn-outline btn-sm" data-srv-action="adm-delete" data-id="' + u.id + '">Удалить</button>' : '') +
        '</div></td>' +
        '</tr>'
      );
    }).join('');

    return (
      '<div class="cab-srv-module">' +
      '  <div class="cab-srv-actions-row">' +
      '    <button type="button" class="btn btn-outline btn-sm" data-srv-action="adm-toggle-create">' + (a.showCreate ? 'Скрыть форму создания' : '+ Выдать новый аккаунт (деканат / МОСГ / студент)') + '</button>' +
      '  </div>' +
      createForm +
      '  <div class="cab-tabs-bar">' + roleFilterBtns + '</div>' +
      '  <div class="panel cab-table-wrap">' +
      '    <table class="cab-table">' +
      '      <thead><tr><th>Пользователь</th><th>Группа / отдел</th><th>Роль</th><th>Статус</th><th>Сброс пароля</th><th></th></tr></thead>' +
      '      <tbody>' + (tableRows || '<tr><td colspan="6">Пользователей не найдено.</td></tr>') + '</tbody>' +
      '    </table>' +
      '  </div>' +
      '</div>'
    );
  }

  function renderWorkspace() {
    var u = state.user;
    var tabs = [
      { id: 'schedule', label: 'Расписание ЗабГУ' },
      { id: 'portfolio', label: 'Портфолио (ПГАС)' },
      { id: 'certificates', label: 'Справки в деканат' },
      { id: 'profile', label: 'Профиль' }
    ];
    if (u.role === 'admin') {
      tabs.push({ id: 'admin', label: 'Пользователи и роли' });
    }

    var tabsHtml = tabs.map(function (t) {
      return '<button type="button" class="cab-tab-btn' + (state.tab === t.id ? ' is-active' : '') + '" data-srv-action="tab" data-tab="' + t.id + '">' + esc(t.label) + '</button>';
    }).join('');

    var bodyHtml = '';
    if (state.tab === 'schedule') bodyHtml = renderScheduleTab();
    else if (state.tab === 'portfolio') bodyHtml = renderPortfolioTab();
    else if (state.tab === 'certificates') bodyHtml = renderCertificatesTab();
    else if (state.tab === 'profile') bodyHtml = renderProfileTab();
    else if (state.tab === 'admin' && u.role === 'admin') bodyHtml = renderAdminTab();
    else bodyHtml = renderScheduleTab();

    return (
      '<section class="page-hero">' +
      '  <div class="container">' +
      '    <div class="breadcrumbs"><a href="#home" data-route-link="home">Главная</a> <span>/</span> <span>Личный кабинет</span></div>' +
      '    <div class="cab-hero">' +
      '      <div>' +
      '        <span class="eyebrow">' + esc(ROLE_LABELS[u.role] || u.role) + (u.study_group ? ' · ' + esc(u.study_group) : '') + '</span>' +
      '        <h1>' + esc(u.full_name) + '</h1>' +
      '        <p class="hero-lead">' + esc(u.department || 'Горная академия ЗабГУ') + ' · ' + esc(u.email) + '</p>' +
      '      </div>' +
      '      <div class="cab-hero-controls">' +
      '        <button type="button" class="btn btn-outline" data-srv-action="logout">Выйти</button>' +
      '      </div>' +
      '    </div>' +
      '  </div>' +
      '</section>' +
      '<section class="section">' +
      '  <div class="container cab-srv-container">' +
      '    <div class="cab-tabs-bar">' + tabsHtml + '</div>' +
      bodyHtml +
      '  </div>' +
      '</section>'
    );
  }

  function render() {
    if (state.loadingAuth) {
      return (
        '<section class="section"><div class="container"><div class="panel cab-srv-empty">Проверка сессии Личного кабинета...</div></div></section>'
      );
    }
    if (!state.user) {
      return renderAuthScreen();
    }
    return renderWorkspace();
  }

  /* =========================================================
     Delegated event handlers
     ========================================================= */

  function setBoundValue(path, val) {
    var parts = path.split('.');
    var obj = state;
    for (var i = 0; i < parts.length - 1; i++) {
      if (!obj[parts[i]]) return;
      obj = obj[parts[i]];
    }
    obj[parts[parts.length - 1]] = val;
  }

  function handleInput(e) {
    var target = e.target;
    if (!target) return;
    var bind = target.getAttribute('data-srv-bind');
    if (bind) {
      setBoundValue(bind, target.value);
      return true;
    }
    var certCommentId = target.getAttribute('data-srv-cert-comment');
    if (certCommentId) {
      state.certificates.draftComments[certCommentId] = target.value;
      return true;
    }
    var admPassId = target.getAttribute('data-srv-adm-pass');
    if (admPassId) {
      state.admin.draftPasswords[admPassId] = target.value;
      return true;
    }
    return false;
  }

  function handleChange(e) {
    var target = e.target;
    if (!target) return false;
    var bind = target.getAttribute('data-srv-bind');
    if (bind) {
      setBoundValue(bind, target.value);
      return true;
    }
    var certStatusId = target.getAttribute('data-srv-cert-status');
    if (certStatusId) {
      state.certificates.draftStatuses[certStatusId] = target.value;
      return true;
    }
    var admRoleId = target.getAttribute('data-srv-adm-role');
    if (admRoleId) {
      state.admin.draftRoles[admRoleId] = target.value;
      return true;
    }
    var admActId = target.getAttribute('data-srv-adm-active');
    if (admActId) {
      state.admin.draftActive[admActId] = Boolean(target.checked);
      return true;
    }
    return false;
  }

  function handleSubmit(e, api) {
    var form = e.target && e.target.closest ? e.target.closest('[data-srv-form]') : null;
    if (!form) return false;
    e.preventDefault();
    var kind = form.getAttribute('data-srv-form');

    if (kind === 'login') {
      state.authError = '';
      state.authBusy = true;
      api.render();
      apiRequest('POST', '/api/auth/login', {
        email: state.loginForm.email,
        password: state.loginForm.password
      }, function (err, data) {
        state.authBusy = false;
        if (err) {
          state.authError = err;
          api.render();
          return;
        }
        applyAuthenticatedUser(data.user);
        state.loginForm.password = '';
        refreshAllModules();
        api.toast('Вы вошли в Личный кабинет');
        api.render();
      });
      return true;
    }

    if (kind === 'register') {
      state.authError = '';
      state.authBusy = true;
      api.render();
      apiRequest('POST', '/api/auth/register', state.regForm, function (err, data) {
        state.authBusy = false;
        if (err) {
          state.authError = err;
          api.render();
          return;
        }
        applyAuthenticatedUser(data.user);
        state.regForm.password = '';
        refreshAllModules();
        api.toast('Аккаунт студента создан');
        api.render();
      });
      return true;
    }

    if (kind === 'schedule-load') {
      state.schedule.notice = '';
      loadSchedule(state.schedule.group);
      return true;
    }

    if (kind === 'schedule-import') {
      apiRequest('POST', '/api/schedule/import', {
        group: state.schedule.importGroup,
        csv_text: state.schedule.importCsv
      }, function (err, data) {
        if (err) {
          api.toast(err);
          return;
        }
        state.schedule.group = data.group || state.schedule.importGroup;
        state.schedule.lessons = data.lessons || [];
        state.schedule.sync_meta = data.sync_meta || null;
        if (data.available_groups) state.schedule.available_groups = data.available_groups;
        state.schedule.importOpen = false;
        state.schedule.importCsv = '';
        state.schedule.notice = 'Импортировано занятий: ' + (data.imported_count || 0);
        api.toast('Расписание группы обновлено');
        api.render();
      });
      return true;
    }

    if (kind === 'ach-create') {
      var pf = state.portfolio.form;
      apiRequest('POST', '/api/achievements', {
        title: pf.title,
        category: pf.category,
        event_date: pf.event_date,
        level: pf.level,
        points: Number(pf.points || 0),
        document_ref: pf.document_ref,
        description: pf.description
      }, function (err) {
        if (err) {
          api.toast(err);
          return;
        }
        pf.title = '';
        pf.document_ref = '';
        pf.description = '';
        api.toast('Достижение добавлено в портфолио');
        loadPortfolio();
      });
      return true;
    }

    if (kind === 'cert-create') {
      var cf = state.certificates.form;
      apiRequest('POST', '/api/certificates', {
        cert_type: cf.cert_type,
        copies: Number(cf.copies || 1),
        delivery_method: cf.delivery_method,
        purpose: cf.purpose
      }, function (err) {
        if (err) {
          api.toast(err);
          return;
        }
        cf.purpose = '';
        api.toast('Заявка на справку отправлена в каб. 09-413');
        loadCertificates();
      });
      return true;
    }

    if (kind === 'profile-save') {
      state.profileForm.saving = true;
      api.render();
      apiRequest('PATCH', '/api/auth/profile', {
        full_name: state.profileForm.full_name,
        study_group: state.profileForm.study_group,
        department: state.profileForm.department,
        phone: state.profileForm.phone
      }, function (err, data) {
        state.profileForm.saving = false;
        if (err) {
          api.toast(err);
          api.render();
          return;
        }
        applyAuthenticatedUser(data.user);
        api.toast('Профиль сохранён');
        api.render();
      });
      return true;
    }

    if (kind === 'password-change') {
      state.passwordForm.saving = true;
      api.render();
      apiRequest('POST', '/api/auth/password', {
        current_password: state.passwordForm.current_password,
        new_password: state.passwordForm.new_password
      }, function (err) {
        state.passwordForm.saving = false;
        if (err) {
          api.toast(err);
          api.render();
          return;
        }
        state.passwordForm.current_password = '';
        state.passwordForm.new_password = '';
        api.toast('Пароль успешно изменён');
        api.render();
      });
      return true;
    }

    if (kind === 'adm-create') {
      apiRequest('POST', '/api/admin/users', state.admin.newUser, function (err) {
        if (err) {
          api.toast(err);
          return;
        }
        state.admin.newUser.email = '';
        state.admin.newUser.password = '';
        state.admin.newUser.full_name = '';
        state.admin.showCreate = false;
        api.toast('Пользователь создан');
        loadAdminUsers();
      });
      return true;
    }

    return false;
  }

  function handleClick(e, api) {
    var el = e.target && e.target.closest ? e.target.closest('[data-srv-action]') : null;
    if (!el) return false;
    var action = el.getAttribute('data-srv-action');

    if (action === 'auth-mode') {
      state.authMode = el.getAttribute('data-mode') || 'login';
      state.authError = '';
      api.render();
      return true;
    }

    if (action === 'logout') {
      apiRequest('POST', '/api/auth/logout', {}, function () {
        applyAuthenticatedUser(null);
        api.toast('Вы вышли из Личного кабинета');
        api.render();
      });
      return true;
    }

    if (action === 'tab') {
      state.tab = el.getAttribute('data-tab') || 'schedule';
      if (state.tab === 'admin') loadAdminUsers();
      api.render();
      return true;
    }

    if (action === 'sch-day') {
      state.schedule.dayFilter = el.getAttribute('data-day') || 'all';
      api.render();
      return true;
    }

    if (action === 'sch-sync') {
      state.schedule.syncing = true;
      state.schedule.notice = '';
      api.render();
      apiRequest('POST', '/api/schedule/sync', { group: state.schedule.group }, function (err, data) {
        state.schedule.syncing = false;
        if (err) {
          state.schedule.notice = err;
        } else if (data) {
          state.schedule.lessons = data.lessons || state.schedule.lessons;
          state.schedule.sync_meta = data.sync_meta || state.schedule.sync_meta;
          if (data.available_groups) state.schedule.available_groups = data.available_groups;
          if (data.sync && data.sync.message) state.schedule.notice = data.sync.message;
        }
        api.render();
      });
      return true;
    }

    if (action === 'toggle-import') {
      state.schedule.importOpen = !state.schedule.importOpen;
      state.schedule.importGroup = state.schedule.group;
      api.render();
      return true;
    }

    if (action === 'ach-filter') {
      state.portfolio.filter = el.getAttribute('data-val') || 'all';
      loadPortfolio();
      return true;
    }

    if (action === 'ach-verify') {
      var achId = el.getAttribute('data-id');
      var nextVal = el.getAttribute('data-next') === '1';
      apiRequest('PATCH', '/api/achievements/' + achId + '/verify', { verified: nextVal }, function (err) {
        if (err) {
          api.toast(err);
          return;
        }
        api.toast(nextVal ? 'Достижение подтверждено' : 'Подтверждение снято');
        loadPortfolio();
      });
      return true;
    }

    if (action === 'ach-delete') {
      var delId = el.getAttribute('data-id');
      apiRequest('DELETE', '/api/achievements/' + delId, {}, function (err) {
        if (err) {
          api.toast(err);
          return;
        }
        api.toast('Запись удалена');
        loadPortfolio();
      });
      return true;
    }

    if (action === 'cert-cancel') {
      var cid = el.getAttribute('data-id');
      apiRequest('PATCH', '/api/certificates/' + cid, { status: 'cancelled' }, function (err) {
        if (err) {
          api.toast(err);
          return;
        }
        api.toast('Заявка отменена');
        loadCertificates();
      });
      return true;
    }

    if (action === 'cert-save') {
      var editId = el.getAttribute('data-id');
      apiRequest('PATCH', '/api/certificates/' + editId, {
        status: state.certificates.draftStatuses[editId],
        dean_comment: state.certificates.draftComments[editId] || ''
      }, function (err) {
        if (err) {
          api.toast(err);
          return;
        }
        api.toast('Статус заявки обновлён');
        loadCertificates();
      });
      return true;
    }

    if (action === 'adm-filter') {
      state.admin.roleFilter = el.getAttribute('data-role') || 'all';
      loadAdminUsers();
      return true;
    }

    if (action === 'adm-toggle-create') {
      state.admin.showCreate = !state.admin.showCreate;
      api.render();
      return true;
    }

    if (action === 'adm-save') {
      var uid = el.getAttribute('data-id');
      var payload = {
        role: state.admin.draftRoles[uid],
        is_active: Boolean(state.admin.draftActive[uid])
      };
      if (state.admin.draftPasswords[uid]) {
        payload.new_password = state.admin.draftPasswords[uid];
      }
      apiRequest('PATCH', '/api/admin/users/' + uid, payload, function (err) {
        if (err) {
          api.toast(err);
          return;
        }
        state.admin.draftPasswords[uid] = '';
        api.toast('Данные пользователя обновлены');
        loadAdminUsers();
      });
      return true;
    }

    if (action === 'adm-delete') {
      var delUid = el.getAttribute('data-id');
      apiRequest('DELETE', '/api/admin/users/' + delUid, {}, function (err) {
        if (err) {
          api.toast(err);
          return;
        }
        api.toast('Пользователь удалён');
        loadAdminUsers();
      });
      return true;
    }

    return false;
  }

  window.GA_CABINET_SERVER_UI = {
    init: init,
    render: render,
    syncHeaderBtn: syncHeaderBtn,
    handleClick: handleClick,
    handleInput: handleInput,
    handleChange: handleChange,
    handleSubmit: handleSubmit
  };
})();
