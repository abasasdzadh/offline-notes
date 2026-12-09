/* list.js — فهرست یادداشت‌ها (همه/علاقه‌مندی/بایگانی/سطل/پوشه)، مرتب‌سازی، انتخاب چندتایی و عملیات گروهی */
'use strict';

window.Lists = (() => {
  const { $, esc, faNum, toast, confirmDlg } = U;

  const state = {
    bound: false,
    ctx: 'all',            // 'all' | 'favorites' | 'archive' | 'trash' | 'folder'
    folderId: null,
    selectMode: false,
    selected: new Set(),   // شناسه یادداشت‌های انتخاب‌شده
    sort: 'updated-desc',
    items: []              // یادداشت‌های رندرشده فعلی
  };
  let seq = 0;

  /* ---------- اتصال رویدادها (فقط یک‌بار) ---------- */

  function bind() {
    const sortSel = $('#list-sort');
    if (sortSel) sortSel.addEventListener('change', () => {
      state.sort = sortSel.value || 'updated-desc';
      DB.setSetting('listSort', state.sort).catch(() => {});
      render(state.ctx, state.folderId);
    });

    const selBtn = $('#list-select-btn');
    if (selBtn) selBtn.addEventListener('click', () => setSelectMode(!state.selectMode));

    const items = $('#list-items');
    if (items) items.addEventListener('click', onItemClick);

    const bMove = $('#batch-move');
    if (bMove) bMove.addEventListener('click', batchMove);
    const bPin = $('#batch-pin');
    if (bPin) bPin.addEventListener('click', batchPin);
    const bRestore = $('#batch-restore');
    if (bRestore) bRestore.addEventListener('click', batchRestore);
    const bDel = $('#batch-delete');
    if (bDel) bDel.addEventListener('click', batchDelete);
    const bCancel = $('#batch-cancel');
    if (bCancel) bCancel.addEventListener('click', () => exitSelect());
  }

  function onItemClick(e) {
    const item = e.target.closest('.note-item');
    if (!item || !item.dataset.id) return;
    const id = item.dataset.id;
    if (e.target.closest('.ni-pin')) { togglePin(id); return; }
    if (e.target.closest('.ni-check')) { toggleSel(id, item); return; }
    if (state.selectMode) { toggleSel(id, item); return; }
    App.openEditor(id);
  }

  /* ---------- رندر ---------- */

  async function render(ctx, folderId) {
    const mySeq = ++seq;
    state.ctx = ctx || 'all';
    state.folderId = folderId || null;

    if (!state.bound) {
      state.sort = (await DB.getSetting('listSort', 'updated-desc')) || 'updated-desc';
      if (!['updated-desc', 'created-desc', 'created-asc', 'title'].includes(state.sort)) state.sort = 'updated-desc';
      bind();
      state.bound = true;
    }

    const sortSel = $('#list-sort');
    if (sortSel) sortSel.value = state.sort;

    let notes = await DB.getAll('notes');
    if (mySeq !== seq) return;

    notes = notes.filter(n => {
      switch (state.ctx) {
        case 'favorites': return !n.deleted && !n.archived && !!n.pinned;
        case 'archive': return !!n.archived && !n.deleted;
        case 'trash': return !!n.deleted;
        case 'folder': return n.folderId === state.folderId && !n.deleted && !n.archived;
        case 'all':
        default: return !n.deleted && !n.archived;
      }
    });
    sortNotes(notes, state.sort);
    state.items = notes;

    const folders = await DB.getAll('folders');
    if (mySeq !== seq) return;
    const fmap = new Map(folders.map(f => [f.id, f]));

    const itemsEl = $('#list-items');
    if (itemsEl) itemsEl.innerHTML = notes.map(n => itemHtml(n, fmap)).join('');

    const countEl = $('#list-count');
    if (countEl) countEl.textContent = faNum(notes.length) + ' یادداشت';

    const emptyEl = $('#list-empty');
    if (emptyEl) emptyEl.classList.toggle('hidden', notes.length > 0);

    if (state.selectMode) updateBatchBar();
  }

  function sortNotes(arr, mode) {
    const key = x => String(x || '');
    switch (mode) {
      case 'created-desc':
        arr.sort((a, b) => key(b.createdAt).localeCompare(key(a.createdAt)));
        break;
      case 'created-asc':
        arr.sort((a, b) => key(a.createdAt).localeCompare(key(b.createdAt)));
        break;
      case 'title':
        arr.sort((a, b) => String(a.title || '').localeCompare(String(b.title || ''), 'fa'));
        break;
      case 'updated-desc':
      default:
        arr.sort((a, b) => key(b.updatedAt).localeCompare(key(a.updatedAt)));
    }
  }

  function itemHtml(n, fmap) {
    const sel = state.selected.has(n.id);
    const styleAttr = n.color ? ' style="border-inline-start-color:' + esc(n.color) + '"' : '';
    const checkHtml = state.selectMode
      ? '<input type="checkbox" class="ni-check" title="انتخاب"' + (sel ? ' checked' : '') + '>'
      : '';
    const pinHtml = '<button type="button" class="ni-pin' + (n.pinned ? '' : ' off') + '" title="' +
      (n.pinned ? 'برداشتن سنجاق' : 'سنجاق به علاقه‌مندی‌ها') + '"' +
      (n.pinned ? '' : ' style="opacity:.35"') + '>📌</button>';

    let meta = '<span>' + esc(U.relTime(n.updatedAt)) + '</span>';
    if ((state.ctx === 'all' || state.ctx === 'favorites') && n.folderId && fmap.get(n.folderId)) {
      const f = fmap.get(n.folderId);
      meta += '<span class="folder-chip">' + esc(f.icon || '📁') + ' ' + esc(f.name) + '</span>';
    }
    if (state.ctx === 'trash' && n.deletedAt) {
      meta += '<span class="ni-del">حذف‌شده ' + esc(U.relTime(n.deletedAt)) + '</span>';
    }

    const tags = Array.isArray(n.tags) ? n.tags : [];
    const tagsHtml = tags.length
      ? '<div class="ni-tags">' + tags.map(t => '<span class="tag-chip">#' + esc(t) + '</span>').join('') + '</div>'
      : '';

    return '<div class="note-item' + (sel ? ' sel' : '') + '" data-id="' + esc(n.id) + '"' + styleAttr + '>' +
      checkHtml +
      pinHtml +
      '<div class="ni-body">' +
      '<div class="ni-title">' + esc(n.title || 'بی‌عنوان') + '</div>' +
      '<div class="ni-snippet">' + esc(U.snippet(n.content, 140)) + '</div>' +
      '<div class="ni-meta">' + meta + '</div>' +
      tagsHtml +
      '</div>' +
      '</div>';
  }

  /* ---------- سنجاق تکی ---------- */

  async function togglePin(id) {
    try {
      const n = await DB.get('notes', id);
      if (!n) return;
      n.pinned = !n.pinned;
      await DB.put('notes', n);
      App.refreshCounts();
      render(state.ctx, state.folderId);
    } catch (_) { toast('ذخیره نشد', 'err'); }
  }

  /* ---------- انتخاب چندتایی ---------- */

  function setSelectMode(on) {
    state.selectMode = on;
    if (!on) state.selected.clear();
    const bar = $('#list-batchbar');
    if (bar) bar.classList.toggle('hidden', !on);
    const btn = $('#list-select-btn');
    if (btn) btn.textContent = on ? 'پایان انتخاب' : 'انتخاب چندتایی';
    updateBatchBar();
    render(state.ctx, state.folderId);
  }

  function exitSelect() {
    if (state.selectMode) setSelectMode(false);
    else { state.selected.clear(); updateBatchBar(); render(state.ctx, state.folderId); }
  }

  function toggleSel(id, item) {
    const on = !state.selected.has(id);
    if (on) state.selected.add(id); else state.selected.delete(id);
    if (item) {
      item.classList.toggle('sel', on);
      const cb = item.querySelector('.ni-check');
      if (cb) cb.checked = on;
    }
    updateBatchBar();
  }

  function updateBatchBar() {
    const c = $('#list-batch-count');
    if (c) c.textContent = faNum(state.selected.size) + ' مورد انتخاب شد';
  }

  function getSelectedNotes() {
    return state.items.filter(n => state.selected.has(n.id));
  }

  function requireSelection() {
    const sel = getSelectedNotes();
    if (!sel.length) { toast('ابتدا موردی انتخاب کنید', 'err'); return null; }
    return sel;
  }

  /* ---------- عملیات گروهی ---------- */

  async function batchMove() {
    if (state.ctx === 'trash' || state.ctx === 'archive') { toast('در این بخش در دسترس نیست', 'err'); return; }
    const sel = requireSelection();
    if (!sel) return;
    const target = await App.pickFolder(sel[0].folderId || null);
    if (target === undefined) return; /* انصراف */
    try {
      for (const n of sel) { n.folderId = target; await DB.put('notes', n); }
      toast('منتقل شد', 'ok');
    } catch (_) { toast('انتقال ناموفق بود', 'err'); return; }
    exitSelect();
    App.refreshCounts();
  }

  async function batchPin() {
    const sel = requireSelection();
    if (!sel) return;
    const target = !sel[0].pinned;
    try {
      for (const n of sel) { n.pinned = target; await DB.put('notes', n); }
      toast(target ? 'سنجاق شد' : 'سنجاق برداشته شد', 'ok');
    } catch (_) { toast('ذخیره نشد', 'err'); return; }
    App.refreshCounts();
    render(state.ctx, state.folderId);
  }

  async function batchRestore() {
    if (state.ctx !== 'trash' && state.ctx !== 'archive') { toast('در این بخش در دسترس نیست', 'err'); return; }
    const sel = requireSelection();
    if (!sel) return;
    try {
      for (const n of sel) {
        n.deleted = false;
        n.deletedAt = null;
        n.archived = false;
        await DB.put('notes', n);
      }
      toast('بازگردانی شد', 'ok');
    } catch (_) { toast('بازگردانی ناموفق بود', 'err'); return; }
    exitSelect();
    App.refreshCounts();
  }

  async function batchDelete() {
    const sel = requireSelection();
    if (!sel) return;
    if (state.ctx === 'trash') {
      const ok = await confirmDlg({
        title: 'حذف همیشگی',
        text: 'حذف همیشگی ' + faNum(sel.length) + ' یادداشت؟ این عمل بازگشت‌پذیر نیست.',
        confirmText: 'حذف همیشگی',
        danger: true
      });
      if (!ok) return;
      try {
        for (const n of sel) await purgeNote(n.id);
        toast('حذف شد', 'ok');
      } catch (_) { toast('حذف ناموفق بود', 'err'); return; }
    } else {
      const now = new Date().toISOString();
      try {
        for (const n of sel) {
          n.deleted = true;
          n.deletedAt = now;
          await DB.put('notes', n);
        }
        toast('به سطل بازیافت رفت', 'ok');
      } catch (_) { toast('حذف ناموفق بود', 'err'); return; }
    }
    exitSelect();
    App.refreshCounts();
  }

  /* حذف کامل یک یادداشت: پیوست‌ها، تاریخچه، فرزندان و خود رکورد */
  async function purgeNote(id) {
    try {
      const atts = await DB.byIndex('attachments', 'noteId', id);
      for (const a of atts) await DB.del('attachments', a.id);
    } catch (_) { /* بی‌صدا */ }
    try {
      const hist = await DB.byIndex('noteHistory', 'noteId', id);
      for (const h of hist) await DB.del('noteHistory', h.id);
    } catch (_) { /* بی‌صدا */ }
    try {
      const kids = await DB.byIndex('notes', 'parentId', id);
      for (const k of kids) { k.parentId = null; await DB.put('notes', k); }
    } catch (_) { /* بی‌صدا */ }
    await DB.del('notes', id);
  }

  return { render };
})();
