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

  /* ---------- notifications (used by the iPhone app) ---------- */
  const NOTIFS = [
    { key: "wake", body: "Tur! Yangi kun boshlandi", when: "Har kuni", time: "05:30", weekdays: null, ids: [101] },
    { key: "sport", body: "Sport vaqti!", when: "Seshanba va payshanba", time: "18:30", weekdays: [3, 5], ids: [102, 103] }, // 1 = Sunday (iOS)
    { key: "evening", body: "Bugungi belgilarni qo'ying", when: "Har kuni", time: "21:15", weekdays: null, ids: [104] },
  ];
  const NOTIF_IDS = [101, 102, 103, 104];
  const TEST_NOTIF_ID = 199;

  function validTime(t) { return typeof t === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(t); }

  function defaultNotifSettings() {
    const o = {};
    NOTIFS.forEach((n) => { o[n.key] = { on: true, time: n.time }; });
    return o;
  }

  // Fills in missing fields so old saved data and imported files keep working.
  function normalizeState(s) {
    if (!s.settings || typeof s.settings !== "object") s.settings = {};
    const cur = s.settings.notifications && typeof s.settings.notifications === "object" ? s.settings.notifications : {};
    const out = {};
    NOTIFS.forEach((n) => {
      const c = cur[n.key] || {};
      out[n.key] = { on: typeof c.on === "boolean" ? c.on : true, time: validTime(c.time) ? c.time : n.time };
    });
    s.settings.notifications = out;
    if (!s.settings.askedPermission) s.settings.askedPermission = false;
    return s;
  }

  // Builds the list for LocalNotifications.schedule({ notifications }).
  function buildNotifications(notifSettings) {
    const list = [];
    NOTIFS.forEach((n) => {
      const st = notifSettings && notifSettings[n.key];
      if (!st || !st.on || !validTime(st.time)) return;
      const [hour, minute] = st.time.split(":").map(Number);
      const days = n.weekdays || [null];
      days.forEach((wd, i) => {
        const on = { hour, minute };
        if (wd) on.weekday = wd;
        list.push({ id: n.ids[i], title: "Kundalik", body: n.body, schedule: { on, repeats: true, allowWhileIdle: true } });
      });
    });
    return list;
  }

  /* ---------- iPhone Calendar (.ics) for the web version ---------- */
  const ICS_TZ = "Asia/Samarkand"; // UTC+5, no daylight saving
  const ICS_BYDAY = { 1: "SU", 2: "MO", 3: "TU", 4: "WE", 5: "TH", 6: "FR", 7: "SA" };

  function icsEscape(s) { return String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n"); }
  // RFC 5545: lines longer than 75 octets are folded with CRLF + space.
  function icsFold(line) {
    const bytes = (s) => (typeof TextEncoder !== "undefined" ? new TextEncoder().encode(s).length : Buffer.byteLength(s));
    if (bytes(line) <= 75) return line;
    const out = []; let cur = "";
    for (const ch of line) {
      if (bytes(cur + ch) > (out.length ? 74 : 75)) { out.push(cur); cur = ""; }
      cur += ch;
    }
    out.push(cur);
    return out.join("\r\n ");
  }
  function icsUtcStamp(d) {
    return d.getUTCFullYear() + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate()) + "T" + pad(d.getUTCHours()) + pad(d.getUTCMinutes()) + pad(d.getUTCSeconds()) + "Z";
  }

  // Builds one calendar with a repeating event + on-time alarm per enabled reminder.
  // today: "YYYY-MM-DD" (first day of the series), now: Date for DTSTAMP.
  function buildICS(notifSettings, today, now) {
    now = now || new Date();
    const L = [
      "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Kundalik//Eslatmalar//UZ", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
      "X-WR-CALNAME:Kundalik", "X-WR-TIMEZONE:" + ICS_TZ,
      "BEGIN:VTIMEZONE", "TZID:" + ICS_TZ,
      "BEGIN:STANDARD", "DTSTART:19700101T000000", "TZOFFSETFROM:+0500", "TZOFFSETTO:+0500", "TZNAME:+05", "END:STANDARD",
      "END:VTIMEZONE",
    ];
    let count = 0;
    NOTIFS.forEach((n) => {
      const st = notifSettings && notifSettings[n.key];
      if (!st || !st.on || !validTime(st.time)) return;
      const hhmm = st.time.replace(":", "");
      // The first occurrence must match the rule: for Tue/Thu find the next such day.
      let start = today;
      if (n.weekdays) { for (let i = 0; i < 7 && !n.weekdays.includes(weekday(start) + 1); i++) start = addDays(start, 1); }
      const rrule = n.weekdays ? "FREQ=WEEKLY;BYDAY=" + n.weekdays.map((w) => ICS_BYDAY[w]).join(",") : "FREQ=DAILY";
      L.push(
        "BEGIN:VEVENT",
        "UID:kundalik-" + n.key + "@farruxqadamboyev7-wq.github.io",
        "DTSTAMP:" + icsUtcStamp(now),
        "DTSTART;TZID=" + ICS_TZ + ":" + start.replace(/-/g, "") + "T" + hhmm + "00",
        "DURATION:PT10M",
        "RRULE:" + rrule,
        "SUMMARY:" + icsEscape(n.body),
        "DESCRIPTION:" + icsEscape("Kundalik eslatmasi (" + n.when.toLowerCase() + ")"),
        "TRANSP:TRANSPARENT",
        "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:" + icsEscape(n.body), "TRIGGER;RELATED=START:PT0M", "END:VALARM",
        "END:VEVENT"
      );
      count++;
    });
    L.push("END:VCALENDAR");
    return { text: L.map(icsFold).join("\r\n") + "\r\n", count };
  }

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
      settings: { notifications: defaultNotifSettings(), askedPermission: false },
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
    NOTIFS, NOTIF_IDS, TEST_NOTIF_ID, validTime, defaultNotifSettings, normalizeState, buildNotifications,
    ICS_TZ, buildICS,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Core = api;
})(typeof self !== "undefined" ? self : this);
