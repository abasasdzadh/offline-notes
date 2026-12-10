/* palette.js — پالت فرمان (Ctrl+K): جستجوی سریع یادداشت‌ها + اجرای فرمان‌ها و پرش به بخش‌ها */
'use strict';
window.Palette = (() => {
  const $ = U.$;
  let box = null;      /* overlay */
  let input = null;
  let listEl = null;
  let items = [];      /* آیتم‌های قابل انتخاب جاری */
  let cursor = 0;
  let openState = false;

  /* ---------- ساخت آیتم‌ها ---------- */
  function score(text, q) {
    if (!text) return -1;
    const t = text.toLowerCase();
    const i = t.indexOf(q);
    if (i === -1) return -1;
    return 100 - Math.min(i, 40) + (t.startsWith(q) ? 25 : 0);
  }

  function commandItems() {
    const cmds = [
      { icon: 'plus', label: 'یادداشت جدید', hint: 'Ctrl+Alt+N', run: () => App.openEditor(null) },
      { icon: 'search', label: 'جستجوی پیشرفته', hint: '', run: () => App.go('search') },
      { icon: 'calendar', label: 'تقویم و کارها', hint: '', run: () => App.go('calendar') },
      { icon: 'grid', label: 'داشبورد', hint: '', run: () => App.go('dashboard') },
      { icon: 'book', label: 'همه یادداشت‌ها', hint: '', run: () => App.go('all') },
      { icon: 'star', label: 'علاقه‌مندی‌ها', hint: '', run: () => App.go('favorites') },
      { icon: 'archive', label: 'بایگانی', hint: '', run: () => App.go('archive') },
      { icon: 'trash', label: 'سطل بازیافت', hint: '', run: () => App.go('trash') },
      { icon: 'puzzle', label: 'قالب‌ها', hint: '', run: () => App.go('templates') },
      { icon: 'lock', label: 'گاوصندوق رمزها', hint: '', run: () => App.go('vault') },
      { icon: 'settings', label: 'تنظیمات', hint: '', run: () => App.go('settings') },
      { icon: 'download', label: 'پشتیبان‌گیری', hint: '', run: () => App.go('settings/backup') },
      { icon: 'sun', label: 'تغییر پوسته', hint: '', run: () => cycleTheme() },
      { icon: 'book', label: 'راهنمای نصب و استفاده', hint: '', run: () => window.open('./guide.html', '_blank', 'noopener') }
    ];
    if (window.Vault && Vault.locked && !Vault.locked()) {
      cmds.push({ icon: 'lock', label: 'قفل‌کردن گاوصندوق', hint: '', run: () => { try { Vault.lock(); } catch (_) {} U.toast('گاوصندوق قفل شد', 'ok'); } });
    }
    return cmds;
  }

  function cycleTheme() {
    const order = ['dark', 'light', 'sepia', 'midnight'];
    const cur = document.documentElement.dataset.theme || 'dark';
    const next = order[(order.indexOf(cur) + 1) % order.length];
    Settings.set('theme', next);
    U.toast('پوسته: ' + ({ dark: 'مشکی و سفید', light: 'روشن', sepia: 'کاغذی', midnight: 'نیمه‌شب' }[next]), 'ok');
  }

  async function buildItems(q) {
    q = (q || '').trim().toLowerCase();
    const out = [];
    const cmds = commandItems();

    if (!q) {
      out.push({ group: 'فرمان‌های سریع', items: cmds.slice(0, 6) });
      try {
        const notes = (await DB.getAll('notes'))
          .filter(n => !n.deleted && !n.archived)
          .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '')).slice(0, 5);
        if (notes.length) out.push({ group: 'آخرین یادداشت‌ها', items: notes.map(n => noteItem(n)) });
        const folders = await DB.getAll('folders');
        if (folders.length) out.push({ group: 'پوشه‌ها', items: folders.slice(0, 4).map(f => folderItem(f)) });
      } catch (_) {}
      return out;
    }

    /* جستجو در فرمان‌ها */
    const hitCmds = [];
    for (const c of cmds) { const s = score(c.label, q); if (s > -1) hitCmds.push({ s, c }); }
    if (hitCmds.length) out.push({ group: 'فرمان‌ها', items: hitCmds.sort((a, b) => b.s - a.s).map(x => x.c) });

    /* جستجو در پوشه‌ها */
    try {
      const folders = await DB.getAll('folders');
      const hits = folders.map(f => ({ s: score(f.name, q), f })).filter(x => x.s > -1).sort((a, b) => b.s - a.s);
      if (hits.length) out.push({ group: 'پوشه‌ها', items: hits.slice(0, 4).map(x => folderItem(x.f)) });

      /* جستجو در یادداشت‌ها */
      const notes = (await DB.getAll('notes')).filter(n => !n.deleted && !n.archived);
      const hitsN = [];
      for (const n of notes) {
        let s = score(n.title, q);
        const bodyHit = s < 0 && n.plainText && n.plainText.toLowerCase().indexOf(q) !== -1;
        if (bodyHit) s = 30;
        if (s > -1) hitsN.push({ s, n });
      }
      hitsN.sort((a, b) => b.s - a.s);
      if (hitsN.length) out.push({ group: 'یادداشت‌ها', items: hitsN.slice(0, 8).map(x => noteItem(x.n)) });
    } catch (_) {}
    return out;
  }

  function noteItem(n) {
    return {
      icon: 'note', label: n.title || 'بی‌عنوان', hint: U.relTime(n.updatedAt),
      run: () => App.go('note/' + n.id)
    };
  }
  function folderItem(f) {
    return { icon: f.icon || 'folder', label: f.name, hint: '', run: () => App.go('folder/' + f.id) };
  }

  /* ---------- رندر ---------- */
  function flat(groups) {
    const arr = [];
    for (const g of groups) for (const it of g.items) arr.push(it);
    return arr;
  }

  async function render() {
    const groups = await buildItems(input.value);
    items = flat(groups);
    cursor = Math.min(cursor, Math.max(0, items.length - 1));
    let html = '';
    let idx = 0;
    for (const g of groups) {
      html += '<div class="palette-group">' + U.esc(g.group) + '</div>';
      for (const it of g.items) {
        html += '<button type="button" class="palette-item' + (idx === cursor ? ' on' : '') + '" data-idx="' + idx + '">' +
          '<svg class="ic"><use href="#i-' + U.esc(it.icon) + '"/></svg>' +
          '<span class="pi-label">' + U.esc(it.label) + '</span>' +
          (it.hint ? '<span class="pi-hint">' + U.esc(it.hint) + '</span>' : '') +
          '</button>';
        idx++;
      }
    }
    listEl.innerHTML = html || '<div class="palette-empty">نتیجه‌ای پیدا نشد — عبارت دیگری بنویسید.</div>';
    listEl.querySelectorAll('.palette-item').forEach(btn => {
      btn.onclick = () => { choose(Number(btn.dataset.idx)); };
    });
    const on = listEl.querySelector('.palette-item.on');
    if (on) on.scrollIntoView({ block: 'nearest' });
  }

  function choose(i) {
    const it = items[i];
    if (!it) return;
    close();
    try { it.run(); } catch (e) { console.error(e); }
  }

  function move(d) {
    if (!items.length) return;
    cursor = (cursor + d + items.length) % items.length;
    listEl.querySelectorAll('.palette-item').forEach(el => el.classList.toggle('on', Number(el.dataset.idx) === cursor));
    const on = listEl.querySelector('.palette-item.on');
    if (on) on.scrollIntoView({ block: 'nearest' });
  }

  function ensureDom() {
    if (box) return;
    box = document.createElement('div');
    box.className = 'palette-overlay hidden';
    box.innerHTML =
      '<div class="palette-box" role="dialog" aria-label="پالت فرمان">' +
        '<div class="palette-input-wrap">' +
          '<svg class="ic"><use href="#i-search"/></svg>' +
          '<input id="palette-input" type="text" placeholder="جستجوی یادداشت یا اجرای فرمان…" autocomplete="off" spellcheck="false">' +
          '<span class="palette-kbd">Esc</span>' +
        '</div>' +
        '<div class="palette-list" id="palette-list"></div>' +
        '<div class="palette-foot"><span>↑↓ حرکت</span><span>Enter اجرا</span><span>Esc بستن</span></div>' +
      '</div>';
    document.body.appendChild(box);
    input = box.querySelector('#palette-input');
    listEl = box.querySelector('#palette-list');

    box.addEventListener('mousedown', e => { if (e.target === box) close(); });
    input.addEventListener('input', () => { cursor = 0; render(); });
    input.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
      else if (e.key === 'Enter') { e.preventDefault(); choose(cursor); }
      else if (e.key === 'Escape') { e.preventDefault(); close(); }
    });
  }

  function open() {
    ensureDom();
    openState = true;
    box.classList.remove('hidden');
    input.value = '';
    cursor = 0;
    render();
    setTimeout(() => input.focus(), 30);
  }
  function close() {
    openState = false;
    if (box) box.classList.add('hidden');
  }
  const isOpen = () => openState;

  return { open, close, isOpen };
})();
