/* db.js — لایه ذخیره‌سازی IndexedDB با اسکیمای نسخه‌پذیر */
'use strict';
const DB = (() => {
  const NAME = 'OfflineNotesDB';
  const VERSION = 1;
  let _db = null;

  /* نُه موجودیت (§13) */
  const STORES = {
    notes:            { keyPath: 'id',    indexes: ['folderId', 'parentId', 'updatedAt', 'createdAt', 'deleted', 'archived', 'pinned'] },
    folders:          { keyPath: 'id',    indexes: ['parentId', 'order'] },
    tags:             { keyPath: 'name',  indexes: [] },
    tasks:            { keyPath: 'id',    indexes: ['date', 'done', 'kind'] },
    attachments:      { keyPath: 'id',    indexes: ['noteId'] },
    templates:        { keyPath: 'id',    indexes: ['builtin'] },
    settings:         { keyPath: 'key',   indexes: [] },
    noteHistory:      { keyPath: 'id',    indexes: ['noteId', 'savedAt'] },
    encryptedSecrets: { keyPath: 'id',    indexes: [] }
  };

  function open() {
    return new Promise((res, rej) => {
      const rq = indexedDB.open(NAME, VERSION);
      rq.onupgradeneeded = e => {
        const db = e.target.result;
        for (const [name, cfg] of Object.entries(STORES)) {
          let st;
          if (!db.objectStoreNames.contains(name)) {
            st = db.createObjectStore(name, { keyPath: cfg.keyPath });
          } else {
            st = e.target.transaction.objectStore(name);
          }
          cfg.indexes.forEach(ix => { if (!st.indexNames.contains(ix)) st.createIndex(ix, ix); });
        }
      };
      rq.onsuccess = () => {
        _db = rq.result;
        _db.onversionchange = () => { _db.close(); _db = null; };
        res();
      };
      rq.onerror = () => rej(rq.error);
      rq.onblocked = () => rej(new Error('IndexedDB blocked'));
    });
  }

  const ensure = () => { if (!_db) throw new Error('DB not opened'); return _db; };
  const tx = (store, mode) => ensure().transaction(store, mode).objectStore(store);
  const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

  return {
    NAME, VERSION,
    open,
    get isReady() { return !!_db; },
    put: (s, o) => req(tx(s, 'readwrite').put(o)),
    add: (s, o) => req(tx(s, 'readwrite').add(o)),
    get: (s, id) => req(tx(s, 'readonly').get(id)),
    getAll: s => req(tx(s, 'readonly').getAll()),
    byIndex: (s, ix, q) => req(tx(s, 'readonly').index(ix).getAll(q)),
    del: (s, id) => req(tx(s, 'readwrite').delete(id)),
    clear: s => req(tx(s, 'readwrite').clear()),
    count: s => req(tx(s, 'readonly').count()),

    async getSetting(key, def) {
      try { const r = await req(tx('settings', 'readonly').get(key)); return r ? r.value : def; }
      catch (_) { return def; }
    },
    async setSetting(key, value) {
      await req(tx('settings', 'readwrite').put({ key, value }));
    }
  };
})();
window.DB = DB;
