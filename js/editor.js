/* editor.js — ویرایشگر یادداشت: نوار ابزار غنی، ذخیره خودکار، پیوست‌ها، تاریخچه نسخه‌ها، خروجی و چاپ */
'use strict';

window.Editor = (() => {

  /* ===== وضعیت ماژول ===== */
  let noteId = null;            // شناسه یادداشت جاری
  let snap = null;              // آخرین وضعیت ذخیره‌شده (برای تشخیص تغییر)
  let st = { tags: [], color: '', pinned: false, archived: false, folderId: null };
  let noteMeta = { createdAt: null, updatedAt: null, templateId: null };
  let lastHistoryContent = '';  // محتوای آخرین نسخه ثبت‌شده در تاریخچه
  let bound = false;            // اتصال یک‌باره رویدادها (lazy)
  let el = null;                // کش المان‌های ویرایشگر
  let viewEl = null;
  let lastRange = null;         // آخرین انتخاب معتبر داخل محتوا
  let savedRange = null;        // انتخاب ذخیره‌شده پیش از باز کردن مودال/فایل
  let pickMode = 'attach';      // حالت انتخاب فایل: attach | image | file
  let openSeq = 0;              // شمارنده جلوگیری از رخداد موازی open
  let flushing = false;         // قفل ذخیره فوری (guard دوباره‌کاری)
  let knownTags = new Set();
  const attUrls = new Map();    // شناسه پیوست → objectURL (برای revoke بعدی)

  const scheduleSave = U.debounce(() => { saveNow(); }, 600);

  /* ===== کمک‌کارهای خالص ===== */
  function normContent(html) {
    let h = String(html || '').replace(/\s(?:src|href)="blob:[^"]*"/g, '').trim();
    if (!h || h === '<p></p>' || h === '<p><br></p>' || h === '<br>' || h === '<div><br></div>') return '';
    return h;
  }

  const safeName = t => String(t || '').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 60) || 'note';

  const blobToDataUrl = blob => new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = rej;
    r.readAsDataURL(blob);
  });

  function saveTimePart() {
    const full = Jalali.fmt(new Date().toISOString(), true);
    const parts = String(full).split('،');
    return parts.length > 1 ? parts[parts.length - 1].trim() : full;
  }

  function getView() {
    if (!viewEl) viewEl = document.getElementById('view-editor');
    return viewEl;
  }

  function sideVisible() {
    return !!(el && el.side && !el.side.classList.contains('hidden'));
  }

  /* ===== مقداردهی اولیه (lazy، فقط یک‌بار) ===== */
  function ensureInit() {
    if (bound) return;
    bound = true;
    const g = id => document.getElementById(id);
    el = {
      view: g('view-editor'), title: g('ed-title'), content: g('ed-content'), folder: g('ed-folder'),
      tags: g('ed-tags'), tagInput: g('ed-tag-input'), datalist: g('tags-list'), colors: g('ed-colors'),
      pin: g('ed-pin'), sideToggle: g('ed-side-toggle'), side: g('ed-side'), toolbar: g('ed-toolbar'),
      saveStatus: g('ed-save-status'), stats: g('ed-stats'), dates: g('ed-dates'),
      attachments: g('ed-attachments'), addAttachment: g('ed-add-attachment'), fileInput: g('ed-file-input'),
      subnotes: g('ed-subnotes'), addSubnote: g('ed-add-subnote'), history: g('ed-history'), info: g('ed-info'),
      back: g('ed-back'), copyText: g('ed-copy-text'), duplicate: g('ed-duplicate'), move: g('ed-move'),
      exportBtn: g('ed-export'), archive: g('ed-archive'), del: g('ed-delete')
    };
    buildColorSwatches();
    bindEvents();
  }

  function buildColorSwatches() {
    if (!el.colors) return;
    el.colors.innerHTML = U.NOTE_COLORS.map(c =>
      '<button type="button" class="color-dot" data-color="' + c + '" style="background:' + (c || 'transparent') + '" title="' + (c ? 'رنگ یادداشت' : 'بدون رنگ') + '" aria-label="' + (c ? 'رنگ' : 'بدون رنگ') + '"></button>'
    ).join('');
  }

  /* ===== مدیریت انتخاب متن (حفظ مکان‌نما) ===== */
  function placeCursorEnd() {
    const sel = window.getSelection();
    const r = document.createRange();
    r.selectNodeContents(el.content);
    r.collapse(false);
    sel.removeAllRanges();
    sel.addRange(r);
  }

  function saveSelection() {
    const sel = window.getSelection();
    if (sel && sel.rangeCount && el.content.contains(sel.anchorNode)) {
      savedRange = sel.getRangeAt(0).cloneRange();
      return;
    }
    savedRange = (lastRange && el.content.contains(lastRange.startContainer)) ? lastRange.cloneRange() : null;
  }

  function restoreSelection() {
    try { el.content.focus(); } catch (_) {}
    const range = (savedRange && el.content.contains(savedRange.startContainer))
      ? savedRange
      : ((lastRange && el.content.contains(lastRange.startContainer)) ? lastRange : null);
    const sel = window.getSelection();
    if (range) { sel.removeAllRanges(); sel.addRange(range); }
    else placeCursorEnd();
  }

  function ensureSelection() {
    const sel = window.getSelection();
    if (sel && sel.rangeCount && el.content.contains(sel.anchorNode)) {
      savedRange = sel.getRangeAt(0).cloneRange();
      return;
    }
    restoreSelection();
  }

  function closestIn(node, selector, root) {
    const start = node && node.nodeType === 1 ? node : (node ? node.parentElement : null);
    if (!start) return null;
    const found = start.closest(selector);
    return (found && root.contains(found)) ? found : null;
  }

  /* ===== عملیات محتوا و نوار ابزار ===== */
  function afterStructural() {
    setStatusSaving();
    updateStats();
    scheduleSave.now();
  }

  function insertHTML(html) {
    ensureSelection();
    try { document.execCommand('insertHTML', false, html); } catch (_) {}
    afterStructural();
  }

  function formatBlock(tag) {
    ensureSelection();
    const t = String(tag || 'p').toLowerCase();
    let ok = false;
    try { ok = document.execCommand('formatBlock', false, t.toUpperCase()); } catch (_) {}
    if (!ok) { try { document.execCommand('formatBlock', false, '<' + t + '>'); } catch (_) {} }
    afterStructural();
  }

  function toggleChecklist() {
    ensureSelection();
    const sel = window.getSelection();
    const inCl = !!(sel && sel.rangeCount && closestIn(sel.anchorNode, 'ul.checklist', el.content));
    try { document.execCommand('insertUnorderedList', false, null); } catch (_) {}
    if (!inCl) {
      const sel2 = window.getSelection();
      const ul = (sel2 && sel2.rangeCount) ? closestIn(sel2.anchorNode, 'ul', el.content) : null;
      if (ul) {
        ul.classList.add('checklist');
        ul.querySelectorAll('li').forEach(li => { if (!li.hasAttribute('data-checked')) li.dataset.checked = '0'; });
      }
    }
    afterStructural();
  }

  function insertCodeBlock() {
    ensureSelection();
    const sel = window.getSelection();
    const code = (sel && sel.toString()) || '// کد';
    insertHTML('<pre class="code-block">' + U.esc(code) + '</pre>');
  }

  function tableDialog() {
    ensureSelection();
    saveSelection();
    const m = U.modal(
      '<div class="modal-title">درج جدول</div>' +
      '<div class="modal-body">' +
      '<label class="lbl">تعداد ردیف</label><input class="input" id="_tbl-r" type="number" min="1" max="30" value="3">' +
      '<label class="lbl">تعداد ستون</label><input class="input" id="_tbl-c" type="number" min="1" max="10" value="3">' +
      '</div>' +
      '<div class="modal-actions"><button class="btn" data-act="cancel">انصراف</button>' +
      '<button class="btn btn-primary" data-act="ok">درج جدول</button></div>'
    );
    const inpR = m.el.querySelector('#_tbl-r');
    const inpC = m.el.querySelector('#_tbl-c');
    const ok = () => {
      const rows = Math.max(1, Math.min(30, parseInt(inpR.value, 10) || 3));
      const cols = Math.max(1, Math.min(10, parseInt(inpC.value, 10) || 3));
      m.close();
      let html = '<table><thead><tr>';
      for (let c = 0; c < cols; c++) html += '<th>ستون ' + U.faNum(c + 1) + '</th>';
      html += '</tr></thead><tbody>';
      for (let r = 0; r < rows; r++) {
        html += '<tr>';
        for (let c = 0; c < cols; c++) html += '<td><br></td>';
        html += '</tr>';
      }
      html += '</tbody></table><p><br></p>';
      restoreSelection();
      insertHTML(html);
    };
    m.el.querySelector('[data-act=cancel]').onclick = () => m.close();
    m.el.querySelector('[data-act=ok]').onclick = ok;
    setTimeout(() => inpR.focus(), 60);
  }

  async function linkDialog() {
    ensureSelection();
    saveSelection();
    const sel = window.getSelection();
    const selText = (sel && sel.toString() ? sel.toString() : '').trim();
    const text = await U.promptDlg({ title: 'متن پیوند', label: 'متن نمایشی پیوند', value: selText, placeholder: 'متن پیوند', type: 'text' });
    if (text === null) return;
    const url = await U.promptDlg({ title: 'نشانی پیوند', label: 'آدرس (با https:// یا mailto:)', value: 'https://', placeholder: 'https://example.com', type: 'url' });
    if (url === null) return;
    let href = String(url).trim();
    if (!href) return;
    if (!/^(https?:\/\/|mailto:)/i.test(href)) href = 'https://' + href;
    restoreSelection();
    insertHTML('<a href="' + U.esc(href) + '" target="_blank" rel="noopener">' + U.esc(text) + '</a>');
  }

  function handleBlock(b) {
    ensureSelection();
    switch (b) {
      case 'ul': try { document.execCommand('insertUnorderedList', false, null); } catch (_) {} afterStructural(); break;
      case 'ol': try { document.execCommand('insertOrderedList', false, null); } catch (_) {} afterStructural(); break;
      case 'cl': toggleChecklist(); break;
      case 'quote': formatBlock('blockquote'); break;
      case 'h1': case 'h2': case 'h3': case 'p': formatBlock(b); break;
      case 'hr': try { document.execCommand('insertHorizontalRule', false, null); } catch (_) {} afterStructural(); break;
      case 'code': insertCodeBlock(); break;
      case 'details': insertHTML('<details class="collapse"><summary>عنوان بخش</summary><p>متن بخش تاشو…</p></details><p><br></p>'); break;
      case 'table': tableDialog(); break;
      case 'link': linkDialog(); break;
      case 'image': pickFiles('image'); break;
      case 'file': pickFiles('file'); break;
    }
  }

  /* ===== پیوست‌ها ===== */
  function placeholderHtml(rec) {
    if (String(rec.mime || '').startsWith('image/')) {
      return '<img data-attach="' + rec.id + '" alt="' + U.esc(rec.name || 'تصویر') + '">';
    }
    return '<a class="attachment" data-attach="' + rec.id + '" href="#">' + Ico('paperclip') + ' ' + U.esc(rec.name || 'پیوست') + '</a>';
  }

  function appendPlaceholder(rec) {
    const holder = document.createElement('div');
    holder.innerHTML = placeholderHtml(rec);
    while (holder.firstChild) el.content.appendChild(holder.firstChild);
  }

  function revokeAll() {
    for (const url of attUrls.values()) { try { URL.revokeObjectURL(url); } catch (_) {} }
    attUrls.clear();
  }

  async function restoreAttachments() {
    if (!el || !el.content) return;
    const nodes = Array.from(el.content.querySelectorAll('[data-attach]'));
    for (const node of nodes) {
      const aid = node.getAttribute('data-attach');
      let rec = null;
      try { rec = await DB.get('attachments', aid); } catch (_) {}
      if (!rec || !rec.blob) { node.remove(); continue; }
      let url = attUrls.get(aid);
      if (!url) {
        try { url = URL.createObjectURL(rec.blob); attUrls.set(aid, url); }
        catch (_) { continue; }
      }
      if (node.tagName === 'IMG') {
        node.setAttribute('src', url);
      } else if (node.tagName === 'A') {
        node.setAttribute('href', url);
        node.setAttribute('target', '_blank');
        node.setAttribute('rel', 'noopener');
      }
    }
  }

  function pickFiles(mode) {
    if (!noteId || !el.fileInput) return;
    pickMode = mode;
    if (mode !== 'attach') saveSelection();
    el.fileInput.accept = mode === 'image' ? 'image/*' : '';
    try { el.fileInput.value = ''; } catch (_) {}
    el.fileInput.click();
  }

  async function onFilesPicked() {
    const files = Array.from((el.fileInput && el.fileInput.files) || []);
    try { el.fileInput.value = ''; } catch (_) {}
    if (!files.length || !noteId) return;
    const mode = pickMode;
    pickMode = 'attach';
    let first = true;
    for (const f of files) {
      const rec = {
        id: U.uid(), noteId: noteId,
        name: f.name || 'پیوست', mime: f.type || 'application/octet-stream',
        size: f.size || 0, blob: f, createdAt: new Date().toISOString()
      };
      try { await DB.put('attachments', rec); }
      catch (_) { U.toast('ذخیره پیوست ناموفق بود', 'err'); continue; }
      if (mode === 'attach') appendPlaceholder(rec);
      else { if (first) restoreSelection(); insertHTML(placeholderHtml(rec)); first = false; }
    }
    await restoreAttachments();
    renderAttachments();
    if (sideVisible()) renderInfo();
    afterStructural();
  }

  async function onAttachmentsClick(e) {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const item = b.closest('[data-id]');
    if (!item || !noteId) return;
    const aid = item.dataset.id;
    let rec = null;
    try { rec = await DB.get('attachments', aid); } catch (_) {}
    if (!rec) { renderAttachments(); return; }
    const act = b.dataset.act;
    if (act === 'open') {
      let url = attUrls.get(aid);
      if (!url) { try { url = URL.createObjectURL(rec.blob); attUrls.set(aid, url); } catch (_) { return; } }
      window.open(url, '_blank', 'noopener');
    } else if (act === 'dl') {
      U.download(rec.name || 'پیوست', rec.blob);
    } else if (act === 'del') {
      const ok = await U.confirmDlg({
        title: 'حذف پیوست؟',
        text: '«' + U.esc(rec.name || 'پیوست') + '» از یادداشت حذف می‌شود.',
        confirmText: 'حذف', danger: true
      });
      if (!ok) return;
      try { await DB.del('attachments', aid); } catch (_) {}
      el.content.querySelectorAll('[data-attach="' + aid + '"]').forEach(n => n.remove());
      const url = attUrls.get(aid);
      if (url) { try { URL.revokeObjectURL(url); } catch (_) {} attUrls.delete(aid); }
      renderAttachments();
      if (sideVisible()) renderInfo();
      afterStructural();
      U.toast('پیوست حذف شد', 'ok');
    }
  }

  /* ===== برچسب‌ها ===== */
  function renderChips() {
    if (!el.tags) return;
    el.tags.innerHTML = st.tags.length
      ? st.tags.map(t =>
          '<span class="tag-chip">#' + U.esc(t) +
          '<button type="button" class="tag-x" data-tag="' + U.esc(t) + '" title="حذف برچسب">×</button></span>'
        ).join('')
      : '';
  }

  function appendDatalistOption(name) {
    if (!el.datalist) return;
    const opt = document.createElement('option');
    opt.value = name;
    el.datalist.appendChild(opt);
  }

  function addTag(raw) {
    const t = String(raw || '').trim().replace(/^#+/, '').trim();
    if (!t) return false;
    if (st.tags.indexOf(t) >= 0) { U.toast('این برچسب قبلاً اضافه شده است', 'info'); return false; }
    if (st.tags.length >= 12) { U.toast('حداکثر ۱۲ برچسب مجاز است', 'err'); return false; }
    st.tags.push(t);
    renderChips();
    if (!knownTags.has(t)) {
      knownTags.add(t);
      appendDatalistOption(t);
      try { DB.put('tags', { name: t }).catch(() => {}); } catch (_) {}
    }
    return true;
  }

  function removeTag(t) {
    const i = st.tags.indexOf(t);
    if (i < 0) return;
    st.tags.splice(i, 1);
    renderChips();
    scheduleSave.now();
  }

  async function fillTagDatalist() {
    let names = [];
    try { names = (await DB.getAll('tags')).map(t => t.name).filter(Boolean); } catch (_) {}
    knownTags = new Set(names);
    if (el.datalist) {
      el.datalist.innerHTML = names.sort((a, b) => a.localeCompare(b, 'fa'))
        .map(n => '<option value="' + U.esc(n) + '"></option>').join('');
    }
  }

  /* ===== پوشه‌ها ===== */
  async function fillFolderSelect(currentId) {
    let folders = [];
    try { folders = await DB.getAll('folders'); } catch (_) {}
    const byParent = pid => folders
      .filter(f => (f.parentId || null) === pid)
      .sort((a, b) => (a.order || 0) - (b.order || 0) || String(a.name || '').localeCompare(String(b.name || ''), 'fa'));
    let html = '<option value="">بدون پوشه</option>';
    const walk = (pid, depth) => {
      byParent(pid).forEach(f => {
        html += '<option value="' + U.esc(f.id) + '">' + '\u00A0'.repeat(depth * 3) + U.esc(f.name || '') + '</option>';
        walk(f.id, depth + 1);
      });
    };
    walk(null, 0);
    el.folder.innerHTML = html;
    el.folder.value = currentId || '';
    if (el.folder.value !== (currentId || '')) el.folder.value = '';
  }

  /* ===== پنل کناری ===== */
  function renderSide() {
    renderAttachments();
    renderSubnotes();
    renderHistory();
    if (sideVisible()) renderInfo();
  }

  async function renderAttachments() {
    if (!noteId || !el.attachments) return;
    let items = [];
    try { items = await DB.byIndex('attachments', 'noteId', noteId); } catch (_) {}
    items.sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
    if (!items.length) { el.attachments.innerHTML = '<div class="mini-empty">پیوستی ندارد.</div>'; return; }
    el.attachments.innerHTML = items.map(it =>
      '<div class="att-item" data-id="' + U.esc(it.id) + '">' +
      '<span class="att-ico">' + (String(it.mime || '').startsWith('image/') ? Ico('image') : Ico('paperclip')) + '</span>' +
      '<span class="att-name" title="' + U.esc(it.name || '') + '">' + U.esc(it.name || 'پیوست') + '</span>' +
      '<span class="att-size">' + U.esc(U.bytesFmt(it.size)) + '</span>' +
      '<span class="att-actions">' +
      '<button type="button" class="icon-btn sm" data-act="open" title="نمایش در تب جدید">' + Ico('eye') + '</button>' +
      '<button type="button" class="icon-btn sm" data-act="dl" title="دانلود">' + Ico('download') + '</button>' +
      '<button type="button" class="icon-btn sm" data-act="del" title="حذف پیوست">' + Ico('trash') + '</button>' +
      '</span></div>'
    ).join('');
  }

  async function renderSubnotes() {
    if (!noteId || !el.subnotes) return;
    let kids = [];
    try { kids = await DB.byIndex('notes', 'parentId', noteId); } catch (_) {}
    kids = kids.filter(n => !n.deleted)
      .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
    el.subnotes.innerHTML = kids.length
      ? kids.map(k =>
          '<button type="button" class="subnote-item' + (k.id === noteId ? ' active' : '') + '" data-id="' + U.esc(k.id) + '">' +
          U.esc(k.title || 'بی‌عنوان') + '</button>'
        ).join('')
      : '<div class="mini-empty">یادداشت زیرینی ندارد.</div>';
  }

  async function renderHistory() {
    if (!noteId || !el.history) return;
    let items = [];
    try { items = await DB.byIndex('noteHistory', 'noteId', noteId); } catch (_) {}
    items.sort((a, b) => String(b.savedAt || '').localeCompare(String(a.savedAt || '')));
    if (!items.length) { el.history.innerHTML = '<div class="mini-empty">نسخه‌ای ثبت نشده است.</div>'; return; }
    el.history.innerHTML =
      '<button type="button" class="btn sm hist-clear" data-act="clearall">حذف همه</button>' +
      items.map(h =>
        '<div class="hist-item" data-hid="' + U.esc(h.id) + '">' +
        '<div class="hist-main">' +
        '<div class="hist-title">' + U.esc(h.title || 'بی‌عنوان') + '</div>' +
        '<div class="hist-date">' + U.esc(Jalali.fmt(h.savedAt, true)) + '</div>' +
        '</div>' +
        '<button type="button" class="btn sm" data-act="restore">بازگردانی</button>' +
        '</div>'
      ).join('');
  }

  async function renderInfo() {
    if (!noteId || !el || !el.info) return;
    const cur = collectNote();
    let folderName = 'بدون پوشه';
    if (cur.folderId) {
      try { const f = await DB.get('folders', cur.folderId); if (f) folderName = f.name; } catch (_) {}
    }
    let tplName = null;
    if (noteMeta.templateId) {
      try { const t = await DB.get('templates', noteMeta.templateId); tplName = t ? t.name : null; } catch (_) {}
    }
    const words = cur.plainText ? cur.plainText.split(/\s+/).filter(Boolean).length : 0;
    let attCount = 0, subCount = 0;
    try { attCount = (await DB.byIndex('attachments', 'noteId', noteId)).length; } catch (_) {}
    try { subCount = (await DB.byIndex('notes', 'parentId', noteId)).filter(n => !n.deleted).length; } catch (_) {}
    const row = (k, v) => '<div class="info-row"><span class="info-k">' + k + ':</span><span class="info-v">' + v + '</span></div>';
    el.info.innerHTML =
      row('پوشه', U.esc(folderName)) +
      row('قالب', tplName ? U.esc(tplName) : '—') +
      row('کلمات', U.faNum(words)) +
      row('نویسه‌ها', U.faNum(cur.plainText.length)) +
      row('پیوست‌ها', U.faNum(attCount)) +
      row('زیرنویس‌ها', U.faNum(subCount)) +
      row('ایجاد', U.esc(Jalali.fmt(noteMeta.createdAt, true))) +
      row('آخرین ویرایش', U.esc(Jalali.fmt(noteMeta.updatedAt, true)));
  }

  function onHistoryClick(e) {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    if (b.dataset.act === 'restore') {
      const item = b.closest('[data-hid]');
      if (item) restoreVersion(item.dataset.hid);
    } else if (b.dataset.act === 'clearall') {
      clearHistory();
    }
  }

  async function restoreVersion(hid) {
    if (!noteId) return;
    let rec = null;
    try { rec = await DB.get('noteHistory', hid); } catch (_) {}
    if (!rec) { U.toast('نسخه پیدا نشد', 'err'); return; }
    const ok = await U.confirmDlg({
      title: 'بازگردانی این نسخه؟',
      text: 'محتوای فعلی ابتدا در تاریخچه ذخیره می‌شود، سپس نسخه «' + U.esc(Jalali.fmt(rec.savedAt, true)) + '» بازگردانی می‌شود.',
      confirmText: 'بازگردانی'
    });
    if (!ok) return;
    scheduleSave.cancel();
    const nid = noteId;
    const cur = collectNote();
    try {
      await DB.put('noteHistory', { id: U.uid(), noteId: nid, title: cur.title, content: cur.content, savedAt: new Date().toISOString() });
      await pruneHistory(nid);
      const note = await DB.get('notes', nid);
      if (note) {
        note.title = rec.title || '';
        note.content = rec.content || '';
        note.updatedAt = new Date().toISOString();
        await DB.put('notes', note);
      }
    } catch (_) { U.toast('بازگردانی ناموفق بود', 'err'); return; }
    U.toast('نسخه بازگردانی شد ✓', 'ok');
    await open(nid, { skipFlush: true });
  }

  async function clearHistory() {
    if (!noteId) return;
    const ok = await U.confirmDlg({
      title: 'حذف همه نسخه‌ها؟',
      text: 'تمام تاریخچه نسخه‌های این یادداشت برای همیشه حذف می‌شود.',
      confirmText: 'حذف همه', danger: true
    });
    if (!ok) return;
    let all = [];
    try { all = await DB.byIndex('noteHistory', 'noteId', noteId); } catch (_) {}
    for (const h of all) { try { await DB.del('noteHistory', h.id); } catch (_) {} }
    renderHistory();
    U.toast('تاریخچه نسخه‌ها حذف شد', 'ok');
  }

  /* ===== ذخیره‌سازی ===== */
  function collectNote() {
    const content = normContent(el.content.innerHTML);
    return {
      title: el.title.value.trim(),
      content: content,
      plainText: U.stripHtml(content),
      folderId: el.folder.value || null,
      tags: st.tags.slice(),
      color: st.color,
      pinned: st.pinned,
      archived: st.archived,
      updatedAt: new Date().toISOString()
    };
  }

  function isDirty() {
    if (!noteId || !snap) return false;
    const cur = collectNote();
    return cur.title !== snap.title ||
      cur.content !== snap.content ||
      cur.folderId !== snap.folderId ||
      cur.tags.join('\u0001') !== snap.tags.join('\u0001') ||
      cur.color !== snap.color ||
      cur.pinned !== snap.pinned ||
      cur.archived !== snap.archived;
  }

  function updateStats() {
    if (!el || !el.stats) return;
    const plain = U.stripHtml(el.content.innerHTML);
    const words = plain ? plain.split(/\s+/).filter(Boolean).length : 0;
    el.stats.textContent = U.faNum(words) + ' کلمه · ' + U.faNum(plain.length) + ' نویسه';
  }

  function setStatusSaving() {
    if (el && el.saveStatus) el.saveStatus.textContent = 'در حال ذخیره…';
  }

  function setStatusSaved() {
    if (el && el.saveStatus) el.saveStatus.textContent = 'ذخیره شد ✓ ' + saveTimePart();
  }

  function updateArchiveBtn() {
    if (!el || !el.archive) return;
    el.archive.classList.toggle('active', !!st.archived);
    el.archive.title = st.archived ? 'خروج از بایگانی' : 'بایگانی';
  }

  async function pruneHistory(nid) {
    try {
      const all = await DB.byIndex('noteHistory', 'noteId', nid);
      all.sort((a, b) => String(b.savedAt || '').localeCompare(String(a.savedAt || '')));
      for (const h of all.slice(30)) await DB.del('noteHistory', h.id);
    } catch (_) {}
  }

  async function persist(nid) {
    if (!nid) return false;
    const cur = collectNote();
    let note = null;
    try { note = await DB.get('notes', nid); } catch (_) { return false; }
    if (!note) return false;
    Object.assign(note, cur);
    try { await DB.put('notes', note); }
    catch (_) { U.toast('خطا در ذخیره یادداشت', 'err'); return false; }
    noteMeta.updatedAt = cur.updatedAt;
    snap = { title: cur.title, content: cur.content, folderId: cur.folderId, tags: cur.tags.slice(), color: cur.color, pinned: cur.pinned, archived: cur.archived };
    for (const t of cur.tags) {
      if (!knownTags.has(t)) {
        knownTags.add(t);
        appendDatalistOption(t);
        try { await DB.put('tags', { name: t }); } catch (_) {}
      }
    }
    if (cur.content !== lastHistoryContent) {
      try {
        await DB.put('noteHistory', { id: U.uid(), noteId: nid, title: cur.title, content: cur.content, savedAt: new Date().toISOString() });
        lastHistoryContent = cur.content;
        await pruneHistory(nid);
        if (sideVisible()) renderHistory();
      } catch (_) {}
    }
    setStatusSaved();
    updateStats();
    if (sideVisible()) renderInfo();
    try { App.refreshCounts(); } catch (_) {}
    return true;
  }

  async function saveNow() {
    if (!noteId) return;
    if (flushing) { scheduleSave(); return; }
    await persist(noteId);
  }

  async function maybeCleanupDraft(nid) {
    if (!nid) return false;
    const cur = collectNote();
    if (cur.title || cur.plainText || cur.pinned) return false;
    let atts = [];
    try { atts = await DB.byIndex('attachments', 'noteId', nid); } catch (_) {}
    if (atts.length) return false;
    let subs = [];
    try { subs = (await DB.byIndex('notes', 'parentId', nid)).filter(n => !n.deleted); } catch (_) {}
    if (subs.length) return false;
    try {
      const hist = await DB.byIndex('noteHistory', 'noteId', nid);
      for (const h of hist) await DB.del('noteHistory', h.id);
      await DB.del('notes', nid);
    } catch (_) {}
    if (nid === noteId) noteId = null;
    revokeAll();
    U.toast('پیش‌نویس خالی حذف شد', 'info');
    return true;
  }

  function maybeRefreshRoute() {
    try {
      const v = App.state && App.state.view;
      if (['dashboard', 'all', 'favorites', 'archive', 'trash', 'folder', 'search'].indexOf(v) >= 0) App.route();
    } catch (_) {}
  }

  /* ذخیره فوری بدون ناوبری — توسط open/back/print هم استفاده می‌شود */
  async function flushCore(opts = {}) {
    if (!noteId || flushing) return { cleaned: false, saved: false };
    const nid = noteId;
    flushing = true;
    try {
      scheduleSave.cancel();
      const cleaned = await maybeCleanupDraft(nid);
      if (cleaned) {
        try { App.refreshCounts(); } catch (_) {}
        return { cleaned: true, saved: false };
      }
      if (isDirty()) {
        const saved = await persist(nid);
        if (saved && opts.rerender !== false) maybeRefreshRoute();
        return { cleaned: false, saved: saved };
      }
      return { cleaned: false, saved: false };
    } finally {
      flushing = false;
    }
  }

  async function flush(opts = {}) {
    const r = await flushCore(opts);
    if (r.cleaned && opts.navigate !== false) {
      try { if (window.App && App.state && App.state.view === 'note') App.back(); } catch (_) {}
    }
    return r;
  }

  /* ===== بازکردن و پرکردن ویرایشگر ===== */
  async function open(id, opts = {}) {
    ensureInit();
    if (!id || !el || !el.content) return;
    const seq = ++openSeq;
    if (noteId && !opts.skipFlush) {
      try { await flushCore({ rerender: false }); } catch (_) {}
      if (seq !== openSeq) return;
    }
    let note = null;
    try { note = await DB.get('notes', id); } catch (_) {}
    if (seq !== openSeq) return;
    if (!note) {
      noteId = null;
      U.toast('یادداشت پیدا نشد', 'err');
      try { if (window.App && App.state.view === 'note') App.go('all'); } catch (_) {}
      return;
    }
    noteId = id;
    noteMeta = { createdAt: note.createdAt, updatedAt: note.updatedAt, templateId: note.templateId || null };
    st = {
      tags: Array.isArray(note.tags) ? note.tags.slice() : [],
      color: note.color || '',
      pinned: !!note.pinned,
      archived: !!note.archived,
      folderId: note.folderId || null
    };
    lastHistoryContent = normContent(note.content);
    lastRange = null;
    savedRange = null;
    revokeAll();

    el.title.value = note.title || '';
    el.content.innerHTML = U.sanitize(note.content || '<p></p>');
    renderChips();
    el.tagInput.value = '';
    await fillFolderSelect(st.folderId);
    if (seq !== openSeq) return;
    renderColorActive();
    if (el.pin) el.pin.classList.toggle('active', st.pinned);
    updateArchiveBtn();
    el.dates.textContent = 'ایجاد: ' + Jalali.fmt(note.createdAt, true) + ' / آخرین ویرایش: ' + Jalali.fmt(note.updatedAt, true);
    el.saveStatus.textContent = '—';
    updateStats();
    await fillTagDatalist();
    if (seq !== openSeq) return;
    await restoreAttachments();
    if (seq !== openSeq) return;
    snap = {
      title: el.title.value.trim(),
      content: normContent(el.content.innerHTML),
      folderId: el.folder.value || null,
      tags: st.tags.slice(),
      color: st.color,
      pinned: st.pinned,
      archived: st.archived
    };
    renderSide();
  }

  function renderColorActive() {
    if (!el.colors) return;
    el.colors.querySelectorAll('.color-dot').forEach(b => {
      b.classList.toggle('active', (b.dataset.color || '') === (st.color || ''));
    });
  }

  /* ===== عمل‌های دکمه‌های بالای ویرایشگر ===== */
  async function duplicateNote() {
    if (!noteId) return;
    scheduleSave.cancel();
    try { await flushCore({ rerender: false }); } catch (_) {}
    if (!noteId) return; /* پیش‌نویس خالی در flush حذف شده است */
    const src = await DB.get('notes', noteId);
    if (!src) return;
    const now = new Date().toISOString();
    const copy = Object.assign({}, src, {
      id: U.uid(),
      title: src.title ? src.title + ' (کپی)' : 'کپی یادداشت',
      pinned: false, archived: false, deleted: false, deletedAt: null,
      createdAt: now, updatedAt: now
    });
    try {
      await DB.put('notes', copy);
    } catch (_) { U.toast('ساخت کپی ناموفق بود', 'err'); return; }
    try { App.refreshCounts(); } catch (_) {}
    U.toast('کپی یادداشت ساخته شد ✓', 'ok');
    App.openEditor(copy.id);
  }

  async function moveNote() {
    if (!noteId) return;
    const res = await App.pickFolder(st.folderId);
    if (res === undefined) return;
    st.folderId = res;
    el.folder.value = res || '';
    if (sideVisible()) renderInfo();
    scheduleSave.now();
    U.toast(res ? 'به پوشه منتقل شد ✓' : 'به ریشه (بدون پوشه) منتقل شد ✓', 'ok');
  }

  async function toggleArchive() {
    if (!noteId || flushing) return;
    st.archived = !st.archived;
    updateArchiveBtn();
    U.toast(st.archived ? 'یادداشت بایگانی شد' : 'از بایگانی خارج شد', 'ok');
    try { await persist(noteId); } catch (_) {}
    if (st.archived) App.back();
  }

  async function trashNote() {
    if (!noteId) return;
    const ok = await U.confirmDlg({
      title: 'حذف به سطل بازیافت؟',
      text: 'یادداشت به سطل بازیافت منتقل می‌شود و از فهرست‌ها پنهان می‌شود؛ تا خالی شدن سطل قابل بازگردانی است.',
      confirmText: 'حذف', danger: true
    });
    if (!ok) return;
    scheduleSave.cancel();
    const nid = noteId;
    const note = await DB.get('notes', nid);
    if (!note) return;
    const now = new Date().toISOString();
    note.deleted = true;
    note.deletedAt = now;
    note.updatedAt = now;
    try { await DB.put('notes', note); } catch (_) { U.toast('حذف ناموفق بود', 'err'); return; }
    noteId = null;
    try { App.refreshCounts(); } catch (_) {}
    U.toast('به سطل بازیافت منتقل شد', 'ok');
    App.back();
  }

  function exportDialog() {
    if (!noteId) return;
    const m = U.modal(
      '<div class="modal-title">خروجی یادداشت</div>' +
      '<div class="modal-body export-actions">' +
      '<button class="btn" data-exp="txt">' + Ico('doc') + ' خروجی TXT</button>' +
      '<button class="btn" data-exp="md">' + Ico('code') + ' خروجی Markdown</button>' +
      '<button class="btn" data-exp="html">' + Ico('globe') + ' خروجی HTML</button>' +
      '<button class="btn" data-exp="print">' + Ico('print') + ' چاپ / ذخیره PDF</button>' +
      '</div>' +
      '<div class="modal-actions"><button class="btn" data-act="cancel">بستن</button></div>'
    );
    m.el.querySelector('[data-act=cancel]').onclick = () => m.close();
    m.el.querySelectorAll('[data-exp]').forEach(b => {
      b.onclick = async () => {
        const kind = b.dataset.exp;
        if (kind === 'txt') {
          const cur = collectNote();
          U.download(safeName(cur.title) + '.txt', cur.plainText);
          U.toast('فایل TXT دانلود شد ✓', 'ok');
        } else if (kind === 'md') {
          const cur = collectNote();
          b.disabled = true;
          try {
            const md = '# ' + (cur.title || 'بی‌عنوان') + '\n\n' + htmlToMarkdown(el.content.innerHTML);
            U.download(safeName(cur.title) + '.md', md);
            U.toast('فایل Markdown دانلود شد ✓', 'ok');
          } catch (_) { U.toast('ساخت خروجی Markdown ناموفق بود', 'err'); }
          b.disabled = false;
        } else if (kind === 'html') {
          const cur = collectNote();
          b.disabled = true;
          try {
            const html = await buildExportHtml(cur.title, el.content.innerHTML);
            U.download(safeName(cur.title) + '.html', html);
            U.toast('فایل HTML ساخته شد ✓', 'ok');
          } catch (_) { U.toast('ساخت خروجی HTML ناموفق بود', 'err'); }
          b.disabled = false;
        } else if (kind === 'print') {
          m.close();
          try { await flush({ navigate: false, rerender: false }); } catch (_) {}
          window.print();
        }
      };
    });
  }

  async function buildExportHtml(title, contentHtml) {
    const holder = document.createElement('div');
    holder.innerHTML = contentHtml;
    const nodes = Array.from(holder.querySelectorAll('[data-attach]'));
    for (const node of nodes) {
      const aid = node.getAttribute('data-attach');
      let rec = null;
      try { rec = await DB.get('attachments', aid); } catch (_) {}
      if (!rec || !rec.blob) { node.remove(); continue; }
      const dataUrl = await blobToDataUrl(rec.blob);
      if (node.tagName === 'IMG') {
        node.setAttribute('src', dataUrl);
      } else if (node.tagName === 'A') {
        node.setAttribute('href', dataUrl);
        node.setAttribute('download', rec.name || 'پیوست');
      }
      node.removeAttribute('data-attach');
    }
    const safeTitle = U.esc(title || 'بی‌عنوان');
    return '<!DOCTYPE html><html lang="fa" dir="rtl"><head><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width, initial-scale=1">' +
      '<title>' + safeTitle + '</title>' +
      '<style>' +
      'body{font-family:Vazirmatn,Tahoma,sans-serif;max-width:760px;margin:0 auto;padding:32px 20px;line-height:1.9;color:#24292f;word-wrap:break-word}' +
      'img{max-width:100%;height:auto}' +
      'pre{direction:ltr;text-align:left;background:#f6f8fa;padding:12px 14px;border-radius:8px;overflow:auto;font-family:monospace}' +
      'table{border-collapse:collapse;width:100%}th,td{border:1px solid #d0d7de;padding:6px 10px}th{background:#f6f8fa}' +
      'blockquote{border-right:4px solid #4f46e5;margin:8px 0;padding:4px 14px;background:#f6f8fa;border-radius:4px}' +
      'a.attachment{display:inline-block;background:#eef2ff;padding:4px 10px;border-radius:6px;text-decoration:none}' +
      'ul.checklist{list-style:none;padding-right:6px}' +
      'ul.checklist li::before{content:"☐ "}' +
      'ul.checklist li[data-checked="1"]::before{content:"☑ "}' +
      'ul.checklist li[data-checked="1"]{color:#8b949e}' +
      'details.collapse{background:#f6f8fa;border-radius:8px;padding:10px 14px;margin:8px 0}' +
      'h1,h2,h3{line-height:1.5}' +
      '</style></head><body><h1>' + safeTitle + '</h1>' + holder.innerHTML + '</body></html>';
  }

  /* ===== مبدل HTML → Markdown (خروجی .md) ===== */
  function htmlToMarkdown(contentHtml) {
    const holder = document.createElement('div');
    holder.innerHTML = contentHtml || '';
    holder.querySelectorAll('[data-attach]').forEach(n => n.remove());

    function inline(node) {
      if (!node) return '';
      if (node.nodeType === 3) return node.nodeValue || '';
      if (node.nodeType !== 1) return '';
      const t = node.tagName;
      if (t === 'BR') return '\n';
      const inner = node.childNodes.length ? Array.from(node.childNodes).map(inline).join('') : '';
      if (t === 'STRONG' || t === 'B') return '**' + inner + '**';
      if (t === 'EM' || t === 'I') return '*' + inner + '*';
      if (t === 'CODE') return '`' + inner + '`';
      if (t === 'A') return '[' + inner + '](' + (node.getAttribute('href') || '') + ')';
      return inner;
    }

    function listMd(listNode, indent) {
      const pad = '  '.repeat(indent);
      const ordered = listNode.tagName === 'OL';
      const isCl = !!(listNode.classList && listNode.classList.contains('checklist'));
      const lines = [];
      let i = 1;
      Array.from(listNode.children).forEach(li => {
        if (li.tagName !== 'LI') return;
        const mark = isCl ? (li.dataset.checked === '1' ? '- [x] ' : '- [ ] ')
          : ordered ? (i + '. ') : '- ';
        i++;
        let txt = '';
        Array.from(li.childNodes).forEach(ch => {
          if (ch.nodeType === 1 && (ch.tagName === 'UL' || ch.tagName === 'OL')) txt += '\n' + listMd(ch, indent + 1);
          else txt += inline(ch);
        });
        lines.push(pad + mark + txt.trim());
      });
      return lines.join('\n');
    }

    function tableMd(tbl) {
      const rows = Array.from(tbl.querySelectorAll('tr'));
      if (!rows.length) return '';
      const cells = r => Array.from(r.querySelectorAll('th,td')).map(c => (c.textContent || '').trim().replace(/\|/g, '\\|'));
      const head = cells(rows[0]);
      const lines = ['| ' + head.join(' | ') + ' |', '| ' + head.map(() => '---').join(' | ') + ' |'];
      for (const r of rows.slice(1)) lines.push('| ' + cells(r).join(' | ') + ' |');
      return lines.join('\n');
    }

    const out = [];
    function walk(container) {
      Array.from(container.childNodes).forEach(node => {
        if (node.nodeType === 3) { const s = (node.nodeValue || '').trim(); if (s) out.push(s); return; }
        if (node.nodeType !== 1) return;
        const t = node.tagName;
        if (t === 'UL' || t === 'OL') out.push(listMd(node, 0));
        else if (t === 'H1') out.push('# ' + inline(node));
        else if (t === 'H2') out.push('## ' + inline(node));
        else if (t === 'H3' || t === 'H4') out.push('### ' + inline(node));
        else if (t === 'BLOCKQUOTE') out.push('> ' + inline(node));
        else if (t === 'PRE') out.push('```\n' + node.textContent + '\n```');
        else if (t === 'HR') out.push('---');
        else if (t === 'TABLE') out.push(tableMd(node));
        else if (t === 'DETAILS') out.push('> ' + (node.textContent || '').replace(/\s*\n\s*/g, ' ').trim());
        else if (t === 'DIV') walk(node);
        else { const s = inline(node).trim(); if (s) out.push(s); }
      });
    }
    walk(holder);
    return out.join('\n\n');
  }

  /* ===== قلم‌بندی خودکار مارک‌داون در حین تایپ ===== */
  const MD_RULES = [
    { p: '#', block: 'h1' }, { p: '##', block: 'h2' }, { p: '###', block: 'h3' },
    { p: '>', block: 'quote' },
    { p: '-', list: 'ul' }, { p: '*', list: 'ul' },
    { p: '1.', list: 'ol' }
  ];

  function bindEvents() {
    /* نوار ابزار: جلوگیری از ازدست‌رفتن انتخاب متن با mousedown */
    el.toolbar.addEventListener('mousedown', e => {
      if (e.target.closest('button')) e.preventDefault();
    });
    el.toolbar.addEventListener('click', e => {
      const b = e.target.closest('button[data-cmd], button[data-block]');
      if (!b || !noteId) return;
      if (b.dataset.cmd) {
        ensureSelection();
        try { document.execCommand(b.dataset.cmd, false, null); } catch (_) {}
        afterStructural();
        return;
      }
      handleBlock(b.dataset.block);
    });

    /* تایپ → ذخیره خودکار (بدون رندر مجدد محتوا) */
    el.title.addEventListener('input', () => { setStatusSaving(); scheduleSave(); });
    el.content.addEventListener('input', () => { setStatusSaving(); scheduleSave(); updateStats(); });

    /* مارک‌داون سریع: «# » عنوان، «- »/«1. » فهرست، «> » نقل‌قول، «---» + Enter خط جداکننده */
    el.content.addEventListener('keydown', e => {
      if (e.isComposing || !noteId) return;
      const isSpace = e.key === ' ', isEnter = e.key === 'Enter';
      if (!isSpace && !isEnter) return;
      const sel = window.getSelection();
      if (!sel || !sel.isCollapsed || !sel.rangeCount) return;
      let node = sel.getRangeAt(0).startContainer;
      if (node.nodeType === 3) node = node.parentElement;
      if (!node || !el.content.contains(node) || !node.closest) return;
      const block = node.closest('p, h1, h2, h3, h4, h5, h6, li, blockquote, div');
      if (block && block !== el.content && el.content.contains(block)) {
        const text = (block.textContent || '').trim();
        if (isSpace) {
          const rule = MD_RULES.find(r => text === r.p);
          if (!rule) return;
          e.preventDefault();
          const rng = sel.getRangeAt(0);
          rng.selectNodeContents(block);
          sel.removeAllRanges(); sel.addRange(rng);
          try { document.execCommand('delete', false, null); } catch (_) {}
          if (rule.block) {
            formatBlock(rule.block);
          } else {
            try { document.execCommand(rule.list === 'ul' ? 'insertUnorderedList' : 'insertOrderedList', false, null); } catch (_) {}
            afterStructural();
          }
          scheduleSave.now();
        } else if (text === '---') {
          e.preventDefault();
          const rng = sel.getRangeAt(0);
          rng.selectNodeContents(block);
          sel.removeAllRanges(); sel.addRange(rng);
          try { document.execCommand('delete', false, null); } catch (_) {}
          try { document.execCommand('insertHorizontalRule', false, null); } catch (_) {}
          afterStructural();
          scheduleSave.now();
        }
        return;
      }

      /* حالت ریشهٔ محتوا: در یادداشت تازه، تایپ اول مستقیماً در ریشه می‌افتد */
      if (node === el.content || node.parentElement === el.content) {
        const rootText = Array.from(el.content.childNodes)
          .filter(n => n.nodeType === 3)
          .map(n => n.nodeValue || '').join('').trim();
        const rule = isSpace ? MD_RULES.find(r => rootText === r.p)
          : (rootText === '---' ? { block: 'hr' } : null);
        if (!rule) return;
        e.preventDefault();
        Array.from(el.content.childNodes).forEach(n => {
          if (n.nodeType === 3 && (n.nodeValue || '').trim()) n.remove();
        });
        let p = el.content.querySelector('p, h1, h2, h3, h4, h5, h6');
        if (!p || (p.textContent || '').trim()) {
          p = document.createElement('p');
          el.content.insertBefore(p, el.content.firstChild);
        }
        el.content.focus();
        const r2 = document.createRange();
        r2.selectNodeContents(p); r2.collapse(true);
        sel.removeAllRanges(); sel.addRange(r2);
        if (rule.block === 'hr') {
          try { document.execCommand('insertHorizontalRule', false, null); } catch (_) {}
          afterStructural();
        } else if (rule.block) {
          formatBlock(rule.block);
        } else {
          try { document.execCommand(rule.list === 'ul' ? 'insertUnorderedList' : 'insertOrderedList', false, null); } catch (_) {}
          afterStructural();
        }
        scheduleSave.now();
      }
    });

    /* چک‌لیست: جلوگیری از پرش مکان‌نما با mousedown و تغییر وضعیت با click */
    el.content.addEventListener('mousedown', e => {
      const li = e.target.closest('li');
      if (li && el.content.contains(li) && li.parentElement && li.parentElement.tagName === 'UL' &&
          li.parentElement.classList.contains('checklist') && !e.target.closest('a, img, summary')) {
        e.preventDefault();
      }
    });
    el.content.addEventListener('click', e => {
      const li = e.target.closest('li');
      if (li && el.content.contains(li) && li.parentElement && li.parentElement.tagName === 'UL' &&
          li.parentElement.classList.contains('checklist') && !e.target.closest('a, img, summary')) {
        e.preventDefault();
        li.dataset.checked = li.dataset.checked === '1' ? '0' : '1';
        scheduleSave.now();
      }
    });

    /* پوشه */
    el.folder.addEventListener('change', () => {
      st.folderId = el.folder.value || null;
      setStatusSaving();
      scheduleSave.now();
      if (sideVisible()) renderInfo();
    });

    /* برچسب‌ها */
    el.tagInput.addEventListener('keydown', e => {
      if (e.isComposing) return;
      if (e.key === 'Enter' || e.key === ',') {
        e.preventDefault();
        const v = el.tagInput.value;
        if (v.trim()) { addTag(v); el.tagInput.value = ''; }
        el.tagInput.focus();
      }
    });
    el.tags.addEventListener('click', e => {
      const x = e.target.closest('[data-tag]');
      if (x) removeTag(x.dataset.tag);
    });

    /* رنگ */
    el.colors.addEventListener('click', e => {
      const b = e.target.closest('.color-dot');
      if (!b) return;
      st.color = b.dataset.color || '';
      renderColorActive();
      scheduleSave.now();
    });

    /* سنجاق و پنل کناری */
    el.pin.addEventListener('click', () => {
      st.pinned = !st.pinned;
      el.pin.classList.toggle('active', st.pinned);
      scheduleSave.now();
    });
    el.sideToggle.addEventListener('click', () => closeSide());

    /* دکمه‌های بالای ویرایشگر */
    el.back.addEventListener('click', async () => {
      try { await flushCore({ rerender: false }); } catch (_) {}
      App.back();
    });
    el.copyText.addEventListener('click', async () => {
      const ok = await U.copyText(collectNote().plainText);
      U.toast(ok ? 'متن کامل کپی شد ✓' : 'کپی انجام نشد', ok ? 'ok' : 'err');
    });
    el.duplicate.addEventListener('click', duplicateNote);
    el.move.addEventListener('click', moveNote);
    el.exportBtn.addEventListener('click', exportDialog);
    el.archive.addEventListener('click', toggleArchive);
    el.del.addEventListener('click', trashNote);

    /* پیوست‌ها */
    el.addAttachment.addEventListener('click', () => pickFiles('attach'));
    el.fileInput.addEventListener('change', onFilesPicked);
    el.attachments.addEventListener('click', onAttachmentsClick);

    /* یادداشت‌های زیرین */
    el.subnotes.addEventListener('click', e => {
      const b = e.target.closest('.subnote-item[data-id]');
      if (b && b.dataset.id !== noteId) App.openEditor(b.dataset.id);
    });
    el.addSubnote.addEventListener('click', () => {
      if (noteId) App.openEditor(null, { parentId: noteId, folderId: st.folderId, title: '' });
    });

    /* تاریخچه */
    el.history.addEventListener('click', onHistoryClick);

    /* ردیابی انتخاب متن داخل محتوا */
    document.addEventListener('selectionchange', () => {
      const sel = window.getSelection();
      if (sel && sel.rangeCount && el.content.contains(sel.anchorNode)) {
        lastRange = sel.getRangeAt(0).cloneRange();
      }
    });

    /* Ctrl+P داخل ویرایشگر: ذخیره و چاپ */
    document.addEventListener('keydown', e => {
      if (!noteId || !isActive()) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && (e.key || '').toLowerCase() === 'p') {
        e.preventDefault();
        flush({ navigate: false, rerender: false }).then(() => { try { window.print(); } catch (_) {} });
      }
    });

    /* ترک ویرایشگر → ذخیره فوری (route برای note→note خودش flush می‌کند) */
    window.addEventListener('hashchange', () => {
      if (String(location.hash || '').indexOf('#/note/') === 0) return;
      if (noteId) flush();
    });
    window.addEventListener('beforeunload', () => {
      if (noteId && !flushing) flush({ navigate: false, rerender: false });
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && noteId) flush({ navigate: false, rerender: false });
    });
  }

  /* ===== API عمومی ===== */
  function isActive() {
    const v = getView();
    return !!noteId && !!(v && v.classList.contains('active'));
  }

  function closeSide(force) {
    ensureInit();
    if (!el || !el.side) return;
    const hidden = el.side.classList.contains('hidden');
    const show = typeof force === 'boolean' ? force : hidden;
    el.side.classList.toggle('hidden', !show);
    if (show) renderSide();
  }

  function highlightSub(id) {
    if (!noteId || !el || !el.side || !el.subnotes) return;
    if (el.side.classList.contains('hidden')) return;
    el.subnotes.querySelectorAll('.subnote-item[data-id]').forEach(b => {
      b.classList.toggle('active', b.dataset.id === id);
    });
  }

  return { open, flush, isActive, closeSide, highlightSub };
})();
