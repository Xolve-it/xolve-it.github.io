/* Xolve quick calculator: a pop-up calculator with Standard and Scientific modes.
   window.XolveCalc.open() / .close() / .toggle(). No eval: a small parser works out the sums. */
(function () {
  "use strict";
  const KEY = "xolve-calc";
  let st = { mode: "standard", deg: true, mem: 0, hist: [] };
  try { Object.assign(st, JSON.parse(localStorage.getItem(KEY) || "{}")); } catch (e) { /* fresh */ }
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { /* storage off */ } };

  let expr = "", fresh = false, panel = null, target = null, onState = null;

  // ---------- maths ----------
  const FUNCS = { sin: 1, cos: 1, tan: 1, ln: 1, log: 1, "√": 1, abs: 1 };
  function tokens(s) {
    const out = []; let i = 0;
    while (i < s.length) {
      const ch = s[i];
      if (/\s/.test(ch)) { i++; continue; }
      const n = s.slice(i).match(/^(\d+\.?\d*|\.\d+)(E[+-]?\d+)?/);
      if (n) { out.push({ t: "n", v: parseFloat(n[0]) }); i += n[0].length; continue; }
      const f = s.slice(i).match(/^(sin|cos|tan|ln|log|abs|√)/);
      if (f) { out.push({ t: "f", v: f[0] }); i += f[0].length; continue; }
      if (ch === "π") { out.push({ t: "n", v: Math.PI }); i++; continue; }
      if (ch === "e") { out.push({ t: "n", v: Math.E }); i++; continue; }
      if ("+−-×*÷/^()%!".includes(ch)) { out.push({ t: "o", v: ({ "−": "-", "*": "×", "/": "÷" })[ch] || ch }); i++; continue; }
      throw new Error("?");
    }
    return out;
  }
  function evaluate(s) {
    const tk = tokens(s); let p = 0;
    const peek = () => tk[p], take = () => tk[p++];
    const isO = (v) => tk[p] && tk[p].t === "o" && tk[p].v === v;
    const rad = (x) => (st.deg ? x * Math.PI / 180 : x);
    const fact = (x) => { if (x < 0 || x > 170 || Math.floor(x) !== x) throw new Error("?"); let r = 1; for (let k = 2; k <= x; k++) r *= k; return r; };
    function expr0() {
      let l = term().v;
      while (isO("+") || isO("-")) {
        const op = take().v, r = term();
        const v = r.pct ? l * r.v : r.v;
        l = op === "+" ? l + v : l - v;
      }
      return l;
    }
    function term() {
      let l = unary();
      for (;;) {
        if (isO("×") || isO("÷")) { const op = take().v, r = unary().v; l = { v: op === "×" ? l.v * r : l.v / r }; continue; }
        const t = peek();
        if (t && (t.t === "n" || t.t === "f" || (t.t === "o" && t.v === "("))) { l = { v: l.v * unary().v }; continue; }
        return l;
      }
    }
    function unary() {
      if (isO("-")) { take(); const r = unary(); return { v: -r.v, pct: r.pct }; }
      if (isO("+")) { take(); return unary(); }
      return power();
    }
    function power() {
      const b = postfix();
      if (isO("^")) { take(); return { v: Math.pow(b.v, unary().v) }; }
      return b;
    }
    function postfix() {
      let x = primary(), pct = false;
      for (;;) {
        if (isO("!")) { take(); x = fact(x); continue; }
        if (isO("%")) { take(); x = x / 100; pct = true; continue; }
        return { v: x, pct };
      }
    }
    function primary() {
      const t = take();
      if (!t) throw new Error("?");
      if (t.t === "n") return t.v;
      if (t.t === "o" && t.v === "(") { const v = expr0(); if (isO(")")) take(); return v; }
      if (t.t === "f") {
        const a = isO("(") ? (take(), (() => { const v = expr0(); if (isO(")")) take(); return v; })()) : postfix().v;
        switch (t.v) {
          case "sin": return Math.sin(rad(a));
          case "cos": return Math.cos(rad(a));
          case "tan": { const c = Math.cos(rad(a)); if (Math.abs(c) < 1e-12) throw new Error("?"); return Math.tan(rad(a)); }
          case "ln": return Math.log(a);
          case "log": return Math.log10(a);
          case "√": return Math.sqrt(a);
          case "abs": return Math.abs(a);
        }
      }
      throw new Error("?");
    }
    const v = expr0();
    if (p < tk.length) throw new Error("?");
    if (!isFinite(v) || isNaN(v)) throw new Error("?");
    return Number(v.toPrecision(12));
  }
  const fmt = (v) => {
    if (v === 0) return "0";
    const a = Math.abs(v);
    if (a >= 1e15 || a < 1e-9) return v.toExponential(6).replace(/\.?0+e/, "e");
    return v.toLocaleString("en-US", { maximumFractionDigits: 10 });
  };
  const plain = (v) => (Math.abs(v) >= 1e15 || (v !== 0 && Math.abs(v) < 1e-9) ? v.toExponential(10).replace(/\.?0+e/, "E").replace("e", "E") : String(v));
  const tryEval = (s) => { try { return s.trim() ? evaluate(s) : null; } catch (e) { return null; } };

  // ---------- keys ----------
  const ENDS_OP = /[+−×÷^]$/;
  function press(k) {
    const last = expr.slice(-1);
    if (/^[0-9.]$/.test(k)) {
      if (fresh) { expr = ""; fresh = false; }
      const num = (expr.match(/[\d.]+$/) || [""])[0];
      if (k === "." && num.includes(".")) return paint();
      if (k === "." && !num) expr += "0";
      if (/[)!%πe]$/.test(expr)) expr += "×";
      expr += k;
    } else if ("+−×÷".includes(k)) {
      fresh = false;
      if (!expr) { if (k === "−") expr = "−"; return paint(); }
      if (ENDS_OP.test(expr)) expr = expr.slice(0, -1);
      if (expr === "" || expr.endsWith("(")) { if (k === "−") expr += "−"; return paint(); }
      expr += k;
    } else if (k === "=") {
      const v = tryEval(closeParens(expr));
      if (v === null) { if (expr) flash(/÷0(?![.\d])/.test(expr) ? "You can't divide by zero" : ENDS_OP.test(expr) ? "Finish the sum first" : "That doesn't work out. Check the sum"); return; }
      st.hist.unshift({ e: expr, v }); st.hist = st.hist.slice(0, 12); keep();
      expr = plain(v); fresh = true;
    } else if (k === "C") { expr = ""; fresh = false; }
    else if (k === "⌫") { if (fresh) { expr = ""; fresh = false; } else expr = expr.replace(/(sin\(|cos\(|tan\(|ln\(|log\(|abs\(|√\(|.)$/, ""); }
    else if (k === "±") {
      if (fresh) fresh = false;
      const m = expr.match(/\(−([\d.E]+)\)$/);
      if (m) expr = expr.slice(0, -m[0].length) + m[1];
      else { const n = expr.match(/([\d.]+(E[+-]?\d+)?)$/); if (n) expr = expr.slice(0, -n[0].length) + "(−" + n[0] + ")"; else if (expr === "") expr = "−"; }
    } else if (k === "%") { if (expr && !ENDS_OP.test(expr)) { expr += "%"; fresh = false; } }
    else if (k === "(") { if (fresh) { expr = ""; fresh = false; } if (/[\d)πe!%]$/.test(expr)) expr += "×"; expr += "("; }
    else if (k === ")") { const open = (expr.match(/\(/g) || []).length - (expr.match(/\)/g) || []).length; if (open > 0 && !ENDS_OP.test(expr) && !expr.endsWith("(")) expr += ")"; fresh = false; }
    else if (["sin", "cos", "tan", "ln", "log", "√", "abs"].includes(k)) { if (fresh) { expr = ""; fresh = false; } if (/[\d)πe!%]$/.test(expr)) expr += "×"; expr += k + "("; }
    else if (k === "π" || k === "e") { if (fresh) { expr = ""; fresh = false; } if (/[\d)πe!%]$/.test(expr)) expr += "×"; expr += k; }
    else if (k === "x²") { if (expr && !ENDS_OP.test(expr)) { expr += "^2"; fresh = false; } }
    else if (k === "xʸ") { if (expr && !ENDS_OP.test(expr)) { expr += "^"; fresh = false; } }
    else if (k === "!") { if (expr && /[\d)]$/.test(expr)) { expr += "!"; fresh = false; } }
    else if (k === "1/x") { if (expr) { expr = "1÷(" + closeParens(expr) + ")"; fresh = false; } }
    else if (k === "deg") { st.deg = !st.deg; keep(); }
    else if (k === "MC") { st.mem = 0; keep(); }
    else if (k === "MR") { if (st.mem) { if (fresh || ENDS_OP.test(expr) || !expr || expr.endsWith("(")) { if (fresh) expr = ""; fresh = false; expr += st.mem < 0 ? "(−" + plain(-st.mem) + ")" : plain(st.mem); } } }
    else if (k === "M+" || k === "M−") {
      const v = tryEval(closeParens(expr)); if (v === null) return;
      st.mem = Number((st.mem + (k === "M+" ? v : -v)).toPrecision(12)); keep(); fresh = true;
      flash(`Memory: ${fmt(st.mem)}`);
    }
    void last;
    paint();
  }
  const closeParens = (s) => { const open = (s.match(/\(/g) || []).length - (s.match(/\)/g) || []).length; return s.replace(/[+−×÷^]$/, "") + ")".repeat(Math.max(0, open)); };

  // ---------- panel ----------
  const STD = [["MC", "MR", "M+", "M−"], ["C", "⌫", "%", "÷"], ["7", "8", "9", "×"], ["4", "5", "6", "−"], ["1", "2", "3", "+"], ["±", "0", ".", "="]];
  const SCI = [["sin", "cos", "tan", "deg"], ["ln", "log", "√", "x²"], ["xʸ", "(", ")", "π"], ["e", "!", "1/x", "abs"]];
  const LABEL = { "÷": "Divide", "×": "Times", "−": "Minus", "+": "Plus", "=": "Equals", "⌫": "Delete last", "C": "Clear", "±": "Plus or minus", "%": "Percent", "MC": "Clear memory", "MR": "Recall memory", "M+": "Add to memory", "M−": "Take from memory", "√": "Square root", "x²": "Squared", "xʸ": "To the power of", "!": "Factorial", "1/x": "One over", "abs": "Absolute value", "π": "Pi", "deg": "Degrees or radians" };
  const cls = (k) => (k === "=" ? "is-eq" : "+−×÷".includes(k) ? "is-op" : /^[0-9.±]$/.test(k) ? "is-num" : /^M/.test(k) ? "is-mem" : k === "C" || k === "⌫" ? "is-clr" : "is-fn");
  const keyHtml = (k) => `<button type="button" class="${cls(k)}" data-k="${k}" aria-label="${LABEL[k] || k}">${k === "deg" ? (st.deg ? "Deg" : "Rad") : k === "!" ? "x!" : k === "abs" ? "|x|" : k}</button>`;

  function build() {
    panel = document.createElement("section");
    panel.className = "xcalc";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "Calculator");
    panel.hidden = true;
    document.body.appendChild(panel);
    panel.addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return;
      if (b.dataset.k) return press(b.dataset.k);
      if (b.dataset.mode) { st.mode = b.dataset.mode; keep(); return draw(); }
      if (b.dataset.close !== undefined) return close();
      if (b.dataset.h !== undefined) { const h = st.hist[+b.dataset.h]; if (h) { expr = plain(h.v); fresh = true; paint(); } return; }
      if (b.dataset.histClear !== undefined) { st.hist = []; keep(); return draw(); }
      if (b.dataset.copy !== undefined) { const v = current(); if (v === null) return; navigator.clipboard && navigator.clipboard.writeText(String(v)).then(() => flash("Copied " + fmt(v)), () => {}); return; }
      if (b.dataset.use !== undefined) return useIt();
    });
    // drag by the top bar (bigger screens)
    let drag = null;
    panel.addEventListener("pointerdown", (e) => {
      if (!e.target.closest(".xcalc__bar") || e.target.closest("button") || window.innerWidth <= 720) return;
      const r = panel.getBoundingClientRect(); drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
      panel.setPointerCapture(e.pointerId);
    });
    panel.addEventListener("pointermove", (e) => {
      if (!drag) return;
      const x = Math.min(Math.max(8, e.clientX - drag.dx), window.innerWidth - panel.offsetWidth - 8);
      const y = Math.min(Math.max(8, e.clientY - drag.dy), window.innerHeight - panel.offsetHeight - 8);
      Object.assign(panel.style, { left: x + "px", top: y + "px", right: "auto", bottom: "auto" });
    });
    panel.addEventListener("pointerup", () => { drag = null; });
    document.addEventListener("keydown", (e) => {
      if (!panel || panel.hidden || e.ctrlKey || e.metaKey || e.altKey) return;
      const a = document.activeElement;
      if (a && !panel.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;
      const map = { "*": "×", "/": "÷", "-": "−", "+": "+", Enter: "=", "=": "=", Backspace: "⌫", Delete: "C", "^": "xʸ", "%": "%", "(": "(", ")": ")", "!": "!", ".": ".", ",": "." };
      let k = /^[0-9]$/.test(e.key) ? e.key : map[e.key];
      if (e.key === "Escape") { e.preventDefault(); return close(); }
      if (!k) return;
      e.preventDefault(); press(k);
      const b = panel.querySelector(`[data-k="${CSS.escape(k)}"]`); if (b) { b.classList.add("is-hit"); setTimeout(() => b.classList.remove("is-hit"), 120); }
    });
  }
  // remember the last amount box the person was typing in, so the answer can go straight into it
  const remember = (e) => {
    const t = e.target;
    if (panel && panel.contains(t)) return;
    if (t.tagName === "INPUT" && (t.inputMode === "decimal" || t.type === "number")) { target = t; if (panel && !panel.hidden) paint(); }
  };
  document.addEventListener("focusin", remember);
  document.addEventListener("pointerdown", remember);
  document.addEventListener("input", remember);
  function boxName(t) {
    const l = t.closest("label"); let s = "";
    if (l) s = [...l.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(" ").trim();
    if (!s) s = (t.getAttribute("aria-label") || t.placeholder || "").replace(/^(Plan|Amount) for /i, "");
    if (!s) { const row = t.closest("tr"); if (row) s = (row.querySelector("th, td") || {}).textContent || ""; }
    return s.trim().slice(0, 32);
  }
  function current() { return tryEval(closeParens(expr)); }
  function useIt() {
    const v = current();
    if (!target || !document.contains(target) || v === null) return;
    target.value = Math.round(v * 100) / 100;
    target.dispatchEvent(new Event("input", { bubbles: true }));
    target.dispatchEvent(new Event("change", { bubbles: true }));
    const t = target; close(); t.focus();
  }
  function draw() {
    const sci = st.mode === "scientific";
    panel.classList.toggle("is-sci", sci);
    panel.innerHTML = `
      <div class="xcalc__bar">
        <span class="xcalc__t" aria-hidden="true">🧮</span>
        <div class="xcalc__modes" role="tablist" aria-label="Calculator mode">
          <button type="button" role="tab" data-mode="standard" aria-selected="${!sci}" class="${sci ? "" : "is-on"}">Standard</button>
          <button type="button" role="tab" data-mode="scientific" aria-selected="${sci}" class="${sci ? "is-on" : ""}">Scientific</button>
        </div>
        <button type="button" class="xcalc__x" data-close aria-label="Close the calculator">×</button>
      </div>
      <div class="xcalc__screen">
        <div class="xcalc__flags"><span>${sci ? (st.deg ? "DEG" : "RAD") : ""}</span><span class="xcalc__m" ${st.mem ? "" : "hidden"}>M ${fmt(st.mem)}</span></div>
        <div class="xcalc__e" aria-live="off"></div>
        <output class="xcalc__v" aria-live="polite">0</output>
        <div class="xcalc__flash" role="status"></div>
      </div>
      <button type="button" data-use class="xcalc__use" hidden></button>
      ${sci ? `<div class="xcalc__keys xcalc__keys--sci">${SCI.flat().map(keyHtml).join("")}</div>` : ""}
      <div class="xcalc__keys">${STD.flat().map(keyHtml).join("")}</div>
      <div class="xcalc__foot">
        <button type="button" data-copy>Copy answer</button>
        <details class="xcalc__hist"><summary>History</summary>${st.hist.length ? `<ul>${st.hist.map((h, i) => `<li><button type="button" data-h="${i}"><span>${h.e}</span><b>= ${fmt(h.v)}</b></button></li>`).join("")}</ul><button type="button" data-hist-clear class="xcalc__hc">Clear history</button>` : `<p>Your answers will show here.</p>`}</details>
      </div>`;
    paint();
  }
  function paint() {
    if (!panel) return;
    const e = panel.querySelector(".xcalc__e"), o = panel.querySelector(".xcalc__v");
    const v = current();
    const shown = expr.replace(/E/g, "e").replace(/(\d+\.?\d*)/g, (n) => (n.includes(".") ? Number(n.split(".")[0]).toLocaleString("en-US") + "." + n.split(".")[1] : n.length > 3 ? Number(n).toLocaleString("en-US") : n));
    if (fresh) { e.textContent = st.hist[0] ? st.hist[0].e + " =" : ""; o.textContent = v === null ? "0" : fmt(v); o.classList.remove("is-preview"); }
    else { e.textContent = shown || "\u00a0"; o.textContent = v === null ? (expr ? "…" : "0") : fmt(v); o.classList.toggle("is-preview", !!expr && v !== null && !/^[\d.]+$/.test(expr)); }
    o.style.fontSize = o.textContent.length > 14 ? "26px" : o.textContent.length > 10 ? "32px" : "";
    const m = panel.querySelector(".xcalc__m"); if (m) { m.hidden = !st.mem; m.textContent = "M " + fmt(st.mem); }
    const u = panel.querySelector(".xcalc__use");
    const ok = target && document.contains(target) && v !== null;
    u.hidden = !ok;
    if (ok) { const n = boxName(target); u.textContent = n ? `Put ${fmt(Math.round(v * 100) / 100)} in “${n}”` : `Use ${fmt(Math.round(v * 100) / 100)}`; }
  }
  function flash(msg) {
    const f = panel && panel.querySelector(".xcalc__flash"); if (!f) return;
    f.textContent = msg; f.classList.add("is-on"); clearTimeout(flash.t); flash.t = setTimeout(() => f.classList.remove("is-on"), 1600);
  }
  function open() {
    if (!panel) build();
    draw(); panel.hidden = false;
    requestAnimationFrame(() => panel.classList.add("is-open"));
    if (onState) onState(true);
  }
  function close() {
    if (!panel || panel.hidden) return;
    panel.classList.remove("is-open"); panel.hidden = true;
    if (onState) onState(false);
  }
  window.XolveCalc = {
    open, close, toggle: () => (panel && !panel.hidden ? close() : open()),
    isOpen: () => !!panel && !panel.hidden,
    onChange: (fn) => { onState = fn; },
    _eval: evaluate,
  };
})();
