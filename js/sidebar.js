/* sidebar.js — درخت پوشه‌های نوار کناری: ساخت، منوی پوشه، رنگ/آیکون، سنجاق، حذف و مرتب‌سازی با درگ‌ودراپ */
'use strict';

window.Sidebar = (() => {
  const { $, $$, esc, uid, faNum, toast, modal, promptDlg } = U;

  let treeEl = null;
  let bound = false;
  let expanded = null;        // Set<string> | null — null یعنی هنوز از پایگاه‌داده خوانده نشده
  let lastFolders = [];       // آخرین فهرست پوشه‌های رندرشده (برای درگ‌ودراپ)
  let renderSeq = 0;
  let drag = null;            // { fid, parentId }
  let dragOverEl = null;

  /* ---------- کمکی‌ها ---------- */

  function sortFolders(arr) {
    return arr.slice().sort((a, b) =>
      ((b.pinned ? 1 : 0) - (a.pinned ? 1 : 0)) ||
      ((Number(a.order) || 0) - (Number(b.order) || 0)) ||
      String(a.name || '').localeCompare(String(b.name || ''), 'fa'));
  }

  function maxOrder(list) {
    return list.reduce((m, f) => Math.max(m, Number(f.order) || 0), -1) + 1;
  }

  async function persistExpanded() {
    try { await DB.setSetting('sidebarExpanded', Array.from(expanded || [])); } catch (_) { /* بی‌صدا */ }
  }

  function colorRowHtml(current) {
    return U.FOLDER_COLORS.map(c =>
      '<button type="button" class="swatch" data-color="' + c + '" title="' + c + '" style="width:28px;height:28px;border-radius:8px;border:2px solid ' + (c === current ? 'currentColor' : 'transparent') + ';background:' + c + '"></button>'
    ).join('');
  }

  function iconRowHtml(current) {
    return U.FOLDER_ICONS.map(ic =>
      '<button type="button" class="icon-opt" data-icon="' + esc(ic) + '" title="انتخاب آیکون" style="background:' + (ic === current ? 'var(--surface3)' : 'transparent') + ';color:' + (ic === current ? 'var(--ink)' : 'var(--ink2)') + '">' + Ico(ic) + '</button>'
    ).join('');
  }

  function paintSelection(root, color, icon) {
    root.querySelectorAll('[data-color]').forEach(b => {
      b.style.border = '0.14rem solid ' + (b.dataset.color === color ? 'var(--ink)' : 'transparent');
    });
    root.querySelectorAll('[data-icon]').forEach(b => {
      const on = b.dataset.icon === icon;
      b.style.background = on ? 'var(--surface3)' : 'transparent';
      b.style.color = on ? 'var(--ink)' : 'var(--ink2)';
    });
  }

  /* ---------- راه‌اندازی ---------- */

  function init() {
    if (bound) return;
    treeEl = $('#folders-tree');
    if (!treeEl) return;
    bound = true;
    bindTree();
  }

  function bindTree() {
    treeEl.addEventListener('click', onTreeClick);

    treeEl.addEventListener('dragstart', e => {
      const item = e.target.closest ? e.target.closest('.tree-item') : null;
      if (!item || !item.dataset.fid) { e.preventDefault(); return; }
      const f = lastFolders.find(x => x.id === item.dataset.fid);
      drag = { fid: item.dataset.fid, parentId: f ? (f.parentId || null) : null };
      try {
        e.dataTransfer.setData('text/plain', item.dataset.fid);
        e.dataTransfer.effectAllowed = 'move';
      } catch (_) { /* بی‌صدا */ }
      item.classList.add('dragging');
    });

    treeEl.addEventListener('dragover', e => {
      if (!drag) return;
      const item = e.target.closest ? e.target.closest('.tree-item') : null;
      if (item) {
        if (item.dataset.fid === drag.fid) { e.preventDefault(); setDragOver(null); return; }
        const f = lastFolders.find(x => x.id === item.dataset.fid);
        if (f && ((f.parentId || null) === drag.parentId)) {
          e.preventDefault();
          try { e.dataTransfer.dropEffect = 'move'; } catch (_) { /* بی‌صدا */ }
          setDragOver(item);
          return;
        }
        setDragOver(null);
        return;
      }
      /* ناحیه خالی: فقط داخل محدوده والد خودِ پوشه کشیده‌شده پذیرفته می‌شود */
      const cont = e.target.closest ? e.target.closest('.tree-children') : null;
      if (cont && (cont.dataset.parent || null) !== (drag.parentId || null)) return;
      e.preventDefault();
      setDragOver(null);
    });

    treeEl.addEventListener('dragleave', e => {
      const rel = e.relatedTarget;
      if (!rel || !treeEl.contains(rel)) setDragOver(null);
    });

    treeEl.addEventListener('drop', onTreeDrop);

    treeEl.addEventListener('dragend', () => {
      drag = null;
      clearDragVisuals();
    });
  }

  function setDragOver(el) {
    if (dragOverEl === el) return;
    if (dragOverEl) { dragOverEl.classList.remove('drag-over'); dragOverEl.style.outline = ''; }
    dragOverEl = el;
    if (dragOverEl) {
      dragOverEl.classList.add('drag-over');
      dragOverEl.style.outline = '2px dashed currentColor';
      dragOverEl.style.outlineOffset = '-2px';
    }
  }

  function clearDragVisuals() {
    if (dragOverEl) { dragOverEl.classList.remove('drag-over'); dragOverEl.style.outline = ''; }
    dragOverEl = null;
    $$('.tree-item.dragging').forEach(el => el.classList.remove('dragging'));
  }

  /* ---------- رندر درخت ---------- */

  async function render() {
    const seq = ++renderSeq;
    if (!treeEl) treeEl = $('#folders-tree');
    if (!treeEl) return;

    const folders = await DB.getAll('folders');
    const notes = await DB.getAll('notes');
    if (seq !== renderSeq) return;
    lastFolders = folders;

    /* وضعیت باز/بسته: بار اول «همه باز» */
    if (!expanded) {
      const saved = await DB.getSetting('sidebarExpanded', null);
      if (seq !== renderSeq) return;
      expanded = Array.isArray(saved) ? new Set(saved.filter(x => typeof x === 'string')) : null;
    }

    /* شمارنده زنده: یادداشت‌های !deleted && !archived هر پوشه */
    const counts = new Map();
    for (const n of notes) {
      if (n.deleted || n.archived || !n.folderId) continue;
      counts.set(n.folderId, (counts.get(n.folderId) || 0) + 1);
    }

    const ids = new Set(folders.map(f => f.id));
    const byParent = new Map();
    for (const f of sortFolders(folders)) {
      const k = (f.parentId && ids.has(f.parentId)) ? f.parentId : null;
      if (!byParent.has(k)) byParent.set(k, []);
      byParent.get(k).push(f);
    }

    if (!folders.length) {
      treeEl.innerHTML = '<div class="mini-empty">پوشه‌ای ندارید؛ با ＋ بسازید.</div>';
      return;
    }

    if (!expanded) expanded = new Set(folders.filter(f => folders.some(c => c.parentId === f.id)).map(f => f.id));

    let html = '';
    const walk = (parentId, depth) => {
      (byParent.get(parentId) || []).forEach(f => {
        const kids = byParent.get(f.id) || [];
        const isOpen = expanded.has(f.id);
        html += '<div class="tree-item" data-fid="' + esc(f.id) + '" draggable="true" style="padding-right:' + (8 + depth * 16) + 'px">';
        if (kids.length) {
          html += '<button type="button" class="tree-toggle' + (isOpen ? ' open' : '') + '" data-toggle="' + esc(f.id) + '" title="باز یا بسته کردن" aria-label="باز یا بسته کردن">' + Ico('chevron-left') + '</button>';
        }
        html += '<button type="button" class="tree-link" data-fid="' + esc(f.id) + '">' +
          '<span class="tree-ico">' + Ico.named(f.icon) + '</span>' +
          '<span class="tree-name">' + esc(f.name) + '</span>' +
          '<span class="count">' + faNum(counts.get(f.id) || 0) + '</span>' +
          '</button>';
        html += '<button type="button" class="tree-menu" data-menu="' + esc(f.id) + '" title="گزینه‌های پوشه" aria-label="گزینه‌های پوشه">' + Ico('dots') + '</button>';
        html += '</div>';
        if (kids.length) {
          html += '<div class="tree-children" data-parent="' + esc(f.id) + '"' + (isOpen ? '' : ' style="display:none"') + '>';
          walk(f.id, depth + 1);
          html += '</div>';
        }
      });
    };
    walk(null, 0);
    treeEl.innerHTML = html;
  }

  /* ---------- رویدادهای کلیک درخت ---------- */

  function onTreeClick(e) {
    const tg = e.target.closest('.tree-toggle');
    if (tg && tg.dataset.toggle) { toggleExpanded(tg.dataset.toggle); return; }
    const menuBtn = e.target.closest('.tree-menu');
    if (menuBtn && menuBtn.dataset.menu) { openFolderMenu(menuBtn.dataset.menu); return; }
    const link = e.target.closest('.tree-link');
    if (link && link.dataset.fid) App.go('folder/' + link.dataset.fid);
  }

  async function toggleExpanded(fid) {
    if (!expanded) return;
    if (expanded.has(fid)) expanded.delete(fid); else expanded.add(fid);
    persistExpanded();
    render();
  }

  /* ---------- مرتب‌سازی با درگ‌ودراپ (فقط بین خواهر و برادرها) ---------- */

  async function onTreeDrop(e) {
    const d = drag;
    clearDragVisuals();
    drag = null;
    if (!d) return;
    e.preventDefault();
    const item = e.target.closest ? e.target.closest('.tree-item') : null;
    try {
      if (item && item.dataset.fid && item.dataset.fid !== d.fid) {
        await reorderBefore(d.fid, item.dataset.fid);
      } else if (!item) {
        const cont = e.target.closest ? e.target.closest('.tree-children') : null;
        if (cont && (cont.dataset.parent || null) !== (d.parentId || null)) return; /* والد متفاوت → نادیده */
        await moveToEnd(d.fid);
      }
    } catch (_) { /* بی‌صدا */ }
  }

  async function reorderBefore(draggedId, targetId) {
    const folders = await DB.getAll('folders');
    const dragged = folders.find(f => f.id === draggedId);
    const target = folders.find(f => f.id === targetId);
    if (!dragged || !target) return;
    if ((dragged.parentId || null) !== (target.parentId || null)) return; /* والد متفاوت → نادیده */
    const parentId = dragged.parentId || null;
    const sibs = sortFolders(folders.filter(f => (f.parentId || null) === parentId));
    const rest = sibs.filter(f => f.id !== draggedId);
    const idx = rest.findIndex(f => f.id === targetId);
    rest.splice(idx < 0 ? rest.length : idx, 0, dragged);
    for (let i = 0; i < rest.length; i++) {
      rest[i].order = i;
      await DB.put('folders', rest[i]);
    }
    render();
  }

  async function moveToEnd(fid) {
    const folders = await DB.getAll('folders');
    const dragged = folders.find(f => f.id === fid);
    if (!dragged) return;
    const parentId = dragged.parentId || null;
    const sibs = sortFolders(folders.filter(f => (f.parentId || null) === parentId));
    if (sibs.length < 2) return;
    const rest = sibs.filter(f => f.id !== fid);
    rest.push(dragged);
    for (let i = 0; i < rest.length; i++) {
      rest[i].order = i;
      await DB.put('folders', rest[i]);
    }
    render();
  }

  /* ---------- منوی «…» هر پوشه ---------- */

  async function openFolderMenu(fid) {
    const folders = await DB.getAll('folders');
    const f = folders.find(x => x.id === fid);
    if (!f) return;
    const m = modal(
      '<div class="modal-title">پوشه: ' + esc(f.name) + '</div>' +
      '<div class="modal-body"><div class="picker-list">' +
      '<button class="picker-item" data-act="sub">' + Ico('plus') + ' افزودن زیرپوشه</button>' +
      '<button class="picker-item" data-act="rename">' + Ico('edit') + ' تغییر نام</button>' +
      '<button class="picker-item" data-act="style">' + Ico('palette') + ' رنگ و آیکون</button>' +
      '<button class="picker-item" data-act="pin">' + Ico('pin') + ' ' + (f.pinned ? 'رفع سنجاق' : 'سنجاق‌کردن') + '</button>' +
      '<button class="picker-item" data-act="del">' + Ico('trash') + ' حذف پوشه</button>' +
      '</div></div>' +
      '<div class="modal-actions"><button class="btn" data-act="close">بستن</button></div>'
    );
    m.el.addEventListener('click', e => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const act = b.dataset.act;
      if (act === 'close') { m.close(); return; }
      m.close();
      if (act === 'sub') addSubfolder(f);
      else if (act === 'rename') renameFolder(f);
      else if (act === 'style') styleDialog(f);
      else if (act === 'pin') togglePin(f);
      else if (act === 'del') deleteDialog(f);
    });
  }

  async function addSubfolder(parent) {
    const name = await promptDlg({
      title: 'افزودن زیرپوشه',
      label: 'نام زیرپوشه برای «' + parent.name + '»:',
      placeholder: 'نام زیرپوشه…'
    });
    if (!name) return;
    const folders = await DB.getAll('folders');
    const kids = folders.filter(x => x.parentId === parent.id);
    await DB.put('folders', {
      id: uid(),
      name,
      parentId: parent.id,
      color: parent.color || U.FOLDER_COLORS[0],
      icon: parent.icon || 'folder',
      order: maxOrder(kids),
      pinned: false,
      system: false,
      quick: false,
      createdAt: new Date().toISOString()
    });
    if (!expanded) expanded = new Set();
    expanded.add(parent.id);
    persistExpanded();
    toast('زیرپوشه «' + name + '» ساخته شد', 'ok');
    render();
    App.refreshCounts();
  }

  async function renameFolder(f) {
    const name = await promptDlg({ title: 'تغییر نام پوشه', label: 'نام جدید:', value: f.name });
    if (!name || name === f.name) return;
    f.name = name;
    await DB.put('folders', f);
    toast('نام پوشه تغییر کرد', 'ok');
    render();
    if (App.state && App.state.view === 'folder' && App.state.param === f.id) App.go('folder/' + f.id);
  }

  function styleDialog(f) {
    const m = modal(
      '<div class="modal-title">رنگ و آیکون «' + esc(f.name) + '»</div>' +
      '<div class="modal-body">' +
      '<label class="lbl">رنگ</label>' +
      '<div class="swatch-row" style="display:flex;flex-wrap:wrap;gap:8px;margin:6px 0 16px">' + colorRowHtml(f.color) + '</div>' +
      '<label class="lbl">آیکون</label>' +
      '<div class="icon-row" style="display:flex;flex-wrap:wrap;gap:6px;margin:6px 0">' + iconRowHtml(f.icon) + '</div>' +
      '</div>' +
      '<div class="modal-actions"><button class="btn btn-primary" data-act="done">انجام شد</button></div>'
    );
    m.el.addEventListener('click', async e => {
      if (e.target.closest('[data-act=done]')) { m.close(); return; }
      const sw = e.target.closest('[data-color]');
      const ic = e.target.closest('[data-icon]');
      if (!sw && !ic) return;
      if (sw) f.color = sw.dataset.color;
      if (ic) f.icon = ic.dataset.icon;
      try {
        await DB.put('folders', f);
        paintSelection(m.el, f.color, f.icon);
        render();
      } catch (_) { toast('ذخیره نشد', 'err'); }
    });
  }

  async function togglePin(f) {
    f.pinned = !f.pinned;
    await DB.put('folders', f);
    toast(f.pinned ? 'پوشه سنجاق شد' : 'سنجاق پوشه برداشته شد', 'ok');
    render();
    App.refreshCounts();
  }

  /* ---------- حذف پوشه با انتخاب سرنوشت یادداشت‌ها ---------- */

  function deleteDialog(f) {
    const m = modal(
      '<div class="modal-title danger">حذف پوشه «' + esc(f.name) + '»؟</div>' +
      '<div class="modal-body">' +
      '<div class="hint">زیرپوشه‌ها به پوشه بالادست منتقل می‌شوند. یادداشت‌های مستقیم این پوشه چه شوند؟</div>' +
      '<div class="picker-list" style="margin-top:10px">' +
      '<button class="picker-item" data-choice="parent">' + Ico('undo') + ' انتقال یادداشت‌ها به پوشه بالادست</button>' +
      '<button class="picker-item" data-choice="trash">' + Ico('trash') + ' انتقال به سطل بازیافت</button>' +
      '</div></div>' +
      '<div class="modal-actions"><button class="btn" data-act="cancel">انصراف</button></div>'
    );
    m.el.addEventListener('click', async e => {
      if (e.target.closest('[data-act=cancel]')) { m.close(); return; }
      const choice = e.target.closest('[data-choice]');
      if (!choice) return;
      m.close();
      try {
        const mode = choice.dataset.choice;
        const now = new Date().toISOString();
        const notes = await DB.getAll('notes');
        for (const n of notes.filter(x => x.folderId === f.id)) {
          if (mode === 'trash') {
            n.deleted = true;
            n.deletedAt = n.deletedAt || now;
          } else {
            n.folderId = f.parentId || null;
          }
          await DB.put('notes', n);
        }
        for (const s of (await DB.getAll('folders')).filter(x => x.parentId === f.id)) {
          s.parentId = f.parentId || null;
          await DB.put('folders', s);
        }
        if (expanded && expanded.has(f.id)) { expanded.delete(f.id); persistExpanded(); }
        await DB.del('folders', f.id);
        toast('پوشه حذف شد', 'ok');
        render();
        App.refreshCounts();
        if (App.state && App.state.view === 'folder' && App.state.param === f.id) App.go('all');
      } catch (_) {
        toast('خطا در حذف پوشه', 'err');
      }
    });
  }

  /* ---------- ساخت پوشه جدید (دکمه ＋ نوار کناری) ---------- */

  async function createFolderDialog() {
    const name = await promptDlg({ title: 'پوشه جدید', label: 'نام پوشه:', placeholder: 'مثلاً پروژه‌های کاری' });
    if (!name) return;
    let color = U.FOLDER_COLORS[0];
    let icon = 'folder';
    const m = modal(
      '<div class="modal-title">ظاهر پوشه جدید</div>' +
      '<div class="modal-body">' +
      '<div class="hint">نام: <strong>' + esc(name) + '</strong></div>' +
      '<label class="lbl">رنگ</label>' +
      '<div class="swatch-row" style="display:flex;flex-wrap:wrap;gap:8px;margin:6px 0 16px">' + colorRowHtml(color) + '</div>' +
      '<label class="lbl">آیکون</label>' +
      '<div class="icon-row" style="display:flex;flex-wrap:wrap;gap:6px;margin:6px 0">' + iconRowHtml(icon) + '</div>' +
      '</div>' +
      '<div class="modal-actions"><button class="btn" data-act="cancel">انصراف</button>' +
      '<button class="btn btn-primary" data-act="create">ایجاد</button></div>'
    );
    m.el.addEventListener('click', e => {
      const sw = e.target.closest('[data-color]');
      if (sw) { color = sw.dataset.color; paintSelection(m.el, color, icon); return; }
      const ic = e.target.closest('[data-icon]');
      if (ic) { icon = ic.dataset.icon; paintSelection(m.el, color, icon); return; }
      if (e.target.closest('[data-act=cancel]')) { m.close(); return; }
      if (e.target.closest('[data-act=create]')) {
        m.close();
        createFolder(name, color, icon);
      }
    });
  }

  async function createFolder(name, color, icon) {
    try {
      const folders = await DB.getAll('folders');
      await DB.put('folders', {
        id: uid(),
        name,
        parentId: null,
        color,
        icon,
        order: maxOrder(folders.filter(x => !x.parentId)),
        pinned: false,
        system: false,
        quick: false,
        createdAt: new Date().toISOString()
      });
      toast('پوشه «' + name + '» ساخته شد', 'ok');
      App.refreshCounts();
    } catch (_) {
      toast('ساخت پوشه ناموفق بود', 'err');
    }
  }

  return { init, render, createFolderDialog };
})();
