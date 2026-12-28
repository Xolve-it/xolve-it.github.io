/* =====================================================================
   XOLVE BUDGET PLANNER  (/budget/)

   A zero-based ("give every ₦aira a job") budget with envelope
   roll-over, savings pots for lump sums (rent, school fees, ajo),
   two-tap spending entry, and a 12-month cash forecast that works
   like a small Financial Model. It can hand its figures to the
   Financial Model order page, and take a monthly plan back from a
   Xolve Financial Model (Settings → Import a plan).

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
  const VERSION = "1.4";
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
  // The four set-up steps, before a budget exists.
  const START_NEW = () => ({ step: 1, name: "", who: "personal", currency: "", income: "", regular: "1", start: "", about: null, goals: {}, lines: null });
  const START = START_NEW();
  let lastView = null, lastMonth = null, viewInTimer = 0; // for page-change animation
  let view = "home";       // current section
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
  // ---------- going back inside pop-ups ----------
  // Some pop-ups open others (profile → plan → pay). Each of those screens calls at(name, how to open it again) before
  // drawing and uses sheetTop() for its heading, which adds "← Back" when there is somewhere to go back to.
  let trail = [], here = null;
  function at(name, again) {
    const shown = sheet.open && sheet.querySelector(".sheet__top[data-at]");
    if (!shown) { trail = []; here = null; }                     // opened from the page, or from a pop-up with no way back
    const i = trail.findIndex((x) => x.name === name);
    if (i >= 0) trail.length = i;
    else if (here && here.name !== name) trail.push(here);
    here = { name, again };
  }
  // always: show Back even when it only closes the pop-up (the payment screen, opened straight from a page).
  const sheetTop = (title, always) => {
    const back = trail.length || always;
    return `<div class="sheet__top ${back ? "has-back" : ""}" data-at="${here.name}">${back ? '<button class="sheet__back" type="button" data-sheet-back><span aria-hidden="true">←</span> Back</button>' : ""}<h2 id="sheetTitle">${title}</h2><button class="sheet__x" type="button" data-close aria-label="Close">×</button></div>`;
  };
  function showSheet() { if (!sheet.open) sheet.showModal(); sheet.scrollTop = 0; }
  function sheetBack() {
    const p = trail.pop();
    if (!p) return sheet.close();
    here = null;
    p.again();
    if (sheet.firstElementChild) sheet.firstElementChild.classList.add("bgo-prev");
  }
  function save(fromSync) {
    try { localStorage.setItem(KEY, JSON.stringify(S)); }
    catch (e) { toast("Couldn't save. Your browser storage may be full or switched off."); }
    if (!fromSync) markDirty();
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
      kind: S ? (new Set(S.books.map((b) => b.kind)).size > 1 ? "both" : S.books[0].kind) : undefined,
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

  // ---------- pick up where you left off ----------
  // Everything here stays on this device. The budget on screen lives under KEY; OWNER_KEY says whose it is.
  // If someone else signs in, the first person's budget is put aside under their name and comes back with them.
  const OWNER_KEY = "xolve-budget-owner", SETUP_KEY = "xolve-budget-setup", PLACE_KEY = "xolve-budget-place", NEWBOOK_KEY = "xolve-budget-newbook";
  // Setting up another budget: the same steps as the first one, with the budgets they have left alone until the end.
  let NB = null;   // { book } while those steps are on screen
  const readKey = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const asideKey = (who, k = KEY) => k + ":" + who;
  function claimBudget() {
    if (!ACCOUNT) return;
    const me = ACCOUNT.username, was = readKey(OWNER_KEY);
    try {
      if (was && was !== me) {
        [KEY, SETUP_KEY].forEach((k) => {
          const theirs = localStorage.getItem(k), mine = localStorage.getItem(asideKey(me, k));
          if (theirs) localStorage.setItem(asideKey(was, k), theirs); else localStorage.removeItem(asideKey(was, k));
          if (mine) localStorage.setItem(k, mine); else localStorage.removeItem(k);
          localStorage.removeItem(asideKey(me, k));
        });
        S = load(); month = thisMonth(); view = "home"; lastView = null;
      }
      localStorage.setItem(OWNER_KEY, me);
    } catch (e) { toast("Couldn't open your saved budget. Your browser storage may be full or switched off."); }
    loadSetup();
  }
  // Set-up answers, kept as they're typed so nobody has to start the four steps again.
  function saveSetup() {
    if (!ACCOUNT || (S && !NB)) return;
    const d = { ...START, tight: START.lines ? START.lines.tight : undefined };
    try { if (NB) localStorage.setItem(NEWBOOK_KEY, JSON.stringify({ u: ACCOUNT.username, ...d })); else localStorage.setItem(SETUP_KEY, JSON.stringify(d)); } catch (e) { /* storage blocked */ }
  }
  function loadSetup() {
    Object.assign(START, START_NEW());
    if (S && !NB) return;
    try {
      const d = JSON.parse(readKey(NB ? NEWBOOK_KEY : SETUP_KEY) || "null"); if (!d || (NB && d.u !== ACCOUNT.username)) return;
      Object.keys(START_NEW()).forEach((k) => { if (d[k] !== undefined) START[k] = d[k]; });
      if (START.lines && d.tight) START.lines.tight = d.tight;
      if (!(START.step >= 1 && START.step <= 4) || (START.step === 4 && !Array.isArray(START.lines))) START.step = 1;
    } catch (e) { Object.assign(START, START_NEW()); }
  }
  function clearSetup() { try { localStorage.removeItem(SETUP_KEY); } catch (e) { /* storage blocked */ } }
  const setupBegun = () => { try { const d = JSON.parse(readKey(SETUP_KEY) || "null"); return !!(d && (d.step > 1 || d.income)); } catch (e) { return false; } };
  // The page they were on, so signing back in returns them to it.
  function savePlace() { if (ACCOUNT && S) try { localStorage.setItem(PLACE_KEY, JSON.stringify({ u: ACCOUNT.username, view })); } catch (e) { /* storage blocked */ } }
  function goBackToPlace() {
    try { const d = JSON.parse(readKey(PLACE_KEY) || "null"); if (!d || !S || !ACCOUNT || d.u !== ACCOUNT.username) return; if (PAGES.some((x) => x[0] === d.view)) view = d.view; else if (d.view === "newbudget" && !S.demo && canAddBook()) beginNewBudget(); } catch (e) { /* storage blocked */ }
  }
  let SY = null;   // Backup and sync settings for this account on this device (see loadSync)
  const firstName = () => esc(String((ACCOUNT && (ACCOUNT.name || ACCOUNT.username)) || "").split(" ")[0]);
  // Profile picture: shrunk to a small square and kept on this device, per account.
  const PHOTO_KEY = "xolve-budget-photo";
  function photo() {
    try { const p = JSON.parse(localStorage.getItem(PHOTO_KEY) || "null"); return p && ACCOUNT && p.u === ACCOUNT.username ? p.d : ""; } catch (e) { return ""; }
  }
  function initials() {
    const n = String((ACCOUNT && (ACCOUNT.name || ACCOUNT.username)) || "?").trim().split(/\s+/);
    return esc(((n[0] || "?")[0] + (n.length > 1 ? n[n.length - 1][0] : "")).toUpperCase());
  }
  const avatar = (size = 36, cls = "") => {
    const ph = photo();
    return `<span class="bav ${cls}" style="--av:${size}px" aria-hidden="true">${ph ? `<img src="${ph}" alt="">` : `<span>${initials()}</span>`}</span>`;
  };
  async function setPhoto(file) {
    if (!file) return;
    if (!/^image\//.test(file.type)) return toast("Choose a photo: a JPG, PNG or WebP picture.");
    try {
      const img = await new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => fail(new Error("bad")); i.src = URL.createObjectURL(file); });
      const side = Math.min(img.naturalWidth, img.naturalHeight), out = 256;
      const c = document.createElement("canvas"); c.width = c.height = out;
      const g = c.getContext("2d");
      g.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, out, out);
      URL.revokeObjectURL(img.src);
      localStorage.setItem(PHOTO_KEY, JSON.stringify({ u: ACCOUNT.username, d: c.toDataURL("image/jpeg", 0.86) }));
      toast("✓ Looking good! Your new photo is in.");
    } catch (e) { toast("That picture couldn't be opened. Try a JPG or PNG photo."); }
  }
  function removePhoto() { try { localStorage.removeItem(PHOTO_KEY); } catch (e) { /* blocked */ } toast("Photo removed."); }
  function setAccount(a, isNew) {
    if (!a || !a.username) return;
    const had = !!ACCOUNT;
    ACCOUNT = {
      username: a.username, name: a.name || "", email: a.email || "", emailVerified: !!a.emailVerified, phone: a.phone || "",
      country: a.country || "", role: a.role || "", tips: !!a.tips, provider: a.provider || "", at: todayStr(),
      plan: a.plan || "free", planUntil: a.planUntil || "", planCancelled: !!a.planCancelled,
    };
    try { localStorage.setItem(ACCOUNT_KEY, JSON.stringify(ACCOUNT)); } catch (e) { /* storage blocked */ }
    claimBudget();
    SY = loadSync();
    if (S && S.profile) { delete S.profile; save(); }   // the old sign-up form's details, replaced by the account
    clearInterval(desktopWatch);
    if (!had) goBackToPlace();
    render();
    if (!had) toast(isNew === false || S || setupBegun() ? `Welcome back, ${firstName()}.${S ? " Everything is just as you left it." : setupBegun() ? " Carry on where you stopped." : ""}` : `Welcome to Xolve, ${firstName()}.`);
    if (syncOn()) pullSync(true); else findBackup();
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
  // ----- E-invoicing and tax: when it reaches this business, from its own sales -----
  // Nigeria only, so only for naira business budgets. The same dates are in js/tax.js and /start/tax/: change all three together.
  const TAX_DATES = {
    large: ["2025-11-01", "November 2025", "January to March 2027"], medium: ["2027-04-01", "April to June 2027", "October to December 2027"], small: ["2027-04-01", "April to June 2027", "October to December 2027"],
  };
  const taxWhen = (d) => (d.includes(" to ") ? "between " + d.replace(" to ", " and ") : "in " + d);
  const isTaxPot = (c) => c.type === "pot" && /\btax|\bvat\b|lev(y|ies)/i.test(c.name);
  function taxInfo() {
    if (!S || book().kind !== "business" || cur() !== "NGN") return null;
    const month1 = Math.round(avgIncome(thisMonth(), 3) || num(S.expected[S.book]));
    if (!month1) return null;
    const year = month1 * 12, [iso, start, enforced] = TAX_DATES[year > 5e9 ? "large" : year >= 1e9 ? "medium" : "small"];
    const pot = bookCats().find(isTaxPot), row = pot && compute(thisMonth()).rows[pot.id];
    return { sales: month1, year, start, enforced, final: year > 5e9, live: todayStr() >= iso, small: year <= 1e8, pot, saved: row ? Math.max(0, row.avail) : 0, plan: row ? num(row.plan) : 0 };
  }
  function taxCard(where) {
    const t = taxInfo(); if (!t) return "";
    return `<div class="bcard2 btaxcard"><h3>🧾 E-invoicing ${t.live ? "is already your turn" : `reaches you ${taxWhen(t.start)}`}</h3>
      <p class="bmuted">Your sales come to about <b>${money(t.year)}</b> a year. ${t.live ? `Businesses your size started ${taxWhen(t.start)}` : "That's when businesses your size start"}, and checks are due ${taxWhen(t.enforced)}. ${t.final ? "" : "The final timetable is still to come. "}${t.pot ? (t.saved > 0 ? `You have <b>${money(t.saved)}</b> put aside for tax.` : "Your tax pot is empty so far.") : "You don't have a tax pot yet."}</p>
      <div class="bbtns"><button class="bbtn bbtn--ink" type="button" data-tax="${where}">Get tax-ready with Xolve →</button><button class="bbtn" type="button" data-do="taxpot">${t.pot ? "Open my tax pot" : "Start a tax pot"}</button></div></div>`;
  }
  // Take the sales figures to the E-Invoicing and Tax page. Sent only if they order and leave the box ticked.
  function goTax(where) {
    const t = S && !S.demo ? taxInfo() : null;
    hello("upsell", { where: "tax-" + where });
    if (!t) return openSite("/start/tax/");
    const brief = { made: new Date().toISOString(), revenue: t.sales, text: [
      `XOLVE BUDGET FIGURES FOR TAX SET-UP (${book().name.toUpperCase()}, NGN)`,
      `Sales per month: ${money(t.sales)}`, `About ${money(t.year)} a year`, `E-invoicing starts: ${t.start}${t.final ? "" : " (final timetable still to come)"}`,
      `Put aside for tax: ${money(t.saved)}${t.plan ? ` (planning ${money(t.plan)} this month)` : ""}`, `Months recorded: ${monthsTracked()}`].join("\n") };
    if (IS_DESKTOP) return openSite("/start/tax/?from=budget#tax=" + b64url(JSON.stringify(brief)));
    try { localStorage.setItem("xolve-tax-brief", JSON.stringify(brief)); } catch (e) { /* storage blocked */ }
    openSite("/start/tax/?from=budget");
  }
  // ---------- Invoice Maker (/invoices/): same device, same storage ----------
  const goInvoices = (fresh) => { location.href = (IS_DESKTOP ? "../invoices/index.html" : "/invoices/") + (fresh ? "?new=1" : ""); };
  function invoicesOwed() {
    let d = null; try { d = JSON.parse(localStorage.getItem("xolve-invoices-v1") || "null"); } catch (e) { /* storage blocked */ }
    if (!d || !Array.isArray(d.invoices) || !d.invoices.length) return null;
    const left = (v) => Math.max(0, sum(v.items || [], (i) => num(i.qty) * num(i.price)) - num(v.discount) + num(v.extra) - sum(v.paid || [], (p) => num(p.amt)));
    const open = d.invoices.filter((v) => v.cur === cur() && left(v) > 0.004);
    const late = open.filter((v) => v.due && v.due < todayStr());
    return { n: open.length, owed: sum(open, left), late: late.length, lateAmt: sum(late, left) };
  }
  function invoiceCard() {
    if (book().kind !== "business" || S.demo) return "";
    const v = invoicesOwed();
    return `<div class="bcard2 btaxcard"><h3>📄 ${!v ? "Send a proper invoice in a minute" : v.n ? `Customers owe you ${money(v.owed)}` : "Every invoice is paid ✓"}</h3>
      <p class="bmuted">${!v ? "Type what you sold and send it on WhatsApp. When they pay, one tick adds the money here." : v.n ? `${v.n} invoice${v.n === 1 ? "" : "s"} not fully paid${v.late ? `, and <b>${v.late} ${v.late === 1 ? "is" : "are"} late (${money(v.lateAmt)})</b>` : ""}. Payments you tick off there are added here as money in.` : "Payments you tick off in the Invoice Maker are added here as money in."}</p>
      <div class="bbtns"><button class="bbtn bbtn--ink" type="button" data-do="invoice-new">+ New invoice</button>${v ? `<button class="bbtn" type="button" data-do="invoices">${v.late ? "Remind them" : "See my invoices"}</button>` : ""}</div></div>`;
  }

  // ---------- AI help (js/xai.js): hidden until Xolve switches it on. Nothing is sent unless they press the button. ----------
  const aiBox = (el, o) => { if (el && window.XolveAI && !(S && S.demo)) XolveAI.box(el, { account: true, ...o }); };
  // Long numbers (account, card and phone numbers) are taken out before a bank line is sent.
  const aiClean = (t) => String(t || "").replace(/\d[\d\s*-]{4,}\d/g, " ").replace(/\s+/g, " ").trim().slice(0, 150) || "-";
  async function aiSort(lines, task) {
    const cats = bookCats(), out = [];
    for (let i = 0; i < lines.length; i += 60) {
      const r = await XolveAI.ask(task, { items: lines.slice(i, i + 60).map(aiClean), cats: cats.map((c) => c.name).slice(0, 80) });
      out.push(...r.cats.map((n) => (cats.find((c) => c.name === n) || {}).id || ""));
    }
    return out;
  }
  // Entries the AI made from a sentence: checked by the person before anything is saved.
  function reviewSpend(entries, missing) {
    const cats = bookCats();
    sheet.innerHTML = `<form class="sheet__in" id="aiForm" novalidate>
      <div class="sheet__top"><h2 id="sheetTitle">Is this right?</h2><button class="sheet__x" type="button" data-close aria-label="Close">×</button></div>
      ${missing ? `<p class="bnote">${esc(missing)}</p>` : ""}
      <ul class="baiadd">${entries.map((e, i) => `<li data-i="${i}"><label class="bcheck"><input type="checkbox" name="on" checked aria-label="Include"></label>
        <label class="bf">${e.kind === "in" ? "Money in" : "Money out"}<input name="amt" inputmode="decimal" value="${e.amount}"></label>
        ${e.kind === "in" ? `<label class="bf">From<input name="note" maxlength="80" value="${esc(e.note)}"></label>` : `<label class="bf">For ${e.note ? `<small>${esc(e.note)}</small>` : ""}<select name="cat"><option value="">Pick one…</option>${cats.map((c) => `<option value="${c.id}" ${c.name === e.category ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></label>`}
        <label class="bf">Date<input name="date" type="date" value="${e.date}"></label></li>`).join("")}</ul>
      <label class="bf">Account<select name="acct">${S.accounts.map((a) => `<option ${a === (S.lastAcct || S.accounts[0]) ? "selected" : ""}>${esc(a)}</option>`).join("")}</select></label>
      <p class="oerr" id="aiErr" hidden style="color:#B42318;margin:0"></p>
      <div class="bbtns"><button class="bbtn bbtn--neon" type="submit">Yes, save</button><button class="bbtn" type="button" data-close>Cancel</button></div></form>`;
    const f = document.getElementById("aiForm");
    f.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const err = (t) => { const e = document.getElementById("aiErr"); e.textContent = t; e.hidden = false; };
      const add = [];
      for (const li of f.querySelectorAll("li")) {
        if (!li.querySelector("[name=on]").checked) continue;
        const e = entries[+li.dataset.i], amt = num(li.querySelector("[name=amt]").value), cat = li.querySelector("[name=cat]"), note = li.querySelector("[name=note]");
        if (amt <= 0) return err("One of the amounts is empty.");
        if (e.kind === "out" && !cat.value) { cat.focus(); return err("Pick what each amount was for."); }
        add.push({ id: uid(), book: S.book, kind: e.kind, amt, date: li.querySelector("[name=date]").value || todayStr(), acct: f.acct.value, cat: e.kind === "out" ? cat.value : undefined, note: e.kind === "in" ? note.value.trim() : e.note });
      }
      if (!add.length) return err("Tick at least one line.");
      S.tx.push(...add); S.lastAcct = f.acct.value; save(); sheet.close(); render();
      toast(`Saved ${add.length} ${add.length === 1 ? "entry" : "entries"}.`);
    });
  }
  // The figures sent with a question: this month's totals and categories. No names, notes or single entries.
  // A free AI (st.shared) gets shares of the month's money instead of amounts.
  // The real amounts stay here, in askShares, and are put back beside each percentage in the answer.
  const moneyText = (n) => money(n);
  let askShares = new Map();
  const withAmounts = (html) => html.replace(/(\d+(?:\.\d+)?)%(?!\s*\()/g, (all, p) => (askShares.has(p) ? `${all} (${esc(moneyText(askShares.get(p)))})` : all));
  function aiFacts(shared) {
    askShares = new Map();
    const r = compute(month);
    const base = Math.max(avgIncome(month, 3) || (S.expected || {})[S.book] || 0, r.received) || sum(bookCats(), (c) => r.rows[c.id].plan) || 1;
    const money = !shared ? moneyText : (n) => {
      const p = String(Math.round((n / base) * 1000) / 10);
      if (Number(p) > 0) askShares.set(p, askShares.has(p) && askShares.get(p) !== n ? Math.round(base * p / 100) : n);
      return p + "%";
    };
    const cats = bookCats(), pots = cats.filter((c) => c.type === "pot");
    const l = [`Budget: ${book().kind === "business" ? "business" : "personal"}, ${mLabel(month, true)}${month === thisMonth() ? `, ${daysIn(month) - Number(todayStr().slice(8))} days left in the month` : ""}`,
      `Money in: ${money(r.received)}. Usual money in a month: ${money(avgIncome(month, 3) || (S.expected || {})[S.book] || 0)}. Planned: ${money(sum(cats, (c) => r.rows[c.id].plan))}. Spent: ${money(r.spent)}. Not planned yet: ${money(r.ready)}`,
      "Category: planned, spent, left"];
    if (shared) l.unshift("Every figure below is a percentage of the person's usual monthly money, not an amount.");
    cats.filter((c) => c.type !== "pot" && (r.rows[c.id].plan || r.rows[c.id].spent)).sort((a, b) => r.rows[b.id].plan - r.rows[a.id].plan).slice(0, 35).forEach((c) => l.push(`${c.name} (${c.group}): ${money(r.rows[c.id].plan)}, ${money(r.rows[c.id].spent)}, ${money(r.rows[c.id].avail)}`));
    if (pots.length) { l.push("Savings pots: saved so far, target"); pots.slice(0, 15).forEach((c) => l.push(`${c.name}: ${money(r.rows[c.id].avail)}, ${c.target ? money(c.target) : "no target"}${c.due ? ", needed by " + c.due : ""}`)); }
    return l.join("\n").slice(0, 3900);
  }
  function paintAsk(el) {
    const biz = book().kind === "business";
    aiBox(el, {
      title: "Ask about your money", placeholder: biz ? "e.g. Can I afford to hire someone next month?" : "e.g. Where can I cut back this month?", button: "Ask", max: 500,
      examples: biz ? ["What is costing me the most?", "How much can I pay myself?", "Where should I cut first?"] : ["Where can I cut back?", "Am I saving enough?", "What should I sort out first?"],
      sends: (st) => (st.shared ? "the share of your money each category gets (no amounts)" : "this month's totals for each category (no names or single entries)"),
      go: async (text) => { const r = await XolveAI.ask("ask", { text, facts: aiFacts(XolveAI.state && XolveAI.state.shared), currency: cur() });
        return `<p>${withAmounts(esc(r.answer))}</p>${r.steps.length ? `<ul>${r.steps.map((s) => `<li>${withAmounts(esc(s))}</li>`).join("")}</ul>` : ""}<p class="bsmall bmuted">General guidance to help you budget, not regulated financial advice.</p>`; },
    });
  }
  // The tax pot, pointed at; or how to start one.
  function openTaxPot() {
    const pot = bookCats().find(isTaxPot);
    coach([pot ? { v: "pots", s: `[data-pot="${pot.id}"]`, ic: "🧾", t: "This is your tax pot", b: "Set a <b>Target</b> and a <b>Due</b> date, then press <b>Save</b>. We'll tell you how much to put in each month." }
      : { v: "pots", s: ".bcard2:has(#newPot)", ic: "🧾", t: "Start a tax pot here", b: "Type <b>Tax</b> and press <b>Add pot</b>. Then put a little in from every sale, so the bill never catches you out." }], { last: "Got it ✓" });
  }
  // Arriving from the tax page (/budget/?go=tax). Remembered in this tab while someone signs up first.
  const GO_KEY = "xolve-budget-go";
  function takeGo() {
    let go = "";
    try { const q = new URLSearchParams(location.search).get("go"); if (["tax", "plan", "budgets"].includes(q)) { sessionStorage.setItem(GO_KEY, q); history.replaceState(null, "", location.pathname + location.hash); } go = sessionStorage.getItem(GO_KEY) || ""; } catch (e) { /* storage blocked */ }
    if (!go || !ACCOUNT) return;
    try { sessionStorage.removeItem(GO_KEY); } catch (e) { /* storage blocked */ }
    if (go === "plan") return openPlan();
    if (go === "budgets") { if (S) openBudgets(); return; }
    if (go !== "tax") return;
    if (!S) { START.who = "business"; START.goals = { tax: { way: "c" } }; render(); toast("We've picked tax as a goal for you. Start with your sales."); return; }
    const biz = book().kind === "business" ? book() : S.books.find((b) => b.kind === "business");
    if (!biz) { view = "settings"; render(); toast("Tax is kept with your business money. Add a business budget here first."); return; }
    if (S.book !== biz.id) { S.book = biz.id; save(); render(); }
    openTaxPot();
  }
  const modelPrice = () => {
    const P = window.XolvePricing;
    const amt = P && S && SYM[S.currency] ? P.label("finance", { plain: true, cur: S.currency }) : "";
    return amt ? "From " + amt + (S.currency === "NGN" ? " (launch offer)" : "") : "";
  };
  function upsell(where, title, text, cta = "Get my Financial Model →") {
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

  function newState({ who, start, income, regular, currency, noStarter }) {
    const books = [];
    if (who !== "business") books.push({ id: "p", name: "Personal", kind: "personal" });
    if (who !== "personal") books.push({ id: "b", name: "Business", kind: "business" });
    const s = {
      v: 1, currency, created: todayStr(), book: books[0].id, books,
      cats: books.flatMap((b) => ((noStarter || []).includes(b.id) ? [] : makeCats(b.id, b.kind))),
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
      const received = sum(mt.filter((t) => t.kind === "in" && !t.start), (t) => t.amt);
      const opening = sum(mt.filter((t) => t.kind === "in" && t.start), (t) => t.amt);
      // Steady income (like a salary): this month's and later months' expected pay can be planned before it arrives.
      const coming = S.regular[bk] && m >= thisMonth() ? Math.max(0, num(S.expected[bk]) - received) : 0;
      cumIn += received + opening + coming;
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
      const ready = Math.round(cumIn - cumPlan - cumOver); // whole units: leftover kobo is never "money with no job"
      const spentAll = sum(mt.filter((t) => t.kind === "out"), (t) => t.amt);
      const uncategorised = sum(mt.filter((t) => t.kind === "out" && !t.cat), (t) => t.amt);
      out = { m, rows, received: received + opening, coming, ready, over, planned: sum(Object.values(rows), (r) => r.plan), spent: spentAll, uncategorised, carriedOver: cumOver };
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
    const sp = splitOf(), biz = book().kind === "business";
    const core = sp && sp.v === 2 ? new Set(sp.lines.filter((l) => (biz ? ["run"] : ["needs", "home", "debt"]).includes(secOf(l))).flatMap((l) => Object.keys(l.cats || {}))) : null;
    const cats = bookCats().filter((c) => (core ? core.has(c.id) : /need|running|cost of sales/i.test(c.group) || c.type === "bill"));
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
  // The green line under the selected tab glides from the old tab to the new one.
  function glideTabInk(from, moved) {
    const nav = app.querySelector(".btabs"), on = nav && nav.querySelector(".btab.is-on");
    if (!on || !on.offsetWidth) return;
    const ink = document.createElement("span"); ink.className = "btabs__ink"; ink.setAttribute("aria-hidden", "true");
    const at = (r) => { ink.style.transform = `translate(${r.l}px, ${r.t + r.h - 3}px)`; ink.style.width = r.w + "px"; };
    const to = { l: on.offsetLeft, t: on.offsetTop, w: on.offsetWidth, h: on.offsetHeight };
    nav.classList.add("has-ink"); nav.appendChild(ink);
    if (window.ResizeObserver) { const ro = new ResizeObserver(() => { if (!ink.isConnected) return ro.disconnect(); if (on.offsetLeft !== to.l || on.offsetTop !== to.t || on.offsetWidth !== to.w) { ink.classList.remove("is-moving"); Object.assign(to, { l: on.offsetLeft, t: on.offsetTop, w: on.offsetWidth, h: on.offsetHeight }); at(to); } }); ro.observe(nav); }
    if (moved && from && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      at(from); ink.getBoundingClientRect(); ink.classList.add("is-moving"); at(to);
    } else at(to);
  }

  // How far along someone is: signed out, setting up, in their budget. Moving between these slides the page.
  let stage = -1, lastBook = null, lastAdded = null;
  const M = () => window.XMotion;
  function stageMove() {
    const now = !ACCOUNT ? 0 : !S ? 1 : NB ? 3 : 2, was = stage; stage = now;
    if (was >= 0 && was !== now && M()) { M().even(app); M().slide(app, now > was || (was === 3 && S && lastAdded === S.book)); }
  }
  function render() {
    paintModelBand();
    app.classList.toggle("is-plus", isMember());
    app.classList.toggle("is-pro", isMember() && /^business-pro/.test(planOf()));
    const hero = document.querySelector(".bh");
    const heroCta = document.getElementById("heroCta");
    if (heroCta) heroCta.hidden = !!ACCOUNT;
    // Going anywhere else puts the new budget's steps aside; the answers are kept for next time.
    if (NB && (!S || !ACCOUNT || view !== "newbudget" || S.book !== NB.book)) { NB = null; if (S && !PAGES.some((x) => x[0] === view)) view = "home"; }
    if (hero) hero.classList.toggle("bh--slim", !!(ACCOUNT && S));
    document.documentElement.classList.toggle("has-bnav", !!(ACCOUNT && S && !NB));
    if (!ACCOUNT) { lastView = null; lastBook = null; renderGate(); return stageMove(); }
    if (!S || NB) { lastView = null; lastBook = null; renderStart(); return stageMove(); }
    if (splitOf()) { const s1 = applySplit(thisMonth()); const s2 = month > thisMonth() && applySplit(month); if (s1 || s2) save(); }
    const bk = book();
    if (!PAGES.some((x) => x[0] === view)) view = "home";
    const isNowM = month === thisMonth();
    const tab = ([k, ic, label]) => `<button class="btab ${view === k ? "is-on" : ""}" data-view="${k}" ${view === k ? 'aria-current="page"' : ""}><span class="btab__i" aria-hidden="true">${ic}</span>${esc(label)}</button>`;
    // Same page, same month, same budget: whatever stays on it glides to its new place.
    const oldBody = document.getElementById("viewBody");
    const was = M() && oldBody && lastView === view && lastMonth === month && lastBook === S.book ? M().before(oldBody) : null;
    // Where the tab underline was before this render, so it can glide to the new tab
    const oldTab = (() => { const t = app.querySelector(".btabs .btab.is-on"); return t && t.offsetWidth ? { l: t.offsetLeft, t: t.offsetTop, w: t.offsetWidth, h: t.offsetHeight } : null; })();
    const nb = (attr, ic, label, on) => `<button type="button" ${attr} class="${on ? "is-on" : ""}" ${on ? 'aria-current="page"' : ""}><span aria-hidden="true">${ic}</span>${label}</button>`;
    app.innerHTML = `
      ${S.demo ? `<div class="bdemo" role="note"><div><b>Example budget</b><p>These figures are made up, to show you how the planner works. Look around, try the tabs, then start your own.</p></div>
        <button class="bbtn bbtn--neon" type="button" data-demo-end>Start my own budget →</button></div>` : ""}
      <div class="bbar">
        <div class="bbooks ${S.books.length > 3 ? "is-many" : S.books.length > 2 ? "is-three" : ""}">${S.books.length > 1 ? `<span class="bbar__k">Budget:</span>` + S.books.map((b) => `<button class="bchip ${b.id === S.book ? "is-on" : ""}" data-book="${b.id}" ${b.id === S.book ? 'aria-pressed="true"' : 'aria-pressed="false"'}>${esc(b.name)}</button>`).join("") : `<span class="bbar__k">${esc(bk.name)}${/budget$/i.test(bk.name) ? "" : " budget"}</span>`}${S.demo ? "" : `<button type="button" class="bchip bchip--add" data-budgets aria-label="Your budgets: add, rename or delete">${S.books.length > 1 ? `<span class="bbooks__plus">＋</span><span class="bbooks__all">All ${S.books.length} budgets ▾</span>` : "＋ Add a budget"}</button>`}</div>
        <div class="bmonth"><span class="bbar__k">Month:</span><button data-month="-1" aria-label="Previous month">‹</button><span class="bmonth__m">${mLabel(month, true)}</span><button data-month="1" aria-label="Next month">›</button>${isNowM ? "" : `<button type="button" class="bmonth__now" data-month-now>Back to this month</button>`}</div>
        <div class="bwho">${isFree() ? `<button type="button" class="bupg" data-plus="header"><span aria-hidden="true">✨</span> Upgrade</button>` : isMember() ? `<button type="button" class="bmem" data-member title="Your membership"><span class="bmem__s" aria-hidden="true">✦</span><span class="bmem__l">${esc(PLAN_NAMES[planOf()])}</span><span class="bmem__m">${planShort()}</span></button>` : ""}<button type="button" class="bme" data-profile aria-label="Your profile, settings and sign out">${avatar(34)}<span class="bme__n">${firstName()}</span><span class="bme__c" aria-hidden="true">▾</span></button></div>
      </div>
      <nav class="btabs" aria-label="Sections">${PAGES.filter((x) => x[0] !== "forecast" || view === "forecast").map(tab).join("")}</nav>
      <div id="viewHead">${view === "home" ? "" : pageHead(view)}</div>
      <div id="viewBody"></div>
      <button class="bfab" id="fab" type="button"><b aria-hidden="true">+</b> Add money in or out</button>
      <button class="bcalcfab ${window.XolveCalc && XolveCalc.isOpen() ? "is-on" : ""}" id="calcFab" type="button" aria-label="Calculator"><span aria-hidden="true">🧮</span><span class="bcalcfab__tip">Calculator</span></button>
      <nav class="bnav" aria-label="Quick menu">
        ${nb('data-view="home"', "🏠", "Home", view === "home")}${nb('data-view="plan"', "📝", "Plan", view === "plan")}
        <button type="button" class="bnav__add" data-nav-add aria-label="Add money in or out"><span aria-hidden="true">+</span>Add</button>
        ${nb('data-view="track"', "🧾", "In & out", view === "track")}${nb("data-nav-more", "☰", "More", !["home", "plan", "track"].includes(view))}
      </nav>`;
    const body = document.getElementById("viewBody");
    // Entrance animation only when the page or month actually changes (never while typing).
    // It flows the way you travel: a page further along the tabs (or a later month) comes in
    // from the right, one further back comes in from the left.
    const order = (k) => PAGES.findIndex((x) => x[0] === k);
    const viewChanged = lastView !== null && lastView !== view;
    const monthChanged = !viewChanged && lastMonth !== null && lastMonth !== month;
    const bookAt = (id) => S.books.findIndex((b) => b.id === id);
    const bookChanged = lastBook !== null && lastBook !== S.book;
    const dir = viewChanged ? (order(view) >= order(lastView) ? "next" : "prev") : monthChanged ? (month > lastMonth ? "next" : "prev") : bookChanged ? (bookAt(S.book) >= bookAt(lastBook) ? "next" : "prev") : "";
    const firstPaint = lastView === null;
    if (lastView !== view) savePlace();
    lastView = view; lastMonth = month; lastBook = S.book;
    if (dir && !(document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName))) {
      const vh = document.getElementById("viewHead");
      const els = viewChanged || bookChanged ? [vh, body] : [body];
      els.forEach((el) => { if (el) el.classList.add("bview-in", "bview-" + dir); });
      clearTimeout(viewInTimer);
      viewInTimer = setTimeout(() => { [vh, body].forEach((el) => { if (el) el.classList.remove("bview-in", "bview-next", "bview-prev"); }); }, 900);
    }
    glideTabInk(oldTab, viewChanged);
    ({ home: viewHome, plan: viewPlan, track: viewTrack, pots: viewPots, insights: viewInsights, advice: viewAdvice, calc: viewCalc, cashflow: viewCashflow, forecast: viewForecast, settings: viewSettings }[view] || viewPlan)(body);
    if (M()) { if (was) M().after(was, body); else M().even(body); }
    if ((viewChanged || monthChanged || firstPaint) && window.XCards) XCards.scan(body);
    stageMove();
  }

  // ----- Account first -----
  function renderGate() {
    const back = !!readKey(OWNER_KEY);   // someone has used their account here before
    const waiting = !!S || setupBegun();
    const btn = (k, label, icon) => `<button class="bsso__btn" type="button" data-acct="${k}">${icon}<span>${label}</span></button>`;
    app.innerHTML = `
      <section class="bgate">
        <div class="bgate__card">
          <p class="kicker">${back ? "Your Xolve account" : "Free Xolve account"}</p>
          <h2>${back ? "Welcome back. Sign in to carry on" : S ? "Create your free account to keep using your budget" : "Create your free account to start budgeting"}</h2>
          <p class="bmuted">${back ? (waiting ? "Everything you put in is still here, just as you left it." : "Sign in and pick up from where you were.") : S ? "Your budget is safe on this device. It takes a minute, then you carry on where you left off." : "It takes a minute. Then set up your own budget, or look around an example budget first."}</p>
          <div class="bsso bsso--stack">
            ${SSO.map(([k, label, icon]) => btn(k, "Continue with " + label, icon)).join("")}
            ${back ? btn("signin", "Sign in with email or phone", ICON_MAIL) : btn("email", "Continue with email", ICON_MAIL) + btn("phone", "Sign up with phone number", ICON_PHONE)}
          </div>
          ${S || back ? "" : `<ol class="bnext3" aria-label="What happens next"><li>Create your account</li><li>Answer a few easy questions</li><li>We split your money for you</li></ol>`}
          <p class="acct__switch">${back ? `New here? <button type="button" class="acct__link" data-acct="email">Create a free account</button>` : `Already have a Xolve account? <button type="button" class="acct__link" data-acct="signin">Sign in</button>`}</p>
        </div>
        <ul class="bgate__why">
          <li><b>Your figures stay yours.</b> Your budget is saved on your device. No bank login, and your figures are never sent to us.</li>
          <li><b>We split it for you.</b> Tell us what you earn and what you're saving for. We share it between needs, wants, savings and investments, every month.</li>
          <li><b>One account for Xolve.</b> The same account works for the Budget Planner apps and the rest of Xolve.</li>
          <li><b>Free.</b> A monthly money tip only if you ask for one. <a href="/budget/privacy/">Privacy notice</a></li>
          <li><b>Just need to send an invoice?</b> No account needed. <a href="${IS_DESKTOP ? "../invoices/index.html" : "/invoices/"}">Open the Invoice Maker</a></li>
        </ul>
      </section>`;
  }

  // ---------- Simple mode: tell us what you earn, we split it for you ----------
  // Each book can have a split: one line per category (food, transport, rent, each goal...), each with its own %.
  // Every month the planner fills the plan from the income by those %, so nobody has to plan line by line.
  // Starting shares follow published spending data and common money guides, then adjust to the person:
  // Nigeria: NBS consumption survey 2019 and the 2024 CPI weights. Elsewhere: US BLS spending survey and
  // take-home budget guides. Businesses: Profit First style shares of what's left after cost of sales.
  // They are starting points people can change, not rules.
  const SECS = {
    personal: [["needs", "Daily needs", "#2F3A45"], ["home", "Home and family", "#3B82F6"], ["debt", "Debt", "#F04438"], ["save", "Savings and goals", "#00C46A"], ["wants", "Fun, wants and giving", "#F5A524"]],
    business: [["cos", "Making and selling", "#2F3A45"], ["run", "Running costs", "#3B82F6"], ["owner", "You, tax and loans", "#F5A524"], ["save", "Profit and savings", "#00C46A"]],
  };
  const OLD_SEC = { needs: "needs", wants: "wants", debt: "debt", rent: "home", school: "home", running: "run", owner: "owner", tax: "owner", loan: "owner" };
  const secOf = (l) => l.sec || OLD_SEC[l.key] || "save";
  const secColor = (kind, k) => (SECS[kind].find((s) => s[0] === k) || [0, 0, "#9AA3AD"])[2];
  const pctText = (p) => +Number(p).toFixed(1) + "%";
  const half = (p) => Math.round(p * 2) / 2;
  const splitOf = (bk) => { const b = bk || (S && S.book); const sp = S && S.split && S.split[b]; return sp && sp.on ? sp : null; };
  const spanText = (n) => { if (!(n > 0) || !Number.isFinite(n)) return ""; if (n <= 23) return `${n} month${n === 1 ? "" : "s"}`; const y = Math.round((n / 12) * 2) / 2; return `${y} years`; };

  const coverText = (n) => (n === 0.5 ? "Two weeks" : `${n} month${n === 1 ? "" : "s"}`);

  // The goals people can pick, and the extra questions each one asks.
  const SPLIT_GOALS = {
    personal: [
      ["emergency", "🛟", "Build an emergency fund", "Money for surprises, so you don't have to borrow", []],
      ["debt", "💳", "Pay off debt", "A loan, a credit card, money you owe", ["owe", "monthly", "rate", "order"]],
      ["rent", "🏠", "Have my rent ready", "A little each month, so it never catches you out", ["amount", "per", "by"]],
      ["school", "🎓", "Have school fees ready", "Ready before the term starts", ["amount", "per", "by"]],
      ["save", "🎯", "Save for something", "A car, a wedding, a new phone, travel…", ["what", "amount", "by"]],
      ["home", "🏡", "Buy land or a home", "The deposit, or the whole thing", ["amount", "by"]],
      ["invest", "📈", "Invest and grow my money", "For money you won't need for 5 years or more", []],
      ["retire", "🌅", "Retire well", "On top of any pension already taken from your pay", []],
      ["track", "👀", "Just keep track for now", "A simple split; add goals any time", []],
    ],
    business: [
      ["owner", "💼", "Pay myself a steady amount", "A salary from the business, every month", ["monthly"]],
      ["profit", "📈", "Keep a profit", "Taken out first, not whatever is left", []],
      ["tax", "🧾", "Put tax aside", "So the tax bill never catches you out", []],
      ["buffer", "🛟", "Keep a cash buffer", "For slow months and late payers", []],
      ["loan", "🏦", "Pay off a loan", "A bank, cooperative or family loan", ["owe", "monthly", "rate", "order"]],
      ["equip", "🛠️", "Save for equipment or a new shop", "A machine, a vehicle, a bigger space…", ["what", "amount", "by"]],
    ],
  };
  const WAYS = [["c", "🐢", "Conservative"], ["s", "🚶", "Steady"], ["a", "🏃", "Ambitious"], ["x", "🚀", "Aggressive"]];
  const PER = { year: 12, half: 6, term: 4, month: 1 };

  const isNg = (c) => c === "NGN";
  // Five income levels. Food takes a much bigger share of a small income than of a large one.
  const TIERS = { NGN: [150000, 400000, 1000000, 3000000], USD: [2500, 4500, 8000, 15000], GBP: [1800, 3200, 5500, 10000], EUR: [1700, 3000, 5200, 10000] };
  const tierOf = (income, c) => { if (!(income > 0)) return 2; const t = TIERS[c] || TIERS.USD; const i = t.findIndex((x) => income < x); return i < 0 ? 4 : i; };

  const aboutDefault = (kind, c) => kind === "business"
    ? { type: "goods", place: "shop", staff: "0", extras: ["delivery", "marketing"] }
    : { home: "rent", people: "1", move: "public", give: "little", extras: isNg(c) ? ["support", "subs"] : ["subs", "cover"] };
  const withAbout = (kind, a, c) => ({ ...aboutDefault(kind, c), ...(a || {}) });

  // The everyday lines for this person or business, with the share each usually takes (w),
  // the least it can sensibly go down to (min) and the usual range (lo to hi).
  function everydayLines(kind, about, income, c) {
    const ng = isNg(c), t = tierOf(income, c), A = withAbout(kind, about, c);
    const has = (k) => (A.extras || []).includes(k);
    const out = [];
    const add = (key, ic, name, hint, sec, w, o = {}) => {
      if (!(w > 0)) return;
      const group = { needs: "Needs", home: "Home and family", wants: "Wants", save: "Pots", debt: "Debt", cos: "Cost of sales", run: "Running costs", owner: "Owner, tax and loans" }[sec];
      out.push({ key, ic, name, hint, sec, group, type: "spend", cls: sec === "wants" ? "want" : "need", w, min: Math.max(0.5, w * (sec === "wants" ? 0.4 : 0.7)), lo: Math.max(0.5, half(w * 0.7)), hi: Math.max(1, half(w * 1.35)), ...o });
    };
    if (kind === "business") {
      const cos = { goods: 55, online: 45, food: 38, make: 42, service: 8 }[A.type] || 45;
      const del = has("delivery") ? { goods: 2, online: 8, food: 5, make: 3, service: 1 }[A.type] || 2 : 0;
      const real = (100 - cos - del) / 100; // what's left after cost of sales
      const R = (p) => p * real;
      add("stock", "📦", A.type === "service" ? "Materials and tools for jobs" : A.type === "food" ? "Ingredients and supplies" : "Stock and materials", "What you buy to sell", "cos", cos, { variable: true, min: cos * 0.85, lo: half(cos * 0.8), hi: half(cos * 1.2) });
      add("delivery", "🛵", "Packaging and delivery", "Getting it to customers", "cos", del, { variable: true });
      add("wages", "👥", "Staff wages", "Everyone you pay, except you", "run", R({ 0: 0, 1: 17, 2: 28 }[A.staff] || 0), { type: "bill" });
      if (A.place === "shop") add("shoprent", "🏪", "Shop rent", "A little each month, ready when it's due", "run", R(A.type === "service" ? 9 : 12), ng ? { type: "pot", group: "Pots", every: 12 } : { type: "bill" });
      add("power", "💡", ng ? "Power, fuel and generator" : "Electricity, gas and water", "Light, fuel, servicing", "run", R(ng ? 7 : 4));
      add("transport", "🚚", "Transport", "Market runs, trips, fuel", "run", R(3.5));
      add("data", "📶", "Data, phone and software", "Internet, calls, apps", "run", R(3), { type: "bill" });
      add("bank", "🏧", ng ? "Bank, transfer and POS charges" : "Bank and card fees", "The small fees that add up", "run", R(2));
      if (has("marketing")) add("marketing", "📣", "Marketing", "Ads, flyers, content, promos", "run", R(A.type === "online" ? 12 : 5));
      if (has("cover")) add("cover", "🛡️", "Business insurance", "Fire, theft, stock, vehicle", "run", R(3), { type: "bill" });
      add("repairs", "🔧", "Repairs, permits and small costs", "Fixes, licences, levies, cleaning", "run", R(3));
      if (has("learn")) add("learn", "📚", "Training and advice", "Courses, accountant, lawyer", "run", R(2));
      return { lines: out, real };
    }
    const kids = has("kids"), many = A.people === "3" ? 1.2 : A.people === "0" ? 0.85 : 1;
    const g = (n, i) => (ng ? n : i)[t];
    add("food", "🍲", "Food and groceries", "Market, supermarket, cooking at home", "needs", g([38, 31, 22, 17, 13], [16, 13, 11, 9, 7]) * many);
    const car = A.move === "car", near = A.move === "near";
    add("transport", car ? "🚗" : "🚌", car ? "Fuel and transport" : "Transport", car ? "Fuel, tolls, parking" : "Bus, taxi, ride apps", "needs", g([12, 10, 8, 6.5, 5], [11, 10, 9, 8, 6]) * (near ? 0.4 : car ? 1.1 : 1));
    if (car) add("carcare", "🔧", ng ? "Car repairs and papers" : "Car repairs and insurance", "Servicing, tyres, papers: saved up monthly", "needs", 3, { type: "pot", group: "Pots", every: 12 });
    add("power", "💡", ng ? "Power, fuel and generator" : "Electricity, gas and water", ng ? "Light bill, fuel, servicing" : "Your utility bills", "needs", g([6, 5.5, 4.5, 4, 3], [7, 6, 5, 4, 3]));
    if (ng) add("gas", "🔥", "Cooking gas and water", "Gas refills, drinking water", "needs", [3, 3, 2, 1.5, 1][t]);
    add("data", "📶", ng ? "Data and airtime" : "Phone and internet", "Calls, data, Wi-Fi", "needs", g([5, 4, 3.5, 2.5, 1.5], [4, 4, 3, 2.5, 2]), { type: "bill" });
    add("toilet", "🧴", "Toiletries and household items", "Soap, cleaning, small things for the house", "needs", g([3, 3, 2.5, 2, 1.5], [2.5, 2.5, 2, 2, 1.5]) * many);
    add("health", "💊", "Health and medicine", "Hospital, pharmacy, glasses, dentist", "needs", g([5, 5, 4.5, 3.5, 3], [5, 4, 4, 3, 3]) * many);
    if (ng) add("bank", "🏧", "Bank, transfer and POS charges", "The small fees that add up", "needs", 1);
    if (A.home === "rent") add("rent", "🏠", ng ? "Rent" : "Rent", ng ? "A little each month, ready when it's due" : "Your monthly rent", "home", g([12, 14, 14, 13, 12], [32, 30, 28, 25, 22]), ng ? { type: "pot", group: "Pots", every: 12, hi: 30 } : { type: "bill", hi: 30 + (t < 2 ? 5 : 0) });
    if (A.home === "own") add("rent", "🏠", ng ? "House repairs and service charge" : "Mortgage, property tax and upkeep", ng ? "Repairs, security, estate dues" : "The home itself, and keeping it in shape", "home", g([4, 4, 4, 4, 4], [30, 28, 26, 23, 20]), ng ? { type: "pot", group: "Pots", every: 12 } : { type: "bill", hi: 33 });
    if (A.home === "family") add("rent", "🏠", "Helping out at home", "Your part of the bills where you live", "home", g([5, 5, 5, 4, 3], [8, 8, 7, 6, 5]));
    if (kids) add("kids", "🧒", "Children's costs", "Lunch, transport, uniforms, childcare", "home", g([5, 6, 7, 7, 6], [7, 8, 8, 7, 6]) * (A.people === "3" ? 1.2 : 1));
    if (has("support")) add("support", "🤝", "Family support", "Parents, siblings, relatives: a set amount you can keep up", "home", ng ? [4, 5, 6, 7, 7][t] : 4, { hi: 15 });
    if (has("cover")) add("cover", "🛡️", ng ? "Health cover and insurance" : "Insurance", ng ? "HMO, life cover: one bill can't undo you" : "Health, life, home cover", "home", g([2, 2, 3, 3, 3], [5, 6, 6, 5, 4]), { type: "bill" });
    if (A.give !== "none") add("give", "🙏", "Giving and offerings", A.give === "tenth" ? "A tenth of what you earn" : "Church, mosque, charity, people in need", "wants", A.give === "tenth" ? 10 : g([2, 2, 3, 4, 5], [2, 2, 3, 4, 5]), A.give === "tenth" ? { cls: "need", min: 10, lo: 0.5, hi: 10 } : { lo: 0.5, hi: 10 });
    add("fest", "🎁", ng ? "December, festivals and gifts" : "Holidays, birthdays and gifts", "Saved up monthly, so December isn't a shock", "wants", g([1.5, 2, 2.5, 3, 3], [2, 2, 2.5, 3, 3]), { type: "pot", group: "Pots", every: 12, due: thisMonth().slice(0, 4) + "-12" });
    add("eatout", "🍽️", "Eating out and takeaways", "Restaurants, small chops, lunch out", "wants", g([2.5, 3, 4, 5, 5], [4, 5, 5, 5, 5]));
    add("fun", "🎉", "Fun and outings", "Hangouts, cinema, trips. Spend it without guilt", "wants", g([1.5, 2, 3, 4, 5], [3, 3.5, 4, 5, 5]));
    add("clothes", "👕", "Clothes and shoes", "For you and the family", "wants", g([2.5, 3, 3, 3, 3], [2, 2.5, 3, 3, 3]));
    add("beauty", "💇", "Hair, beauty and self-care", "Barber, salon, skincare, gym", "wants", g([1.5, 2, 2, 2, 2], [1.5, 2, 2, 2, 2]));
    if (has("subs")) add("subs", "📺", "Subscriptions and TV", ng ? "DStv, Netflix, music, apps" : "Streaming, music, apps", "wants", 1, { type: "bill" });
    if (has("learn")) add("learn", "📚", "Courses and learning", "Skills that raise what you earn", "wants", 2);
    if (has("ajo")) add("ajo", "👥", "Ajo / esusu contribution", "Your turn comes round: treat it as savings", "save", 5, { type: "bill", cls: "goal", min: 2 });
    add("odds", "🧩", "Little surprises", "The things no plan remembers", "needs", g([1.5, 2, 2, 2, 2], [1.5, 2, 2, 2, 2]));
    return { lines: out, real: 1 };
  }

  // How long a debt takes at a monthly payment, and the interest paid along the way.
  function debtTime(owe, pay, rate) {
    if (!(owe > 0) || !(pay > 0)) return null;
    const r = Math.max(0, rate || 0) / 1200;
    if (r && owe * r >= pay) return { never: true };
    const n = r ? Math.ceil(-Math.log(1 - (owe * r) / pay) / Math.log(1 + r)) : Math.ceil(owe / pay);
    let left = owe, paid = 0;
    for (let i = 0; i < n && left > 0; i++) { left += left * r; const p = Math.min(pay, left); left -= p; paid += p; }
    return { n, interest: Math.max(0, Math.round(paid - owe)) };
  }

  // Everything the goal cards need to know about this person's month.
  function goalCtx(kind, o) {
    const e = everydayLines(kind, o.about, o.income, o.c);
    const A = withAbout(kind, o.about, o.c);
    const need = sum(e.lines.filter((l) => l.cls === "need" && l.sec !== "cos"), (l) => l.w);
    const cos = sum(e.lines.filter((l) => l.sec === "cos"), (l) => l.w);
    // Room for goals: easily; with fun money trimmed; with the basics eased too. The same order the split itself uses.
    const part = (cls) => sum(e.lines.filter((l) => l.cls === cls), (l) => l.w);
    const N = part("need"), W = part("want"), fixed = part("goal");
    return { kind, income: num(o.income), c: o.c, ng: isNg(o.c), real: e.real, needPct: Math.min(kind === "business" ? 60 : 80, need), tier: tierOf(num(o.income), o.c), shaky: !o.regular || A.people === "3",
      easy: 100 - fixed - N - W, fun: 100 - fixed - N - W * 0.4, most: 100 - fixed - N * 0.8 - W * 0.4, rentIn: kind === "personal" && e.lines.some((l) => l.key === "rent"), rentW: (e.lines.find((l) => l.key === "rent") || {}).w || 12, cos };
  }

  // The four approaches for one goal: { id, pct, why, eta, note, and what the savings pot should aim for }.
  function goalWays(k, g, x) {
    g = g || {};
    const inc = x.income, R = (p) => p * x.real, now = thisMonth();
    const needAmt = (inc * x.needPct) / 100;
    const pctFor = (amt) => (inc > 0 ? (amt / inc) * 100 : 0);
    const until = (by, dflt) => (by ? Math.max(1, monthDiff(now, by) + 1) : dflt);
    const T = num(g.amount);
    const mk = (list) => list.map((w, i) => ({ id: WAYS[i][0], ic: WAYS[i][1], label: WAYS[i][2], ...w }));
    if (k === "emergency" || k === "buffer") {
      const biz = k === "buffer";
      const M = biz ? [1, 2, 3, 6] : x.shaky ? [0.5, 6, 6, 9] : [0.5, 3, 6, 6];
      const P = biz ? [3, 6, 10, 16].map(R) : [3, 6, 10, 18];
      const why = biz
        ? ["One month of running costs. Enough for a late payer, not for a bad season.", "Two months of running costs: a slow month without borrowing.", "Three months of running costs: the level most guides aim for.", "Half a year of cover. The business gives up growth money for a while."]
        : ["A starter cushion: two weeks of basics, enough for a typical surprise. Losing your income would still hurt.", `${M[1]} months of basics, built up gently.`, `${M[2]} months of basics${M[2] === M[1] ? ", sooner" : ""}. Good if people depend on you or your income moves.`, `${M[3]} months of basics as fast as you can. Fun money is tight until it's full.`];
      return mk(P.map((pct, i) => { const target = needAmt * M[i]; const n = inc > 0 ? Math.ceil(target / ((inc * pct) / 100)) : 0; return { pct, why: why[i], n, tgt: target, coverMonths: M[i] }; }));
    }
    if (k === "save" || k === "home" || k === "equip") {
      if (T && g.by && inc > 0) {
        const N = until(g.by, 12);
        const months = [Math.ceil(N * 1.5), N, Math.max(1, Math.ceil(N * 0.75)), Math.max(1, Math.ceil(N / 2))];
        const why = ["Takes longer than your date, but your month stays comfortable.", "Ready right on your date.", "Ready early, with room if something goes wrong.", "Twice as fast. Expect to cut fun money until it's done."];
        return mk(months.map((n, i) => ({ pct: pctFor(T / n), why: why[i], n, tgt: T, target: T, due: addMonths(now, n - 1), exact: true })));
      }
      const P = k === "home" ? [5, 10, 20, 30] : k === "equip" ? [4, 8, 14, 22].map(R) : [4, 8, 15, 25];
      const why = ["A small, painless amount. Slow, but it moves every month.", "A solid habit that still leaves room for living.", "Real progress. You'll notice it in your fun money.", "Everything spare goes here for a while. Best kept short."];
      return mk(P.map((pct, i) => ({ pct, why: why[i], n: T && inc > 0 ? Math.ceil(T / ((inc * pct) / 100)) : 0, tgt: T || undefined, target: T || undefined, due: g.by || undefined })));
    }
    if (k === "rent" || k === "school") {
      const per = PER[g.per] || (k === "rent" ? (x.ng ? 12 : 1) : 4);
      if (T && inc > 0) {
        const N = until(g.by, per);
        const F = [1, 1.1, 1.15, 1.25], E = per === 1 ? [0, 0, 0, 0] : [0, 0, 1, 2];
        const what = k === "rent" ? "rent" : "the fees";
        const why = [`Exactly what you told us, ready on time. If ${what} went up, you'd be short.`, `10% extra, because ${what} usually ${k === "rent" ? "goes" : "go"} up.`, per === 1 ? "15% extra each month, building a cushion." : "15% extra, and ready a month early.", per === 1 ? "25% extra: you'd soon be a month or more ahead." : "25% extra and two months early. Room to ask for a discount for paying early."];
        return mk(F.map((f, i) => { const n = Math.max(1, N - E[i]); return { pct: pctFor((T * f) / n), why: why[i], n, tgt: T * f, target: per === 1 ? undefined : Math.round(T * f), due: g.by || addMonths(now, n - 1), every: per === 1 ? undefined : per, monthly: per === 1, exact: true }; }));
      }
      const b = k === "rent" ? x.rentW : 7;
      const why = ["Below what most people need. Fine if yours is cheap.", "What people on a similar income usually need.", "A little extra, in case it goes up.", "Get well ahead, so it's never a worry."];
      return mk([0.8, 1, 1.15, 1.3].map((f, i) => ({ pct: b * f, why: why[i], n: 0, every: per === 1 ? undefined : per, due: g.by || undefined, monthly: per === 1 })));
    }
    if (k === "debt" || k === "loan") {
      const min = num(g.monthly), owe = num(g.owe), rate = num(g.rate);
      const pays = min && inc > 0 ? [1, 1.25, 1.75, 2.5].map((f) => min * f) : null;
      const P = pays ? pays.map(pctFor) : (k === "loan" ? [6, 10, 16, 25].map(R) : [5, 10, 15, 25]);
      const why = pays
        ? ["Just what you must pay each month. The easiest month, and the most interest.", "A quarter more than you must. You'll finish noticeably sooner.", "Three quarters more. A strong push.", "Two and a half times the minimum. Clear it, then live lighter."]
        : ["Small and steady. The most interest over time.", "A fair push that most months can carry.", "A strong push. Fun money shrinks for a while.", "Attack it. Everything spare goes here until it's gone."];
      const base = debtTime(owe, (inc * P[0]) / 100, rate);
      return mk(P.map((pct, i) => { const d = inc > 0 ? debtTime(owe, (inc * pct) / 100, rate) : null; return { pct, why: why[i], n: d && d.n ? d.n : 0, never: !!(d && d.never), interest: d && rate ? d.interest : undefined, saves: d && base && !base.never && !d.never && rate ? base.interest - d.interest : 0, tgt: owe || undefined, rate, exact: !!pays }; }));
    }
    if (k === "invest" || k === "retire") {
      const P = k === "invest" ? [4, 8, 15, 25] : [4, 8, 15, 20];
      const why = k === "invest"
        ? ["Start small and learn. Usually kept mostly in safer places: money market funds, treasury bills, bonds.", "A steady habit. Often split about half in safer places and half in shares or funds.", "Around the 15% many retirement guides suggest. Usually more in shares, so expect ups and downs.", "Growing fast matters most. Mostly shares: it can fall by a third or more in a bad year, so keep it for 7 years or longer."]
        : ["A small top-up. Better than nothing, and easy to raise later.", "A good habit, especially if you start young.", "Around the 15% many guides suggest, counting what your employer adds.", "Catching up, or hoping to stop work early."];
      return mk(P.map((pct, i) => ({ pct, why: why[i], n: 0 })));
    }
    if (k === "owner") {
      const M = num(g.monthly);
      if (M && inc > 0) return mk([[0.5, "Start at half and raise it every 3 months. The business keeps more cash."], [0.75, "Three quarters now, the rest when sales allow."], [1, "The full amount from this month."], [1.15, "The full amount and a bit more. Only if sales are strong and steady."]].map(([f, why]) => ({ pct: pctFor(M * f), why, n: 0, exact: true })));
      return mk([[20, "Take little and let the business grow."], [32, "A fair wage while the business builds up."], [42, "The business mostly pays you."], [50, "Half of what's left after stock. Common for one-person businesses."]].map(([p, why]) => ({ pct: R(p), why, n: 0 })));
    }
    if (k === "tax") return mk([[4, "For very small businesses that may owe little or no tax. Check what applies to you."], [8, "A sensible set-aside while you find out your real bill."], [12, "Comfortable for most small businesses."], [15, "The full set-aside many small-business guides use. Anything left over is a bonus."]].map(([p, why]) => ({ pct: R(p), why, n: 0 })));
    return mk([[2, "Prove it can be done. Raise it by 1 or 2 points every 3 months."], [5, "The usual starting target for a small business."], [10, "A healthy profit. You'll need good prices and lean costs."], [15, "Strong. Costs have to be tight, and growth may slow."]].map(([p, why]) => ({ pct: R(p), why, n: 0 })));
  }
  // The approach that suits best when nothing is picked yet: steady if it fits the month, otherwise conservative.
  const defaultWay = (ways, x, count) => (ways[1].pct <= (x.kind === "business" ? 50 * x.real : [6, 10, 16, 26, 40][x.tier] / Math.max(1, count) + 1) ? "s" : "c");

  // Which existing categories belong to which line.
  const SPLIT_RX = {
    emergency: /emergency|rainy day/i, retire: /pension|retire/i, invest: /invest/i, debt: /debt|loan|credit card/i, school: /school fees|tuition/i, home: /\bland\b|house fund|home fund|deposit/i,
    rent: /\brent\b|housing|mortgage|service charge/i, power: /power|electric|generator|nepa|phcn|utilit|light bill/i, gas: /cooking gas|gas cylinder|\bwater\b/i, carcare: /car (repair|service|paper|insur|maint)|mechanic/i,
    transport: /transport|commut|\bbus\b|taxi|petrol|\bfuel\b/i, data: /\bdata\b|airtime|internet|phone|software/i, bank: /pos charge|bank.*(charge|fee)|transfer charge/i, cover: /insur|\bhmo\b|health cover/i, health: /health|medic|hospital|pharmac/i,
    toilet: /toiletr|household items|cleaning|laundry/i, kids: /child|kids|baby|creche/i, support: /family support|parents|siblings|relatives/i, fest: /december|festiv|christmas|sallah|\beid\b|gifts|holiday/i, ajo: /\bajo\b|esusu/i,
    give: /giving|offering|tithe|charit|donat|zakat/i, eatout: /eating out|restaurant|takeaway|takeout|dining/i, fun: /\bfun\b|outing|entertain|cinema/i, clothes: /cloth|shoe|fashion/i, beauty: /beauty|\bhair|barb|self-care|salon/i,
    subs: /subscri|dstv|netflix|\btv\b/i, learn: /course|learning|training/i, food: /food|grocer|provision|feeding|foodstuff|^everyday needs$/i, savings: /^(extra )?savings$/i, odds: /little surprises|odds and ends|miscell/i,
  };
  const SPLIT_RX_BIZ = {
    owner: /owner|my salary|drawings/i, tax: /\btax/i, loan: /loan|debt/i, equip: /equipment/i, buffer: /buffer|emergency/i, profit: /profit/i, stock: /stock|material|ingredient|^stock and running costs$/i, delivery: /packag|deliver|logistic/i, wages: /wage|salar|staff/i,
    shoprent: /\brent\b/i, power: /power|electric|generator|nepa|utilit/i, transport: /transport|\bfuel\b/i, data: /\bdata\b|phone|internet|software/i, bank: /pos charge|bank.*(charge|fee)|transfer charge|card fee/i, marketing: /market|advert|\bads\b|promo/i, cover: /insur/i, repairs: /repair|permit|licen/i, learn: /training|accountant|lawyer/i,
  };
  const OLD_LINES = /^(everyday needs|wants and fun|stock and running costs)$/i;
  const TWINS = [["fun", "eatout"], ["eatout", "fun"], ["beauty", "clothes"]]; // one old category that covers two lines

  // Give each line the categories people already have, so their history stays with it.
  function adoptCats(kind, lines, cats, prev, amtOf, income) {
    const rx = kind === "business" ? SPLIT_RX_BIZ : SPLIT_RX;
    const taken = new Set();
    const give = (l, cs) => cs.forEach((c) => { if (!taken.has(c.id)) { taken.add(c.id); (l.catIds = l.catIds || []).push(c.id); } });
    if (prev && prev.v === 2) lines.forEach((l) => { const old = prev.lines.find((p) => p.key === l.key); if (old) give(l, cats.filter((c) => c.id in (old.cats || {}))); });
    lines.forEach((l) => { if (l.key === "save" || l.key === "equip" || l.key === "home") give(l, cats.filter((c) => c.name.toLowerCase() === l.name.toLowerCase())); });
    Object.keys(rx).forEach((k) => { const l = lines.find((x) => x.key === k); if (l) give(l, cats.filter((c) => (k === "owner" && c.ownerPay) || rx[k].test(c.name))); });
    TWINS.forEach(([a, b]) => {
      const la = lines.find((l) => l.key === a), lb = lines.find((l) => l.key === b);
      if (!la || !lb || (la.catIds || []).length || !(lb.catIds || []).length) return;
      if (!cats.some((c) => lb.catIds.includes(c.id) && rx[a].test(c.name))) return;
      ["w", "min", "lo", "hi"].forEach((f) => { lb[f] += la[f]; });
      lines.splice(lines.indexOf(la), 1);
    });
    lines.forEach((l) => {
      const mine = cats.filter((c) => (l.catIds || []).includes(c.id));
      if (mine.length === 1 && !OLD_LINES.test(mine[0].name) && !l.goal) l.name = mine[0].name;
      if (l.auto && mine[0] && mine[0].coverMonths) l.coverMonths = mine[0].coverMonths; // keep the target they already chose
      // Lean towards what they really spend, when we know it.
      const real = sum(mine, (c) => amtOf(c.id));
      if (real > 0 && income > 0 && l.cls !== "goal" && !l.exact) l.w = Math.max(l.min, Math.min(l.hi * 1.2, (l.w + (real / income) * 100) / 2));
    });
    // Anything else they plan or spend on keeps its own line.
    cats.filter((c) => !taken.has(c.id) && !OLD_LINES.test(c.name)).forEach((c) => {
      const a = amtOf(c.id, true);
      if (!(a > 0)) return;
      const gr = c.group || "";
      const sec = kind === "business" ? (/cost of sales/i.test(gr) ? "cos" : /owner|loan/i.test(gr) ? "owner" : /pot|saving/i.test(gr) ? "save" : "run") : /want/i.test(gr) ? "wants" : /home|family/i.test(gr) ? "home" : /pot|saving|invest/i.test(gr) ? "save" : /debt|loan/i.test(gr) ? "debt" : "needs";
      const w = Math.min(15, income > 0 ? (a / income) * 100 : 2);
      lines.push({ key: "c:" + c.id, ic: "•", name: c.name, hint: "From your budget", sec, group: gr, type: c.type, cls: sec === "wants" ? "want" : "need", w, min: Math.min(w, Math.max(0.5, w / 2)), catIds: [c.id] });
    });
  }

  // Build the split. Every line gets a pct; together they make 100.
  function suggestSplit(kind, goals = {}, income = 0, o = {}) {
    const c = o.c || (S ? cur() : START.currency || "NGN");
    const about = withAbout(kind, o.about, c);
    const { lines } = everydayLines(kind, about, income, c);
    const x = goalCtx(kind, { about, income, c, regular: o.regular !== false });
    const picked = SPLIT_GOALS[kind].map((g) => g[0]).filter((k) => goals[k] && k !== "track");
    const pick = (k) => { const ws = goalWays(k, goals[k], x); return ws.find((w) => w.id === (goals[k].way || defaultWay(ws, x, picked.length))) || ws[1]; };
    const goalLine = (key, ic, name, hint, sec, group, type, w, extra = {}) => ({ key, ic, name, hint, sec, group, type, cls: "goal", goal: true, way: w.id, w: w.pct, asked: w.pct, min: Math.min(w.pct, 3), exact: w.exact, tgt: w.tgt, rate: w.rate, target: w.target, due: w.due, every: w.every, coverMonths: w.coverMonths, ...extra });
    const put = (l) => { const i = lines.findIndex((y) => y.key === l.key); if (i >= 0) lines[i] = { ...lines[i], ...l }; else lines.push(l); };
    const least = (k) => goalWays(k, goals[k], x)[0].pct;
    picked.forEach((k) => {
      const g = goals[k], w = pick(k);
      const what = String(g.what || "").trim();
      if (k === "emergency") put(goalLine(k, "🛟", "Emergency fund", "", "save", "Pots", "pot", w));
      if (k === "save") put(goalLine(k, "🎯", what || "My savings goal", "", "save", "Pots", "pot", w));
      if (k === "home") put(goalLine(k, "🏡", "Land or a home", "", "save", "Pots", "pot", w));
      if (k === "invest") put(goalLine(k, "📈", "Investments", "For money you won't need for 5 years or more", "save", "Pots", "pot", w));
      if (k === "retire") put(goalLine(k, "🌅", "Retirement", "On top of any pension from your pay", "save", "Pots", "pot", w));
      if (k === "debt") put(goalLine(k, "💳", "Debt repayment", "", "debt", "Debt", "bill", w, { min: least(k), order: g.order }));
      if (k === "rent") put(goalLine(k, "🏠", "Rent", "", "home", w.monthly ? "Home and family" : "Pots", w.monthly ? "bill" : "pot", w, { min: least(k), hi: 30 }));
      if (k === "school") put(goalLine(k, "🎓", "School fees", "", "home", "Pots", w.monthly ? "bill" : "pot", w, { min: least(k) }));
      if (k === "owner") put(goalLine(k, "💼", "Owner's pay", "Your salary from the business", "owner", "Owner, tax and loans", "bill", w, { ownerPay: true, min: w.pct * 0.6 }));
      if (k === "profit") put(goalLine(k, "📈", "Profit", "Taken out first, and kept", "save", "Pots", "pot", w));
      if (k === "tax") put(goalLine(k, "🧾", "Tax set-aside", "Ready when the bill comes", "owner", "Pots", "pot", w, { every: 12, due: addMonths(thisMonth(), 6) }));
      if (k === "buffer") put(goalLine(k, "🛟", "Cash buffer", "", "save", "Pots", "pot", w));
      if (k === "loan") put(goalLine(k, "🏦", "Loan repayment", "", "owner", "Owner, tax and loans", "bill", w, { min: least(k), order: g.order }));
      if (k === "equip") put(goalLine(k, "🛠️", what || "Equipment fund", "", "save", "Pots", "pot", w));
    });
    // The habits every plan gets, even when nobody asked: a starter cushion, and for a business: pay, profit and tax.
    const starter = (key, way, ...a) => { if (!goals[key]) { const w = goalWays(key, {}, x).find((y) => y.id === way); const l = goalLine(key, ...a, w); l.auto = true; if (key === "owner") l.ownerPay = true; if (key === "tax") { l.every = 12; l.due = addMonths(thisMonth(), 6); } put(l); } };
    if (kind === "business") {
      starter("owner", "s", "💼", "Owner's pay", "Your salary from the business", "owner", "Owner, tax and loans", "bill");
      starter("profit", "c", "📈", "Profit", "Taken out first, and kept", "save", "Pots", "pot");
      starter("tax", "c", "🧾", "Tax set-aside", "Ready when the bill comes", "owner", "Pots", "pot");
      starter("buffer", "c", "🛟", "Cash buffer", "", "save", "Pots", "pot");
    } else starter("emergency", "c", "🛟", "Emergency fund", "", "save", "Pots", "pot");
    if (o.cats && o.cats.length) adoptCats(kind, lines, o.cats, o.prev, o.amtOf || (() => 0), income);

    // Make it fit 100%: trim fun first, then ease the basics, then slow the goals, and only then cut the basics to the bone.
    const total = () => sum(lines, (l) => l.w);
    const squeeze = (cls, floor) => {
      const over = total() - 100; if (over <= 0) return;
      const ls = lines.filter((l) => l.cls === cls);
      const spare = sum(ls, (l) => Math.max(0, l.w - floor(l)));
      if (spare <= 0) return;
      const r = Math.min(1, over / spare);
      ls.forEach((l) => { l.w -= Math.max(0, l.w - floor(l)) * r; });
    };
    squeeze("want", (l) => Math.max(l.min, l.w * 0.6));
    squeeze("need", (l) => Math.max(l.min, l.w * 0.8));
    squeeze("want", (l) => l.min);
    squeeze("goal", (l) => l.min);
    squeeze("need", (l) => l.min);
    if (total() > 100) {
      lines.tight = true;
      const over = total() - 100, big = lines.filter((l) => l.goal), spare = sum(big, (l) => Math.max(0, l.w - 0.5)), k = spare > 0 ? Math.min(1, over / spare) : 0;
      big.forEach((l) => { l.w -= Math.max(0, l.w - 0.5) * k; });
      if (total() > 100) { const f = 100 / total(); lines.forEach((l) => { l.w *= f; }); }
    }
    const spare = 100 - total();
    if (spare >= 2) {
      const ex = lines.find((l) => l.key === "savings");
      if (ex) ex.w += spare;
      else if (kind === "business") {
        let s1 = spare;
        [["owner", 50], ["tax", 12], ["profit", 15], ["buffer", 100]].forEach(([k, cap]) => { const l = lines.find((y) => y.key === k); if (!l || l.exact || (goals[k] && goals[k].way && k !== "buffer")) return; const a = Math.min(s1, Math.max(0, cap * x.real - l.w)); l.w += a; l.asked = l.w; s1 -= a; });
      }
      else lines.push({ key: "savings", ic: "💰", name: "Extra savings", hint: "What's left after everything else. Good for your next goal", sec: "save", group: "Pots", type: "pot", cls: "goal", w: spare, min: 0.5 });
    }
    // Neat halves of a percent, except amounts people gave us exactly. The biggest everyday line takes the rounding.
    lines.forEach((l) => { l.pct = l.exact ? +l.w.toFixed(4) : Math.max(0.5, Math.floor(l.w * 2) / 2); });
    const loose = lines.filter((l) => !l.exact).sort((a, b) => (b.w - b.pct) - (a.w - a.pct));
    let left = 100 - sum(lines, (l) => l.pct);
    for (let i = 0; i < loose.length && left >= 0.5; i++) { loose[i].pct += 0.5; left -= 0.5; }
    const anchor = lines.find((l) => l.key === (kind === "business" ? "stock" : "food")) || loose[loose.length - 1] || lines[0];
    anchor.anchor = true;
    anchor.pct = +(anchor.pct + (100 - sum(lines, (l) => l.pct))).toFixed(4);
    if (anchor.pct < 1) { const big = lines.reduce((a, b) => (b.pct > a.pct ? b : a), lines[0]); const d = 1 - anchor.pct; if (big !== anchor) { big.pct = +(big.pct - d).toFixed(4); anchor.pct = 1; } }
    const order = SECS[kind].map((s) => s[0]);
    const tight = lines.tight;
    const out = lines.map((l, i) => ({ l, i })).sort((a, b) => order.indexOf(a.l.sec) - order.indexOf(b.l.sec) || a.i - b.i).map(({ l }) => ({ id: uid(), ...l, trimmed: !!(l.goal && !l.auto && l.asked - l.pct > 0.6) }));
    out.forEach((l) => { delete l.w; delete l.cls; });
    out.tight = tight; out.needPct = sum(out.filter((l) => (kind === "business" ? l.sec === "run" : l.sec === "needs" || l.sec === "home" || l.sec === "debt")), (l) => l.pct);
    return out;
  }

  // Well-known ways to shape a whole budget. Each group is stretched or shrunk to fit; the lines inside keep their balance.
  const SHAPES = {
    personal: [["", "Made for you"], ["503020", "50/30/20", [50, 30, 20]], ["603010", "60/30/10", [60, 30, 10]], ["701020", "70/10/20", [70, 10, 20]], ["8020", "80/20: save first", null]],
    business: [["", "Made for you"], ["small", "Small: 5 profit / 50 you", [5, 50, 15, 30]], ["grow", "Growing: 10 / 35", [10, 35, 15, 40]], ["big", "Bigger: 15 / 20", [15, 20, 15, 50]]],
  };
  function reshape(kind, lines, key) {
    const shape = SHAPES[kind].find((s) => s[0] === key);
    if (!shape || !key) return;
    const scale = (ls, to) => { const t = sum(ls, (l) => l.pct); if (t > 0) ls.forEach((l) => { l.pct = (l.pct * to) / t; }); return t > 0 ? to : 0; };
    if (kind === "business") {
      const real = 100 - sum(lines.filter((l) => l.sec === "cos"), (l) => l.pct);
      const [p, own, tax, run] = shape[2].map((v) => (v * real) / 100);
      scale(lines.filter((l) => l.key === "profit"), p); scale(lines.filter((l) => l.key === "owner"), own); scale(lines.filter((l) => l.key === "tax"), tax);
      scale(lines.filter((l) => l.sec !== "cos" && !["profit", "owner", "tax"].includes(l.key)), run);
    } else {
      const sec = (...k) => lines.filter((l) => k.includes(secOf(l)));
      if (key === "8020") { scale(sec("save"), 20); scale(sec("needs", "home", "debt", "wants"), 80); }
      else { const [n, w, s] = shape[2]; scale(sec("needs", "home", "debt"), n); scale(sec("wants"), w); scale(sec("save"), s); }
    }
    lines.forEach((l) => { l.pct = Math.max(0.5, half(l.pct)); });
    settle(lines, 100);
  }
  const totalPct = (lines) => sum(lines, (l) => l.pct);
  // Put a small rounding difference on the biggest line.
  function settle(lines) {
    const d = 100 - totalPct(lines);
    if (Math.abs(d) < 0.0001 || !lines.length) return;
    const big = lines.reduce((a, b) => (b.pct > a.pct ? b : a), lines[0]);
    big.pct = +Math.max(0, big.pct + d).toFixed(4);
  }
  // Bring the lines back to 100% without touching the ones the person has just set.
  function balanceSplit(lines, touched = new Set()) {
    let d = 100 - totalPct(lines);
    if (Math.abs(d) > 0.05) {
      const free = lines.filter((l) => !touched.has(l.id) && l.pct > 0);
      const take = (ls, floor) => { const spare = sum(ls, (l) => Math.max(0, l.pct - floor(l))); if (spare <= 0 || d >= 0) return; const r = Math.min(1, -d / spare); ls.forEach((l) => { l.pct -= Math.max(0, l.pct - floor(l)) * r; }); d = 100 - totalPct(lines); };
      if (d < 0) {
        take(free.filter((l) => secOf(l) === "wants"), (l) => l.pct / 2);
        take(free, (l) => Math.min(l.pct, Math.max(0.5, l.lo || 0)));
        take(free, () => 0.5);
        take(lines, () => 0);
      } else {
        const ls = free.length ? free : lines; const t = sum(ls, (l) => l.pct) || ls.length;
        ls.forEach((l) => { l.pct += (d * (l.pct || 1)) / t; });
      }
      lines.forEach((l) => { if (!touched.has(l.id) && !l.exact) l.pct = half(l.pct); });
    }
    settle(lines);
  }

  // Round to sensible amounts for the size of the income (₦100s for big figures, single dollars for small ones).
  const stepFor = (n) => (n >= 100000 ? 100 : n >= 20000 ? 10 : 1);
  // Split an amount over a line's categories by their weights; the remainder goes to the biggest.
  function shareLine(line, amt, into) {
    const ids = Object.keys(line.cats || {});
    if (!ids.length) return;
    const tw = sum(ids, (id) => line.cats[id]) || ids.length, u = stepFor(amt);
    let given = 0;
    const big = ids.reduce((a, b) => (line.cats[b] > line.cats[a] ? b : a), ids[0]);
    ids.forEach((id) => { if (id === big) return; const v = Math.round((amt * (line.cats[id] || 1)) / tw / u) * u; into[id] = (into[id] || 0) + v; given += v; });
    into[big] = (into[big] || 0) + Math.max(0, amt - given);
  }
  // The money a month's split works from: expected pay for steady income (or more, if more came in), otherwise what has arrived.
  function splitBase(m, bk = S.book) {
    const got = sum(bookTx(bk).filter((t) => t.kind === "in" && !t.start && t.date.startsWith(m)), (t) => t.amt);
    return S.regular[bk] ? Math.max(num(S.expected[bk]), got) : got;
  }
  function splitAmounts(sp, base) {
    const out = {}, u = stepFor(base);
    let used = 0;
    const anchor = sp.lines.find((l) => l.anchor) || sp.lines.reduce((a, b) => (b.pct > a.pct ? b : a), sp.lines[0]);
    sp.lines.forEach((l) => { if (l === anchor) return; const v = (base * l.pct) / 100 / u; const a = (l.exact ? Math.ceil(v - 0.01) : Math.round(v)) * u; out[l.id] = a; used += a; });
    out[anchor.id] = Math.max(0, Math.round(base) - used);
    return out;
  }
  // Fill month m's plan from the split. Returns true if anything changed.
  function applySplit(m, bk = S.book) {
    const sp = splitOf(bk);
    if (!sp || m < sp.since || m < thisMonth()) return false;
    const amounts = splitAmounts(sp, splitBase(m, bk));
    const want = {};
    sp.lines.forEach((l) => shareLine(l, amounts[l.id] || 0, want));
    Object.entries((sp.extra || {})[m] || {}).forEach(([id, a]) => { want[id] = (want[id] || 0) + num(a); });
    const managed = new Set(sp.lines.flatMap((l) => Object.keys(l.cats || {})));
    S.plans[bk] = S.plans[bk] || {};
    const p = S.plans[bk][m] || {};
    let changed = false;
    managed.forEach((id) => {
      const v = Math.round(want[id] || 0);
      if ((num(p[id]) || 0) !== v) { changed = true; if (v) p[id] = v; else delete p[id]; }
    });
    if (changed) S.plans[bk][m] = p;
    return changed;
  }
  const managedBySplit = (catId) => { const sp = splitOf(); return !!sp && sp.lines.some((l) => l.cats && catId in l.cats); };

  // What a line keeps when the split is saved.
  const keepLine = ({ id, key, ic, name, hint, sec, pct, lo, hi, goal, way, order, tgt, rate, coverMonths, exact, trimmed, anchor: a, cats }) => ({ id, key, ic, name, hint, sec, pct, lo, hi, goal, way, order, tgt, rate, coverMonths, exact, trimmed, anchor: !!a, cats });
  // Make sure a line has a category to put its money in.
  function ensureCat(bk, l) {
    const mine = S.cats.filter((c) => l.cats && c.id in l.cats);
    if (mine.length) {
      const c = mine[0];
      if (mine.length === 1 && OLD_LINES.test(c.name)) { c.name = l.name; c.group = l.group || c.group; }
      if (l.group === "Pots") mine.forEach((x) => { if (/^(savings and goals|investments)$/i.test(x.group)) x.group = "Pots"; }); // the money guide counts pots together
      if (l.goal && l.asked && !l.auto && mine.length === 1) ["target", "due", "every", "coverMonths"].forEach((f) => { if (l[f]) c[f] = l[f]; });
      return;
    }
    const c = { id: uid(), book: bk, group: l.group || "Other", name: l.name, type: l.type || "spend" };
    if (l.ownerPay) c.ownerPay = true;
    if (l.variable) c.variable = true;
    if (l.target) c.target = l.target;
    if (l.due) c.due = l.due;
    if (l.every) { c.every = l.every; if (!c.due) c.due = addMonths(thisMonth(), l.every); }
    if (l.coverMonths) c.coverMonths = l.coverMonths;
    S.cats.push(c);
    l.cats = { [c.id]: 1 };
  }
  // Plan money left on a category no line uses any more would be counted twice.
  function clearUnmanaged(bk, sp) {
    const managed = new Set(sp.lines.flatMap((l) => Object.keys(l.cats || {})));
    Object.keys(S.plans[bk] || {}).filter((m) => m >= thisMonth()).forEach((m) => Object.keys(S.plans[bk][m]).forEach((id) => { if (!managed.has(id)) delete S.plans[bk][m][id]; }));
  }
  // Switch the split on for a budget. Existing categories and their history stay.
  function startSplit(bk, lines, goals = {}, about = {}) {
    S.split = S.split || {};
    const plans = S.plans[bk] || {};
    const plan = plans[thisMonth()] || plans[addMonths(thisMonth(), -1)] || {};
    lines.forEach((l) => { l.cats = Object.fromEntries((l.catIds || []).map((id) => [id, Math.max(1, num(plan[id]))])); ensureCat(bk, l); });
    const sp = S.split[bk] = { v: 2, on: true, since: thisMonth(), stepAt: thisMonth(), goals, about, lines: lines.map(keepLine), extra: {} };
    clearUnmanaged(bk, sp);
  }
  // Suggest for a budget that already exists, using its categories and what's really spent.
  function suggestFor(goals, about) {
    const kind = book().kind === "business" ? "business" : "personal", bk = S.book;
    const income = splitBase(thisMonth()) || num(S.expected[bk]) || Math.round(avgIncome(thisMonth(), 3));
    const avg = Object.fromEntries(avgSpend(thisMonth(), 3).map((x) => [x.cat, x.avg]));
    const plans = S.plans[bk] || {}, plan = plans[thisMonth()] || plans[addMonths(thisMonth(), -1)] || {};
    return { income, lines: suggestSplit(kind, goals, income, { about, c: cur(), regular: S.regular[bk], cats: bookCats(), prev: S.split && S.split[bk], amtOf: (id, planned) => avg[id] || (planned ? num(plan[id]) : 0) }) };
  }

  // What a line says under its name: how it's doing against the usual range, or when the goal is reached.
  function lineNote(l, amt, c, needAmt) {
    if (l.goal || l.tgt) {
      const target = l.coverMonths ? needAmt * l.coverMonths : l.tgt;
      if (l.key === "debt" || l.key === "loan") {
        const d = debtTime(l.tgt, amt, l.rate);
        const how = l.order === "small" ? "smallest debt first" : l.order === "rate" ? "highest interest first" : "";
        if (d && d.never) return ["high", "This doesn't cover the interest yet"];
        return ["", [d ? `Cleared in about ${spanText(d.n)}` : "Every month until it's cleared", how].filter(Boolean).join(" · ")];
      }
      if (target > 0 && amt > 0) {
        const n = Math.max(1, Math.ceil((target - 1) / amt));
        const t = l.coverMonths ? `${coverText(l.coverMonths)} of ${l.key === "buffer" ? "running costs" : "basics"}` : money(target, c);
        if (n > 72) return ["", `Working towards ${t.charAt(0).toLowerCase() + t.slice(1)}. Raise it when you can`];
        return [l.trimmed ? "high" : "", `${t} in about ${spanText(n)}${l.trimmed ? " (slowed to fit your income)" : ""}`];
      }
      return ["", l.hint || "Every month"];
    }
    if (l.lo && l.hi) {
      const st = l.pct < l.lo - 0.01 && secOf(l) !== "wants" ? "low" : l.pct > l.hi + 0.01 ? "high" : "";
      return [st, `Usual ${l.lo}–${pctText(l.hi)}${st === "low" ? " · on the low side" : st === "high" ? " · above usual" : ""}`];
    }
    return ["", l.hint || ""];
  }

  // The health check: the budgeting rules most guides agree on, tested against this split.
  function splitChecks(kind, lines, o) {
    const by = (...k) => sum(lines.filter((l) => k.includes(secOf(l))), (l) => l.pct);
    const p = (k) => sum(lines.filter((l) => l.key === k), (l) => l.pct);
    const out = [];
    const add = (ok, t, d) => out.push([ok, t, d]);
    const total = totalPct(lines);
    add(Math.abs(total - 100) < 0.1, "Every bit of your money has a job", Math.abs(total - 100) < 0.1 ? "Nothing is left floating, so nothing disappears." : total < 100 ? `${pctText(100 - total)} still has no job.` : `You've shared out ${pctText(total - 100)} more than you have.`);
    if (kind === "business") {
      const real = Math.max(1, 100 - by("cos")), R = (v) => (v / real) * 100;
      add(real >= 25, "Enough left after stock", `${pctText(real)} of sales is left after making and selling.${real < 25 ? " That's thin: check your prices and suppliers." : ""}`);
      add(p("profit") > 0, "Profit comes out first", p("profit") > 0 ? `${pctText(R(p("profit")))} of what's left after stock. ${R(p("profit")) < 5 ? "Raise it a point or two every 3 months, towards 5–10%." : "5–10% is a healthy target."}` : "Take even 1% first, then raise it every 3 months.");
      add(p("owner") > 0, "You get paid", p("owner") > 0 ? "A set amount, so you don't dip into the till." : "Give yourself a set amount, however small.");
      add(p("tax") > 0, "Tax is set aside", p("tax") > 0 ? "Keep it apart: it was never yours to spend. A tax adviser can confirm what applies to you." : "Put a little aside from every sale.");
      add(R(by("run")) <= 55, "Running costs are under control", `${pctText(R(by("run")))} of what's left after stock. 30–55% is usual.`);
      if (p("wages")) add(R(p("wages")) <= 40, "Wages you can carry", `${pctText(p("wages"))} of sales.`);
      add(p("buffer") > 0, "A cash buffer", p("buffer") > 0 ? "Many small businesses hold less than a month of cash. Aim for 3 months of running costs." : "Slow months come. Keep something aside.");
      if (p("shoprent")) add(p("shoprent") <= 12, "Rent the shop can pay for", `${pctText(p("shoprent"))} of sales. About 5–12% is common for shops.`);
      return out;
    }
    const save = by("save"), needs = by("needs", "home"), debt = by("debt"), wants = by("wants"), rent = p("rent"), ng = isNg(o.c);
    add(save + debt >= 10, "Pay yourself first", save >= 20 ? `${pctText(save)} is saved before you spend. Excellent.` : save + debt >= 10 ? `${pctText(save)} saved${debt ? ` and ${pctText(debt)} on debt` : ""}. 20% is the classic target; add 1% every few months.` : `${pctText(save)} saved. Start here, and add 1% every few months until you reach 10%, then 20%.`);
    add(p("emergency") > 0, "An emergency fund", p("emergency") > 0 ? "First two weeks of basics, then 3 to 6 months. Go for 6 or more if your income moves or people depend on you." : "Even a small cushion stops one surprise becoming a debt.");
    add(needs <= 70, "Basics leave you room", needs <= 60 ? `${pctText(needs)} on basics, home and family. Comfortable.` : needs <= 70 ? `${pctText(needs)} on basics, home and family. Normal when costs are high; 50% is the textbook figure.` : `${pctText(needs)} on basics, home and family. Tight: a cheaper big cost, or more income, will help more than small cuts.`);
    if (rent) add(rent <= 30.5 || (!ng && rent <= 35.5), "Housing you can afford", `${pctText(rent)}. Try to keep it to about 30% or less.`);
    if (debt) {
      add(debt + (ng ? 0 : rent) <= 36.5, "Debt you can carry", `${pctText(debt)} of your income. ${debt > 10 ? "Above 10% is heavy, unless you've chosen to clear it fast." : "10% or less is a common limit, not counting a mortgage."}`);
      const rate = Math.max(0, ...lines.filter((l) => l.key === "debt").map((l) => num(l.rate)));
      if (p("invest")) add(!(rate >= 15 && p("invest") > debt), "Costly debt before investing", rate >= 15 && p("invest") > debt ? `Your debt costs ${rate}% a year. Clearing it is a sure win; investing isn't. Move some of the investing here first.` : "Clear anything expensive first, then put that money into growing.");
    }
    if (p("invest") || p("retire")) add(p("emergency") > 0, "A cushion before investing", "So you never have to sell at a bad time. Money you need within 3 years is better in savings.");
    add(lines.some((l) => ["fest", "carcare", "school"].includes(l.key) || (l.key === "rent" && ng)), "Big yearly costs, saved monthly", "Rent, fees, repairs and December are never surprises. A little each month beats borrowing at the deadline.");
    add(wants >= 3 && wants <= 30, "Some fun, kept in check", wants < 3 ? "Leave yourself a little, or the plan won't last." : `${pctText(wants)} for fun, wants and giving. ${wants <= 30 ? "Up to 30% is the usual limit." : "30% is the usual limit."}`);
    add(p("cover") > 0 || p("health") >= 3, "Protected if something goes wrong", p("cover") > 0 ? "Cover stops one bill wiping out your savings." : p("health") >= 3 ? "You have health money. If people depend on you, look at health and life cover too." : "Put something towards health, or health cover.");
    if (p("support") > 0) add(p("support") <= 15, "Helping family without sinking", `${pctText(p("support"))}. A set amount you can keep up helps longer than giving whatever is left.`);
    if (!o.regular) add(true, "Your income moves, so plan on a low month", "Use a month you can count on, not your best one. In good months, send the extra to your cushion and goals first.");
    return out;
  }
  const RULES = {
    personal: [
      ["Basics first", "Food, transport, home, health. We start from what people with a similar income really spend."],
      ["Then a small cushion", "Two weeks to a month of basics, before anything fancy."],
      ["Then costly debt", "Highest interest first saves the most. Smallest first gives quick wins. Pick the one you'll stick to."],
      ["Then a full emergency fund", "3 to 6 months of basics; more if your income moves."],
      ["Then grow it", "Invest and save for the future, once the steps above are in place."],
      ["Fun gives way first", "If your goals don't fit, we trim fun first, then ease the basics, then slow the goals."],
      ["Raise it slowly", "Every 3 months we'll ask if you can save 1% more. Small steps last."],
    ],
    business: [
      ["Cost of sales first", "Stock and delivery come straight out of sales. Everything else shares what's left."],
      ["Profit before spending", "Take a slice for profit first, then run the business on the rest."],
      ["Pay yourself properly", "A set wage, in your own account."],
      ["Tax is never yours", "Set it aside the day you're paid."],
      ["Keep a buffer", "One month of running costs, then three."],
      ["Move slowly", "Change your shares by 1 or 2 points every 3 months, not all at once."],
    ],
  };
  const rulesHtml = (kind) => `<details class="bchecks"><summary>How we worked this out</summary><ol class="brules">${RULES[kind].map(([t, d]) => `<li><b>${t}</b><span>${d}</span></li>`).join("")}</ol><p class="bsmall bmuted">${kind === "business" ? "Shares start from common small-business guides and adjust to your answers." : "Shares start from national household spending surveys and common money guides, then adjust to your income and answers."} They're a starting point, so change anything. General guidance to help you budget, not regulated financial advice.</p></details>`;
  function checksHtml(kind, lines, o, open) {
    const list = splitChecks(kind, lines, o), good = list.filter((x) => x[0]).length;
    return `<details class="bchecks" ${open ? "open" : ""}><summary>Budget health check: <b>${good} of ${list.length}</b> ${good === list.length ? "✓" : "good"}</summary><ul>${list.sort((a, b) => a[0] - b[0]).map(([ok, t, d]) => `<li class="${ok ? "is-ok" : "is-look"}"><span aria-hidden="true">${ok ? "✓" : "!"}</span><div><b>${t}</b><small>${d}</small></div></li>`).join("")}</ul></details>`;
  }

  // ----- The split editor: every category with its own share, grouped, always adding up to 100% -----
  // o: { kind, base, c, regular }. Only the line you touch moves; what's left over (or too much) is shown until it's shared.
  function splitEditorHtml() { return `<div class="bsplit2" data-splitter></div>`; }
  function wireSplitEditor(root, lines, o) {
    const box = root.querySelector("[data-splitter]");
    const { kind, base, c } = o;
    const touched = new Set();
    const start = lines.map((l) => ({ ...l }));
    let shape = "";
    const amtOf = (l) => { const u = stepFor(base); return Math.round((base * l.pct) / 100 / u) * u; };
    const needAmt = () => (base * sum(lines.filter((l) => (kind === "business" ? secOf(l) === "run" : ["needs", "home", "debt"].includes(secOf(l)))), (l) => l.pct)) / 100;
    const cap = (l) => Math.min(100, Math.max(10, Math.ceil((l.hi || 0) * 1.8), Math.ceil(l.pct * 1.6)));
    const statusHtml = () => {
      const d = 100 - totalPct(lines);
      if (Math.abs(d) < 0.05) return `<p class="bsum bsum--ok"><b>100% shared out ✓</b><span>Every ${c === "NGN" ? "₦aira" : "bit"} has a job.</span></p>`;
      return `<p class="bsum ${d < 0 ? "bsum--over" : "bsum--left"}"><b>${d > 0 ? `${pctText(d)}${base > 0 ? ` (${money((base * d) / 100, c)})` : ""} still to share` : `${pctText(-d)}${base > 0 ? ` (${money((base * -d) / 100, c)})` : ""} too much`}</b><button type="button" class="bbtn bbtn--sm bbtn--neon" data-balance>${d > 0 ? "Share it for me" : "Fix it for me"}</button></p>`;
    };
    const rowHtml = (l) => {
      const [st, note] = lineNote(l, amtOf(l), c, needAmt());
      return `<li data-line="${l.id}">
        <span class="bcat__ic" aria-hidden="true">${l.ic || "•"}</span>
        <span class="bcat__name"><b>${esc(l.name)}</b><small data-note class="${st ? "is-" + st : ""}">${esc(note)}</small></span>
        <span class="bcat__pct" data-pct>${pctText(l.pct)}</span>
        ${base > 0 ? `<input class="bcat__amt" data-amt inputmode="decimal" value="${money(amtOf(l), c)}" aria-label="${esc(l.name)}: amount a month">` : `<span class="bcat__amt"></span>`}
        <input type="range" class="bcat__slide" min="0" max="${cap(l)}" step="0.5" value="${l.pct}" data-slide aria-label="${esc(l.name)}: share of your income" style="--c:${{ save: "#008F4C", wants: "#B86E00", owner: "#B86E00" }[secOf(l)] || secColor(kind, secOf(l))}">
        <button type="button" class="bcat__x" data-drop aria-label="Remove ${esc(l.name)}">×</button>
      </li>`;
    };
    const secs = () => SECS[kind].map(([k, name, color]) => ({ k, name, color, ls: lines.filter((l) => secOf(l) === k) }));
    const spare = () => everydayLines(kind, { ...withAbout(kind, o.about, c), ...(kind === "business" ? { place: "shop", staff: (o.about || {}).staff === "2" ? "2" : "1", extras: ["delivery", "marketing", "cover", "learn"] } : { move: "car", give: "little", extras: ["kids", "support", "cover", "subs", "ajo", "learn"] }) }, base, c).lines.filter((e) => !lines.some((l) => l.key === e.key));
    const barHtml = () => secs().map((s) => `<i style="width:${Math.min(100, sum(s.ls, (l) => l.pct))}%;background:${s.color}"></i>`).join("");
    const checks = () => { const open = box.querySelector("[data-checks] details"); return checksHtml(kind, lines, { c, regular: o.regular !== false }, open ? open.open : false); };
    // Numbers only, so a slider keeps moving smoothly under your finger.
    const paint = (skip) => {
      box.querySelector("[data-bar]").innerHTML = barHtml();
      box.querySelector("[data-status]").innerHTML = statusHtml();
      box.querySelector("[data-checks]").innerHTML = checks();
      secs().forEach((s) => { const h = box.querySelector(`[data-sec="${s.k}"]`); if (h) h.innerHTML = secTotal(s); });
      lines.forEach((l) => {
        const li = box.querySelector(`[data-line="${l.id}"]`); if (!li) return;
        const [st, note] = lineNote(l, amtOf(l), c, needAmt());
        li.querySelector("[data-pct]").textContent = pctText(l.pct);
        const n = li.querySelector("[data-note]"); n.textContent = note; n.className = st ? "is-" + st : "";
        const a = li.querySelector("[data-amt]"); if (a && a !== skip) a.value = money(amtOf(l), c);
        const r = li.querySelector("[data-slide]"); if (r !== skip) { r.max = Math.max(Number(r.max), Math.ceil(l.pct)); r.value = l.pct; }
      });
    };
    const secTotal = (s) => { const p = sum(s.ls, (l) => l.pct); return `<b>${pctText(p)}</b>${base > 0 ? ` <span>${money(Math.round((base * p) / 100 / stepFor(base)) * stepFor(base), c)}</span>` : ""}`; };
    const draw = () => {
      const more = spare();
      box.innerHTML = `
        <div class="bshape" role="group" aria-label="Shape of the whole plan">${SHAPES[kind].map(([k, t]) => `<button type="button" class="bchip ${shape === k ? "is-on" : ""}" data-shape="${k}" aria-pressed="${shape === k}">${t}</button>`).join("")}</div>
        <div class="bsplit__bar" data-bar aria-hidden="true">${barHtml()}</div>
        <div class="bgrps">${secs().filter((s) => s.ls.length).map((s) => `<section class="bgrp"><header><span class="bsplit__dot" style="background:${s.color}" aria-hidden="true"></span><h4>${s.name}</h4><p data-sec="${s.k}">${secTotal(s)}</p></header><ul>${s.ls.map(rowHtml).join("")}</ul></section>`).join("")}</div>
        <div class="baddcat"><label>Something missing? <select data-addcat><option value="">+ Add a category…</option>${more.map((e) => `<option value="${e.key}">${e.ic} ${esc(e.name)}</option>`).join("")}<option value="own">✏️ My own…</option></select></label><span data-own hidden><input data-ownname placeholder="Name it, e.g. Gym" maxlength="60" aria-label="Name of your category"><button type="button" class="bbtn bbtn--sm" data-ownadd>Add</button></span></div>
        <div data-status class="bstatus" aria-live="polite">${statusHtml()}</div>
        <div data-checks>${checks()}</div>
        ${rulesHtml(kind)}`;
    };
    const lineOf = (el) => lines.find((l) => l.id === el.closest("[data-line]").dataset.line);
    const addLine = (e) => {
      const l = { id: uid(), ...e, pct: Math.max(1, half(e.w || 2)) };
      delete l.w; delete l.cls;
      if (kind === "personal" && l.sec === "save") l.goal = false;
      const rx = kind === "business" ? SPLIT_RX_BIZ : SPLIT_RX;
      const used = new Set(lines.flatMap((x) => [...(x.catIds || []), ...Object.keys(x.cats || {})]));
      if (S && o.cats) { const c0 = o.cats.find((x) => !used.has(x.id) && (x.name.toLowerCase() === l.name.toLowerCase() || (rx[l.key] && rx[l.key].test(x.name)))); if (c0) l.catIds = [c0.id]; }
      let at = -1; lines.forEach((x, i) => { if (secOf(x) === l.sec) at = i; });
      lines.splice(at < 0 ? lines.length : at + 1, 0, l);
      touched.add(l.id); balanceSplit(lines, touched); draw();
      const li = box.querySelector(`[data-line="${l.id}"]`); if (li) { li.classList.add("is-new"); li.scrollIntoView({ behavior: "smooth", block: "center" }); }
    };
    box.addEventListener("input", (e) => {
      if (!e.target.matches("[data-slide]")) return;
      const l = lineOf(e.target); l.pct = Number(e.target.value); l.exact = false; l.trimmed = false; touched.add(l.id); paint(e.target);
    });
    box.addEventListener("focusin", (e) => { if (e.target.matches("[data-amt]")) { e.target.value = String(amtOf(lineOf(e.target)) || ""); e.target.select(); } });
    box.addEventListener("focusout", (e) => { if (e.target.matches("[data-amt]")) e.target.value = money(amtOf(lineOf(e.target)), c); });
    box.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.matches("[data-amt],[data-ownname]")) { e.preventDefault(); if (e.target.matches("[data-ownname]")) box.querySelector("[data-ownadd]").click(); else e.target.blur(); } });
    box.addEventListener("change", (e) => {
      if (e.target.matches("[data-amt]")) {
        const l = lineOf(e.target), v = Math.max(0, num(e.target.value));
        if (v === amtOf(l)) return;
        l.pct = +Math.min(100, (v / base) * 100).toFixed(4); l.exact = true; l.trimmed = false; touched.add(l.id); paint();
      }
      if (e.target.matches("[data-addcat]")) {
        const v = e.target.value; if (!v) return;
        if (v === "own") { const s = box.querySelector("[data-own]"); s.hidden = false; s.querySelector("input").focus(); return; }
        addLine(spare().find((x) => x.key === v));
      }
    });
    box.addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return;
      if (b.hasAttribute("data-balance")) { balanceSplit(lines, touched); paint(); }
      else if (b.hasAttribute("data-drop")) { const l = lineOf(b); if (lines.length < 3) return; lines.splice(lines.indexOf(l), 1); draw(); }
      else if (b.dataset.shape !== undefined) { shape = b.dataset.shape; touched.clear(); lines.forEach((l) => { const s = start.find((x) => x.id === l.id); if (s) { l.pct = s.pct; l.exact = s.exact; l.trimmed = s.trimmed; } }); if (shape) reshape(kind, lines, shape); else balanceSplit(lines); draw(); }
      else if (b.hasAttribute("data-ownadd")) {
        const n = box.querySelector("[data-ownname]").value.trim(); if (!n) return;
        addLine({ key: "own:" + uid(), ic: "•", name: n, hint: "", sec: kind === "business" ? "run" : "wants", group: kind === "business" ? "Running costs" : "Wants", type: "spend", w: 2 });
      }
    });
    draw();
    // Called before saving: whatever is left over or too much gets evened out.
    return { finish: () => { const off = Math.abs(100 - totalPct(lines)) > 0.05; balanceSplit(lines, touched); if (!lines.some((l) => l.anchor) && lines.length) lines.reduce((a, b) => (b.pct > a.pct ? b : a), lines[0]).anchor = true; return off; } };
  }

  // ----- About you: a few taps that decide which categories you get -----
  function aboutHtml(kind, about, c) {
    const A = withAbout(kind, about, c), ng = isNg(c);
    const pick = (name, q, list) => `<div class="bf">${q}<div class="bpick">${list.map(([v, ic, t]) => `<label class="bpick__o"><input type="radio" name="ab-${name}" value="${v}" ${A[name] === v ? "checked" : ""}><span>${ic} ${t}</span></label>`).join("")}</div></div>`;
    const many = (q, list) => `<div class="bf">${q}<div class="bpick">${list.map(([v, ic, t]) => `<label class="bpick__o"><input type="checkbox" name="ab-extras" value="${v}" ${(A.extras || []).includes(v) ? "checked" : ""}><span>${ic} ${t}</span></label>`).join("")}</div></div>`;
    if (kind === "business") return pick("type", "What does the business do?", [["goods", "🛍️", "Sells goods in person"], ["online", "📱", "Sells online"], ["food", "🍲", "Food and drinks"], ["make", "🧵", "Makes things"], ["service", "🛠️", "Services"]])
      + pick("place", "Where does it run from?", [["shop", "🏪", "A rented place"], ["home", "🏠", "Home, or my own place"]])
      + pick("staff", "Who works in it?", [["0", "🙋", "Just me"], ["1", "👥", "Me and 1 to 5 people"], ["2", "🏢", "6 people or more"]])
      + many("Does it pay for any of these?", [["delivery", "🛵", "Packaging or delivery"], ["marketing", "📣", "Marketing"], ["cover", "🛡️", "Insurance"], ["learn", "📚", "Training or advice"]]);
    return pick("home", "Where do you live?", [["rent", "🔑", "I pay rent"], ["own", "🏡", ng ? "My own home" : "My own home or a mortgage"], ["family", "👪", "With family, no rent"]])
      + pick("people", "How many people depend on your money?", [["0", "🙋", "Just me"], ["1", "👫", "1 or 2"], ["3", "👨‍👩‍👧‍👦", "3 or more"]])
      + pick("move", "How do you get around?", [["public", "🚌", "Bus, taxi, rides"], ["car", "🚗", "My own car"], ["near", "🚶", "I don't go far"]])
      + many("Do you pay for any of these?", [["kids", "🧒", "Children"], ["support", "🤝", "Helping family"], ["cover", "🛡️", ng ? "HMO or insurance" : "Insurance"], ["subs", "📺", "TV and subscriptions"], ...(ng ? [["ajo", "👥", "Ajo / esusu"]] : []), ["learn", "📚", "Courses"]])
      + pick("give", "Do you give to church, mosque or charity?", [["none", "–", "Not now"], ["little", "🙏", "A little"], ["tenth", "🔟", "A tenth"]]);
  }
  function readAbout(root) {
    const a = { extras: [...root.querySelectorAll("[name=ab-extras]:checked")].map((i) => i.value) };
    root.querySelectorAll("input[type=radio][name^=ab-]:checked").forEach((i) => { a[i.name.slice(3)] = i.value; });
    return a;
  }

  // ----- Goals, each with four approaches from conservative to aggressive -----
  function goalsHtml(kind, goals = {}, c = "NGN") {
    const sym = SYM[c] || "", ng = isNg(c);
    const v = (k, f) => esc(goals[k] && goals[k][f] ? goals[k][f] : "");
    const inp = (k, f, label, ph) => `<label class="bf bgoal__f">${label}<input name="${k}-${f}" ${f === "by" ? 'type="month"' : f === "what" ? "" : 'inputmode="decimal"'} placeholder="${ph}" value="${v(k, f)}"></label>`;
    const sel = (k, f, label, list, d) => `<label class="bf bgoal__f">${label}<select name="${k}-${f}">${list.map(([x, t]) => `<option value="${x}" ${(goals[k] && goals[k][f] ? goals[k][f] : d) === x ? "selected" : ""}>${t}</option>`).join("")}</select></label>`;
    const field = (k, f) => ({
      what: () => inp(k, f, "What is it?", kind === "business" ? "A generator, a delivery bike…" : "A car, a wedding, a phone…"),
      amount: () => inp(k, f, "How much?", sym + "0"),
      by: () => inp(k, f, "By when?", ""),
      per: () => sel(k, f, "That's for", k === "rent" ? [["year", "A year"], ["half", "6 months"], ["month", "A month"]] : [["term", "A term"], ["year", "A year"], ["month", "A month"]], k === "rent" ? (ng ? "year" : "month") : "term"),
      owe: () => inp(k, f, "How much is left to pay?", sym + "0"),
      monthly: () => inp(k, f, k === "owner" ? "How much each month?" : "What must you pay monthly?", sym + "0"),
      rate: () => inp(k, f, "Interest a year (%)", "e.g. 30"),
      order: () => sel(k, f, "More than one debt?", [["", "Just one"], ["rate", "Highest interest first (saves most)"], ["small", "Smallest first (quick wins)"]], ""),
    }[f])();
    return `<p class="bpickme"><span>Not sure what to pick?</span> <button type="button" class="bbtn bbtn--sm bbtn--ink" data-pickme>Choose a safe start for me</button></p><div class="bgoals">${SPLIT_GOALS[kind].map(([k, ic, t, s, list]) => `<div class="bgoal ${goals[k] ? "is-on" : ""}" data-goal="${k}">
      <label class="bgoal__pick"><input type="checkbox" name="goal" value="${k}" ${goals[k] ? "checked" : ""}><span class="bgoal__ic" aria-hidden="true">${ic}</span><span><b>${t}</b><small>${s}</small></span></label>
      ${list.length ? `<div class="bgoal__more">${list.map((f) => field(k, f)).join("")}</div>` : ""}
      ${k === "track" ? "" : `<div class="bways" data-ways="${k}"></div>`}
    </div>`).join("")}</div>`;
  }
  // o: { kind, income, c, about, regular }
  function wireGoals(root, o) {
    const x = goalCtx(o.kind, o);
    const chosen = {};
    (Object.entries(o.goals || {})).forEach(([k, g]) => { if (g && g.way) chosen[k] = g.way; });
    root._ways = chosen;
    const flipGoals = (f) => { const g = root.querySelector(".bgoals"); if (M() && g) M().flip(g, f); else f(); };
    const paint = () => {
      const goals = readGoals(root), keys = Object.keys(goals).filter((k) => k !== "track");
      const wayOf = (k) => { const ws = goalWays(k, goals[k], x); return ws.find((w) => w.id === (chosen[k] || defaultWay(ws, x, keys.length))) || ws[1]; };
      keys.forEach((k) => {
        const box = root.querySelector(`[data-ways="${k}"]`), ws = goalWays(k, goals[k], x), on = wayOf(k);
        // The rest of the plan: other goals, the habits every plan gets, less the usual rent if the rent goal replaces it.
        const auto = o.kind === "business" ? { owner: 32, profit: 2, tax: 4, buffer: 3 } : { emergency: 3 };
        const others = sum(keys.filter((y) => y !== k), (y) => wayOf(y).pct) + sum(Object.keys(auto).filter((y) => !goals[y]), (y) => auto[y] * x.real) - (goals.rent && x.rentIn ? x.rentW : 0);
        const fit = (p) => (p + others <= x.easy + 1 ? ["ok", "Fits easily"] : p + others <= x.fun + 0.5 ? ["ok", o.kind === "business" ? "Fits" : "Fits, with less fun money"] : p + others <= x.most + 0.6 ? ["mid", "Tight"] : ["no", "Too much for now"]);
        box.innerHTML = `<p class="bways__t">How hard do you want to go?</p><div class="bways__g" role="radiogroup" aria-label="Approach">${ws.map((w) => {
          const [fc, ft] = fit(w.pct), amt = (x.income * w.pct) / 100, u = stepFor(x.income);
          const facts = [
            w.coverMonths ? `${coverText(w.coverMonths)}${w.n ? ` · full in about ${spanText(w.n)}` : ""}` : w.never ? "Doesn't cover the interest" : w.n && w.tgt ? `${k === "debt" || k === "loan" ? "Cleared in about" : "Ready in"} ${spanText(w.n)}` : "",
            w.saves > 0 ? `Saves ${money(w.saves, o.c)} in interest` : w.interest > 0 && w.id === "c" ? `Costs ${money(w.interest, o.c)} in interest` : "",
          ].filter(Boolean);
          return `<label class="bway ${w === on || w.id === on.id ? "is-on" : ""}"><input type="radio" name="way-${k}" value="${w.id}" ${w.id === on.id ? "checked" : ""}>
            <span class="bway__h"><span aria-hidden="true">${w.ic}</span> ${w.label}</span>
            <b class="bway__n">${x.income > 0 ? `${money(Math.ceil(amt / u) * u, o.c)}<small> a month</small>` : pctText(w.pct)}</b>
            <span class="bway__p">${pctText(w.pct)} of ${o.kind === "business" ? "sales" : "your income"}</span>
            ${facts.map((f) => `<span class="bway__f">${f}</span>`).join("")}
            <span class="bway__w">${w.why}</span>
            ${x.income > 0 ? `<span class="bway__fit is-${fc}">${ft}</span>` : ""}</label>`;
        }).join("")}</div>${k === "invest" || k === "retire" ? `<p class="bsmall bmuted">General examples, not investment advice. Use providers licensed where you live, and don't invest money you'll need within about 3 years.</p>` : k === "save" || k === "home" ? `<p class="bsmall bmuted">Needed within about 3 years? Keep it in savings or a money market fund. Shares can be down right when you need the money.</p>` : ""}`;
      });
    };
    root.addEventListener("change", (e) => {
      const t = e.target;
      if (t.name === "goal") {
        const off = (cb) => { cb.checked = false; cb.closest(".bgoal").classList.remove("is-on"); };
        const card = t.closest(".bgoal");
        flipGoals(() => {
          if (t.checked) root.querySelectorAll("input[name=goal]:checked").forEach((q) => { if (q !== t && (t.value === "track" || q.value === "track")) off(q); });
          card.classList.toggle("is-on", t.checked); paint();
        });
      } else if (/^way-/.test(t.name || "")) { chosen[t.name.slice(4)] = t.value; paint(); const again = root.querySelector(`input[name="${t.name}"][value="${t.value}"]`); if (again) again.focus({ preventScroll: true }); }
      else if (t.closest(".bgoal__more")) paint();
    });
    root.addEventListener("input", (e) => { if (e.target.closest(".bgoal__more")) paint(); });
    // A safe start: something for surprises (business: pay yourself, tax and a buffer), at the gentle pace.
    root.querySelector("[data-pickme]").addEventListener("click", () => {
      const want = o.kind === "business" ? ["owner", "tax", "buffer"] : ["emergency"];
      flipGoals(() => { root.querySelectorAll("input[name=goal]").forEach((q) => {
        if (q.value === "track") q.checked = false; else if (want.includes(q.value)) { q.checked = true; chosen[q.value] = "c"; }
        q.closest(".bgoal").classList.toggle("is-on", q.checked);
      }); paint(); });
      const first = root.querySelector(`.bgoal[data-goal="${want[0]}"]`);
      first.scrollIntoView({ behavior: "smooth", block: "center" });
      toast(o.kind === "business" ? "Picked: your pay, tax and a cash buffer, at a gentle pace." : "Picked: an emergency fund, at a gentle pace. It comes before every other goal.");
    });
    paint();
  }
  function readGoals(root) {
    const goals = {};
    root.querySelectorAll(".bgoal input[name=goal]:checked").forEach((cb) => {
      const k = cb.value, o = {};
      root.querySelectorAll(`.bgoal[data-goal="${k}"] .bgoal__more input, .bgoal[data-goal="${k}"] .bgoal__more select`).forEach((i) => { o[i.name.split("-")[1]] = i.value.trim(); });
      if (root._ways && root._ways[k]) o.way = root._ways[k];
      goals[k] = o;
    });
    return goals;
  }
  // What to say when the goals and the income don't match.
  function fitNote(lines, kind) {
    const slow = lines.filter((l) => l.trimmed);
    if (lines.tight) return `<p class="bnote bnote--warn"><b>This is more than your income can carry.</b> We kept food and other basics at the least we'd suggest, and cut back ${slow.length ? slow.map((l) => esc(l.name.toLowerCase())).join(", ") : "the rest"}. If a payment can't wait, look at a later date, a smaller amount, asking to pay in parts, or extra income.</p>`;
    if (slow.length) return `<p class="bnote">To fit your income, we slowed ${slow.map((l) => `<b>${esc(l.name)}</b>`).join(", ")} a little. ${kind === "business" ? "" : "Fun money is already trimmed. "}Change anything below.</p>`;
    return "";
  }

  const wireClose = () => sheet.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => sheet.close()));
  const bookKind = () => (book().kind === "business" ? "business" : "personal");

  // Change the split in place (Plan page, Settings).
  function openSplitEditor() {
    const sp = splitOf();
    if (!sp || sp.v !== 2) return openSplitSetup(sp && sp.goals);
    const kind = bookKind();
    const lines = sp.lines.map((l) => ({ ...l }));
    const base = splitBase(month) || num(S.expected[S.book]);
    sheet.innerHTML = `<div class="sheet__in bsplitx bsplitx--wide">
      <div class="sheet__top"><h2 id="sheetTitle">Change your split</h2><button class="sheet__x" type="button" data-close aria-label="Close">×</button></div>
      <p class="bmuted">Slide, or type an amount. Only the line you change moves. It applies from this month. ${base > 0 ? `Based on <b>${money(base)}</b>.` : ""}</p>
      <p class="bsmall bmuted">Something new to save for, or life has changed? <button type="button" class="blink" id="splitGoals">Change my goals</button> · <button type="button" class="blink" id="splitAbout">Change my answers</button></p>
      ${splitEditorHtml()}
      <div class="bbtns bsplitx__save"><button class="bbtn bbtn--neon" type="button" id="splitSave">Save my split</button><button class="bbtn" type="button" data-close>Cancel</button></div>
    </div>`;
    const ed = wireSplitEditor(sheet, lines, { kind, base, c: cur(), about: sp.about, regular: S.regular[S.book], cats: bookCats() });
    wireClose();
    sheet.querySelector("#splitSave").addEventListener("click", () => {
      const evened = ed.finish();
      lines.forEach((l) => { if (l.catIds && !l.cats) l.cats = Object.fromEntries(l.catIds.map((id) => [id, 1])); ensureCat(S.book, l); });
      sp.lines = lines.map(keepLine);
      clearUnmanaged(S.book, sp);
      applySplit(month); save(); sheet.close(); render();
      toast(evened ? "Saved. We evened it out to 100%." : "Saved. Your plan has been updated.");
    });
    sheet.querySelector("#splitGoals").addEventListener("click", () => openSplitSetup(sp.goals, sp.about, 2));
    sheet.querySelector("#splitAbout").addEventListener("click", () => openSplitSetup(sp.goals, sp.about));
    if (!sheet.open) sheet.showModal();
    sheet.scrollTop = 0;
  }

  // Set up (or redo) the split for the budget in front of you: about you, your goals, then the split.
  let splitShown = 0;
  function openSplitSetup(goals, about, step = 1) {
    const kind = bookKind(), c = cur();
    const sp0 = S.split && S.split[S.book];
    goals = goals || (sp0 && sp0.goals) || {};
    about = withAbout(kind, about || (sp0 && sp0.about), c);
    const income = splitBase(thisMonth()) || num(S.expected[S.book]) || Math.round(avgIncome(thisMonth(), 3));
    const head = (n, t) => `<div class="sheet__top"><div><span class="btour__n">Step ${n} of 3</span><h2 id="sheetTitle">${t}</h2></div><button class="sheet__x" type="button" data-close aria-label="Close">×</button></div>`;
    const show = () => {
      wireClose();
      if (!sheet.open) splitShown = 0;
      if (splitShown && splitShown !== step) sheet.firstElementChild.classList.add(step > splitShown ? "bgo-next" : "bgo-prev");
      splitShown = step;
      if (!sheet.open) sheet.showModal(); sheet.scrollTop = 0;
    };
    if (step === 1) {
      sheet.innerHTML = `<form class="sheet__in bsplitx bsplitx--wide" id="ssAbout" novalidate>${head(1, kind === "business" ? "Tell us about the business" : "Tell us a little about you")}
        <p class="bmuted">A few taps, so ${S.books.length > 1 ? `your <b>${esc(book().name)}</b> budget` : "your budget"} only has what you really pay for.</p>
        ${aboutHtml(kind, about, c)}
        <div class="bbtns"><button class="bbtn bbtn--neon" type="submit">Next: ${kind === "business" ? "goals" : "my goals"} →</button><button class="bbtn" type="button" data-close>Cancel</button></div></form>`;
      sheet.querySelector("#ssAbout").addEventListener("submit", (e) => { e.preventDefault(); openSplitSetup(goals, readAbout(sheet), 2); });
      return show();
    }
    if (step === 2) {
      sheet.innerHTML = `<form class="sheet__in bsplitx bsplitx--wide" id="ssGoals" novalidate>${head(2, kind === "business" ? "What should the business's money do?" : "What do you want your money to do?")}
        <p class="bmuted">Pick everything that fits, then choose how hard to go for each one.</p>
        ${goalsHtml(kind, goals, c)}
        <div class="bbtns"><button class="bbtn" type="button" id="ssBack">← Back</button><button class="bbtn bbtn--neon" type="submit">Show me the split →</button></div></form>`;
      const f = sheet.querySelector("#ssGoals");
      wireGoals(f, { kind, income, c, about, goals, regular: S.regular[S.book] });
      f.querySelector("#ssBack").addEventListener("click", () => openSplitSetup(readGoals(f), about, 1));
      f.addEventListener("submit", (e) => { e.preventDefault(); openSplitSetup(readGoals(f), about, 3); });
      return show();
    }
    const { lines, income: base } = suggestFor(goals, about);
    const had = bookCats().length > 0;
    sheet.innerHTML = `<div class="sheet__in bsplitx bsplitx--wide">${head(3, "Here's how we'll split it")}
      <p class="bmuted">${base > 0 ? `Every month, your <b>${money(base)}</b> is split like this.` : "Every time money comes in, it's split like this."} Slide any part, or type an amount.</p>
      ${splitHelp()}
      ${fitNote(lines, kind)}
      ${splitEditorHtml()}
      ${had ? `<p class="bsmall bmuted">Your categories and records stay${monthsTracked() ? ", and we've leaned towards what you really spend" : ""}. This month's plan amounts are replaced by the split.</p>` : ""}
      <div class="bbtns bsplitx__save"><button class="bbtn" type="button" id="ssBack">← Back</button><button class="bbtn bbtn--neon" type="button" id="ssUse">Use this plan ✓</button></div>
    </div>`;
    const ed = wireSplitEditor(sheet, lines, { kind, base, c, about, regular: S.regular[S.book], cats: bookCats() });
    sheet.querySelector("#ssBack").addEventListener("click", () => openSplitSetup(goals, about, 2));
    sheet.querySelector("#ssUse").addEventListener("click", () => {
      ed.finish();
      startSplit(S.book, lines, goals, about);
      applySplit(thisMonth());
      const rr = compute(thisMonth());
      if (rr.ready > 0) { splitExtra(rr.ready, thisMonth()); applySplit(thisMonth()); }
      S.justSet = "split";
      save(); sheet.close(); month = thisMonth(); view = "plan"; render();
      toast("Done. Your money is split, and new income will be split the same way.");
    });
    show();
  }

  // Every 3 months: save 1% more, taken from the biggest fun line (or business: from the biggest running cost).
  function stepUpPair() {
    const sp = splitOf(); if (!sp || sp.v !== 2) return null;
    const biz = bookKind() === "business";
    const to = sp.lines.find((l) => l.key === (biz ? "profit" : "emergency") ) || sp.lines.find((l) => secOf(l) === "save");
    const from = sp.lines.filter((l) => secOf(l) === (biz ? "run" : "wants") && l.pct >= 2 && !["wages", "shoprent"].includes(l.key)).sort((a, b) => b.pct - a.pct)[0];
    return to && from ? [from, to] : null;
  }
  function stepUp() {
    const sp = splitOf(), pair = stepUpPair(); if (!pair) return;
    pair[0].pct = +(pair[0].pct - 1).toFixed(4); pair[1].pct = +(pair[1].pct + 1).toFixed(4);
    sp.stepAt = thisMonth(); applySplit(thisMonth()); save(); render();
    toast(`Nice. ${pair[1].name} now gets 1% more.`);
  }

  // Start a brand-new budget on this device (after a clear warning).
  function startFresh() {
    if (!confirm("Start a fresh budget?\n\nThis erases the budget saved in this browser" + (S.books.length > 1 ? " (" + S.books.map((b) => b.name).join(" and ") + ")" : "") + ". Download a backup from Settings first if you want to keep it.")) return;
    try { localStorage.removeItem(KEY); } catch (e) { /* blocked */ }
    S = null; clearSetup(); Object.assign(START, START_NEW());
    view = "home"; render(); window.scrollTo({ top: app.offsetTop - 80 });
  }

  // Money nobody split yet (what they had before, a windfall) goes to savings, goals and debt, not everyday spending.
  function splitExtra(amt, m = month) {
    const sp = splitOf();
    if (!sp || !(amt > 0)) return;
    sp.extra = sp.extra || {};
    const x = sp.extra[m] = sp.extra[m] || {};
    let ls = sp.v === 2 ? sp.lines.filter((l) => l.pct > 0 && (["save", "debt"].includes(secOf(l)) || (l.goal && secOf(l) === "home") || l.key === "loan")) : [];
    if (!ls.length) ls = sp.lines;
    const t = sum(ls, (l) => l.pct) || 1;
    const a = splitAmounts({ lines: ls.map((l) => ({ ...l, exact: false, pct: (l.pct / t) * 100 })) }, amt);
    ls.forEach((l) => { const id = Object.keys(l.cats || {})[0]; if (id && a[l.id]) x[id] = (num(x[id]) || 0) + a[l.id]; });
  }
  // Simple or Detailed planning for this budget.
  function setMode(m) {
    S.split = S.split || {};
    const sp = S.split[S.book];
    if (m === "detailed") {
      if (sp) sp.on = false;
      save(); render();
      toast("Detailed planning is on. Type an amount for every line on Plan.");
      return;
    }
    if (sp && sp.lines && sp.lines.length) {
      sp.on = true; sp.since = thisMonth();
      applySplit(thisMonth()); save(); render();
      toast("Simple mode is on. Your income is split for you every month.");
      return;
    }
    openSplitSetup();
  }
  // The Plan page in Simple mode: every category in the split, with how much is left in each.
  function simplePlanCard(r) {
    const sp = splitOf(), kind = bookKind();
    const base = splitBase(month);
    const row = (l) => {
      const ids = Object.keys(l.cats || {}).filter((id) => r.rows[id]);
      const plan = sum(ids, (id) => r.rows[id].plan), carry = sum(ids, (id) => r.rows[id].carry);
      const spent = sum(ids, (id) => r.rows[id].spent), left = sum(ids, (id) => r.rows[id].avail);
      const have = plan + carry;
      const pct = have > 0 ? Math.min(100, (spent / have) * 100) : spent > 0 ? 100 : 0;
      const pot = ids.some((id) => (S.cats.find((c) => c.id === id) || {}).type === "pot");
      return { plan, left, html: `<li class="bsimple__row">
        <span class="bcat__ic" aria-hidden="true">${l.ic || `<i class="bsplit__dot" style="background:${secColor(kind, secOf(l))}"></i>`}</span>
        <span class="bcat__name"><b>${esc(l.name)}</b><small>${pctText(l.pct)} · ${money(plan)}${carry > 0 ? ` · ${money(carry)} rolled in` : ""}</small></span>
        <span class="bsimple__left ${left < 0 ? "is-neg" : ""}">${money(left)}<small>${left < 0 ? "over" : pot ? "saved" : "left"}</small></span>
        <span class="bsimple__bar" aria-hidden="true"><i class="${left < 0 ? "is-over" : pct > 85 ? "is-near" : ""}" style="width:${pct.toFixed(1)}%"></i></span>
      </li>` };
    };
    const secs = SECS[kind].map(([k, name, color]) => { const ls = sp.lines.filter((l) => secOf(l) === k); return { k, name, color, pct: sum(ls, (l) => l.pct), rows: ls.map(row) }; }).filter((s) => s.rows.length);
    const waiting = !base ? (S.regular[S.book] ? `Put your monthly income in <button type="button" class="blink" data-view="settings">Settings</button> and we'll split it for you.` : "Record money as it comes in, and we'll split it for you straight away.") : `${money(base)} ${S.regular[S.book] ? "a month" : "came in"}, split for you automatically.`;
    return `${sp.v !== 2 ? `<section class="bsplitlead bnoprint"><div><p class="kicker">New</p><h3>Give every category its own share</h3><p>Food, transport, power, health, giving and more, instead of one big “everyday needs”. Plus four approaches for each goal, from conservative to aggressive. Your records stay.</p></div><button class="bbtn bbtn--neon bbtn--lg" type="button" data-split-setup>Make my split detailed →</button></section>` : ""}
    <section class="bcard2 bsimple">
      <div class="bsimple__h">
        <div><p class="kicker">Simple mode</p><h3>How your money is split</h3><p class="bmuted">${waiting}</p></div>
        <button class="bbtn bbtn--sm" type="button" id="splitEdit">Change my split</button>
      </div>
      <div class="bsplit__bar" aria-hidden="true">${secs.map((s) => `<i style="width:${s.pct}%;background:${s.color}"></i>`).join("")}</div>
      <div class="bgrps">${secs.map((s) => `<section class="bgrp"><header><span class="bsplit__dot" style="background:${s.color}" aria-hidden="true"></span><h4>${s.name}</h4><p><b>${pctText(s.pct)}</b> <span>${money(sum(s.rows, (x) => x.plan))}</span></p></header><ul class="bsimple__rows">${s.rows.map((x) => x.html).join("")}</ul></section>`).join("")}</div>
      ${r.ready > 0 && month >= thisMonth() ? `<div class="bsimple__extra"><p><b>${money(r.ready)} isn't split yet.</b> Money you had before, or extra that came in. Best used on your savings and goals.</p><button class="bbtn bbtn--sm bbtn--neon" type="button" id="splitExtra">Put it there for me</button></div>` : ""}
      ${sp.v === 2 ? checksHtml(kind, sp.lines, { c: cur(), regular: S.regular[S.book] }) + rulesHtml(kind) : ""}
      <p class="bsimple__how">Each time you spend, tap <b>+ Add money</b> and pick what it was for. ${S.regular[S.book] ? "" : "New income is split the moment you record it."}</p>
      <p class="bsmall bmuted">Want to plan every line yourself? <button type="button" class="blink" data-mode="detailed">Switch to Detailed planning</button></p>
    </section>`;
  }
  // Home: "Your first steps" for new budgets. One thing at a time, ticked off as they go.
  function startSteps(r) {
    if (S.demo) return "";
    const outs = bookTx().filter((t) => t.kind === "out");
    const settled = new Set(outs.map((t) => t.date.slice(0, 7))).size > 1; // recorded in more than one month: already in the habit
    const days = new Set(outs.map((t) => t.date)).size;
    const simple = !!splitOf();
    const steps = [
      [num(S.expected[S.book]) > 0 || bookTx().some((t) => t.kind === "in" && !t.start), "Tell us what comes in", "Your salary, sales or anything else you're paid.", "add-in", "Add income"],
      [sum(Object.values(r.rows), (x) => x.plan) > 0, "Split your money", "We share it between food, rent, savings and the rest. One tap, and you can change any part.", "go:plan", "Split it for me"],
      [outs.length > 0, "Record one thing you bought", "Think of the last thing you paid for: a meal, transport, data. Put it in now, so you know how it feels.", "show-add", "Show me how"],
      [!!S.sawLeft, "See what you have left", "Before you spend, check how much is left for that thing. It takes a second.", "show-left", "Show me where"],
      [days >= 3, "Record on 3 different days", `You've done ${days} of 3. Do it as it happens, and by day three it's a habit.`, "add", "Add money"],
      [!!S.backupAt || syncOn(), "Keep a copy safe", "Turn on Backup and sync, so a lost phone or a cleared browser doesn't take your budget with it. It's free.", "sync", "Turn it on"],
    ];
    const doneN = steps.filter((x) => x[0]).length;
    const all = doneN === steps.length;
    if (all && settled) return "";
    // Folding it leaves the heading in place, so it's always one tap away. Once settled in, it starts folded.
    const shut = S.stepsHidden === undefined ? settled : !!S.stepsHidden;
    const next = steps.findIndex((x) => !x[0]);
    return `<section class="bpath ${shut ? "is-shut" : ""} ${all ? "is-all" : ""}" aria-label="Your first steps">
      <div class="bpath__h"><div><h3>Your first steps</h3><small>${doneN} of ${steps.length} done</small></div><button type="button" class="bpath__t" data-steps-x aria-expanded="${!shut}" aria-controls="stepsBody"><span>${shut ? "Show" : "Hide"}</span><i aria-hidden="true"></i></button></div>
      <div class="bpath__bar" aria-hidden="true"><i style="width:${(doneN / steps.length) * 100}%"></i></div>
      <div class="bpath__body" id="stepsBody" ${shut ? "inert" : ""}><div>${all ? "<p class=\"bpath__ok\"><b>🎉 You've got the hang of it.</b> Keep recording, and look at your plan once a week.</p>" : ""}
      <ol>${steps.map(([done, t, s, act, btn], i) => `<li class="${done ? "is-done" : i === next ? "is-next" : ""}"><span class="bpath__n" aria-hidden="true">${done ? "✓" : i + 1}</span><div><b>${t}${done ? '<span class="sr-only"> (done)</span>' : ""}</b>${i === next ? `<p>${s}</p><button type="button" class="bbtn bbtn--neon" data-do="${act}">${btn} →</button>` : i === 1 && done && simple ? "<small>Done for you</small>" : ""}</div></li>`).join("")}</ol>
      <p class="bpath__f">New to budgeting? <button type="button" class="blink" data-guidebook="top">Open the beginner's guide</button></p></div></div>
    </section>`;
  }

  // ----- Start / onboarding: 1 income, 2 about you, 3 goals and how hard to go, 4 your split -----
  let startShown = 0; // the setup step on screen, so the next one slides in from the right side
  // "Not sure?" help inside the setup steps.
  const incomeHelp = (biz) => `<details class="bhelp bhelp--in"><summary>How do I work this out?</summary><ol>${(biz
    ? ["Write down what customers paid you in each of the last 3 months.", "Add the three together and divide by 3.", "If sales go up and down a lot, use the lowest month. Planning low is safer."]
    : ["Use what lands in your account, after tax and other deductions.", "Add anything else you can count on: a side job, rent you collect, money from family.", "If it changes, think of the last 3 months and use the lowest one.", "Paid weekly? Multiply one week by 4."]).map((x) => `<li>${x}</li>`).join("")}</ol></details>`;
  const splitHelp = () => `<details class="bhelp bhelp--in"><summary>What am I looking at?</summary><ol><li>Each line is something you pay for, or save for. The <b>%</b> is its share of your money.</li><li>If a number looks wrong for you, slide it or type the amount you really spend.</li><li>The bar at the bottom tells you if you've shared out too much or too little. <b>Fix it for me</b> sorts it out.</li><li>Happy with it? Tap <b>Use this plan</b>. You can change it any time.</li></ol></details>`;
  function renderStart() {
    const c = START.currency || (window.XolvePricing && window.XolvePricing.currency) || "NGN";
    START.currency = c;
    const sym = SYM[c] || "";
    const kind = START.who === "business" ? "business" : "personal";
    const steps = `<ol class="bsteps" aria-label="Setting up">${["Income", kind === "business" ? "The business" : "About you", "Goals", "Your split"].map((t, i) => `<li class="${i + 1 === START.step ? "is-on" : i + 1 < START.step ? "is-done" : ""}"><span>${i + 1 < START.step ? "✓" : i + 1}</span>${t}</li>`).join("")}</ol>`;
    const dir = !startShown || startShown === START.step ? "" : START.step > startShown ? "bgo-next" : "bgo-prev";
    startShown = START.step;
    let body = "";
    if (START.step === 1) {
      body = `
        <h2>${NB ? "Let's set up your new budget" : `Welcome, ${firstName().replace(/\.$/, "")}. Let's set up your budget`}</h2>
        <p class="bmuted">${NB ? "The same four short steps as your first one. Your other budgets stay exactly as they are." : "Tell us what comes in, and we'll split it for you. A rough figure is fine; you can change everything later. Four short steps, about two minutes."}</p>
        ${NB ? "" : `<details class="bhelp bhelp--in"><summary>Never made a budget before? Read this first (20 seconds)</summary><p>A budget is a plan for your money, made <b>before</b> you spend it. You decide what's for food, what's for rent and what you're keeping. Then you check it before you buy things. That's all it is. You don't need to be good at maths; we do the sums.</p></details>`}
        <form class="bform" id="startForm" novalidate>
          ${NB ? `<label class="bf">What's it called?<input name="n" maxlength="40" autocomplete="off" placeholder="e.g. My shop, Wedding, Side hustle" value="${esc(START.name)}"></label><p class="bbad" id="nameErr" role="alert" hidden></p>` : ""}
          <div class="bf">Who is this budget for?
            <div class="bcards3 ${NB ? "bcards3--2" : ""}">
              ${[["personal", "Me and my household", NB ? "Home, family, a trip or an event" : "Salary, family, rent, school fees"], ["business", "My business", "Sales, stock, staff, shop rent"], ...(NB ? [] : [["both", "Both, kept apart", "Pay yourself from the business, properly"]])].map(([v, t, s]) => `<label class="bopt"><input type="radio" name="who" value="${v}" ${START.who === v ? "checked" : ""}><span><b>${t}</b><small>${s}</small></span></label>`).join("")}
            </div>
          </div>
          <label class="bf bf--big">${START.who === "business" ? "Roughly how much comes into the business each month?" : NB ? "How much goes into this budget each month?" : "How much do you earn in a month?"}
            <span class="bf__money"><select name="currency" aria-label="Currency" ${NB ? "disabled" : ""}>${(NB ? [c] : Object.keys(SYM)).map((k) => `<option value="${k}" ${k === c ? "selected" : ""}>${k} (${SYM[k]})</option>`).join("")}</select><input name="income" inputmode="decimal" placeholder="${sym}0" value="${esc(START.income)}" autocomplete="off"></span>
            <small>${START.who === "both" ? "Your own pay. Set up the business's money after." : START.who === "business" ? "Everything customers pay you, before costs." : NB ? "Only the money for this one. What's in your other budgets stays there." : "All of it together: salary, business, side hustles."}</small>
          </label>
          ${NB && START.who !== "business" ? "" : incomeHelp(START.who === "business")}
          <p class="bbad" id="incomeErr" hidden>Please put in roughly how much comes in each month, so we can split it for you.</p>
          <div class="bf">Is it about the same each month?
            <div class="bcards3 bcards3--2">
              <label class="bopt"><input type="radio" name="regular" value="1" ${START.regular === "1" ? "checked" : ""}><span><b>Yes, about the same</b><small>e.g. a salary. We'll plan the month before payday</small></span></label>
              <label class="bopt"><input type="radio" name="regular" value="0" ${START.regular === "0" ? "checked" : ""}><span><b>No, it changes</b><small>Put in a low month above, not your best one. We split money as it arrives</small></span></label>
            </div>
          </div>
          <label class="bf">${NB ? "Money you already have for this" : "Money you have right now"} <small class="bopt__opt">(optional)</small>
            <input name="start" inputmode="decimal" placeholder="${sym}0" value="${esc(START.start)}">
            <small>${NB ? "Leave out anything your other budgets already count." : "All your cash and bank accounts together."}</small>
          </label>
          <div class="bbtns">${NB ? '<button class="bbtn" type="button" data-nb-cancel>Cancel</button>' : ""}<button class="bbtn bbtn--neon bbtn--lg" type="submit">Next →</button></div>
          <p class="bimp__start">${NB ? "" : `<button class="blink" type="button" id="demo">Look at an example budget first</button> · `}Already have a budget in Excel, Word, a PDF or on paper? <button type="button" class="blink" id="startImport">Bring it in →</button></p>
          <p class="bmuted bsmall">Your budget is saved on this device only: no bank login, and your figures are never sent to us. <a href="/budget/privacy/">Privacy notice</a></p>
        </form>`;
    } else if (START.step === 2) {
      body = `
        <h2>${kind === "business" ? "Tell us about the business" : "Tell us a little about you"}</h2>
        <p class="bmuted">A few taps, so your budget only has what you really pay for.</p>
        <form class="bform" id="aboutForm" novalidate>
          ${aboutHtml(kind, START.about, c)}
          <div class="bbtns"><button class="bbtn" type="button" id="back">← Back</button><button class="bbtn bbtn--neon bbtn--lg" type="submit">Next: goals →</button></div>
        </form>`;
    } else if (START.step === 3) {
      body = `
        <h2>${kind === "business" ? "What should the business's money do?" : "What do you want your money to do?"}</h2>
        <p class="bmuted">Pick everything that fits, then choose how hard to go for each one.</p>
        <form class="bform" id="goalForm" novalidate>
          ${goalsHtml(kind, START.goals, c)}
          <div class="bbtns"><button class="bbtn" type="button" id="back">← Back</button><button class="bbtn bbtn--neon bbtn--lg" type="submit">Show me my split →</button></div>
        </form>`;
    } else {
      const inc = num(START.income);
      body = `
        <h2>Here's how we'll split it</h2>
        <p class="bmuted">Every month, your ${money(inc, c)} is split like this, so you don't have to work it out again. Slide any part, or type an amount.</p>
        ${splitHelp()}
        ${fitNote(START.lines, kind)}
        ${splitEditorHtml()}
        <div class="bbtns bstart__go"><button class="bbtn" type="button" id="back">← Back</button><button class="bbtn bbtn--neon bbtn--lg" type="button" id="useSplit">Use this plan ✓</button></div>
        <p class="bsmall bmuted">Prefer to plan every line yourself? <button type="button" class="blink" id="detailed">Set it up line by line instead</button></p>`;
    }
    app.innerHTML = `<div class="bbar bbar--setup"><span class="bbar__k">${NB ? "Setting up a new budget" : "Setting up your budget"}</span><div class="bwho">${NB ? '<button type="button" class="blink" data-nb-cancel>Back to my budgets</button>' : ""}<button type="button" class="bme" data-profile aria-label="Your profile and sign out">${avatar(34)}<span class="bme__n">${firstName()}</span><span class="bme__c" aria-hidden="true">▾</span></button></div></div>
      <div id="foundBackup">${foundBackupHtml()}</div>
      <section class="bstart ${START.step > 2 ? "bstart--wide" : ""}">${steps}<div class="bstart__b ${dir}">${body}</div></section>`;

    saveSetup();
    const finish = (s, why) => { S = s; save(); clearSetup(); hello("open", why ? { kind: why } : undefined); try { localStorage.setItem(HELLO_DAY_KEY, todayStr()); } catch (e2) { /* storage blocked */ } view = "home"; month = thisMonth(); };
    const base = () => ({ who: START.who, start: START.start, income: START.income, regular: START.regular === "1", currency: START.currency });
    app.querySelectorAll("[data-nb-cancel]").forEach((x) => x.addEventListener("click", () => { dropNewBook(); view = "home"; render(); window.scrollTo({ top: app.offsetTop - 80 }); }));
    // Another budget: add it beside the ones they have. `starter` puts in our usual categories.
    const addBook = (starter) => {
      const id = uid(), kd = START.who === "business" ? "business" : "personal";
      S.books.push({ id, name: START.name, kind: kd });
      if (starter) S.cats.push(...makeCats(id, kd));
      S.expected[id] = num(START.income); S.regular[id] = START.regular === "1";
      if (num(START.start) > 0) S.tx.push({ id: uid(), book: id, date: todayStr(), kind: "in", amt: num(START.start), acct: "Bank", note: "Starting balance", start: true });
      S.book = lastAdded = id; dropNewBook(); view = "home"; month = thisMonth();
      return id;
    };
    const added = () => toast(`✓ “${book().name}” is ready. Switch between your budgets at the top.`);

    if (START.step === 1) {
      const f = document.getElementById("startForm");
      const keep = () => { START.income = f.income.value; START.start = f.start.value; START.regular = f.regular.value; START.currency = f.currency.value; if (f.n) START.name = f.n.value.trim(); saveSetup(); };
      const nameOk = () => {
        if (!NB) return true;
        const msg = !START.name ? "Give it a name first." : S.books.some((b) => b.name.toLowerCase() === START.name.toLowerCase()) ? "You already have a budget with that name." : "";
        const p = document.getElementById("nameErr"); p.textContent = msg; p.hidden = !msg; if (msg) f.n.focus();
        return !msg;
      };
      f.addEventListener("input", keep); f.addEventListener("change", keep);
      f.querySelectorAll("input[name=who]").forEach((r) => r.addEventListener("change", () => { if ((START.who === "business") !== (r.value === "business")) { START.about = null; START.goals = {}; START.lines = null; } START.who = r.value; if (f.n) START.name = f.n.value.trim(); START.income = f.income.value; START.start = f.start.value; START.currency = f.currency.value; renderStart(); }));
      f.addEventListener("submit", (e) => {
        e.preventDefault();
        START.income = f.income.value; START.start = f.start.value; START.regular = f.regular.value; START.currency = f.currency.value;
        if (f.n) START.name = f.n.value.trim();
        if (!nameOk()) return;
        if (!(num(START.income) > 0)) { document.getElementById("incomeErr").hidden = false; f.income.focus(); return; }
        // They've told us about themselves before: start from those answers.
        if (NB && !START.about) { const old = S.books.find((b) => (b.kind === "business") === (START.who === "business") && S.split && S.split[b.id] && S.split[b.id].about); if (old) START.about = { ...S.split[old.id].about }; }
        START.step = 2; renderStart(); window.scrollTo({ top: app.offsetTop - 80 });
      });
      document.getElementById("startImport").addEventListener("click", () => {
        START.currency = f.currency.value; START.income = f.income.value; START.start = f.start.value; START.regular = f.regular.value;
        if (NB) { START.name = f.n.value.trim(); if (!nameOk()) return; addBook(true); save(); view = "plan"; render(); openImport(); return; }
        finish(newState(base())); view = "plan"; render(); openImport();
      });
      if (!NB) document.getElementById("demo").addEventListener("click", () => {
        S = demoState(f.currency.value); S.demo = true; save(); hello("open", { kind: "demo" });
        view = "home"; month = thisMonth(); render(); window.scrollTo({ top: app.offsetTop - 80 });
      });
    } else if (START.step === 2) {
      const f = document.getElementById("aboutForm");
      f.addEventListener("change", () => { START.about = readAbout(f); saveSetup(); });
      const to = (n) => { START.about = readAbout(f); START.step = n; renderStart(); window.scrollTo({ top: app.offsetTop - 80 }); };
      document.getElementById("back").addEventListener("click", () => to(1));
      f.addEventListener("submit", (e) => { e.preventDefault(); to(3); });
    } else if (START.step === 3) {
      const f = document.getElementById("goalForm");
      const o = { kind, income: num(START.income), c, about: START.about, goals: START.goals, regular: START.regular === "1" };
      wireGoals(f, o);
      const keep = () => setTimeout(() => { if (f.isConnected) { START.goals = readGoals(f); saveSetup(); } }, 0);
      ["input", "change", "click"].forEach((t) => f.addEventListener(t, keep));
      document.getElementById("back").addEventListener("click", () => { START.goals = readGoals(f); START.step = 2; renderStart(); });
      f.addEventListener("submit", (e) => {
        e.preventDefault();
        START.goals = readGoals(f);
        START.lines = suggestSplit(kind, START.goals, o.income, o);
        START.step = 4; renderStart(); window.scrollTo({ top: app.offsetTop - 80 });
      });
    } else {
      const ed = wireSplitEditor(app, START.lines, { kind, base: num(START.income), c, about: START.about, regular: START.regular === "1" });
      const split = app.querySelector("[data-splitter]");
      ["input", "change", "click"].forEach((t) => split.addEventListener(t, () => setTimeout(saveSetup, 0)));
      document.getElementById("back").addEventListener("click", () => { START.step = 3; renderStart(); });
      document.getElementById("detailed").addEventListener("click", () => { if (NB) { addBook(true); S.justSet = "detailed"; save(); render(); window.scrollTo({ top: app.offsetTop - 80 }); return added(); } finish(newState(base())); S.justSet = "detailed"; save(); render(); openTour(); });
      document.getElementById("useSplit").addEventListener("click", () => {
        ed.finish();
        const more = !!NB, A = { ...START };   // the answers, kept while the budget is made
        if (!more) S = newState({ ...base(), noStarter: START.who !== "both" ? [START.who === "business" ? "b" : "p"] : ["p", "b"] });
        const first = more ? addBook(false) : S.books[0].id;
        startSplit(first, A.lines, A.goals, withAbout(kind, A.about, c));
        if (!more && S.books.length > 1) startSplit("b", suggestSplit("business", {}, 0, { c, regular: false }), {}, aboutDefault("business", c));
        // Money they already have goes to their first savings line, once.
        const keep = A.lines.find((l) => l.key === "emergency" || l.key === "buffer") || A.lines.find((l) => secOf(l) === "save");
        if (keep && num(A.start) > 0) { const id = Object.keys(keep.cats)[0]; S.split[first].extra = { [thisMonth()]: { [id]: num(A.start) } }; }
        applySplit(thisMonth(), first);
        S.justSet = "split";
        if (more) { save(); render(); window.scrollTo({ top: app.offsetTop - 80 }); return added(); }
        finish(S);
        render(); openTour();
      });
    }
  }

  // What the "Came in" tile says: steady pay is counted before it lands; changing income only once it arrives.
  function incomeNote(r) {
    const exp = num(S.expected[S.book]);
    if (S.regular[S.book] && exp) return r.coming > 0 ? `${money(r.coming)} more on its way. You can plan it now` : "Your expected pay is in ✓";
    return "Only money that has arrived. Plan as it lands";
  }
  // ----- Plan -----
  function viewPlan(el) {
    const r = compute(month);
    const cats = bookCats();
    const isNow = month === thisMonth();
    const readyCls = r.ready < 0 ? "bstat--bad" : r.ready > 0 ? "bstat--warn" : "bstat--go";
    const simple = !!splitOf();
    const readyText = simple && r.ready === 0 ? "All split for you ✓" : r.ready < 0 ? "You've planned more than you have: lower some amounts" : r.ready > 0 ? "Money with no job yet: give it one below" : "Every " + (cur() === "NGN" ? "₦aira" : "unit") + " has a job";
    const left = sum(cats, (c) => Math.max(0, r.rows[c.id] ? r.rows[c.id].avail : 0));
    const daysLeft = isNow ? daysIn(month) - Number(todayStr().slice(8)) + 1 : 0;
    const flexible = sum(cats.filter((c) => c.type === "spend"), (c) => Math.max(0, r.rows[c.id].avail));
    el.innerHTML = `
      <div class="bhero">
        <div class="bstat ${readyCls}"><div class="bstat__k">Not planned yet</div><div class="bstat__v">${money(r.ready)}</div><div class="bstat__s">${readyText}</div></div>
        <button type="button" class="bstat bstat--btn" data-came-in><div class="bstat__k">Came in this month</div><div class="bstat__v">${money(r.received)}</div><div class="bstat__s">${incomeNote(r)}</div><i class="bthree__go">See or change ›</i></button>
        <div class="bstat"><div class="bstat__k">Went out this month</div><div class="bstat__v">${money(r.spent)}</div><div class="bstat__s">${money(left)} left across your plan</div></div>
        ${isNow ? `<div class="bstat bstat--ink"><div class="bstat__k">You can spend a day</div><div class="bstat__v">${money(flexible / Math.max(1, daysLeft))}</div><div class="bstat__s">on everyday things for the next ${daysLeft} day${daysLeft === 1 ? "" : "s"} (${money(flexible)} left for them)</div></div>` : ""}
      </div>
      ${r.carriedOver > 0 ? `<p class="bnote bnote--warn">Last month you spent ${money(r.carriedOver)} more than planned in some categories, so that came out of this month's money.</p>` : ""}
      ${r.uncategorised > 0 ? `<p class="bnote bnote--warn">${money(r.uncategorised)} of spending has no category yet. <button type="button" class="blink" data-view="track">Sort it in Money in &amp; out →</button></p>` : ""}
      ${isNow && monthsTracked() >= 3 && book().kind === "business" ? upsell("plan-milestone", `${monthsTracked()} months of real records`, "That's what banks and investors ask for. Turn them into a Financial Model you can take to a lender.") : ""}
      ${!simple && r.ready > 0 && r.planned ? `<p class="bnote">Tip: fill your <b>Needs</b> and <b>bills</b> first, then your <b>pots</b>, then wants. Leftover money in a category rolls into next month.</p>` : ""}
      ${simple ? simplePlanCard(r) : `${!S.demo && (!(S.split && S.split[S.book]) || (!r.planned && r.ready > 0)) ? `<section class="bsplitlead bnoprint"><div><p class="kicker">The quick way</p><h3>Tell us what you earn. We'll split it for you.</h3><p>Pick your goals and we'll share ${r.ready > 0 ? money(r.ready) : "your income"} between food, transport, home, savings, fun and your goals by percentage, and do it again every month. No more typing every line.</p></div><button class="bbtn bbtn--neon bbtn--lg" type="button" id="splitLead">⚡ Split it for me</button></section>` : ""}<p class="bplan__tag">Give every ${word()} a job.</p>`}
      <details class="btools bnoprint" ${simple ? "hidden" : S.toolsOpen === 0 ? "" : "open"}>
        <summary><span aria-hidden="true">⚡</span> Fill my plan for me <small>Quick ways to fill in the amounts below</small></summary>
        <div class="btools__grid">
          <button class="btool btool--main" type="button" id="splitTool"><b>⚡ Split it for me</b><small>Share your money by % (needs, wants, savings) every month</small></button>
          <button class="btool" id="copyPrev"><b>Copy last month's plan</b><small>Use the same amounts as last month</small></button>
          <button class="btool" id="useAvg"><b>Plan from what I usually spend</b><small>Uses your average over the last 3 months</small></button>
          <button class="btool" id="fundPots"><b>Plan my savings pots</b><small>Puts in what each pot needs to be ready on time</small></button>
          <button class="btool" id="priceRise"><b>Allow for price rises</b><small>Adds a month of inflation (${INFLATION.rate}% a year)</small></button>
          <button class="btool" type="button" data-do="go:advice"><b>Use the money guide</b><small>Share your money the healthy way</small></button>
          <button class="btool" type="button" data-do="go:calc"><b>Split my money</b><small>50/30/20 and other methods, in Calculators</small></button>
        </div>
      </details>
      <div class="bbtns bnoprint bplan__more">
        <button class="bbtn bbtn--sm" type="button" data-import>📥 Bring in a budget I have</button>
        <button class="bbtn bbtn--sm" type="button" data-export>📤 Download or share</button>
        <button class="bbtn bbtn--sm" id="printBtn">🖨️ Print</button>
      </div>
      ${simple ? `<details class="bsimple__all"><summary>See every line, or type what you spent</summary><div id="planGroups"></div></details>` : `<div id="planGroups"></div>`}`;
    const pq = (s) => el.querySelector(s);
    pq("#splitEdit")?.addEventListener("click", () => openSplitEditor());
    pq("#splitExtra")?.addEventListener("click", () => { splitExtra(r.ready); applySplit(month); save(); render(); toast("Done ✓ It went to your savings and goals."); });
    pq("#splitLead")?.addEventListener("click", () => openSplitSetup());
    pq("#splitTool")?.addEventListener("click", () => openSplitSetup());
    const groups = groupsOf(cats);
    document.getElementById("planGroups").innerHTML = groups.map((g) => {
      const gc = cats.filter((c) => c.group === g);
      return `<section class="bgroup">
        <div class="bgroup__h"><span>${esc(g)}</span><span>${money(sum(gc, (c) => r.rows[c.id].plan))} planned</span></div>
        <div class="brow brow--head"><span>What it's for</span><span class="brow__num">Planned <small>(type here)</small></span><span class="brow__num brow__spent">Spent <small>(type or slide)</small></span><span class="brow__num">Left</span></div>
        ${gc.map((c) => planRow(c, r.rows[c.id])).join("")}
      </section>`;
    }).join("");

    el.querySelectorAll("input[data-plan]").forEach((inp) => {
      inp.addEventListener("change", () => setPlan(inp.dataset.plan, num(inp.value)));
      inp.addEventListener("keydown", (e) => { if (e.key === "Enter") inp.blur(); });
    });
    // Spent: type a new total, or drag the bar. The figures update as you go; letting go saves.
    const live = (row, v) => {
      const budget = num(row.dataset.budget), left = budget - v;
      const sp = row.querySelector("[data-spent]"); if (sp && document.activeElement !== sp) sp.value = v ? Math.round(v) : "";
      const lf = row.querySelector(".brow__left"); if (lf) { lf.textContent = money(left); lf.className = "brow__left " + (left < 0 ? "is-neg" : left === 0 ? "is-zero" : ""); }
      const sl = row.querySelector("[data-slide]");
      if (sl) {
        sl.style.setProperty("--p", (Math.min(100, (v / num(sl.max)) * 100)).toFixed(1) + "%");
        const used = budget > 0 ? v / budget : (v > 0 ? 2 : 0);
        sl.classList.toggle("is-over", left < 0); sl.classList.toggle("is-near", left >= 0 && used > 0.85);
        sl.setAttribute("aria-valuetext", `${money(v)} spent, ${money(left)} left`);
      }
    };
    el.querySelectorAll("input[data-spent]").forEach((inp) => {
      inp.addEventListener("input", () => live(inp.closest(".brow"), num(inp.value)));
      inp.addEventListener("change", () => setSpent(inp.dataset.spent, num(inp.value)));
      inp.addEventListener("keydown", (e) => { if (e.key === "Enter") inp.blur(); });
    });
    el.querySelectorAll("input[data-slide]").forEach((sl) => {
      sl.addEventListener("input", () => live(sl.closest(".brow"), num(sl.value)));
      sl.addEventListener("change", () => setSpent(sl.dataset.slide, num(sl.value)));
    });
    el.querySelectorAll("[data-fund]").forEach((b) => b.addEventListener("click", () => setPlan(b.dataset.fund, num(b.dataset.amt))));
    document.getElementById("printBtn").addEventListener("click", () => window.print());
    el.querySelector(".btools").addEventListener("toggle", (e) => { S.toolsOpen = e.target.open ? 1 : 0; save(); });
    document.getElementById("copyPrev").addEventListener("click", () => {
      const prev = (S.plans[S.book] || {})[addMonths(month, -1)];
      if (!prev) return toast("Last month has no plan to copy.");
      planFor(month, true); Object.assign(S.plans[S.book][month], prev); save(); render(); toast("Copied last month's plan.");
    });
    document.getElementById("fundPots").addEventListener("click", () => {
      let n = 0;
      cats.filter((c) => c.type === "pot").forEach((c) => { const p = potNeed(c, r.rows[c.id], month); if (p && p.monthly) { planFor(month, true)[c.id] = p.monthly; n++; } });
      save(); render(); toast(n ? `Planned ${n} pot${n === 1 ? "" : "s"} on schedule.` : "Give your pots a target first, on the Savings pots page.");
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

  // Set what's been spent in a category this month. Recorded entries stay as they are; one
  // "updated on the plan" entry makes up the difference (and goes away when it's back to zero).
  function setSpent(cid, total) {
    total = Math.max(0, Math.round(total));
    const mt = S.tx.filter((t) => t.book === S.book && t.kind === "out" && t.cat === cid && t.date.startsWith(month));
    const adj = mt.find((t) => t.adj), base = sum(mt.filter((t) => !t.adj), (t) => t.amt);
    const need = total - base;
    if (adj) { if (need === 0) S.tx = S.tx.filter((t) => t !== adj); else adj.amt = need; }
    else if (need !== 0) {
      const date = month === thisMonth() ? todayStr() : month < thisMonth() ? `${month}-${pad(daysIn(month))}` : `${month}-01`;
      S.tx.push({ id: uid(), book: S.book, date, kind: "out", amt: need, cat: cid, acct: S.lastAcct || S.accounts[0], note: "Updated on the plan", adj: true });
    }
    const c = S.cats.find((k) => k.id === cid);
    save(); render();
    toast(`✓ ${c ? c.name : "Spent"}: ${money(total)} spent this month.`);
  }

  function planRow(c, r) {
    const pct = r.plan + r.carry > 0 ? Math.min(100, (r.spent / (r.plan + r.carry)) * 100) : (r.spent > 0 ? 100 : 0);
    const barCls = r.avail < 0 ? "is-over" : pct > 85 ? "is-near" : "";
    let extra = "";
    if (c.type === "pot") {
      const p = potNeed(c, r, month);
      extra = p
        ? `<div class="bpotline"><span>${money(p.have)} saved of ${money(p.target)}${p.due ? " · due " + mLabel(p.due) : ""}</span>${p.monthly && Math.abs(p.monthly - r.plan) >= 100 ? `<button data-fund="${c.id}" data-amt="${p.monthly}">Plan ${money(p.monthly)} to stay on track</button>` : p.left === 0 ? "<span>✓ Fully funded</span>" : "<span>✓ On track</span>"}</div>`
        : `<div class="bpotline"><span>Set a target on the <button type="button" class="blink" data-view="pots">Savings pots</button> page to see how much to save each month.</span></div>`;
    }
    const sub = c.type === "bill" ? "Fixed each month" : c.type === "pot" ? "Pot" : "";
    const budget = r.plan + r.carry;
    const mx = Math.max(budget > 0 ? budget * 1.25 : 0, r.spent * 1.1, budget > 0 ? 0 : 20000);
    const step = [50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000].find((v) => v >= mx / 300) || 250000;
    const top = Math.ceil(mx / step) * step;
    const slider = c.type !== "pot" ? `<input type="range" class="bslide ${barCls}" data-slide="${c.id}" min="0" max="${top}" step="${step}" value="${Math.round(r.spent)}" style="--p:${Math.min(100, (r.spent / top) * 100).toFixed(1)}%;--mark:${budget > 0 ? ((budget / top) * 100).toFixed(1) : -5}%" aria-label="Slide to set what you've spent on ${esc(c.name)}" aria-valuetext="${esc(money(r.spent))} spent, ${esc(money(r.avail))} left">` : "";
    return `<div class="brow" data-budget="${budget}">
      <span class="brow__name">${esc(c.name)}${sub ? `<small>${sub}${r.carry > 0 ? " · " + money(r.carry) + " rolled in" : ""}</small>` : r.carry > 0 ? `<small>${money(r.carry)} rolled in</small>` : ""}</span>
      <input class="binp" data-plan="${c.id}" ${managedBySplit(c.id) && month >= thisMonth() ? 'readonly title="Set by your split. Use Change my split to change it."' : ""} inputmode="decimal" value="${r.plan ? Math.round(r.plan) : ""}" placeholder="0" aria-label="Plan for ${esc(c.name)}">
      <span class="brow__spent"><input class="binp binp--spent" data-spent="${c.id}" inputmode="decimal" value="${r.spent ? Math.round(r.spent) : ""}" placeholder="0" aria-label="Spent on ${esc(c.name)}"></span>
      <span class="brow__left ${r.avail < 0 ? "is-neg" : r.avail === 0 ? "is-zero" : ""}">${money(r.avail)}</span>
      ${slider}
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
      return `${day}<li><b>${t.kind === "in" ? esc(title) : title}</b><span class="bamt ${t.kind === "in" || t.amt < 0 ? "is-in" : ""}">${t.kind === "in" || (t.kind === "out" && t.amt < 0) ? "+" : t.kind === "out" ? "−" : ""}${money(t.amt).replace("−", "")}</span>
        <span class="bsub"><span>${sub}${t.link ? " · linked to " + esc((S.books.find((b) => b.id === t.link.book) || {}).name || "") : ""}</span><span><button data-edit="${t.id}">Edit</button> · <button data-del="${t.id}">Delete</button></span></span></li>`;
    }).join("");
    el.innerHTML = `
      <div class="bgrid">
        <div class="bcard2">
          <h2>${mLabel(month, true)}</h2>
          <p class="bmuted">${tx.length ? tx.length + " entries. Tap Edit to fix one." : "Nothing recorded this month yet. Tap <b>+ Add money in or out</b>; it takes two taps. Or <button type=\"button\" class=\"blink\" data-statement>bring in your bank statement</button> and we'll fill it in for you."}</p>
          <ul class="blist">${rows}</ul>
          ${tx.length ? `<div class="bbtns"><button class="bbtn bbtn--sm" id="csvM">Download this month (CSV)</button></div>` : ""}
        </div>
        <div class="bcard2">
          <h2>Where your money is</h2>
          <p class="bmuted">Balances from everything you've recorded.</p>
          <ul class="blist">${Object.entries(bal).map(([a, v]) => `<li><b>${esc(a)}</b><span class="bamt">${money(v)}</span></li>`).join("")}
            <li><b>Total</b><span class="bamt">${money(sum(Object.values(bal)))}</span></li></ul>
          <div class="bbtns"><button class="bbtn bbtn--sm bbtn--ink" type="button" data-statement>🏦 Bring in a bank statement</button><button class="bbtn bbtn--sm" id="moveBtn">Move money between accounts</button></div>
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
          ${isTaxPot(c) && taxInfo() ? `<p class="bsmall" style="margin-top:8px">🧾 E-invoicing ${taxInfo().live ? "is already your turn" : `reaches you ${taxWhen(taxInfo().start)}`}. <button type="button" class="blink" data-tax="pots">Get ready →</button></p>` : ""}
          <div class="bbtns"><button class="bbtn bbtn--sm bbtn--ink" type="submit">Save</button>${p && p.monthly ? `<button class="bbtn bbtn--sm" type="button" data-fund="${c.id}" data-amt="${p.monthly}">Plan ${money(p.monthly)} this month</button>` : ""}</div>
        </form>`;
      }).join("")}
      ${(() => {
        const needs = monthlyNeeds(month);
        const big = pots.filter((c) => num(c.target) && needs && num(c.target) >= needs * 3 && !/rent|school|emergency|december|festiv/i.test(c.name))[0];
        return big ? `<div style="grid-column:1/-1">${upsell("pots-loan", `Thinking of a loan for ${esc(big.name)}?`, `Saving ${money(num(big.target))} takes time. A Financial Model shows what a loan would really cost each month, and whether your budget can carry it.`, "See if a loan makes sense →")}</div>` : "";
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
        ${isBiz ? `<div style="grid-column:1/-1">${upsell("insights-business", "Ready for a loan, an investor or a bigger shop?", monthsTracked() >= 2 ? `You have ${monthsTracked()} months of real figures here. A Xolve Financial Model turns them into the profit, cash-flow and loan figures a bank expects.` : "Keep tracking for two or three months, then turn your real figures into the profit, cash-flow and loan figures a bank expects.")}</div>` : ""}
        <div class="bcard2"><h3>Price-rise check</h3>
          <p class="bmuted">Prices in Nigeria rose <b>${INFLATION.rate}%</b> over the last year (food: ${INFLATION.food}%; ${INFLATION.label}).</p>
          <p>If that carries on, your ${money(needs)} of monthly needs will cost about <b>${money(inYear)}</b> this time next year. Plan for it, or find where to trim.</p>
          ${isBiz && r.received ? `<p class="bmuted">Stock and delivery took ${Math.round((variable / r.received) * 100)}% of sales this month. If supplier prices rise faster than your prices, this is where profit disappears.</p>` : ""}</div>
      </div>`;
  }
  const changeText = (a, b) => { if (!b) return ""; const p = ((a - b) / b) * 100; return `${p >= 0 ? "▲" : "▼"} ${Math.abs(p).toFixed(0)}%`; };

  // ----- Cash flow: month by month, the last 3 months, this month and the next 3 -----
  function cashBefore(m) {
    return sum(bookTx().filter((t) => t.date.slice(0, 7) < m), (t) => (t.kind === "in" ? t.amt : t.kind === "out" ? -t.amt : 0));
  }
  function monthFlow(m) {
    const tx = bookTx().filter((t) => t.date.startsWith(m));
    return {
      m, start: cashBefore(m),
      opening: sum(tx.filter((t) => t.kind === "in" && t.start), (t) => t.amt),
      inn: sum(tx.filter((t) => t.kind === "in" && !t.start), (t) => t.amt),
      out: sum(tx.filter((t) => t.kind === "out"), (t) => t.amt),
    };
  }
  function viewCashflow(el) {
    const m0 = thisMonth(), isBiz = book().kind === "business";
    const first = [S.created.slice(0, 7), ...bookTx().map((t) => t.date.slice(0, 7))].sort()[0];
    const past = [-3, -2, -1, 0].map((i) => addMonths(m0, i)).filter((m) => m >= first).map(monthFlow);
    past.forEach((r) => { r.net = r.inn - r.out; r.end = r.start + r.opening + r.net; });
    const now = past[past.length - 1];
    // What's likely by the end of this month: expected pay still to come, and the rest of the plan spent.
    const r = compute(m0);
    const stillToSpend = sum(bookCats().filter((c) => c.type !== "pot"), (c) => Math.max(0, r.rows[c.id] ? r.rows[c.id].avail : 0));
    const projEnd = now.end + (r.coming || 0) - stillToSpend;
    const soFar = { inn: now.inn, out: now.out, end: now.end };
    // This month's column shows the whole month as expected, so it joins up with the forecast.
    now.inn += r.coming || 0; now.out += stillToSpend; now.net = now.inn - now.out; now.end = projEnd; now.exp = true;
    const inp = forecastInputs();
    const ahead = runForecast(inp, { from: addMonths(m0, 1), n: 3, cash: projEnd }).map((x, i, a) => ({ m: x.m, start: i ? a[i - 1].cash : projEnd, inn: x.income, out: x.costs + x.lumps, lumps: x.lumps, lumpNames: x.lumpNames, net: x.income - x.costs - x.lumps, end: x.cash, fc: true }));
    const full = past.filter((x) => x.m < m0);
    const avgNet = full.length ? sum(full, (x) => x.net) / full.length : null;
    const cols = [...past, ...ahead];
    const maxAbs = Math.max(1, ...cols.map((x) => Math.abs(x.net)));
    const prev = full[full.length - 1], prev2 = full[full.length - 2];
    const chg = (a, b) => (b ? Math.round(((a - b) / b) * 100) : null);
    const notes = [];
    if (prev && prev2) {
      const ci = chg(prev.inn, prev2.inn), co = chg(prev.out, prev2.out);
      if (ci !== null) notes.push(`In ${LONG[Number(prev.m.slice(5)) - 1]}, money in was ${ci >= 0 ? "up" : "down"} <b>${Math.abs(ci)}%</b> on the month before.`);
      if (co !== null) notes.push(`Money out was ${co >= 0 ? "up" : "down"} <b>${Math.abs(co)}%</b>${co > 10 ? ": worth a look on <button type=\"button\" class=\"blink\" data-view=\"insights\">Where it went</button>" : "."}`);
    }
    if ((r.coming || 0) > 0 || stillToSpend > 0) notes.push(`By the end of ${LONG[Number(m0.slice(5)) - 1]} you should have about <b>${money(projEnd)}</b>: that's ${money(soFar.end)} now${(r.coming || 0) > 0 ? `, plus ${money(r.coming)} of pay still to come` : ""}${stillToSpend > 0 ? `, less ${money(stillToSpend)} still to spend on your plan` : ""}.`);
    if (avgNet !== null) notes.push(avgNet >= 0 ? `On average you keep <b>${money(avgNet)}</b> a month. That's money that can work for you in a pot.` : `On average <b>${money(-avgNet)}</b> more goes out than comes in each month.${now.end > 0 ? ` At that pace, your cash lasts about <b>${Math.max(0, Math.floor(now.end / -avgNet))} month${Math.floor(now.end / -avgNet) === 1 ? "" : "s"}</b>.` : ""}`);
    const lowAhead = ahead.find((x) => x.end < 0);
    if (lowAhead) notes.push(`⚠️ Cash looks set to dip below zero in <b>${mLabel(lowAhead.m, true)}</b>${lowAhead.lumps ? ` when ${esc(lowAhead.lumpNames.join(" and "))} is due` : ""}. Plan for it now.`);
    const th = (x) => `<th class="${x.fc ? "is-fc" : ""} ${x.m === m0 ? "is-now" : ""}">${MONTHS[Number(x.m.slice(5)) - 1]}${x.m === m0 ? "<small>expected</small>" : x.fc ? "<small>forecast</small>" : ""}</th>`;
    const td = (x, v, cls = "") => `<td class="${x.fc ? "is-fc" : ""} ${x.m === m0 ? "is-now" : ""} ${cls}">${money(v)}</td>`;
    const plus = hasPlus(book().kind) || S.demo;
    const advisory = /^business-/.test(planOf());
    const lockTh = plus ? "" : `<th class="bcf__lock" data-plus="cashflow">${MONTHS[Number(addMonths(ahead[2].m, 1).slice(5)) - 1]} → <small>🔒 Plus</small></th>`;
    const lockTd = plus ? "" : `<td class="bcf__lock" data-plus="cashflow" title="See up to 3 years ahead with Budget Plus"><span>${money(Math.round(Math.abs(ahead[2].end) / 1000) * 1000 + 88000)}</span></td>`;
    el.innerHTML = `
      <div class="bhero">
        <div class="bstat"><div class="bstat__k">Cash now</div><div class="bstat__v">${money(soFar.end)}</div><div class="bstat__s">Across all your accounts</div></div>
        <div class="bstat ${soFar.inn - soFar.out < 0 ? "bstat--warn" : "bstat--go"}"><div class="bstat__k">This month so far</div><div class="bstat__v">${soFar.inn - soFar.out >= 0 ? "+" : ""}${money(soFar.inn - soFar.out)}</div><div class="bstat__s">${money(soFar.inn)} in, ${money(soFar.out)} out</div></div>
        ${avgNet !== null ? `<div class="bstat ${avgNet < 0 ? "bstat--warn" : ""}"><div class="bstat__k">An average month</div><div class="bstat__v">${avgNet >= 0 ? "+" : ""}${money(avgNet)}</div><div class="bstat__s">Over the last ${full.length} full month${full.length === 1 ? "" : "s"}</div></div>` : ""}
        <div class="bstat bstat--ink"><div class="bstat__k">In 3 months</div><div class="bstat__v">${money(ahead[2].end)}</div><div class="bstat__s">Likely cash by the end of ${mLabel(ahead[2].m, true)}</div></div>
      </div>
      <div class="bcard2">
        <h3>Month by month</h3>
        <div class="bflow">${cols.map((x) => `<div class="bflow__c ${x.fc ? "is-fc" : ""}" aria-hidden="true"><div class="bflow__bar"><i class="${x.net < 0 ? "is-neg" : ""}" style="height:${Math.max(3, (Math.abs(x.net) / maxAbs) * 100).toFixed(0)}%"></i></div><b>${x.net >= 0 ? "+" : "−"}${short(Math.abs(x.net)).replace("−", "")}</b><span>${MONTHS[Number(x.m.slice(5)) - 1]}</span></div>`).join("")}${plus ? "" : `<button type="button" class="bflow__lock" data-plus="cashflow"><span class="bflow__ghost" aria-hidden="true"><i></i><i></i><i></i></span><b>🔒 33 more months</b><small>See up to 3 years</small></button>`}</div>
        <div class="btable-wrap"><table class="btable bcf"><thead><tr><th></th>${cols.map(th).join("")}${lockTh}</tr></thead><tbody>
          <tr><th>Cash at start</th>${cols.map((x) => td(x, x.start)).join("")}${lockTd}</tr>
          ${cols.some((x) => x.opening) ? `<tr><th>Money you started with</th>${cols.map((x) => td(x, x.opening || 0)).join("")}${lockTd}</tr>` : ""}
          <tr><th>${isBiz ? "Sales and money in" : "Money in"}</th>${cols.map((x) => td(x, x.inn, "is-in")).join("")}${lockTd}</tr>
          <tr><th>Money out</th>${cols.map((x) => td(x, -x.out)).join("")}${lockTd}</tr>
          <tr class="bcf__net"><th>Net for the month</th>${cols.map((x) => td(x, x.net, x.net < 0 ? "is-neg" : "is-in")).join("")}${lockTd}</tr>
          <tr class="bcf__end"><th>Cash at end</th>${cols.map((x) => td(x, x.end, x.end < 0 ? "is-neg" : "")).join("")}${lockTd}</tr>
        </tbody></table></div>
        <p class="bsmall bmuted">Past months are what you recorded. The next 3 months use your expected money in, your plan or usual spending (whichever is higher), price rises of ${inp.inflation}% a year and any savings pots that fall due. This month's column is what's recorded so far${(r.coming || 0) > 0 ? ", plus the pay you're expecting" : ""}, with the rest of your plan spent.</p>
      </div>
      ${notes.length ? `<div class="bcard2"><h3>💬 What it's telling you</h3><ul class="bcf__notes">${notes.map((n) => `<li>${n}</li>`).join("")}</ul></div>` : ""}
      <div class="bgrid bcf__more">
        ${plus ? `<div class="bcard2"><h3>🔭 Your long-range forecast</h3><p class="bmuted">Up to 3 years ahead, with good and tough years and danger-month warnings.</p><div class="bbtns"><button class="bbtn bbtn--ink" type="button" data-view="forecast">Look further ahead</button></div></div>`
          : `<div class="bcard2 bcf__plus"><p class="kicker">✨ ${isBiz ? "Business Plus" : "Budget Plus"}</p><h3>${lowAhead ? `Cash dips in ${MONTHS[Number(lowAhead.m.slice(5)) - 1]}. What happens after?` : "You've seen 3 months. See 36."}</h3><p class="bmuted">A forecast that learns from your own records, shows a good year and a tough year, and warns you months before cash runs short, so you can act while it's still easy.</p><div class="bbtns"><button class="bbtn bbtn--neon" type="button" data-plus="cashflow">See what you get</button></div></div>`}
        <div class="bcard2"><h3>📈 A Financial Model</h3><p class="bmuted">For a loan, investors or a big decision: profit and loss, balance sheet and cash flow, built by Xolve from your real figures and ready for a bank.${modelPrice() ? ` <b>${esc(modelPrice())}</b>` : ""}</p><div class="bbtns"><button class="bbtn" type="button" data-model="cashflow">Get my Financial Model →</button></div></div>
        ${taxCard("cashflow")}
        ${isBiz ? `<div class="bcard2"><h3>🧾 Accounting Advisory</h3><p class="bmuted">Xolve reviews your budget lines and tells you how to treat each one in your books: running cost or asset, what's tax-deductible, VAT, depreciation, and how it shows in your accounts.</p>
          <div class="bbtns">${advisory ? `<a class="bbtn bbtn--ink" href="mailto:get.xolutions@gmail.com?subject=${encodeURIComponent("Accounting Advisory request (@" + (ACCOUNT ? ACCOUNT.username : "") + ")")}">Ask about my budget lines</a><span class="bsmall bmuted">Included in your plan</span>` : `<button class="bbtn" type="button" data-upgrade="business-plus">Included with Business plans</button>`}</div></div>` : ""}
      </div>`;
  }

  // ----- 12-month forecast: a small Financial Model built from the budget -----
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

  function runForecast(inp, { incomeAdj = 0, priceAdj = 0, from = thisMonth(), n = 12, cash: startCash } = {}) {
    const m0 = from;
    const base = costBase();
    const pots = bookCats().filter((c) => c.type === "pot" && num(c.target) && c.due);
    const gIn = Math.pow(1 + inp.growth / 100, 1 / 12);
    const gPx = Math.pow(1 + (inp.inflation + priceAdj) / 100, 1 / 12);
    const variableShare = sum(base.filter((x) => x.c.variable), (x) => x.amt) / Math.max(1, inp.income);
    let cash = startCash ?? inp.cash;
    const rows = [];
    for (let i = 0; i < n; i++) {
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

  function forecastAll(n = 12) {
    const inp = forecastInputs();
    n = Math.max(12, n);
    const base = runForecast(inp, { n });
    const tough = runForecast(inp, { incomeAdj: -0.2, priceAdj: 5, n });
    const good = runForecast(inp, { incomeAdj: 0.15, n });
    const fixed = sum(costBase().filter((x) => !x.c.variable), (x) => x.amt);
    const varRatio = inp.income ? sum(costBase().filter((x) => x.c.variable), (x) => x.amt) / inp.income : 0;
    const breakEven = varRatio < 1 ? fixed / (1 - varRatio) : null;
    return { inp, base, tough, good, breakEven, firstNeg: base.find((r) => r.cash < 0), brief: modelBrief(inp, base, tough, breakEven) };
  }

  // Income trend from what's been recorded: last 3 months against the 3 before, as a yearly rate.
  function suggestedGrowth() {
    const now = avgIncome(thisMonth(), 3), before = avgIncome(addMonths(thisMonth(), -3), 3);
    if (!now || !before || monthsTracked() < 6) return null;
    const g = (Math.pow(now / before, 4) - 1) * 100;
    return Math.max(-50, Math.min(100, Math.round(g)));
  }
  function forecastLocked(el) {
    const isBiz = book().kind === "business";
    el.innerHTML = `<div class="block">
      <div class="block__art" aria-hidden="true"><svg viewBox="0 0 320 120"><path d="M0 90 C40 80 60 95 100 70 S170 40 210 55 S280 20 320 30" /><path class="t" d="M0 90 C40 85 60 100 100 88 S170 80 210 92 S280 85 320 96" /><path class="g" d="M0 90 C40 70 60 80 100 55 S170 25 210 30 S280 5 320 8" /></svg></div>
      <p class="kicker">✨ Budget Plus</p>
      <h2>See years ahead, not weeks</h2>
      <p class="bmuted">Your free <b>Cash flow</b> page shows the next 3 months. With ${isBiz ? "Business Plus" : "Budget Plus"}, look up to <b>3 years</b> ahead with a forecast that learns from your own records.</p>
      <ul class="ticks">
        <li><b>12, 24 or 36 months</b> ahead, month by month</li>
        <li><b>Good year and tough year</b> lines next to your expected path</li>
        <li><b>Danger-month warnings</b> before cash runs short, with what's causing it</li>
        <li><b>Learns your trend</b>: suggests your growth from your real income</li>
        <li><b>Big payments built in</b>: rent, school fees and other pots land in the right month</li>
        ${isBiz ? "<li><b>Break-even sales</b>: what you need to sell each month to cover every cost</li>" : ""}
      </ul>
      <div class="bbtns"><button class="bbtn bbtn--neon" type="button" data-upgrade="${isBiz ? "business-plus" : "personal-plus"}">Unlock with ${isBiz ? "Business Plus" : "Budget Plus"}</button><button class="bbtn" type="button" data-view="cashflow">Open my free Cash flow</button></div>
    </div>`;
  }

  function viewForecast(el) {
    if (!hasPlus(book().kind) && !S.demo) return forecastLocked(el);
    const horizon = [12, 24, 36].includes((S.forecast[S.book] || {}).n) ? S.forecast[S.book].n : 12;
    const { inp, base, tough, good, breakEven, firstNeg } = forecastAll(horizon);
    const isBiz = book().kind === "business";
    const last = base.length - 1;
    const end = base[last].cash, endT = tough[last].cash;
    const sg = suggestedGrowth();
    el.innerHTML = `
      <div class="bhero">
        <div class="bstat ${end < 0 ? "bstat--bad" : "bstat--go"}"><div class="bstat__k">Cash in ${horizon} months</div><div class="bstat__v">${money(end)}</div><div class="bstat__s">Base case, ${mLabel(base[last].m)}</div></div>
        <div class="bstat ${firstNeg ? "bstat--bad" : "bstat--go"}"><div class="bstat__k">Danger month</div><div class="bstat__v">${firstNeg ? mLabel(firstNeg.m) : "None"}</div><div class="bstat__s">${firstNeg ? (firstNeg.lumps ? `${esc(firstNeg.lumpNames.join(" and "))} (${money(firstNeg.lumps)}) is due and cash runs short` : "Cash runs out here unless something changes") : `Cash stays above zero for all ${horizon} months`}</div></div>
        <div class="bstat ${endT < 0 ? "bstat--warn" : ""}"><div class="bstat__k">If times get tough</div><div class="bstat__v">${money(endT)}</div><div class="bstat__s">Money in −20%, prices 5 points higher</div></div>
        ${isBiz && breakEven ? `<div class="bstat bstat--ink"><div class="bstat__k">Break-even sales</div><div class="bstat__v">${money(breakEven)}</div><div class="bstat__s">a month, to cover all costs</div></div>` : ""}
      </div>
      ${firstNeg ? upsell("forecast-danger", `Cash runs short in ${mLabel(firstNeg.m, true)}. What are your options?`, `A Xolve Financial Model tests the fixes before you commit: a loan or overdraft, new prices, moving a big payment, or cutting a cost. You get the numbers for each, in plain English.`, "Find my options →") : ""}
      <div class="bhz" role="group" aria-label="How far ahead"><span>How far ahead:</span>${[12, 24, 36].map((n) => `<button type="button" class="bchip ${n === horizon ? "is-on" : ""}" data-hz="${n}" aria-pressed="${n === horizon}">${n / 12} year${n > 12 ? "s" : ""}</button>`).join("")}</div>
      <div class="bgrid">
        <form class="bcard2" id="fcForm">
          <h3>Your assumptions</h3>
          <p class="bmuted">Filled in from your budget. Change any of them to ask "what if?"</p>
          <div class="bform bform--2">
            <label class="bf">Cash today<input name="cash" inputmode="decimal" value="${Math.round(inp.cash)}"></label>
            <label class="bf">${isBiz ? "Sales" : "Money in"} a month<input name="income" inputmode="decimal" value="${Math.round(inp.income)}"></label>
            <label class="bf">${isBiz ? "Sales" : "Income"} growth a year (%)<input name="growth" inputmode="decimal" value="${inp.growth}">${sg !== null && sg !== inp.growth ? `<small>✨ Your records suggest <b>${sg}%</b>. <button type="button" class="blink" id="useSg">Use it</button></small>` : ""}</label>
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
        <h3>Month by month (base case, ${horizon} months)</h3>
        <div class="btable-wrap"><table class="btable"><thead><tr><th>Month</th><th>${isBiz ? "Sales" : "Money in"}</th><th>Costs</th><th>Big payments</th><th>Cash at month end</th></tr></thead>
        <tbody>${base.map((r) => `<tr class="${r.lumps ? "is-lump" : ""}"><td>${mLabel(r.m)}</td><td>${money(r.income)}</td><td>${money(r.costs)}</td><td title="${esc(r.lumpNames.join(", "))}">${r.lumps ? money(r.lumps) + " <span class='bmuted'>" + esc(r.lumpNames.join(", ")) + "</span>" : "–"}</td><td class="${r.cash < 0 ? "is-neg" : ""}">${money(r.cash)}</td></tr>`).join("")}</tbody></table></div>
      </div>
      <div class="bcard2 bcard2--ink" style="margin-top:16px">
        <div class="bmodel">
          <div>
            <p class="kicker kicker--dark">From budget to bankable</p>
            <h2 style="font-size:26px;letter-spacing:-.02em">Turn this forecast into a full Financial Model</h2>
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
      S.forecast[S.book] = { cash: num(f.cash.value), income: num(f.income.value), growth: num(f.growth.value), inflation: num(f.inflation.value), n: horizon };
      save(); render(); toast("Forecast updated.");
    });
    document.getElementById("fcReset").addEventListener("click", () => { S.forecast[S.book] = horizon !== 12 ? { n: horizon } : undefined; if (!S.forecast[S.book]) delete S.forecast[S.book]; save(); render(); });
    el.querySelectorAll("[data-hz]").forEach((b) => b.addEventListener("click", () => { S.forecast[S.book] = Object.assign({}, S.forecast[S.book], { n: Number(b.dataset.hz) }); save(); render(); }));
    const us = document.getElementById("useSg"); if (us) us.addEventListener("click", () => { f.growth.value = sg; f.requestSubmit(); });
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
      ...((t) => (t ? [`E-invoicing: ${t.live ? "started" : "starts"} ${t.start}; ${money(t.saved)} put aside for tax`] : []))(taxInfo()),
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
    const len = series[0].length, every = Math.max(2, Math.round(len / 6));
    const x = (i) => L + (i * (W - L - R)) / Math.max(1, len - 1);
    const y = (v) => T + ((hi - v) * (H - T - B)) / (hi - lo);
    const path = (rows) => rows.map((r, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(r.cash).toFixed(1)}`).join(" ");
    const ticks = [hi - padv, (hi + lo) / 2, lo + padv].map((v) => `<text x="${L - 10}" y="${y(v) + 6}" text-anchor="end">${short(v)}</text><line class="axis" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/>`).join("");
    const months = series[0].map((r, i) => (i % every === 0 ? `<text x="${x(i)}" y="${H - 10}" text-anchor="middle">${MONTHS[Number(r.m.slice(5)) - 1]}${len > 12 ? " ’" + r.m.slice(2, 4) : ""}</text>` : "")).join("");
    return `<svg class="bchart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Cash forecast chart">${ticks}${lo < 0 && hi > 0 ? `<line class="zero" x1="${L}" x2="${W - R}" y1="${y(0)}" y2="${y(0)}"/>` : ""}${months}
      <path class="l-good" d="${path(series[1])}"/><path class="l-tough" d="${path(series[2])}"/><path class="l-base" d="${path(series[0])}"/></svg>`;
  }

  // ----- account card (Settings) -----
  function accountCard() {
    const a = ACCOUNT;
    if (!a) return "";
    const contact = [a.email ? esc(a.email) + (a.emailVerified ? ' <span class="bok" title="Confirmed">✓</span>' : "") : "", esc(a.phone)].filter(Boolean).join(" · ");
    return `<div class="bcard2"><h3>👤 Your Xolve account</h3>
      <div class="bacct__me">${avatar(56)}<p><b>@${esc(a.username)}</b> · ${esc(a.name)}<br><span class="bmuted">${contact}${a.provider ? ` · signed up with ${esc(PROVIDER[a.provider] || a.provider)}` : ""}</span></p></div>
      <p class="bmuted bsmall">${a.tips ? "You'll get a monthly money tip and Xolve offers." : "We'll only contact you about your account."} To change or delete your account, email get.xolutions@gmail.com.</p>
      <p><span class="bmuted">Plan:</span> <b>${esc(PLAN_NAMES[planOf()])}</b>${planOf() !== "free" && a.planUntil ? ` <span class="bmuted">· ${a.planCancelled ? "ends" : "paid up to"} ${esc(niceDate(a.planUntil))}</span>` : ""}</p>
      <div class="bbtns"><button class="bbtn bbtn--sm bbtn--ink" type="button" data-profile>Open my profile and photo</button><button class="bbtn bbtn--sm" type="button" data-signout>Sign out on this device</button>${planOf() === "free" ? `<button class="bbtn bbtn--sm bbtn--neon" type="button" data-plus="header">✨ See Budget Plus</button>` : `<button class="bbtn bbtn--sm bbtn--neon" type="button" data-upgrade="${planOf()}">Add more time</button>`}<button class="bbtn bbtn--sm" type="button" data-myplan>My plan and payments</button></div></div>`;
  }
  // ----- Settings -----
  function viewSettings(el) {
    const cats = bookCats(S.book, true);
    const bk = book();
    const startTx = S.tx.find((t) => t.start && t.book === S.book);
    const lastBackup = S.backupAt ? new Date(S.backupAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : "";
    const KIND = { spend: "Everyday spending", bill: "Fixed bill", pot: "Savings pot" };
    el.innerHTML = `
      <nav class="bjump" aria-label="On this page"><span>Jump to:</span>
        <a href="#s-mode">🧭 Simple or Detailed</a><a href="#s-basics">💼 Budget basics</a>${S.demo ? "" : '<a href="#s-books">🗂️ Your budgets</a>'}<a href="#s-cats">🏷️ Categories</a><a href="#s-move">📦 Bring in &amp; download</a><a href="#s-safe">💾 Backup</a>${ACCOUNT ? '<a href="#s-sync">☁️ Sync</a>' : ""}<a href="#s-acct">👤 Account</a>
      </nav>
      <div class="bset">
        <div class="bcard2 bset__card bmode">
          <h3 id="s-mode">🧭 How do you want to plan?</h3>
          <div class="bmode__opts">
            <button type="button" class="bmode__opt ${splitOf() ? "is-on" : ""}" data-mode="simple" aria-pressed="${!!splitOf()}"><b>Simple: we split it for you</b><small>Tell us what you earn. It's shared between needs, wants, savings and your goals by percentage, every month.</small></button>
            <button type="button" class="bmode__opt ${splitOf() ? "" : "is-on"}" data-mode="detailed" aria-pressed="${!splitOf()}"><b>Detailed: line by line</b><small>Give every ${word()} a job yourself: an amount for food, transport, rent and every other line.</small></button>
          </div>
          ${splitOf() ? `<div class="bbtns"><button class="bbtn bbtn--sm" type="button" data-split-edit>Change my split</button></div>` : ""}
        </div>
        <form class="bcard2 bset__card" id="setMain" novalidate>
          <h3 id="s-basics">💼 Your budget basics</h3>
          <p class="bmuted">The foundations everything else is built on. Change anything here, then press <b>Save changes</b>.</p>
          <div class="bform">
            <label class="bf">What do you call this budget?<input name="bname" value="${esc(bk.name)}" maxlength="40"></label>
            <div class="bform bform--2">
              <label class="bf">Money you started with
                <input name="start" inputmode="decimal" value="${startTx ? Math.round(startTx.amt).toLocaleString("en-US") : ""}" placeholder="${SYM[cur()] || ""}0">
                <small>Your opening balance: all the cash and bank money you had when you began. Got it wrong? Just change it.</small>
              </label>
              <label class="bf">Started on
                <input type="date" name="startDate" value="${esc(startTx ? startTx.date : S.created || todayStr())}" max="${todayStr()}">
                <small>The day that balance was true.</small>
              </label>
            </div>
            <label class="bf">How much do you expect to come in each month?
              <input name="expected" inputmode="decimal" value="${S.expected[S.book] ? Math.round(S.expected[S.book]).toLocaleString("en-US") : ""}" placeholder="${SYM[cur()] || ""}0">
              <small>Used for your Home screen and the 12-month look-ahead. Real money still comes from what you record.</small>
            </label>
            <div class="bf">Does that amount change from month to month?
              <div class="bcards3 bcards3--2">
                <label class="bopt"><input type="radio" name="regular" value="1" ${S.regular[S.book] ? "checked" : ""}><span><b>It's about the same</b><small>Like a salary. Plan the whole month on day one, counting pay that hasn't landed yet</small></span></label>
                <label class="bopt"><input type="radio" name="regular" value="0" ${S.regular[S.book] ? "" : "checked"}><span><b>It changes</b><small>Sales, contracts, side hustles. Plan only money that has actually arrived, so you never spend what isn't there</small></span></label>
              </div>
            </div>
            <div class="bform bform--2">
              <label class="bf">Currency<select name="currency">${Object.keys(SYM).map((k) => `<option value="${k}" ${k === cur() ? "selected" : ""}>${k} (${SYM[k]})</option>`).join("")}</select><small>Changes the symbol only. Amounts aren't converted.</small></label>
              <label class="bf">Where you keep money<input name="accounts" value="${esc(S.accounts.join(", "))}"><small>Separate with commas, e.g. Cash, GTBank, Opay, Kuda</small></label>
            </div>
          </div>
          <div class="bsave"><button class="bbtn bbtn--neon bsave__btn" type="submit">Save changes</button><span class="bsave__msg" id="setStatus" role="status" aria-live="polite"></span></div>
        </form>

        ${S.demo ? "" : `<div class="bcard2 bset__card bset__add"><h3 id="s-books">🗂️ Your budgets</h3>
          <p class="bmuted">Keep different money apart: home, a shop, a side hustle, a wedding. Each has its own name, plan and records, and you switch between them at the top.</p>
          <p>${S.books.map((b) => `<b>${esc(b.name)}</b>`).join(" · ")}</p>
          <div class="bbtns"><button class="bbtn bbtn--ink" type="button" data-budgets>Add, rename or delete</button></div></div>`}

        <div class="bcard2 bset__card">
          <h3 id="s-cats">🏷️ Categories</h3>
          <p class="bmuted">The things you spend on. Rename them to suit you, or hide ones you don't use: hidden categories keep their history.</p>
          ${groupsOf(cats).map((g) => `<h4 class="bset__g">${esc(g)}</h4><ul class="bcats">${cats.filter((c) => c.group === g).map((c) => `<li class="${c.archived ? "is-hidden" : ""}">
            <span class="bcats__n"><b>${esc(c.name)}</b><small>${KIND[c.type] || "Everyday spending"}${c.archived ? " · hidden" : ""}</small></span>
            <span class="bcats__a"><button type="button" data-ren="${c.id}">✏️ Rename</button><button type="button" data-arch="${c.id}">${c.archived ? "👁️ Show" : "🙈 Hide"}</button></span></li>`).join("")}</ul>`).join("")}
          <form class="bnewcat" id="newCat">
            <h4>Add a category</h4>
            <div class="bform bform--3">
              <label class="bf">Name<input name="cname" maxlength="60" placeholder="e.g. Gym, Generator repairs"></label>
              <label class="bf">Which group?<input name="group" list="groupList" value="${esc(groupsOf(cats)[0] || "")}"><datalist id="groupList">${groupsOf(cats).map((g) => `<option value="${esc(g)}">`).join("")}</datalist></label>
              <label class="bf">What kind?<select name="type"><option value="spend">Everyday spending (food, transport)</option><option value="bill">A fixed bill (same every month)</option><option value="pot">A savings pot (saving up for something)</option></select></label>
            </div>
            <button class="bbtn bbtn--ink" type="submit">Add category</button>
          </form>
        </div>

        <div class="bcard2 bset__card">
          <h3 id="s-move">📦 Bring in &amp; download</h3>
          <p class="bmuted">Already have a budget in Excel, Word, a PDF, Google Sheets or on paper? Bring it in. Need yours as a file? Download it as Excel, Word or PDF, or open it in Google Sheets or Docs.</p>
          <div class="bbtns"><button class="bbtn bbtn--ink" type="button" data-import>📥 Bring in a budget</button><button class="bbtn" type="button" data-export>📤 Download or share</button></div>
          <details class="bset__more"><summary>Paste a plan from a Xolve Financial Model</summary>
            <form id="importPlan">
              <p class="bmuted">Your model's <b>Budget export</b> sheet has one line per category. Paste it here to set ${mLabel(month, true)}'s plan. Any spreadsheet works: category name, then amount.</p>
              <label class="bf">Category, amount<textarea name="csv" rows="5" placeholder="Stock and materials, 450000&#10;Staff wages, 180000&#10;Marketing, 25000"></textarea></label>
              <div class="bbtns"><button class="bbtn bbtn--ink" type="submit">Put it into ${mLabel(month)}</button></div>
            </form>
          </details>
        </div>

        <div class="bcard2 bset__card">
          <h3 id="s-safe">💾 Keep your budget safe</h3>
          <p class="bmuted">Your budget lives on this device only, which keeps it private. A backup file means a lost phone or a cleared browser never costs you your records. ${lastBackup ? `Last backup: <b>${lastBackup}</b>.` : "<b>You haven't made a backup yet.</b>"}</p>
          <div class="bbtns">
            <button class="bbtn bbtn--neon" id="backup">Download a backup</button>
            <label class="bbtn">Restore from a backup<input type="file" id="restore" accept="application/json,.json" hidden></label>
            <button class="bbtn" id="csvAll">All entries as a spreadsheet (CSV)</button>
          </div>
          ${syncOn() ? "" : `<div class="bnudge"><span class="bnudge__i" aria-hidden="true">☁️</span><div><b>Never think about backups again</b><small>Backup and sync saves by itself after every change, and keeps the same budget on your phone, laptop and computer. Free with your account.</small></div><button type="button" class="bbtn bbtn--sm bbtn--neon" data-do="sync">Turn it on</button></div>`}
          <div class="bdanger"><div><b>Start again from scratch</b><small>Erases this whole budget from this device. Download a backup first.</small></div><button class="bbtn bbtn--bad" id="wipe">Erase everything</button></div>
          <p class="bsmall bmuted"><a href="${IS_DESKTOP ? SITE : ""}/budget/privacy/" data-site="/budget/privacy/">How we look after your data</a></p>
        </div>

        ${syncCard()}
        <div id="s-acct" class="bset__acct">${accountCard()}</div>

        <div class="bcard2 bset__card">
          <h3>✨ More from Xolve</h3>
          <ul class="blist">
            <li><b>Financial Model</b><span class="bamt bsmall">${esc(modelPrice())}</span><span class="bsub"><span>For a loan, investors or a big decision, built from your real figures.</span><span><button type="button" data-model="settings-model">Get started</button></span></span></li>
            <li><b>Invoice Maker</b><span class="bamt bsmall">Free to start</span><span class="bsub"><span>Make an invoice, send it on WhatsApp and see who still owes you. Nothing to do with tax.</span><span><button type="button" data-do="invoices">Open it</button></span></span></li>
            <li><b>E-Invoicing and Tax Set-up</b><span class="bamt bsmall"></span><span class="bsub"><span>For businesses in Nigeria: know your date, get set up, and feed clean sales into your Financial Model.</span><span><button type="button" data-tax="settings">Check my date</button></span></span></li>
            <li><b>Ledger Terminal</b><span class="bamt bsmall"></span><span class="bsub"><span>Stock, sales, receipts and who owes you, for a business that has outgrown a budget.</span><span><button type="button" data-site="/start/ledger/">Learn more</button></span></span></li>
            <li><b>Budget Plus</b><span class="bamt bsmall">${esc(planOf() === "free" ? (window.XolvePricing && window.XolvePricing.amount ? "From " + money(window.XolvePricing.amount("budgetPersonal", S.currency), S.currency) + "/month" : "") : PLAN_NAMES[planOf()])}</span><span class="bsub"><span>A money plan made from your own figures, monthly check-ins from the Xolve team, and business reports and tax set-asides for businesses.</span><span><button type="button" data-upgrade="">${planOf() === "free" ? "See plans" : "Change plan"}</button></span></span></li>
          </ul>
        </div>
      </div>`;
    const f = document.getElementById("setMain");
    const status = document.getElementById("setStatus");
    f.addEventListener("input", () => { status.className = "bsave__msg is-dirty"; status.textContent = "You have changes that aren't saved yet"; });
    f.addEventListener("submit", (e) => {
      e.preventDefault();
      const notes = [];
      const name = f.bname.value.trim();
      if (name && name !== bk.name) { bk.name = name; notes.push(`renamed to “${name}”`); }
      if (f.currency.value !== S.currency) { S.currency = f.currency.value; notes.push(`currency ${S.currency}`); }
      const exp = num(f.expected.value);
      if (exp !== num(S.expected[S.book])) { S.expected[S.book] = exp; notes.push(`expecting ${money(exp)} a month`); }
      const reg = f.regular.value === "1";
      if (reg !== !!S.regular[S.book]) notes.push(reg ? "steady income: you can now plan pay before it lands" : "changing income: only money that has arrived can be planned");
      S.regular[S.book] = reg;
      const acc = f.accounts.value.split(",").map((a) => a.trim()).filter(Boolean); if (acc.length) S.accounts = [...new Set(acc)];
      const amt = num(f.start.value), date = f.startDate.value || todayStr();
      const st = S.tx.find((t) => t.start && t.book === S.book);
      if (amt > 0) {
        if (st) { if (st.amt !== amt || st.date !== date) notes.push(`opening balance ${money(amt)}`); st.amt = amt; st.date = date; }
        else { S.tx.push({ id: uid(), book: S.book, date, kind: "in", amt, acct: S.accounts[0] || "Bank", note: "Starting balance", start: true }); notes.push(`opening balance ${money(amt)}`); }
      } else if (st) { S.tx = S.tx.filter((t) => t !== st); notes.push("opening balance removed"); }
      save(); render();
      const msg = notes.length ? "Saved: " + notes.join(", ") + "." : "Saved. Everything is up to date.";
      const s2 = document.getElementById("setStatus");
      if (s2) { s2.className = "bsave__msg is-ok"; s2.textContent = "✓ " + msg; s2.closest(".bsave").scrollIntoView({ block: "nearest", behavior: "smooth" }); }
      toast("✓ " + msg);
    });
    el.querySelectorAll("[data-ren]").forEach((b) => b.addEventListener("click", () => {
      const c = S.cats.find((k) => k.id === b.dataset.ren); const n = prompt("What should this category be called?", c.name);
      if (n && n.trim()) { c.name = n.trim().slice(0, 60); save(); render(); toast(`✓ Renamed to “${c.name}”.`); }
    }));
    el.querySelectorAll("[data-arch]").forEach((b) => b.addEventListener("click", () => { const c = S.cats.find((k) => k.id === b.dataset.arch); c.archived = !c.archived; save(); render(); toast(c.archived ? `“${c.name}” is hidden. Its history is kept.` : `“${c.name}” is back.`); }));
    document.getElementById("newCat").addEventListener("submit", (e) => {
      e.preventDefault(); const t = e.target; const name = t.cname.value.trim(); if (!name) { t.cname.focus(); return toast("Give the category a name first."); }
      S.cats.push({ id: uid(), book: S.book, group: t.group.value.trim() || "Other", name: name.slice(0, 60), type: t.type.value }); save(); render(); toast(`✓ “${name}” added. Give it an amount on your plan.`);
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
    wireSyncCard();
    document.getElementById("backup").addEventListener("click", () => { S.backupAt = Date.now(); save(); }, true);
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
      if (!confirm(`Erase ${S.books.length > 1 ? "all your budgets (" + S.books.map((b) => b.name).join(", ") + ")" : "your whole budget"} from this browser? This can't be undone unless you have a backup.`)) return;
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
  // "Came in this month": what makes up the figure, and how to change each part
  function openCameIn() {
    const r = compute(month);
    const ins = bookTx().filter((t) => t.kind === "in" && t.date.startsWith(month)).sort((a, b) => b.date.localeCompare(a.date));
    const start = ins.find((t) => t.start), rest = ins.filter((t) => !t.start);
    const exp = num(S.expected[S.book]), steady = S.regular[S.book];
    const day = (d) => new Date(d + "T12:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" });
    const row = (t, title, sub) => `<li><b>${esc(title)}</b><span class="bamt is-in">+${money(t.amt)}</span>
      <span class="bsub"><span>${esc(sub)}</span><span><button type="button" data-ci-edit="${t.id}">✏️ Change</button> · <button type="button" data-ci-del="${t.id}">Delete</button></span></span></li>`;
    sheet.innerHTML = `<div class="sheet__in bci">
      <div class="sheet__top"><h2>💰 What came in, ${mLabel(month, true)}</h2><button class="sheet__x" type="button" data-close aria-label="Close">×</button></div>
      <p class="bmuted">This total is simply the money you've recorded coming in this month. To change it, change or delete an entry below, or add one you missed.</p>
      <div class="bci__total"><span>Total so far</span><b>${money(r.received)}</b></div>
      ${ins.length ? `<ul class="blist">
        ${start ? row(start, "Money you started with", `Your opening balance · ${day(start.date)} · ${start.acct}`) : ""}
        ${rest.map((t) => row(t, t.note || "Money in", `${day(t.date)} · ${t.acct}`)).join("")}
      </ul>` : `<p class="bok">Nothing recorded yet this month. When pay, a sale or a gift arrives, add it below.</p>`}
      <button type="button" class="bbtn bbtn--neon bci__add" data-ci-add>+ Add money that came in</button>
      <div class="bci__exp">
        <div><b>${steady && exp ? `You expect ${money(exp)} a month` : exp ? `You expect about ${money(exp)} a month` : "No monthly amount set"}</b>
        <small>${steady && exp ? (r.coming > 0 ? `${money(r.coming)} of it hasn't been recorded yet, but because your pay is steady you can already plan it. When it lands, add it above and this gap closes.` : "All of it has arrived ✓") : "Used for your forecasts. Only money you record counts as having arrived."}</small></div>
        <button type="button" class="bbtn bbtn--sm" data-ci-settings>Change</button>
      </div>
    </div>`;
    sheet.showModal();
    sheet.querySelector("[data-ci-add]").addEventListener("click", () => { sheet.close(); openAdd(null, { kind: "in" }); });
    sheet.querySelector("[data-ci-settings]").addEventListener("click", () => {
      sheet.close(); view = "settings"; render();
      const f = document.querySelector('#setMain [name="expected"]'); if (f) { f.scrollIntoView({ behavior: "smooth", block: "center" }); f.focus({ preventScroll: true }); f.select(); }
    });
    sheet.querySelectorAll("[data-ci-edit]").forEach((b) => b.addEventListener("click", () => { sheet.close(); openAdd(S.tx.find((x) => x.id === b.dataset.ciEdit)); }));
    sheet.querySelectorAll("[data-ci-del]").forEach((b) => b.addEventListener("click", () => {
      const t = S.tx.find((x) => x.id === b.dataset.ciDel);
      if (!t || !confirm(`Delete ${money(t.amt)}${t.start ? " (the money you started with)" : ""}?`)) return;
      S.tx = S.tx.filter((x) => x.id !== t.id && !(t.link && x.id === t.link.id));
      save(); render(); openCameIn(); toast("Deleted.");
    }));
  }

  function openAdd(edit, preset) {
    const t = edit || { kind: "out", date: todayStr(), acct: S.lastAcct || S.accounts[0], ...(preset || {}) };
    const n = usage();
    const cats = bookCats().filter((c) => c.id === t.cat || !c.archived).sort((a, b) => (n[b.id] || 0) - (n[a.id] || 0));
    const isBiz = book().kind === "business";
    const others = S.books.filter((b) => b.id !== S.book).sort((a, b) => (a.kind === "personal" ? 0 : 1) - (b.kind === "personal" ? 0 : 1));
    sheet.innerHTML = `<form class="sheet__in" id="addForm" method="dialog" novalidate>
      <div class="sheet__top"><h2 id="sheetTitle">${edit ? "Change entry" : "Add money in or out"}</h2><button class="sheet__x" type="button" data-close aria-label="Close">×</button></div>
      ${edit ? "" : `<div id="addAi" hidden></div>`}
      <div class="bseg" role="group" aria-label="Money in or out"><button type="button" data-kind="out" class="${t.kind === "out" ? "is-on" : ""}">Money out</button><button type="button" data-kind="in" class="${t.kind === "in" ? "is-on" : ""}">Money in</button></div>
      ${!edit && bookTx().filter((x) => !x.start).length < 3 ? `<p class="baddhelp" id="addHelp"></p>` : ""}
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
      ${others.length && !edit ? `<div class="bf" id="ownerLink" hidden><label class="bcheck"><input type="checkbox" name="link" checked> <span>Also record it as money in to ${others.length > 1 ? "another of my budgets:" : `my ${esc(others[0].name)} budget`}</span></label>${others.length > 1 ? `<select name="linkTo" aria-label="Which budget">${others.map((b) => `<option value="${b.id}">${esc(b.name)}</option>`).join("")}</select>` : ""}</div>` : ""}
      <p class="oerr" id="addErr" hidden style="color:#B42318;margin:0"></p>
      <div class="bbtns" style="margin-top:0"><button class="bbtn bbtn--ink" type="submit">${edit ? "Save changes" : "Save"}</button>${edit ? "" : `<button class="bbtn" type="button" id="saveMore">Save and add another</button>`}</div>
    </form>`;
    const f = document.getElementById("addForm");
    let kind = t.kind;
    if (!edit && cats.length) aiBox(document.getElementById("addAi"), { title: "Just say it", placeholder: isBiz ? "e.g. bought stock 45k, fuel 8k, sold 60k today" : "e.g. fuel 10k, lunch 3,500 and airtime 2k yesterday", button: "Fill it in", rows: 2, max: 600,
      sends: "your category names",
      go: async (text) => { const r = await XolveAI.ask("spend", { text, currency: cur(), cats: cats.map((c) => c.name).slice(0, 80) });
        if (!r.entries.length) return `<p>${esc(r.missing || "We couldn't find an amount in that. Say what it was and how much.")}</p>`;
        reviewSpend(r.entries, r.missing); return ""; } });
    const ownerLink = document.getElementById("ownerLink");
    const syncOwner = () => { if (!ownerLink) return; const c = S.cats.find((k) => k.id === (f.querySelector("input[name=cat]:checked") || {}).value); ownerLink.hidden = !(kind === "out" && c && c.ownerPay); };
    f.querySelectorAll(".bseg button").forEach((b) => b.addEventListener("click", () => {
      kind = b.dataset.kind;
      f.querySelectorAll(".bseg button").forEach((x) => x.classList.toggle("is-on", x === b));
      document.getElementById("catPick").hidden = kind === "in"; document.getElementById("inFrom").hidden = kind !== "in"; document.getElementById("noteF").hidden = kind === "in";
      syncOwner(); paintHelp();
    }));
    f.addEventListener("change", syncOwner); syncOwner();
    const addHelp = document.getElementById("addHelp");
    const paintHelp = () => {
      if (!addHelp) return;
      const eg = cats.find((c) => /food|stock/i.test(c.name)) || cats[0];
      addHelp.innerHTML = kind === "in" ? `<b>1</b> Type the amount. <b>2</b> Say who it came from. <b>3</b> Save.` : `<b>1</b> Type the amount. <b>2</b> Tap what it was for. <b>3</b> Save.${eg ? ` For example, ${isBiz ? "you restock" : "you buy food"} for ${egMoney("", "3,500")}: type ${num(cur() === "NGN" ? 3500 : 35)}, then tap ${esc(eg.name)}.` : ""} Not sure which? Pick the closest; you can change it later.`;
    };
    paintHelp();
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
        const to = f.linkTo ? f.linkTo.value : others[0].id;
        const twin = { id: uid(), book: to, kind: "in", amt, date: rec.date, acct: rec.acct, note: `Pay from ${book().name}`, link: { book: S.book, id: rec.id } };
        rec.link = { book: to, id: twin.id }; S.tx.push(twin);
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
        ["Debt", 0, 10, "Loans and cards, not counting a mortgage. Going higher for a while to clear it faster is fine."],
        ["Wants", 10, 20, "Eating out, clothes, fun and giving. Enjoy it, once the groups above are covered."],
      ],
      tips: [
        ["Pay yourself first", "The day money comes in, fund your pots before you spend. What's left is yours to spend without guilt."],
        ["Emergency fund", "Build up 3 months of needs. Make it 6 if your income goes up and down or people depend on you. Keep it where you can get it within a day."],
        ["Beat price rises", `Prices are rising about ${INFLATION.rate}% a year (${INFLATION.label}), so money sitting idle loses value. Savings you won't touch for a year can go into a money market fund or treasury bills from a provider licensed by the SEC or CBN.`],
        ["Costly debt first", "Loan apps, overdrafts and card debt cost far more than savings earn. Highest interest first saves the most; smallest first gives quick wins. Pick the one you'll stick to, and don't borrow to cover everyday spending."],
        ["Keep debt small", "Try to keep loan and card payments to about a tenth of your take-home pay, not counting a mortgage."],
        ["Plan on a low month", "If your income moves, budget on a month you can count on, not your best one. In good months, send the extra to your cushion and goals first."],
        ["Step up slowly", "Save 1% more every few months, or each time your pay goes up. You'll hardly feel it."],
        ["Look back monthly", "Take ten minutes at the end of each month: what went over, what you didn't need, what to change."],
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
    let inc = Math.max(r.received, S.expected[S.book] || 0) || plan;
    if (r.ready >= 0) inc = Math.max(inc, plan); // money from earlier months is part of what's being shared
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
    const rows = G.groups.filter(([g]) => g !== "Debt" || cats.some((c) => c.group === "Debt")).map(([g, lo, hi, text]) => {
      const amt = sum(cats.filter((c) => c.group === g), (c) => r.rows[c.id].plan);
      const pct = B.base > 0 ? (amt / B.base) * 100 : 0;
      let state = !B.base || !amt ? "none" : pct < lo ? "low" : pct > hi ? "high" : "ok";
      // Saving more than usual, or spending less on wants or running costs, is fine.
      const fine = (state === "high" && (g === "Pots" || g === "Debt")) || (state === "low" && (g === "Wants" || g === "Running costs"));
      const verdict = fine ? (state === "high" ? "Above the usual range: fine, if your needs are covered ✓" : "Below the usual range: fine if that's your choice ✓")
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
      <div id="askAi" hidden style="margin-bottom:16px"></div>
      <div class="bgrid">
        <div class="bcard2">
          <h3>Allocation guide: ${kind === "business" ? "business" : "personal"} budget</h3>
          <p class="bmuted">How ${mLabel(month, true)}'s plan compares with the ranges most money guides recommend. ${esc(G.base)}: <b>${money(B.base)}</b>.${B.base ? "" : " Add your expected money in (Settings) or plan some amounts to see your split."}</p>
          ${margin !== null ? `<p class="bnote">Cost of sales is ${money(B.cos)} of ${money(B.inc)} coming in, so your margin is about <b>${margin}%</b>. ${margin < 20 ? "That's thin: check your prices and what you pay suppliers." : "Keep an eye on it as prices rise."}</p>` : ""}
          <div class="bguide">${rows}</div>
          ${splitOf() && splitOf().v === 2 ? checksHtml(kind, splitOf().lines, { c: cur(), regular: S.regular[S.book] }, true) + `<p><button type="button" class="bbtn bbtn--sm" data-split-edit>Change my split</button></p>` : ""}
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
    paintAsk(document.getElementById("askAi"));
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
          : "Tell us your pay, rent, family, debts and savings. Get your own split of every ₦aira, a step-by-step order (emergency fund, costly debt, rent, then growing your money), then put it into your budget in one tap."}</p></div></div>
        ${planOf() === "personal-plus" && kind === "business" ? `<p class="bnote">You're on Personal Plus, which covers your personal budget. Business budgets need Business Plus.</p>` : ""}
        ${plusCards(want)}
        <p class="bsmall bmuted">Paid online? It switches on straight away. Paid by invoice? As soon as Xolve confirms it. <button type="button" class="blink" data-plan-refresh>Check my plan</button></p>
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
    const c = S ? S.currency : START.currency || "NGN";
    const price = (key, y) => (P && P.amount ? P.amount(key, c, y) : 0);
    const cards = [
      ["personal-plus", "Personal Plus", "budgetPersonal", "Your own money plan, a step-by-step order, a monthly check-in from a Xolve person, help within a working day."],
      ["business-plus", "Business Plus", "budgetBusiness", "Business money plan, monthly tax set-aside, a monthly one-page report for your bank, 20% off a Financial Model. Includes Personal Plus."],
      ["business-pro", "Business Pro", "budgetPro", "Everything in Business Plus, with a Xolve Financial Model built from your budget and kept up to date. Three levels, from a yearly forecast to a 3-year investor model."],
    ];
    return `<div class="bplus__cards">${cards.map(([k, name, key, text]) => `<div class="bplus__card ${k === highlight ? "is-star" : ""}">
      <b>${name}</b><span class="bplus__price">${price(key) ? (k === "business-pro" ? "<small>from </small>" : "") + money(price(key), c) + "<small>/month</small>" : ""}</span>
      ${price(key, true) ? `<span class="bsmall bmuted">or ${k === "business-pro" ? "from " : ""}${money(price(key, true), c)} a year</span>` : ""}<p class="bmuted">${text}</p>
      <button class="bbtn ${k === highlight ? "bbtn--neon" : ""} bbtn--sm" type="button" data-upgrade="${k === "business-pro" ? "" : k}">${k === "business-pro" ? "See the Pro plans" : "Choose " + name}</button></div>`).join("")}</div>
      <p class="bsmall bmuted">Paying yearly costs less. <button type="button" class="blink" data-upgrade="">Compare plans</button></p>`;
  }


  // Ask the server which plan this account is on (set by the Xolve team after payment).
  let planChecked = 0;
  function refreshPlan(force) {
    if (!ACCOUNT || (!force && Date.now() - planChecked < 10 * 60000)) return Promise.resolve();
    planChecked = Date.now();
    return fetch(API_BASE + "me?id=" + installId(), { cache: "no-store" }).then((r) => r.json()).then((d) => {
      if (!d || !d.signedUp || !d.account || !ACCOUNT) return;
      const was = planOf();
      ACCOUNT.payOnline = !!d.payOnline; takePlan(d.account);
      if (planOf() !== was) { render(); if (planOf() !== "free") toast(`${PLAN_NAMES[planOf()]} is on. Thank you!`); }
      else if (force) toast(planOf() === "free" ? "Not switched on yet. It will be as soon as your payment is confirmed." : `You're on ${PLAN_NAMES[planOf()]}.`);
    }).catch(() => { if (force) toast("Can't reach Xolve right now. Try again when you're online."); });
  }


  // ---------- Members: the premium side of the planner ----------
  const isMember = () => !!ACCOUNT && planOf() !== "free" && !(S && S.demo);
  const planShort = () => /^business-pro/.test(planOf()) ? "Pro" : "Plus";
  const planDaysLeft = () => { const u = ACCOUNT && ACCOUNT.planUntil; if (!u) return null; const d = Math.floor((new Date(u + "T23:59:59") - Date.now()) / 864e5); return isNaN(d) ? null : d; };
  const syncLine = () => syncOn() ? (SY.dirty ? "⏳ Backing up your latest changes" : `☁️ Backed up ${esc(ago(SY.at)) || "and safe"}`) : "☁️ Backup and sync is ready to turn on";
  function memberTools() {
    const biz = /^business-/.test(planOf());
    const mail = (subject) => `mailto:get.xolutions@gmail.com?subject=${encodeURIComponent(subject + " (@" + (ACCOUNT ? ACCOUNT.username : "") + ")")}`;
    const t = [
      ["data-view=\"forecast\"", "🔭", "Look further ahead", "Your next 12, 24 or 36 months"],
      ["data-do=\"sync\"", "☁️", "Backup and sync", syncOn() ? (SY.dirty ? "Backing up…" : "On · " + (ago(SY.at) || "safe")) : "Turn it on in a minute"],
      ["data-view=\"advice\"", "🧭", "My money plan", "Advice built from your own figures"],
    ];
    if (biz) t.push([`data-href="${mail("Accounting Advisory request")}"`, "🧾", "Accounting Advisory", "Ask how to treat any budget line"]);
    t.push([`data-href="${mail("Budget Plus help")}"`, "💬", "Talk to Xolve", "A real person, within 1 working day"]);
    return t;
  }
  const memberToolsHtml = () => `<div class="bperks">${memberTools().map(([attr, ic, t, s]) => {
    const inner = `<span class="bperk__i" aria-hidden="true">${ic}</span><b>${t}</b><small>${esc(s)}</small>`;
    return attr.startsWith("data-href") ? `<a class="bperk" href="${attr.slice(11, -1)}">${inner}</a>` : `<button type="button" class="bperk" ${attr}>${inner}</button>`;
  }).join("")}</div>`;
  function wireMemberTools(root, after) {
    root.querySelectorAll("button.bperk").forEach((b) => b.addEventListener("click", (e) => {
      e.stopPropagation();
      if (b.dataset.do) return doAction(b.dataset.do);   // opens over this pop-up, with a way back
      if (after) after();
      view = b.dataset.view; render(); window.scrollTo({ top: app.offsetTop - 80 });
    }));
  }
  function openMember() {
    const a = ACCOUNT; if (!a) return;
    const d = planDaysLeft();
    const plan = planOf();
    at("member", openMember);
    sheet.innerHTML = `<div class="sheet__in bmemx">
      ${sheetTop("Your membership")}
      <div class="bmcard" role="img" aria-label="${esc(PLAN_NAMES[plan])} membership card">
        <div class="bmcard__top"><span class="bmcard__brand">Xolve</span><span class="bmcard__tier">✦ ${esc(PLAN_NAMES[plan])}</span></div>
        <div class="bmcard__chip" aria-hidden="true"></div>
        <div class="bmcard__name">${esc(a.name || a.username)}</div>
        <div class="bmcard__row"><span>@${esc(a.username)}</span><span>${a.planUntil ? `${a.planCancelled ? "Ends" : "Paid up to"} <b>${esc(niceDate(a.planUntil))}</b>` : "Active"}</span></div>
      </div>
      ${d !== null && d <= 14 && !a.planCancelled ? `<p class="bnote">${d <= 0 ? "Your plan ends <b>today</b>. Add time now and nothing stops." : `Your plan ends in <b>${d} day${d === 1 ? "" : "s"}</b>. Add time now and nothing stops.`}</p>` : ""}
      <h3 class="bmemx__h">Your ${planShort()} tools</h3>
      ${memberToolsHtml()}
      <div class="bbtns bmemx__go"><button class="bbtn bbtn--neon" type="button" data-upgrade="${esc(plan)}">Add more time</button><button class="bbtn" type="button" data-myplan>Manage my plan</button></div>
      <p class="bsmall bmuted">Thank you for backing Xolve. Your membership keeps the planner growing, and you'll always hear first about what's new.</p>
    </div>`;
    wireMemberTools(sheet, () => sheet.close());
    showSheet();
  }

  // ---------- "What you get with Budget Plus": one page, opened from every upgrade moment ----------
  // Leads with the thing the person was just trying to do, then the rest, a price per day, and why it pays for itself.
  const PLUS_PERKS = {
    forecast: ["🔭", "See up to 3 years ahead", "Your cash month by month for 12, 24 or 36 months, with a good year and a tough year, and a warning before cash runs short."],
    budgets: ["🗂️", "As many budgets as you like", "Home, shop, side hustle, a wedding: each with its own name, plan and records. Free accounts have 3."],
    plan: ["🧭", "My money plan", "Your own split of every ₦aira, built from your pay, rent, family and debts, with a step-by-step order to follow."],
    scan: ["📸", "Scan a paper budget", "Take a photo of a written budget and we break it down into your plan."],
    person: ["💬", "A real person on your side", "A monthly check-in from Xolve on WhatsApp or email, and answers within 1 working day."],
    tax: ["🧾", "Tax set aside every month", "A monthly amount for VAT and tax, so the bill never catches your business out."],
    report: ["📄", "A one-page report for your bank", "Every month, your figures in the format banks and partners like to see."],
    advice: ["🧮", "Accounting Advisory", "Ask Xolve how to treat any budget line: running cost or asset, tax-deductible or not, VAT and depreciation."],
    model: ["📈", "20% off a Financial Model", "When you're ready for a loan or investors, your budget becomes a full model, for less."],
  };
  const PLUS_HOOK = {
    cashflow: "You've seen the next 3 months. See the next 36.",
    forecast: "Know where your money is heading, not just where it's been.",
    budgets: "You've filled your 3 free budgets. With Plus, there's no limit.",
    scan: "Got a budget on paper? Snap it and you're done.",
    plan: "Advice built from your own figures, not a one-size-fits-all rule.",
    header: "Everything you have now, plus the tools that make money stick.",
    home: "Everything you have now, plus the tools that make money stick.",
  };
  const FOCUS = { cashflow: "forecast", forecast: "forecast", budgets: "budgets", scan: "scan", plan: "plan" };

  const isBizNow = () => (S ? book().kind === "business" : START.who === "business");
  function openPlus(where = "header") {
    hello("upsell", { where: "plus-sheet-" + where });
    const biz = isBizNow();
    const want = biz ? "business-plus" : "personal-plus";
    const P = window.XolvePricing, c = S ? S.currency : START.currency || "NGN";
    const m = P && P.amount ? P.amount(biz ? "budgetBusiness" : "budgetPersonal", c) : 0;
    const y = P && P.amount ? P.amount(biz ? "budgetBusiness" : "budgetPersonal", c, true) : 0;
    const perDay = m ? money(Math.round(m / 30), c) : "";
    const keys = biz ? ["forecast", "tax", "report", "advice", "budgets", "plan", "model", "person"] : ["forecast", "plan", "budgets", "scan", "person"];
    const first = FOCUS[where];
    const order = first ? [first, ...keys.filter((k) => k !== first)] : keys;
    const own = planOf() !== "free";
    at("plus", () => openPlus(where));
    sheet.classList.add("sheet--wide");
    sheet.innerHTML = `<div class="sheet__in bplusx">
      ${sheetTop(biz ? "✨ Do more with Business Plus" : "✨ Do more with Budget Plus")}
      <p class="bplusx__hook">${esc(PLUS_HOOK[where] || PLUS_HOOK.header)}</p>
      ${own && biz ? `<p class="bnote">You're on Personal Plus, which covers your personal budget. Business budgets need Business Plus.</p>` : ""}
      <ul class="bplusx__list">${order.map((k, i) => { const [ic, t, d] = PLUS_PERKS[k]; return `<li class="${i === 0 && first ? "is-focus" : ""}"><span aria-hidden="true">${ic}</span><div><b>${t}</b><small>${d}</small></div></li>`; }).join("")}</ul>
      ${perDay ? `<div class="bplusx__price"><div><b>About ${perDay} a day</b><span>${money(m, c)} a month${y ? `, or ${money(y, c)} a year (${12 * m > y ? "save " + money(12 * m - y, c) : "best value"})` : ""}</span></div>
        <p>If it helps you hold on to just ${money(m, c)} a month that would otherwise slip away, it has paid for itself.</p></div>` : ""}
      <div class="bbtns bplusx__go"><button class="bbtn bbtn--neon" type="button" data-upgrade="${want}">Get ${biz ? "Business Plus" : "Personal Plus"}</button>${biz ? `<button class="bbtn" type="button" data-upgrade="">See Business Pro (with a Financial Model)</button>` : `<button class="bbtn" type="button" data-plus-biz>I run a business</button>`}</div>
      <p class="bplusx__trust">🔒 Pay by card, bank transfer or USSD · No automatic charges: it simply stops when your time ends · Everything you've recorded, and your backup, stay free</p>
    </div>`;
    const bz = sheet.querySelector("[data-plus-biz]");
    if (bz) bz.addEventListener("click", () => upgrade("business-plus"));
    showSheet();
  }
  // A small "you've reached a Plus feature" card for the places where people want to go further.
  const plusNudge = (where, title, text, cta = "See what you get") =>
    `<div class="bnudge"><span class="bnudge__i" aria-hidden="true">✨</span><div><b>${title}</b><small>${text}</small></div><button type="button" class="bbtn bbtn--sm bbtn--neon" data-plus="${where}">${cta}</button></div>`;
  const plusPerDay = () => { const P = window.XolvePricing; const m = P && P.amount && S ? P.amount(book().kind === "business" ? "budgetBusiness" : "budgetPersonal", S.currency) : 0; return m ? money(Math.round(m / 30), S.currency) : ""; };
  const isFree = () => !!ACCOUNT && planOf() === "free" && !(S && S.demo);

  // ---------- Paying online (Paystack: card, bank transfer or USSD) ----------
  // The price is set by the Xolve server, never by this page. Each payment covers a month or a year: no automatic charges.
  const PAY_KEY = "xolve-budget-pay";
  const PRICE_KEY = { "personal-plus": "budgetPersonal", "business-plus": "budgetBusiness", "business-pro": "budgetPro", "business-pro-growth": "budgetProGrowth", "business-pro-premier": "budgetProPremier" };
  const apiGet = (path) => fetch(API_BASE + path, { cache: "no-store" }).then(async (r) => Object.assign(await r.json().catch(() => ({})), { _status: r.status }));
  const apiPost = (path, body) => fetch(API_BASE + path, { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify(body) })
    .then(async (r) => Object.assign(await r.json().catch(() => ({})), { _status: r.status }));
  const niceDate = (iso) => (/^\d{4}-\d{2}-\d{2}$/.test(iso || "") ? new Date(iso + "T12:00").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : iso || "");
  const canPayOnline = (plan) => !!(ACCOUNT && PRICE_KEY[plan] && (!S || S.currency === "NGN"));

  function upgradeByInvoice(plan) {
    if (sheet.open) sheet.close();
    let path = "/start/budget/" + (plan ? "?plan=" + plan + "#order" : "");
    // The Windows / Mac apps can't share the browser's storage: pass who is upgrading after "#" (never sent to a server).
    if (IS_DESKTOP && ACCOUNT && plan) path = "/start/budget/?plan=" + plan + "#acct=" + b64url(JSON.stringify({ username: ACCOUNT.username, name: ACCOUNT.name }));
    openSite(path);
  }
  function upgrade(plan) {
    if (plan && PLAN_ORDER.indexOf(plan) < PLAN_ORDER.indexOf(planOf())) return toast(`${PLAN_NAMES[planOf()]} already includes that. You can choose a smaller plan when this one ends.`);
    hello("upsell", { where: "plus-" + (plan || "compare") });
    if (!canPayOnline(plan)) return upgradeByInvoice(plan);
    if (ACCOUNT.payOnline === false) return upgradeByInvoice(plan);
    openPay(plan);
  }

  function openPay(plan) {
    const P = window.XolvePricing;
    const key = PRICE_KEY[plan];
    const m = P && P.amount ? P.amount(key, "NGN") : 0, y = P && P.amount ? P.amount(key, "NGN", true) : 0;
    const renewing = planOf() === plan;
    const needMail = !(ACCOUNT.email);
    const up = !renewing && planOf() !== "free", extra = up && MYPLAN && MYPLAN.carry ? MYPLAN.carry[plan] : 0;
    at("pay", () => openPay(plan));
    sheet.classList.remove("sheet--wide");
    sheet.innerHTML = `<div class="sheet__in">
      ${sheetTop(`${renewing ? "Add time to" : up ? "Move up to" : "Switch on"} ${esc(PLAN_NAMES[plan])}`, true)}
      <p class="bmuted">${renewing && ACCOUNT.planUntil ? `You're paid up to <b>${esc(niceDate(ACCOUNT.planUntil))}</b>. Paying again adds time on top of that.` : "Pay with your card, a bank transfer or USSD. It switches on the moment your payment goes through."}</p>
      ${up && ACCOUNT.planUntil ? `<p class="bnote">You won't pay twice. ${extra ? `The time left on ${esc(PLAN_NAMES[planOf()])} becomes <b>${extra} extra day${extra === 1 ? "" : "s"}</b> on ${esc(PLAN_NAMES[plan])}.` : `The time left on ${esc(PLAN_NAMES[planOf()])} is turned into extra days on ${esc(PLAN_NAMES[plan])}.`}</p>` : ""}
      <div class="bpay">
        <button type="button" class="bpay__opt" data-cycle="month"><b>Monthly</b><span class="bpay__amt">${m ? money(m, "NGN") : ""}</span><small>for 1 month</small></button>
        <button type="button" class="bpay__opt is-star" data-cycle="year"><span class="bpay__tag">Best value</span><b>Yearly</b><span class="bpay__amt">${y ? money(y, "NGN") : ""}</span><small>${m && y && 12 * m > y ? `for 12 months · you save ${money(12 * m - y, "NGN")}` : "for 12 months"}</small></button>
      </div>
      ${needMail ? `<label class="bf">Email for your receipt<input type="email" id="payMail" autocomplete="email" placeholder="you@example.com"></label>` : ""}
      <p class="bpay__safe">🔒 You pay on Paystack's secure page. Xolve never sees your card or bank details.<br>No automatic charges: each payment covers the time you choose, and we'll remind you here before it ends.</p>
      <p id="payMsg" class="bsmall" role="status"></p>
      <p class="bsmall bmuted">Prefer to pay by invoice? <button type="button" class="blink" data-pay-invoice>Ask Xolve for one</button></p>
    </div>`;
    const msg = (t, bad) => { const el = document.getElementById("payMsg"); el.textContent = t; el.className = "bsmall" + (bad ? " bbad" : ""); };
    sheet.querySelector("[data-pay-invoice]").addEventListener("click", () => upgradeByInvoice(plan));
    sheet.querySelectorAll("[data-cycle]").forEach((b) => b.addEventListener("click", async () => {
      const mail = document.getElementById("payMail");
      if (mail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail.value.trim())) { msg("Add your email so Paystack can send your receipt.", true); mail.focus(); return; }
      sheet.querySelectorAll("[data-cycle]").forEach((x) => { x.disabled = true; });
      msg("Opening Paystack's secure page…");
      try {
        const d = await apiPost("pay/start", { id: installId(), plan, cycle: b.dataset.cycle, email: mail ? mail.value.trim() : undefined, app: APP });
        if (d._status === 503) { ACCOUNT.payOnline = false; sheet.close(); upgradeByInvoice(plan); return; }
        if (!d.ok || !d.url) throw new Error(d.error || "The payment page didn't open. Please try again.");
        try { localStorage.setItem(PAY_KEY, JSON.stringify({ ref: d.reference, plan, at: Date.now() })); } catch (e) { /* storage blocked */ }
        hello("upsell", { where: "pay-" + plan + "-" + b.dataset.cycle });
        if (IS_DESKTOP) {
          openSite(d.url); watchPayment();
          msg("Finish paying in your browser. This window switches on by itself as soon as it goes through.");
          return;
        }
        location.href = d.url;
      } catch (e) {
        msg(e.message || "Can't reach Xolve right now. Check your internet and try again.", true);
        sheet.querySelectorAll("[data-cycle]").forEach((x) => { x.disabled = false; });
      }
    }));
    showSheet();
  }

  // ---------- My plan: what you're on, moving up, cancelling, and what you've paid ----------
  // Nothing renews by itself, so cancelling means: keep everything until the paid-up date, then move to Free, with no reminders.
  const PLAN_ORDER = Object.keys(PLAN_NAMES);
  let MYPLAN = null;
  function takePlan(a) {
    ACCOUNT.plan = a.plan || "free"; ACCOUNT.planUntil = a.planUntil || ""; ACCOUNT.planCancelled = !!a.planCancelled;
    try { localStorage.setItem(ACCOUNT_KEY, JSON.stringify(ACCOUNT)); } catch (e) { /* storage blocked */ }
  }
  const payName = (p) => (p === "invoice-plus" ? "Invoice Plus" : PLAN_NAMES[p] || p);
  function planHtml(asking, failed) {
    const plan = planOf(), free = plan === "free", a = ACCOUNT, d = planDaysLeft(), M = MYPLAN;
    const P = window.XolvePricing, c = S ? S.currency : START.currency || "NGN", rank = PLAN_ORDER.indexOf(plan);
    const price = (k) => { const m = P && P.amount ? P.amount(PRICE_KEY[k], c) : 0; return m ? `${k === "business-pro" ? "from " : ""}${money(m, c)}<small>/month</small>` : ""; };
    const about = {
      "personal-plus": "Your own money plan, 3 years ahead, scanning, and no limit on budgets.",
      "business-plus": "All of that for a business: tax set aside, a monthly report for your bank, Accounting Advisory and Invoice Plus.",
      "business-pro": "Business Plus, with a Xolve Financial Model built from your budget and kept up to date.",
    };
    const until = esc(niceDate(a.planUntil)), left = d === null ? "" : d <= 0 ? "ends today" : `${d} day${d === 1 ? "" : "s"} left`;
    const now = free ? `<p>The full planner, up to ${FREE_BOOKS} budgets, and Backup and sync on all your devices. Yours for as long as you like.</p>
        <div class="bbtns"><button class="bbtn bbtn--neon" type="button" data-plus="header">✨ See what Plus adds</button></div>`
      : asking ? `<p><b>Cancel ${esc(PLAN_NAMES[plan])}?</b></p>
        <p>${a.planUntil ? `You keep everything until <b>${until}</b>. After that you move to Free.` : "You'll move to Free when your plan ends."} Your budgets, records and backup all stay, and we won't remind you to renew.</p>
        <div class="bbtns"><button class="bbtn bbtn--bad" type="button" data-plan-do="cancel">Yes, cancel it</button><button class="bbtn bbtn--ink" type="button" data-plan-ask="">Keep my plan</button></div>`
      : a.planCancelled ? `<p><b>Cancelled.</b> You keep everything until <b>${until}</b> (${left}), then you move to Free. Nothing more to pay.</p>
        <div class="bbtns"><button class="bbtn bbtn--neon" type="button" data-plan-do="keep">Keep my plan after all</button></div>`
      : `<p>${a.planUntil ? `Paid up to <b>${until}</b> · ${left}.` : "Active."} Nothing is ever charged by itself: you add time when you want it.</p>
        <div class="bbtns"><button class="bbtn bbtn--neon" type="button" data-upgrade="${plan}">Add more time</button><button class="bbtn" type="button" data-plan-ask="1">Cancel my plan</button></div>`;
    const ups = ["personal-plus", "business-plus", "business-pro"].filter((k) => PLAN_ORDER.indexOf(k) > rank);
    const inv = M && M.account, pays = M && M.payments;
    return `<section class="bplan__now ${free ? "" : "is-plus"}"><div class="bplan__h"><h3>${esc(PLAN_NAMES[plan])}</h3><span class="bplan__tag">${free ? "Your plan" : a.planCancelled ? "Ending" : "On ✓"}</span></div>${now}</section>
      ${ups.length ? `<h3 class="bmemx__h">${free ? "Choose a plan" : "Move up"}</h3><ul class="bplan__list">${ups.map((k) => { const x = M && M.carry && M.carry[k]; return `<li><div><b>${k === "business-pro" ? "Business Pro" : PLAN_NAMES[k]}</b> <span class="bplan__p">${price(k)}</span><small>${about[k]}${x ? ` <b>Your time left becomes ${x} extra day${x === 1 ? "" : "s"}.</b>` : ""}</small></div><button class="bbtn bbtn--sm bbtn--ink" type="button" data-upgrade="${k === "business-pro" ? "" : k}">${k === "business-pro" ? "See the 3 levels" : free ? "Choose" : "Move up"}</button></li>`; }).join("")}</ul>` : ""}
      ${rank > 1 ? `<p class="bsmall bmuted">Want a smaller plan? Cancel this one. When it ends, choose the one you'd like.</p>` : ""}
      ${inv && inv.invoicePlus ? `<p class="bsmall"><b>Invoice Plus:</b> ${/^business-/.test(plan) ? "included in your plan." : `paid up to ${esc(niceDate(inv.invoicesUntil))}.`} <button type="button" class="blink" data-plan-inv>Open Invoice Maker</button></p>` : ""}
      <h3 class="bmemx__h">Your payments</h3>
      ${failed ? `<p class="bmuted">We can't reach Xolve right now, so your payments can't be shown. Try again when you're online.</p>` : !pays ? `<p class="bmuted">Getting your payments…</p>` : pays.length ? `<ul class="bplan__pays">${pays.map((p) => `<li><div><b>${esc(payName(p.plan))}</b><small>${esc(niceDate(String(p.paidAt || "").slice(0, 10)))} · ${p.cycle === "year" ? "12 months" : "1 month"}${p.until ? ` · paid up to ${esc(niceDate(p.until))}` : ""}</small><small class="bplan__ref">Ref ${esc(p.reference)}</small></div><span class="bamt">${money(p.amount, p.currency)}</span></li>`).join("")}</ul>` : `<p class="bmuted">Nothing paid online yet.</p>`}
      <p class="bsmall bmuted">Something not right with a payment? <a href="mailto:get.xolutions@gmail.com?subject=${encodeURIComponent("My plan (@" + a.username + ")")}">Email the Xolve team</a>.</p>`;
  }
  function openPlan() {
    if (!ACCOUNT) return openAccount("signin");
    at("plan", openPlan);
    sheet.classList.remove("sheet--wide");
    const who = ACCOUNT.username;
    if (MYPLAN && MYPLAN.account.username !== who) MYPLAN = null;
    sheet.innerHTML = `<div class="sheet__in bplan">${sheetTop("My plan")}<div class="bplan__body" id="planBody">${planHtml()}</div></div>`;
    const body = document.getElementById("planBody");
    let failed = false;
    const paint = (asking) => { if (body.isConnected && ACCOUNT) body.innerHTML = planHtml(asking, failed); };
    const focusFirst = () => { const b = body.querySelector(".bplan__now button"); if (b) b.focus({ preventScroll: true }); };
    body.addEventListener("click", async (e) => {
      const b = e.target.closest("button"); if (!b) return;
      if (b.hasAttribute("data-plan-inv")) { sheet.close(); return goInvoices(); }
      if (b.dataset.planAsk !== undefined) { paint(!!b.dataset.planAsk); return focusFirst(); }
      if (!b.dataset.planDo) return;
      const act = b.dataset.planDo; b.disabled = true;
      try {
        const d = await apiPost("myplan", { id: installId(), action: act });
        if (!d.ok) throw new Error(d.error);
        takePlan(d.account); if (MYPLAN) MYPLAN.account = d.account;
        render(); paint(); focusFirst();
        toast(act === "cancel" ? `Cancelled. You keep everything until ${niceDate(ACCOUNT.planUntil)}.` : "✓ Your plan stays on.");
      } catch (x) { b.disabled = false; toast(x.message || "Can't reach Xolve right now. Try again when you're online."); }
    });
    showSheet();
    apiGet("myplan?id=" + installId()).then((d) => {
      if (!ACCOUNT || ACCOUNT.username !== who) return;
      if (!d.ok) { failed = true; return paint(); }
      const was = planOf() + ACCOUNT.planUntil; MYPLAN = d; takePlan(d.account);
      if (planOf() + ACCOUNT.planUntil !== was) render();
      paint();
    }).catch(() => { failed = true; paint(); });
  }

  // Windows / Mac app: the person pays in their browser; keep asking until the plan is on.
  let payWatch = 0;
  function watchPayment() {
    clearInterval(payWatch);
    const was = planOf(), wasUntil = ACCOUNT && ACCOUNT.planUntil, until = Date.now() + 20 * 60000;
    payWatch = setInterval(() => {
      if (Date.now() > until || !ACCOUNT) return clearInterval(payWatch);
      planChecked = 0;
      refreshPlan().then(() => {
        if (ACCOUNT && (planOf() !== was || ACCOUNT.planUntil !== wasUntil)) { clearInterval(payWatch); paidCelebration(planOf(), ACCOUNT.planUntil); }
      });
    }, 5000);
  }

  function paidCelebration(plan, until) {
    sheet.innerHTML = `<div class="sheet__in bpaid">
      <div class="sheet__top"><h2 id="sheetTitle">Thank you! 🎉</h2><button class="sheet__x" type="button" data-close aria-label="Close">×</button></div>
      <div class="bpaid__badge" aria-hidden="true">✨</div>
      <p><b>${esc(PLAN_NAMES[plan] || "Budget Plus")} is on${until ? `, paid up to ${esc(niceDate(until))}` : ""}.</b></p>
      <p class="bmuted">Paystack has emailed you a receipt. Everything in your plan is unlocked on every device you sign in to.</p>
      <div class="bbtns"><button class="bbtn bbtn--neon" type="button" data-close>Let's go</button>${!syncOn() ? `<button class="bbtn" type="button" id="paidSync">☁️ Turn on Backup and sync</button>` : ""}</div>
    </div>`;
    const ps = document.getElementById("paidSync");
    if (ps) ps.addEventListener("click", openSync);
    if (!sheet.open) sheet.showModal();
  }

  // Back from Paystack's page (?paid=1&reference=…): check it went through, then say so.
  async function takePaymentReturn() {
    const q = new URLSearchParams(location.search);
    const ref = q.get("reference") || q.get("trxref");
    if (!q.has("paid") || !ref) return;
    history.replaceState(null, "", location.pathname + location.hash);
    try { localStorage.removeItem(PAY_KEY); } catch (e) { /* storage blocked */ }
    toast("Checking your payment…");
    for (let i = 0; i < 8; i++) {
      try {
        const d = await apiGet("pay/verify?ref=" + encodeURIComponent(ref));
        if (d.status === "paid") {
          if (ACCOUNT) { ACCOUNT.plan = d.plan; ACCOUNT.planUntil = d.planUntil || ""; ACCOUNT.planCancelled = false; MYPLAN = null; try { localStorage.setItem(ACCOUNT_KEY, JSON.stringify(ACCOUNT)); } catch (e) { /* blocked */ } render(); }
          return paidCelebration(d.plan, d.planUntil);
        }
        if (d.status === "failed") return toast("That payment didn't go through, so nothing was charged. You can try again any time.");
        if (d._status === 404) return toast("We couldn't find that payment. If money left your account, email get.xolutions@gmail.com.");
      } catch (e) { /* offline for a moment */ }
      await new Promise((r) => setTimeout(r, 3000));
    }
    toast("Your payment is still being confirmed. Your plan switches on as soon as it is: check back in a few minutes.");
  }

  // ---------- Backup and sync (free with every account) ----------
  // The budget is compressed and locked on this device with a key made from the person's backup password
  // (PBKDF2, 310,000 rounds, then AES-GCM). Xolve stores only the locked copy, so it can't read it or reset the password.
  const SYNC_KEY = "xolve-budget-sync";
  function loadSync() {
    try { const s = JSON.parse(localStorage.getItem(SYNC_KEY) || "null"); return s && ACCOUNT && s.u === ACCOUNT.username ? s : null; } catch (e) { return null; }
  }
  function saveSync() { try { if (SY) localStorage.setItem(SYNC_KEY, JSON.stringify(SY)); else localStorage.removeItem(SYNC_KEY); } catch (e) { /* storage blocked */ } }
  const syncOn = () => !!(SY && SY.on && ACCOUNT && SY.u === ACCOUNT.username);
  const toB64 = (u8) => { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  async function passKey(pass, salt) {
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pass.normalize("NFKC")), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey({ name: "PBKDF2", salt: fromB64(salt), iterations: 310000, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
  }
  const storedKey = () => crypto.subtle.importKey("raw", fromB64(SY.key), "AES-GCM", false, ["encrypt", "decrypt"]);
  async function lockBudget(key) {
    const fflate = await needZip();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const plain = fflate.gzipSync(new TextEncoder().encode(JSON.stringify(S)), { level: 9 });
    return { iv: toB64(iv), data: toB64(new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plain))) };
  }
  async function unlockBudget(key, v) {
    const plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(v.iv) }, key, fromB64(v.data)));
    const fflate = await needZip();
    return JSON.parse(new TextDecoder().decode(fflate.gunzipSync(plain)));
  }
  const ago = (iso) => {
    if (!iso) return "";
    const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
    if (s < 60) return "just now";
    if (s < 3600) return Math.round(s / 60) + " min ago";
    if (s < 86400) return Math.round(s / 3600) + " hours ago";
    return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  };
  const APP_NAME = { web: "the website", pwa: "the phone app", windows: "the Windows app", mac: "the Mac app" };

  // A fingerprint of the budget as last backed up, so only real changes count (redrawing the screen can re-save the same thing).
  const fingerprint = (str) => { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36) + "." + str.length; };
  let syncTimer = 0, syncBusy = false;
  function markDirty() {
    if (!syncOn() || !S) return;
    if (SY.h && fingerprint(JSON.stringify(S)) === SY.h) { if (SY.dirty) { SY.dirty = false; saveSync(); } return; }
    SY.dirty = true; saveSync();
    clearTimeout(syncTimer); syncTimer = setTimeout(() => pushSync(), 4000);
  }
  async function pushSync(force) {
    if (!syncOn() || syncBusy || !S || S.demo) return false;
    syncBusy = true;
    try {
      const h = fingerprint(JSON.stringify(S));
      const v = await lockBudget(await storedKey());
      const d = await apiPost("vault", { id: installId(), rev: SY.rev || 0, force: !!force, salt: SY.salt, iv: v.iv, data: v.data, app: APP });
      if (d.ok) { SY.rev = d.rev; SY.at = d.updatedAt; SY.h = h; SY.dirty = fingerprint(JSON.stringify(S)) !== h; SY.err = ""; saveSync(); paintSync(); if (SY.dirty) markDirty(); return true; }
      if (d._status === 409) { syncBusy = false; await pullSync(); return false; }
      SY.err = d.error || "Backup didn't work. We'll try again."; saveSync(); paintSync();
    } catch (e) { /* offline: try again later */ }
    finally { syncBusy = false; }
    return false;
  }
  let pulledAt = 0;
  async function pullSync(quiet) {
    if (!syncOn() || syncBusy) return;
    pulledAt = Date.now();
    let m;
    try { m = await apiGet("vault?meta=1&id=" + installId()); } catch (e) { return; }
    if (!m.ok) return;
    if (!m.has) { if (SY.rev) { SY.rev = 0; saveSync(); } if (S && !S.demo) pushSync(); return; }
    if (m.salt !== SY.salt) return askPassword(m, "Your backup password was changed on another device. Enter the new one to keep syncing.");
    if (m.rev === SY.rev) { if (SY.dirty) pushSync(); return; }
    if (m.rev > (SY.rev || 0)) {
      if (SY.dirty) return syncConflict(m);
      await takeRemote(quiet);
    }
  }
  async function takeRemote(quiet) {
    const v = await apiGet("vault?id=" + installId());
    if (!v.ok || !v.has) return;
    try {
      const data = await unlockBudget(await storedKey(), v);
      S = data; save(true);
      SY.rev = v.rev; SY.at = v.updatedAt; SY.h = fingerprint(JSON.stringify(S)); SY.dirty = false; saveSync();
      render();
      if (!quiet) toast(`✓ Updated with changes from ${APP_NAME[v.app] || "your other device"}.`);
    } catch (e) { askPassword(v, "Enter your backup password to bring in the latest changes."); }
  }
  // Signed in with no budget here, but a locked backup on the account: offer to bring it in.
  let FOUND = null;
  function foundBackupHtml() {
    return FOUND && !S ? `<div class="bnudge"><span class="bnudge__i" aria-hidden="true">☁️</span><div><b>We found your budget</b><small>Backed up from ${esc(APP_NAME[FOUND.app] || "another device")} ${esc(ago(FOUND.updatedAt))}. Bring it here and carry on.</small></div><button type="button" class="bbtn bbtn--sm bbtn--neon" data-do="sync">Bring my budget here</button></div>` : "";
  }
  async function findBackup() {
    FOUND = null;
    if (!ACCOUNT || S || syncOn()) return;
    const who = ACCOUNT.username;
    try { const m = await apiGet("vault?meta=1&id=" + installId()); if (m.ok && m.has && ACCOUNT && ACCOUNT.username === who) FOUND = m; } catch (e) { return; }
    const el = document.getElementById("foundBackup"); if (el) el.innerHTML = foundBackupHtml();
  }
  function syncConflict(m) {
    sheet.innerHTML = `<div class="sheet__in">
      <div class="sheet__top"><h2 id="sheetTitle">Your budget changed in two places</h2><button class="sheet__x" type="button" data-close aria-label="Close">×</button></div>
      <p>${esc(APP_NAME[m.app] ? "On " + APP_NAME[m.app] : "On another device")}, changes were saved <b>${esc(ago(m.updatedAt))}</b>. This device also has changes that aren't backed up yet.</p>
      <p class="bmuted">Which copy should we keep? The other one will be replaced.</p>
      <div class="bbtns"><button class="bbtn bbtn--neon" type="button" id="cfTheirs">Use the newer backup</button><button class="bbtn" type="button" id="cfMine">Keep this device's copy</button></div>
      <p class="bsmall bmuted">Not sure? Download this device's copy first from Settings → Keep your budget safe.</p>
    </div>`;
    document.getElementById("cfTheirs").addEventListener("click", async () => { sheet.close(); SY.dirty = false; saveSync(); await takeRemote(); });
    document.getElementById("cfMine").addEventListener("click", async () => { sheet.close(); if (await pushSync(true)) toast("✓ This device's copy is now your backup."); });
    if (!sheet.open) sheet.showModal();
  }
  function askPassword(v, why) {
    sheet.innerHTML = `<form class="sheet__in" id="pwForm" novalidate>
      <div class="sheet__top"><h2 id="sheetTitle">Backup password</h2><button class="sheet__x" type="button" data-close aria-label="Close">×</button></div>
      <p>${esc(why)}</p>
      <label class="bf">Backup password${pwField("pw", "current-password")}</label>
      <p id="pwMsg" class="bsmall bbad" role="alert"></p>
      <div class="bbtns"><button class="bbtn bbtn--neon" type="submit">Unlock</button><button class="bbtn" type="button" data-close>Not now</button></div>
    </form>`;
    wirePw();
    document.getElementById("pwForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const msg = document.getElementById("pwMsg"); msg.textContent = "Unlocking…"; msg.className = "bsmall";
      try {
        const full = v.data ? v : await apiGet("vault?id=" + installId());
        const key = await passKey(e.target.pw.value, full.salt);
        const data = await unlockBudget(key, full);
        SY.key = toB64(new Uint8Array(await crypto.subtle.exportKey("raw", key))); SY.salt = full.salt;
        S = data; save(true); SY.rev = full.rev; SY.at = full.updatedAt; SY.h = fingerprint(JSON.stringify(S)); SY.dirty = false; saveSync();
        sheet.close(); render(); toast("✓ Unlocked and up to date.");
      } catch (err) { msg.className = "bsmall bbad"; msg.textContent = "That password didn't unlock it. Check it and try again."; }
    });
    if (!sheet.open) sheet.showModal();
  }
  const pwField = (name, ac) => `<span class="bpw"><input type="password" name="${name}" autocomplete="${ac}" minlength="8" required><button type="button" class="bpw__eye" aria-label="Show password" data-eye>👁</button></span>`;
  function wirePw() {
    sheet.querySelectorAll("[data-eye]").forEach((b) => b.addEventListener("click", () => {
      const i = b.previousElementSibling; const show = i.type === "password";
      i.type = show ? "text" : "password"; b.setAttribute("aria-label", show ? "Hide password" : "Show password"); b.classList.toggle("is-on", show);
    }));
  }

  // The Backup and sync card in Settings.
  function syncCard() {
    if (!ACCOUNT) return "";
    const on = syncOn();
    const status = on
      ? (SY.dirty ? "⏳ Changes waiting to back up" : `✅ Backed up ${esc(ago(SY.at)) || "and ready"}`) + (SY.err ? ` · <span class="bbad">${esc(SY.err)}</span>` : "")
      : "Off · free to turn on";
    return `<div class="bcard2 bset__card bsync" id="s-sync">
      <h3>☁️ Backup and sync <span class="bsync__state ${on ? "is-on" : ""}" id="syncState">${status}</span></h3>
      <p class="bmuted">Your budget, safely backed up and the same on your phone, laptop and the Windows or Mac app. It's locked with a password only you know before it leaves this device, so not even Xolve can read it.</p>
      <div class="bbtns"><button class="bbtn ${on ? "" : "bbtn--neon"}" type="button" id="syncOpen">${on ? "Manage backup and sync" : "Turn on Backup and sync"}</button>${on ? `<button class="bbtn" type="button" id="syncNow">Back up now</button>` : ""}</div>
    </div>`;
  }
  function paintSync() {
    const el = document.getElementById("syncState"); if (!el || !syncOn()) return;
    el.innerHTML = (SY.dirty ? "⏳ Changes waiting to back up" : `✅ Backed up ${esc(ago(SY.at)) || "and ready"}`) + (SY.err ? ` · <span class="bbad">${esc(SY.err)}</span>` : "");
    el.classList.add("is-on");
  }
  function wireSyncCard() {
    const o = document.getElementById("syncOpen"); if (o) o.addEventListener("click", openSync);
    const n = document.getElementById("syncNow");
    if (n) n.addEventListener("click", async () => { n.disabled = true; n.textContent = "Backing up…"; const ok = await pushSync(); n.disabled = false; n.textContent = "Back up now"; toast(ok ? "✓ Backed up." : "Couldn't back up right now. We'll keep trying."); });
  }

  async function openSync() {
    if (!ACCOUNT) return openAccount("signin");
    at("sync", openSync);
    const top = sheetTop("☁️ Backup and sync");
    sheet.classList.remove("sheet--wide");
    sheet.innerHTML = `<div class="sheet__in" id="syWait">${top}<p class="bmuted">Checking your backup…</p></div>`;
    showSheet();
    let m = null;
    try { m = await apiGet("vault?meta=1&id=" + installId()); } catch (e) { /* offline */ }
    if (!sheet.open || !document.getElementById("syWait")) return;   // they closed it or went back while we were checking
    const how = `<ul class="bsync__how"><li>🔒 <b>Locked on your device</b> with a backup password only you know. Xolve stores the locked copy and can't open it.</li><li>📱 <b>Same budget everywhere</b>: sign in on another phone or computer, enter your password, and carry on.</li><li>🔄 <b>Saves by itself</b> a few seconds after each change.</li></ul>`;
    if (!m || !m.ok) {
      sheet.querySelector(".sheet__in").innerHTML = `${top}${how}<p class="bbad">Can't reach Xolve right now. Check your internet and try again.</p>`;
      return;
    }
    const inner = sheet.querySelector(".sheet__in");
    if (syncOn()) {
      inner.innerHTML = `${top}
        <p class="bsync__big">${SY.dirty ? "⏳ Changes waiting to back up" : `✅ Backed up ${esc(ago(SY.at || m.updatedAt))}`}</p>
        <p class="bmuted">Your budget backs up by itself a few seconds after each change, and picks up changes from your other devices when you open it.</p>
        <div class="bbtns"><button class="bbtn bbtn--neon" type="button" id="syNow">Back up now</button><button class="bbtn" type="button" id="syPw">Change backup password</button></div>
        <div class="bdanger"><div><b>Turn off on this device</b><small>Stops backing up from here. Your backup and your budget on this device both stay.</small></div><button class="bbtn" type="button" id="syOff">Turn off</button></div>
        <div class="bdanger"><div><b>Delete my backup from Xolve</b><small>Removes the locked copy from Xolve's servers. Budgets on your devices stay.</small></div><button class="bbtn bbtn--bad" type="button" id="syDel">Delete backup</button></div>`;
      document.getElementById("syNow").addEventListener("click", async (e) => { e.target.disabled = true; const ok = await pushSync(); e.target.disabled = false; toast(ok ? "✓ Backed up." : "Couldn't back up right now. We'll keep trying."); if (ok) openSync(); });
      document.getElementById("syPw").addEventListener("click", () => setupSync(true));
      document.getElementById("syOff").addEventListener("click", () => { if (!confirm("Stop backing up from this device?")) return; SY = null; saveSync(); sheet.close(); render(); toast("Backup and sync is off on this device."); });
      document.getElementById("syDel").addEventListener("click", () => deleteVault());
      return;
    }
    if (m.has) {
      inner.innerHTML = `${top}
        <p>You have a backup from <b>${esc(APP_NAME[m.app] || "another device")}</b>, saved <b>${esc(ago(m.updatedAt))}</b>.</p>
        <p class="bmuted">Enter your backup password to bring it to this device. ${S && !S.demo && bookTx().length ? "<b>It replaces the budget on this device</b>, so download a copy first if you want to keep it." : ""}</p>
        <form id="syRestore" novalidate><label class="bf">Backup password${pwField("pw", "current-password")}</label>
        <p id="syMsg" class="bsmall" role="status"></p>
        <div class="bbtns"><button class="bbtn bbtn--neon" type="submit">Bring my budget here</button></div></form>
        <p class="bsmall bmuted">Forgot it? Xolve can't reset it, because we never see it. <button type="button" class="blink" id="syForgot">Delete that backup and start a new one from this device</button></p>`;
      wirePw();
      document.getElementById("syForgot").addEventListener("click", () => deleteVault(() => setupSync()));
      document.getElementById("syRestore").addEventListener("submit", async (e) => {
        e.preventDefault();
        const msg = document.getElementById("syMsg"); msg.className = "bsmall"; msg.textContent = "Unlocking your budget…";
        try {
          const v = await apiGet("vault?id=" + installId());
          const key = await passKey(e.target.pw.value, v.salt);
          let data;
          try { data = await unlockBudget(key, v); } catch (x) { throw new Error("That password didn't unlock it. Check it and try again."); }
          if (S && !S.demo && bookTx().length && !confirm("Replace the budget on this device with your backup?")) { msg.textContent = ""; return; }
          S = data;
          SY = { u: ACCOUNT.username, on: true, salt: v.salt, key: toB64(new Uint8Array(await crypto.subtle.exportKey("raw", key))), rev: v.rev, at: v.updatedAt, dirty: false, h: fingerprint(JSON.stringify(S)) };
          saveSync(); save(true); sheet.close(); view = "home"; render();
          toast("✓ Your budget is here, and it stays in sync from now on.");
        } catch (err) { msg.className = "bsmall bbad"; msg.textContent = err.message || "Can't reach Xolve right now."; }
      });
      return;
    }
    if (!S) { inner.innerHTML = `${top}${how}<p>There's no backup on your account yet. Finish setting up your budget first, then turn this on.</p>`; return; }
    setupSync();
  }

  function setupSync(changing) {
    if (changing) at("syncpw", () => setupSync(true)); else at("sync", openSync);
    sheet.innerHTML = `<form class="sheet__in" id="sySet" novalidate>
      ${sheetTop(changing ? "Change your backup password" : "☁️ Turn on Backup and sync")}
      <p>${changing ? "Choose a new password. Your other devices will ask for it next time they open." : "Choose a <b>backup password</b>. It locks your budget before it leaves this device, and you'll type it once on each new device."}</p>
      <label class="bf">Backup password <small>At least 8 characters. A short sentence is easy to remember and hard to guess.</small>${pwField("pw", "new-password")}</label>
      <label class="bf">Type it again${pwField("pw2", "new-password")}</label>
      <label class="bcheck"><input type="checkbox" name="ok" required> <span>I've written it down somewhere safe. <b>Xolve can't reset it</b>, because we never see it.</span></label>
      <p id="syMsg" class="bsmall bbad" role="alert"></p>
      <div class="bbtns"><button class="bbtn bbtn--neon" type="submit">${changing ? "Change password" : "Turn on and back up now"}</button></div>
    </form>`;
    wirePw();
    document.getElementById("sySet").addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = e.target, msg = document.getElementById("syMsg");
      if (f.pw.value.length < 8) { msg.textContent = "Use at least 8 characters."; return; }
      if (f.pw.value !== f.pw2.value) { msg.textContent = "The two passwords don't match."; return; }
      if (!f.ok.checked) { msg.textContent = "Tick the box to show you've kept it safe."; return; }
      msg.className = "bsmall"; msg.textContent = "Locking and backing up your budget…";
      const salt = toB64(crypto.getRandomValues(new Uint8Array(16)));
      const key = await passKey(f.pw.value, salt);
      const prev = SY;
      SY = { u: ACCOUNT.username, on: true, salt, key: toB64(new Uint8Array(await crypto.subtle.exportKey("raw", key))), rev: prev && prev.on ? prev.rev : 0, dirty: true };
      saveSync();
      if (await pushSync(true)) { sheet.close(); render(); toast(changing ? "✓ Password changed and backed up." : "✓ Backup and sync is on. Your budget is safe."); }
      else { msg.className = "bsmall bbad"; msg.textContent = (SY && SY.err) || "Couldn't reach Xolve. Check your internet and try again."; SY = prev; saveSync(); }
    });
    if (!sheet.open) sheet.showModal();
  }

  async function deleteVault(then) {
    if (!confirm("Delete your backup from Xolve? This can't be undone. The budget on this device stays.")) return;
    try {
      const d = await apiPost("vault/delete", { id: installId() });
      if (!d.ok) throw new Error();
      SY = null; saveSync();
      toast("Your backup was deleted from Xolve.");
      if (then) then(); else { sheet.close(); render(); }
    } catch (e) { toast("Can't reach Xolve right now. Try again when you're online."); }
  }

  // ---------- Calculators ----------
  // Each calculator: fields (with defaults from the budget where we can) and a compute() that returns result rows.
  // Figures are estimates to help plan; tax rules are a guide, not tax advice.
  const pctFmt = (n) => (Math.round(n * 10) / 10).toLocaleString("en-US") + "%";
  // Nigeria personal income tax from January 2026 (Nigeria Tax Act 2025): yearly bands on taxable income.
  const PAYE_BANDS = [[800000, 0], [2200000, 0.15], [9000000, 0.18], [13000000, 0.21], [25000000, 0.23], [Infinity, 0.25]];
  function payeYear(taxable) {
    let left = Math.max(0, taxable), tax = 0;
    for (const [size, rate] of PAYE_BANDS) { const part = Math.min(left, size); tax += part * rate; left -= part; if (left <= 0) break; }
    return tax;
  }
  function monthsBetween(fromYm, toYm) { return Math.max(1, monthDiff(fromYm, toYm)); }

  const CALCS = [
    {
      id: "split", title: "Split my money", intro: "Share any amount between needs, family, savings and wants using a proven method, then put it into your plan.",
      fields: () => [
        ["amount", "Amount to split", "money", Math.round(Math.max(compute(month).received, S.expected[S.book] || 0))],
        ["method", "Method", { guide: book().kind === "business" ? "Xolve guide for businesses" : "Xolve guide (needs 45 / family 10 / pots 25 / wants 20)", "503020": "50/30/20 (needs / wants / savings)", "702010": "70/20/10 (living / savings / giving or debt)", "8020": "80/20 (spend / save first)", profit: "Profit First (business: profit, owner's pay, tax, running costs)" }, "guide"],
      ],
      compute(v) {
        const A = num(v.amount);
        const biz = book().kind === "business";
        const SPLITS = {
          guide: biz ? [["Running costs", 45], ["Owner, tax and loans", 35], ["Pots", 20]] : [["Needs", 45], ["Home and family", 10], ["Pots", 25], ["Wants", 20]],
          "503020": [["Needs", 50], ["Wants", 30], ["Savings (Pots)", 20]],
          "702010": [["Living costs", 70], ["Savings (Pots)", 20], ["Giving or paying off debt", 10]],
          "8020": [["Spending", 80], ["Savings (Pots), paid first", 20]],
          profit: [["Profit", 5], ["Owner's pay", 50], ["Tax", 15], ["Running costs", 30]],
        };
        const rows = (SPLITS[v.method] || SPLITS.guide).map(([k, p]) => [k + ` (${p}%)`, money(A * p / 100)]);
        const note = v.method === "profit" ? "Profit First works on what's left after cost of sales (stock and materials). Put the profit and tax shares in pots the day money comes in." : v.method === "guide" ? "These match the ranges in the Money guide. Use the button to share each group's amount across its categories." : "";
        return { rows, note, apply: v.method === "guide" && A > 0 ? () => {
          const p = planFor(month, true);
          (SPLITS.guide).forEach(([g, pc]) => spread(g, A * pc / 100).forEach((l) => { if (l.cat) p[l.cat.id] = Math.round(l.amt / 100) * 100; }));
          save(); view = "plan"; render(); toast("Split put into your plan. Adjust any amount you like.");
        } : null, applyLabel: `Put this into ${mLabel(month, true)}'s plan` };
      },
    },
    {
      id: "goal", title: "Savings goal", intro: "How much to save each month to reach a target by a date, allowing for interest and price rises.",
      fields: () => [["target", "Target amount (in today's prices)", "money", ""], ["have", "Saved already", "money", ""], ["when", "Needed by", "month", addMonths(thisMonth(), 12)],
        ["rate", "Interest you earn a year %", "pct", 0], ["inflate", "Allow for price rises?", { yes: `Yes, ${INFLATION.rate}% a year`, no: "No" }, "yes"]],
      compute(v) {
        const n = monthsBetween(thisMonth(), v.when || addMonths(thisMonth(), 12));
        const target = num(v.target) * (v.inflate === "yes" ? Math.pow(1 + INFLATION.rate / 100, n / 12) : 1);
        const r = num(v.rate) / 100 / 12;
        const haveGrown = num(v.have) * Math.pow(1 + r, n);
        const need = Math.max(0, target - haveGrown);
        const monthly = r > 0 ? need * r / (Math.pow(1 + r, n) - 1) : need / n;
        return { rows: [["Months to go", String(n)], ["Target on the day" + (v.inflate === "yes" ? " (with price rises)" : ""), money(target)], ["Save each month", money(Math.ceil(monthly / 100) * 100)], ["You put in", money(num(v.have) + monthly * n)], ["Interest earned", money(Math.max(0, target - num(v.have) - monthly * n))]],
          note: num(v.rate) ? "Interest assumes it's added monthly and you leave it in." : "Money market funds and treasury bills from licensed providers usually pay interest; idle money in a current account doesn't.",
          apply: num(v.target) > 0 ? () => {
            const name = prompt("Name this pot", "Savings goal"); if (!name) return;
            const c = { id: uid(), book: S.book, group: book().kind === "business" ? "Pots" : "Pots", name: name.slice(0, 60), type: "pot", target: Math.round(target), due: v.when };
            S.cats.push(c); planFor(month, true)[c.id] = Math.ceil(monthly / 100) * 100; save(); view = "pots"; render(); toast(`Pot "${c.name}" created and planned.`);
          } : null, applyLabel: "Make this a pot in my budget" };
      },
    },
    {
      id: "loan", title: "Loan or debt", intro: "Monthly repayment and the true cost of a loan, or how long a debt takes to clear.",
      fields: () => [["amount", "Amount borrowed or owed", "money", ""], ["rate", "Interest rate %", "pct", 5], ["per", "Rate is per", { month: "Month (common for loan apps)", year: "Year (banks)" }, "month"],
        ["style", "Interest worked out on", { reducing: "What's still owed (reducing balance)", flat: "The full amount every month (flat rate)" }, "reducing"], ["months", "Months to repay", "n", 6], ["pay", "Or: what you can pay a month", "money", ""]],
      compute(v) {
        const P = num(v.amount), n = Math.max(1, Math.round(num(v.months) || 1));
        const rm = num(v.rate) / 100 / (v.per === "year" ? 12 : 1);
        let monthly, total;
        if (v.style === "flat") { total = P + P * rm * n; monthly = total / n; }
        else { monthly = rm > 0 ? P * rm / (1 - Math.pow(1 + rm, -n)) : P / n; total = monthly * n; }
        const apr = v.style === "flat" ? null : (Math.pow(1 + rm, 12) - 1) * 100;
        const rows = [["Monthly repayment", money(monthly)], ["Total you pay back", money(total)], ["Total interest", money(total - P)], ["Interest as a share of the loan", pctFmt(P ? (total - P) / P * 100 : 0)]];
        if (apr !== null) rows.push(["Yearly cost (compounded)", pctFmt(apr)]);
        let note = rm * (v.per === "year" ? 12 : 1) >= 0.05 && v.per === "month" ? `A ${num(v.rate)}% monthly rate is about ${pctFmt(num(v.rate) * 12)} a year or more. Clear this before saving or investing anything beyond a small cushion.` : "";
        const pay = num(v.pay);
        if (pay > 0 && P > 0) {
          if (pay <= P * rm) rows.push(["Paying " + money(pay) + " a month", "Never clears: it doesn't cover the interest"]);
          else {
            const m = v.style === "flat" ? Math.ceil(P / Math.max(1, pay - P * rm)) : Math.ceil(-Math.log(1 - P * rm / pay) / Math.log(1 + rm) || P / pay);
            rows.push(["Paying " + money(pay) + " a month clears it in", `${m} months`]);
          }
        }
        return { rows, note };
      },
    },
    {
      id: "paye", title: "Take-home pay (Nigeria)", intro: "Estimate pension, NHF and income tax on a salary under the Nigeria Tax Act 2025 rules that started in January 2026.",
      fields: () => [["gross", "Gross pay", "money", ""], ["per", "That is per", { month: "Month", year: "Year" }, "month"], ["pension", "Pension (8% of pay)", { yes: "Yes", no: "No" }, "yes"],
        ["nhf", "National Housing Fund (2.5%)", { no: "No", yes: "Yes" }, "no"], ["rent", "Rent you pay a year", "money", ""]],
      compute(v) {
        const year = num(v.gross) * (v.per === "year" ? 1 : 12);
        const pension = v.pension === "yes" ? year * 0.08 : 0, nhf = v.nhf === "yes" ? year * 0.025 : 0;
        const rentRelief = Math.min(500000, num(v.rent) * 0.2);
        const taxable = Math.max(0, year - pension - nhf - rentRelief);
        const tax = payeYear(taxable);
        const net = year - pension - nhf - tax;
        return { rows: [["Pension a month", money(pension / 12)], ["NHF a month", money(nhf / 12)], ["Rent relief a year", money(rentRelief)], ["Income tax a month", money(tax / 12)], ["Tax as a share of pay", pctFmt(year ? tax / year * 100 : 0)], ["Take-home a month", money(net / 12)]],
          note: "Bands: first ₦800,000 a year tax-free, then 15%, 18%, 21%, 23% and 25%. Rent relief is 20% of rent, up to ₦500,000. An estimate: your payslip may differ, and a tax adviser can confirm.",
          apply: net > 0 ? () => { S.expected[S.book] = Math.round(net / 12); save(); toast(`Expected money in set to ${money(net / 12)} a month.`); } : null, applyLabel: "Use this as my expected money in" };
      },
    },
    {
      id: "grow", title: "Grow my money", intro: "What regular saving or investing could grow to, before and after price rises.",
      fields: () => [["start", "Starting amount", "money", ""], ["monthly", "Added each month", "money", ""], ["rate", "Return a year %", "pct", 18], ["years", "Years", "n", 5]],
      compute(v) {
        const r = num(v.rate) / 100 / 12, n = Math.round(num(v.years) * 12);
        const fv = num(v.start) * Math.pow(1 + r, n) + (r > 0 ? num(v.monthly) * (Math.pow(1 + r, n) - 1) / r : num(v.monthly) * n);
        const paid = num(v.start) + num(v.monthly) * n;
        const real = fv / Math.pow(1 + INFLATION.rate / 100, num(v.years));
        return { rows: [["You put in", money(paid)], ["It could grow to", money(fv)], ["Growth", money(fv - paid)], [`Worth in today's money (${INFLATION.rate}% price rises)`, money(real)]],
          note: "Returns aren't guaranteed and higher returns mean higher risk. If an offer promises much more than treasury bills with no risk, be careful." };
      },
    },
    {
      id: "inflation", title: "Price rises", intro: "What something will cost later, and what idle money loses.",
      fields: () => [["amount", "Amount today", "money", ""], ["rate", "Price rises a year %", "pct", INFLATION.rate], ["years", "Years from now", "n", 1]],
      compute(v) {
        const k = Math.pow(1 + num(v.rate) / 100, num(v.years));
        return { rows: [["Will cost about", money(num(v.amount) * k)], ["Today's amount will buy what costs now", money(num(v.amount) / k)], ["Value lost if kept idle", money(num(v.amount) - num(v.amount) / k)]],
          note: `Nigeria's headline inflation: ${INFLATION.rate}% (${INFLATION.label}). Food: ${INFLATION.food}%.` };
      },
    },
    {
      id: "emergency", title: "Emergency fund", intro: "How big your safety cushion should be and how long it takes to build.",
      fields: () => [["needs", "Essential costs a month", "money", Math.round(monthlyNeeds(month))], ["months", "Months to cover", { 3: "3 months (steady income, nobody depends on you)", 6: "6 months (income varies or people depend on you)" }, "6"], ["have", "Saved already", "money", ""], ["save", "You can put in a month", "money", ""]],
      compute(v) {
        const target = num(v.needs) * num(v.months), left = Math.max(0, target - num(v.have));
        const rows = [["Target", money(target)], ["Still to save", money(left)]];
        if (num(v.save) > 0) rows.push(["Time to get there", left ? `${Math.ceil(left / num(v.save))} months` : "Done ✓"]);
        return { rows, note: "Keep it where you can reach it within a day, earning some interest, and separate from spending money." };
      },
    },
    {
      id: "breakeven", title: "Break-even (business)", intro: "How much you must sell each month to cover your costs, and what a price change does.",
      fields: () => [["fixed", "Fixed costs a month (rent, staff, power…)", "money", ""], ["price", "Selling price per item", "money", ""], ["cost", "Cost per item (stock, packaging)", "money", ""], ["owner", "Owner's pay to cover too", "money", ""]],
      compute(v) {
        const unit = num(v.price) - num(v.cost);
        if (unit <= 0) return { rows: [["Margin per item", money(unit)]], note: "You lose money on every sale: raise the price or cut the cost per item first." };
        const units = (num(v.fixed) + num(v.owner)) / unit;
        const margin = num(v.price) ? unit / num(v.price) * 100 : 0;
        const plus5 = (num(v.fixed) + num(v.owner)) / (num(v.price) * 1.05 - num(v.cost));
        return { rows: [["Margin per item", `${money(unit)} (${pctFmt(margin)})`], ["Items to sell each month", Math.ceil(units).toLocaleString("en-US")], ["Sales needed each month", money(Math.ceil(units) * num(v.price))], ["With prices 5% higher", `${Math.ceil(plus5).toLocaleString("en-US")} items`]] };
      },
    },
  ];

  function viewCalc(el) {
    S.calc = S.calc || {};
    el.innerHTML = `<div class="bquick"><span class="bquick__i" aria-hidden="true">🧮</span><div><b>Just need to add something up?</b><small>The everyday calculator, with Standard and Scientific modes, opens over any page. Tap the 🧮 button in the corner any time.</small></div><button type="button" class="bbtn bbtn--ink" data-quickcalc>Open the calculator</button></div>
      <div class="bgrid bcalcs">${CALCS.map((c) => `<form class="bcard2 bcalc" data-calc="${c.id}"><h3>${esc(c.title)}</h3><p class="bmuted bsmall">${esc(c.intro)}</p>
        <div class="bform bform--2">${c.fields().map(([n, label, type, def]) => {
          const val = S.calc[c.id] && S.calc[c.id][n] !== undefined ? S.calc[c.id][n] : def;
          if (typeof type === "object") return `<label class="bf">${esc(label)}<select name="${n}">${Object.entries(type).map(([k, t]) => `<option value="${k}" ${String(val) === String(k) ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;
          if (type === "month") return `<label class="bf">${esc(label)}<input type="month" name="${n}" value="${esc(val)}"></label>`;
          const shown = type === "money" && val !== "" && val !== null && num(val) ? Math.round(num(val)).toLocaleString("en-US") : (val ?? "");
          return `<label class="bf">${esc(label)}<input name="${n}" inputmode="decimal" value="${esc(shown)}" ${type === "money" ? `placeholder="${SYM[cur()] || ""}0"` : ""}></label>`;
        }).join("")}</div>
        <div class="bcalc__out" aria-live="polite"></div></form>`).join("")}</div>
      <p class="bsmall bmuted">Estimates to help you plan, not financial, tax or legal advice.</p>`;
    el.querySelectorAll("[data-calc]").forEach((f) => {
      const c = CALCS.find((x) => x.id === f.dataset.calc);
      const paint = () => {
        const v = Object.fromEntries(new FormData(f).entries());
        S.calc[c.id] = v; save();
        let out;
        try { out = c.compute(v); } catch (e) { out = { rows: [], note: "Check the numbers above." }; }
        const box = f.querySelector(".bcalc__out");
        box.innerHTML = `<dl class="bcalc__rows">${out.rows.map(([k, val]) => `<div><dt>${esc(k)}</dt><dd>${esc(val)}</dd></div>`).join("")}</dl>
          ${out.note ? `<p class="bsmall bmuted">${esc(out.note)}</p>` : ""}${out.apply ? `<button type="button" class="bbtn bbtn--sm bbtn--neon">${esc(out.applyLabel)}</button>` : ""}`;
        if (out.apply) box.querySelector("button").addEventListener("click", out.apply);
      };
      f.addEventListener("input", paint);
      f.addEventListener("change", paint);
      f.addEventListener("submit", (e) => e.preventDefault());
      paint();
    });
  }

  // ---------- Bring in an existing budget (files free; scanning paper or photos is Budget Plus) ----------
  // Everything is read on this device. Libraries load only when needed, from /budget/vendor/.
  // The Windows / Mac apps carry the small ones; the scanning engine (about 7 MB) comes from the website.
  const VENDOR = "/budget/vendor/";
  const OCR_BASE = (IS_DESKTOP ? SITE : "") + VENDOR + "ocr/";
  const GOOGLE_CLIENT = "870647332127-bhjpcu3tt9i92334ooti658vbcoc67k8.apps.googleusercontent.com";
  // Saving straight into Google Drive needs the Drive API switched on for this Google project. Until then: save the file, then upload it.
  const GOOGLE_DRIVE_READY = true;
  const isPro = () => planOf() !== "free";
  const loaded = {};
  function loadScript(src) {
    if (!loaded[src]) loaded[src] = new Promise((ok, fail) => {
      const s = document.createElement("script"); s.src = src; s.async = true;
      s.onload = () => ok(); s.onerror = () => { delete loaded[src]; fail(new Error("Couldn't load a part of the planner. Check your internet connection and try again.")); };
      document.head.appendChild(s);
    });
    return loaded[src];
  }
  const needXlsx = () => loadScript(VENDOR + "xlsx.full.min.js").then(() => window.XLSX);
  const needZip = () => loadScript(VENDOR + "fflate.min.js").then(() => window.fflate);
  const needPdf = () => loadScript(VENDOR + "pdf.min.js").then(() => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = VENDOR + "pdf.worker.min.js"; return window.pdfjsLib; });
  const needJsPdf = () => loadScript(VENDOR + "jspdf.umd.min.js").then(() => window.jspdf.jsPDF);
  const needOcr = () => loadScript(OCR_BASE + "tesseract.min.js").then(() => window.Tesseract);

  // "₦50,000", "N50,000", "50k", "1.2m", "(5,000)", "50,000.00" → number (or null)
  function parseAmount(v) {
    if (typeof v === "number") return Number.isFinite(v) ? v : null;
    let t = String(v ?? "").trim();
    if (!t) return null;
    const neg = /^\(.*\)$/.test(t) || /^-/.test(t);
    t = t.replace(/^[(\-]|\)$/g, "").replace(/^(₦|ngn|n(?=\s?\d)|\$|£|€|usd|gbp|eur)\s*/i, "").replace(/\s*(₦|ngn|naira)$/i, "");
    const m = /^(\d{1,3}(?:[,\s]\d{3})+|\d+)(\.\d+)?\s*(k|m|million|thousand)?$/i.exec(t);
    if (!m) return null;
    let n = parseFloat(m[1].replace(/[,\s]/g, "") + (m[2] || ""));
    const mult = (m[3] || "").toLowerCase();
    if (mult === "k" || mult === "thousand") n *= 1e3; else if (mult === "m" || mult === "million") n *= 1e6;
    return neg ? -n : n;
  }
  const SKIP_RE = /^(sub ?total|total|grand total|totals|balance|net|surplus|deficit|difference|left ?over|remaining|sum|planned|spent|ready to plan|not planned yet|left to plan|money in this month|expected money in|made with|page \d)\b/i;
  const MONTH_RE = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/i;
  // A heading in capitals that names a group (NEEDS, POTS, RUNNING COSTS) or a section (INCOME, EXPENSES): its amount is a subtotal.
  const isHeading = (label) => label === label.toUpperCase() && /[A-Z]{3}/.test(label) && (IN_SECTION.test(label) || OUT_SECTION.test(label) || (S && groupsOf(bookCats(S.book, true)).some((g) => g.toLowerCase() === label.toLowerCase())));
  const cleanLabel = (l) => l.replace(/\s\((bill|pot|spending)\)$/i, "").trim();
  const INCOME_RE = /\b(income|salary|salaries received|net pay|take[- ]?home|wages? received|revenue|sales|turnover|allowance|pension received|dividend|interest received|side hustle|freelance|money in|profit share|rent received)\b/i;
  const IN_SECTION = /^(income|earnings|money in|revenue|sales|inflows?)\b/i;
  const OUT_SECTION = /^(expenses?|expenditure|spending|outgoings?|costs?|bills|money out|outflows?|savings|needs|wants|budget)\b/i;

  // rows: array of arrays of cells → items
  function itemsFromRows(rows) {
    rows = rows.map((r) => (r || []).map((c) => (c === null || c === undefined ? "" : c))).filter((r) => r.some((c) => String(c).trim() !== ""));
    if (!rows.length) return [];
    // header row: words like category / amount / budget
    let head = -1, labelCol = -1, amtCol = -1, groupCol = -1, kindCol = -1;
    for (let i = 0; i < Math.min(rows.length, 8); i++) {
      const cells = rows[i].map((c) => String(c).toLowerCase().trim());
      const lab = cells.findIndex((c) => /^(category|item|items|description|expense|expenses|name|details|particulars|line|budget item)$/.test(c));
      const amt = cells.findIndex((c) => /(plan|planned|budget|budgeted|amount|monthly|estimate|cost|₦|ngn)/.test(c) && !/actual|spent|variance|difference|left/.test(c));
      if (lab >= 0 || (amt >= 0 && cells.filter(Boolean).length >= 2 && cells.every((c) => parseAmount(c) === null))) {
        head = i; labelCol = lab; amtCol = amt;
        groupCol = cells.findIndex((c) => /^(group|section|class|heading)$/.test(c));
        kindCol = cells.findIndex((c) => /^(kind|type)$/.test(c));
        break;
      }
    }
    const body = rows.slice(head + 1);
    if (amtCol < 0) {   // the column with the most numbers
      const width = Math.max(...body.map((r) => r.length));
      let best = -1, bestN = 0;
      for (let c = 0; c < width; c++) { const n = body.filter((r) => parseAmount(r[c]) !== null).length; if (n > bestN) { best = c; bestN = n; } }
      amtCol = best;
    }
    const items = [];
    let section = "", kind = "out";
    for (const r of body) {
      const cells = r.map((c) => String(c).trim());
      let label = cleanLabel(labelCol >= 0 ? cells[labelCol] : cells.find((c, i) => i !== amtCol && c && parseAmount(c) === null) || "");
      const amt = amtCol >= 0 ? parseAmount(r[amtCol]) : null;
      if (groupCol >= 0 && labelCol >= 0 && !cells[groupCol]) continue;   // a structured sheet (e.g. a Xolve export): rows without a group are totals and notes
      if (label && isHeading(label)) { if (IN_SECTION.test(label)) kind = "in"; else kind = "out"; section = label.charAt(0) + label.slice(1).toLowerCase(); continue; }
      if (label && (amt === null || amt === 0) && cells.filter((c) => c).length <= 2) {   // a section heading
        if (IN_SECTION.test(label)) kind = "in"; else if (OUT_SECTION.test(label) || label.length < 40) kind = "out";
        section = label; continue;
      }
      if (!label || amt === null || SKIP_RE.test(label)) continue;
      const group = groupCol >= 0 ? cells[groupCol] : "";
      const k = kindCol >= 0 && /^(in|income|money in)$/i.test(cells[kindCol]) ? "in" : kind === "in" || INCOME_RE.test(label) || IN_SECTION.test(group) ? "in" : "out";
      items.push({ label: label.slice(0, 60), amount: Math.abs(amt), kind: k, group: group || section, type: kindCol >= 0 ? cells[kindCol] : "" });
    }
    return items;
  }
  // free text (Word paragraphs, PDFs, scans): one item per line with an amount
  function itemsFromText(text) {
    const lines = String(text).split(/\r?\n/).flatMap((l) => l.split(/\s[|·•]\s|[|]/)).map((l) => l.replace(/[•·]+/g, " ").replace(/\s+/g, " ").trim()).filter(Boolean);
    const items = [];
    let kind = "out", section = "";
    for (const line of lines) {
      if (/^entries this month/i.test(line)) break;                       // a Xolve export: day-by-day entries follow
      if (/^\d{4}-\d{2}-\d{2}\b|^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b/.test(line)) continue;   // dated entries, not budget lines
      // the amount: optional ₦ / N / NGN / $ / £ / €, digits with commas, optional k or m. A capital N only, so words ending in "n" stay whole.
      const m = /^(.*?[A-Za-z].*?)[\s:=\-–—.]*((?:₦|NGN|N|\$|£|€)?\s?\(?-?\d[\d,]*(?:\.\d+)?\)?(?:\s?[kKmM]\b)?)(?:\s+[−-]?(?:₦|NGN|N|\$|£|€)?\s?[−-]?\d[\d,]*(?:\.\d+)?)*\s*$/.exec(line)
        || /^((?:₦|NGN|N|\$|£|€)?\s?\d[\d,]*(?:\.\d+)?(?:\s?[kKmM]\b)?)\s*[\s:\-–—]+\s*(.*[A-Za-z].*)$/.exec(line);
      if (!m) {
        if (/^[A-Za-z][A-Za-z &/'-]{1,40}:?$/.test(line)) { if (IN_SECTION.test(line)) kind = "in"; else if (OUT_SECTION.test(line)) kind = "out"; section = line.replace(/:$/, ""); }
        continue;
      }
      const startsWithAmount = /^\d|^[₦$£€]|^N\s?\d|^NGN/i.test(m[1]) && parseAmount(m[1].trim()) !== null;
      const label = cleanLabel((startsWithAmount ? m[2] : m[1]).replace(/[\s:=\-–—.]+$/, "").trim());
      const amt = parseAmount((startsWithAmount ? m[1] : m[2]).trim());
      if (isHeading(label)) { kind = IN_SECTION.test(label) ? "in" : "out"; section = label.charAt(0) + label.slice(1).toLowerCase(); continue; }
      if (amt >= 1900 && amt <= 2100 && (MONTH_RE.test(label) || /budget/i.test(label))) continue;   // "December 2026" is a date, not an amount
      if (!label || amt === null || !amt || SKIP_RE.test(label)) continue;
      items.push({ label: label.slice(0, 60), amount: Math.abs(amt), kind: kind === "in" || INCOME_RE.test(label) ? "in" : "out", group: section });
    }
    return items;
  }

  async function readDocx(buf) {
    const fflate = await needZip();
    const files = fflate.unzipSync(new Uint8Array(buf), { filter: (f) => f.name === "word/document.xml" });
    const xml = new TextDecoder().decode(files["word/document.xml"]);
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
    const text = (n) => [...n.getElementsByTagNameNS(W, "t")].map((t) => t.textContent).join("");
    const rows = [], lines = [];
    [...doc.getElementsByTagNameNS(W, "tbl")].forEach((tbl) => [...tbl.getElementsByTagNameNS(W, "tr")].forEach((tr) => rows.push([...tr.getElementsByTagNameNS(W, "tc")].map(text))));
    [...doc.getElementsByTagNameNS(W, "p")].forEach((p) => { let a = p.parentNode, inTable = false; while (a) { if (a.localName === "tbl") { inTable = true; break; } a = a.parentNode; } if (!inTable) lines.push(text(p)); });
    return itemsFromRows(rows).concat(itemsFromText(lines.join("\n")));
  }
  async function pdfPages(buf) {
    const pdfjs = await needPdf();
    return pdfjs.getDocument({ data: new Uint8Array(buf) }).promise;
  }
  async function readPdfText(pdf) {
    const out = [];
    for (let i = 1; i <= Math.min(pdf.numPages, 30); i++) {
      const page = await pdf.getPage(i);
      const tc = await page.getTextContent();
      const byY = new Map();
      tc.items.forEach((it) => { const y = Math.round(it.transform[5] / 3); if (!byY.has(y)) byY.set(y, []); byY.get(y).push([it.transform[4], it.str]); });
      [...byY.entries()].sort((a, b) => b[0] - a[0]).forEach(([, parts]) => out.push(parts.sort((a, b) => a[0] - b[0]).map((p) => p[1]).join(" ")));
    }
    return out.join("\n");
  }

  // Scanning: photo or scanned PDF → text with Tesseract, on this device.
  async function imageCanvas(src) {
    const img = src instanceof HTMLCanvasElement ? src : await new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => fail(new Error("That picture couldn't be opened. Try a JPG or PNG photo.")); i.src = URL.createObjectURL(src); });
    const w0 = img.width || img.naturalWidth, h0 = img.height || img.naturalHeight;
    const k = Math.min(2.5, 2200 / Math.max(w0, h0));
    const c = document.createElement("canvas"); c.width = Math.round(w0 * k); c.height = Math.round(h0 * k);
    const g = c.getContext("2d"); g.drawImage(img, 0, 0, c.width, c.height);
    const d = g.getImageData(0, 0, c.width, c.height), p = d.data;   // greyscale with a little more contrast
    for (let i = 0; i < p.length; i += 4) { let y = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2]; y = Math.max(0, Math.min(255, (y - 128) * 1.35 + 128)); p[i] = p[i + 1] = p[i + 2] = y; }
    g.putImageData(d, 0, 0);
    return c;
  }
  async function ocr(canvases, progress) {
    const T = await needOcr();
    progress(0.03, "Getting the scanner ready (first time takes a little longer)…");
    const worker = await T.createWorker("eng", 1, {
      workerPath: OCR_BASE + "worker.min.js", corePath: OCR_BASE + "core/", langPath: OCR_BASE + "lang/",
      logger: (m) => { if (m.status === "recognizing text") progress(0.1 + 0.85 * ((pageNo + m.progress) / canvases.length), `Reading page ${pageNo + 1} of ${canvases.length}…`); },
    });
    let pageNo = 0, text = "";
    try {
      await worker.setParameters({ preserve_interword_spaces: "1" });
      for (; pageNo < canvases.length; pageNo++) { const r = await worker.recognize(canvases[pageNo]); text += r.data.text + "\n"; }
    } finally { await worker.terminate(); }
    return text;
  }

  // ---------- matching lines to categories ----------
  const SYN = [
    [/food|grocer|foodstuff|market|provision|feeding|meal|soup|rice/i, /food|grocer/i, "Needs"],
    [/transport|fare|uber|bolt|bus|keke|okada|taxi|car (fuel|petrol)|commut/i, /^transport/i, "Needs"],
    [/nepa|phcn|electric|light bill|power|diesel|generator|fuel|petrol|prepaid|gas|kerosene/i, /power|fuel/i, "Needs"],
    [/data|airtime|internet|wifi|mtn|glo|airtel|9mobile|phone/i, /data|airtime|phone/i, "Needs"],
    [/bank|charges|pos|transfer fee|sms alert/i, /bank|pos/i, "Needs"],
    [/school fee|tuition|fees/i, /school fee/i, "Pots"],
    [/rent|house|accommodation|apartment/i, /rent/i, "Pots"],
    [/emergency|rainy/i, /emergency|buffer/i, "Pots"],
    [/ajo|esusu|thrift|contribution|cooperative/i, /ajo|esusu/i, "Pots"],
    [/december|christmas|festiv|sallah|eid|easter/i, /december|festiv/i, "Pots"],
    [/saving|savings|invest|pension|retire|stock|shares|t-?bill|treasury/i, /goal|invest|saving|emergency/i, "Pots"],
    [/family|parent|mum|mom|dad|sibling|upkeep|support|in-?law/i, /family/i, "Home and family"],
    [/child|kids|baby|uniform|books|creche/i, /child/i, "Home and family"],
    [/health|hospital|drug|medic|hmo|clinic|pharma/i, /health/i, "Home and family"],
    [/eat|restaurant|\bfun\b|outing|party|entertain|netflix|dstv|gotv|showmax|spotify|cinema|subscription/i, /eating|\bfun\b/i, "Wants"],
    [/cloth|fashion|hair|salon|barb|makeup|beauty|shoe/i, /cloth|beauty/i, "Wants"],
    [/tithe|offering|church|mosque|zakat|charity|gift|giving|donat/i, /giv|offering/i, "Wants"],
    [/loan|debt|repay|credit card|overdraft/i, /loan|debt/i, "Owner, tax and loans"],
    [/stock|inventory|materials|goods|raw|purchase|supplies/i, /stock|material/i, "Cost of sales"],
    [/packag|delivery|logistic|courier|dispatch|shipping/i, /packag|deliver/i, "Cost of sales"],
    [/staff|salar|wages|workers|payroll|employee/i, /wage|staff|salar/i, "Running costs"],
    [/market|advert|ads|promo|social media|flyer/i, /marketing/i, "Running costs"],
    [/tax|vat|levy|levies|firs|lirs/i, /tax/i, "Pots"],
    [/equipment|machine|tools|laptop|repair/i, /equipment/i, "Pots"],
    [/owner|my pay|drawings/i, /owner/i, "Owner, tax and loans"],
  ];
  function matchCat(item) {
    const cats = bookCats();
    const l = item.label.toLowerCase();
    const exact = cats.find((c) => c.name.toLowerCase() === l);
    if (exact) return { cat: exact.id };
    for (const [re, catRe, group] of SYN) {
      if (!re.test(l)) continue;
      const c = cats.find((k) => catRe.test(k.name));
      if (c) return { cat: c.id };
      const fallback = group === "Owner, tax and loans" && book().kind !== "business" ? "Pots" : null;
      return { cat: "new", group: groupsOf(cats).includes(group) ? group : fallback && groupsOf(cats).includes(fallback) ? fallback : (item.group && groupsOf(cats).includes(item.group) ? item.group : defaultGroup()) };
    }
    const byWord = cats.find((c) => c.name.toLowerCase().split(/[^a-z]+/).some((w) => w.length > 3 && l.includes(w)));
    if (byWord) return { cat: byWord.id };
    return { cat: "new", group: item.group && groupsOf(cats).includes(item.group) ? item.group : defaultGroup() };
  }
  const defaultGroup = () => (book().kind === "business" ? "Running costs" : "Needs");


  // ---------- Bank statements: GTBank, Access, Zenith, First Bank, UBA, Opay, Kuda, Moniepoint, PalmPay and others ----------
  // Read on this device (PDF, Excel or CSV). We find the table's columns from its headings, turn each line into an entry,
  // guess its category from the description (and from how this person sorted similar ones before), and skip any already recorded.
  const ST_HEAD = [
    ["value", /value\s*d(ate|t)/i],
    ["date", /^(trans(action)?\.?|txn\.?|tran\.?|posting|post(ed)?|book(ing)?|entry)?\s*(date|time|dt)(\s*\/\s*time)?\.?$|^date\b|^(date|time)\s*\/\s*(date|time)$/i],
    ["signed", /debit\s*\/\s*credit|credit\s*\/\s*debit|^(dr|cr)\s*\/\s*(cr|dr)\s*amount|^amount\s*\((dr|cr)/i],
    ["debit", /debit|withdraw|money\s*out|paid\s*out|^dr\.?$|outflow|amount\s*out|^out$/i],
    ["credit", /credit|deposit|money\s*in|paid\s*in|^cr\.?$|inflow|lodg|amount\s*in|^in$/i],
    ["type", /^(type|dr\s*\/\s*cr|cr\s*\/\s*dr|direction|d\s*\/\s*c|txn\s*type|trans\.?\s*type)$/i],
    ["balance", /balance/i],
    ["amount", /^(transaction\s*|txn\s*)?amount|^amt\b|^value$|^sum$/i],
    ["desc", /narration|description|details|remarks?|particulars|memo|to\s*\/\s*from|beneficiary|payee|counterparty|sender|receiver/i],
  ];
  const stKey = (t) => { const s = String(t || "").replace(/\s+/g, " ").trim(); if (!s || s.length > 40) return null; const h = ST_HEAD.find(([, re]) => re.test(s)); return h ? h[0] : null; };
  function stHeader(cells) {
    const keys = cells.map(stKey);
    const has = (k) => keys.includes(k);
    const money = has("signed") || has("amount") || (has("debit") && has("credit"));
    return (has("date") || has("value")) && money && keys.filter(Boolean).length >= 3 ? keys : null;
  }
  const MON3 = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
  function stDate(v, dmy) {
    const iso = (y, m, d) => (y > 1990 && y < 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${y}-${pad(m)}-${pad(d)}` : null);
    if (typeof v === "number") { if (v < 20000 || v > 80000) return null; const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 864e5); return iso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()); }
    if (v instanceof Date) return iso(v.getFullYear(), v.getMonth() + 1, v.getDate());
    let s = String(v || "").trim().replace(/^[A-Za-z]{3,9},?\s+(?=\d)/, "");
    const yy = (y) => (y < 100 ? 2000 + y : y);
    let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s); if (m) return iso(+m[1], +m[2], +m[3]);
    const mon = (w) => MON3[w.slice(0, 3).toLowerCase()];
    m = /^(\d{1,2})(?:st|nd|rd|th)?[-/. ]+([A-Za-z]{3,9})\.?[-/., ]+(\d{2,4})\b/.exec(s); if (m && mon(m[2])) return iso(yy(+m[3]), mon(m[2]), +m[1]);
    m = /^([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{2,4})\b/.exec(s); if (m && mon(m[1])) return iso(yy(+m[3]), mon(m[1]), +m[2]);
    m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/.exec(s); if (m) return dmy ? iso(yy(+m[3]), +m[2], +m[1]) : iso(yy(+m[3]), +m[1], +m[2]);
    return null;
  }
  // "1,500.00", "₦1,500", "(1,500.00)", "-1,500", "1,500.00 DR" → signed number, or null.
  function stAmt(v) {
    if (typeof v === "number") return isFinite(v) ? v : null;
    let s = String(v || "").trim();
    if (!s || /^[-–—.]+$/.test(s)) return null;
    const neg = /^\(.*\)$/.test(s) || /^[-−–]/.test(s) || /\bdr\.?$/i.test(s);
    s = s.replace(/NGN|₦|\bN(?=\s?\d)|[,\s()+]|\b(cr|dr)\.?$/gi, "").replace(/^[-−–]/, "");
    if (!/^\d+(\.\d+)?$/.test(s)) return null;
    return neg ? -parseFloat(s) : parseFloat(s);
  }
  const ST_SKIP = /^(opening|closing|balance\s*(b\/?f|c\/?f|brought|carried)|brought\s*forward|carried\s*forward|total|sub-?total|page\s*\d)/i;

  // A table (rows of cells) → entries. Works out the column meanings from the heading row(s).
  function stFromTable(rows) {
    let keys = null, dmy = true;
    // day-first or month-first? Look at every numeric date in the table.
    const probe = rows.flat().map(String).filter((c) => /^\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}/.test(c.trim()));
    if (probe.some((c) => +c.trim().split(/[-/.]/)[1] > 12)) dmy = false;
    if (probe.some((c) => +c.trim().split(/[-/.]/)[0] > 12)) dmy = true;
    const out = [];
    for (const row of rows) {
      const cells = row.map((c) => (c instanceof Date || typeof c === "number" ? c : String(c ?? "").replace(/\s+/g, " ").trim()));
      const h = stHeader(cells.map(String));
      if (h) { keys = h; continue; }
      if (!keys) continue;
      const pick = (k) => { const i = keys.indexOf(k); return i >= 0 ? cells[i] : ""; };
      const desc = keys.map((k, i) => (k === "desc" ? cells[i] : "")).filter((x) => x && String(x).trim()).join(" · ");
      const date = stDate(pick("date"), dmy) || stDate(pick("value"), dmy);
      let amt = null, d = stAmt(pick("debit")), c = stAmt(pick("credit"));
      if (keys.includes("debit") && keys.includes("credit") && (d || c)) amt = (c ? Math.abs(c) : 0) - (d ? Math.abs(d) : 0);
      else if (keys.includes("signed")) amt = stAmt(pick("signed"));
      else if (keys.includes("amount")) {
        amt = stAmt(pick("amount"));
        const t = String(pick("type")).trim();
        if (amt !== null && t) amt = /^(d|dr|debit|out|withdraw)/i.test(t) ? -Math.abs(amt) : /^(c|cr|credit|in|deposit)/i.test(t) ? Math.abs(amt) : amt;
      }
      const bal = stAmt(pick("balance"));
      if (!date) {
        // a description carried onto the next line
        if (out.length && desc && amt === null && !ST_SKIP.test(desc)) out[out.length - 1].desc = (out[out.length - 1].desc + " " + desc).trim();
        continue;
      }
      if (amt === null || amt === 0 || ST_SKIP.test(desc)) continue;
      out.push({ date, desc: String(desc), amt, bal, signed: keys.includes("debit") && keys.includes("credit") || /[-−(]|dr|cr/i.test(String(pick("signed") || pick("amount"))) || !!String(pick("type")).trim() });
    }
    // Where the sign wasn't written down, the running balance tells us which way the money went.
    const newestFirst = out.length > 1 && out[0].date > out[out.length - 1].date;
    const seq = newestFirst ? [...out].reverse() : out;
    for (let i = 1; i < seq.length; i++) {
      const a = seq[i - 1], b = seq[i];
      if (a.bal === null || b.bal === null) continue;
      const delta = Math.round((b.bal - a.bal) * 100) / 100;
      if (Math.abs(Math.abs(delta) - Math.abs(b.amt)) < 0.01 && (!b.signed || Math.sign(delta) !== Math.sign(b.amt))) b.amt = delta;
    }
    return out;
  }

  // PDF statements: rebuild the table from where each piece of text sits on the page.
  async function stPdfRows(pdf) {
    const rows = [];
    let cols = null;
    for (let p = 1; p <= Math.min(pdf.numPages, 80); p++) {
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent();
      const items = tc.items.filter((it) => it.str && it.str.trim()).map((it) => ({ x: it.transform[4], y: it.transform[5], w: it.width || 0, h: Math.abs(it.transform[3]) || 8, s: it.str.trim() }));
      items.sort((a, b) => b.y - a.y || a.x - b.x);
      const lines = [];
      for (const it of items) {
        const line = lines.find((l) => Math.abs(l.y - it.y) <= Math.max(2, it.h * 0.35));
        if (line) line.items.push(it); else lines.push({ y: it.y, items: [it] });
      }
      lines.sort((a, b) => b.y - a.y);
      for (const l of lines) {
        l.items.sort((a, b) => a.x - b.x);
        const cells = [];
        for (const it of l.items) {
          const last = cells[cells.length - 1];
          if (last && it.x - last.x1 < it.h * 0.55) { last.s += (it.x - last.x1 > 0.8 ? " " : "") + it.s; last.x1 = Math.max(last.x1, it.x + it.w); }
          else cells.push({ x0: it.x, x1: it.x + it.w, s: it.s });
        }
        const keys = stHeader(cells.map((c) => c.s));
        if (keys) { cols = cells.map((c, i) => ({ k: keys[i], x0: c.x0, x1: c.x1 })); rows.push(cells.map((c) => c.s)); continue; }
        if (!cols) continue;
        const row = cols.map(() => "");
        for (const c of cells) {
          let best = -1, bestScore = -Infinity;
          cols.forEach((col, i) => {
            const overlap = Math.min(c.x1, col.x1) - Math.max(c.x0, col.x0);
            const score = overlap > 0 ? overlap : -Math.abs((c.x0 + c.x1) / 2 - (col.x0 + col.x1) / 2);
            if (score > bestScore) { bestScore = score; best = i; }
          });
          row[best] = (row[best] ? row[best] + " " : "") + c.s;
        }
        rows.push(row);
      }
    }
    return rows;
  }
  // Last resort for PDFs without a heading we recognise: lines that start with a date and end with amounts.
  function stFromLines(text) {
    const out = [];
    for (const raw of text.split(/\n/)) {
      const line = raw.replace(/\s+/g, " ").trim();
      const date = stDate(line, true); if (!date) continue;
      const nums = line.match(/[-(]?(?:₦|NGN)?\s?\d{1,3}(?:,\d{3})*\.\d{2}\)?/g);
      if (!nums || nums.length < 2) continue;
      const amt = stAmt(nums[nums.length - 2]), bal = stAmt(nums[nums.length - 1]);
      const desc = line.replace(/^\S+(\s\d{1,2}:\d{2}(:\d{2})?)?/, "").replace(nums.slice(-2).join(" "), "").replace(/[-(]?(?:₦|NGN)?\s?\d{1,3}(?:,\d{3})*\.\d{2}\)?/g, "").trim();
      if (amt) out.push({ date, desc, amt, bal, signed: amt < 0 });
    }
    const seq = out.length > 1 && out[0].date > out[out.length - 1].date ? [...out].reverse() : out;
    for (let i = 1; i < seq.length; i++) { const d = Math.round((seq[i].bal - seq[i - 1].bal) * 100) / 100; if (Math.abs(Math.abs(d) - Math.abs(seq[i].amt)) < 0.01) seq[i].amt = d; }
    return out;
  }
  async function openPdf(buf, password) {
    const pdfjs = await needPdf();
    return pdfjs.getDocument({ data: new Uint8Array(buf.slice(0)), password: password || undefined }).promise;
  }
  async function readStatement(file, password) {
    const name = file.name.toLowerCase();
    const buf = await file.arrayBuffer();
    if (/\.(xlsx|xlsm|xls|ods|csv|tsv|txt)$/.test(name)) {
      const XLSX = await needXlsx();
      const wb = /\.(csv|tsv|txt)$/.test(name) ? XLSX.read(new TextDecoder().decode(buf), { type: "string", raw: true }) : XLSX.read(buf, { type: "array", cellDates: false });
      let best = [];
      for (const n of wb.SheetNames) {
        const tx = stFromTable(XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: "" }));
        if (tx.length > best.length) best = tx;
      }
      return best;
    }
    if (/\.pdf$/.test(name) || file.type === "application/pdf") {
      const pdf = await openPdf(buf, password);
      const tx = stFromTable(await stPdfRows(pdf));
      return tx.length ? tx : stFromLines(await readPdfText(pdf));
    }
    throw new Error("Choose a PDF, Excel or CSV statement. Most banks let you download one from their app or website.");
  }

  // Guessing categories. First: how this person sorted the same payee before. Then: common Nigerian payees and narrations.
  const ST_RULES = [
    [/\b(atm|cash\s*w(ith)?d(rawal)?|wdl|pos\s*w(ith)?d(rawal)?|cash\s*out|cashout)\b/i, "cash"],
    [/sms\s*(alert|charge|notif)|stamp\s*duty|\bvat\b|maint(enance)?\s*(fee|charge)|\bcot\b|commission|\be?mtl\b|card\s*(fee|maint|issuance)|(transfer|nip|trf)\s*(fee|charge)|\bcharges?\b|\bfees?\b(?!.*school)|levy/i, /bank|pos|charge/i],
    [/airtime|\bdata\b|recharge|\bvtu\b|top.?up|\bmtn\b|\bglo\b|airtel|9mobile|smile\b|spectranet|swift\s*net|starlink|ipnx|fibre/i, /data|airtime|phone|internet/i],
    [/ikedc|ekedc|aedc|phed|ibedc|kedco|eedc|bedc|\bjed\b|yedc|electric|prepaid\s*meter|\bnepa\b|phcn|power\s*token|disco\b/i, /power|electric|fuel/i],
    [/diesel|generator|cooking\s*gas|gas\s*refill|kerosene|\blpg\b/i, /power|fuel|gas/i],
    [/uber|\bbolt\b|indrive|taxify|lagride|\bbrt\b|cowry\s*card|filling\s*station|petrol|\bpms\b|nnpc|totalenergies|\bmobil\b|conoil|oando|ardova|mrs\s*oil|\bfuel\b|toll|parking/i, /transport/i],
    [/dstv|gotv|multichoice|startimes|showmax|netflix|spotify|apple\.com|itunes|google\s*\*|youtube|prime\s*video|boomplay|audiomack|canva|chatgpt|openai|cinema|filmhouse|genesis/i, /\bfun\b|subscri|entertain/i],
    [/chowdeck|glovo|jumia\s*food|heyfood|kfc|chicken\s*republic|domino|pizza|restaurant|eatery|\bcafe|bukka|tantalizers|mr\s*bigg|cold\s*stone|burger|suya|shawarma|lounge|\bbar\b/i, /eating|\bfun\b/i],
    [/shoprite|\bspar\b|supermarket|grocer|foodco|justrite|ebeano|market|provision|hubmart|addide|park\s*n\s*shop|foodstuff/i, /food|grocer/i],
    [/school\s*fees?|tuition/i, [/school fee/i, /school|child/i]],
    [/school|academy|college|university|polytechnic|waec|jamb|neco|creche|uniform|textbook/i, [/child|school/i]],
    [/upkeep|family|\bmum\b|\bmom\b|\bdad\b|mummy|daddy|\bparents?\b|in-?law|sibling|allowance|pocket\s*money/i, /family/i],
    [/\brent\b|landlord|estate\s*(due|levy|fee)|agency\s*fee|caution\s*fee|service\s*charge/i, /rent|house/i],
    [/hospital|pharm|clinic|\bhmo\b|medic|laborator|diagnost|dental|optical|health/i, /health/i],
    [/church|tithe|offering|mosque|zakat|donation|charity|seed\s*sowing|ministry/i, /giv|offering|church/i],
    [/carbon|fairmoney|palmcredit|branch\s*int|renmoney|quickcheck|aella|okash|easemoney|credpal|loan\s*repay|repayment|\bloan\b/i, /loan|debt/i],
    [/\bajo\b|esusu|thrift|\bcontribution/i, /ajo|esusu/i],
    [/piggyvest|piggybank|cowrywise|risevest|bamboo|trove|chaka|\bsavings?\b|investment|treasury|t-?bills?|money\s*market|target\s*sav|fixed\s*deposit/i, [/saving|invest|goal/i, /emergency/i]],
    [/salon|barb|\bspa\b|hair|makeup|cloth|fashion|boutique|tailor|laundry|dry\s*clean/i, /cloth|beauty/i],
    [/salar|wages|payroll|staff\s*pay/i, /wage|staff|salar/i],
    [/jumia|konga|amazon|aliexpress|temu|shein/i, /cloth|fun|stock/i],
  ];
  const stPayee = (s) => String(s || "").toLowerCase()
    .replace(/\b(nip|trf|trsf|transfer|mobile|web|pos|purchase|payment|pymt|pmt|to|from|frm|at|via|on|ref|by|for|ussd|nibss|inst|instant|outward|inward|credit|debit|fip|ft)\b/g, " ")
    .replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim().split(" ").filter((w) => w.length > 2).slice(0, 3).join(" ");
  const stClean = (s) => String(s || "").replace(/\b\d{9,}\b/g, "").replace(/[|_]+/g, " ").replace(/\s*[/·-]\s*$/, "").replace(/\s+/g, " ").trim().slice(0, 90) || "Bank entry";
  function stGuess(desc, learned) {
    const p = stPayee(desc);
    if (p && learned[p]) return learned[p];
    const cats = bookCats();
    for (const [re, target] of ST_RULES) {
      if (!re.test(desc)) continue;
      if (target === "cash") return S.accounts.includes("Cash") ? "move:Cash" : "";
      for (const t of [].concat(target)) { const c = cats.find((k) => t.test(k.name)); if (c) return c.id; }
    }
    return "";
  }

  function openStatement() {
    if (S.demo) return toast("Start your own budget first, then bring your statement in.");
    const accts = S.accounts.filter((a) => !/^cash$/i.test(a));
    const guess = accts.find((a) => /bank/i.test(a)) || accts[0] || S.accounts[0];
    sheet.innerHTML = `<div class="sheet__in">
      <div class="sheet__top"><h2 id="sheetTitle">🏦 Bring in a bank statement</h2><button class="sheet__x" type="button" data-close aria-label="Close">×</button></div>
      <p>Download your statement from your bank's app or website, then choose it here. We turn every line into an entry and guess what each one was for. You check it all before anything is added.</p>
      <p class="bst__banks">GTBank · Access · Zenith · First Bank · UBA · Opay · Kuda · Moniepoint · PalmPay · Wema · Fidelity · Stanbic · Sterling · FCMB · and more</p>
      <label class="bf">Which of your accounts is this statement for?
        <select id="stAcct">${S.accounts.map((a) => `<option ${a === guess ? "selected" : ""}>${esc(a)}</option>`).join("")}</select></label>
      <label class="bimp__opt"><input type="file" id="stFile" accept=".pdf,.xlsx,.xls,.csv,.txt,application/pdf,text/csv" hidden>
        <b>Choose my statement</b><span>PDF, Excel or CSV. The file is read on this device and never uploaded.</span><span class="bimp__tag">Free</span></label>
      <form id="stPwForm" class="bform" hidden novalidate><label class="bf">This statement has a password
        <small>Banks often lock statements with a password from their email, such as part of your account number or date of birth.</small>
        <span class="bimp__row"><input type="password" name="pw" autocomplete="off"><button class="bbtn bbtn--sm" type="submit">Open it</button></span></label></form>
      <div id="stStatus" class="bimp__status" hidden></div>
    </div>`;
    const status = (msg, bad) => { const el = document.getElementById("stStatus"); el.hidden = !msg; el.innerHTML = `<p class="${bad ? "bbad" : ""}">${msg}</p>`; };
    let file = null;
    const go = async (password) => {
      try {
        status(`Reading ${esc(file.name)}…`);
        const tx = await readStatement(file, password);
        if (!tx.length) throw new Error("We couldn't find any entries in that file. Try the Excel or CSV version from your bank, or email it to get.xolutions@gmail.com and we'll add support for it.");
        reviewStatement(tx, document.getElementById("stAcct").value, file.name);
      } catch (e) {
        if (e && e.name === "PasswordException") {
          const f = document.getElementById("stPwForm"); f.hidden = false; f.pw.focus();
          status(e.code === 2 ? "That password didn't open it. Try again." : "", e.code === 2);
          return;
        }
        status(esc(e.message || "That file couldn't be read. Try another."), true);
      }
    };
    document.getElementById("stFile").addEventListener("change", (e) => { file = e.target.files[0]; if (file) { document.getElementById("stPwForm").hidden = true; go(); } });
    document.getElementById("stPwForm").addEventListener("submit", (e) => { e.preventDefault(); if (file) go(e.target.pw.value); });
    if (!sheet.open) sheet.showModal();
  }

  function reviewStatement(list, acct, fileName) {
    const cats = bookCats();
    const learned = {};
    bookTx().filter((t) => t.kind === "out" && t.cat && t.note).sort((a, b) => a.date.localeCompare(b.date)).forEach((t) => { const p = stPayee(t.note); if (p) learned[p] = t.cat; });
    const have = new Set(bookTx().map((t) => `${t.date}|${Math.round(Math.abs(t.amt))}|${t.kind === "move" ? (t.acct === acct ? "out" : "in") : t.kind}`));
    const sks = new Set(bookTx().map((t) => t.sk).filter(Boolean));
    // Money sent to or from your own name is usually you moving it between your accounts, not income or spending.
    const me = String((ACCOUNT && ACCOUNT.name) || "").toLowerCase().split(/\s+/).filter((w) => w.length > 2);
    const mine = (d) => me.length >= 2 && me.filter((w) => new RegExp("\\b" + w.replace(/[^a-z]/g, "") + "\\b", "i").test(d)).length >= 2;
    const otherAcct = S.accounts.find((a) => a !== acct && /bank/i.test(a)) || S.accounts.find((a) => a !== acct && !/cash/i.test(a)) || "";
    const rows = list.sort((a, b) => a.date.localeCompare(b.date)).map((t, i) => {
      const kind = t.amt > 0 ? "in" : "out", amt = Math.abs(t.amt);
      const sk = `${t.date}|${amt}|${stPayee(t.desc)}`;
      const dup = sks.has(sk) || have.has(`${t.date}|${Math.round(amt)}|${kind}`);
      const self = otherAcct && mine(t.desc);
      return { i, date: t.date, desc: stClean(t.desc), kind, amt, sk, dup, pick: self ? (kind === "in" ? "from:" : "move:") + otherAcct : kind === "in" ? "in" : stGuess(t.desc, learned) };
    });
    const groups = groupsOf(cats);
    const outOpts = (sel) => `<option value="" ${!sel ? "selected" : ""}>🏷️ Not sure yet (sort later)</option>`
      + groups.map((g) => `<optgroup label="${esc(g)}">${cats.filter((c) => c.group === g).map((c) => `<option value="${c.id}" ${sel === c.id ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</optgroup>`).join("")
      + `<optgroup label="Not spending">${S.accounts.filter((a) => a !== acct).map((a) => `<option value="move:${esc(a)}" ${sel === "move:" + a ? "selected" : ""}>↔ Moved to ${esc(a)}</option>`).join("")}</optgroup>`;
    const inOpts = (sel) => `<option value="in" ${sel === "in" ? "selected" : ""}>💰 Money in</option>`
      + S.accounts.filter((a) => a !== acct).map((a) => `<option value="from:${esc(a)}" ${sel === "from:" + a ? "selected" : ""}>↔ Moved from ${esc(a)}</option>`).join("");
    const first = rows[0].date, last = rows[rows.length - 1].date;
    const fmtD = (d) => new Date(d + "T12:00").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
    const dups = rows.filter((r) => r.dup).length;
    const sorted = rows.filter((r) => r.kind === "out" && r.pick).length, outs = rows.filter((r) => r.kind === "out").length;
    sheet.classList.add("sheet--wide");
    sheet.innerHTML = `<form class="sheet__in" id="stForm" novalidate>
      <div class="sheet__top"><h2 id="sheetTitle">Check your statement</h2><button class="sheet__x" type="button" data-close aria-label="Close">×</button></div>
      <p><b>${rows.length} entries</b> from ${fmtD(first)} to ${fmtD(last)} in <b>${esc(acct)}</b>: ${money(sum(rows.filter((r) => r.kind === "in"), (r) => r.amt))} in and ${money(sum(rows.filter((r) => r.kind === "out"), (r) => r.amt))} out.</p>
      <p class="bmuted">We've guessed what ${sorted} of ${outs} payments were for. Change any that are wrong; anything left as "Not sure yet" can be sorted later.${dups ? ` <b>${dups} look${dups === 1 ? "s" : ""} already recorded</b>, so ${dups === 1 ? "it's" : "they're"} unticked.` : ""}</p>
      <div class="bst__bar"><label class="bcheck"><input type="checkbox" id="stAll" checked> <span>Tick all</span></label><span class="bmuted bsmall" id="stCount"></span></div>
      <div class="bst__wrap"><table class="bst"><thead><tr><th></th><th>Date</th><th>What the bank says</th><th class="bst__n">Amount</th><th>What it was for</th></tr></thead><tbody>
        ${rows.map((r) => `<tr class="${r.dup ? "is-dup" : ""}" data-r="${r.i}"><td><input type="checkbox" name="on" value="${r.i}" ${r.dup ? "" : "checked"} aria-label="Bring in this entry"></td>
          <td class="bst__d">${esc(fmtD(r.date).replace(/ \d{4}$/, ""))}</td><td class="bst__t">${esc(r.desc)}${r.dup ? ' <span class="bst__dup">already in</span>' : ""}</td>
          <td class="bst__n ${r.kind === "in" ? "is-in" : ""}">${r.kind === "in" ? "+" : "−"}${money(r.amt).replace("−", "")}</td>
          <td><select name="c${r.i}" aria-label="What it was for">${r.kind === "in" ? inOpts(r.pick) : outOpts(r.pick)}</select></td></tr>`).join("")}
      </tbody></table></div>
      <p id="stAi" class="baisort" hidden><button type="button" class="bbtn bbtn--sm bbtn--ink">✨ Sort the rest with AI</button> <span class="bsmall bmuted"></span></p>
      <div class="bbtns bst__go"><button class="bbtn bbtn--neon" type="submit" id="stGo">Bring them in</button><button class="bbtn" type="button" data-close>Cancel</button></div>
    </form>`;
    const form = document.getElementById("stForm");
    const count = () => { const n = form.querySelectorAll("input[name=on]:checked").length; document.getElementById("stCount").textContent = `${n} of ${rows.length} ticked`; document.getElementById("stGo").textContent = `Bring in ${n} ${n === 1 ? "entry" : "entries"}`; };
    const unsorted = () => rows.filter((r) => r.kind === "out" && !form.elements["c" + r.i].value).slice(0, 120);
    if (window.XolveAI && unsorted().length) XolveAI.when((st) => {
      if (st.shared) return; // statement lines often name other people, so a free AI never gets them
      const p = document.getElementById("stAi"); if (!p) return;
      p.querySelector("span").textContent = `Sends only the wording of the unsorted lines to ${XolveAI.who(st)}. Amounts, dates and long numbers stay here.`;
      const b = p.querySelector("button"), note = p.querySelector("span"); p.hidden = false;
      b.addEventListener("click", async () => {
        const list = unsorted(); if (!list.length) { note.textContent = "Everything is sorted ✓"; return; }
        b.disabled = true; note.textContent = `Looking at ${list.length} ${list.length === 1 ? "line" : "lines"}…`;
        try {
          const got = await aiSort(list.map((r) => r.desc), "sort"); let n = 0;
          list.forEach((r, i) => { const s = form.elements["c" + r.i]; if (got[i] && !s.value) { s.value = got[i]; if (s.value) { n++; s.closest("tr").classList.add("is-ai"); } } });
          note.textContent = n ? `Sorted ${n} of ${list.length}, marked in green. Please check them.` : "AI wasn't sure about these. You can sort them later.";
        } catch (e) { note.textContent = e.message; } finally { b.disabled = false; }
      });
    });
    form.addEventListener("change", (e) => { if (e.target.id === "stAll") form.querySelectorAll("input[name=on]").forEach((c) => { c.checked = e.target.checked; }); count(); });
    count();
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const on = new Set([...form.querySelectorAll("input[name=on]:checked")].map((c) => +c.value));
      let n = 0; const months = {};
      rows.filter((r) => on.has(r.i)).forEach((r) => {
        const v = form.elements["c" + r.i].value;
        const base = { id: uid(), book: S.book, date: r.date, amt: r.amt, note: r.desc, src: "statement", sk: r.sk };
        if (v.startsWith("move:")) S.tx.push({ ...base, kind: "move", acct, to: v.slice(5) });
        else if (v.startsWith("from:")) S.tx.push({ ...base, kind: "move", acct: v.slice(5), to: acct });
        else if (r.kind === "in") S.tx.push({ ...base, kind: "in", acct });
        else S.tx.push({ ...base, kind: "out", acct, cat: v || undefined });
        if (r.kind === "out" && v && !v.startsWith("move:")) { const p = stPayee(r.desc); if (p) learned[p] = v; }
        months[r.date.slice(0, 7)] = (months[r.date.slice(0, 7)] || 0) + 1; n++;
      });
      if (!n) return toast("Tick at least one entry to bring in.");
      save(); sheet.close(); sheet.classList.remove("sheet--wide");
      month = Object.keys(months).sort().pop(); view = "track"; render();
      hello("import", { statement: true });
      toast(`✓ ${n} ${n === 1 ? "entry" : "entries"} from ${fileName} brought in.`);
    });
    if (!sheet.open) sheet.showModal();
  }

  // ---------- the "Bring in a budget" sheet ----------
  function openImport() {
    at("import", openImport);
    sheet.innerHTML = `<div class="sheet__in">
      ${sheetTop("Bring in an existing budget")}
      <p class="bmuted">We read it on this device and match each line to your categories. You check everything before it goes into ${mLabel(month, true)}'s plan.</p>
      <div class="bimp">
        <label class="bimp__opt"><input type="file" id="impFile" accept=".xlsx,.xls,.xlsm,.ods,.csv,.tsv,.txt,.docx,.pdf,application/pdf,text/csv" hidden>
          <b>Upload a file</b><span>Excel, CSV, Word, PDF or text. Google Sheets or Docs: download it first (File → Download), or paste its link below.</span><span class="bimp__tag">Free</span></label>
        <label class="bimp__opt ${isPro() ? "" : "is-locked"}"><input type="file" id="impScan" accept="image/*,.pdf,application/pdf" capture="environment" multiple hidden>
          <b>Scan a paper budget</b><span>Take photos or choose pictures or a scanned PDF. We read the writing, then break your budget down.</span><span class="bimp__tag bimp__tag--plus">Budget Plus</span></label>
      </div>
      <form class="bform" id="impLink"><label class="bf">Or paste a Google Sheets or Docs link <small>The file must be shared as "Anyone with the link can view".</small>
        <span class="bimp__row"><input name="url" inputmode="url" placeholder="https://docs.google.com/spreadsheets/d/…"><button class="bbtn bbtn--sm" type="submit">Read it</button></span></label></form>
      <div id="impStatus" class="bimp__status" hidden></div>
    </div>`;
    sheet.querySelector("[data-close]").addEventListener("click", () => sheet.close());
    const status = (frac, msg) => { const el = document.getElementById("impStatus"); if (!el) return; el.hidden = false; el.innerHTML = `<p>${esc(msg)}</p>${frac !== null ? `<div class="bimp__bar"><i style="width:${Math.round(frac * 100)}%"></i></div>` : ""}`; };
    const fail = (e) => status(null, e.message || "That didn't work. Try another file.");
    document.getElementById("impFile").addEventListener("change", async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try { status(0.2, `Reading ${f.name}…`); reviewImport(await readAnyFile(f, false, status), f.name, false); } catch (err) { fail(err); }
    });
    const scanInput = document.getElementById("impScan");
    scanInput.closest("label").addEventListener("click", (e) => {
      if (isPro()) return;
      e.preventDefault();
      status(null, "");
      document.getElementById("impStatus").innerHTML = `<p><b>Scanning is part of Budget Plus.</b> It reads a paper or photographed budget and breaks it down for you. Uploading files stays free.</p>${plusCards(book().kind === "business" ? "business-plus" : "personal-plus")}`;
    });
    scanInput.addEventListener("change", async (e) => {
      const files = [...e.target.files]; if (!files.length) return;
      try {
        const canvases = [];
        for (const f of files) {
          if (/pdf$/i.test(f.type) || /\.pdf$/i.test(f.name)) {
            status(0.02, "Opening the PDF…");
            const pdf = await pdfPages(await f.arrayBuffer());
            for (let i = 1; i <= Math.min(pdf.numPages, 10); i++) {
              const page = await pdf.getPage(i); const vp = page.getViewport({ scale: 2 });
              const c = document.createElement("canvas"); c.width = vp.width; c.height = vp.height;
              await page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise; canvases.push(await imageCanvas(c));
            }
          } else canvases.push(await imageCanvas(f));
        }
        const text = await ocr(canvases, status);
        status(0.98, "Making sense of it…");
        reviewImport(itemsFromText(text), files.length > 1 ? `${files.length} pages` : files[0].name, true, text);
      } catch (err) { fail(err); }
    });
    document.getElementById("impLink").addEventListener("submit", async (e) => {
      e.preventDefault();
      const url = e.target.url.value.trim();
      const sheetId = /docs\.google\.com\/spreadsheets\/d\/([\w-]+)/.exec(url), docId = /docs\.google\.com\/document\/d\/([\w-]+)/.exec(url);
      const gid = /[#&?]gid=(\d+)/.exec(url);
      try {
        if (!sheetId && !docId) throw new Error("Paste a link to a Google Sheet or Google Doc.");
        status(0.3, "Fetching it from Google…");
        const src = sheetId ? `https://docs.google.com/spreadsheets/d/${sheetId[1]}/gviz/tq?tqx=out:csv${gid ? "&gid=" + gid[1] : ""}` : `https://docs.google.com/document/d/${docId[1]}/export?format=txt`;
        let text;
        try { const r = await fetch(src); if (!r.ok) throw new Error(); text = await r.text(); if (/<html/i.test(text.slice(0, 200))) throw new Error(); }
        catch (x) { throw new Error(`Google didn't let us read it. Share it as "Anyone with the link can view", or download it (File → Download → ${sheetId ? "Microsoft Excel" : "Microsoft Word"}) and upload the file.`); }
        let items;
        if (sheetId) { const XLSX = await needXlsx(); const wb = XLSX.read(text, { type: "string" }); items = itemsFromRows(XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: "" })); }
        else items = itemsFromText(text);
        reviewImport(items, sheetId ? "your Google Sheet" : "your Google Doc", false);
      } catch (err) { fail(err); }
    });
    if (!sheet.open) sheet.showModal();
  }

  async function readAnyFile(f, scanning, status) {
    const name = f.name.toLowerCase();
    const buf = await f.arrayBuffer();
    if (/\.(xlsx|xlsm|xls|ods|csv|tsv)$/.test(name)) {
      const XLSX = await needXlsx();
      const wb = XLSX.read(buf, { type: "array", cellDates: false });
      const pick = wb.SheetNames.find((n) => /plan|budget/i.test(n)) || wb.SheetNames.find((n) => (wb.Sheets[n]["!ref"] || "") !== "") || wb.SheetNames[0];
      return itemsFromRows(XLSX.utils.sheet_to_json(wb.Sheets[pick], { header: 1, raw: true, defval: "" }));
    }
    if (/\.docx$/.test(name)) return readDocx(buf);
    if (/\.pdf$/.test(name)) {
      const pdf = await pdfPages(buf);
      const text = await readPdfText(pdf);
      if (text.replace(/\s/g, "").length < 20) throw new Error(isPro() ? "This PDF is a scan (a picture of pages). Use “Scan a paper budget” to read it." : "This PDF is a scan (a picture of pages), so it needs scanning, which is part of Budget Plus. You can also type the lines in, or upload a spreadsheet.");
      return itemsFromText(text);
    }
    if (/\.doc$/.test(name)) throw new Error("Older .doc files can't be read. Open it in Word or Google Docs and save it as .docx, then upload that.");
    return itemsFromText(new TextDecoder().decode(buf));
  }

  // ---------- review, breakdown and apply ----------
  function breakdownHtml(rows, income) {
    const kind = book().kind === "business" ? "business" : "personal";
    const cats = bookCats();
    const out = rows.filter((r) => r.use && r.kind === "out");
    const groupOf = (r) => r.cat === "new" ? r.group : (cats.find((c) => c.id === r.cat) || {}).group || r.group;
    const spend = sum(out, (r) => r.amount);
    const cos = kind === "business" ? sum(out.filter((r) => /cost of sales/i.test(groupOf(r))), (r) => r.amount) : 0;
    const base = (income || spend) - cos;
    const G = GUIDE[kind];
    const top = [...out].sort((a, b) => b.amount - a.amount).slice(0, 5);
    const flags = [];
    if (income && spend > income) flags.push(`You plan to spend ${money(spend - income)} more than comes in. Cut wants first, or find the gap before the month starts.`);
    if (income && spend < income) flags.push(`${money(income - spend)} has no job yet. Give it one: a pot, debt or savings.`);
    if (!out.some((r) => /Pots/i.test(groupOf(r)))) flags.push("Nothing is set aside for savings or lump sums (rent, school fees, emergencies). Even 10% makes a difference.");
    const debt = sum(out.filter((r) => /loan|debt|repay/i.test(r.label)), (r) => r.amount);
    if (income && debt > income * 0.3) flags.push(`Loan repayments take ${pctFmt(debt / income * 100)} of your money in. Above 30% is risky: clear the most expensive first.`);
    return `<div class="bbreak"><h3>Breakdown</h3>
      <div class="bbreak__kpis"><div><span>Money in</span><b>${money(income)}</b></div><div><span>Planned out</span><b>${money(spend)}</b></div><div><span>${income >= spend ? "Left to plan" : "Short by"}</span><b>${money(Math.abs(income - spend))}</b></div></div>
      <div class="bguide">${G.groups.map(([g, lo, hi]) => {
        const amt = sum(out.filter((r) => groupOf(r) === g), (r) => r.amount);
        const pct = base > 0 ? amt / base * 100 : 0;
        const state = !amt ? "none" : pct < lo ? "low" : pct > hi ? "high" : "ok";
        return `<div class="bguide__row bguide--${state}"><div class="bguide__top"><b>${esc(g)}</b><span>${amt ? Math.round(pct) + "%" : "–"} <small>${money(amt)}</small></span></div>
          <div class="bguide__bar" aria-hidden="true"><i class="bguide__band" style="left:${lo}%;width:${hi - lo}%"></i>${amt ? `<i class="bguide__mark" style="left:${Math.min(100, pct)}%"></i>` : ""}</div>
          <p class="bguide__v">Usual range ${lo}–${hi}%</p></div>`;
      }).join("")}</div>
      ${top.length ? `<p class="bsmall"><b>Biggest lines:</b> ${top.map((r) => `${esc(r.label)} ${money(r.amount)}`).join(" · ")}</p>` : ""}
      ${flags.map((f) => `<p class="bnote bnote--warn">${esc(f)}</p>`).join("")}</div>`;
  }

  function reviewImport(items, source, scanned, rawText) {
    if (!items.length) {
      document.getElementById("impStatus").hidden = false;
      document.getElementById("impStatus").innerHTML = `<p>We couldn't find any lines with amounts in ${esc(source)}. A budget works best as one line per item: a name and an amount (e.g. <i>Food 60,000</i>).</p>${rawText ? `<details><summary>What we read</summary><pre class="bimp__raw">${esc(rawText.slice(0, 3000))}</pre></details>` : ""}`;
      return;
    }
    const cats = bookCats();
    const rows = items.map((it) => ({ ...it, use: it.amount > 0, ...(it.kind === "in" ? { cat: "in" } : matchCat(it)) }));
    const groups = groupsOf(cats);
    const opts = (r) => `<option value="in" ${r.cat === "in" ? "selected" : ""}>Money in (income)</option>
      <optgroup label="Your categories">${groups.map((g) => cats.filter((c) => c.group === g).map((c) => `<option value="${c.id}" ${r.cat === c.id ? "selected" : ""}>${esc(g)} · ${esc(c.name)}</option>`).join("")).join("")}</optgroup>
      <optgroup label="Add as a new category in">${groups.map((g) => `<option value="new:${esc(g)}" ${r.cat === "new" && r.group === g ? "selected" : ""}>${esc(g)}</option>`).join("")}</optgroup>`;
    sheet.classList.add("sheet--wide");
    sheet.innerHTML = `<div class="sheet__in">
      <div class="sheet__top"><h2 id="sheetTitle">Check what we found</h2><button class="sheet__x" type="button" data-close aria-label="Close">×</button></div>
      <p class="bmuted">${rows.length} line${rows.length === 1 ? "" : "s"} from ${esc(source)}${scanned ? " (scanned: check the amounts, handwriting can trip the reader)" : ""}. Untick anything that isn't part of your monthly budget.</p>
      <div class="table-wrap"><table class="bimp__tbl"><thead><tr><th></th><th>Line</th><th class="brow__num">Amount</th><th>Goes to</th></tr></thead><tbody>
        ${rows.map((r, i) => `<tr data-i="${i}"><td><input type="checkbox" data-use ${r.use ? "checked" : ""} aria-label="Include"></td><td><input data-label value="${esc(r.label)}" maxlength="60"></td>
          <td class="brow__num"><input data-amt inputmode="decimal" value="${Math.round(r.amount).toLocaleString("en-US")}"></td><td><select data-cat>${opts(r)}</select></td></tr>`).join("")}
      </tbody></table></div>
      <p id="impAi" class="baisort" hidden><button type="button" class="bbtn bbtn--sm bbtn--ink">✨ Match the new ones with AI</button> <span class="bsmall bmuted"></span></p>
      <div id="impBreak"></div>
      <label class="bimp__check"><input type="checkbox" id="impExpected" checked> Use the money in as my expected money in each month</label>
      <label class="bimp__check"><input type="checkbox" id="impReplace"> Clear ${mLabel(month, true)}'s other planned amounts first</label>
      ${rawText ? `<details><summary class="bsmall">What the scanner read</summary><pre class="bimp__raw">${esc(rawText.slice(0, 4000))}</pre></details>` : ""}
      <div class="bbtns"><button class="bbtn bbtn--neon" type="button" id="impApply">Put this into ${mLabel(month, true)}'s plan</button><button class="bbtn" type="button" data-close2>Cancel</button></div>
    </div>`;
    const tbl = sheet.querySelector(".bimp__tbl");
    const sync = () => {
      tbl.querySelectorAll("tr[data-i]").forEach((tr) => {
        const r = rows[Number(tr.dataset.i)];
        r.use = tr.querySelector("[data-use]").checked;
        r.label = tr.querySelector("[data-label]").value.trim() || r.label;
        r.amount = Math.abs(parseAmount(tr.querySelector("[data-amt]").value) || 0);
        const v = tr.querySelector("[data-cat]").value;
        if (v === "in") { r.kind = "in"; r.cat = "in"; }
        else if (v.startsWith("new:")) { r.kind = "out"; r.cat = "new"; r.group = v.slice(4); }
        else { r.kind = "out"; r.cat = v; }
      });
      const income = sum(rows.filter((r) => r.use && r.kind === "in"), (r) => r.amount);
      const box = document.getElementById("impBreak");
      box.innerHTML = isPro() ? breakdownHtml(rows, income)
        : `<div class="bbreak bbreak--locked"><div class="bbreak__kpis"><div><span>Money in</span><b>${money(income)}</b></div><div><span>Planned out</span><b>${money(sum(rows.filter((r) => r.use && r.kind === "out"), (r) => r.amount))}</b></div></div>
          <p class="bsmall"><b>Full breakdown with Budget Plus:</b> how each group compares with recommended ranges, your biggest costs, and warnings about gaps, debt and missing savings. <button type="button" class="blink" data-upgrade="">See plans</button></p></div>`;
      document.getElementById("impExpected").closest("label").hidden = !income;
    };
    tbl.addEventListener("input", sync); tbl.addEventListener("change", sync); sync();
    const unmatched = () => rows.filter((r) => r.use && r.kind === "out" && r.cat === "new").slice(0, 60);
    if (window.XolveAI && unmatched().length) XolveAI.when((st) => {
      const p = document.getElementById("impAi"); if (!p) return;
      p.querySelector("span").textContent = `Sends only the names of these lines to ${XolveAI.who(st)}. Amounts stay here. ${XolveAI.care(st)}`;
      const b = p.querySelector("button"), note = p.querySelector("span"); p.hidden = false;
      b.addEventListener("click", async () => {
        sync(); const list = unmatched(); if (!list.length) { note.textContent = "Everything is matched ✓"; return; }
        b.disabled = true; note.textContent = "Matching…";
        try {
          const got = await aiSort(list.map((r) => r.label), "match"); let n = 0;
          list.forEach((r, i) => { if (!got[i]) return; const s = tbl.querySelector(`tr[data-i="${rows.indexOf(r)}"] [data-cat]`); s.value = got[i]; n++; });
          sync(); note.textContent = n ? `Matched ${n} of ${list.length} to your categories. Please check them.` : "None of these fit your categories, so they'll be added as new ones.";
        } catch (e) { note.textContent = e.message; } finally { b.disabled = false; }
      });
    });
    sheet.querySelector("[data-close]").addEventListener("click", () => sheet.close());
    sheet.querySelector("[data-close2]").addEventListener("click", () => sheet.close());
    document.getElementById("impApply").addEventListener("click", () => {
      sync();
      const use = rows.filter((r) => r.use && r.amount > 0);
      if (!use.length) return toast("Tick at least one line.");
      const p = planFor(month, true);
      if (document.getElementById("impReplace").checked) Object.keys(p).forEach((k) => delete p[k]);
      const added = {};
      let created = 0;
      use.filter((r) => r.kind === "out").forEach((r) => {
        let id = r.cat;
        if (id === "new") {
          const key = r.group + "|" + r.label.toLowerCase();
          if (!added[key]) {
            const existing = bookCats(S.book, true).find((c) => c.name.toLowerCase() === r.label.toLowerCase());
            if (existing) { existing.archived = false; added[key] = existing.id; }
            else { const c = { id: uid(), book: S.book, group: r.group || defaultGroup(), name: r.label, type: /rent|fee|saving|emergency|fund|tax|festiv|december/i.test(r.label) ? "pot" : "spend" }; S.cats.push(c); added[key] = c.id; created++; }
          }
          id = added[key];
        }
        p[id] = (added["sum" + id] ? num(p[id]) : 0) + Math.round(r.amount);
        added["sum" + id] = true;
      });
      const income = sum(use.filter((r) => r.kind === "in"), (r) => r.amount);
      if (income && document.getElementById("impExpected").checked) S.expected[S.book] = Math.round(income);
      save(); sheet.close(); sheet.classList.remove("sheet--wide"); view = "plan"; render(); hello("import", { scanned: !!scanned });
      toast(`Brought in ${use.length} line${use.length === 1 ? "" : "s"}${created ? `, with ${created} new categor${created === 1 ? "y" : "ies"}` : ""}.`);
    });
  }
  sheet.addEventListener("close", () => sheet.classList.remove("sheet--wide"));

  // ---------- export: Excel, Word, PDF, Google Sheets, Google Docs ----------
  function exportData() {
    const r = compute(month);
    const cats = bookCats();
    const groups = groupsOf(cats).map((g) => ({ name: g, cats: cats.filter((c) => c.group === g).map((c) => ({ name: c.name, type: c.type === "pot" ? "Pot" : c.type === "bill" ? "Bill" : "Spending", plan: r.rows[c.id].plan, spent: r.rows[c.id].spent, left: r.rows[c.id].avail })) }));
    const tx = bookTx().filter((t) => t.date.startsWith(month)).sort((a, b) => a.date.localeCompare(b.date));
    const catName = (id) => (S.cats.find((c) => c.id === id) || {}).name || "";
    return {
      title: `${book().name} budget · ${mLabel(month, true)}`, file: `xolve-budget-${book().name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${month}`,
      cur: cur(), groups, received: r.received, spent: r.spent, ready: r.ready, expected: S.expected[S.book] || 0,
      planned: sum(cats, (c) => r.rows[c.id].plan),
      tx: tx.map((t) => ({ date: t.date, kind: t.kind === "in" ? "Money in" : t.kind === "out" ? "Money out" : "Move", cat: t.kind === "out" ? catName(t.cat) : "", acct: t.acct + (t.to ? " → " + t.to : ""), note: t.note || "", amt: t.amt })),
    };
  }
  async function makeXlsx(d) {
    const XLSX = await needXlsx();
    const fmt = `"${SYM[d.cur] || ""}"#,##0`;
    const plan = [[d.title], [], ["Group", "Category", "Kind", "Planned", "Spent", "Left"]];
    d.groups.forEach((g) => g.cats.forEach((c) => plan.push([g.name, c.name, c.type, c.plan, c.spent, c.left])));
    plan.push([], ["", "Total", "", d.planned, d.spent, ""], ["", "Money in this month", "", d.received], ["", "Not planned yet", "", d.ready], ["", "Expected money in each month", "", d.expected], [], ["Made with the Xolve Budget Planner · xolve-it.pages.dev/budget"]);
    const ws = XLSX.utils.aoa_to_sheet(plan);
    ws["!cols"] = [{ wch: 22 }, { wch: 30 }, { wch: 10 }, { wch: 14 }, { wch: 14 }, { wch: 14 }];
    const range = XLSX.utils.decode_range(ws["!ref"]);
    for (let R = 3; R <= range.e.r; R++) for (let C = 3; C <= 5; C++) { const cell = ws[XLSX.utils.encode_cell({ r: R, c: C })]; if (cell && typeof cell.v === "number") cell.z = fmt; }
    const ent = XLSX.utils.aoa_to_sheet([["Date", "In or out", "Category", "Account", "Note", "Amount"], ...d.tx.map((t) => [t.date, t.kind, t.cat, t.acct, t.note, t.amt])]);
    ent["!cols"] = [{ wch: 12 }, { wch: 11 }, { wch: 26 }, { wch: 18 }, { wch: 30 }, { wch: 14 }];
    d.tx.forEach((_, i) => { const cell = ent[XLSX.utils.encode_cell({ r: i + 1, c: 5 })]; if (cell) cell.z = fmt; });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Plan");
    XLSX.utils.book_append_sheet(wb, ent, "Entries");
    return new Blob([XLSX.write(wb, { type: "array", bookType: "xlsx" })], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  }
  async function makeDocx(d) {
    const fflate = await needZip();
    const x = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    const m = (n) => money(n, d.cur);
    const run = (t, o = {}) => `<w:r><w:rPr>${o.b ? "<w:b/>" : ""}${o.sz ? `<w:sz w:val="${o.sz}"/>` : ""}${o.color ? `<w:color w:val="${o.color}"/>` : ""}</w:rPr><w:t xml:space="preserve">${x(t)}</w:t></w:r>`;
    const para = (t, o = {}) => `<w:p><w:pPr>${o.right ? '<w:jc w:val="right"/>' : ""}<w:spacing w:after="${o.after ?? 120}"/></w:pPr>${run(t, o)}</w:p>`;
    const cell = (t, o = {}) => `<w:tc><w:tcPr><w:tcW w:w="${o.w || 1800}" w:type="dxa"/>${o.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${o.fill}"/>` : ""}</w:tcPr>${para(t, { ...o, after: 0 })}</w:tc>`;
    const W = [3600, 1800, 1800, 1800];
    const rowsXml = [`<w:tr>${["Category", "Planned", "Spent", "Left"].map((h, i) => cell(h, { b: true, w: W[i], fill: "0A0A0A", color: "FFFFFF", right: i > 0 })).join("")}</w:tr>`];
    d.groups.forEach((g) => {
      rowsXml.push(`<w:tr>${cell(g.name.toUpperCase(), { b: true, w: W[0], fill: "F1F2F4", sz: 18 })}${cell(m(sum(g.cats, (c) => c.plan)), { b: true, w: W[1], fill: "F1F2F4", right: true })}${cell(m(sum(g.cats, (c) => c.spent)), { w: W[2], fill: "F1F2F4", right: true })}${cell("", { w: W[3], fill: "F1F2F4" })}</w:tr>`);
      g.cats.forEach((c) => rowsXml.push(`<w:tr>${cell(c.name + (c.type !== "Spending" ? ` (${c.type.toLowerCase()})` : ""), { w: W[0] })}${cell(m(c.plan), { w: W[1], right: true })}${cell(m(c.spent), { w: W[2], right: true })}${cell(m(c.left), { w: W[3], right: true, color: c.left < 0 ? "B42318" : undefined })}</w:tr>`));
    });
    rowsXml.push(`<w:tr>${cell("Total", { b: true, w: W[0] })}${cell(m(d.planned), { b: true, w: W[1], right: true })}${cell(m(d.spent), { b: true, w: W[2], right: true })}${cell("", { w: W[3] })}</w:tr>`);
    const border = '<w:top w:val="single" w:sz="4" w:color="D0D5DD"/><w:bottom w:val="single" w:sz="4" w:color="D0D5DD"/><w:insideH w:val="single" w:sz="4" w:color="E4E6EA"/>';
    const body = [para(d.title, { b: true, sz: 36, after: 80 }), para(`Money in this month: ${m(d.received)} · Planned: ${m(d.planned)} · Spent: ${m(d.spent)} · Not planned yet: ${m(d.ready)}`, { color: "5B6470", after: 240 }),
      `<w:tbl><w:tblPr><w:tblW w:w="9000" w:type="dxa"/><w:tblBorders>${border}</w:tblBorders><w:tblCellMar><w:top w:w="60" w:type="dxa"/><w:bottom w:w="60" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${W.map((w) => `<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid>${rowsXml.join("")}</w:tbl>`,
      para("", { after: 200 }), para("Made with the Xolve Budget Planner · xolve-it.pages.dev/budget", { color: "5B6470", sz: 16 })].join("");
    const enc = (s) => new TextEncoder().encode(s);
    const files = {
      "[Content_Types].xml": enc('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>'),
      "_rels/.rels": enc('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
      "word/_rels/document.xml.rels": enc('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'),
      "word/styles.xml": enc('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="21"/></w:rPr></w:rPrDefault></w:docDefaults></w:styles>'),
      "word/document.xml": enc(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`),
    };
    return new Blob([fflate.zipSync(files)], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
  }
  async function makePdf(d) {
    const jsPDF = await needJsPdf();
    const doc = new jsPDF({ unit: "pt", format: "a4" });
    const b64 = async (u) => { const buf = await (await fetch(u)).arrayBuffer(); let s = ""; const a = new Uint8Array(buf); for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return btoa(s); };
    doc.addFileToVFS("NotoSans-Regular.ttf", await b64(VENDOR + "fonts/NotoSans-Regular.ttf")); doc.addFont("NotoSans-Regular.ttf", "Noto", "normal");
    doc.addFileToVFS("NotoSans-Bold.ttf", await b64(VENDOR + "fonts/NotoSans-Bold.ttf")); doc.addFont("NotoSans-Bold.ttf", "Noto", "bold");
    const m = (n) => money(n, d.cur);
    const L = 48, R = 547;
    let y = 60;
    const page = () => { if (y > 780) { doc.addPage(); y = 60; } };
    doc.setFont("Noto", "bold"); doc.setFontSize(20); doc.text(d.title, L, y); y += 22;
    doc.setFont("Noto", "normal"); doc.setFontSize(10); doc.setTextColor(91, 100, 112);
    doc.text(`Money in this month ${m(d.received)}   ·   Planned ${m(d.planned)}   ·   Spent ${m(d.spent)}   ·   Not planned yet ${m(d.ready)}`, L, y); y += 26;
    const cols = [[L, "Category", "left"], [370, "Planned", "right"], [455, "Spent", "right"], [R, "Left", "right"]];
    const row = (vals, o = {}) => {
      page();
      if (o.fill) { doc.setFillColor(...o.fill); doc.rect(L - 6, y - 12, R - L + 12, 18, "F"); }
      doc.setFont("Noto", o.bold ? "bold" : "normal"); doc.setFontSize(o.size || 10); doc.setTextColor(...(o.color || [10, 10, 10]));
      vals.forEach((v, i) => { if (v === "") return; if (o.red && i === 3) doc.setTextColor(180, 35, 24); doc.text(String(v), cols[i][0], y, { align: cols[i][2] }); });
      y += 18;
    };
    row(cols.map((c) => c[1]), { bold: true, fill: [10, 10, 10], color: [255, 255, 255] });
    d.groups.forEach((g) => {
      row([g.name.toUpperCase(), m(sum(g.cats, (c) => c.plan)), m(sum(g.cats, (c) => c.spent)), ""], { bold: true, fill: [241, 242, 244], size: 9 });
      g.cats.forEach((c) => row([c.name + (c.type !== "Spending" ? ` (${c.type.toLowerCase()})` : ""), m(c.plan), m(c.spent), m(c.left)], { red: c.left < 0 }));
    });
    doc.setDrawColor(10, 10, 10); doc.line(L - 6, y - 12, R + 6, y - 12);
    row(["Total", m(d.planned), m(d.spent), ""], { bold: true });
    if (d.tx.length) {
      y += 16; page(); doc.setFont("Noto", "bold"); doc.setFontSize(13); doc.setTextColor(10, 10, 10); doc.text("Entries this month", L, y); y += 20;
      d.tx.slice(0, 300).forEach((t) => { page(); doc.setFont("Noto", "normal"); doc.setFontSize(9); doc.setTextColor(10, 10, 10);
        doc.text(t.date, L, y); doc.text((t.kind === "Money in" ? "In · " : "") + (t.cat || t.note || t.kind).slice(0, 40), L + 70, y); doc.text(t.acct.slice(0, 22), 330, y); doc.text((t.kind === "Money out" ? "−" : "") + m(t.amt), R, y, { align: "right" }); y += 15; });
    }
    const pages = doc.getNumberOfPages();
    for (let i = 1; i <= pages; i++) { doc.setPage(i); doc.setFont("Noto", "normal"); doc.setFontSize(8); doc.setTextColor(140, 146, 156); doc.text(`Made with the Xolve Budget Planner · xolve-it.pages.dev/budget · page ${i} of ${pages}`, L, 815); }
    return doc.output("blob");
  }

  // Google Sheets / Docs: upload to the person's Google Drive (they pick the account; we only get access to files we create).
  let gToken = null;
  function googleToken() {
    if (gToken && gToken.exp > Date.now()) return Promise.resolve(gToken.token);
    return loadScript("https://accounts.google.com/gsi/client").then(() => new Promise((ok, fail) => {
      const client = window.google.accounts.oauth2.initTokenClient({
        client_id: GOOGLE_CLIENT, scope: "https://www.googleapis.com/auth/drive.file",
        callback: (r) => { if (r.error || !r.access_token) return fail(new Error("Google didn't give access, so nothing was saved.")); gToken = { token: r.access_token, exp: Date.now() + (r.expires_in - 60) * 1000 }; ok(r.access_token); },
        error_callback: () => fail(new Error("The Google window was closed, so nothing was saved.")),
      });
      client.requestAccessToken();
    }));
  }
  const driveOn = () => !IS_DESKTOP && GOOGLE_DRIVE_READY;
  async function toGoogle(kind, d) {
    // Ask Google first, straight from the click: browsers block the permission window if it opens after slow work.
    const tokenP = driveOn() ? googleToken() : null;
    const blob = kind === "sheets" ? await makeXlsx(d) : await makeDocx(d);
    if (!tokenP) {
      download(blob, d.file + (kind === "sheets" ? ".xlsx" : ".docx"));
      const url = kind === "sheets" ? "https://docs.google.com/spreadsheets/u/0/?ftv=1" : "https://docs.google.com/document/u/0/?ftv=1";
      if (IS_DESKTOP) openSite(url);
      return { manual: url };
    }
    const token = await tokenP;
    const meta = { name: d.title, mimeType: kind === "sheets" ? "application/vnd.google-apps.spreadsheet" : "application/vnd.google-apps.document" };
    const form = new FormData();
    form.append("metadata", new Blob([JSON.stringify(meta)], { type: "application/json" }));
    form.append("file", blob);
    const r = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink", { method: "POST", headers: { Authorization: "Bearer " + token }, body: form });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.webViewLink) {
      download(blob, d.file + (kind === "sheets" ? ".xlsx" : ".docx"));
      throw new Error(`Google Drive didn't accept it (${(j.error && j.error.message) || r.status}), so we saved the file instead: upload it to Google ${kind === "sheets" ? "Sheets" : "Docs"}.`);
    }
    return j.webViewLink;
  }

  function openExport() {
    sheet.innerHTML = `<div class="sheet__in">
      <div class="sheet__top"><h2 id="sheetTitle">Download or share this budget</h2><button class="sheet__x" type="button" data-close aria-label="Close">×</button></div>
      <p class="bmuted">${esc(book().name)} budget for <b>${mLabel(month, true)}</b>: your plan, what you've spent and this month's entries. Change the month on the main screen to export another.</p>
      <div class="bexp">
        <button type="button" class="bexp__btn" data-exp="xlsx"><b>Excel</b><span>.xlsx: opens in Excel, Google Sheets and Numbers</span></button>
        <button type="button" class="bexp__btn" data-exp="docx"><b>Word</b><span>.docx: a tidy one-page report</span></button>
        <button type="button" class="bexp__btn" data-exp="pdf"><b>PDF</b><span>To print, or send to a bank or partner</span></button>
        <button type="button" class="bexp__btn" data-exp="sheets"><b>Google Sheets</b><span>${!driveOn() ? "Saves a file you upload to Google Sheets" : "Creates it in your Google Drive"}</span></button>
        <button type="button" class="bexp__btn" data-exp="gdocs"><b>Google Docs</b><span>${!driveOn() ? "Saves a file you upload to Google Docs" : "Creates it in your Google Drive"}</span></button>
      </div>
      <p class="bsmall bmuted">Excel and Word files you export can be brought back in later with “Bring in a budget”. For a full copy of everything, use Download backup in Settings.</p>
      <div id="expStatus" class="bimp__status" hidden></div></div>`;
    sheet.querySelector("[data-close]").addEventListener("click", () => sheet.close());
    if (driveOn()) loadScript("https://accounts.google.com/gsi/client").catch(() => {});   // ready before the click
    const st = (html) => { const el = document.getElementById("expStatus"); el.hidden = false; el.innerHTML = html; };
    sheet.querySelectorAll("[data-exp]").forEach((b) => b.addEventListener("click", async () => {
      const kind = b.dataset.exp, d = exportData();
      b.disabled = true; st(`<p>Making your ${b.querySelector("b").textContent} file…</p>`);
      try {
        if (kind === "xlsx") download(await makeXlsx(d), d.file + ".xlsx");
        else if (kind === "docx") download(await makeDocx(d), d.file + ".docx");
        else if (kind === "pdf") download(await makePdf(d), d.file + ".pdf");
        else {
          const link = await toGoogle(kind === "sheets" ? "sheets" : "docs", d);
          const app = kind === "sheets" ? "Sheets" : "Docs";
          if (link && link.manual) {
            st(`<p><b>Saved as ${kind === "sheets" ? "an Excel" : "a Word"} file.</b> To open it in Google ${app}:</p><ol class="bsmall"><li>${IS_DESKTOP ? `Google ${app} has opened in your browser.` : `<a href="${link.manual}" target="_blank" rel="noopener"><b>Open Google ${app} →</b></a>`}</li><li>Click the folder icon (Open a file picker), then <b>Upload</b>.</li><li>Pick the file you just saved. Google turns it into a ${kind === "sheets" ? "Sheet" : "Doc"} you can edit and share.</li></ol>`);
            hello("export", { kind }); b.disabled = false; return;
          }
          if (link) { st(`<p>Saved to your Google Drive. <a href="${esc(link)}" target="_blank" rel="noopener"><b>Open it in Google ${kind === "sheets" ? "Sheets" : "Docs"} →</b></a></p>`); hello("export", { kind }); b.disabled = false; return; }
        }
        st("<p>Done. Check your downloads.</p>"); hello("export", { kind });
      } catch (err) { st(`<p>${esc(err.message || "That didn't work. Please try again.")}</p>`); }
      b.disabled = false;
    }));
    sheet.showModal();
  }

  // ---------- Sections, Home and the tour (plain words, one clear next step) ----------
  // [id, icon, short label, page title, what this page is for]
  const PAGES = [
    ["home", "🏠", "Home", "Your money at a glance", "How your month is going, and what to do next."],
    ["plan", "📝", "Plan", "Plan this month", "Decide how much each thing gets this month. Type an amount next to each one."],
    ["track", "🧾", "Money in & out", "Money in and out", "Everything that came in or went out this month. Tap a line to change it."],
    ["pots", "🏺", "Savings pots", "Savings pots", "Put a little aside each month for big costs like rent, school fees and December."],
    ["insights", "📊", "Where it went", "Where your money went", "See what you spent on, compared with your plan and past months."],
    ["advice", "💡", "Money guide", "Money guide", "See how your plan compares with good money habits, with tips you can apply."],
    ["calc", "🧮", "Calculators", "Calculators", "An everyday calculator, plus ready-made ones for savings goals, loans, take-home pay and more."],
    ["cashflow", "💧", "Cash flow", "Cash flow", "Money in and out month by month: the last 3 months, this month and the next 3."],
    ["forecast", "🔭", "Look ahead", "Look further ahead", "Up to 3 years ahead, in a good year and a tough one. Part of Budget Plus."],
    ["settings", "⚙️", "Settings", "Settings and backup", "Make the planner yours: the money you started with, your categories, backups and your account."],
  ];
  const HELP = {
    home: ["Record money each time it comes in or goes out (the green + button).", "Plan how much each thing gets this month (Plan).", "Come back here to see how much you can spend each day and what needs attention."],
    plan: ["Each line is something you spend on. Type how much it gets this month in the box.", "Keep going until “Not planned yet” at the top shows ₦0. That means every ₦aira has a job.", "“Left” shows what's still there to spend. Green bars are fine, orange is nearly used up, red is over.", "Money you don't use in a line rolls into next month."],
    track: ["Tap the green + button to add money that came in or went out.", "Pick what it was for, so your plan stays up to date.", "Tap any line to change or delete it."],
    pots: ["A pot is money you put aside for a big cost later, like rent or school fees.", "Give a pot a target and a date, and we'll show how much to put in each month.", "Plan that amount on the Plan page and leave it in the pot."],
    insights: ["The bars compare what you planned with what you spent.", "Look for red lines: those are where money went over.", "Change the month at the top to look back."],
    advice: ["The guide compares your plan with ranges that work for most people.", "Green means you're in a healthy range. Orange means take a look.", "With Budget Plus, answer a few questions for a plan made just for you."],
    calc: ["For quick sums, tap the 🧮 button in the corner on any page. It has Standard and Scientific modes, and can put the answer straight into the box you were typing in.", "Or pick a ready-made calculator below and type your numbers. The answer updates as you type.", "Some answers have a button to put them straight into your budget.", "Your numbers are remembered on this device."],
    cashflow: ["Each column is a month: what you had at the start, what came in, what went out, and what was left.", "The last three columns are a forecast from your expected money in and your plan.", "Green bars are months you kept money; red bars are months more went out than came in."],
    forecast: ["This guesses your money for the next 12 months from what you've recorded and planned.", "The good and tough lines show what happens if income goes up or down.", "Change the guesses in “Your assumptions”."],
    settings: ["To change the money you started with, what you expect each month or where you keep money, edit “Your budget basics” and press Save changes. A green ✓ tells you it worked.", "Rename, hide or add categories under Categories.", "Download a backup now and then, so you never lose your budget.", "You can keep a personal and a business budget side by side."],
  };
  const pageOf = (id) => PAGES.find((p) => p[0] === id) || PAGES[0];
  const greet = () => { const h = new Date().getHours(); return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening"; };
  const word = () => (cur() === "NGN" ? "₦aira" : "penny");

  function pageHead(id) {
    let [, icon, , title, about] = pageOf(id);
    let help = HELP[id] || [];
    if (id === "plan" && S && splitOf()) {
      title = "Your split";
      about = "Your income is shared out for you by percentage. Just record what you spend.";
      help = ["Your income is split between your categories: food, transport, rent, savings, fun and your goals. Each one gets its % every month, by itself.", "Each time you spend, tap + Add money and pick what it was for. “Left” shows what's still there.", "Want something different? Tap Change my split, then slide or type an amount. Tap Change my goals there to go gentler or harder on any goal.", "Money you don't use in a category rolls into next month. The health check shows how your split compares with common money rules.", "Prefer to type an amount for every line? Switch to Detailed planning at the bottom of the split, or in Settings."];
    }
    return `<header class="bpage">
      ${id !== "home" ? `<button type="button" class="bpage__back" data-view="home">← Home</button>` : ""}
      <h2 class="bpage__t"><span aria-hidden="true">${icon}</span> ${esc(title)}</h2>
      <p class="bpage__d">${esc(hasPlus(book().kind) ? about.replace(" Part of Budget Plus.", " ✦ Included in your plan.") : about)}</p>
      ${PAGE_GUIDE[id] ? `<button type="button" class="bbtn bbtn--sm bpage__show" data-guide="${id}"><span aria-hidden="true">👉</span> Show me on this page</button>` : ""}
      ${help.length ? `<details class="bhelp"><summary>How does this page work?</summary><ol>${help.map((h) => `<li>${esc(h).replace(/₦0/g, money(0)).replace(/every naira/g, "every " + word())}</li>`).join("")}</ol></details>` : ""}
    </header>`;
  }

  function todoList(r, isNow) {
    const cats = bookCats();
    const out = [];
    if (!bookTx().some((t) => t.date.startsWith(month)) && isNow) out.push(["➕", "Record your first money in or out this month", "Do it each time money comes in or goes out. It takes seconds.", "add", "Add money"]);
    if (r.ready < 0) out.push(["⚠️", `You've planned ${money(-r.ready)} more than you have`, "Lower some amounts on your plan until “Not planned yet” is back to zero.", "go:plan", "Fix my plan"]);
    else if (r.ready > 0) out.push(["📝", `${money(r.ready)} doesn't have a job yet`, "Give it a job on your plan: a need, a bill, savings or something fun.", "go:plan", "Plan it"]);
    const over = cats.filter((c) => r.rows[c.id] && r.rows[c.id].avail < 0).sort((a, b) => r.rows[a.id].avail - r.rows[b.id].avail);
    if (over.length) out.push(["🔴", `${esc(over[0].name)} went over by ${money(-r.rows[over[0].id].avail)}${over.length > 1 ? ` (and ${over.length - 1} more)` : ""}`, splitOf() ? "Go easy there for the rest of the month, or give it a bigger share of your split." : "Move money from another line on your plan to cover it.", "go:plan", splitOf() ? "See my split" : "Cover it"]);
    if (r.uncategorised > 0) out.push(["🏷️", `${money(r.uncategorised)} of spending has no category`, "Say what it was for, so your plan stays right.", "go:track", "Sort it"]);
    const behind = cats.filter((c) => c.type === "pot").map((c) => [c, potNeed(c, r.rows[c.id], month)]).filter(([c, p]) => p && p.monthly && r.rows[c.id].plan + 100 < p.monthly);
    if (behind.length && !splitOf()) out.push(["🏺", `${behind.length} savings pot${behind.length === 1 ? " needs" : "s need"} more this month`, `${esc(behind[0][0].name)} needs ${money(behind[0][1].monthly)} a month to be ready on time.`, "go:plan", "Plan it"]);
    const sp2 = splitOf();
    if (isNow && sp2 && sp2.v === 2 && monthDiff(sp2.stepAt || sp2.since, thisMonth()) >= 3 && stepUpPair()) { const [f, t] = stepUpPair(); out.push(["🪜", "Ready to save 1% more?", `It's been 3 months. We'd move 1% from ${esc(f.name)} to ${esc(t.name)}. Small steps are the ones that last.`, "stepup", "Yes, 1% more"]); }
    const left = ACCOUNT && planOf() !== "free" && ACCOUNT.planUntil && !ACCOUNT.planCancelled ? Math.round((new Date(ACCOUNT.planUntil + "T23:59") - Date.now()) / 864e5) : 99;
    if (left <= 7) out.unshift(["✨", `Your ${esc(PLAN_NAMES[planOf()])} ends ${left <= 0 ? "today" : left === 1 ? "tomorrow" : "in " + left + " days"}`, "Renew in a minute with your card, a transfer or USSD, and keep everything unlocked.", "renew", "Renew"]);
    if (syncOn()) { /* backed up automatically */ }
    else if (!S.backupAt || Date.now() - S.backupAt > 30 * 864e5) out.push(["☁️", "Open your budget on any device", "Turn on Backup and sync. It's free, and a lost phone never costs you your records.", "sync", "Turn it on"]);
    return out.slice(0, 4);
  }

  function viewHome(el) {
    const r = compute(month);
    const cats = bookCats();
    const isNow = month === thisMonth();
    const daysLeft = isNow ? daysIn(month) - Number(todayStr().slice(8)) + 1 : 0;
    const flexible = sum(cats.filter((c) => c.type === "spend"), (c) => Math.max(0, r.rows[c.id].avail));
    const perDay = flexible / Math.max(1, daysLeft);
    const todo = todoList(r, isNow);
    const sp = splitOf();
    const fresh = isNow && sp && S.justSet === "split" && !bookTx().some((t) => t.kind === "out");
    const big = fresh
      ? `<p class="bbig__k">You're set ✓</p><p class="bbig__v">Just record money as you spend it</p><p class="bbig__s">Your ${money(splitBase(month))} is already split: ${SECS[bookKind()].map(([k, n]) => [n, sum(sp.lines.filter((l) => secOf(l) === k), (l) => l.pct)]).filter((x) => x[1] > 0).map(([n, p]) => `${n} ${pctText(p)}`).join(" · ")}.</p><button type="button" class="bbtn bbtn--neon bbig__btn" data-do="add">+ Record spending</button> <button type="button" class="blink bbig__more" data-view="plan">See my plan</button>`
      : !isNow
      ? `<p class="bbig__k">${mLabel(month, true)}</p><p class="bbig__v">${money(r.spent)} went out</p><p class="bbig__s">and ${money(r.received)} came in. <button type="button" class="blink" data-month-now>Back to this month</button></p>`
      : !sum(cats, (c) => r.rows[c.id].plan) && r.ready >= 0
        ? `<p class="bbig__k">Let's get you started</p><p class="bbig__v">Let us split it for you</p><p class="bbig__s">You have ${money(r.ready)} to work with. One tap shares it between needs, wants and savings, then this page shows what you can safely spend each day.</p><button type="button" class="bbtn bbtn--neon bbig__btn" data-do="go:plan">⚡ Split it for me</button>`
      : r.ready < 0
        ? `<p class="bbig__k">Careful</p><p class="bbig__v">Your plan is ${money(-r.ready)} more than you have</p><p class="bbig__s">Lower some amounts on your plan so it matches the money you really have.</p>`
        : `<p class="bbig__k">You can spend about</p><p class="bbig__v">${money(perDay)} a day</p><p class="bbig__s">for the next ${daysLeft} day${daysLeft === 1 ? "" : "s"} on everyday things (food, transport, fun) and stay within your plan.</p>`;
    const TASKS = [
      ["add", "➕", "Add money in or out", "Each time you're paid or you spend", true],
      ["go:plan", "📝", sp ? "My split" : "Plan this month", sp ? "How your money is shared out" : "Decide how much each thing gets"],
      ["go:track", "🧾", "See money in & out", "Everything recorded this month"],
      ["go:pots", "🏺", "Savings pots", "Rent, school fees, emergencies"],
      ...(book().kind === "business" ? [["invoices", "📄", "Invoices and receipts", "Send one on WhatsApp, see who owes you"]] : []),
      ["go:insights", "📊", "Where did my money go?", "Spending compared with your plan"],
      ["go:advice", "💡", "Money guide", "Is my plan healthy? Tips to apply"],
      ["go:calc", "🧮", "Calculators", "Loans, savings goals, take-home pay…"],
      ["go:cashflow", "💧", "Cash flow", "Month by month, and the next 3 months"],
      ["go:forecast", "🔭", "Look further ahead", hasPlus(book().kind) ? "Your next 12, 24 or 36 months" : "Up to 3 years, with Budget Plus"],
      ["statement", "🏦", "Bring in a bank statement", "GTBank, Opay, Kuda and more: fills in your spending"],
      ["import", "📥", "Bring in a budget I have", "From Excel, Word, PDF, Google or paper"],
      ["export", "📤", "Download or share", "Excel, Word, PDF, Google Sheets or Docs"],
      ["go:settings", "⚙️", "Settings and backup", "Categories, backup, your account"],
      ["guide", "🎓", "Beginner's guide", "New to this? Start here. Money words made simple"],
    ];
    el.innerHTML = `
      <div class="bhome__hi"><h2>${greet()}, ${esc(firstName())} 👋</h2><p>Here's your ${esc(/^(personal|business)$/i.test(book().name) ? book().name.toLowerCase() : book().name)} money for <b>${mLabel(month, true)}</b>.</p>${isMember() ? `<button type="button" class="bmemline" data-member><span class="bmemline__t">✦ ${esc(PLAN_NAMES[planOf()])}</span><span>${syncLine()}</span></button>` : ""}</div>
      ${S.uxSeen ? "" : `<div class="bnew" role="note"><span aria-hidden="true">✨</span><p><b>New: we'll show you how.</b> Every page can now point at the buttons and tell you what to do.</p><button type="button" class="bbtn bbtn--sm bbtn--ink" data-tour>Show me around (1 min)</button><button type="button" class="bnew__x" data-ux-ok aria-label="Hide this">×</button></div>`}
      ${isNow && !sp && !S.demo && !(S.splitNo || {})[S.book] ? `<section class="bsplitlead bsplitlead--home">
        <div><p class="kicker">New</p><h3>Let us split your money for you</h3><p>Tell us your goals and we'll share your income between needs, wants, savings and investments, every month. Then just record what you spend.</p></div>
        <div class="bsplitlead__btns"><button type="button" class="bbtn bbtn--neon bbtn--lg" data-split-setup>Set up my split (1 min) →</button>
        <p><button type="button" class="blink" data-split-no>Keep planning line by line</button> · <button type="button" class="blink" data-fresh>Start a fresh budget</button></p></div>
      </section>` : ""}
      ${isNow ? startSteps(r) : ""}
      <section class="bbig ${r.ready < 0 && isNow ? "bbig--bad" : ""} ${fresh ? "bbig--set" : ""}" aria-label="Today" data-tier="${isMember() ? esc(PLAN_NAMES[planOf()]) : ""}">${big}</section>
      <div class="bthree">
        <button type="button" data-came-in><span>💰 Came in this month</span><b>${money(r.received)}</b><small>${incomeNote(r)}</small><i class="bthree__go">See or change ›</i></button>
        <button type="button" data-view="track"><span>🛒 Went out this month</span><b>${money(r.spent)}</b><small>Everything you recorded spending</small><i class="bthree__go">See or change ›</i></button>
        <button type="button" data-view="plan" class="${r.ready > 0 ? "is-warn" : r.ready < 0 ? "is-bad" : "is-go"}"><span>📝 Not planned yet</span><b>${money(r.ready)}</b><small>${r.ready === 0 ? `Every ${word()} has a job ✓` : r.ready > 0 ? "Money with no job yet" : "Planned more than you have"}</small><i class="bthree__go">${r.ready > 0 ? "Plan it ›" : "Open my plan ›"}</i></button>
      </div>
      <section class="bsec"><h3>What needs your attention</h3>
        ${todo.length ? `<ul class="btodo">${todo.map(([ic, t, s, act, btn]) => `<li><span class="btodo__i" aria-hidden="true">${ic}</span><div><b>${t}</b><small>${s}</small></div><button type="button" class="bbtn bbtn--sm bbtn--ink" data-do="${act}">${btn}</button></li>`).join("")}</ul>`
          : `<p class="bok">✅ All good. Keep recording money as it comes and goes.</p>`}
      </section>
      ${isNow && !fresh ? invoiceCard() + taxCard("home") : ""}
      ${isMember() ? `<section class="bsec"><h3>Your ${planShort()} tools</h3>${memberToolsHtml()}</section>` : ""}
      ${isFree() ? plusNudge("home", "Get more from your budget", `See up to 3 years ahead, keep as many budgets as you like and get your own money plan${plusPerDay() ? `, for about ${plusPerDay()} a day` : ""}.`, "See Budget Plus") : ""}
      <section class="bsec"><h3>What would you like to do?</h3>
        <div class="btasks">${TASKS.filter((x) => !(isMember() && x[0] === "go:forecast")).map(([act, ic, t, s, main]) => `<button type="button" class="btask ${main ? "btask--main" : ""}" data-do="${act}"><span class="btask__i" aria-hidden="true">${ic}</span><b>${t}</b><small>${s}</small></button>`).join("")}</div>
      </section>
      <p class="bhome__foot"><button type="button" class="blink" data-guidebook="top">New to budgeting? Open the beginner's guide</button> · Your figures stay on this device. <a href="/budget/privacy/">Privacy</a></p>`;
  }

  function doAction(act) {
    if (act === "add") return openAdd();
    if (act === "stepup") return stepUp();
    if (act === "guide") return openGuide();
    if (act === "show-add") return coach([{ v: "home", s: ADD_BTN, ic: "➕", t: "Tap this button", b: "Then type the amount, tap what it was for, and press <b>Save</b>. Try it with the last thing you bought." }], { last: "Let me try", onDone: () => openAdd() });
    if (act === "show-backup") return coach([{ v: "settings", s: ".bset__card:has(#s-safe)", ic: "💾", t: "Download a copy here", b: "Keep the file somewhere safe: your email, a flash drive or Google Drive. If you ever need it, <b>Restore</b> puts everything back." }], { last: "Got it ✓" });
    if (act === "show-left") { S.sawLeft = 1; save(); return coach([
      { v: "plan", s: ".bsimple .bgrp, #planGroups", ic: "👀", t: "Find the word “left”", b: "It's what you can still spend on each thing this month. Look here before you buy, not after." },
      { v: "plan", s: ".bhero .bstat--ink", ic: "📆", t: "Or just use this number", b: "Stay under it each day and your plan holds." }], { onDone: () => { view = "home"; render(); }, last: "Got it ✓" }); }
    if (act === "taxpot") return openTaxPot();
    if (act === "invoices" || act === "invoice-new") return goInvoices(act === "invoice-new");
    if (act === "add-in") return openAdd(null, { kind: "in" });
    if (act === "import") { if (S.demo) return toast("Start your own budget first, then bring yours in."); return openImport(); }
    if (act === "export") return openExport();
    if (act === "statement") return openStatement();
    if (act === "renew") return upgrade(planOf());
    if (act === "sync") return openSync();
    if (act.startsWith("go:")) { view = act.slice(3); render(); window.scrollTo({ top: app.offsetTop - 80 }); }
  }

  function signOut() {
    if (S) savePlace(); else saveSetup();
    if (syncOn() && SY.dirty) { clearTimeout(syncTimer); pushSync(); }   // send the last changes to their backup
    try { localStorage.removeItem(ACCOUNT_KEY); } catch (e2) { /* blocked */ }
    ACCOUNT = null; FOUND = null; if (sheet.open) sheet.close(); render(); window.scrollTo({ top: 0 }); toast("You're signed out. Everything is kept for when you're back 👋");
  }
  // ----- Your budgets: open, add, rename, delete -----
  // Free accounts keep up to 3; any paid plan has no limit. If a plan ends, every budget stays: only adding more stops.
  const FREE_BOOKS = 3;
  const canAddBook = () => planOf() !== "free" || S.books.length < FREE_BOOKS;
  const BOOK_ICON = { personal: "🏠", business: "🏪" };
  function openBudgets(state = {}) {
    if (!S || S.demo) return toast("Start your own budget first, then add more.");
    at("budgets", () => openBudgets());
    sheet.classList.remove("sheet--wide");
    const count = (b) => bookTx(b.id).filter((t) => !t.start).length;
    const li = (b) => {
      if (state.ren === b.id) return `<li class="is-edit"><form data-bk-form="${b.id}"><label class="bf">New name<input name="n" value="${esc(b.name)}" maxlength="40" required autocomplete="off"></label><div class="bbtns"><button class="bbtn bbtn--sm bbtn--neon" type="submit">Save</button><button class="bbtn bbtn--sm" type="button" data-bk="back">Cancel</button></div></form></li>`;
      if (state.del === b.id) return `<li class="is-edit"><p><b>Delete “${esc(b.name)}”?</b> ${count(b) ? `Its plan and ${count(b)} ${count(b) === 1 ? "entry" : "entries"} go for good` : "Its plan goes for good"}${syncOn() ? ", here and in your backup" : ""}. Your other budgets aren't touched.</p><div class="bbtns"><button class="bbtn bbtn--sm bbtn--bad" type="button" data-bk="gone" data-id="${b.id}">Yes, delete it</button><button class="bbtn bbtn--sm bbtn--ink" type="button" data-bk="back">Keep it</button></div></li>`;
      return `<li><button type="button" class="bbk__open" data-bk="open" data-id="${b.id}"><span aria-hidden="true">${BOOK_ICON[b.kind]}</span><span><b>${esc(b.name)}</b><small>${b.kind === "business" ? "Business" : "Personal"} · ${b.id === S.book ? "open now" : count(b) + (count(b) === 1 ? " entry" : " entries")}</small></span></button>
        <span class="bbk__a"><button type="button" class="blink" data-bk="ren" data-id="${b.id}" aria-label="Rename ${esc(b.name)}">Rename</button>${S.books.length > 1 ? `<button type="button" class="blink" data-bk="del" data-id="${b.id}" aria-label="Delete ${esc(b.name)}">Delete</button>` : ""}</span></li>`;
    };
    sheet.innerHTML = `<div class="sheet__in bbk">${sheetTop("🗂️ Your budgets")}
      <p class="bmuted">Each one has its own name, plan and records. Tap one to open it.</p>
      <ul class="bbk__list">${S.books.map(li).join("")}</ul>
      ${canAddBook() ? `<div class="bbtns"><button class="bbtn bbtn--neon" type="button" data-bk="new">＋ Add a budget</button></div>` : ""}
      ${planOf() !== "free" ? "" : canAddBook() ? `<p class="bsmall bmuted">${S.books.length} of your ${FREE_BOOKS} free budgets used.</p>` : `<div class="bnudge"><span class="bnudge__i" aria-hidden="true">✨</span><div><b>${S.books.length > FREE_BOOKS ? `Free accounts can add up to ${FREE_BOOKS} budgets` : `That's all ${FREE_BOOKS} of your free budgets`}</b><small>With Budget Plus you can keep as many as you like.${S.books.length > FREE_BOOKS ? " The ones you have stay yours." : ""}</small></div><button type="button" class="bbtn bbtn--sm bbtn--neon" data-plus="budgets">See Budget Plus</button></div>`}
    </div>`;
    const root = sheet.firstElementChild;
    root.addEventListener("click", (e) => {
      const b = e.target.closest("[data-bk]"); if (!b) return;
      const id = b.dataset.id, k = b.dataset.bk;
      if (k === "new") return openNewBudget();
      if (k === "back") return openBudgets();
      if (k === "ren") return openBudgets({ ren: id });
      if (k === "del") return openBudgets({ del: id });
      if (k === "open") { S.book = id; if (NB) view = "home"; save(); sheet.close(); render(); return toast(`${book().name} is open.`); }
      if (k === "gone") { const n = (S.books.find((x) => x.id === id) || {}).name; removeBook(id); save(); render(); openBudgets(); toast(`“${n}” was deleted.`); }
    });
    const f = root.querySelector("[data-bk-form]");
    if (f) f.addEventListener("submit", (e) => {
      e.preventDefault(); const n = f.n.value.trim(); if (!n) return f.n.focus();
      const b = S.books.find((x) => x.id === f.dataset.bkForm); b.name = n.slice(0, 40); save(); render(); openBudgets(); toast(`✓ Now called “${b.name}”.`);
    });
    showSheet();
    if (f) { f.n.focus(); f.n.select(); }
  }
  function removeBook(id) {
    if (S.books.length < 2) return;
    S.books = S.books.filter((b) => b.id !== id);
    S.cats = S.cats.filter((c) => c.book !== id);
    S.tx = S.tx.filter((t) => t.book !== id);
    S.tx.forEach((t) => { if (t.link && t.link.book === id) delete t.link; });
    ["plans", "expected", "regular", "forecast", "split", "splitNo", "advice"].forEach((k) => { if (S[k]) delete S[k][id]; });
    if (S.book === id) S.book = S.books[0].id;
  }
  // Another budget is set up the way the first one was: income, about you, goals, your split.
  function beginNewBudget() { NB = { book: S.book }; view = "newbudget"; startShown = 0; loadSetup(); START.currency = cur(); if (START.who === "both") START.who = "personal"; }
  function dropNewBook() { NB = null; try { localStorage.removeItem(NEWBOOK_KEY); } catch (e) { /* storage blocked */ } Object.assign(START, START_NEW()); }
  function openNewBudget() {
    if (!canAddBook()) return openBudgets();
    if (sheet.open) sheet.close();
    beginNewBudget(); savePlace(); render(); window.scrollTo({ top: app.offsetTop - 80 });
    const n = app.querySelector("#startForm [name=n]"); if (n && !n.value) n.focus({ preventScroll: true });
  }

  // ----- Your profile: photo, details, and everything account-related in one place -----
  function openProfile() {
    const a = ACCOUNT; if (!a) return;
    const ph = photo();
    const contact = [a.email ? esc(a.email) + (a.emailVerified ? ' <span class="bok" title="Confirmed">✓</span>' : "") : "", esc(a.phone)].filter(Boolean).join(" · ");
    const free = planOf() === "free";
    at("profile", openProfile);
    const row = (attr, ic, t, sub, extra = "") => `<li><button type="button" ${attr} class="${extra}"><span class="bprof__i" aria-hidden="true">${ic}</span><span class="bprof__t"><b>${t}</b>${sub ? `<small>${sub}</small>` : ""}</span><span class="bprof__go" aria-hidden="true">›</span></button></li>`;
    sheet.innerHTML = `<div class="sheet__in bprof">
      ${sheetTop("Your profile")}
      <div class="bprof__me">
        <label class="bprof__pic" title="Change your photo">${avatar(96, "bav--lg")}<span class="bprof__cam" aria-hidden="true">📷</span><input type="file" accept="image/*" id="photoIn" hidden><span class="sr-only">Change your photo</span></label>
        <div class="bprof__who"><b>${esc(a.name || a.username)}</b><span>@${esc(a.username)}</span><small>${contact}</small>
          <span class="bprof__plan ${free ? "" : "is-plus"}">${esc(PLAN_NAMES[planOf()])}${!free && a.planUntil ? ` · until ${esc(a.planUntil)}` : ""}</span></div>
      </div>
      <div class="bprof__photo">
        <label class="bbtn bbtn--sm bbtn--ink">📷 ${ph ? "Change photo" : "Add a photo"}<input type="file" accept="image/*" id="photoIn2" hidden></label>
        ${ph ? `<button type="button" class="bbtn bbtn--sm" id="photoDel">Remove photo</button>` : ""}
        <small>Your photo stays on this device. It's never uploaded.</small>
      </div>
      <ul class="bprof__menu">
        ${row('data-p="plan"', "💳", "My plan and payments", free ? "You're on Free. See plans, or what you've paid for" : a.planCancelled ? `Cancelled. Ends ${esc(niceDate(a.planUntil))}` : "Add time, move up, cancel, see your payments")}
        ${free ? row('data-p="plus"', "✨", "See Budget Plus", "Look 3 years ahead, your own money plan, no limit on budgets") : !S ? "" : row('data-p="member"', "✦", `My ${planShort()} tools`, "Everything your plan switches on")}
        ${!S || S.demo ? "" : row('data-p="budgets"', "🗂️", "My budgets", S.books.map((b) => esc(b.name)).join(", ") + (canAddBook() ? " · add another" : ""))}
        ${row('data-p="sync"', "☁️", S || syncOn() ? "Backup and sync" : "Bring back a budget", syncOn() ? "On. The same budget on all your devices" : S ? "Free. The same budget on all your devices" : "If you backed one up on another phone or computer")}
        ${S ? row('data-p="settings"', "⚙️", "Settings", "Starting money, income, categories, downloads") : ""}
        ${!S ? "" : row('data-p="guide"', "🎓", "Beginner's guide", "Show me around, and money words made simple")}
        ${row('data-p="privacy"', "🔒", "Privacy", "How your data is looked after")}
        ${row('data-p="account"', "✉️", "Change or delete my account", "Email the Xolve team and we'll sort it")}
        ${row('data-p="signout"', "🚪", "Sign out", S ? "Your budget is kept for when you're back" : "Your answers are kept for when you're back", "is-bad")}
      </ul>
    </div>`;
    showSheet();
    const onPick = async (e) => { await setPhoto(e.target.files[0]); render(); openProfile(); };
    sheet.querySelector("#photoIn").addEventListener("change", onPick);
    sheet.querySelector("#photoIn2").addEventListener("change", onPick);
    const del = sheet.querySelector("#photoDel"); if (del) del.addEventListener("click", () => { removePhoto(); render(); openProfile(); });
    sheet.querySelectorAll("[data-p]").forEach((b) => b.addEventListener("click", () => {
      const k = b.dataset.p;
      if (k === "signout") return signOut();
      if (k === "sync") return openSync();
      if (k === "plan") return openPlan();
      if (k === "plus") return openPlus("header");
      if (k === "member") return openMember();
      if (k === "budgets") return openBudgets();
      sheet.close();
      if (k === "settings") { view = "settings"; render(); window.scrollTo({ top: app.offsetTop - 80 }); }
      else if (k === "guide") openGuide();
      else if (k === "privacy") openSite("/budget/privacy/");
      else if (k === "account") location.href = "mailto:get.xolutions@gmail.com?subject=" + encodeURIComponent("My Xolve Budget account (@" + a.username + ")");
    }));
  }

  function openMore() {
    sheet.innerHTML = `<div class="sheet__in">
      <div class="sheet__top"><h2 id="sheetTitle">Where would you like to go?</h2><button class="sheet__x" type="button" data-close aria-label="Close">×</button></div>
      <div class="bmore"><button type="button" class="bmore__i bmore__me" data-more="profile">${avatar(40)}<b>${firstName() || "Your profile"}</b><small>Profile, photo, plan and sign out</small></button>${PAGES.map(([id, ic, label, , about]) => `<button type="button" class="bmore__i ${view === id ? "is-on" : ""}" data-more="${id}"><span aria-hidden="true">${ic}</span><b>${esc(label)}</b><small>${esc(about)}</small></button>`).join("")}
        <button type="button" class="bmore__i" data-more="statement"><span aria-hidden="true">🏦</span><b>Bring in a bank statement</b><small>PDF, Excel or CSV from your bank.</small></button>
        <button type="button" class="bmore__i" data-more="invoices"><span aria-hidden="true">📄</span><b>Invoice Maker</b><small>Send an invoice, see who owes you.</small></button>
        <button type="button" class="bmore__i" data-more="sync"><span aria-hidden="true">☁️</span><b>Backup and sync</b><small>The same budget on all your devices.</small></button>
        <button type="button" class="bmore__i" data-more="import"><span aria-hidden="true">📥</span><b>Bring in a budget</b><small>From Excel, Word, PDF, Google or paper.</small></button>
        <button type="button" class="bmore__i" data-more="export"><span aria-hidden="true">📤</span><b>Download or share</b><small>Excel, Word, PDF, Google Sheets or Docs.</small></button>
        <button type="button" class="bmore__i" data-more="guide"><span aria-hidden="true">🎓</span><b>Beginner's guide</b><small>Show me around, and money words made simple.</small></button></div></div>`;
    sheet.querySelector("[data-close]").addEventListener("click", () => sheet.close());
    sheet.querySelectorAll("[data-more]").forEach((b) => b.addEventListener("click", () => {
      const id = b.dataset.more; sheet.close();
      if (id === "guide") return openGuide();
      if (id === "profile") return openProfile();
      if (id === "import" || id === "invoices" || id === "export" || id === "statement" || id === "sync") return doAction(id);
      doAction("go:" + id);
    }));
    sheet.showModal();
  }

  // ---------- Beginner's guide: a walkthrough on the real screen, plain-word meanings, small habits ----------
  // Each stop: { v: page to be on, s: what to point at (first one on screen wins), ic, t: title, b: words }.
  // Example amounts are written in ₦; elsewhere they're shown in the person's own currency at an everyday size.
  const egMoney = (m, d) => { const n = num(d); return money(cur() === "NGN" || n < 1000 ? n : n / 100); };
  let coachStop = null;
  function coach(stops, { onDone, last = "Done ✓" } = {}) {
    if (coachStop) coachStop();
    if (sheet.open) sheet.close();
    const from = document.activeElement;
    const el = document.createElement("div");
    el.className = "bcoach"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-labelledby", "coachT");
    el.innerHTML = `<div class="bcoach__hole" aria-hidden="true"></div><div class="bcoach__card"></div>`;
    document.body.appendChild(el);
    const hole = el.firstChild, card = el.lastChild;
    let i = -1, target = null, timers = [];
    const find = (sel) => [...document.querySelectorAll(sel)].find((x) => { const r = x.getBoundingClientRect(); return r.width > 4 && r.height > 4; });
    const place = () => {
      const st = stops[i]; if (!st) return;
      if (st.s && (!target || !target.isConnected)) target = find(st.s);
      const W = window.innerWidth, H = window.innerHeight, small = W < 640;
      if (!st.s || !target) {
        hole.style.cssText = `left:${W / 2}px;top:${H / 2}px;width:0;height:0;`; hole.classList.add("is-none");
        card.style.left = Math.max(12, (W - card.offsetWidth) / 2) + "px"; card.style.top = Math.max(12, (H - card.offsetHeight) / 2) + "px";
        return;
      }
      hole.classList.remove("is-none");
      const r = target.getBoundingClientRect(), p = 7;
      const x = Math.max(4, r.left - p), y = Math.max(4, r.top - p);
      const w = Math.min(W - 4, r.right + p) - x, h = Math.min(H - 4, r.bottom + p, y + H * 0.46) - y;
      hole.style.cssText = `left:${x}px;top:${y}px;width:${Math.max(0, w)}px;height:${Math.max(0, h)}px;`;
      const ch = card.offsetHeight, cw = card.offsetWidth;
      const top = y + h + 14 + ch <= H - 8 ? y + h + 14 : y - ch - 14 >= 8 ? y - ch - 14 : H - ch - 10;
      card.style.top = top + "px";
      card.style.left = (small ? (W - cw) / 2 : Math.min(W - cw - 12, Math.max(12, x + w / 2 - cw / 2))) + "px";
    };
    const stop = (done) => {
      if (!el.isConnected) return;
      timers.forEach(clearTimeout);
      window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); document.removeEventListener("keydown", onKey, true);
      if (M()) M().away(el);
      el.remove(); coachStop = null;
      if (done && onDone) onDone();
      else if (from && from.isConnected) from.focus({ preventScroll: true });
    };
    const go = (n) => {
      const dir = n > i ? 1 : -1;
      if (n >= stops.length) return stop(true);
      if (n < 0) return;
      const st = stops[n];
      if (st.v && st.v !== view) { view = st.v; render(); }
      if (st.open) document.querySelectorAll(st.open).forEach((d) => { d.open = true; });
      target = st.s ? find(st.s) : null;
      if (target && window.XCards) XCards.show(target);
      if (st.s && !target) { stops.splice(n, 1); return go(dir > 0 ? n : n - 1); } // not on this screen: leave it out
      i = n;
      if (target && getComputedStyle(target).position !== "fixed" && !target.closest(".bnav, .bfab")) {
        const r = target.getBoundingClientRect(), H = window.innerHeight;
        const want = r.height > H * 0.4 ? 150 : (H - r.height) / 3;
        window.scrollTo({ top: Math.max(0, window.scrollY + r.top - want), behavior: "instant" });
      }
      card.innerHTML = `<div class="bcoach__top"><span>${stops.length > 1 ? `${n + 1} of ${stops.length}` : ""}</span><button type="button" class="sheet__x" data-c="x" aria-label="Close the guide">×</button></div>
        <h2 id="coachT"><span aria-hidden="true">${st.ic}</span> ${st.t.replace(/₦aira/g, word())}</h2><p>${st.b.replace(/₦aira/g, word()).replace(/₦(\d[\d,]*)/g, egMoney)}</p>
        ${stops.length > 1 ? `<div class="btour__dots" aria-hidden="true">${stops.map((_, k) => `<i class="${k === n ? "is-on" : ""}"></i>`).join("")}</div>` : ""}
        <div class="bcoach__btns">${n ? `<button type="button" class="bbtn" data-c="b">← Back</button>` : stops.length > 1 ? `<button type="button" class="bbtn" data-c="x">Skip</button>` : ""}<button type="button" class="bbtn bbtn--neon" data-c="n">${n === stops.length - 1 ? last : "Next →"}</button></div>`;
      card.classList.remove("is-next", "is-prev"); void card.offsetWidth; card.classList.add(dir > 0 ? "is-next" : "is-prev");
      place();
      timers.forEach(clearTimeout); timers = [90, 340, 640].map((t) => setTimeout(place, t)); // pages slide in: settle on the final spot
      card.querySelector('[data-c="n"]').focus({ preventScroll: true });
    };
    const onKey = (e) => {
      if (e.key === "Escape") { e.preventDefault(); stop(); }
      else if (e.key === "ArrowRight") go(i + 1);
      else if (e.key === "ArrowLeft") go(i - 1);
      else if (e.key === "Tab") {
        const b = [...card.querySelectorAll("button")], k = b.indexOf(document.activeElement);
        e.preventDefault(); b[(k + (e.shiftKey ? b.length - 1 : 1)) % b.length].focus();
      }
    };
    card.addEventListener("click", (e) => { const b = e.target.closest("[data-c]"); if (!b) return; if (b.dataset.c === "x") stop(true); else go(i + (b.dataset.c === "n" ? 1 : -1)); });
    window.addEventListener("resize", place); window.addEventListener("scroll", place, true); document.addEventListener("keydown", onKey, true);
    coachStop = () => stop();
    go(0);
  }

  const ADD_BTN = "[data-nav-add], #fab";
  function tourStops() {
    const split = !!splitOf();
    return [
      { v: "home", ic: "👋", t: `Welcome${firstName() ? ", " + firstName() : ""}`, b: "Never kept a budget before? You're in the right place. We'll point at the real buttons, one at a time. It takes about a minute, and <b>you can't break anything</b>." },
      { v: "home", s: ".bbig", ic: "👀", t: "Look here first", b: split ? "This box tells you how you're doing today. Once you start recording, it shows <b>how much you can safely spend a day</b>." : "This box tells you how you're doing today, and how much you can safely spend a day once your plan is filled in." },
      { v: "home", s: ADD_BTN, ic: "➕", t: "Tap here every time money moves", b: "Bought food? Got paid? Tap this, type the amount, pick what it was for, and save. <b>This is the one habit that matters.</b>" },
      split
        ? { v: "plan", s: ".bsimple .bgrps, .bsimple", ic: "📝", t: "Your money, already shared out", b: "Each line is one thing you pay for. The <b>%</b> is its share of your income, and <b>left</b> is what you can still spend on it this month." }
        : { v: "plan", s: ".bsplitlead, #planGroups", ic: "📝", t: "Give every ₦aira a job", b: "Type how much each thing gets this month, until <b>Not planned yet</b> shows zero. Or let us split it for you in one tap." },
      { v: "plan", s: "#splitEdit", ic: "🎚️", t: "Don't like a number? Change it", b: "Slide it or type your own. We check that everything still adds up." },
      { v: "track", s: "#viewBody .bcard2", ic: "🧾", t: "Everything you record lands here", b: "Made a mistake? Tap a line to change or delete it." },
      { v: "track", s: "[data-guide]", ic: "🆘", t: "Stuck on a page?", b: "Tap <b>Show me on this page</b>. Every page has it, and it points at what to do." },
      { v: "home", s: ".bpath", ic: "✅", t: "Your first steps", b: "Follow these from top to bottom. We tick each one off for you as you go." },
    ];
  }
  const PAGE_GUIDE = {
    plan: () => splitOf() ? [
      { s: ".bhero", ic: "💰", t: "Your month in four numbers", b: "What came in, what went out, what has no job yet, and what you can spend a day." },
      { s: ".bsimple .bgrp", ic: "📝", t: "One line for each thing you pay for", b: "The amount is this month's share. <b>Left</b> goes down each time you record spending on it." },
      { s: "#splitEdit", ic: "🎚️", t: "Change any share", b: "Give one thing more and another less. You can also change your goals here." },
      { s: ".bchecks", ic: "🩺", t: "Is my plan healthy?", b: "Tap this to see which money rules your plan already follows, and what to fix first." },
    ] : [
      { s: ".bstat", ic: "🎯", t: "Get this to zero", b: "It's the money you haven't given a job yet. Zero means every ₦aira is spoken for." },
      { s: "#planGroups", ic: "⌨️", t: "Type an amount next to each line", b: "Start with food, rent and transport, then savings, then fun." },
      { s: ".btools, .bsplitlead", ic: "⚡", t: "Or let us fill it in", b: "Split it by percentage, copy last month, or use what you usually spend." },
    ],
    track: () => [
      { s: ADD_BTN, ic: "➕", t: "Add money in or out", b: "Do it as it happens. Waiting till the weekend is how things get forgotten." },
      { s: "#viewBody .bcard2", ic: "✏️", t: "Fix a mistake", b: "Tap any line to change the amount, the date or what it was for." },
      { s: "[data-statement]", ic: "🏦", t: "Or bring in your bank statement", b: "Download it from your bank app as a PDF or Excel file, choose it here, and we sort the lines for you." },
    ],
    pots: () => [
      { s: "[data-pot]", ic: "🏺", t: "A pot is money you're keeping for later", b: "Say how much you need and when. We work out what to put in each month." },
      { s: "[data-pot] .bbtns", ic: "📅", t: "Save it, then plan it", b: "Rent of ₦600,000 due in 12 months is ₦50,000 a month. Much easier than finding it all at once." },
      { s: "#newPot", ic: "➕", t: "Make your own pot", b: "A phone, a wedding, a trip: anything with a price and a date." },
    ],
    insights: () => [
      { s: ".bhero", ic: "📊", t: "The short version", b: "How much came in, went out and stayed with you." },
      { s: ".bh-bars, .bcard2", ic: "📏", t: "Two bars for each thing", b: "Light is what you planned. Dark is what you spent. <b>Dark longer than light</b> means you went over." },
      { s: ".bgrid .bcard2:nth-child(2)", ic: "🔎", t: "Your biggest costs", b: "Start here if you want to save. A small cut in a big cost beats a big cut in a small one." },
    ],
    advice: () => [
      { s: ".bguide", ic: "💡", t: "The green zone is the usual range", b: "The marker is you. Outside the zone isn't wrong; it's a nudge to take a look." },
      { s: ".btips", ic: "🌱", t: "Good habits, one at a time", b: "Pick one this month. That's plenty." },
    ],
    calc: () => [
      { s: ".bquick", ic: "🧮", t: "An ordinary calculator", b: "It opens over any page, so you can add things up while you type." },
      { s: ".bcalc", ic: "✍️", t: "Ready-made sums", b: "Type your numbers in the boxes. The answer changes as you type. Nothing here changes your budget unless you ask it to." },
    ],
    cashflow: () => [
      { s: ".bflow", ic: "💧", t: "Will money run out?", b: "Green means you kept money that month. Red means more went out than came in." },
      { s: ".btable-wrap", ic: "📅", t: "Read it from left to right", b: "Past months first, then this one, then our best guess at the next three." },
      { s: ".bcf__notes", ic: "💬", t: "In plain words", b: "What the numbers are telling you, and what to watch for." },
    ],
    forecast: () => [{ s: "#viewBody .bhero, #viewBody .bcard2", ic: "🔭", t: "Our best guess at the months ahead", b: "It uses what you've recorded and planned. The more you record, the better the guess." }],
    settings: () => [
      { s: ".bmode", ic: "🧭", t: "Two ways to plan", b: "<b>Simple</b> splits your money for you. <b>Detailed</b> lets you type every line. New to this? Stay on Simple." },
      { s: "#setMain", ic: "💼", t: "Your income and starting money", b: "Got a raise, or typed something wrong at the start? Change it here, then press <b>Save changes</b>." },
      { s: ".bset__card:has(#s-safe)", ic: "💾", t: "Keep a copy", b: "Download a backup now and then. If your phone or laptop dies, your budget doesn't." },
    ],
  };

  const WORDS = [
    ["Budget", "A plan for your money, made before you spend it.", "₦200,000 comes in. You decide ₦60,000 is for food, ₦50,000 for rent, and so on."],
    ["Income", "Money that comes to you: salary, sales, gifts, side jobs.", ""],
    ["Category", "One thing you spend on, like Food or Transport.", ""],
    ["Split", "How your income is shared between your categories, in %.", "30% for food means ₦30 of every ₦100 you earn goes to food."],
    ["Needs and wants", "Needs keep life going: food, rent, transport. Wants are nice to have: eating out, new shoes.", ""],
    ["Left", "What you can still spend on something this month.", "Food gets ₦60,000 and you've spent ₦20,000. You have ₦40,000 left."],
    ["Not planned yet", "Money you have that doesn't have a job yet.", ""],
    ["Savings pot", "Money you put aside bit by bit for one big cost.", "Rent of ₦600,000 a year is ₦50,000 a month in the Rent pot."],
    ["Emergency fund", "Money kept only for bad surprises: hospital, a lost job, a broken phone you need for work.", ""],
    ["Interest", "The extra you pay for borrowing, or earn for saving.", "Borrow ₦100,000 at 30% a year and you owe about ₦130,000 after a year."],
    ["Cash flow", "Money coming in and going out, month by month.", ""],
    ["Conservative or aggressive", "How hard you push for a goal. Conservative is slow and gentle. Aggressive is fast, with little left for fun.", ""],
    ["Profit", "What a business keeps after paying all its costs. It isn't the same as sales.", "Sell for ₦100,000, spend ₦80,000 making it: your profit is ₦20,000."],
    ["Backup", "A copy of your budget, kept somewhere safe.", ""],
  ];
  function openGuide(at) {
    const cash = (t) => t.replace(/₦(\d[\d,]*)/g, egMoney);
    sheet.innerHTML = `<div class="sheet__in bguidebook">
      <div class="sheet__top"><h2 id="sheetTitle">🎓 Beginner's guide</h2><button class="sheet__x" type="button" data-close aria-label="Close">×</button></div>
      <p class="bmuted">New to this? Everyone starts somewhere. Three things are enough:</p>
      <ol class="bhabits">
        <li><b>Record it when it happens</b><small>10 seconds each time you spend or get paid. Tap the green <b>+</b> button.</small></li>
        <li><b>Look at Home before you spend</b><small>It tells you what's safe to spend today.</small></li>
        <li><b>Check once a week</b><small>Pick a day. Open <b>Plan</b>, see what's running low, and slow down there.</small></li>
      </ol>
      <button type="button" class="bbtn bbtn--neon" data-g="tour">Show me around the planner (1 min) →</button>
      <h3 class="bguidebook__h" id="gWords">Money words, made simple</h3>
      <dl class="bwords">${WORDS.map(([w, m, x]) => `<div><dt>${w}</dt><dd>${m}${x ? `<small>For example: ${cash(x)}</small>` : ""}</dd></div>`).join("")}</dl>
      <p class="bmuted">Still stuck? <a href="mailto:get.xolutions@gmail.com?subject=${encodeURIComponent("Help with my budget")}">Email the Xolve team</a>. No question is too small.</p>
    </div>`;
    sheet.querySelector("[data-close]").addEventListener("click", () => sheet.close());
    sheet.querySelector('[data-g="tour"]').addEventListener("click", () => { sheet.close(); openTour(); });
    if (!sheet.open) sheet.showModal();
    sheet.scrollTop = 0;
    if (at === "words") sheet.querySelector("#gWords").scrollIntoView({ behavior: "smooth" });
  }

  function openTour() {
    const done = () => { S.uxSeen = 1; save(); view = "home"; render(); window.scrollTo({ top: Math.max(0, app.offsetTop - 80) }); };
    coach(tourStops(), { onDone: done, last: "Start using it →" });
  }
  function openPageGuide(id) {
    const g = PAGE_GUIDE[id]; if (g) coach(g());
  }

  // After "Windows" or "Mac": the download starts by itself; this says what to do with it.
  function openInstallSteps(os) {
    const win = os === "win";
    const steps = win ? [
      ["Wait for the download", "Look for <b>Xolve-Budget-Setup.exe</b> at the top or bottom of your browser, or in your <b>Downloads</b> folder."],
      ["Open the file", "Double-click it."],
      ["Windows may say “Windows protected your PC”", "It says this about new apps it hasn't seen much yet. Click <b>More info</b>, then <b>Run anyway</b>. Only do this for the file you got from this page."],
      ["Click Next until it finishes", "The usual choices are fine."],
      ["Open Xolve Budget and sign in", "Find it in your Start menu. Use the same account as here."],
    ] : [
      ["Wait for the download", "Look for <b>Xolve-Budget.dmg</b> in your <b>Downloads</b> folder."],
      ["Open it, then drag Xolve Budget into Applications", "Both are in the window that opens."],
      ["Open Xolve Budget from Applications", "Your Mac may say it can't check the app. That's because it's new. Click <b>Done</b>."],
      ["Allow it, once", "Open <b>System Settings → Privacy &amp; Security</b>, scroll down and click <b>Open Anyway</b>. Only do this for the file you got from this page."],
      ["Sign in", "Use the same account as here."],
    ];
    sheet.innerHTML = `<div class="sheet__in">
      <div class="sheet__top"><h2 id="sheetTitle">Your download has started</h2><button class="sheet__x" type="button" data-close aria-label="Close">×</button></div>
      <p class="bmuted">Five small steps and you're in.</p>
      <ol class="bhabits">${steps.map(([t, d]) => `<li><b>${t}</b><small>${d}</small></li>`).join("")}</ol>
      <p class="bmuted">Your budget stays on each device. To see the budget you made here in the app, turn on <b>Backup and sync</b> in Settings (it's free), then sign in to the app with the same account.</p>
      <button type="button" class="bbtn bbtn--ink" data-close style="justify-content:center;text-align:center">Got it</button></div>`;
    if (!sheet.open) sheet.showModal();
  }

  // ---------- events ----------
  app.addEventListener("click", (e) => {
    const pl = e.target.closest("[data-plus]"); if (pl) { openPlus(pl.dataset.plus); return; }
    if (e.target.closest("[data-member]")) { openMember(); return; }
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.model) { goModel(b.dataset.model); return; }
    if (b.dataset.tax) { goTax(b.dataset.tax); return; }
    if (b.dataset.acct) { openAccount(b.dataset.acct); return; }
    if (b.dataset.mode) { if ((b.dataset.mode === "simple") !== !!splitOf()) setMode(b.dataset.mode); return; }
    if (b.hasAttribute("data-split-edit")) { openSplitEditor(); return; }
    if (b.hasAttribute("data-split-setup")) { openSplitSetup(); return; }
    if (b.hasAttribute("data-split-no")) { S.splitNo = { ...(S.splitNo || {}), [S.book]: 1 }; save(); render(); toast("No problem. You can switch on the split any time from Plan or Settings."); return; }
    if (b.hasAttribute("data-fresh")) { startFresh(); return; }
    if (b.hasAttribute("data-steps-x")) {
      const p = b.closest(".bpath"), shut = !p.classList.contains("is-shut");
      p.classList.toggle("is-shut", shut); p.querySelector(".bpath__body").inert = shut;
      b.setAttribute("aria-expanded", String(!shut)); b.firstElementChild.textContent = shut ? "Show" : "Hide";
      S.stepsHidden = shut ? 1 : 0; save(); return;
    }
    if (b.hasAttribute("data-demo-end")) {
      if (!confirm("Clear the example figures and set up your own budget?")) return;
      try { localStorage.removeItem(KEY); } catch (e2) { /* blocked */ }
      S = null; loadSetup(); render(); window.scrollTo({ top: app.offsetTop - 80 }); return;
    }
    if (b.hasAttribute("data-signout")) { signOut(); return; }
    if (b.dataset.site) { openSite(b.dataset.site); return; }
    if (b.hasAttribute("data-upgrade")) { upgrade(b.dataset.upgrade); return; }
    if (b.hasAttribute("data-import")) { if (S.demo) return toast("Start your own budget first, then bring yours in."); openImport(); return; }
    if (b.hasAttribute("data-export")) { openExport(); return; }
    if (b.hasAttribute("data-statement")) { openStatement(); return; }
    if (b.hasAttribute("data-plan-refresh")) { refreshPlan(true); return; }
    if (b.dataset.go) { view = b.dataset.go; render(); window.scrollTo({ top: app.offsetTop - 80 }); return; }
    if (b.dataset.do) { doAction(b.dataset.do); return; }
    if (b.hasAttribute("data-tour")) { openTour(); return; }
    if (b.dataset.guide) { openPageGuide(b.dataset.guide); return; }
    if (b.hasAttribute("data-guidebook")) { openGuide(b.dataset.guidebook); return; }
    if (b.hasAttribute("data-ux-ok")) { S.uxSeen = 1; save(); render(); return; }
    if (b.hasAttribute("data-month-now")) { month = thisMonth(); render(); return; }
    if (b.hasAttribute("data-nav-add")) { openAdd(); return; }
    if (b.hasAttribute("data-came-in")) { openCameIn(); return; }
    if (b.hasAttribute("data-profile")) { openProfile(); return; }
    if (b.hasAttribute("data-myplan")) { openPlan(); return; }
    if (b.hasAttribute("data-budgets")) { openBudgets(); return; }
    if (b.hasAttribute("data-nav-more")) { openMore(); return; }
    if (b.dataset.view) { view = b.dataset.view; render(); if (app.getBoundingClientRect().top < 0) window.scrollTo({ top: app.offsetTop - 80 }); }
    else if (b.dataset.book) { S.book = b.dataset.book; save(); render(); }
    else if (b.dataset.month) { month = addMonths(month, Number(b.dataset.month)); render(); }
    else if (b.id === "fab") openAdd();
    else if (b.id === "calcFab" || b.hasAttribute("data-quickcalc")) { if (window.XolveCalc) XolveCalc.toggle(); }
  });
  if (window.XolveCalc) XolveCalc.onChange((on) => { const f = document.getElementById("calcFab"); if (f) f.classList.toggle("is-on", on); });
  sheet.addEventListener("click", (e) => {
    if (e.target === sheet) { sheet.close(); return; }
    // Every pop-up's × (and any "Close" / "Cancel" marked data-close) closes it, wherever the pop-up came from.
    if (e.target.closest("[data-close]")) { if (sheet.open) sheet.close(); return; }
    if (e.target.closest("[data-sheet-back]")) { sheetBack(); return; }
    if (e.target.closest("[data-myplan]")) { openPlan(); return; }
    if (e.target.closest("[data-budgets]")) { openBudgets(); return; }
    const pl = e.target.closest("[data-plus]"); if (pl) { openPlus(pl.dataset.plus); return; }
    const up = e.target.closest("[data-upgrade]");
    if (up) upgrade(up.dataset.upgrade);
  });
  window.addEventListener("storage", (e) => {
    if (e.key === KEY) { S = load(); render(); }
    // Signed out, or someone else signed in, in another tab: start this one again as that person.
    if (e.key === ACCOUNT_KEY && ((loadAccount() || {}).username || "") !== ((ACCOUNT || {}).username || "")) location.reload();
  });

  // In the Windows / Mac app, links to the rest of the Xolve site open in the person's browser.
  if (IS_DESKTOP) {
    document.documentElement.classList.add("is-desktop");
    document.addEventListener("click", (e) => {
      const a = e.target.closest("a[href]"); if (!a) return;
      const href = a.getAttribute("href");
      if (href.startsWith("#") || href.startsWith("../")) return; // "../" stays inside the app
      e.preventDefault();
      openSite(href.startsWith("/") || /^https?:/.test(href) ? href : "/" + href);
    });
  }

  // Installable app: offline support and an install button where the browser offers one.
  if ("serviceWorker" in navigator && !IS_DESKTOP && (location.protocol === "https:" || location.hostname === "localhost")) {
    navigator.serviceWorker.register("/budget/sw.js", { scope: "/budget/", updateViaCache: "none" }).then((reg) => {
      const look = () => { if (!document.hidden) reg.update().catch(() => { /* offline */ }); };
      document.addEventListener("visibilitychange", look); setInterval(look, 30 * 60e3);
    }).catch(() => { /* not critical */ });
    // A newer version has arrived while this page was open. Swap to it when nobody is in the middle of something;
    // until then, offer it. Everything is saved as they go, so nothing is lost.
    const had = !!navigator.serviceWorker.controller, AT = "xolve-budget-fresh";
    let waiting = false;
    const lately = () => { try { return Date.now() - Number(sessionStorage.getItem(AT) || 0) < 60e3; } catch (e) { return true; } };
    const swap = () => { try { sessionStorage.setItem(AT, String(Date.now())); } catch (e) { /* storage blocked */ } if (S) savePlace(); location.reload(); };
    const busy = () => !!document.querySelector("dialog[open], .bcoach") || /^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || "") || !!(window.XolveCalc && XolveCalc.isOpen());
    const fresh = () => {
      if (waiting || lately()) return;
      waiting = true;
      const bar = document.createElement("div"); bar.className = "bfresh"; bar.setAttribute("role", "status");
      bar.innerHTML = `<span>A fresher version of your planner is ready.</span><button type="button" class="bbtn bbtn--neon bbtn--sm">Refresh</button>`;
      bar.querySelector("button").addEventListener("click", swap); document.body.appendChild(bar);
      document.addEventListener("visibilitychange", () => { if (!busy()) swap(); });
    };
    // Only when this page's own files are behind the ones on the site.
    const files = (html) => (html.match(/(?:js|css)\/[\w.-]+\?v=\d+/g) || []).sort().join();
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (had) fetch("/budget/", { cache: "no-store" }).then((x) => x.text()).then((t) => {
        const mine = files([...document.querySelectorAll("script[src], link[href]")].map((el) => el.getAttribute("src") || el.getAttribute("href")).join(" "));
        if (files(t) && files(t) !== mine) fresh();
      }).catch(() => { /* offline */ });
    });
    navigator.serviceWorker.addEventListener("message", (e) => { if (e.data === "xolve-fresh") fresh(); });
  }
  let installPrompt = null;
  // "Start my free budget": bring the sign-up card into view, Google first.
  const heroCtaBtn = document.getElementById("heroCta");
  if (heroCtaBtn) heroCtaBtn.addEventListener("click", (e) => {
    const card = app.querySelector(".bgate__card");
    if (!card) return;
    e.preventDefault();
    card.scrollIntoView({ behavior: "smooth", block: "center" });
    card.classList.remove("is-flash"); void card.offsetWidth; card.classList.add("is-flash");
    const first = card.querySelector(".bsso__btn");
    if (first) setTimeout(() => first.focus({ preventScroll: true }), 450);
  });
  const getApp = document.getElementById("getApp");
  function paintGetApp() {
    if (!getApp || IS_DESKTOP || APP === "pwa") return;
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
    const mac = /Macintosh/.test(navigator.userAgent) && !ios;
    const win = /Windows/.test(navigator.userAgent);
    const parts = [];
    if (installPrompt) parts.push(`<button class="bh__dl" type="button" id="installBtn">Install the app</button>`);
    else if (ios) parts.push(`<span class="bh__hint">On iPhone: tap <b>Share</b>, then <b>Add to Home Screen</b>.</span>`);
    const dl = getApp.dataset;
    if (dl.win) parts.push(`<a class="bh__dl" data-dl="win" href="${dl.win}">Windows</a>`);
    if (dl.mac) parts.push(`<a class="bh__dl" data-dl="mac" href="${dl.mac}">Mac</a>`);
    getApp.innerHTML = parts.length ? `<span class="bh__get-l">Get the app:</span>${parts.join("")}` : "";
    getApp.hidden = !parts.length;
    getApp.querySelectorAll("[data-dl]").forEach((x) => x.addEventListener("click", () => setTimeout(() => openInstallSteps(x.dataset.dl), 60)));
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

  // The "Need a full Financial Model?" band under the planner.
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
  claimBudget();
  // Refreshed for a newer version, or in the middle of a new budget's steps? Stay where they were.
  if (S && ACCOUNT) try {
    if (Date.now() - Number(sessionStorage.getItem("xolve-budget-fresh") || 0) < 15e3 || (JSON.parse(readKey(PLACE_KEY) || "null") || {}).view === "newbudget") goBackToPlace();
  } catch (e) { /* storage blocked */ }
  SY = loadSync();
  const ready = window.XolvePricing ? window.XolvePricing.ready.catch(() => null) : Promise.resolve();
  if (ACCOUNT) refreshPlan();
  window.addEventListener("focus", () => refreshPlan());
  if (S && ACCOUNT) { render(); ready.then(() => { helloDaily(); if (view === "settings" || view === "forecast") render(); else paintModelBand(); }); }
  else ready.then(render);
  // Finished signing in while this page was closed or reloaded (popup blocked, or the same tab)?
  ready.then(() => setTimeout(takeSigninResult, 0));
  // Desktop app: signed up in the browser while the app was closed? Pick it up.
  if (IS_DESKTOP && !ACCOUNT) watchDesktopSignin();
  // Back from paying on Paystack's page?
  ready.then(() => takePaymentReturn());
  ready.then(() => setTimeout(takeGo, 50));
  // Backup and sync: pick up changes from other devices on opening and when coming back to the planner; save before leaving.
  if (syncOn()) ready.then(() => pullSync(true)); else ready.then(() => findBackup());
  window.addEventListener("focus", () => { if (syncOn() && Date.now() - pulledAt > 60000) pullSync(); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden" && syncOn() && SY.dirty) { clearTimeout(syncTimer); pushSync(); } });
})();
