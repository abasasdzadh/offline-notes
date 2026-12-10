/* settings.js — نمای تنظیمات: زبانه‌ها (نمایش/پشتیبان‌گیری/حافظه/امنیت/درباره)، تنظیمات نمایش و مدیریت پیوست‌ها */
'use strict';
window.SettingsView = (() => {

  const TABS = ['appearance', 'backup', 'storage', 'security', 'about'];
  let tabsBound = false;        /* دکمه‌های زبانه فقط یک‌بار متصل می‌شوند */
  let appearanceBound = false;  /* selectهای پوسته/فونت/تقویم فقط یک‌بار متصل می‌شوند */
  let storageSeq = 0;           /* جلوگیری از تداخل رندرهای هم‌زمان پنل حافظه */

  /* ---------- رندر کلی نمای تنظیمات ---------- */
  function render(tab) {
    const view = document.querySelector('#view-settings');
    if (!view) return;
    const t = TABS.includes(tab) ? tab : 'appearance';

    if (!tabsBound) {
      tabsBound = true;
      view.querySelectorAll('.set-tabs .tab[data-settab]').forEach(btn => {
        btn.addEventListener('click', () => render(btn.dataset.settab));
      });
    }

    view.querySelectorAll('.set-tabs .tab[data-settab]').forEach(b => {
      b.classList.toggle('active', b.dataset.settab === t);
    });
    view.querySelectorAll('.set-pane').forEach(p => {
      p.classList.toggle('hidden', p.id !== 'set-' + t);
    });

    if (t === 'appearance') {
      renderAppearance();
    } else if (t === 'backup') {
      const box = document.querySelector('#settings-backup');
      if (box && window.Backup && Backup.mountUI) Backup.mountUI(box);
    } else if (t === 'storage') {
      renderStorage();
    }
    /* پنل‌های security و about ایستا هستند (محتوایشان در index.html است) */
  }

  /* ---------- زبانهٔ نمایش ---------- */
  function renderAppearance() {
    const selTheme = document.querySelector('#set-theme');
    const selFs = document.querySelector('#set-fs');
    const selCal = document.querySelector('#set-cal');
    if (!selTheme || !selFs || !selCal) return;

    /* مقدارها در هر رندر از تنظیمات جاری پر می‌شوند */
    selTheme.value = Settings.state.theme || 'light';
    selFs.value = Settings.state.fs || 'n';
    selCal.value = Settings.state.cal || 'jalali';

    if (appearanceBound) return;
    appearanceBound = true;

    const bind = (sel, key) => {
      sel.addEventListener('change', () => {
        Settings.set(key, sel.value);
        U.toast('اعمال شد', 'ok');
        /* تغییر تقویم → رندر دوباره نمای جاری با تقویم جدید */
        if (key === 'cal') {
          setTimeout(() => { if (window.App && App.route) App.route(); }, 50);
        }
      });
    };
    bind(selTheme, 'theme');
    bind(selFs, 'fs');
    bind(selCal, 'cal');
  }

  /* ---------- زبانهٔ حافظه و پیوست‌ها ---------- */
  function infoRow(label, value) {
    return '<div style="display:flex;justify-content:space-between;align-items:baseline;gap:12px;padding:7px 2px;border-bottom:1px dashed rgba(127,127,127,.35)">' +
      '<span>' + label + '</span>' +
      '<b style="white-space:nowrap">' + value + '</b></div>';
  }

  async function renderStorage() {
    const info = document.querySelector('#storage-info');
    if (!info) return;
    const seq = ++storageSeq;

    const [est, notes, attachments, tasks, history] = await Promise.all([
      U.storageEstimate(), DB.getAll('notes'), DB.getAll('attachments'),
      DB.getAll('tasks'), DB.getAll('noteHistory')
    ]);
    if (seq !== storageSeq) return; /* رندر تازه‌تری در جریان است */

    const pct = est.quota ? ' (' + U.faNum(((est.usage / est.quota) * 100).toFixed(1)) + '٪)' : '';
    const attSize = attachments.reduce((s, a) => s + (a.size || (a.blob ? a.blob.size : 0)), 0);

    info.innerHTML =
      infoRow('مصرف فعلی', U.bytesFmt(est.usage) + pct) +
      infoRow('سهمیه', est.quota ? U.bytesFmt(est.quota) : '—') +
      infoRow('تعداد یادداشت‌ها', U.faNum(notes.length)) +
      infoRow('تعداد پیوست‌ها', U.faNum(attachments.length) + (attachments.length ? ' — مجموع ' + U.bytesFmt(attSize) : '')) +
      infoRow('تعداد کارها', U.faNum(tasks.length)) +
      infoRow('تعداد نسخه‌های تاریخچه', U.faNum(history.length));

    const attBox = document.querySelector('#storage-attachments');
    if (!attBox) return;

    if (!attachments.length) {
      attBox.innerHTML = '<div class="hint">پیوست‌ای ذخیره نشده.</div>';
      return;
    }

    const rows = await Promise.all(attachments.map(async a => {
      const note = a.noteId ? await DB.get('notes', a.noteId) : null;
      const full = String(a.name || 'پیوست');
      const short = full.length > 40 ? full.slice(0, 40) + '…' : full;
      const size = a.size || (a.blob ? a.blob.size : 0);
      return '<div class="att-row" style="display:flex;align-items:center;gap:10px;padding:8px 2px;border-bottom:1px dashed rgba(127,127,127,.35)">' +
        '<div style="flex:1;min-width:0">' +
          '<div style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600" title="' + U.esc(full) + '">' + U.esc(short) + '</div>' +
          '<div class="hint">' + U.bytesFmt(size) + ' · ' + (note ? U.esc(note.title || 'بی‌عنوان') : '—') + '</div>' +
        '</div>' +
        '<button type="button" class="btn sm" data-att-act="dl" data-id="' + U.esc(a.id) + '">' + Ico('download') + ' دانلود</button>' +
        '<button type="button" class="btn sm btn-danger" data-att-act="del" data-id="' + U.esc(a.id) + '">' + Ico('trash') + ' حذف</button>' +
      '</div>';
    }));
    if (seq !== storageSeq) return;
    attBox.innerHTML = rows.join('');

    attBox.querySelectorAll('[data-att-act]').forEach(btn => {
      const att = attachments.find(x => x.id === btn.dataset.id);
      if (!att) return;

      if (btn.dataset.attAct === 'dl') {
        btn.onclick = () => {
          if (att.blob) U.download(att.name || 'پیوست', att.blob);
          else U.toast('محتوای این پیوست در دسترس نیست', 'err');
        };
      } else {
        btn.onclick = async () => {
          const ok = await U.confirmDlg({
            title: 'حذف پیوست؟',
            text: '«' + U.esc(att.name || 'پیوست') + '» برای همیشه حذف می‌شود.',
            confirmText: 'حذف',
            danger: true
          });
          if (!ok) return;
          await DB.del('attachments', att.id);
          U.toast('پیوست حذف شد', 'ok');
          renderStorage();
          if (window.App && App.refreshCounts) App.refreshCounts();
        };
      }
    });
  }

  return { render };
})();
