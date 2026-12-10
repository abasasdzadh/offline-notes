/* app.js — هسته: بوت، تنظیمات سراسری، مسیریاب، داشبورد، داده اولیه و میان‌برها */
'use strict';

/* ============ تنظیمات سراسری (قبل از همه ماژول‌ها در دسترس است) ============ */
window.Settings = (() => {
  const state = { theme: 'dark', fs: 'n', cal: 'jalali' };
  const LS = 'ofn-settings';
  function loadLocal() { try { Object.assign(state, JSON.parse(localStorage.getItem(LS) || '{}')); } catch (_) {} }
  function saveLocal() { try { localStorage.setItem(LS, JSON.stringify(state)); } catch (_) {} }
  function apply() {
    const html = document.documentElement;
    let t = state.theme || 'dark';
    if (t === 'system') t = (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
    html.dataset.theme = t;
    html.dataset.fs = state.fs || 'n';
    const btn = U.$('#btn-theme');
    if (btn) {
      btn.innerHTML = Ico((t === 'dark' || t === 'midnight') ? 'sun' : 'moon');
      btn.title = 'پوسته فعلی: ' + ({ dark: 'مشکی و سفید', light: 'روشن', sepia: 'کاغذی', midnight: 'نیمه‌شب' }[t] || t) + ' — برای تغییر کلیک کنید';
    }
    const meta = document.querySelector('meta[name=theme-color]');
    if (meta) meta.setAttribute('content', ({ dark: '#000000', midnight: '#0b1020', sepia: '#f6f1e7', light: '#ffffff' })[t] || '#000000');
  }
  async function init() {
    loadLocal();
    state.theme = await DB.getSetting('theme', 'dark');
    state.fs = await DB.getSetting('fs', state.fs);
    state.cal = await DB.getSetting('cal', state.cal);
    apply();
    if (window.matchMedia) {
      try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (state.theme === 'system') apply(); }); } catch (_) {}
    }
  }
  function set(k, v) {
    state[k] = v;
    saveLocal();
    DB.setSetting(k, v).catch(() => {});
    apply();
  }
  return { state, init, set, apply, calendar: () => state.cal || 'jalali', theme: () => state.theme || 'dark', fs: () => state.fs || 'n' };
})();

