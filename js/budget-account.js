/* Xolve account page for the Budget Planner (/budget/signin/).
   Opened by the planner (same tab on the website, the person's browser from the Windows / Mac app) with
   ?id=<install id>&app=web|pwa|windows|mac&mode=signup|signin[&back=desktop].
   1. Choose: Google, Microsoft, email (6-digit code) or phone.
   2. New people fill in their profile (username, name, contact, country, what they do, how they heard of Xolve).
   3. The result goes back to the planner: browser storage on the website, or the API (/me) for the desktop apps. */
(function () {
  "use strict";
  // Public client ids (not secrets). Keep SSO_ON in js/budget.js in step.
  const CLIENTS = {
    google: { name: "Google", id: "870647332127-bhjpcu3tt9i92334ooti658vbcoc67k8.apps.googleusercontent.com", url: "https://accounts.google.com/o/oauth2/v2/auth" },
    microsoft: { name: "Microsoft", id: "cf0d7040-8dd8-46ae-ab85-c89098a60889", url: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize" },
  };
  const API = "https://jpcontact-api-1621e5.azurewebsites.net/api/budget/";
  const RESULT_KEY = "xolve-budget-signin";
  const FLOW_KEY = "xolve-acct-flow";
  const ICONS = {
    google: '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>',
    microsoft: '<svg viewBox="0 0 23 23" aria-hidden="true"><path fill="#F25022" d="M1 1h10v10H1z"/><path fill="#7FBA00" d="M12 1h10v10H12z"/><path fill="#00A4EF" d="M1 12h10v10H1z"/><path fill="#FFB900" d="M12 12h10v10H12z"/></svg>',
    email: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="#0A0A0A" stroke-width="2" d="M3 6h18v12H3z"/><path fill="none" stroke="#0A0A0A" stroke-width="2" d="m3 7 9 7 9-7"/></svg>',
    phone: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="2" width="12" height="20" rx="2.5" fill="none" stroke="#0A0A0A" stroke-width="2"/><circle cx="12" cy="18" r="1.3" fill="#0A0A0A"/></svg>',
  };
  const ROLES = [["employee", "Employee / salary earner"], ["self-employed", "Self-employed / freelancer"], ["business-owner", "Business owner"], ["student", "Student"], ["other", "Other"]];
  const HEARD = [["friend", "Friend or family"], ["whatsapp", "WhatsApp"], ["instagram", "Instagram"], ["x", "X (Twitter)"], ["tiktok", "TikTok"], ["facebook", "Facebook"], ["linkedin", "LinkedIn"], ["google", "Google search"], ["xolve-site", "Xolve website"], ["other", "Somewhere else"]];
  const COUNTRIES = "NG GH KE ZA EG RW UG TZ CM CI SN ET ZM ZW BJ TG GB IE US CA DE FR NL IT ES PT BE SE NO DK CH AE SA QA IN PK CN JP SG MY AU NZ BR MX".split(" ");

  const el = document.getElementById("acct");
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const rand = (n) => { const a = new Uint8Array(n); crypto.getRandomValues(a); return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join(""); };
  const redirectUri = location.origin + "/budget/signin/";
  const ssGet = (k) => { try { return JSON.parse(sessionStorage.getItem(k) || "null"); } catch (e) { return null; } };
  const ssSet = (k, v) => { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage blocked */ } };
  let countryNames = null;
  try { countryNames = new Intl.DisplayNames(["en"], { type: "region" }); } catch (e) { /* older browser */ }

  // ---------- where we are in the flow (kept for this tab only) ----------
  const q = new URLSearchParams(location.search);
  let flow = ssGet(FLOW_KEY) || {};
  if (q.get("id")) {
    flow = {
      id: q.get("id"), app: /^(web|pwa|windows|mac)$/.test(q.get("app") || "") ? q.get("app") : "web",
      back: q.get("back") === "desktop" ? "desktop" : "web", mode: q.get("mode") === "signin" ? "signin" : "signup",
      then: q.get("then") === "invoices" ? "invoices" : "budget",
    };
    ssSet(FLOW_KEY, flow);
  }
  const desktop = flow.back === "desktop";
  const HOME = flow.then === "invoices" ? "/invoices/" : "/budget/", PLACE = flow.then === "invoices" ? "your invoices" : "your budget";
  if (desktop) document.getElementById("logoLink").removeAttribute("href");

  async function post(path, body) {
    let r;
    try { r = await fetch(API + path, { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify(body) }); }
    catch (e) { throw new Error("We couldn't reach Xolve. Check your internet connection and try again."); }
    let d = {};
    try { d = await r.json(); } catch (e) { /* not JSON */ }
    if (!r.ok || !d.ok) throw new Error(d.error || "Something went wrong. Please try again.");
    return d;
  }

  function card(html) { el.innerHTML = `<div class="acct__card">${html}</div>`; const f = el.querySelector("input:not([type=hidden]):not([readonly])"); if (f && !matchMedia("(pointer: coarse)").matches) f.focus(); }
  function fail(text) {
    card(`<div class="acct__icon acct__icon--bad">!</div><h1>That didn't work</h1><p class="bmuted">${esc(text)}</p>
      <div class="bbtns"><button class="bbtn bbtn--ink" type="button" id="again">Try again</button>${desktop ? "" : `<a class="bbtn" href="${HOME}">Go back</a>`}</div>`);
    document.getElementById("again").addEventListener("click", choose);
  }
  const errBox = () => `<p class="oerr" role="alert" hidden></p>`;
  function showErr(form, text) { const e = form.querySelector(".oerr"); e.textContent = text; e.hidden = false; }
  function busy(btn, on, label) { btn.disabled = on; if (label) btn.textContent = on ? "Please wait…" : label; }

  // ---------- 1. choose how ----------
  function choose() {
    const signup = flow.mode !== "signin";
    const btn = (k, label) => `<button class="bsso__btn" type="button" data-how="${k}">${ICONS[k]}<span>${label}</span></button>`;
    card(`
      <h1>${signup ? "Create your free Xolve account" : "Sign in to Xolve"}</h1>
      <p class="bmuted">${signup ? "One account for the Budget Planner and everything else from Xolve. Your budget figures stay on your device." : "Use the same way you signed up."}</p>
      <div class="bsso bsso--stack">
        ${btn("google", "Continue with Google")}
        ${btn("microsoft", "Continue with Microsoft")}
        ${btn("email", "Continue with email")}
        ${signup ? btn("phone", "Sign up with phone number") : ""}
      </div>
      <p class="acct__switch">${signup ? `Already have an account? <button type="button" class="acct__link" id="toggle">Sign in</button>` : `New to Xolve? <button type="button" class="acct__link" id="toggle">Create an account</button>`}</p>
      <p class="bmuted bsmall">By continuing you agree to our <a href="/budget/privacy/" target="_blank" rel="noopener">privacy notice</a>.</p>`);
    el.querySelectorAll("[data-how]").forEach((b) => b.addEventListener("click", () => {
      const how = b.dataset.how;
      if (how === "email") return emailStep();
      if (how === "phone") return profile({ provider: "phone" });
      goProvider(how);
    }));
    document.getElementById("toggle").addEventListener("click", () => { flow.mode = signup ? "signin" : "signup"; ssSet(FLOW_KEY, flow); choose(); });
  }

  // ---------- Google / Microsoft ----------
  function goProvider(p) {
    const c = CLIENTS[p];
    const state = rand(16), nonce = flow.id + "." + rand(16);
    ssSet("xolve-sso-" + state, { p, nonce });
    card(`<div class="si__spin"></div><h1>Opening ${c.name}…</h1>`);
    const params = { client_id: c.id, redirect_uri: redirectUri, response_type: "id_token", scope: "openid email profile", nonce, state, prompt: "select_account" };
    if (p === "microsoft") params.response_mode = "fragment";
    location.assign(c.url + "?" + new URLSearchParams(params));
  }
  async function providerReturned(reply) {
    const saved = ssGet("xolve-sso-" + reply.get("state"));
    try { sessionStorage.removeItem("xolve-sso-" + reply.get("state")); } catch (e) { /* ignore */ }
    if (!saved || !flow.id) return fail("This sign-in has expired. Please start again from the planner.");
    if (reply.get("error")) return reply.get("error") === "access_denied" ? choose() : fail("The sign-in page said: " + (reply.get("error_description") || reply.get("error")));
    card(`<div class="si__spin"></div><h1>Signing you in…</h1>`);
    try {
      const d = await post("signin", { id: flow.id, provider: saved.p, idToken: reply.get("id_token"), nonce: saved.nonce, app: flow.app });
      proven(d);
    } catch (e) { fail(e.message); }
  }

  // ---------- email code ----------
  function emailStep(prefill) {
    card(`
      <button type="button" class="acct__back" id="back">← Other ways</button>
      <h1>Continue with email</h1>
      <p class="bmuted">We'll email you a 6-digit code. No password needed.</p>
      <form class="bform" id="emailForm" novalidate>
        <label class="bf">Email address<input name="email" type="email" autocomplete="email" inputmode="email" maxlength="254" value="${esc(prefill || "")}" required></label>
        ${errBox()}
        <button class="bbtn bbtn--ink acct__wide" type="submit">Send my code</button>
      </form>`);
    document.getElementById("back").addEventListener("click", choose);
    const f = document.getElementById("emailForm");
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = f.email.value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return showErr(f, "Please check your email address.");
      const b = f.querySelector("button[type=submit]"); busy(b, true, "Send my code");
      try { await post("email/start", { id: flow.id, email }); codeStep(email); }
      catch (err) { busy(b, false, "Send my code"); showErr(f, err.message); }
    });
  }
  function codeStep(email) {
    card(`
      <button type="button" class="acct__back" id="back">← Use a different email</button>
      <h1>Check your email</h1>
      <p class="bmuted">We sent a 6-digit code to <b>${esc(email)}</b>. It works for 15 minutes. Can't see it? Check your spam or promotions folder.</p>
      <form class="bform" id="codeForm" novalidate>
        <label class="bf">6-digit code<input name="code" class="acct__code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" pattern="[0-9 ]*" required></label>
        ${errBox()}
        <button class="bbtn bbtn--ink acct__wide" type="submit">Continue</button>
        <button class="bbtn bbtn--sm" type="button" id="resend">Send a new code</button>
      </form>`);
    document.getElementById("back").addEventListener("click", () => emailStep(email));
    const f = document.getElementById("codeForm");
    f.code.addEventListener("input", () => { if (f.code.value.replace(/\D/g, "").length === 6) f.requestSubmit(); });
    document.getElementById("resend").addEventListener("click", async (e) => {
      const b = e.currentTarget; busy(b, true, "Send a new code");
      try { await post("email/start", { id: flow.id, email }); showErr(f, "New code sent."); } catch (err) { showErr(f, err.message); }
      busy(b, false, "Send a new code");
    });
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const code = f.code.value.replace(/\D/g, "");
      if (code.length !== 6) return showErr(f, "Enter the 6 digits from the email.");
      const b = f.querySelector("button[type=submit]"); busy(b, true, "Continue");
      try { proven(await post("email/verify", { id: flow.id, email, code, app: flow.app })); }
      catch (err) { busy(b, false, "Continue"); showErr(f, err.message); }
    });
  }

  // ---------- after Google / Microsoft / email: signed in, or fill in the profile ----------
  function proven(d) {
    if (d.status === "signedin") return done(d.account, false);
    profile({ provider: d.provider, ticket: d.ticket, name: d.name, email: d.email });
  }

  // ---------- 2. profile ----------
  function guessCountry() {
    const P = window.XolvePricing;
    const lang = (navigator.language || "").split("-")[1];
    return (P && /^[A-Z]{2}$/.test(P.country || "") && P.country) || (lang && /^[A-Z]{2}$/.test(lang) ? lang : "NG");
  }
  function suggestUsername(name, email) {
    const base = (String(name || "").trim().split(/\s+/)[0] || String(email || "").split("@")[0] || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");
    return base.length >= 3 ? base.slice(0, 16) : "";
  }
  function profile(p) {
    ssSet("xolve-acct-profile", p);
    const phoneMode = p.provider === "phone";
    const how = { google: "Google", microsoft: "Microsoft", email: "your email" }[p.provider];
    const cc = guessCountry();
    const countries = COUNTRIES.includes(cc) ? COUNTRIES : [cc, ...COUNTRIES];
    const cname = (c) => (countryNames && countryNames.of(c)) || c;
    card(`
      ${phoneMode ? `<button type="button" class="acct__back" id="back">← Other ways</button>` : ""}
      <h1>${phoneMode ? "Sign up with your phone number" : "Finish your Xolve account"}</h1>
      <p class="bmuted">${how ? `Signed in with ${esc(how)}${p.email ? ` as <b>${esc(p.email)}</b>` : ""}. ` : ""}A few details and you're in.</p>
      <form class="bform" id="profileForm" novalidate>
        <label class="bf">Username
          <span class="acct__user"><span>@</span><input name="username" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="20" value="${esc(suggestUsername(p.name, p.email))}" required></span>
          <small id="userHint">3 to 20 letters, numbers, dots or underscores.</small>
        </label>
        <label class="bf">Full name<input name="name" autocomplete="name" maxlength="100" value="${esc(p.name || "")}" required></label>
        ${phoneMode
          ? `<label class="bf">Phone (WhatsApp) number<input name="phone" type="tel" autocomplete="tel" inputmode="tel" maxlength="40" placeholder="0803 123 4567" required></label>
             <label class="bf">Email address (optional)<input name="email" type="email" autocomplete="email" maxlength="254"><small>For backups and receipts.</small></label>`
          : `<label class="bf">Phone (WhatsApp) number (optional)<input name="phone" type="tel" autocomplete="tel" inputmode="tel" maxlength="40" placeholder="0803 123 4567"></label>`}
        <div class="bform bform--2">
          <label class="bf">Country<select name="country">${countries.map((c) => `<option value="${c}" ${c === cc ? "selected" : ""}>${esc(cname(c))}</option>`).join("")}<option value="">Other</option></select></label>
          <label class="bf">I am a<select name="role"><option value="">Choose…</option>${ROLES.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select></label>
        </div>
        <label class="bf">How did you hear about Xolve?<select name="heard"><option value="">Choose…</option>${HEARD.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select></label>
        <label class="bcheck"><input type="checkbox" name="tips"> Send me a monthly money tip and Xolve offers. I can stop any time.</label>
        <label class="bcheck"><input type="checkbox" name="agree" required> I agree to the <a href="/budget/privacy/" target="_blank" rel="noopener">privacy notice</a>.</label>
        ${errBox()}
        <button class="bbtn bbtn--neon acct__wide" type="submit" disabled>Create my account →</button>
        <p class="acct__agree-hint" id="agreeHint">Tick “I agree to the privacy notice” to create your account.</p>
      </form>`);
    if (phoneMode) document.getElementById("back").addEventListener("click", choose);
    const f = document.getElementById("profileForm");
    const hint = document.getElementById("userHint");
    const createBtn = f.querySelector("button[type=submit]");
    const agreeHint = document.getElementById("agreeHint");
    const syncAgree = () => { createBtn.disabled = !f.agree.checked; agreeHint.hidden = f.agree.checked; };
    f.agree.addEventListener("change", syncAgree);
    syncAgree();
    // The country from the connection arrives a moment later: use it unless the person already picked one.
    let countryTouched = false;
    f.country.addEventListener("change", () => { countryTouched = true; });
    const P = window.XolvePricing;
    if (P && P.ready) P.ready.then(() => {
      const c = /^[A-Z]{2}$/.test(P.country || "") ? P.country : "";
      if (!c || countryTouched || !document.body.contains(f)) return;
      if (![...f.country.options].some((o) => o.value === c)) f.country.add(new Option(cname(c), c), 0);
      f.country.value = c;
    }).catch(() => { /* keep the guess */ });
    let timer = 0, lastChecked = "", available = null;
    const check = () => {
      const u = f.username.value.trim().toLowerCase();
      if (u === lastChecked) return;
      lastChecked = u; available = null;
      if (u.length < 3) { hint.textContent = "3 to 20 letters, numbers, dots or underscores."; hint.className = ""; return; }
      fetch(API + "username?u=" + encodeURIComponent(u)).then((r) => r.json()).then((d) => {
        if (f.username.value.trim().toLowerCase() !== u) return;
        available = !!d.available;
        hint.textContent = d.available ? `@${u} is available.` : d.problem || "That username isn't available.";
        hint.className = d.available ? "acct__ok" : "acct__bad";
      }).catch(() => { /* checked again on submit */ });
    };
    f.username.addEventListener("input", () => { f.username.value = f.username.value.toLowerCase().replace(/\s/g, ""); clearTimeout(timer); timer = setTimeout(check, 350); });
    check();
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const v = (n) => (f.elements[n] ? f.elements[n].value.trim() : "");
      if (v("username").length < 3) return showErr(f, "Choose a username of at least 3 characters.");
      if (available === false) return showErr(f, hint.textContent);
      if (v("name").length < 2) return showErr(f, "Please give your full name.");
      if (phoneMode && (v("phone").match(/\d/g) || []).length < 7) return showErr(f, "Please give your phone number.");
      if (v("email") && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v("email"))) return showErr(f, "Please check your email address.");
      if (!f.agree.checked) return showErr(f, "Please agree to the privacy notice to create your account.");
      const b = f.querySelector("button[type=submit]"); busy(b, true, "Create my account →");
      try {
        const d = await post("account", {
          id: flow.id, ticket: p.ticket || "", username: v("username"), name: v("name"), phone: v("phone"), email: phoneMode ? v("email") : "",
          country: v("country"), role: v("role"), heard: v("heard"), tips: f.tips.checked, agree: true, app: flow.app,
        });
        try { sessionStorage.removeItem("xolve-acct-profile"); } catch (e2) { /* ignore */ }
        done(d.account, true);
      } catch (err) { busy(b, false, "Create my account →"); b.disabled = !f.agree.checked; showErr(f, err.message); if (/expired/i.test(err.message)) setTimeout(choose, 1800); }
    });
  }

  // ---------- 3. back to the planner ----------
  function done(account, isNew) {
    try { sessionStorage.removeItem(FLOW_KEY); } catch (e) { /* ignore */ }
    const first = esc(String(account.name || account.username).split(" ")[0]);
    if (desktop) {
      return card(`<div class="acct__icon">✓</div><h1>${isNew ? "Welcome to Xolve" : "Welcome back"}, ${first}</h1>
        <p class="bmuted">You're signed in as <b>@${esc(account.username)}</b>. Go back to the Xolve Budget app: it carries on by itself in a few seconds. You can close this tab.</p>`);
    }
    try { localStorage.setItem(RESULT_KEY, JSON.stringify({ id: flow.id, account, isNew, at: Date.now() })); } catch (e) { /* storage blocked */ }
    card(`<div class="acct__icon">✓</div><h1>${isNew ? "Welcome to Xolve" : "Welcome back"}, ${first}</h1><p class="bmuted">Taking you to ${PLACE}…</p>`);
    setTimeout(() => location.replace(HOME), 700);
  }

  // ---------- start ----------
  const reply = new URLSearchParams(window.__ssoReply || "");
  if (reply.has("state")) providerReturned(reply);
  else if (!flow.id || !/^[a-z0-9]{16,40}$/.test(flow.id)) fail("Please open this page from the Budget Planner.");
  else if (ssGet("xolve-acct-profile") && !q.get("id")) profile(ssGet("xolve-acct-profile"));
  else if (CLIENTS[q.get("p")]) goProvider(q.get("p"));       // the planner's "Continue with Google / Microsoft"
  else if (q.get("p") === "email") emailStep();
  else if (q.get("p") === "phone" && flow.mode !== "signin") profile({ provider: "phone" });
  else choose();
})();
