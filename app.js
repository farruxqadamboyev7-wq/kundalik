/* Kundalik: UI */
(function () {
  "use strict";
  const C = window.Core;
  const STORE_KEY = "kundalik-v1";
  const view = document.getElementById("view");
  const modal = document.getElementById("modal");
  const sheet = modal.querySelector(".modal-sheet");

  /* ---------- storage ---------- */
  function todayKey() { return C.dateKey(new Date()); }
  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(STORE_KEY));
      if (C.isValidState(s)) return C.normalizeState(s);
    } catch (e) { /* ignore */ }
    const s = C.defaultState(todayKey());
    localStorage.setItem(STORE_KEY, JSON.stringify(s));
    return s;
  }
  let state = load();
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); }
    catch (e) { toast("Saqlab bo'lmadi: xotira to'lgan"); }
  }
  // Ask the browser not to clear our data (helps on iOS when installed).
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  /* ---------- native app (Capacitor) ---------- */
  // In the iPhone app Capacitor injects window.Capacitor; in Safari it does not exist.
  const Native = (function () {
    const cap = window.Capacitor;
    const isNative = !!(cap && typeof cap.isNativePlatform === "function" && cap.isNativePlatform());
    let LN = null;
    if (isNative) {
      LN = (cap.Plugins && cap.Plugins.LocalNotifications) ||
        (typeof cap.registerPlugin === "function" ? cap.registerPlugin("LocalNotifications") : null);
    }
    return { isNative, LN };
  })();
  let notifPermission = Native.LN ? "unknown" : "unsupported";

  async function refreshPermission() {
    if (!Native.LN) return notifPermission;
    try { notifPermission = (await Native.LN.checkPermissions()).display; } catch (e) { notifPermission = "unknown"; }
    return notifPermission;
  }

  // Cancels our reminders and schedules them again from the settings.
  async function applyNotifications() {
    if (!Native.LN) return false;
    try {
      await Native.LN.cancel({ notifications: C.NOTIF_IDS.map((id) => ({ id })) });
      if ((await refreshPermission()) !== "granted") return false;
      const list = C.buildNotifications(state.settings.notifications);
      if (list.length) await Native.LN.schedule({ notifications: list });
      return true;
    } catch (e) { console.warn("notifications", e); return false; }
  }

  async function askPermission() {
    if (!Native.LN) return;
    try { notifPermission = (await Native.LN.requestPermissions()).display; } catch (e) { /* ignore */ }
    state.settings.askedPermission = true; save();
    await applyNotifications();
  }

  async function initNotifications() {
    if (!Native.LN) return;
    const p = await refreshPermission();
    if (p === "prompt" || p === "prompt-with-rationale") await askPermission();
    else await applyNotifications();
    if (currentTab() === "sozlamalar") render();
  }

  function dayRec(k) {
    if (!state.days[k]) state.days[k] = { checks: {}, words: 0 };
    if (!state.days[k].checks) state.days[k].checks = {};
    return state.days[k];
  }

  /* ---------- helpers ---------- */
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  let toastTimer;
  function toast(msg) {
    let t = document.querySelector(".toast");
    if (!t) { t = document.createElement("div"); t.className = "toast"; document.body.appendChild(t); }
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 2200);
  }
  function openModal(html, onMount) {
    sheet.innerHTML = html;
    modal.hidden = false;
    document.body.style.overflow = "hidden";
    if (onMount) onMount(sheet);
  }
  function closeModal() { modal.hidden = true; sheet.innerHTML = ""; document.body.style.overflow = ""; }
  modal.addEventListener("click", (e) => { if (e.target.closest("[data-close]")) closeModal(); });

  const CHECK_SVG = '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

  /* ---------- routing ---------- */
  const TABS = ["bugun", "tartib", "kitoblar", "sozlar", "natija", "sozlamalar"];
  let viewDate = todayKey();
  let lastToday = todayKey();

  function currentTab() { const h = location.hash.slice(1); return TABS.includes(h) ? h : "bugun"; }
  function render() {
    const tab = currentTab();
    const navTab = tab === "sozlamalar" ? "natija" : tab;
    document.querySelectorAll(".tabbar a").forEach((a) => a.classList.toggle("active", a.dataset.tab === navTab));
    ({ bugun: renderToday, tartib: renderSchedule, kitoblar: renderBooks, sozlar: renderWords, natija: renderStats, sozlamalar: renderSettings })[tab]();
  }
  window.addEventListener("hashchange", () => { closeModal(); window.scrollTo(0, 0); renderSchedule.scrolled = false; render(); });

  // When the app comes back from background on a new day, jump to the new day.
  function checkNewDay() {
    const t = todayKey();
    if (t !== lastToday) { if (viewDate === lastToday) viewDate = t; lastToday = t; render(); }
    else if (currentTab() === "tartib") render();
  }
  document.addEventListener("visibilitychange", async () => {
    if (document.hidden) return;
    checkNewDay();
    // The user may have changed notification permission in iPhone Settings.
    if (Native.LN) {
      const before = notifPermission;
      if ((await refreshPermission()) !== before) { await applyNotifications(); if (currentTab() === "sozlamalar") render(); }
    }
  });
  setInterval(checkNewDay, 60 * 1000);

  /* =====================================================
     1. Bugun
     ===================================================== */
  function renderToday() {
    const today = todayKey();
    if (viewDate > today) viewDate = today;
    const k = viewDate;
    const isToday = k === today;
    const habits = C.habitsFor(k);
    const rec = state.days[k] || { checks: {}, words: 0 };

    view.innerHTML = `
      <div class="day-head">
        <div>
          <p class="sub">${isToday ? "Bugun" : "O'tgan kun"}</p>
          <h1>${C.weekdayName(k)}</h1>
          <label class="date-pick sub">
            <span id="dateLabel">${C.prettyDate(k)}</span> &#9662;
            <input type="date" id="datePick" max="${today}" value="${k}" aria-label="Sanani tanlash">
          </label>
        </div>
        <div class="day-nav">
          <button class="btn" id="prevDay" aria-label="Oldingi kun">&#8249;</button>
          <button class="btn" id="nextDay" aria-label="Keyingi kun" ${isToday ? "disabled" : ""}>&#8250;</button>
        </div>
      </div>
      ${isToday ? "" : `<div class="past-banner"><span>Siz o'tgan kunni tahrirlayapsiz</span><button id="goToday">Bugunga qaytish</button></div>`}

      <div class="score-wrap">
        <div class="ring" id="ring">
          <svg viewBox="0 0 140 140"><circle class="track" cx="70" cy="70" r="60"/><circle class="bar" id="ringBar" cx="70" cy="70" r="60"/></svg>
          <div class="ring-label"><b id="ringPct">0%</b><span id="ringCount"></span></div>
        </div>
        <div class="score-side">
          <div class="stat"><b id="streakVal">0</b><span>kun ketma-ket (70% va undan yuqori)</span></div>
          <div class="stat"><b>${habits.length}</b><span>bugungi odatlar</span></div>
        </div>
      </div>

      <h2>Bugungi ro'yxat</h2>
      <ul class="checklist">
        ${habits.map((h) => `
          <li><button class="check" role="checkbox" aria-checked="${rec.checks && rec.checks[h.id] ? "true" : "false"}" data-habit="${h.id}">
            <span class="box">${CHECK_SVG}</span>
            <span class="label">${esc(h.text)}</span>
            ${h.days ? '<span class="tag">Se, Pa</span>' : ""}
          </button></li>`).join("")}
      </ul>

      <h2><label for="wordsInput">Bugun nechta yangi so'z yozdim?</label></h2>
      <div class="stepper">
        <button class="btn btn-icon" id="wMinus" aria-label="Kamaytirish">&minus;</button>
        <input class="input grow" id="wordsInput" type="number" inputmode="numeric" min="0" step="1" value="${Number(rec.words) || 0}">
        <button class="btn btn-icon" id="wPlus" aria-label="Ko'paytirish">+</button>
      </div>
    `;
    updateScore();

    view.querySelectorAll(".check").forEach((b) => b.addEventListener("click", () => {
      const r = dayRec(k);
      const id = b.dataset.habit;
      r.checks[id] = !r.checks[id];
      if (!r.checks[id]) delete r.checks[id];
      b.setAttribute("aria-checked", r.checks[id] ? "true" : "false");
      save(); updateScore();
    }));

    const wi = view.querySelector("#wordsInput");
    const setWords = (n) => { n = Math.max(0, Math.floor(Number(n) || 0)); dayRec(k).words = n; wi.value = n; save(); };
    wi.addEventListener("change", () => setWords(wi.value));
    wi.addEventListener("input", () => { if (wi.value !== "") { dayRec(k).words = Math.max(0, Math.floor(Number(wi.value) || 0)); save(); } });
    view.querySelector("#wMinus").addEventListener("click", () => setWords((Number(wi.value) || 0) - 1));
    view.querySelector("#wPlus").addEventListener("click", () => setWords((Number(wi.value) || 0) + 1));

    view.querySelector("#prevDay").addEventListener("click", () => { viewDate = C.addDays(k, -1); renderToday(); });
    view.querySelector("#nextDay").addEventListener("click", () => { if (!isToday) { viewDate = C.addDays(k, 1); renderToday(); } });
    const gt = view.querySelector("#goToday");
    if (gt) gt.addEventListener("click", () => { viewDate = today; renderToday(); });
    view.querySelector("#datePick").addEventListener("change", (e) => {
      const v = e.target.value;
      if (/^\d{4}-\d{2}-\d{2}$/.test(v)) { viewDate = v > today ? today : v; renderToday(); }
    });
  }

  function updateScore() {
    const k = viewDate;
    const pct = C.scorePct(state, k);
    const total = C.habitsFor(k).length;
    const done = C.doneCount(state, k);
    const circ = 2 * Math.PI * 60;
    const bar = document.getElementById("ringBar");
    if (!bar) return;
    bar.style.strokeDasharray = circ;
    bar.style.strokeDashoffset = circ * (1 - pct / 100);
    document.getElementById("ring").classList.toggle("low", C.scoreRaw(state, k) < C.STREAK_THRESHOLD);
    document.getElementById("ringPct").textContent = pct + "%";
    document.getElementById("ringCount").textContent = done + " / " + total + " bajarildi";
    document.getElementById("streakVal").textContent = C.streak(state, todayKey());
  }

  /* =====================================================
     2. Kun tartibi
     ===================================================== */
  function nowMinutes() { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); }

  function renderSchedule() {
    const items = C.sortSchedule(state.schedule);
    const st = C.scheduleStatus(items, nowMinutes());
    const sportDay = C.isSportDay(todayKey());
    view.innerHTML = `
      <p class="sub">${C.weekdayName(todayKey())}, ${C.prettyDate(todayKey())}</p>
      <h1>Kun tartibi</h1>
      <p class="sub small">Tahrirlash uchun bandni bosing.</p>
      <ol class="timeline">
        ${items.map((it) => {
          const isNow = it.id === st.current, isNext = it.id === st.next;
          const off = /sport/i.test(it.text) && /seshanba|payshanba/i.test(it.text) && !sportDay;
          return `<li class="tl-item ${isNow ? "now" : ""} ${isNext ? "next" : ""} ${off ? "off" : ""}" data-id="${it.id}">
            <button class="tl-btn">
              ${isNow ? '<span class="tl-badge">Hozir</span>' : isNext ? '<span class="tl-badge">Keyingi</span>' : ""}
              <span class="tl-time">${esc(it.time)}</span>
              <span class="tl-text">${esc(it.text)}</span>
            </button>
          </li>`;
        }).join("")}
      </ol>
      ${items.length ? "" : '<div class="empty">Ro\'yxat bo\'sh</div>'}
      <button class="btn btn-primary btn-block" id="addItem" style="margin-top:16px">+ Yangi band qo'shish</button>
    `;
    view.querySelectorAll(".tl-item").forEach((li) => li.querySelector("button").addEventListener("click", () => editScheduleItem(li.dataset.id)));
    view.querySelector("#addItem").addEventListener("click", () => editScheduleItem(null));
    const nowEl = view.querySelector(".tl-item.now") || view.querySelector(".tl-item.next");
    if (nowEl && !renderSchedule.scrolled) { renderSchedule.scrolled = true; nowEl.scrollIntoView({ block: "center" }); }
  }

  function editScheduleItem(id) {
    const it = id ? state.schedule.find((x) => x.id === id) : { time: "", text: "" };
    if (!it) return;
    openModal(`
      <h2>${id ? "Bandni tahrirlash" : "Yangi band"}</h2>
      <form id="f" class="stack">
        <label class="field"><span>Vaqt (masalan 07:00 yoki 13:00-14:00)</span>
          <input class="input" name="time" required value="${esc(it.time)}" placeholder="07:00" autocomplete="off"></label>
        <label class="field"><span>Nima qilaman</span>
          <textarea class="input" name="text" required placeholder="Masalan: Kitob o'qish">${esc(it.text)}</textarea></label>
        <button class="btn btn-primary btn-block" type="submit">Saqlash</button>
        ${id ? '<button class="btn btn-danger btn-block" type="button" id="del">O\'chirish</button>' : ""}
        <button class="btn btn-block" type="button" data-close>Bekor qilish</button>
      </form>`, (el) => {
      el.querySelector("#f").addEventListener("submit", (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const time = String(fd.get("time")).trim(), text = String(fd.get("text")).trim();
        if (!C.parseTimeRange(time)) { toast("Vaqtni 07:00 ko'rinishida yozing"); return; }
        if (!text) return;
        if (id) { it.time = time; it.text = text; }
        else state.schedule.push({ id: C.uid(), time, text });
        save(); closeModal(); renderSchedule(); toast("Saqlandi");
      });
      const del = el.querySelector("#del");
      if (del) del.addEventListener("click", () => {
        if (!confirm("Bu bandni o'chirasizmi?")) return;
        state.schedule = state.schedule.filter((x) => x.id !== id);
        save(); closeModal(); renderSchedule(); toast("O'chirildi");
      });
    });
  }

  /* =====================================================
     3. Kitoblar
     ===================================================== */
  function renderBooks() {
    const counts = C.BOOK_STATUSES.map((s) => state.books.filter((b) => b.status === s).length);
    view.innerHTML = `
      <h1>Kitoblar</h1>
      <div class="summary-pills">
        ${C.BOOK_STATUSES.map((s, i) => `<span class="pill">${s}: <b>${counts[i]}</b></span>`).join("")}
      </div>
      <div class="stack" style="margin-top:14px">
        ${state.books.map((b) => `
          <div class="card" data-id="${b.id}">
            <div class="book-head">
              <div>
                <div class="book-title">${esc(b.title)}</div>
                ${b.author ? `<div class="book-author">${esc(b.author)}</div>` : ""}
              </div>
              <button class="link-btn" data-act="edit" aria-label="Tahrirlash">Tahrirlash</button>
            </div>
            <div class="seg" role="group" aria-label="Holati">
              ${C.BOOK_STATUSES.map((s) => `<button data-status="${s}" aria-pressed="${b.status === s}">${s}</button>`).join("")}
            </div>
            <div class="grid-2 book-dates">
              <label class="field"><span>Boshlagan sana</span><input class="input" type="date" data-f="start" value="${esc(b.start)}"></label>
              <label class="field"><span>Tugatgan sana</span><input class="input" type="date" data-f="end" value="${esc(b.end)}"></label>
            </div>
          </div>`).join("")}
      </div>
      <button class="btn btn-primary btn-block" id="addBook" style="margin-top:16px">+ Kitob qo'shish</button>
    `;
    view.querySelectorAll(".card[data-id]").forEach((card) => {
      const b = state.books.find((x) => x.id === card.dataset.id);
      card.querySelectorAll(".seg button").forEach((btn) => btn.addEventListener("click", () => {
        b.status = btn.dataset.status;
        const t = todayKey();
        if (b.status === "O'qiyapman" && !b.start) b.start = t;
        if (b.status === "Tugatdim") { if (!b.start) b.start = t; if (!b.end) b.end = t; }
        save(); renderBooks();
      }));
      card.querySelectorAll("input[type=date]").forEach((inp) => inp.addEventListener("change", () => { b[inp.dataset.f] = inp.value; save(); }));
      card.querySelector("[data-act=edit]").addEventListener("click", () => editBook(b.id));
    });
    view.querySelector("#addBook").addEventListener("click", () => editBook(null));
  }

  function editBook(id) {
    const b = id ? state.books.find((x) => x.id === id) : { title: "", author: "" };
    openModal(`
      <h2>${id ? "Kitobni tahrirlash" : "Yangi kitob"}</h2>
      <form id="f" class="stack">
        <label class="field"><span>Kitob nomi</span><input class="input" name="title" required value="${esc(b.title)}" autocomplete="off"></label>
        <label class="field"><span>Muallif</span><input class="input" name="author" value="${esc(b.author)}" autocomplete="off"></label>
        <button class="btn btn-primary btn-block" type="submit">Saqlash</button>
        ${id ? '<button class="btn btn-danger btn-block" type="button" id="del">O\'chirish</button>' : ""}
        <button class="btn btn-block" type="button" data-close>Bekor qilish</button>
      </form>`, (el) => {
      el.querySelector("#f").addEventListener("submit", (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const title = String(fd.get("title")).trim(), author = String(fd.get("author")).trim();
        if (!title) return;
        if (id) { b.title = title; b.author = author; }
        else state.books.push({ id: C.uid(), title, author, status: "O'qilmagan", start: "", end: "" });
        save(); closeModal(); renderBooks(); toast("Saqlandi");
      });
      const del = el.querySelector("#del");
      if (del) del.addEventListener("click", () => {
        if (!confirm("Bu kitobni o'chirasizmi?")) return;
        state.books = state.books.filter((x) => x.id !== id);
        save(); closeModal(); renderBooks(); toast("O'chirildi");
      });
    });
  }

  /* =====================================================
     4. So'zlar
     ===================================================== */
  let wordQuery = "";
  function renderWords() {
    view.innerHTML = `
      <h1>So'zlar</h1>
      <p class="sub">Lug'atda: <b id="wcount">${state.words.length}</b> ta so'z</p>
      <form id="wf" class="card stack" style="margin-top:14px">
        <label class="field"><span>So'z</span><input class="input" name="word" required autocomplete="off" autocapitalize="off"></label>
        <label class="field"><span>Ma'nosi</span><input class="input" name="meaning" required autocomplete="off"></label>
        <label class="field"><span>Misol gap</span><textarea class="input" name="example" rows="2"></textarea></label>
        <button class="btn btn-primary btn-block" type="submit">Qo'shish</button>
      </form>
      <button class="btn btn-block" id="review" style="margin-top:12px" ${state.words.length ? "" : "disabled"}>Takrorlash</button>
      <h2>Ro'yxat</h2>
      <input class="input" id="q" type="search" placeholder="Qidirish" value="${esc(wordQuery)}" autocomplete="off">
      <div class="stack" id="wlist" style="margin-top:10px"></div>
    `;
    drawWordList();
    view.querySelector("#q").addEventListener("input", (e) => { wordQuery = e.target.value; drawWordList(); });
    view.querySelector("#wf").addEventListener("submit", (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const w = { id: C.uid(), word: String(fd.get("word")).trim(), meaning: String(fd.get("meaning")).trim(), example: String(fd.get("example")).trim(), date: todayKey() };
      if (!w.word || !w.meaning) return;
      state.words.push(w);
      save(); toast("So'z qo'shildi");
      renderWords();
    });
    view.querySelector("#review").addEventListener("click", () => review(null));
  }

  function drawWordList() {
    const q = wordQuery.trim().toLowerCase();
    const list = state.words.slice().sort((a, b) => (b.date + b.id).localeCompare(a.date + a.id))
      .filter((w) => !q || [w.word, w.meaning, w.example].some((x) => String(x || "").toLowerCase().includes(q)));
    const el = view.querySelector("#wlist");
    if (!list.length) { el.innerHTML = `<div class="empty">${q ? "Hech narsa topilmadi" : "Hali so'z qo'shilmagan"}</div>`; return; }
    el.innerHTML = list.map((w) => `
      <div class="card word-item" data-id="${w.id}">
        <div class="top"><span class="w">${esc(w.word)}</span><span class="d">${esc(w.date ? C.prettyDate(w.date) : "")}</span></div>
        <div class="m">${esc(w.meaning)}</div>
        ${w.example ? `<div class="e">${esc(w.example)}</div>` : ""}
        <div style="text-align:right"><button class="link-btn" data-del>O'chirish</button></div>
      </div>`).join("");
    el.querySelectorAll("[data-del]").forEach((b) => b.addEventListener("click", () => {
      const id = b.closest(".word-item").dataset.id;
      if (!confirm("Bu so'zni o'chirasizmi?")) return;
      state.words = state.words.filter((w) => w.id !== id);
      save(); renderWords();
    }));
  }

  function review(prevId) {
    if (!state.words.length) return;
    let pool = state.words.length > 1 ? state.words.filter((w) => w.id !== prevId) : state.words;
    const w = pool[Math.floor(Math.random() * pool.length)];
    openModal(`
      <h2>Takrorlash</h2>
      <div class="flash">
        <div class="w">${esc(w.word)}</div>
        <button class="flash-reveal" id="reveal"><span class="muted">Ma'nosini ko'rish uchun bosing</span></button>
      </div>
      <div class="grid-2" style="margin-top:14px">
        <button class="btn" data-close>Yopish</button>
        <button class="btn btn-primary" id="nextW">Keyingisi</button>
      </div>`, (el) => {
      const r = el.querySelector("#reveal");
      r.addEventListener("click", () => {
        r.classList.add("shown");
        r.innerHTML = `<div class="m">${esc(w.meaning)}</div>${w.example ? `<div class="e">${esc(w.example)}</div>` : ""}`;
      });
      el.querySelector("#nextW").addEventListener("click", () => review(w.id));
    });
  }

  /* =====================================================
     5. Natija
     ===================================================== */
  function renderStats() {
    const today = todayKey();
    const a7 = C.averagePct(state, today, 7), a28 = C.averagePct(state, today, 28);
    const days = C.lastNDays(today, 14);
    view.innerHTML = `
      <div class="page-head">
        <h1>Natija</h1>
        <a class="btn" href="#sozlamalar" id="toSettings">
          <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>
          Sozlamalar
        </a>
      </div>
      <div class="stats-grid">
        <div class="stat"><b>${a7 == null ? "0" : a7}%</b><span>O'rtacha, oxirgi 7 kun</span></div>
        <div class="stat"><b>${a28 == null ? "0" : a28}%</b><span>O'rtacha, oxirgi 28 kun</span></div>
        <div class="stat"><b>${C.streak(state, today)}</b><span>kun ketma-ket</span></div>
        <div class="stat"><b>${C.sportDaysInMonth(state, today)}</b><span>Bu oy sport kunlari</span></div>
        <div class="stat"><b>${C.totalWordsCount(state)}</b><span>Jami yangi so'zlar (kunlik)</span></div>
        <div class="stat"><b>${state.words.length}</b><span>Lug'atdagi so'zlar</span></div>
      </div>

      <h2>Oxirgi 14 kun</h2>
      <div class="card">
        <div class="chart">
          <div class="threshold" style="bottom:70%"><span>70%</span></div>
          ${days.map((k) => {
            const p = C.scorePct(state, k);
            const cls = C.scoreRaw(state, k) >= C.STREAK_THRESHOLD ? "good" : p > 0 ? "mid" : "";
            return `<div class="bar-col ${k === today ? "today" : ""}" title="${C.prettyDate(k)}: ${p}%"><div class="b ${cls}" style="height:${p}%"></div></div>`;
          }).join("")}
        </div>
        <div class="chart-labels">
          ${days.map((k) => `<div><b>${C.parseKey(k).getDate()}</b>${C.WEEKDAYS_SHORT[C.weekday(k)]}</div>`).join("")}
        </div>
      </div>

      <h2>Ma'lumotlar</h2>
      <div class="stack">
        <button class="btn btn-block" id="exp">Ma'lumotlarni saqlash</button>
        <button class="btn btn-block" id="imp">Ma'lumotlarni tiklash</button>
        <input type="file" id="impFile" accept="application/json,.json,text/plain" hidden>
        <button class="link-btn" id="impText" style="width:100%">Matn orqali tiklash</button>
        <p class="muted small">Ma'lumotlar faqat shu telefonda saqlanadi. Vaqti-vaqti bilan nusxa olib qo'ying.</p>
      </div>
    `;
    view.querySelector("#exp").addEventListener("click", exportData);
    view.querySelector("#impText").addEventListener("click", importTextModal);
    const file = view.querySelector("#impFile");
    view.querySelector("#imp").addEventListener("click", () => file.click());
    file.addEventListener("change", () => { if (file.files[0]) importData(file.files[0]); file.value = ""; });
  }

  // Web version: hand the reminders to iPhone Calendar as an .ics file.
  async function addToCalendar(forceDownload) {
    const ics = C.buildICS(state.settings.notifications, todayKey(), new Date());
    if (!ics.count) { toast("Hech bir eslatma yoqilmagan"); return; }
    const name = "kundalik-eslatmalar.ics";
    const blob = new Blob([ics.text], { type: "text/calendar;charset=utf-8" });
    const done = () => {
      state.settings.calendarAddedAt = new Date().toISOString();
      state.settings.calendarStale = false; save();
      const cc = view.querySelector("#calChanged"); if (cc) cc.hidden = true;
    };
    if (!forceDownload) {
      try {
        const f = new File([blob], name, { type: "text/calendar" });
        if (navigator.canShare && navigator.canShare({ files: [f] })) {
          await navigator.share({ files: [f], title: "Kundalik eslatmalari" });
          done(); return;
        }
      } catch (e) { if (e && e.name === "AbortError") return; }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    done(); toast("Fayl tayyor");
  }

  async function exportData() {
    const name = "kundalik-" + todayKey() + ".json";
    const json = JSON.stringify({ app: "kundalik", exportedAt: new Date().toISOString(), data: state }, null, 2);
    const blob = new Blob([json], { type: "application/json" });
    try {
      const f = new File([blob], name, { type: "application/json" });
      if (navigator.canShare && navigator.canShare({ files: [f] })) {
        await navigator.share({ files: [f], title: name });
        return;
      }
    } catch (e) { if (e && e.name === "AbortError") return; }
    if (Native.isNative) { exportTextModal(json); return; }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    toast("Fayl saqlandi");
  }

  // Fallback when a file cannot be shared: show the JSON so it can be copied.
  function exportTextModal(json) {
    openModal(`
      <h2>Ma'lumotlarni saqlash</h2>
      <p class="muted small">Matnni nusxalab, Eslatmalar (Notes) yoki Telegram'ga saqlab qo'ying.</p>
      <textarea class="input" id="expText" readonly style="min-height:200px;font-size:12px">${esc(json)}</textarea>
      <div class="grid-2" style="margin-top:12px">
        <button class="btn" data-close>Yopish</button>
        <button class="btn btn-primary" id="copyJson">Nusxalash</button>
      </div>`, (el) => {
      el.querySelector("#copyJson").addEventListener("click", async () => {
        const ta = el.querySelector("#expText");
        try { await navigator.clipboard.writeText(json); }
        catch (e) { ta.focus(); ta.select(); document.execCommand("copy"); }
        toast("Nusxa olindi");
      });
    });
  }

  function importTextModal() {
    openModal(`
      <h2>Matn orqali tiklash</h2>
      <p class="muted small">Saqlangan JSON matnni shu yerga qo'ying.</p>
      <textarea class="input" id="impArea" style="min-height:200px;font-size:12px" placeholder='{"app":"kundalik", ...}'></textarea>
      <div class="grid-2" style="margin-top:12px">
        <button class="btn" data-close>Bekor qilish</button>
        <button class="btn btn-primary" id="impGo">Tiklash</button>
      </div>`, (el) => {
      el.querySelector("#impGo").addEventListener("click", () => {
        if (restoreFromText(el.querySelector("#impArea").value)) closeModal();
      });
    });
  }

  function restoreFromText(text) {
    let data;
    try {
      const obj = JSON.parse(text);
      data = obj && obj.data ? obj.data : obj;
      if (!C.isValidState(data)) throw new Error("bad");
    } catch (e) { toast("Fayl noto'g'ri"); return false; }
    if (!confirm("Hozirgi ma'lumotlar fayldagilar bilan almashtiriladi. Davom etasizmi?")) return false;
    // Keep this phone's reminder settings if the file has none.
    const keepSettings = state.settings;
    state = C.normalizeState(data.settings ? data : Object.assign(data, { settings: keepSettings }));
    if (!state.startDate) state.startDate = Object.keys(state.days).sort()[0] || todayKey();
    save(); viewDate = todayKey(); render(); applyNotifications(); toast("Ma'lumotlar tiklandi");
    return true;
  }

  function importData(file) {
    const reader = new FileReader();
    reader.onload = () => restoreFromText(String(reader.result));
    reader.readAsText(file);
  }

  /* =====================================================
     Sozlamalar
     ===================================================== */
  function renderSettings() {
    const ns = state.settings.notifications;
    let status = "";
    if (!Native.isNative) {
      status = `<div class="note">Veb-versiya o'zi eslatma yubora olmaydi. Vaqtlarni tanlang va pastdagi tugma bilan eslatmalarni <b>iPhone Kalendari</b>ga qo'shing. Keyin eslatmalarni Kalendar yuboradi.</div>`;
    } else if (notifPermission === "denied") {
      status = `<div class="note warn">Bildirishnomalarga ruxsat berilmagan. iPhone'da Sozlamalar (Settings) &gt; Kundalik &gt; Bildirishnomalar (Notifications) bo'limidan yoqing.</div>`;
    } else if (notifPermission !== "granted") {
      status = `<div class="note">Eslatmalar ishlashi uchun ruxsat bering.<br><button class="btn btn-primary btn-block" id="askPerm" style="margin-top:10px">Ruxsat berish</button></div>`;
    } else {
      status = `<div class="note ok">Eslatmalar yoqilgan.</div>`;
    }
    view.innerHTML = `
      <a href="#natija" class="back">&#8249; Natija</a>
      <h1>Sozlamalar</h1>
      <h2>Eslatmalar</h2>
      ${status}
      <div class="stack" style="margin-top:12px">
        ${C.NOTIFS.map((n) => `
          <div class="card notif ${ns[n.key].on ? "" : "is-off"}" data-key="${n.key}">
            <div class="row">
              <div class="grow">
                <div class="notif-title">${esc(n.body)}</div>
                <div class="muted small">${n.when}</div>
              </div>
              <button class="switch" role="switch" aria-checked="${ns[n.key].on}" aria-label="${esc(n.body)}"><span></span></button>
            </div>
            <label class="field" style="margin-top:12px"><span>Vaqti</span>
              <input class="input" type="time" value="${ns[n.key].time}" ${ns[n.key].on ? "" : "disabled"}></label>
          </div>`).join("")}
      </div>
      ${Native.isNative ? '<button class="btn btn-block" id="testNotif" style="margin-top:16px">Sinov: 5 soniyadan keyin eslatma</button>' : `
      <button class="btn btn-primary btn-block" id="addCal" style="margin-top:16px">Eslatmalarni iPhone kalendariga qo'shish</button>
      <div id="calChanged" class="note warn" style="margin-top:10px" ${state.settings.calendarStale ? "" : "hidden"}>Vaqtlar o'zgardi. Kalendar'dagi eski "Kundalik" tadbirlarini o'chiring va tugmani qayta bosing.</div>
      <p class="muted small" style="margin-top:10px">Tugma bitta fayl tayyorlaydi. Uni ochsangiz, iPhone Kalendari "Hammasini qo'shish" deb so'raydi. Har bir eslatma o'z vaqtida takrorlanadi (Toshkent/Samarqand vaqti).</p>
      <button class="link-btn" id="dlCal" style="width:100%">Faylni yuklab olish (.ics)</button>`}
    `;
    const changed = async () => {
      if (!Native.isNative && state.settings.calendarAddedAt) {
        state.settings.calendarStale = true;
        const cc = view.querySelector("#calChanged"); if (cc) cc.hidden = false;
      }
      save();
      const ok = await applyNotifications();
      toast(Native.isNative && !ok ? "Saqlandi (ruxsat yo'q)" : "Saqlandi");
    };
    const ac = view.querySelector("#addCal");
    if (ac) ac.addEventListener("click", () => addToCalendar(false));
    const dc = view.querySelector("#dlCal");
    if (dc) dc.addEventListener("click", () => addToCalendar(true));
    view.querySelectorAll(".notif").forEach((card) => {
      const key = card.dataset.key;
      const sw = card.querySelector(".switch"), ti = card.querySelector("input[type=time]");
      sw.addEventListener("click", () => {
        ns[key].on = !ns[key].on;
        sw.setAttribute("aria-checked", ns[key].on);
        card.classList.toggle("is-off", !ns[key].on);
        ti.disabled = !ns[key].on;
        changed();
      });
      ti.addEventListener("change", () => {
        if (!C.validTime(ti.value)) { ti.value = ns[key].time; return; }
        ns[key].time = ti.value; changed();
      });
    });
    const ap = view.querySelector("#askPerm");
    if (ap) ap.addEventListener("click", async () => { await askPermission(); renderSettings(); });
    const tn = view.querySelector("#testNotif");
    if (tn) tn.addEventListener("click", async () => {
      if ((await refreshPermission()) !== "granted") { await askPermission(); if (notifPermission !== "granted") { renderSettings(); return; } }
      try {
        await Native.LN.schedule({ notifications: [{ id: C.TEST_NOTIF_ID, title: "Kundalik", body: "Sinov eslatmasi ishlayapti", schedule: { at: new Date(Date.now() + 5000) } }] });
        toast("5 soniya kuting. Ilovani yopsangiz ham bo'ladi");
      } catch (e) { toast("Xato: eslatma qo'yilmadi"); }
    });
  }

  /* ---------- start ---------- */
  render();
  initNotifications();
  if (!Native.isNative && "serviceWorker" in navigator) {
    window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
  }
})();
