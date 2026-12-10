/* templates.js — قالب‌ها: قالب‌های پیش‌فرض، سازنده قالب، کپی/ویرایش/حذف و انتخاب قالب */
'use strict';
const Templates = (() => {
  const $ = U.$, $$ = U.$$;

  /* ================= ساخت اسکلت از فیلدها ================= */
  function fieldHtml(f) {
    const label = U.esc((f && f.label) || '');
    switch ((f && f.type) || 'text') {
      case 'heading': return '<h2>' + label + '</h2>';
      case 'textarea': return '<h2>' + label + '</h2><p> </p>';
      case 'list': return '<h2>' + label + '</h2><ul><li> </li></ul>';
      case 'checklist': return '<h2>' + label + '</h2><ul class="checklist"><li data-checked="0"> </li></ul>';
      case 'table': return '<h2>' + label + '</h2><table><tbody><tr><th>ستون ۱</th><th>ستون ۲</th></tr><tr><td> </td><td> </td></tr></tbody></table>';
      case 'number':
      case 'date':
      default: return '<p><strong>' + label + ':</strong> </p>';
    }
  }

  function buildSkeleton(fields) {
    return (Array.isArray(fields) ? fields : []).map(fieldHtml).join('');
  }

  const TOKEN_NOTE = '<blockquote>مقدار رمز را در «گاوصندوق رمزها» ذخیره کنید؛ اینجا فقط اطلاعات کلی بنویسید.</blockquote>';

  /* ================= قالب‌های پیش‌فرض ================= */
  const BUILTINS = [
    {
      id: 'tpl-daily', name: 'برنامه روزانه', icon: 'calendar-check',
      fields: [
        { label: 'کارهای مهم امروز', type: 'checklist' },
        { label: 'ادامه از دیروز', type: 'checklist' },
        { label: 'اولویت‌ها', type: 'list' },
        { label: 'ضرب‌الاجل‌ها', type: 'text' },
        { label: 'خلاصه روز', type: 'textarea' }
      ]
    },
    {
      id: 'tpl-token', name: 'ثبت توکن', icon: 'key', suffix: TOKEN_NOTE,
      fields: [
        { label: 'سرویس', type: 'text' },
        { label: 'نوع توکن', type: 'text' },
        { label: 'تاریخ ایجاد', type: 'text' },
        { label: 'تاریخ انقضا', type: 'text' },
        { label: 'محدوده دسترسی‌ها', type: 'text' },
        { label: 'وضعیت', type: 'text' },
        { label: 'توضیحات', type: 'textarea' }
      ]
    },
    {
      id: 'tpl-data', name: 'ثبت داده جدید', icon: 'inbox',
      fields: [
        { label: 'عنوان', type: 'text' },
        { label: 'منبع', type: 'text' },
        { label: 'دسته‌بندی', type: 'text' },
        { label: 'سطح اهمیت', type: 'text' },
        { label: 'وضعیت راستی‌آزمایی', type: 'text' },
        { label: 'توضیح کوتاه', type: 'text' },
        { label: 'محتوای اصلی', type: 'textarea' },
        { label: 'یادداشت تکمیلی', type: 'textarea' }
      ]
    },
    {
      id: 'tpl-free', name: 'یادداشت آزاد', icon: 'doc',
      fields: [], fixedSkeleton: '<p></p>'
    }
  ].map(b => ({
    ...b,
    skeleton: b.fixedSkeleton != null ? b.fixedSkeleton : buildSkeleton(b.fields) + (b.suffix || '')
  }));

  const BUILTIN_ORDER = new Map(BUILTINS.map((b, i) => [b.id, i]));

  /* ================= دسترسی داده ================= */
  async function ensureBuiltins() {
    for (const b of BUILTINS) {
      try {
        const ex = await DB.get('templates', b.id);
        if (!ex) {
          await DB.put('templates', {
            id: b.id, name: b.name, icon: b.icon, builtin: true,
            fields: b.fields, skeleton: b.skeleton, createdAt: new Date().toISOString()
          });
        }
      } catch (_) { /* نادیده — قالب بعدی */ }
    }
  }

  const getById = id => DB.get('templates', id);

  async function sortedTemplates() {
    const all = await DB.getAll('templates');
    return all.sort((a, b) => {
      const ba = a.builtin ? 1 : 0, bb = b.builtin ? 1 : 0;
      if (ba !== bb) return bb - ba;                       // پیش‌فرض‌ها اول
      if (ba === 1) return (BUILTIN_ORDER.get(a.id) ?? 99) - (BUILTIN_ORDER.get(b.id) ?? 99);
      return String(b.createdAt || '').localeCompare(String(a.createdAt || '')); // شخصی‌ها: جدیدترین
    });
  }

  /* ================= استفاده از قالب ================= */
  function useTemplate(id) {
    if (window.App && App.openEditor) App.openEditor(null, { templateId: id, folderId: null });
  }

  /* ================= رندر نمای قالب‌ها ================= */
  let tplBound = false;

  function bindOnce() {
    if (tplBound) return;
    const btn = $('#btn-new-template');
    if (!btn) return;
    tplBound = true;
    btn.addEventListener('click', () => openBuilder(null, false));
  }

  function cardHtml(t) {
    const fields = Array.isArray(t.fields) ? t.fields : [];
    return '<div class="tpl-card" data-id="' + U.esc(t.id) + '">' +
      '<div class="tpl-card-head">' +
        '<span class="tpl-icon">' + Ico.named(t.icon, 'puzzle') + '</span>' +
        '<span class="tpl-name">' + U.esc(t.name) + '</span>' +
        (t.builtin ? '<span class="tpl-badge">پیش‌فرض</span>' : '') +
      '</div>' +
      '<div class="tpl-card-meta">' + (fields.length ? U.faNum(fields.length) + ' فیلد' : 'متن آزاد') + '</div>' +
      '<div class="tpl-card-actions">' +
        '<button type="button" class="btn sm btn-primary" data-act="use">استفاده</button>' +
        (t.builtin ? '' : '<button type="button" class="btn sm" data-act="edit">ویرایش</button>') +
        '<button type="button" class="btn sm" data-act="copy">کپی</button>' +
        (t.builtin ? '' : '<button type="button" class="btn sm btn-danger" data-act="del">حذف</button>') +
      '</div>' +
      '</div>';
  }

  function bindCard(card) {
    const id = card.dataset.id;
    card.querySelectorAll('[data-act]').forEach(btn => {
      btn.addEventListener('click', async e => {
        e.stopPropagation();
        const act = btn.dataset.act;
        if (act === 'use') { useTemplate(id); return; }
        const t = await DB.get('templates', id);
        if (!t) return;
        if (act === 'edit') {
          openBuilder(t, true);
        } else if (act === 'copy') {
          openBuilder({ ...t, name: (t.name || 'قالب') + ' (کپی)' }, false);
        } else if (act === 'del') {
          const ok = await U.confirmDlg({
            title: 'حذف قالب',
            text: 'قالب «' + U.esc(t.name) + '» حذف شود؟ این کار بازگشت‌پذیر نیست.',
            confirmText: 'حذف', danger: true
          });
          if (!ok) return;
          await DB.del('templates', id);
          U.toast('قالب حذف شد', 'ok');
          await render();
        }
      });
    });
    /* کلیک روی بدنه کارت هم = استفاده */
    card.addEventListener('click', e => {
      if (e.target.closest('button, a, input, select, textarea')) return;
      useTemplate(id);
    });
  }

  async function render() {
    await ensureBuiltins();
    bindOnce();
    const grid = $('#tpl-grid');
    if (!grid) return;
    const list = await sortedTemplates();
    grid.innerHTML = list.length
      ? list.map(cardHtml).join('')
      : '<div class="mini-empty">قالبی وجود ندارد — با «＋ قالب جدید» اولین قالب را بسازید.</div>';
    grid.querySelectorAll('.tpl-card').forEach(bindCard);
  }

  /* ================= گفت‌وگوی انتخاب قالب ================= */
  function pickDialog() {
    return sortedTemplates().then(list => new Promise(res => {
      if (!list.length) { U.toast('هنوز قالبی ثبت نشده است', 'err'); res(null); return; }
      const m = U.modal(
        '<div class="modal-title">انتخاب قالب</div>' +
        '<div class="modal-body"><div class="picker-list">' +
        list.map(t =>
          '<button type="button" class="picker-item" data-tid="' + U.esc(t.id) + '">' +
          Ico.named(t.icon, 'puzzle') + ' ' + U.esc(t.name) +
          (t.builtin ? ' <small>(پیش‌فرض)</small>' : '') +
          '</button>'
        ).join('') +
        '</div></div>' +
        '<div class="modal-actions"><button type="button" class="btn" data-act="cancel">انصراف</button></div>'
      );
      let settled = false;
      const finish = v => { if (!settled) { settled = true; res(v); } };
      const rawClose = m.close.bind(m);
      /* بستن با Esc یا کلیک بیرون هم باید Promise را نهایی کند */
      m.close = () => { rawClose(); finish(null); };
      m.el.querySelectorAll('.picker-item').forEach(b => {
        b.addEventListener('click', () => { const id = b.dataset.tid; finish(id); rawClose(); });
      });
      const cancel = m.el.querySelector('[data-act=cancel]');
      if (cancel) cancel.addEventListener('click', () => { finish(null); rawClose(); });
    }));
  }

  /* ================= سازنده قالب ================= */
  const TYPE_OPTS = [
    ['heading', 'عنوان بخش'],
    ['text', 'متن کوتاه'],
    ['textarea', 'متن بلند'],
    ['list', 'فهرست'],
    ['checklist', 'چک‌لیست'],
    ['table', 'جدول'],
    ['number', 'عدد']
  ];

  function fieldRowHtml(f, i) {
    return '<div class="tpl-field-row" data-i="' + i + '">' +
      '<input class="input tf-label" type="text" value="' + U.esc(f.label || '') + '" placeholder="عنوان فیلد…">' +
      '<select class="input select tf-type">' +
      TYPE_OPTS.map(([v, t]) => '<option value="' + v + '"' + (v === f.type ? ' selected' : '') + '>' + t + '</option>').join('') +
      '</select>' +
      '<button type="button" class="icon-btn sm tf-del" title="حذف فیلد">✕</button>' +
      '</div>';
  }

  function openBuilder(source, isEdit) {
    const src = source || null;
    const baseFields = src && Array.isArray(src.fields) && src.fields.length ? src.fields : [{ label: '', type: 'text' }];
    const fields = baseFields.map(f => ({ label: (f && f.label) || '', type: (f && f.type) || 'text' }));

    const m = U.modal(
      '<div class="modal-title">' + (isEdit ? 'ویرایش قالب' : 'قالب جدید') + '</div>' +
      '<div class="modal-body tpl-builder">' +
        '<label class="lbl">نام قالب</label>' +
        '<input class="input" id="_tpl-name" type="text" value="' + U.esc(src ? (src.name || '') : '') + '" placeholder="مثلاً: گزارش هفتگی…">' +
        '<label class="lbl">آیکون</label>' +
        '<div class="tpl-icon-row">' +
          '<input class="input tpl-icon-input" id="_tpl-icon" type="text" value="' + U.esc(src ? (src.icon || 'puzzle') : 'puzzle') + '">' +
          '<span class="tpl-icon-quick">' +
            U.FOLDER_ICONS.map(ic => '<button type="button" class="icon-btn sm" data-icon="' + ic + '" title="انتخاب آیکون">' + Ico(ic) + '</button>').join('') +
          '</span>' +
        '</div>' +
        '<label class="lbl">فیلدها</label>' +
        '<div id="_tpl-fields"></div>' +
        '<button type="button" class="btn sm" id="_tpl-addfield">＋ افزودن فیلد</button>' +
        '<label class="lbl">پیش‌نمایش اسکلت</label>' +
        '<div class="tpl-preview" id="_tpl-preview"></div>' +
      '</div>' +
      '<div class="modal-actions">' +
        '<button type="button" class="btn" data-act="cancel">انصراف</button>' +
        '<button type="button" class="btn btn-primary" data-act="save">ذخیره قالب</button>' +
      '</div>',
      { wide: true }
    );

    const fieldsBox = m.el.querySelector('#_tpl-fields');
    const preview = m.el.querySelector('#_tpl-preview');
    const iconInput = m.el.querySelector('#_tpl-icon');

    function updatePreview() { if (preview) preview.innerHTML = buildSkeleton(fields); }

    function renderRows() {
      if (!fieldsBox) return;
      fieldsBox.innerHTML = fields.map(fieldRowHtml).join('') ||
        '<div class="hint">فیلدی وجود ندارد — بدنه قالب خالی می‌ماند.</div>';
      fieldsBox.querySelectorAll('.tpl-field-row').forEach(row => {
        const i = Number(row.dataset.i);
        const lab = row.querySelector('.tf-label');
        const typ = row.querySelector('.tf-type');
        const del = row.querySelector('.tf-del');
        if (lab) lab.addEventListener('input', () => { fields[i].label = lab.value; updatePreview(); });
        if (typ) typ.addEventListener('change', () => { fields[i].type = typ.value; updatePreview(); });
        if (del) del.addEventListener('click', () => { fields.splice(i, 1); renderRows(); updatePreview(); });
      });
    }

    renderRows();
    updatePreview();

    if (iconInput) {
      m.el.querySelectorAll('[data-icon]').forEach(b => {
        b.addEventListener('click', () => { iconInput.value = b.dataset.icon; });
      });
    }

    const addBtn = m.el.querySelector('#_tpl-addfield');
    if (addBtn) addBtn.addEventListener('click', () => {
      fields.push({ label: '', type: 'text' });
      renderRows();
      updatePreview();
      const labels = fieldsBox ? fieldsBox.querySelectorAll('.tf-label') : [];
      if (labels.length) labels[labels.length - 1].focus();
    });

    const cancelBtn = m.el.querySelector('[data-act=cancel]');
    if (cancelBtn) cancelBtn.addEventListener('click', () => m.close());

    const saveBtn = m.el.querySelector('[data-act=save]');
    if (saveBtn) saveBtn.addEventListener('click', async () => {
      const nameInput = m.el.querySelector('#_tpl-name');
      const nameVal = nameInput ? nameInput.value.trim() : '';
      if (!nameVal) { U.toast('نام قالب را بنویسید', 'err'); if (nameInput) nameInput.focus(); return; }
      const cleanFields = fields
        .filter(f => (f.label || '').trim())
        .map(f => ({ label: f.label.trim(), type: f.type || 'text' }));
      const iconVal = iconInput ? (iconInput.value.trim() || 'puzzle') : 'puzzle';
      const now = new Date().toISOString();
      const rec = {
        id: (isEdit && src) ? src.id : U.uid(),
        name: nameVal, icon: iconVal, builtin: false,
        fields: cleanFields, skeleton: buildSkeleton(cleanFields),
        createdAt: (isEdit && src && src.createdAt) || now
      };
      try {
        await DB.put('templates', rec);
      } catch (_) {
        U.toast('ذخیره قالب ناموفق بود', 'err');
        return;
      }
      m.close();
      U.toast(isEdit ? 'قالب ویرایش شد ✓' : 'قالب ذخیره شد ✓', 'ok');
      await render();
    });

    setTimeout(() => {
      const n = m.el.querySelector('#_tpl-name');
      if (n) n.focus();
    }, 60);
  }

  return { ensureBuiltins, getById, render, useTemplate, pickDialog, openBuilder };
})();
window.Templates = Templates;
