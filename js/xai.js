/* =====================================================================
   XOLVE AI HELP  (shared by every page)

   One small helper for every AI feature. It asks the Xolve API whether AI
   help is switched on; until it says yes, nothing with AI in it is shown.

     XolveAI.when((st) => …)          runs once if AI help is on. st = { signedIn, left, by, shared }
     XolveAI.ask(task, { text, … })   -> the answer, or an Error (e.signIn / e.limit say why)
     XolveAI.box(element, { … })      a ready-made "type it, press, get an answer" box
     XolveAI.wordHelp(el, textarea, facts)   a "Help me word this" button for a text box

   Only what the person typed (and what the box says it adds) is sent, and only
   when they press the button. Nothing is done with an answer until they accept it.

   st.shared = the AI is a free one that may read and learn from what it is sent (Gemini's free use).
   Then private records must not be sent: no names, no bank statement lines, shares instead of amounts.
   It also isn't offered in the EEA, the UK or Switzerland. The API enforces what it can of this too.
   ===================================================================== */
(() => {
  const API = "https://jpcontact-api-1621e5.azurewebsites.net/api/budget/ai";
  const UID = "xolve-budget-uid", ACCOUNT = "xolve-budget-account", SEEN = "xolve-ai-status-2";
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const get = (store, k) => { try { return JSON.parse(store.getItem(k) || "null"); } catch (e) { return null; } };
  const signedIn = () => { const a = get(localStorage, ACCOUNT); return !!(a && a.username); };
  const id = () => { let v = ""; try { v = localStorage.getItem(UID) || ""; } catch (e) { /* storage blocked */ } return /^[a-z0-9]{16,40}$/.test(v) && signedIn() ? v : ""; };
  const today = () => { const d = new Date(), p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };

  // Two letters for the country, "EU" for a European clock, "" when we can't tell.
  let place = null;
  const where = () => place || (place = (async () => {
    let zone = ""; try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) { /* very old browser */ }
    if (/^(Europe|Arctic)\/|^Atlantic\/(Reykjavik|Canary|Madeira|Azores|Faroe)|^Africa\/Ceuta|^Asia\/(Nicosia|Famagusta)/.test(zone)) return "EU";
    try { const r = await fetch("/cdn-cgi/trace", { cache: "no-store" }); const m = r.ok && /^loc=([A-Z]{2})$/m.exec(await r.text()); if (m) return m[1]; } catch (e) { /* the apps, or a local preview */ }
    return "";
  })());

  let state = null, asking = null;
  const listeners = [];
  function keep(st) {
    state = st;
    try { sessionStorage.setItem(SEEN, JSON.stringify({ ...st, id: id(), at: Date.now() })); } catch (e) { /* storage blocked */ }
    listeners.forEach((fn) => fn(st));
  }
  function status() {
    const who = id();
    if (state && state.who === who) return Promise.resolve(state);
    let s = null; try { s = get(sessionStorage, SEEN); } catch (e) { /* storage blocked */ }
    if (s && s.id === who && Date.now() - s.at < 10 * 60000) { state = { on: s.on, by: s.by, shared: s.shared, signedIn: s.signedIn, left: s.left, who }; return Promise.resolve(state); }
    if (!asking) {
      asking = where().then((cc) => fetch(`${API}?v=2&cc=${cc}${who ? "&id=" + who : ""}`, { cache: "no-store" })).then((r) => r.json())
        .then((d) => { keep({ on: !!(d && d.on), by: d && d.by, shared: !!(d && d.shared), signedIn: !!(d && d.signedIn), left: d ? d.left : null, who }); return state; })
        .catch(() => ({ on: false })).finally(() => { asking = null; });
    }
    return asking;
  }
  const when = (fn) => status().then((st) => { if (st.on) fn(st); return st.on; });

  /** Who reads it, in plain words. note(st) finishes a sentence that starts "Your words". */
  const who = (st) => (st && st.by === "gemini" ? "Gemini, an AI made by Google" : "Claude, an AI made by Anthropic");
  const care = (st) => (st && st.shared ? "Google may read it and use it to improve its products, so leave out names, phone numbers and private details. For people 18 and over." : "");

  async function ask(task, data) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 60000);
    let r, d = {};
    try {
      r = await fetch(API, { method: "POST", headers: { "Content-Type": "text/plain" }, signal: ctl.signal, body: JSON.stringify({ v: 2, cc: await where(), task, today: today(), id: id() || undefined, ...data }) });
      d = await r.json().catch(() => ({}));
    } catch (e) {
      throw new Error(e.name === "AbortError" ? "That took too long. Please try again." : "We couldn't reach Xolve. Check your internet and try again.");
    } finally { clearTimeout(timer); }
    if (d.ok && d.result) { if (state && typeof d.left === "number") keep({ ...state, left: d.left }); return d.result; }
    const err = new Error(d.error || "AI help didn't work this time. Please try again.");
    err.signIn = r.status === 401; err.limit = !!d.limit;
    throw err;
  }

  const leftText = (st) => st && typeof st.left === "number" ? `${st.left} AI ${st.left === 1 ? "help" : "helps"} left this month` : "";

  /**
   * o.title, o.hint, o.placeholder, o.button, o.rows, o.max, o.examples [text, …]
   * o.account  true = needs a (free) Xolve account; o.signIn() starts that
   * o.sends    plain words for anything sent besides what they type (or a function of st)
   * o.go(text, box) -> may return HTML to show underneath
   */
  function box(el, o) {
    if (!el) return Promise.resolve(false);
    return status().then((st) => {
      if (!st.on) return false;
      const locked = () => o.account && !signedIn();
      el.hidden = false;
      el.classList.add("xai");
      const sends = typeof o.sends === "function" ? o.sends(st) : o.sends;
      const uid = "xai" + Math.random().toString(36).slice(2, 8);
      el.innerHTML = `
        <p class="xai__t"><span aria-hidden="true">✨</span> <label for="${uid}">${esc(o.title)}</label></p>
        ${o.hint ? `<p class="xai__h">${esc(o.hint)}</p>` : ""}
        <div class="xai__row"><textarea id="${uid}" rows="${o.rows || 2}" maxlength="${o.max || 1500}" placeholder="${esc(o.placeholder || "")}"></textarea>
          <button type="button" class="xai__go">${esc(o.button || "Go")}</button></div>
        ${o.examples ? `<div class="xai__eg"><span>Try:</span>${o.examples.map((x) => `<button type="button" data-eg>${esc(x)}</button>`).join("")}</div>` : ""}
        <p class="xai__msg" role="status" hidden></p>
        <div class="xai__out" aria-live="polite" hidden></div>
        <p class="xai__n"><span class="xai__left"></span> Your words${sends ? ` and ${esc(sends)}` : ""} go to ${who(st)}, only when you press the button. ${care(st) ? `<b>${care(st)}</b> ` : ""}AI can make mistakes, so please check.</p>`;
      const ta = el.querySelector("textarea"), go = el.querySelector(".xai__go"), msg = el.querySelector(".xai__msg"), out = el.querySelector(".xai__out"), left = el.querySelector(".xai__left");
      const paint = (s) => { const t = o.account && signedIn() ? leftText(s) : ""; left.textContent = t ? t + "." : ""; };
      const say = (t, bad) => { msg.hidden = !t; msg.textContent = t || ""; msg.classList.toggle("is-bad", !!bad); };
      paint(st); listeners.push(paint);
      el.querySelectorAll("[data-eg]").forEach((b) => b.addEventListener("click", () => { ta.value = b.textContent; ta.focus(); }));
      const run = async () => {
        const text = ta.value.trim();
        if (text.length < 3) { say("Type a few words first.", true); ta.focus(); return; }
        if (locked()) { say("Create your free Xolve account to use AI help. We'll bring you straight back."); if (o.signIn) o.signIn(text); return; }
        go.disabled = true; el.classList.add("is-busy"); say("Thinking…"); out.hidden = true;
        try {
          const html = await o.go(text, el);
          say("");
          if (typeof html === "string" && html) { out.innerHTML = html; out.hidden = false; }
        } catch (e) { say(e.message, true); if (e.signIn && o.signIn) o.signIn(text); if (e.limit && o.limit) o.limit(e); }
        finally { go.disabled = false; el.classList.remove("is-busy"); }
      };
      go.addEventListener("click", run);
      ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !matchMedia("(pointer: coarse)").matches) { e.preventDefault(); if (!go.disabled) run(); } });
      return true;
    });
  }

  /** "Help me word this": tidies the person's own words in a text box. They choose whether to use it. */
  const wordHelp = (el, ta, facts) => when((st) => {
    if (!el || !ta) return;
    el.hidden = false; el.classList.add("xaiw");
    el.innerHTML = `<button type="button" class="xaiw__b">✨ Help me word this</button> <span class="xaiw__m" role="status">Sends what you typed above to ${who(st)}. ${care(st)}</span><div class="xai__out" hidden></div>`;
    const go = el.querySelector(".xaiw__b"), msg = el.querySelector(".xaiw__m"), out = el.querySelector(".xai__out");
    go.addEventListener("click", async () => {
      if (ta.value.trim().length < 3) { msg.textContent = "Type a few words above first, however rough."; ta.focus(); return; }
      go.disabled = true; msg.textContent = "Thinking…"; out.hidden = true;
      try {
        const r = await ask("word", { text: ta.value.trim().slice(0, 1500), facts });
        out.innerHTML = `<p>${esc(r.summary)}</p>${r.question ? `<p><b>It would help to add:</b> ${esc(r.question)}</p>` : ""}<div class="xai__btns"><button type="button" data-use>Use this</button><button type="button" class="is-alt" data-keep>Keep mine</button></div>`;
        out.hidden = false; msg.textContent = "Here's a clearer version. Change anything you like.";
        out.querySelector("[data-use]").addEventListener("click", () => { ta.value = r.summary; ta.dispatchEvent(new Event("input", { bubbles: true })); out.hidden = true; msg.textContent = r.question ? "Added. " + r.question : "Added."; ta.focus(); });
        out.querySelector("[data-keep]").addEventListener("click", () => { out.hidden = true; msg.textContent = ""; });
      } catch (e) { msg.textContent = e.message; } finally { go.disabled = false; }
    });
  });

  window.XolveAI = { status, when, ask, box, wordHelp, who, care, esc, leftText, get state() { return state; } };
})();
