/* Budget Plus page (/start/budget/): prices in the visitor's currency, monthly or yearly, and the chosen plan. */
(() => {
  const P = window.XolvePricing;
  const params = new URLSearchParams(location.search);
  const picked = params.get("plan") || "personal-plus";
  const radios = document.querySelectorAll('input[name="billing"]');
  if (params.get("billing") === "year") radios.forEach((r) => { r.checked = r.value === "year"; });
  const yearly = () => document.querySelector('input[name="billing"]:checked').value === "year";
  const SYM = { NGN: "₦", USD: "$", GBP: "£", EUR: "€" };

  function paint() {
    if (!P || !P.currency) return;
    const c = P.currency, y = yearly();
    document.querySelectorAll("[data-amt]").forEach((el) => {
      const key = el.dataset.amt;
      const m = key === "0" ? 0 : P.amount(key, c);
      el.textContent = SYM[c] + Math.round(y ? m * 10 : m).toLocaleString("en-US");
      const per = el.parentElement.querySelector("[data-per]");
      if (per) per.textContent = y ? " a year" : " a month";
    });
    document.querySelectorAll("[data-pick]").forEach((a) => {
      const plan = a.closest("[data-plan]").dataset.plan;
      a.href = `?plan=${plan}${y ? "&billing=year" : ""}#order`;
    });
    // keep the order box's wording in step with monthly / yearly
    const sum = document.querySelector('#quoteForm textarea[name="summary"]');
    if (sum) sum.value = sum.value.replace(/paid (monthly|yearly \(12 months for the price of 10\))/, y ? "paid yearly (12 months for the price of 10)" : "paid monthly");
  }
  document.querySelectorAll("[data-plan]").forEach((card) => card.classList.toggle("is-picked", card.dataset.plan === picked && params.has("plan")));
  radios.forEach((r) => r.addEventListener("change", paint));
  if (P) { P.ready.then(paint); P.onChange(paint); }
})();
