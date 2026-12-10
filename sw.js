/* sw.js — Service Worker: کش کامل منابع برای اجرای صددرصدی آفلاین */
'use strict';
const VERSION = 'ofn-v2.0.1';
const CORE_CACHE = VERSION + '-core';
const RUNTIME_CACHE = VERSION + '-runtime';

/* همه فایل‌های برنامه — مسیرهای نسبی (سازگار با GitHub Pages زیرپوشه) */
const PRECACHE = [
  './',
  './index.html',
  './guide.html',
  './manifest.json',
  './css/style.css',
  './js/icons.js',
  './js/utils.js',
  './js/db.js',
  './js/jalali.js',
  './js/zip.js',
  './js/vault.js',
  './js/templates.js',
  './js/sidebar.js',
  './js/list.js',
  './js/search.js',
  './js/calendar.js',
  './js/backup.js',
  './js/settings.js',
  './js/editor.js',
  './js/app.js',
  './fonts/Vazirmatn-Regular.woff2?v=2',
  './fonts/Vazirmatn-Medium.woff2?v=2',
  './fonts/Vazirmatn-Bold.woff2?v=2',
  './icons/icon-32.png',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png'
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CORE_CACHE).then(async c => {
      /* نصب هر منبع جداگانه با cache:'reload' — هیچ پاسخ کهنه یا 404 از کش HTTP مرورگر ذخیره نمی‌شود،
         و خطای یک فایل، نصب بقیه را از کار نمی‌اندازد */
      await Promise.allSettled(
        PRECACHE.map(u =>
          fetch(new Request(u, { cache: 'reload' })).then(res => {
            if (!res.ok) throw new Error(u + ' -> ' + res.status);
            return c.put(u, res.clone());
          })
        )
      );
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => !k.startsWith(VERSION)).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return; // فقط منابع خود برنامه

  /* ناوبری: اول شبکه، در نبود اینترنت از کش */
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then(res => {
          const copy = res.clone();
          caches.open(CORE_CACHE).then(c => c.put('./index.html', copy)).catch(() => {});
          return res;
        })
        .catch(() => caches.match('./index.html'))
    );
    return;
  }

  /* سایر منابع: اول کش، سپس شبکه و افزودن به کش زمان اجرا */
  e.respondWith(
    caches.match(req).then(hit => {
      if (hit) return hit;
      return fetch(req).then(res => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(RUNTIME_CACHE).then(c => c.put(req, copy)).catch(() => {});
        }
        return res;
      }).catch(() => caches.match('./index.html'));
    })
  );
});
