/* Interactive Application Controller for «Горная академия» ЗабГУ & МОСГ */
(function () {
  var CABINET_ENABLED = Boolean(window.GA_SERVER_MODE);
  var ROUTES = ['home', 'about', 'programs', 'student-life', 'contacts', 'cabinet'];
  var TITLES = {
    'home': 'Горная академия ЗабГУ — Горное дело начинается здесь',
    'about': 'Об академии: корпус, история, кафедры, НОЦ — Горная академия ЗабГУ',
    'programs': 'Программы подготовки, стоимость и калькулятор ЕГЭ 2026 — Горная академия ЗабГУ',
    'student-life': 'Студенческая жизнь и актив МОСГ — Горная академия ЗабГУ',
    'contacts': 'Контакты и вход в корпус — Горная академия ЗабГУ',
    'cabinet': 'Личный кабинет — Горная академия ЗабГУ'
  };

  var state = {
    route: 'home',
    heroPhotoIndex: 0,
    campusTourIndex: 0,
    aboutChartMode: 'budget',
    newsCategory: 'Все',
    showAllNews: false,
    partnerCategory: 'Все',
    partnerOpen: false,
    progSearch: '',
    progLevel: 'Все',
    progMode: 'Все',
    progSubjects: [],
    progBudgetOnly: false,
    progInfoTab: 'seats',
    progPage: 1,
    egeSubject: 'all',
    egeScore: '',
    showAllPrograms: false,
    mosgDirection: 'sport',
    showAllEvents: false,
    slHubTab: 'gallery',
    galleryCategory: 'Все',
    showAllGallery: false,
    lightboxItems: [],
    lightboxIndex: 0
  };

  var SVG_FALLBACK =
    'data:image/svg+xml;charset=utf-8,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 400">' +
        '<rect width="600" height="400" fill="#132921"/>' +
        '<rect x="24" y="24" width="552" height="352" rx="16" fill="none" stroke="#8ee0be" stroke-opacity="0.35" stroke-width="2"/>' +
        '<text x="300" y="195" text-anchor="middle" fill="#8ee0be" font-family="sans-serif" font-size="22" font-weight="bold">ГОРНАЯ АКАДЕМИЯ ЗабГУ</text>' +
        '<text x="300" y="228" text-anchor="middle" fill="#b6c9c0" font-family="sans-serif" font-size="14">Изображение временно недоступно офлайн</text>' +
      '</svg>'
    );

  window.GA_IMG_ERR = function (img) {
    if (!img) return;
    var step = img.getAttribute('data-err-step') || '0';
    var fb = img.getAttribute('data-fallback');
    if (step === '0' && fb && img.src !== fb) {
      img.setAttribute('data-err-step', '1');
      img.src = fb;
      return;
    }
    if (step !== '2') {
      img.setAttribute('data-err-step', '2');
      img.onerror = null;
      img.src = SVG_FALLBACK;
    }
  };

  function getRouteFromHash() {
    var h = (window.location.hash || '#home').replace(/^#/, '').toLowerCase();
    return ROUTES.indexOf(h) !== -1 ? h : 'home';
  }

  function showToast(msg) {
    var toast = document.getElementById('toast');
    if (!toast) return;
    toast.textContent = msg;
    toast.hidden = false;
    clearTimeout(toast._timer);
    toast._timer = setTimeout(function () {
      toast.hidden = true;
    }, 3200);
  }

  function updateNavIndicator(immediate) {
    var nav = document.querySelector('.main-nav');
    var ind = document.getElementById('nav-indicator');
    if (!nav || !ind) return;
    var activeTab = nav.querySelector('.nav-tab.is-active');
    if (!activeTab || nav.offsetParent === null) {
      ind.style.opacity = '0';
      nav.classList.remove('has-indicator');
      return;
    }
    if (immediate) {
      ind.style.transition = 'none';
    }
    ind.style.width = activeTab.offsetWidth + 'px';
    ind.style.transform = 'translateX(' + activeTab.offsetLeft + 'px)';
    ind.style.opacity = '1';
    nav.classList.add('has-indicator');
    if (immediate) {
      void ind.offsetWidth;
      ind.style.transition = '';
    }
  }

  function updateNavHighlight(immediate) {
    var links = document.querySelectorAll('[data-route]');
    links.forEach(function (el) {
      var isMatch = el.getAttribute('data-route') === state.route;
      el.classList.toggle('is-active', isMatch);
      if (isMatch) {
        el.setAttribute('aria-current', 'page');
      } else {
        el.removeAttribute('aria-current');
      }
    });
    updateNavIndicator(immediate);
  }

  function closeMobileDrawer() {
    var drawer = document.getElementById('mobile-drawer');
    var toggle = document.getElementById('btn-mobile-menu');
    if (drawer && !drawer.hidden) {
      drawer.hidden = true;
    }
    if (toggle) {
      toggle.setAttribute('aria-expanded', 'false');
    }
  }

  var lastRenderedRoute = null;
  var revealObserver = null;

  function prefersReducedMotion() {
    return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function animateStatCounters(selector) {
    if (prefersReducedMotion()) return;
    var root = document.getElementById('app-root');
    if (!root) return;
    var statEls = root.querySelectorAll(selector);
    statEls.forEach(function (el) {
      var finalText = el.textContent;
      if (/\dD/i.test(finalText)) return;
      var match = finalText.match(/^([^\d]*)(\d+)(.*)$/);
      if (!match) return;
      var prefix = match[1];
      var target = parseInt(match[2], 10);
      var suffix = match[3];
      var startVal = target >= 1900 ? Math.max(1870, target - 45) : 0;
      if (target <= startVal) return;

      var duration = 600;
      var startTime = null;
      var done = false;
      el.textContent = prefix + startVal + suffix;

      function tick(ts) {
        if (done) return;
        if (startTime === null) startTime = ts;
        var elapsed = ts - startTime;
        var t = Math.min(1, elapsed / duration);
        var eased = 1 - Math.pow(1 - t, 3);
        var current = Math.round(startVal + (target - startVal) * eased);
        if (t >= 1) {
          done = true;
          el.textContent = finalText;
        } else {
          el.textContent = prefix + current + suffix;
          requestAnimationFrame(tick);
        }
      }

      requestAnimationFrame(tick);
      setTimeout(function () {
        done = true;
        el.textContent = finalText;
      }, duration + 80);
    });
  }

  function initScrollReveals(isNewRoute) {
    if (revealObserver) {
      revealObserver.disconnect();
      revealObserver = null;
    }
    if (prefersReducedMotion()) return;
    var root = document.getElementById('app-root');
    if (!root) return;

    if (!isNewRoute) {
      var popTargets = root.querySelectorAll('.news-card, .program-card, .prog-card-v2, .gallery-item, .direction-stage, .sl-dir-stage, .sl-hub-body');
      popTargets.forEach(function (el, idx) {
        el.style.setProperty('--reveal-delay', (Math.min(idx, 6) * 40) + 'ms');
        el.classList.add('ga-filter-pop');
        var cleaned = false;
        function cleanupPop() {
          if (cleaned) return;
          cleaned = true;
          el.classList.remove('ga-filter-pop');
          el.style.removeProperty('--reveal-delay');
        }
        el.addEventListener('animationend', cleanupPop, { once: true });
        setTimeout(cleanupPop, 700);
      });
      return;
    }

    if (!('IntersectionObserver' in window)) return;

    var selector = [
      '.page-banner .container > *',
      '.mosg-hero-grid > *',
      '.sl-hero-grid > *',
      '.section-head',
      '.news-card',
      '.partner-tile',
      '.social-strip',
      '.collapsible-bar',
      '.campus-card',
      '.campus-tour-grid',
      '.chart-card',
      '.analytics-impact-bar',
      '.timeline-rail',
      '.lab-card',
      '.leader-card',
      '.dept-card',
      '.timeline-item',
      '.charter-card',
      '.about-facts-card',
      '.about-pillar-card',
      '.track-chip',
      '.mining-seats-card',
      '.program-card',
      '.prog-card-v2',
      '.prog-step-mini',
      '.prog-hub-card',
      '.prog-cta-strip',
      '.career-step',
      '.team-card',
      '.sl-leader-card',
      '.sl-minister-card',
      '.sl-dir-stage',
      '.sl-hub-card',
      '.sl-join-strip',
      '.ct-card',
      '.ct-hub-card',
      '.gallery-item',
      '.contact-card',
      '.inquiry-box',
      '.club-chip-row',
      '.faq-list'
    ].join(', ');

    var targets = root.querySelectorAll(selector);
    if (!targets.length) return;

    var targetSet = new Set(targets);

    function revealEl(el) {
      if (!el || el.classList.contains('is-visible')) return;
      el.classList.add('is-visible');
      var cleaned = false;
      function cleanupReveal() {
        if (cleaned) return;
        cleaned = true;
        el.classList.remove('ga-reveal', 'is-visible');
        el.style.removeProperty('--reveal-delay');
      }
      el.addEventListener('animationend', cleanupReveal, { once: true });
      setTimeout(cleanupReveal, 1200);
    }

    revealObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          revealEl(entry.target);
          if (revealObserver) revealObserver.unobserve(entry.target);
        }
      });
    }, { threshold: 0.01, rootMargin: '180px 0px 100px 0px' });

    var immediateEls = [];
    var vh = window.innerHeight || document.documentElement.clientHeight || 900;

    targets.forEach(function (el) {
      var sibIdx = 0;
      if (el.parentElement) {
        var children = el.parentElement.children;
        for (var i = 0; i < children.length; i++) {
          if (children[i] === el) break;
          if (targetSet.has(children[i])) sibIdx++;
        }
      }
      el.style.setProperty('--reveal-delay', (Math.min(sibIdx, 7) * 55) + 'ms');
      el.classList.add('ga-reveal');

      var rect = el.getBoundingClientRect();
      if (rect.top <= vh + 120) {
        immediateEls.push(el);
      } else {
        revealObserver.observe(el);
      }
    });

    if (immediateEls.length) {
      requestAnimationFrame(function () {
        immediateEls.forEach(function (el) {
          revealEl(el);
        });
      });
    }
  }

  function updateScrollChrome() {
    var scrollTop = window.scrollY || window.pageYOffset || 0;
    var doc = document.documentElement;
    var maxScroll = Math.max(1, doc.scrollHeight - (window.innerHeight || doc.clientHeight || 0));
    var progress = Math.min(1, Math.max(0, scrollTop / maxScroll));
    var bar = document.getElementById('scroll-progress');
    if (bar) {
      bar.style.transform = 'scaleX(' + progress.toFixed(4) + ')';
    }
    var header = document.querySelector('.site-header');
    if (header) {
      header.classList.toggle('is-scrolled', scrollTop > 12);
    }
  }

  var routeTransitionToken = 0;
  var routeTransitionTimer = null;
  var routeEnterTimer = null;

  function activeCabinetUi() {
    return window.GA_SERVER_MODE ? window.GA_CABINET_SERVER_UI : window.GA_CABINET_UI;
  }

  function cabinetApi() {
    return {
      render: function () { renderCurrentRoute(); },
      toast: showToast,
      openProgram: openProgramModal,
      goto: navigateTo
    };
  }

  function renderCabinetMaintenance() {
    return (
      '<section class="cab-auth-hero">' +
        '<div class="banner-spotlight" aria-hidden="true"></div>' +
        '<div class="container">' +
          '<div class="breadcrumb"><a href="#home" data-route-link="home">Главная</a> <span>/</span> <span>Личный кабинет</span></div>' +
          '<span class="eyebrow eyebrow--dark" style="margin-bottom:14px;">В разработке</span>' +
          '<h1 class="cab-hero-title">Личный кабинет <span class="slogan-line">на доработке</span></h1>' +
          '<p class="cab-hero-lead">Сервис для студентов, абитуриентов, преподавателей и актива МОСГ временно закрыт на доработку. Все остальные разделы портала работают в обычном режиме.</p>' +
          '<div style="margin-top:24px;">' +
            '<a href="#home" class="btn btn--primary" data-route-link="home">Вернуться на главную <span class="btn-arrow" aria-hidden="true">→</span></a>' +
          '</div>' +
        '</div>' +
      '</section>' +
      '<section class="section">' +
        '<div class="container">' +
          '<div class="card" style="max-width:720px;padding:28px;border-top:3px solid var(--brand);">' +
            '<span class="eyebrow">Горная академия ЗабГУ</span>' +
            '<h2 style="margin-top:10px;font-size:1.3rem;">Раздел готовится к запуску</h2>' +
            '<p style="margin-top:8px;color:var(--ink-secondary);line-height:1.58;">Сейчас команда дорабатывает функционал личного кабинета и интеграцию с сервисами Горной академии. Пока вы можете изучить программы подготовки, калькулятор и контакты кафедр на основном портале.</p>' +
            '<div style="margin-top:18px;display:flex;flex-wrap:wrap;gap:10px;">' +
              '<a href="#programs" class="btn btn--primary btn--sm" data-route-link="programs">Программы и приём 2026</a>' +
              '<a href="#contacts" class="btn btn--secondary btn--sm" data-route-link="contacts">Контакты деканата (каб. 09-413)</a>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</section>'
    );
  }

  function renderCurrentRoute(preserveFocusId) {
    var root = document.getElementById('app-root');
    if (!root || !window.GA_RENDER) return;

    var isInitialRender = lastRenderedRoute === null;
    var isNewRoute = lastRenderedRoute !== state.route;

    var R = window.GA_RENDER;
    if (state.route === 'home') root.innerHTML = R.home(state);
    else if (state.route === 'about') root.innerHTML = R.about(state);
    else if (state.route === 'programs') root.innerHTML = R.programs(state);
    else if (state.route === 'student-life') root.innerHTML = R.studentLife(state);
    else if (state.route === 'contacts') root.innerHTML = R.contacts(state);
    else if (state.route === 'cabinet') {
      var cabUi = activeCabinetUi();
      root.innerHTML = (CABINET_ENABLED && cabUi) ? cabUi.render(state) : renderCabinetMaintenance();
    }

    lastRenderedRoute = state.route;
    root.classList.toggle('ga-no-hero-replay', !isNewRoute);

    document.title = TITLES[state.route] || TITLES.home;
    updateNavHighlight(isInitialRender);
    var cabUiSync = activeCabinetUi();
    if (CABINET_ENABLED && cabUiSync && cabUiSync.syncHeaderBtn) {
      cabUiSync.syncHeaderBtn(state.route);
    }

    if (!preserveFocusId) {
      initScrollReveals(isNewRoute);
      if (isNewRoute && state.route === 'home') {
        animateStatCounters('.hero-stat-val');
      } else if (isNewRoute && state.route === 'about') {
        animateStatCounters('.about-fact-val');
      } else if (isNewRoute && state.route === 'student-life') {
        animateStatCounters('.sl-stat-val');
      }
    }

    updateScrollChrome();

    if (preserveFocusId) {
      var el = document.getElementById(preserveFocusId);
      if (el) {
        el.focus();
        if (typeof el.selectionStart === 'number' && el.value) {
          var len = el.value.length;
          el.setSelectionRange(len, len);
        }
      }
    }
  }

  function scrollPageToTop() {
    var docEl = document.documentElement;
    var prevBehavior = docEl ? docEl.style.scrollBehavior : '';
    if (docEl) docEl.style.scrollBehavior = 'auto';
    try {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    } catch (_e) {
      window.scrollTo(0, 0);
    }
    if (docEl) docEl.scrollTop = 0;
    if (document.body) document.body.scrollTop = 0;
    if (docEl) docEl.style.scrollBehavior = prevBehavior;
  }

  function transitionToRoute(route, opts) {
    opts = opts || {};
    state.route = route;
    closeMobileDrawer();
    updateNavHighlight(false);

    if (opts.updateHash !== false && window.location.hash !== '#' + route) {
      window.location.hash = '#' + route;
    }

    var token = ++routeTransitionToken;
    clearTimeout(routeTransitionTimer);
    clearTimeout(routeEnterTimer);

    var root = document.getElementById('app-root');
    if (!root || lastRenderedRoute === null || prefersReducedMotion()) {
      if (root) {
        root.classList.remove('is-route-leaving', 'is-route-entering');
      }
      if (opts.scrollTop !== false) {
        scrollPageToTop();
      }
      renderCurrentRoute();
      if (opts.scrollTop !== false) {
        scrollPageToTop();
        if (window.requestAnimationFrame) {
          window.requestAnimationFrame(scrollPageToTop);
        }
      }
      return;
    }

    root.classList.remove('is-route-entering');
    root.classList.add('is-route-leaving');

    routeTransitionTimer = setTimeout(function () {
      if (token !== routeTransitionToken) return;
      if (opts.scrollTop !== false) {
        scrollPageToTop();
      }
      renderCurrentRoute();
      if (opts.scrollTop !== false) {
        scrollPageToTop();
        if (window.requestAnimationFrame) {
          window.requestAnimationFrame(scrollPageToTop);
        }
      }
      root.classList.remove('is-route-leaving');
      void root.offsetWidth;
      root.classList.add('is-route-entering');

      var cleaned = false;
      function cleanupEnter() {
        if (cleaned) return;
        cleaned = true;
        root.classList.remove('is-route-entering');
      }
      root.addEventListener('animationend', cleanupEnter, { once: true });
      routeEnterTimer = setTimeout(cleanupEnter, 420);
    }, 135);
  }

  function navigateTo(route, scrollTop) {
    if (ROUTES.indexOf(route) === -1) route = 'home';
    if (route === state.route && lastRenderedRoute === route) {
      closeMobileDrawer();
      if (scrollTop !== false) {
        window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
      }
      return;
    }
    transitionToRoute(route, { updateHash: true, scrollTop: scrollTop !== false });
  }

  /* Lightbox helpers */
  function openLightbox(items, index) {
    var modal = document.getElementById('lightbox-modal');
    if (!modal || !items || !items.length) return;
    state.lightboxItems = items;
    state.lightboxIndex = (index + items.length) % items.length;
    updateLightboxView();
    modal.hidden = false;
    document.getElementById('lightbox-close').focus();
  }

  function updateLightboxView() {
    var item = state.lightboxItems[state.lightboxIndex];
    if (!item) return;
    var multi = state.lightboxItems.length > 1;
    var prevBtn = document.getElementById('lightbox-prev');
    var nextBtn = document.getElementById('lightbox-next');
    if (prevBtn) prevBtn.hidden = !multi;
    if (nextBtn) nextBtn.hidden = !multi;

    var img = document.getElementById('lightbox-img');
    img.removeAttribute('data-err-step');
    img.setAttribute('data-fallback', item.fallbackSrc || '');
    img.onerror = function () { window.GA_IMG_ERR(img); };
    img.src = item.src;
    img.alt = item.alt || item.title || '';

    document.getElementById('lightbox-title').textContent = item.title || '';
    document.getElementById('lightbox-sub').textContent = item.meta || item.date || '';
    var srcLink = document.getElementById('lightbox-source-link');
    srcLink.href = item.sourceUrl || '#';
    srcLink.style.display = item.sourceUrl ? 'inline-flex' : 'none';
  }

  function closeLightbox() {
    var modal = document.getElementById('lightbox-modal');
    if (modal) modal.hidden = true;
  }

  /* News Modal */
  function syncArticleMediaFormat(mediaWrap) {
    if (!mediaWrap) return;
    var img = mediaWrap.querySelector('.article-modal-media-img');
    var bg = mediaWrap.querySelector('.article-modal-media-bg');
    if (!img) return;

    function applyFormat() {
      if (!img.naturalWidth || !img.naturalHeight) return;
      if (bg) {
        var resolvedSrc = img.currentSrc || img.src;
        if (resolvedSrc && bg.src !== resolvedSrc) {
          bg.src = resolvedSrc;
        }
      }
      var ratio = img.naturalWidth / img.naturalHeight;
      mediaWrap.classList.toggle('is-tall', ratio < 1.25);
    }

    img.addEventListener('load', applyFormat);
    if (img.complete && img.naturalWidth > 0) {
      applyFormat();
    }
  }

  function openArticleModal(newsId) {
    var list = window.GA_RENDER && window.GA_RENDER.getNews ? window.GA_RENDER.getNews() : (window.GA_DATA.news || []);
    var n = list.find(function (item) { return item.id === newsId; });
    if (!n) return;
    var body = document.getElementById('article-modal-body');
    var esc = window.GA_RENDER.esc;
    body.innerHTML =
      '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:12px;padding-right:44px;">' +
        '<span class="tag tag--brand">' + esc(n.category) + '</span>' +
        '<span class="mono" style="font-size:0.82rem;color:var(--ink-muted);">' + esc(n.date) + '</span>' +
      '</div>' +
      '<h2 id="article-modal-title" style="font-size:1.45rem;">' + esc(n.title) + '</h2>' +
      (n.image && n.image.src
        ? '<div class="article-modal-media" id="article-modal-media">' +
            '<img class="article-modal-media-bg" src="' + esc(n.image.src) + '" alt="" aria-hidden="true">' +
            window.GA_RENDER.renderImg(n.image, 'article-modal-media-img', true) +
          '</div>'
        : '') +
      '<p style="margin-top:16px;font-weight:600;color:var(--ink);">' + esc(n.summary) + '</p>' +
      '<p style="margin-top:10px;color:var(--ink-secondary);">' + esc(n.details) + '</p>' +
      '<div style="margin-top:20px;padding-top:14px;border-top:1px solid var(--border);display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;">' +
        '<span style="font-size:0.84rem;color:var(--ink-muted);">Источник: ' + esc(n.sourceLabel) + '</span>' +
        '<a href="' + esc(n.sourceUrl) + '" target="_blank" rel="noopener noreferrer" class="btn btn--primary btn--sm">Перейти к оригиналу ↗</a>' +
      '</div>';

    syncArticleMediaFormat(document.getElementById('article-modal-media'));

    var modal = document.getElementById('article-modal');
    modal.hidden = false;
    document.getElementById('article-modal-close').focus();
  }

  /* Partner Modal */
  function openPartnerModal(partnerId) {
    var p = window.GA_DATA.partners.find(function (item) { return item.id === partnerId; });
    if (!p) return;
    var body = document.getElementById('article-modal-body');
    var esc = window.GA_RENDER.esc;
    body.innerHTML =
      '<div class="modal-partner-head">' +
        window.GA_RENDER.renderPartnerLogo(p) +
        '<div>' +
          '<span class="tag tag--copper">' + esc(p.role) + '</span>' +
          '<h2 id="article-modal-title" style="font-size:1.35rem;margin-top:8px;">' + esc(p.name) + '</h2>' +
        '</div>' +
      '</div>' +
      '<p style="margin-top:16px;color:var(--ink-secondary);line-height:1.6;">' + esc(p.description) + '</p>' +
      (p.fact
        ? '<div class="partner-modal-fact">' + esc(p.fact) + '</div>'
        : '') +
      '<div style="margin-top:20px;padding-top:14px;border-top:1px solid var(--border);display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;">' +
        '<span style="font-size:0.84rem;color:var(--ink-muted);">Партнёр Горной академии ЗабГУ</span>' +
        '<a href="' + esc(p.url) + '" target="_blank" rel="noopener noreferrer" class="btn btn--primary btn--sm">Официальный сайт компании ↗</a>' +
      '</div>';

    var modal = document.getElementById('article-modal');
    modal.hidden = false;
    document.getElementById('article-modal-close').focus();
  }

  /* Specialty Dossier Modal (TPU-inspired header + official specone data) */
  function openProgramModal(programId) {
    var p = window.GA_DATA.programs.find(function (item) { return item.id === programId; });
    if (!p) return;
    var body = document.getElementById('article-modal-body');
    var esc = window.GA_RENDER.esc;
    var R = window.GA_RENDER;

    var score2026 = R.extractPassingScore2026 ? R.extractPassingScore2026(p) : null;
    var examPillsHtml = R.renderProgramExamPills ? R.renderProgramExamPills(p, state.progSubjects, true) : '';

    var careersHtml = (p.careers || []).map(function (c) {
      return '<span class="tag tag--brand">' + esc(c) + '</span>';
    }).join('');

    body.innerHTML =
      '<div class="prog-modal-hero">' +
        '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px;">' +
          '<span class="program-code">' + esc(p.code) + '</span>' +
          '<span class="tag tag--brand">' + esc(p.level) + '</span>' +
          '<span class="tag">' + esc(p.mode) + '</span>' +
          (p.duration ? '<span class="tag">' + esc(p.duration) + '</span>' : '') +
          (p.extraQualification ? '<span class="tag tag--copper">+ ' + esc(p.extraQualification) + '</span>' : '') +
        '</div>' +
        '<h2 id="article-modal-title" style="font-size:1.38rem;color:#ffffff;line-height:1.22;">' + esc(p.name) + '</h2>' +
        '<p style="margin-top:6px;font-size:0.88rem;color:#b8d4c7;">' + esc(p.profiles) + '</p>' +
      '</div>' +
      (examPillsHtml ? '<div style="margin-bottom:14px;"><strong style="display:block;font-size:0.86rem;margin-bottom:8px;">Вступительные испытания:</strong>' + examPillsHtml + '</div>' : '') +
      '<div class="prog-modal-metrics">' +
        '<div class="prog-modal-metric"><span>Бюджет (2026)</span><strong class="mono">' + esc(formatSeatsRuApp(p.budgetSeats)) + '</strong></div>' +
        '<div class="prog-modal-metric"><span>Договор (2026)</span><strong class="mono">' + esc(formatSeatsRuApp(p.paidSeats)) + '</strong></div>' +
        '<div class="prog-modal-metric"><span>Проходной 2026</span><strong class="mono">' + (score2026 !== null ? esc(score2026) + ' б.' : 'по ВИ') + '</strong></div>' +
        '<div class="prog-modal-metric"><span>Стоимость</span><strong>' + esc(p.tuition || 'По КЦП / приказу') + '</strong></div>' +
      '</div>' +
      (p.quotaBreakdown ? '<p style="margin-top:10px;font-size:0.84rem;color:var(--ink-secondary);"><strong>Квоты (КЦП 2026):</strong> ' + esc(p.quotaBreakdown) + '</p>' : '') +
      (p.about ? '<p style="margin-top:14px;color:var(--ink-secondary);"><strong>О программе:</strong> ' + esc(p.about) + '</p>' : '') +
      (p.spoExams ? '<p style="margin-top:10px;font-size:0.84rem;color:var(--ink-secondary);">' + esc(p.spoExams) + '</p>' : '') +
      '<p style="margin-top:6px;font-size:0.84rem;color:var(--ink-muted);">' + esc(p.passingScores) + '</p>' +
      (careersHtml
        ? '<div style="margin-top:14px;"><strong>Кем можно работать:</strong><div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;">' + careersHtml + '</div></div>'
        : '') +
      (p.curator
        ? '<p style="margin-top:14px;font-size:0.88rem;color:var(--ink-secondary);"><strong>Ответственный за направление:</strong> ' + esc(p.curator) + '</p>'
        : '') +
      '<div style="margin-top:20px;padding-top:14px;border-top:1px solid var(--border);display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;">' +
        '<span style="font-size:0.84rem;color:var(--ink-muted);">Источник: приёмная комиссия ЗабГУ</span>' +
        '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">' +
          (CABINET_ENABLED && window.GA_CABINET_STORE
            ? (function () {
                var fav = window.GA_CABINET_STORE.isFavoriteProgram(p.id);
                return '<button type="button" class="btn btn--secondary btn--sm cab-modal-fav-btn' + (fav ? ' is-fav' : '') + '" data-cab-fav-prog="' + esc(p.id) + '">' + (fav ? '★ В избранном' : '☆ В избранное') + '</button>';
              })()
            : '') +
          '<a href="' + esc(p.url) + '" target="_blank" rel="noopener noreferrer" class="btn btn--primary btn--sm">Открыть карточку на priem.zabgu.ru ↗</a>' +
        '</div>' +
      '</div>';

    var modal = document.getElementById('article-modal');
    modal.hidden = false;
    document.getElementById('article-modal-close').focus();
  }

  function closeArticleModal() {
    var modal = document.getElementById('article-modal');
    if (modal) modal.hidden = true;
  }

  function openSourcesModal() {
    var list = document.getElementById('sources-modal-list');
    var esc = window.GA_RENDER.esc;
    list.innerHTML = window.GA_DATA.sources.map(function (s, idx) {
      return (
        '<a href="' + esc(s.url) + '" target="_blank" rel="noopener noreferrer" class="card card--interactive" style="padding:12px 16px;display:flex;justify-content:space-between;align-items:center;gap:12px;">' +
          '<span style="font-size:0.92rem;font-weight:600;">' + (idx + 1) + '. ' + esc(s.name) + '</span>' +
          '<span style="color:var(--brand);font-weight:700;font-size:0.84rem;">Открыть ↗</span>' +
        '</a>'
      );
    }).join('');
    document.getElementById('sources-modal').hidden = false;
    document.getElementById('sources-modal-close').focus();
  }

  function closeSourcesModal() {
    document.getElementById('sources-modal').hidden = true;
  }

  var heroSwitchTimer = null;
  var heroAutoPaused = false;

  function updateHeroSlide(newIndex) {
    var photos = window.GA_DATA.heroPhotos || [];
    if (!photos.length) return;
    var idx = ((newIndex % photos.length) + photos.length) % photos.length;
    state.heroPhotoIndex = idx;

    var img = document.getElementById('hero-main-img');
    var titleEl = document.getElementById('hero-caption-title');
    var subEl = document.getElementById('hero-caption-sub');
    if (!img) return;

    var photo = photos[idx];
    clearTimeout(heroSwitchTimer);
    img.classList.add('is-switching');

    heroSwitchTimer = setTimeout(function () {
      img.removeAttribute('data-err-step');
      img.setAttribute('data-fallback', photo.fallbackSrc || '');
      img.style.objectPosition = photo.objectPosition || '';
      img.setAttribute('data-lightbox-index', String(idx));
      img.alt = photo.alt || photo.title || '';
      img.src = photo.src;
      if (titleEl) titleEl.textContent = photo.title || '';
      if (subEl) subEl.textContent = photo.meta || '';
      document.querySelectorAll('[data-hero-dot]').forEach(function (dot) {
        var dotIdx = parseInt(dot.getAttribute('data-hero-dot'), 10);
        dot.classList.toggle('is-active', dotIdx === idx);
      });
      img.classList.remove('is-switching');
    }, 150);
  }

  var campusSwitchTimer = null;

  function updateCampusTour(newIndex) {
    var spaces = window.GA_DATA.campusSpaces || [];
    if (!spaces.length) return;
    var idx = ((newIndex % spaces.length) + spaces.length) % spaces.length;
    state.campusTourIndex = idx;

    var stage = document.getElementById('campus-stage');
    var img = document.getElementById('campus-stage-img');
    var bg = document.getElementById('campus-stage-bg');
    var counter = document.getElementById('campus-stage-counter');
    var titleEl = document.getElementById('campus-stage-title');
    var metaEl = document.getElementById('campus-stage-meta');
    var zoomBtn = document.getElementById('campus-zoom-btn');
    if (!stage || !img) return;

    var sp = spaces[idx];
    document.querySelectorAll('[data-campus-step]').forEach(function (btn) {
      var bIdx = parseInt(btn.getAttribute('data-campus-step'), 10);
      btn.classList.toggle('is-active', bIdx === idx);
    });
    clearTimeout(campusSwitchTimer);
    img.classList.add('is-switching');

    campusSwitchTimer = setTimeout(function () {
      stage.classList.toggle('is-portrait', sp.orientation === 'portrait');
      img.removeAttribute('data-err-step');
      img.setAttribute('data-fallback', sp.fallbackSrc || '');
      img.setAttribute('data-lightbox-id', sp.id);
      img.alt = sp.alt || sp.title || '';
      img.src = sp.src;
      if (bg) bg.src = sp.src;
      if (zoomBtn) zoomBtn.setAttribute('data-lightbox-id', sp.id);
      if (counter) {
        counter.textContent = ((idx + 1) < 10 ? '0' : '') + (idx + 1) + ' / ' + (spaces.length < 10 ? '0' : '') + spaces.length;
      }
      if (titleEl) titleEl.textContent = sp.title || '';
      if (metaEl) metaEl.textContent = sp.meta || '';
      img.classList.remove('is-switching');
    }, 80);
  }

  function formatSeatsRuApp(num) {
    var n = Math.abs(num) % 100;
    var n1 = n % 10;
    if (n > 10 && n < 20) return num + ' мест';
    if (n1 > 1 && n1 < 5) return num + ' места';
    if (n1 === 1) return num + ' место';
    return num + ' мест';
  }

  function updateAboutChart(mode) {
    var breakdown = window.GA_DATA.miningProfilesBreakdown || [];
    if (!breakdown.length) return;
    state.aboutChartMode = mode;

    var totalBudget = 0;
    var totalZaoch = 0;
    breakdown.forEach(function (row) {
      totalBudget += row.fullBudget || 0;
      totalZaoch += row.zaochPaid || 0;
    });

    var subEl = document.getElementById('about-chart-sub');
    if (subEl) {
      subEl.textContent = mode === 'scores'
        ? 'Проходные баллы ЕГЭ 2026 по результатам приёмной кампании (сумма 3 предметов)'
        : (mode === 'zaoch'
          ? 'Места заочного обучения по договорам в 2026/2027 уч. году (всего ' + totalZaoch + ')'
          : 'Бюджетные места очной формы обучения на 2026 год (всего ' + totalBudget + ' места)');
    }

    document.querySelectorAll('[data-chart-mode]').forEach(function (btn) {
      btn.classList.toggle('is-active', btn.getAttribute('data-chart-mode') === mode);
    });

    breakdown.forEach(function (row, idx) {
      var barRow = document.querySelector('[data-bar-idx="' + idx + '"]');
      if (!barRow) return;
      var valEl = barRow.querySelector('.bar-chart-val');
      var fillEl = barRow.querySelector('.bar-chart-fill');
      var pct = 0;
      var label = '';
      if (mode === 'scores') {
        var scoreNum = parseInt(row.score2026, 10) || 0;
        var isPaidScore = String(row.score2026).indexOf('платно') !== -1;
        pct = Math.round((scoreNum / 200) * 100);
        label = scoreNum + ' б.' + (isPaidScore ? ' (пл.)' : '');
      } else if (mode === 'zaoch') {
        var z = row.zaochPaid || 0;
        pct = Math.round((z / 125) * 100);
        label = formatSeatsRuApp(z);
      } else {
        var b = row.fullBudget || 0;
        pct = b > 0 ? Math.round((b / 22) * 100) : 0;
        label = b > 0 ? formatSeatsRuApp(b) : 'заочно';
      }
      if (valEl) valEl.textContent = label;
      if (fillEl) {
        fillEl.classList.toggle('is-zero', pct === 0);
        fillEl.style.width = pct + '%';
      }
    });
  }

  function highlightDonutSector(idx) {
    var box = document.getElementById('partner-donut-box');
    var valEl = document.getElementById('donut-center-val');
    var lblEl = document.getElementById('donut-center-lbl');
    if (!box || !valEl || !lblEl) return;

    var hasTarget = idx !== null && idx !== undefined;
    box.classList.toggle('has-focus', hasTarget);
    box.querySelectorAll('[data-donut-idx]').forEach(function (el) {
      el.classList.toggle('is-active', hasTarget && parseInt(el.getAttribute('data-donut-idx'), 10) === idx);
    });

    if (!hasTarget) {
      var total = 0;
      (window.GA_DATA.partnerDirectory || []).forEach(function (g) { total += (g.companies || []).length; });
      valEl.textContent = String(total);
      lblEl.textContent = 'компаний и баз';
      return;
    }

    var group = (window.GA_DATA.partnerDirectory || [])[idx];
    if (group) {
      valEl.textContent = String((group.companies || []).length);
      lblEl.textContent = group.category;
    }
  }

  /* Global Delegated Event Listeners */
  document.addEventListener('click', function (e) {
    var routeEl = e.target.closest('[data-route], [data-route-link]');
    if (routeEl) {
      e.preventDefault();
      var targetRoute = routeEl.getAttribute('data-route') || routeEl.getAttribute('data-route-link');
      navigateTo(targetRoute);
      return;
    }

    var cabUiClick = activeCabinetUi();
    if (CABINET_ENABLED && cabUiClick && cabUiClick.handleClick(e, cabinetApi())) {
      return;
    }

    var scrollBtn = e.target.closest('[data-scroll-to]');
    if (scrollBtn) {
      var targetEl = document.getElementById(scrollBtn.getAttribute('data-scroll-to'));
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
      }
      return;
    }

    var campusStepBtn = e.target.closest('[data-campus-step]');
    if (campusStepBtn) {
      updateCampusTour(parseInt(campusStepBtn.getAttribute('data-campus-step'), 10) || 0);
      return;
    }

    if (e.target.closest('#campus-prev-btn')) {
      updateCampusTour(state.campusTourIndex - 1);
      return;
    }

    if (e.target.closest('#campus-next-btn')) {
      updateCampusTour(state.campusTourIndex + 1);
      return;
    }

    var chartModeBtn = e.target.closest('[data-chart-mode]');
    if (chartModeBtn) {
      updateAboutChart(chartModeBtn.getAttribute('data-chart-mode'));
      return;
    }

    var donutItem = e.target.closest('[data-donut-idx]');
    if (donutItem) {
      var dIdx = parseInt(donutItem.getAttribute('data-donut-idx'), 10);
      var alreadyActive = donutItem.classList.contains('is-active');
      highlightDonutSector(alreadyActive ? null : dIdx);
      return;
    }

    var tlJump = e.target.closest('[data-timeline-jump]');
    if (tlJump) {
      var tIdx = parseInt(tlJump.getAttribute('data-timeline-jump'), 10);
      document.querySelectorAll('[data-timeline-jump]').forEach(function (n) {
        n.classList.toggle('is-active', parseInt(n.getAttribute('data-timeline-jump'), 10) === tIdx);
      });
      document.querySelectorAll('[data-timeline-card]').forEach(function (card) {
        var match = parseInt(card.getAttribute('data-timeline-card'), 10) === tIdx;
        card.classList.toggle('is-selected', match);
        if (match) {
          card.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'nearest' });
        }
      });
      return;
    }

    var heroDot = e.target.closest('[data-hero-dot]');
    if (heroDot) {
      updateHeroSlide(parseInt(heroDot.getAttribute('data-hero-dot'), 10) || 0);
      return;
    }

    if (e.target.closest('#hero-prev-btn')) {
      updateHeroSlide(state.heroPhotoIndex - 1);
      return;
    }

    if (e.target.closest('#hero-next-btn')) {
      updateHeroSlide(state.heroPhotoIndex + 1);
      return;
    }

    if (e.target.closest('#hero-zoom-btn') || e.target.closest('#hero-main-img')) {
      openLightbox(window.GA_DATA.heroPhotos, state.heroPhotoIndex);
      return;
    }

    var campusBtn = e.target.closest('[data-open-lightbox="campus"]');
    if (campusBtn) {
      var cid = campusBtn.getAttribute('data-lightbox-id');
      var spaces = window.GA_DATA.campusSpaces;
      var cIdx = spaces.findIndex(function (s) { return s.id === cid; });
      openLightbox(spaces, Math.max(0, cIdx));
      return;
    }

    if (e.target.closest('[data-open-lightbox="mosg-hero"]')) {
      var hp = window.GA_DATA.mosg.heroPhoto;
      openLightbox([{
        src: hp.src,
        fallbackSrc: hp.fallbackSrc || '',
        alt: hp.alt || '',
        title: hp.title || window.GA_DATA.mosg.fullName,
        meta: hp.meta || 'МОСГ · ВКонтакте',
        sourceUrl: window.GA_DATA.mosg.vkUrl
      }], 0);
      return;
    }

    var dirOpenBtn = e.target.closest('[data-open-lightbox="direction"]');
    if (dirOpenBtn) {
      var did = dirOpenBtn.getAttribute('data-lightbox-id');
      var dItems = (window.GA_DATA.mosg.directions || []).map(function (d) {
        return {
          id: d.id,
          src: d.image.src,
          fallbackSrc: d.image.fallbackSrc || '',
          alt: d.image.alt || d.headline,
          title: d.headline,
          meta: d.badge || d.name,
          sourceUrl: d.sourceUrl || window.GA_DATA.mosg.vkUrl
        };
      });
      var dIdx = dItems.findIndex(function (d) { return d.id === did; });
      openLightbox(dItems, Math.max(0, dIdx));
      return;
    }

    var teamBtn = e.target.closest('[data-open-lightbox="team"]');
    if (teamBtn) {
      var tName = teamBtn.getAttribute('data-lightbox-id');
      var photoItems = window.GA_DATA.mosg.team
        .filter(function (m) { return !!m.photo; })
        .map(function (m) {
          return {
            name: m.name,
            src: m.photo.src,
            fallbackSrc: m.photo.fallbackSrc || '',
            alt: m.photo.alt,
            title: (m.fullName || m.name) + ' — ' + m.role,
            meta: m.group + (m.dept ? ' · ' + m.dept : ''),
            sourceUrl: m.vkUrl || window.GA_DATA.mosg.vkUrl
          };
        });
      var tIdx = photoItems.findIndex(function (p) { return p.name === tName; });
      openLightbox(photoItems, Math.max(0, tIdx));
      return;
    }

    var newsCatBtn = e.target.closest('[data-news-cat]');
    if (newsCatBtn) {
      state.newsCategory = newsCatBtn.getAttribute('data-news-cat');
      renderCurrentRoute();
      return;
    }

    if (e.target.closest('[data-toggle-news]')) {
      state.showAllNews = !state.showAllNews;
      renderCurrentRoute();
      return;
    }

    var partnerCatBtn = e.target.closest('[data-partner-cat]');
    if (partnerCatBtn) {
      state.partnerCategory = partnerCatBtn.getAttribute('data-partner-cat');
      state.partnerOpen = true;
      renderCurrentRoute();
      return;
    }

    if (e.target.closest('[data-toggle-events]')) {
      state.showAllEvents = !state.showAllEvents;
      renderCurrentRoute();
      return;
    }

    if (e.target.closest('[data-toggle-gallery]')) {
      state.showAllGallery = !state.showAllGallery;
      renderCurrentRoute();
      return;
    }

    var openNewsBtn = e.target.closest('[data-open-news]');
    if (openNewsBtn) {
      openArticleModal(openNewsBtn.getAttribute('data-open-news'));
      return;
    }

    var openPartnerBtn = e.target.closest('[data-open-partner]');
    if (openPartnerBtn) {
      openPartnerModal(openPartnerBtn.getAttribute('data-open-partner'));
      return;
    }

    if (e.target.closest('[data-toggle-programs]')) {
      state.showAllPrograms = !state.showAllPrograms;
      renderCurrentRoute();
      return;
    }

    var progLevelBtn = e.target.closest('[data-prog-level]');
    if (progLevelBtn) {
      state.progLevel = progLevelBtn.getAttribute('data-prog-level') || 'Все';
      state.progPage = 1;
      if (state.progLevel === 'Магистратура' || state.progLevel === 'Аспирантура') {
        state.progSubjects = [];
      }
      renderCurrentRoute();
      return;
    }

    var progModeBtn = e.target.closest('[data-prog-mode-tab]');
    if (progModeBtn) {
      state.progMode = progModeBtn.getAttribute('data-prog-mode-tab') || 'Все';
      state.progPage = 1;
      renderCurrentRoute();
      return;
    }

    if (e.target.closest('[data-prog-budget-toggle]')) {
      state.progBudgetOnly = !state.progBudgetOnly;
      state.progPage = 1;
      renderCurrentRoute();
      return;
    }

    var egeChipBtn = e.target.closest('[data-prog-ege-chip]');
    if (egeChipBtn) {
      var sk = egeChipBtn.getAttribute('data-prog-ege-chip') || '';
      var hasSk = state.progSubjects.indexOf(sk) !== -1;
      state.progSubjects = setArrayFilter(state.progSubjects, sk, !hasSk);
      state.progPage = 1;
      renderCurrentRoute();
      return;
    }

    var infoTabBtn = e.target.closest('[data-prog-info-tab]');
    if (infoTabBtn) {
      state.progInfoTab = infoTabBtn.getAttribute('data-prog-info-tab') || 'seats';
      renderCurrentRoute();
      return;
    }

    var progPageBtn = e.target.closest('[data-prog-page]');
    if (progPageBtn && !progPageBtn.disabled) {
      state.progPage = parseInt(progPageBtn.getAttribute('data-prog-page'), 10) || 1;
      state.showAllPrograms = false;
      renderCurrentRoute();
      var catEl = document.getElementById('programs-catalog');
      if (catEl) {
        catEl.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
      }
      return;
    }

    if (e.target.closest('[data-clear-search]')) {
      state.progSearch = '';
      state.progPage = 1;
      renderCurrentRoute('prog-search');
      return;
    }

    if (e.target.closest('[data-reset-programs]')) {
      state.progSearch = '';
      state.progLevel = 'Все';
      state.progMode = 'Все';
      state.progSubjects = [];
      state.progBudgetOnly = false;
      state.progPage = 1;
      state.showAllPrograms = false;
      renderCurrentRoute();
      return;
    }

    var openProgBtn = e.target.closest('[data-open-program]');
    if (openProgBtn) {
      openProgramModal(openProgBtn.getAttribute('data-open-program'));
      return;
    }

    var mosgDirBtn = e.target.closest('[data-mosg-dir]');
    if (mosgDirBtn) {
      state.mosgDirection = mosgDirBtn.getAttribute('data-mosg-dir');
      renderCurrentRoute();
      return;
    }

    var slJumpBtn = e.target.closest('[data-sl-jump-dir]');
    if (slJumpBtn) {
      state.mosgDirection = slJumpBtn.getAttribute('data-sl-jump-dir') || 'sport';
      renderCurrentRoute();
      var dirTarget = document.getElementById('sl-directions');
      if (dirTarget) {
        dirTarget.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
      }
      return;
    }

    var slHubBtn = e.target.closest('[data-sl-hub-tab]');
    if (slHubBtn) {
      state.slHubTab = slHubBtn.getAttribute('data-sl-hub-tab') === 'chronicle' ? 'chronicle' : 'gallery';
      renderCurrentRoute();
      return;
    }

    var galCatBtn = e.target.closest('[data-gal-cat]');
    if (galCatBtn) {
      state.galleryCategory = galCatBtn.getAttribute('data-gal-cat');
      state.showAllGallery = false;
      renderCurrentRoute();
      return;
    }

    var galOpenBtn = e.target.closest('[data-open-lightbox="gallery"]');
    if (galOpenBtn) {
      var id = galOpenBtn.getAttribute('data-lightbox-id');
      var feedGal = (window.GA_NEWS_FEED && Array.isArray(window.GA_NEWS_FEED.gallery) && window.GA_NEWS_FEED.gallery.length)
        ? window.GA_NEWS_FEED.gallery
        : ((window.GA_DATA && window.GA_DATA.mosg && Array.isArray(window.GA_DATA.mosg.gallery)) ? window.GA_DATA.mosg.gallery : []);
      var list = feedGal.slice().sort(function (a, b) {
        var da = a.isoDate || '';
        var db = b.isoDate || '';
        var cmp = db.localeCompare(da);
        if (cmp !== 0) return cmp;
        return String(b.id || '').localeCompare(String(a.id || ''));
      }).slice(0, 6);
      var foundIdx = list.findIndex(function (g) { return g.id === id; });
      openLightbox(list, Math.max(0, foundIdx));
      return;
    }

    var copyBtn = e.target.closest('[data-copy-text]');
    if (copyBtn) {
      var copyText = copyBtn.getAttribute('data-copy-text') || '';
      var copyLabel = copyBtn.getAttribute('data-copy-label') || 'Значение';
      var lblSpan = copyBtn.querySelector('span');
      var prevLbl = lblSpan ? lblSpan.textContent : '';
      copyTextToClipboard(copyText, function (ok) {
        if (ok) {
          copyBtn.classList.add('is-copied');
          if (lblSpan) lblSpan.textContent = 'Готово';
          clearTimeout(copyBtn._copyTimer);
          copyBtn._copyTimer = setTimeout(function () {
            copyBtn.classList.remove('is-copied');
            if (lblSpan) lblSpan.textContent = prevLbl || 'Копир.';
          }, 1600);
          showToast(copyLabel + ' скопировано');
        } else {
          showToast('Скопируйте вручную: ' + copyText);
        }
      });
      return;
    }
  });

  function copyTextToClipboard(text, onDone) {
    var copiedSync = false;
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-9999px';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      copiedSync = Boolean(document.execCommand && document.execCommand('copy'));
      document.body.removeChild(ta);
    } catch (err) {}
    if (copiedSync) {
      onDone(true);
      return;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      var settled = false;
      var finishOnce = function (ok) {
        if (settled) return;
        settled = true;
        clearTimeout(fallbackTimer);
        onDone(ok);
      };
      var fallbackTimer = setTimeout(function () { finishOnce(false); }, 60);
      try {
        navigator.clipboard.writeText(text).then(
          function () { finishOnce(true); },
          function () { finishOnce(false); }
        );
      } catch (err2) {
        finishOnce(false);
      }
    } else {
      onDone(false);
    }
  }

  function setArrayFilter(list, val, checked) {
    var next = (list || []).filter(function (x) { return x !== val; });
    if (checked) next.push(val);
    return next;
  }

  document.addEventListener('input', function (e) {
    var cabUiInput = activeCabinetUi();
    if (CABINET_ENABLED && cabUiInput && cabUiInput.handleInput(e, cabinetApi())) {
      return;
    }
    var id = e.target.id;
    if (id === 'prog-search') {
      state.progSearch = e.target.value;
      state.progPage = 1;
      renderCurrentRoute('prog-search');
    }
  });

  document.addEventListener('submit', function (e) {
    var cabUiSubmit = activeCabinetUi();
    if (CABINET_ENABLED && cabUiSubmit) {
      cabUiSubmit.handleSubmit(e, cabinetApi());
    }
  });

  document.addEventListener('change', function (e) {
    var cabUiChange = activeCabinetUi();
    if (CABINET_ENABLED && cabUiChange) {
      cabUiChange.handleChange(e, cabinetApi());
    }
  });

  /* Initialization */
  document.addEventListener('DOMContentLoaded', function () {
    if ('scrollRestoration' in history) {
      history.scrollRestoration = 'manual';
    }
    var mobileToggle = document.getElementById('btn-mobile-menu');
    var mobileDrawer = document.getElementById('mobile-drawer');
    mobileToggle.addEventListener('click', function () {
      var willShow = mobileDrawer.hidden;
      mobileDrawer.hidden = !willShow;
      mobileToggle.setAttribute('aria-expanded', willShow ? 'true' : 'false');
    });

    var accountBtn = document.getElementById('btn-account');
    if (accountBtn) {
      if (CABINET_ENABLED) {
        accountBtn.setAttribute('title', 'Личный кабинет');
        accountBtn.setAttribute('aria-label', 'Личный кабинет');
        var drawerList = mobileDrawer && (mobileDrawer.querySelector('.mobile-nav-list') || mobileDrawer.querySelector('nav') || mobileDrawer);
        if (drawerList && !drawerList.querySelector('[data-route="cabinet"]')) {
          var cabLink = document.createElement('a');
          cabLink.href = '#cabinet';
          cabLink.className = 'nav-tab';
          cabLink.setAttribute('data-route', 'cabinet');
          cabLink.textContent = 'Личный кабинет';
          drawerList.appendChild(cabLink);
        }
        var cabInit = activeCabinetUi();
        if (cabInit && cabInit.init) {
          cabInit.init(cabinetApi());
        }
      }
      accountBtn.addEventListener('click', function () {
        if (CABINET_ENABLED) {
          navigateTo('cabinet');
        } else {
          closeMobileDrawer();
          showToast('Личный кабинет на доработке');
        }
      });
    }

    document.getElementById('lightbox-close').addEventListener('click', closeLightbox);
    document.getElementById('lightbox-prev').addEventListener('click', function () {
      if (state.lightboxItems.length <= 1) return;
      state.lightboxIndex = (state.lightboxIndex - 1 + state.lightboxItems.length) % state.lightboxItems.length;
      updateLightboxView();
    });
    document.getElementById('lightbox-next').addEventListener('click', function () {
      if (state.lightboxItems.length <= 1) return;
      state.lightboxIndex = (state.lightboxIndex + 1) % state.lightboxItems.length;
      updateLightboxView();
    });
    document.getElementById('lightbox-modal').addEventListener('click', function (e) {
      if (e.target.id === 'lightbox-modal') closeLightbox();
    });

    document.getElementById('article-modal-close').addEventListener('click', closeArticleModal);
    document.getElementById('article-modal').addEventListener('click', function (e) {
      if (e.target.id === 'article-modal') closeArticleModal();
    });

    document.getElementById('btn-open-sources').addEventListener('click', openSourcesModal);
    document.getElementById('sources-modal-close').addEventListener('click', closeSourcesModal);
    document.getElementById('sources-modal').addEventListener('click', function (e) {
      if (e.target.id === 'sources-modal') closeSourcesModal();
    });

    document.addEventListener('keydown', function (e) {
      var lb = document.getElementById('lightbox-modal');
      var am = document.getElementById('article-modal');
      var sm = document.getElementById('sources-modal');
      if (e.key === 'Escape') {
        if (lb && !lb.hidden) closeLightbox();
        if (am && !am.hidden) closeArticleModal();
        if (sm && !sm.hidden) closeSourcesModal();
        if (mobileDrawer && !mobileDrawer.hidden) closeMobileDrawer();
      } else if (lb && !lb.hidden && state.lightboxItems.length > 1 && e.key === 'ArrowLeft') {
        state.lightboxIndex = (state.lightboxIndex - 1 + state.lightboxItems.length) % state.lightboxItems.length;
        updateLightboxView();
      } else if (lb && !lb.hidden && state.lightboxItems.length > 1 && e.key === 'ArrowRight') {
        state.lightboxIndex = (state.lightboxIndex + 1) % state.lightboxItems.length;
        updateLightboxView();
      } else if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.prog-card-v2[data-open-program], .bar-chart-row[data-open-program]')) {
        e.preventDefault();
        openProgramModal(e.target.getAttribute('data-open-program'));
      }
    });

    window.addEventListener('hashchange', function () {
      var nextRoute = getRouteFromHash();
      if (nextRoute === state.route && lastRenderedRoute === nextRoute) return;
      transitionToRoute(nextRoute, { updateHash: false, scrollTop: true });
    });

    state.route = getRouteFromHash();
    renderCurrentRoute();

    var resizeTicking = false;
    window.addEventListener('resize', function () {
      if (resizeTicking) return;
      resizeTicking = true;
      requestAnimationFrame(function () {
        resizeTicking = false;
        updateNavIndicator(true);
      });
    }, { passive: true });

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () {
        updateNavIndicator(true);
      });
    }

    var scrollTicking = false;
    window.addEventListener('scroll', function () {
      if (scrollTicking) return;
      scrollTicking = true;
      requestAnimationFrame(function () {
        scrollTicking = false;
        updateScrollChrome();
      });
    }, { passive: true });
    updateScrollChrome();

    var rootEl = document.getElementById('app-root');
    if (rootEl) {
      rootEl.addEventListener('pointermove', function (e) {
        if (prefersReducedMotion() || (e.pointerType && e.pointerType !== 'mouse')) return;
        var card = e.target.closest('.prog-card-v2, .ct-card, .ct-dept-card');
        if (card) {
          var cr = card.getBoundingClientRect();
          card.style.setProperty('--card-x', (e.clientX - cr.left).toFixed(1) + 'px');
          card.style.setProperty('--card-y', (e.clientY - cr.top).toFixed(1) + 'px');
        }
        var hero = e.target.closest('.home-hero, .about-hero, .prog-hero, .sl-hero, .ct-hero, .page-banner, .cab-auth-hero, .cab-hero');
        if (!hero) return;
        var rect = hero.getBoundingClientRect();
        hero.style.setProperty('--spot-x', (e.clientX - rect.left).toFixed(1) + 'px');
        hero.style.setProperty('--spot-y', (e.clientY - rect.top).toFixed(1) + 'px');
      }, { passive: true });
      rootEl.addEventListener('pointerover', function (e) {
        if (e.target.closest('.hero-showcase')) heroAutoPaused = true;
        var donutHover = e.target.closest('[data-donut-idx]');
        if (donutHover) {
          highlightDonutSector(parseInt(donutHover.getAttribute('data-donut-idx'), 10));
        }
      });
      rootEl.addEventListener('pointerout', function (e) {
        if (e.target.closest('.hero-showcase') && (!e.relatedTarget || !e.relatedTarget.closest('.hero-showcase'))) {
          heroAutoPaused = false;
        }
        var donutBox = e.target.closest('#partner-donut-box');
        if (donutBox && (!e.relatedTarget || !e.relatedTarget.closest('#partner-donut-box'))) {
          highlightDonutSector(null);
        }
      });
      rootEl.addEventListener('focusin', function (e) {
        if (e.target.closest('.hero-showcase')) heroAutoPaused = true;
      });
      rootEl.addEventListener('focusout', function (e) {
        if (e.target.closest('.hero-showcase') && (!e.relatedTarget || !e.relatedTarget.closest('.hero-showcase'))) {
          heroAutoPaused = false;
        }
      });
    }

    var reducedMotion = prefersReducedMotion();
    if (!reducedMotion) {
      setInterval(function () {
        var lb = document.getElementById('lightbox-modal');
        var am = document.getElementById('article-modal');
        var sm = document.getElementById('sources-modal');
        if ((lb && !lb.hidden) || (am && !am.hidden) || (sm && !sm.hidden)) return;
        if (state.route === 'home' && !heroAutoPaused) {
          updateHeroSlide(state.heroPhotoIndex + 1);
        }
      }, 6500);
    }
  });
})();
