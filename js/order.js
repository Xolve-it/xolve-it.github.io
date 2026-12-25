/* =====================================================================
   XOLVE ORDER BOX  (one simple order form, shared by every /start/ page)

   Markup:  <section class="obox" id="order" data-xolution="website"></section>
            <details class="more" id="more"> …optional extra questions… </details>

   - Beginners: one plain-language question, a name and an email OR phone.
   - "Talk to a person": name, phone and a good time to call.
   - Extra questions stay folded away under "Add more details (optional)".
   - Sends straight to Xolve's inbox (POST /api/order on the Xolve API);
     the customer gets a reference and a reply-time promise on screen and,
     if they gave an email, a confirmation email.
   ===================================================================== */
(() => {
  const API = "https://jpcontact-api-1621e5.azurewebsites.net/api/order";
  const EMAIL = "get.xolutions@gmail.com";
  const REPLY = "within 2 working days";

  // Wording per Xolution. {money} is replaced with an amount in the visitor's currency.
  const MONEY = { NGN: "₦2 million", USD: "$8,000", GBP: "£6,000", EUR: "€7,000" };
  const XOLUTIONS = {
    finance: {
      service: "Financial Model", price: "finance", title: "Financial Model",
      delivery: "usually 1–2 weeks",
      includes: ["A model your bank, investors or board will trust", "Built around how your business really makes money", "A plain-English walkthrough of every number"],
      ask: "Tell us about your business, and what you need the numbers for",
      example: "e.g. I run a bakery and we make about {money} a month. I need figures to show the bank for a loan.",
    },
    ledger: {
      service: "Ledger Terminal", price: "ledger", title: "Ledger Terminal",
      delivery: "usually 2–4 weeks",
      includes: ["Stock, sales, receipts and who owes you, in one place", "Reports at the click of a button", "Works on one PC, across an office, or online"],
      ask: "Tell us about your business and how you keep records today",
      example: "e.g. I have a pharmacy with about 300 products. We write sales in a notebook and never know what's in stock.",
    },
    website: {
      service: "Website", price: "website", title: "Website",
      delivery: "usually 1–2 weeks",
      includes: ["A professional website that works on every phone", "A starter site with your services, contact form and WhatsApp button", "Free hosting; your own web address (.com.ng) costs about ₦7,000 a year"],
      ask: "Tell us what you do, and what the website should do for you",
      example: "e.g. I'm a caterer. I want a simple website where people can see my menu and message me on WhatsApp.",
    },
    care: {
      service: "Website Care", price: "care", title: "Website Care",
      delivery: "starts as soon as you sign up",
      includes: ["Hosting, renewals, backups and security updates", "We fix it if anything breaks", "Small changes every month"],
      ask: "Tell us about your website and what you'd like looked after",
      example: "e.g. My website was built last year. I want someone to keep it running and make small changes.",
    },
    cloud: {
      service: "Cloud", price: "cloud", title: "Cloud",
      delivery: "usually 1–3 weeks",
      includes: ["Hosting that stays online without a big bill", "Set up, moved or fixed for you", "Monitoring, backups and security"],
      ask: "Tell us what's going on, or what you want to build",
      example: "e.g. My website goes down every few weeks and my hosting bill keeps going up.",
    },
  };

  // E-Invoicing and Tax Set-up: one page (/start/tax/), the package comes from ?plan=check|setup|care
  const TAX = (pack, price, delivery, inc, example, deliveryLabel) => ({
    service: "E-Invoicing and Tax Set-up", pack, price, title: pack, delivery, deliveryLabel, naira: true, includes: inc,
    ask: "Tell us about your business, and how you write invoices today", example,
    foot: (pack === "Readiness Check" ? "One fixed price. If you go on to set-up, we take it off that bill. " : "Your exact price depends on your business, and you'll see and agree it before any work begins. ") + "Software and official fees are separate. Please don't send passwords, card PINs or one-time codes. Prices are in ₦aira.",
  });
  XOLUTIONS["tax-check"] = TAX("Readiness Check", "taxCheck", "usually within a week",
    ["What applies to your business, in plain words", "What you have, what's missing, and a simple plan with dates", "The price comes off your set-up if you go ahead"],
    "e.g. I supply drinks to hotels and write invoices by hand. I want to know what I need to do.");
  XOLUTIONS["tax-setup"] = TAX("Set-up and Training", "taxSetup", "usually 1–3 weeks",
    ["Invoicing software from an accredited provider, set up with you", "Your customers and products loaded in", "Training for you and your staff, and help with your first real invoices"],
    "e.g. We have 4 staff and about 60 customers. Our invoices are in Excel, and a big customer wants electronic ones.");
  XOLUTIONS["tax-care"] = TAX("Monthly Support", "taxCare", "as soon as you're set up",
    ["Your invoices checked every month, and rejected ones fixed", "Records tidy and ready for whoever files your returns", "A reminder before each due date"],
    "e.g. We already use Zoho Books, but some invoices get rejected and nobody has time to chase them.", "Starts");

  // Budget Plus: one page (/start/budget/), the plan comes from ?plan=
  const BUDGET_INCLUDES = {
    personal: ["My money plan: your own split of every ₦aira, built from your pay, rent, family and debts, and put into your budget in one tap",
      "A step-by-step order to build your emergency fund, clear costly debt and save for rent and school fees",
      "A monthly check-in from a Xolve person on WhatsApp or email, with one thing to fix next month",
      "Help by WhatsApp or email within 1 working day"],
    business: ["Business money plan: profit, owner's pay, tax and running costs split from your sales and margin, put into your budget in one tap",
      "Tax set-aside: how much VAT and income tax to put away each month, so nothing surprises you",
      "A monthly one-page business report from the Xolve team you can show your bank or partners",
      "Everything in Personal Plus for your own money", "20% off a Xolve Financial Model or Ledger Terminal"],
    pro: ["Everything in Business Plus", "A 12-month Financial Model built from your budget: sales, costs, profit and cash, ready for a bank",
      "Your model updated once a year with your real figures", "A walkthrough of the model with a Xolve analyst"],
    growth: ["Everything in Pro Starter", "Your Financial Model updated every quarter with your real figures",
      "A 45-minute review call every quarter: prices, cash and next steps", "Up to 3 businesses or branches"],
    premier: ["Everything in Pro Growth", "A detailed 3-year model: profit and loss, cash flow and balance sheet, with best, expected and tough cases",
      "Updated every month, with a monthly review call", "A loan or investor pack when you need one", "Up to 5 businesses, and same-day replies"],
  };
  const BUDGET = (title, price, inc, example) => ({
    service: "Budget " + title, price, title, plan: true, delivery: "the day your payment arrives",
    includes: inc, ask: "Anything we should know? (optional)", example,
    tab: "Upgrade", button: "Send me the payment details", deliveryLabel: "Starts",
    foot: "Pay monthly, or yearly for less. We'll send you payment details; your plan switches on as soon as your payment arrives. Cancel any time: it simply stays on until the end of what you paid for."
      + (/Pro/.test(title) ? " On yearly plans your Financial Model starts straight away; on monthly plans it's built after your third payment." : ""),
  });
  XOLUTIONS["budget-personal-plus"] = BUDGET("Personal Plus", "budgetPersonal", BUDGET_INCLUDES.personal, "e.g. I want to save for rent and clear a loan-app debt.");
  XOLUTIONS["budget-business-plus"] = BUDGET("Business Plus", "budgetBusiness", BUDGET_INCLUDES.business, "e.g. I run a provisions shop and never know what's really profit.");
  XOLUTIONS["budget-business-pro"] = BUDGET("Business Pro Starter", "budgetPro", BUDGET_INCLUDES.pro, "e.g. I need a forecast to show my bank for a ₦2 million loan.");
  XOLUTIONS["budget-business-pro"].service = "Budget Business Pro";
  XOLUTIONS["budget-business-pro-growth"] = BUDGET("Business Pro Growth", "budgetProGrowth", BUDGET_INCLUDES.growth, "e.g. We have two branches and want to plan cash for an expansion.");
  XOLUTIONS["budget-business-pro-premier"] = BUDGET("Business Pro Premier", "budgetProPremier", BUDGET_INCLUDES.premier, "e.g. We're raising money from investors next year and need a full 3-year model.");

  // Invoice Plus is paid online in Nigeria; from elsewhere (or if online payment is off) it's asked for here.
  XOLUTIONS["budget-invoice-plus"] = { ...BUDGET("Invoice Plus", "invoicePlus", ["As many invoices as you like, every month", "Your own colour, and no “Made with Xolve” line", "A sales summary: what came in each month, and who buys the most", "Included free with Business Plus and Business Pro"], "e.g. I send about 20 invoices a month."), service: "Invoice Plus" };

  // A brand applying to join Xolve (/partners/): same box, no price, and it asks for the brand's name.
  XOLUTIONS.partner = {
    service: "Partnership", title: "Partner application", partner: true, head: "Free to apply", delivery: "about 2 minutes", deliveryLabel: "Takes",
    includes: ["Tell us about your brand in a few lines", "We talk, and see if we're a good fit", "We agree how it works in writing, before anything is announced"],
    ask: "Tell us about your brand, and what you'd like us to build together",
    example: "e.g. We make leather bags by hand and sell on Instagram. We'd like to grow online with Xolve behind us.",
    tab: "Apply", button: "Send my application",
    foot: "Applying doesn't commit you or Xolve to anything. We use what you send only to consider your application and reply to you. Please don't send passwords or bank details.",
  };

  const box = document.getElementById("order");
  if (!box) return;
  const params = new URLSearchParams(location.search);
  const key = params.has("care") ? "care"
    : box.dataset.xolution === "budget" ? "budget-" + (/^(invoice-plus|personal-plus|business-plus|business-pro|business-pro-growth|business-pro-premier)$/.test(params.get("plan") || "") ? params.get("plan") : "personal-plus")
    : box.dataset.xolution === "tax" ? "tax-" + (/^(check|setup|care)$/.test(params.get("plan") || "") ? params.get("plan") : "check")
    : box.dataset.xolution;
  const X = XOLUTIONS[key];
  if (!X) return;
  const more = document.getElementById("more");
  const DRAFT = `xolve-order-${key}-v1`;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  box.innerHTML = `
    <div class="obox__top">
      <div class="obox__price">
        <p class="obox__label">${esc(X.title)}</p>
        <p class="obox__from">${X.head ? esc(X.head) : `<span data-price="${X.price}"${X.plan ? " data-plain" : ""}>&nbsp;</span>`}</p>
        <p class="obox__meta">${esc(X.deliveryLabel || "Delivery")}: ${esc(X.delivery)}</p>
      </div>
      <ul class="obox__incl">${X.includes.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>
    </div>

    <div class="obox__tabs" role="tablist" aria-label="How would you like to start?">
      <button type="button" class="otab is-on" role="tab" aria-selected="true" data-mode="quote">${esc(X.tab || "Get a free quote")}</button>
      <button type="button" class="otab" role="tab" aria-selected="false" data-mode="call">Talk to a person</button>
    </div>

    <form class="oform" id="quoteForm" novalidate data-mode-panel="quote">
      <label class="ofield ofield--big">${esc(X.ask)}
        <textarea name="summary" rows="4" maxlength="4000" placeholder="" data-example></textarea>
        <span class="ohelp">Your own words are perfect. No technical terms needed.</span>
      </label>
      <div id="oAi" hidden></div>
      ${X.partner ? `<div class="ofield">What do you have in mind?
        <div class="ochips ochips--even" role="radiogroup" aria-label="What do you have in mind?">
          ${["Join the Xolve family", "Work on projects together", "Send each other customers", "Not sure yet"].map((v, i) => `<label class="ochip"><input type="radio" name="fit" value="${v}"${i ? "" : " checked"}><span>${v}</span></label>`).join("")}
        </div>
      </div>` : ""}
      <div class="ogrid">
        ${X.partner ? `<label class="ofield">Brand or business name
          <input name="brand" autocomplete="organization" maxlength="100">
        </label>
        <label class="ofield">Website or social page
          <input name="link" maxlength="200" placeholder="Optional, e.g. @yourbrand">
        </label>` : ""}
        <label class="ofield">Your name
          <input name="name" autocomplete="name" maxlength="100">
        </label>
        <label class="ofield">Email
          <input name="email" type="email" autocomplete="email" maxlength="254" placeholder="you@example.com">
        </label>
        <label class="ofield">Phone or WhatsApp
          <input name="phone" type="tel" autocomplete="tel" maxlength="40" placeholder="Optional if you gave an email">
        </label>
        <div class="ofield">How should we reach you?
          <div class="ochips" role="radiogroup" aria-label="How should we reach you?">
            <label class="ochip"><input type="radio" name="contactBy" value="email" checked><span>Email</span></label>
            <label class="ochip"><input type="radio" name="contactBy" value="whatsapp"><span>WhatsApp</span></label>
            <label class="ochip"><input type="radio" name="contactBy" value="call"><span>Phone call</span></label>
          </div>
        </div>
      </div>
      <div class="omore" ${more ? "" : "hidden"}>
        <button type="button" class="omore__btn" aria-expanded="false" aria-controls="more">
          <span aria-hidden="true">+</span> Add more details <span class="omore__opt">(optional)</span>
        </button>
        <p class="ohelp">Only if you want to. We'll ask anything we need on a short call.</p>
      </div>
      <div class="omore__slot"></div>
      <input class="ohp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
      <p class="oerr" role="alert" hidden></p>
      <button class="btn btn--neon obtn" type="submit">${esc(X.button || "Send my request")} <span aria-hidden="true">→</span></button>
      <p class="onote">${X.plan ? "Nothing to pay until you see the payment details." : "Free, with no obligation."} We reply ${REPLY} (Monday to Friday).</p>
    </form>

    <form class="oform" id="callForm" novalidate data-mode-panel="call" hidden>
      <p class="olead">Leave your number and we'll call or WhatsApp you. Ask us anything; we'll help you decide what you need.</p>
      <div class="ogrid">
        <label class="ofield">Your name
          <input name="name" autocomplete="name" maxlength="100">
        </label>
        <label class="ofield">Phone or WhatsApp
          <input name="phone" type="tel" autocomplete="tel" maxlength="40">
        </label>
        <label class="ofield">Email <span class="ohelp ohelp--inline">optional</span>
          <input name="email" type="email" autocomplete="email" maxlength="254">
        </label>
        <div class="ofield">Best time to reach you
          <div class="ochips" role="radiogroup" aria-label="Best time to reach you">
            <label class="ochip"><input type="radio" name="when" value="Morning" checked><span>Morning</span></label>
            <label class="ochip"><input type="radio" name="when" value="Afternoon"><span>Afternoon</span></label>
            <label class="ochip"><input type="radio" name="when" value="Evening"><span>Evening</span></label>
          </div>
        </div>
      </div>
      <label class="ofield">What's it about? <span class="ohelp ohelp--inline">optional</span>
        <input name="summary" maxlength="500" placeholder="A few words is plenty">
      </label>
      <div class="ochips ochips--via" role="radiogroup" aria-label="Call or WhatsApp?">
        <label class="ochip"><input type="radio" name="contactBy" value="call" checked><span>Call me</span></label>
        <label class="ochip"><input type="radio" name="contactBy" value="whatsapp"><span>WhatsApp me</span></label>
      </div>
      <input class="ohp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
      <p class="oerr" role="alert" hidden></p>
      <button class="btn btn--neon obtn" type="submit">Request a call-back <span aria-hidden="true">→</span></button>
      <p class="onote">We'll be in touch ${REPLY} (Monday to Friday).</p>
    </form>

    <div class="odone" id="orderDone" hidden tabindex="-1">
      <p class="odone__tick" aria-hidden="true">✓</p>
      <h2 class="odone__title">${X.partner ? "Application sent" : "Request sent"}. Thank you!</h2>
      <p class="odone__ref">Your reference: <b id="doneRef"></b></p>
      <p class="odone__next" id="doneNext"></p>
      <button type="button" class="btn btn--outline" id="doneAgain">Send another ${X.partner ? "application" : "request"}</button>
    </div>

    <p class="ofoot">${X.foot ? esc(X.foot) : `*Starting price for a simple ${esc(X.title.toLowerCase())} project. Your exact quote depends on what you need, and you'll see and agree it before any work begins. Asking is free.`}
      ${X.naira || X.partner ? "" : `<span data-offer-note hidden>Launch offer prices are for a limited time. </span>Prices in <select class="ocur" data-currency-pick aria-label="Currency"></select>`}</p>
  `;

  const quote = box.querySelector("#quoteForm");
  const call = box.querySelector("#callForm");
  const done = box.querySelector("#orderDone");
  const moreBtn = box.querySelector(".omore__btn");

  // Figures handed over from the Budget Planner (/budget/ → "Send my figures to Xolve").
  // Kept in this browser only; attached to the request only if the box stays ticked.
  let budgetBrief = null;
  const HAND = key === "finance" ? { store: "xolve-budget-brief", hash: /#brief=([A-Za-z0-9_-]+)/ }
    : /^tax-/.test(key) ? { store: "xolve-tax-brief", hash: /#tax=([A-Za-z0-9_-]+)/ } : null;
  if (HAND) {
    // The Windows / Mac apps can't share this browser's storage, so they pass the summary in the
    // address after "#" (never sent to any server). Move it into storage and tidy the address.
    const m = HAND.hash.exec(location.hash);
    if (m) {
      try {
        const bin = atob(m[1].replace(/-/g, "+").replace(/_/g, "/"));
        const json = new TextDecoder().decode(Uint8Array.from(bin, (ch) => ch.charCodeAt(0)));
        const b = JSON.parse(json);
        if (b && typeof b.text === "string" && b.text.length < 20000) localStorage.setItem(HAND.store, JSON.stringify(b));
      } catch (e) { /* not a valid summary */ }
      history.replaceState(null, "", location.pathname + location.search + "#order");
    }
    try {
      const b = JSON.parse(localStorage.getItem(HAND.store) || "null");
      if (b && b.text && Date.now() - Date.parse(b.made) < 30 * 864e5) budgetBrief = b;
    } catch (e) { /* storage blocked */ }
  }
  if (budgetBrief) {
    const wrap = document.createElement("div");
    wrap.className = "obudget";
    wrap.innerHTML = `
      <label class="obudget__chk"><input type="checkbox" id="budgetFigs" checked> Attach my ${budgetBrief.source === "tax" ? "sales figures from the e-invoicing page" : "figures from the Xolve Budget Planner"}</label>
      <details><summary>See exactly what will be sent</summary><pre>${esc(budgetBrief.text)}</pre></details>
      <button type="button" class="obudget__x">Remove them from this browser</button>`;
    box.querySelector(".omore").before(wrap);
    wrap.querySelector(".obudget__x").addEventListener("click", () => {
      try { localStorage.removeItem(HAND.store); } catch (e) { /* storage blocked */ }
      budgetBrief = null; wrap.remove();
    });
    const sum = quote.elements.summary;
    if (!sum.value.trim() && key === "finance") sum.value = budgetBrief.source === "tax"
      ? "I'm getting my invoices and tax in order, and would like a Financial Model built from my real sales. It's for: "
      : "I've been using the Xolve Budget Planner and would like a full Financial Model built from my figures. It's for: ";
    const ff = document.getElementById("financeForm");
    const fmt = (n) => ({ NGN: "₦", USD: "$", GBP: "£", EUR: "€" }[budgetBrief.currency] || budgetBrief.currency + " ") + Math.round(n).toLocaleString("en-US");
    if (ff) [["revenue", budgetBrief.revenue], ["costs", budgetBrief.costs]].forEach(([n, v]) => {
      const el = ff.elements[n];
      if (el && !el.value && v) { el.value = fmt(v); el.dispatchEvent(new Event("input", { bubbles: true })); }
    });
  }

  if (X.plan) {
    let acct = null;
    const m = /#acct=([A-Za-z0-9_-]+)/.exec(location.hash);
    if (m) {
      try {
        const bin = atob(m[1].replace(/-/g, "+").replace(/_/g, "/"));
        acct = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (ch) => ch.charCodeAt(0))));
      } catch (e) { /* not valid */ }
      history.replaceState(null, "", location.pathname + location.search + "#order");
    }
    if (!acct) { try { acct = JSON.parse(localStorage.getItem("xolve-budget-account") || "null"); } catch (e) { /* storage blocked */ } }
    const yearly = params.get("billing") === "year";
    const sum = quote.elements.summary;
    const user = acct && /^[a-z0-9_.]{3,30}$/i.test(acct.username || "") ? acct.username : "";
    sum.value = `Please switch my Xolve Budget account${user ? " @" + user : ""} to ${X.title}, paid ${yearly ? "yearly" : "monthly"}.\n`;
    if (acct) [["name", acct.name], ["email", acct.email], ["phone", acct.phone]].forEach(([n, v]) => {
      if (v && typeof v === "string" && !quote.elements[n].value) quote.elements[n].value = v.slice(0, 200);
    });
    if (!user) {
      const tip = document.createElement("p");
      tip.className = "ohelp";
      tip.innerHTML = 'Add your Xolve Budget <b>@username</b> above so we upgrade the right account. You\'ll find it in the planner under Settings.';
      sum.closest("label").after(tip);
    }
  }

  if (window.XolveAI && !X.plan) XolveAI.wordHelp(box.querySelector("#oAi"), quote.elements.summary, `Service: ${X.service}${X.pack ? ", " + X.pack : ""}`);

  // put the optional questions inside the quote form, folded
  if (more) {
    box.querySelector(".omore__slot").appendChild(more);
    more.open = false;
    moreBtn.addEventListener("click", () => {
      more.open = !more.open;
      moreBtn.setAttribute("aria-expanded", String(more.open));
      moreBtn.querySelector("span").textContent = more.open ? "−" : "+";
      if (more.open) more.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    more.addEventListener("toggle", () => {
      moreBtn.setAttribute("aria-expanded", String(more.open));
      moreBtn.querySelector("span").textContent = more.open ? "−" : "+";
    });
  }

  // currency-aware example text and prices
  const P = window.XolvePricing;
  const paintExample = () => {
    const c = (P && P.currency) || "USD";
    box.querySelector("[data-example]").placeholder = X.example.replace("{money}", MONEY[c] || MONEY.USD);
  };
  paintExample();
  if (P) {
    if (box.querySelector(".ocur")) box.querySelector(".ocur").innerHTML = ["NGN", "USD", "GBP", "EUR"].map((c) => `<option value="${c}">${{ NGN: "Naira (₦)", USD: "US dollars ($)", GBP: "Pounds (£)", EUR: "Euros (€)" }[c]}</option>`).join("");
    P.ready.then(() => { P.paint(box); paintExample(); });
    P.onChange(paintExample);
  }

  // tabs
  const setMode = (mode) => {
    box.querySelectorAll(".otab").forEach((t) => { const on = t.dataset.mode === mode; t.classList.toggle("is-on", on); t.setAttribute("aria-selected", String(on)); });
    quote.hidden = mode !== "quote";
    call.hidden = mode !== "call";
  };
  box.querySelectorAll(".otab").forEach((t) => t.addEventListener("click", () => setMode(t.dataset.mode)));
  if (params.get("mode") === "call") setMode("call");

  // drafts: keep what people typed if they leave and come back
  const store = {
    get() { try { return JSON.parse(localStorage.getItem(DRAFT) || "null"); } catch (e) { return null; } },
    set(v) { try { localStorage.setItem(DRAFT, JSON.stringify(v)); } catch (e) { /* storage blocked */ } },
    clear() { try { localStorage.removeItem(DRAFT); } catch (e) { /* storage blocked */ } },
  };
  const fieldsOf = (f) => [...f.elements].filter((el) => el.name && el.name !== "website");
  const draft = store.get() || {};
  [quote, call].forEach((f) => fieldsOf(f).forEach((el) => {
    const v = (draft[f.id] || {})[el.name];
    if (v == null) return;
    if (el.type === "radio") el.checked = el.value === v; else el.value = v;
  }));
  let t;
  box.addEventListener("input", () => {
    clearTimeout(t);
    t = setTimeout(() => {
      const d = {};
      [quote, call].forEach((f) => { d[f.id] = {}; fieldsOf(f).forEach((el) => { if (el.type !== "radio" || el.checked) d[f.id][el.name] = el.value; }); });
      store.set(d);
    }, 300);
  });

  // validation, in plain words
  const val = (f, n) => (f.elements[n] ? String(f.elements[n].value || "").trim() : "");
  const emailOk = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
  const phoneOk = (s) => (s.match(/\d/g) || []).length >= 7;
  function check(f, isCall) {
    const bad = [];
    const mark = (n, on) => f.elements[n] && f.elements[n].setAttribute("aria-invalid", String(on));
    ["name", "email", "phone", "summary", "brand"].forEach((n) => mark(n, false));
    if (!isCall && val(f, "summary").length < 3) { bad.push(X.partner ? "a few words about your brand" : "a few words about what you need"); mark("summary", true); }
    if (!isCall && X.partner && !val(f, "brand")) { bad.push("your brand's name"); mark("brand", true); }
    if (!val(f, "name")) { bad.push("your name"); mark("name", true); }
    const email = val(f, "email"), phone = val(f, "phone");
    if (isCall) {
      if (!phoneOk(phone)) { bad.push("a phone or WhatsApp number we can reach you on"); mark("phone", true); }
      if (email && !emailOk(email)) { bad.push("a valid email (or leave it empty)"); mark("email", true); }
    } else {
      if (!email && !phone) { bad.push("an email or a phone number so we can reply"); mark("email", true); mark("phone", true); }
      if (email && !emailOk(email)) { bad.push("a valid email address"); mark("email", true); }
      if (phone && !phoneOk(phone)) { bad.push("a valid phone number"); mark("phone", true); }
      const by = (f.querySelector("input[name=contactBy]:checked") || {}).value;
      if (by === "email" && !email && phone) f.querySelector("input[name=contactBy][value=whatsapp]").checked = true;
    }
    return bad;
  }

  // the optional extra answers, as readable text
  function extras() {
    const parts = X.pack ? [`Package: ${X.pack}`] : [];
    if (X.partner) parts.push([`Brand: ${val(quote, "brand")}`, val(quote, "link") && `Find them at: ${val(quote, "link")}`, `In mind: ${(quote.querySelector("input[name=fit]:checked") || {}).value || "Not sure yet"}`].filter(Boolean).join("\n"));
    const tick = document.getElementById("budgetFigs");
    if (budgetBrief && tick && tick.checked) parts.push(budgetBrief.text);
    if (more && window.XolveBrief) {
      const text = window.XolveBrief.text();
      if (text) parts.push(text);
    }
    return parts.join("\n\n");
  }

  async function send(f, isCall) {
    const err = f.querySelector(".oerr");
    const btn = f.querySelector(".obtn");
    const bad = check(f, isCall);
    if (bad.length) {
      err.textContent = `Please add ${bad.length > 1 ? bad.slice(0, -1).join(", ") + " and " + bad[bad.length - 1] : bad[0]}.`;
      err.hidden = false;
      (f.querySelector("[aria-invalid=true]") || f).focus();
      return;
    }
    err.hidden = true;
    const by = (f.querySelector("input[name=contactBy]:checked") || {}).value || "email";
    const when = (f.querySelector("input[name=when]:checked") || {}).value || "";
    const summary = isCall ? [X.pack ? `About: ${X.pack}` : "", val(f, "summary"), when ? `Best time: ${when}` : ""].filter(Boolean).join("\n") : val(f, "summary");
    const payload = {
      kind: isCall ? "callback" : "order",
      service: X.service,
      name: val(f, "name"),
      email: val(f, "email"),
      phone: val(f, "phone"),
      contactBy: by,
      summary,
      details: isCall ? "" : extras(),
      country: (P && P.country) || "",
      currency: (P && P.currency) || "",
      priceShown: P && X.price ? P.label(X.price) : "",
      website: val(f, "website"),
    };
    btn.disabled = true;
    const label = btn.innerHTML;
    btn.textContent = "Sending…";
    try {
      const r = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const data = await r.json().catch(() => ({}));
      if (!r.ok || !data.ok) {
        const msgs = data.errors ? Object.values(data.errors) : [data.error || `The server answered ${r.status}.`];
        throw new Error(msgs.join(" "));
      }
      store.clear();
      if (budgetBrief) { try { localStorage.removeItem(HAND.store); } catch (e) { /* storage blocked */ } }
      box.querySelector("#doneRef").textContent = data.reference || "";
      const how = by === "whatsapp" ? "on WhatsApp" : by === "call" ? "by phone" : "by email";
      box.querySelector("#doneNext").textContent =
        `We'll get back to you ${data.responseTime || REPLY} (Monday to Friday), ${how}.` +
        (payload.email ? ` We've also sent a confirmation to ${payload.email}. If you can't find it, check your spam folder.` : "");
      quote.hidden = true; call.hidden = true;
      box.querySelector(".obox__tabs").hidden = true;
      done.hidden = false;
      done.focus();
      done.scrollIntoView({ behavior: "smooth", block: "center" });
      if (window.gtag) window.gtag("event", "generate_lead", { xolution: X.service });
    } catch (e) {
      const body = `${payload.kind === "callback" ? "Please call me back" : "My request"} (${X.service})\n\nName: ${payload.name}\nEmail: ${payload.email}\nPhone: ${payload.phone}\n\n${payload.summary}${payload.details ? "\n\n" + payload.details : ""}`;
      err.innerHTML = `Sorry, we couldn't send that just now (${esc(e.message || "connection problem")}). Your answers are saved. ` +
        `Please try again, or <a class="link" href="mailto:${EMAIL}?subject=${encodeURIComponent(X.service + " request")}&body=${encodeURIComponent(body.slice(0, 1800))}">email us instead</a>.`;
      err.hidden = false;
    } finally {
      btn.disabled = false;
      btn.innerHTML = label;
    }
  }

  quote.addEventListener("submit", (e) => { e.preventDefault(); send(quote, false); });
  call.addEventListener("submit", (e) => { e.preventDefault(); send(call, true); });
  box.querySelector("#doneAgain").addEventListener("click", () => {
    done.hidden = true;
    box.querySelector(".obox__tabs").hidden = false;
    [quote, call].forEach((f) => f.reset());
    setMode("quote");
  });
})();
