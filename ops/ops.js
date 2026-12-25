/* =====================================================================
   XOLVE OPS: the team's operating dashboard.
   Same administrative idea as the Ledger Terminal: staff sign in, their
   level decides what they can see and do, every change is logged, and
   money owed is always worked out from the records.
   All data lives behind the Xolve API (/api/ops); this page only shows it.
   ===================================================================== */
(() => {
  "use strict";
  const LOCAL = ["localhost", "127.0.0.1"].includes(location.hostname);
  const API = LOCAL ? "http://localhost:7199/api/ops/" : "https://jpcontact-api-1621e5.azurewebsites.net/api/ops/";
  const TOKEN_KEY = "xolve-ops-token";

  const S = { token: sessionStorage.getItem(TOKEN_KEY) || "", me: null, d: null, filters: {}, report: null };
  const app = document.getElementById("app");

  // ---------------------------------------------------------------- helpers
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const SYM = { NGN: "₦", USD: "$", GBP: "£", EUR: "€" };
  const money = (n, cur) => (Number(n) < 0 ? "−" : "") + (SYM[cur] || (cur ? cur + " " : "")) +
    Math.abs(Number(n || 0)).toLocaleString("en-US", { minimumFractionDigits: Number(n) % 1 ? 2 : 0, maximumFractionDigits: 2 });
  const can = (a) => !!S.me && S.me.can.includes(a);
  const localDay = (d = new Date()) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const fmtWhen = (iso) => (iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "");
  const fmtDay = (ymd) => (ymd ? new Date(ymd + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "");
  const slug = (s) => String(s || "").toLowerCase().replace(/[^a-z]+/g, "-");
  const pill = (s) => `<span class="pill pill--${slug(s)}">${esc(s)}</span>`;
  const staffName = (u) => (S.d && S.d.staff.find((s) => s.username === u) || {}).displayName || u || "";
  const clientOf = (id) => (S.d && S.d.clients.find((c) => c.id === id)) || null;
  const jobOf = (id) => (S.d && S.d.jobs.find((j) => j.id === id)) || null;
  const digits = (s) => String(s || "").replace(/\D/g, "");

  function ago(iso) {
    const mins = Math.round((Date.now() - new Date(iso)) / 60000);
    if (mins < 60) return `${Math.max(1, mins)} min ago`;
    const h = Math.round(mins / 60);
    if (h < 24) return `${h} h ago`;
    const d = Math.round(h / 24);
    return `${d} day${d === 1 ? "" : "s"} ago`;
  }

  /** Working days (Mon to Fri) since a moment: we promise customers a reply within 2. */
  function workingDaysSince(iso) {
    const start = new Date(iso), now = new Date();
    let days = 0;
    for (const d = new Date(start); d < now; d.setDate(d.getDate() + 1)) {
      const wd = d.getDay();
      if (wd !== 0 && wd !== 6 && d.toDateString() !== start.toDateString()) days++;
    }
    return days;
  }

  function waLink(phone) {
    let n = digits(phone);
    if (n.startsWith("0") && n.length === 11) n = "234" + n.slice(1); // Nigerian local number
    return n.length >= 7 ? `https://wa.me/${n}` : "";
  }

  function toast(msg, bad = false) {
    const t = document.getElementById("toast");
    t.textContent = msg;
    t.className = bad ? "is-bad" : "";
    t.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { t.hidden = true; }, bad ? 6000 : 3000);
  }

  function sumBy(list, cur) {
    const out = {};
    list.forEach((x) => { const c = cur(x); out[c[0]] = (out[c[0]] || 0) + c[1]; });
    return out;
  }
  const moneyList = (obj) => Object.keys(obj).length ? Object.entries(obj).map(([c, v]) => money(v, c)).join(" · ") : money(0, "NGN");

  // ---------------------------------------------------------------- API
  async function api(method, path, body) {
    const headers = { Accept: "application/json" };
    if (S.token) headers.Authorization = "Bearer " + S.token;
    if (body) headers["Content-Type"] = "application/json";
    let r;
    try { r = await fetch(API + path, { method, headers, body: body ? JSON.stringify(body) : undefined, cache: "no-store" }); }
    catch (e) { throw new Error("Can't reach the Xolve server. Check your internet connection and try again."); }
    const data = await r.json().catch(() => ({}));
    if (r.status === 401 && !["login", "setup", "me/password", "forgot", "reset", "me/email"].includes(path)) { signOut("Your session ended. Please sign in again."); throw new Error("Signed out"); }
    if (r.status === 403 && data.mustChangePassword) { S.me = S.me || {}; S.me.mustChangePassword = true; renderPasswordGate(); throw new Error(data.error); }
    if (!r.ok || data.ok === false) throw new Error(data.error || `Something went wrong (${r.status}).`);
    return data;
  }

  function setToken(t) { S.token = t; sessionStorage.setItem(TOKEN_KEY, t); }

  function signOut(msg) {
    S.token = ""; S.me = null; S.d = null; S.show = null;
    sessionStorage.removeItem(TOKEN_KEY);
    history.replaceState(null, "", location.pathname + location.search);
    renderLogin(msg);
  }

  async function load() {
    S.d = await api("GET", "data");
    S.me = S.d.me;
  }

  /** Run a change, reload everything, redraw; show the result. */
  async function act(btn, fn, okMsg) {
    if (btn) btn.disabled = true;
    try {
      const res = await fn();
      await load();
      route();
      if (okMsg) toast(okMsg);
      return res;
    } catch (e) {
      if (e.message !== "Signed out") toast(e.message, true);
    } finally { if (btn) btn.disabled = false; }
  }

  const formData = (form) => Object.fromEntries(new FormData(form).entries());
  const num = (v) => (v === "" || v == null ? null : Number(String(v).replace(/[^\d.]/g, "")));

  // ---------------------------------------------------------------- password boxes
  // Every password box gets an eye: press and hold to see what you typed, let go to hide it again.
  // A "again" box (data-match="<other box name>") says live whether the two match.
  const EYE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M1.5 12S5.5 4.5 12 4.5 22.5 12 22.5 12 18.5 19.5 12 19.5 1.5 12 1.5 12Z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="3.2" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
  function enhancePasswords(root) {
    root.querySelectorAll('input[type="password"]:not([data-eye])').forEach((input) => {
      input.dataset.eye = "1";
      const wrap = document.createElement("span");
      wrap.className = "pw";
      input.replaceWith(wrap);
      wrap.append(input);
      const b = document.createElement("button");
      b.type = "button"; b.className = "pw__eye"; b.innerHTML = EYE;
      b.setAttribute("aria-label", "Hold to show password"); b.title = "Hold to show password";
      const show = (e) => { if (e) e.preventDefault(); input.type = "text"; b.classList.add("is-on"); };
      const hide = () => { input.type = "password"; b.classList.remove("is-on"); };
      b.addEventListener("pointerdown", (e) => { b.setPointerCapture?.(e.pointerId); show(e); });
      ["pointerup", "pointercancel", "lostpointercapture", "blur"].forEach((ev) => b.addEventListener(ev, hide));
      b.addEventListener("keydown", (e) => { if (e.key === " " || e.key === "Enter") show(e); });
      b.addEventListener("keyup", hide);
      b.addEventListener("click", (e) => e.preventDefault());
      wrap.append(b);
    });
    root.querySelectorAll("input[data-match]:not([data-checked])").forEach((again) => {
      again.dataset.checked = "1";
      const form = again.form, first = form && form.elements[again.dataset.match];
      if (!first) return;
      const note = document.createElement("span");
      note.className = "pwmatch"; note.setAttribute("aria-live", "polite");
      again.closest(".pw").after(note);
      const len = document.createElement("span");
      len.className = "pwmatch pwmatch--len";
      first.closest(".pw").after(len);
      const check = () => {
        const a = first.value, b2 = again.value;
        len.textContent = a ? (a.length >= 10 ? "✓ Long enough" : `${a.length} of at least 10 characters`) : "";
        len.classList.toggle("is-ok", a.length >= 10);
        if (!b2) { note.textContent = ""; note.className = "pwmatch"; return; }
        const same = a === b2;
        note.textContent = same ? "✓ Passwords match" : (a.startsWith(b2) ? "Keep typing…" : "✗ Passwords don't match");
        note.className = "pwmatch " + (same ? "is-ok" : a.startsWith(b2) ? "" : "is-bad");
      };
      first.addEventListener("input", check); again.addEventListener("input", check);
    });
  }
  new MutationObserver(() => enhancePasswords(document)).observe(document.body, { childList: true, subtree: true });

  // ---------------------------------------------------------------- gates
  function gate(inner) {
    app.innerHTML = `<div class="gate"><div class="gate__card">
      <div class="gate__logo"><img src="/assets/brand/xolve-wordmark-on-white.svg" alt="Xolve"> <span>Ops</span></div>${inner}</div></div>`;
  }

  function renderLogin(msg) {
    gate(`<h1>Sign in</h1>
      <p>The Xolve team dashboard.</p>
      ${msg ? `<p class="err">${esc(msg)}</p>` : ""}
      <form class="form" id="loginForm">
        <label class="fld">Username <input name="username" autocomplete="username" autocapitalize="none" required></label>
        <label class="fld">Password <input name="password" type="password" autocomplete="current-password" required></label>
        <p class="err" id="formErr" hidden></p>
        <button class="btn btn--neon" type="submit">Sign in</button>
      </form>
      <p class="small"><button type="button" class="linkbtn" id="forgotBtn">Forgot your password?</button></p>`);
    const f = document.getElementById("loginForm");
    f.username.focus();
    document.getElementById("forgotBtn").addEventListener("click", () => renderForgot(f.username.value.trim()));
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = f.querySelector("button");
      btn.disabled = true;
      try {
        const r = await api("POST", "login", formData(f));
        setToken(r.token); S.me = r.me;
        if (r.me.mustChangePassword) return renderPasswordGate();
        await load(); start();
      } catch (err) { showErr(err.message); btn.disabled = false; }
    });
  }

  // "Forgot your password?": a 6-digit code to the email saved on the account, then a new password.
  function renderForgot(login = "") {
    gate(`<h1>Forgot your password?</h1>
      <p>Enter your username or the email saved on your account. We'll email you a 6-digit code.</p>
      <form class="form" id="forgotForm">
        <label class="fld">Username or email <input name="login" autocomplete="username" autocapitalize="none" value="${esc(login)}" required></label>
        <p class="err" id="formErr" hidden></p>
        <button class="btn btn--neon" type="submit">Email me a code</button>
      </form>
      <p class="small">No email saved on your account? Ask an administrator to reset your password. <button type="button" class="linkbtn" id="backBtn">Back to sign in</button></p>`);
    const f = document.getElementById("forgotForm");
    f.login.focus();
    document.getElementById("backBtn").addEventListener("click", () => renderLogin());
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = f.querySelector("button");
      btn.disabled = true;
      try { const r = await api("POST", "forgot", { login: f.login.value.trim() }); renderReset(f.login.value.trim(), r.message); }
      catch (err) { showErr(err.message); btn.disabled = false; }
    });
  }

  function renderReset(login, message) {
    gate(`<h1>Choose a new password</h1>
      <p>${esc(message || "")} Can't find it? Check your spam folder.</p>
      <form class="form" id="resetForm">
        <label class="fld">6-digit code <input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required></label>
        <label class="fld">New password <span class="hint">At least 10 characters</span><input name="password" type="password" autocomplete="new-password" required></label>
        <label class="fld">New password again <input name="password2" type="password" autocomplete="new-password" data-match="password" required></label>
        <p class="err" id="formErr" hidden></p>
        <button class="btn btn--neon" type="submit">Save my new password</button>
      </form>
      <p class="small"><button type="button" class="linkbtn" id="againBtn">Send a new code</button> · <button type="button" class="linkbtn" id="backBtn">Back to sign in</button></p>`);
    const f = document.getElementById("resetForm");
    f.code.focus();
    document.getElementById("backBtn").addEventListener("click", () => renderLogin());
    document.getElementById("againBtn").addEventListener("click", () => renderForgot(login));
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const v = formData(f);
      if (v.password !== v.password2) return showErr("The two passwords are different.");
      const btn = f.querySelector("button[type=submit]");
      btn.disabled = true;
      try {
        const r = await api("POST", "reset", { login, code: v.code, password: v.password });
        setToken(r.token); S.me = r.me; await load(); start(); toast("New password saved. Your other devices were signed out.");
      } catch (err) { showErr(err.message); btn.disabled = false; }
    });
  }

  function renderSetup() {
    gate(`<h1>Set up Xolve Ops</h1>
      <p>Create the owner account. You'll need the one-time setup code from the server settings.</p>
      <form class="form" id="setupForm">
        <label class="fld">Setup code <input name="code" autocomplete="off" required></label>
        <label class="fld">Your name <input name="displayName" autocomplete="name" required></label>
        <label class="fld">Username <span class="hint">Small letters and numbers, e.g. jp</span><input name="username" autocomplete="username" autocapitalize="none" required></label>
        <label class="fld">Email <span class="hint">For "Forgot your password?"</span><input name="email" type="email" autocomplete="email"></label>
        <label class="fld">Password <span class="hint">At least 10 characters</span><input name="password" type="password" autocomplete="new-password" required></label>
        <label class="fld">Password again <input name="password2" type="password" autocomplete="new-password" data-match="password" required></label>
        <p class="err" id="formErr" hidden></p>
        <button class="btn btn--neon" type="submit">Create owner account</button>
      </form>`);
    const f = document.getElementById("setupForm");
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const v = formData(f);
      if (v.password !== v.password2) return showErr("The two passwords are different.");
      const btn = f.querySelector("button");
      btn.disabled = true;
      try {
        const r = await api("POST", "setup", { code: v.code, displayName: v.displayName, username: v.username, password: v.password, email: v.email });
        setToken(r.token); await load(); start(); toast("Xolve Ops is ready. Welcome!");
      } catch (err) { showErr(err.message); btn.disabled = false; }
    });
  }

  function renderPasswordGate() {
    gate(`<h1>Choose your password</h1>
      <p>You signed in with a temporary password. Choose your own to continue.</p>
      ${passwordForm()}`);
    bindPasswordForm(async () => { await load(); start(); });
  }

  const passwordForm = () => `<form class="form" id="pwForm">
      <label class="fld">Current password <input name="current" type="password" autocomplete="current-password" required></label>
      <label class="fld">New password <span class="hint">At least 10 characters</span><input name="new" type="password" autocomplete="new-password" required></label>
      <label class="fld">New password again <input name="new2" type="password" autocomplete="new-password" data-match="new" required></label>
      <p class="err" id="formErr" hidden></p>
      <button class="btn btn--neon" type="submit">Save password</button>
    </form>`;

  function bindPasswordForm(after) {
    const f = document.getElementById("pwForm");
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const v = formData(f);
      if (v.new !== v.new2) return showErr("The two new passwords are different.");
      const btn = f.querySelector("button");
      btn.disabled = true;
      try {
        const r = await api("POST", "me/password", { current: v.current, new: v.new });
        setToken(r.token);
        toast("Password changed. Your other devices were signed out.");
        await after();
      } catch (err) { showErr(err.message); btn.disabled = false; }
    });
  }

  function showErr(msg) {
    const el = document.getElementById("formErr");
    if (!el) return toast(msg, true);
    el.textContent = msg; el.hidden = false;
  }

  // ---------------------------------------------------------------- shell
  const NAV = [
    ["home", "Overview", () => true],
    ["leads", "Leads", () => can("leads.view")],
    ["jobs", "Jobs", () => can("jobs.view")],
    ["clients", "Clients", () => can("jobs.view") || can("leads.view")],
    ["planner", "Planner sign-ups", () => can("leads.view")],
    ["money", "Money", () => can("money.view")],
    ["reports", "Reports", () => can("money.view")],
    ["showcase", "Website showcase", () => can("showcase.edit")],
    ["team", "Team", () => can("staff.manage") || can("settings.manage")],
    ["log", "Audit log", () => can("audit.view")],
    ["account", "My account", () => true],
  ];

  function start() {
    if (!location.hash) location.hash = "#home";
    route();
  }

  function shell(view, inner) {
    const newLeads = S.d.leads.filter((l) => l.status === "New").length;
    app.innerHTML = `<div class="shell">
      <aside class="side">
        <div class="side__brand"><img src="/assets/brand/xolve-wordmark-reversed.svg" alt="Xolve"><span>Ops</span></div>
        ${NAV.filter((n) => n[2]()).map(([id, label]) => `<a class="nav${id === view ? " is-on" : ""}" href="#${id}">${label}${id === "leads" && newLeads ? `<b>${newLeads}</b>` : ""}</a>`).join("")}
        <div class="side__me"><strong>${esc(S.me.displayName)}</strong><span>${esc(S.me.levelName)} · @${esc(S.me.username)}</span>
          <button type="button" id="signOut">Sign out</button></div>
      </aside>
      <main class="main" id="main">${inner}</main>
    </div><div id="print"></div>`;
    document.getElementById("signOut").addEventListener("click", () => signOut("You have signed out."));
  }

  let lastPage = "";
  function route() {
    if (!S.d) return;
    const [view, ...rest] = location.hash.slice(1).split("/");
    const id = decodeURIComponent(rest.join("/"));
    const views = { home, leads, lead, jobs, job, clients, client, money: money_, reports, team, log, account, planner, showcase };
    const navItem = NAV.find((n) => n[0] === view);
    const detail = { lead: () => can("leads.view"), job: () => can("jobs.view"), client: () => can("jobs.view") || can("leads.view") };
    const allowed = navItem ? navItem[2]() : !!(detail[view] && detail[view]());
    const fn = views[view] && allowed ? views[view] : home;
    if (fn === home && view !== "home") history.replaceState(null, "", "#home");
    try { fn(id); } catch (e) { console.error(e); shell(view, `<p class="err">This page could not be shown: ${esc(e.message)}</p>`); }
    window.scrollTo(0, 0);
    // The new page slides in the way you're going: further down the menu, or into a record, from the right.
    const at = (h) => { const v = h.split("/")[0], i = NAV.findIndex((n) => n[0] === v || n[0] === v + "s"); return i * 10 + (h.includes("/") ? 1 : 0); };
    const page = location.hash.slice(1), main = document.getElementById("main");
    if (window.XMotion && main && lastPage && lastPage !== page) XMotion.slide(main, at(page) >= at(lastPage));
    lastPage = page;
  }
  window.addEventListener("hashchange", route);

  // Clicking a table row opens its record.
  document.addEventListener("click", (e) => {
    const tr = e.target.closest("tr[data-go]");
    if (tr && !e.target.closest("a, button, input, select")) location.hash = tr.dataset.go;
  });

  const options = (list, sel, blank) => (blank != null ? `<option value="">${esc(blank)}</option>` : "") +
    list.map((v) => { const [val, lab] = Array.isArray(v) ? v : [v, v]; return `<option value="${esc(val)}"${String(val) === String(sel ?? "") ? " selected" : ""}>${esc(lab)}</option>`; }).join("");
  const staffOptions = (sel) => options(S.d.staff.filter((s) => s.active).map((s) => [s.username, s.displayName]), sel, "Nobody yet");
  const clientOptions = (sel) => options(S.d.clients.map((c) => [c.id, c.name + (c.company ? ` (${c.company})` : "")]), sel, "Choose a client…");

  // ---------------------------------------------------------------- overview
  function home() {
    const L = S.d.leads, J = S.d.jobs;
    const waiting = L.filter((l) => l.status === "New").sort((a, b) => new Date(a.receivedAt) - new Date(b.receivedAt));
    const late = waiting.filter((l) => workingDaysSince(l.receivedAt) >= 2);
    const open = J.filter((j) => !["Closed", "Cancelled", "Delivered"].includes(j.status));
    const today = localDay();
    const soon = open.filter((j) => j.dueDate).sort((a, b) => a.dueDate.localeCompare(b.dueDate)).slice(0, 6);
    const month = today.slice(0, 7);
    let moneyKpis = "";
    if (can("money.view")) {
      const owed = sumBy(J.filter((j) => j.owed > 0 && j.status !== "Cancelled"), (j) => [j.currency, j.owed]);
      const inM = sumBy(S.d.payments.filter((p) => p.date.startsWith(month)), (p) => [p.currency, p.amount]);
      const outM = sumBy(S.d.expenses.filter((x) => x.date.startsWith(month)), (x) => [x.currency, x.amount]);
      moneyKpis = `<a class="kpi" href="#reports"><span>Owed to us</span><strong>${esc(moneyList(owed))}</strong><small>Across all open jobs</small></a>
        <a class="kpi" href="#money"><span>Cash in this month</span><strong>${esc(moneyList(inM))}</strong></a>
        <a class="kpi" href="#money/expenses"><span>Cash out this month</span><strong>${esc(moneyList(outM))}</strong></a>`;
    }
    shell("home", `
      <div class="head"><div><h1>Good ${new Date().getHours() < 12 ? "morning" : new Date().getHours() < 17 ? "afternoon" : "evening"}, ${esc(S.me.displayName.split(" ")[0])}</h1>
        <p>${new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</p></div>
        ${can("leads.edit") ? `<a class="btn btn--neon" href="#leads/new">+ Add a lead</a>` : ""}</div>
      <div class="kpis">
        ${can("leads.view") ? `<a class="kpi${late.length ? " kpi--alert" : ""}" href="#leads"><span>New leads</span><strong>${waiting.length}</strong><small>${late.length ? `${late.length} past our 2-working-day promise` : "All within our reply promise"}</small></a>` : ""}
        ${can("jobs.view") ? `<a class="kpi" href="#jobs"><span>Open jobs</span><strong>${open.length}</strong><small>${open.filter((j) => j.dueDate && j.dueDate < today).length} overdue</small></a>` : ""}
        ${moneyKpis}
      </div>
      <div class="cols2">
        ${can("leads.view") ? `<section class="card"><h2>Waiting for a reply</h2>${waiting.length ? `<div class="table-wrap"><table><tbody>
          ${waiting.slice(0, 8).map((l) => `<tr data-go="#lead/${esc(l.id)}"><td><strong>${esc(l.name)}</strong><br><span class="muted small">${esc(l.service)}${l.kind === "callback" ? " · call-back" : ""}</span></td>
            <td class="num">${workingDaysSince(l.receivedAt) >= 2 ? `<span class="pill pill--late">${ago(l.receivedAt)}</span>` : `<span class="muted small">${ago(l.receivedAt)}</span>`}</td></tr>`).join("")}
          </tbody></table></div>` : `<p class="empty">Nobody is waiting. Nice work.</p>`}</section>` : ""}
        ${can("jobs.view") ? `<section class="card"><h2>Due soon</h2>${soon.length ? `<div class="table-wrap"><table><tbody>
          ${soon.map((j) => `<tr data-go="#job/${esc(j.id)}"><td><strong>${esc(j.title)}</strong><br><span class="muted small">${esc((clientOf(j.clientId) || {}).name || "")}</span></td>
            <td class="num">${j.dueDate < today ? `<span class="pill pill--late">${fmtDay(j.dueDate)}</span>` : fmtDay(j.dueDate)}</td></tr>`).join("")}
          </tbody></table></div>` : `<p class="empty">No open jobs with a due date.</p>`}</section>` : ""}
      </div>`);
  }

  // ---------------------------------------------------------------- leads
  function leads(id) {
    if (id === "new") return leadForm();
    const f = S.filters.leads || (S.filters.leads = { status: "Open", q: "", mine: false });
    const q = f.q.toLowerCase();
    const list = S.d.leads.filter((l) =>
      (f.status === "All" || (f.status === "Open" ? ["New", "Contacted", "Quoted"].includes(l.status) : l.status === f.status)) &&
      (!f.mine || l.assignedTo === S.me.username) &&
      (!q || [l.id, l.name, l.email, l.phone, l.service, l.summary].join(" ").toLowerCase().includes(q)));
    shell("leads", `
      <div class="head"><div><h1>Leads</h1><p>Website orders, call-back requests, and walk-ins or calls you add yourself.</p></div>
        ${can("leads.edit") ? `<a class="btn btn--neon" href="#leads/new">+ Add a lead</a>` : ""}</div>
      <div class="filters">
        ${["Open", "New", "Contacted", "Quoted", "Won", "Lost", "All"].map((s) => `<button class="chip${f.status === s ? " is-on" : ""}" data-status="${s}">${s}</button>`).join("")}
        <label class="check small"><input type="checkbox" id="mine"${f.mine ? " checked" : ""}> Only mine</label>
        <input class="search" id="q" type="search" placeholder="Search name, phone, reference…" value="${esc(f.q)}">
      </div>
      <section class="card"><div class="table-wrap"><table>
        <thead><tr><th>Received</th><th>Customer</th><th>Xolution</th><th>Status</th><th>With</th></tr></thead>
        <tbody>${list.map((l) => `<tr data-go="#lead/${esc(l.id)}">
          <td><span class="mono">${esc(l.id)}</span><br><span class="muted small">${ago(l.receivedAt)}${l.source === "Manual" ? " · added by hand" : ""}</span></td>
          <td><strong>${esc(l.name)}</strong><br><span class="muted small">${esc(l.phone || l.email)}</span></td>
          <td>${esc(l.service)}${l.kind === "callback" ? ` <span class="pill pill--call">Call me</span>` : ""}<br><span class="muted small">${esc(l.priceShown)}</span></td>
          <td>${pill(l.status)}${l.status === "New" && workingDaysSince(l.receivedAt) >= 2 ? ` <span class="pill pill--late">late</span>` : ""}</td>
          <td>${esc(staffName(l.assignedTo))}</td></tr>`).join("") || `<tr><td colspan="5" class="empty">No leads here.</td></tr>`}</tbody>
      </table></div></section>`);
    document.querySelectorAll("[data-status]").forEach((b) => b.addEventListener("click", () => { f.status = b.dataset.status; leads(); }));
    document.getElementById("mine").addEventListener("change", (e) => { f.mine = e.target.checked; leads(); });
    const qi = document.getElementById("q");
    qi.addEventListener("input", () => { f.q = qi.value; clearTimeout(leads.t); leads.t = setTimeout(() => { leads(); const n = document.getElementById("q"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250); });
  }

  function leadForm() {
    shell("leads", `<a class="crumb" href="#leads">← Leads</a>
      <div class="head"><div><h1>Add a lead</h1><p>For walk-ins, phone calls, WhatsApp messages and referrals.</p></div></div>
      <section class="card"><form class="form" id="leadForm">
        <div class="f2">
          <label class="fld">Customer's name <input name="name" required></label>
          <label class="fld">Xolution <select name="service">${options(S.d.lists.services, "Not sure yet")}</select></label>
          <label class="fld">Phone or WhatsApp <input name="phone" inputmode="tel"></label>
          <label class="fld">Email <input name="email" type="email"></label>
          <label class="fld">How do they want to hear from us? <select name="contactBy">${options(["WhatsApp", "Phone call", "Email"], "WhatsApp")}</select></label>
          <label class="fld">Who will handle it? <select name="assignedTo">${staffOptions(S.me.username)}</select></label>
        </div>
        <label class="fld">What do they need? <textarea name="summary" rows="4" placeholder="In their words"></textarea></label>
        <p class="err" id="formErr" hidden></p>
        <div class="row"><button class="btn btn--neon" type="submit">Save lead</button><a class="btn btn--line" href="#leads">Cancel</a></div>
      </form></section>`);
    const f = document.getElementById("leadForm");
    f.addEventListener("submit", (e) => {
      e.preventDefault();
      act(f.querySelector("button"), async () => {
        const r = await api("POST", "lead/save", formData(f));
        location.hash = "#lead/" + r.lead.id;
      }, "Lead saved.");
    });
  }

  function lead(id) {
    const l = S.d.leads.find((x) => x.id === id);
    if (!l) return shell("leads", `<a class="crumb" href="#leads">← Leads</a><p class="err">That lead no longer exists.</p>`);
    const wa = waLink(l.phone);
    const late = l.status === "New" && workingDaysSince(l.receivedAt) >= 2;
    const editable = can("leads.edit");
    const job = l.jobId && jobOf(l.jobId);
    shell("leads", `<a class="crumb" href="#leads">← Leads</a>
      <div class="head"><div><h1>${esc(l.name)}</h1>
        <p><span class="mono">${esc(l.id)}</span> · ${esc(l.service)}${l.kind === "callback" ? " · asked for a call" : ""} · received ${fmtWhen(l.receivedAt)} ${late ? `<span class="pill pill--late">past our reply promise</span>` : ""}</p></div>
        ${pill(l.status)}</div>
      <div class="cols2">
        <div class="grid">
          <section class="card"><h2>What they need</h2>
            <p class="pre">${esc(l.summary) || `<span class="muted">They asked us to call them.</span>`}</p>
            ${l.details ? `<details style="margin-top:12px"><summary><strong>Extra details they gave</strong></summary><p class="pre small" style="margin-top:8px">${esc(l.details)}</p></details>` : ""}
          </section>
          <section class="card"><h2>Notes</h2>
            <div class="notes">${l.notes.map((n) => `<div class="note"><small>${esc(staffName(n.by))} · ${fmtWhen(n.at)}</small><span class="pre">${esc(n.text)}</span></div>`).join("") || `<p class="muted">No notes yet. Write down every call and promise here.</p>`}</div>
            ${editable ? `<form class="form" id="noteForm"><label class="fld">Add a note <textarea name="text" rows="2" placeholder="e.g. Called her, she wants a quote by Friday"></textarea></label><div><button class="btn btn--ink btn--small" type="submit">Add note</button></div></form>` : ""}
          </section>
        </div>
        <div class="grid">
          <section class="card"><h2>Contact</h2>
            <dl class="facts">
              ${l.phone ? `<dt>Phone</dt><dd>${esc(l.phone)}</dd>` : ""}
              ${l.email ? `<dt>Email</dt><dd>${esc(l.email)}</dd>` : ""}
              <dt>Prefers</dt><dd>${esc(l.contactBy || "Not said")}</dd>
              ${l.country ? `<dt>Country</dt><dd>${esc(l.country)}</dd>` : ""}
              ${l.priceShown ? `<dt>Price seen</dt><dd>${esc(l.priceShown)}</dd>` : ""}
              <dt>Came from</dt><dd>${l.source === "Manual" ? "Added by hand" : "The website"}</dd>
            </dl>
            <div class="quick" style="margin-top:12px">
              ${wa ? `<a class="btn btn--neon btn--small" href="${esc(wa)}?text=${encodeURIComponent(`Hello ${l.name.split(" ")[0]}, this is Xolve about your request ${l.id}.`)}" target="_blank" rel="noopener">WhatsApp</a>` : ""}
              ${l.phone ? `<a class="btn btn--line btn--small" href="tel:${esc(l.phone.replace(/[^\d+]/g, ""))}">Call</a>` : ""}
              ${l.email ? `<a class="btn btn--line btn--small" href="mailto:${esc(l.email)}?subject=${encodeURIComponent(`Your Xolve request ${l.id}`)}">Email</a>` : ""}
            </div>
          </section>
          ${editable && (l.summary || l.details) ? `<section class="card" id="draftCard" hidden><h2>✨ Draft a reply</h2><p class="muted small" style="margin-bottom:10px">AI writes a first draft from what they asked for. Only their first name and request are sent to it, never their contact details. Read and change it before you send.</p>
            <div class="form"><button class="btn btn--ink btn--small" type="button" id="draftGo">Write a draft</button><p class="err" id="draftErr" hidden></p>
            <label class="fld" id="draftBox" hidden>Your reply <textarea rows="9" id="draftText"></textarea></label>
            <div class="quick" id="draftSend" hidden><button class="btn btn--line btn--small" type="button" id="draftCopy">Copy</button>${wa ? `<a class="btn btn--neon btn--small" id="draftWa" target="_blank" rel="noopener">WhatsApp</a>` : ""}${l.email ? `<a class="btn btn--line btn--small" id="draftMail">Email</a>` : ""}</div></div></section>` : ""}
          ${l.service === "Partnership" && l.status === "Won" && can("showcase.edit") ? `<section class="card"><h2>Welcome them to the family</h2>
            <p class="muted small gapb">Once everything is agreed, put their brand in the strip on the Xolve home page.</p>
            <a class="btn btn--neon btn--small" href="#showcase/lead:${esc(l.id)}">Add to the website</a></section>` : ""}
          ${editable ? `<section class="card"><h2>Progress</h2><form class="form" id="statusForm">
            <label class="fld">Status <select name="status">${options(S.d.lists.leadStatuses, l.status)}</select></label>
            <label class="fld">Handled by <select name="assignedTo">${staffOptions(l.assignedTo)}</select></label>
            <div><button class="btn btn--ink btn--small" type="submit">Save</button></div></form></section>` : ""}
          ${job ? `<section class="card"><h2>Job</h2><p>This lead became <a href="#job/${esc(job.id)}"><strong>${esc(job.title)}</strong></a>.</p></section>`
            : editable && can("jobs.edit") ? `<section class="card"><h2>They said yes?</h2>
            <p class="muted small" style="margin-bottom:10px">Turn this lead into a job. We'll add them as a client (or match them to an existing one by email or phone).</p>
            <form class="form" id="convertForm">
              <label class="fld">Job name <input name="title" value="${esc(l.service)} for ${esc(l.name)}"></label>
              ${can("money.edit") ? `<div class="f3"><label class="fld">Currency <select name="currency">${options(S.d.lists.currencies, l.currency || "NGN")}</select></label>
                <label class="fld">Agreed price <input name="price" inputmode="decimal"></label>
                <label class="fld">Discount <input name="discount" inputmode="decimal" placeholder="0"></label></div>
                <label class="fld">Payment plan <input name="paymentPlan" placeholder="e.g. 50% now, 50% on delivery"></label>` : `<p class="muted small">An administrator will set the price.</p>`}
              <div class="f2"><label class="fld">Due date <input name="dueDate" type="date"></label>
                <label class="fld">Handled by <select name="assignedTo">${staffOptions(l.assignedTo || S.me.username)}</select></label></div>
              <div><button class="btn btn--neon" type="submit">Create the job</button></div>
            </form></section>` : ""}
          ${can("records.delete") && !l.jobId ? `<div><button class="btn btn--danger btn--small" id="delLead">Delete this lead</button></div>` : ""}
        </div>
      </div>`);

    const nf = document.getElementById("noteForm");
    nf && nf.addEventListener("submit", (e) => { e.preventDefault(); act(nf.querySelector("button"), () => api("POST", "lead/note", { id: l.id, text: nf.text.value }), "Note added."); });
    // Draft a reply (shown only when AI help is switched on for Xolve). Nothing is sent from here: they send it themselves.
    const dc = document.getElementById("draftCard");
    if (dc && window.XolveAI) XolveAI.when((st) => {
      if (st.shared) return; // a free AI may not be sent customers' enquiries
      dc.hidden = false;
      const go = document.getElementById("draftGo"), err = document.getElementById("draftErr"), text = document.getElementById("draftText");
      const links = () => {
        const w = document.getElementById("draftWa"), m = document.getElementById("draftMail"), t = encodeURIComponent(text.value);
        if (w) w.href = `${wa}?text=${t}`;
        if (m) m.href = `mailto:${l.email}?subject=${encodeURIComponent(`Your Xolve request ${l.id}`)}&body=${t}`;
      };
      go.addEventListener("click", async () => {
        go.disabled = true; go.textContent = "Writing…"; err.hidden = true;
        try { const r = await api("POST", "lead/draft", { id: l.id }); text.value = r.message; links(); document.getElementById("draftBox").hidden = false; document.getElementById("draftSend").hidden = false; }
        catch (e) { err.textContent = e.message; err.hidden = false; }
        finally { go.disabled = false; go.textContent = "Write another draft"; }
      });
      text.addEventListener("input", links);
      document.getElementById("draftCopy").addEventListener("click", () => navigator.clipboard.writeText(text.value).then(() => toast("Copied."), () => toast("Couldn't copy.", true)));
    });
    const sf = document.getElementById("statusForm");
    sf && sf.addEventListener("submit", (e) => { e.preventDefault(); act(sf.querySelector("button"), () => api("POST", "lead/save", { id: l.id, ...formData(sf) }), "Saved."); });
    const cf = document.getElementById("convertForm");
    cf && cf.addEventListener("submit", (e) => {
      e.preventDefault();
      const v = formData(cf);
      act(cf.querySelector("button"), async () => {
        const r = await api("POST", "lead/convert", { leadId: l.id, title: v.title, currency: v.currency, price: num(v.price), discount: num(v.discount), paymentPlan: v.paymentPlan, dueDate: v.dueDate, assignedTo: v.assignedTo });
        location.hash = "#job/" + r.job.id;
      }, "Job created.");
    });
    const del = document.getElementById("delLead");
    del && del.addEventListener("click", () => {
      if (!confirm(`Delete lead ${l.id} from ${l.name}? This can't be undone.`)) return;
      act(del, async () => { await api("POST", "lead/delete", { id: l.id }); location.hash = "#leads"; }, "Lead deleted.");
    });
  }

  // ---------------------------------------------------------------- jobs
  function jobs(id) {
    if (id === "new") return jobForm(null);
    const f = S.filters.jobs || (S.filters.jobs = { status: "Open", q: "" });
    const q = f.q.toLowerCase();
    const showMoney = can("money.view");
    const list = S.d.jobs.filter((j) =>
      (f.status === "All" || (f.status === "Open" ? ["Not started", "In progress"].includes(j.status) : f.status === "Owing" ? j.owed > 0 && j.status !== "Cancelled" : j.status === f.status)) &&
      (!q || [j.id, j.title, j.service, (clientOf(j.clientId) || {}).name].join(" ").toLowerCase().includes(q)));
    const today = localDay();
    shell("jobs", `
      <div class="head"><div><h1>Jobs</h1><p>Work we've agreed to do, from start to payment.</p></div>
        ${can("jobs.edit") ? `<a class="btn btn--neon" href="#jobs/new">+ New job</a>` : ""}</div>
      <div class="filters">
        ${["Open", "Delivered", "Closed", "Cancelled", ...(showMoney ? ["Owing"] : []), "All"].map((s) => `<button class="chip${f.status === s ? " is-on" : ""}" data-status="${s}">${s === "Owing" ? "Still owing" : s}</button>`).join("")}
        <input class="search" id="q" type="search" placeholder="Search job, client…" value="${esc(f.q)}">
      </div>
      <section class="card"><div class="table-wrap"><table>
        <thead><tr><th>Job</th><th>Client</th><th>Status</th><th>With</th><th>Due</th>${showMoney ? `<th class="num">Price</th><th class="num">Owed</th>` : ""}</tr></thead>
        <tbody>${list.map((j) => `<tr data-go="#job/${esc(j.id)}">
          <td><strong>${esc(j.title)}</strong><br><span class="mono muted">${esc(j.id)}</span></td>
          <td>${esc((clientOf(j.clientId) || {}).name || "")}</td>
          <td>${pill(j.status)}</td><td>${esc(staffName(j.assignedTo))}</td>
          <td>${j.dueDate ? (j.dueDate < today && ["Not started", "In progress"].includes(j.status) ? `<span class="pill pill--late">${fmtDay(j.dueDate)}</span>` : fmtDay(j.dueDate)) : ""}</td>
          ${showMoney ? `<td class="num">${money(j.invoiced, j.currency)}</td><td class="num">${j.owed > 0 ? `<strong>${money(j.owed, j.currency)}</strong>` : `<span class="muted">Paid</span>`}</td>` : ""}
        </tr>`).join("") || `<tr><td colspan="7" class="empty">No jobs here.</td></tr>`}</tbody>
      </table></div></section>`);
    document.querySelectorAll("[data-status]").forEach((b) => b.addEventListener("click", () => { f.status = b.dataset.status; jobs(); }));
    const qi = document.getElementById("q");
    qi.addEventListener("input", () => { f.q = qi.value; clearTimeout(jobs.t); jobs.t = setTimeout(() => { jobs(); const n = document.getElementById("q"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250); });
  }

  function jobFields(j) {
    const m = can("money.edit");
    return `<div class="f2">
        <label class="fld">Client <select name="clientId" required>${clientOptions(j ? j.clientId : (S.filters.newJobClient || ""))}</select></label>
        <label class="fld">Xolution <select name="service">${options(S.d.lists.services, j ? j.service : "Website")}</select></label>
      </div>
      <label class="fld">Job name <input name="title" value="${esc(j ? j.title : "")}" placeholder="e.g. Bakery bank-loan model"></label>
      <div class="f3">
        <label class="fld">Status <select name="status">${options(S.d.lists.jobStatuses, j ? j.status : "Not started")}</select></label>
        <label class="fld">Start date <input name="startDate" type="date" value="${esc(j ? j.startDate : localDay())}"></label>
        <label class="fld">Due date <input name="dueDate" type="date" value="${esc(j ? j.dueDate : "")}"></label>
      </div>
      <label class="fld">Handled by <select name="assignedTo">${staffOptions(j ? j.assignedTo : S.me.username)}</select></label>
      ${m ? `<div class="f3">
        <label class="fld">Currency <select name="currency">${options(S.d.lists.currencies, j ? j.currency : "NGN")}</select></label>
        <label class="fld">Agreed price <input name="price" inputmode="decimal" value="${j && j.price != null ? esc(j.price) : ""}"></label>
        <label class="fld">Discount <input name="discount" inputmode="decimal" value="${j && j.discount ? esc(j.discount) : ""}" placeholder="0"></label>
      </div>
      <label class="fld">Payment plan <input name="paymentPlan" value="${esc(j ? j.paymentPlan || "" : "")}" placeholder="e.g. 50% now, 50% on delivery"></label>` : ""}`;
  }

  function jobPayload(form, id) {
    const v = formData(form);
    const out = { id: id || null, clientId: v.clientId, service: v.service, title: v.title, status: v.status, startDate: v.startDate, dueDate: v.dueDate, assignedTo: v.assignedTo };
    if (can("money.edit")) Object.assign(out, { currency: v.currency, price: num(v.price) ?? 0, discount: num(v.discount) ?? 0, paymentPlan: v.paymentPlan });
    return out;
  }

  function jobForm() {
    if (!S.d.clients.length) {
      return shell("jobs", `<a class="crumb" href="#jobs">← Jobs</a><div class="head"><h1>New job</h1></div>
        <section class="card"><p>Add the client first, then create the job from their page.</p><p style="margin-top:12px"><a class="btn btn--neon" href="#clients/new">+ Add a client</a></p></section>`);
    }
    shell("jobs", `<a class="crumb" href="#jobs">← Jobs</a><div class="head"><div><h1>New job</h1><p>For work agreed outside the website. Website orders become jobs from their lead.</p></div></div>
      <section class="card"><form class="form" id="jobForm">${jobFields(null)}
        <div class="row"><button class="btn btn--neon" type="submit">Create job</button><a class="btn btn--line" href="#jobs">Cancel</a></div></form></section>`);
    S.filters.newJobClient = "";
    const f = document.getElementById("jobForm");
    f.addEventListener("submit", (e) => {
      e.preventDefault();
      act(f.querySelector("button"), async () => { const r = await api("POST", "job/save", jobPayload(f)); location.hash = "#job/" + r.id; }, "Job created.");
    });
  }

  function job(id) {
    const j = jobOf(id);
    if (!j) return shell("jobs", `<a class="crumb" href="#jobs">← Jobs</a><p class="err">That job no longer exists.</p>`);
    const c = clientOf(j.clientId) || {};
    const pays = S.d.payments.filter((p) => p.jobId === j.id);
    const showMoney = can("money.view");
    shell("jobs", `<a class="crumb" href="#jobs">← Jobs</a>
      <div class="head"><div><h1>${esc(j.title)}</h1>
        <p><span class="mono">${esc(j.id)}</span> · ${esc(j.service)} · for <a href="#client/${esc(c.id || "")}">${esc(c.name || "unknown client")}</a>${j.leadId ? ` · from lead <a href="#lead/${esc(j.leadId)}">${esc(j.leadId)}</a>` : ""}</p></div>
        <div class="row">${pill(j.status)}${showMoney ? `<button class="btn btn--line btn--small" id="printInv">Print invoice</button>` : ""}</div></div>
      <div class="cols2">
        <div class="grid">
          ${showMoney ? `<section class="card"><h2>Money</h2>
            <div class="money3"><div><span>Invoice</span><strong>${money(j.invoiced, j.currency)}</strong></div>
              <div><span>Paid</span><strong>${money(j.received, j.currency)}</strong></div>
              <div class="${j.owed > 0 ? "owed" : ""}"><span>Owed</span><strong>${money(j.owed, j.currency)}</strong></div></div>
            ${j.discount ? `<p class="muted small">Price ${money(j.price, j.currency)} less discount ${money(j.discount, j.currency)}.</p>` : ""}
            ${j.paymentPlan ? `<p class="small"><strong>Payment plan:</strong> ${esc(j.paymentPlan)}</p>` : ""}
            <div class="table-wrap" style="margin-top:10px"><table><thead><tr><th>Date</th><th>How</th><th>Reference</th><th class="num">Amount</th><th></th></tr></thead><tbody>
              ${pays.map((p) => `<tr><td>${fmtDay(p.date)}</td><td>${esc(p.method)}</td><td>${esc(p.reference)}<br><span class="muted small">by ${esc(staffName(p.recordedBy))}</span></td><td class="num">${money(p.amount, p.currency)}</td>
                <td class="num">${can("records.delete") && can("money.edit") ? `<button class="btn btn--danger btn--small" data-delpay="${esc(p.id)}">Delete</button>` : ""}</td></tr>`).join("") || `<tr><td colspan="5" class="empty">No payments yet.</td></tr>`}
            </tbody></table></div>
            ${can("money.edit") && j.owed > 0 ? `<form class="form" id="payForm" style="margin-top:14px"><h2 style="margin:0">Record a payment</h2>
              <div class="f2"><label class="fld">Amount (${esc(j.currency)}) <input name="amount" inputmode="decimal" value="${esc(j.owed)}" required></label>
                <label class="fld">Date received <input name="date" type="date" value="${localDay()}" required></label>
                <label class="fld">How <select name="method">${options(S.d.lists.paymentMethods, "Bank transfer")}</select></label>
                <label class="fld">Reference <input name="reference" placeholder="Bank or POS reference"></label></div>
              <div><button class="btn btn--neon" type="submit">Record payment</button></div></form>` : ""}
          </section>` : ""}
          <section class="card"><h2>Notes</h2>
            <div class="notes">${j.notes.map((n) => `<div class="note"><small>${esc(staffName(n.by))} · ${fmtWhen(n.at)}</small><span class="pre">${esc(n.text)}</span></div>`).join("") || `<p class="muted">No notes yet.</p>`}</div>
            ${can("jobs.edit") ? `<form class="form" id="noteForm"><label class="fld">Add a note <textarea name="text" rows="2" placeholder="Progress, decisions, files sent…"></textarea></label><div><button class="btn btn--ink btn--small" type="submit">Add note</button></div></form>` : ""}
          </section>
        </div>
        <div class="grid">
          ${can("jobs.edit") ? `<section class="card"><h2>Details</h2><form class="form" id="jobForm">${jobFields(j)}<div><button class="btn btn--ink" type="submit">Save changes</button></div></form></section>`
            : `<section class="card"><h2>Details</h2><dl class="facts"><dt>Status</dt><dd>${esc(j.status)}</dd><dt>With</dt><dd>${esc(staffName(j.assignedTo))}</dd><dt>Start</dt><dd>${fmtDay(j.startDate)}</dd><dt>Due</dt><dd>${fmtDay(j.dueDate)}</dd></dl></section>`}
          ${can("records.delete") && !pays.length ? `<div><button class="btn btn--danger btn--small" id="delJob">Delete this job</button></div>` : ""}
        </div>
      </div>`);

    const jf = document.getElementById("jobForm");
    jf && jf.addEventListener("submit", (e) => { e.preventDefault(); act(jf.querySelector("button"), () => api("POST", "job/save", jobPayload(jf, j.id)), "Job saved."); });
    const nf = document.getElementById("noteForm");
    nf && nf.addEventListener("submit", (e) => { e.preventDefault(); act(nf.querySelector("button"), () => api("POST", "job/note", { id: j.id, text: nf.text.value }), "Note added."); });
    const pf = document.getElementById("payForm");
    pf && pf.addEventListener("submit", (e) => {
      e.preventDefault();
      const v = formData(pf);
      act(pf.querySelector("button"), () => api("POST", "payment/add", { jobId: j.id, amount: num(v.amount), date: v.date, method: v.method, reference: v.reference }), "Payment recorded.");
    });
    document.querySelectorAll("[data-delpay]").forEach((b) => b.addEventListener("click", () => {
      if (confirm("Delete this payment? Only do this if it was recorded by mistake.")) act(b, () => api("POST", "payment/delete", { id: b.dataset.delpay }), "Payment deleted.");
    }));
    const dj = document.getElementById("delJob");
    dj && dj.addEventListener("click", () => {
      if (confirm(`Delete job "${j.title}"? This can't be undone.`)) act(dj, async () => { await api("POST", "job/delete", { id: j.id }); location.hash = "#jobs"; }, "Job deleted.");
    });
    const pi = document.getElementById("printInv");
    pi && pi.addEventListener("click", () => printInvoice(j, c, pays));
  }

  function printInvoice(j, c, pays) {
    const box = document.getElementById("print");
    box.innerHTML = `<div class="inv-head"><div><img src="/assets/brand/xolve-wordmark-on-white.svg" alt="Xolve"><p>Every problem has a Xolution<br>get.xolutions@gmail.com · xolve-it.pages.dev</p></div>
      <div style="text-align:right"><h1>${j.owed > 0 ? "Invoice" : "Receipt"}</h1><p>${esc(j.id)}<br>${fmtDay(localDay())}</p></div></div>
      <p><strong>Bill to:</strong> ${esc(c.name || "")}${c.company ? `, ${esc(c.company)}` : ""}<br>${esc(c.phone || "")} ${esc(c.email || "")}</p>
      <table><thead><tr><th>Description</th><th class="num">Amount</th></tr></thead><tbody>
        <tr><td>${esc(j.title)} (${esc(j.service)})</td><td class="num">${money(j.price, j.currency)}</td></tr>
        ${j.discount ? `<tr><td>Discount</td><td class="num">−${money(j.discount, j.currency)}</td></tr>` : ""}
        <tr class="tot"><td>Total</td><td class="num">${money(j.invoiced, j.currency)}</td></tr>
        ${pays.map((p) => `<tr><td>Paid ${fmtDay(p.date)} by ${esc(p.method.toLowerCase())}${p.reference ? ` (${esc(p.reference)})` : ""}</td><td class="num">−${money(p.amount, p.currency)}</td></tr>`).join("")}
        <tr class="tot"><td>${j.owed > 0 ? "Balance due" : "Paid in full"}</td><td class="num">${money(j.owed, j.currency)}</td></tr>
      </tbody></table>
      ${j.paymentPlan ? `<p style="margin-top:6mm"><strong>Payment plan:</strong> ${esc(j.paymentPlan)}</p>` : ""}
      <p style="margin-top:10mm">Thank you for choosing Xolve.</p>`;
    window.print();
  }

  // ---------------------------------------------------------------- clients
  function clientTotals(cid) {
    const js = S.d.jobs.filter((j) => j.clientId === cid);
    return {
      jobs: js,
      owed: can("money.view") ? sumBy(js.filter((j) => j.owed > 0 && j.status !== "Cancelled"), (j) => [j.currency, j.owed]) : {},
      paid: can("money.view") ? sumBy(S.d.payments.filter((p) => p.clientId === cid), (p) => [p.currency, p.amount]) : {},
    };
  }

  function clients(id) {
    if (id === "new") return clientForm(null);
    const f = S.filters.clients || (S.filters.clients = { q: "" });
    const q = f.q.toLowerCase();
    const list = S.d.clients.filter((c) => !q || [c.name, c.company, c.email, c.phone].join(" ").toLowerCase().includes(q));
    const showMoney = can("money.view");
    shell("clients", `
      <div class="head"><div><h1>Clients</h1><p>Everyone we've done work for. Totals are worked out from jobs and payments.</p></div>
        ${can("clients.edit") ? `<a class="btn btn--neon" href="#clients/new">+ Add a client</a>` : ""}</div>
      <div class="filters"><input class="search" id="q" type="search" placeholder="Search name, company, phone…" value="${esc(f.q)}"></div>
      <section class="card"><div class="table-wrap"><table>
        <thead><tr><th>Client</th><th>Contact</th><th class="num">Jobs</th>${showMoney ? `<th class="num">Paid</th><th class="num">Owed</th>` : ""}</tr></thead>
        <tbody>${list.map((c) => { const t = clientTotals(c.id); return `<tr data-go="#client/${esc(c.id)}">
          <td><strong>${esc(c.name)}</strong>${c.company ? `<br><span class="muted small">${esc(c.company)}</span>` : ""}</td>
          <td>${esc(c.phone)}<br><span class="muted small">${esc(c.email)}</span></td><td class="num">${t.jobs.length}</td>
          ${showMoney ? `<td class="num">${Object.keys(t.paid).length ? esc(moneyList(t.paid)) : "—"}</td><td class="num">${Object.keys(t.owed).length ? `<strong>${esc(moneyList(t.owed))}</strong>` : "—"}</td>` : ""}</tr>`; }).join("") || `<tr><td colspan="5" class="empty">No clients yet. They're added when a lead becomes a job.</td></tr>`}</tbody>
      </table></div></section>`);
    const qi = document.getElementById("q");
    qi.addEventListener("input", () => { f.q = qi.value; clearTimeout(clients.t); clients.t = setTimeout(() => { clients(); const n = document.getElementById("q"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250); });
  }

  const clientFields = (c) => `<div class="f2">
      <label class="fld">Name <input name="name" value="${esc(c ? c.name : "")}" required></label>
      <label class="fld">Business name <input name="company" value="${esc(c ? c.company : "")}"></label>
      <label class="fld">Phone or WhatsApp <input name="phone" inputmode="tel" value="${esc(c ? c.phone : "")}"></label>
      <label class="fld">Email <input name="email" type="email" value="${esc(c ? c.email : "")}"></label>
      <label class="fld">Country <input name="country" value="${esc(c ? c.country : "Nigeria")}"></label>
    </div>
    <label class="fld">Notes <textarea name="notes" rows="3">${esc(c ? c.notes : "")}</textarea></label>`;

  function clientForm() {
    shell("clients", `<a class="crumb" href="#clients">← Clients</a><div class="head"><h1>Add a client</h1></div>
      <section class="card"><form class="form" id="clientForm">${clientFields(null)}
        <div class="row"><button class="btn btn--neon" type="submit">Save client</button><a class="btn btn--line" href="#clients">Cancel</a></div></form></section>`);
    const f = document.getElementById("clientForm");
    f.addEventListener("submit", (e) => {
      e.preventDefault();
      act(f.querySelector("button"), async () => { const r = await api("POST", "client/save", formData(f)); location.hash = "#client/" + r.client.id; }, "Client saved.");
    });
  }

  function client(id) {
    const c = clientOf(id);
    if (!c) return shell("clients", `<a class="crumb" href="#clients">← Clients</a><p class="err">That client no longer exists.</p>`);
    const t = clientTotals(c.id);
    const showMoney = can("money.view");
    shell("clients", `<a class="crumb" href="#clients">← Clients</a>
      <div class="head"><div><h1>${esc(c.name)}</h1><p>${esc(c.company || "")}${c.company ? " · " : ""}client since ${fmtWhen(c.createdAt).split(",")[0]}</p></div>
        ${can("jobs.edit") ? `<button class="btn btn--neon" id="newJob">+ New job for ${esc(c.name.split(" ")[0])}</button>` : ""}</div>
      ${showMoney ? `<div class="kpis"><div class="kpi"><span>Paid to date</span><strong>${esc(moneyList(t.paid))}</strong></div><div class="kpi${Object.keys(t.owed).length ? " kpi--alert" : ""}"><span>Still owes</span><strong>${esc(moneyList(t.owed))}</strong></div></div>` : ""}
      <div class="cols2">
        <section class="card"><h2>Jobs</h2><div class="table-wrap"><table><tbody>
          ${t.jobs.map((j) => `<tr data-go="#job/${esc(j.id)}"><td><strong>${esc(j.title)}</strong><br><span class="muted small">${esc(j.service)}</span></td><td>${pill(j.status)}</td>
            ${showMoney ? `<td class="num">${money(j.invoiced, j.currency)}${j.owed > 0 ? `<br><span class="small" style="color:var(--red)">owes ${money(j.owed, j.currency)}</span>` : ""}</td>` : ""}</tr>`).join("") || `<tr><td class="empty">No jobs yet.</td></tr>`}
        </tbody></table></div></section>
        <section class="card"><h2>Details</h2>${can("clients.edit") ? `<form class="form" id="clientForm">${clientFields(c)}<div class="row"><button class="btn btn--ink" type="submit">Save</button>
          ${can("records.delete") && !t.jobs.length ? `<button class="btn btn--danger btn--small" type="button" id="delClient">Delete client</button>` : ""}
          ${can("showcase.edit") ? `<button class="btn btn--line btn--small" type="button" id="showClient">Show on the website</button>` : ""}</div></form>`
          : `<dl class="facts"><dt>Phone</dt><dd>${esc(c.phone)}</dd><dt>Email</dt><dd>${esc(c.email)}</dd><dt>Country</dt><dd>${esc(c.country)}</dd><dt>Notes</dt><dd class="pre">${esc(c.notes)}</dd></dl>`}</section>
      </div>`);
    const f = document.getElementById("clientForm");
    f && f.addEventListener("submit", (e) => { e.preventDefault(); act(f.querySelector("button"), () => api("POST", "client/save", { id: c.id, ...formData(f) }), "Client saved."); });
    const nj = document.getElementById("newJob");
    nj && nj.addEventListener("click", () => { S.filters.newJobClient = c.id; location.hash = "#jobs/new"; });
    const sc = document.getElementById("showClient");
    sc && sc.addEventListener("click", () => { location.hash = "#showcase/client:" + c.id; });
    const dc = document.getElementById("delClient");
    dc && dc.addEventListener("click", () => { if (confirm(`Delete ${c.name}? This can't be undone.`)) act(dc, async () => { await api("POST", "client/delete", { id: c.id }); location.hash = "#clients"; }, "Client deleted."); });
  }

  // ---------------------------------------------------------------- money
  function money_(tab) {
    tab = tab === "expenses" ? "expenses" : "payments";
    const f = S.filters.money || (S.filters.money = { month: localDay().slice(0, 7) });
    const inMonth = (d) => !f.month || d.startsWith(f.month);
    const pays = S.d.payments.filter((p) => inMonth(p.date));
    const exps = S.d.expenses.filter((x) => inMonth(x.date));
    const months = [...new Set([localDay().slice(0, 7), ...S.d.payments.map((p) => p.date.slice(0, 7)), ...S.d.expenses.map((x) => x.date.slice(0, 7))])].sort().reverse();
    shell("money", `
      <div class="head"><div><h1>Money</h1><p>Cash in (payments on jobs) and cash out (expenses).</p></div>
        <select class="sel" id="month" style="width:auto">${options([["", "All time"], ...months.map((m) => [m, new Date(m + "-01T00:00:00").toLocaleDateString("en-GB", { month: "long", year: "numeric" })])], f.month)}</select></div>
      <div class="kpis"><div class="kpi"><span>Cash in</span><strong>${esc(moneyList(sumBy(pays, (p) => [p.currency, p.amount])))}</strong></div>
        <div class="kpi"><span>Cash out</span><strong>${esc(moneyList(sumBy(exps, (x) => [x.currency, x.amount])))}</strong></div></div>
      <div class="filters"><a class="chip${tab === "payments" ? " is-on" : ""}" href="#money">Payments in</a><a class="chip${tab === "expenses" ? " is-on" : ""}" href="#money/expenses">Expenses out</a></div>
      ${tab === "payments" ? `<section class="card"><div class="table-wrap"><table>
        <thead><tr><th>Date</th><th>Client and job</th><th>How</th><th class="num">Amount</th></tr></thead>
        <tbody>${pays.map((p) => { const j = jobOf(p.jobId) || {}; return `<tr data-go="#job/${esc(p.jobId)}"><td>${fmtDay(p.date)}</td>
          <td><strong>${esc((clientOf(p.clientId) || {}).name || "")}</strong><br><span class="muted small">${esc(j.title || p.jobId)}</span></td>
          <td>${esc(p.method)}<br><span class="muted small">${esc(p.reference)}</span></td><td class="num">${money(p.amount, p.currency)}</td></tr>`; }).join("") || `<tr><td colspan="4" class="empty">No payments in this period. Record payments from a job's page.</td></tr>`}</tbody>
      </table></div></section>`
      : `<div class="cols2"><section class="card"><div class="table-wrap"><table>
        <thead><tr><th>Date</th><th>What</th><th class="num">Amount</th><th></th></tr></thead>
        <tbody>${exps.map((x) => `<tr><td>${fmtDay(x.date)}</td><td><strong>${esc(x.description)}</strong><br><span class="muted small">${esc(x.category)}${x.paidBy ? ` · paid by ${esc(x.paidBy)}` : ""}${x.jobId ? ` · for ${esc((jobOf(x.jobId) || {}).title || x.jobId)}` : ""}</span></td>
          <td class="num">${money(x.amount, x.currency)}</td>
          <td class="num">${can("money.edit") ? `<button class="btn btn--line btn--small" data-editexp="${esc(x.id)}">Edit</button>` : ""} ${can("records.delete") && can("money.edit") ? `<button class="btn btn--danger btn--small" data-delexp="${esc(x.id)}">Delete</button>` : ""}</td></tr>`).join("") || `<tr><td colspan="4" class="empty">No expenses in this period.</td></tr>`}</tbody>
      </table></div></section>
      ${can("money.edit") ? `<section class="card"><h2 id="expTitle">Record an expense</h2><form class="form" id="expForm">
        <input type="hidden" name="id">
        <label class="fld">What was it for? <input name="description" placeholder="e.g. Domain for Mama Ngozi's website" required></label>
        <div class="f2"><label class="fld">Category <select name="category">${options(S.d.lists.expenseCategories, "Software and hosting")}</select></label>
          <label class="fld">Date <input name="date" type="date" value="${localDay()}" required></label>
          <label class="fld">Currency <select name="currency">${options(S.d.lists.currencies, "NGN")}</select></label>
          <label class="fld">Amount <input name="amount" inputmode="decimal" required></label>
          <label class="fld">Paid by <input name="paidBy" placeholder="Who paid"></label>
          <label class="fld">For a job? <select name="jobId">${options(S.d.jobs.map((j) => [j.id, j.title]), "", "Not for a job")}</select></label></div>
        <div class="row"><button class="btn btn--neon" type="submit">Save expense</button><button class="btn btn--line" type="reset">Clear</button></div>
      </form></section>` : ""}</div>`}`);
    document.getElementById("month").addEventListener("change", (e) => { f.month = e.target.value; money_(tab); });
    const ef = document.getElementById("expForm");
    if (ef) {
      ef.addEventListener("submit", (e) => {
        e.preventDefault();
        const v = formData(ef);
        act(ef.querySelector("button"), () => api("POST", "expense/save", { ...v, id: v.id || null, amount: num(v.amount) }), "Expense saved.");
      });
      ef.addEventListener("reset", () => { document.getElementById("expTitle").textContent = "Record an expense"; });
      document.querySelectorAll("[data-editexp]").forEach((b) => b.addEventListener("click", () => {
        const x = S.d.expenses.find((e) => e.id === b.dataset.editexp);
        ["id", "description", "category", "date", "currency", "amount", "paidBy", "jobId"].forEach((k) => { ef.elements[k].value = x[k] ?? ""; });
        document.getElementById("expTitle").textContent = "Edit expense";
        ef.scrollIntoView({ behavior: "smooth" });
      }));
    }
    document.querySelectorAll("[data-delexp]").forEach((b) => b.addEventListener("click", () => {
      if (confirm("Delete this expense?")) act(b, () => api("POST", "expense/delete", { id: b.dataset.delexp }), "Expense deleted.");
    }));
  }

  // ---------------------------------------------------------------- website showcase
  // The strip of partner brands, clients and certifications on the home page (js/showcase.js). Empty = hidden there.
  const SHOW = {
    Partner: { note: "e.g. Handmade leather", yes: "They've agreed to be shown on the Xolve website" },
    Client: { note: "e.g. Website and Ledger Terminal", yes: "They've agreed to be shown on the Xolve website" },
    Certification: { note: "e.g. who awarded it", yes: "Xolve holds this certification" },
  };

  /** Shrinks a chosen picture to a small logo, so the home page stays quick. */
  function smallLogo(file) {
    return new Promise((done, fail) => {
      const bad = () => fail(new Error("That file isn't a picture we can use. Try a PNG, JPG or SVG."));
      if (!/^image\//.test(file.type) || file.size > 15e6) return bad();
      const rd = new FileReader();
      rd.onerror = bad;
      rd.onload = () => {
        const img = new Image();
        img.onerror = bad;
        img.onload = () => {
          const w = img.naturalWidth || 480, h = img.naturalHeight || 160;
          for (let k = Math.min(540 / w, 150 / h, file.type.includes("svg") ? 99 : 1); k > 0.01; k *= 0.75) {
            const c = document.createElement("canvas");
            c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
            c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
            let out = c.toDataURL("image/webp", 0.92);
            if (!out.startsWith("data:image/webp")) out = c.toDataURL("image/png");
            if (out.length <= 100000) return done(out);
          }
          bad();
        };
        img.src = rd.result;
      };
      rd.readAsDataURL(file);
    });
  }

  function showcase(from) {
    if (!S.show) {
      shell("showcase", `<div class="head"><div><h1>Website showcase</h1></div></div><p class="muted">Loading…</p>`);
      api("GET", "showcase").then((r) => { S.show = r.items; if (location.hash.startsWith("#showcase")) showcase(from); }, (e) => { if (e.message !== "Signed out") toast(e.message, true); });
      return;
    }
    const today = new Date().toISOString().slice(0, 10);
    const ended = (i) => i.until && i.until < today;
    const live = S.show.filter((i) => i.visible && i.agreed && !ended(i)).length;
    shell("showcase", `
      <div class="head"><div><h1>Website showcase</h1><p>Partner brands, clients and certifications in the moving strip on the Xolve home page.</p></div>
        <a class="btn btn--line" href="/" target="_blank" rel="noopener">See the website</a></div>
      <p class="${live ? "ok" : "note"} gapb">${live ? `${live} showing on the home page now. Changes appear there within about 5 minutes.` : "Nothing is showing, so the whole section is hidden from visitors. It appears by itself when you add the first one."}</p>
      <div class="cols2"><section class="card"><h2>Your list</h2>${S.show.length ? `<div class="shows">${S.show.map((i) => `<div class="show">
          <span class="show__logo">${i.logo ? `<img src="${esc(i.logo)}" alt="">` : esc(i.name.slice(0, 1).toUpperCase())}</span>
          <div class="show__t"><strong>${esc(i.name)}</strong><span class="muted small">${esc(i.kind)}${i.note ? ` · ${esc(i.note)}` : ""}${i.until ? ` · ${ended(i) ? "ended" : "until"} ${fmtDay(i.until)}` : ""}</span></div>
          <span class="pill${i.visible && !ended(i) ? " pill--won" : ended(i) && i.visible ? " pill--late" : ""}">${ended(i) && i.visible ? "Ended" : i.visible ? "On the website" : "Hidden"}</span>
          <div class="show__b"><button class="btn btn--line btn--small" data-flip="${esc(i.id)}">${i.visible ? "Hide" : "Show"}</button>
            <button class="btn btn--line btn--small" data-editshow="${esc(i.id)}">Edit</button>
            <button class="btn btn--danger btn--small" data-delshow="${esc(i.id)}">Remove</button></div></div>`).join("")}</div>` : `<p class="empty">No partners, clients or certifications yet.</p>`}</section>
      <section class="card"><h2 id="showTitle">Add one</h2><form class="form" id="showForm" novalidate>
        <input type="hidden" name="id">
        <div class="f2"><label class="fld">What is it? <select name="kind">${options(S.d.lists.showcaseKinds || Object.keys(SHOW), "Partner")}</select></label>
          <label class="fld">Name <input name="name" maxlength="60"></label></div>
        <label class="fld">Logo <span class="hint">Optional. PNG, JPG or SVG; we shrink it for you. Without one, the name is shown.</span>
          <input name="file" type="file" accept="image/*"></label>
        <div class="showlogo" id="showLogo" hidden><span class="show__logo"><img alt="The logo you chose"></span>
          <label class="check"><input type="checkbox" name="logoOnly"> The logo already has the name in it</label>
          <button class="btn btn--line btn--small" type="button" id="showNoLogo">Remove logo</button></div>
        <div class="f2"><label class="fld">Short line <span class="hint">Optional</span> <input name="note" maxlength="60"></label>
          <label class="fld">Web address <span class="hint">Optional</span> <input name="link" maxlength="300" placeholder="brandname.com"></label></div>
        <label class="fld" id="showUntil">Valid until <span class="hint">Optional. It leaves the website by itself after this day.</span> <input name="until" type="date"></label>
        <label class="check"><input type="checkbox" name="agreed"> <span id="showYes"></span></label>
        <label class="check"><input type="checkbox" name="visible" checked> Show it on the website</label>
        <p class="err" id="formErr" hidden></p>
        <div class="row"><button class="btn btn--neon" type="submit">Save</button><button class="btn btn--line" type="reset">Clear</button></div>
      </form></section></div>`);

    const f = document.getElementById("showForm"), E = f.elements, pic = document.getElementById("showLogo");
    let logo = "";
    const setLogo = (v) => { logo = v || ""; pic.hidden = !logo; if (logo) pic.querySelector("img").src = logo; else E.logoOnly.checked = false; };
    const words = () => {
      const k = SHOW[E.kind.value] || SHOW.Partner;
      E.note.placeholder = k.note; document.getElementById("showYes").textContent = k.yes;
      document.getElementById("showUntil").hidden = E.kind.value !== "Certification";
    };
    const fill = (i, title) => {
      ["id", "kind", "name", "note", "link", "until"].forEach((k) => { E[k].value = i[k] || (k === "kind" ? "Partner" : ""); });
      E.file.value = ""; E.agreed.checked = !!i.agreed; E.visible.checked = i.visible !== false;
      setLogo(i.logo); E.logoOnly.checked = !!i.logoOnly;
      document.getElementById("showTitle").textContent = title; document.getElementById("formErr").hidden = true; words();
    };
    words();
    E.kind.addEventListener("change", () => { E.agreed.checked = false; words(); });
    E.file.addEventListener("change", async () => {
      if (!E.file.files[0]) return;
      try { setLogo(await smallLogo(E.file.files[0])); document.getElementById("formErr").hidden = true; } catch (e) { E.file.value = ""; showErr(e.message); }
    });
    document.getElementById("showNoLogo").addEventListener("click", () => { E.file.value = ""; setLogo(""); });
    f.addEventListener("reset", (e) => { e.preventDefault(); fill({}, "Add one"); });
    const change = async (path, body) => { const r = await api("POST", path, body); S.show = r.items; return r; };
    f.addEventListener("submit", (e) => {
      e.preventDefault();
      if (!E.name.value.trim()) { showErr("Please enter the name."); E.name.focus(); return; }
      if (E.visible.checked && !E.agreed.checked) { showErr(`Before it goes on the website, please tick "${SHOW[E.kind.value].yes}".`); E.agreed.focus(); return; }
      const on = E.visible.checked;
      act(f.querySelector("button[type=submit]"), async () => {
        const r = await change("showcase/save", { id: E.id.value || null, kind: E.kind.value, name: E.name.value, note: E.note.value, link: E.link.value, until: E.kind.value === "Certification" ? E.until.value : "", logo, logoOnly: E.logoOnly.checked, agreed: E.agreed.checked, visible: on });
        if (from) history.replaceState(null, "", "#showcase");
        return r;
      }, on && E.kind.value === "Certification" && ended({ until: E.until.value }) ? "Saved. Its last day has passed, so it stays off the website." : on ? "Saved. It will be on the home page within about 5 minutes." : "Saved, and hidden from the website.");
    });
    const by = (id) => S.show.find((i) => i.id === id);
    const edit = (i) => { fill(i, "Edit " + i.name); f.scrollIntoView({ behavior: "smooth", block: "center" }); };
    document.querySelectorAll("[data-editshow]").forEach((b) => b.addEventListener("click", () => edit(by(b.dataset.editshow))));
    document.querySelectorAll("[data-flip]").forEach((b) => b.addEventListener("click", () => {
      const i = by(b.dataset.flip);
      if (!i.visible && !i.agreed) { edit(i); E.visible.checked = true; showErr(`Please tick "${SHOW[i.kind].yes}" first, then save.`); return; }
      act(b, () => change("showcase/save", { id: i.id, visible: !i.visible }), i.visible ? "Hidden from the website." : "Showing on the website.");
    }));
    document.querySelectorAll("[data-delshow]").forEach((b) => b.addEventListener("click", () => {
      const i = by(b.dataset.delshow);
      if (confirm(`Remove ${i.name} from the list? To take it off the website for a while, use Hide instead.`)) act(b, () => change("showcase/delete", { id: i.id }), "Removed.");
    }));

    // arrived from a partner's application or a client's page: fill in what we already know
    const [what, id] = (from || "").split(":");
    if (what === "lead") {
      const l = S.d.leads.find((x) => x.id === id), g = (re) => ((l && re.exec(l.details || "")) || [])[1] || "";
      const at = g(/^Find them at: (.+)$/m).trim();
      if (l) fill({ kind: "Partner", name: g(/^Brand: (.+)$/m).trim() || l.name, link: /^\S+\.\S+$/.test(at) && !at.startsWith("@") ? at : "" }, "Add a partner brand");
    } else if (what === "client") {
      const c = clientOf(id);
      if (c) fill({ kind: "Client", name: c.company || c.name }, "Add a client");
    }
  }

  // ---------------------------------------------------------------- reports
  function reports() {
    const today = localDay();
    const r = S.report || (S.report = { from: today.slice(0, 8) + "01", to: today });
    const inR = (d) => d >= r.from && d <= r.to;
    const pays = S.d.payments.filter((p) => inR(p.date));
    const exps = S.d.expenses.filter((x) => inR(x.date));
    const leadsR = S.d.leads.filter((l) => inR(localDay(new Date(l.receivedAt))));
    const cur = [...new Set([...pays.map((p) => p.currency), ...exps.map((x) => x.currency)])];
    if (!cur.length) cur.push("NGN");
    const inByCur = sumBy(pays, (p) => [p.currency, p.amount]);
    const outByCur = sumBy(exps, (x) => [x.currency, x.amount]);
    const byService = {};
    pays.forEach((p) => { const s = (jobOf(p.jobId) || {}).service || "Other"; const k = s + "|" + p.currency; byService[k] = (byService[k] || 0) + p.amount; });
    const byCat = {};
    exps.forEach((x) => { const k = x.category + "|" + x.currency; byCat[k] = (byCat[k] || 0) + x.amount; });
    const debtors = S.d.jobs.filter((j) => j.owed > 0 && j.status !== "Cancelled").sort((a, b) => b.owed - a.owed);
    const funnel = S.d.lists.leadStatuses.map((s) => [s, leadsR.filter((l) => l.status === s).length]);
    const won = leadsR.filter((l) => l.status === "Won").length;
    const decided = leadsR.filter((l) => ["Won", "Lost"].includes(l.status)).length;
    const preset = (a, b) => `${a}|${b}`;
    const y = new Date().getFullYear(), m = new Date().getMonth();
    const lastStart = localDay(new Date(y, m - 1, 1)), lastEnd = localDay(new Date(y, m, 0));
    shell("reports", `
      <div class="head"><div><h1>Reports</h1><p>Cash flow, what sells, who owes us, and how leads turn into work.</p></div>
        <div class="row"><button class="btn btn--line btn--small" id="csv">Download payments and expenses (CSV)</button><button class="btn btn--line btn--small" id="printRep">Print</button></div></div>
      <div class="filters">
        <select class="sel" id="preset" style="width:auto">${options([[preset(today.slice(0, 8) + "01", today), "This month"], [preset(lastStart, lastEnd), "Last month"], [preset(y + "-01-01", today), "This year"], [preset("2020-01-01", today), "All time"]], preset(r.from, r.to), "Custom dates")}</select>
        <label class="check small">From <input class="sel" type="date" id="from" value="${r.from}" style="width:auto"></label>
        <label class="check small">To <input class="sel" type="date" id="to" value="${r.to}" style="width:auto"></label>
      </div>
      <div class="kpis">${cur.map((c) => `<div class="kpi"><span>${esc(c)} net cash</span><strong>${money((inByCur[c] || 0) - (outByCur[c] || 0), c)}</strong>
        <small>In ${money(inByCur[c] || 0, c)} · out ${money(outByCur[c] || 0, c)}</small></div>`).join("")}
        <div class="kpi"><span>Leads in period</span><strong>${leadsR.length}</strong><small>${decided ? `${Math.round((won / decided) * 100)}% of decided leads won` : "None decided yet"}</small></div></div>
      <div class="cols2">
        <section class="card"><h2>Cash in by Xolution</h2><table><tbody>${Object.entries(byService).sort((a, b) => b[1] - a[1]).map(([k, v]) => { const [s, c] = k.split("|"); return `<tr><td>${esc(s)}</td><td class="num">${money(v, c)}</td></tr>`; }).join("") || `<tr><td class="empty">No payments in this period.</td></tr>`}</tbody></table></section>
        <section class="card"><h2>Cash out by category</h2><table><tbody>${Object.entries(byCat).sort((a, b) => b[1] - a[1]).map(([k, v]) => { const [s, c] = k.split("|"); return `<tr><td>${esc(s)}</td><td class="num">${money(v, c)}</td></tr>`; }).join("") || `<tr><td class="empty">No expenses in this period.</td></tr>`}</tbody></table></section>
        <section class="card"><h2>Who owes us (today)</h2><table><tbody>${debtors.map((j) => `<tr data-go="#job/${esc(j.id)}"><td><strong>${esc((clientOf(j.clientId) || {}).name || "")}</strong><br><span class="muted small">${esc(j.title)}</span></td><td class="num"><strong>${money(j.owed, j.currency)}</strong></td></tr>`).join("") || `<tr><td class="empty">Nobody owes us anything.</td></tr>`}</tbody></table></section>
        <section class="card"><h2>Leads in period</h2><table><tbody>${funnel.map(([s, n]) => `<tr><td>${pill(s)}</td><td class="num">${n}</td></tr>`).join("")}</tbody></table>
          <p class="muted small" style="margin-top:8px">By Xolution: ${esc(Object.entries(sumBy(leadsR, (l) => [l.service, 1])).map(([s, n]) => `${s} ${n}`).join(", ") || "none")}</p></section>
      </div>`);
    const setR = () => { S.report = { from: document.getElementById("from").value || "2020-01-01", to: document.getElementById("to").value || today }; reports(); };
    document.getElementById("from").addEventListener("change", setR);
    document.getElementById("to").addEventListener("change", setR);
    document.getElementById("preset").addEventListener("change", (e) => { if (!e.target.value) return; const [a, b] = e.target.value.split("|"); S.report = { from: a, to: b }; reports(); });
    document.getElementById("printRep").addEventListener("click", () => {
      document.getElementById("print").innerHTML = `<h1>Xolve report: ${fmtDay(r.from)} to ${fmtDay(r.to)}</h1>` + document.getElementById("main").innerHTML;
      window.print();
    });
    document.getElementById("csv").addEventListener("click", () => {
      const rows = [["Type", "Date", "Client or category", "Job or description", "Currency", "Amount", "Method", "Reference"]];
      pays.forEach((p) => rows.push(["Payment in", p.date, (clientOf(p.clientId) || {}).name || "", (jobOf(p.jobId) || {}).title || p.jobId, p.currency, p.amount, p.method, p.reference]));
      exps.forEach((x) => rows.push(["Expense out", x.date, x.category, x.description, x.currency, -x.amount, "", x.paidBy]));
      const csv = "﻿" + rows.map((row) => row.map((v) => { const s = String(v ?? ""); return /[",\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"` : s; }).join(",")).join("\r\n");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
      a.download = `xolve-cash-${r.from}-to-${r.to}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    });
  }

  // ---------------------------------------------------------------- team
  function team() {
    const levelName = (n) => (S.d.levels.find((l) => l.id === n) || {}).name || n;
    const levelChoices = S.d.levels.filter((l) => l.id !== 0 || S.me.level === 0).map((l) => [l.id, l.name]);
    shell("team", `
      <div class="head"><div><h1>Team</h1><p>Who can sign in, and what each level may do. Owners can always do everything.</p></div></div>
      ${can("staff.manage") ? `<div class="cols2">
        <section class="card"><h2>Staff</h2><div class="table-wrap"><table>
          <thead><tr><th>Name</th><th>Level</th><th>Last sign-in</th><th></th></tr></thead>
          <tbody>${S.d.staff.map((s) => `<tr><td><strong>${esc(s.displayName)}</strong><br><span class="muted small">@${esc(s.username)}${s.active ? "" : " · switched off"}${s.locked ? " · locked" : ""}${s.mustChangePassword ? " · must set password" : ""}</span></td>
            <td>${esc(levelName(s.level))}</td><td class="small">${s.lastLoginAt ? ago(s.lastLoginAt) : "Never"}</td>
            <td class="num">${s.username !== S.me.username && (s.level !== 0 || S.me.level === 0) ? `<button class="btn btn--line btn--small" data-editstaff="${esc(s.username)}">Change</button>` : ""}</td></tr>`).join("")}</tbody>
        </table></div></section>
        <section class="card"><h2 id="staffTitle">Add someone</h2><form class="form" id="staffForm">
          <div class="f2"><label class="fld">Their name <input name="displayName" required></label>
            <label class="fld">Username <input name="username" autocapitalize="none" placeholder="e.g. ada" required></label>
            <label class="fld">Level <select name="level">${options(levelChoices, 1)}</select></label>
            <label class="fld" id="activeFld" hidden>Account <select name="active">${options([["true", "Switched on"], ["false", "Switched off"]], "true")}</select></label>
            <label class="fld">Phone <input name="phone" inputmode="tel"></label>
            <label class="fld">Email <input name="email" type="email"></label></div>
          <label class="fld"><span id="pwLabel">Temporary password</span> <span class="hint">At least 10 characters. Give it to them in person or by phone; they'll choose their own when they sign in.</span><input name="password" type="text" autocomplete="off"></label>
          <div class="row"><button class="btn btn--neon" type="submit">Save</button><button class="btn btn--line" type="reset">Clear</button><button class="btn btn--line" type="button" id="resetPw" hidden>Reset their password</button></div>
        </form></section>
      </div>` : ""}
      ${can("settings.manage") ? `<section class="card" style="margin-top:18px"><h2>What each level may do</h2>
        <form id="permForm"><div class="table-wrap"><table class="perm"><thead><tr><th>Permission</th>${S.d.levels.map((l) => `<th>${esc(l.name)}</th>`).join("")}</tr></thead>
          <tbody>${S.d.actions.map((a) => `<tr><td>${esc(a.label)}</td>${S.d.levels.map((l) => l.id === 0 ? `<td>✓</td>`
            : `<td><input type="checkbox" name="${l.id}" value="${esc(a.id)}"${(S.d.permissions[String(l.id)] || []).includes(a.id) ? " checked" : ""} aria-label="${esc(l.name)}: ${esc(a.label)}"></td>`).join("")}</tr>`).join("")}</tbody></table></div>
          <div style="margin-top:12px"><button class="btn btn--ink" type="submit">Save permissions</button></div></form></section>` : ""}`);

    const sf = document.getElementById("staffForm");
    if (sf) {
      let editing = "";
      sf.addEventListener("submit", (e) => {
        e.preventDefault();
        const v = formData(sf);
        const body = editing
          ? { username: editing, displayName: v.displayName, level: Number(v.level), active: v.active === "true", phone: v.phone, email: v.email }
          : { username: v.username, displayName: v.displayName, level: Number(v.level), phone: v.phone, email: v.email, password: v.password };
        act(sf.querySelector("button"), () => api("POST", "staff/save", body), editing ? "Saved." : "Added. Give them their username and temporary password.");
      });
      sf.addEventListener("reset", () => {
        editing = "";
        sf.username.readOnly = false;
        document.getElementById("staffTitle").textContent = "Add someone";
        document.getElementById("activeFld").hidden = true;
        document.getElementById("resetPw").hidden = true;
        document.getElementById("pwLabel").textContent = "Temporary password";
      });
      document.querySelectorAll("[data-editstaff]").forEach((b) => b.addEventListener("click", () => {
        const s = S.d.staff.find((x) => x.username === b.dataset.editstaff);
        editing = s.username;
        sf.displayName.value = s.displayName; sf.username.value = s.username; sf.username.readOnly = true;
        sf.level.value = s.level; sf.active.value = String(s.active); sf.phone.value = s.phone || ""; sf.email.value = s.email || ""; sf.password.value = "";
        document.getElementById("staffTitle").textContent = "Change " + s.displayName;
        document.getElementById("activeFld").hidden = false;
        document.getElementById("resetPw").hidden = false;
        document.getElementById("pwLabel").textContent = "New temporary password (only for a reset)";
        sf.scrollIntoView({ behavior: "smooth" });
      }));
      document.getElementById("resetPw").addEventListener("click", (e) => {
        if (!editing) return;
        if (!sf.password.value) return toast("Type a new temporary password first.", true);
        act(e.currentTarget, () => api("POST", "staff/password", { username: editing, password: sf.password.value }), "Password reset. They'll choose a new one when they sign in.");
      });
    }
    const pf = document.getElementById("permForm");
    pf && pf.addEventListener("submit", (e) => {
      e.preventDefault();
      const perms = {};
      S.d.levels.filter((l) => l.id !== 0).forEach((l) => { perms[String(l.id)] = [...pf.querySelectorAll(`input[name="${l.id}"]:checked`)].map((i) => i.value); });
      act(pf.querySelector("button"), () => api("POST", "permissions/save", { permissions: perms }), "Permissions saved.");
    });
  }

  // ---------------------------------------------------------------- audit log
  async function log() {
    shell("log", `<div class="head"><div><h1>Audit log</h1><p>Every sign-in and change, newest first.</p></div></div><section class="card"><p class="muted">Loading…</p></section>`);
    try {
      const r = await api("GET", "log?max=500");
      document.querySelector("#main .card").innerHTML = `<div class="table-wrap"><table><thead><tr><th>When</th><th>Who</th><th>What</th><th>Record</th><th>Detail</th></tr></thead><tbody>
        ${r.entries.map((e) => `<tr><td class="small">${fmtWhen(e.at)}</td><td>${esc(e.by === "website" ? "Website" : staffName(e.by))}</td><td>${esc(e.action)}</td>
          <td class="mono">${/^(XO|J|C)-/.test(e.target) ? `<a href="#${e.target.startsWith("J-") ? "job" : e.target.startsWith("C-") ? "client" : "lead"}/${esc(e.target)}">${esc(e.target)}</a>` : esc(e.target)}</td><td class="small">${esc(e.detail)}</td></tr>`).join("") || `<tr><td colspan="5" class="empty">Nothing yet.</td></tr>`}</tbody></table></div>`;
    } catch (e) { if (e.message !== "Signed out") toast(e.message, true); }
  }

  // ---------------------------------------------------------------- Budget Planner users
  const APP_NAME = { web: "Website", pwa: "Installed app", windows: "Windows app", mac: "Mac app" };
  const VIA_NAME = { google: "Google", microsoft: "Microsoft", email: "Email code", phone: "Phone (unconfirmed)", "not given": "Not given" };
  const ROLE_NAME = { employee: "Employee", "self-employed": "Self-employed", "business-owner": "Business owner", student: "Student", other: "Other", "not given": "Not given" };
  const HEARD_NAME = {
    friend: "Friend or family", whatsapp: "WhatsApp", instagram: "Instagram", x: "X (Twitter)", tiktok: "TikTok", facebook: "Facebook",
    linkedin: "LinkedIn", google: "Google search", "xolve-site": "Xolve website", other: "Somewhere else", "not given": "Not given",
  };
  const WHERE_NAME = {
    "forecast-danger": "Forecast: cash runs short", "insights-business": "Insights: loan or investor", "pots-loan": "Pots: loan for a big buy",
    "plan-milestone": "Plan: 3 months tracked", "settings-model": "Settings: Financial Model", band: "Financial Model section", other: "Other",
  };
  let regionName = (c) => c;
  try { const dn = new Intl.DisplayNames(["en"], { type: "region" }); regionName = (c) => (/^[A-Z]{2}$/.test(c) ? dn.of(c) : c === "not given" ? "Not given" : c); } catch (e) { /* older browser */ }
  const PLAN_NAME = { free: "Free", "personal-plus": "Personal Plus", "business-plus": "Business Plus", "business-pro": "Business Pro Starter", "business-pro-growth": "Business Pro Growth", "business-pro-premier": "Business Pro Premier", "invoice-plus": "Invoice Plus (add-on, on top of any plan)" };
  async function planner() {
    const intro = `<div class="head"><div><h1>Budget Planner sign-ups</h1><p>Everyone creates a free Xolve account before using the planner. Their budget figures stay on their device and are never sent to us.</p></div></div>`;
    shell("planner", `${intro}<section class="card"><p class="muted">Loading…</p></section>`);
    let r;
    try { r = await api("GET", "budget"); } catch (e) { if (e.message !== "Signed out") toast(e.message, true); return; }
    const A = r.accounts;
    const pct = (a, b) => (b ? Math.round((a / b) * 100) + "%" : "–");
    const maxDay = Math.max(1, ...r.daily.map((d) => Math.max(d.signUps, d.newUsers)));
    const bars = (rows, names, label) => {
      if (!rows.length) return `<p class="muted">${label}</p>`;
      const top = Math.max(1, ...rows.map((x) => x.people));
      return `<table class="bars"><tbody>${rows.map((x) => `<tr><td>${esc(names ? names[x.key] || x.key : x.key)}</td>
        <td class="bars__bar"><i style="width:${Math.max(3, (x.people / top) * 100)}%"></i></td><td class="num">${x.people}</td></tr>`).join("")}</tbody></table>`;
    };
    const list = (rows, label) => rows.length ? `<table><tbody>${rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${v}</td></tr>`).join("")}</tbody></table>` : `<p class="muted">${label}</p>`;
    let only = "all", q = "";
    const main = document.getElementById("main");
    main.innerHTML = `${intro}
      <div class="kpis">
        <div class="kpi"><span>Sign-ups</span><strong>${A.total}</strong><small>${A.new7} this week · ${A.new30} in 30 days</small></div>
        <div class="kpi"><span>Active this week</span><strong>${A.active7}</strong><small>${pct(A.active7, A.total)} of sign-ups</small></div>
        <div class="kpi"><span>Opened the planner</span><strong>${r.total}</strong><small>devices · ${pct(A.total, r.total)} went on to sign up</small></div>
        <div class="kpi"><span>Came back</span><strong>${r.returning}</strong><small>devices used on 2+ days · ${r.active30} active in 30 days</small></div>
        <div class="kpi"><span>Want tips and offers</span><strong>${A.tips}</strong><small>${pct(A.tips, A.total)} · ${A.verified} confirmed emails</small></div>
        <div class="kpi"><span>Tapped a model offer</span><strong>${r.upsellClickers}</strong><small>${r.figuresSent} sent figures (see Leads)</small></div>
        <div class="kpi"><span>Paying for Budget Plus</span><strong>${A.paid || 0}</strong><small>${(A.byPlan || []).filter((x) => x.key !== "free").map((x) => `${x.people} ${PLAN_NAME[x.key] || x.key}`).join(" · ") || "Nobody yet"}</small></div>
      </div>
      ${can("money.edit") ? `<section class="card" style="margin-bottom:18px"><h2>Set someone's Budget Plus plan</h2>
        <p class="small muted">After they pay (see Leads for Budget Plus orders), choose the person, their plan and the date they've paid up to. Their planner unlocks the next time it opens. When the date passes it goes back to Free by itself.</p>
        <form class="form" id="planForm"><div class="f2">
          <label class="fld">Person <input name="who" list="planPeople" placeholder="@username" autocomplete="off" required><datalist id="planPeople">${r.people.map((p) => `<option value="@${esc(p.username)}">${esc(p.name)}</option>`).join("")}</datalist></label>
          <label class="fld">Plan <select name="plan">${Object.entries(PLAN_NAME).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("")}</select></label>
          <label class="fld">Paid up to <input name="until" type="date"></label></div>
          <label class="fld">Note <span class="hint">e.g. Paid ₦10,000 by transfer for a year</span><input name="note" maxlength="200"></label>
          <p class="err" id="planErr" hidden></p>
          <div><button class="btn btn--ink" type="submit">Save plan</button></div>
        </form></section>` : ""}
      <section class="card" style="margin-bottom:18px"><h2>Last 30 days</h2>
        <div class="spark spark--two">${r.daily.map((d) => `<span title="${fmtDay(d.day)}: ${d.signUps} sign-ups, ${d.newUsers} new devices"><i class="is-new" style="height:${Math.max(2, (d.newUsers / maxDay) * 100)}%"></i><i style="height:${Math.max(d.signUps ? 4 : 0, (d.signUps / maxDay) * 100)}%"></i></span>`).join("")}</div>
        <p class="small muted"><span class="key key--sign"></span> Sign-ups <span class="key"></span> New devices that opened the planner · ${fmtDay(r.daily[0].day)} to ${fmtDay(r.daily[r.daily.length - 1].day)}</p></section>
      <div class="cols2">
        <section class="card"><h2>How they heard about Xolve</h2>${bars(A.byHeard, HEARD_NAME, "No sign-ups yet.")}</section>
        <section class="card"><h2>What they do</h2>${bars(A.byRole, ROLE_NAME, "No sign-ups yet.")}</section>
        <section class="card"><h2>Signed up with</h2>${bars(A.byProvider, VIA_NAME, "No sign-ups yet.")}</section>
        <section class="card"><h2>Country</h2>${bars(A.byCountry.map((c) => ({ key: regionName(c.key), people: c.people })), null, "No sign-ups yet.")}</section>
        <section class="card"><h2>Offers tapped (to the Financial Model)</h2>
          ${list(r.upsells.map((u) => [WHERE_NAME[u.where] || u.where, `${u.clicks} taps · ${u.people} ${u.people === 1 ? "device" : "devices"}`]), "No offers tapped yet.")}</section>
        <section class="card"><h2>Where they use it</h2>${list(r.byApp.map((a) => [APP_NAME[a.app] || a.app, a.users]), "")}
          ${list(r.byKind.map((k) => [k.kind === "both" ? "Personal and business budget" : k.kind === "not set" ? "No budget set up yet" : k.kind.charAt(0).toUpperCase() + k.kind.slice(1) + " budget", k.users]), "")}</section>
      </div>
      <section class="card" style="margin-top:18px">
        <div class="filters"><h2 style="margin:0 auto 0 0">Everyone who signed up</h2>
          <input type="search" id="pplSearch" placeholder="Search name, @username, email, phone" aria-label="Search sign-ups">
          <button class="chip is-on" data-only="all">Everyone</button><button class="chip" data-only="tips">Want tips</button><button class="chip" data-only="week">This week</button>
          <button class="btn btn--line btn--small" id="peopleCsv">Download (CSV)</button></div>
        <div id="people"></div>
      </section>`;
    const weekAgo = Date.now() - 7 * 864e5;
    const shown = () => r.people.filter((p) => (only === "all" || (only === "tips" ? p.tips : new Date(p.createdAt).getTime() >= weekAgo))
      && (!q || [p.name, "@" + p.username, p.email, p.phone].join(" ").toLowerCase().includes(q)));
    const paint = () => {
      const ppl = shown();
      document.getElementById("people").innerHTML = `<p class="small muted">${ppl.length} of ${r.people.length}</p><div class="table-wrap"><table><thead><tr><th>Person</th><th>Contact</th><th>Signed up with</th><th>What they do</th><th>Heard from</th><th>Country</th><th>Uses</th><th>Plan</th><th>Signed up</th><th>Last used</th><th class="num">Days used</th><th class="num">Offers</th></tr></thead><tbody>
        ${ppl.map((p) => {
          const phone = digits(p.phone);
          const wa = phone ? `https://wa.me/${phone.startsWith("0") ? "234" + phone.slice(1) : phone}` : "";
          return `<tr><td><b>${esc(p.name)}</b><br><span class="small muted">@${esc(p.username)}</span>${p.tips ? ` <span class="pill pill--won">tips</span>` : ""}</td>
            <td>${p.email ? `<a href="mailto:${esc(p.email)}">${esc(p.email)}</a>${p.emailVerified ? ' <span class="small" title="Confirmed">✓</span>' : ""}<br>` : ""}${phone ? `<a href="${wa}" target="_blank" rel="noopener">${esc(p.phone)}</a>` : ""}</td>
            <td>${esc(VIA_NAME[p.provider] || p.provider || "")}</td><td>${esc(ROLE_NAME[p.role] || p.role || "")}</td><td>${esc(HEARD_NAME[p.heard] || p.heard || "")}</td>
            <td>${esc(p.country ? regionName(p.country) : "")}</td>
            <td>${esc((p.apps || []).map((a) => APP_NAME[a] || a).join(", "))}${p.kind ? `<br><span class="small muted">${esc(p.kind)} budget</span>` : ""}</td>
            <td>${p.plan && p.plan !== "free" ? `<span class="pill pill--won">${esc(PLAN_NAME[p.plan] || p.plan)}</span><br><span class="small muted">to ${esc(p.planUntil || "")}</span>` : p.planSaved && p.planSaved !== "free" ? `<span class="small muted">Lapsed ${esc(p.planUntil || "")}</span>` : '<span class="small muted">Free</span>'}${p.invoicesUntil ? `<br><span class="small muted">Invoice Plus to ${esc(p.invoicesUntil)}</span>` : ""}</td>
            <td class="small">${fmtWhen(p.createdAt)}</td><td class="small">${ago(p.lastSeen)}</td><td class="num">${p.daysActive}</td>
            <td class="num">${p.upsellClicks}${p.figuresSent ? " · sent figures" : ""}</td></tr>`;
        }).join("") || `<tr><td colspan="12" class="empty">${r.people.length ? "Nobody matches." : "Nobody has signed up yet."}</td></tr>`}</tbody></table></div>`;
    };
    paint();
    main.querySelectorAll("[data-only]").forEach((b) => b.addEventListener("click", () => {
      only = b.dataset.only; main.querySelectorAll("[data-only]").forEach((x) => x.classList.toggle("is-on", x === b)); paint();
    }));
    document.getElementById("pplSearch").addEventListener("input", (e) => { q = e.target.value.trim().toLowerCase(); paint(); });
    const pf = document.getElementById("planForm");
    if (pf) {
      const until = pf.elements.until;
      const bump = () => { if (pf.plan.value !== "free" && !until.value) { const d = new Date(); d.setMonth(d.getMonth() + 1); until.value = d.toISOString().slice(0, 10); } };
      pf.plan.addEventListener("change", bump);
      pf.addEventListener("submit", async (e) => {
        e.preventDefault();
        const err = document.getElementById("planErr");
        const name = pf.who.value.trim().replace(/^@/, "").toLowerCase();
        const person = r.people.find((p) => p.username.toLowerCase() === name);
        if (!person) { err.textContent = "Choose someone from the list (type their @username)."; err.hidden = false; return; }
        const btn = pf.querySelector("button");
        btn.disabled = true; err.hidden = true;
        try {
          await api("POST", "budget/plan", { id: person.id, plan: pf.plan.value, until: pf.plan.value === "free" ? "" : until.value, note: pf.note.value });
          toast(`@${person.username} is now on ${PLAN_NAME[pf.plan.value]}.`);
          planner();
        } catch (x) { err.textContent = x.message; err.hidden = false; btn.disabled = false; }
      });
    }
    document.getElementById("peopleCsv").addEventListener("click", () => {
      const rows = [["Username", "Name", "Email", "Email confirmed", "Phone", "Signed up with", "What they do", "Heard from", "Country", "Wants tips", "Apps", "Budget", "Plan", "Paid up to", "Signed up", "Last used", "Devices", "Days used", "Months tracked", "Offer taps", "Sent figures"]];
      shown().forEach((p) => rows.push([p.username, p.name, p.email, p.emailVerified ? "Yes" : "No", p.phone, VIA_NAME[p.provider] || p.provider, ROLE_NAME[p.role] || p.role, HEARD_NAME[p.heard] || p.heard,
        p.country, p.tips ? "Yes" : "No", (p.apps || []).map((a) => APP_NAME[a] || a).join(" + "), p.kind, PLAN_NAME[p.plan] || p.plan || "Free", p.plan && p.plan !== "free" ? p.planUntil : "", (p.createdAt || "").slice(0, 10), (p.lastSeen || "").slice(0, 10),
        p.devices, p.daysActive, p.monthsTracked, p.upsellClicks, p.figuresSent]));
      const csv = "﻿" + rows.map((row) => row.map((v) => { const t = String(v ?? ""); return /[",\n]/.test(t) || /^[=+\-@]/.test(t) ? `"${t.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"` : t; }).join(",")).join("\r\n");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
      a.download = `xolve-budget-signups-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    });
  }

  // ---------------------------------------------------------------- my account
  function account() {
    shell("account", `<div class="head"><div><h1>My account</h1><p>${esc(S.me.displayName)} · ${esc(S.me.levelName)} · @${esc(S.me.username)}</p></div></div>
      <div class="cols2"><section class="card"><h2>Change my password</h2>${passwordForm()}</section>
      <section class="card"><h2>Email for password resets</h2>
        <p class="small muted">${S.me.email ? `Saved: <b>${esc(S.me.email)}</b>. If you forget your password, we'll send a code here.` : "None saved yet. Add one so you can reset a forgotten password yourself."}</p>
        <form class="form" id="emailForm">
          <label class="fld">Email <input name="email" type="email" autocomplete="email" value="${esc(S.me.email || "")}"></label>
          <label class="fld">Your password <span class="hint">To confirm it's you</span><input name="password" type="password" autocomplete="current-password" required></label>
          <p class="err" id="emailErr" hidden></p>
          <button class="btn btn--neon" type="submit">Save email</button>
        </form></section>
      <section class="card"><h2>What I can do</h2><ul>${S.d.actions.filter((a) => can(a.id)).map((a) => `<li>${esc(a.label)}</li>`).join("")}</ul></section></div>`);
    bindPasswordForm(async () => { await load(); route(); });
    const ef = document.getElementById("emailForm");
    ef.addEventListener("submit", async (e) => {
      e.preventDefault();
      const err = document.getElementById("emailErr");
      const btn = ef.querySelector("button");
      btn.disabled = true; err.hidden = true;
      try { const r = await api("POST", "me/email", formData(ef)); S.me = r.me; toast(r.me.email ? "Reset email saved." : "Reset email removed."); route(); }
      catch (x) { err.textContent = x.message; err.hidden = false; btn.disabled = false; }
    });
  }

  // ---------------------------------------------------------------- boot
  async function boot() {
    try {
      if (S.token) {
        try { await load(); return start(); } catch (e) { if (e.message === "Signed out" || S.me && S.me.mustChangePassword) return; }
      }
      const st = await api("GET", "status");
      if (st.setupNeeded) renderSetup(); else renderLogin();
    } catch (e) {
      app.innerHTML = `<div class="gate"><div class="gate__card"><h1>Can't reach Xolve Ops</h1><p class="err">${esc(e.message)}</p><button class="btn btn--neon" id="retry">Try again</button></div></div>`;
      document.getElementById("retry").addEventListener("click", () => location.reload());
    }
  }

  boot();
})();
