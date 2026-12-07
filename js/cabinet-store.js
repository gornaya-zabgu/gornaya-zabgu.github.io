/* LocalStorage State Store for «Личный кабинет» — ready for future backend API swap */
(function () {
  var STORAGE_KEY = 'ga_zabgu_cabinet_v1';
  var memoryFallback = null;
  var VALID_ROLES = ['student', 'applicant', 'teacher', 'mosg'];

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function createFreshState() {
    var S = window.GA_CABINET_SEED;
    var profiles = {};
    VALID_ROLES.forEach(function (r) {
      profiles[r] = clone(S.roles[r].defaultProfile);
    });
    return {
      version: 1,
      session: {
        loggedIn: false,
        role: 'student'
      },
      profiles: profiles,
      ui: {
        activeTabByRole: {
          student: 'overview',
          applicant: 'overview',
          teacher: 'overview',
          mosg: 'overview'
        },
        weekType: 'upper',
        day: 'Пн',
        gradeSemester: 5,
        achFilter: 'Все',
        appStatusFilter: 'all'
      },
      grades: clone(S.grades),
      groupRegister: clone(S.groupRegister),
      achievements: clone(S.achievements),
      mosgApplications: clone(S.mosgApplications),
      mosgEvents: clone(S.mosgEvents),
      announcements: clone(S.announcements),
      favoriteProgramIds: clone(S.applicantDefaults.favoriteProgramIds),
      egeScores: clone(S.applicantDefaults.egeScores),
      checklist: clone(S.applicantDefaults.checklist)
    };
  }

  function normalizeState(raw) {
    var base = createFreshState();
    if (!raw || typeof raw !== 'object') return base;
    if (raw.session && typeof raw.session === 'object') {
      base.session.loggedIn = Boolean(raw.session.loggedIn);
      if (VALID_ROLES.indexOf(raw.session.role) !== -1) {
        base.session.role = raw.session.role;
      }
    }
    if (raw.profiles && typeof raw.profiles === 'object') {
      VALID_ROLES.forEach(function (r) {
        if (raw.profiles[r] && typeof raw.profiles[r] === 'object') {
          if (raw.profiles[r].name) base.profiles[r].name = String(raw.profiles[r].name);
          if (raw.profiles[r].subtitle) base.profiles[r].subtitle = String(raw.profiles[r].subtitle);
          if (raw.profiles[r].recordBook) base.profiles[r].recordBook = String(raw.profiles[r].recordBook);
          if (raw.profiles[r].email) base.profiles[r].email = String(raw.profiles[r].email);
        }
      });
    }
    if (raw.ui && typeof raw.ui === 'object') {
      if (raw.ui.activeTabByRole && typeof raw.ui.activeTabByRole === 'object') {
        VALID_ROLES.forEach(function (r) {
          if (raw.ui.activeTabByRole[r]) base.ui.activeTabByRole[r] = String(raw.ui.activeTabByRole[r]);
        });
      }
      if (raw.ui.weekType === 'lower' || raw.ui.weekType === 'upper') base.ui.weekType = raw.ui.weekType;
      if (raw.ui.day) base.ui.day = String(raw.ui.day);
      if (raw.ui.gradeSemester === 4 || raw.ui.gradeSemester === 5 || raw.ui.gradeSemester === 'all') {
        base.ui.gradeSemester = raw.ui.gradeSemester;
      }
      if (raw.ui.achFilter) base.ui.achFilter = String(raw.ui.achFilter);
      if (raw.ui.appStatusFilter) base.ui.appStatusFilter = String(raw.ui.appStatusFilter);
    }
    if (Array.isArray(raw.grades)) base.grades = raw.grades;
    if (Array.isArray(raw.groupRegister)) base.groupRegister = raw.groupRegister;
    if (Array.isArray(raw.achievements)) base.achievements = raw.achievements;
    if (Array.isArray(raw.mosgApplications)) base.mosgApplications = raw.mosgApplications;
    if (Array.isArray(raw.mosgEvents)) base.mosgEvents = raw.mosgEvents;
    if (Array.isArray(raw.announcements)) base.announcements = raw.announcements;
    if (Array.isArray(raw.favoriteProgramIds)) base.favoriteProgramIds = raw.favoriteProgramIds;
    if (raw.egeScores && typeof raw.egeScores === 'object') {
      ['rus', 'math', 'physics', 'info', 'chem', 'geo', 'bonus'].forEach(function (k) {
        if (k in raw.egeScores) base.egeScores[k] = raw.egeScores[k];
      });
    }
    if (Array.isArray(raw.checklist)) base.checklist = raw.checklist;
    return base;
  }

  function readStorage() {
    try {
      var str = window.localStorage.getItem(STORAGE_KEY);
      if (str) return normalizeState(JSON.parse(str));
    } catch (e) {}
    return memoryFallback ? normalizeState(memoryFallback) : createFreshState();
  }

  var stateCache = null;

  function get() {
    if (!stateCache) {
      stateCache = readStorage();
    }
    return stateCache;
  }

  function save() {
    var st = get();
    memoryFallback = st;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(st));
    } catch (e) {}
    return st;
  }

  function resetDemoData() {
    stateCache = createFreshState();
    save();
    return stateCache;
  }

  function todayRuLabel() {
    var months = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
    var d = new Date();
    return d.getDate() + ' ' + months[d.getMonth()] + ' ' + d.getFullYear();
  }

  function shortDateLabel() {
    var months = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
    var d = new Date();
    return (d.getDate() < 10 ? '0' : '') + d.getDate() + ' ' + months[d.getMonth()] + ' ' + d.getFullYear();
  }

  function isoToday() {
    var d = new Date();
    var m = (d.getMonth() + 1 < 10 ? '0' : '') + (d.getMonth() + 1);
    var day = (d.getDate() < 10 ? '0' : '') + d.getDate();
    return d.getFullYear() + '-' + m + '-' + day;
  }

  function login(role, customName, customSubtitle) {
    var st = get();
    var r = VALID_ROLES.indexOf(role) !== -1 ? role : 'student';
    st.session.loggedIn = true;
    st.session.role = r;
    if (customName && String(customName).trim()) {
      st.profiles[r].name = String(customName).trim();
    }
    if (customSubtitle && String(customSubtitle).trim()) {
      st.profiles[r].subtitle = String(customSubtitle).trim();
    }
    return save();
  }

  function switchRole(role) {
    var st = get();
    if (VALID_ROLES.indexOf(role) === -1) return st;
    st.session.loggedIn = true;
    st.session.role = role;
    return save();
  }

  function logout() {
    var st = get();
    st.session.loggedIn = false;
    return save();
  }

  function setTab(tab) {
    var st = get();
    st.ui.activeTabByRole[st.session.role] = String(tab || 'overview');
    return save();
  }

  function setUi(key, val) {
    var st = get();
    st.ui[key] = val;
    return save();
  }

  function addAchievement(item) {
    var st = get();
    var lvlPoints = { 'Международный': 30, 'Всероссийский': 25, 'Региональный': 20, 'Вузовский': 15, 'Факультетский': 10 };
    var title = String(item.title || '').trim();
    if (!title) return st;
    var level = item.level || 'Вузовский';
    var pts = lvlPoints[level] || 10;
    st.achievements.unshift({
      id: 'ach-' + Date.now(),
      title: title,
      category: item.category || 'Наука',
      level: level,
      date: item.date || isoToday(),
      points: pts,
      verified: false
    });
    return save();
  }

  function deleteAchievement(id) {
    var st = get();
    st.achievements = st.achievements.filter(function (a) { return a.id !== id; });
    return save();
  }

  function toggleVerifyAchievement(id) {
    var st = get();
    st.achievements.forEach(function (a) {
      if (a.id === id) a.verified = !a.verified;
    });
    return save();
  }

  function extractStudentGroup(subtitle) {
    var m = String(subtitle || '').match(/(?:гр\.?\s*)?([А-ЯЁA-Z]{2,5}-\d{2}(?:-\d)?)/i);
    return m ? m[1].toUpperCase() : 'ОГР-23-1';
  }

  function submitMosgApplication(directionId, comment) {
    var st = get();
    var prof = st.profiles.student || {};
    var app = {
      id: 'app-' + Date.now(),
      studentName: prof.name || 'Студент ГА',
      group: extractStudentGroup(prof.subtitle),
      directionId: directionId || 'sport',
      comment: String(comment || '').trim() || 'Хочу присоединиться к команде направления и участвовать в проектах.',
      date: todayRuLabel(),
      status: 'pending'
    };
    st.mosgApplications.unshift(app);
    return save();
  }

  function setMosgApplicationStatus(id, status) {
    var st = get();
    var allowed = ['pending', 'review', 'approved', 'rejected'];
    if (allowed.indexOf(status) === -1) return st;
    st.mosgApplications.forEach(function (app) {
      if (app.id === id) app.status = status;
    });
    return save();
  }

  function addMosgEvent(ev) {
    var st = get();
    var title = String(ev.title || '').trim();
    if (!title) return st;
    st.mosgEvents.unshift({
      id: 'ev-' + Date.now(),
      title: title,
      date: String(ev.date || '').trim() || shortDateLabel(),
      directionId: ev.directionId || 'social',
      place: String(ev.place || '').trim() || 'ул. Кастринская, 1, к. 2',
      done: false
    });
    return save();
  }

  function toggleMosgEvent(id) {
    var st = get();
    st.mosgEvents.forEach(function (ev) {
      if (ev.id === id) ev.done = !ev.done;
    });
    return save();
  }

  function deleteMosgEvent(id) {
    var st = get();
    st.mosgEvents = st.mosgEvents.filter(function (ev) { return ev.id !== id; });
    return save();
  }

  function mapGradeToScore(gradeVal, currentScore) {
    if (gradeVal === '5') return Math.max(currentScore || 0, 90);
    if (gradeVal === '4') return 82;
    if (gradeVal === '3') return 68;
    if (gradeVal === 'Зачёт') return 85;
    if (gradeVal === '—') return 54;
    return currentScore || 0;
  }

  function updateRegisterRow(id, patch) {
    var st = get();
    st.groupRegister.forEach(function (row) {
      if (row.id !== id) return;
      if (patch.grade !== undefined) {
        row.grade = patch.grade;
        row.points = mapGradeToScore(patch.grade, row.points);
      }
      if (patch.admission !== undefined) {
        row.admission = patch.admission;
      }
      if (row.gradeId) {
        st.grades.forEach(function (g) {
          if (g.id === row.gradeId) {
            g.grade = row.grade;
            g.score = row.points;
            g.status = row.admission === 'Задолженность' ? 'Не сдано' : row.admission;
          }
        });
      }
    });
    return save();
  }

  function addAnnouncement(ann) {
    var st = get();
    var title = String(ann.title || '').trim();
    var body = String(ann.body || '').trim();
    if (!title || !body) return st;
    var teacherName = (st.profiles.teacher && st.profiles.teacher.name) || 'Деканат ГА';
    st.announcements.unshift({
      id: 'ann-' + Date.now(),
      title: title,
      tag: ann.tag || 'Учёба',
      body: body,
      author: teacherName.split(' ').slice(0, 2).join(' '),
      date: shortDateLabel()
    });
    return save();
  }

  function deleteAnnouncement(id) {
    var st = get();
    st.announcements = st.announcements.filter(function (a) { return a.id !== id; });
    return save();
  }

  function isFavoriteProgram(progId) {
    return get().favoriteProgramIds.indexOf(progId) !== -1;
  }

  function toggleFavoriteProgram(progId) {
    var st = get();
    var idx = st.favoriteProgramIds.indexOf(progId);
    var added = false;
    if (idx === -1) {
      st.favoriteProgramIds.unshift(progId);
      added = true;
    } else {
      st.favoriteProgramIds.splice(idx, 1);
    }
    save();
    return added;
  }

  function setEgeScore(subjectKey, rawVal) {
    var st = get();
    var clean = String(rawVal || '').replace(/\D+/g, '');
    if (clean === '') {
      st.egeScores[subjectKey] = '';
    } else {
      var num = parseInt(clean, 10);
      var cap = subjectKey === 'bonus' ? 10 : 100;
      st.egeScores[subjectKey] = Math.max(0, Math.min(cap, num));
    }
    return save();
  }

  function toggleChecklist(id) {
    var st = get();
    st.checklist.forEach(function (item) {
      if (item.id === id) item.done = !item.done;
    });
    return save();
  }

  window.GA_CABINET_STORE = {
    get: get,
    save: save,
    resetDemoData: resetDemoData,
    login: login,
    switchRole: switchRole,
    logout: logout,
    setTab: setTab,
    setUi: setUi,
    addAchievement: addAchievement,
    deleteAchievement: deleteAchievement,
    toggleVerifyAchievement: toggleVerifyAchievement,
    submitMosgApplication: submitMosgApplication,
    setMosgApplicationStatus: setMosgApplicationStatus,
    addMosgEvent: addMosgEvent,
    toggleMosgEvent: toggleMosgEvent,
    deleteMosgEvent: deleteMosgEvent,
    updateRegisterRow: updateRegisterRow,
    addAnnouncement: addAnnouncement,
    deleteAnnouncement: deleteAnnouncement,
    isFavoriteProgram: isFavoriteProgram,
    toggleFavoriteProgram: toggleFavoriteProgram,
    setEgeScore: setEgeScore,
    toggleChecklist: toggleChecklist
  };
})();
