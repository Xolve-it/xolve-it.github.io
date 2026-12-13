/* Xolve — small page behaviours: mobile menu, active nav link,
   reveal-on-scroll, footer year and the "Xolve something else" email form. */
(() => {
  document.documentElement.classList.add("js");
  const EMAIL = "get.xolutions@gmail.com";

  /* ---------- footer year ---------- */
  const y = document.getElementById("year");
  if (y) y.textContent = new Date().getFullYear();

  /* ---------- mobile menu ---------- */
  const menuBtn = document.querySelector(".top__menu");
  const nav = document.getElementById("nav");
  if (menuBtn && nav) {
    const setOpen = (open) => {
      nav.classList.toggle("is-open", open);
      menuBtn.setAttribute("aria-expanded", String(open));
      menuBtn.setAttribute("aria-label", open ? "Close menu" : "Open menu");
    };
    menuBtn.addEventListener("click", () => setOpen(!nav.classList.contains("is-open")));
    nav.addEventListener("click", (e) => { if (e.target.closest("a")) setOpen(false); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") setOpen(false); });
  }

  /* ---------- highlight the nav link for the section in view ---------- */
  const links = nav ? [...nav.querySelectorAll('a[href^="#"]')] : [];
  const sections = links.map((a) => document.querySelector(a.getAttribute("href"))).filter(Boolean);
  if ("IntersectionObserver" in window && sections.length) {
    const spy = new IntersectionObserver(
      (entries) => entries.forEach((en) => {
        if (!en.isIntersecting) return;
        links.forEach((a) => a.classList.toggle("is-active", a.getAttribute("href") === "#" + en.target.id));
      }),
      { rootMargin: "-45% 0px -50% 0px" }
    );
    sections.forEach((s) => spy.observe(s));
  }

  /* ---------- reveal on scroll ---------- */
  const revealEls = document.querySelectorAll(".xol, .xol-custom, .step, .work__card, .values li, .founder, .qform");
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver(
      (entries) => entries.forEach((en) => {
        if (en.isIntersecting) { en.target.classList.add("is-in"); io.unobserve(en.target); }
      }),
      { rootMargin: "0px 0px -8% 0px" }
    );
    revealEls.forEach((el) => { el.classList.add("reveal"); io.observe(el); });
  }

  /* ---------- "Xolve something else": compose an email ---------- */
  const form = document.getElementById("quickForm");
  if (form) {
    const err = document.getElementById("quickError");
    // Sends straight to Xolve's inbox (same order API as the /start/ pages); no email app needed.
    const API = "https://jpcontact-api-1621e5.azurewebsites.net/api/order";
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = form.elements;
      const reach = f.email.value.trim();
      const isEmail = reach.includes("@");
      const reachOk = isEmail ? /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(reach) : (reach.match(/\d/g) || []).length >= 7;
      const missing = [];
      [[f.name, !!f.name.value.trim()], [f.email, reachOk], [f.problem, f.problem.value.trim().length >= 3]].forEach(([el, ok]) => {
        el.setAttribute("aria-invalid", String(!ok));
        if (!ok) missing.push(el);
      });
      if (missing.length) {
        err.textContent = "Please add your name, an email or WhatsApp number, and a few words about the problem.";
        err.hidden = false;
        missing[0].focus();
        return;
      }
      err.hidden = true;
      const btn = form.querySelector("button[type=submit]");
      const label = btn.innerHTML;
      btn.disabled = true; btn.textContent = "Sending…";
      const P = window.XolvePricing;
      try {
        const r = await fetch(API, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            kind: "order", service: "Not sure yet",
            name: f.name.value.trim(),
            email: isEmail ? reach : "", phone: isEmail ? "" : reach,
            contactBy: isEmail ? "email" : "whatsapp",
            summary: f.problem.value.trim(),
            country: (P && P.country) || "", currency: (P && P.currency) || "",
            website: f.website ? f.website.value : "",
          }),
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok || !d.ok) throw new Error(d.errors ? Object.values(d.errors).join(" ") : d.error || `the server answered ${r.status}`);
        form.innerHTML = `<h3>Sent. Thank you!</h3>
          <p class="qform__hint">Your reference: <b>${d.reference}</b>. We'll get back to you ${d.responseTime || "within 2 working days"} (Monday to Friday)${isEmail ? ", and we've emailed you a confirmation (check spam if you can't see it)" : " on WhatsApp"}.</p>`;
      } catch (ex) {
        err.innerHTML = `Sorry, we couldn't send that just now. Please try again, or email <a href="mailto:${EMAIL}">${EMAIL}</a>.`;
        err.hidden = false;
        btn.disabled = false; btn.innerHTML = label;
      }
    });
  }
})();
