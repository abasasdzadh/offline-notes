/* calendar.js — تقویم و کارها: نمای ماه، پنل روز، «امروز»، «آینده» و یادآور محلی */
'use strict';
const Calendar = (() => {
  const $ = U.$, $$ = U.$$;

  /* ================= وضعیت ماژول ================= */
  const state = { tab: 'month', mode: 'j', y: null, m: null, selectedIso: null };
  let bound = false;           // اتصال یک‌باره رویدادهای ثابت
  let hintDone = false;        // متن راهنما (درج پویا؛ index.html دست‌نخورده می‌ماند)
  let pendingModeSync = true;  // همگام‌سازی تقویم با تنظیمات، هنگام باز شدن نما
  let timerId = null;          // تایمر یادآور (هر ۳۰ ثانیه)
  let memoDirty = false;       // یادداشت روز در حال ویرایشِ ذخیره‌نشده
  let memoRecord = null;       // رکورد «یادداشت روز» برای روز انتخاب‌شده
  const fired = new Set();     // کلیدهای یادآورِ ارسال‌شده (فقط در حافظه)

  const normMode = () => (window.Settings && Settings.calendar() === 'gregorian') ? 'g' : 'j';
  const nowISO = () => new Date().toISOString();
  const byTime = (a, b) => {
    const ta = a.time || '99:99', tb = b.time || '99:99';
    return ta < tb ? -1 : (ta > tb ? 1 : 0);
  };

  /* هنگام تغییر مسیر، تقویم دوباره با تنظیمات همگام می‌شود
     (تغییر محلی با #cal-toggle فقط تا خروج از نما معتبر است) */
  window.addEventListener('hashchange', () => { pendingModeSync = true; });

  /* ================= متن راهنمای پویا ================= */
  function ensureHint() {
    if (hintDone) return;
    const view = $('#view-calendar');
    if (!view) return;
    const el = document.createElement('div');
    el.className = 'hint cal-hint';
    el.textContent = 'یادآور فقط وقتی برنامه باز است کار می‌کند.';
    const tabs = view.querySelector('.cal-tabs');
    if (tabs && tabs.parentNode) tabs.parentNode.insertBefore(el, tabs.nextSibling);
    else view.appendChild(el);
    hintDone = true;
  }

  /* ================= اتصال یک‌باره ================= */
  function bindOnce() {
    if (bound) return;
    const view = $('#view-calendar');
    if (!view) return;
    bound = true;

    view.querySelectorAll('.tab[data-caltab]').forEach(b => {
      b.addEventListener('click', () => setTab(b.dataset.caltab));
    });

    const prev = $('#cal-prev'), next = $('#cal-next');
    if (prev) prev.addEventListener('click', () => {
      const p = Jalali.shiftMonth(state.y, state.m, -1);
      state.y = p.y; state.m = p.m;
      renderMonth();
    });
    if (next) next.addEventListener('click', () => {
      const p = Jalali.shiftMonth(state.y, state.m, 1);
      state.y = p.y; state.m = p.m;
      renderMonth();
    });

    const todayBtn = $('#cal-today');
    if (todayBtn) todayBtn.addEventListener('click', async () => {
      const p = Jalali.nowParts(state.mode);
      state.y = p.y; state.m = p.m;
      await renderMonth();
      await selectDay(Jalali.todayISO());
    });

    const toggle = $('#cal-toggle');
    if (toggle) toggle.addEventListener('click', () => {
      /* فقط برای همین نما — در تنظیمات ذخیره نمی‌شود */
      state.mode = state.mode === 'j' ? 'g' : 'j';
      const p = Jalali.nowParts(state.mode);
      state.y = p.y; state.m = p.m;
      closeDayPanel();
      updateToggleLabel();
      renderMonth();
    });

    const closeBtn = $('#cal-day-close');
    if (closeBtn) closeBtn.addEventListener('click', closeDayPanel);

    const addBtn = $('#task-add'), inp = $('#task-input');
    if (addBtn) addBtn.addEventListener('click', addTask);
    if (inp) inp.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); addTask(); }
    });

    const memoSave = $('#cal-memo-save'), memoEl = $('#cal-memo');
    if (memoSave) memoSave.addEventListener('click', saveMemo);
    if (memoEl) memoEl.addEventListener('input', () => { memoDirty = true; });

    const remind = $('#cal-remind-toggle');
    if (remind) {
      remind.title = 'یادآور فقط وقتی برنامه باز است کار می‌کند.';
      remind.addEventListener('click', toggleReminder);
    }
  }

  /* ================= رندر اصلی (فراخوان توسط مسیریاب) ================= */
  async function render() {
    if (pendingModeSync) {
      pendingModeSync = false;
      const nm = normMode();
      if (nm !== state.mode) {
        state.mode = nm;
        const p = Jalali.nowParts(nm);
        state.y = p.y; state.m = p.m;
        state.selectedIso = null;
        memoDirty = false;
      }
    }
    if (state.y == null || state.m == null) {
      const p = Jalali.nowParts(state.mode);
      state.y = p.y; state.m = p.m;
    }

    ensureHint();
    bindOnce();

    $$('#view-calendar .tab[data-caltab]').forEach(b =>
      b.classList.toggle('active', b.dataset.caltab === state.tab));
    const panes = { month: $('#cal-pane-month'), today: $('#cal-pane-today'), upcoming: $('#cal-pane-upcoming') };
    Object.entries(panes).forEach(([k, el]) => { if (el) el.classList.toggle('hidden', k !== state.tab); });
    if (state.tab !== 'month') {
      const p = $('#cal-day');
      if (p) p.classList.add('hidden');
    }

    updateToggleLabel();
    await updateRemindUI();
    await renderPane();
  }

  function setTab(t) {
    if (!['month', 'today', 'upcoming'].includes(t)) return;
    state.tab = t;
    $$('#view-calendar .tab[data-caltab]').forEach(b =>
      b.classList.toggle('active', b.dataset.caltab === t));
    const panes = { month: $('#cal-pane-month'), today: $('#cal-pane-today'), upcoming: $('#cal-pane-upcoming') };
    Object.entries(panes).forEach(([k, el]) => { if (el) el.classList.toggle('hidden', k !== t); });
    if (t !== 'month') closeDayPanel();
    renderPane();
  }

  async function renderPane() {
    if (state.tab === 'month') {
      await renderMonth();
      if (state.selectedIso) await renderDayPanel(state.selectedIso);
    } else if (state.tab === 'today') {
      await renderToday();
    } else {
      await renderUpcoming();
    }
  }

  /* پس از هر تغییر داده: بازسازی نمای جاری + شمارنده‌های داشبورد */
  async function refreshAfterChange() {
    await renderPane();
    if (window.App && App.refreshCounts) App.refreshCounts();
  }

  /* ================= نمای ماه ================= */
  function updateToggleLabel() {
    const btn = $('#cal-toggle');
    if (btn) btn.textContent = state.mode === 'j' ? 'شمسی' : 'میلادی';
  }

  async function renderMonth() {
    const titleEl = $('#cal-title'), wd = $('#cal-weekdays'), grid = $('#cal-grid');
    if (!titleEl || !wd || !grid) return;

    titleEl.textContent = Jalali.monthTitle(state.y, state.m, state.mode);
    wd.innerHTML = Jalali.weekDaysShort.map(d => '<div class="cal-wd">' + d + '</div>').join('');

    let all = [];
    try { all = await DB.getAll('tasks'); } catch (_) { all = []; }
    const count = {};
    all.forEach(t => {
      if (t && t.kind === 'task' && t.date) count[t.date] = (count[t.date] || 0) + 1;
    });

    const cells = Jalali.monthGrid(state.y, state.m, state.mode);
    grid.innerHTML = cells.map(c => {
      const [gy, gm, gd] = c.iso.split('-').map(Number);
      const dayNum = state.mode === 'j' ? Jalali.toJ(gy, gm, gd).jd : c.d;
      let dots = '';
      const n = Math.min(count[c.iso] || 0, 3);
      for (let i = 0; i < n; i++) dots += '<i class="cal-dot"></i>';
      const cls = 'cal-cell' +
        (c.inMonth ? ' inMonth' : '') +
        (c.isToday ? ' today' : '') +
        (c.iso === state.selectedIso ? ' selected' : '');
      return '<button type="button" class="' + cls + '" data-iso="' + c.iso + '">' +
        '<span class="cal-d">' + U.faNum(dayNum) + '</span>' + dots + '</button>';
    }).join('');

    grid.querySelectorAll('.cal-cell').forEach(btn => {
      btn.addEventListener('click', () => selectDay(btn.dataset.iso));
    });
  }

  async function selectDay(iso) {
    if (!Jalali.isDayISO(iso)) return;
    state.selectedIso = iso;
    memoDirty = false;
    const grid = $('#cal-grid');
    if (grid) {
      grid.querySelectorAll('.cal-cell.selected').forEach(el => el.classList.remove('selected'));
      const btn = grid.querySelector('.cal-cell[data-iso="' + iso + '"]');
      if (btn) btn.classList.add('selected');
    }
    await renderDayPanel(iso);
  }

  /* ================= پنل روز ================= */
  function taskRowHtml(t) {
    return '<div class="task-row cal-task-row' + (t.done ? ' done' : '') + '" data-id="' + U.esc(t.id) + '">' +
      '<button type="button" class="task-check" data-act="toggle" title="انجام شد">' + (t.done ? Ico('check') : '') + '</button>' +
      '<span class="task-title">' + U.esc(t.title) + '</span>' +
      (t.time ? '<span class="task-time">' + U.esc(U.faNum(t.time)) + '</span>' : '') +
      '<span class="cal-task-acts">' +
        '<button type="button" class="icon-btn sm" data-act="move" title="تغییر تاریخ">' + Ico('edit') + '</button>' +
        '<button type="button" class="icon-btn sm" data-act="del" title="حذف">' + Ico('trash') + '</button>' +
      '</span>' +
      '</div>';
  }

  /* اتصال غنی‌تر از داشبورد: تیک، تغییر تاریخ و حذف */
  function bindTaskRows(box) {
    if (!box) return;
    box.querySelectorAll('.task-row[data-id]').forEach(row => {
      const id = row.dataset.id;
      row.querySelectorAll('[data-act]').forEach(btn => {
        btn.addEventListener('click', async e => {
          e.stopPropagation();
          const act = btn.dataset.act;
          const t = await DB.get('tasks', id);
          if (!t) return;
          if (act === 'toggle') {
            t.done = !t.done;
            t.doneAt = t.done ? nowISO() : null;
            t.updatedAt = nowISO();
            await DB.put('tasks', t);
            await refreshAfterChange();
          } else if (act === 'move') {
            moveDialog(t);
          } else if (act === 'del') {
            const ok = await U.confirmDlg({
              title: 'حذف کار',
              text: 'کار «' + U.esc(t.title) + '» حذف شود؟ این کار بازگشت‌پذیر نیست.',
              confirmText: 'حذف', danger: true
            });
            if (!ok) return;
            await DB.del('tasks', id);
            U.toast('کار حذف شد', 'ok');
            await refreshAfterChange();
          }
        });
      });
    });
  }

  function moveDialog(t) {
    const m = U.modal(
      '<div class="modal-title">تغییر تاریخ کار</div>' +
      '<div class="modal-body"><label class="lbl">تاریخ جدید</label>' +
      '<input type="date" class="input" id="_cal-move" value="' + U.esc(t.date || '') + '"></div>' +
      '<div class="modal-actions">' +
        '<button type="button" class="btn" data-act="cancel">انصراف</button>' +
        '<button type="button" class="btn btn-primary" data-act="ok">انتقال</button>' +
      '</div>'
    );
    const inp = m.el.querySelector('#_cal-move');
    const cancel = m.el.querySelector('[data-act=cancel]');
    if (cancel) cancel.addEventListener('click', () => m.close());
    const ok = m.el.querySelector('[data-act=ok]');
    if (ok) ok.addEventListener('click', async () => {
      const v = inp ? inp.value : '';
      if (!Jalali.isDayISO(v)) { U.toast('تاریخ معتبری انتخاب کنید', 'err'); return; }
      t.date = v;
      t.updatedAt = nowISO();
      await DB.put('tasks', t);
      m.close();
      U.toast('به روز جدید منتقل شد', 'ok');
      await refreshAfterChange();
    });
    setTimeout(() => { if (inp) inp.focus(); }, 60);
  }

  async function renderDayPanel(iso) {
    const panel = $('#cal-day');
    if (!panel) return;
    panel.classList.remove('hidden');
    const titleEl = $('#cal-day-title');
    if (titleEl) titleEl.textContent = Jalali.fmtLong(iso);

    let all = [];
    try { all = await DB.getAll('tasks'); } catch (_) { all = []; }
    const dayTasks = all.filter(t => t.kind === 'task' && t.date === iso).sort(byTime);
    memoRecord = all.find(t => t.kind === 'memo' && t.date === iso) || null;

    const box = $('#cal-tasks');
    if (box) {
      box.innerHTML = dayTasks.length
        ? dayTasks.map(taskRowHtml).join('')
        : '<div class="mini-empty">کاری برای این روز ثبت نشده.</div>';
      bindTaskRows(box);
    }

    const memoEl = $('#cal-memo');
    if (memoEl && !memoDirty) memoEl.value = memoRecord ? (memoRecord.memoText || '') : '';
  }

  async function addTask() {
    const iso = state.selectedIso;
    if (!iso) { U.toast('اول یک روز را از تقویم انتخاب کنید', 'err'); return; }
    const inp = $('#task-input');
    const title = inp ? (inp.value || '').trim() : '';
    if (!title) { U.toast('عنوان کار را بنویسید', 'err'); if (inp) inp.focus(); return; }
    const timeEl = $('#task-time');
    const time = timeEl && timeEl.value ? timeEl.value : null;
    const now = nowISO();
    await DB.put('tasks', {
      id: U.uid(), title, done: false, date: iso, time,
      note: '', kind: 'task', noteId: null, createdAt: now, updatedAt: now
    });
    if (inp) inp.value = '';
    if (timeEl) timeEl.value = '';
    if (inp) inp.focus();
    U.toast('کار افزوده شد ✓', 'ok');
    await refreshAfterChange();
  }

  async function saveMemo() {
    const iso = state.selectedIso;
    const ta = $('#cal-memo');
    if (!iso || !ta) return;
    const text = (ta.value || '').trim();
    if (!text && !memoRecord) { U.toast('چیزی برای ذخیره نوشته نشده', 'err'); return; }
    const now = nowISO();
    const id = memoRecord ? memoRecord.id : U.uid();
    await DB.put('tasks', {
      id,
      kind: 'memo', title: 'یادداشت روز', date: iso, memoText: text,
      done: true, time: null, note: '', noteId: null,
      createdAt: memoRecord ? (memoRecord.createdAt || now) : now, updatedAt: now
    });
    memoDirty = false;
    memoRecord = await DB.get('tasks', id);
    U.toast('ذخیره شد', 'ok');
  }

  function closeDayPanel() {
    state.selectedIso = null;
    memoDirty = false;
    const panel = $('#cal-day');
    if (panel) panel.classList.add('hidden');
    $$('#cal-grid .cal-cell.selected').forEach(el => el.classList.remove('selected'));
  }

  /* ================= زبانه «امروز» ================= */
  async function renderToday() {
    const titleEl = $('#cal-today-title'), box = $('#cal-today-list');
    if (!box) return;
    const today = Jalali.todayISO();
    if (titleEl) titleEl.textContent = Jalali.fmtLong(today);

    let all = [];
    try { all = await DB.getAll('tasks'); } catch (_) { all = []; }
    const tasks = all.filter(t => t.kind === 'task' && t.date === today).sort(byTime);
    const memo = all.find(t => t.kind === 'memo' && t.date === today);

    let html = tasks.length
      ? tasks.map(taskRowHtml).join('')
      : '<div class="mini-empty">کاری برای امروز ثبت نشده — از نمای ماه اضافه کنید.</div>';
    if (memo) {
      const txt = (memo.memoText || '').trim();
      html += '<div class="cal-memo-line" data-goday="' + today + '" title="رفتن به این روز در نمای ماه">' + Ico('edit') + ' ' +
        (txt ? U.esc(U.snippet(txt, 90)) + ' — ' : '') +
        'یادداشت امروز را در نمای ماه ویرایش کنید</div>';
    }
    box.innerHTML = html;
    bindTaskRows(box);
    box.querySelectorAll('[data-goday]').forEach(el => {
      el.addEventListener('click', () => gotoDay(el.dataset.goday));
    });
  }

  /* ================= زبانه «آینده» ================= */
  async function renderUpcoming() {
    const box = $('#cal-upcoming-list');
    if (!box) return;
    const today = Jalali.todayISO();

    let all = [];
    try { all = await DB.getAll('tasks'); } catch (_) { all = []; }
    const open = all.filter(t => t.kind === 'task' && t.date && !t.done);
    const overdue = open.filter(t => t.date < today).sort(byTime);
    const groups = [];
    for (let i = 1; i <= 14; i++) {
      const iso = Jalali.addDays(today, i);
      const list = open.filter(t => t.date === iso).sort(byTime);
      if (list.length) groups.push({ iso, list });
    }

    let html = '';
    if (overdue.length) {
      html += '<div class="cal-group"><div class="cal-group-head overdue">' + Ico('alert') + ' عقب‌افتاده</div>' +
        overdue.map(taskRowHtml).join('') + '</div>';
    }
    html += groups.map(g =>
      '<div class="cal-group">' +
        '<button type="button" class="cal-group-head" data-goday="' + g.iso + '" title="رفتن به این روز">' +
          U.esc(Jalali.fmt(g.iso)) +
        '</button>' + g.list.map(taskRowHtml).join('') +
      '</div>'
    ).join('');

    box.innerHTML = html || '<div class="mini-empty">در ۱۴ روز آینده کاری ثبت نشده است.</div>';
    bindTaskRows(box);
    box.querySelectorAll('[data-goday]').forEach(el => {
      el.addEventListener('click', () => gotoDay(el.dataset.goday));
    });
  }

  /* ================= پرش به یک روز ================= */
  async function gotoDay(iso) {
    if (!Jalali.isDayISO(iso)) return;
    const [gy, gm, gd] = iso.split('-').map(Number);
    state.tab = 'month';
    if (state.mode === 'j') {
      const j = Jalali.toJ(gy, gm, gd);
      state.y = j.jy; state.m = j.jm;
    } else {
      state.y = gy; state.m = gm;
    }
    state.selectedIso = iso;
    memoDirty = false;
    await render();
    const panel = $('#cal-day');
    if (panel && !panel.classList.contains('hidden')) {
      panel.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    const inp = $('#task-input');
    if (inp) inp.focus();
  }

  /* ================= یادآور (فقط حین باز بودن برنامه) ================= */
  function askPermission() {
    return new Promise(res => {
      try {
        const r = Notification.requestPermission(v => { if (v) res(v); });
        if (r && typeof r.then === 'function') r.then(v => res(v));
      } catch (_) { res('denied'); }
    });
  }

  function checkReminders() {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const now = new Date();
    const today = Jalali.todayISO();
    DB.getAll('tasks').then(all => {
      (all || []).forEach(t => {
        if (!t || t.kind !== 'task' || t.done || t.date !== today || !t.time) return;
        const key = t.id + '@' + t.date + 'T' + t.time;
        if (fired.has(key)) return;
        const due = new Date(t.date + 'T' + t.time + ':00');
        if (isNaN(due.getTime())) return;
        if (now >= due) {
          fired.add(key);
          try { new Notification('دفترچه آفلاین', { body: t.title || 'یادآور کار' }); } catch (_) {}
        }
      });
    }).catch(() => {});
  }

  function startTimer() {
    if (timerId) return;
    timerId = setInterval(checkReminders, 30000);
    checkReminders();
  }
  function stopTimer() {
    if (timerId) { clearInterval(timerId); timerId = null; }
  }

  async function updateRemindUI() {
    const btn = $('#cal-remind-toggle');
    if (!btn) return;
    const on = !!(await DB.getSetting('reminders', false));
    btn.innerHTML = Ico('bell') + ' یادآور: ' + (on ? 'روشن' : 'خاموش');
    if (on) startTimer(); else stopTimer();
  }

  async function toggleReminder() {
    const on = !!(await DB.getSetting('reminders', false));
    if (!on) {
      if (!('Notification' in window)) { U.toast('مرورگر شما از اعلان پشتیبانی نمی‌کند', 'err'); return; }
      let perm = Notification.permission;
      if (perm === 'default') perm = await askPermission();
      if (perm === 'granted') {
        await DB.setSetting('reminders', true);
        startTimer();
        await updateRemindUI();
        U.toast('یادآور روشن شد', 'ok');
      } else {
        U.toast('اجازه اعلان داده نشد', 'err');
      }
    } else {
      await DB.setSetting('reminders', false);
      stopTimer();
      await updateRemindUI();
      U.toast('یادآور خاموش شد');
    }
  }

  /* شروع تایمر پس از بارگذاری، اگر یادآور از قبل فعال باشد */
  window.addEventListener('load', () => {
    setTimeout(() => {
      DB.getSetting('reminders', false).then(on => { if (on) startTimer(); }).catch(() => {});
    }, 2500);
  });

  return { render, gotoDay, state };
})();
window.Calendar = Calendar;
