/* icons.js — سامانه آیکون SVG تک‌رنگ (بدون ایموجی، بدون کتابخانه خارجی)
   همهٔ آیکون‌ها ۲۴×۲۴ با stroke جاری (currentColor) — هماهنگ با تم مشکی/سفید.
   use: Ico('calendar')  |  Ico.named(f.icon, 'folder')  — نام نامعتبر → آیکون جایگزین */
'use strict';

(() => {
  const SET = new Set([
    'dashboard', 'search', 'calendar', 'calendar-check', 'puzzle', 'lock', 'unlock', 'settings',
    'doc', 'note', 'star', 'archive', 'trash', 'folder', 'plus', 'minus', 'x', 'menu',
    'back', 'chevron-left', 'chevron-right', 'chevron-down', 'chevron-up', 'dots', 'dots-v',
    'pin', 'sun', 'moon', 'eye', 'eye-off', 'copy', 'download', 'upload', 'save', 'print',
    'clock', 'tag', 'check', 'alert', 'info', 'key', 'shield', 'paperclip', 'image', 'link',
    'code', 'quote', 'table', 'hr', 'collapse', 'checklist', 'list-ul', 'list-ol',
    'bell', 'edit', 'restore', 'undo', 'book', 'inbox', 'zap', 'bulb', 'home', 'brief',
    'target', 'palette', 'globe', 'grid', 'filters', 'history'
  ]);

  const NAME_RE = /^(?!.*--)[a-z][a-z-]*$/;

  function svg(name, cls) {
    return '<svg class="ic' + (cls ? ' ' + cls : '') + '" aria-hidden="true" focusable="false"><use href="#i-' + name + '"></use></svg>';
  }

  const Ico = (name, cls) => svg(SET.has(name) ? name : 'doc', cls);

  /* آیکون بر اساس مقدار ذخیره‌شده (نام یا آیکون قدیمی) با fallback */
  Ico.named = (raw, fallback) => svg(SET.has(raw) ? raw : (fallback || 'folder'), '');
  Ico.has = n => SET.has(n);
  Ico.SET = SET;

  window.Ico = Ico;
})();
