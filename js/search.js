/* search.js — جستجوی کامل آفلاین: متن/عنوان/پوشه/برچسب + فیلتر پوشه، برچسب، سنجاق و بازه تاریخ + هایلایت نتیجه */
'use strict';

window.Search = (() => {
  const { $, esc, faNum } = U;

  const state = { bound: false };
  let seq = 0;
  let debounced = null;

  /* ---------- اتصال رویدادها (فقط یک‌بار) ---------- */

  function bindOnce() {
    if (state.bound) return;
    state.bound = true;

    const inp = $('#search-input');
    if (inp) {
      debounced = U.debounce(() => run(), 250);
      inp.addEventListener('input', () => debounced());
      inp.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); debounced.now(); }
      });
    }

    ['#search-folder', '#search-tag', '#search-datefield', '#search-from', '#search-to', '#search-pinned', '#search-sort']
      .forEach(s => {
        const el = $(s);
        if (el) el.addEventListener('change', () => run());
      });

    const res = $('#search-results');
    if (res) res.addEventListener('click', e => {
      const item = e.target.closest('.note-item');
      if (item && item.dataset.id) App.openEditor(item.dataset.id);
    });
  }

  /* ---------- پر کردن فیلترها ---------- */

  function fillSelect(selector, items, firstLabel) {
    const el = $(selector);
    if (!el) return;
    const cur = el.value;
    el.innerHTML = '<option value="">' + esc(firstLabel) + '</option>' +
      items.map(o => '<option value="' + esc(o.v) + '">' + esc(o.t) + '</option>').join('');
    if (cur && Array.from(el.options).some(o => o.value === cur)) el.value = cur;
  }

  async function render(prefill) {
    const mySeq = ++seq;
    bindOnce();

    const folders = await DB.getAll('folders');
    const tags = await DB.getAll('tags');
    if (mySeq !== seq) return;

    fillSelect('#search-folder',
      folders.slice().sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0))
        .map(f => ({ v: f.id, t: f.name })),
      'همه پوشه‌ها');

    fillSelect('#search-tag',
      tags.map(t => ({ v: t.name, t: t.name }))
        .sort((a, b) => String(a.t).localeCompare(String(b.t), 'fa')),
      'همه برچسب‌ها');

    const inp = $('#search-input');
    if (prefill && inp) inp.value = String(prefill);
    run();
  }

  /* ---------- اجرای جستجو ---------- */

  async function run() {
    const mySeq = ++seq;

    const inp = $('#search-input');
    const q = ((inp && inp.value) || '').trim();
    const ql = q.toLowerCase();

    const [notes, folders] = await Promise.all([DB.getAll('notes'), DB.getAll('folders')]);
    if (mySeq !== seq) return;
    const fmap = new Map(folders.map(f => [f.id, f]));

    const folderSel = $('#search-folder');
    const tagSel = $('#search-tag');
    const pinnedChk = $('#search-pinned');
    const dateField = $('#search-datefield');
    const fromEl = $('#search-from');
    const toEl = $('#search-to');
    const sortEl = $('#search-sort');

    const fFilter = folderSel ? folderSel.value : '';
    const tagFilter = tagSel ? tagSel.value : '';
    const onlyPinned = !!(pinnedChk && pinnedChk.checked);
    const field = (dateField && dateField.value === 'createdAt') ? 'createdAt' : 'updatedAt';
    const from = fromEl ? fromEl.value : '';
    const to = toEl ? toEl.value : '';
    const sortMode = sortEl ? sortEl.value : 'updated-desc';

    let list = notes.filter(n => {
      if (n.deleted) return false;
      if (fFilter && n.folderId !== fFilter) return false;
      if (tagFilter && !(Array.isArray(n.tags) && n.tags.includes(tagFilter))) return false;
      if (onlyPinned && !n.pinned) return false;
      if (from || to) {
        const nd = String(n[field] || '').slice(0, 10);
        if (from && nd < from) return false;
        if (to && nd > to) return false;
      }
      if (ql) {
        const f = n.folderId ? fmap.get(n.folderId) : null;
        const hay = ((n.title || '') + '\n' + (n.plainText || '') + '\n' +
          (Array.isArray(n.tags) ? n.tags.join(' ') : '') + '\n' + (f ? f.name || '' : '')).toLowerCase();
        if (!hay.includes(ql)) return false;
      }
      return true;
    });

    if (sortMode === 'created-desc') {
      list.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    } else if (sortMode === 'title') {
      list.sort((a, b) => String(a.title || '').localeCompare(String(b.title || ''), 'fa'));
    } else {
      list.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
    }
    list = list.slice(0, ql ? 200 : 60);

    const box = $('#search-results');
    if (box) box.innerHTML = list.map(n => rowHtml(n, ql, fmap)).join('');

    const cnt = $('#search-count');
    if (cnt) cnt.textContent = q ? faNum(list.length) + ' نتیجه برای «' + q + '»' : '';

    const emp = $('#search-empty');
    if (emp) emp.classList.toggle('hidden', !(q && list.length === 0));
  }

  /* ---------- هایلایت امن (همه‌چیز escape می‌شود) ---------- */

  function hi(text, q) {
    const s = String(text || '');
    if (!q) return esc(s);
    const low = s.toLowerCase();
    const needle = q.toLowerCase();
    let out = '';
    let pos = 0;
    let i = low.indexOf(needle);
    while (i !== -1) {
      out += esc(s.slice(pos, i)) + '<mark>' + esc(s.slice(i, i + needle.length)) + '</mark>';
      pos = i + needle.length;
      i = low.indexOf(needle, pos);
    }
    return out + esc(s.slice(pos));
  }

  /* ---------- خلاصه متن با پنجره دور اولین تطبیق ---------- */

  function snippetFor(content, q) {
    const plain = U.stripHtml(content || '');
    const needle = (q || '').toLowerCase();
    const low = plain.toLowerCase();
    const idx = needle ? low.indexOf(needle) : -1;
    let s = 0;
    let e = plain.length <= 150 ? plain.length : 150;
    if (idx > 150) {
      s = Math.max(0, idx - 70);
      e = Math.min(plain.length, idx + needle.length + 70);
    } else if (idx >= 0 && idx + needle.length > e) {
      e = Math.min(plain.length, idx + needle.length + 20);
    }
    const pre = s > 0 ? '…' : '';
    const post = e < plain.length ? '…' : '';
    return pre + hi(plain.slice(s, e), q) + post;
  }

  /* ---------- ردیف نتیجه ---------- */

  function rowHtml(n, q, fmap) {
    const f = n.folderId ? fmap.get(n.folderId) : null;
    const styleAttr = n.color ? ' style="border-inline-start-color:' + esc(n.color) + '"' : '';
    const title = n.title ? hi(n.title, q) : 'بی‌عنوان';

    let meta = '<span>' + esc(U.relTime(n.updatedAt)) + '</span>';
    if (f) meta += '<span class="folder-chip"><span class="tree-ico">' + Ico.named(f.icon) + '</span> ' + esc(f.name) + '</span>';
    if (n.archived) meta += '<span class="tag-chip">بایگانی</span>';

    const tags = Array.isArray(n.tags) ? n.tags : [];
    const tagsHtml = tags.length
      ? '<div class="ni-tags">' + tags.map(t => '<span class="tag-chip">#' + hi(t, q) + '</span>').join('') + '</div>'
      : '';

    return '<div class="note-item" data-id="' + esc(n.id) + '"' + styleAttr + '>' +
      '<div class="ni-body">' +
      '<div class="ni-title">' + (n.pinned ? '<span class="tree-ico">' + Ico('pin') + '</span> ' : '') + title + '</div>' +
      '<div class="ni-snippet">' + snippetFor(n.content, q) + '</div>' +
      '<div class="ni-meta">' + meta + '</div>' +
      tagsHtml +
      '</div>' +
      '</div>';
  }

  return { render };
})();
