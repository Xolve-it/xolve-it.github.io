/* =====================================================================
   XOLVE BUDGET PLANNER  (/budget/)

   A zero-based ("give every naira a job") budget with envelope
   roll-over, savings pots for lump sums (rent, school fees, ajo),
   two-tap spending entry, and a 12-month cash forecast that works
   like a small financial model. It can hand its figures to the
   Financial Model order page, and take a monthly plan back from a
   Xolve financial model (Settings → Import a plan).

   Everything is stored in this browser only (localStorage). Nothing
   is sent anywhere unless the person chooses "Send my figures to Xolve"
   and then submits the financial-model request themselves.
   ===================================================================== */
(() => {
  "use strict";
  const KEY = "xolve-budget-v1";
  const BRIEF_KEY = "xolve-budget-brief";
  // Nigeria's headline inflation, NBS, November 2026 (published 15 Dec 2026).
  const INFLATION = { rate: 13.92, food: 17.94, label: "NBS, November 2026" };
  const SYM = { NGN: "₦", USD: "$", GBP: "£", EUR: "€" };
  const VERSION = "1.1";
  const SITE = "https://xolve-it.pages.dev";
  const HELLO_URL = "https://jpcontact-api-1621e5.azurewebsites.net/api/budget/hello";
  const UID_KEY = "xolve-budget-uid";
  const HELLO_DAY_KEY = "xolve-budget-hello-day";
  const API_BASE = "https://jpcontact-api-1621e5.azurewebsites.net/api/budget/";
  const SIGNIN_KEY = "xolve-budget-signin";
  const SSO_ON = ["google", "microsoft"];
  const DRAFT_KEY = "xolve-budget-setup-draft";
  // "Continue with ..." buttons. Each needs its client id in budget/signin/index.html too.
  const SSO = [
    ["google", "Google", '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>'],
    ["microsoft", "Microsoft", '<svg viewBox="0 0 23 23" aria-hidden="true"><path fill="#F25022" d="M1 1h10v10H1z"/><path fill="#7FBA00" d="M12 1h10v10H12z"/><path fill="#00A4EF" d="M1 12h10v10H1z"/><path fill="#FFB900" d="M12 12h10v10H12z"/></svg>'],
  ].filter(([k]) => SSO_ON.includes(k));

  // Which app is this? The website, the installed web app, or the Windows / Mac app (Tauri).
  const APP = (() => {
    if (window.__TAURI__ || location.protocol === "tauri:" || location.hostname === "tauri.localhost")
      return /Mac/i.test(navigator.userAgent) ? "mac" : "windows";
    if ((window.matchMedia && matchMedia("(display-mode: standalone)").matches) || navigator.standalone) return "pwa";
    return "web";
  })();
  const IS_DESKTOP = APP === "windows" || APP === "mac";
  const app = document.getElementById("app");
  const sheet = document.getElementById("sheet");
  const toastEl = document.getElementById("toast");

  // ---------- small helpers ----------
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const pad = (n) => String(n).padStart(2, "0");
  const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const thisMonth = () => todayStr().slice(0, 7);
  const addMonths = (m, n) => { let [y, mo] = m.split("-").map(Number); mo += n; y += Math.floor((mo - 1) / 12); mo = ((mo - 1) % 12 + 12) % 12 + 1; return `${y}-${pad(mo)}`; };
  const monthDiff = (a, b) => { const [ay, am] = a.split("-").map(Number); const [by, bm] = b.split("-").map(Number); return (by - ay) * 12 + (bm - am); };
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const mLabel = (m, long) => { const [y, mo] = m.split("-").map(Number); return `${(long ? LONG : MONTHS)[mo - 1]} ${y}`; };
  const daysIn = (m) => { const [y, mo] = m.split("-").map(Number); return new Date(y, mo, 0).getDate(); };
  const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);
  const num = (v) => { const n = parseFloat(String(v ?? "").replace(/[^0-9.\-]/g, "")); return Number.isFinite(n) ? n : 0; };
  const sum = (arr, f = (x) => x) => arr.reduce((a, x) => a + f(x), 0);

  let S = null;            // saved state
  let view = "plan";       // current tab
  let month = thisMonth(); // month on screen

  const cur = () => S.currency || "NGN";
  const money = (n, c = cur()) => {
    const v = Math.round(Number(n) || 0);
    return (v < 0 ? "−" : "") + (SYM[c] || c + " ") + Math.abs(v).toLocaleString("en-US");
  };
  const short = (n) => {
    const a = Math.abs(n), s = n < 0 ? "−" : "", y = SYM[cur()] || "";
    if (a >= 1e9) return `${s}${y}${(a / 1e9).toFixed(1)}bn`;
    if (a >= 1e6) return `${s}${y}${(a / 1e6).toFixed(1)}m`;
    if (a >= 1e3) return `${s}${y}${Math.round(a / 1e3)}k`;
    return `${s}${y}${Math.round(a)}`;
  };

  function toast(msg) {
    toastEl.textContent = msg; toastEl.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(() => { toastEl.hidden = true; }, 2600);
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(S)); }
    catch (e) { toast("Couldn't save. Your browser storage may be full or switched off."); }
  }
  function load() {
    try { const raw = localStorage.getItem(KEY); return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
  }

  // ---------- counting users (no figures ever leave the device) ----------
  // A random id per install, kept even if the budget is erased, so one person counts once.
  function installId() {
    let id = "";
    try { id = localStorage.getItem(UID_KEY) || ""; } catch (e) { /* storage blocked */ }
    if (!/^[a-z0-9]{16,40}$/.test(id)) {
      const a = new Uint8Array(24); crypto.getRandomValues(a);
      id = Array.from(a, (b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("");
      try { localStorage.setItem(UID_KEY, id); } catch (e) { /* storage blocked */ }
    }
    return id;
  }
  const isDevHost = () => /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && !/[?&]hello=1/.test(location.search);
  function monthsTracked() {
    return S ? new Set(S.tx.filter((t) => !t.start).map((t) => t.date.slice(0, 7))).size : 0;
  }
  function hello(event, extra = {}) {
    if (isDevHost()) return;
    const P = window.XolvePricing;
    const cc = P && /^[A-Z]{2}/.test(P.country || "") ? P.country.slice(0, 2) : "";
    const body = JSON.stringify(Object.assign({
      id: installId(), event, app: APP, version: VERSION,
      kind: S ? (S.books.length > 1 ? "both" : S.books[0].kind) : undefined,
      currency: S ? S.currency : undefined, country: cc || undefined, months: monthsTracked(),
    }, extra));
    try {
      // text/plain + sendBeacon: no CORS round trip, works from the website, installed app and desktop apps.
      if (navigator.sendBeacon && navigator.sendBeacon(HELLO_URL, new Blob([body], { type: "text/plain" }))) return;
    } catch (e) { /* fall through */ }
    try { fetch(HELLO_URL, { method: "POST", mode: "no-cors", keepalive: true, headers: { "Content-Type": "text/plain" }, body }); } catch (e) { /* offline */ }
  }
  function helloDaily() {
    let last = "";
    try { last = localStorage.getItem(HELLO_DAY_KEY) || ""; } catch (e) { /* storage blocked */ }
    if (last === todayStr() || !S) return;
    try { localStorage.setItem(HELLO_DAY_KEY, todayStr()); } catch (e) { /* storage blocked */ }
    hello("open");
  }

  // Sign-up: a name and an email or phone number. Checked here because the reply isn't read.
  function parseSignup(name, contact) {
    name = String(name || "").trim(); contact = String(contact || "").trim();
    if (!name && !contact) return { skip: true };
    if (!name) return { error: "Please add your name." };
    if (!contact) return { error: "Please add an email address or a WhatsApp number." };
    if (contact.includes("@")) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact)) return { error: "Please check your email address." };
      return { name, email: contact, phone: "" };
    }
    if ((contact.match(/\d/g) || []).length < 7) return { error: "Please check your WhatsApp or phone number." };
    return { name, email: "", phone: contact };
  }
  function signUp(p, tips) {
    S.profile = { name: p.name, email: p.email, phone: p.phone, tips: !!tips, at: todayStr() };
    save();
    hello("signup", { name: p.name, email: p.email, phone: p.phone, tips: !!tips });
  }

  // ---------- Continue with Google / Microsoft ----------
  // The sign-in itself happens on /budget/signin/ (a popup on the website, the person's browser in the desktop app).
  // That page checks the result with Xolve and leaves it in this site's storage; the desktop app asks the API instead.
  let pendingSignin = null;   // signed in during setup, before the budget exists
  const ssoButtons = (where) => SSO.length ? `<div class="bsso">${SSO.map(([k, label, icon]) =>
    `<button class="bsso__btn" type="button" data-sso="${k}" data-sso-where="${where}">${icon}<span>Continue with ${label}</span></button>`).join("")}</div>` : "";
  const providerName = (k) => (SSO.find(([p]) => p === k) || [k, k === "form" ? "your details" : k])[1];

  function startSso(provider, tips) {
    const q = new URLSearchParams({ p: provider, id: installId(), app: APP, tips: tips ? "1" : "0" });
    if (IS_DESKTOP) {
      q.set("back", "desktop");
      openSite("/budget/signin/?" + q);
      watchDesktopSignin();
      toast("Finish signing in in your browser. This window updates by itself.");
      return;
    }
    const w = window.open("/budget/signin/?" + q, "xolve-signin", "width=520,height=680");
    if (!w) { saveDraft(); location.href = "/budget/signin/?" + q; }
  }
  function applySignin(r) {
    if (!r || !r.name) return;
    const prof = { name: r.name, email: r.email || "", phone: "", tips: !!r.tips, at: todayStr(), provider: r.provider };
    const first = String(r.name).split(" ")[0];
    if (S) {
      S.profile = prof; save(); render();
      toast(`Signed in with ${providerName(r.provider)}. Welcome, ${first}.`);
    } else {
      pendingSignin = prof;
      const box = document.getElementById("signBox");
      if (box) { box.innerHTML = signedInChip(prof); bindSignBox(); }
      toast(`Signed in with ${providerName(r.provider)}. Now answer the questions below and press Start.`);
    }
  }
  function takeSigninResult() {
    let r = null;
    try { r = JSON.parse(localStorage.getItem(SIGNIN_KEY) || "null"); } catch (e) { /* storage blocked */ }
    if (!r) return;
    try { localStorage.removeItem(SIGNIN_KEY); } catch (e) { /* storage blocked */ }
    if (r.id === installId() && Date.now() - (r.at || 0) < 30 * 60000) applySignin(r);
  }
  let desktopWatch = 0;
  function watchDesktopSignin() {
    clearInterval(desktopWatch);
    const until = Date.now() + 15 * 60000;
    const check = () => {
      if (Date.now() > until || (S && S.profile)) { clearInterval(desktopWatch); return; }
      fetch(API_BASE + "me?id=" + installId(), { cache: "no-store" }).then((r) => r.json()).then((d) => {
        if (d && d.signedUp && d.provider !== "form") { clearInterval(desktopWatch); applySignin(d); }
      }).catch(() => { /* offline: try again */ });
    };
    desktopWatch = setInterval(check, 4000);
    window.addEventListener("focus", check);
  }
  window.addEventListener("storage", (e) => { if (e.key === SIGNIN_KEY && e.newValue) takeSigninResult(); });
  window.addEventListener("focus", takeSigninResult);

  // If the browser blocks the popup we go to the sign-in page in this tab, so keep the setup answers.
  function saveDraft() {
    const f = document.getElementById("startForm");
    if (!f) return;
    const d = {};
    ["who", "start", "currency", "regular", "income"].forEach((n) => { d[n] = f.elements[n].value; });
    d.tips = f.tips.checked;
    try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify(d)); } catch (e) { /* storage blocked */ }
  }
  function restoreDraft(f) {
    let d = null;
    try { d = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || "null"); sessionStorage.removeItem(DRAFT_KEY); } catch (e) { /* storage blocked */ }
    if (!d) return;
    ["start", "currency", "income"].forEach((n) => { if (d[n] != null) f.elements[n].value = d[n]; });
    ["who", "regular"].forEach((n) => { const r = f.querySelector(`input[name="${n}"][value="${d[n]}"]`); if (r) r.checked = true; });
    f.tips.checked = !!d.tips;
  }
  const signedInChip = (pr) => `<div class="bsigned"><span class="bsigned__ok">✓</span><div><b>Signed in as ${esc(pr.name)}</b><small>${esc(pr.email)} · with ${esc(providerName(pr.provider))}</small></div>
    <button class="bbtn bbtn--sm" type="button" id="signOther">Use another account</button></div>`;
  const signForm = () => `${ssoButtons("start")}
    ${SSO.length ? `<p class="bor"><span>or with your email or WhatsApp</span></p>` : ""}
    <div class="bform bform--2">
      <label class="bf">Your name<input name="name" autocomplete="name" maxlength="100"></label>
      <label class="bf">Email or WhatsApp number<input name="contact" autocomplete="email" maxlength="254" placeholder="you@example.com or 0803…"></label>
    </div>`;
  function bindSignBox() {
    const other = document.getElementById("signOther");
    if (other) other.addEventListener("click", () => { pendingSignin = null; document.getElementById("signBox").innerHTML = signForm(); bindSignBox(); });
  }

  // ---------- opening Xolve pages ----------
  // On the website, go there in the same tab. In the Windows / Mac app, open the person's browser.
  function openSite(path) {
    const url = /^https?:/.test(path) ? path : SITE + path;
    if (IS_DESKTOP) {
      const T = window.__TAURI__;
      if (T && T.opener && T.opener.openUrl) { T.opener.openUrl(url); return; }
      if (T && T.core && T.core.invoke) { T.core.invoke("plugin:opener|open_url", { url }); return; }
      window.open(url, "_blank");
      return;
    }
    location.href = path;
  }
  const b64url = (str) => btoa(String.fromCharCode(...new TextEncoder().encode(str))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

  // Hand the forecast summary to the Financial Model order page, then go there.
  function goModel(where) {
    const brief = forecastAll().brief;
    if (where === "figures") hello("figures"); else hello("upsell", { where });
    if (IS_DESKTOP) { openSite("/start/finance/?from=budget#brief=" + b64url(JSON.stringify(brief))); return; }
    try { localStorage.setItem(BRIEF_KEY, JSON.stringify(brief)); } catch (e) { /* ignore */ }
    openSite("/start/finance/?from=budget#order");
  }
  const modelPrice = () => {
    const P = window.XolvePricing;
    const amt = P && S && SYM[S.currency] ? P.label("finance", { plain: true, cur: S.currency }) : "";
    return amt ? "From " + amt + (S.currency === "NGN" ? " (launch offer)" : "") : "";
  };
  function upsell(where, title, text, cta = "Get my financial model →") {
    const price = modelPrice();
    return `<div class="bup" data-up="${where}">
      <div><b>${title}</b><p>${text}${price ? ` <span class="bup__price">${esc(price)}</span>` : ""}</p></div>
      <button class="bbtn bbtn--neon bbtn--sm" type="button" data-model="${where}">${cta}</button>
    </div>`;
  }

  // ---------- starter categories ----------
  // type: spend (normal envelope), bill (fixed monthly), pot (saving towards a lump sum)
  const STARTER = {
    personal: [
      ["Needs", "Food and groceries", "spend"], ["Needs", "Transport", "spend"], ["Needs", "Power, fuel and generator", "spend"],
      ["Needs", "Data and airtime", "bill"], ["Needs", "Bank, transfer and POS charges", "spend"],
      ["Home and family", "Family support", "spend"], ["Home and family", "Children and school costs", "spend"], ["Home and family", "Health", "spend"],
      ["Pots", "Rent", "pot", { every: 12, dueIn: 10 }], ["Pots", "School fees", "pot", { every: 4, dueIn: 3 }],
      ["Pots", "Emergency fund", "pot", { months: 3 }], ["Pots", "Ajo / esusu contribution", "bill"], ["Pots", "December and festivals", "pot", { every: 12, dueAt: 12 }],
      ["Wants", "Eating out and fun", "spend"], ["Wants", "Clothes and beauty", "spend"], ["Wants", "Giving and offerings", "spend"],
    ],
    business: [
      ["Cost of sales", "Stock and materials", "spend", { variable: true }], ["Cost of sales", "Packaging and delivery", "spend", { variable: true }],
      ["Running costs", "Staff wages", "bill"], ["Running costs", "Power, fuel and generator", "spend"], ["Running costs", "Transport", "spend"],
      ["Running costs", "Data and phone", "bill"], ["Running costs", "Bank, transfer and POS charges", "spend"], ["Running costs", "Marketing", "spend"],
      ["Owner, tax and loans", "Owner's pay", "bill", { ownerPay: true }], ["Owner, tax and loans", "Loan repayment", "bill"],
      ["Pots", "Shop rent", "pot", { every: 12, dueIn: 8 }], ["Pots", "Tax and levies", "pot", { every: 12, dueIn: 6 }],
      ["Pots", "Equipment fund", "pot"], ["Pots", "Emergency buffer", "pot", { months: 2 }],
    ],
  };

  function makeCats(bookId, kind) {
    const m = thisMonth();
    return STARTER[kind].map(([group, name, type, o = {}]) => {
      const c = { id: uid(), book: bookId, group, name, type };
      if (o.variable) c.variable = true;
      if (o.ownerPay) c.ownerPay = true;
      if (o.every) c.every = o.every;
      if (o.dueIn) c.due = addMonths(m, o.dueIn);
      if (o.dueAt) { const y = Number(m.slice(0, 4)); c.due = `${y}-${pad(o.dueAt)}`; }
      if (o.months) c.coverMonths = o.months;
      return c;
    });
  }

  function newState({ who, start, income, regular, currency }) {
    const books = [];
    if (who !== "business") books.push({ id: "p", name: "Personal", kind: "personal" });
    if (who !== "personal") books.push({ id: "b", name: "Business", kind: "business" });
    const s = {
      v: 1, currency, created: todayStr(), book: books[0].id, books,
      cats: books.flatMap((b) => makeCats(b.id, b.kind)),
      plans: {}, tx: [], expected: {}, regular: {},
      accounts: ["Cash", "Bank", "POS / card", "Mobile money"],
      forecast: {},
    };
    books.forEach((b) => { s.expected[b.id] = 0; s.regular[b.id] = !!regular; });
    s.expected[books[0].id] = num(income);
    if (num(start) > 0) s.tx.push({ id: uid(), book: books[0].id, date: todayStr(), kind: "in", amt: num(start), acct: "Bank", note: "Starting balance", start: true });
    return s;
  }

  // ---------- the budget arithmetic ----------
  const bookCats = (book = S.book, all = false) => S.cats.filter((c) => c.book === book && (all || !c.archived));
  const bookTx = (book = S.book) => S.tx.filter((t) => t.book === book);
  const book = () => S.books.find((b) => b.id === S.book) || S.books[0];
  const groupsOf = (cats) => [...new Set(cats.map((c) => c.group))];

  function potDue(c, m) {
    if (!c.due) return null;
    let d = c.due;
    if (c.every) while (monthDiff(m, d) < 0) d = addMonths(d, c.every);
    return d;
  }

  // Works month by month from the first month with any figures up to `upto`.
  // Leftover money in a category rolls into next month (envelope method).
  // Overspending is taken out of next month's "ready to plan" money.
  function compute(upto, bk = S.book) {
    const cats = bookCats(bk, true);
    const tx = bookTx(bk);
    const plans = S.plans[bk] || {};
    const first = [S.created.slice(0, 7), ...tx.map((t) => t.date.slice(0, 7)), ...Object.keys(plans)].sort()[0];
    let m = first < upto ? first : upto;
    let cumIn = 0, cumPlan = 0, cumOver = 0, prev = {};
    let out = null;
    for (;;) {
      const mt = tx.filter((t) => t.date.slice(0, 7) === m);
      const received = sum(mt.filter((t) => t.kind === "in"), (t) => t.amt);
      cumIn += received;
      const plan = plans[m] || {};
      const rows = {};
      let over = 0;
      cats.forEach((c) => {
        const carry = Math.max(0, prev[c.id] || 0);
        const p = num(plan[c.id]);
        const spent = sum(mt.filter((t) => t.kind === "out" && t.cat === c.id), (t) => t.amt);
        const avail = carry + p - spent;
        if (avail < 0) over += -avail;
        rows[c.id] = { carry, plan: p, spent, avail };
        cumPlan += p;
      });
      const ready = cumIn - cumPlan - cumOver;
      const spentAll = sum(mt.filter((t) => t.kind === "out"), (t) => t.amt);
      const uncategorised = sum(mt.filter((t) => t.kind === "out" && !t.cat), (t) => t.amt);
      out = { m, rows, received, ready, over, planned: sum(Object.values(rows), (r) => r.plan), spent: spentAll, uncategorised, carriedOver: cumOver };
      if (m === upto) break;
      cumOver += over;
      prev = Object.fromEntries(Object.entries(rows).map(([k, r]) => [k, r.avail]));
      m = addMonths(m, 1);
    }
    return out;
  }

  function potNeed(c, r, m) {
    const due = potDue(c, m);
    let target = num(c.target);
    if (c.coverMonths && !target) target = Math.round(monthlyNeeds(m) * c.coverMonths);
    if (!target) return null;
    const have = r.carry;
    const left = Math.max(0, target - have);
    const monthsLeft = due ? Math.max(1, monthDiff(m, due) + 1) : 6;
    return { target, have, left, due, monthsLeft, monthly: Math.ceil(left / monthsLeft / 100) * 100 };
  }

  function monthlyNeeds(m) {
    const cats = bookCats().filter((c) => /need|running|cost of sales/i.test(c.group) || c.type === "bill");
    const plan = (S.plans[S.book] || {})[m] || (S.plans[S.book] || {})[addMonths(m, -1)] || {};
    const planned = sum(cats, (c) => num(plan[c.id]));
    if (planned) return planned;
    return sum(avgSpend(m, 3).filter((x) => cats.some((c) => c.id === x.cat)), (x) => x.avg);
  }

  // average spend per category over the n months before m (only months with entries)
  function avgSpend(m, n) {
    const tx = bookTx().filter((t) => t.kind === "out");
    const months = [];
    for (let i = 1; i <= n; i++) months.push(addMonths(m, -i));
    const used = months.filter((mm) => tx.some((t) => t.date.startsWith(mm)));
    const k = Math.max(1, used.length);
    return bookCats(S.book, true).map((c) => ({ cat: c.id, avg: sum(tx.filter((t) => t.cat === c.id && used.some((mm) => t.date.startsWith(mm))), (t) => t.amt) / k }));
  }
  function avgIncome(m, n) {
    const tx = bookTx().filter((t) => t.kind === "in" && !t.start);
    const months = [];
    for (let i = 1; i <= n; i++) months.push(addMonths(m, -i));
    const used = months.filter((mm) => tx.some((t) => t.date.startsWith(mm)));
    if (!used.length) return 0;
    return sum(tx.filter((t) => used.some((mm) => t.date.startsWith(mm))), (t) => t.amt) / used.length;
  }

  function balances(bk = S.book) {
    const b = Object.fromEntries(S.accounts.map((a) => [a, 0]));
    bookTx(bk).forEach((t) => {
      if (!(t.acct in b)) b[t.acct] = 0;
      if (t.kind === "in") b[t.acct] += t.amt;
      else if (t.kind === "out") b[t.acct] -= t.amt;
      else if (t.kind === "move") { b[t.acct] -= t.amt; if (!(t.to in b)) b[t.to] = 0; b[t.to] += t.amt; }
    });
    return b;
  }

  // ---------- rendering ----------
  function render() {
    if (!S) return renderStart();
    const bk = book();
    const tabs = [["plan", "Plan"], ["track", "Track"], ["pots", "Pots"], ["insights", "Insights"], ["forecast", "12-month forecast"], ["settings", "Settings"]];
    app.innerHTML = `
      <div class="bbar">
        <div class="bbooks">${S.books.length > 1 ? S.books.map((b) => `<button class="bchip ${b.id === S.book ? "is-on" : ""}" data-book="${b.id}">${esc(b.name)}</button>`).join("") : `<span class="bmuted">${esc(bk.name)} budget</span>`}</div>
        <div class="bmonth"><button data-month="-1" aria-label="Previous month">‹</button><span>${mLabel(month, true)}</span><button data-month="1" aria-label="Next month">›</button></div>
      </div>
      <nav class="btabs" aria-label="Budget sections">${tabs.map(([k, t]) => `<button class="btab ${view === k ? "is-on" : ""}" data-view="${k}">${t}</button>`).join("")}</nav>
      <div id="viewBody"></div>
      <button class="bfab" id="fab" type="button"><b aria-hidden="true">+</b> Add money in or out</button>`;
    const body = document.getElementById("viewBody");
    ({ plan: viewPlan, track: viewTrack, pots: viewPots, insights: viewInsights, forecast: viewForecast, settings: viewSettings }[view] || viewPlan)(body);
  }

  // ----- Start / onboarding -----
  function renderStart() {
    const c = (window.XolvePricing && window.XolvePricing.currency) || "NGN";
    app.innerHTML = `
      <section class="bstart">
        <h2>Let's set up your budget</h2>
        <p class="bmuted">Sign up free, then three quick questions. You can change everything later.</p>
        <form class="bform" id="startForm" novalidate>
          <fieldset class="bsign">
            <legend>Sign up free</legend>
            <div id="signBox">${pendingSignin ? signedInChip(pendingSignin) : signForm()}</div>
            <label class="bcheck"><input type="checkbox" name="tips"> Send me a monthly money tip and Xolve offers. I can stop any time.</label>
            <p class="bmuted bsmall">Why sign up? A backup reminder, early access to Budget Plus (sync across your devices), and help from a real person if you get stuck. Your budget figures stay on this device either way.</p>
          </fieldset>
          <div class="bf">Who is this budget for?
            <div class="bcards3">
              <label class="bopt"><input type="radio" name="who" value="personal" checked><span><b>Me and my household</b><small>Salary, family, rent, school fees</small></span></label>
              <label class="bopt"><input type="radio" name="who" value="business"><span><b>My business</b><small>Sales, stock, staff, shop rent</small></span></label>
              <label class="bopt"><input type="radio" name="who" value="both"><span><b>Both, kept apart</b><small>Pay yourself from the business, properly</small></span></label>
            </div>
          </div>
          <div class="bform bform--2">
            <label class="bf">Money you have right now
              <input name="start" inputmode="decimal" placeholder="${SYM[c] || ""}0">
              <small>All your cash and bank accounts together. A rough figure is fine.</small>
            </label>
            <label class="bf">Currency
              <select name="currency">${Object.keys(SYM).map((k) => `<option value="${k}" ${k === c ? "selected" : ""}>${k} (${SYM[k]})</option>`).join("")}</select>
            </label>
          </div>
          <div class="bf">How does money come in?
            <div class="bcards3">
              <label class="bopt"><input type="radio" name="regular" value="1" checked><span><b>About the same each month</b><small>e.g. a salary</small></span></label>
              <label class="bopt"><input type="radio" name="regular" value="0"><span><b>It changes</b><small>Sales, contracts, side hustles. We'll plan with money you actually have.</small></span></label>
            </div>
          </div>
          <label class="bf" id="incomeField">Roughly how much comes in each month?
            <input name="income" inputmode="decimal" placeholder="${SYM[c] || ""}0">
            <small>Used for your 12-month forecast. You'll record real money as it arrives.</small>
          </label>
          <p class="oerr" id="startErr" role="alert" hidden></p>
          <div class="bbtns">
            <button class="bbtn bbtn--ink" type="submit">Sign up and start →</button>
            <button class="bbtn" type="button" id="skipSign">Start without signing up</button>
            <button class="bbtn" type="button" id="demo">Try it with example figures</button>
          </div>
          <p class="bmuted bsmall">Your budget is saved on this device only: no bank login, and your figures are never sent to us. We count how many people use the planner, without any figures. <a href="/budget/privacy/">Privacy notice</a></p>
        </form>
      </section>`;
    const f = document.getElementById("startForm");
    restoreDraft(f);
    bindSignBox();
    const begin = (withSignup) => {
      const err = document.getElementById("startErr");
      if (withSignup && pendingSignin) {
        S = newState({ who: f.who.value, start: f.start.value, income: f.income.value, regular: f.regular.value === "1", currency: f.currency.value });
        S.profile = pendingSignin; pendingSignin = null;
        save();
        hello("open");
        try { localStorage.setItem(HELLO_DAY_KEY, todayStr()); } catch (e2) { /* storage blocked */ }
        view = "plan"; month = thisMonth(); render();
        toast(`Welcome, ${S.profile.name.split(" ")[0]}. Your budget is ready.`);
        return;
      }
      const p = withSignup ? (f.elements.name ? parseSignup(f.elements.name.value, f.elements.contact.value) : { skip: true }) : { skip: true };
      if (withSignup && p.skip) { err.textContent = SSO.length ? "Continue with " + SSO.map((x) => x[1]).join(" or ") + ", or add your name and an email or WhatsApp number. Or choose Start without signing up." : "Add your name and an email or WhatsApp number, or choose Start without signing up."; err.hidden = false; if (f.elements.name) f.elements.name.focus(); return; }
      if (p.error) { err.textContent = p.error; err.hidden = false; return; }
      S = newState({ who: f.who.value, start: f.start.value, income: f.income.value, regular: f.regular.value === "1", currency: f.currency.value });
      save();
      hello("open");
      try { localStorage.setItem(HELLO_DAY_KEY, todayStr()); } catch (e2) { /* storage blocked */ }
      if (!p.skip) signUp(p, f.tips.checked);
      view = "plan"; month = thisMonth(); render();
      toast(p.skip ? "Your budget is ready. Give your money jobs below." : `Welcome, ${p.name.split(" ")[0]}. Your budget is ready.`);
    };
    f.addEventListener("submit", (e) => { e.preventDefault(); begin(true); });
    document.getElementById("skipSign").addEventListener("click", () => begin(false));
    document.getElementById("demo").addEventListener("click", () => { S = demoState(f.currency.value); save(); hello("open", { kind: "demo" }); view = "plan"; month = thisMonth(); render(); toast("Example figures loaded. Erase them any time in Settings."); });
  }

  // ----- Plan -----
  function viewPlan(el) {
    const r = compute(month);
    const cats = bookCats();
    const isNow = month === thisMonth();
    const readyCls = r.ready < 0 ? "bstat--bad" : r.ready > 0 ? "bstat--warn" : "bstat--go";
    const readyText = r.ready < 0 ? "More planned than you have" : r.ready > 0 ? "Still needs a job" : "Every " + (cur() === "NGN" ? "naira" : "unit") + " has a job";
    const left = sum(cats, (c) => Math.max(0, r.rows[c.id] ? r.rows[c.id].avail : 0));
    const daysLeft = isNow ? daysIn(month) - Number(todayStr().slice(8)) + 1 : 0;
    const flexible = sum(cats.filter((c) => c.type === "spend"), (c) => Math.max(0, r.rows[c.id].avail));
    el.innerHTML = `
      <div class="bhero">
        <div class="bstat ${readyCls}"><div class="bstat__k">Ready to plan</div><div class="bstat__v">${money(r.ready)}</div><div class="bstat__s">${readyText}</div></div>
        <div class="bstat"><div class="bstat__k">Money in this month</div><div class="bstat__v">${money(r.received)}</div><div class="bstat__s">${S.regular[S.book] ? "Expected about " + money(S.expected[S.book] || 0) : "Plan only what has arrived"}</div></div>
        <div class="bstat"><div class="bstat__k">Spent this month</div><div class="bstat__v">${money(r.spent)}</div><div class="bstat__s">${money(left)} left across your plan</div></div>
        ${isNow ? `<div class="bstat bstat--ink"><div class="bstat__k">Safe to spend today</div><div class="bstat__v">${money(flexible / Math.max(1, daysLeft))}</div><div class="bstat__s">${money(flexible)} in day-to-day categories, ${daysLeft} day${daysLeft === 1 ? "" : "s"} left</div></div>` : ""}
      </div>
      ${r.carriedOver > 0 ? `<p class="bnote bnote--warn">Last month you spent ${money(r.carriedOver)} more than planned in some categories, so that came out of this month's money.</p>` : ""}
      ${r.uncategorised > 0 ? `<p class="bnote bnote--warn">${money(r.uncategorised)} of spending has no category yet. Open <b>Track</b> to sort it.</p>` : ""}
      ${signNudge()}
      ${isNow && monthsTracked() >= 3 && book().kind === "business" ? upsell("plan-milestone", `${monthsTracked()} months of real records`, "That's what banks and investors ask for. Turn them into a financial model you can take to a lender.") : ""}
      ${r.ready > 0 ? `<p class="bnote">Tip: fill your <b>Needs</b> and <b>bills</b> first, then your <b>pots</b>, then wants. Leftover money in a category rolls into next month.</p>` : ""}
      <div class="bbtns bnoprint">
        <button class="bbtn bbtn--sm" id="copyPrev">Copy last month's plan</button>
        <button class="bbtn bbtn--sm" id="fundPots">Fund pots on schedule</button>
        <button class="bbtn bbtn--sm" id="useAvg">Plan from my last 3 months</button>
        <button class="bbtn bbtn--sm" id="priceRise">Add for price rises (${INFLATION.rate}% a year)</button>
        <button class="bbtn bbtn--sm" id="printBtn">Print</button>
      </div>
      <div id="planGroups"></div>`;
    const groups = groupsOf(cats);
    document.getElementById("planGroups").innerHTML = groups.map((g) => {
      const gc = cats.filter((c) => c.group === g);
      return `<section class="bgroup">
        <div class="bgroup__h"><span>${esc(g)}</span><span>${money(sum(gc, (c) => r.rows[c.id].plan))} planned</span></div>
        <div class="brow brow--head"><span>Category</span><span class="brow__num">Plan</span><span class="brow__num brow__spent">Spent</span><span class="brow__num">Left</span></div>
        ${gc.map((c) => planRow(c, r.rows[c.id])).join("")}
      </section>`;
    }).join("");

    el.querySelectorAll("input[data-plan]").forEach((inp) => {
      inp.addEventListener("change", () => setPlan(inp.dataset.plan, num(inp.value)));
      inp.addEventListener("keydown", (e) => { if (e.key === "Enter") inp.blur(); });
    });
    el.querySelectorAll("[data-fund]").forEach((b) => b.addEventListener("click", () => setPlan(b.dataset.fund, num(b.dataset.amt))));
    document.getElementById("printBtn").addEventListener("click", () => window.print());
    document.getElementById("copyPrev").addEventListener("click", () => {
      const prev = (S.plans[S.book] || {})[addMonths(month, -1)];
      if (!prev) return toast("Last month has no plan to copy.");
      planFor(month, true); Object.assign(S.plans[S.book][month], prev); save(); render(); toast("Copied last month's plan.");
    });
    document.getElementById("fundPots").addEventListener("click", () => {
      let n = 0;
      cats.filter((c) => c.type === "pot").forEach((c) => { const p = potNeed(c, r.rows[c.id], month); if (p && p.monthly) { planFor(month, true)[c.id] = p.monthly; n++; } });
      save(); render(); toast(n ? `Planned ${n} pot${n === 1 ? "" : "s"} on schedule.` : "Give your pots a target first (Pots tab).");
    });
    document.getElementById("useAvg").addEventListener("click", () => {
      const avg = avgSpend(month, 3).filter((x) => x.avg > 0);
      if (!avg.length) return toast("Track a month of spending first.");
      const p = planFor(month, true);
      avg.forEach((x) => { const c = S.cats.find((k) => k.id === x.cat); if (c && c.type !== "pot" && !c.archived) p[x.cat] = Math.ceil(x.avg / 100) * 100; });
      save(); render(); toast("Planned from your average spending.");
    });
    document.getElementById("priceRise").addEventListener("click", () => {
      const p = planFor(month, true);
      const k = Math.pow(1 + INFLATION.rate / 100, 1 / 12);
      let n = 0;
      cats.filter((c) => c.type !== "pot").forEach((c) => { if (num(p[c.id])) { p[c.id] = Math.ceil((num(p[c.id]) * k) / 100) * 100; n++; } });
      save(); render(); toast(n ? `Raised ${n} amounts by one month of price rises (${((k - 1) * 100).toFixed(1)}%).` : "Plan some amounts first.");
    });
  }

  function planRow(c, r) {
    const pct = r.plan + r.carry > 0 ? Math.min(100, (r.spent / (r.plan + r.carry)) * 100) : (r.spent > 0 ? 100 : 0);
    const barCls = r.avail < 0 ? "is-over" : pct > 85 ? "is-near" : "";
    let extra = "";
    if (c.type === "pot") {
      const p = potNeed(c, r, month);
      extra = p
        ? `<div class="bpotline"><span>${money(p.have)} saved of ${money(p.target)}${p.due ? " · due " + mLabel(p.due) : ""}</span>${p.monthly && Math.abs(p.monthly - r.plan) >= 100 ? `<button data-fund="${c.id}" data-amt="${p.monthly}">Plan ${money(p.monthly)} to stay on track</button>` : p.left === 0 ? "<span>✓ Fully funded</span>" : "<span>✓ On track</span>"}</div>`
        : `<div class="bpotline"><span>Set a target in the Pots tab to see how much to save each month.</span></div>`;
    }
    const sub = c.type === "bill" ? "Fixed each month" : c.type === "pot" ? "Pot" : "";
    return `<div class="brow">
      <span class="brow__name">${esc(c.name)}${sub ? `<small>${sub}${r.carry > 0 ? " · " + money(r.carry) + " rolled in" : ""}</small>` : r.carry > 0 ? `<small>${money(r.carry)} rolled in</small>` : ""}</span>
      <input class="binp" data-plan="${c.id}" inputmode="decimal" value="${r.plan ? Math.round(r.plan) : ""}" placeholder="0" aria-label="Plan for ${esc(c.name)}">
      <span class="brow__num brow__spent">${r.spent ? money(r.spent) : "–"}</span>
      <span class="brow__left ${r.avail < 0 ? "is-neg" : r.avail === 0 ? "is-zero" : ""}">${money(r.avail)}</span>
      ${c.type !== "pot" ? `<div class="bbarline"><i class="${barCls}" style="width:${pct.toFixed(1)}%"></i></div>` : ""}
      ${extra}
    </div>`;
  }

  function planFor(m, create) {
    S.plans[S.book] = S.plans[S.book] || {};
    if (create && !S.plans[S.book][m]) S.plans[S.book][m] = {};
    return S.plans[S.book][m] || {};
  }
  function setPlan(catId, amt) {
    const p = planFor(month, true);
    if (amt) p[catId] = amt; else delete p[catId];
    save(); render();
  }

  // ----- Track -----
  function viewTrack(el) {
    const tx = bookTx().filter((t) => t.date.startsWith(month)).sort((a, b) => (b.date + b.id).localeCompare(a.date + a.id));
    const bal = balances();
    const catName = (id) => (S.cats.find((c) => c.id === id) || {}).name || "No category";
    let lastDay = "";
    const rows = tx.map((t) => {
      const day = t.date !== lastDay ? `<li class="bday" aria-hidden="true">${new Date(t.date + "T12:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}</li>` : "";
      lastDay = t.date;
      const title = t.kind === "in" ? (t.note || "Money in") : t.kind === "move" ? `Moved ${esc(t.acct)} → ${esc(t.to)}` : esc(catName(t.cat));
      const sub = [t.kind === "out" && t.note ? esc(t.note) : "", t.kind !== "move" ? esc(t.acct) : ""].filter(Boolean).join(" · ");
      return `${day}<li><b>${t.kind === "in" ? esc(title) : title}</b><span class="bamt ${t.kind === "in" ? "is-in" : ""}">${t.kind === "in" ? "+" : t.kind === "out" ? "−" : ""}${money(t.amt).replace("−", "")}</span>
        <span class="bsub"><span>${sub}${t.link ? " · linked to " + esc((S.books.find((b) => b.id === t.link.book) || {}).name || "") : ""}</span><span><button data-edit="${t.id}">Edit</button> · <button data-del="${t.id}">Delete</button></span></span></li>`;
    }).join("");
    el.innerHTML = `
      <div class="bgrid">
        <div class="bcard2">
          <h2>${mLabel(month, true)}</h2>
          <p class="bmuted">${tx.length ? tx.length + " entries. Tap Edit to fix one." : "Nothing recorded this month yet. Tap <b>+ Add money in or out</b>; it takes two taps."}</p>
          <ul class="blist">${rows}</ul>
          ${tx.length ? `<div class="bbtns"><button class="bbtn bbtn--sm" id="csvM">Download this month (CSV)</button></div>` : ""}
        </div>
        <div class="bcard2">
          <h2>Where your money is</h2>
          <p class="bmuted">Balances from everything you've recorded.</p>
          <ul class="blist">${Object.entries(bal).map(([a, v]) => `<li><b>${esc(a)}</b><span class="bamt">${money(v)}</span></li>`).join("")}
            <li><b>Total</b><span class="bamt">${money(sum(Object.values(bal)))}</span></li></ul>
          <div class="bbtns"><button class="bbtn bbtn--sm" id="moveBtn">Move money between accounts</button></div>
        </div>
      </div>`;
    el.querySelectorAll("[data-del]").forEach((b) => b.addEventListener("click", () => {
      const t = S.tx.find((x) => x.id === b.dataset.del);
      if (!t || !confirm(`Delete ${money(t.amt)}${t.link ? " (and its linked entry in the other budget)" : ""}?`)) return;
      S.tx = S.tx.filter((x) => x.id !== t.id && !(t.link && x.id === t.link.id));
      save(); render(); toast("Deleted.");
    }));
    el.querySelectorAll("[data-edit]").forEach((b) => b.addEventListener("click", () => openAdd(S.tx.find((x) => x.id === b.dataset.edit))));
    const csv = document.getElementById("csvM");
    if (csv) csv.addEventListener("click", () => downloadCsv(tx, `xolve-budget-${book().name.toLowerCase()}-${month}.csv`));
    document.getElementById("moveBtn").addEventListener("click", openMove);
  }

  // ----- Pots -----
  function viewPots(el) {
    const r = compute(month);
    const pots = bookCats().filter((c) => c.type === "pot");
    el.innerHTML = `
      <p class="bnote">Pots spread big payments across the months before they're due, so rent, school fees and December don't arrive as a shock. Each month, plan the amount shown and leave it in the pot.</p>
      <div class="bgrid">${pots.map((c) => {
        const row = r.rows[c.id];
        const p = potNeed(c, row, month);
        const pct = p ? Math.min(100, (p.have / Math.max(1, p.target)) * 100) : 0;
        return `<form class="bcard2" data-pot="${c.id}">
          <h3>${esc(c.name)}</h3>
          <p class="bmuted">${p ? `${money(p.have)} saved of ${money(p.target)} (${pct.toFixed(0)}%)` : c.coverMonths ? `Aim: ${c.coverMonths} months of your needs` : "No target yet"}</p>
          <div class="bbarline" style="margin:8px 0 12px"><i style="width:${pct}%"></i></div>
          <div class="bform bform--2">
            <label class="bf">Target<input name="target" inputmode="decimal" value="${c.target || ""}" placeholder="${p && c.coverMonths && !c.target ? Math.round(p.target) : "0"}"></label>
            <label class="bf">Due<input name="due" type="month" value="${c.due || ""}"></label>
            <label class="bf">Repeats
              <select name="every"><option value="">Once</option><option value="12" ${c.every == 12 ? "selected" : ""}>Every year</option><option value="4" ${c.every == 4 ? "selected" : ""}>Every term (4 months)</option><option value="6" ${c.every == 6 ? "selected" : ""}>Every 6 months</option><option value="1" ${c.every == 1 ? "selected" : ""}>Every month</option></select>
            </label>
          </div>
          ${p && p.left > 0 ? `<p class="bmuted" style="margin-top:10px">Save <b>${money(p.monthly)}</b> a month for ${p.monthsLeft} month${p.monthsLeft === 1 ? "" : "s"}${p.due ? " to be ready by " + mLabel(p.due, true) : ""}.</p>` : p ? `<p class="bmuted" style="margin-top:10px">✓ Ready.</p>` : ""}
          <div class="bbtns"><button class="bbtn bbtn--sm bbtn--ink" type="submit">Save</button>${p && p.monthly ? `<button class="bbtn bbtn--sm" type="button" data-fund="${c.id}" data-amt="${p.monthly}">Plan ${money(p.monthly)} this month</button>` : ""}</div>
        </form>`;
      }).join("")}
      ${(() => {
        const needs = monthlyNeeds(month);
        const big = pots.filter((c) => num(c.target) && needs && num(c.target) >= needs * 3 && !/rent|school|emergency|december|festiv/i.test(c.name))[0];
        return big ? `<div style="grid-column:1/-1">${upsell("pots-loan", `Thinking of a loan for ${esc(big.name)}?`, `Saving ${money(num(big.target))} takes time. A financial model shows what a loan would really cost each month, and whether your budget can carry it.`, "See if a loan makes sense →")}</div>` : "";
      })()}
      <div class="bcard2"><h3>Add a pot</h3><p class="bmuted">A car, a wedding, a new generator, Japa savings… anything with a price and a date.</p>
        <form class="bform" id="newPot"><label class="bf">Name<input name="name" maxlength="60" required></label><div class="bbtns"><button class="bbtn bbtn--sm" type="submit">Add pot</button></div></form></div>
      </div>`;
    el.querySelectorAll("form[data-pot]").forEach((f) => f.addEventListener("submit", (e) => {
      e.preventDefault();
      const c = S.cats.find((k) => k.id === f.dataset.pot);
      c.target = num(f.target.value) || undefined; c.due = f.due.value || undefined; c.every = Number(f.every.value) || undefined;
      save(); render(); toast(`${c.name} saved.`);
    }));
    el.querySelectorAll("[data-fund]").forEach((b) => b.addEventListener("click", () => { setPlan(b.dataset.fund, num(b.dataset.amt)); toast("Added to this month's plan."); }));
    document.getElementById("newPot").addEventListener("submit", (e) => {
      e.preventDefault();
      const name = e.target.name.value.trim(); if (!name) return;
      S.cats.push({ id: uid(), book: S.book, group: "Pots", name, type: "pot" }); save(); render();
    });
  }

  // ----- Insights -----
  function viewInsights(el) {
    const r = compute(month);
    const prevR = compute(addMonths(month, -1));
    const cats = bookCats();
    const groups = groupsOf(cats).filter((g) => g !== "Pots");
    const needs = monthlyNeeds(month);
    const emergency = cats.find((c) => /emergency/i.test(c.name));
    const cover = emergency && needs ? r.rows[emergency.id].avail / needs : null;
    const top = cats.map((c) => ({ c, s: r.rows[c.id].spent, p: prevR.rows[c.id] ? prevR.rows[c.id].spent : 0 })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 6);
    const maxTop = Math.max(1, ...top.map((x) => Math.max(x.s, x.p)));
    const days7 = [...Array(7)].map((_, i) => { const d = new Date(); d.setDate(d.getDate() - i); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; });
    const streak = days7.filter((d) => S.tx.some((t) => t.date === d)).length;
    const inYear = needs * Math.pow(1 + INFLATION.rate / 100, 1);
    const isBiz = book().kind === "business";
    const variable = sum(cats.filter((c) => c.variable), (c) => r.rows[c.id].spent);
    const margin = r.received ? (r.received - r.spent) / r.received : null;
    el.innerHTML = `
      <div class="bhero">
        <div class="bstat"><div class="bstat__k">${isBiz ? "Sales this month" : "Money in"}</div><div class="bstat__v">${money(r.received)}</div><div class="bstat__s">${prevR.received ? changeText(r.received, prevR.received) + " on last month" : "&nbsp;"}</div></div>
        <div class="bstat"><div class="bstat__k">Spent</div><div class="bstat__v">${money(r.spent)}</div><div class="bstat__s">${prevR.spent ? changeText(r.spent, prevR.spent) + " on last month" : "&nbsp;"}</div></div>
        <div class="bstat ${r.received - r.spent < 0 ? "bstat--bad" : "bstat--go"}"><div class="bstat__k">${isBiz ? "Left after costs" : "Kept"}</div><div class="bstat__v">${money(r.received - r.spent)}</div><div class="bstat__s">${margin != null ? Math.round(margin * 100) + "% of money in" : "&nbsp;"}</div></div>
        <div class="bstat bstat--ink"><div class="bstat__k">Tracking habit</div><div class="bstat__v">${streak}/7 days</div><div class="bstat__s">${streak >= 5 ? "Brilliant. Keep it going." : "Record spending the day it happens."}</div></div>
      </div>
      <div class="bgrid">
        <div class="bcard2"><h3>Plan against spending</h3><p class="bmuted">Light bar: planned. Dark bar: spent.</p>
          <div class="bh-bars">${groups.map((g) => {
            const gc = cats.filter((c) => c.group === g);
            const p = sum(gc, (c) => r.rows[c.id].plan + r.rows[c.id].carry), s = sum(gc, (c) => r.rows[c.id].spent), mx = Math.max(1, p, s);
            return `<div class="bh-bar"><span>${esc(g)}</span><span class="bh-bar__t"><i class="is-plan" style="width:${(p / mx) * 100}%"></i><i class="${s > p ? "is-over" : ""}" style="width:${(s / mx) * 100}%"></i></span><b>${short(s)} / ${short(p)}</b></div>`;
          }).join("")}</div></div>
        <div class="bcard2"><h3>Where it went</h3><p class="bmuted">Your biggest categories this month.</p>
          ${top.length ? `<div class="bh-bars">${top.map((x) => `<div class="bh-bar"><span>${esc(x.c.name)}</span><span class="bh-bar__t"><i style="width:${(x.s / maxTop) * 100}%"></i></span><b>${short(x.s)}${x.p ? ` <span class="bmuted">${changeText(x.s, x.p)}</span>` : ""}</b></div>`).join("")}</div>` : `<p class="bmuted">No spending recorded this month.</p>`}</div>
        <div class="bcard2"><h3>Your survival number</h3>
          <p><b style="font-size:26px">${money(needs)}</b> a month</p>
          <p class="bmuted">What your ${isBiz ? "business needs to keep its doors open" : "household needs for the basics"}: ${isBiz ? "cost of sales, running costs and fixed bills" : "needs and fixed bills"}. Know this number in a slow month.</p>
          ${cover != null ? `<p class="bmuted">Your ${esc(emergency.name.toLowerCase())} covers <b>${cover.toFixed(1)} months</b> of it${cover < 3 ? ". Aim for 3." : ". Well done."}</p>` : ""}</div>
        ${isBiz ? `<div style="grid-column:1/-1">${upsell("insights-business", "Ready for a loan, an investor or a bigger shop?", monthsTracked() >= 2 ? `You have ${monthsTracked()} months of real figures here. A Xolve financial model turns them into the profit, cash-flow and loan figures a bank expects.` : "Keep tracking for two or three months, then turn your real figures into the profit, cash-flow and loan figures a bank expects.")}</div>` : ""}
        <div class="bcard2"><h3>Price-rise check</h3>
          <p class="bmuted">Prices in Nigeria rose <b>${INFLATION.rate}%</b> over the last year (food: ${INFLATION.food}%; ${INFLATION.label}).</p>
          <p>If that carries on, your ${money(needs)} of monthly needs will cost about <b>${money(inYear)}</b> this time next year. Plan for it, or find where to trim.</p>
          ${isBiz && r.received ? `<p class="bmuted">Stock and delivery took ${Math.round((variable / r.received) * 100)}% of sales this month. If supplier prices rise faster than your prices, this is where profit disappears.</p>` : ""}</div>
      </div>`;
  }
  const changeText = (a, b) => { if (!b) return ""; const p = ((a - b) / b) * 100; return `${p >= 0 ? "▲" : "▼"} ${Math.abs(p).toFixed(0)}%`; };

  // ----- 12-month forecast: a small financial model built from the budget -----
  function forecastInputs() {
    const f = S.forecast[S.book] || {};
    const start = thisMonth();
    const bal = sum(Object.values(balances()));
    const inc = avgIncome(start, 3) || S.expected[S.book] || 0;
    return {
      cash: f.cash ?? Math.round(bal),
      income: f.income ?? Math.round(inc),
      growth: f.growth ?? (book().kind === "business" ? 10 : 0),
      inflation: f.inflation ?? INFLATION.rate,
    };
  }

  function costBase() {
    const m = thisMonth();
    const avg = Object.fromEntries(avgSpend(m, 3).map((x) => [x.cat, x.avg]));
    const plan = (S.plans[S.book] || {})[m] || {};
    return bookCats().filter((c) => c.type !== "pot").map((c) => ({ c, amt: Math.max(num(plan[c.id]), avg[c.id] || 0) }));
  }

  function runForecast(inp, { incomeAdj = 0, priceAdj = 0 } = {}) {
    const m0 = thisMonth();
    const base = costBase();
    const pots = bookCats().filter((c) => c.type === "pot" && num(c.target) && c.due);
    const gIn = Math.pow(1 + inp.growth / 100, 1 / 12);
    const gPx = Math.pow(1 + (inp.inflation + priceAdj) / 100, 1 / 12);
    const variableShare = sum(base.filter((x) => x.c.variable), (x) => x.amt) / Math.max(1, inp.income);
    let cash = inp.cash;
    const rows = [];
    for (let i = 0; i < 12; i++) {
      const m = addMonths(m0, i);
      const income = inp.income * (1 + incomeAdj) * Math.pow(gIn, i);
      let costs = sum(base.filter((x) => !x.c.variable), (x) => x.amt) * Math.pow(gPx, i);
      costs += variableShare * income * Math.pow(gPx / gIn, i); // stock and delivery follow sales, at rising prices
      let lumps = 0; const lumpNames = [];
      pots.forEach((c) => { if (potDue(c, m) === m) { lumps += num(c.target) * Math.pow(gPx, i); lumpNames.push(c.name); } });
      cash += income - costs - lumps;
      rows.push({ m, income, costs, lumps, lumpNames, cash });
    }
    return rows;
  }

  function forecastAll() {
    const inp = forecastInputs();
    const base = runForecast(inp);
    const tough = runForecast(inp, { incomeAdj: -0.2, priceAdj: 5 });
    const good = runForecast(inp, { incomeAdj: 0.15 });
    const fixed = sum(costBase().filter((x) => !x.c.variable), (x) => x.amt);
    const varRatio = inp.income ? sum(costBase().filter((x) => x.c.variable), (x) => x.amt) / inp.income : 0;
    const breakEven = varRatio < 1 ? fixed / (1 - varRatio) : null;
    return { inp, base, tough, good, breakEven, firstNeg: base.find((r) => r.cash < 0), brief: modelBrief(inp, base, tough, breakEven) };
  }

  function viewForecast(el) {
    const { inp, base, tough, good, breakEven, firstNeg } = forecastAll();
    const isBiz = book().kind === "business";
    const end = base[11].cash, endT = tough[11].cash;
    el.innerHTML = `
      <div class="bhero">
        <div class="bstat ${end < 0 ? "bstat--bad" : "bstat--go"}"><div class="bstat__k">Cash in 12 months</div><div class="bstat__v">${money(end)}</div><div class="bstat__s">Base case, ${mLabel(base[11].m)}</div></div>
        <div class="bstat ${firstNeg ? "bstat--bad" : "bstat--go"}"><div class="bstat__k">Danger month</div><div class="bstat__v">${firstNeg ? mLabel(firstNeg.m) : "None"}</div><div class="bstat__s">${firstNeg ? (firstNeg.lumps ? `${esc(firstNeg.lumpNames.join(" and "))} (${money(firstNeg.lumps)}) is due and cash runs short` : "Cash runs out here unless something changes") : "Cash stays above zero all year"}</div></div>
        <div class="bstat ${endT < 0 ? "bstat--warn" : ""}"><div class="bstat__k">If times get tough</div><div class="bstat__v">${money(endT)}</div><div class="bstat__s">Money in −20%, prices 5 points higher</div></div>
        ${isBiz && breakEven ? `<div class="bstat bstat--ink"><div class="bstat__k">Break-even sales</div><div class="bstat__v">${money(breakEven)}</div><div class="bstat__s">a month, to cover all costs</div></div>` : ""}
      </div>
      ${firstNeg ? upsell("forecast-danger", `Cash runs short in ${mLabel(firstNeg.m, true)}. What are your options?`, `A Xolve financial model tests the fixes before you commit: a loan or overdraft, new prices, moving a big payment, or cutting a cost. You get the numbers for each, in plain English.`, "Find my options →") : ""}
      <div class="bgrid">
        <form class="bcard2" id="fcForm">
          <h3>Your assumptions</h3>
          <p class="bmuted">Filled in from your budget. Change any of them to ask "what if?"</p>
          <div class="bform bform--2">
            <label class="bf">Cash today<input name="cash" inputmode="decimal" value="${Math.round(inp.cash)}"></label>
            <label class="bf">${isBiz ? "Sales" : "Money in"} a month<input name="income" inputmode="decimal" value="${Math.round(inp.income)}"></label>
            <label class="bf">${isBiz ? "Sales" : "Income"} growth a year (%)<input name="growth" inputmode="decimal" value="${inp.growth}"></label>
            <label class="bf">Price rises a year (%)<input name="inflation" inputmode="decimal" value="${inp.inflation}"><small>Nigeria: ${INFLATION.rate}% (${INFLATION.label})</small></label>
          </div>
          <div class="bbtns"><button class="bbtn bbtn--sm bbtn--ink" type="submit">Update forecast</button><button class="bbtn bbtn--sm" type="button" id="fcReset">Reset to my budget</button></div>
          <p class="bmuted bsmall">Monthly costs: ${money(sum(costBase(), (x) => x.amt))} (your plan or 3-month average, whichever is higher). Pots with a target and a due date are paid in full in their due month (•).</p>
        </form>
        <div class="bcard2">
          <h3>Cash at the end of each month</h3>
          <div class="blegend"><span><i></i>Base</span><span><i class="good"></i>Good year (+15%)</span><span><i class="tough"></i>Tough year</span></div>
          ${chart([base, good, tough])}
        </div>
      </div>
      <div class="bcard2" style="margin-top:16px">
        <h3>Month by month (base case)</h3>
        <div class="btable-wrap"><table class="btable"><thead><tr><th>Month</th><th>${isBiz ? "Sales" : "Money in"}</th><th>Costs</th><th>Big payments</th><th>Cash at month end</th></tr></thead>
        <tbody>${base.map((r) => `<tr class="${r.lumps ? "is-lump" : ""}"><td>${mLabel(r.m)}</td><td>${money(r.income)}</td><td>${money(r.costs)}</td><td title="${esc(r.lumpNames.join(", "))}">${r.lumps ? money(r.lumps) + " <span class='bmuted'>" + esc(r.lumpNames.join(", ")) + "</span>" : "–"}</td><td class="${r.cash < 0 ? "is-neg" : ""}">${money(r.cash)}</td></tr>`).join("")}</tbody></table></div>
      </div>
      <div class="bcard2 bcard2--ink" style="margin-top:16px">
        <div class="bmodel">
          <div>
            <p class="kicker kicker--dark">From budget to bankable</p>
            <h2 style="font-size:26px;letter-spacing:-.02em">Turn this forecast into a full financial model</h2>
            <p class="bmuted">Applying for a loan, pitching investors or planning a big move? Xolve builds a model a bank will trust, starting from your real numbers.</p>
            <ul class="bmuted"><li>Profit and loss, balance sheet and cash flow</li><li>Loan repayments, break-even and scenarios</li><li>A monthly plan you can load straight back into this budget</li></ul>
          </div>
          <div>
            <p class="bmuted">We'll attach a summary of this forecast to your request: monthly averages by group and your assumptions, not individual entries. You'll see it before anything is sent.</p>
            <div class="bbtns"><button class="bbtn bbtn--neon" id="toModel">Send my figures to Xolve →</button></div>
          </div>
        </div>
      </div>`;
    const f = document.getElementById("fcForm");
    f.addEventListener("submit", (e) => {
      e.preventDefault();
      S.forecast[S.book] = { cash: num(f.cash.value), income: num(f.income.value), growth: num(f.growth.value), inflation: num(f.inflation.value) };
      save(); render(); toast("Forecast updated.");
    });
    document.getElementById("fcReset").addEventListener("click", () => { delete S.forecast[S.book]; save(); render(); });
    document.getElementById("toModel").addEventListener("click", () => goModel("figures"));
  }

  // A summary the Financial Model order page can attach (see js/order.js).
  function modelBrief(inp, base, tough, breakEven) {
    const bk = book();
    const m = thisMonth();
    const avg = Object.fromEntries(avgSpend(m, 3).map((x) => [x.cat, x.avg]));
    const cats = bookCats();
    const byGroup = groupsOf(cats).map((g) => ({ group: g, monthly: Math.round(sum(cats.filter((c) => c.group === g), (c) => Math.max(avg[c.id] || 0, num(((S.plans[S.book] || {})[m] || {})[c.id])))) })).filter((x) => x.monthly);
    const monthsTracked = new Set(bookTx().filter((t) => !t.start).map((t) => t.date.slice(0, 7))).size;
    const lines = [
      `XOLVE BUDGET FIGURES (${bk.name.toUpperCase()}, ${cur()})`,
      `Months tracked: ${monthsTracked}`,
      `Cash today: ${money(inp.cash)}`,
      `${bk.kind === "business" ? "Sales" : "Money in"} per month: ${money(inp.income)} (growth assumed ${inp.growth}% a year)`,
      `Price rises assumed: ${inp.inflation}% a year`,
      "Monthly costs by group:",
      ...byGroup.map((x) => `  - ${x.group}: ${money(x.monthly)}`),
      ...cats.filter((c) => c.type === "pot" && num(c.target)).map((c) => `  - Big payment: ${c.name} ${money(num(c.target))}${c.due ? " due " + mLabel(potDue(c, m)) : ""}`),
      `Cash in 12 months: ${money(base[11].cash)} (tough case ${money(tough[11].cash)})`,
      base.find((r) => r.cash < 0) ? `Cash runs out: ${mLabel(base.find((r) => r.cash < 0).m)}` : "Cash stays positive for 12 months",
      breakEven && bk.kind === "business" ? `Break-even sales: ${money(breakEven)} a month` : "",
    ].filter(Boolean);
    return {
      made: new Date().toISOString(), currency: cur(), kind: bk.kind,
      revenue: Math.round(inp.income),
      costs: Math.round(sum(byGroup.filter((x) => x.group !== "Pots"), (x) => x.monthly)),
      text: lines.join("\n"),
    };
  }

  function chart(series) {
    const W = 640, H = 300, L = 92, R = 12, T = 14, B = 40;
    const all = series.flat().map((r) => r.cash).concat([0]);
    let lo = Math.min(...all), hi = Math.max(...all);
    if (hi === lo) hi = lo + 1;
    const padv = (hi - lo) * 0.08; lo -= padv; hi += padv;
    const x = (i) => L + (i * (W - L - R)) / 11;
    const y = (v) => T + ((hi - v) * (H - T - B)) / (hi - lo);
    const path = (rows) => rows.map((r, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(r.cash).toFixed(1)}`).join(" ");
    const ticks = [hi - padv, (hi + lo) / 2, lo + padv].map((v) => `<text x="${L - 10}" y="${y(v) + 6}" text-anchor="end">${short(v)}</text><line class="axis" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/>`).join("");
    const months = series[0].map((r, i) => (i % 2 === 0 ? `<text x="${x(i)}" y="${H - 10}" text-anchor="middle">${MONTHS[Number(r.m.slice(5)) - 1]}</text>` : "")).join("");
    return `<svg class="bchart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Cash forecast chart">${ticks}${lo < 0 && hi > 0 ? `<line class="zero" x1="${L}" x2="${W - R}" y1="${y(0)}" y2="${y(0)}"/>` : ""}${months}
      <path class="l-good" d="${path(series[1])}"/><path class="l-tough" d="${path(series[2])}"/><path class="l-base" d="${path(series[0])}"/></svg>`;
  }

  // ----- sign-up prompts -----
  function signNudge() {
    if (!S || S.profile) return "";
    let dismissed = "";
    try { dismissed = localStorage.getItem("xolve-budget-nudge") || ""; } catch (e) { /* storage blocked */ }
    if (dismissed && monthDiff(dismissed.slice(0, 7), thisMonth()) < 1) return "";
    return `<div class="bup bup--quiet" data-up="signup">
      <div><b>Sign up free</b><p>Get a backup reminder, a monthly money tip and first access to Budget Plus. Takes 10 seconds; your figures stay here.</p></div>
      <span class="bbtns" style="margin:0"><button class="bbtn bbtn--ink bbtn--sm" type="button" data-go="settings">Sign up</button><button class="bbtn bbtn--sm" type="button" data-nudge-x>Not now</button></span>
    </div>`;
  }
  function accountCard() {
    if (S.profile) {
      const pr = S.profile;
      return `<div class="bcard2"><h3>Your Xolve sign-up</h3>
        <p><b>${esc(pr.name)}</b><br><span class="bmuted">${esc(pr.email || pr.phone)} · ${pr.provider && pr.provider !== "form" ? "signed in with " + esc(providerName(pr.provider)) : "signed up"} ${esc(pr.at)}</span></p>
        <p class="bmuted bsmall">${pr.tips ? "You'll get a monthly money tip and Xolve offers." : "We'll only contact you about your account and Budget Plus."} To change or remove your details, email get.xolutions@gmail.com.</p></div>`;
    }
    return `<form class="bcard2" id="accountForm" novalidate><h3>Sign up free</h3>
      <p class="bmuted">A backup reminder, a monthly money tip and first access to Budget Plus. Your budget figures stay on this device.</p>
      ${ssoButtons("settings")}
      ${SSO.length ? `<p class="bor"><span>or with your email or WhatsApp</span></p>` : ""}
      <div class="bform">
        <label class="bf">Your name<input name="name" autocomplete="name" maxlength="100"></label>
        <label class="bf">Email or WhatsApp number<input name="contact" autocomplete="email" maxlength="254"></label>
        <label class="bcheck"><input type="checkbox" name="tips"> Send me a monthly money tip and Xolve offers</label>
      </div>
      <p class="oerr" id="accErr" role="alert" hidden></p>
      <div class="bbtns"><button class="bbtn bbtn--sm bbtn--ink" type="submit">Sign up</button></div></form>`;
  }

  // ----- Settings -----
  function viewSettings(el) {
    const cats = bookCats(S.book, true);
    const bk = book();
    el.innerHTML = `
      <div class="bgrid">
        <form class="bcard2" id="setMain">
          <h3>This budget</h3>
          <div class="bform">
            <label class="bf">Name<input name="name" value="${esc(bk.name)}" maxlength="40"></label>
            <label class="bf">Currency<select name="currency">${Object.keys(SYM).map((k) => `<option ${k === cur() ? "selected" : ""}>${k}</option>`).join("")}</select><small>Changes the symbol only; amounts aren't converted.</small></label>
            <label class="bf">Expected money in each month<input name="expected" inputmode="decimal" value="${S.expected[S.book] || ""}"></label>
            <label class="bf"><span><input type="checkbox" name="regular" ${S.regular[S.book] ? "checked" : ""}> My income is about the same each month</span></label>
            <label class="bf">Accounts<input name="accounts" value="${esc(S.accounts.join(", "))}"><small>Separate with commas, e.g. Cash, GTBank, Opay, Kuda</small></label>
          </div>
          <div class="bbtns"><button class="bbtn bbtn--sm bbtn--ink" type="submit">Save</button>
            ${S.books.length < 2 ? `<button class="bbtn bbtn--sm" type="button" id="addBook">Add a ${bk.kind === "business" ? "personal" : "business"} budget</button>` : ""}</div>
        </form>
        <div class="bcard2">
          <h3>Categories</h3>
          <p class="bmuted">Rename, regroup or hide. Hidden categories keep their history.</p>
          <ul class="blist">${cats.map((c) => `<li><b>${esc(c.name)}</b><span class="bamt bsmall bmuted">${esc(c.group)}</span><span class="bsub"><span>${c.type === "pot" ? "Pot" : c.type === "bill" ? "Fixed bill" : "Spending"}${c.archived ? " · hidden" : ""}</span><span><button data-ren="${c.id}">Rename</button> · <button data-arch="${c.id}">${c.archived ? "Show" : "Hide"}</button></span></span></li>`).join("")}</ul>
          <form class="bform bform--2" id="newCat" style="margin-top:12px">
            <label class="bf">New category<input name="name" maxlength="60"></label>
            <label class="bf">Group<input name="group" list="groupList" value="${esc(groupsOf(cats)[0] || "")}"><datalist id="groupList">${groupsOf(cats).map((g) => `<option value="${esc(g)}">`).join("")}</datalist></label>
            <label class="bf">Kind<select name="type"><option value="spend">Spending</option><option value="bill">Fixed bill</option><option value="pot">Pot (saving up)</option></select></label>
            <div class="bf">&nbsp;<button class="bbtn bbtn--sm" type="submit">Add category</button></div>
          </form>
        </div>
        <form class="bcard2" id="importPlan">
          <h3>Import a plan from your financial model</h3>
          <p class="bmuted">Got a Xolve financial model? Its <b>Budget export</b> sheet gives one line per category. Paste it here to set ${mLabel(month, true)}'s plan. Any spreadsheet works: category name, then amount.</p>
          <label class="bf">Category, amount<textarea name="csv" rows="5" placeholder="Stock and materials, 450000&#10;Staff wages, 180000&#10;Marketing, 25000"></textarea></label>
          <div class="bbtns"><button class="bbtn bbtn--sm bbtn--ink" type="submit">Import into ${mLabel(month)}</button></div>
        </form>
        ${accountCard()}
        <div class="bcard2">
          <h3>More from Xolve</h3>
          <ul class="blist">
            <li><b>Financial model</b><span class="bamt bsmall">${esc(modelPrice())}</span><span class="bsub"><span>For a loan, investors or a big decision, built from your real figures.</span><span><button type="button" data-model="settings-model">Get started</button></span></span></li>
            <li><b>Ledger Terminal</b><span class="bamt bsmall"></span><span class="bsub"><span>Stock, sales, receipts and who owes you, for a business that has outgrown a budget.</span><span><button type="button" data-site="/start/ledger/">Learn more</button></span></span></li>
            <li><b>Budget Plus</b><span class="bamt bsmall">Coming soon</span><span class="bsub"><span>Sync across your phone and computer, share a budget with family or staff, WhatsApp reminders and a monthly statement for your bank.</span><span>${S.profile ? "You're on the list." : "Sign up above to join the list."}</span></span></li>
          </ul>
        </div>
        <div class="bcard2">
          <h3>Your data</h3>
          <p class="bmuted">Everything is saved on this device only. Clearing your browser data erases it, so download a backup now and then. <a href="${IS_DESKTOP ? SITE : ""}/budget/privacy/" data-site="/budget/privacy/">Privacy notice</a></p>
          <div class="bbtns">
            <button class="bbtn bbtn--sm bbtn--ink" id="backup">Download backup</button>
            <label class="bbtn bbtn--sm">Restore a backup<input type="file" id="restore" accept="application/json,.json" hidden></label>
            <button class="bbtn bbtn--sm" id="csvAll">All entries (CSV)</button>
            <button class="bbtn bbtn--sm bbtn--bad" id="wipe">Erase everything</button>
          </div>
        </div>
      </div>`;
    const acc = document.getElementById("accountForm");
    if (acc) acc.addEventListener("submit", (e) => {
      e.preventDefault();
      const err = document.getElementById("accErr");
      const p = parseSignup(acc.name.value, acc.contact.value);
      if (p.skip || p.error) { err.textContent = p.error || "Add your name and an email or WhatsApp number."; err.hidden = false; return; }
      signUp(p, acc.tips.checked); render(); toast("You're signed up. Thank you.");
    });
    const f = document.getElementById("setMain");
    f.addEventListener("submit", (e) => {
      e.preventDefault();
      bk.name = f.name.value.trim() || bk.name; S.currency = f.currency.value;
      S.expected[S.book] = num(f.expected.value); S.regular[S.book] = f.regular.checked;
      const acc = f.accounts.value.split(",").map((a) => a.trim()).filter(Boolean); if (acc.length) S.accounts = [...new Set(acc)];
      save(); render(); toast("Saved.");
    });
    const ab = document.getElementById("addBook");
    if (ab) ab.addEventListener("click", () => {
      const kind = bk.kind === "business" ? "personal" : "business";
      const id = kind === "business" ? "b" : "p";
      S.books.push({ id, name: kind === "business" ? "Business" : "Personal", kind });
      S.cats.push(...makeCats(id, kind)); S.expected[id] = 0; S.regular[id] = false; S.book = id;
      save(); view = "plan"; render(); toast(`${kind === "business" ? "Business" : "Personal"} budget added. Switch between them at the top.`);
    });
    el.querySelectorAll("[data-ren]").forEach((b) => b.addEventListener("click", () => {
      const c = S.cats.find((k) => k.id === b.dataset.ren); const n = prompt("New name", c.name);
      if (n && n.trim()) { c.name = n.trim().slice(0, 60); save(); render(); }
    }));
    el.querySelectorAll("[data-arch]").forEach((b) => b.addEventListener("click", () => { const c = S.cats.find((k) => k.id === b.dataset.arch); c.archived = !c.archived; save(); render(); }));
    document.getElementById("newCat").addEventListener("submit", (e) => {
      e.preventDefault(); const t = e.target; const name = t.name.value.trim(); if (!name) return;
      S.cats.push({ id: uid(), book: S.book, group: t.group.value.trim() || "Other", name: name.slice(0, 60), type: t.type.value }); save(); render(); toast("Category added.");
    });
    document.getElementById("importPlan").addEventListener("submit", (e) => {
      e.preventDefault();
      const lines = e.target.csv.value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const p = planFor(month, true); let n = 0, added = 0;
      lines.forEach((l) => {
        const parts = l.split(/[,\t;]/); if (parts.length < 2) return;
        const amt = num(parts[parts.length - 1]); const name = parts.slice(0, -1).join(" ").trim().replace(/^"|"$/g, "");
        if (!name || !amt || /^category$/i.test(name)) return;
        let c = bookCats(S.book, true).find((k) => k.name.toLowerCase() === name.toLowerCase());
        if (!c) { c = { id: uid(), book: S.book, group: "From my model", name: name.slice(0, 60), type: "spend" }; S.cats.push(c); added++; }
        c.archived = false; p[c.id] = amt; n++;
      });
      save(); render(); toast(n ? `Imported ${n} line${n === 1 ? "" : "s"}${added ? `, ${added} new categor${added === 1 ? "y" : "ies"}` : ""}.` : "Nothing to import. Use: category, amount");
    });
    document.getElementById("backup").addEventListener("click", () => download(new Blob([JSON.stringify(S, null, 1)], { type: "application/json" }), `xolve-budget-backup-${todayStr()}.json`));
    document.getElementById("restore").addEventListener("change", async (e) => {
      const file = e.target.files[0]; if (!file) return;
      try {
        const d = JSON.parse(await file.text());
        if (!d || d.v !== 1 || !Array.isArray(d.books) || !Array.isArray(d.tx) || !Array.isArray(d.cats)) throw new Error("bad");
        if (!confirm("Replace the budget in this browser with the backup?")) return;
        S = d; save(); month = thisMonth(); view = "plan"; render(); toast("Backup restored.");
      } catch (err) { toast("That file isn't a Xolve Budget backup."); }
    });
    document.getElementById("csvAll").addEventListener("click", () => downloadCsv(bookTx(), `xolve-budget-${bk.name.toLowerCase()}-all.csv`));
    document.getElementById("wipe").addEventListener("click", () => {
      if (!confirm("Erase your whole budget from this browser? This can't be undone unless you have a backup.")) return;
      localStorage.removeItem(KEY); S = null; render();
    });
  }

  function download(blob, name) {
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  function downloadCsv(tx, name) {
    const cell = (v) => { let s = String(v ?? ""); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const catName = (id) => (S.cats.find((c) => c.id === id) || {}).name || "";
    const rows = [["Date", "Type", "Category", "Account", "To account", "Amount", "Note"]].concat(
      tx.slice().sort((a, b) => a.date.localeCompare(b.date)).map((t) => [t.date, t.kind === "in" ? "Money in" : t.kind === "out" ? "Money out" : "Move", catName(t.cat), t.acct, t.to || "", t.amt, t.note || ""]));
    download(new Blob(["﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n")], { type: "text/csv" }), name);
  }

  // ---------- add / edit sheet ----------
  function usage() {
    const n = {}; bookTx().forEach((t) => { if (t.cat) n[t.cat] = (n[t.cat] || 0) + 1; }); return n;
  }
  function openAdd(edit) {
    const t = edit || { kind: "out", date: todayStr(), acct: S.lastAcct || S.accounts[0] };
    const n = usage();
    const cats = bookCats().filter((c) => c.id === t.cat || !c.archived).sort((a, b) => (n[b.id] || 0) - (n[a.id] || 0));
    const isBiz = book().kind === "business";
    const other = S.books.find((b) => b.id !== S.book);
    sheet.innerHTML = `<form class="sheet__in" id="addForm" method="dialog" novalidate>
      <div class="sheet__top"><h2 id="sheetTitle">${edit ? "Change entry" : "Add money in or out"}</h2><button class="sheet__x" type="button" data-close aria-label="Close">×</button></div>
      <div class="bseg" role="group" aria-label="Money in or out"><button type="button" data-kind="out" class="${t.kind === "out" ? "is-on" : ""}">Money out</button><button type="button" data-kind="in" class="${t.kind === "in" ? "is-on" : ""}">Money in</button></div>
      <label class="bf">Amount<input class="bamount" name="amt" inputmode="decimal" autocomplete="off" value="${t.amt || ""}" placeholder="${SYM[cur()] || ""}0" required></label>
      <div class="bf" id="catPick" ${t.kind === "in" ? "hidden" : ""}>Category
        <div class="bpick">${cats.map((c) => `<label><input type="radio" name="cat" value="${c.id}" ${t.cat === c.id ? "checked" : ""}><span>${esc(c.name)}</span></label>`).join("")}</div>
      </div>
      <label class="bf" id="inFrom" ${t.kind === "in" ? "" : "hidden"}>From<input name="from" maxlength="80" value="${t.kind === "in" ? esc(t.note || "") : ""}" placeholder="${isBiz ? "e.g. Sales, Mrs Ade's order" : "e.g. Salary, side hustle, gift"}"></label>
      <div class="bform bform--2">
        <label class="bf">Account<select name="acct">${S.accounts.map((a) => `<option ${a === t.acct ? "selected" : ""}>${esc(a)}</option>`).join("")}</select></label>
        <label class="bf">Date<input name="date" type="date" value="${t.date}"></label>
      </div>
      <label class="bf" id="noteF" ${t.kind === "in" ? "hidden" : ""}>Note (optional)<input name="note" maxlength="120" value="${t.kind === "out" ? esc(t.note || "") : ""}"></label>
      ${other && !edit ? `<label class="bf" id="ownerLink" hidden><span><input type="checkbox" name="link" checked> Also record it as money in to my ${esc(other.name)} budget</span></label>` : ""}
      <p class="oerr" id="addErr" hidden style="color:#B42318;margin:0"></p>
      <div class="bbtns" style="margin-top:0"><button class="bbtn bbtn--ink" type="submit">${edit ? "Save changes" : "Save"}</button>${edit ? "" : `<button class="bbtn" type="button" id="saveMore">Save and add another</button>`}</div>
    </form>`;
    const f = document.getElementById("addForm");
    let kind = t.kind;
    const ownerLink = document.getElementById("ownerLink");
    const syncOwner = () => { if (!ownerLink) return; const c = S.cats.find((k) => k.id === (f.querySelector("input[name=cat]:checked") || {}).value); ownerLink.hidden = !(kind === "out" && c && c.ownerPay); };
    f.querySelectorAll(".bseg button").forEach((b) => b.addEventListener("click", () => {
      kind = b.dataset.kind;
      f.querySelectorAll(".bseg button").forEach((x) => x.classList.toggle("is-on", x === b));
      document.getElementById("catPick").hidden = kind === "in"; document.getElementById("inFrom").hidden = kind !== "in"; document.getElementById("noteF").hidden = kind === "in";
      syncOwner();
    }));
    f.addEventListener("change", syncOwner); syncOwner();
    sheet.querySelector("[data-close]").addEventListener("click", () => sheet.close());
    const submit = (again) => {
      const err = document.getElementById("addErr");
      const amt = num(f.amt.value);
      const cat = (f.querySelector("input[name=cat]:checked") || {}).value;
      if (amt <= 0) { err.textContent = "Please enter an amount."; err.hidden = false; f.amt.focus(); return; }
      if (kind === "out" && !cat) { err.textContent = "Please pick a category."; err.hidden = false; return; }
      const rec = edit || { id: uid(), book: S.book };
      Object.assign(rec, { kind, amt, date: f.date.value || todayStr(), acct: f.acct.value, cat: kind === "out" ? cat : undefined, note: kind === "in" ? f.from.value.trim() : f.note.value.trim() });
      if (!edit) S.tx.push(rec);
      if (rec.link) { const l = S.tx.find((x) => x.id === rec.link.id); if (l) Object.assign(l, { amt, date: rec.date }); }
      if (!edit && ownerLink && !ownerLink.hidden && f.link.checked) {
        const twin = { id: uid(), book: other.id, kind: "in", amt, date: rec.date, acct: rec.acct, note: `Pay from ${book().name}`, link: { book: S.book, id: rec.id } };
        rec.link = { book: other.id, id: twin.id }; S.tx.push(twin);
      }
      S.lastAcct = rec.acct;
      save();
      const r = compute(rec.date.slice(0, 7));
      const c = S.cats.find((k) => k.id === rec.cat);
      toast(kind === "in" ? `${money(amt)} in. Give it a job in Plan.` : c ? `Saved. ${money(r.rows[c.id].avail)} left in ${c.name}.` : "Saved.");
      if (again) { f.amt.value = ""; f.note.value = ""; f.querySelectorAll("input[name=cat]").forEach((x) => { x.checked = false; }); f.amt.focus(); render(); return; }
      sheet.close(); render();
    };
    f.addEventListener("submit", (e) => { e.preventDefault(); submit(false); });
    const more = document.getElementById("saveMore"); if (more) more.addEventListener("click", () => submit(true));
    sheet.showModal(); f.amt.focus();
  }

  function openMove() {
    sheet.innerHTML = `<form class="sheet__in" id="moveForm" novalidate>
      <div class="sheet__top"><h2 id="sheetTitle">Move money between accounts</h2><button class="sheet__x" type="button" data-close aria-label="Close">×</button></div>
      <p class="bmuted" style="margin:0">e.g. cash you paid into the bank, or a transfer from GTBank to Opay. It doesn't change your plan.</p>
      <label class="bf">Amount<input class="bamount" name="amt" inputmode="decimal" required></label>
      <div class="bform bform--2">
        <label class="bf">From<select name="acct">${S.accounts.map((a) => `<option>${esc(a)}</option>`).join("")}</select></label>
        <label class="bf">To<select name="to">${S.accounts.map((a, i) => `<option ${i === 1 ? "selected" : ""}>${esc(a)}</option>`).join("")}</select></label>
        <label class="bf">Date<input name="date" type="date" value="${todayStr()}"></label>
      </div>
      <div class="bbtns"><button class="bbtn bbtn--ink" type="submit">Save</button></div></form>`;
    const f = document.getElementById("moveForm");
    sheet.querySelector("[data-close]").addEventListener("click", () => sheet.close());
    f.addEventListener("submit", (e) => {
      e.preventDefault(); const amt = num(f.amt.value);
      if (amt <= 0 || f.acct.value === f.to.value) return toast("Pick an amount and two different accounts.");
      S.tx.push({ id: uid(), book: S.book, kind: "move", amt, acct: f.acct.value, to: f.to.value, date: f.date.value || todayStr() });
      save(); sheet.close(); render(); toast("Moved.");
    });
    sheet.showModal();
  }

  // ---------- example figures ----------
  function demoState(currency) {
    const s = newState({ who: "both", start: 0, income: 450000, regular: true, currency });
    const m0 = thisMonth();
    const P = s.cats.filter((c) => c.book === "p"), B = s.cats.filter((c) => c.book === "b");
    const pc = (n) => P.find((c) => c.name.startsWith(n)).id, bc = (n) => B.find((c) => c.name.startsWith(n)).id;
    const tx = (book, monthOff, day, kind, amt, cat, acct, note) => {
      const m = addMonths(m0, monthOff); const d = Math.min(day, daysIn(m));
      s.tx.push({ id: uid(), book, date: `${m}-${pad(d)}`, kind, amt, cat, acct, note });
    };
    s.expected = { p: 550000, b: 1500000 }; s.regular = { p: true, b: false };
    s.created = `${addMonths(m0, -3)}-01`;
    s.tx.push({ id: uid(), book: "p", date: `${addMonths(m0, -3)}-01`, kind: "in", amt: 180000, acct: "Bank", note: "Starting balance", start: true });
    s.tx.push({ id: uid(), book: "b", date: `${addMonths(m0, -3)}-01`, kind: "in", amt: 650000, acct: "Bank", note: "Starting balance", start: true });
    // pots with targets
    const setPot = (id, target, dueOff, every) => { const c = s.cats.find((k) => k.id === id); c.target = target; c.due = addMonths(m0, dueOff); if (every) c.every = every; };
    setPot(pc("Rent"), 1200000, 7, 12); setPot(pc("School fees"), 280000, 1, 4); setPot(pc("December"), 150000, 0, 12);
    setPot(bc("Shop rent"), 900000, 5, 12); setPot(bc("Tax"), 120000, 4, 12); setPot(bc("Equipment"), 450000, 9);
    for (let k = -3; k <= 0; k++) {
      const pPlan = {}, bPlan = {};
      [[pc("Food"), 150000], [pc("Transport"), 42000], [pc("Power"), 32000], [pc("Data"), 12000], [pc("Bank"), 3000], [pc("Family"), 30000], [pc("Children"), 15000], [pc("Health"), 10000],
        [pc("Rent"), 100000], [pc("School"), 70000], [pc("Emergency"), 15000], [pc("Ajo"), 25000], [pc("December"), 15000], [pc("Eating"), 15000], [pc("Clothes"), 8000], [pc("Giving"), 12000]].forEach(([id, a]) => { pPlan[id] = a; });
      [[bc("Stock"), 640000], [bc("Packaging"), 60000], [bc("Staff"), 180000], [bc("Power"), 70000], [bc("Transport"), 30000], [bc("Data"), 10000], [bc("Bank"), 8000], [bc("Marketing"), 20000],
        [bc("Owner"), 200000], [bc("Shop rent"), 75000], [bc("Tax"), 10000], [bc("Equipment"), 20000], [bc("Emergency"), 15000]].forEach(([id, a]) => { bPlan[id] = a; });
      if (k < 0) { s.plans.p = s.plans.p || {}; s.plans.b = s.plans.b || {}; s.plans.p[addMonths(m0, k)] = pPlan; s.plans.b[addMonths(m0, k)] = bPlan; }
      else { s.plans.p = s.plans.p || {}; s.plans.b = s.plans.b || {}; s.plans.p[m0] = pPlan; s.plans.b[m0] = bPlan; }
      const w = 1 + (k + 3) * 0.03; // prices creep up
      tx("p", k, 1, "in", 350000, null, "Bank", "Salary");
      tx("b", k, 2, "in", Math.round(1300000 * (0.95 + (k + 3) * 0.04)), null, "POS / card", "Sales");
      tx("b", k, 16, "in", Math.round(160000 * w), null, "Cash", "Sales");
      [[2, 165000], [9, 160000], [17, 190000], [24, 85000]].forEach(([d, a]) => tx("b", k, d, "out", Math.round(a * w), bc("Stock"), "Bank", "Supplier"));
      tx("b", k, 5, "out", 56000, bc("Packaging"), "Cash"); tx("b", k, 28, "out", 180000, bc("Staff"), "Bank", "2 staff");
      tx("b", k, 7, "out", Math.round(68000 * w), bc("Power"), "Cash", "Diesel"); tx("b", k, 12, "out", 26000, bc("Transport"), "Cash");
      tx("b", k, 3, "out", 10000, bc("Data"), "Bank"); tx("b", k, 20, "out", 7400, bc("Bank"), "Bank"); tx("b", k, 14, "out", 15000, bc("Marketing"), "Mobile money", "Instagram ads");
      // owner's pay links the two budgets
      const pay = { id: uid(), book: "b", date: `${addMonths(m0, k)}-10`, kind: "out", amt: 200000, cat: bc("Owner"), acct: "Bank", note: "Owner's pay" };
      const twin = { id: uid(), book: "p", date: pay.date, kind: "in", amt: 200000, acct: "Bank", note: "Pay from Business", link: { book: "b", id: pay.id } };
      pay.link = { book: "p", id: twin.id }; s.tx.push(pay, twin);
      [[3, 42000], [10, 38000], [18, 36000], [26, 33000]].forEach(([d, a]) => tx("p", k, d, "out", Math.round(a * w), pc("Food"), d % 2 ? "Cash" : "POS / card", "Market"));
      tx("p", k, 4, "out", 41000, pc("Transport"), "Cash"); tx("p", k, 6, "out", Math.round(30000 * w), pc("Power"), "Bank", "Prepaid meter and fuel");
      tx("p", k, 1, "out", 12000, pc("Data"), "Bank"); tx("p", k, 15, "out", 2600, pc("Bank"), "Bank"); tx("p", k, 8, "out", 30000, pc("Family"), "Bank", "Mum");
      tx("p", k, 11, "out", 14000, pc("Children"), "Cash"); tx("p", k, 2, "out", 25000, pc("Ajo"), "Cash", "Market women's ajo");
      tx("p", k, 13, "out", 18000, pc("Eating"), "POS / card"); tx("p", k, 21, "out", 8000, pc("Clothes"), "Cash"); tx("p", k, 7, "out", 12000, pc("Giving"), "Cash");
      if (k === -1) tx("p", k, 9, "out", 60000, pc("School fees"), "Bank", "Books and uniforms");
    }
    s.tx = s.tx.filter((t) => t.date <= todayStr());
    s.book = "p";
    return s;
  }

  // ---------- events ----------
  app.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.model) { goModel(b.dataset.model); return; }
    if (b.dataset.sso) {
      const form = b.closest("form");
      startSso(b.dataset.sso, !!(form && form.elements.tips && form.elements.tips.checked));
      return;
    }
    if (b.dataset.site) { openSite(b.dataset.site); return; }
    if (b.dataset.go) { view = b.dataset.go; render(); window.scrollTo({ top: app.offsetTop - 80 }); return; }
    if (b.hasAttribute("data-nudge-x")) { try { localStorage.setItem("xolve-budget-nudge", todayStr()); } catch (e2) { /* blocked */ } render(); return; }
    if (b.dataset.view) { view = b.dataset.view; render(); }
    else if (b.dataset.book) { S.book = b.dataset.book; save(); render(); }
    else if (b.dataset.month) { month = addMonths(month, Number(b.dataset.month)); render(); }
    else if (b.id === "fab") openAdd();
  });
  sheet.addEventListener("click", (e) => { if (e.target === sheet) sheet.close(); });
  window.addEventListener("storage", (e) => { if (e.key === KEY) { S = load(); render(); } });

  // In the Windows / Mac app, links to the rest of the Xolve site open in the person's browser.
  if (IS_DESKTOP) {
    document.documentElement.classList.add("is-desktop");
    document.addEventListener("click", (e) => {
      const a = e.target.closest("a[href]"); if (!a) return;
      const href = a.getAttribute("href");
      if (href.startsWith("#")) return;
      e.preventDefault();
      openSite(href.startsWith("/") || /^https?:/.test(href) ? href : "/" + href);
    });
  }

  // Installable app: offline support and an install button where the browser offers one.
  if ("serviceWorker" in navigator && !IS_DESKTOP && (location.protocol === "https:" || location.hostname === "localhost")) {
    navigator.serviceWorker.register("/budget/sw.js", { scope: "/budget/" }).catch(() => { /* not critical */ });
  }
  let installPrompt = null;
  const getApp = document.getElementById("getApp");
  function paintGetApp() {
    if (!getApp || IS_DESKTOP || APP === "pwa") return;
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
    const mac = /Macintosh/.test(navigator.userAgent) && !ios;
    const win = /Windows/.test(navigator.userAgent);
    const parts = [];
    if (installPrompt) parts.push(`<button class="bbtn bbtn--neon bbtn--sm" type="button" id="installBtn">Install the app</button>`);
    else if (ios) parts.push(`<span class="bh__hint">On iPhone: tap <b>Share</b>, then <b>Add to Home Screen</b>.</span>`);
    const dl = getApp.dataset;
    if (dl.win) parts.push(`<a class="bbtn bbtn--sm ${win ? "bbtn--neon" : "bbtn--ghost"}" href="${dl.win}">Download for Windows</a>`);
    if (dl.mac) parts.push(`<a class="bbtn bbtn--sm ${mac ? "bbtn--neon" : "bbtn--ghost"}" href="${dl.mac}">Download for Mac</a>`);
    getApp.innerHTML = parts.length ? `<span class="bh__get-l">Get the app:</span>${parts.join("")}` : "";
    getApp.hidden = !parts.length;
    const ib = document.getElementById("installBtn");
    if (ib) ib.addEventListener("click", async () => {
      installPrompt.prompt();
      const choice = await installPrompt.userChoice.catch(() => null);
      installPrompt = null; paintGetApp();
      if (choice && choice.outcome === "accepted") toast("Installed. Open Xolve Budget from your home screen or Start menu.");
    });
  }
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installPrompt = e; paintGetApp(); });
  window.addEventListener("appinstalled", () => { installPrompt = null; paintGetApp(); });
  paintGetApp();

  S = load();
  const ready = window.XolvePricing ? window.XolvePricing.ready.catch(() => null) : Promise.resolve();
  if (S) { render(); ready.then(() => { helloDaily(); if (view === "settings" || view === "forecast") render(); }); }
  else ready.then(render);
  // Finished signing in while this page was closed or reloaded (popup blocked, or the same tab)?
  ready.then(() => setTimeout(takeSigninResult, 0));
  // Desktop app: if a sign-in was started but the app was closed, pick it up next time.
  if (IS_DESKTOP && S && !S.profile) watchDesktopSignin();
})();
