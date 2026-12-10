/* jalali.js — تبدیل و قالب‌بندی تاریخ شمسی/میلادی، بدون هیچ کتابخانه خارجی */
'use strict';
const Jalali = (() => {
  const monthNamesJ = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
  const monthNamesG = ['ژانویه', 'فوریه', 'مارس', 'آوریل', 'مه', 'ژوئن', 'جولای', 'اوت', 'سپتامبر', 'اکتبر', 'نوامبر', 'دسامبر'];
  const weekDays = ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه'];
  const weekDaysShort = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'];

  const div = (a, b) => Math.floor(a / b);

  function toJ(gy, gm, gd) {
    const g_d_m = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
    let jy = (gy <= 1600) ? 0 : 979;
    gy -= (gy <= 1600) ? 621 : 1600;
    const gy2 = (gm > 2) ? (gy + 1) : gy;
    let days = (365 * gy) + div(gy2 + 3, 4) - div(gy2 + 99, 100) + div(gy2 + 399, 400) - 80 + gd + g_d_m[gm - 1];
    jy += 33 * div(days, 12053);
    days %= 12053;
    jy += 4 * div(days, 1461);
    days %= 1461;
    if (days > 365) { jy += div(days - 1, 365); days = (days - 1) % 365; }
    const jm = (days < 186) ? 1 + div(days, 31) : 7 + div(days - 186, 30);
    const jd = 1 + ((days < 186) ? (days % 31) : ((days - 186) % 30));
    return { jy, jm, jd };
  }

  function toG(jy, jm, jd) {
    let gy = (jy <= 979) ? 621 : 1600;
    jy -= (jy <= 979) ? 0 : 979;
    let days = (365 * jy) + (div(jy, 33) * 8) + div((jy % 33) + 3, 4) + 78 + jd + ((jm < 7) ? (jm - 1) * 31 : ((jm - 1) * 30) + 6);
    gy += 400 * div(days, 146097);
    days %= 146097;
    if (days >= 36525) {
      gy += 100 * div(--days, 36524);
      days %= 36524;
      if (days >= 365) days++;
    }
    gy += 4 * div(days, 1461);
    days %= 1461;
    if (days >= 366) { gy += div(days - 1, 365); days = (days - 1) % 365; }
    let gd = days + 1;
    const leap = ((gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0);
    const sal_a = [0, 31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    let gm;
    for (gm = 1; gm <= 12 && gd > sal_a[gm]; gm++) gd -= sal_a[gm];
    return { gy, gm, gd };
  }

  const p2 = n => String(n).padStart(2, '0');
  const isoOf = d => d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
  const dateOfISO = iso => { const [y, m, dd] = iso.split('-').map(Number); return new Date(y, m - 1, dd); };
  const todayISO = () => isoOf(new Date());
  const fa = s => (window.U ? U.faDigits(String(s)) : String(s));

  function calendar() { return (window.Settings && Settings.calendar()) || 'jalali'; }

  function isDayISO(iso) { return /^\d{4}-\d{2}-\d{2}$/.test(iso || ''); }

  /* قالب اصلی نمایش تاریخ؛ iso می‌تواند «YYYY-MM-DD» یا ISO کامل زمان‌دار باشد */
  function fmt(iso, withTime = false) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d)) return '—';
    let s;
    if (calendar() === 'jalali') {
      const { jy, jm, jd } = toJ(d.getFullYear(), d.getMonth() + 1, d.getDate());
      s = fa(jd) + ' ' + monthNamesJ[jm - 1] + ' ' + fa(jy);
    } else {
      s = fa(d.getDate()) + ' ' + monthNamesG[d.getMonth()] + ' ' + fa(d.getFullYear());
    }
    if (withTime) {
      const hh = p2(d.getHours()), mm = p2(d.getMinutes());
      s += '، ' + fa(hh + ':' + mm);
    }
    return s;
  }

  function fmtLong(iso, withTime = false) {
    const d = new Date(iso);
    if (isNaN(d)) return '—';
    return weekDays[(d.getDay() + 1) % 7] + ' ' + fmt(iso, withTime);
  }

  /* ایندکس روز هفته فارسی: شنبه=0 … جمعه=6 */
  const faDow = d => (d.getDay() + 1) % 7;

  /* شبکه ماه: آرایه‌ای از ۴۲ سلول {iso, d, inMonth, isToday} */
  function monthGrid(year, month, mode) {
    let firstDate;
    if (mode === 'j') {
      const g = toG(year, month, 1);
      firstDate = new Date(g.gy, g.gm - 1, g.gd);
    } else {
      firstDate = new Date(year, month - 1, 1);
    }
    const start = new Date(firstDate);
    start.setDate(start.getDate() - faDow(firstDate));
    const cells = [];
    const tIso = todayISO();
    for (let i = 0; i < 42; i++) {
      const c = new Date(start);
      c.setDate(start.getDate() + i);
      const iso = isoOf(c);
      cells.push({
        iso,
        d: c.getDate(),
        inMonth: mode === 'j'
          ? (toJ(c.getFullYear(), c.getMonth() + 1, c.getDate()).jm === month)
          : (c.getMonth() === month - 1),
        isToday: iso === tIso
      });
    }
    return cells;
  }

  /* عنوان ماه در دو تقویم */
  function monthTitle(year, month, mode) {
    return mode === 'j'
      ? monthNamesJ[month - 1] + ' ' + fa(year)
      : monthNamesG[month - 1] + ' ' + fa(year);
  }

  /* ایندکس ماه/سال امروز در هر دو تقویم */
  function nowParts(mode) {
    const d = new Date();
    if (mode === 'j') { const { jy, jm } = toJ(d.getFullYear(), d.getMonth() + 1, d.getDate()); return { y: jy, m: jm }; }
    return { y: d.getFullYear(), m: d.getMonth() + 1 };
  }

  function shiftMonth(y, m, delta) {
    let mm = m + delta, yy = y;
    while (mm < 1) { mm += 12; yy--; }
    while (mm > 12) { mm -= 12; yy++; }
    return { y: yy, m: mm };
  }

  function addDays(iso, n) {
    const d = dateOfISO(iso);
    d.setDate(d.getDate() + n);
    return isoOf(d);
  }

  function diffDays(a, b) {
    return Math.round((dateOfISO(b) - dateOfISO(a)) / 86400000);
  }

  /* تبدیل مقدار input[type=date] (میلادی) به ISO — همان استاندارد ذخیره‌سازی */
  const fromInput = v => v || null;

  return {
    monthNamesJ, monthNamesG, weekDays, weekDaysShort,
    toJ, toG, isoOf, dateOfISO, todayISO, isDayISO,
    fmt, fmtLong, faDow, monthGrid, monthTitle, nowParts, shiftMonth,
    addDays, diffDays, fromInput
  };
})();
window.Jalali = Jalali;