/* ============ هسته اپ ============ */
const App = (() => {
  const state = { view: 'dashboard', param: null, ready: false };
  const $ = U.$, $$ = U.$$;

  const TITLES = {
    dashboard: 'داشبورد', all: 'همه یادداشت‌ها', favorites: 'علاقه‌مندی‌ها', archive: 'بایگانی',
    trash: 'سطل بازیافت', folder: 'پوشه', note: 'ویرایشگر', search: 'جستجو', calendar: 'تقویم و کارها',
    templates: 'قالب‌ها', vault: 'گاوصندوق رمزها', settings: 'تنظیمات'
  };

  function mapView(v) {
    if (v === 'note') return 'editor';
    if (v === 'folder' || v === 'all' || v === 'favorites' || v === 'archive' || v === 'trash') return 'list';
    return TITLES[v] ? v : 'dashboard';
  }

  function parseHash() {
    const h = location.hash.replace(/^#\/?/, '');
    const [v, p] = h.split('/');
    return { view: v || 'dashboard', param: p ? decodeURIComponent(p) : null };
  }

  function go(path) {
    const target = '#/' + path;
    if (location.hash === target) route();
    else location.hash = target;
  }

  async function route() {
    const { view, param } = parseHash();
    if (state.view === 'note' && view !== 'note' && window.Editor && Editor.flush) {
      try { Editor.flush(); } catch (_) {}
    }
    if (state.view !== view || state.param !== param) {
      state.prev = { view: state.view, param: state.param };
    }
    state.view = view; state.param = param;
    const mapped = mapView(view);
    $$('.view').forEach(el => el.classList.toggle('active', el.dataset.view === mapped));

    let title = TITLES[view] || 'دفترچه آفلاین';
    if (view === 'folder' && param) {
      const f = await DB.get('folders', param);
      if (f) title = f.name;
    }
    $('#topbar-title').textContent = title;

    /* هایلایت لینک فعال در نوار کناری */
    $$('.side-link, .tree-item').forEach(el => el.classList.remove('active'));
    const navKey = ['dashboard', 'all', 'favorites', 'archive', 'trash', 'search', 'calendar', 'templates', 'vault', 'settings'].includes(view) ? view : null;
    if (navKey) { const b = $('.side-link[data-nav="' + navKey + '"]'); if (b) b.classList.add('active'); }
    if (view === 'folder' && param) { const t = $('.tree-item[data-fid="' + param + '"]'); if (t) t.classList.add('active'); }
    if (view === 'note' && window.Editor && Editor.highlightSub) Editor.highlightSub(param);

    /* اجرای رندر هر نما */
    try {
      if (mapped === 'dashboard') await renderDashboard();
      else if (mapped === 'editor') { if (param && window.Editor) await Editor.open(param); else go('dashboard'); }
      else if (mapped === 'list') { if (window.Lists) await Lists.render(view === 'folder' ? 'folder' : view, view === 'folder' ? param : null); }
      else if (mapped === 'search') { if (window.Search) Search.render(param); }
      else if (mapped === 'calendar') { if (window.Calendar) Calendar.render(); }
      else if (mapped === 'templates') { if (window.Templates) await Templates.render(); }
      else if (mapped === 'vault') { Vault.render(); }
      else if (mapped === 'settings') { if (window.SettingsView) SettingsView.render(param || 'appearance'); }
    } catch (e) { console.error(e); U.toast('خطا در نمایش بخش: ' + e.message, 'err'); }

    closeDrawer();
    window.scrollTo({ top: 0 });
  }

  function openDrawer() { $('#sidebar').classList.add('open'); $('#sidebar-backdrop').classList.add('show'); }
  function closeDrawer() { $('#sidebar').classList.remove('open'); $('#sidebar-backdrop').classList.remove('show'); }

  /* ===== داشبورد ===== */
  function greeting() {
    const h = new Date().getHours();
    if (h < 5) return 'شب بخیر';
    if (h < 12) return 'صبح بخیر';
    if (h < 17) return 'وقت روز بخیر';
    if (h < 20) return 'عصر بخیر';
    return 'شب بخیر';
  }

  function noteCard(n) {
    const color = n.color ? ' style="border-color:' + U.esc(n.color) + '"' : '';
    return '<button class="dash-note-card" data-id="' + U.esc(n.id) + '"' + color + '>' +
      '<div class="dnc-title">' + (n.pinned ? Ico('pin') : '') + U.esc(n.title || 'بی‌عنوان') + '</div>' +
      '<div class="dnc-snippet">' + U.esc(U.snippet(n.content, 110)) + '</div>' +
      '<div class="dnc-meta"><span>' + U.esc(U.relTime(n.updatedAt)) + '</span>' +
      (n.tags && n.tags.length ? '<span>' + n.tags.slice(0, 2).map(t => '#' + U.esc(t)).join(' ') + '</span>' : '') +
      '</div></button>';
  }

  function taskRow(t) {
    return '<div class="task-row' + (t.done ? ' done' : '') + '" data-id="' + U.esc(t.id) + '">' +
      '<button class="task-check" data-act="toggle" title="انجام شد">' + (t.done ? Ico('check') : '') + '</button>' +
      '<span class="task-title">' + U.esc(t.title) + '</span>' +
      (t.time ? '<span class="task-time">' + U.esc(U.faDigits(t.time)) + '</span>' : '') +
      '<span class="task-date">' + (t.date ? U.esc(Jalali.fmt(t.date)) : '') + '</span>' +
      '</div>';
  }

  async function renderDashboard() {
    $('#dash-greeting').textContent = greeting();
    $('#dash-date').textContent = Jalali.fmtLong(Jalali.todayISO());

    const notes = await DB.getAll('notes');
    const folders = await DB.getAll('folders');
    const live = notes.filter(n => !n.deleted && !n.archived);
    const today = Jalali.todayISO();

    $('#stat-notes').textContent = U.faNum(live.length);
    $('#stat-folders').textContent = U.faNum(folders.length);

    const tasks = await DB.getAll('tasks');
    const dayTasks = tasks.filter(t => t.kind !== 'memo' && t.date === today);
    $('#stat-tasks').textContent = U.faNum(dayTasks.length);

    /* کارهای امروز */
    const dt = $('#dash-tasks');
    const todayList = dayTasks.sort((a, b) => (a.time || '99') < (b.time || '99') ? -1 : 1).slice(0, 6);
    dt.innerHTML = todayList.length ? todayList.map(taskRow).join('') :
      '<div class="mini-empty">کاری برای امروز ثبت نشده — از «تقویم و کارها» اضافه کنید.</div>';
    bindTaskRows(dt);

    /* کارهای آینده (۷ روز آینده) */
    const up = $('#dash-upcoming');
    const end = Jalali.addDays(today, 7);
    const upList = tasks.filter(t => t.kind !== 'memo' && !t.done && t.date > today && t.date <= end)
      .sort((a, b) => a.date < b.date ? -1 : 1).slice(0, 6);
    up.innerHTML = upList.length ? upList.map(t =>
      '<div class="task-row" data-goday="' + U.esc(t.date) + '">' +
      '<span class="task-date strong">' + U.esc(Jalali.fmt(t.date)) + '</span>' +
      '<span class="task-title">' + U.esc(t.title) + '</span>' +
      (t.time ? '<span class="task-time">' + U.esc(U.faDigits(t.time)) + '</span>' : '') +
      '</div>').join('') : '<div class="mini-empty">کار آینده‌ای در ۷ روز پیش‌رو ندارید.</div>';
    up.querySelectorAll('[data-goday]').forEach(el => el.onclick = () => { if (window.Calendar) Calendar.gotoDay(el.dataset.goday); });

    /* سنجاق‌شده و آخرین‌ها */
    const pinned = live.filter(n => n.pinned).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '')).slice(0, 4);
    $('#dash-pinned').innerHTML = pinned.length ? pinned.map(noteCard).join('') : '<div class="mini-empty">یادداشتی سنجاق نشده؛ در ویرایشگر با دکمه سنجاق، یادداشت را سنجاق کنید.</div>';
    const recent = live.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '')).slice(0, 5);
    $('#dash-recent').innerHTML = recent.length ? recent.map(noteCard).join('') : '<div class="mini-empty">هنوز یادداشتی نیست. اولین یادداشت را بسازید!</div>';
    $$('#dash-pinned .dash-note-card, #dash-recent .dash-note-card').forEach(el => el.onclick = () => openEditor(el.dataset.id));

    renderActivity(live);

    /* پوشه‌ها */
    const fchips = folders.sort((a, b) => (a.order || 0) - (b.order || 0)).map(f => {
      const c = live.filter(n => n.folderId === f.id).length;
      return '<button class="folder-chip" data-fid="' + U.esc(f.id) + '"><span class="tree-ico">' + Ico.named(f.icon) + '</span> ' + U.esc(f.name) + ' <span class="count">' + U.faNum(c) + '</span></button>';
    }).join('');
    $('#dash-folders').innerHTML = fchips || '<div class="mini-empty">پوشه‌ای وجود ندارد.</div>';
    $$('#dash-folders .folder-chip').forEach(el => el.onclick = () => go('folder/' + el.dataset.fid));
  }

  /* ===== فعالیت ۷ روز اخیر + روزهای متوالی ===== */
  function isoOf(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function renderActivity(live) {
    const box = $('#dash-activity');
    if (!box) return;
    const today = new Date();
    const days = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(today); d.setDate(d.getDate() - i);
      days.push({ iso: isoOf(d), dow: d.getDay(), count: 0, isToday: i === 0 });
    }
    const byDate = new Map(days.map(d => [d.iso, d]));
    const dateSet = new Set();
    for (const n of live) {
      const iso = (n.updatedAt || '').slice(0, 10);
      if (!iso) continue;
      dateSet.add(iso);
      const slot = byDate.get(iso);
      if (slot) slot.count++;
    }
    const max = Math.max(1, ...days.map(d => d.count));
    const dowLabel = ['ی', 'د', 'س', 'چ', 'پ', 'ج', 'ش']; /* getDay(): یکشنبه=۰ */
    box.innerHTML = days.map(d =>
      '<div class="act-col">' +
        '<div class="act-track" title="' + U.faNum(d.count) + ' یادداشت">' +
          '<div class="act-bar" style="height:' + Math.round((d.count / max) * 100) + '%"></div>' +
        '</div>' +
        '<span class="act-day' + (d.isToday ? ' today' : '') + '">' + dowLabel[d.dow] + '</span>' +
      '</div>').join('');

    /* روزهای متوالی — از امروز (یا دیروز اگر امروز هنوز فعالیتی نبوده) */
    let streak = 0;
    const probe = new Date(today);
    if (!dateSet.has(isoOf(probe))) probe.setDate(probe.getDate() - 1);
    while (dateSet.has(isoOf(probe))) { streak++; probe.setDate(probe.getDate() - 1); }
    const badge = $('#streak-badge');
    if (badge) {
      badge.style.display = streak >= 2 ? 'inline-flex' : 'none';
      $('#streak-text').textContent = U.faNum(streak) + ' روز متوالی';
    }
  }

  function bindTaskRows(box) {
    box.querySelectorAll('.task-row').forEach(row => {
      const id = row.dataset.id;
      row.querySelector('.task-check')?.addEventListener('click', async () => {
        const t = await DB.get('tasks', id);
        if (!t) return;
        t.done = !t.done; t.doneAt = t.done ? new Date().toISOString() : null; t.updatedAt = new Date().toISOString();
        await DB.put('tasks', t);
        row.classList.toggle('done', t.done);
        row.querySelector('.task-check').innerHTML = t.done ? Ico('check') : '';
        if (window.Calendar && state.view === 'calendar') Calendar.render();
      });
    });
  }
  window.App_bindTaskRows = bindTaskRows;

  /* ===== شمارنده‌ها و حافظه ===== */
  async function refreshCounts() {
    try {
      const notes = await DB.getAll('notes');
      const live = notes.filter(n => !n.deleted && !n.archived);
      $('#count-all').textContent = U.faNum(live.length);
      $('#count-fav').textContent = U.faNum(live.filter(n => n.pinned).length);
      $('#count-archive').textContent = U.faNum(notes.filter(n => n.archived && !n.deleted).length);
      $('#count-trash').textContent = U.faNum(notes.filter(n => n.deleted).length);
      if (window.Sidebar) Sidebar.render();
      updateStorage();
    } catch (_) {}
  }

  async function updateStorage() {
    const { usage, quota } = await U.storageEstimate();
    const text = $('#storage-text'), fill = $('#storage-fill');
    if (text) text.textContent = usage ? (U.bytesFmt(usage) + (quota ? ' از ' + U.bytesFmt(quota) : '')) : '—';
    if (fill && quota) fill.style.width = Math.min(100, (usage / quota) * 100).toFixed(1) + '%';
  }

  /* ===== ساخت یادداشت جدید ===== */
  async function openEditor(noteId, opts = {}) {
    if (noteId == null) {
      const now = new Date().toISOString();
      let content = '<p></p>', templateId = null;
      if (opts.templateId && window.Templates) {
        const tpl = await Templates.getById(opts.templateId);
        if (tpl) { content = tpl.skeleton; templateId = tpl.id; }
      }
      let folderId = opts.folderId ?? null;
      if (folderId == null && !opts.parentId && !templateId) {
        const folders = await DB.getAll('folders');
        const quick = folders.find(f => f.quick) || null;
        folderId = quick ? quick.id : null;
      }
      const note = {
        id: U.uid(), title: opts.title || '', content, plainText: U.stripHtml(content),
        folderId, tags: opts.tags || [], color: '', pinned: false, archived: false, deleted: false,
        deletedAt: null, parentId: opts.parentId || null, templateId,
        createdAt: now, updatedAt: now
      };
      await DB.put('notes', note);
      await refreshCounts();
      noteId = note.id;
    }
    go('note/' + noteId);
    return noteId;
  }

  async function pickFolder(currentId) {
    const folders = await DB.getAll('folders');
    return U.folderPicker(currentId, folders);
  }

  /* بازگشت به نمای قبلی (دکمه «→» ویرایشگر) */
  function back() {
    const p = state.prev;
    if (p && p.view && p.view !== 'note') {
      go(p.view === 'folder' ? 'folder/' + p.param : p.view);
    } else {
      go('all');
    }
  }

  /* ===== داده اولیه (فقط بار اول) ===== */
  const SEED_FOLDERS = [
    { name: 'برنامه‌ریزی و کارهای آینده', icon: 'calendar', color: '#71717a' },
    { name: 'توکن‌ها و دسترسی‌ها', icon: 'key', color: '#3f3f46' },
    { name: 'داده‌های جدید', icon: 'inbox', color: '#a1a1aa' },
    { name: 'پروژه‌ها', icon: 'brief', color: '#52525b' },
    { name: 'ایده‌ها و اطلاعات عمومی', icon: 'bulb', color: '#d4d4d8' },
    { name: 'یادداشت‌های سریع', icon: 'zap', color: '#e4e4e7', quick: true }
  ];

  function welcomeHtml() {
    return '<h2>خوش آمدید</h2>' +
      '<p>این دفترچه کاملاً <strong>آفلاین</strong> کار می‌کند؛ همه داده‌ها فقط روی همین دستگاه ذخیره می‌شوند و هیچ اطلاعاتی به اینترنت ارسال نمی‌شود.</p>' +
      '<h3>چند نکته سریع</h3>' +
      '<ul>' +
      '<li>با دکمه <strong>«یادداشت جدید»</strong> بنویسید؛ هنگام تایپ خودکار ذخیره می‌شود.</li>' +
      '<li>در «تقویم و کارها» می‌توانید برای هر روز کار ثبت کنید (تقویم شمسی پیش‌فرض است).</li>' +
      '<li>قالب‌های آماده مثل «ثبت توکن» در بخش «قالب‌ها» هستند.</li>' +
      '<li>رمزها و توکن‌های حساس را در «گاوصندوق رمزها» با رمز اصلی ذخیره کنید.</li>' +
      '<li>برای انتقال به دستگاه دیگر، از تنظیمات ← پشتیبان‌گیری خروجی بگیرید.</li>' +
      '</ul>' +
      '<h3>خیلی مهم</h3>' +
      '<blockquote>اگر داده‌های مرورگر این سایت پاک شود، یادداشت‌ها از بین می‌روند. گاهی از بخش پشتیبان‌گیری، فایل پشتیبان بگیرید.</blockquote>' +
      '<p><a href="./guide.html" target="_blank" rel="noopener">راهنمای کامل نصب و استفاده ←</a></p>';
  }

  async function seedIfNeeded() {
    if (window.Templates && Templates.ensureBuiltins) { try { await Templates.ensureBuiltins(); } catch (e) { console.error(e); } }
    const done = await DB.getSetting('initialized', false);
    if (done) return;
    const now = new Date().toISOString();
    let quickId = null;
    for (let i = 0; i < SEED_FOLDERS.length; i++) {
      const d = SEED_FOLDERS[i];
      const id = U.uid();
      if (d.quick) quickId = id;
      await DB.put('folders', {
        id, name: d.name, parentId: null, color: d.color, icon: d.icon,
        order: i, pinned: false, system: !!d.quick, quick: !!d.quick, createdAt: now
      });
    }
    const content = welcomeHtml();
    await DB.put('notes', {
      id: U.uid(), title: 'به دفترچه آفلاین خوش آمدید', content, plainText: U.stripHtml(content),
      folderId: quickId, tags: ['راهنما'], color: '', pinned: true, archived: false, deleted: false,
      deletedAt: null, parentId: null, templateId: null, createdAt: now, updatedAt: now
    });
    await DB.setSetting('initialized', true);
  }

  /* ===== پاک‌سازی کامل ===== */
  async function clearAllData() {
    const ok = await U.confirmDlg({
      title: 'پاک‌سازی کامل؟',
      text: '<strong>همه</strong> یادداشت‌ها، پوشه‌ها، پیوست‌ها، کارها و تنظیمات برای همیشه حذف می‌شوند و قابل بازگشت نیستند.',
      confirmText: 'ادامه', danger: true
    });
    if (!ok) return;
    const word = await U.promptDlg({ title: 'تأیید نهایی', label: 'برای تأیید، واژه «پاک‌سازی» را بنویسید:', placeholder: 'پاک‌سازی' });
    if (word !== 'پاک‌سازی') { U.toast('انجام نشد — واژه تأیید درست نبود', 'err'); return; }
    for (const s of ['notes', 'folders', 'tags', 'tasks', 'attachments', 'templates', 'noteHistory']) await DB.clear(s);
    await DB.setSetting('initialized', false);
    try { localStorage.removeItem('ofn-settings'); } catch (_) {}
    U.toast('همه داده‌ها پاک شد. صفحه دوباره بارگذاری می‌شود…', 'ok');
    setTimeout(() => location.reload(), 900);
  }

  /* ===== اتصال رابط ===== */
  function bindShell() {
    $('#btn-menu').onclick = openDrawer;
    $('#sidebar-close').onclick = closeDrawer;
    $('#sidebar-backdrop').onclick = closeDrawer;
    $('#btn-new-note').onclick = () => openEditor(null);
    $('#btn-new-note-top').onclick = () => openEditor(null);
    $('#fab-new').onclick = () => openEditor(null);
    $('#btn-theme').onclick = () => {
      const order = ['dark', 'light', 'sepia', 'midnight'];
      const cur = document.documentElement.dataset.theme || 'dark';
      const next = order[(Math.max(0, order.indexOf(cur)) + 1) % order.length];
      Settings.set('theme', next);
      U.toast('پوسته: ' + ({ dark: 'مشکی و سفید', light: 'روشن', sepia: 'کاغذی', midnight: 'نیمه‌شب' }[next]), 'ok');
    };
    $('#btn-palette').onclick = () => { if (window.Palette) Palette.open(); };
    $$('.side-link[data-nav]').forEach(b => b.onclick = () => go(b.dataset.nav));
    $('#btn-add-folder').onclick = () => { if (window.Sidebar) Sidebar.createFolderDialog(); };

    $('#quick-note-save').onclick = saveQuickNote;
    $('#qa-new-note').onclick = () => openEditor(null);
    $('#qa-new-template').onclick = async () => {
      if (!window.Templates || !Templates.pickDialog) { U.toast('ماژول قالب‌ها در دسترس نیست', 'err'); return; }
      const tid = await Templates.pickDialog();
      if (tid) openEditor(null, { templateId: tid, folderId: null });
    };
    $('#qa-new-task').onclick = () => { go('calendar'); setTimeout(() => { if (window.Calendar) Calendar.gotoDay(Jalali.todayISO()); }, 150); };
    $('#qa-backup').onclick = () => go('settings/backup');
    $('#dash-tasks-more').onclick = () => go('calendar');
    $('#btn-clear-data').onclick = clearAllData;

    /* میان‌برهای صفحه‌کلید سراسری */
    document.addEventListener('keydown', e => {
      const mod = e.ctrlKey || e.metaKey;
      const k = (e.key || '').toLowerCase();
      if (mod && k === 'k') { e.preventDefault(); if (window.Palette) Palette.open(); }
      else if (mod && e.altKey && k === 'n') { e.preventDefault(); openEditor(null); }
      else if (mod && k === 's') {
        if (state.view === 'note' && window.Editor && Editor.flush) { e.preventDefault(); Editor.flush(); U.toast('ذخیره شد ✓', 'ok'); }
      } else if (e.key === 'Escape') {
        if (window.Palette && Palette.isOpen()) { Palette.close(); return; }
        if (state.view === 'note' && window.Editor) Editor.closeSide?.();
        closeDrawer();
      }
    });

    /* نشانگر آنلاین/آفلاین — بدون هیچ درخواست شبکه‌ای */
    const chip = $('#net-chip'), chipText = $('#net-chip-text');
    function netChip() {
      if (!chip) return;
      const off = !navigator.onLine;
      chip.classList.toggle('off', off);
      chip.classList.toggle('hidden', !off);
      if (chipText) chipText.textContent = off ? 'حالت آفلاین — همه‌چیز محلی است' : 'آنلاین';
    }
    netChip();
    window.addEventListener('online', netChip);
    window.addEventListener('offline', netChip);

    window.addEventListener('hashchange', route);
    window.addEventListener('beforeunload', () => { try { Editor.flush && Editor.flush(); } catch (_) {} });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshCounts(); });
  }

  async function saveQuickNote() {
    const ta = $('#quick-note');
    const text = ta.value.trim();
    if (!text) { U.toast('چیزی برای ذخیره نوشته نشده', 'err'); return; }
    const folders = await DB.getAll('folders');
    const quick = folders.find(f => f.quick) || folders[0];
    const now = new Date().toISOString();
    const firstLine = text.split('\n')[0].slice(0, 60);
    const html = '<p>' + U.esc(text).replace(/\n/g, '<br>') + '</p>';
    await DB.put('notes', {
      id: U.uid(), title: firstLine, content: html, plainText: text,
      folderId: quick ? quick.id : null, tags: [], color: '', pinned: false,
      archived: false, deleted: false, deletedAt: null, parentId: null, templateId: null,
      createdAt: now, updatedAt: now
    });
    ta.value = '';
    U.toast('یادداشت سریع ذخیره شد ✓', 'ok');
    refreshCounts();
    if (state.view === 'dashboard') renderDashboard();
  }

  function fillShortcuts() {
    const rows = [
      ['Ctrl + K', 'پالت فرمان: جستجو و پرش سریع'],
      ['Ctrl + Alt + N', 'یادداشت جدید'],
      ['Ctrl + S', 'ذخیره فوری (در ویرایشگر)'],
      ['Ctrl + B / I / U', 'ضخیم / مورب / زیرخط'],
      ['Ctrl + P', 'چاپ و ذخیره PDF (در ویرایشگر)'],
      ['# و ## و ### در ابتدای خط', 'قلم‌بندی خودکار عنوان'],
      ['- و 1. و > در ابتدای خط', 'فهرست، شماره‌گذاری و نقل‌قول'],
      ['Esc', 'بستن پنجره‌ها و پنل‌ها']
    ];
    $('#shortcuts-list').innerHTML = rows.map(r =>
      '<div class="shortcut-row"><kbd>' + U.esc(r[0]) + '</kbd><span>' + U.esc(r[1]) + '</span></div>').join('');
  }

  /* ===== پاک‌سازی خودکار سطل بازیافت (بعد از ۳۰ روز) ===== */
  async function purgeOldTrash() {
    try {
      const notes = await DB.getAll('notes');
      const cutoff = Date.now() - 30 * 24 * 3600 * 1000;
      const expired = notes.filter(n => n.deleted && n.deletedAt && new Date(n.deletedAt).getTime() < cutoff);
      if (!expired.length) return;
      const allAtts = await DB.getAll('attachments');
      const allHist = await DB.getAll('noteHistory');
      for (const note of expired) {
        for (const k of notes.filter(x => x.parentId === note.id)) await DB.del('notes', k.id);
        for (const a of allAtts) if (a.noteId === note.id) await DB.del('attachments', a.id);
        for (const h of allHist) if (h.noteId === note.id) await DB.del('noteHistory', h.id);
        await DB.del('notes', note.id);
      }
      U.toast(U.faNum(expired.length) + ' یادداشت منقضی (بیش از ۳۰ روز) از سطل بازیافت پاک شد', 'ok');
      refreshCounts();
    } catch (_) { /* بی‌صدا */ }
  }

  /* ===== بوت ===== */
  async function boot() {
    try {
      await DB.open();
    } catch (e) {
      document.body.innerHTML = '<div style="padding:40px;font-family:sans-serif;text-align:center"><h2>خطا در باز کردن پایگاه داده</h2><p>حالت ناشناس مرورگر (Incognito) اجازه ذخیره‌سازی نمی‌دهد. لطفاً در حالت عادی باز کنید.</p></div>';
      return;
    }
    await Settings.init();
    try { await seedIfNeeded(); } catch (e) { console.error('seed', e); }
    purgeOldTrash();
    Vault.bind();
    bindShell();
    fillShortcuts();
    if (window.Sidebar) Sidebar.init();
    if (!location.hash) location.hash = '#/dashboard';
    await route();
    refreshCounts();

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(err => console.warn('SW register failed:', err));
    }
    const q = new URLSearchParams(location.search);
    if (q.get('new') === '1') openEditor(null);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  return {
    state, go, route, openEditor, pickFolder, back, refreshCounts,
    clearAllData, closeDrawer, bindTaskRows: (b) => (window.App_bindTaskRows || bindTaskRows)(b)
  };
})();
window.App = App;
