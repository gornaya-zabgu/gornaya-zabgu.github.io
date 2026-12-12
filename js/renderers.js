/* Pure HTML Renderers for «Горная академия» ЗабГУ & МОСГ */
(function () {
  function esc(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function renderImg(imgObj, className, eager) {
    if (!imgObj) return '';
    var cls = className ? ' class="' + esc(className) + '"' : '';
    var loading = eager ? 'loading="eager"' : 'loading="lazy"';
    var styleAttr = imgObj.objectPosition ? ' style="object-position:' + esc(imgObj.objectPosition) + ';"' : '';
    var fallbackAttr = imgObj.fallbackSrc
      ? ' data-fallback="' + esc(imgObj.fallbackSrc) + '"'
      : '';
    return (
      '<img src="' + esc(imgObj.src) + '"' +
      fallbackAttr +
      cls +
      styleAttr +
      ' alt="' + esc(imgObj.alt || '') + '" ' +
      loading +
      ' decoding="async" onerror="window.GA_IMG_ERR && window.GA_IMG_ERR(this)">'
    );
  }

  function renderPartnerLogo(partner) {
    if (!partner || !partner.logo) return '';
    var cls = partner.logo.darkSurface
      ? 'partner-logo-frame partner-logo-frame--dark'
      : 'partner-logo-frame';
    return '<div class="' + cls + '">' + renderImg(partner.logo, 'partner-logo-img', false) + '</div>';
  }

  function getNews() {
    var feed = window.GA_NEWS_FEED;
    if (feed && Array.isArray(feed.items) && feed.items.length) {
      return feed.items;
    }
    return (window.GA_DATA && Array.isArray(window.GA_DATA.news)) ? window.GA_DATA.news : [];
  }

  function getMosgGallery() {
    var feed = window.GA_NEWS_FEED;
    var raw = (feed && Array.isArray(feed.gallery) && feed.gallery.length)
      ? feed.gallery
      : ((window.GA_DATA && window.GA_DATA.mosg && Array.isArray(window.GA_DATA.mosg.gallery)) ? window.GA_DATA.mosg.gallery : []);
    return raw.slice().sort(function (a, b) {
      var da = a.isoDate || '';
      var db = b.isoDate || '';
      var cmp = db.localeCompare(da);
      if (cmp !== 0) return cmp;
      return String(b.id || '').localeCompare(String(a.id || ''));
    }).slice(0, 6);
  }

  function home(state) {
    var D = window.GA_DATA;
    var photos = D.heroPhotos || [];
    var idx = Math.max(0, Math.min(state.heroPhotoIndex || 0, photos.length - 1));
    var activePhoto = photos[idx];
    var heroImgStyle = activePhoto.objectPosition ? ' style="object-position:' + esc(activePhoto.objectPosition) + ';"' : '';

    var stats = [
      { val: 'с 1966 г.', lbl: 'Школа горняков' },
      { val: '82 места', lbl: 'Бюджет ГД и геология' },
      { val: '12 треков', lbl: 'Направлений' },
      { val: '55+ партнёров', lbl: 'Компаний и баз' }
    ];

    var statsHtml = stats.map(function (st) {
      return (
        '<div class="hero-stat-item">' +
          '<span class="hero-stat-val">' + esc(st.val) + '</span>' +
          '<span class="hero-stat-lbl">' + esc(st.lbl) + '</span>' +
        '</div>'
      );
    }).join('');

    var dotsHtml = photos.map(function (p, i) {
      var cls = i === idx ? 'showcase-dot is-active' : 'showcase-dot';
      return '<button type="button" class="' + cls + '" data-hero-dot="' + i + '" aria-label="Фото ' + (i + 1) + ': ' + esc(p.title) + '"></button>';
    }).join('');

    var allNews = getNews();
    var newsCategories = ['Все', 'Карьера', 'Партнёры', 'Наука', 'Студенты'];
    var activeCat = state.newsCategory || 'Все';
    var filteredNews = allNews.filter(function (n) {
      return activeCat === 'Все' || n.category === activeCat;
    });
    var visibleNews = state.showAllNews ? filteredNews : filteredNews.slice(0, 3);
    var syncNoteHtml = (window.GA_NEWS_FEED && window.GA_NEWS_FEED.updatedLabel)
      ? '<p class="news-sync-note">Автообновление ленты · МОСГ ВК и ЗабГУ · актуально на ' + esc(window.GA_NEWS_FEED.updatedLabel) + '</p>'
      : '';

    var newsPillsHtml = newsCategories.map(function (cat) {
      var cls = cat === activeCat ? 'filter-pill is-active' : 'filter-pill';
      return '<button type="button" class="' + cls + '" data-news-cat="' + esc(cat) + '">' + esc(cat) + '</button>';
    }).join('');

    var newsCardsHtml = visibleNews.map(function (n, idx) {
      var cardCls = idx === 0
        ? 'card card--interactive news-card news-card--latest'
        : 'card card--interactive news-card';
      return (
        '<article class="' + cardCls + '">' +
          '<div class="news-media">' +
            '<span class="news-media-badge">' + esc(n.category) + '</span>' +
            renderImg(n.image, '', false) +
          '</div>' +
          '<div class="news-body">' +
            '<div class="news-meta">' +
              (idx === 0 ? '<span class="news-latest-pill">Свежее</span>' : '<span class="tag tag--brand">' + esc(n.category) + '</span>') +
              '<span class="mono">' + esc(n.date) + '</span>' +
            '</div>' +
            '<h3 class="news-title">' + esc(n.title) + '</h3>' +
            '<p class="news-summary">' + esc(n.summary) + '</p>' +
            '<div class="news-footer">' +
              '<button type="button" class="btn btn--secondary btn--sm" data-open-news="' + esc(n.id) + '">Подробнее <span class="btn-arrow" aria-hidden="true">→</span></button>' +
            '</div>' +
          '</div>' +
        '</article>'
      );
    }).join('');

    var newsToggleHtml = filteredNews.length > 3
      ? '<div class="section-toggle-wrap"><button type="button" class="btn btn--secondary btn--sm" data-toggle-news>' +
          (state.showAllNews ? 'Свернуть новости' : 'Показать все новости (' + filteredNews.length + ')') +
        '</button></div>'
      : '';

    var partnersHtml = D.partners.map(function (p) {
      return (
        '<article class="card card--interactive partner-tile">' +
          renderPartnerLogo(p) +
          '<h3 class="partner-tile-name">' + esc(p.shortName || p.name) + '</h3>' +
          '<p class="partner-tile-sub">' + esc(p.subtitle || p.role) + '</p>' +
          '<button type="button" class="btn btn--secondary btn--sm partner-tile-btn" data-open-partner="' + esc(p.id) + '">Подробнее</button>' +
        '</article>'
      );
    }).join('');

    var dirCats = ['Все'].concat(D.partnerDirectory.map(function (g) { return g.category; }));
    var activePartnerCat = state.partnerCategory || 'Все';
    var dirPillsHtml = dirCats.map(function (cat) {
      var cls = cat === activePartnerCat ? 'filter-pill is-active' : 'filter-pill';
      return '<button type="button" class="' + cls + '" data-partner-cat="' + esc(cat) + '">' + esc(cat) + '</button>';
    }).join('');

    var visibleCompanies = [];
    D.partnerDirectory.forEach(function (group) {
      if (activePartnerCat === 'Все' || group.category === activePartnerCat) {
        group.companies.forEach(function (name) {
          visibleCompanies.push(name);
        });
      }
    });
    var partnerChipsHtml = visibleCompanies.map(function (name) {
      return '<span class="partner-chip">' + esc(name) + '</span>';
    }).join('');

    var totalCompanies = 0;
    D.partnerDirectory.forEach(function (g) { totalCompanies += g.companies.length; });

    return (
      /* 1. HERO: Kinetic Animated Green Slogan + Concise Intro + Vibrant Student Showcase */
      '<section class="home-hero">' +
        '<div class="hero-spotlight" aria-hidden="true"></div>' +
        '<div class="container hero-grid">' +
          '<div>' +
            '<span class="eyebrow eyebrow--dark hero-reveal hero-reveal-1">ФГБОУ ВО «ЗабГУ» · г. Чита</span>' +
            '<div class="hero-green-slogan hero-reveal hero-reveal-2" aria-label="' + esc(D.meta.heroGreenSlogan) + '">' +
              '<span class="slogan-line slogan-line--1">ГОРНОЕ ДЕЛО</span>' +
              '<span class="slogan-line slogan-line--2">НАЧИНАЕТСЯ ЗДЕСЬ</span>' +
            '</div>' +
            '<h1 class="hero-title hero-reveal hero-reveal-3">Горная академия Забайкальского госуниверситета</h1>' +
            '<p class="hero-lead hero-reveal hero-reveal-3">' +
              'Технический институт на базе Горного факультета ЗабГУ. ' +
              'Готовим горных инженеров, геологов, маркшейдеров, обогатителей и специалистов смежных цифровых и энергетических направлений.' +
            '</p>' +
            '<div class="hero-actions hero-reveal hero-reveal-4">' +
              '<a href="#about" class="btn btn--primary" data-route-link="about">Об академии и корпусе →</a>' +
              '<a href="#programs" class="btn btn--ghost-light" data-route-link="programs">Специальности и ЕГЭ 2026</a>' +
            '</div>' +
            '<div class="hero-stats hero-reveal hero-reveal-5">' + statsHtml + '</div>' +
          '</div>' +

          '<div class="hero-showcase hero-reveal hero-reveal-3">' +
            '<div class="showcase-stage">' +
              '<img id="hero-main-img" src="' + esc(activePhoto.src) + '" data-fallback="' + esc(activePhoto.fallbackSrc) + '"' + heroImgStyle + ' alt="' + esc(activePhoto.alt) + '" data-open-lightbox="hero" data-lightbox-index="' + idx + '" onerror="window.GA_IMG_ERR && window.GA_IMG_ERR(this)">' +
              '<div class="showcase-overlay">' +
                '<div>' +
                  '<div class="showcase-caption-title" id="hero-caption-title">' + esc(activePhoto.title) + '</div>' +
                  '<div class="showcase-caption-sub" id="hero-caption-sub">' + esc(activePhoto.meta) + '</div>' +
                '</div>' +
                '<div class="showcase-controls">' +
                  '<button type="button" class="showcase-ctrl-btn" id="hero-prev-btn" aria-label="Предыдущее фото">‹</button>' +
                  '<button type="button" class="showcase-ctrl-btn" id="hero-next-btn" aria-label="Следующее фото">›</button>' +
                  '<button type="button" class="showcase-ctrl-btn" id="hero-zoom-btn" aria-label="Увеличить фото">⤢</button>' +
                '</div>' +
              '</div>' +
            '</div>' +
            '<div class="showcase-dots" role="group" aria-label="Переключение фотографий">' + dotsHtml + '</div>' +
          '</div>' +
        '</div>' +
      '</section>' +

      /* 2. COMPACT NEWS (3 latest by default + Expand toggle) */
      '<section class="section">' +
        '<div class="container">' +
          '<div class="section-head">' +
            '<div>' +
              '<span class="eyebrow">Лента событий</span>' +
              '<h2 class="section-title">Новости академии и МОСГ</h2>' +
              syncNoteHtml +
            '</div>' +
            '<div class="pill-row" role="group" aria-label="Фильтр новостей">' + newsPillsHtml + '</div>' +
          '</div>' +
          '<div class="grid-3">' + newsCardsHtml + '</div>' +
          newsToggleHtml +
        '</div>' +
      '</section>' +

      /* 3. PARTNERS (Official Company Logos + University Partnership Modal + Collapsible Directory) */
      '<section class="section section--alt home-partners-section">' +
        '<div class="container">' +
          '<div class="section-head">' +
            '<div>' +
              '<span class="eyebrow eyebrow--copper">Университет — ГОК</span>' +
              '<h2 class="section-title">Сотрудничество и компании-партнёры</h2>' +
              '<p class="section-lead">Ведущие горнодобывающие, геологоразведочные и энергетические компании, где студенты проходят практику и трудоустраиваются.</p>' +
            '</div>' +
            '<a href="#about" class="btn btn--secondary btn--sm" data-route-link="about">Фото корпуса и лаборатории →</a>' +
          '</div>' +
          '<div class="partner-tile-grid">' + partnersHtml + '</div>' +

          '<details class="card collapsible-bar" style="margin-top:20px;"' + (state.partnerOpen ? ' open' : '') + '>' +
            '<summary>Все ' + totalCompanies + ' компаний-партнёров и баз производственной практики</summary>' +
            '<div class="collapsible-body">' +
              '<div class="pill-row" role="group" aria-label="Фильтр компаний-партнёров">' + dirPillsHtml + '</div>' +
              '<div class="partner-chip-grid">' + partnerChipsHtml + '</div>' +
            '</div>' +
          '</details>' +
        '</div>' +
      '</section>' +

      /* 4. COMPACT SOCIAL STRIP (MAX Академии + MAX ЗабГУ + ВК) */
      '<section class="section section--compact">' +
        '<div class="container">' +
          '<article class="card social-strip social-strip--dark">' +
            '<div>' +
              '<h2 class="social-strip-title">Официальные каналы Горной академии и ЗабГУ</h2>' +
              '<p class="social-strip-desc">Актуальные новости — в официальных каналах MAX и сообществах ВКонтакте.</p>' +
            '</div>' +
            '<div class="social-strip-links">' +
              '<a href="https://vk.com/mosg_mining" target="_blank" rel="noopener noreferrer" class="btn btn--primary btn--sm">МОСГ ВКонтакте ↗</a>' +
              '<a href="https://max.ru/id7534000257_gos10" target="_blank" rel="noopener noreferrer" class="btn btn--ghost-light btn--sm">MAX: Горная Академия ↗</a>' +
              '<a href="https://max.ru/press_zabgu" target="_blank" rel="noopener noreferrer" class="btn btn--ghost-light btn--sm">MAX: ЗабГУ ↗</a>' +
              '<a href="https://vk.com/press_zabgu" target="_blank" rel="noopener noreferrer" class="btn btn--ghost-light btn--sm">ЗабГУ ВКонтакте ↗</a>' +
            '</div>' +
          '</article>' +
        '</div>' +
      '</section>'
    );
  }

  function formatSeatsRu(num) {
    var n = Math.abs(num) % 100;
    var n1 = n % 10;
    if (n > 10 && n < 20) return num + ' мест';
    if (n1 > 1 && n1 < 5) return num + ' места';
    if (n1 === 1) return num + ' место';
    return num + ' мест';
  }

  function about(state) {
    var D = window.GA_DATA;
    var ch = D.charter;

    /* 1. Interactive Corpus Tour (7 locations) */
    var spaces = D.campusSpaces || [];
    var activeTourIdx = Math.max(0, Math.min((state && state.campusTourIndex) || 0, spaces.length - 1));
    var curSpace = spaces[activeTourIdx] || spaces[0];
    var isPortraitTour = curSpace && curSpace.orientation === 'portrait';
    var counterText = ((activeTourIdx + 1) < 10 ? '0' : '') + (activeTourIdx + 1) + ' / ' + (spaces.length < 10 ? '0' : '') + spaces.length;

    var routeListHtml = spaces.map(function (sp, idx) {
      var stepStr = ((idx + 1) < 10 ? '0' : '') + (idx + 1);
      var cls = idx === activeTourIdx ? 'campus-route-item is-active' : 'campus-route-item';
      return (
        '<button type="button" class="' + cls + '" data-campus-step="' + idx + '">' +
          renderImg(sp, 'campus-route-thumb', false) +
          '<div class="campus-route-text">' +
            '<div class="campus-route-title"><span class="campus-route-num mono">' + stepStr + '</span> ' + esc(sp.title) + '</div>' +
            '<div class="campus-route-meta">' + esc(sp.meta) + '</div>' +
          '</div>' +
        '</button>'
      );
    }).join('');

    /* 2. Timeline Rail & Cards */
    var timelineRailHtml = D.timeline.map(function (t, i) {
      var isCurrent = i === D.timeline.length - 1;
      return (
        '<button type="button" class="timeline-rail-node' + (isCurrent ? ' is-active' : '') + '" data-timeline-jump="' + i + '">' +
          '<span class="timeline-rail-dot" aria-hidden="true"></span>' +
          '<span class="timeline-rail-year mono">' + esc(t.year) + '</span>' +
        '</button>'
      );
    }).join('');

    var timelineHtml = D.timeline.map(function (t, i) {
      var isCurrent = i === D.timeline.length - 1;
      var stepNum = (i + 1 < 10 ? '0' : '') + (i + 1);
      return (
        '<article class="card card--interactive timeline-item' + (isCurrent ? ' timeline-item--current' : '') + '" data-timeline-card="' + i + '">' +
          '<div class="timeline-head">' +
            '<div style="display:flex;align-items:center;gap:8px;">' +
              '<span class="timeline-dot" aria-hidden="true"></span>' +
              '<span class="timeline-year">' + esc(t.year) + '</span>' +
            '</div>' +
            '<span class="timeline-step mono">' + stepNum + '</span>' +
          '</div>' +
          '<h3 class="timeline-title">' + esc(t.title) + '</h3>' +
          '<p class="timeline-text">' + esc(t.text) + '</p>' +
        '</article>'
      );
    }).join('');

    var leadersHtml = D.leadership.map(function (l) {
      return (
        '<article class="card card--interactive leader-card">' +
          '<div class="leader-photo-wrap">' +
            renderImg(l.image, '', false) +
          '</div>' +
          '<div class="leader-body">' +
            '<span class="leader-role">' + esc(l.role) + '</span>' +
            '<h3 class="leader-name">' + esc(l.name) + '</h3>' +
            '<div class="leader-degree">' + esc(l.degree) + '</div>' +
            '<p class="leader-bio">' + esc(l.details) + '</p>' +
          '</div>' +
        '</article>'
      );
    }).join('');

    var deptsHtml = D.departments.map(function (d, idx) {
      var isFeatured = d.code === 'ППГХО' || (D.departments.length % 2 === 1 && idx === D.departments.length - 1);
      var hoursRow = d.hours ? '<div><strong>Режим работы:</strong> ' + esc(d.hours) + '</div>' : '';
      if (isFeatured) {
        return (
          '<article class="card card--interactive dept-card dept-card--featured">' +
            '<div class="dept-featured-grid">' +
              '<div>' +
                '<div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:10px;">' +
                  '<span class="tag tag--dark-mint mono">' + esc(d.code) + '</span>' +
                  '<span class="tag tag--dark-copper">Индустриальная базовая кафедра</span>' +
                '</div>' +
                '<h3 style="font-size:1.15rem;font-weight:800;">' + esc(d.name) + '</h3>' +
              '</div>' +
              '<div class="dept-meta">' +
                '<div><strong>Руководство:</strong> ' + esc(d.head) + '</div>' +
                '<div><strong>Адрес:</strong> ' + esc(d.location) + '</div>' +
                '<div><strong>Телефон:</strong> ' + esc(d.phone) + ' · ' + esc(d.email) + '</div>' +
                hoursRow +
                '<div style="margin-top:10px;"><a href="' + esc(d.url) + '" target="_blank" rel="noopener noreferrer" class="btn btn--primary btn--sm">Подробнее на zabgu.ru <span class="btn-arrow" aria-hidden="true">→</span></a></div>' +
              '</div>' +
            '</div>' +
          '</article>'
        );
      }
      return (
        '<article class="card card--interactive dept-card">' +
          '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">' +
            '<span class="tag tag--brand mono">' + esc(d.code) + '</span>' +
            '<a href="' + esc(d.url) + '" target="_blank" rel="noopener noreferrer" style="font-size:0.78rem;font-weight:700;color:var(--brand);">На zabgu.ru ↗</a>' +
          '</div>' +
          '<h3 style="font-size:1.06rem;font-weight:800;">' + esc(d.name) + '</h3>' +
          '<div class="dept-meta">' +
            '<div><strong>Руководство:</strong> ' + esc(d.head) + '</div>' +
            '<div><strong>Адрес:</strong> ' + esc(d.location) + '</div>' +
            '<div><strong>Телефон:</strong> ' + esc(d.phone) + ' · ' + esc(d.email) + '</div>' +
            hoursRow +
          '</div>' +
        '</article>'
      );
    }).join('');

    var labsHtml = D.labs.map(function (lab) {
      var hasImg = Boolean(lab.image && lab.image.src);
      return (
        '<article class="card card--interactive lab-card' + (hasImg ? '' : ' lab-card--no-img') + '">' +
          (hasImg ? renderImg(lab.image, '', false) : '') +
          '<div class="lab-card-body">' +
            '<div><span class="tag tag--copper">' + esc(lab.badge) + '</span></div>' +
            '<h3 style="font-size:1.05rem;font-weight:800;">' + esc(lab.title) + '</h3>' +
            '<p style="font-size:0.88rem;color:var(--ink-secondary);">' + esc(lab.description) + '</p>' +
          '</div>' +
        '</article>'
      );
    }).join('');

    var tracksHtml = D.academyTracks.map(function (tr, i) {
      var num = (i + 1 < 10 ? '0' : '') + (i + 1);
      return (
        '<a href="#programs" class="track-chip" data-route-link="programs">' +
          '<span class="track-num">' + num + '</span>' +
          '<span style="flex:1;">' + esc(tr) + '</span>' +
          '<span class="btn-arrow" aria-hidden="true">→</span>' +
        '</a>'
      );
    }).join('');

    return (
      '<section class="about-hero">' +
        '<div class="banner-spotlight" aria-hidden="true"></div>' +
        '<div class="container">' +
          '<div class="about-hero-grid">' +
            '<div class="about-hero-copy">' +
              '<div class="about-hero-meta-row hero-reveal hero-reveal-1">' +
                '<div class="breadcrumb"><a href="#home" data-route-link="home">Главная</a> <span>/</span> <span>Об академии</span></div>' +
              '</div>' +
              '<h1 class="about-hero-title hero-reveal hero-reveal-2">' +
                '<span class="about-hero-line-1">Горняками не рождаются —</span>' +
                '<span class="slogan-line about-hero-line-2">ими становятся здесь</span>' +
              '</h1>' +
              '<p class="about-hero-lead hero-reveal hero-reveal-3">' +
                'От исторического корпуса 1916 года на ул. Кастринской, 1 до цифрового моделирования месторождений, лабораторий НОЦ ГФ и базовой кафедры «Росатома». Объединяем классические кафедры, науку и ведущие горнорудные компании Забайкалья.' +
              '</p>' +
              '<div class="about-hero-actions hero-reveal hero-reveal-4">' +
                '<button type="button" class="btn btn--primary" data-scroll-to="about-campus">Экскурсия по корпусу <span class="btn-arrow" aria-hidden="true">↓</span></button>' +
                '<a href="#programs" class="btn btn--ghost-dark" data-route-link="programs">Специальности и места <span class="btn-arrow" aria-hidden="true">→</span></a>' +
              '</div>' +
              '<div class="page-anchor-row hero-reveal hero-reveal-5" role="navigation" aria-label="Разделы страницы Об академии">' +
                '<button type="button" class="page-anchor-chip" data-scroll-to="about-campus">Экскурсия по корпусу</button>' +
                '<button type="button" class="page-anchor-chip" data-scroll-to="about-history">История</button>' +
                '<button type="button" class="page-anchor-chip" data-scroll-to="about-leaders">Руководство</button>' +
                '<button type="button" class="page-anchor-chip" data-scroll-to="about-departments">Кафедры и НОЦ</button>' +
                '<button type="button" class="page-anchor-chip" data-scroll-to="about-tracks">12 направлений</button>' +
              '</div>' +
            '</div>' +

            '<aside class="about-hero-monument hero-reveal hero-reveal-3" aria-label="Ключевые показатели и девиз Горной академии">' +
              '<div class="about-crest-bar">' +
                '<div class="about-crest-ring">' +
                  renderImg(D.meta.emblem, 'about-crest-img', true) +
                '</div>' +
                '<div>' +
                  '<span class="about-crest-kicker">Девиз горняков ЗабГУ</span>' +
                  '<div class="about-crest-motto">Труд побеждает всё</div>' +
                  '<div class="about-crest-sub">Горный факультет ЗабГУ</div>' +
                '</div>' +
              '</div>' +
              '<div class="about-facts-grid">' +
                '<div class="about-fact-tile"><div class="about-fact-val">1916 г.</div><div class="about-fact-lbl">Исторический корпус на ул. Кастринской, 1</div></div>' +
                '<div class="about-fact-tile"><div class="about-fact-val">с 1966 г.</div><div class="about-fact-lbl">60 лет школе горных инженеров Забайкалья</div></div>' +
                '<div class="about-fact-tile"><div class="about-fact-val">4 + 1</div><div class="about-fact-lbl">Кафедры ГФ и базовая кафедра «Росатома»</div></div>' +
                '<div class="about-fact-tile"><div class="about-fact-val">НОЦ + 3D</div><div class="about-fact-lbl">Лаборатории НОЦ ГФ и цифровое моделирование</div></div>' +
              '</div>' +
              '<div class="about-monument-foot">' +
                '<span class="about-monument-tag">Приоритет-2030 · Дальний Восток</span>' +
              '</div>' +
            '</aside>' +
          '</div>' +
        '</div>' +
      '</section>' +

      /* 1. 3-Pillar Editorial Bridge */
      '<section class="section about-pillars-section" id="about-overview">' +
        '<div class="container">' +
          '<div class="about-pillars-grid">' +
            '<article class="card about-pillar-card">' +
              '<div class="about-pillar-head">' +
                '<span class="about-pillar-icon" aria-hidden="true">' +
                  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h18"/><path d="M5 21V7l8-4v18"/><path d="M19 21V11l-6-4"/><path d="M9 9v.01"/><path d="M9 12v.01"/><path d="M9 15v.01"/></svg>' +
                '</span>' +
                '<span class="about-pillar-num mono">01</span>' +
              '</div>' +
              '<h3 style="font-size:1.06rem;font-weight:800;">Живой кампус и традиции</h3>' +
              '<p style="font-size:0.88rem;color:var(--ink-secondary);">Исторический корпус 1916 года с обновлёнными пространствами партнёров, именной аудиторией «БЫСТРА» и студенческим активом МОСГ.</p>' +
            '</article>' +
            '<article class="card about-pillar-card">' +
              '<div class="about-pillar-head">' +
                '<span class="about-pillar-icon" aria-hidden="true">' +
                  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3h6"/><path d="M10 3v5l-4.5 9A2 2 0 0 0 7.3 20h9.4a2 2 0 0 0 1.8-3L14 8V3"/><path d="M8.5 14h7"/></svg>' +
                '</span>' +
                '<span class="about-pillar-num mono">02</span>' +
              '</div>' +
              '<h3 style="font-size:1.06rem;font-weight:800;">Наука, НОЦ ГФ и 3D-модели</h3>' +
              '<p style="font-size:0.88rem;color:var(--ink-secondary);">Лабораторный комплекс обогащения и геомеханики, класс цифрового моделирования Micromine и грантовые исследования минерального сырья.</p>' +
            '</article>' +
            '<article class="card about-pillar-card">' +
              '<div class="about-pillar-head">' +
                '<span class="about-pillar-icon" aria-hidden="true">' +
                  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>' +
                '</span>' +
                '<span class="about-pillar-num mono">03</span>' +
              '</div>' +
              '<h3 style="font-size:1.06rem;font-weight:800;">Прямой мост к индустрии</h3>' +
              '<p style="font-size:0.88rem;color:var(--ink-secondary);">Базовая кафедра «Росатома» (ППГХО), дуальное обучение и оплачиваемые практики на Быстринском ГОК, «Удоканской меди» и 55+ предприятиях.</p>' +
            '</article>' +
          '</div>' +
        '</div>' +
      '</section>' +

      /* 2. INTERACTIVE CORPUS VIRTUAL TOUR (7 locations) */
      '<section class="section section--alt about-topo-section" id="about-campus">' +
        '<div class="container">' +
          '<div class="section-head">' +
            '<div>' +
              '<span class="eyebrow">ул. Кастринская, д. 1, корп. 2</span>' +
              '<h2 class="section-title">Виртуальная экскурсия по корпусу и пространствам</h2>' +
              '<p class="section-lead">Выбирайте точку маршрута — от главного крыльца и брендированных коридоров («Удоканская медь», «Студенты ЗабГУ на вес золота!») до лаборатории обогащения и аудитории «БЫСТРА».</p>' +
            '</div>' +
            '<div style="display:flex;flex-wrap:wrap;gap:8px;">' +
              '<a href="' + esc(D.contacts.academy.map2gisUrl) + '" target="_blank" rel="noopener noreferrer" class="btn btn--secondary btn--sm">2ГИС ↗</a>' +
              '<a href="' + esc(D.contacts.academy.mapYandexUrl) + '" target="_blank" rel="noopener noreferrer" class="btn btn--secondary btn--sm">Яндекс Карты ↗</a>' +
            '</div>' +
          '</div>' +

          '<div class="campus-tour-grid">' +
            '<div class="campus-stage' + (isPortraitTour ? ' is-portrait' : '') + '" id="campus-stage">' +
              '<span class="campus-stage-counter mono" id="campus-stage-counter">' + counterText + '</span>' +
              '<img class="campus-stage-bg" id="campus-stage-bg" src="' + esc(curSpace.src) + '" alt="" aria-hidden="true">' +
              '<img class="campus-stage-img" id="campus-stage-img" src="' + esc(curSpace.src) + '" data-fallback="' + esc(curSpace.fallbackSrc || '') + '" alt="' + esc(curSpace.alt) + '" data-open-lightbox="campus" data-lightbox-id="' + esc(curSpace.id) + '" onerror="window.GA_IMG_ERR && window.GA_IMG_ERR(this)">' +
              '<div class="campus-stage-overlay">' +
                '<div>' +
                  '<div class="showcase-caption-title" id="campus-stage-title">' + esc(curSpace.title) + '</div>' +
                  '<div class="showcase-caption-sub" id="campus-stage-meta">' + esc(curSpace.meta) + '</div>' +
                '</div>' +
                '<div class="showcase-controls">' +
                  '<button type="button" class="showcase-ctrl-btn" id="campus-prev-btn" aria-label="Предыдущая локация">‹</button>' +
                  '<button type="button" class="showcase-ctrl-btn" id="campus-next-btn" aria-label="Следующая локация">›</button>' +
                  '<button type="button" class="showcase-ctrl-btn" id="campus-zoom-btn" data-open-lightbox="campus" data-lightbox-id="' + esc(curSpace.id) + '" aria-label="Открыть фото на весь экран">⤢</button>' +
                '</div>' +
              '</div>' +
            '</div>' +
            '<div class="campus-route-list" role="tablist" aria-label="Маршрут по корпусу Горной академии">' + routeListHtml + '</div>' +
          '</div>' +
        '</div>' +
      '</section>' +

      /* 3. HISTORY TIMELINE (with interactive epoch rail) */
      '<section class="section" id="about-history">' +
        '<div class="container">' +
          '<div class="section-head">' +
            '<div>' +
              '<span class="eyebrow">1916 / 1966 — 2026</span>' +
              '<h2 class="section-title">История становления</h2>' +
              '<p class="section-lead">От исторического здания на Кастринской, 1 и общетехнического факультета ИПИ до современной Горной академии ЗабГУ.</p>' +
            '</div>' +
          '</div>' +
          '<div class="timeline-rail" role="group" aria-label="Ключевые эпохи истории">' + timelineRailHtml + '</div>' +
          '<div class="timeline-grid">' + timelineHtml + '</div>' +
        '</div>' +
      '</section>' +

      /* 4. LEADERSHIP */
      '<section class="section section--alt about-topo-section" id="about-leaders">' +
        '<div class="container">' +
          '<div class="section-head">' +
            '<div>' +
              '<span class="eyebrow">Руководство</span>' +
              '<h2 class="section-title">Дирекция Горной академии и деканат Горного факультета</h2>' +
              '<p class="section-lead">Ректор ЗабГУ — <strong>Мартыненко Оксана Олеговна</strong>.</p>' +
            '</div>' +
          '</div>' +
          '<div class="grid-3">' + leadersHtml + '</div>' +
        '</div>' +
      '</section>' +

      /* 5. DEPARTMENTS, LABS & 12 TRACKS */
      '<section class="section" id="about-departments">' +
        '<div class="container">' +
          '<div class="section-head">' +
            '<div>' +
              '<span class="eyebrow">Учебные и научные подразделения</span>' +
              '<h2 class="section-title">Кафедры и лаборатории НОЦ ГФ</h2>' +
            '</div>' +
          '</div>' +
          '<div class="grid-2">' + deptsHtml + '</div>' +
          '<div style="margin-top:24px;" class="lab-grid">' + labsHtml + '</div>' +

          '<div id="about-tracks" class="about-tracks-wrap" style="margin-top:40px;">' +
            '<div class="section-head" style="margin-bottom:16px;">' +
              '<div>' +
                '<span class="eyebrow eyebrow--copper">Направления подготовки</span>' +
                '<h2 class="section-title" style="margin-top:10px;">12 направлений в контуре «Горной академии»</h2>' +
              '</div>' +
              '<a href="#programs" class="btn btn--primary btn--sm" data-route-link="programs">Открыть специальности и калькулятор ЕГЭ <span class="btn-arrow" aria-hidden="true">→</span></a>' +
            '</div>' +
            '<div class="track-chip-grid">' + tracksHtml + '</div>' +
          '</div>' +
        '</div>' +
      '</section>'
    );
  }

  var EGE_SUBJECT_LIST = [
    { key: 'rus', label: 'Русский' },
    { key: 'math', label: 'Математика' },
    { key: 'physics', label: 'Физика' },
    { key: 'info', label: 'Информатика' },
    { key: 'chem', label: 'Химия' },
    { key: 'geo', label: 'География' }
  ];

  var EGE_SUBJECT_SHORT = {
    rus: 'русский язык',
    math: 'математика (профиль)',
    physics: 'физика',
    info: 'информатика',
    chem: 'химия',
    geo: 'география'
  };

  function extractPassingScore2026(p) {
    var m = String(p.passingScores || '').match(/Проходной балл 2026(?:\s*г\.|\s*\(платно\))?\s*[:—–-]\s*(\d+)/i);
    return m ? parseInt(m[1], 10) : null;
  }

  function splitProgramTitle(p) {
    var name = String(p.name || '');
    var idx = name.indexOf(': ');
    if (idx !== -1) {
      var kicker = name.slice(0, idx);
      if (kicker === 'Наземные транспортно-технологические средства') {
        kicker = 'Транспортно-технологические средства';
      }
      return { kicker: kicker, title: name.slice(idx + 2) };
    }
    return { kicker: p.level, title: name };
  }

  function formatShortDuration(dur) {
    var clean = String(dur || '').replace(/\s*\([^)]*\)/g, '').trim();
    return clean.replace('5 лет 6 мес.', '5,5 лет').replace('6 лет 6 мес.', '6,5 лет');
  }

  function formatShortPrice(p) {
    if (p.budgetSeats > 0 && p.paidSeats === 0) {
      return { val: 'Бюджет', sub: 'бесплатно', isFree: true };
    }
    var m = String(p.tuition || '').match(/(\d+\s\d{3})\s*₽/);
    if (m) {
      return { val: m[1] + ' ₽', sub: 'в год', isFree: false };
    }
    return { val: 'По КЦП', sub: 'приём 2026', isFree: false };
  }

  function getProgramExamStructure(p) {
    var mandatory = [];
    var elective = [];
    var isInfoOnly = false;
    (p.exams || []).forEach(function (ex) {
      if (ex.key === 'info_only') {
        isInfoOnly = true;
        return;
      }
      if (ex.key === 'rus' || ex.key === 'math' || ex.key === 'chem_req' || ex.key === 'physics_req') {
        var mappedKey = ex.key === 'chem_req' ? 'chem' : (ex.key === 'physics_req' ? 'physics' : ex.key);
        mandatory.push({
          key: mappedKey,
          label: EGE_SUBJECT_SHORT[mappedKey] || ex.name,
          min: ex.min
        });
      } else if (ex.key === 'elective' && ex.minBySubject) {
        Object.keys(ex.minBySubject).forEach(function (sk) {
          elective.push({
            key: sk,
            label: EGE_SUBJECT_SHORT[sk] || sk,
            min: ex.minBySubject[sk]
          });
        });
      }
    });
    return { isInfoOnly: isInfoOnly, mandatory: mandatory, elective: elective };
  }

  function matchesProgramSubjects(p, selected) {
    if (!selected || !selected.length) return true;
    var st = getProgramExamStructure(p);
    if (st.isInfoOnly) return false;

    var mandatoryKeys = st.mandatory.map(function (m) { return m.key; });
    var electiveKeys = st.elective.map(function (el) { return el.key; });
    var allAccepted = mandatoryKeys.concat(electiveKeys);

    if (selected.length <= 2) {
      return selected.every(function (k) { return allAccepted.indexOf(k) !== -1; });
    }
    var hasAllMandatory = mandatoryKeys.every(function (mk) { return selected.indexOf(mk) !== -1; });
    var hasOneElective = electiveKeys.length === 0 || electiveKeys.some(function (ek) { return selected.indexOf(ek) !== -1; });
    return hasAllMandatory && hasOneElective;
  }

  function renderProgramExamPills(p, selected, showMin) {
    var st = getProgramExamStructure(p);
    var sel = selected || [];
    if (st.isInfoOnly) {
      var examTitle = (p.exams && p.exams[0] && p.exams[0].name) ? p.exams[0].name : 'Вступительное испытание по программе';
      return (
        '<div class="tpu-ege-row">' +
          '<span class="ege-pill ege-pill--req">ВИ: ' + esc(examTitle) + '</span>' +
        '</div>'
      );
    }

    var reqHtml = st.mandatory.map(function (m) {
      var matchedCls = sel.indexOf(m.key) !== -1 ? ' is-matched' : '';
      return '<span class="ege-pill ege-pill--req' + matchedCls + '">' + esc(m.label) + (showMin && m.min ? ' (' + esc(m.min) + ')' : '') + '</span>';
    }).join('');

    var optHtml = '';
    if (st.elective.length) {
      optHtml =
        '<span class="ege-or-sep">+1 на выбор:</span>' +
        st.elective.map(function (el) {
          var matchedCls = sel.indexOf(el.key) !== -1 ? ' is-matched' : '';
          return '<span class="ege-pill ege-pill--opt' + matchedCls + '">' + esc(el.label) + (showMin && el.min ? ' (' + esc(el.min) + ')' : '') + '</span>';
        }).join('');
    }

    return '<div class="tpu-ege-row">' + reqHtml + optHtml + '</div>';
  }

  function buildMiningChartHtml(D, state) {
    var breakdown = D.miningProfilesBreakdown || [];
    var mode = state.aboutChartMode || 'budget';
    var totalBudget = 0;
    var totalZaoch = 0;
    breakdown.forEach(function (r) {
      totalBudget += r.fullBudget || 0;
      totalZaoch += r.zaochPaid || 0;
    });

    var subText = mode === 'scores'
      ? 'Проходные баллы ЕГЭ 2026 по результатам приёмной кампании (сумма 3 предметов)'
      : (mode === 'zaoch'
        ? 'Места заочного обучения по договорам в 2026/2027 уч. году (всего ' + totalZaoch + ')'
        : 'Бюджетные места очной формы обучения на 2026 год (всего ' + totalBudget + ' места)');

    var rowsHtml = breakdown.map(function (row, idx) {
      var pct = 0;
      var valLabel = '';
      if (mode === 'scores') {
        var scoreNum = parseInt(row.score2026, 10) || 0;
        var isPaidScore = String(row.score2026).indexOf('платно') !== -1;
        pct = Math.round((scoreNum / 200) * 100);
        valLabel = scoreNum + ' б.' + (isPaidScore ? ' (пл.)' : '');
      } else if (mode === 'zaoch') {
        pct = Math.round(((row.zaochPaid || 0) / 125) * 100);
        valLabel = formatSeatsRu(row.zaochPaid || 0);
      } else {
        var b = row.fullBudget || 0;
        pct = b > 0 ? Math.round((b / 22) * 100) : 0;
        valLabel = b > 0 ? formatSeatsRu(b) : 'заочно';
      }
      return (
        '<div class="bar-chart-row bar-chart-row--clickable" data-bar-idx="' + idx + '" data-open-program="' + esc(row.programId) + '" role="button" tabindex="0">' +
          '<div class="bar-chart-head">' +
            '<span class="bar-chart-label"><span class="bar-chart-code mono">' + esc(row.code) + '</span> ' + esc(row.profile) + '</span>' +
            '<span class="bar-chart-val mono">' + esc(valLabel) + '</span>' +
          '</div>' +
          '<div class="bar-chart-track"><div class="bar-chart-fill' + (pct === 0 ? ' is-zero' : '') + '" style="width:' + pct + '%;"></div></div>' +
        '</div>'
      );
    }).join('');

    return (
      '<div class="prog-hub-chart">' +
        '<div class="prog-chart-top">' +
          '<div>' +
            '<h3 class="prog-chart-title">«Горное дело» (21.05.04) и «Прикладная геология» (21.05.02)</h3>' +
            '<p class="chart-sub" id="about-chart-sub">' + esc(subText) + '</p>' +
          '</div>' +
          '<div class="chart-tabs" role="group" aria-label="Режим диаграммы мест">' +
            '<button type="button" class="filter-pill' + (mode === 'budget' ? ' is-active' : '') + '" data-chart-mode="budget">Бюджет очно</button>' +
            '<button type="button" class="filter-pill' + (mode === 'zaoch' ? ' is-active' : '') + '" data-chart-mode="zaoch">Заочно (платно)</button>' +
            '<button type="button" class="filter-pill' + (mode === 'scores' ? ' is-active' : '') + '" data-chart-mode="scores">Проходные 2026</button>' +
          '</div>' +
        '</div>' +
        '<div class="bar-chart-list" style="margin-top:8px;">' + rowsHtml + '</div>' +
        '<div class="prog-chart-foot">' +
          '<span>21.05.04: <strong>62 бюдж.</strong> очно · <strong>334 пл.</strong> заочно</span>' +
          '<span>21.05.02: <strong>20 бюдж. + 10 пл.</strong> очно · <strong>75 пл.</strong> заочно · нажмите на строку для карточки</span>' +
        '</div>' +
      '</div>'
    );
  }

  function programs(state) {
    var D = window.GA_DATA;
    var adm = D.contacts.admissions;
    var cal = D.admissionCalendar2026;
    var allPrograms = D.programs || [];

    var search = (state.progSearch || '').trim().toLowerCase();
    var level = state.progLevel || 'Все';
    var mode = state.progMode || 'Все';
    var selSubjects = state.progSubjects || [];
    var budgetOnly = !!state.progBudgetOnly;
    var infoTab = state.progInfoTab || 'seats';

    /* 1. Level Switcher Counts */
    var levelDefs = [
      { key: 'Все', label: 'Все уровни' },
      { key: 'Специалитет', label: 'Специалитет' },
      { key: 'Бакалавриат', label: 'Бакалавриат' },
      { key: 'Магистратура', label: 'Магистратура' },
      { key: 'Аспирантура', label: 'Аспирантура' }
    ];
    var levelTabsHtml = levelDefs.map(function (ld) {
      var cnt = ld.key === 'Все'
        ? allPrograms.length
        : allPrograms.filter(function (p) { return p.level === ld.key; }).length;
      var activeCls = level === ld.key ? ' is-active' : '';
      return (
        '<button type="button" class="prog-level-tab' + activeCls + '" data-prog-level="' + esc(ld.key) + '">' +
          '<span class="prog-level-name">' + esc(ld.label) + '</span>' +
          '<span class="prog-level-count mono">' + cnt + '</span>' +
        '</button>'
      );
    }).join('');

    /* 2. Filtering Pipeline */
    var showSubjectsFilter = (level !== 'Магистратура' && level !== 'Аспирантура');
    var filtered = allPrograms.filter(function (p) {
      if (level !== 'Все' && p.level !== level) return false;
      if (mode !== 'Все' && p.mode !== mode) return false;
      if (budgetOnly && !(p.budgetSeats > 0)) return false;

      if (selSubjects.length && showSubjectsFilter) {
        if (!matchesProgramSubjects(p, selSubjects)) return false;
      }

      if (search) {
        var hay = (
          p.code + ' ' + p.name + ' ' + p.profiles + ' ' + p.level + ' ' + p.mode + ' ' +
          (p.about || '') + ' ' + (p.careers || []).join(' ') + ' ' + (p.extraQualification || '')
        ).toLowerCase();
        if (hay.indexOf(search) === -1) return false;
      }
      return true;
    });

    /* 3. Pagination (6 per page -> 3 airy 2-col rows) */
    var perPage = 6;
    var totalPages = Math.max(1, Math.ceil(filtered.length / perPage));
    var currentPage = Math.max(1, Math.min(state.progPage || 1, totalPages));
    var showAll = !!state.showAllPrograms;
    var visiblePrograms = showAll
      ? filtered
      : filtered.slice((currentPage - 1) * perPage, currentPage * perPage);

    /* 4. Compact Top Toolbar (No Sidebar) */
    var modePillsHtml = ['Все', 'Очная', 'Заочная', 'Очно-заочная'].map(function (m) {
      var lbl = m === 'Все' ? 'Все формы' : m;
      var activeCls = mode === m ? ' is-active' : '';
      return '<button type="button" class="prog-mode-pill' + activeCls + '" data-prog-mode-tab="' + esc(m) + '">' + esc(lbl) + '</button>';
    }).join('');

    var egeChipsHtml = EGE_SUBJECT_LIST.map(function (s) {
      var activeCls = selSubjects.indexOf(s.key) !== -1 ? ' is-active' : '';
      return '<button type="button" class="prog-ege-chip' + activeCls + '" data-prog-ege-chip="' + esc(s.key) + '">' + esc(s.label) + '</button>';
    }).join('');

    var hasAnyFilter = !!(
      search ||
      level !== 'Все' ||
      mode !== 'Все' ||
      (showSubjectsFilter && selSubjects.length) ||
      budgetOnly
    );

    /* 5. Styled 2-Column Program Cards */
    var cardsHtml = visiblePrograms.length
      ? visiblePrograms.map(function (p) {
          var tp = splitProgramTitle(p);
          var shortDur = formatShortDuration(p.duration);
          var score2026 = extractPassingScore2026(p);
          var st = getProgramExamStructure(p);
          var price = formatShortPrice(p);
          var cardThemeCls = p.budgetSeats > 0 ? ' prog-card-v2--budget' : ' prog-card-v2--paid';

          var seatsVal = p.budgetSeats > 0 ? p.budgetSeats : p.paidSeats;
          var seatsSub = p.budgetSeats > 0
            ? (p.paidSeats > 0 ? 'бюдж. · ' + p.paidSeats + ' пл.' : 'бюджетных мест')
            : 'платных мест';

          var scoreVal = score2026 !== null ? String(score2026) : (st.isInfoOnly ? 'ВИ' : 'ЕГЭ');
          var scoreSub = score2026 !== null ? 'балл 2026' : (st.isInfoOnly ? 'внутр. экзамен' : '3 предмета');

          return (
            '<article class="card prog-card-v2' + cardThemeCls + '" data-open-program="' + esc(p.id) + '" role="button" tabindex="0">' +
              '<div class="prog-card-head">' +
                '<div class="prog-card-id">' +
                  '<span class="program-code">' + esc(p.code) + '</span>' +
                  '<span class="prog-card-kicker">' + esc(tp.kicker) + '</span>' +
                '</div>' +
                '<span class="prog-card-mode">' + esc(p.mode) + (shortDur ? ' · ' + esc(shortDur) : '') + '</span>' +
              '</div>' +
              '<h3 class="prog-card-title">' + esc(tp.title) + '</h3>' +
              '<div class="prog-card-kpis">' +
                '<div class="prog-kpi-item">' +
                  '<div class="prog-kpi-num' + (p.budgetSeats > 0 ? ' is-brand' : '') + ' mono">' + esc(seatsVal) + '</div>' +
                  '<div class="prog-kpi-sub">' + esc(seatsSub) + '</div>' +
                '</div>' +
                '<div class="prog-kpi-item">' +
                  '<div class="prog-kpi-num mono">' + esc(scoreVal) + '</div>' +
                  '<div class="prog-kpi-sub">' + esc(scoreSub) + '</div>' +
                '</div>' +
                '<div class="prog-kpi-item">' +
                  '<div class="prog-kpi-num' + (price.isFree ? ' is-brand' : '') + ' mono">' + esc(price.val) + '</div>' +
                  '<div class="prog-kpi-sub">' + esc(price.sub) + '</div>' +
                '</div>' +
                '<span class="prog-card-arrow" aria-hidden="true">→</span>' +
              '</div>' +
            '</article>'
          );
        }).join('')
      : '<div class="card prog-empty-card">' +
          '<h3>Подходящих программ не найдено</h3>' +
          '<p style="margin-top:8px;color:var(--ink-muted);">Попробуйте снять часть предметов ЕГЭ, сменить уровень или форму обучения.</p>' +
          '<div style="margin-top:14px;"><button type="button" class="btn btn--primary btn--sm" data-reset-programs>Показать все программы (' + allPrograms.length + ')</button></div>' +
        '</div>';

    /* 6. Pagination */
    var paginationHtml = '';
    if (filtered.length > perPage) {
      var pageBtns = '';
      if (!showAll && totalPages > 1) {
        pageBtns += '<button type="button" class="tpu-page-btn" data-prog-page="' + Math.max(1, currentPage - 1) + '"' + (currentPage === 1 ? ' disabled' : '') + ' aria-label="Предыдущая страница">‹</button>';
        for (var pi = 1; pi <= totalPages; pi++) {
          pageBtns += '<button type="button" class="tpu-page-btn' + (pi === currentPage ? ' is-active' : '') + '" data-prog-page="' + pi + '" aria-label="Страница ' + pi + '">' + pi + '</button>';
        }
        pageBtns += '<button type="button" class="tpu-page-btn" data-prog-page="' + Math.min(totalPages, currentPage + 1) + '"' + (currentPage === totalPages ? ' disabled' : '') + ' aria-label="Следующая страница">›</button>';
      }
      paginationHtml =
        '<div class="tpu-pagination-wrap">' +
          (pageBtns ? '<div class="tpu-pagination" role="navigation" aria-label="Страницы каталога">' + pageBtns + '</div>' : '') +
          '<button type="button" class="btn btn--secondary btn--sm" data-toggle-programs>' +
            (showAll ? 'Показать постранично (по 6)' : 'Показать все сразу (' + filtered.length + ')') +
          '</button>' +
        '</div>';
    }

    /* 7. Always-Visible 4 Admission Steps + Tabbed Info Hub Body */
    var stepsData = [
      { num: '01', title: '20 июня — старт приёма', text: 'Открывается приём документов на бюджет и договор по всем формам.' },
      { num: '02', title: 'Госуслуги, очно или почтой', text: 'Подача онлайн через суперсервис или в приёмной: ул. Бабушкина, 129.' },
      { num: '03', title: 'До 25 июля — бюджет по ЕГЭ', text: 'По ВИ вуза — до 19 июля. Конкурсные списки выйдут 27 июля.' },
      { num: '04', title: '3 и 7 августа — зачисление', text: 'Приоритетный (03.08) и основной (07.08) этапы. Договор — до 30.09.' }
    ];
    var stepsHtml = stepsData.map(function (st) {
      return (
        '<article class="card prog-step-mini" data-step="' + esc(st.num) + '">' +
          '<span class="prog-step-num mono">' + esc(st.num) + '</span>' +
          '<h3>' + esc(st.title) + '</h3>' +
          '<p>' + esc(st.text) + '</p>' +
        '</article>'
      );
    }).join('');

    var hubBodyHtml = '';
    if (infoTab === 'calendar') {
      var budgetCalHtml = cal.budget.map(function (c) {
        return '<div class="calendar-row"><span>' + esc(c.label) + '</span><strong class="mono">' + esc(c.value) + '</strong></div>';
      }).join('');
      var paidCalHtml = cal.paid.map(function (c) {
        return '<div class="calendar-row"><span>' + esc(c.label) + '</span><strong class="mono">' + esc(c.value) + '</strong></div>';
      }).join('');
      hubBodyHtml =
        '<div class="calendar-grid" style="margin-top:0;">' +
          '<div><h3 style="font-size:0.94rem;color:var(--brand);">Бюджетные места (все формы)</h3><div class="calendar-list">' + budgetCalHtml + '</div></div>' +
          '<div><h3 style="font-size:0.94rem;color:var(--accent-hover);">Внебюджетные (платные) места</h3><div class="calendar-list">' + paidCalHtml + '</div></div>' +
        '</div>' +
        '<div style="margin-top:14px;"><a href="' + esc(cal.sourceUrl) + '" target="_blank" rel="noopener noreferrer" style="font-size:0.84rem;font-weight:700;color:var(--brand);">Официальный календарь на priem.zabgu.ru ↗</a></div>';
    } else if (infoTab === 'faq') {
      var faqHtml = D.faq.map(function (item) {
        return '<details class="faq-item"><summary>' + esc(item.q) + '</summary><p>' + esc(item.a) + '</p></details>';
      }).join('');
      hubBodyHtml = '<div class="faq-list">' + faqHtml + '</div>';
    } else {
      hubBodyHtml = buildMiningChartHtml(D, state);
    }

    var docsHtml = (D.admissionDocuments || []).map(function (doc) {
      return (
        '<a href="' + esc(doc.url) + '" target="_blank" rel="noopener noreferrer" class="doc-link-item">' +
          '<span>' + esc(doc.title) + '</span>' +
          '<span style="color:var(--brand);font-weight:700;flex-shrink:0;">Открыть ↗</span>' +
        '</a>'
      );
    }).join('');

    return (
      /* 1. STYLED DARK-MALACHITE PROGRAMS HERO + MINERAL COMPASS EMBLEM */
      '<section class="prog-hero">' +
        '<div class="banner-spotlight" aria-hidden="true"></div>' +
        '<div class="container">' +
          '<div class="prog-hero-top">' +
            '<div class="prog-hero-copy">' +
              '<div class="breadcrumb hero-reveal hero-reveal-1"><a href="#home" data-route-link="home">Главная</a> <span>/</span> <span>Программы 2026</span></div>' +
              '<h1 class="prog-hero-title hero-reveal hero-reveal-2">' +
                '<span class="prog-hero-line-1">Программы обучения 2026</span>' +
                '<span class="slogan-line prog-hero-line-2">Выбери свой путь в горном деле</span>' +
              '</h1>' +
              '<p class="prog-hero-lead hero-reveal hero-reveal-3">' +
                '19 направлений от специалитета до аспирантуры · приём документов с 20 июня 2026' +
              '</p>' +
            '</div>' +
            '<div class="prog-hero-art hero-reveal hero-reveal-3" aria-hidden="true">' +
              '<svg width="204" height="120" viewBox="0 0 220 130" fill="none" xmlns="http://www.w3.org/2000/svg">' +
                '<circle cx="110" cy="63" r="52" stroke="#8ee0be" stroke-opacity="0.18" stroke-width="1" stroke-dasharray="3 4"/>' +
                '<circle cx="110" cy="63" r="40" stroke="#2ee59d" stroke-opacity="0.3" stroke-width="1.1"/>' +
                '<path d="M110 5v8M110 113v8M52 63h8M160 63h8" stroke="#8ee0be" stroke-opacity="0.45" stroke-width="1.2" stroke-linecap="round"/>' +
                '<path d="M58 92h18v-5h14v-5h40v5h14v5h18" stroke="#c2722a" stroke-opacity="0.45" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>' +
                '<path d="M84 87l50-50" stroke="#8ee0be" stroke-width="2.4" stroke-linecap="round"/>' +
                '<path d="M122 28c10 2 18 10 20 20-5-5-11-9-17-11l-3-9z" fill="#2ee59d" fill-opacity="0.16" stroke="#2ee59d" stroke-width="1.6" stroke-linejoin="round"/>' +
                '<path d="M136 87L86 37" stroke="#8ee0be" stroke-width="2.4" stroke-linecap="round"/>' +
                '<path d="M77 44l14-14 8 8-14 14-8-8z" fill="#2ee59d" fill-opacity="0.16" stroke="#2ee59d" stroke-width="1.6" stroke-linejoin="round"/>' +
                '<circle cx="110" cy="61" r="4" fill="#0d241c" stroke="#e49c54" stroke-width="1.8"/>' +
              '</svg>' +
            '</div>' +
          '</div>' +

          '<div class="prog-level-bar hero-reveal hero-reveal-4" role="tablist" aria-label="Уровень образования">' +
            levelTabsHtml +
          '</div>' +
        '</div>' +
      '</section>' +

      /* 2. PORCELAIN CONTROL DECK + STYLED 2-COLUMN CARDS GRID */
      '<section class="section" id="programs-catalog">' +
        '<div class="container">' +
          '<div class="prog-toolbar">' +
            '<div class="prog-toolbar-top">' +
              '<div class="prog-search-wrap">' +
                '<span class="prog-search-icon" aria-hidden="true">' +
                  '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>' +
                '</span>' +
                '<input id="prog-search" type="search" class="prog-search-input" placeholder="Поиск по коду или профилю..." value="' + esc(state.progSearch || '') + '">' +
                (search ? '<button type="button" class="prog-search-clear" data-clear-search aria-label="Очистить поиск">✕</button>' : '') +
              '</div>' +
              '<div class="prog-mode-pills">' +
                '<div class="prog-mode-group" role="group" aria-label="Форма обучения">' + modePillsHtml + '</div>' +
                '<button type="button" class="prog-budget-pill' + (budgetOnly ? ' is-active' : '') + '" data-prog-budget-toggle><span class="prog-budget-dot" aria-hidden="true"></span>Только бюджет</button>' +
              '</div>' +
            '</div>' +
            '<div class="prog-toolbar-sub">' +
              (showSubjectsFilter
                ? '<div class="prog-ege-bar"><span class="prog-ege-lbl">ЕГЭ:</span>' + egeChipsHtml + '</div>'
                : '<div class="prog-ege-bar"><span class="prog-ege-lbl">Поступление по внутренним испытаниям вуза</span></div>') +
              '<div class="prog-toolbar-meta">' +
                '<span>Найдено: <strong id="prog-count" class="mono">' + filtered.length + '</strong></span>' +
                (hasAnyFilter ? '<button type="button" class="prog-reset-link" data-reset-programs>Сбросить ✕</button>' : '') +
              '</div>' +
            '</div>' +
          '</div>' +

          '<div class="prog-grid-2" id="programs-grid">' + cardsHtml + '</div>' +
          paginationHtml +
        '</div>' +
      '</section>' +

      /* 3. VISIBLE 4-STEP APPLICATION GUIDE + COMPACT TABBED HUB + ADMISSIONS STRIP + DOCS */
      '<section class="section section--alt about-topo-section" id="programs-hub">' +
        '<div class="container">' +
          '<div class="prog-apply-block">' +
            '<div class="prog-apply-head">' +
              '<h2 class="prog-apply-title">Как поступить в 2026 году</h2>' +
              '<span class="prog-apply-note">4 шага от подачи заявления до зачисления</span>' +
            '</div>' +
            '<div class="prog-steps-grid">' + stepsHtml + '</div>' +
          '</div>' +

          '<div class="card prog-hub-card">' +
            '<div class="prog-hub-head">' +
              '<h2>Подробности приёма 2026</h2>' +
              '<div class="prog-hub-tabs" role="tablist" aria-label="Подробности приёма">' +
                '<button type="button" class="prog-hub-tab' + (infoTab === 'seats' ? ' is-active' : '') + '" data-prog-info-tab="seats">Места и баллы 2026</button>' +
                '<button type="button" class="prog-hub-tab' + (infoTab === 'calendar' ? ' is-active' : '') + '" data-prog-info-tab="calendar">Календарь 2026</button>' +
                '<button type="button" class="prog-hub-tab' + (infoTab === 'faq' ? ' is-active' : '') + '" data-prog-info-tab="faq">Частые вопросы</button>' +
              '</div>' +
            '</div>' +
            '<div class="prog-hub-body">' + hubBodyHtml + '</div>' +
          '</div>' +

          '<div class="prog-cta-strip">' +
            '<div class="prog-cta-copy">' +
              '<strong>' + esc(adm.title) + '</strong>' +
              '<span>' + esc(adm.address) + ' · ' + esc(adm.phones[0]) + ' · Пн–Пт 09:00–17:00</span>' +
            '</div>' +
            '<div class="prog-cta-actions">' +
              '<a href="' + esc(adm.pageUrl) + '" target="_blank" rel="noopener noreferrer" class="btn btn--primary btn--sm">Приёмная комиссия ↗</a>' +
            '</div>' +
          '</div>' +

          '<details class="card collapsible-bar" style="margin-top:14px;">' +
            '<summary>Официальные документы приёмной кампании 2026 (КЦП, стоимость, проходные баллы)</summary>' +
            '<div class="collapsible-body">' +
              '<div class="doc-link-list">' + docsHtml + '</div>' +
            '</div>' +
          '</details>' +
        '</div>' +
      '</section>'
    );
  }

  function studentLife(state) {
    var D = window.GA_DATA;
    var M = D.mosg;

    var dirById = {};
    var memberById = {};
    M.directions.forEach(function (d) { dirById[d.id] = d; });
    M.team.forEach(function (m) { memberById[m.id] = m; });

    var activeDirId = state.mosgDirection || M.directions[0].id;
    var activeDir = dirById[activeDirId] || M.directions[0];

    var statsHtml = (M.heroStats || []).map(function (st) {
      return (
        '<div class="sl-stat-cell">' +
          '<strong class="sl-stat-val mono">' + esc(st.value) + '</strong>' +
          '<span class="sl-stat-lbl">' + esc(st.label) + '</span>' +
        '</div>'
      );
    }).join('');

    var pillarsHtml = (M.pillars || []).map(function (p) {
      return '<span class="sl-pillar-item">' + esc(p) + '</span>';
    }).join('');

    var leadersHtml = M.team.filter(function (m) { return m.tier === 'lead'; }).map(function (m) {
      return (
        '<article class="sl-leader-card">' +
          '<button type="button" class="sl-leader-photo-btn" data-open-lightbox="team" data-lightbox-id="' + esc(m.name) + '" aria-label="Открыть портрет: ' + esc(m.fullName || m.name) + '">' +
            renderImg(m.photo, 'sl-leader-photo-img', false) +
            '<span class="sl-zoom-pill" aria-hidden="true">⤢</span>' +
          '</button>' +
          '<div class="sl-leader-info">' +
            '<span class="sl-role-tag">' + esc(m.role) + '</span>' +
            '<h3 class="sl-leader-name">' + esc(m.name) + '</h3>' +
            '<div class="sl-meta-mono mono">' + esc(m.group) + (m.dept ? ' · ' + esc(m.dept) : '') + '</div>' +
            (m.bio ? '<p class="sl-leader-bio">' + esc(m.bio) + '</p>' : '') +
            '<div class="sl-leader-foot">' +
              (m.vkUrl
                ? '<a href="' + esc(m.vkUrl) + '" target="_blank" rel="noopener noreferrer" class="sl-vk-link">Профиль ВК ↗</a>'
                : '<span class="sl-vk-placeholder mono">МОСГ · 2026</span>') +
            '</div>' +
          '</div>' +
        '</article>'
      );
    }).join('');

    var ministersHtml = M.team.filter(function (m) { return m.tier !== 'lead'; }).map(function (m) {
      var jumpBtn = m.directionId && dirById[m.directionId]
        ? '<button type="button" class="sl-dir-jump-btn" data-sl-jump-dir="' + esc(m.directionId) + '">Направление →</button>'
        : '<span class="sl-vk-placeholder mono">Актив МОСГ</span>';
      var rightLink = m.vkUrl
        ? '<a href="' + esc(m.vkUrl) + '" target="_blank" rel="noopener noreferrer" class="sl-vk-mini">ВК ↗</a>'
        : '<span class="sl-vk-placeholder mono">МОСГ · 2026</span>';

      return (
        '<article class="sl-minister-card">' +
          '<button type="button" class="sl-minister-photo-btn" data-open-lightbox="team" data-lightbox-id="' + esc(m.name) + '" aria-label="Открыть портрет: ' + esc(m.fullName || m.name) + '">' +
            renderImg(m.photo, 'sl-minister-photo-img', false) +
            '<span class="sl-zoom-pill" aria-hidden="true">⤢</span>' +
          '</button>' +
          '<div class="sl-minister-body">' +
            '<span class="sl-minister-role">' + esc(m.role) + '</span>' +
            '<h3 class="sl-minister-name">' + esc(m.name) + '</h3>' +
            '<div class="sl-minister-meta mono">' + esc(m.group) + (m.dept ? ' · ' + esc(m.dept) : '') + '</div>' +
          '</div>' +
          '<div class="sl-minister-foot">' +
            jumpBtn +
            rightLink +
          '</div>' +
        '</article>'
      );
    }).join('');

    var dirTabsHtml = M.directions.map(function (d) {
      var isActive = d.id === activeDir.id;
      var cls = isActive ? 'sl-dir-tab is-active' : 'sl-dir-tab';
      return '<button type="button" role="tab" aria-selected="' + (isActive ? 'true' : 'false') + '" class="' + cls + '" data-mosg-dir="' + esc(d.id) + '">' + esc(d.name) + '</button>';
    }).join('');

    var dirHighlightsHtml = (activeDir.highlights || []).map(function (h) {
      return '<li>' + esc(h) + '</li>';
    }).join('');

    var dirLeadersHtml = (activeDir.leaderIds || []).map(function (lid) {
      var ld = memberById[lid];
      if (!ld) return '';
      return (
        '<button type="button" class="sl-dir-leader-chip" data-open-lightbox="team" data-lightbox-id="' + esc(ld.name) + '" aria-label="Открыть портрет: ' + esc(ld.fullName || ld.name) + '">' +
          renderImg(ld.photo, 'sl-dir-leader-ava', false) +
          '<span class="sl-dir-leader-copy">' +
            '<strong>' + esc(ld.name) + '</strong>' +
            '<small>' + esc(ld.shortRole || ld.role) + ' · ' + esc(ld.group) + '</small>' +
          '</span>' +
        '</button>'
      );
    }).join('');

    var freshGallery = getMosgGallery();
    var hubTab = state.slHubTab === 'chronicle' ? 'chronicle' : 'gallery';
    var hubBodyHtml = '';

    if (hubTab === 'chronicle') {
      var visibleEvents = state.showAllEvents ? M.eventsChronicle : M.eventsChronicle.slice(0, 6);
      var eventsHtml = visibleEvents.map(function (ev) {
        return (
          '<article class="sl-chronicle-card">' +
            '<div class="sl-chronicle-top">' +
              '<span class="tag tag--brand">' + esc(ev.tag) + '</span>' +
              '<span class="mono sl-chronicle-date">' + esc(ev.date) + '</span>' +
            '</div>' +
            '<h3 class="sl-chronicle-title">' + esc(ev.title) + '</h3>' +
            '<p class="sl-chronicle-text">' + esc(ev.text) + '</p>' +
          '</article>'
        );
      }).join('');

      var eventsToggleHtml = M.eventsChronicle.length > 6
        ? '<div class="section-toggle-wrap"><button type="button" class="btn btn--secondary btn--sm" data-toggle-events>' +
            (state.showAllEvents ? 'Свернуть хронику' : 'Показать всю хронику (' + M.eventsChronicle.length + ')') +
          '</button></div>'
        : '';

      hubBodyHtml =
        '<div class="sl-hub-body">' +
          '<div class="sl-chronicle-grid">' + eventsHtml + '</div>' +
          eventsToggleHtml +
        '</div>';
    } else {
      var syncUpdated = (window.GA_NEWS_FEED && window.GA_NEWS_FEED.updatedLabel)
        ? (' · обновлено ' + esc(window.GA_NEWS_FEED.updatedLabel))
        : '';
      var galBarHtml =
        '<div class="sl-gal-bar">' +
          '<div class="sl-gal-bar-note">Показываем <strong>' + freshGallery.length + ' самых свежих кадров</strong> из МОСГ ВКонтакте' + syncUpdated + '</div>' +
          '<a href="https://vk.com/albums-106344971" target="_blank" rel="noopener noreferrer" class="sl-gal-bar-link">Все альбомы ВК ↗</a>' +
        '</div>';

      var galCardsHtml = freshGallery.map(function (g) {
        return (
          '<button type="button" class="sl-gal-item" data-open-lightbox="gallery" data-lightbox-id="' + esc(g.id) + '" aria-label="Открыть фото: ' + esc(g.title) + '">' +
            '<div class="sl-gal-thumb">' +
              renderImg(g, '', false) +
              '<span class="sl-zoom-pill" aria-hidden="true">⤢</span>' +
            '</div>' +
            '<div class="sl-gal-caption">' +
              '<div class="sl-gal-meta">' +
                '<span class="tag tag--brand">' + esc(g.category) + '</span>' +
                '<span class="mono sl-gal-date">' + esc(g.date) + '</span>' +
              '</div>' +
              '<div class="sl-gal-title">' + esc(g.title) + '</div>' +
            '</div>' +
          '</button>'
        );
      }).join('');

      var galFooterHtml =
        '<div class="sl-gal-footer">' +
          '<span class="sl-gal-footer-note">На сайте хранятся только 6 последних сжатых кадров, чтобы страницы открывались быстро · остальные снимки бережно лежат ВКонтакте.</span>' +
          '<a href="https://vk.com/albums-106344971" target="_blank" rel="noopener noreferrer" class="btn btn--secondary btn--sm">Весь фотоархив МОСГ ВКонтакте ↗</a>' +
        '</div>';

      hubBodyHtml =
        '<div class="sl-hub-body">' +
          galBarHtml +
          '<div class="sl-gallery-grid">' + galCardsHtml + '</div>' +
          galFooterHtml +
        '</div>';
    }

    var ecoHtml = M.ecosystemLinks.map(function (link) {
      return (
        '<a href="' + esc(link.url) + '" target="_blank" rel="noopener noreferrer" class="club-chip">' +
          esc(link.title) + ' ↗' +
        '</a>'
      );
    }).join('');

    return (
      '<section class="sl-hero">' +
        '<div class="banner-spotlight" aria-hidden="true"></div>' +
        '<div class="container sl-hero-grid">' +
          '<div class="sl-hero-copy">' +
            '<div class="breadcrumb" style="margin-bottom:14px;"><a href="#home" data-route-link="home">Главная</a> <span>/</span> <span>Студенческая жизнь · МОСГ</span></div>' +
            '<div class="sl-identity-row">' +
              renderImg(M.avatar, 'sl-emblem', true) +
              '<span class="eyebrow eyebrow--dark">МОСГ · с 2015 года</span>' +
            '</div>' +
            '<h1 class="sl-hero-title hero-reveal hero-reveal-2">' +
              '<span class="sl-hero-line-1">Большая зелёная семья</span>' +
              '<span class="slogan-line sl-hero-line-2">Горной академии</span>' +
            '</h1>' +
            '<div class="sl-motto mono">' + esc(M.motto) + '</div>' +
            '<p class="sl-hero-lead">' + esc(M.description) + '</p>' +
            '<div class="sl-stats-strip">' + statsHtml + '</div>' +
            '<div class="sl-hero-actions">' +
              '<a href="' + esc(M.vkUrl) + '" target="_blank" rel="noopener noreferrer" class="btn btn--primary">Сообщество МОСГ ВК ↗</a>' +
              '<button type="button" class="btn btn--ghost-light" data-scroll-to="sl-directions">Выбрать направление ↓</button>' +
            '</div>' +
          '</div>' +
          '<div class="sl-hero-visual">' +
            '<button type="button" class="sl-hero-photo-btn" data-open-lightbox="mosg-hero" aria-label="Увеличить фото актива и министров МОСГ">' +
              renderImg(M.heroPhoto, 'sl-hero-photo-img', true) +
              '<div class="sl-hero-photo-bar">' +
                '<span>' + esc(M.heroPhoto.title) + '</span>' +
                '<span class="sl-hero-photo-zoom mono">⤢</span>' +
              '</div>' +
            '</button>' +
            '<div class="sl-pillars-bar mono" aria-label="Ключевые направления">' + pillarsHtml + '</div>' +
          '</div>' +
        '</div>' +
      '</section>' +

      '<section id="sl-team" class="section sl-team-section">' +
        '<div class="container">' +
          '<div class="section-head">' +
            '<div>' +
              '<span class="eyebrow">Руководящий состав · 2026</span>' +
              '<h2 class="section-title">Команда и министры МОСГ</h2>' +
              '<p class="section-lead">Десять лидеров направлений Горной академии и Горного факультета ЗабГУ.</p>' +
            '</div>' +
            '<a href="' + esc(M.vkUrl) + '" target="_blank" rel="noopener noreferrer" class="btn btn--primary btn--sm">Написать в МОСГ ВК ↗</a>' +
          '</div>' +
          '<div class="sl-leaders-row">' + leadersHtml + '</div>' +
          '<div class="sl-ministers-grid">' + ministersHtml + '</div>' +
        '</div>' +
      '</section>' +

      '<section id="sl-directions" class="section">' +
        '<div class="container">' +
          '<div class="section-head">' +
            '<div>' +
              '<span class="eyebrow">Чем занимается МОСГ</span>' +
              '<h2 class="section-title">7 направлений студенческой жизни</h2>' +
            '</div>' +
          '</div>' +
          '<div class="sl-dir-nav" role="tablist" aria-label="Направления МОСГ">' + dirTabsHtml + '</div>' +
          '<article class="card sl-dir-stage">' +
            '<div class="sl-dir-copy">' +
              '<span class="tag tag--brand">' + esc(activeDir.badge || activeDir.name) + '</span>' +
              '<h3 class="sl-dir-headline">' + esc(activeDir.headline) + '</h3>' +
              '<p class="sl-dir-text">' + esc(activeDir.text) + '</p>' +
              '<ul class="sl-dir-highlights">' + dirHighlightsHtml + '</ul>' +
              (activeDir.mentorsNote ? '<p class="sl-dir-mentors">' + esc(activeDir.mentorsNote) + '</p>' : '') +
              '<div class="sl-dir-foot">' +
                '<div class="sl-dir-leaders">' + dirLeadersHtml + '</div>' +
                '<a href="' + esc(activeDir.sourceUrl) + '" target="_blank" rel="noopener noreferrer" class="btn btn--secondary btn--sm">Подробнее ↗</a>' +
              '</div>' +
            '</div>' +
            '<div class="sl-dir-media-wrap">' +
              '<button type="button" class="sl-dir-media-btn" data-open-lightbox="direction" data-lightbox-id="' + esc(activeDir.id) + '" aria-label="Увеличить фото направления: ' + esc(activeDir.name) + '">' +
                renderImg(activeDir.image, 'sl-dir-media-img', false) +
                '<span class="sl-zoom-pill sl-zoom-pill--lg" aria-hidden="true">⤢ Открыть</span>' +
              '</button>' +
            '</div>' +
          '</article>' +
        '</div>' +
      '</section>' +

      '<section id="sl-hub" class="section">' +
        '<div class="container">' +
          '<div class="sl-hub-card">' +
            '<div class="sl-hub-head">' +
              '<div>' +
                '<span class="eyebrow">Жизнь в кадрах и датах</span>' +
                '<h2 class="section-title" style="margin-top:8px;">Свежие кадры и хроника МОСГ</h2>' +
              '</div>' +
              '<div class="sl-hub-tabs" role="tablist" aria-label="Переключатель архива и хроники">' +
                '<button type="button" role="tab" aria-selected="' + (hubTab === 'gallery' ? 'true' : 'false') + '" class="sl-hub-tab' + (hubTab === 'gallery' ? ' is-active' : '') + '" data-sl-hub-tab="gallery">Свежие фото (' + freshGallery.length + ')</button>' +
                '<button type="button" role="tab" aria-selected="' + (hubTab === 'chronicle' ? 'true' : 'false') + '" class="sl-hub-tab' + (hubTab === 'chronicle' ? ' is-active' : '') + '" data-sl-hub-tab="chronicle">Хроника (' + M.eventsChronicle.length + ')</button>' +
              '</div>' +
            '</div>' +
            hubBodyHtml +
          '</div>' +
        '</div>' +
      '</section>' +

      '<section id="sl-community" class="section section--alt">' +
        '<div class="container">' +
          '<div class="section-head" style="margin-bottom:18px;">' +
            '<div>' +
              '<span class="eyebrow">Экосистема факультета</span>' +
              '<h2 class="section-title">Дружественные объединения и каналы</h2>' +
            '</div>' +
          '</div>' +
          '<div class="club-chip-row">' + ecoHtml + '</div>' +
          '<article class="sl-join-strip">' +
            '<div class="sl-join-copy">' +
              '<h3>Присоединиться к «Большой зелёной семье»</h3>' +
              '<p>Подпишитесь на группу МОСГ ВКонтакте, чтобы выбрать направление и участвовать в событиях Горной академии.</p>' +
            '</div>' +
            '<div class="sl-join-actions">' +
              '<a href="' + esc(M.vkUrl) + '" target="_blank" rel="noopener noreferrer" class="btn btn--primary">Вступить в МОСГ ВК ↗</a>' +
            '</div>' +
          '</article>' +
        '</div>' +
      '</section>'
    );
  }

  function toTelHref(phoneStr) {
    var digits = String(phoneStr || '').replace(/\D+/g, '');
    if (!digits) return '';
    if (digits.length === 10) digits = '7' + digits;
    else if (digits.length === 11 && digits.charAt(0) === '8') digits = '7' + digits.slice(1);
    else if (digits.length === 6) digits = '73022' + digits;
    return 'tel:+' + digits;
  }

  function renderCopyBtn(text, label) {
    return (
      '<button type="button" class="ct-copy-btn" data-copy-text="' + esc(text) + '" data-copy-label="' + esc(label) + '" title="Скопировать: ' + esc(label) + '" aria-label="Скопировать: ' + esc(label) + '">' +
        '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><rect x="5" y="5" width="8" height="9" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M3 10.5V3.6C3 2.7 3.7 2 4.6 2h5.9" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>' +
        '<span>Копир.</span>' +
      '</button>'
    );
  }

  function renderContactEmailsHtml(emails) {
    return (emails || []).map(function (em) {
      return '<a href="mailto:' + esc(em) + '" class="ct-contact-link mono">' + esc(em) + '</a>';
    }).join('<span class="ct-sep"> · </span>');
  }

  function contacts(state) {
    state = state || {};
    var D = window.GA_DATA;
    var C = D.contacts;

    var keyCards = [
      {
        theme: 'ct-card--brand',
        eyebrowCls: 'eyebrow',
        eyebrow: 'Основная площадка',
        title: C.academy.title,
        address: C.academy.address,
        addrLabel: 'Адрес корпуса',
        phones: [{ display: C.academy.phone, note: '' }],
        phoneCopyLabel: 'Телефон дирекции',
        emails: C.academy.emails,
        emailCopyLabel: 'Почта деканата',
        actionsHtml:
          '<a href="' + esc(C.academy.pageUrl) + '" target="_blank" rel="noopener noreferrer" class="btn btn--secondary btn--sm">Страница факультета ↗</a>' +
          '<a href="' + esc(C.academy.map2gisUrl) + '" target="_blank" rel="noopener noreferrer" class="btn btn--secondary btn--sm">2ГИС ↗</a>'
      },
      {
        theme: 'ct-card--copper',
        eyebrowCls: 'eyebrow eyebrow--copper',
        eyebrow: 'Абитуриентам',
        title: C.admissions.title,
        address: C.admissions.address,
        addrLabel: 'Адрес приёмной комиссии',
        phones: [
          { display: '+7 (3022) 35-16-35', note: '' },
          { display: '+7 (3022) 21-86-35', note: ' (в т.ч. линия для СВО)' }
        ],
        phoneCopyLabel: 'Телефон приёмной комиссии',
        emails: C.admissions.emails,
        emailCopyLabel: 'Почта приёмной комиссии',
        hours: C.admissions.hours,
        actionsHtml:
          '<a href="' + esc(C.admissions.pageUrl) + '" target="_blank" rel="noopener noreferrer" class="btn btn--secondary btn--sm">Приёмная комиссия ↗</a>'
      },
      {
        theme: 'ct-card--slate',
        eyebrowCls: 'eyebrow',
        eyebrow: 'Университет',
        title: C.rectorate.title,
        person: C.rectorate.rector,
        address: C.rectorate.address,
        addrLabel: 'Адрес ректората',
        phones: [{ display: C.rectorate.phone, note: '' }],
        phoneCopyLabel: 'Телефон ректората',
        emails: C.rectorate.emails,
        emailCopyLabel: 'Почта ректората',
        actionsHtml:
          '<a href="' + esc(C.rectorate.pageUrl) + '" target="_blank" rel="noopener noreferrer" class="btn btn--secondary btn--sm">Руководство ЗабГУ ↗</a>'
      }
    ];

    var cardsHtml = keyCards.map(function (c) {
      var phonesHtml = c.phones.map(function (p) {
        return '<a href="' + esc(toTelHref(p.display)) + '" class="ct-contact-link mono">' + esc(p.display) + '</a>' +
          (p.note ? '<span class="ct-phone-note">' + esc(p.note) + '</span>' : '');
      }).join('<br>');

      return (
        '<article class="card ct-card ' + c.theme + '">' +
          '<div class="ct-card-head">' +
            '<span class="' + c.eyebrowCls + '">' + esc(c.eyebrow) + '</span>' +
            '<h3 class="ct-card-title">' + esc(c.title) + '</h3>' +
          '</div>' +
          '<div class="ct-card-rows">' +
            (c.person ? '<div class="ct-row ct-row--person"><strong>Руководитель:</strong> <span>' + esc(c.person) + '</span></div>' : '') +
            '<div class="ct-row">' +
              '<strong>Адрес:</strong>' +
              '<div class="ct-row-val"><span>' + esc(c.address) + '</span>' + renderCopyBtn(c.address, c.addrLabel) + '</div>' +
            '</div>' +
            '<div class="ct-row">' +
              '<strong>' + (c.phones.length > 1 ? 'Телефоны:' : 'Телефон:') + '</strong>' +
              '<div class="ct-row-val"><div>' + phonesHtml + '</div>' + renderCopyBtn(c.phones[0].display, c.phoneCopyLabel) + '</div>' +
            '</div>' +
            '<div class="ct-row">' +
              '<strong>Почта:</strong>' +
              '<div class="ct-row-val"><div>' + renderContactEmailsHtml(c.emails) + '</div>' + renderCopyBtn(c.emails[0], c.emailCopyLabel) + '</div>' +
            '</div>' +
            (c.hours ? '<div class="ct-hours-pill"><strong>Режим:</strong> ' + esc(c.hours) + '</div>' : '') +
          '</div>' +
          '<div class="ct-card-foot">' + c.actionsHtml + '</div>' +
        '</article>'
      );
    }).join('');

    var deptListHtml = D.departments.map(function (d) {
      var firstPhone = String(d.phone || '').split('·')[0].trim();
      var tel = toTelHref(firstPhone);
      var phoneVal = tel
        ? '<a href="' + esc(tel) + '" class="ct-contact-link mono">' + esc(d.phone) + '</a>'
        : '<span>' + esc(d.phone) + '</span>';

      return (
        '<article class="ct-dept-card">' +
          '<div class="ct-dept-top">' +
            '<span class="tag tag--brand mono">' + esc(d.code) + '</span>' +
            (d.url ? '<a href="' + esc(d.url) + '" target="_blank" rel="noopener noreferrer" class="ct-dept-ext">Страница ↗</a>' : '') +
          '</div>' +
          '<h3 class="ct-dept-title">' + esc(d.name) + '</h3>' +
          '<div class="ct-dept-rows">' +
            '<div class="ct-dept-row"><strong>Заведующий / база:</strong> ' + esc(d.head) + '</div>' +
            '<div class="ct-dept-row"><strong>Адрес:</strong> ' + esc(d.location) + '</div>' +
            '<div class="ct-dept-row"><strong>Телефон:</strong> ' + phoneVal + '</div>' +
            '<div class="ct-dept-row ct-dept-row--copy"><strong>Почта:</strong> <a href="mailto:' + esc(d.email) + '" class="ct-contact-link mono">' + esc(d.email) + '</a>' + renderCopyBtn(d.email, 'Почта кафедры ' + d.code) + '</div>' +
            (d.hours ? '<div class="ct-dept-row"><strong>Режим:</strong> ' + esc(d.hours) + '</div>' : '') +
          '</div>' +
        '</article>'
      );
    }).join('');

    return (
      '<section class="ct-hero">' +
        '<div class="banner-spotlight" aria-hidden="true"></div>' +
        '<div class="container">' +
          '<div class="ct-hero-top">' +
            '<div class="ct-hero-copy">' +
              '<div class="breadcrumb hero-reveal hero-reveal-1" style="margin-bottom:14px;"><a href="#home" data-route-link="home">Главная</a> <span>/</span> <span>Контакты</span></div>' +
              '<span class="eyebrow eyebrow--dark hero-reveal hero-reveal-1">Чита · ул. Кастринская, д. 1, корп. 2</span>' +
              '<h1 class="ct-hero-title hero-reveal hero-reveal-2">' +
                '<span class="ct-hero-line-1">Контакты и кафедры</span>' +
                '<span class="slogan-line ct-hero-line-2">Горной академии</span>' +
              '</h1>' +
              '<p class="ct-hero-lead hero-reveal hero-reveal-3">Прямые телефоны, адреса корпусов, электронная почта деканата, приёмной комиссии и профильных кафедр Горной академии ЗабГУ.</p>' +
              '<div class="ct-quick-strip hero-reveal hero-reveal-4">' +
                '<button type="button" class="ct-quick-cell" data-scroll-to="ct-directory">' +
                  '<strong class="ct-quick-val mono">09-413</strong>' +
                  '<span class="ct-quick-lbl">кабинет деканата</span>' +
                '</button>' +
                '<a href="tel:+73022260240" class="ct-quick-cell">' +
                  '<strong class="ct-quick-val mono">26-02-40</strong>' +
                  '<span class="ct-quick-lbl">дирекция академии</span>' +
                '</a>' +
                '<a href="tel:+73022351635" class="ct-quick-cell">' +
                  '<strong class="ct-quick-val mono">35-16-35</strong>' +
                  '<span class="ct-quick-lbl">приёмная комиссия</span>' +
                '</a>' +
              '</div>' +
              '<div class="ct-hero-actions hero-reveal hero-reveal-5">' +
                '<button type="button" class="btn btn--primary" data-scroll-to="ct-departments">Контакты кафедр ↓</button>' +
                '<a href="' + esc(C.academy.map2gisUrl) + '" target="_blank" rel="noopener noreferrer" class="btn btn--ghost-light">Маршрут в 2ГИС ↗</a>' +
                '<a href="' + esc(C.academy.mapYandexUrl) + '" target="_blank" rel="noopener noreferrer" class="btn btn--ghost-light">Яндекс Карты ↗</a>' +
              '</div>' +
            '</div>' +
            '<div class="ct-hero-art hero-reveal hero-reveal-3" aria-hidden="true">' +
              '<svg width="280" height="170" viewBox="0 0 220 130" fill="none" xmlns="http://www.w3.org/2000/svg">' +
                '<circle cx="110" cy="63" r="52" stroke="#8ee0be" stroke-opacity="0.18" stroke-width="1" stroke-dasharray="3 4"/>' +
                '<circle cx="110" cy="63" r="40" stroke="#2ee59d" stroke-opacity="0.3" stroke-width="1.1"/>' +
                '<path d="M110 5v8M110 113v8M52 63h8M160 63h8" stroke="#8ee0be" stroke-opacity="0.45" stroke-width="1.2" stroke-linecap="round"/>' +
                '<path d="M58 94h18v-5h14v-5h40v5h14v5h18" stroke="#c2722a" stroke-opacity="0.45" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>' +
                '<path d="M77 45a22 22 0 0 0 0 20M143 45a22 22 0 0 1 0 20" stroke="#2ee59d" stroke-opacity="0.48" stroke-width="1.4" stroke-linecap="round"/>' +
                '<path d="M68 38a32 32 0 0 0 0 34M152 38a32 32 0 0 1 0 34" stroke="#8ee0be" stroke-opacity="0.22" stroke-width="1.1" stroke-linecap="round"/>' +
                '<path d="M110 29c-12 0-21.5 9.5-21.5 21.5 0 14.5 21.5 34.5 21.5 34.5s21.5-20 21.5-34.5C131.5 38.5 122 29 110 29Z" fill="#2ee59d" fill-opacity="0.13" stroke="#8ee0be" stroke-width="2" stroke-linejoin="round"/>' +
                '<circle cx="110" cy="50.5" r="7.5" fill="#0d241c" stroke="#2ee59d" stroke-width="1.7"/>' +
                '<circle cx="110" cy="50.5" r="3" fill="#e49c54"/>' +
              '</svg>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</section>' +

      '<section id="ct-directory" class="section ct-cards-section">' +
        '<div class="container">' +
          '<div class="section-head">' +
            '<div>' +
              '<span class="eyebrow">Главные подразделения</span>' +
              '<h2 class="section-title">Куда позвонить и написать</h2>' +
            '</div>' +
          '</div>' +
          '<div class="ct-cards-grid">' + cardsHtml + '</div>' +
        '</div>' +
      '</section>' +

      '<section id="ct-departments" class="section section--alt ct-hub-section">' +
        '<div class="container">' +
          '<div class="ct-hub-card">' +
            '<div class="ct-hub-head">' +
              '<div>' +
                '<span class="eyebrow">Профильные подразделения</span>' +
                '<h2 class="section-title" style="margin-top:8px;">Кафедры Горной академии</h2>' +
              '</div>' +
              '<span class="tag tag--brand mono">' + D.departments.length + ' кафедр</span>' +
            '</div>' +
            '<div class="ct-hub-body">' +
              '<div class="ct-depts-grid">' + deptListHtml + '</div>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</section>'
    );
  }

  window.GA_RENDER = {
    esc: esc,
    renderImg: renderImg,
    renderPartnerLogo: renderPartnerLogo,
    getNews: getNews,
    renderProgramExamPills: renderProgramExamPills,
    getProgramExamStructure: getProgramExamStructure,
    extractPassingScore2026: extractPassingScore2026,
    home: home,
    about: about,
    programs: programs,
    studentLife: studentLife,
    contacts: contacts
  };
})();
