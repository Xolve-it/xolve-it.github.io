/* Budget Plus page (/start/budget/): prices in the visitor's currency, monthly or yearly, and the chosen plan. */
(() => {
  const P = window.XolvePricing;
  const params = new URLSearchParams(location.search);
  const picked = params.get("plan") || "personal-plus";
  const radios = document.querySelectorAll('input[name="billing"]');
  if (params.get("billing") === "year") radios.forEach((r) => { r.checked = r.value === "year"; });
  const yearly = () => document.querySelector('input[name="billing"]:checked').value === "year";
  const SYM = { NGN: "₦", USD: "$", GBP: "£", EUR: "€" };
  const fmt = (n, c) => SYM[c] + Math.round(n).toLocaleString("en-US");

  function paint() {
    if (!P || !P.currency) return;
    const c = P.currency, y = yearly();
    document.querySelectorAll("[data-amt]").forEach((el) => {
      const key = el.dataset.amt;
      el.textContent = fmt(key === "0" ? 0 : P.amount(key, c, y), c);
      const per = el.parentElement.querySelector("[data-per]");
      if (per) per.textContent = y ? " a year" : " a month";
    });
    document.querySelectorAll("[data-save]").forEach((el) => {
      const m = P.amount(el.dataset.save, c), yr = P.amount(el.dataset.save, c, true);
      const save = m * 12 - yr;
      el.textContent = y ? (save > 0 ? `You save ${fmt(save, c)} on 12 monthly payments` : `${fmt(yr / 12, c)} a month, paid once a year`)
        : `or ${fmt(yr, c)} a year${save > 0 ? ` (save ${fmt(save, c)})` : ""}`;
    });
    document.querySelectorAll("[data-pick]").forEach((a) => {
      const plan = a.closest("[data-plan]").dataset.plan;
      a.href = `?plan=${plan}${y ? "&billing=year" : ""}#order`;
    });
    // keep the order box in step with monthly / yearly
    const sum = document.querySelector('#quoteForm textarea[name="summary"]');
    if (sum) sum.value = sum.value.replace(/paid (monthly|yearly)/, y ? "paid yearly" : "paid monthly");
    const price = document.querySelector(".obox__from [data-price]");
    if (price && P.amount(price.dataset.price, c)) price.textContent = fmt(P.amount(price.dataset.price, c, y), c) + (y ? "/year" : "/month");
  }
  document.querySelectorAll("[data-plan]").forEach((card) => card.classList.toggle("is-picked", card.dataset.plan === picked && params.has("plan")));
  radios.forEach((r) => r.addEventListener("change", paint));
  if (P) { P.ready.then(() => setTimeout(paint, 0)); P.onChange(() => setTimeout(paint, 0)); }
})();
