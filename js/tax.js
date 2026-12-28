/* E-Invoicing and Tax Set-up (/start/tax/): "When is it my turn?" and the links to the
   Budget Planner and the Financial Model.

   Figures come from (1) what's typed here, (2) the planner's "Get tax-ready" button, which leaves a
   summary in this browser (the apps pass it after "#", which never reaches a server), or (3) a
   business budget already saved in this browser, only when the visitor taps to use it.
   The dates are also in js/budget.js (TAX_DATES) and the table on the page: change all three together.
   Last checked 28 December 2026: NRS statement reported 14 December 2026, detailed timetable still to be published. */
(() => {
  const $ = (id) => document.getElementById(id);
  const sales = $("txSales"), form = $("txForm"), out = $("txOut"), fill = $("txFill");
  if (!sales) return;
  const TAX_KEY = "xolve-tax-brief", MODEL_KEY = "xolve-budget-brief";
  const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage blocked */ } };
  const num = (s) => Number(String(s).replace(/[^\d.]/g, "")) || 0;
  const naira = (n) => "₦" + Math.round(n).toLocaleString("en-US");
  const about = (n) => (n >= 1e9 ? "₦" + (n / 1e9).toFixed(1).replace(/\.0$/, "") + " billion" : n >= 1e6 ? "₦" + (n / 1e6).toFixed(1).replace(/\.0$/, "") + " million" : naira(n));
  const fresh = (b) => b && b.text && Date.now() - Date.parse(b.made) < 30 * 864e5;

  // The apps hand figures over in the address; store them and tidy the address.
  const m = /#tax=([A-Za-z0-9_-]+)/.exec(location.hash);
  if (m) {
    try {
      const bin = atob(m[1].replace(/-/g, "+").replace(/_/g, "/"));
      const b = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
      if (b && typeof b.text === "string" && b.text.length < 20000) write(TAX_KEY, { made: String(b.made), revenue: num(b.revenue), text: b.text });
    } catch (e) { /* not a valid summary */ }
    history.replaceState(null, "", location.pathname + location.search);
  }

  const today = new Date();
  const since = (iso) => today >= new Date(iso + "T00:00:00");
  const bandOf = (year) => (year > 5e9 ? "large" : year >= 1e9 ? "medium" : "small");
  const DATES = {
    large: ["2025-11-01", "November 2025", "2027-01-01", "January to March 2027"],
    medium: ["2027-04-01", "April to June 2027", "2027-10-01", "October to December 2027"],
    small: ["2027-04-01", "April to June 2027", "2027-10-01", "October to December 2027"],
  };
  const when = (d) => (d.includes(" to ") ? "between " + d.replace(" to ", " and ") : "in " + d);

  function paint() {
    const month = num(sales.value), year = month * 12, pro = form.elements.pro.value === "yes";
    const band = bandOf(year);
    document.querySelectorAll("[data-band]").forEach((tr) => tr.classList.toggle("is-you", !!month && tr.dataset.band === band));
    if (!month) { out.innerHTML = ""; return; }
    const [startIso, start, enfIso, enf] = DATES[band];
    const head = since(startIso) ? "It's already your turn." : `Your turn comes ${when(start)}.`;
    const why = `That's about ${about(year)} a year. ` + (since(startIso) ? `E-invoicing for businesses your size started ${when(start)}, and checks on who has joined ${since(enfIso) ? "were due to start" : "are due to start"} ${when(enf)}.` : `Enforcement follows ${when(enf)}, so there's time to do it calmly.`) + (band === "large" ? "" : " The final timetable is still to come, so we'll check it again with you.");
    const vat = year > 1e8 ? "" : pro
      ? "Small businesses can be exempt from VAT, but that doesn't cover professional services, so check your VAT position first."
      : "At this size you may be exempt from VAT, if your fixed assets are ₦250 million or less. A Readiness Check tells you what still applies.";
    out.innerHTML = `<p class="txout__d">${head}</p><p>${why}</p>${vat ? `<p>${vat}</p>` : ""}
      <div class="txout__b"><a class="btn btn--neon" href="?plan=${since(startIso) ? "setup" : "check"}#order">${since(startIso) ? "Get me set up" : "Check my business"}</a>
      <a class="btn btn--ghost" href="/budget/?go=tax">Put tax aside in my budget</a>
      <a class="btn btn--ghost" href="/start/finance/?from=tax#order" data-to-model>Use these sales in a Financial Model</a></div>`;
  }
  sales.addEventListener("input", () => {
    const n = num(sales.value);
    sales.value = n ? Math.round(n).toLocaleString("en-US") : "";
    paint();
  });
  form.addEventListener("change", paint);
  form.addEventListener("submit", (e) => e.preventDefault());

  // Sales typed or carried here go on to the Financial Model request. A fuller summary from the planner is kept.
  document.addEventListener("click", (e) => {
    if (!e.target.closest("[data-to-model]")) return;
    const month = num(sales.value), have = read(MODEL_KEY);
    if (!month || (fresh(have) && have.source !== "tax")) return;
    write(MODEL_KEY, {
      made: new Date().toISOString(), source: "tax", currency: "NGN", kind: "business", revenue: Math.round(month), costs: 0,
      text: `SALES FIGURES FROM THE E-INVOICING PAGE\nSales per month: ${naira(month)}\nAbout ${naira(month * 12)} a year\nE-invoicing starts: ${DATES[bandOf(month * 12)][1]}${bandOf(month * 12) === "large" ? "" : " (final timetable still to come)"}`,
    });
  });

  // A business budget kept in this browser: average of the last 3 full months, or what they expect.
  function fromBudget() {
    const s = read("xolve-budget-v1");
    if (!s || s.demo || s.currency !== "NGN" || !Array.isArray(s.books)) return 0;
    const bk = s.books.find((b) => b.kind === "business" && b.id === s.book) || s.books.find((b) => b.kind === "business");
    if (!bk) return 0;
    const ym = [1, 2, 3].map((i) => { const d = new Date(today.getFullYear(), today.getMonth() - i, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; });
    const by = {};
    (s.tx || []).forEach((t) => { const k = String(t.date).slice(0, 7); if (t.book === bk.id && t.kind === "in" && !t.start && ym.includes(k)) by[k] = (by[k] || 0) + num(t.amt); });
    const v = Object.values(by);
    return Math.round(v.length ? v.reduce((a, b) => a + b, 0) / v.length : num((s.expected || {})[bk.id]));
  }
  const use = (n) => { sales.value = Math.round(n).toLocaleString("en-US"); paint(); };
  const brief = read(TAX_KEY), saved = fromBudget();
  if (fresh(brief) && num(brief.revenue)) {
    use(num(brief.revenue));
    fill.textContent = "✓ Filled in from your Budget Planner. Change it if it's not right.";
    fill.hidden = false;
  } else if (saved) {
    fill.innerHTML = `Your business budget says about ${naira(saved)} a month. <button type="button">Use it</button>`;
    fill.hidden = false;
    fill.querySelector("button").addEventListener("click", () => { use(saved); fill.textContent = "✓ Filled in from your Budget Planner."; });
  }

  const plan = new URLSearchParams(location.search).get("plan");
  document.querySelectorAll("[data-pack]").forEach((c) => c.classList.toggle("is-picked", c.dataset.pack === plan));
})();
