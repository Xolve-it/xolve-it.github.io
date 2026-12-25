/* =====================================================================
   XOLVE SHOWCASE: the moving strip of partner brands, clients and certifications (home page).
   The team manages the list in Xolve Ops → Website showcase. Nothing there = the section stays hidden,
   and if the list can't be reached it stays hidden too.
   A row that fits on the screen stands still in the middle; a longer one glides, like the skills strip.
   ===================================================================== */
(() => {
  const box = document.getElementById("showcase");
  if (!box) return;
  const API = "https://jpcontact-api-1621e5.azurewebsites.net/api/showcase";
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const ROWS = [["Partner", "Partner brand", "Partner brands"], ["Client", "Client", "Clients"], ["Certification", "Certification", "Certifications"]];
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };

  function card(i) {
    const li = el("li"), link = /^https?:\/\//.test(i.link || "");
    const a = el(link ? "a" : "span", "shw__i");
    if (link) { a.href = i.link; a.target = "_blank"; a.rel = "noopener"; }
    if (/^data:image\/(png|webp|jpeg);base64,/.test(i.logo || "")) {
      const img = el("img"); img.src = i.logo; img.alt = i.logoOnly ? i.name : ""; img.draggable = false; a.append(img);
    }
    if (!i.logoOnly || !i.logo) a.append(el("b", "", i.name));
    if (i.note) a.append(el("small", "", i.note));
    li.append(a);
    return li;
  }

  // still when it fits, gliding when it doesn't
  function fit(row) {
    const track = row.firstElementChild;
    row.querySelectorAll("[aria-hidden]").forEach((n) => n.remove());
    row.classList.remove("is-moving");
    const w = track.scrollWidth;
    if (calm.matches || w <= row.clientWidth) return;
    const copy = track.cloneNode(true);
    copy.setAttribute("aria-hidden", "true"); copy.inert = true;
    copy.querySelectorAll("a").forEach((a) => { a.tabIndex = -1; });
    track.after(copy);
    row.style.setProperty("--t", Math.round(w / 45) + "s");
    row.classList.add("is-moving");
  }

  function show(items) {
    const rows = ROWS.map(([kind, one, many]) => [items.filter((i) => i && i.kind === kind && i.name), one, many]).filter(([l]) => l.length);
    if (!rows.length) return;
    const inner = box.querySelector(".shw__rows");
    const brands = items.some((i) => i.kind !== "Certification");
    box.querySelector("h2").textContent = brands ? "The company we keep." : "Earned, not claimed.";
    inner.replaceChildren(...rows.map(([list, one, many], n) => {
      const g = el("div", "shw__g"), row = el("div", "shw__row"), track = el("ul", "shw__track");
      const label = el("h3", "", list.length > 1 ? many : one);
      if (n % 2) row.dataset.dir = "right";
      track.append(...list.map(card)); row.append(track); g.append(label, row);
      return g;
    }));

    // Open without pushing what they're reading: if the page below has moved out of place, put it back.
    const next = box.nextElementSibling, before = next.getBoundingClientRect().top;
    box.hidden = false;
    const all = [...inner.querySelectorAll(".shw__row")];
    all.forEach(fit);
    const passed = before < innerHeight * 0.5;
    if (passed) { const moved = next.getBoundingClientRect().top - before; if (Math.abs(moved) > 1) scrollBy({ top: moved, behavior: "instant" }); }
    if (calm.matches || passed || !("IntersectionObserver" in window)) box.classList.add("is-in");
    else { const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { io.disconnect(); box.classList.add("is-in"); } }, { threshold: 0.25 }); io.observe(box); }

    let w = innerWidth, t;
    addEventListener("resize", () => { if (innerWidth === w) return; w = innerWidth; clearTimeout(t); t = setTimeout(() => all.forEach(fit), 150); });
    if (document.fonts) document.fonts.ready.then(() => all.forEach(fit));
    // (listen to the real logos only: the copies load too, and re-fitting for those would never end)
    all.forEach((r) => r.firstElementChild.addEventListener("load", () => { clearTimeout(t); t = setTimeout(() => all.forEach(fit), 60); }, true));
    // touch: a tap beside the names pauses the strip, and the next tap starts it again
    inner.addEventListener("pointerup", (e) => { if (e.pointerType !== "mouse" && !e.target.closest("a")) inner.classList.toggle("is-paused"); });
  }

  async function load() {
    try {
      const r = await fetch(API), d = r.ok ? await r.json() : null;
      if (d && Array.isArray(d.items)) show(d.items); // the browser keeps the answer for 5 minutes
    } catch (e) { /* offline: stay hidden */ }
  }
  if (document.readyState === "complete") load(); else addEventListener("load", load, { once: true });
})();
