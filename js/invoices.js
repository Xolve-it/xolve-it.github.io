/* =====================================================================
   XOLVE INVOICE MAKER  (/invoices/)

   For anyone who sells something and needs to send an invoice. No account,
   no budget and no tax details needed. Everything is kept in this browser
   (or the Windows / Mac app) under "xolve-invoices-v1".

   Free: 5 new invoices a month, PDFs, receipts, reminders.
   Invoice Plus (own price; included in Business Plus and Business Pro):
   no monthly limit, no "Made with Xolve" line, own colour, sales summary.

   If the person also uses the Budget Planner on this device, a payment can be
   added there as money in, with one tick.
   ===================================================================== */
(() => {
  "use strict";
  const KEY = "xolve-invoices-v1", BUDGET_KEY = "xolve-budget-v1", ACCOUNT_KEY = "xolve-budget-account", UID_KEY = "xolve-budget-uid", SIGNIN_KEY = "xolve-budget-signin", SYNC_KEY = "xolve-budget-sync";
  const API = "https://jpcontact-api-1621e5.azurewebsites.net/api/budget/";
  const SITE = "https://xolve-it.pages.dev", EMAIL = "get.xolutions@gmail.com";
  const FREE_A_MONTH = 5;
  const CUR = { NGN: ["₦", "Naira (₦)"], USD: ["$", "US dollars ($)"], GBP: ["£", "Pounds (£)"], EUR: ["€", "Euros (€)"], GHS: ["GH₵", "Ghana cedis (GH₵)"], KES: ["KSh ", "Kenya shillings (KSh)"], ZAR: ["R", "Rand (R)"], XOF: ["CFA ", "CFA francs (West Africa)"], XAF: ["FCFA ", "CFA francs (Central Africa)"], CAD: ["C$", "Canadian dollars (C$)"], AUD: ["A$", "Australian dollars (A$)"], INR: ["₹", "Rupees (₹)"], AED: ["AED ", "UAE dirhams (AED)"] };
  const DIAL = { NGN: "234", GBP: "44", GHS: "233", KES: "254", ZAR: "27", INR: "91", AED: "971", AUD: "61" };
  const HOW = ["Bank transfer", "Cash", "POS or card", "Mobile money", "Other"];
  const COLOURS = ["#0A0A0A", "#0B5D3B", "#12447A", "#7A1F3D", "#5B2C83", "#9A3B00"];

  const APP = (() => {
    if (window.__TAURI__ || location.protocol === "tauri:" || location.hostname === "tauri.localhost") return /Mac/i.test(navigator.userAgent) ? "mac" : "windows";
    return (window.matchMedia && matchMedia("(display-mode: standalone)").matches) || navigator.standalone ? "pwa" : "web";
  })();
  const IS_DESKTOP = APP === "windows" || APP === "mac";

  const app = document.getElementById("app"), hero = document.getElementById("hero"), sheet = document.getElementById("sheet"), toastEl = document.getElementById("toast");
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const pad = (n) => String(n).padStart(2, "0");
  const dayStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = () => dayStr(new Date());
  const plusDays = (iso, n) => { const d = new Date(iso + "T12:00"); d.setDate(d.getDate() + n); return dayStr(d); };
  const daysBetween = (a, b) => Math.round((new Date(b + "T12:00") - new Date(a + "T12:00")) / 864e5);
  const niceDate = (iso) => (/^\d{4}-\d{2}-\d{2}$/.test(iso || "") ? new Date(iso + "T12:00").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "");
  const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);
  const num = (v) => { const n = parseFloat(String(v ?? "").replace(/[^0-9.\-]/g, "")); return Number.isFinite(n) ? n : 0; };
  const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
  const sum = (a, f = (x) => x) => r2(a.reduce((t, x) => t + f(x), 0));
  const money = (n, c = S.currency) => { const v = r2(Math.abs(n)), whole = Number.isInteger(v); return (n < 0 && v ? "−" : "") + (CUR[c] ? CUR[c][0] : c + " ") + v.toLocaleString("en-US", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 }); };
  const plural = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;
  let toastT = 0;
  function toast(m) { toastEl.textContent = m; toastEl.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { toastEl.hidden = true; }, 4200); }
  const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };

  // ---------- what we keep ----------
  const fresh = () => ({ v: 1, biz: { name: "", phone: "", email: "", address: "", logo: "", bank: "", holder: "", acct: "" }, currency: "", colour: COLOURS[0], prefix: "INV-", next: 1, days: 7, note: "", hide: false, made: {}, customers: [], invoices: [] });
  const good = (d) => d && typeof d === "object" && Array.isArray(d.invoices) && Array.isArray(d.customers);
  let S = (() => { const d = read(KEY); return good(d) ? { ...fresh(), ...d, biz: { ...fresh().biz, ...d.biz } } : fresh(); })();
  function save() { if (!write(KEY, S)) toast("Couldn't save. Your browser storage may be full or switched off."); }
  let view = "home", openId = "", filter = "all", draft = null, find = "";

  // ---------- account and plan ----------
  let ACCOUNT = read(ACCOUNT_KEY); if (!ACCOUNT || !ACCOUNT.username) ACCOUNT = null;
  const planOf = () => (ACCOUNT && ACCOUNT.plan) || "free";
  const inBusinessPlan = () => /^business-/.test(planOf()) && (!ACCOUNT.planUntil || ACCOUNT.planUntil >= today());
  const hasPlus = () => !!ACCOUNT && (inBusinessPlan() || (ACCOUNT.invoicesUntil || "") >= today());
  const madeThisMonth = () => S.made[today().slice(0, 7)] || 0;
  const freeLeft = () => Math.max(0, FREE_A_MONTH - madeThisMonth());
  function installId() {
    let id = ""; try { id = localStorage.getItem(UID_KEY) || ""; } catch (e) { /* storage blocked */ }
    if (!/^[a-z0-9]{16,40}$/.test(id)) {
      const a = new Uint8Array(24); crypto.getRandomValues(a);
      id = Array.from(a, (b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("");
      try { localStorage.setItem(UID_KEY, id); } catch (e) { /* storage blocked */ }
    }
    return id;
  }
  function openSite(path) {
    const url = /^https?:|^mailto:/.test(path) ? path : SITE + path;
    if (IS_DESKTOP) {
      const T = window.__TAURI__;
      if (T && T.opener && T.opener.openUrl) { T.opener.openUrl(url); return; }
      if (T && T.core && T.core.invoke) { T.core.invoke("plugin:opener|open_url", { url }); return; }
    }
    if (/^mailto:/.test(path)) { location.href = path; return; }
    if (/^https?:/.test(path)) { window.open(path, "_blank", "noopener"); return; }
    location.href = path;
  }
  function setAccount(a) {
    if (!a || !a.username) return;
    const old = ACCOUNT || {};
    ACCOUNT = { ...old, username: a.username, name: a.name || "", email: a.email || "", emailVerified: !!a.emailVerified, phone: a.phone || "", country: a.country || "", role: a.role || "", tips: !!a.tips, provider: a.provider || "", at: old.at || today(), plan: a.plan || "free", planUntil: a.planUntil || "", invoicesUntil: a.invoicesUntil || "" };
    write(ACCOUNT_KEY, ACCOUNT);
  }
  const me = () => fetch(API + "me?id=" + installId(), { cache: "no-store" }).then((r) => r.json());
  async function refreshAccount() {
    if (!ACCOUNT) return;
    try { const d = await me(); if (d && d.signedUp && d.account) { const was = hasPlus(); setAccount(d.account); ACCOUNT.payOnline = !!d.payOnline; write(ACCOUNT_KEY, ACCOUNT); if (hasPlus() !== was && view === "home") render(); } } catch (e) { /* offline */ }
  }
  let watch = 0;
  function waitFor(test, done, mins = 20) {
    clearInterval(watch); const until = Date.now() + mins * 60000;
    watch = setInterval(async () => {
      if (Date.now() > until) return clearInterval(watch);
      try { const d = await me(); if (d && d.signedUp && d.account) { setAccount(d.account); if (test()) { clearInterval(watch); done(); } } } catch (e) { /* offline: try again */ }
    }, 5000);
  }
  // "why" is remembered so we can carry on where they were after signing in.
  function signIn(why) {
    try { sessionStorage.setItem("xolve-inv-after", JSON.stringify({ why, draft })); } catch (e) { /* storage blocked */ }
    const q = new URLSearchParams({ id: installId(), app: APP, mode: "signup", then: "invoices" });
    if (IS_DESKTOP) { q.set("back", "desktop"); openSite("/budget/signin/?" + q); toast("Finish in your browser. This window carries on by itself."); waitFor(() => true, afterSignIn); return; }
    location.href = "/budget/signin/?" + q;
  }
  function takeSignIn() {
    const r = read(SIGNIN_KEY); if (!r) return false;
    try { localStorage.removeItem(SIGNIN_KEY); } catch (e) { /* storage blocked */ }
    if (r.id !== installId() || !r.account || Date.now() - (r.at || 0) > 30 * 60000) return false;
    setAccount(r.account); return true;
  }
  function afterSignIn() {
    let a = null; try { a = JSON.parse(sessionStorage.getItem("xolve-inv-after") || "null"); sessionStorage.removeItem("xolve-inv-after"); } catch (e) { /* storage blocked */ }
    if (a && a.draft) { draft = a.draft; view = "edit"; }
    render(); toast(`Welcome, ${(ACCOUNT.name || ACCOUNT.username).split(" ")[0]}.`);
    if (a && a.why === "plus") openPlus();
  }

  // ---------- sums ----------
  const subtotal = (v) => sum(v.items, (i) => num(i.qty) * num(i.price));
  const total = (v) => Math.max(0, r2(subtotal(v) - num(v.discount) + num(v.extra)));
  const paid = (v) => sum(v.paid || [], (p) => p.amt);
  const owed = (v) => Math.max(0, r2(total(v) - paid(v)));
  const isPaid = (v) => owed(v) <= 0;
  const isLate = (v) => !isPaid(v) && !!v.due && v.due < today();
  function stateOf(v) {
    if (isPaid(v)) return ["paid", "Paid"];
    if (isLate(v)) return ["late", `${plural(daysBetween(v.due, today()), "day")} late`];
    if (paid(v) > 0) return ["part", "Part paid"];
    if (!v.due) return ["wait", "Not paid yet"];
    const d = daysBetween(today(), v.due);
    return ["wait", d === 0 ? "Due today" : `Due in ${plural(d, "day")}`];
  }
  // Amounts in more than one currency are never added together.
  function addUp(list, f) {
    const by = {}; list.forEach((v) => { const a = f(v); if (a) by[v.cur] = r2((by[v.cur] || 0) + a); });
    const keys = Object.keys(by).sort((a, b) => (b === S.currency) - (a === S.currency));
    return keys.length ? keys.map((c) => money(by[c], c)).join(" + ") : money(0);
  }

  // ---------- pages ----------
  const DEPTH = { home: 0, one: 1, settings: 1, edit: 2 };
  function go(v, id) {
    const from = view; view = v; openId = id || ""; render();
    if (window.XMotion) { XMotion.even(app); if (from !== view) XMotion.slide(app, (DEPTH[view] || 0) >= (DEPTH[from] || 0)); }
    window.scrollTo({ top: hero.hidden ? 0 : app.offsetTop - 80 }); }
  const btn = (act, label, cls = "", more = "") => `<button type="button" class="bbtn ${cls}" data-do="${act}" ${more}>${label}</button>`;

  function render() {
    if (!S.currency) S.currency = defaultCurrency();
    hero.hidden = view !== "home" || S.invoices.length > 0;
    if (view === "edit") return viewEdit();
    if (view === "one") { const v = S.invoices.find((x) => x.id === openId); if (v) return viewOne(v); view = "home"; }
    if (view === "settings") return viewSettings();
    viewHome();
  }
  function defaultCurrency() { const b = read(BUDGET_KEY), P = window.XolvePricing; const c = (b && b.currency) || (P && P.currency) || "NGN"; return CUR[c] ? c : "USD"; }

  function viewHome() {
    const list = S.invoices.slice().sort((a, b) => b.date.localeCompare(a.date) || b.made - a.made);
    const month = today().slice(0, 7);
    const wait = list.filter((v) => !isPaid(v)), late = list.filter(isLate);
    if (!list.length) {
      app.innerHTML = `
        <ol class="ivsteps"><li><b>1</b><span><strong>Say what you sold</strong>Items, prices and your customer's name.</span></li><li><b>2</b><span><strong>Send it</strong>On WhatsApp or email, as a clean PDF.</span></li><li><b>3</b><span><strong>Tick it off</strong>Mark it paid and send a receipt.</span></li></ol>
        <div id="aiMake" hidden></div>
        <div class="ivmore"><p><b>Got invoices from before?</b> ${btn("settings", "Restore from a backup", "bbtn--sm")}</p></div>`;
      wireAi(); return;
    }
    const shown = list.filter((v) => (filter === "all" || (filter === "owed" ? !isPaid(v) : filter === "late" ? isLate(v) : isPaid(v)))
      && (!find || `${v.no} ${v.cust.name} ${v.items.map((i) => i.name).join(" ")}`.toLowerCase().includes(find.toLowerCase())));
    app.innerHTML = `
      <div class="ivtop"><div><h1>${S.biz.name ? esc(S.biz.name) : "Your invoices"}</h1></div>
        <div class="bbtns">${btn("settings", "⚙️ Settings")}${btn("new", "+ New invoice", "bbtn--neon")}</div></div>
      <div class="bhero">
        <button type="button" class="bstat ivstat" data-f="owed"><div class="bstat__k">People owe you</div><div class="bstat__v">${addUp(wait, owed)}</div><div class="bstat__s">${wait.length ? plural(wait.length, "invoice") + " not fully paid" : "Nobody owes you anything"}</div></button>
        <button type="button" class="bstat ivstat ${late.length ? "bstat--warn" : ""}" data-f="late"><div class="bstat__k">Late</div><div class="bstat__v">${addUp(late, owed)}</div><div class="bstat__s">${late.length ? plural(late.length, "invoice") + " past the date you agreed" : "Nothing is late"}</div></button>
        <div class="bstat bstat--go"><div class="bstat__k">Paid to you this month</div><div class="bstat__v">${addUp(list, (v) => sum((v.paid || []).filter((p) => p.date.slice(0, 7) === month), (p) => p.amt))}</div><div class="bstat__s">${niceDate(month + "-01").slice(2)}</div></div>
      </div>
      ${planLine()}
      <div id="aiMake" hidden></div>
      <div class="ivbar"><div class="bbooks" role="group" aria-label="Show">${[["all", "All"], ["owed", "Not paid"], ["late", "Late"], ["paid", "Paid"]].map(([k, l]) => `<button type="button" class="bchip ${filter === k ? "is-on" : ""}" data-f="${k}" aria-pressed="${filter === k}">${l}</button>`).join("")}</div>
        ${list.length > 6 ? `<input type="search" id="ivFind" placeholder="Find a customer or item" aria-label="Find an invoice" value="${esc(find)}">` : ""}</div>
      <ul class="ivlist">${shown.map((v) => { const [k, t] = stateOf(v); return `<li><button type="button" data-open="${v.id}"><span class="ivlist__w"><b>${esc(v.cust.name || "No name")}</b><small>${esc(v.no)} · ${niceDate(v.date)}</small></span><span class="ivlist__a"><b>${money(total(v), v.cur)}</b><span class="ivpill ivpill--${k}">${t}</span></span></button></li>`; }).join("") || `<li class="ivnone">Nothing here${find ? " matches that" : ""}.</li>`}</ul>
      <div class="ivlinks">${btn("summary", "📊 Sales summary", "bbtn--sm")}${budgetBook() ? `<a class="bbtn bbtn--sm" href="${IS_DESKTOP ? "../budget/index.html" : "/budget/"}">📒 My Budget Planner</a>` : ""}</div>
      ${budgetBook() ? "" : `<aside class="ivcross"><div><b>Is the business actually making money?</b><p>Your invoices show what came in. The free Budget Planner shows what's left after stock, rent and your own pay.</p></div><a class="bbtn bbtn--ink" href="${IS_DESKTOP ? "../budget/index.html" : "/budget/"}">Open the Budget Planner</a></aside>`}`;
    const s = $("ivFind"); if (s) s.addEventListener("input", () => { find = s.value; viewHome(); const n = $("ivFind"); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } });
    wireAi();
  }
  function planLine() {
    if (hasPlus()) return "";
    const n = freeLeft();
    return `<p class="ivplan"><span>${n ? `<b>${plural(n, "free invoice")} left</b> this month.` : `<b>You've used your ${FREE_A_MONTH} free invoices</b> this month. New ones start on the 1st.`}</span> ${btn("plus", "Make as many as I like", "bbtn--sm")}</p>`;
  }

  // ---------- AI: say it in your own words ----------
  function wireAi() {
    const el = $("aiMake"); if (!el || !window.XolveAI) return;
    XolveAI.box(el, {
      title: "Say it in your own words and we'll fill in the invoice", account: true, signIn: () => signIn("ai"),
      placeholder: "e.g. 2 birthday cakes at 15k each, delivery 3k, she pays by Friday", button: "Fill it in", rows: 2,
      go: async (text) => {
        const r = await XolveAI.ask("invoice", { text, currency: S.currency });
        if (!r.items.length) return `<p>${esc(r.missing || "We couldn't find anything to charge for. Say what you sold and the price.")}</p>`;
        if (!mayMake()) return "";
        startDraft();
        const known = S.customers.find((c) => c.name.toLowerCase() === r.customer.toLowerCase());
        Object.assign(draft, { cust: known ? { name: known.name, phone: known.phone, email: known.email, address: known.address } : { ...draft.cust, name: r.customer }, items: r.items.map((i) => ({ name: i.name, qty: i.qty, price: i.price })), note: r.note || draft.note });
        if (r.dueDays >= 0) draft.due = plusDays(draft.date, r.dueDays);
        draft.tip = r.missing || "";
        go("edit"); toast(r.customer ? "Filled in. Check the names and prices, then save." : "Filled in. Add your customer's name, check the prices, then save."); return "";
      },
    });
  }

  // ---------- making and changing an invoice ----------
  function mayMake() { if (hasPlus() || freeLeft() > 0) return true; openPlus("limit"); return false; }
  const numberFor = () => S.prefix + String(S.next).padStart(S.digits || 4, "0");
  function startDraft(from) {
    draft = from ? JSON.parse(JSON.stringify(from)) : { cust: { name: "", phone: "", email: "", address: "" }, items: [{ name: "", qty: 1, price: "" }], discount: "", extra: "", extraName: "", note: S.note || "", cur: S.currency };
    if (!from || !from.keep) Object.assign(draft, { id: "", no: numberFor(), date: today(), due: S.days >= 0 ? plusDays(today(), S.days) : "", paid: [] });
    delete draft.keep;
  }
  function viewEdit() {
    const d = draft, b = S.biz, firstTime = !b.name;
    const field = (label, name, val, more = "", hint = "") => `<label class="bf">${label}<input name="${name}" value="${esc(val)}" autocomplete="off" ${more}>${hint ? `<small>${hint}</small>` : ""}</label>`;
    app.innerHTML = `
      <div class="ivtop"><h1>${d.id ? `Change ${esc(d.no)}` : "New invoice"}</h1><div class="bbtns">${btn(d.id ? "cancel-edit" : "home", "← Back")}</div></div>
      ${d.tip ? `<p class="bnote">${esc(d.tip)}</p>` : ""}
      <div class="ivedit"><form id="ivForm" class="ivform" novalidate>
        ${firstTime ? `<fieldset class="ivbox"><legend>Your business <small>We'll remember this</small></legend>
          ${field("Business name, or your own name", "bname", b.name, 'maxlength="80" placeholder="e.g. Ada\'s Kitchen"')}
          <div class="bform--2 bform">${field("Phone or WhatsApp", "bphone", b.phone, 'type="tel" maxlength="40"')}${field("Bank and account number", "bacct", b.acct, 'maxlength="80" placeholder="e.g. GTBank 0123456789"', "So they know where to pay")}</div></fieldset>` : ""}
        <fieldset class="ivbox"><legend>Who is it for?</legend>
          <label class="bf">Customer's name<input name="cname" list="ivCust" value="${esc(d.cust.name)}" maxlength="100" autocomplete="off" placeholder="e.g. Mrs Ada Obi"></label>
          <datalist id="ivCust">${S.customers.map((c) => `<option value="${esc(c.name)}">`).join("")}</datalist>
          <div class="bform bform--2">${field("Their WhatsApp <small>optional</small>", "cphone", d.cust.phone, 'type="tel" maxlength="40"')}${field("Their email <small>optional</small>", "cemail", d.cust.email, 'type="email" maxlength="200"')}</div>
        </fieldset>
        <fieldset class="ivbox"><legend>What did they buy?</legend>
          <div class="ivitems" id="ivItems"></div>
          ${btn("add-item", "+ Add another item", "bbtn--sm")}
          <p class="ivtotal"><span>Total</span><b id="ivTotal"></b></p>
        </fieldset>
        <fieldset class="ivbox"><legend>When should they pay?</legend>
          <div class="bbooks ivdue" role="group" aria-label="When should they pay">${[["0", "Today"], ["7", "In 7 days"], ["14", "In 14 days"], ["30", "In 30 days"], ["", "No date"]].map(([n, l]) => `<button type="button" class="bchip" data-due="${n}">${l}</button>`).join("")}</div>
          <div class="bform bform--2"><label class="bf">Or pick a date<input type="date" name="due" value="${d.due}"></label></div>
        </fieldset>
        <details class="ivbox ivextra" ${num(d.discount) || num(d.extra) || d.note || d.cust.address ? "open" : ""}><summary>Delivery, discount, note and more <small>optional</small></summary>
          <div class="bform bform--2">${field("Take off (discount)", "discount", d.discount, 'inputmode="decimal" placeholder="0"')}${field("Add on (delivery or other charge)", "extra", d.extra, 'inputmode="decimal" placeholder="0"')}</div>
          ${field("What is the added charge for?", "extraName", d.extraName, 'maxlength="60" placeholder="e.g. Delivery"')}
          <label class="bf">Note to your customer<textarea name="note" rows="2" maxlength="500" placeholder="e.g. Thank you for your order">${esc(d.note)}</textarea></label>
          ${field("Customer's address", "caddress", d.cust.address, 'maxlength="200"')}
          <div class="bform bform--2">${field("Invoice number", "no", d.no, 'maxlength="30"')}<label class="bf">Invoice date<input type="date" name="date" value="${d.date}"></label></div>
          <label class="bf">Currency<select name="cur">${Object.keys(CUR).map((c) => `<option value="${c}" ${c === d.cur ? "selected" : ""}>${CUR[c][1]}</option>`).join("")}</select></label>
        </details>
        <p class="oerr" id="ivErr" role="alert" hidden></p>
        <div class="bbtns ivsave"><button class="bbtn bbtn--neon bbtn--lg" type="submit">${d.id ? "Save changes" : "Save my invoice"} →</button></div>
      </form>
      <div class="ivside"><p class="ivside__t">What your customer will see</p><div id="ivPrev"></div></div></div>`;
    const f = $("ivForm");
    const paintItems = () => {
      $("ivItems").innerHTML = d.items.map((it, i) => `<div class="ivitem" data-i="${i}">
        <label class="bf ivitem__n">Item<input data-k="name" value="${esc(it.name)}" maxlength="120" placeholder="e.g. Birthday cake" autocomplete="off"></label>
        <label class="bf">How many<input data-k="qty" value="${esc(it.qty)}" inputmode="decimal" autocomplete="off"></label>
        <label class="bf">Price each<input data-k="price" value="${esc(it.price)}" inputmode="decimal" placeholder="0" autocomplete="off"></label>
        <button type="button" class="ivitem__x" data-rm="${i}" aria-label="Remove this item" ${d.items.length < 2 ? "hidden" : ""}>×</button></div>`).join("");
    };
    const pull = () => {
      f.querySelectorAll(".ivitem").forEach((row) => { const it = d.items[+row.dataset.i]; row.querySelectorAll("[data-k]").forEach((x) => { it[x.dataset.k] = x.value; }); });
      Object.assign(d, { discount: f.discount.value, extra: f.extra.value, extraName: f.extraName.value.trim(), note: f.note.value.trim(), no: f.no.value.trim() || numberFor(), date: f.date.value || today(), due: f.due.value, cur: f.cur.value });
      d.cust = { name: f.cname.value.trim(), phone: f.cphone.value.trim(), email: f.cemail.value.trim(), address: f.caddress.value.trim() };
      $("ivTotal").textContent = money(total(d), d.cur);
      f.querySelectorAll("[data-due]").forEach((b) => b.classList.toggle("is-on", b.dataset.due === "" ? !d.due : d.due === plusDays(d.date, +b.dataset.due)));
      const biz = firstTime ? { ...b, name: f.bname.value.trim(), phone: f.bphone.value.trim(), acct: f.bacct.value.trim() } : b;
      $("ivPrev").innerHTML = docHtml({ ...d, items: d.items.filter((i) => i.name || num(i.price)) }, biz);
      return biz;
    };
    paintItems(); pull();
    f.addEventListener("input", (e) => {
      if (e.target.name === "cname") {
        const c = S.customers.find((x) => x.name.toLowerCase() === e.target.value.trim().toLowerCase());
        if (c) { if (!f.cphone.value) f.cphone.value = c.phone || ""; if (!f.cemail.value) f.cemail.value = c.email || ""; if (!f.caddress.value) f.caddress.value = c.address || ""; }
      }
      pull();
    });
    f.addEventListener("click", (e) => {
      const due = e.target.closest("[data-due]"), rm = e.target.closest("[data-rm]");
      if (due) { f.due.value = due.dataset.due === "" ? "" : plusDays(f.date.value || today(), +due.dataset.due); pull(); }
      if (rm) { pull(); d.items.splice(+rm.dataset.rm, 1); paintItems(); pull(); }
      if (e.target.closest('[data-do="add-item"]')) { e.stopPropagation(); pull(); d.items.push({ name: "", qty: 1, price: "" }); paintItems(); pull(); const all = f.querySelectorAll(".ivitem__n input"); all[all.length - 1].focus(); }
    });
    f.addEventListener("submit", (e) => {
      e.preventDefault();
      const biz = pull(), err = (t, el) => { const p = $("ivErr"); p.textContent = t; p.hidden = false; if (el) el.focus(); };
      if (!biz.name) return err("Add your business name (or your own name) so they know who it's from.", f.bname);
      if (!d.cust.name) return err("Who is this invoice for? Add your customer's name.", f.cname);
      const items = d.items.filter((i) => String(i.name).trim() || num(i.price)).map((i) => ({ name: String(i.name).trim() || "Item", qty: num(i.qty) || 1, price: num(i.price) }));
      if (!items.length || !(sum(items, (i) => i.qty * i.price) > 0)) return err("Add at least one item with a price.", f.querySelector(".ivitem__n input"));
      if (items.some((i) => i.qty < 0 || i.price < 0)) return err("Prices and quantities can't be below zero. Use “Take off (discount)” instead.");
      if (total({ ...d, items }) <= 0) return err("The discount is as big as the bill. Please check it.", f.discount);
      if (S.invoices.some((v) => v.no === d.no && v.id !== d.id)) return err(`You already have an invoice numbered ${d.no}. Give this one another number.`, f.no);
      if (!d.id && !mayMake()) return;
      S.biz = { ...S.biz, ...biz };
      const rec = { id: d.id || uid(), no: d.no, date: d.date, due: d.due, cust: d.cust, items, discount: num(d.discount), extra: num(d.extra), extraName: d.extraName, note: d.note, cur: d.cur, paid: d.paid || [], made: d.made || Date.now() };
      const isNew = !d.id;
      if (isNew) {
        S.invoices.push(rec); S.currency = rec.cur; if (rec.no === numberFor()) S.next++;
        const m = today().slice(0, 7); S.made = { [m]: (S.made[m] || 0) + 1 };
        if (rec.due) { const n = daysBetween(rec.date, rec.due); if (n >= 0 && n <= 90) S.days = n; } else S.days = -1;
      } else S.invoices[S.invoices.findIndex((v) => v.id === rec.id)] = rec;
      const c = S.customers.find((x) => x.name.toLowerCase() === rec.cust.name.toLowerCase());
      if (c) Object.keys(rec.cust).forEach((k) => { if (rec.cust[k]) c[k] = rec.cust[k]; }); else S.customers.push({ id: uid(), ...rec.cust });
      save(); draft = null; go("one", rec.id); toast(isNew ? "Saved. Now send it." : "Changes saved.");
    });
  }

  // ---------- the invoice itself, on screen ----------
  function docHtml(v, b = S.biz, receipt) {
    const col = hasPlus() ? S.colour : COLOURS[0], sub = subtotal(v), p = paid(v);
    const payTo = [b.acct, b.holder].filter(Boolean).map(esc).join("<br>");
    return `<article class="ivdoc" style="--iv:${col}">
      <header><div>${b.logo ? `<img src="${b.logo}" alt="">` : ""}<b class="ivdoc__biz">${esc(b.name || "Your business")}</b><small>${[b.phone, b.email, b.address].filter(Boolean).map(esc).join("<br>")}</small></div>
        <div class="ivdoc__r"><span class="ivdoc__t">${receipt ? "RECEIPT" : "INVOICE"}</span><small>${esc(v.no)}<br>${niceDate(v.date)}</small></div></header>
      <div class="ivdoc__to"><div><small>${receipt ? "Received from" : "For"}</small><b>${esc(v.cust.name || "Your customer")}</b><small>${[v.cust.phone, v.cust.email, v.cust.address].filter(Boolean).map(esc).join("<br>")}</small></div>
        ${!receipt && v.due ? `<div class="ivdoc__r"><small>Please pay by</small><b>${niceDate(v.due)}</b></div>` : ""}</div>
      <table><thead><tr><th>Item</th><th>Qty</th><th>Price</th><th>Amount</th></tr></thead><tbody>${v.items.map((i) => `<tr><td>${esc(i.name || "Item")}</td><td>${num(i.qty) || 1}</td><td>${money(num(i.price), v.cur)}</td><td>${money(num(i.qty) * num(i.price), v.cur)}</td></tr>`).join("") || `<tr><td colspan="4" class="ivdoc__e">Your items will show here</td></tr>`}</tbody></table>
      <dl>${num(v.discount) || num(v.extra) ? `<dt>Items</dt><dd>${money(sub, v.cur)}</dd>` : ""}${num(v.discount) ? `<dt>Discount</dt><dd>−${money(num(v.discount), v.cur)}</dd>` : ""}${num(v.extra) ? `<dt>${esc(v.extraName || "Other charge")}</dt><dd>${money(num(v.extra), v.cur)}</dd>` : ""}
        ${p ? `<dt>Total</dt><dd>${money(total(v), v.cur)}</dd><dt>Paid so far</dt><dd>${money(p, v.cur)}</dd>` : ""}<dt class="is-t">${p ? (owed(v) ? "Still to pay" : "Paid in full") : "Total"}</dt><dd class="is-t">${money(p ? (owed(v) || total(v)) : total(v), v.cur)}</dd></dl>
      ${!receipt && payTo && owed(v) > 0 ? `<div class="ivdoc__pay"><small>Pay to</small><b>${payTo}</b></div>` : ""}
      ${v.note ? `<p class="ivdoc__note">${esc(v.note)}</p>` : ""}
      ${hasPlus() && S.hide ? "" : `<footer>Made with Xolve</footer>`}
    </article>`;
  }

  function viewOne(v) {
    const [k, t] = stateOf(v), done = isPaid(v);
    app.innerHTML = `
      <div class="ivtop"><div><h1>${esc(v.cust.name)}</h1><p class="bmuted">${esc(v.no)} · ${money(total(v), v.cur)} <span class="ivpill ivpill--${k}">${t}</span></p></div><div class="bbtns">${btn("home", "← All invoices")}</div></div>
      <div class="ivone">
        <div class="ivacts">
          <div class="bcard2"><h2>${done ? "Send a receipt" : "Send it"}</h2>
            <div class="ivbig">${btn(done ? "wa-receipt" : "wa", "💬 WhatsApp", "bbtn--neon bbtn--lg")}${btn(done ? "pdf-receipt" : "pdf", "📄 Download PDF", "bbtn--ink bbtn--lg")}</div>
            <div class="bbtns">${btn(done ? "mail-receipt" : "mail", "✉️ Email", "bbtn--sm")}${btn("copy", "Copy the message", "bbtn--sm")}${done ? btn("pdf", "The invoice as a PDF", "bbtn--sm") : ""}</div></div>
          ${done ? `<div class="bcard2 bcard2--ok"><h2>✓ Paid in full</h2></div>` : `<div class="bcard2"><h2>Have they paid?</h2><p class="bmuted">${money(owed(v), v.cur)} still to come.</p><div class="ivbig">${btn("paid", "✓ Yes, mark as paid", "bbtn--ink")}${btn("remind", "🔔 Remind them")}</div></div>`}
          ${(v.paid || []).length ? `<div class="bcard2"><h3>Payments</h3><ul class="ivpays">${v.paid.map((p, i) => `<li><span><b>${money(p.amt, v.cur)}</b><small>${niceDate(p.date)} · ${esc(p.how)}${p.booked ? " · in your Budget Planner" : ""}</small></span><button type="button" class="blink" data-undo="${i}">Remove</button></li>`).join("")}</ul></div>` : ""}
          <div class="bbtns">${btn("edit", "✏️ Change it", "bbtn--sm")}${btn("again", "Use it again", "bbtn--sm")}${btn("delete", "Delete", "bbtn--sm bbtn--bad")}</div>
        </div>
        <div class="ivside">${docHtml(v, S.biz)}</div>
      </div>`;
  }

  // ---------- words that go with it ----------
  const payLines = () => [S.biz.acct, S.biz.holder].filter(Boolean).join("\n");
  function wordsFor(v, receipt) {
    const hi = `Hello ${v.cust.name},`, from = S.biz.name;
    if (receipt) return `${hi}\n\nThank you. We've received your payment of ${money(paid(v), v.cur)} for invoice ${v.no}.\n\n${from}`;
    return `${hi}\n\nHere is your invoice ${v.no} for ${money(total(v), v.cur)}.\n${v.items.map((i) => `• ${i.qty > 1 ? i.qty + " × " : ""}${i.name}: ${money(i.qty * i.price, v.cur)}`).join("\n")}${num(v.discount) ? `\n• Discount: −${money(v.discount, v.cur)}` : ""}${num(v.extra) ? `\n• ${v.extraName || "Other charge"}: ${money(v.extra, v.cur)}` : ""}${paid(v) ? `\nPaid so far: ${money(paid(v), v.cur)}\nStill to pay: ${money(owed(v), v.cur)}` : ""}${v.due ? `\n\nPlease pay by ${niceDate(v.due)}.` : ""}${payLines() ? `\n\nPay to:\n${payLines()}` : ""}\n\nThank you,\n${from}`;
  }
  const reminder = (v, firm) => `Hello ${v.cust.name},\n\n${firm ? (v.due && !isLate(v) ? `Payment of ${money(owed(v), v.cur)} for invoice ${v.no} is due on ${niceDate(v.due)}. Please make sure it reaches us by then, or let us know today if there's a problem.` : `Invoice ${v.no} for ${money(owed(v), v.cur)}${v.due ? ` was due on ${niceDate(v.due)}` : ""} and we haven't received your payment yet. Please send it today, or let us know when to expect it.`) : `Just a friendly reminder that ${money(owed(v), v.cur)} for invoice ${v.no} is ${isLate(v) ? `now past its date (${niceDate(v.due)})` : v.due ? `due on ${niceDate(v.due)}` : "still open"}. If you've already paid, please ignore this, and thank you.`}`;
  const sign = () => `${payLines() ? `\n\nPay to:\n${payLines()}` : ""}\n\n${S.biz.name}`;
  function waNumber(phone, c) {
    let d = String(phone || "").replace(/[^\d+]/g, "");
    if (d.startsWith("+")) return d.slice(1);
    if (d.startsWith("00")) return d.slice(2);
    if (d.startsWith("0") && DIAL[c]) return DIAL[c] + d.slice(1);
    return d.length >= 11 ? d : "";
  }
  const waLink = (v, text) => `https://wa.me/${waNumber(v.cust.phone, v.cur)}?text=${encodeURIComponent(text)}`;
  async function copy(text) { try { await navigator.clipboard.writeText(text); toast("Copied."); } catch (e) { toast("Couldn't copy. Press and hold the words to copy them."); } }
  const mailto = (v, subject, text) => openSite(`mailto:${encodeURIComponent(v.cust.email || "")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`);

  // On phones the PDF itself goes to WhatsApp (or any app). Elsewhere we save the PDF and open the chat ready to send.
  async function sendWhatsApp(v, receipt) {
    const text = wordsFor(v, receipt);
    const phone = matchMedia("(pointer: coarse)").matches && navigator.canShare;
    const tab = phone || IS_DESKTOP ? null : window.open("about:blank", "_blank");
    try {
      const blob = await pdf(v, receipt), file = new File([blob], fileName(v, receipt), { type: "application/pdf" });
      if (phone && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], text }); return; } catch (e) { if (e.name === "AbortError") return; }
      }
      download(blob, file.name);
      const url = waLink(v, text);
      if (tab) { tab.opener = null; tab.location.href = url; } else openSite(url);
      toast("WhatsApp is opening with your message. Attach the PDF we just saved for you.");
    } catch (e) { if (tab) tab.close(); toast(e.message || "That didn't work. Try Download PDF instead."); }
  }

  // ---------- PDF ----------
  const VENDOR = "/budget/vendor/";
  const loaded = {};
  const script = (src) => loaded[src] || (loaded[src] = new Promise((ok, no) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => { delete loaded[src]; no(new Error("Couldn't load the PDF maker. Check your internet and try again.")); }; document.head.appendChild(s); }));
  const fonts = {};
  async function font(name) {
    if (fonts[name]) return fonts[name];
    const r = await fetch(VENDOR + "fonts/" + name); if (!r.ok) throw new Error("Couldn't load the PDF maker. Check your internet and try again.");
    const a = new Uint8Array(await r.arrayBuffer()); let s = "";
    for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000));
    return (fonts[name] = btoa(s));
  }
  // The PDF font has Latin letters and ₦ $ £ €. Other marks fall back to the plain letter (Ọlá → Olá) and emojis are left out.
  const plain = (s) => String(s ?? "").replace(/₵/g, "¢").replace(/GH¢/g, "GHS ").replace(/₹/g, "Rs ").split("").map((c) => (c.charCodeAt(0) < 256 || /[₦€–—‘’“”•…−×]/.test(c) ? c : c.normalize("NFD").replace(/[^\x20-\xFF]/g, ""))).join("").replace(/−/g, "-");
  const fileName = (v, receipt) => `${receipt ? "Receipt" : "Invoice"} ${v.no} ${v.cust.name}`.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\p{L}\p{N} \-]+/gu, "").trim() + ".pdf";
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  async function pdf(v, receipt) {
    await script(VENDOR + "jspdf.umd.min.js");
    const doc = new window.jspdf.jsPDF({ unit: "pt", format: "a4" });
    doc.addFileToVFS("n.ttf", await font("NotoSans-Regular.ttf")); doc.addFont("n.ttf", "Noto", "normal");
    doc.addFileToVFS("b.ttf", await font("NotoSans-Bold.ttf")); doc.addFont("b.ttf", "Noto", "bold");
    const b = S.biz, L = 48, R = 547, col = rgb(hasPlus() ? S.colour : COLOURS[0]), m = (n) => money(n, v.cur);
    const put = (t, x, y, o = {}) => { doc.setFont("Noto", o.bold ? "bold" : "normal"); doc.setFontSize(o.size || 10); doc.setTextColor(...(o.col || [10, 10, 10])); doc.text(Array.isArray(t) ? t.map(plain) : plain(t), x, y, { align: o.right ? "right" : "left" }); };
    const wrap = (t, w, size, bold) => { doc.setFont("Noto", bold ? "bold" : "normal"); doc.setFontSize(size); return doc.splitTextToSize(plain(t), w); };
    const grey = [91, 100, 112];
    let y = 56;
    if (b.logo) { try { const p = doc.getImageProperties(b.logo), s = Math.min(130 / p.width, 56 / p.height); doc.addImage(b.logo, p.fileType, L, 40, p.width * s, p.height * s); y = 40 + p.height * s + 22; } catch (e) { /* not a picture jsPDF can draw */ } }
    const nameLines = wrap(b.name, 300, 16, true);
    put(nameLines, L, y, { bold: true, size: 16 }); y += nameLines.length * 19;
    [b.phone, b.email, b.address].filter(Boolean).forEach((t) => { const w = wrap(t, 290, 9.5); put(w, L, y, { size: 9.5, col: grey }); y += w.length * 13; });
    put(receipt ? "RECEIPT" : "INVOICE", R, 60, { bold: true, size: 24, right: true, col });
    put(v.no, R, 80, { size: 10.5, right: true, bold: true }); put(niceDate(v.date), R, 95, { size: 10, right: true, col: grey });
    y = Math.max(y, 112) + 8; doc.setDrawColor(...col); doc.setLineWidth(2); doc.line(L, y, R, y); y += 24;
    put(receipt ? "Received from" : "For", L, y, { size: 9, col: grey });
    if (!receipt && v.due) { put("Please pay by", R, y, { size: 9, col: grey, right: true }); put(niceDate(v.due), R, y + 16, { bold: true, size: 12, right: true }); }
    y += 16; const cn = wrap(v.cust.name, 300, 12, true); put(cn, L, y, { bold: true, size: 12 }); y += cn.length * 15;
    [v.cust.phone, v.cust.email, v.cust.address].filter(Boolean).forEach((t) => { const w = wrap(t, 300, 9.5); put(w, L, y, { size: 9.5, col: grey }); y += w.length * 13; });
    y += 14;
    const head = () => { doc.setFillColor(...col); doc.rect(L, y, R - L, 24, "F"); const o = { bold: true, size: 9.5, col: [255, 255, 255] }; put("Item", L + 10, y + 16, o); put("Qty", 345, y + 16, { ...o, right: true }); put("Price", 445, y + 16, { ...o, right: true }); put("Amount", R - 10, y + 16, { ...o, right: true }); y += 24; };
    const room = (h, again) => { if (y + h > 770) { doc.addPage(); y = 56; if (again) head(); } };
    head();
    v.items.forEach((i) => {
      const w = wrap(i.name, 235, 10), h = Math.max(26, w.length * 14 + 12); room(h, true);
      put(w, L + 10, y + 17); put(String(i.qty), 345, y + 17, { right: true }); put(m(i.price), 445, y + 17, { right: true }); put(m(i.qty * i.price), R - 10, y + 17, { right: true, bold: true });
      y += h; doc.setDrawColor(226, 228, 231); doc.setLineWidth(.7); doc.line(L, y, R, y);
    });
    const line = (k, val, big) => { room(28); y += big ? 26 : 18; put(k, 380, y, { right: true, size: big ? 12 : 10, bold: big, col: big ? [10, 10, 10] : grey }); put(val, R - 10, y, { right: true, size: big ? 15 : 10, bold: big, col: big ? col : [10, 10, 10] }); };
    y += 4;
    if (num(v.discount) || num(v.extra)) line("Items", m(subtotal(v)));
    if (num(v.discount)) line("Discount", "-" + m(v.discount));
    if (num(v.extra)) line(v.extraName || "Other charge", m(v.extra));
    const p = paid(v);
    if (p) { line("Total", m(total(v))); line("Paid so far", m(p)); line(owed(v) ? "Still to pay" : "Paid in full", m(owed(v) || total(v)), true); } else line("Total", m(total(v)), true);
    if (receipt) (v.paid || []).forEach((x) => { room(16); y += 16; put(`${niceDate(x.date)}: ${m(x.amt)} by ${x.how.toLowerCase()}`, R - 10, y, { right: true, size: 9.5, col: grey }); });
    const pay = [b.acct, b.holder].filter(Boolean);
    if (!receipt && pay.length && owed(v) > 0) { const h = 30 + pay.length * 16; room(h + 30); y += 28; doc.setFillColor(244, 245, 246); doc.roundedRect(L, y, R - L, h, 6, 6, "F"); put("Pay to", L + 14, y + 18, { size: 9, col: grey }); pay.forEach((t, i) => put(t, L + 14, y + 35 + i * 16, { bold: true, size: 11.5 })); y += h; }
    if (v.note) { const w = wrap(v.note, R - L, 10); room(w.length * 14 + 26); y += 28; put(w, L, y, { col: [42, 46, 51] }); }
    const n = doc.getNumberOfPages();
    for (let i = 1; i <= n; i++) { doc.setPage(i); if (!(hasPlus() && S.hide)) put("Made with Xolve · xolve-it.pages.dev/invoices", L, 815, { size: 8, col: [140, 146, 156] }); if (n > 1) put(`Page ${i} of ${n}`, R, 815, { size: 8, right: true, col: [140, 146, 156] }); }
    return doc.output("blob");
  }
  function download(blob, name) { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
  async function savePdf(v, receipt) { toast("Making your PDF…"); try { download(await pdf(v, receipt), fileName(v, receipt)); toast("Saved to your downloads."); } catch (e) { toast(e.message); } }

  // ---------- the Budget Planner on this device ----------
  // A payment is added to their business budget as money in; the plan itself is untouched.
  function budgetBook(c) {
    const B = read(BUDGET_KEY);
    if (!B || B.demo || !Array.isArray(B.books) || !Array.isArray(B.tx) || (c && B.currency !== c)) return null;
    const bk = B.books.find((x) => x.kind === "business" && x.id === B.book) || B.books.find((x) => x.kind === "business") || (B.books.length === 1 ? B.books[0] : null);
    return bk ? { B, bk } : null;
  }
  const saveBudget = (B) => { if (!write(BUDGET_KEY, B)) return false; const y = read(SYNC_KEY); if (y && y.on) write(SYNC_KEY, { ...y, dirty: true }); return true; };
  function book(v, p) {
    const x = budgetBook(v.cur); if (!x) return false;
    const acct = (x.B.accounts || []).find((a) => p.how === "Cash" ? /cash/i.test(a) : /bank|opay|kuda|moniepoint|palmpay|pos/i.test(a)) || x.B.lastAcct || (x.B.accounts || [])[0] || "Cash";
    x.B.tx.push({ id: p.id, book: x.bk.id, kind: "in", amt: p.amt, date: p.date, acct, note: `${v.cust.name} · ${v.no}`.slice(0, 80), src: "invoice" });
    return saveBudget(x.B) && x.bk.name;
  }
  function unbook(p) { const B = read(BUDGET_KEY); if (!B || !Array.isArray(B.tx)) return; const n = B.tx.length; B.tx = B.tx.filter((t) => t.id !== p.id); if (B.tx.length !== n) saveBudget(B); }

  // ---------- pop-ups ----------
  const top = (t) => `<div class="sheet__top"><h2 id="sheetTitle">${t}</h2><button class="sheet__x" type="button" data-close aria-label="Close">×</button></div>`;
  const show = (html, wide) => { sheet.classList.toggle("sheet--wide", !!wide); sheet.innerHTML = html; if (!sheet.open) sheet.showModal(); };

  function openPaid(v) {
    const x = budgetBook(v.cur);
    show(`<form class="sheet__in" id="payForm" novalidate>${top("Money received")}
      <label class="bf">How much did they pay?<input class="bamount" name="amt" inputmode="decimal" value="${owed(v)}" autocomplete="off"></label>
      <div class="bform bform--2"><label class="bf">When?<input type="date" name="date" value="${today()}" max="${today()}"></label><label class="bf">How?<select name="how">${HOW.map((h) => `<option>${h}</option>`).join("")}</select></label></div>
      ${x ? `<label class="bcheck"><input type="checkbox" name="book" checked> <span>Also add it to my Budget Planner as money in (${esc(x.bk.name)})</span></label>` : ""}
      <p class="oerr" id="payErr" role="alert" hidden></p>
      <div class="bbtns"><button class="bbtn bbtn--neon" type="submit">Save</button></div></form>`);
    const f = $("payForm"); f.amt.select();
    f.addEventListener("submit", (e) => {
      e.preventDefault(); const amt = r2(num(f.amt.value)), err = (t) => { $("payErr").textContent = t; $("payErr").hidden = false; };
      if (amt <= 0) return err("Type how much they paid.");
      if (amt > owed(v)) return err(`That's more than the ${money(owed(v), v.cur)} they owe.`);
      const p = { id: uid(), amt, date: f.date.value || today(), how: f.how.value };
      const where = f.book && f.book.checked ? book(v, p) : ""; if (where) p.booked = true;
      v.paid = [...(v.paid || []), p]; save(); sheet.close(); render();
      toast((isPaid(v) ? "Paid in full. Send them a receipt?" : `Saved. ${money(owed(v), v.cur)} still to come.`) + (where ? " It's in your Budget Planner too." : ""));
    });
  }

  function openRemind(v) {
    show(`<div class="sheet__in">${top("Remind " + esc(v.cust.name))}
      <div class="bseg" role="group" aria-label="How should it sound"><button type="button" class="is-on" data-tone="friendly">Friendly</button><button type="button" data-tone="firm">Firm but polite</button></div>
      <label class="bf">Your message<textarea id="remText" rows="7" maxlength="2000">${esc(reminder(v))}</textarea><small>${payLines() ? "We add your payment details and business name underneath." : "We add your business name underneath."}</small></label>
      <p id="remAi" class="ivai" hidden><button type="button" class="bbtn bbtn--sm" id="remGo">✨ Write it a different way</button> <span class="bsmall bmuted" id="remMsg"></span></p>
      <div class="bbtns"><button type="button" class="bbtn bbtn--neon" id="remWa">💬 Send on WhatsApp</button><button type="button" class="bbtn" id="remMail">✉️ Email</button><button type="button" class="bbtn" id="remCopy">Copy</button></div></div>`);
    const ta = $("remText"); let tone = "friendly";
    sheet.querySelectorAll("[data-tone]").forEach((b) => b.addEventListener("click", () => { tone = b.dataset.tone; sheet.querySelectorAll("[data-tone]").forEach((x) => x.classList.toggle("is-on", x === b)); ta.value = reminder(v, tone === "firm"); }));
    const full = () => ta.value.trim() + sign();
    $("remWa").addEventListener("click", () => openSite(waLink(v, full())));
    $("remMail").addEventListener("click", () => mailto(v, `Reminder: invoice ${v.no}`, full()));
    $("remCopy").addEventListener("click", () => copy(full()));
    if (window.XolveAI) XolveAI.when((st) => { const a = $("remAi"); if (!a) return; a.hidden = false; $("remMsg").textContent = `Sends this invoice's number, amount and date to ${XolveAI.who(st)}. Your customer's name stays here.${st.shared ? " Google may use what it is sent to improve its products." : ""}`; });
    $("remGo").addEventListener("click", async () => {
      if (!ACCOUNT) return signIn("remind");
      const b = $("remGo"), msg = $("remMsg"); b.disabled = true; msg.textContent = "Writing…";
      try {
        const r = await XolveAI.ask("remind", { tone, currency: v.cur, facts: `Customer: [NAME]\nInvoice number: ${v.no}\nAmount still to pay: ${money(owed(v), v.cur)}\n${v.due ? `Due date: ${niceDate(v.due)} (${isLate(v) ? plural(daysBetween(v.due, today()), "day") + " late" : "not late yet"})` : "No due date was set"}` });
        ta.value = r.message.replaceAll("[NAME]", v.cust.name); msg.textContent = "Read it through before you send it.";
      } catch (e) { msg.textContent = e.message; } finally { b.disabled = false; }
    });
  }

  function openSummary() {
    if (!hasPlus()) return openPlus("summary");
    const by = {}; S.invoices.forEach((v) => { const k = v.cust.name + "|" + v.cur; (by[k] = by[k] || { name: v.cust.name, cur: v.cur, n: 0, t: 0, o: 0 }); by[k].n++; by[k].t = r2(by[k].t + total(v)); by[k].o = r2(by[k].o + owed(v)); });
    const months = {}; S.invoices.forEach((v) => (v.paid || []).forEach((p) => { const k = p.date.slice(0, 7) + "|" + v.cur; months[k] = r2((months[k] || 0) + p.amt); }));
    show(`<div class="sheet__in">${top("Sales summary")}
      <h3>Money received each month</h3><div class="table-wrap"><table class="ivtab"><tbody>${Object.keys(months).sort().reverse().slice(0, 24).map((k) => { const [m, c] = k.split("|"); return `<tr><td>${new Date(m + "-15T12:00").toLocaleDateString("en-GB", { month: "long", year: "numeric" })}</td><td>${money(months[k], c)}</td></tr>`; }).join("") || "<tr><td>No payments recorded yet.</td></tr>"}</tbody></table></div>
      <h3>By customer</h3><div class="table-wrap"><table class="ivtab"><thead><tr><th>Customer</th><th>Invoices</th><th>Total</th><th>Still owes</th></tr></thead><tbody>${Object.values(by).sort((a, b) => b.t - a.t).map((c) => `<tr><td>${esc(c.name)}</td><td>${c.n}</td><td>${money(c.t, c.cur)}</td><td>${c.o ? money(c.o, c.cur) : "–"}</td></tr>`).join("") || `<tr><td colspan="4">No invoices yet.</td></tr>`}</tbody></table></div>
      <div class="bbtns"><button type="button" class="bbtn bbtn--ink" id="csv">Download as a spreadsheet</button></div></div>`, true);
    $("csv").addEventListener("click", () => {
      const cell = (x) => { let s = String(x ?? ""); if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
      const rows = [["Invoice", "Date", "Due", "Customer", "Items", "Currency", "Total", "Paid", "Still owed", "Status"], ...S.invoices.map((v) => [v.no, v.date, v.due, v.cust.name, v.items.map((i) => `${i.qty} x ${i.name}`).join("; "), v.cur, total(v), paid(v), owed(v), stateOf(v)[1]])];
      download(new Blob(["\ufeff" + rows.map((r) => r.map(cell).join(",")).join("\r\n")], { type: "text/csv" }), `Invoices ${today()}.csv`);
    });
  }

  // ---------- Invoice Plus ----------
  function openPlus(why) {
    const P = window.XolvePricing, c = S.currency === "NGN" ? "NGN" : (P && P.currency) || "NGN";
    const m = P ? P.amount("invoicePlus", c) : 0, y = P ? P.amount("invoicePlus", c, true) : 0;
    const f = (n) => money(n, c);
    show(`<div class="sheet__in">${top("Invoice Plus")}
      <p>${why === "limit" ? `You've made your ${FREE_A_MONTH} free invoices this month. Everything you've made stays yours, and new free ones start on the 1st.` : why === "summary" ? "Your sales summary is part of Invoice Plus." : "For when invoices are a regular part of your week."}</p>
      <ul class="ivperks"><li><b>As many invoices as you like</b></li><li><b>Your own colour</b>, and no “Made with Xolve” line</li><li><b>Sales summary:</b> what came in each month, and who buys the most</li><li id="plusAi" hidden><b>60 AI helps a month</b> instead of 10</li></ul>
      <div class="bpay"><button type="button" class="bpay__opt" data-cycle="month"><b>Monthly</b><span class="bpay__amt">${f(m)}</span><small>for 1 month</small></button>
        <button type="button" class="bpay__opt is-star" data-cycle="year"><span class="bpay__tag">Best value</span><b>Yearly</b><span class="bpay__amt">${f(y)}</span><small>${12 * m > y ? `for 12 months · you save ${f(12 * m - y)}` : "for 12 months"}</small></button></div>
      <p class="bsmall bmuted">Already on <b>Business Plus</b> or <b>Business Pro</b>? Invoice Plus is included: ${ACCOUNT ? "open this page again after you upgrade." : `<button type="button" class="blink" id="plusIn">sign in</button> and it switches on.`}</p>
      <p class="bpay__safe">${c === "NGN" ? "🔒 You pay on Paystack's secure page. Xolve never sees your card or bank details. No automatic charges: each payment covers the time you choose." : "We'll send you payment details. Nothing is charged automatically."}</p>
      <p id="plusMsg" class="bsmall" role="status"></p></div>`);
    if (window.XolveAI) XolveAI.when(() => { const e = $("plusAi"); if (e) e.hidden = false; });
    const i = $("plusIn"); if (i) i.addEventListener("click", () => signIn("plus"));
    sheet.querySelectorAll("[data-cycle]").forEach((b) => b.addEventListener("click", () => buy(b.dataset.cycle, c)));
  }
  const askForIt = (cycle) => openSite(`/start/budget/?plan=invoice-plus${cycle === "year" ? "&billing=year" : ""}#order`);
  async function buy(cycle, c) {
    const msg = (t, bad) => { const e = $("plusMsg"); e.textContent = t; e.classList.toggle("bbad", !!bad); };
    if (!ACCOUNT) { msg("First, create your free Xolve account so we know who paid. We'll bring you straight back."); return setTimeout(() => signIn("plus"), 900); }
    if (c !== "NGN" || ACCOUNT.payOnline === false) return askForIt(cycle);
    const all = sheet.querySelectorAll("[data-cycle]"); all.forEach((x) => { x.disabled = true; }); msg("Opening Paystack's secure page…");
    try {
      const r = await fetch(API + "pay/start", { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify({ id: installId(), plan: "invoice-plus", cycle, app: APP }) });
      const d = await r.json().catch(() => ({}));
      if (r.status === 503) return askForIt(cycle);
      if (!d.ok || !d.url) throw new Error(d.error || "The payment page didn't open. Please try again.");
      if (IS_DESKTOP) { const was = ACCOUNT.invoicesUntil; openSite(d.url); msg("Finish paying in your browser. This window switches on by itself."); return waitFor(() => ACCOUNT.invoicesUntil && ACCOUNT.invoicesUntil !== was, thanks); }
      location.href = d.url;
    } catch (e) { msg(e.message, true); all.forEach((x) => { x.disabled = false; }); }
  }
  function thanks() { render(); show(`<div class="sheet__in bpaid">${top("Thank you! 🎉")}<p><b>Invoice Plus is on${ACCOUNT && ACCOUNT.invoicesUntil ? `, paid up to ${niceDate(ACCOUNT.invoicesUntil)}` : ""}.</b></p><p class="bmuted">Paystack has emailed you a receipt. Pick your colour in Settings.</p><div class="bbtns"><button class="bbtn bbtn--neon" type="button" data-close>Let's go</button></div></div>`); }
  async function backFromPaying() {
    const q = new URLSearchParams(location.search), ref = q.get("reference") || q.get("trxref");
    if (!q.has("paid") || !ref) return;
    history.replaceState(null, "", location.pathname); toast("Checking your payment…");
    for (let i = 0; i < 8; i++) {
      try {
        const r = await fetch(API + "pay/verify?ref=" + encodeURIComponent(ref), { cache: "no-store" }), d = await r.json();
        if (d.status === "paid") { if (ACCOUNT) { ACCOUNT.invoicesUntil = d.planUntil || ""; write(ACCOUNT_KEY, ACCOUNT); } await refreshAccount(); return thanks(); }
        if (d.status === "failed") return toast("That payment didn't go through, so nothing was charged. You can try again any time.");
        if (r.status === 404) return toast(`We couldn't find that payment. If money left your account, email ${EMAIL}.`);
      } catch (e) { /* offline for a moment */ }
      await new Promise((ok) => setTimeout(ok, 3000));
    }
    toast("Your payment is still being confirmed. Check back in a few minutes.");
  }

  // ---------- settings ----------
  function viewSettings() {
    const b = S.biz, plus = hasPlus();
    app.innerHTML = `<div class="ivtop"><h1>Settings</h1><div class="bbtns">${btn("home", "← Back")}</div></div>
      <div class="ivset"><form class="bcard2 bform" id="setForm"><h2>Your business</h2>
        <label class="bf">Business name<input name="name" value="${esc(b.name)}" maxlength="80"></label>
        <div class="bform bform--2"><label class="bf">Phone or WhatsApp<input name="phone" type="tel" value="${esc(b.phone)}" maxlength="40"></label><label class="bf">Email<input name="email" type="email" value="${esc(b.email)}" maxlength="200"></label></div>
        <label class="bf">Address<input name="address" value="${esc(b.address)}" maxlength="200"></label>
        <div class="bform bform--2"><label class="bf">Bank and account number<input name="acct" value="${esc(b.acct)}" maxlength="80" placeholder="e.g. GTBank 0123456789"></label><label class="bf">Name on the account<input name="holder" value="${esc(b.holder)}" maxlength="80"></label></div>
        <div class="ivlogo">${b.logo ? `<img src="${b.logo}" alt="Your logo">` : ""}<label class="bbtn bbtn--sm">${b.logo ? "Change logo" : "Add your logo"}<input type="file" id="logoIn" accept="image/*" hidden></label>${b.logo ? btn("no-logo", "Remove", "bbtn--sm") : ""}</div>
        <h2>Your invoices</h2>
        <div class="bform bform--2"><label class="bf">Usual currency<select name="currency">${Object.keys(CUR).map((c) => `<option value="${c}" ${c === S.currency ? "selected" : ""}>${CUR[c][1]}</option>`).join("")}</select></label><label class="bf">Next number<input name="next" value="${esc(numberFor())}" maxlength="24"></label></div>
        <label class="bf">Note on every invoice <small>optional</small><input name="note" value="${esc(S.note)}" maxlength="300" placeholder="e.g. Thank you for your business"></label>
        <div class="bf">Colour ${plus ? "" : "<small>Part of Invoice Plus</small>"}<div class="ivcols" role="radiogroup" aria-label="Colour">${COLOURS.map((c, i) => `<label style="--c:${c}"><input type="radio" name="colour" value="${c}" ${c === S.colour ? "checked" : ""} ${plus || !i ? "" : "disabled"} aria-label="Colour ${i + 1}"><span></span></label>`).join("")}</div></div>
        <label class="bcheck"><input type="checkbox" name="hide" ${S.hide && plus ? "checked" : ""} ${plus ? "" : "disabled"}> <span>Leave out the “Made with Xolve” line${plus ? "" : " (Invoice Plus)"}</span></label>
        <p class="oerr" id="setErr" role="alert" hidden></p>
        <div class="bbtns"><button class="bbtn bbtn--neon" type="submit">Save</button></div></form>
      <div class="ivset__side"><div class="bcard2"><h2>Your plan</h2><p>${plus ? `<b>Invoice Plus is on.</b> ${inBusinessPlan() ? "It's part of your business plan." : `Paid up to ${niceDate(ACCOUNT.invoicesUntil)}.`}` : `<b>Free.</b> ${plural(freeLeft(), "invoice")} left this month.`}</p><div class="bbtns">${plus && inBusinessPlan() ? "" : btn("plus", plus ? "Add more time" : "See Invoice Plus", "bbtn--sm")}${ACCOUNT ? "" : btn("signin", "Sign in", "bbtn--sm")}</div></div>
        <div class="bcard2"><h2>Keep them safe</h2><p class="bmuted">Your invoices live only on this device. Download a copy now and then.</p><div class="bbtns">${btn("backup", "Download a backup", "bbtn--sm bbtn--ink")}<label class="bbtn bbtn--sm">Restore from a backup<input type="file" id="restore" accept="application/json,.json" hidden></label></div></div></div></div>`;
    const f = $("setForm");
    f.addEventListener("submit", (e) => {
      e.preventDefault(); const m = /^(.*?)(\d{1,9})$/.exec(f.next.value.trim());
      if (!m) { $("setErr").textContent = "The next number needs to end in digits, like INV-0001."; $("setErr").hidden = false; return; }
      ["name", "phone", "email", "address", "acct", "holder"].forEach((k) => { b[k] = f[k].value.trim(); });
      S.currency = f.currency.value; S.prefix = m[1]; S.next = Math.max(1, +m[2]); S.digits = m[2].length; S.note = f.note.value.trim();
      if (plus) { S.colour = f.colour.value; S.hide = f.hide.checked; }
      save(); toast("Saved."); go("home");
    });
    $("logoIn").addEventListener("change", async (e) => { const file = e.target.files[0]; if (!file) return; try { b.logo = await shrink(file); save(); viewSettings(); toast("Logo added."); } catch (x) { toast("That picture couldn't be read. Try a JPG or PNG."); } });
    $("restore").addEventListener("change", async (e) => {
      const file = e.target.files[0]; if (!file) return;
      try {
        const d = JSON.parse(await file.text()); if (!good(d) || d.app !== "xolve-invoices") throw 0;
        if (S.invoices.length && !confirm(`Replace the ${plural(S.invoices.length, "invoice")} on this device with the ${d.invoices.length} in this backup?`)) return;
        S = clean(d); save(); go("home"); toast(`${plural(S.invoices.length, "invoice")} restored.`);
      } catch (x) { toast("That isn't an Invoice Maker backup."); }
      e.target.value = "";
    });
  }
  // A backup is a file someone could have edited: keep only the shapes we expect.
  function clean(d) {
    const s = (v, n = 200) => String(v ?? "").slice(0, n), base = fresh(), date = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : ""), idOf = (v) => (/^[a-z0-9]{4,24}$/.test(v) ? v : uid());
    const who = (c = {}) => ({ name: s(c.name, 100), phone: s(c.phone, 40), email: s(c.email), address: s(c.address) });
    const bz = d.biz || {};
    return { ...base, biz: { ...base.biz, ...who(bz), bank: "", holder: s(bz.holder, 80), acct: s(bz.acct, 80), logo: /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(bz.logo) ? bz.logo : "" },
      currency: CUR[d.currency] ? d.currency : "NGN", colour: COLOURS.includes(d.colour) ? d.colour : COLOURS[0], prefix: s(d.prefix, 20), next: Math.max(1, Math.floor(num(d.next)) || 1), digits: Math.min(9, Math.max(1, Math.floor(num(d.digits)) || 4)), days: Number.isInteger(d.days) ? d.days : 7, note: s(d.note, 300), hide: !!d.hide,
      made: S.made, customers: d.customers.slice(0, 5000).map((c) => ({ id: uid(), ...who(c) })),
      invoices: d.invoices.slice(0, 20000).map((v) => ({ id: idOf(v.id), no: s(v.no, 30), date: date(v.date) || today(), due: date(v.due), cust: who(v.cust), items: (Array.isArray(v.items) ? v.items : []).map((i) => ({ name: s(i.name, 120), qty: num(i.qty) || 1, price: num(i.price) })), discount: num(v.discount), extra: num(v.extra), extraName: s(v.extraName, 60), note: s(v.note, 500), cur: CUR[v.cur] ? v.cur : "NGN", made: num(v.made), paid: (Array.isArray(v.paid) ? v.paid : []).map((p) => ({ id: idOf(p.id), amt: num(p.amt), date: date(p.date) || today(), how: HOW.includes(p.how) ? p.how : "Other", booked: !!p.booked })) })) };
  }
  function shrink(file) {
    return new Promise((ok, no) => {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onerror = () => { URL.revokeObjectURL(url); no(new Error("bad")); };
      img.onload = () => { const s = Math.min(1, 360 / Math.max(img.width, img.height)), c = document.createElement("canvas"); c.width = Math.max(1, Math.round(img.width * s)); c.height = Math.max(1, Math.round(img.height * s)); c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); ok(c.toDataURL("image/png")); };
      img.src = url;
    });
  }

  // ---------- buttons ----------
  function act(k) {
    const v = S.invoices.find((x) => x.id === openId);
    switch (k) {
      case "new": if (mayMake()) { startDraft(); go("edit"); } return;
      case "home": draft = null; return go("home");
      case "cancel-edit": { const id = draft.id; draft = null; return go("one", id); }
      case "settings": return go("settings");
      case "plus": return openPlus();
      case "signin": return signIn("settings");
      case "summary": return openSummary();
      case "no-logo": S.biz.logo = ""; save(); return viewSettings();
      case "backup": return download(new Blob([JSON.stringify({ app: "xolve-invoices", saved: new Date().toISOString(), ...S }, null, 1)], { type: "application/json" }), `Xolve invoices backup ${today()}.json`);
    }
    if (!v) return;
    switch (k) {
      case "wa": return sendWhatsApp(v);
      case "wa-receipt": return sendWhatsApp(v, true);
      case "pdf": return savePdf(v);
      case "pdf-receipt": return savePdf(v, true);
      case "mail": case "mail-receipt": { const rc = k === "mail-receipt"; return savePdf(v, rc).then(() => { mailto(v, `${rc ? "Receipt" : "Invoice"} ${v.no} from ${S.biz.name}`, wordsFor(v, rc)); toast("Your email is opening. Attach the PDF we just saved for you."); }); }
      case "copy": return copy(wordsFor(v, isPaid(v)));
      case "paid": return openPaid(v);
      case "remind": return openRemind(v);
      case "edit": startDraft({ ...v, keep: 1 }); return go("edit");
      case "again": if (mayMake()) { startDraft({ ...v, made: 0 }); go("edit"); toast("Copied into a new invoice."); } return;
      case "delete": if (!confirm(`Delete invoice ${v.no} for ${v.cust.name}? This can't be undone.`)) return; S.invoices = S.invoices.filter((x) => x.id !== v.id); save(); go("home"); return toast("Deleted.");
    }
  }
  document.addEventListener("click", (e) => {
    const d = e.target.closest("[data-do]"); if (d) return act(d.dataset.do);
    const o = e.target.closest("[data-open]"); if (o) return go("one", o.dataset.open);
    const f = e.target.closest("[data-f]"); if (f) { filter = f.dataset.f; return viewHome(); }
    const u = e.target.closest("[data-undo]");
    if (u) { const v = S.invoices.find((x) => x.id === openId), p = v && v.paid[+u.dataset.undo]; if (p && confirm(`Remove this ${money(p.amt, v.cur)} payment?${p.booked ? " It comes out of your Budget Planner too." : ""}`)) { if (p.booked) unbook(p); v.paid.splice(+u.dataset.undo, 1); save(); render(); } return; }
    if (e.target === sheet || e.target.closest("[data-close]")) { if (sheet.open) sheet.close(); return; }
    const a = IS_DESKTOP && e.target.closest("a[href]");
    if (a) { const h = a.getAttribute("href"); if (/^(#|\.\.\/)/.test(h)) return; e.preventDefault(); openSite(h); }
  });
  window.addEventListener("storage", (e) => { if (e.key === KEY && view !== "edit") { const d = read(KEY); if (good(d)) { S = { ...fresh(), ...d, biz: { ...fresh().biz, ...d.biz } }; render(); } } });
  window.addEventListener("focus", () => { refreshAccount(); });

  // ---------- start ----------
  if (IS_DESKTOP) { const b = $("back"); b.href = "../budget/index.html"; b.textContent = "← Budget Planner"; document.querySelector(".top__logo").href = "../budget/index.html"; }
  const signed = takeSignIn();
  let startNew = false;
  const ready = window.XolvePricing ? window.XolvePricing.ready.catch(() => null) : Promise.resolve();
  if (new URLSearchParams(location.search).has("new")) history.replaceState(null, "", location.pathname), startNew = mayMake();
  if (startNew) { S.currency = S.currency || defaultCurrency(); startDraft(); view = "edit"; }
  render();
  ready.then(() => { if (!S.invoices.length && !read(KEY) && view === "home") { S.currency = defaultCurrency(); } if (signed) afterSignIn(); });
  refreshAccount();
  backFromPaying();
})();
