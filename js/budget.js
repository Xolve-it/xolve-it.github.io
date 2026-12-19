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
  const VERSION = "1.3";
  const SITE = "https://xolve-it.pages.dev";
  const HELLO_URL = "https://jpcontact-api-1621e5.azurewebsites.net/api/budget/hello";
  const UID_KEY = "xolve-budget-uid";
  const HELLO_DAY_KEY = "xolve-budget-hello-day";
  const API_BASE = "https://jpcontact-api-1621e5.azurewebsites.net/api/budget/";
  const SIGNIN_KEY = "xolve-budget-signin";
  const SSO_ON = ["google", "microsoft"];
  const ACCOUNT_KEY = "xolve-budget-account";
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

  // ---------- Xolve account ----------
  // Everyone creates a free Xolve account before using the planner. That happens on /budget/signin/: in this tab on
  // the website, in the person's browser from the Windows / Mac app (which then asks the API). Only the account
  // details are kept here; budget figures are never sent anywhere.
  const PROVIDER = { google: "Google", microsoft: "Microsoft", email: "email", phone: "phone number" };
  const ICON_MAIL = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" d="M3 6h18v12H3z"/><path fill="none" stroke="currentColor" stroke-width="2" d="m3 7 9 7 9-7"/></svg>';
  const ICON_PHONE = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="2" width="12" height="20" rx="2.5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="18" r="1.3" fill="currentColor"/></svg>';
  function loadAccount() {
    try { const a = JSON.parse(localStorage.getItem(ACCOUNT_KEY) || "null"); return a && a.username ? a : null; } catch (e) { return null; }
  }
  let ACCOUNT = loadAccount();
  const firstName = () => esc(String((ACCOUNT && (ACCOUNT.name || ACCOUNT.username)) || "").split(" ")[0]);
  function setAccount(a, isNew) {
    if (!a || !a.username) return;
    const had = !!ACCOUNT;
    ACCOUNT = {
      username: a.username, name: a.name || "", email: a.email || "", emailVerified: !!a.emailVerified, phone: a.phone || "",
      country: a.country || "", role: a.role || "", tips: !!a.tips, provider: a.provider || "", at: todayStr(),
      plan: a.plan || "free", planUntil: a.planUntil || "",
    };
    try { localStorage.setItem(ACCOUNT_KEY, JSON.stringify(ACCOUNT)); } catch (e) { /* storage blocked */ }
    if (S && S.profile) { delete S.profile; save(); }   // the old sign-up form's details, replaced by the account
    clearInterval(desktopWatch);
    render();
    if (!had) toast(isNew === false ? `Welcome back, ${firstName()}.` : `Welcome to Xolve, ${firstName()}.`);
  }
  // how: google | microsoft | email | phone | signin
  function openAccount(how) {
    const q = new URLSearchParams({ id: installId(), app: APP, mode: how === "signin" ? "signin" : "signup" });
    if (how && how !== "signin") q.set("p", how);
    if (IS_DESKTOP) {
      q.set("back", "desktop");
      openSite("/budget/signin/?" + q);
      watchDesktopSignin();
      toast("Finish in your browser. This window carries on by itself.");
      return;
    }
    location.href = "/budget/signin/?" + q;
  }
  function takeSigninResult() {
    let r = null;
    try { r = JSON.parse(localStorage.getItem(SIGNIN_KEY) || "null"); } catch (e) { /* storage blocked */ }
    if (!r) return;
    try { localStorage.removeItem(SIGNIN_KEY); } catch (e) { /* storage blocked */ }
    if (r.id === installId() && r.account && Date.now() - (r.at || 0) < 30 * 60000) setAccount(r.account, r.isNew);
  }
  let desktopWatch = 0;
  function watchDesktopSignin() {
    clearInterval(desktopWatch);
    const until = Date.now() + 15 * 60000;
    const check = () => {
      if (Date.now() > until || ACCOUNT) { clearInterval(desktopWatch); return; }
      fetch(API_BASE + "me?id=" + installId(), { cache: "no-store" }).then((r) => r.json()).then((d) => {
        if (d && d.signedUp && d.account) setAccount(d.account);
      }).catch(() => { /* offline: try again */ });
    };
    check();
    desktopWatch = setInterval(check, 4000);
  }
  window.addEventListener("storage", (e) => { if (e.key === SIGNIN_KEY && e.newValue) takeSigninResult(); });
  window.addEventListener("focus", takeSigninResult);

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
    paintModelBand();
    if (!ACCOUNT) return renderGate();
    if (!S) return renderStart();
    const bk = book();
    const tabs = [["plan", "Plan"], ["track", "Track"], ["pots", "Pots"], ["insights", "Insights"], ["advice", "Money guide"], ["forecast", "12-month forecast"], ["settings", "Settings"]];
    app.innerHTML = `
      ${S.demo ? `<div class="bdemo" role="note"><div><b>Example budget</b><p>These figures are made up, to show you how the planner works. Look around, try the tabs, then start your own.</p></div>
        <button class="bbtn bbtn--neon" type="button" data-demo-end>Start my own budget →</button></div>` : ""}
      <div class="bbar">
        <div class="bbooks">${S.books.length > 1 ? S.books.map((b) => `<button class="bchip ${b.id === S.book ? "is-on" : ""}" data-book="${b.id}">${esc(b.name)}</button>`).join("") : `<span class="bmuted">${esc(bk.name)} budget</span>`}</div>
        <div class="bmonth"><button data-month="-1" aria-label="Previous month">‹</button><span>${mLabel(month, true)}</span><button data-month="1" aria-label="Next month">›</button></div>
      </div>
      <nav class="btabs" aria-label="Budget sections">${tabs.map(([k, t]) => `<button class="btab ${view === k ? "is-on" : ""}" data-view="${k}">${t}</button>`).join("")}</nav>
      <div id="viewBody"></div>
      <button class="bfab" id="fab" type="button"><b aria-hidden="true">+</b> Add money in or out</button>`;
    const body = document.getElementById("viewBody");
    ({ plan: viewPlan, track: viewTrack, pots: viewPots, insights: viewInsights, advice: viewAdvice, forecast: viewForecast, settings: viewSettings }[view] || viewPlan)(body);
  }

  // ----- Account first -----
  function renderGate() {
    const btn = (k, label, icon) => `<button class="bsso__btn" type="button" data-acct="${k}">${icon}<span>${label}</span></button>`;
    app.innerHTML = `
      <section class="bgate">
        <div class="bgate__card">
          <p class="kicker">Free Xolve account</p>
          <h2>${S ? "Create your free account to keep using your budget" : "Create your free account to start budgeting"}</h2>
          <p class="bmuted">${S ? "Your budget is safe on this device. It takes a minute, then you carry on where you left off." : "It takes a minute. Then set up your own budget, or look around an example budget first."}</p>
          <div class="bsso bsso--stack">
            ${SSO.map(([k, label, icon]) => btn(k, "Continue with " + label, icon)).join("")}
            ${btn("email", "Continue with email", ICON_MAIL)}
            ${btn("phone", "Sign up with phone number", ICON_PHONE)}
          </div>
          <p class="acct__switch">Already have a Xolve account? <button type="button" class="acct__link" data-acct="signin">Sign in</button></p>
        </div>
        <ul class="bgate__why">
          <li><b>Your figures stay yours.</b> Your budget is saved on your device. No bank login, and your figures are never sent to us.</li>
          <li><b>Plan, track and look ahead.</b> Give every naira a job, fill your rent and school-fees pots, and see the next 12 months.</li>
          <li><b>One account for Xolve.</b> The same account works for the Budget Planner apps and the rest of Xolve.</li>
          <li><b>Free.</b> A monthly money tip only if you ask for one. <a href="/budget/privacy/">Privacy notice</a></li>
        </ul>
      </section>`;
  }

  // ----- Start / onboarding -----
  function renderStart() {
    const c = (window.XolvePricing && window.XolvePricing.currency) || "NGN";
    app.innerHTML = `
      <section class="bstart">
        <h2>Welcome, ${firstName()}. Let's set up your budget</h2>
        <p class="bmuted">Three quick questions. You can change everything later. Signed in as <b>@${esc(ACCOUNT.username)}</b>.</p>
        <form class="bform" id="startForm" novalidate>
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
          <div class="bbtns">
            <button class="bbtn bbtn--ink" type="submit">Start my budget →</button>
            <button class="bbtn" type="button" id="demo">Look at an example budget first</button>
          </div>
          <p class="bmuted bsmall">Your budget is saved on this device only: no bank login, and your figures are never sent to us. <a href="/budget/privacy/">Privacy notice</a></p>
        </form>
      </section>`;
    const f = document.getElementById("startForm");
    f.addEventListener("submit", (e) => {
      e.preventDefault();
      S = newState({ who: f.who.value, start: f.start.value, income: f.income.value, regular: f.regular.value === "1", currency: f.currency.value });
      save();
      hello("open");
      try { localStorage.setItem(HELLO_DAY_KEY, todayStr()); } catch (e2) { /* storage blocked */ }
      view = "plan"; month = thisMonth(); render();
      toast("Your budget is ready. Give your money jobs below.");
    });
    document.getElementById("demo").addEventListener("click", () => {
      S = demoState(f.currency.value); S.demo = true; save(); hello("open", { kind: "demo" });
      view = "plan"; month = thisMonth(); render(); window.scrollTo({ top: app.offsetTop - 80 });
    });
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

  // ----- account card (Settings) -----
  function accountCard() {
    const a = ACCOUNT;
    if (!a) return "";
    const contact = [a.email ? esc(a.email) + (a.emailVerified ? ' <span class="bok" title="Confirmed">✓</span>' : "") : "", esc(a.phone)].filter(Boolean).join(" · ");
    return `<div class="bcard2"><h3>Your Xolve account</h3>
      <p><b>@${esc(a.username)}</b> · ${esc(a.name)}<br><span class="bmuted">${contact}${a.provider ? ` · signed up with ${esc(PROVIDER[a.provider] || a.provider)}` : ""}</span></p>
      <p class="bmuted bsmall">${a.tips ? "You'll get a monthly money tip and Xolve offers." : "We'll only contact you about your account."} To change or delete your account, email get.xolutions@gmail.com.</p>
      <p><span class="bmuted">Plan:</span> <b>${esc(PLAN_NAMES[planOf()])}</b>${planOf() !== "free" && a.planUntil ? ` <span class="bmuted">· paid up to ${esc(a.planUntil)}</span>` : ""}</p>
      <div class="bbtns"><button class="bbtn bbtn--sm" type="button" data-signout>Sign out on this device</button>${planOf() === "free" ? `<button class="bbtn bbtn--sm bbtn--neon" type="button" data-upgrade="">See Budget Plus</button>` : `<button class="bbtn bbtn--sm" type="button" data-plan-refresh>Check my plan</button>`}</div></div>`;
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
            <li><b>Budget Plus</b><span class="bamt bsmall">${esc(planOf() === "free" ? (window.XolvePricing && window.XolvePricing.amount ? "From " + money(window.XolvePricing.amount("budgetPersonal", S.currency), S.currency) + "/month" : "") : PLAN_NAMES[planOf()])}</span><span class="bsub"><span>A money plan made from your own figures, monthly check-ins from the Xolve team, and business reports and tax set-asides for businesses.</span><span><button type="button" data-upgrade="">${planOf() === "free" ? "See plans" : "Change plan"}</button></span></span></li>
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

  // ---------- Money guide (free) and My money plan (Budget Plus) ----------
  // General budgeting guidance, not regulated financial advice. Ranges follow common practice:
  // needs / wants / savings (the 50/30/20 idea) for people, and Profit First style splits for businesses.
  const PLAN_NAMES = { free: "Free", "personal-plus": "Personal Plus", "business-plus": "Business Plus", "business-pro": "Business Pro Starter", "business-pro-growth": "Business Pro Growth", "business-pro-premier": "Business Pro Premier" };
  const planOf = () => (ACCOUNT && PLAN_NAMES[ACCOUNT.plan] ? ACCOUNT.plan : "free");
  const hasPlus = (kind) => kind === "business" ? /^business-/.test(planOf()) : planOf() !== "free";
  const GUIDE = {
    personal: {
      base: "Share of your money in",
      groups: [
        ["Needs", 35, 50, "Food, transport, power and data: what you need to live and work. Above half your money, look for cheaper options or more income."],
        ["Home and family", 5, 15, "Family support, children and health. Towards the top of the range if people depend on you."],
        ["Pots", 20, 30, "Rent, school fees, emergency fund and ajo: money for later. At least a tenth of your money should be real savings."],
        ["Wants", 10, 20, "Eating out, clothes, fun and giving. Enjoy it, once the groups above are covered."],
      ],
      tips: [
        ["Pay yourself first", "The day money comes in, fund your pots before you spend. What's left is yours to spend without guilt."],
        ["Emergency fund", "Build up 3 months of needs. Make it 6 if your income goes up and down or people depend on you. Keep it where you can get it within a day."],
        ["Beat price rises", `Prices are rising about ${INFLATION.rate}% a year (${INFLATION.label}), so money sitting idle loses value. Savings you won't touch for a year can go into a money market fund or treasury bills from a provider licensed by the SEC or CBN.`],
        ["Costly debt first", "Loan apps, overdrafts and card debt cost far more than savings earn. Clear the most expensive one first, and don't borrow to cover everyday spending."],
        ["Save for lump sums", "Rent, school fees and December come every year. Saving a little each month in a pot beats borrowing at the deadline."],
        ["Protect what you build", "Health insurance (an HMO) stops one hospital bill from wiping out your savings. If people depend on your income, look at life cover too."],
        ["Grow it slowly", "Once your emergency fund is full, invest for the long term: your pension (RSA), voluntary contributions, and spread-out investments. If a return sounds too good to be true, it is."],
      ],
    },
    business: {
      base: "Share of what's left after cost of sales",
      groups: [
        ["Running costs", 30, 55, "Staff, power, transport, data and marketing. Above the range, the business is working hard for too little."],
        ["Owner, tax and loans", 25, 45, "A steady owner's pay, plus loan repayments. Pay yourself a fixed amount, not whatever is left."],
        ["Pots", 10, 25, "Shop rent, tax, equipment and an emergency buffer. Tax money set aside is never yours to spend."],
      ],
      tips: [
        ["Keep the money apart", "Use a separate account for the business. Pay yourself a fixed owner's pay into your personal account; don't dip into the till."],
        ["Take profit first", "When money comes in, put a small slice (5–10% of what's left after cost of sales) into a profit pot first, then run the business on the rest. It makes you price properly and cut waste."],
        ["Tax is not yours", "If you charge VAT (7.5%), that money belongs to the government. Move it into the tax pot the day you're paid, with a set-aside for income tax and levies. A tax adviser can confirm what applies to your business."],
        ["Know your margin", "Margin is what's left from each sale after stock or materials. If it's thin, raise prices or buy smarter before you sell more."],
        ["Three months of cover", "Aim for a buffer of 3 months of running costs, so a slow month doesn't mean borrowing."],
        ["Collect fast, borrow carefully", "Chase what customers owe you, and keep stock lean. Borrow for things that earn money, not to cover losses."],
      ],
    },
  };

  function guideBase(r, kind, cats) {
    const plan = sum(cats, (c) => r.rows[c.id].plan);
    const inc = Math.max(r.received, S.expected[S.book] || 0) || plan;
    if (kind !== "business") return { base: inc, cos: 0, inc };
    const cos = sum(cats.filter((c) => /cost of sales/i.test(c.group)), (c) => r.rows[c.id].plan);
    return { base: Math.max(0, inc - cos), cos, inc };
  }

  function viewAdvice(el) {
    const kind = book().kind === "business" ? "business" : "personal";
    const G = GUIDE[kind];
    const r = compute(month);
    const cats = bookCats();
    const B = guideBase(r, kind, cats);
    const rows = G.groups.map(([g, lo, hi, text]) => {
      const amt = sum(cats.filter((c) => c.group === g), (c) => r.rows[c.id].plan);
      const pct = B.base > 0 ? (amt / B.base) * 100 : 0;
      let state = !B.base || !amt ? "none" : pct < lo ? "low" : pct > hi ? "high" : "ok";
      // Saving more than usual, or spending less on wants or running costs, is fine.
      const fine = (state === "high" && g === "Pots") || (state === "low" && (g === "Wants" || g === "Running costs"));
      const verdict = fine ? (state === "high" ? "Above the usual range: good, if your needs are covered ✓" : "Below the usual range: fine if that's your choice ✓")
        : { none: "Nothing planned yet", low: "Below the usual range", high: "Above the usual range", ok: "In the usual range ✓" }[state];
      if (fine) state = "ok";
      return `<div class="bguide__row bguide--${state}">
        <div class="bguide__top"><b>${esc(g)}</b><span>${B.base && amt ? Math.round(pct) + "%" : "–"} <small>${money(amt)}</small></span></div>
        <div class="bguide__bar" aria-hidden="true"><i class="bguide__band" style="left:${lo}%;width:${hi - lo}%"></i>${B.base && amt ? `<i class="bguide__mark" style="left:${Math.min(100, pct)}%"></i>` : ""}</div>
        <p class="bguide__v"><span>Usual range ${lo}–${hi}%</span> · <span class="bguide__state">${verdict}</span></p>
        <p class="bmuted">${esc(text)}</p></div>`;
    }).join("");
    const margin = kind === "business" && B.inc ? Math.round((1 - B.cos / B.inc) * 100) : null;
    const idle = Math.round(100000 / (1 + INFLATION.rate / 100));
    el.innerHTML = `
      <div class="bgrid">
        <div class="bcard2">
          <h3>Allocation guide: ${kind === "business" ? "business" : "personal"} budget</h3>
          <p class="bmuted">How ${mLabel(month, true)}'s plan compares with the ranges most money guides recommend. ${esc(G.base)}: <b>${money(B.base)}</b>.${B.base ? "" : " Add your expected money in (Settings) or plan some amounts to see your split."}</p>
          ${margin !== null ? `<p class="bnote">Cost of sales is ${money(B.cos)} of ${money(B.inc)} coming in, so your margin is about <b>${margin}%</b>. ${margin < 20 ? "That's thin: check your prices and what you pay suppliers." : "Keep an eye on it as prices rise."}</p>` : ""}
          <div class="bguide">${rows}</div>
          <p class="bsmall bmuted">General guidance to help you budget, not regulated financial advice.</p>
        </div>
        <div class="bcard2">
          <h3>Good money habits</h3>
          <ol class="btips">${G.tips.map(([t, d]) => `<li><b>${esc(t)}</b><span>${esc(d)}</span></li>`).join("")}</ol>
          ${cur() === "NGN" ? `<p class="bsmall bmuted">At ${INFLATION.rate}% inflation, ₦100,000 left idle for a year buys about what ₦${idle.toLocaleString("en-US")} buys today.</p>` : ""}
        </div>
      </div>
      <div id="moneyPlan"></div>`;
    paintMoneyPlan(document.getElementById("moneyPlan"), kind, r, cats);
  }

  // ----- My money plan (Budget Plus) -----
  const GOALS = { emergency: "A full emergency fund", home: "Land or a home", business: "Starting or growing a business", education: "Education", retire: "Retirement", other: "Something else" };
  function adviceAnswers(kind) {
    S.advice = S.advice || {};
    const a = S.advice[S.book] || {};
    const inc = Math.round(avgIncome(month, 3) || S.expected[S.book] || 0);
    if (kind === "business") {
      const cats = bookCats();
      const plan = planFor(month);
      const cos = sum(cats.filter((c) => /cost of sales/i.test(c.group)), (c) => num(plan[c.id]));
      const wages = sum(cats.filter((c) => /wage|salar|staff/i.test(c.name)), (c) => num(plan[c.id]));
      return { sales: inc, margin: inc && cos ? Math.round((1 - cos / inc) * 100) : 30, wages, vat: "no", loan: 0, rent: 0, reserve: 0, owner: 0, ...a };
    }
    return { pay: inc, steady: S.regular[S.book] ? "steady" : "varies", dependants: 0, home: "rent", rent: 0, school: 0, debt: 0, debtPay: 0, saved: 0, goal: "emergency", ...a };
  }

  function paintMoneyPlan(el, kind, r, cats) {
    const locked = !hasPlus(kind);
    if (locked) {
      const want = kind === "business" ? "business-plus" : "personal-plus";
      el.innerHTML = `<div class="bcard2 bplus">
        <div class="bplus__h"><div><span class="bplus__tag">Budget Plus</span><h3>My money plan: advice built from your own figures</h3>
        <p class="bmuted">${kind === "business"
          ? "Tell us your sales, margin, staff, VAT, loans and rent. Get a split of every sale into profit, owner's pay, tax and running costs, with a monthly tax set-aside, then put it into your budget in one tap."
          : "Tell us your pay, rent, family, debts and savings. Get your own split of every naira, a step-by-step order (emergency fund, costly debt, rent, then growing your money), then put it into your budget in one tap."}</p></div></div>
        ${planOf() === "personal-plus" && kind === "business" ? `<p class="bnote">You're on Personal Plus, which covers your personal budget. Business budgets need Business Plus.</p>` : ""}
        ${plusCards(want)}
        <p class="bsmall bmuted">Already paid? It switches on as soon as the Xolve team confirms your payment. <button type="button" class="blink" data-plan-refresh>Check again</button></p>
      </div>`;
      return;
    }
    const A = adviceAnswers(kind);
    const out = kind === "business" ? businessPlan(A) : personalPlan(A);
    out.groups.forEach((g) => { g.lines.forEach((l) => { l.amt = Math.max(0, Math.round(l.amt / 100) * 100); }); if (g.lines.length) g.amt = sum(g.lines, (l) => l.amt); });
    const fld = (n, label, hint, type = "money") => `<label class="bf">${label}${hint ? ` <span class="bmuted bsmall">${hint}</span>` : ""}<input name="${n}" ${type === "money" ? 'inputmode="decimal"' : 'inputmode="numeric"'} value="${A[n] ? (type === "money" ? Math.round(A[n]).toLocaleString("en-US") : A[n]) : ""}"></label>`;
    const sel = (n, label, opts) => `<label class="bf">${label}<select name="${n}">${Object.entries(opts).map(([k, v]) => `<option value="${k}" ${A[n] === k ? "selected" : ""}>${esc(v)}</option>`).join("")}</select></label>`;
    const form = kind === "business" ? `
        ${fld("sales", "Sales in a normal month", "")}${fld("margin", "Margin %", "left from each sale after stock or materials", "pct")}
        ${fld("wages", "Staff wages a month", "")}${sel("vat", "Do you charge VAT?", { no: "No", yes: "Yes, 7.5%" })}
        ${fld("loan", "Loan repayments a month", "")}${fld("rent", "Shop rent a year", "")}
        ${fld("reserve", "Cash buffer you have now", "")}${fld("owner", "What you need to take home a month", "leave blank and we'll suggest")}`
      : `
        ${fld("pay", "Take-home pay a month", "after tax and pension")}${sel("steady", "Is it the same every month?", { steady: "Yes, steady", varies: "No, it goes up and down" })}
        ${fld("dependants", "People who depend on you", "", "n")}${sel("home", "Where you live", { rent: "I pay rent", own: "I own it", family: "With family, no rent" })}
        ${fld("rent", "Rent a year", "")}${fld("school", "School fees a term", "all children")}
        ${fld("debt", "Costly debt you owe", "loan apps, overdrafts, cards")}${fld("debtPay", "Paying back a month now", "")}
        ${fld("saved", "Emergency savings now", "")}${sel("goal", "Your main goal", GOALS)}`;
    el.innerHTML = `<div class="bcard2 bplus">
      <div class="bplus__h"><div><span class="bplus__tag">${esc(PLAN_NAMES[planOf()])}</span><h3>My money plan</h3>
        <p class="bmuted">Built from your answers. Saved on this device only. Change anything and the plan updates.</p></div></div>
      <form class="bform bform--2" id="adviceForm">${form}</form>
      ${out.warn.map((w) => `<p class="bnote bnote--warn">${w}</p>`).join("")}
      <div class="bgrid bplus__out">
        <div><h4>Your order of priorities</h4><ol class="bladder">${out.steps.map((s) => `<li class="${s.done ? "is-done" : s.now ? "is-now" : ""}"><b>${esc(s.t)}</b><span>${s.d}</span></li>`).join("")}</ol></div>
        <div><h4>Suggested monthly split of ${money(out.base)}</h4>
          <table class="bsplit"><thead><tr><th>Category</th><th class="brow__num">Suggested</th><th class="brow__num">Your plan</th></tr></thead><tbody>
          ${out.groups.map((g) => `<tr class="bsplit__g"><td>${esc(g.name)}</td><td class="brow__num">${money(g.amt)}</td><td class="brow__num">${money(sum(g.lines, (l) => l.cat ? num(planFor(month)[l.cat.id]) : 0))}</td></tr>
            ${g.lines.map((l) => `<tr><td>${esc(l.name)}${l.cat ? "" : ' <span class="bsmall bmuted">(new)</span>'}</td><td class="brow__num">${money(l.amt)}</td><td class="brow__num">${l.cat ? money(num(planFor(month)[l.cat.id])) : "–"}</td></tr>`).join("")}`).join("")}
          </tbody></table>
          <div class="bbtns"><button class="bbtn bbtn--neon" type="button" id="applyAdvice">Put this into ${mLabel(month, true)}'s plan</button></div>
        </div>
      </div>
      <p class="bsmall bmuted">General guidance from your own figures, not regulated financial advice. For investment, tax or legal decisions, speak to a licensed professional. Questions? Your plan includes help from the Xolve team: <a href="mailto:get.xolutions@gmail.com?subject=Budget%20Plus">get.xolutions@gmail.com</a>.</p>
    </div>`;
    const f = document.getElementById("adviceForm");
    f.addEventListener("change", () => {
      const v = Object.fromEntries(new FormData(f).entries());
      Object.keys(v).forEach((k) => { if (!["steady", "home", "goal", "vat"].includes(k)) v[k] = num(v[k]); });
      S.advice[S.book] = v; save();
      const y = window.scrollY; render(); window.scrollTo({ top: y });
    });
    document.getElementById("applyAdvice").addEventListener("click", () => {
      if (!confirm(`Replace ${mLabel(month, true)}'s planned amounts with this money plan? Categories not in the plan keep their amounts.`)) return;
      const p = planFor(month, true);
      out.groups.forEach((g) => g.lines.forEach((l) => {
        let c = l.cat;
        if (!c) { c = { id: uid(), book: S.book, group: g.name, name: l.name, type: l.type || "pot" }; S.cats.push(c); }
        if (l.amt > 0) p[c.id] = Math.round(l.amt / 100) * 100; else delete p[c.id];
      }));
      save(); view = "plan"; render(); window.scrollTo({ top: app.offsetTop - 80 }); toast("Your money plan is in. Adjust any amount you like.");
    });
  }

  // Split `total` across a group's categories, in proportion to what you spend or planned (else evenly).
  function spread(group, total, skip = []) {
    const cats = bookCats().filter((c) => c.group === group && !skip.includes(c));
    if (!cats.length || total <= 0) return cats.map((c) => ({ name: c.name, cat: c, amt: 0 }));
    const avg = Object.fromEntries(avgSpend(month, 3).map((x) => [x.cat, x.avg]));
    const plan = planFor(month);
    let w = cats.map((c) => avg[c.id] || num(plan[c.id]) || 0);
    if (!sum(w)) w = cats.map(() => 1);
    const tw = sum(w);
    return cats.map((c, i) => ({ name: c.name, cat: c, amt: (total * w[i]) / tw }));
  }
  const findCat = (re, group) => bookCats().find((c) => re.test(c.name) && (!group || c.group === group));
  const line = (re, name, amt, group, type) => { const c = findCat(re, group); return { name: c ? c.name : name, cat: c || null, amt, type }; };

  function personalPlan(A) {
    const P = num(A.pay), warn = [];
    const dep = Math.max(0, Math.round(num(A.dependants)));
    const avg = Object.fromEntries(avgSpend(month, 3).map((x) => [x.cat, x.avg]));
    const needsNow = sum(bookCats().filter((c) => c.group === "Needs"), (c) => avg[c.id] || num(planFor(month)[c.id]));
    let needs = Math.min(P * 0.55, Math.max(P * 0.35, needsNow || P * 0.42));
    const family = P * (dep ? Math.min(0.15, 0.05 + 0.025 * dep) : 0.05);
    const rentPot = A.home === "rent" ? num(A.rent) / 12 : 0;
    const schoolPot = num(A.school) / 4;            // three terms a year, saved over twelve months
    const essentials = needs + family + (A.home === "rent" ? rentPot : 0) + schoolPot;
    const efMonths = A.steady === "steady" && !dep ? 3 : 6;
    const efTarget = essentials * efMonths;
    const saved = num(A.saved), debt = num(A.debt);
    let debtPay = debt > 0 ? Math.max(num(A.debtPay), Math.min(debt / 6, P * 0.15)) : 0;
    const efFull = saved >= efTarget;
    let emergency = efFull ? 0 : P * (A.steady === "steady" ? 0.12 : 0.18);
    if (debt > 0 && saved >= essentials) emergency = Math.min(emergency, P * 0.05);   // starter cushion done: attack the debt
    let grow = efFull && !debt ? P * 0.12 : 0;
    const festive = P * 0.03;
    let wants = P - needs - family - rentPot - schoolPot - debtPay - emergency - grow - festive;
    if (wants < P * 0.05) {
      let short = P * 0.05 - wants;
      for (const cut of ["grow", "emergency", "festive"]) {
        if (short <= 0) break;
        if (cut === "grow") { const t = Math.min(grow, short); grow -= t; short -= t; }
        if (cut === "emergency") { const t = Math.min(Math.max(0, emergency - P * 0.05), short); emergency -= t; short -= t; }
      }
      wants = Math.max(0, P - needs - family - rentPot - schoolPot - debtPay - emergency - grow - festive);
      if (wants <= P * 0.02) warn.push("Your fixed costs (needs, rent, school fees and debt) take almost all your pay. The fastest fixes: a cheaper place when the lease ends, cutting transport or power costs, or extra income. Your plan keeps the essentials and a small emergency saving.");
    } else if (wants > P * 0.2) { const extra = wants - P * 0.2; wants = P * 0.2; if (efFull && !debt) grow += extra; else if (debt) debtPay += extra; else emergency += extra; }
    if (!P) warn.push("Add your take-home pay to see your plan.");
    if (needsNow > P * 0.55 && P) warn.push(`You've been spending about ${money(needsNow)} a month on needs, more than half your pay. The plan caps needs at ${money(needs)}: look at food, transport and power first.`);

    const starter = saved >= essentials;
    const steps = [
      { t: "Cover needs and bills", d: `About ${money(needs + family)} a month for food, transport, power, data and family.`, done: P > 0 },
      { t: "Starter cushion: one month of essentials", d: `${money(essentials)}. You have ${money(saved)}.`, done: starter },
      { t: "Clear costly debt", d: debt ? `${money(debt)} at ${money(debtPay)} a month: about ${Math.ceil(debt / Math.max(1, debtPay))} months. Pay the most expensive first, and take no new loan-app debt.` : "No costly debt. Keep it that way.", done: !debt },
      { t: `Full emergency fund: ${efMonths} months`, d: `${money(efTarget)}${efMonths === 6 ? " (6 months, because your income varies or people depend on you)" : ""}. Keep it where you can get it within a day.`, done: efFull },
      { t: "Rent and school fees in pots", d: rentPot || schoolPot ? `${money(rentPot + schoolPot)} a month, so the deadline is never a crisis.` : "Nothing to save for here right now.", done: !rentPot && !schoolPot },
      { t: `Grow your money: ${GOALS[A.goal] || GOALS.other}`, d: efFull && !debt ? `${money(grow)} a month. For money you won't need for years: your pension (RSA) and voluntary contributions, money market funds or treasury bills from licensed providers. Spread it out.` : "Comes next, once your emergency fund is full and costly debt is gone.", done: false },
    ];
    const now = steps.findIndex((s) => !s.done); if (now >= 0) steps[now].now = true;

    const potsLines = [];
    if (rentPot) potsLines.push(line(/rent/i, "Rent", rentPot, "Pots", "pot"));
    if (schoolPot) potsLines.push(line(/school fee/i, "School fees", schoolPot, "Pots", "pot"));
    potsLines.push(line(/emergency/i, "Emergency fund", emergency, "Pots", "pot"));
    if (debtPay) potsLines.push(line(/loan|debt/i, "Debt repayment", debtPay, null, "bill"));
    potsLines.push(line(/december|festiv/i, "December and festivals", festive, "Pots", "pot"));
    if (grow) potsLines.push(line(/^goal|invest|pension/i, "Goal: " + (GOALS[A.goal] || GOALS.other), grow, "Pots", "pot"));
    const used = potsLines.map((l) => l.cat).filter(Boolean);
    const groups = [
      { name: "Needs", amt: needs, lines: spread("Needs", needs) },
      { name: "Home and family", amt: family, lines: spread("Home and family", family) },
      { name: "Pots", amt: sum(potsLines, (l) => l.amt), lines: potsLines.concat(spread("Pots", 0, used).filter((l) => !/ajo|esusu/i.test(l.name))) },
      { name: "Wants", amt: wants, lines: spread("Wants", wants) },
    ].filter((g) => bookCats().some((c) => c.group === g.name) || g.lines.length);
    return { base: P, steps, groups, warn };
  }

  function businessPlan(A) {
    const sales = num(A.sales), m = Math.min(95, Math.max(1, num(A.margin) || 30)) / 100, warn = [];
    const vat = A.vat === "yes" ? (sales * 7.5) / 107.5 : 0;
    const net = sales - vat;
    const cos = net * (1 - m), gross = net * m;
    const wages = num(A.wages), loan = num(A.loan), rentPot = num(A.rent) / 12;
    let profit = gross * 0.05, incomeTax = gross * 0.05, owner = num(A.owner) || gross * 0.3, equipment = gross * 0.02;
    const runningNow = wages + gross * 0.12;                  // staff plus a lean allowance for power, transport, data, marketing
    const reserveTarget = 3 * Math.max(runningNow, wages);
    let reserve = num(A.reserve) >= reserveTarget ? 0 : gross * 0.05;
    let running = gross - profit - incomeTax - owner - loan - reserve - rentPot - equipment;
    if (running < runningNow) {
      let short = runningNow - running;
      const trims = [["equipment", 0], ["reserve", gross * 0.02], ["owner", gross * 0.15], ["profit", gross * 0.01]];
      for (const [k, floor] of trims) {
        if (short <= 0) break;
        const val = { equipment, reserve, owner, profit }[k];
        const t = Math.min(Math.max(0, val - floor), short);
        if (k === "equipment") equipment -= t; if (k === "reserve") reserve -= t; if (k === "owner") owner -= t; if (k === "profit") profit -= t;
        short -= t;
      }
      running = gross - profit - incomeTax - owner - loan - reserve - rentPot - equipment;
      if (running < wages) warn.push(`After cost of sales, your margin leaves ${money(gross)} a month, which doesn't cover staff, rent, loans and a basic owner's pay. Before anything else: raise prices, buy stock cheaper, or cut a cost. Even 5% on prices changes this a lot.`);
    }
    if (num(A.owner) && owner < num(A.owner)) warn.push(`The business can't yet pay you ${money(num(A.owner))} a month safely; the plan suggests ${money(owner)} until margin or sales grow.`);
    if (!sales) warn.push("Add your sales in a normal month to see your plan.");
    const steps = [
      { t: "Separate business and personal money", d: "One account for the business. Your owner's pay moves to your personal account on a set day.", done: false },
      { t: "Put tax away as you go", d: `${money(vat + incomeTax)} a month into the tax pot${vat ? ` (VAT ${money(vat)} you collect, plus income tax and levies)` : " for income tax and levies"}. A tax adviser can confirm exactly what applies to you.`, done: false },
      { t: "Buffer of 3 months' running costs", d: `${money(reserveTarget)}. You have ${money(num(A.reserve))}.`, done: num(A.reserve) >= reserveTarget },
      { t: "Pay down costly loans", d: loan ? `${money(loan)} a month. Don't take new loans to cover losses.` : "No loan repayments. Borrow only for things that earn money.", done: !loan },
      { t: "Take profit first", d: `${money(profit)} a month (${Math.round((profit / Math.max(1, gross)) * 100)}% of what's left after cost of sales) into a profit pot: for growth, and a reward every quarter.`, done: false },
    ];
    steps.find((s) => !s.done).now = true;
    const pots = [
      line(/tax/i, "Tax and levies", vat + incomeTax, "Pots", "pot"),
      line(/profit/i, "Profit", profit, "Pots", "pot"),
      line(/emergency|buffer|reserve/i, "Emergency buffer", reserve, "Pots", "pot"),
      line(/equipment/i, "Equipment fund", equipment, "Pots", "pot"),
    ];
    if (rentPot) pots.unshift(line(/rent/i, "Shop rent", rentPot, "Pots", "pot"));
    const staffCat = findCat(/wage|salar|staff/i, "Running costs");
    const ownerLines = [line(/owner/i, "Owner's pay", owner, "Owner, tax and loans", "bill")];
    if (loan) ownerLines.push(line(/loan/i, "Loan repayment", loan, "Owner, tax and loans", "bill"));
    const runLines = (staffCat ? [{ name: staffCat.name, cat: staffCat, amt: wages }] : []).concat(spread("Running costs", Math.max(0, running - (staffCat ? wages : 0)), staffCat ? [staffCat] : []));
    const groups = [
      { name: "Cost of sales", amt: cos, lines: spread("Cost of sales", cos) },
      { name: "Running costs", amt: Math.max(0, running), lines: runLines },
      { name: "Owner, tax and loans", amt: owner + loan, lines: ownerLines },
      { name: "Pots", amt: sum(pots, (l) => l.amt), lines: pots },
    ];
    return { base: sales, steps, groups, warn };
  }

  function plusCards(highlight) {
    const P = window.XolvePricing;
    const c = S.currency;
    const price = (key, y) => (P && P.amount ? P.amount(key, c, y) : 0);
    const cards = [
      ["personal-plus", "Personal Plus", "budgetPersonal", "Your own money plan, a step-by-step order, a monthly check-in from a Xolve person, help within a working day."],
      ["business-plus", "Business Plus", "budgetBusiness", "Business money plan, monthly tax set-aside, a monthly one-page report for your bank, 20% off a financial model. Includes Personal Plus."],
      ["business-pro", "Business Pro", "budgetPro", "Everything in Business Plus, with a Xolve financial model built from your budget and kept up to date. Three levels, from a yearly forecast to a 3-year investor model."],
    ];
    return `<div class="bplus__cards">${cards.map(([k, name, key, text]) => `<div class="bplus__card ${k === highlight ? "is-star" : ""}">
      <b>${name}</b><span class="bplus__price">${price(key) ? (k === "business-pro" ? "<small>from </small>" : "") + money(price(key), c) + "<small>/month</small>" : ""}</span>
      ${price(key, true) ? `<span class="bsmall bmuted">or ${k === "business-pro" ? "from " : ""}${money(price(key, true), c)} a year</span>` : ""}<p class="bmuted">${text}</p>
      <button class="bbtn ${k === highlight ? "bbtn--neon" : ""} bbtn--sm" type="button" data-upgrade="${k === "business-pro" ? "" : k}">${k === "business-pro" ? "See the Pro plans" : "Choose " + name}</button></div>`).join("")}</div>
      <p class="bsmall bmuted">Paying yearly costs less. <button type="button" class="blink" data-upgrade="">Compare plans</button></p>`;
  }

  function upgrade(plan) {
    hello("upsell", { where: "plus-" + (plan || "compare") });
    let path = "/start/budget/" + (plan ? "?plan=" + plan + "#order" : "");
    // The Windows / Mac apps can't share the browser's storage: pass who is upgrading after "#" (never sent to a server).
    if (IS_DESKTOP && ACCOUNT && plan) path = "/start/budget/?plan=" + plan + "#acct=" + b64url(JSON.stringify({ username: ACCOUNT.username, name: ACCOUNT.name }));
    openSite(path);
  }

  // Ask the server which plan this account is on (set by the Xolve team after payment).
  let planChecked = 0;
  function refreshPlan(force) {
    if (!ACCOUNT || (!force && Date.now() - planChecked < 10 * 60000)) return Promise.resolve();
    planChecked = Date.now();
    return fetch(API_BASE + "me?id=" + installId(), { cache: "no-store" }).then((r) => r.json()).then((d) => {
      if (!d || !d.signedUp || !d.account || !ACCOUNT) return;
      const was = planOf();
      ACCOUNT.plan = d.account.plan || "free"; ACCOUNT.planUntil = d.account.planUntil || "";
      try { localStorage.setItem(ACCOUNT_KEY, JSON.stringify(ACCOUNT)); } catch (e) { /* storage blocked */ }
      if (planOf() !== was) { render(); if (planOf() !== "free") toast(`${PLAN_NAMES[planOf()]} is on. Thank you!`); }
      else if (force) toast(planOf() === "free" ? "Not switched on yet. It will be as soon as your payment is confirmed." : `You're on ${PLAN_NAMES[planOf()]}.`);
    }).catch(() => { if (force) toast("Can't reach Xolve right now. Try again when you're online."); });
  }

  // ---------- events ----------
  app.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.model) { goModel(b.dataset.model); return; }
    if (b.dataset.acct) { openAccount(b.dataset.acct); return; }
    if (b.hasAttribute("data-demo-end")) {
      if (!confirm("Clear the example figures and set up your own budget?")) return;
      try { localStorage.removeItem(KEY); } catch (e2) { /* blocked */ }
      S = null; render(); window.scrollTo({ top: app.offsetTop - 80 }); return;
    }
    if (b.hasAttribute("data-signout")) {
      if (!confirm("Sign out on this device? Your budget stays here, and you can sign in again any time.")) return;
      try { localStorage.removeItem(ACCOUNT_KEY); } catch (e2) { /* blocked */ }
      ACCOUNT = null; render(); window.scrollTo({ top: 0 }); return;
    }
    if (b.dataset.site) { openSite(b.dataset.site); return; }
    if (b.hasAttribute("data-upgrade")) { upgrade(b.dataset.upgrade); return; }
    if (b.hasAttribute("data-plan-refresh")) { refreshPlan(true); return; }
    if (b.dataset.go) { view = b.dataset.go; render(); window.scrollTo({ top: app.offsetTop - 80 }); return; }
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

  // The "Need a full financial model?" band under the planner.
  const band = document.getElementById("modelBand");
  function paintModelBand() {
    if (!band) return;
    const P = window.XolvePricing;
    let price = modelPrice();
    if (!price && P) { const amt = P.label("finance", { plain: true }); price = amt ? "From " + amt + (P.currency === "NGN" ? " (launch offer)" : "") : ""; }
    document.getElementById("modelBandPrice").textContent = price;
  }
  if (band) document.getElementById("modelBandBtn").addEventListener("click", () => {
    if (S && !S.demo) goModel("band");
    else { hello("upsell", { where: "band" }); openSite("/start/finance/?from=budget#order"); }
  });

  S = load();
  const ready = window.XolvePricing ? window.XolvePricing.ready.catch(() => null) : Promise.resolve();
  if (ACCOUNT) refreshPlan();
  window.addEventListener("focus", () => refreshPlan());
  if (S && ACCOUNT) { render(); ready.then(() => { helloDaily(); if (view === "settings" || view === "forecast") render(); else paintModelBand(); }); }
  else ready.then(render);
  // Finished signing in while this page was closed or reloaded (popup blocked, or the same tab)?
  ready.then(() => setTimeout(takeSigninResult, 0));
  // Desktop app: signed up in the browser while the app was closed? Pick it up.
  if (IS_DESKTOP && !ACCOUNT) watchDesktopSignin();
})();
