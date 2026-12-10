/* utils.js — ابزارهای مشترک: DOM، مودال، توست، تاریخ رشته‌ای، فایل و … */
'use strict';
const U = (() => {
  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10));
  const faDigits = s => String(s).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]);
  const faNum = n => faDigits(String(n));

  function debounce(fn, ms) {
    let t = null;
    const w = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
    w.now = (...a) => { clearTimeout(t); fn(...a); };
    w.cancel = () => clearTimeout(t);
    return w;
  }

  /* پاک‌سازی HTML غیرمورد اعتماد (واردات از فایل) — حذف اسکریپت/رویداد/javascript: */
  function sanitize(html) {
    const t = document.createElement('template');
    t.innerHTML = String(html || '');
    t.content.querySelectorAll('script,style,iframe,object,embed,link,meta,base').forEach(n => n.remove());
    t.content.querySelectorAll('*').forEach(n => {
      Array.from(n.attributes).forEach(a => {
        const an = a.name.toLowerCase();
        if (an.startsWith('on')) n.removeAttribute(a.name);
        if ((an === 'href' || an === 'src' || an === 'xlink:href') && /^\s*javascript:/i.test(a.value)) n.removeAttribute(a.name);
      });
      if (n.tagName === 'A') { n.setAttribute('rel', 'noopener noreferrer'); n.setAttribute('target', '_blank'); }
      if (n.tagName === 'IMG') n.setAttribute('loading', 'lazy');
    });
    return t.innerHTML;
  }

  /* توست */
  function toast(msg, type = 'info') {
    const root = $('#toast-root');
    if (!root) { console.log('[toast]', msg); return; }
    const t = document.createElement('div');
    t.className = 'toast ' + type;
    t.textContent = msg;
    root.appendChild(t);
    requestAnimationFrame(() => t.classList.add('show'));
    setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 350); }, 2800);
  }

  /* مودال پایه */
  function modal(html, opts = {}) {
    const root = $('#modal-root');
    const back = document.createElement('div');
    back.className = 'modal-backdrop';
    back.innerHTML = '<div class="modal ' + (opts.wide ? 'wide' : '') + '" role="dialog" aria-modal="true">' + html + '</div>';
    root.appendChild(back);
    requestAnimationFrame(() => back.classList.add('show'));
    const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); api.close(); } };
    const api = {
      el: back,
      close() { back.classList.remove('show'); setTimeout(() => back.remove(), 180); document.removeEventListener('keydown', onKey); }
    };
    document.addEventListener('keydown', onKey);
    back.addEventListener('click', e => { if (e.target === back && !opts.static) api.close(); });
    return api;
  }

  function confirmDlg({ title = 'تأیید', text = '', confirmText = 'تأیید', cancelText = 'انصراف', danger = false } = {}) {
    return new Promise(res => {
      const m = modal(
        '<div class="modal-title' + (danger ? ' danger' : '') + '">' + esc(title) + '</div>' +
        '<div class="modal-body">' + text + '</div>' +
        '<div class="modal-actions"><button class="btn" data-act="cancel">' + esc(cancelText) + '</button>' +
        '<button class="btn ' + (danger ? 'btn-danger' : 'btn-primary') + '" data-act="ok">' + esc(confirmText) + '</button></div>'
      );
      m.el.querySelector('[data-act=cancel]').onclick = () => { m.close(); res(false); };
      m.el.querySelector('[data-act=ok]').onclick = () => { m.close(); res(true); };
      setTimeout(() => m.el.querySelector('[data-act=ok]').focus(), 60);
    });
  }

  function promptDlg({ title, label = '', value = '', type = 'text', placeholder = '', multiline = false } = {}) {
    return new Promise(res => {
      const field = multiline
        ? '<textarea class="input" id="_pmt" rows="4" placeholder="' + esc(placeholder) + '">' + esc(value) + '</textarea>'
        : '<input class="input" id="_pmt" type="' + type + '" value="' + esc(value) + '" placeholder="' + esc(placeholder) + '">';
      const m = modal(
        '<div class="modal-title">' + esc(title) + '</div>' +
        '<div class="modal-body"><label class="lbl">' + esc(label) + '</label>' + field + '</div>' +
        '<div class="modal-actions"><button class="btn" data-act="cancel">انصراف</button>' +
        '<button class="btn btn-primary" data-act="ok">تأیید</button></div>'
      );
      const inp = m.el.querySelector('#_pmt');
      const ok = () => { const v = inp.value.trim(); m.close(); res(v || null); };
      m.el.querySelector('[data-act=cancel]').onclick = () => { m.close(); res(null); };
      m.el.querySelector('[data-act=ok]').onclick = ok;
      inp.addEventListener('keydown', e => { if (e.key === 'Enter' && !multiline) { e.preventDefault(); ok(); } });
      setTimeout(() => inp.focus(), 60);
    });
  }

  /* انتخاب پوشه (مشترک بین ویرایشگر و فهرست) */
  function folderPicker(currentId, folders, title = 'انتقال به پوشه…') {
    return new Promise(res => {
      let html = '<div class="modal-title">' + esc(title) + '</div><div class="modal-body"><div class="picker-list">';
      html += '<button class="picker-item" data-fid="">' + Ico('folder') + ' بدون پوشه (ریشه)</button>';
      const flat = [];
      const walk = (arr, depth) => arr.forEach(f => { flat.push({ f, depth }); walk(folders.filter(x => x.parentId === f.id), depth + 1); });
      walk(folders.filter(x => !x.parentId), 0);
      flat.forEach(({ f, depth }) => {
        html += '<button class="picker-item' + (f.id === currentId ? ' current' : '') + '" data-fid="' + esc(f.id) + '" style="padding-right:' + (12 + depth * 22) + 'px">' + Ico.named(f.icon) + ' ' + esc(f.name) + '</button>';
      });
      html += '</div></div><div class="modal-actions"><button class="btn" data-act="cancel">انصراف</button></div>';
      const m = modal(html);
      m.el.querySelectorAll('.picker-item').forEach(b => b.onclick = () => { const v = b.dataset.fid; m.close(); res(v === '' ? null : v); });
      m.el.querySelector('[data-act=cancel]').onclick = () => { m.close(); res(undefined); };
    });
  }

  function download(name, data) {
    const blob = data instanceof Blob ? data : new Blob([data], { type: 'application/octet-stream' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 3000);
  }

  async function copyText(t) {
    try { await navigator.clipboard.writeText(t); return true; }
    catch (e) {
      try {
        const ta = document.createElement('textarea');
        ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        document.execCommand('copy'); ta.remove(); return true;
      } catch (_) { return false; }
    }
  }

  function bytesFmt(n) {
    if (n == null || isNaN(n)) return '—';
    const u = ['بایت', 'کیلوبایت', 'مگابایت', 'گیگابایت'];
    let i = 0; let v = n;
    while (v >= 1024 && i < 3) { v /= 1024; i++; }
    return (i ? v.toFixed(1) : String(v)) + ' ' + u[i];
  }

  function relTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d)) return '—';
    const diff = (Date.now() - d.getTime()) / 1000;
    if (diff < 60) return 'همین حالا';
    if (diff < 3600) return faNum(Math.floor(diff / 60)) + ' دقیقه پیش';
    if (diff < 86400 && new Date().getDate() === d.getDate()) return faNum(Math.floor(diff / 3600)) + ' ساعت پیش';
    if (diff < 172800) return 'دیروز';
    return (window.Jalali ? Jalali.fmt(iso) : d.toLocaleDateString());
  }

  const readFileText = f => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsText(f); });
  const readFileBuf = f => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsArrayBuffer(f); });

  async function storageEstimate() {
    try { const e = await navigator.storage.estimate(); return { usage: e.usage || 0, quota: e.quota || 0 }; }
    catch (_) { return { usage: 0, quota: 0 }; }
  }

  function stripHtml(html) {
    const d = document.createElement('div');
    d.innerHTML = html || '';
    return (d.textContent || '').replace(/\s+/g, ' ').trim();
  }
  function snippet(html, len = 150) {
    const s = stripHtml(html);
    return s.length > len ? s.slice(0, len) + '…' : s;
  }

  /* رنگ‌های یادداشت — طیف خاکستری هماهنگ با تم مشکی/سفید */
  const NOTE_COLORS = ['#ffffff', '#d4d4d8', '#a1a1aa', '#71717a', '#52525b', '#3f3f46', '#27272a', ''];
  const FOLDER_COLORS = ['#000000', '#3f3f46', '#71717a', '#a1a1aa', '#d4d4d8', '#e4e4e7', '#f4f4f5', '#ffffff'];
  const FOLDER_ICONS = ['folder', 'calendar', 'key', 'inbox', 'zap', 'bulb', 'home', 'brief', 'target', 'book', 'tag', 'star'];

  return {
    $, $$, esc, uid, faDigits, faNum, debounce, sanitize,
    toast, modal, confirmDlg, promptDlg, folderPicker,
    download, copyText, bytesFmt, relTime, readFileText, readFileBuf,
    storageEstimate, stripHtml, snippet,
    NOTE_COLORS, FOLDER_COLORS, FOLDER_ICONS
  };
})();
window.U = U;
