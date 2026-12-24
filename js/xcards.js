/* Xolve — cards that slide in as you scroll.
   Scrolling down, cards glide in from left to right; scrolling back up, from right to left.
   A card moves once as it comes into view. It only gets ready to move again after it has been left
   well behind (more than half a screen away), so scrolling a little up and down never replays it.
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
  css.textContent = "html,body{overflow-x:clip}.xc-wait{opacity:0!important;transition:none!important}@media print{.xc-wait{opacity:1!important}}";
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
    const far = window.innerWidth < 640 ? 28 : 44;
    // offset 0 matters: a lone keyframe without it is read as the END, and the card fades out instead of in.
    // "translate" (not "transform") leaves the cards' own hover and step movements alone.
    el.animate([{ offset: 0, opacity: 0, translate: `${fromLeft ? -far : far}px 0` }, { offset: 1, translate: "0 0" }],
      { duration: 700, delay: Math.min(order, 4) * 70, easing: "cubic-bezier(.16,1,.3,1)", fill: "backwards" });
    if (s.once) { io.unobserve(el); away.unobserve(el); }
  }

  const io = new IntersectionObserver((entries) => {
    const ready = [];
    entries.forEach((en) => {
      const el = en.target, s = state.get(el);
      if (en.isIntersecting && !s.shown && en.intersectionRect.height >= Math.min(40, en.boundingClientRect.height * 0.1)) ready.push([el, en.boundingClientRect]);
    });
    // Left to right going down, right to left going up, one after another.
    ready.sort((a, b) => (Math.abs(a[1].top - b[1].top) > 8 ? a[1].top - b[1].top : a[1].left - b[1].left));
    if (!down) ready.reverse();
    ready.forEach(([el], i) => slideIn(el, i));
  }, { threshold: [0, 0.02, 0.05, 0.1, 0.2] });

  // Left well behind: get ready to slide in again, from the other side if they come back.
  const away = new IntersectionObserver((entries) => entries.forEach((en) => {
    const el = en.target, s = state.get(el);
    if (en.isIntersecting || !s.shown || s.once || el.contains(document.activeElement)) return;
    // A showcase card that only slid out sideways stays ready, so the row never blinks as it moves along.
    const r = en.boundingClientRect, h = window.innerHeight;
    if (r.bottom > -0.6 * h && r.top < 1.6 * h) return;
    s.shown = false; el.classList.add("xc-wait");
  }), { rootMargin: "60% 100% 60% 100%" });

  function watch(el, once) {
    if (state.has(el)) return;
    state.set(el, { shown: false, once: once || !!el.querySelector("input, textarea, select") });
    el.classList.add("xc-wait");
    io.observe(el); away.observe(el);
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
      all.forEach((x) => { if (state.has(x)) { io.unobserve(x); away.unobserve(x); state.get(x).shown = true; x.classList.remove("xc-wait"); } });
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
