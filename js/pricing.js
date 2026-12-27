/* =====================================================================
   XOLVE PRICES AND CURRENCY  (edit the PRICES table to change prices)

   Each Xolution has a "from" price in four currencies. They are set price
   points, not exchange-rate conversions, so they stay sensible locally.
     Nigeria                     -> ₦aira  (NGN)
     United Kingdom              -> pounds (GBP)
     Euro countries              -> euros  (EUR)
     everywhere else             -> US dollars (USD)

   The visitor's country comes from Cloudflare (/cdn-cgi/trace, the same
   check the AI Gigs page uses). A visitor can also pick a currency; the
   choice is remembered in their browser. Add ?currency=NGN to a link to
   force one (handy for testing).

   Use in a page:  <span data-price="website"></span>  ->  "From ~₦35,000~ ₦15,000* Launch offer"
                   <span data-price="care" data-plain></span> -> "₦3,000/month"
                   <span data-price="budgetPersonal" data-yearly></span> -> "₦10,000/year"
   How each price is charged (one-time, monthly, yearly) is written beside it on the home page (.xol__bill).
   ===================================================================== */
(() => {
  // Launch offer: in naira, "now" is what customers pay and "was" is the regular
  // price shown struck through. Remove a "was" (or set it equal) to end the offer.
  // Naira prices are set for Nigerian small businesses: almost half take in under
  // ₦100,000 a month, so entry prices stay within a week or two of their takings.
  // Other currencies: one competitive international price (no offer).
  const PRICES = {
    //            NGN now      NGN was       USD     GBP     EUR      per
    finance: { NGN: 10000, was: { NGN: 25000 }, USD: 199, GBP: 159, EUR: 179 },
    ledger:  { NGN: 20000, was: { NGN: 45000 }, USD: 349, GBP: 279, EUR: 319 },
    website: { NGN: 15000, was: { NGN: 35000 }, USD: 249, GBP: 199, EUR: 229 },
    care:    { NGN: 3000,  was: { NGN: 5000 },  USD: 19,  GBP: 15,  EUR: 17,  per: "month" },
    cloud:   { NGN: 10000, was: { NGN: 20000 }, USD: 149, GBP: 119, EUR: 139 },
    // E-Invoicing and Tax Set-up: only for businesses in Nigeria, so naira only (every visitor sees naira).
    // "flat" = one fixed price, shown without "From".
    taxCheck: { NGN: 10000, flat: true },
    taxSetup: { NGN: 75000 },
    taxCare:  { NGN: 20000, per: "month" },
    // Budget Plus (Budget Planner subscriptions): price a month, and "yr" = price for a whole year.
    // The Business Pro tiers include Financial Models.
    // Invoice Plus (Invoice Maker, /invoices/): included in Business Plus and Business Pro. Naira prices must match the API.
    invoicePlus:      { NGN: 1500,  USD: 4,  GBP: 3,  EUR: 4,  per: "month", yr: { NGN: 15000,  USD: 40,  GBP: 30,  EUR: 40 } },
    budgetPersonal:   { NGN: 1000,  USD: 2,  GBP: 2,  EUR: 2,  per: "month", yr: { NGN: 10000,  USD: 20,  GBP: 16,  EUR: 18 } },
    budgetBusiness:   { NGN: 2500,  USD: 5,  GBP: 4,  EUR: 5,  per: "month", yr: { NGN: 20000,  USD: 40,  GBP: 32,  EUR: 40 } },
    budgetPro:        { NGN: 5000,  USD: 12, GBP: 9,  EUR: 11, per: "month", yr: { NGN: 60000,  USD: 144, GBP: 108, EUR: 132 } },
    budgetProGrowth:  { NGN: 10000, USD: 24, GBP: 19, EUR: 22, per: "month", yr: { NGN: 120000, USD: 288, GBP: 228, EUR: 264 } },
    budgetProPremier: { NGN: 20000, USD: 45, GBP: 36, EUR: 40, per: "month", yr: { NGN: 240000, USD: 540, GBP: 432, EUR: 480 } },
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

  // Naira-only prices stay in naira whatever the visitor's currency.
  const curFor = (p, cur) => (p[cur] == null ? "NGN" : cur);
  const wasOf = (p, cur) => (p.was && p.was[cur] > p[cur] ? p.was[cur] : 0);

  /** Plain text, e.g. "From ₦10,000* (launch offer, usually ₦25,000)" or "From $199*". */
  function label(key, { plain = false, cur = currency } = {}) {
    const p = PRICES[key];
    if (!p || !cur) return "";
    cur = curFor(p, cur);
    const per = p.per ? `/${p.per}` : "";
    const amount = format(p[cur], cur) + per;
    if (plain || p.flat) return amount;
    const was = wasOf(p, cur);
    return "From " + amount + "*" + (was ? ` (launch offer, usually ${format(was, cur)}${per})` : "");
  }

  /** The price for a whole year, e.g. "₦10,000/year". Empty if the price has no yearly option. */
  function yearly(key, cur = currency) {
    const p = PRICES[key];
    if (!p || !p.yr || !cur) return "";
    cur = curFor(p.yr, cur);
    return format(p.yr[cur], cur) + "/year";
  }

  /** The same price as HTML: the regular price struck through before the offer. */
  function html(key, cur = currency) {
    const p = PRICES[key];
    if (!p || !cur) return "";
    cur = curFor(p, cur);
    const per = p.per ? `/${p.per}` : "";
    if (p.flat) return `<b class="price-now">${format(p[cur], cur)}${per}</b>`;
    const was = wasOf(p, cur);
    return "From " + (was ? `<s class="price-was" aria-label="usually ${format(was, cur)}${per}">${format(was, cur)}</s> ` : "") +
      `<b class="price-now">${format(p[cur], cur)}${per}*</b>` + (was ? ' <span class="price-tag">Launch offer</span>' : "");
  }

  function paint(root = document) {
    root.querySelectorAll("[data-price]").forEach((el) => {
      if (el.hasAttribute("data-yearly")) el.textContent = yearly(el.dataset.price);
      else if (el.hasAttribute("data-plain")) el.textContent = label(el.dataset.price, { plain: true });
      else el.innerHTML = html(el.dataset.price);
    });
    root.querySelectorAll("[data-offer-note]").forEach((el) => {
      el.hidden = !Object.values(PRICES).some((p) => wasOf(p, currency));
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
    html,
    hasOffer: (key) => !!(PRICES[key] && wasOf(PRICES[key], currency)),
    format: (key) => label(key),
    get currency() { return currency; },
    get country() { return country && guessed ? country + " (guessed from browser language)" : country; },
    symbol: () => SYMBOL[currency] || "",
    onChange: (fn) => listeners.push(fn),
    paint,
    amount: (key, cur = currency, yearly = false) => {
      const p = PRICES[key];
      if (!p) return 0;
      if (yearly) return p.yr && p.yr[cur] ? p.yr[cur] : (p[cur] || 0) * 12;
      return p[cur] || 0;
    },
  };
})();
