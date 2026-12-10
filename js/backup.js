/* backup.js — پشتیبان‌گیری و بازیابی: خروجی JSON (بدون پیوست)، خروجی کامل ZIP (با پیوست) و ورود فایل پشتیبان */
'use strict';
window.Backup = (() => {

  /* انبارهایی که در حالت «جایگزینی کامل» پاک می‌شوند (settings و encryptedSecrets دست‌نخورده) */
  const CLEAR_STORES = ['notes', 'folders', 'tags', 'tasks', 'templates', 'attachments', 'noteHistory'];

  /* حالت بازیابی: 'merge' (ادغام) یا 'replace' (جایگزینی کامل) — بین رندرها حفظ می‌شود */
  let importMode = 'merge';

  /* ---------- ساخت دادهٔ پشتیبان (مشترک بین JSON و ZIP) ---------- */
  async function buildBackupData() {
    const [notes, folders, tags, tasks, templates, settings, noteHistory, attachments] = await Promise.all([
      DB.getAll('notes'), DB.getAll('folders'), DB.getAll('tags'), DB.getAll('tasks'),
      DB.getAll('templates'), DB.getAll('settings'), DB.getAll('noteHistory'), DB.getAll('attachments')
    ]);
    /* پیوست‌ها فقط با فراداده — محتوای Blob در JSON نمی‌آید */
    const attachmentsMeta = attachments.map(a => {
      const { blob, ...meta } = a;
      return meta;
    });
    return {
      app: 'offline-notes',
      version: 1,
      exportedAt: new Date().toISOString(),
      data: {
        notes, folders, tags, tasks, templates,
        settings: settings.filter(s => s && s.key !== 'initialized'),
        noteHistory,
        attachmentsMeta
      }
    };
  }

  /* ---------- خروجی JSON ---------- */
  async function exportJSON(btn) {
    if (btn) btn.disabled = true;
    try {
      const data = await buildBackupData();
      const d = data.data;
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      U.download('دفترچه-آفلاین-' + Jalali.todayISO() + '.json', blob);
      U.toast('خروجی JSON آماده شد: ' + U.faNum(d.notes.length) + ' یادداشت، ' +
        U.faNum(d.folders.length) + ' پوشه، ' + U.faNum(d.tasks.length) + ' کار', 'ok');
    } catch (e) {
      U.toast('خطا در ساخت خروجی: ' + (e && e.message ? e.message : 'نامشخص'), 'err');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  /* ---------- خروجی کامل ZIP (همراه محتوای پیوست‌ها) ---------- */
  async function exportZIP(btn) {
    if (btn) btn.disabled = true;
    U.toast('در حال آماده‌سازی…', 'info');
    try {
      const data = await buildBackupData();
      const attachments = await DB.getAll('attachments');
      const entries = [{ name: 'backup.json', data: JSON.stringify(data) }];
      let n = 0;
      for (const a of attachments) {
        if (!a || !a.blob) continue;
        try {
          const bytes = new Uint8Array(await a.blob.arrayBuffer());
          /* جداکنندهٔ مسیر در نام فایل مجاز نیست */
          const safeName = String(a.name || 'پیوست').replace(/[\\/]/g, '_');
          entries.push({ name: 'attachments/' + a.id + '/' + safeName, data: bytes });
          n++;
        } catch (_) { /* پیوست خراب — از خروجی حذف می‌شود */ }
      }
      const zip = await MiniZip.build(entries);
      U.download('دفترچه-آفلاین-کامل-' + Jalali.todayISO() + '.zip', zip);
      U.toast('خروجی کامل ZIP آماده شد (' + U.faNum(n) + ' پیوست)', 'ok');
    } catch (e) {
      U.toast('خطا در ساخت خروجی ZIP: ' + (e && e.message ? e.message : 'نامشخص'), 'err');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  /* ---------- خواندن و تشخیص نوع فایل پشتیبان ---------- */
  async function parseBackup(file) {
    if (/\.zip$/i.test(file.name || '')) {
      const entries = await MiniZip.read(file);
      let bj = entries.find(e => e.name === 'backup.json');
      if (!bj) bj = entries.find(e => e.name.indexOf('/') === -1 && /\.json$/i.test(e.name));
      if (!bj) throw new Error('در فایل ZIP هیچ backup.json پیدا نشد');
      const obj = JSON.parse(new TextDecoder().decode(bj.data));
      /* نقشهٔ id پیوست ← بایت‌های فایل */
      const blobMap = {};
      for (const e of entries) {
        const m = /^attachments\/([^/]+)\//.exec(e.name);
        if (m && e.data) blobMap[m[1]] = e.data;
      }
      return { obj, blobMap };
    }
    const obj = JSON.parse(await U.readFileText(file));
    return { obj, blobMap: null };
  }

  /* ---------- بازیابی ---------- */
  async function runImport(file) {
    if (!file) { U.toast('ابتدا فایل پشتیبان را انتخاب کنید', 'err'); return; }
    try {
      const { obj, blobMap } = await parseBackup(file);
      if (!obj || obj.app !== 'offline-notes' || !obj.data) {
        U.toast('فایل پشتیبان معتبر نیست', 'err');
        return;
      }

      if (importMode === 'replace') {
        const ok = await U.confirmDlg({
          title: 'جایگزینی کامل؟',
          text: 'همه داده‌های فعلی حذف و با فایل پشتیبان جایگزین می‌شود.',
          confirmText: 'جایگزینی کامل',
          danger: true
        });
        if (!ok) return;
        for (const s of CLEAR_STORES) await DB.clear(s);
        if (window.Templates && Templates.ensureBuiltins) await Templates.ensureBuiltins();
      }

      const d = obj.data || {};
      const now = new Date().toISOString();
      const st = {
        folders: 0, foldersSkip: 0, tags: 0, notes: 0, notesSkip: 0,
        tasks: 0, tasksSkip: 0, templates: 0, history: 0, historySkip: 0,
        settings: 0, att: 0, attNoBlob: 0
      };
      const existsIn = (store, id) => (importMode === 'merge' ? DB.get(store, id) : Promise.resolve(null));

      /* پوشه‌ها (قبل از یادداشت‌ها تا folderId معتبر بماند) */
      for (const rec of (d.folders || [])) {
        if (!rec || !rec.id) continue;
        if (await existsIn('folders', rec.id)) { st.foldersSkip++; continue; }
        await DB.put('folders', { ...rec });
        st.folders++;
      }

      /* برچسب‌ها — upsert بر اساس name */
      for (const rec of (d.tags || [])) {
        if (!rec || !rec.name) continue;
        const existed = await DB.get('tags', rec.name);
        await DB.put('tags', { ...rec, name: rec.name });
        if (!existed) st.tags++;
      }

      /* قالب‌ها — builtinهای موجود رد می‌شوند، سفارشی‌ها درج می‌شوند */
      for (const rec of (d.templates || [])) {
        if (!rec || !rec.id) continue;
        const existed = await DB.get('templates', rec.id);
        if (rec.builtin && existed) continue;
        await DB.put('templates', { ...rec });
        st.templates++;
      }

      /* یادداشت‌ها */
      for (const rec of (d.notes || [])) {
        if (!rec || !rec.id) continue;
        if (await existsIn('notes', rec.id)) { st.notesSkip++; continue; }
        await DB.put('notes', {
          ...rec,
          content: U.sanitize(rec.content || ''),
          updatedAt: rec.updatedAt || now
        });
        st.notes++;
      }

      /* کارها */
      for (const rec of (d.tasks || [])) {
        if (!rec || !rec.id) continue;
        if (await existsIn('tasks', rec.id)) { st.tasksSkip++; continue; }
        await DB.put('tasks', { ...rec });
        st.tasks++;
      }

      /* تاریخچهٔ نسخه‌ها — در برخورد id، نسخهٔ اصلی (موجود) حفظ می‌شود */
      for (const rec of (d.noteHistory || [])) {
        if (!rec || !rec.id) continue;
        if (await existsIn('noteHistory', rec.id)) { st.historySkip++; continue; }
        await DB.put('noteHistory', { ...rec });
        st.history++;
      }

      /* تنظیمات — کلید initialized انتقال داده نمی‌شود */
      for (const rec of (d.settings || [])) {
        if (!rec || !rec.key || rec.key === 'initialized') continue;
        await DB.put('settings', { ...rec });
        st.settings++;
      }

      /* پیوست‌ها */
      for (const rec of (d.attachmentsMeta || [])) {
        if (!rec || !rec.id) continue;
        if (blobMap) {
          /* ورودی ZIP: بایت فایل در دسترس است */
          const bytes = blobMap[rec.id];
          if (!bytes) { st.attNoBlob++; continue; }
          await DB.put('attachments', {
            ...rec,
            blob: new Blob([bytes], { type: rec.mime || 'application/octet-stream' })
          });
          st.att++;
        } else {
          /* ورودی JSON: فقط اگر رکورد از قبل با Blob موجود باشد، فراداده به‌روز می‌شود */
          const existed = await DB.get('attachments', rec.id);
          if (existed && existed.blob) {
            await DB.put('attachments', { ...rec, blob: existed.blob });
            st.att++;
          } else {
            st.attNoBlob++;
          }
        }
      }

      if (window.App && App.refreshCounts) await App.refreshCounts();
      U.toast('بازیابی انجام شد: ' + U.faNum(st.notes) + ' یادداشت، ' +
        U.faNum(st.folders) + ' پوشه، ' + U.faNum(st.tasks) + ' کار', 'ok');
      if (st.attNoBlob > 0) {
        setTimeout(() => U.toast(U.faNum(st.attNoBlob) +
          ' پیوست بدون فایل بود و نادیده گرفته شد (برای پیوست‌ها از خروجی ZIP استفاده کنید)', 'info'), 450);
      }
    } catch (e) {
      U.toast('خطا در بازیابی: ' + (e && e.message ? e.message : 'نامشخص'), 'err');
    }
  }

  /* ---------- رابط کاربری (idempotent — هر بار innerHTML از نو ساخته می‌شود) ---------- */
  function mountUI(container) {
    if (!container) return;
    const modeBtn = (mode, label) =>
      '<button type="button" class="btn sm' + (importMode === mode ? ' btn-primary' : '') + '"' +
      ' data-bmode="' + mode + '" aria-pressed="' + (importMode === mode) + '">' + label + '</button>';

    container.innerHTML =
      '<div class="card">' +
        '<div class="card-title">' + Ico('download') + ' خروجی JSON (بدون پیوست‌ها)</div>' +
        '<p class="hint">همه یادداشت‌ها، پوشه‌ها، برچسب‌ها، کارها، قالب‌ها، تاریخچه و تنظیمات در یک فایل JSON سبک. محتوای فایل‌های پیوست در این خروجی نمی‌آید.</p>' +
        '<button type="button" class="btn btn-primary" data-bact="export-json">دریافت خروجی JSON</button>' +
      '</div>' +
      '<div class="card">' +
        '<div class="card-title">' + Ico('archive') + ' خروجی کامل ZIP (با پیوست‌ها)</div>' +
        '<p class="hint">همان خروجی JSON به‌همراه محتوای کامل پیوست‌ها در یک فایل ZIP — بهترین گزینه برای انتقال کامل به دستگاه دیگر.</p>' +
        '<button type="button" class="btn btn-primary" data-bact="export-zip">دریافت خروجی کامل ZIP</button>' +
      '</div>' +
      '<div class="card">' +
        '<div class="card-title">' + Ico('restore') + ' بازیابی از فایل</div>' +
        '<p class="hint">فایل پشتیبان (JSON یا ZIP) را انتخاب و بازیابی کنید.</p>' +
        '<input type="file" class="input" id="backup-file-input" accept=".json,.zip">' +
        '<label class="lbl">حالت بازیابی</label>' +
        '<div role="group" style="display:flex;gap:8px;flex-wrap:wrap;margin:6px 0">' +
          modeBtn('merge', 'ادغام با داده‌های فعلی') +
          modeBtn('replace', 'جایگزینی کامل') +
        '</div>' +
        '<p class="hint">در حالت ادغام، موارد تکراری نادیده گرفته می‌شوند؛ در حالت جایگزینی، همهٔ داده‌های فعلی پاک و با فایل پشتیبان عوض می‌شود.</p>' +
        '<button type="button" class="btn btn-primary" data-bact="run-import">بازیابی</button>' +
        '<div class="vault-warning">' + Ico('alert') + ' فایل پشتیبان شامل داده‌های شماست — آن را امن نگه دارید. محتوای گاوصندوق رمزها در پشتیبان‌ها نمی‌آید (طراحی امنیتی).</div>' +
      '</div>';

    const q = sel => container.querySelector(sel);

    q('[data-bact="export-json"]').onclick = e => exportJSON(e.currentTarget);
    q('[data-bact="export-zip"]').onclick = e => exportZIP(e.currentTarget);

    container.querySelectorAll('[data-bmode]').forEach(b => {
      b.onclick = () => {
        importMode = b.dataset.bmode === 'replace' ? 'replace' : 'merge';
        container.querySelectorAll('[data-bmode]').forEach(x => {
          const on = x.dataset.bmode === importMode;
          x.classList.toggle('btn-primary', on);
          x.setAttribute('aria-pressed', String(on));
        });
      };
    });

    q('[data-bact="run-import"]').onclick = () => {
      const inp = q('#backup-file-input');
      const f = inp && inp.files && inp.files[0];
      runImport(f);
    };
  }

  return { mountUI, exportJSON, exportZIP, runImport };
})();
