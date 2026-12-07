/* Interactive UI Renderer & Event Controller for «Личный кабинет» */
(function () {
  var ROLE_ORDER = ['student', 'applicant', 'teacher', 'mosg'];
  var DAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
  var ROLE_TABS = {
    student: [
      { id: 'overview', label: 'Обзор' },
      { id: 'schedule', label: 'Расписание' },
      { id: 'grades', label: 'Успеваемость' },
      { id: 'portfolio', label: 'Портфолио и МОСГ' },
      { id: 'contacts', label: 'Куратор и контакты' }
    ],
    applicant: [
      { id: 'overview', label: 'Обзор' },
      { id: 'ege', label: 'Калькулятор ЕГЭ' },
      { id: 'favorites', label: 'Избранное' },
      { id: 'checklist', label: 'Чек-лист 2026' }
    ],
    teacher: [
      { id: 'overview', label: 'Обзор' },
      { id: 'schedule', label: 'Расписание' },
      { id: 'register', label: 'Ведомость группы' },
      { id: 'announcements', label: 'Объявления и кафедры' }
    ],
    mosg: [
      { id: 'overview', label: 'Обзор' },
      { id: 'applications', label: 'Заявки в актив' },
      { id: 'events', label: 'Мероприятия' },
      { id: 'team', label: 'Достижения и команда' }
    ]
  };

  var STATUS_META = {
    pending: { label: 'На рассмотрении', cls: 'tag--amber' },
    review: { label: 'На уточнении', cls: 'tag--info' },
    approved: { label: 'Принят в актив ✓', cls: 'tag--brand' },
    rejected: { label: 'Отклонено', cls: 'tag--muted' }
  };

  var ANN_TAG_CLS = {
    'Учёба': 'tag--brand',
    'Срочно': 'tag--copper',
    'Наука': 'tag--info',
    'МОСГ': 'tag--brand'
  };

  var EGE_INPUTS = [
    { key: 'rus', label: 'Русский язык', ph: 'напр. 72', max: 100 },
    { key: 'math', label: 'Математика (профиль)', ph: 'напр. 64', max: 100 },
    { key: 'physics', label: 'Физика', ph: 'напр. 60', max: 100 },
    { key: 'info', label: 'Информатика', ph: '0–100', max: 100 },
    { key: 'chem', label: 'Химия', ph: '0–100', max: 100 },
    { key: 'geo', label: 'География', ph: '0–100', max: 100 },
    { key: 'bonus', label: 'Индивидуальные достижения (ИД)', ph: '0–10', max: 10 }
  ];

  function esc(str) {
    return window.GA_RENDER ? window.GA_RENDER.esc(str) : String(str || '');
  }

  function initialsOf(name) {
    var parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return 'ГА';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0].charAt(0) + parts[1].charAt(0)).toUpperCase();
  }

  function getDirectionName(dirId) {
    var dirs = (window.GA_DATA && window.GA_DATA.mosg && window.GA_DATA.mosg.directions) || [];
    var found = dirs.find(function (d) { return d.id === dirId; });
    return found ? found.name : dirId;
  }

  function calcGpa(grades) {
    var nums = (grades || []).map(function (g) {
      return parseInt(g.grade, 10);
    }).filter(function (n) { return !isNaN(n) && n >= 2 && n <= 5; });
    if (!nums.length) return '—';
    var sum = nums.reduce(function (acc, v) { return acc + v; }, 0);
    return (sum / nums.length).toFixed(2);
  }

  function calcPortfolioStats(achievements) {
    var total = 0;
    var verifiedPts = 0;
    var verifiedCount = 0;
    (achievements || []).forEach(function (a) {
      var pts = Number(a.points) || 0;
      total += pts;
      if (a.verified) {
        verifiedPts += pts;
        verifiedCount++;
      }
    });
    return { total: total, verifiedPts: verifiedPts, verifiedCount: verifiedCount, count: (achievements || []).length };
  }

  function statusMeta(stKey) {
    return STATUS_META[stKey] || STATUS_META.pending;
  }

  function gradeTagClass(grade) {
    if (grade === '5' || grade === 'Зачёт') return 'tag--brand';
    if (grade === '4') return 'tag--info';
    if (grade === '3') return 'tag--amber';
    return 'tag--muted';
  }

  function admissionTagClass(adm) {
    if (adm === 'Автомат' || adm === 'Допущен' || adm === 'Сдано') return 'tag--brand';
    if (adm === 'Задолженность' || adm === 'Не сдано') return 'tag--copper';
    return 'tag--muted';
  }

  function renderScheduleBlock(scheduleRoot, weekType, dayKey, roleLabel) {
    var safeWeek = weekType === 'lower' ? 'lower' : 'upper';
    var safeDay = DAYS.indexOf(dayKey) !== -1 ? dayKey : 'Пн';
    var weekData = (scheduleRoot && scheduleRoot[safeWeek]) || {};
    var lessons = weekData[safeDay] || [];

    var daysHtml = DAYS.map(function (d) {
      var count = (weekData[d] || []).length;
      var cls = d === safeDay ? 'filter-pill is-active' : 'filter-pill';
      return '<button type="button" class="' + cls + '" data-cab-day="' + d + '">' + d + ' <span class="cab-pill-cnt">' + count + '</span></button>';
    }).join('');

    var lessonsHtml = lessons.length
      ? lessons.map(function (ls, i) {
        var typeCls = ls.type === 'Лекция' ? 'tag--brand' : (ls.type === 'Лабораторная' ? 'tag--copper' : 'tag--info');
        return (
          '<article class="card cab-lesson-card">' +
            '<div class="cab-lesson-time">' +
              '<span class="mono cab-time-val">' + esc(ls.time) + '</span>' +
              '<span class="tag ' + typeCls + '">' + esc(ls.type) + '</span>' +
            '</div>' +
            '<div class="cab-lesson-main">' +
              '<h3 class="cab-lesson-title">' + (i + 1) + '. ' + esc(ls.subject) + '</h3>' +
              '<div class="cab-lesson-meta">' +
                '<span><strong>Аудитория:</strong> ' + esc(ls.room) + '</span>' +
                '<span><strong>Преподаватель / блок:</strong> ' + esc(ls.teacher) + '</span>' +
              '</div>' +
            '</div>' +
          '</article>'
        );
      }).join('')
      : '<div class="card cab-empty-box">На выбранный день занятий нет — время для самостоятельной работы и мероприятий МОСГ.</div>';

    return (
      '<div class="cab-panel">' +
        '<div class="cab-toolbar">' +
          '<div>' +
            '<h2 class="cab-section-h">Расписание · ' + esc(roleLabel) + '</h2>' +
            '<p class="cab-section-sub">Корпус на ул. Кастринской, 1 · переключение верхней/нижней недели</p>' +
          '</div>' +
          '<div class="cab-segmented" role="group" aria-label="Тип недели">' +
            '<button type="button" class="cab-seg-btn' + (safeWeek === 'upper' ? ' is-active' : '') + '" data-cab-week="upper">Числитель (верхняя)</button>' +
            '<button type="button" class="cab-seg-btn' + (safeWeek === 'lower' ? ' is-active' : '') + '" data-cab-week="lower">Знаменатель (нижняя)</button>' +
          '</div>' +
        '</div>' +
        '<div class="cab-day-row">' + daysHtml + '</div>' +
        '<div class="cab-lesson-list">' + lessonsHtml + '</div>' +
      '</div>'
    );
  }

  function renderAnnouncementsList(list, canDelete) {
    if (!list || !list.length) {
      return '<div class="card cab-empty-box">Пока нет активных объявлений.</div>';
    }
    return list.map(function (a) {
      var tagCls = ANN_TAG_CLS[a.tag] || 'tag--brand';
      return (
        '<article class="card cab-ann-card">' +
          '<div class="cab-ann-top">' +
            '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">' +
              '<span class="tag ' + tagCls + '">' + esc(a.tag) + '</span>' +
              '<span class="mono cab-muted-sm">' + esc(a.date) + ' · ' + esc(a.author) + '</span>' +
            '</div>' +
            (canDelete ? '<button type="button" class="cab-icon-del" data-cab-ann-del="' + esc(a.id) + '" aria-label="Удалить объявление">✕</button>' : '') +
          '</div>' +
          '<h3 class="cab-ann-title">' + esc(a.title) + '</h3>' +
          '<p class="cab-ann-body">' + esc(a.body) + '</p>' +
        '</article>'
      );
    }).join('');
  }

  /* ==================== EGE CALCULATOR ENGINE (USES REAL ACADEMY PROGRAMS) ==================== */
  function scoreVal(scores, key) {
    var raw = scores ? scores[key] : '';
    if (raw === '' || raw === null || raw === undefined) return null;
    var n = parseInt(raw, 10);
    return isNaN(n) ? null : n;
  }

  function evaluateProgramsForEge(scores) {
    var progs = (window.GA_DATA && window.GA_DATA.programs) || [];
    var R = window.GA_RENDER;
    var bonus = Math.max(0, Math.min(10, scoreVal(scores, 'bonus') || 0));

    var egeList = [];
    var nonEgeList = [];

    progs.forEach(function (p) {
      var st = R.getProgramExamStructure(p);
      var passScore = R.extractPassingScore2026(p);
      if (st.isInfoOnly) {
        nonEgeList.push({ program: p, structure: st, passingScore: passScore });
        return;
      }

      var reqMissing = 0;
      var minFailed = false;
      var reqSum = 0;
      var comboParts = [];

      st.mandatory.forEach(function (m) {
        var v = scoreVal(scores, m.key);
        if (v === null || v === 0) {
          reqMissing++;
        } else {
          if (m.min && v < m.min) minFailed = true;
          reqSum += v;
          comboParts.push(m.label + ' ' + v);
        }
      });

      var bestElec = null;
      if (st.elective.length) {
        st.elective.forEach(function (el) {
          var v = scoreVal(scores, el.key);
          if (v === null || v === 0) return;
          var meetsMin = !el.min || v >= el.min;
          if (!bestElec) {
            bestElec = { el: el, val: v, meetsMin: meetsMin };
          } else if (meetsMin !== bestElec.meetsMin ? meetsMin : v > bestElec.val) {
            bestElec = { el: el, val: v, meetsMin: meetsMin };
          }
        });
        if (!bestElec) {
          reqMissing++;
        } else {
          if (!bestElec.meetsMin) minFailed = true;
          reqSum += bestElec.val;
          comboParts.push(bestElec.el.label + ' ' + bestElec.val);
        }
      }

      var status = 'need-exams';
      var statusLabel = 'Укажите баллы ЕГЭ';
      var tagCls = 'tag--muted';
      var totalWithBonus = reqMissing === 0 ? reqSum + bonus : null;
      var priority = 5;

      if (reqMissing === 0) {
        if (minFailed) {
          status = 'below-min';
          statusLabel = 'Ниже мин. балла ЕГЭ';
          tagCls = 'tag--copper';
          priority = 6;
        } else if (passScore !== null) {
          if (totalWithBonus >= passScore) {
            status = 'budget-pass';
            statusLabel = p.budgetSeats > 0 ? 'Проходите на бюджет' : 'Выше проходного 2026';
            tagCls = 'tag--brand';
            priority = 1;
          } else if (totalWithBonus >= passScore - 15) {
            status = 'border';
            statusLabel = 'Близко к проходному (-' + (passScore - totalWithBonus) + ')';
            tagCls = 'tag--amber';
            priority = 2;
          } else {
            status = 'reserve';
            statusLabel = 'Резерв / договор (платно)';
            tagCls = 'tag--info';
            priority = 4;
          }
        } else {
          status = 'paid-ok';
          statusLabel = 'Пороги ЕГЭ пройдены (договор)';
          tagCls = 'tag--info';
          priority = 3;
        }
      }

      egeList.push({
        program: p,
        structure: st,
        passingScore: passScore,
        total: totalWithBonus,
        bonus: bonus,
        comboText: comboParts.join(' + '),
        status: status,
        statusLabel: statusLabel,
        tagCls: tagCls,
        priority: priority
      });
    });

    egeList.sort(function (a, b) {
      if (a.priority !== b.priority) return a.priority - b.priority;
      if ((b.total || 0) !== (a.total || 0)) return (b.total || 0) - (a.total || 0);
      return (b.program.budgetSeats || 0) - (a.program.budgetSeats || 0);
    });

    var passCount = egeList.filter(function (x) { return x.status === 'budget-pass' && x.program.budgetSeats > 0; }).length;
    var borderCount = egeList.filter(function (x) { return x.status === 'border'; }).length;
    var bestTotal = egeList.reduce(function (mx, x) { return x.total !== null && x.total > mx ? x.total : mx; }, 0);

    return {
      egeList: egeList,
      nonEgeList: nonEgeList,
      passCount: passCount,
      borderCount: borderCount,
      bestTotal: bestTotal
    };
  }

  function renderEgeSummaryAndResultsHtml(store) {
    var evalRes = evaluateProgramsForEge(store.egeScores);
    var favSet = {};
    (store.favoriteProgramIds || []).forEach(function (id) { favSet[id] = true; });

    var summaryHtml =
      '<div class="cab-ege-summary-pill">' +
        '<span>Проходите на бюджет 2026: <strong>' + evalRes.passCount + '</strong></span>' +
        '<span>Пограничных: <strong>' + evalRes.borderCount + '</strong></span>' +
        '<span>Лучшая сумма с ИД: <strong class="mono">' + (evalRes.bestTotal > 0 ? evalRes.bestTotal : '—') + '</strong></span>' +
      '</div>';

    var cardsHtml = evalRes.egeList.map(function (item) {
      var p = item.program;
      var isFav = Boolean(favSet[p.id]);
      var scoreCompare = item.total !== null
        ? '<span class="mono"><strong>' + item.total + '</strong>' + (item.passingScore !== null ? ' / ' + item.passingScore + ' проходной 2026' : ' · договорное') + '</span>'
        : '<span class="cab-muted-sm">' + (item.passingScore !== null ? 'Проходной 2026: ' + item.passingScore + ' б.' : 'Платный набор 2026') + '</span>';

      return (
        '<article class="card cab-ege-card cab-ege-card--' + item.status + '">' +
          '<div class="cab-ege-card-top">' +
            '<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">' +
              '<span class="program-code">' + esc(p.code) + '</span>' +
              '<span class="tag tag--muted">' + esc(p.level) + ' · ' + esc(p.mode) + '</span>' +
              '<span class="tag ' + item.tagCls + '">' + esc(item.statusLabel) + '</span>' +
            '</div>' +
            '<button type="button" class="cab-fav-btn' + (isFav ? ' is-fav' : '') + '" data-cab-fav-prog="' + esc(p.id) + '" aria-pressed="' + (isFav ? 'true' : 'false') + '" title="' + (isFav ? 'Убрать из избранного' : 'В избранное') + '">' +
              (isFav ? '★ В избранном' : '☆ В избранное') +
            '</button>' +
          '</div>' +
          '<h3 class="cab-ege-title">' + esc(p.name) + '</h3>' +
          '<div class="cab-ege-meta">' +
            scoreCompare +
            '<span>· Бюджет: <strong>' + (p.budgetSeats > 0 ? p.budgetSeats + ' мест' : 'только платно') + '</strong></span>' +
            (item.comboText ? '<span>· ' + esc(item.comboText) + (item.bonus ? ' + ИД ' + item.bonus : '') + '</span>' : '') +
          '</div>' +
          '<div class="cab-ege-actions">' +
            '<button type="button" class="btn btn--secondary btn--sm" data-open-program="' + esc(p.id) + '">Подробнее о программе →</button>' +
          '</div>' +
        '</article>'
      );
    }).join('');

    return {
      summaryHtml: summaryHtml,
      resultsHtml: '<div class="cab-ege-grid">' + cardsHtml + '</div>'
    };
  }

  /* ==================== ROLE VIEWS ==================== */
  function renderStudentView(store, activeTab) {
    var S = window.GA_CABINET_SEED;
    var gpa = calcGpa(store.grades);
    var achStats = calcPortfolioStats(store.achievements);
    var myName = (store.profiles.student && store.profiles.student.name) || '';
    var myApps = store.mosgApplications.filter(function (a) { return a.studentName === myName; });
    var activeApps = myApps.length ? myApps : store.mosgApplications;
    var latestApp = activeApps[0];
    var latestAppStatus = latestApp ? statusMeta(latestApp.status).label : 'Заявка не подана';
    var curWeek = store.ui.weekType || 'upper';
    var curDay = store.ui.day || 'Пн';
    var todayLessons = (S.studentSchedule[curWeek] && S.studentSchedule[curWeek][curDay]) || [];

    if (activeTab === 'schedule') {
      return renderScheduleBlock(S.studentSchedule, curWeek, curDay, 'гр. ОГР-23-1');
    }

    if (activeTab === 'grades') {
      var semFilter = store.ui.gradeSemester;
      var shownGrades = store.grades.filter(function (g) {
        return semFilter === 'all' || Number(g.semester) === Number(semFilter);
      });
      var rowsHtml = shownGrades.map(function (g) {
        return (
          '<tr>' +
            '<td data-label="Дисциплина"><strong>' + esc(g.subject) + '</strong><div class="cab-muted-sm">' + esc(g.teacher) + '</div></td>' +
            '<td data-label="Семестр"><span class="mono">' + esc(g.semester) + ' сем.</span></td>' +
            '<td data-label="Контроль">' + esc(g.type) + '</td>' +
            '<td data-label="Балл (0–100)"><span class="mono">' + esc(g.score) + '</span></td>' +
            '<td data-label="Итог"><span class="tag ' + gradeTagClass(g.grade) + '">' + esc(g.grade) + '</span></td>' +
            '<td data-label="Статус"><span class="tag ' + admissionTagClass(g.status) + '">' + esc(g.status) + '</span></td>' +
          '</tr>'
        );
      }).join('');

      return (
        '<div class="cab-panel">' +
          '<div class="cab-toolbar">' +
            '<div>' +
              '<h2 class="cab-section-h">Электронная зачётная книжка</h2>' +
              '<p class="cab-section-sub">Средний балл по оценкам (GPA): <strong>' + esc(gpa) + '</strong> · оценка по «Открытым горным работам» синхронизирована с ведомостью преподавателя</p>' +
            '</div>' +
            '<div class="cab-day-row" style="margin:0;">' +
              '<button type="button" class="filter-pill' + (semFilter === 5 ? ' is-active' : '') + '" data-cab-sem="5">5 семестр (текущий)</button>' +
              '<button type="button" class="filter-pill' + (semFilter === 4 ? ' is-active' : '') + '" data-cab-sem="4">4 семестр (закрыт)</button>' +
              '<button type="button" class="filter-pill' + (semFilter === 'all' ? ' is-active' : '') + '" data-cab-sem="all">Все дисциплины</button>' +
            '</div>' +
          '</div>' +
          '<div class="card cab-table-card">' +
            '<table class="cab-table">' +
              '<thead><tr><th>Дисциплина</th><th>Сем.</th><th>Контроль</th><th>Балл</th><th>Итог</th><th>Статус</th></tr></thead>' +
              '<tbody>' + rowsHtml + '</tbody>' +
            '</table>' +
          '</div>' +
        '</div>'
      );
    }

    if (activeTab === 'portfolio') {
      var cats = ['Все', 'Наука', 'Спорт', 'Творчество', 'МОСГ'];
      var activeCat = store.ui.achFilter || 'Все';
      var filteredAch = store.achievements.filter(function (a) {
        return activeCat === 'Все' || a.category === activeCat;
      });
      var dirs = (window.GA_DATA && window.GA_DATA.mosg && window.GA_DATA.mosg.directions) || [];

      var catPillsHtml = cats.map(function (c) {
        return '<button type="button" class="filter-pill' + (c === activeCat ? ' is-active' : '') + '" data-cab-ach-filter="' + esc(c) + '">' + esc(c) + '</button>';
      }).join('');

      var achListHtml = filteredAch.length
        ? filteredAch.map(function (a) {
          return (
            '<article class="card cab-ach-card">' +
              '<div class="cab-ach-head">' +
                '<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">' +
                  '<span class="tag tag--brand">' + esc(a.category) + '</span>' +
                  '<span class="tag tag--muted">' + esc(a.level) + '</span>' +
                  '<span class="tag ' + (a.verified ? 'tag--brand' : 'tag--amber') + '">' + (a.verified ? 'Подтверждено МОСГ ✓' : 'Ожидает подтверждения') + '</span>' +
                '</div>' +
                '<div style="display:flex;align-items:center;gap:8px;">' +
                  '<span class="cab-pts-badge mono">+' + esc(a.points) + ' б.</span>' +
                  '<button type="button" class="cab-icon-del" data-cab-ach-del="' + esc(a.id) + '" aria-label="Удалить достижение">✕</button>' +
                '</div>' +
              '</div>' +
              '<h3 class="cab-ach-title">' + esc(a.title) + '</h3>' +
              '<div class="cab-muted-sm">Дата: ' + esc(a.date) + '</div>' +
            '</article>'
          );
        }).join('')
        : '<div class="card cab-empty-box">В этой категории достижений пока нет — добавьте первое ниже.</div>';

      var dirOptionsHtml = dirs.map(function (d) {
        return '<option value="' + esc(d.id) + '">' + esc(d.name) + ' (' + esc(d.badge) + ')</option>';
      }).join('');

      var myAppsHtml = activeApps.map(function (app) {
        var sm = statusMeta(app.status);
        return (
          '<article class="card cab-mini-app">' +
            '<div class="cab-mini-app-top">' +
              '<strong>' + esc(getDirectionName(app.directionId)) + '</strong>' +
              '<span class="tag ' + sm.cls + '">' + esc(sm.label) + '</span>' +
            '</div>' +
            '<p class="cab-muted-sm">' + esc(app.comment) + '</p>' +
            '<span class="cab-muted-sm">Подано: ' + esc(app.date) + '</span>' +
          '</article>'
        );
      }).join('');

      return (
        '<div class="cab-panel cab-two-col">' +
          '<div class="cab-col">' +
            '<div class="cab-section-intro">' +
              '<h2 class="cab-section-h">Портфолио достижений (ПГАС)</h2>' +
              '<p class="cab-section-sub">Всего баллов: <strong>' + achStats.total + '</strong> · подтверждено активом МОСГ: <strong>' + achStats.verifiedPts + ' б.</strong> (' + achStats.verifiedCount + ' из ' + achStats.count + ')</p>' +
            '</div>' +
            '<form class="card cab-form-card" data-cab-form="add-achievement">' +
              '<h3 class="cab-form-title">Добавить достижение</h3>' +
              '<div class="cab-field">' +
                '<label for="cab-ach-title">Название мероприятия, награды или публикации</label>' +
                '<input id="cab-ach-title" name="title" type="text" required placeholder="Например: Участник финала CASE-IN или ГТО">' +
              '</div>' +
              '<div class="cab-form-row">' +
                '<div class="cab-field">' +
                  '<label for="cab-ach-cat">Категория</label>' +
                  '<select id="cab-ach-cat" name="category"><option>Наука</option><option>Спорт</option><option>Творчество</option><option>МОСГ</option></select>' +
                '</div>' +
                '<div class="cab-field">' +
                  '<label for="cab-ach-lvl">Уровень</label>' +
                  '<select id="cab-ach-lvl" name="level"><option value="Вузовский">Вузовский (+15 б.)</option><option value="Региональный">Региональный (+20 б.)</option><option value="Всероссийский">Всероссийский (+25 б.)</option><option value="Международный">Международный (+30 б.)</option><option value="Факультетский">Факультетский (+10 б.)</option></select>' +
                '</div>' +
              '</div>' +
              '<button type="submit" class="btn btn--primary btn--sm">Сохранить в портфолио</button>' +
            '</form>' +
            '<div class="cab-day-row">' + catPillsHtml + '</div>' +
            '<div class="cab-stack">' + achListHtml + '</div>' +
          '</div>' +

          '<div class="cab-col">' +
            '<div class="cab-section-intro">' +
              '<h2 class="cab-section-h">Запись в направления МОСГ</h2>' +
              '<p class="cab-section-sub">Заявка сразу попадает во вкладку «Заявки в актив» у руководителя МОСГ</p>' +
            '</div>' +
            '<form class="card cab-form-card" data-cab-form="mosg-apply">' +
              '<h3 class="cab-form-title">Подать заявку в министерство МОСГ</h3>' +
              '<div class="cab-field">' +
                '<label for="cab-mosg-dir">Направление</label>' +
                '<select id="cab-mosg-dir" name="directionId">' + dirOptionsHtml + '</select>' +
              '</div>' +
              '<div class="cab-field">' +
                '<label for="cab-mosg-comment">Чем хотите заниматься в команде</label>' +
                '<textarea id="cab-mosg-comment" name="comment" rows="3" placeholder="Опыт, идеи или чем можете помочь..."></textarea>' +
              '</div>' +
              '<button type="submit" class="btn btn--primary btn--sm">Отправить заявку в МОСГ</button>' +
            '</form>' +
            '<h3 class="cab-subhead">Мои заявки в МОСГ (' + activeApps.length + ')</h3>' +
            '<div class="cab-stack">' + myAppsHtml + '</div>' +
          '</div>' +
        '</div>'
      );
    }

    if (activeTab === 'contacts') {
      var curatorsHtml = S.curators.map(function (c, idx) {
        return (
          '<article class="card cab-curator-card' + (idx === 0 ? ' cab-curator-card--main' : '') + '">' +
            '<span class="tag ' + (idx === 0 ? 'tag--brand' : 'tag--muted') + '">' + esc(c.role) + '</span>' +
            '<h3 class="cab-curator-name">' + esc(c.name) + '</h3>' +
            '<p class="cab-muted-sm">' + esc(c.detail) + '</p>' +
            '<div class="cab-contact-rows">' +
              '<div><strong>Кабинет:</strong> ' + esc(c.office) + '</div>' +
              '<div><strong>Приём:</strong> ' + esc(c.hours) + '</div>' +
              '<div class="cab-copy-line">' +
                '<a href="tel:' + esc(c.phone.replace(/[^+\d]/g, '')) + '" class="ct-contact-link">' + esc(c.phone) + '</a>' +
                '<button type="button" class="ct-copy-btn" data-copy-text="' + esc(c.phone) + '" data-copy-label="Телефон">Копир.</button>' +
              '</div>' +
              '<div class="cab-copy-line">' +
                '<a href="mailto:' + esc(c.email) + '" class="ct-contact-link">' + esc(c.email) + '</a>' +
                '<button type="button" class="ct-copy-btn" data-copy-text="' + esc(c.email) + '" data-copy-label="Почта">Копир.</button>' +
              '</div>' +
            '</div>' +
          '</article>'
        );
      }).join('');
      return (
        '<div class="cab-panel">' +
          '<div class="cab-section-intro">' +
            '<h2 class="cab-section-h">Куратор группы и руководство Горного факультета</h2>' +
            '<p class="cab-section-sub">Оперативные контакты деканата (каб. 09-413) и выпускающей кафедры ОГР</p>' +
          '</div>' +
          '<div class="cab-grid-3">' + curatorsHtml + '</div>' +
        '</div>'
      );
    }

    // Default: Student overview
    var todayHtml = todayLessons.map(function (ls) {
      return (
        '<div class="cab-mini-row">' +
          '<span class="mono cab-mini-time">' + esc(ls.time) + '</span>' +
          '<div class="cab-mini-body"><strong>' + esc(ls.subject) + '</strong><div class="cab-muted-sm">' + esc(ls.room) + ' · ' + esc(ls.teacher) + '</div></div>' +
          '<span class="tag tag--brand">' + esc(ls.type) + '</span>' +
        '</div>'
      );
    }).join('');

    return (
      '<div class="cab-panel">' +
        '<div class="cab-kpi-grid">' +
          '<div class="card cab-kpi"><span class="cab-kpi-lbl">Средний балл (GPA)</span><strong class="cab-kpi-val mono">' + esc(gpa) + '</strong><span class="cab-kpi-sub">по экзаменам и диф. зачётам</span></div>' +
          '<div class="card cab-kpi"><span class="cab-kpi-lbl">Портфолио (ПГАС)</span><strong class="cab-kpi-val mono">' + achStats.total + ' б.</strong><span class="cab-kpi-sub">подтверждено: ' + achStats.verifiedPts + ' б.</span></div>' +
          '<div class="card cab-kpi"><span class="cab-kpi-lbl">Заявка в МОСГ</span><strong class="cab-kpi-val">' + esc(latestAppStatus) + '</strong><span class="cab-kpi-sub">' + (latestApp ? esc(getDirectionName(latestApp.directionId)) : '7 направлений актива') + '</span></div>' +
          '<div class="card cab-kpi"><span class="cab-kpi-lbl">Пар в ' + esc(curDay) + '</span><strong class="cab-kpi-val mono">' + todayLessons.length + '</strong><span class="cab-kpi-sub">' + (curWeek === 'upper' ? 'Числитель' : 'Знаменатель') + '</span></div>' +
        '</div>' +
        '<div class="cab-two-col" style="margin-top:20px;">' +
          '<div class="card cab-overview-box">' +
            '<div class="cab-box-head"><h3>Занятия (' + esc(curDay) + ', ' + (curWeek === 'upper' ? 'числитель' : 'знаменатель') + ')</h3><button type="button" class="btn btn--secondary btn--sm" data-cab-tab="schedule">Вся неделя →</button></div>' +
            '<div class="cab-mini-list">' + (todayHtml || '<div class="cab-muted-sm">Сегодня занятий нет.</div>') + '</div>' +
          '</div>' +
          '<div class="card cab-overview-box">' +
            '<div class="cab-box-head"><h3>Объявления деканата и кафедр</h3><span class="tag tag--brand mono">' + store.announcements.length + '</span></div>' +
            '<div class="cab-stack">' + renderAnnouncementsList(store.announcements.slice(0, 2), false) + '</div>' +
          '</div>' +
        '</div>' +
      '</div>'
    );
  }

  function renderApplicantView(store, activeTab) {
    var S = window.GA_CABINET_SEED;
    var evalRes = evaluateProgramsForEge(store.egeScores);
    var doneDocs = store.checklist.filter(function (c) { return c.done; }).length;
    var totalDocs = store.checklist.length;
    var pctDocs = totalDocs ? Math.round((doneDocs / totalDocs) * 100) : 0;
    var favProgs = (window.GA_DATA && window.GA_DATA.programs || []).filter(function (p) {
      return store.favoriteProgramIds.indexOf(p.id) !== -1;
    });

    if (activeTab === 'ege') {
      var inputsHtml = EGE_INPUTS.map(function (inp) {
        var val = store.egeScores[inp.key];
        return (
          '<div class="cab-ege-input-box">' +
            '<label for="cab-ege-' + inp.key + '">' + esc(inp.label) + '</label>' +
            '<input id="cab-ege-' + inp.key + '" data-cab-ege="' + inp.key + '" type="number" inputmode="numeric" min="0" max="' + inp.max + '" value="' + esc(val === undefined ? '' : val) + '" placeholder="' + esc(inp.ph) + '">' +
          '</div>'
        );
      }).join('');
      var renderedCalc = renderEgeSummaryAndResultsHtml(store);
      return (
        '<div class="cab-panel">' +
          '<div class="cab-section-intro">' +
            '<h2 class="cab-section-h">Калькулятор баллов ЕГЭ 2026</h2>' +
            '<p class="cab-section-sub">Введите свои баллы — подбор сравнивается с официальными порогами ЕГЭ и проходными баллами ЗабГУ 2026 года в реальном времени</p>' +
          '</div>' +
          '<div class="card cab-ege-inputs-card">' +
            '<div id="cab-ege-inputs" class="cab-ege-inputs-grid">' + inputsHtml + '</div>' +
            '<div id="cab-ege-summary" class="cab-ege-summary-wrap">' + renderedCalc.summaryHtml + '</div>' +
          '</div>' +
          '<div id="cab-ege-results" style="margin-top:18px;">' + renderedCalc.resultsHtml + '</div>' +
        '</div>'
      );
    }

    if (activeTab === 'favorites') {
      var favCardsHtml = favProgs.length
        ? favProgs.map(function (p) {
          var score = window.GA_RENDER.extractPassingScore2026(p);
          return (
            '<article class="card cab-ege-card">' +
              '<div class="cab-ege-card-top">' +
                '<div style="display:flex;flex-wrap:wrap;gap:6px;"><span class="program-code">' + esc(p.code) + '</span><span class="tag tag--brand">' + esc(p.level) + ' · ' + esc(p.mode) + '</span></div>' +
                '<button type="button" class="cab-fav-btn is-fav" data-cab-fav-prog="' + esc(p.id) + '">★ Убрать</button>' +
              '</div>' +
              '<h3 class="cab-ege-title">' + esc(p.name) + '</h3>' +
              '<div class="cab-ege-meta">' +
                '<span>Бюджет: <strong>' + esc(p.budgetSeats) + '</strong></span>' +
                '<span>· Проходной 2026: <strong class="mono">' + (score !== null ? score + ' б.' : 'по ВИ') + '</strong></span>' +
                (p.tuition ? '<span>· ' + esc(p.tuition) + '</span>' : '') +
              '</div>' +
              '<div class="cab-ege-actions">' +
                '<button type="button" class="btn btn--secondary btn--sm" data-open-program="' + esc(p.id) + '">Подробнее о специальности →</button>' +
              '</div>' +
            '</article>'
          );
        }).join('')
        : '<div class="card cab-empty-box">Вы ещё не добавили программы в избранное. Нажмите «☆ В избранное» в калькуляторе ЕГЭ или карточке специальности.</div>';

      return (
        '<div class="cab-panel">' +
          '<div class="cab-toolbar">' +
            '<div><h2 class="cab-section-h">Избранные специальности (' + favProgs.length + ')</h2><p class="cab-section-sub">Синхронизируются с разделом «Программы» и карточками приёма 2026</p></div>' +
            '<a href="#programs" class="btn btn--primary btn--sm" data-route-link="programs">Открыть все 19 программ →</a>' +
          '</div>' +
          '<div class="cab-ege-grid">' + favCardsHtml + '</div>' +
        '</div>'
      );
    }

    if (activeTab === 'checklist') {
      var chkHtml = store.checklist.map(function (c) {
        return (
          '<label class="card cab-check-item' + (c.done ? ' is-done' : '') + '">' +
            '<input type="checkbox" data-cab-checklist="' + esc(c.id) + '"' + (c.done ? ' checked' : '') + '>' +
            '<div>' +
              '<div class="cab-check-title">' + esc(c.title) + '</div>' +
              '<div class="cab-muted-sm">' + esc(c.note) + '</div>' +
            '</div>' +
          '</label>'
        );
      }).join('');

      return (
        '<div class="cab-panel">' +
          '<div class="card cab-progress-card">' +
            '<div class="cab-box-head">' +
              '<div><h2 class="cab-section-h">Чек-лист документов поступающего 2026</h2><p class="cab-section-sub">Готовность пакета документов: <strong>' + doneDocs + ' из ' + totalDocs + '</strong></p></div>' +
              '<span class="cab-pts-badge mono">' + pctDocs + '%</span>' +
            '</div>' +
            '<div class="cab-progress-bar"><div class="cab-progress-fill" style="width:' + pctDocs + '%;"></div></div>' +
          '</div>' +
          '<div class="cab-stack" style="margin-top:16px;">' + chkHtml + '</div>' +
        '</div>'
      );
    }

    // Overview
    var topMatches = evalRes.egeList.slice(0, 3).map(function (item) {
      return (
        '<div class="cab-mini-row">' +
          '<span class="program-code">' + esc(item.program.code) + '</span>' +
          '<div class="cab-mini-body"><strong>' + esc(item.program.name) + '</strong><div class="cab-muted-sm">' + esc(item.statusLabel) + (item.total !== null ? ' · сумма ' + item.total : '') + '</div></div>' +
          '<button type="button" class="btn btn--secondary btn--sm" data-open-program="' + esc(item.program.id) + '">Открыть</button>' +
        '</div>'
      );
    }).join('');

    return (
      '<div class="cab-panel">' +
        '<div class="cab-kpi-grid">' +
          '<div class="card cab-kpi"><span class="cab-kpi-lbl">Лучшая сумма ЕГЭ + ИД</span><strong class="cab-kpi-val mono">' + (evalRes.bestTotal > 0 ? evalRes.bestTotal : '—') + '</strong><span class="cab-kpi-sub">учтён бонус ИД: +' + esc(store.egeScores.bonus || 0) + '</span></div>' +
          '<div class="card cab-kpi"><span class="cab-kpi-lbl">Проходите на бюджет</span><strong class="cab-kpi-val mono">' + evalRes.passCount + '</strong><span class="cab-kpi-sub">пороги и балл 2026</span></div>' +
          '<div class="card cab-kpi"><span class="cab-kpi-lbl">В избранном</span><strong class="cab-kpi-val mono">' + favProgs.length + '</strong><span class="cab-kpi-sub">сохранённых программ</span></div>' +
          '<div class="card cab-kpi"><span class="cab-kpi-lbl">Готовность документов</span><strong class="cab-kpi-val mono">' + pctDocs + '%</strong><span class="cab-kpi-sub">' + doneDocs + ' из ' + totalDocs + ' пунктов</span></div>' +
        '</div>' +
        '<div class="cab-two-col" style="margin-top:20px;">' +
          '<div class="card cab-overview-box">' +
            '<div class="cab-box-head"><h3>Подбор по вашим баллам ЕГЭ</h3><button type="button" class="btn btn--primary btn--sm" data-cab-tab="ege">Изменить баллы →</button></div>' +
            '<div class="cab-mini-list">' + topMatches + '</div>' +
          '</div>' +
          '<div class="card cab-overview-box">' +
            '<div class="cab-box-head"><h3>Приёмная комиссия ЗабГУ</h3><span class="tag tag--copper">с 20 июня 2026</span></div>' +
            '<p class="cab-muted-sm" style="margin-bottom:10px;">г. Чита, ул. Бабушкина, д. 129 · Пн–Пт 09:00–17:00, Сб 09:00–13:00</p>' +
            '<div class="cab-contact-rows">' +
              '<div class="cab-copy-line"><a href="tel:+73022351635" class="ct-contact-link">+7 (3022) 35-16-35</a><button type="button" class="ct-copy-btn" data-copy-text="+7 (3022) 35-16-35" data-copy-label="Телефон приёмной комиссии">Копир.</button></div>' +
              '<div class="cab-copy-line"><a href="mailto:postupaivzabgu@mail.ru" class="ct-contact-link">postupaivzabgu@mail.ru</a><button type="button" class="ct-copy-btn" data-copy-text="postupaivzabgu@mail.ru" data-copy-label="Почта приёмной комиссии">Копир.</button></div>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>'
    );
  }

  function renderTeacherView(store, activeTab) {
    var S = window.GA_CABINET_SEED;
    var curWeek = store.ui.weekType || 'upper';
    var curDay = store.ui.day || 'Пн';
    var reg = store.groupRegister || [];
    var admittedCnt = reg.filter(function (r) { return r.admission !== 'Задолженность'; }).length;

    if (activeTab === 'schedule') {
      return renderScheduleBlock(S.teacherSchedule, curWeek, curDay, 'А.А. Якимов · НОЦ ГФ и ОГР');
    }

    if (activeTab === 'register') {
      var rowsHtml = reg.map(function (r) {
        var gradeOpts = ['5', '4', '3', 'Зачёт', '—'].map(function (gr) {
          return '<option value="' + gr + '"' + (r.grade === gr ? ' selected' : '') + '>' + gr + '</option>';
        }).join('');
        var admOpts = ['Допущен', 'Автомат', 'Задолженность'].map(function (ad) {
          return '<option value="' + ad + '"' + (r.admission === ad ? ' selected' : '') + '>' + ad + '</option>';
        }).join('');
        return (
          '<tr>' +
            '<td data-label="Студент"><strong>' + esc(r.studentName) + '</strong>' + (r.gradeId ? ' <span class="tag tag--brand">Синхр. со студентом</span>' : '') + '</td>' +
            '<td data-label="Посещаемость"><span class="mono">' + esc(r.attendance) + '</span></td>' +
            '<td data-label="Рейтинг"><span class="mono">' + esc(r.points) + '</span></td>' +
            '<td data-label="Оценка"><select class="cab-inline-select" data-cab-reg-id="' + esc(r.id) + '" data-cab-reg-field="grade">' + gradeOpts + '</select></td>' +
            '<td data-label="Допуск"><select class="cab-inline-select" data-cab-reg-id="' + esc(r.id) + '" data-cab-reg-field="admission">' + admOpts + '</select></td>' +
          '</tr>'
        );
      }).join('');

      return (
        '<div class="cab-panel">' +
          '<div class="cab-section-intro">' +
            '<h2 class="cab-section-h">Интерактивная ведомость группы ОГР-23-1</h2>' +
            '<p class="cab-section-sub">Дисциплина: <strong>Открытые горные работы</strong> · изменение оценки первой строки сразу обновляет зачётку студента Дмитрия Иванова</p>' +
          '</div>' +
          '<div class="card cab-table-card">' +
            '<table class="cab-table">' +
              '<thead><tr><th>Студент</th><th>Посещаемость</th><th>Балл</th><th>Оценка</th><th>Статус допуска</th></tr></thead>' +
              '<tbody>' + rowsHtml + '</tbody>' +
            '</table>' +
          '</div>' +
        '</div>'
      );
    }

    if (activeTab === 'announcements') {
      var depts = (window.GA_DATA && window.GA_DATA.departments) || [];
      var deptsHtml = depts.map(function (d) {
        return (
          '<article class="card cab-dept-mini">' +
            '<div style="display:flex;justify-content:space-between;gap:8px;align-items:center;"><span class="tag tag--brand mono">' + esc(d.code) + '</span><span class="cab-muted-sm">' + esc(d.phone) + '</span></div>' +
            '<strong>' + esc(d.name) + '</strong>' +
            '<span class="cab-muted-sm">' + esc(d.head) + '</span>' +
          '</article>'
        );
      }).join('');

      return (
        '<div class="cab-panel cab-two-col">' +
          '<div class="cab-col">' +
            '<h2 class="cab-section-h">Опубликовать объявление студентам</h2>' +
            '<form class="card cab-form-card" data-cab-form="add-announcement" style="margin-top:12px;">' +
              '<div class="cab-field"><label for="cab-ann-title">Заголовок объявления</label><input id="cab-ann-title" name="title" type="text" required placeholder="Например: Консультация по курсовому проекту в четверг"></div>' +
              '<div class="cab-field"><label for="cab-ann-tag">Рубрика</label><select id="cab-ann-tag" name="tag"><option>Учёба</option><option>Срочно</option><option>Наука</option><option>МОСГ</option></select></div>' +
              '<div class="cab-field"><label for="cab-ann-body">Текст для студентов</label><textarea id="cab-ann-body" name="body" rows="3" required placeholder="Укажите аудиторию, сроки сдачи или список групп..."></textarea></div>' +
              '<button type="submit" class="btn btn--primary btn--sm">Опубликовать в ленте кабинета</button>' +
            '</form>' +
            '<div class="cab-stack" style="margin-top:16px;">' + renderAnnouncementsList(store.announcements, true) + '</div>' +
          '</div>' +
          '<div class="cab-col">' +
            '<h2 class="cab-section-h">Кафедры Горной академии (' + depts.length + ')</h2>' +
            '<div class="cab-stack" style="margin-top:12px;">' + deptsHtml + '</div>' +
          '</div>' +
        '</div>'
      );
    }

    // Overview
    var weekLessons = 0;
    DAYS.forEach(function (d) { weekLessons += ((S.teacherSchedule[curWeek] && S.teacherSchedule[curWeek][d]) || []).length; });
    return (
      '<div class="cab-panel">' +
        '<div class="cab-kpi-grid">' +
          '<div class="card cab-kpi"><span class="cab-kpi-lbl">Пар и приёмов на неделе</span><strong class="cab-kpi-val mono">' + weekLessons + '</strong><span class="cab-kpi-sub">' + (curWeek === 'upper' ? 'Числитель' : 'Знаменатель') + '</span></div>' +
          '<div class="card cab-kpi"><span class="cab-kpi-lbl">Студентов в ведомости</span><strong class="cab-kpi-val mono">' + reg.length + '</strong><span class="cab-kpi-sub">группа ОГР-23-1</span></div>' +
          '<div class="card cab-kpi"><span class="cab-kpi-lbl">Допущено к экзамену</span><strong class="cab-kpi-val mono">' + admittedCnt + ' / ' + reg.length + '</strong><span class="cab-kpi-sub">включая «Автомат»</span></div>' +
          '<div class="card cab-kpi"><span class="cab-kpi-lbl">Объявлений активно</span><strong class="cab-kpi-val mono">' + store.announcements.length + '</strong><span class="cab-kpi-sub">видны студентам</span></div>' +
        '</div>' +
        '<div class="cab-two-col" style="margin-top:20px;">' +
          '<div class="card cab-overview-box">' +
            '<div class="cab-box-head"><h3>Контроль ведомости ОГР-23-1</h3><button type="button" class="btn btn--primary btn--sm" data-cab-tab="register">Открыть ведомость →</button></div>' +
            '<p class="cab-muted-sm">Быстрая правка оценок и допусков группы с мгновенной синхронизацией в зачётку студента.</p>' +
          '</div>' +
          '<div class="card cab-overview-box">' +
            '<div class="cab-box-head"><h3>Лента объявлений</h3><button type="button" class="btn btn--secondary btn--sm" data-cab-tab="announcements">Добавить →</button></div>' +
            '<div class="cab-stack">' + renderAnnouncementsList(store.announcements.slice(0, 2), false) + '</div>' +
          '</div>' +
        '</div>' +
      '</div>'
    );
  }

  function renderMosgView(store, activeTab) {
    var pendingApps = store.mosgApplications.filter(function (a) { return a.status === 'pending' || a.status === 'review'; });
    var approvedApps = store.mosgApplications.filter(function (a) { return a.status === 'approved'; });
    var upcomingEvs = store.mosgEvents.filter(function (e) { return !e.done; });
    var unverifiedAch = store.achievements.filter(function (a) { return !a.verified; });
    var dirs = (window.GA_DATA && window.GA_DATA.mosg && window.GA_DATA.mosg.directions) || [];

    if (activeTab === 'applications') {
      var stFilter = store.ui.appStatusFilter || 'all';
      var filtered = store.mosgApplications.filter(function (a) {
        return stFilter === 'all' || a.status === stFilter;
      });
      var filtersHtml = [
        { k: 'all', lbl: 'Все (' + store.mosgApplications.length + ')' },
        { k: 'pending', lbl: 'Новые' },
        { k: 'review', lbl: 'На уточнении' },
        { k: 'approved', lbl: 'Приняты' }
      ].map(function (f) {
        return '<button type="button" class="filter-pill' + (stFilter === f.k ? ' is-active' : '') + '" data-cab-app-filter="' + f.k + '">' + esc(f.lbl) + '</button>';
      }).join('');

      var appsHtml = filtered.length
        ? filtered.map(function (app) {
          var sm = statusMeta(app.status);
          return (
            '<article class="card cab-app-card">' +
              '<div class="cab-app-top">' +
                '<div>' +
                  '<strong>' + esc(app.studentName) + '</strong> <span class="tag tag--muted mono">' + esc(app.group) + '</span>' +
                  '<div class="cab-muted-sm">Направление: <strong>' + esc(getDirectionName(app.directionId)) + '</strong> · ' + esc(app.date) + '</div>' +
                '</div>' +
                '<span class="tag ' + sm.cls + '">' + esc(sm.label) + '</span>' +
              '</div>' +
              '<p class="cab-app-comment">' + esc(app.comment) + '</p>' +
              '<div class="cab-app-actions">' +
                '<button type="button" class="btn btn--primary btn--sm" data-cab-app-status="' + esc(app.id) + '" data-status="approved">Принять в актив</button>' +
                '<button type="button" class="btn btn--secondary btn--sm" data-cab-app-status="' + esc(app.id) + '" data-status="review">На уточнение</button>' +
                '<button type="button" class="btn btn--secondary btn--sm" data-cab-app-status="' + esc(app.id) + '" data-status="rejected">Отклонить</button>' +
              '</div>' +
            '</article>'
          );
        }).join('')
        : '<div class="card cab-empty-box">В выбранном фильтре заявок нет.</div>';

      return (
        '<div class="cab-panel">' +
          '<div class="cab-section-intro"><h2 class="cab-section-h">Входящие заявки в 7 направлений МОСГ</h2><p class="cab-section-sub">Изменение статуса заявки сразу отображается в личном кабинете студента</p></div>' +
          '<div class="cab-day-row">' + filtersHtml + '</div>' +
          '<div class="cab-stack">' + appsHtml + '</div>' +
        '</div>'
      );
    }

    if (activeTab === 'events') {
      var dirOpts = dirs.map(function (d) { return '<option value="' + esc(d.id) + '">' + esc(d.name) + '</option>'; }).join('');
      var eventsHtml = store.mosgEvents.map(function (ev) {
        return (
          '<article class="card cab-ev-card' + (ev.done ? ' is-done' : '') + '">' +
            '<div class="cab-app-top">' +
              '<div>' +
                '<div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:4px;"><span class="tag tag--brand">' + esc(getDirectionName(ev.directionId)) + '</span><span class="mono cab-muted-sm">' + esc(ev.date) + '</span></div>' +
                '<h3 class="cab-ach-title">' + esc(ev.title) + '</h3>' +
                '<span class="cab-muted-sm">' + esc(ev.place) + '</span>' +
              '</div>' +
              '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">' +
                '<button type="button" class="btn btn--secondary btn--sm" data-cab-ev-toggle="' + esc(ev.id) + '">' + (ev.done ? 'Проведено ✓' : 'Запланировано') + '</button>' +
                '<button type="button" class="cab-icon-del" data-cab-ev-del="' + esc(ev.id) + '" aria-label="Удалить мероприятие">✕</button>' +
              '</div>' +
            '</div>' +
          '</article>'
        );
      }).join('');

      return (
        '<div class="cab-panel cab-two-col">' +
          '<div class="cab-col">' +
            '<h2 class="cab-section-h">Запланировать событие МОСГ</h2>' +
            '<form class="card cab-form-card" data-cab-form="add-event" style="margin-top:12px;">' +
              '<div class="cab-field"><label for="cab-ev-title">Название события</label><input id="cab-ev-title" name="title" type="text" required placeholder="Например: Интеллектуальный квиз для первокурсников"></div>' +
              '<div class="cab-form-row">' +
                '<div class="cab-field"><label for="cab-ev-date">Дата и время</label><input id="cab-ev-date" name="date" type="text" placeholder="12 дек 2026, 16:00"></div>' +
                '<div class="cab-field"><label for="cab-ev-dir">Направление</label><select id="cab-ev-dir" name="directionId">' + dirOpts + '</select></div>' +
              '</div>' +
              '<div class="cab-field"><label for="cab-ev-place">Площадка</label><input id="cab-ev-place" name="place" type="text" value="ул. Кастринская, 1, к. 2"></div>' +
              '<button type="submit" class="btn btn--primary btn--sm">Добавить событие</button>' +
            '</form>' +
          '</div>' +
          '<div class="cab-col">' +
            '<h2 class="cab-section-h">Календарь мероприятий (' + store.mosgEvents.length + ')</h2>' +
            '<div class="cab-stack" style="margin-top:12px;">' + eventsHtml + '</div>' +
          '</div>' +
        '</div>'
      );
    }

    if (activeTab === 'team') {
      var achVerifyHtml = store.achievements.map(function (a) {
        return (
          '<article class="card cab-ach-card">' +
            '<div class="cab-ach-head">' +
              '<div><strong>' + esc(a.title) + '</strong><div class="cab-muted-sm">' + esc(a.category) + ' · ' + esc(a.level) + ' · +' + esc(a.points) + ' б.</div></div>' +
              '<button type="button" class="btn ' + (a.verified ? 'btn--primary' : 'btn--secondary') + ' btn--sm" data-cab-ach-verify="' + esc(a.id) + '">' + (a.verified ? 'Подтверждено ✓' : 'Подтвердить участие') + '</button>' +
            '</div>' +
          '</article>'
        );
      }).join('');

      var team = (window.GA_DATA && window.GA_DATA.mosg && window.GA_DATA.mosg.team) || [];
      var teamMiniHtml = team.map(function (m) {
        return (
          '<div class="card cab-team-mini">' +
            '<strong>' + esc(m.name) + '</strong>' +
            '<span class="tag tag--brand">' + esc(m.shortRole || m.role) + '</span>' +
            '<span class="cab-muted-sm">' + esc(m.group) + '</span>' +
          '</div>'
        );
      }).join('');

      return (
        '<div class="cab-panel cab-two-col">' +
          '<div class="cab-col">' +
            '<h2 class="cab-section-h">Подтверждение достижений студентов</h2>' +
            '<p class="cab-section-sub">Отметка актива засчитывает баллы в студенческом портфолио ПГАС</p>' +
            '<div class="cab-stack" style="margin-top:12px;">' + achVerifyHtml + '</div>' +
          '</div>' +
          '<div class="cab-col">' +
            '<h2 class="cab-section-h">Совет и министры МОСГ (' + team.length + ')</h2>' +
            '<div class="cab-team-mini-grid" style="margin-top:12px;">' + teamMiniHtml + '</div>' +
          '</div>' +
        '</div>'
      );
    }

    // Overview
    var latestAppRow = pendingApps[0] || store.mosgApplications[0];
    return (
      '<div class="cab-panel">' +
        '<div class="cab-kpi-grid">' +
          '<div class="card cab-kpi"><span class="cab-kpi-lbl">Новых / на уточнении</span><strong class="cab-kpi-val mono">' + pendingApps.length + '</strong><span class="cab-kpi-sub">заявки в актив МОСГ</span></div>' +
          '<div class="card cab-kpi"><span class="cab-kpi-lbl">Принято в актив</span><strong class="cab-kpi-val mono">' + approvedApps.length + '</strong><span class="cab-kpi-sub">в 7 министерств</span></div>' +
          '<div class="card cab-kpi"><span class="cab-kpi-lbl">Предстоящих событий</span><strong class="cab-kpi-val mono">' + upcomingEvs.length + '</strong><span class="cab-kpi-sub">в календаре МОСГ</span></div>' +
          '<div class="card cab-kpi"><span class="cab-kpi-lbl">Ждут подтверждения</span><strong class="cab-kpi-val mono">' + unverifiedAch.length + '</strong><span class="cab-kpi-sub">достижений на ПГАС</span></div>' +
        '</div>' +
        '<div class="cab-two-col" style="margin-top:20px;">' +
          '<div class="card cab-overview-box">' +
            '<div class="cab-box-head"><h3>Последняя заявка студента</h3><button type="button" class="btn btn--primary btn--sm" data-cab-tab="applications">Все заявки →</button></div>' +
            (latestAppRow
              ? '<div class="cab-mini-row"><div class="cab-mini-body"><strong>' + esc(latestAppRow.studentName) + ' (' + esc(latestAppRow.group) + ')</strong><div class="cab-muted-sm">' + esc(getDirectionName(latestAppRow.directionId)) + ' — ' + esc(latestAppRow.comment) + '</div></div><span class="tag ' + statusMeta(latestAppRow.status).cls + '">' + esc(statusMeta(latestAppRow.status).label) + '</span></div>'
              : '<div class="cab-muted-sm">Заявок пока нет.</div>') +
          '</div>' +
          '<div class="card cab-overview-box">' +
            '<div class="cab-box-head"><h3>Ближайшие события МОСГ</h3><button type="button" class="btn btn--secondary btn--sm" data-cab-tab="events">Календарь →</button></div>' +
            '<div class="cab-mini-list">' +
              upcomingEvs.slice(0, 2).map(function (ev) {
                return '<div class="cab-mini-row"><div class="cab-mini-body"><strong>' + esc(ev.title) + '</strong><div class="cab-muted-sm">' + esc(ev.date) + ' · ' + esc(ev.place) + '</div></div></div>';
              }).join('') +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>'
    );
  }

  /* ==================== MAIN ENTRY RENDER ==================== */
  function renderAuthView() {
    var S = window.GA_CABINET_SEED;
    var cardsHtml = ROLE_ORDER.map(function (rId) {
      var role = S.roles[rId];
      return (
        '<article class="card cab-role-card">' +
          '<div class="cab-role-top">' +
            '<span class="cab-role-icon" aria-hidden="true">' + role.icon + '</span>' +
            '<span class="tag tag--brand">' + esc(role.badge) + '</span>' +
          '</div>' +
          '<h2 class="cab-role-title">' + esc(role.label) + '</h2>' +
          '<p class="cab-role-desc">' + esc(role.desc) + '</p>' +
          '<div class="cab-role-demo-meta">' +
            '<span>Демо-профиль: <strong>' + esc(role.defaultProfile.name) + '</strong></span>' +
          '</div>' +
          '<button type="button" class="btn btn--primary btn--sm" data-cab-login-role="' + esc(rId) + '" aria-label="Войти как ' + esc(role.label) + '">Войти в кабинет <span class="btn-arrow" aria-hidden="true">→</span></button>' +
        '</article>'
      );
    }).join('');

    var optsHtml = ROLE_ORDER.map(function (rId) {
      return '<option value="' + esc(rId) + '">' + esc(S.roles[rId].label) + '</option>';
    }).join('');

    return (
      '<section class="cab-auth-hero">' +
        '<div class="banner-spotlight" aria-hidden="true"></div>' +
        '<div class="container">' +
          '<div class="breadcrumb"><a href="#home" data-route-link="home">Главная</a> <span>/</span> <span>Личный кабинет</span></div>' +
          '<h1 class="cab-hero-title">Единый личный кабинет<br><span class="slogan-line">Горной академии ЗабГУ</span></h1>' +
          '<p class="cab-hero-lead">Выберите роль для мгновенного входа в демонстрационный режим. Все изменения сохраняются прямо в вашем браузере и синхронизируются между ролями (заявки в МОСГ, оценки ведомости и избранные программы 2026).</p>' +
          '<div class="cab-roles-grid">' + cardsHtml + '</div>' +
        '</div>' +
      '</section>' +
      '<section class="section cab-custom-login-sec">' +
        '<div class="container">' +
          '<form class="card cab-custom-login-card" data-cab-form="custom-login">' +
            '<div>' +
              '<span class="eyebrow">Персонализированный вход</span>' +
              '<h2 style="margin-top:8px;font-size:1.25rem;">Войти под своим именем и группой</h2>' +
              '<p class="cab-muted-sm" style="margin-top:4px;">Данные хранятся локально в браузере без отправки на сторонние серверы.</p>' +
            '</div>' +
            '<div class="cab-custom-login-fields">' +
              '<div class="cab-field"><label for="cab-login-role">Роль</label><select id="cab-login-role" name="role">' + optsHtml + '</select></div>' +
              '<div class="cab-field"><label for="cab-login-name">ФИО или имя</label><input id="cab-login-name" name="name" type="text" required placeholder="Например: Петров Андрей"></div>' +
              '<div class="cab-field"><label for="cab-login-sub">Группа / город / должность</label><input id="cab-login-sub" name="subtitle" type="text" placeholder="Например: гр. ГД-24-1"></div>' +
              '<div class="cab-field cab-field--submit"><button type="submit" class="btn btn--primary">Войти в кабинет →</button></div>' +
            '</div>' +
          '</form>' +
        '</div>' +
      '</section>'
    );
  }

  function render() {
    var store = window.GA_CABINET_STORE.get();
    var S = window.GA_CABINET_SEED;
    if (!store.session.loggedIn) {
      return renderAuthView();
    }

    var roleId = store.session.role || 'student';
    var roleMeta = S.roles[roleId] || S.roles.student;
    var prof = store.profiles[roleId] || roleMeta.defaultProfile;
    var tabs = ROLE_TABS[roleId] || ROLE_TABS.student;
    var activeTab = store.ui.activeTabByRole[roleId] || 'overview';
    if (!tabs.some(function (t) { return t.id === activeTab; })) {
      activeTab = 'overview';
    }

    var avatarHtml = prof.avatar
      ? '<img src="' + esc(prof.avatar) + '" alt="' + esc(prof.name) + '" class="cab-avatar-img" onerror="window.GA_IMG_ERR && window.GA_IMG_ERR(this)">'
      : '<span class="cab-avatar-initials" aria-hidden="true">' + esc(initialsOf(prof.name)) + '</span>';

    var roleSwitchHtml = ROLE_ORDER.map(function (rId) {
      var r = S.roles[rId];
      var cls = rId === roleId ? 'cab-switch-btn is-active' : 'cab-switch-btn';
      return '<button type="button" class="' + cls + '" data-cab-switch-role="' + esc(rId) + '">' + r.icon + ' ' + esc(r.label) + '</button>';
    }).join('');

    var tabsHtml = tabs.map(function (t) {
      var cls = t.id === activeTab ? 'cab-tab-btn is-active' : 'cab-tab-btn';
      return '<button type="button" class="' + cls + '" data-cab-tab="' + esc(t.id) + '">' + esc(t.label) + '</button>';
    }).join('');

    var latestAnn = store.announcements && store.announcements[0];
    var bannerHtml = latestAnn
      ? '<div class="cab-ann-banner">' +
          '<span class="tag tag--dark-mint">' + esc(latestAnn.tag) + '</span>' +
          '<span class="cab-ann-banner-text"><strong>' + esc(latestAnn.title) + '</strong> — ' + esc(latestAnn.date) + '</span>' +
        '</div>'
      : '';

    var bodyHtml = '';
    if (roleId === 'student') bodyHtml = renderStudentView(store, activeTab);
    else if (roleId === 'applicant') bodyHtml = renderApplicantView(store, activeTab);
    else if (roleId === 'teacher') bodyHtml = renderTeacherView(store, activeTab);
    else if (roleId === 'mosg') bodyHtml = renderMosgView(store, activeTab);

    return (
      '<section class="cab-hero">' +
        '<div class="banner-spotlight" aria-hidden="true"></div>' +
        '<div class="container">' +
          '<div class="cab-hero-top">' +
            '<div class="cab-profile-wrap">' +
              '<div class="cab-avatar-box">' + avatarHtml + '</div>' +
              '<div class="cab-profile-copy">' +
                '<div class="cab-profile-badges">' +
                  '<span class="tag tag--dark-mint">' + esc(roleMeta.label) + '</span>' +
                  '<span class="tag tag--dark-subtle mono">' + esc(prof.recordBook) + '</span>' +
                '</div>' +
                '<h1 class="cab-profile-name">' + esc(prof.name) + '</h1>' +
                '<p class="cab-profile-sub">' + esc(prof.subtitle) + ' · ' + esc(prof.email) + '</p>' +
              '</div>' +
            '</div>' +
            '<div class="cab-hero-controls">' +
              '<button type="button" class="btn btn--ghost-dark btn--sm" data-cab-reset>Сбросить демо</button>' +
              '<button type="button" class="btn btn--ghost-dark btn--sm" data-cab-logout>Сменить профиль / Выйти</button>' +
            '</div>' +
          '</div>' +
          bannerHtml +
          '<div class="cab-role-switcher" role="group" aria-label="Быстрое переключение роли">' + roleSwitchHtml + '</div>' +
        '</div>' +
      '</section>' +
      '<section class="section cab-workspace">' +
        '<div class="container">' +
          '<div class="cab-tabs-bar" role="tablist" aria-label="Разделы роли">' + tabsHtml + '</div>' +
          '<div class="cab-tab-content">' + bodyHtml + '</div>' +
        '</div>' +
      '</section>'
    );
  }

  function syncHeaderBtn(currentRoute) {
    var btn = document.getElementById('btn-account');
    if (!btn || !window.GA_CABINET_STORE) return;
    var st = window.GA_CABINET_STORE.get();
    var S = window.GA_CABINET_SEED;
    var loggedIn = Boolean(st.session && st.session.loggedIn);
    var roleLbl = loggedIn && S && S.roles[st.session.role] ? S.roles[st.session.role].label : '';
    btn.classList.toggle('is-active', currentRoute === 'cabinet');
    btn.classList.toggle('is-logged-in', loggedIn);
    var labelText = loggedIn ? ('Личный кабинет · ' + roleLbl) : 'Личный кабинет';
    btn.setAttribute('title', labelText);
    btn.setAttribute('aria-label', labelText);
  }

  /* ==================== DELEGATED EVENT HANDLERS ==================== */
  function handleClick(e, api) {
    var store = window.GA_CABINET_STORE;
    var target = e.target;

    var loginBtn = target.closest('[data-cab-login-role]');
    if (loginBtn) {
      var rId = loginBtn.getAttribute('data-cab-login-role');
      store.login(rId);
      api.render();
      api.toast('Вход выполнен: ' + window.GA_CABINET_SEED.roles[rId].label);
      return true;
    }

    var swBtn = target.closest('[data-cab-switch-role]');
    if (swBtn) {
      var nextRole = swBtn.getAttribute('data-cab-switch-role');
      store.switchRole(nextRole);
      api.render();
      api.toast('Активная роль: ' + window.GA_CABINET_SEED.roles[nextRole].label);
      return true;
    }

    if (target.closest('[data-cab-logout]')) {
      store.logout();
      api.render();
      api.toast('Вы вышли из профиля кабинета');
      return true;
    }

    if (target.closest('[data-cab-reset]')) {
      var curRole = store.get().session.role;
      store.resetDemoData();
      store.switchRole(curRole);
      api.render();
      api.toast('Демо-данные сброшены к исходному состоянию');
      return true;
    }

    var tabBtn = target.closest('[data-cab-tab]');
    if (tabBtn) {
      store.setTab(tabBtn.getAttribute('data-cab-tab'));
      api.render();
      return true;
    }

    var weekBtn = target.closest('[data-cab-week]');
    if (weekBtn) {
      store.setUi('weekType', weekBtn.getAttribute('data-cab-week'));
      api.render();
      return true;
    }

    var dayBtn = target.closest('[data-cab-day]');
    if (dayBtn) {
      store.setUi('day', dayBtn.getAttribute('data-cab-day'));
      api.render();
      return true;
    }

    var semBtn = target.closest('[data-cab-sem]');
    if (semBtn) {
      var rawSem = semBtn.getAttribute('data-cab-sem');
      store.setUi('gradeSemester', rawSem === 'all' ? 'all' : (parseInt(rawSem, 10) || 5));
      api.render();
      return true;
    }

    var achFilterBtn = target.closest('[data-cab-ach-filter]');
    if (achFilterBtn) {
      store.setUi('achFilter', achFilterBtn.getAttribute('data-cab-ach-filter'));
      api.render();
      return true;
    }

    var achDelBtn = target.closest('[data-cab-ach-del]');
    if (achDelBtn) {
      store.deleteAchievement(achDelBtn.getAttribute('data-cab-ach-del'));
      api.render();
      api.toast('Запись удалена из портфолио');
      return true;
    }

    var achVerifyBtn = target.closest('[data-cab-ach-verify]');
    if (achVerifyBtn) {
      store.toggleVerifyAchievement(achVerifyBtn.getAttribute('data-cab-ach-verify'));
      api.render();
      api.toast('Статус подтверждения достижений обновлён');
      return true;
    }

    var appFilterBtn = target.closest('[data-cab-app-filter]');
    if (appFilterBtn) {
      store.setUi('appStatusFilter', appFilterBtn.getAttribute('data-cab-app-filter'));
      api.render();
      return true;
    }

    var appStatusBtn = target.closest('[data-cab-app-status]');
    if (appStatusBtn) {
      var appId = appStatusBtn.getAttribute('data-cab-app-status');
      var stVal = appStatusBtn.getAttribute('data-status');
      store.setMosgApplicationStatus(appId, stVal);
      api.render();
      api.toast('Статус заявки в МОСГ обновлён: ' + statusMeta(stVal).label);
      return true;
    }

    var evToggleBtn = target.closest('[data-cab-ev-toggle]');
    if (evToggleBtn) {
      store.toggleMosgEvent(evToggleBtn.getAttribute('data-cab-ev-toggle'));
      api.render();
      return true;
    }

    var evDelBtn = target.closest('[data-cab-ev-del]');
    if (evDelBtn) {
      store.deleteMosgEvent(evDelBtn.getAttribute('data-cab-ev-del'));
      api.render();
      api.toast('Мероприятие удалено из списка');
      return true;
    }

    var annDelBtn = target.closest('[data-cab-ann-del]');
    if (annDelBtn) {
      store.deleteAnnouncement(annDelBtn.getAttribute('data-cab-ann-del'));
      api.render();
      api.toast('Объявление удалено');
      return true;
    }

    var favProgBtn = target.closest('[data-cab-fav-prog]');
    if (favProgBtn) {
      var pId = favProgBtn.getAttribute('data-cab-fav-prog');
      var added = store.toggleFavoriteProgram(pId);
      if (favProgBtn.classList.contains('cab-modal-fav-btn')) {
        favProgBtn.classList.toggle('is-fav', added);
        favProgBtn.textContent = added ? '★ В избранном' : '☆ В избранное';
        if (document.querySelector('.cab-workspace')) {
          api.render();
        }
      } else {
        api.render();
      }
      api.toast(added ? 'Программа добавлена в избранное' : 'Убрано из избранного');
      return true;
    }

    return false;
  }

  function handleSubmit(e, api) {
    var form = e.target.closest('[data-cab-form]');
    if (!form) return false;
    e.preventDefault();

    var store = window.GA_CABINET_STORE;
    var kind = form.getAttribute('data-cab-form');
    var fd = new FormData(form);

    if (kind === 'custom-login') {
      var role = fd.get('role') || 'student';
      var name = String(fd.get('name') || '').trim();
      if (!name) return true;
      store.login(role, name, String(fd.get('subtitle') || '').trim());
      api.render();
      api.toast('Добро пожаловать в личный кабинет!');
      return true;
    }

    if (kind === 'add-achievement') {
      store.addAchievement({
        title: fd.get('title'),
        category: fd.get('category'),
        level: fd.get('level')
      });
      api.render();
      api.toast('Достижение добавлено в портфолио');
      return true;
    }

    if (kind === 'mosg-apply') {
      store.submitMosgApplication(fd.get('directionId'), fd.get('comment'));
      api.render();
      api.toast('Заявка отправлена в выбранное направление МОСГ');
      return true;
    }

    if (kind === 'add-event') {
      store.addMosgEvent({
        title: fd.get('title'),
        date: fd.get('date'),
        directionId: fd.get('directionId'),
        place: fd.get('place')
      });
      api.render();
      api.toast('Мероприятие добавлено в календарь МОСГ');
      return true;
    }

    if (kind === 'add-announcement') {
      store.addAnnouncement({
        title: fd.get('title'),
        tag: fd.get('tag'),
        body: fd.get('body')
      });
      api.render();
      api.toast('Объявление опубликовано');
      return true;
    }

    return false;
  }

  function handleInput(e) {
    var inp = e.target.closest('[data-cab-ege]');
    if (!inp) return false;
    var key = inp.getAttribute('data-cab-ege');
    var store = window.GA_CABINET_STORE;
    store.setEgeScore(key, inp.value);

    // Reflect clamped value cleanly without unmounting input
    var clamped = store.get().egeScores[key];
    var normalized = clamped === '' ? '' : String(clamped);
    if (inp.value !== normalized && inp.value !== '') {
      inp.value = normalized;
    }

    var rendered = renderEgeSummaryAndResultsHtml(store.get());
    var summaryEl = document.getElementById('cab-ege-summary');
    var resultsEl = document.getElementById('cab-ege-results');
    if (summaryEl) summaryEl.innerHTML = rendered.summaryHtml;
    if (resultsEl) resultsEl.innerHTML = rendered.resultsHtml;
    return true;
  }

  function handleChange(e, api) {
    var target = e.target;
    var store = window.GA_CABINET_STORE;

    var chk = target.closest('[data-cab-checklist]');
    if (chk) {
      store.toggleChecklist(chk.getAttribute('data-cab-checklist'));
      api.render();
      return true;
    }

    var regSel = target.closest('[data-cab-reg-id]');
    if (regSel) {
      var regId = regSel.getAttribute('data-cab-reg-id');
      var field = regSel.getAttribute('data-cab-reg-field');
      var patch = {};
      patch[field] = regSel.value;
      store.updateRegisterRow(regId, patch);
      api.render();
      api.toast('Ведомость группы ОГР-23-1 обновлена');
      return true;
    }

    return false;
  }

  window.GA_CABINET_UI = {
    render: render,
    syncHeaderBtn: syncHeaderBtn,
    handleClick: handleClick,
    handleSubmit: handleSubmit,
    handleInput: handleInput,
    handleChange: handleChange
  };
})();
