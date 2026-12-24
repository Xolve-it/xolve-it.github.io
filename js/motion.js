/* Xolve — even rows and gentle movement, on every page. Loaded in the <head>, right after nav.js.

   1. Even rows: a row of cards never ends lopsided. It picks a number of columns that fills every row; when
      that can't be done, the last row sits in the middle. Small cards in one group are all the same height.
   2. Movement that says what happened:
        - something that appears opens up, something that goes away folds shut (the `hidden` attribute)
        - pop-ups grow or shrink to fit, and a new screen inside one slides in
        - XMotion.before() / after(): when a page redraws itself, what stayed glides to its new place, what's new
          fades in, and what was removed fades out
   Everything still works with "reduce motion" on: things are simply there, with no movement. */
(() => {
  "use strict";
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
  const can = () => !calm.matches && !!Element.prototype.animate;
  const EASE = "cubic-bezier(.22, .8, .3, 1)";
  let touched = false; // nothing here moves until the visitor does something: pages still load quietly
  ["pointerdown", "keydown"].forEach((t) => document.addEventListener(t, () => { touched = true; }, { capture: true, passive: true }));

  // ---------- 1. even rows ----------
  const EVEN = ".bgoals, .btasks, .bgrid, .bhero, .bperks, .bplusx__list, .ivsteps, .gp__grid, .plans, .evenrow";
  const SAME_HEIGHT = ".bgoals, .btasks, .bplusx__list, .gp__grid, .bperks";
  const seen = new WeakMap(); // grid -> last width it was laid out for

  function evenOne(g) {
    const kids = [...g.children].filter((k) => !k.classList.contains("mo-ghost"));
    g.style.gridTemplateColumns = "";
    kids.forEach((k) => { if (k._even) { k.style.gridColumn = ""; k.style.minHeight = ""; k._even = 0; } });
    if (!g.offsetWidth) return;
    seen.set(g, g.offsetWidth);
    const cs = getComputedStyle(g);
    if (cs.display !== "grid") return;
    const items = kids.filter((k) => k.offsetWidth);
    const spans = items.map((k) => { const s = getComputedStyle(k); return s.gridColumnEnd === "-1" ? "full" : s.gridColumnStart === "auto" && s.gridColumnEnd === "auto" ? "" : "own"; });
    if (spans.includes("own")) return;
    const small = items.filter((_, i) => !spans[i]), n = small.length;
    const fit = cs.gridTemplateColumns.split(" ").filter((t) => parseFloat(t) > 0).length;
    if (fit > 1 && n > 0) {
      const count = g.matches(".bgoals") ? items.length : n; // goals open to a full row: keep the same columns while they do
      const most = Math.min(fit, Math.max(count, 1));
      let c = most, best = -1;
      for (let t = most; t >= Math.max(2, Math.ceil(most * 0.6)); t--) {
        const left = count % t, score = left ? left / t : 1;
        if (score > best + 0.001) { best = score; c = t; }
      }
      const over = n % c;
      if (!over) { if (c !== fit) g.style.gridTemplateColumns = `repeat(${c}, minmax(0, 1fr))`; }
      else {
        g.style.gridTemplateColumns = `repeat(${c * 2}, minmax(0, 1fr))`;
        small.forEach((k, i) => { k.style.gridColumn = i === n - over ? `${c - over + 1} / span 2` : "span 2"; k._even = 1; });
      }
    }
    if (fit > 1 && n > 1 && g.matches(SAME_HEIGHT)) {
      const h = Math.max(...small.map((k) => k.getBoundingClientRect().height));
      small.forEach((k) => { k.style.minHeight = Math.ceil(h) + "px"; k._even = 1; });
    }
  }
  const sized = "ResizeObserver" in window ? new ResizeObserver((list) => list.forEach((e) => {
    if (e.target.offsetWidth !== seen.get(e.target)) evenOne(e.target);
  })) : null;
  function even(root) {
    const all = [...root.querySelectorAll(EVEN)]; if (root.matches && root.matches(EVEN)) all.push(root);
    all.forEach((g) => { evenOne(g); if (sized) sized.observe(g); });
  }

  // ---------- 2. opening up and folding shut ----------
  const SHUT = { height: "0px", paddingTop: "0px", paddingBottom: "0px", marginTop: "0px", marginBottom: "0px", borderTopWidth: "0px", borderBottomWidth: "0px", opacity: 0 };
  const floats = (el) => /fixed|absolute/.test(getComputedStyle(el).position);
  function openShape(el) {
    const s = getComputedStyle(el), o = { opacity: s.opacity };
    ["height", "paddingTop", "paddingBottom", "marginTop", "marginBottom", "borderTopWidth", "borderBottomWidth"].forEach((k) => { o[k] = s[k]; });
    return o;
  }
  function run(el, frames, ms) {
    const was = el.style.overflow; el.style.overflow = "clip";
    const a = el.animate(frames, { duration: ms, easing: EASE });
    const end = () => { el.style.overflow = was; };
    a.onfinish = end; a.oncancel = end;
    return a;
  }
  const foldable = (el) => /^(block|flex|grid|flow-root|list-item)$/.test(getComputedStyle(el).display);
  function appear(el) {
    if (!can() || !el.isConnected || !el.getClientRects().length) return;
    if (floats(el)) { el.animate([{ opacity: 0, translate: "0 14px" }, { opacity: 1, translate: "0 0" }], { duration: 240, easing: EASE }); return; }
    if (!foldable(el)) { el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220 }); return; }
    const open = openShape(el);
    run(el, [SHUT, open], Math.min(380, 220 + parseFloat(open.height) / 5));
  }
  // A picture of the element that can be animated away without anything else on the page noticing it.
  function ghostOf(el) {
    const g = el.cloneNode(true);
    [g, ...g.querySelectorAll("*")].forEach((n) => {
      [...n.attributes].forEach((a) => { if (/^(id|name|for|role|aria-live|autofocus|hidden)$/.test(a.name) && (a.name !== "hidden" || n === g) || /^data-/.test(a.name)) n.removeAttribute(a.name); });
    });
    g.classList.add("mo-ghost"); g.setAttribute("aria-hidden", "true"); g.inert = true; g.style.pointerEvents = "none";
    return g;
  }
  function vanish(el) { // el has just been hidden
    if (!can() || !el.parentElement || !el.parentElement.getClientRects().length) return;
    const g = ghostOf(el);
    if (el.classList.contains("xcalc")) g.classList.add("is-open");
    el.after(g);
    if (!g.getClientRects().length) { g.remove(); return; }
    const a = floats(g) ? g.animate([{ opacity: 1, translate: "0 0" }, { opacity: 0, translate: "0 14px" }], { duration: 200, easing: "ease-in", fill: "forwards" })
      : foldable(g) ? (g.style.overflow = "clip", g.animate([openShape(g), SHUT], { duration: 240, easing: EASE, fill: "forwards" }))
      : g.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, fill: "forwards" });
    const end = () => g.remove(); a.onfinish = end; a.oncancel = end; setTimeout(end, 600);
  }
  // Fade out something that is about to be taken off the page (call it just before removing it).
  function away(el) {
    if (!can() || !el.isConnected) return;
    const g = ghostOf(el); document.body.appendChild(g);
    const a = g.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, fill: "forwards" });
    const end = () => g.remove(); a.onfinish = end; setTimeout(end, 500);
  }
  // Slide a fresh page in: from the right going forward, from the left going back.
  function slide(root, forward) {
    if (!can()) return;
    [...root.children].slice(0, 14).forEach((k, i) => {
      if (floats(k)) return;
      k.animate([{ opacity: 0, translate: `${forward ? 40 : -40}px 0` }, { opacity: 1, translate: "0 0" }], { duration: 340, delay: i * 30, easing: EASE, fill: "backwards" });
    });
  }

  // ---------- 3. redraws: glide what stayed, fade what's new, fade out what left ----------
  const BLOCKS = ".bnew, .bsplitlead, .bpath, .bbig, .bthree, .bthree > button, .bsec, .btodo > li, .bcard2, .bnudge, .bgrp, .bstat, .btasks, .bok, .blist > li, .bgoal, .brow, .ivitem, .bhome__hi, .bhome__foot";
  function look(root) {
    const map = new Map(), times = {}, sy = window.scrollY;
    root.querySelectorAll(BLOCKS).forEach((el) => {
      const r = el.getBoundingClientRect(); if (!r.width || !r.height) return;
      const mark = el.querySelector(":scope > [data-edit], :scope [data-del], :scope [data-edit]");
      const head = el.dataset.goal || el.dataset.id || (mark && (mark.dataset.edit || mark.dataset.del)) || ((el.querySelector("h2, h3, h4, b") || {}).textContent || "").replace(/[\d.,₦$£€%]+/g, "").trim().slice(0, 40);
      const k0 = el.classList[0] + "|" + head; times[k0] = (times[k0] || 0) + 1;
      map.set(k0 + "|" + times[k0], { el, x: r.left, y: r.top + sy, w: r.width, h: r.height, bars: [...el.querySelectorAll('i[style*="width"]')].map((b) => b.style.width) });
    });
    return map;
  }
  const before = (root) => (can() && root ? { map: look(root), sy: window.scrollY } : null);
  function after(was, root) {
    if (!root) return;
    even(root);
    if (!was || !can()) return;
    const now = look(root), H = window.innerHeight, top = window.scrollY;
    const near = (o) => o.y < top + H * 1.6 && o.y + o.h > top - H * 0.6;
    const moved = new Map(); // element -> how far it has to travel
    const outer = (el, m) => { for (let p = el.parentElement; p && p !== root; p = p.parentElement) if (m.has(p)) return p; return null; };
    const fresh = new Set();
    now.forEach((n, k) => {
      const o = was.map.get(k), up = outer(n.el, moved), base = up ? moved.get(up) : { x: 0, y: 0 };
      for (let p = n.el.parentElement; p && p !== root; p = p.parentElement) if (fresh.has(p)) return;
      if (!o) { fresh.add(n.el); if (near(n)) n.el.animate([{ opacity: 0, translate: "0 10px", scale: ".98" }, { opacity: 1, translate: "0 0", scale: "1" }], { duration: 320, delay: 60, easing: EASE, fill: "backwards" }); return; }
      const d = { x: o.x - n.x, y: o.y - n.y }; moved.set(n.el, d);
      const x = d.x - base.x, y = d.y - base.y;
      const frames = [{ translate: `${x}px ${y}px` }, { translate: "0 0" }];
      if (n.w - o.w > 8 || n.h - o.h > 8) { // it got bigger: let it grow from its old size
        frames[0].clipPath = `inset(0 ${Math.max(0, n.w - o.w)}px ${Math.max(0, n.h - o.h)}px 0 round 14px)`; frames[1].clipPath = "inset(0 0 0 0 round 14px)";
      }
      if ((Math.abs(x) > 1 || Math.abs(y) > 1 || frames[0].clipPath) && (near(o) || near(n))) n.el.animate(frames, { duration: 340, easing: EASE });
      n.el.querySelectorAll('i[style*="width"]').forEach((b, i) => { const a = o.bars[i]; if (a && a !== b.style.width && !b._bar) { b._bar = 1; b.animate([{ width: a }, { width: b.style.width }], { duration: 480, easing: EASE }); } });
    });
    const gone = [...was.map].filter(([k, o]) => !now.has(k) && near(o) && !o.el.isConnected).map(([, o]) => o);
    gone.filter((o) => !gone.some((p) => p !== o && p.el.contains(o.el))).slice(0, 12).forEach((o) => {
      const g = ghostOf(o.el);
      Object.assign(g.style, { position: "absolute", left: o.x + "px", top: o.y + "px", width: o.w + "px", height: o.h + "px", margin: 0, zIndex: 2, overflow: "clip", boxSizing: "border-box", gridColumn: "auto" });
      document.body.appendChild(g);
      const a = g.animate([{ opacity: 1, scale: "1" }, { opacity: 0, scale: ".97" }], { duration: 200, easing: "ease-out", fill: "forwards" });
      const end = () => g.remove(); a.onfinish = end; setTimeout(end, 500);
    });
  }
  // Do something that moves the cards in `root`, and let them glide.
  function flip(root, change) { const w = before(root); change(); after(w, root); }

  // ---------- 4. watching the page ----------
  const GROW = "#ivItems, #planBody, #foundBackup, .txout"; // boxes that redraw what's inside: change height smoothly
  const heights = new WeakMap(), titles = new WeakMap(), growing = new WeakSet();
  const measure = "ResizeObserver" in window ? new ResizeObserver((l) => l.forEach((e) => heights.set(e.target, e.target.offsetHeight))) : null;
  function grow(el) {
    const from = heights.get(el), to = el.offsetHeight;
    if (measure) measure.observe(el);
    heights.set(el, to);
    if (!from || !to || Math.abs(from - to) < 5 || growing.has(el) || !can() || !touched) return;
    growing.add(el);
    const a = run(el, [{ height: from + "px" }, { height: to + "px" }], 260);
    const end = () => { growing.delete(el); }; a.addEventListener("finish", end); a.addEventListener("cancel", end);
  }
  function screen(dlg) { // a pop-up's contents changed
    const t = ((dlg.querySelector("#sheetTitle, h2") || {}).textContent || "").trim(), was = titles.get(dlg), page = dlg.firstElementChild;
    if (dlg.open && was !== undefined && was !== t && page && touched && !/\bbgo-/.test(page.className)) page.classList.add("bgo-next");
    if (dlg.open) titles.set(dlg, t);
  }
  const watcher = new MutationObserver((list) => {
    const added = new Set(), dialogs = new Set(), grown = new Set();
    list.forEach((m) => {
      const t = m.target;
      if (t.closest && t.closest("svg, .mo-ghost")) return;
      if (m.type === "attributes") {
        if (m.attributeName === "open") { if (t.tagName === "DIALOG") { if (t.open) { screen(t); even(t); if (measure) measure.observe(t); heights.set(t, 0); } else titles.delete(t); } return; }
        if (!touched || (m.oldValue === null) === !t.hidden) return; // set and unset again: nothing changed
        if (t.hidden) vanish(t); else { even(t); appear(t); }
      } else {
        m.addedNodes.forEach((n) => { if (n.nodeType === 1 && !n.classList.contains("mo-ghost")) added.add(n); });
        if (m.addedNodes.length && t.matches && t.matches("[data-amt], [data-price]") && touched && can()) t.animate([{ opacity: 0, translate: "0 .35em" }, { opacity: 1, translate: "0 0" }], { duration: 260, easing: EASE });
        const box = t.closest && t.closest(GROW); if (box) grown.add(box);
        if (t.tagName === "DIALOG") screen(t);
      }
      const d = t.closest && t.closest("dialog[open]"); if (d) dialogs.add(d);
    });
    added.forEach((n) => { if (n.isConnected) even(n); });
    added.forEach((n) => { const g = n.parentElement; if (g && g.matches(EVEN)) even(g); });
    grown.forEach(grow); dialogs.forEach(grow);
  });
  watcher.observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ["hidden", "open"], attributeOldValue: true });
  // The first layout uses the fallback font: settle the rows again once the real one is in.
  document.addEventListener("DOMContentLoaded", () => { even(document.body); document.querySelectorAll(GROW).forEach((el) => { heights.set(el, el.offsetHeight); if (measure) measure.observe(el); }); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (document.body) even(document.body); });

  window.XMotion = { even, flip, before, after, slide, away };
})();
