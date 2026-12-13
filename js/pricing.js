/* =====================================================================
   XOLVE PRICES AND CURRENCY  (edit the PRICES table to change prices)

   Each Xolution has a "from" price in four currencies. They are set price
   points, not exchange-rate conversions, so they stay sensible locally.
     Nigeria                     -> naira  (NGN)
     United Kingdom              -> pounds (GBP)
     Euro countries              -> euros  (EUR)
     everywhere else             -> US dollars (USD)

   The visitor's country comes from Cloudflare (/cdn-cgi/trace, the same
   check the AI Gigs page uses). A visitor can also pick a currency; the
   choice is remembered in their browser. Add ?currency=NGN to a link to
   force one (handy for testing).

   Use in a page:  <span data-price="website"></span>  ->  "From ₦120,000*"
                   <span data-price="care" data-plain></span> -> "₦15,000/month"
   ===================================================================== */
(() => {
  const PRICES = {
    //            NGN         USD     GBP     EUR      per
    finance: { NGN: 150000, USD: 250, GBP: 200, EUR: 230 },
    ledger:  { NGN: 250000, USD: 400, GBP: 320, EUR: 370 },
    website: { NGN: 120000, USD: 300, GBP: 240, EUR: 280 },
    care:    { NGN: 15000,  USD: 25,  GBP: 20,  EUR: 23,  per: "month" },
    cloud:   { NGN: 100000, USD: 200, GBP: 160, EUR: 185 },
  };

  const SYMBOL = { NGN: "₦", USD: "$", GBP: "£", EUR: "€" };
  const NAME = { NGN: "Naira (₦)", USD: "US dollars ($)", GBP: "Pounds (£)", EUR: "Euros (€)" };
  const EURO = new Set("AT BE HR CY EE FI FR DE GR IE IT LV LT LU MT NL PT SK SI ES AD MC SM VA ME XK".split(" "));
  const KEY = "xolve.currency";

  const forCountry = (cc) => (cc === "NG" ? "NGN" : cc === "GB" ? "GBP" : EURO.has(cc) ? "EUR" : "USD");
  const valid = (c) => (c && SYMBOL[c.toUpperCase()] ? c.toUpperCase() : "");

  let country = "";
  let guessed = false; // true when the country came from the browser language, not Cloudflare
  let currency = "";
  const listeners = [];

  function format(amount, cur) {
    return SYMBOL[cur] + Math.round(amount).toLocaleString("en-US");
  }

  /** "From ₦120,000*" (or "₦15,000/month*" for monthly plans). */
  function label(key, { plain = false, cur = currency } = {}) {
    const p = PRICES[key];
    if (!p || !cur) return "";
    const amount = format(p[cur], cur) + (p.per ? `/${p.per}` : "");
    return (plain ? "" : "From ") + amount + (plain ? "" : "*");
  }

  function paint(root = document) {
    root.querySelectorAll("[data-price]").forEach((el) => {
      el.textContent = label(el.dataset.price, { plain: el.hasAttribute("data-plain") });
    });
    root.querySelectorAll("[data-currency-name]").forEach((el) => { el.textContent = NAME[currency] || currency; });
    root.querySelectorAll("select[data-currency-pick]").forEach((s) => { s.value = currency; });
    root.querySelectorAll("[data-money-placeholder]").forEach((el) => {
      el.placeholder = el.dataset.moneyPlaceholder.replace("{c}", SYMBOL[currency] || "");
    });
  }

  function set(cur, remember) {
    currency = valid(cur) || "USD";
    if (remember) { try { localStorage.setItem(KEY, currency); } catch (e) { /* storage blocked */ } }
    paint();
    listeners.forEach((fn) => fn(currency));
  }

  async function detect() {
    const fromUrl = valid(new URLSearchParams(location.search).get("currency"));
    let saved = "";
    try { saved = valid(localStorage.getItem(KEY)); } catch (e) { /* storage blocked */ }
    try {
      const r = await fetch("/cdn-cgi/trace", { cache: "no-store" });
      if (r.ok) { const m = /^loc=([A-Z]{2})$/m.exec(await r.text()); if (m) country = m[1]; }
    } catch (e) { /* not on Cloudflare (local preview) */ }
    if (!country) {
      for (const l of navigator.languages || [navigator.language]) {
        const m = /-([A-Za-z]{2})$/.exec(l || "");
        if (m) { country = m[1].toUpperCase(); guessed = true; break; }
      }
    }
    return fromUrl || saved || forCountry(country);
  }

  // Currency picker: <select data-currency-pick></select> anywhere on the page.
  document.addEventListener("change", (e) => {
    if (e.target.matches("select[data-currency-pick]")) set(e.target.value, true);
  });
  document.querySelectorAll("select[data-currency-pick]").forEach((s) => {
    s.innerHTML = Object.keys(SYMBOL).map((c) => `<option value="${c}">${NAME[c]}</option>`).join("");
  });

  const ready = detect().then((c) => { set(c, false); return { country, currency }; });

  window.XolvePricing = {
    ready,
    label,
    format: (key) => label(key),
    get currency() { return currency; },
    get country() { return country && guessed ? country + " (guessed from browser language)" : country; },
    symbol: () => SYMBOL[currency] || "",
    onChange: (fn) => listeners.push(fn),
    paint,
  };
})();
