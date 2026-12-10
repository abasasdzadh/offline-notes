/* vault.js — گاوصندوق رمزها: Web Crypto (PBKDF2 + AES-GCM)، کاملاً محلی + رابط کاربری */
'use strict';
const Vault = (() => {
  const ITER = 250000;
  let _key = null;

  const b64 = buf => { const b = new Uint8Array(buf); let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s); };
  const unb64 = s => { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };

  async function deriveKey(pw, salt) {
    const km = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: ITER, hash: 'SHA-256' }, km, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function encJson(key, obj) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(obj)));
    return { iv: b64(iv), ct: b64(ct) };
  }
  async function decJson(key, rec) {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(rec.iv) }, key, unb64(rec.ct));
    return JSON.parse(new TextDecoder().decode(pt));
  }

  const meta = () => DB.get('encryptedSecrets', 'meta');
  const isSetup = async () => !!(await meta());
  const unlocked = () => !!_key;

  async function setup(pw) {
    if (await isSetup()) throw new Error('already-setup');
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const key = await deriveKey(pw, salt);
    const verifier = await encJson(key, { v: 'vault-ok-v1' });
    await DB.put('encryptedSecrets', { id: 'meta', salt: b64(salt), iterations: ITER, verifier });
    _key = key;
    armIdleLock();
    return true;
  }

  async function unlock(pw) {
    const m = await meta();
    if (!m) throw new Error('not-setup');
    try {
      const key = await deriveKey(pw, unb64(m.salt));
      const v = await decJson(key, m.verifier);
      if (v.v !== 'vault-ok-v1') throw new Error('bad-password');
      _key = key;
      armIdleLock();
      return true;
    } catch (e) { throw new Error('bad-password'); }
  }

  function lock() { _key = null; stopIdleLock(); renderIfActive(); }

  /* ===== قفل خودکار بعد از ۵ دقیقه بی‌کاری ===== */
  let idleTimer = null;
  const IDLE_MS = 5 * 60 * 1000;
  function armIdleLock() {
    stopIdleLock();
    if (!_key) return;
    idleTimer = setTimeout(() => {
      if (_key) { _key = null; renderIfActive(); U.toast('گاوصندوق بعد از ۵ دقیقه بی‌کاری قفل شد', 'ok'); }
    }, IDLE_MS);
  }
  function stopIdleLock() { if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; } }
  function renderIfActive() {
    try {
      if (App.state && App.state.view === 'vault' && typeof render === 'function') render();
    } catch (_) {}
  }
  ['mousedown', 'keydown', 'touchstart', 'visibilitychange'].forEach(ev =>
    document.addEventListener(ev, () => { if (_key) armIdleLock(); else stopIdleLock(); }, { passive: true }));

  async function add({ title, value, note = '' }) {
    if (!_key) throw new Error('locked');
    const rec = await encJson(_key, { value, note });
    const id = U.uid();
    await DB.put('encryptedSecrets', { id, title, data: rec, createdAt: new Date().toISOString() });
    return id;
  }

  async function list() {
    const all = await DB.getAll('encryptedSecrets');
    return all.filter(r => r.id !== 'meta').sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }

  async function reveal(id) {
    if (!_key) throw new Error('locked');
    const r = await DB.get('encryptedSecrets', id);
    if (!r) return null;
    return decJson(_key, r.data);
  }

  async function del(id) { await DB.del('encryptedSecrets', id); }

  async function changePassword(oldPw, newPw) {
    const m = await meta();
    if (!m) throw new Error('not-setup');
    const ok = await deriveKey(oldPw, unb64(m.salt));
    try { await decJson(ok, m.verifier); } catch (_) { throw new Error('bad-password'); }
    const items = await list();
    const vals = [];
    for (const it of items) {
      vals.push({ id: it.id, title: it.title, createdAt: it.createdAt, payload: await decJson(ok, it.data) });
    }
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const nk = await deriveKey(newPw, salt);
    for (const v of vals) {
      const data = await encJson(nk, v.payload);
      await DB.put('encryptedSecrets', { id: v.id, title: v.title, data, createdAt: v.createdAt });
    }
    const verifier = await encJson(nk, { v: 'vault-ok-v1' });
    await DB.put('encryptedSecrets', { id: 'meta', salt: b64(salt), iterations: ITER, verifier });
    _key = nk;
    return true;
  }

  async function wipe() { await DB.clear('encryptedSecrets'); _key = null; }

  /* ================= رابط کاربری ================= */
  const el = id => U.$('#' + id);

  function render() {
    _render();
  }

  async function _render() {
    const setupEl = el('vault-setup'), lockEl = el('vault-lock'), openEl = el('vault-open');
    const ready = await isSetup();
    setupEl.classList.toggle('hidden', ready);
    lockEl.classList.toggle('hidden', !ready || unlocked());
    openEl.classList.toggle('hidden', !ready || !unlocked());
    if (ready && unlocked()) await renderList();
    if (ready && !unlocked()) {
      const m = await meta();
      const hint = el('vault-lock-hint');
      if (hint) hint.textContent = 'همه رازها با رمز اصلی شما رمزنگاری شده‌اند (' + Math.round(m.iterations / 1000) + ' هزار تکرار PBKDF2).';
    }
  }

  async function renderList() {
    const box = el('sec-list');
    const items = await list();
    if (!items.length) {
      box.innerHTML = '<div class="empty-state"><div class="empty-ico">' + Ico('lock') + '</div><div class="empty-title">گاوصندوق خالی است</div><div class="empty-text">مقدار توکن‌ها و رمزها را با فرم بالا اضافه کنید؛ فقط متن رمزنگاری‌شده ذخیره می‌شود.</div></div>';
      return;
    }
    box.innerHTML = items.map(it =>
      '<div class="sec-item" data-id="' + U.esc(it.id) + '">' +
      '<div class="sec-head"><span class="sec-title">' + U.esc(it.title) + '</span>' +
      '<span class="sec-actions">' +
      '<button class="icon-btn" data-act="reveal" title="نمایش مقدار">' + Ico('eye') + '</button>' +
      '<button class="icon-btn" data-act="copy" title="کپی مقدار">' + Ico('copy') + '</button>' +
      '<button class="icon-btn" data-act="del" title="حذف">' + Ico('trash') + '</button>' +
      '</span></div>' +
      '<div class="sec-value hidden" data-role="value">••••••••••</div>' +
      '<div class="sec-note" data-role="note"></div>' +
      '</div>'
    ).join('');
    for (const it of items) {
      const row = box.querySelector('.sec-item[data-id="' + CSS.escape(it.id) + '"]');
      if (!row) continue;
      try {
        const pl = await reveal(it.id);
        row.querySelector('[data-role=note]').textContent = pl.note || '';
        row.querySelector('[data-role=value]').textContent = pl.value;
      } catch (_) { /* قفل شده */ }
      row.querySelector('[data-act=reveal]').onclick = () => {
        const v = row.querySelector('[data-role=value]');
        v.classList.toggle('hidden');
      };
      row.querySelector('[data-act=copy]').onclick = async () => {
        const pl = await reveal(it.id);
        await U.copyText(pl.value);
        U.toast('مقدار در حافظه کپی شد ✓', 'ok');
      };
      row.querySelector('[data-act=del]').onclick = async () => {
        const ok = await U.confirmDlg({ title: 'حذف این راز؟', text: 'مقدار رمزنگاری‌شدهٔ «' + U.esc(it.title) + '» برای همیشه حذف می‌شود.', confirmText: 'حذف', danger: true });
        if (ok) { await del(it.id); renderList(); U.toast('حذف شد', 'ok'); }
      };
    }
  }

  function bind() {
    el('vault-setup-btn').onclick = async () => {
      const p1 = el('vault-pw1').value, p2 = el('vault-pw2').value;
      if (p1.length < 8) return U.toast('رمز اصلی باید دست‌کم ۸ نویسه باشد', 'err');
      if (p1 !== p2) return U.toast('تکرار رمز مطابقت ندارد', 'err');
      try {
        await setup(p1);
        el('vault-pw1').value = el('vault-pw2').value = '';
        U.toast('گاوصندوق راه‌اندازی شد ✓', 'ok');
        _render();
      } catch (e) { U.toast('خطا در راه‌اندازی: ' + e.message, 'err'); }
    };
    el('vault-unlock-btn').onclick = async () => {
      const pw = el('vault-pw').value;
      if (!pw) return U.toast('رمز اصلی را وارد کنید', 'err');
      try {
        await unlock(pw);
        el('vault-pw').value = '';
        U.toast('گاوصندوق باز شد ✓', 'ok');
        _render();
      } catch (e) { U.toast('رمز اصلی اشتباه است', 'err'); }
    };
    el('vault-pw').addEventListener('keydown', e => { if (e.key === 'Enter') el('vault-unlock-btn').click(); });
    el('sec-add').onclick = async () => {
      const title = el('sec-title').value.trim(), value = el('sec-value').value, note = el('sec-note').value.trim();
      if (!title || !value) return U.toast('عنوان و مقدار رمز لازم است', 'err');
      await add({ title, value, note });
      el('sec-title').value = el('sec-value').value = el('sec-note').value = '';
      U.toast('در گاوصندوق ذخیره شد ✓', 'ok');
      renderList();
    };
    el('vault-lock-now').onclick = () => { lock(); U.toast('گاوصندوق قفل شد', 'ok'); _render(); };
    el('vault-change-pw').onclick = async () => {
      const oldPw = await U.promptDlg({ title: 'تغییر رمز اصلی', label: 'رمز اصلی فعلی', type: 'password' });
      if (!oldPw) return;
      const newPw = await U.promptDlg({ title: 'تغییر رمز اصلی', label: 'رمز جدید (دست‌کم ۸ نویسه)', type: 'password' });
      if (!newPw) return;
      try {
        await changePassword(oldPw, newPw);
        U.toast('رمز اصلی تغییر کرد؛ همه رازها با رمز جدید رمزنگاری شدند ✓', 'ok');
        renderList();
      } catch (e) { U.toast('رمز فعلی اشتباه است', 'err'); }
    };
  }

  return { ITER, isSetup, unlocked, setup, unlock, lock, add, list, reveal, del, changePassword, wipe, render, bind };
})();
window.Vault = Vault;
