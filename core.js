/* Kundalik: pure logic (no DOM). Used by app.js and by tests in Node. */
(function (root) {
  "use strict";

  const HABITS = [
    { id: "wake", text: "05:30 da turdim" },
    { id: "exercise", text: "Ertalabki mashq (15-20 daqiqa)" },
    { id: "breakfast", text: "Nonushta" },
    { id: "lunch", text: "Tushlik" },
    { id: "sport", text: "Sport 18:30-19:15", days: [2, 4] }, // 2 = Tuesday, 4 = Thursday
    { id: "water", text: "2 litr suv" },
    { id: "book", text: "Kitob 20 daqiqa" },
    { id: "sleep", text: "22:00 da yotdim" },
  ];

  const WEEKDAYS = ["Yakshanba", "Dushanba", "Seshanba", "Chorshanba", "Payshanba", "Juma", "Shanba"];
  const WEEKDAYS_SHORT = ["Ya", "Du", "Se", "Ch", "Pa", "Ju", "Sh"];
  const MONTHS = ["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr"];

  const STREAK_THRESHOLD = 0.7;

  const DEFAULT_SCHEDULE = [
    ["05:30", "Uyg'onish, yuz-qo'l yuvish, 1 stakan suv"],
    ["05:40-06:00", "Yengil mashq: cho'zilish, otjimaniya, prisedanie"],
    ["06:15", "Nonushta: tuxum, non, choy yoki bo'tqa"],
    ["06:40", "Kiyinish, sumkani tayyorlash"],
    ["07:00", "Qo'shko'pirdan Urganchga yo'l (audio kitob)"],
    ["08:30 (10:00)-13:00", "Institutda dars"],
    ["13:00-14:00", "Tushlik"],
    ["14:00-14:50", "Dam olish yoki uy vazifasi"],
    ["15:00-16:40", "Data'da dars (Word va kitob o'qish)"],
    ["16:40-18:00", "Uyga qaytish"],
    ["18:00-18:30", "Dam olish, meva yoki choy"],
    ["18:30-19:15", "Sport (seshanba va payshanba)"],
    ["19:30", "Kechki ovqat"],
    ["20:00-21:15", "O'qish, uy vazifasi"],
    ["21:15-21:45", "Telefon, dam olish"],
    ["22:00", "Uyqu"],
  ];

  const DEFAULT_BOOKS = [
    ["Shum bola", "G'afur G'ulom"],
    ["Sariq devni minib", "Xudoyberdi To'xtaboyev"],
    ["O'tkan kunlar", "Abdulla Qodiriy"],
    ["Mehrobdan chayon", "Abdulla Qodiriy"],
    ["Ona tili darsligi (5-7-sinf)", ""],
    ["O'zbek tilining imlo lug'ati", ""],
  ];

  const BOOK_STATUSES = ["O'qilmagan", "O'qiyapman", "Tugatdim"];

  /* ---------- dates (always local time, never UTC) ---------- */
  function pad(n) { return String(n).padStart(2, "0"); }
  function dateKey(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function parseKey(k) {
    const p = k.split("-").map(Number);
    return new Date(p[0], p[1] - 1, p[2], 12, 0, 0);
  }
  function addDays(k, n) { const d = parseKey(k); d.setDate(d.getDate() + n); return dateKey(d); }
  function weekday(k) { return parseKey(k).getDay(); }
  function weekdayName(k) { return WEEKDAYS[weekday(k)]; }
  function prettyDate(k) { const d = parseKey(k); return d.getDate() + " " + MONTHS[d.getMonth()] + " " + d.getFullYear(); }
  function lastNDays(today, n) { const out = []; for (let i = n - 1; i >= 0; i--) out.push(addDays(today, -i)); return out; }

  /* ---------- ids ---------- */
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

  /* ---------- state ---------- */
  function defaultState(today) {
    return {
      version: 1,
      startDate: today,
      days: {},
      schedule: DEFAULT_SCHEDULE.map(([time, text]) => ({ id: uid(), time, text })),
      books: DEFAULT_BOOKS.map(([title, author]) => ({ id: uid(), title, author, status: "O'qilmagan", start: "", end: "" })),
      words: [],
    };
  }

  function isValidState(s) {
    return !!s && typeof s === "object" && s.days && typeof s.days === "object" &&
      Array.isArray(s.schedule) && Array.isArray(s.books) && Array.isArray(s.words);
  }

  /* ---------- habits and score ---------- */
  function habitsFor(k) { const wd = weekday(k); return HABITS.filter((h) => !h.days || h.days.includes(wd)); }
  function isSportDay(k) { const wd = weekday(k); return wd === 2 || wd === 4; }

  // Fraction 0..1 of today's scheduled habits that are ticked.
  function scoreRaw(state, k) {
    const hs = habitsFor(k);
    const day = state.days[k];
    if (!day || !day.checks) return 0;
    const done = hs.filter((h) => day.checks[h.id]).length;
    return done / hs.length;
  }
  function scorePct(state, k) { return Math.round(scoreRaw(state, k) * 100); }
  function doneCount(state, k) {
    const day = state.days[k];
    if (!day || !day.checks) return 0;
    return habitsFor(k).filter((h) => day.checks[h.id]).length;
  }

  // Days in a row with score >= 70%. Today counts if it already reached 70%;
  // otherwise the streak is counted up to yesterday (today is still in progress).
  function streak(state, today) {
    let k = today;
    if (scoreRaw(state, k) < STREAK_THRESHOLD) k = addDays(k, -1);
    let n = 0;
    for (let i = 0; i < 3660; i++) {
      if (scoreRaw(state, k) >= STREAK_THRESHOLD) { n++; k = addDays(k, -1); } else break;
    }
    return n;
  }

  // Average score (0..100) over the last n days including today.
  // Days before the app was first used are skipped. Returns null if no days.
  function averagePct(state, today, n) {
    const keys = lastNDays(today, n).filter((k) => !state.startDate || k >= state.startDate);
    if (!keys.length) return null;
    const sum = keys.reduce((a, k) => a + scoreRaw(state, k), 0);
    return Math.round((sum / keys.length) * 100);
  }

  function sportDaysInMonth(state, today) {
    const prefix = today.slice(0, 7);
    return Object.keys(state.days).filter((k) =>
      k.startsWith(prefix) && k <= today && isSportDay(k) && state.days[k].checks && state.days[k].checks.sport
    ).length;
  }

  function totalWordsCount(state) {
    return Object.values(state.days).reduce((a, d) => a + (Number(d.words) > 0 ? Number(d.words) : 0), 0);
  }

  /* ---------- schedule ---------- */
  function toMin(hhmm) { const p = hhmm.split(":").map(Number); return p[0] * 60 + p[1]; }
  function parseTimeRange(str) {
    const m = String(str).match(/\d{1,2}:\d{2}/g);
    if (!m) return null;
    const start = toMin(m[0]);
    const end = m.length > 1 && str.includes("-") ? toMin(m[m.length - 1]) : null;
    return { start, end };
  }

  function sortSchedule(items) {
    return items.slice().sort((a, b) => {
      const ra = parseTimeRange(a.time), rb = parseTimeRange(b.time);
      return (ra ? ra.start : 9999) - (rb ? rb.start : 9999);
    });
  }

  // items must be sorted. Returns { current: id|null, next: id|null }.
  // An item without an end time lasts until the next item starts.
  function scheduleStatus(items, nowMin) {
    const timed = items.map((it) => ({ it, r: parseTimeRange(it.time) })).filter((x) => x.r);
    if (!timed.length) return { current: null, next: null };
    let current = null;
    for (let i = 0; i < timed.length; i++) {
      const s = timed[i].r.start;
      let e = timed[i].r.end;
      if (e == null) e = i + 1 < timed.length ? timed[i + 1].r.start : timed[0].r.start + 1440;
      if (e <= s) e += 1440;
      if ((nowMin >= s && nowMin < e) || (nowMin + 1440 >= s && nowMin + 1440 < e)) current = timed[i].it.id;
    }
    let next = null;
    const later = timed.find((x) => x.r.start > nowMin);
    next = (later || timed[0]).it.id;
    if (next === current) next = null;
    return { current, next };
  }

  const api = {
    HABITS, WEEKDAYS, WEEKDAYS_SHORT, MONTHS, BOOK_STATUSES, STREAK_THRESHOLD,
    pad, dateKey, parseKey, addDays, weekday, weekdayName, prettyDate, lastNDays, uid,
    defaultState, isValidState, habitsFor, isSportDay, scoreRaw, scorePct, doneCount,
    streak, averagePct, sportDaysInMonth, totalWordsCount,
    parseTimeRange, sortSchedule, scheduleStatus,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Core = api;
})(typeof self !== "undefined" ? self : this);
