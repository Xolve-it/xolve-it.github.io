/* Xolve — cards that slide in as you scroll.
   Scrolling down, cards glide in from left to right; scrolling back up, from right to left.
   Cards in a sideways row (the Work showcase) come from whichever side they enter.
   Forms slide in once and then stay put, so nothing moves while someone is typing.
   Respects "reduce motion": then every card is simply there.

   Most pages: include the script and it finds the cards by itself, including ones added later.
   The Budget Planner redraws itself often, so it calls XCards.scan(el) only when the page changes. */
(() => {
  "use strict";
  const CARDS = [
    ".xol", ".xol-custom", ".vyx", ".pstep", ".scard", ".num", ".values li", ".founder", ".qform",  // home
    ".gc", ".pcard",                                                                               // AI Gigs
    ".plan", ".bcard", ".obox", ".step", ".xflow__s,.work__card",                                            // plans and order pages
  ].join(",");
  const APP_CARDS = ".bcard2, .bgrp, .btask, .bthree > button, .bstat, .btool, .bperk, .bcheck, .btodo > li, .bgate__why > li";

  const showAll = (root, sel) => root.querySelectorAll(sel).forEach((el) => el.classList.add("is-in"));
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (still || !("IntersectionObserver" in window) || !Element.prototype.animate) {
    window.XCards = { scan() {}, show() {} };
    showAll(document, CARDS);
    return;
  }

  const css = document.createElement("style");
  css.textContent = "html,body{overflow-x:clip}.xc-wait{opacity:0!important}@media print{.xc-wait{opacity:1!important}}";
  document.head.appendChild(css);

  // Which way is the page moving?
  let lastY = window.scrollY, down = true, sidewaysAt = -1e9;
  window.addEventListener("scroll", () => {
    const y = window.scrollY;
    if (Math.abs(y - lastY) > 2) { down = y > lastY; lastY = y; }
  }, { passive: true });
  document.addEventListener("scroll", (e) => {
    if (e.target !== document && e.target.classList && e.target.classList.contains("show__track")) sidewaysAt = performance.now();
  }, { passive: true, capture: true });

  const state = new WeakMap(); // element -> { shown, once }

  function slideIn(el, order) {
    const s = state.get(el);
    s.shown = true;
    el.classList.add("is-in");
    el.classList.remove("xc-wait");
    let fromLeft = down;
    if (performance.now() - sidewaysAt < 700 && el.closest(".show__track")) {
      const r = el.getBoundingClientRect();
      fromLeft = r.left + r.width / 2 < window.innerWidth / 2;
    }
    const far = window.innerWidth < 640 ? 42 : 76;
    el.animate([{ opacity: 0, transform: `translateX(${fromLeft ? -far : far}px)` }],
      { duration: 620, delay: Math.min(order, 5) * 80, easing: "cubic-bezier(.22,.8,.3,1)", fill: "backwards" });
    if (s.once) io.unobserve(el);
  }

  const io = new IntersectionObserver((entries) => {
    const ready = [];
    entries.forEach((en) => {
      const el = en.target, s = state.get(el);
      if (!en.isIntersecting) {
        // Out of sight: get ready to slide in again, from the other side if they come back up.
        if (s.shown && !s.once && !el.contains(document.activeElement)) { s.shown = false; el.classList.add("xc-wait"); }
        return;
      }
      if (!s.shown && en.intersectionRect.height >= Math.min(80, en.boundingClientRect.height * 0.18)) ready.push([el, en.boundingClientRect]);
    });
    // Left to right going down, right to left going up, one after another.
    ready.sort((a, b) => (Math.abs(a[1].top - b[1].top) > 8 ? a[1].top - b[1].top : a[1].left - b[1].left));
    if (!down) ready.reverse();
    ready.forEach(([el], i) => slideIn(el, i));
  }, { threshold: [0, 0.02, 0.05, 0.1, 0.2] });

  function watch(el, once) {
    if (state.has(el)) return;
    state.set(el, { shown: false, once: once || !!el.querySelector("input, textarea, select") });
    el.classList.add("xc-wait");
    io.observe(el);
  }

  // Tabbing into a card shows it at once.
  document.addEventListener("focusin", (e) => {
    const el = e.target.closest && e.target.closest(".xc-wait");
    if (el && state.has(el)) { state.get(el).shown = true; el.classList.add("is-in"); el.classList.remove("xc-wait"); }
  });

  // The planner: only cards below the fold wait; what's already on screen moves with the page itself.
  window.XCards = {
    scan(root) {
      const cards = [...root.querySelectorAll(APP_CARDS)].filter((el) => !el.parentElement.closest(APP_CARDS));
      const tops = cards.map((el) => el.getBoundingClientRect().top);
      cards.forEach((el, i) => { if (tops[i] > window.innerHeight) watch(el); });
    },
    // Put a card in place at once, with no movement (the walkthrough points at it).
    show(el) {
      const card = el.closest(APP_CARDS), all = [el, ...(card ? [card] : []), ...el.querySelectorAll(".xc-wait")];
      for (let p = el.parentElement; p; p = p.parentElement) if (state.has(p)) all.push(p);
      all.forEach((x) => { if (state.has(x)) { io.unobserve(x); state.get(x).shown = true; x.classList.remove("xc-wait"); } });
    },
  };
  if (document.body.classList.contains("budget-page")) return;

  const findAll = (root) => {
    if (root.matches && root.matches(CARDS)) watch(root);
    root.querySelectorAll(CARDS).forEach((el) => watch(el));
  };
  findAll(document.body);
  new MutationObserver((list) => list.forEach((m) => m.addedNodes.forEach((n) => { if (n.nodeType === 1) findAll(n); })))
    .observe(document.body, { childList: true, subtree: true });
})();
