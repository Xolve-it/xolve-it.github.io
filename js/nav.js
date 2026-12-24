/* Xolve toolbar (css/nav.css): the phone menu, on every page.
   Loaded in the <head>, so everything here listens on the document. */
(() => {
  // Which way are we going? Back, or up to the page this one belongs to, slides the other way (css/nav.css).
  const back = (e) => {
    const n = window.navigation, act = e.activation || (n && n.activation); if (!e.viewTransition || !act || !act.entry) return;
    const a = act.from && act.from.url && new URL(act.from.url).pathname, b = new URL(act.entry.url || location.href).pathname;
    const isBack = act.navigationType === "traverse" ? !!act.from && act.entry.index < act.from.index : !!a && a !== b && a.startsWith(b);
    if (isBack && e.viewTransition.types) e.viewTransition.types.add("back");
  };
  window.addEventListener("pageswap", back); window.addEventListener("pagereveal", back);

  const inApp = !!window.__TAURI__ || location.protocol === "tauri:" || location.hostname === "tauri.localhost";
  if (inApp) {
    // The Windows and Mac apps carry the budget and invoice pages: keep the plain header there.
    document.documentElement.classList.add("is-app");
    document.addEventListener("DOMContentLoaded", () => {
      const bar = document.querySelector(".top__inner");
      if (bar) document.querySelectorAll(".crumb__title, .crumb__back").forEach((el) => el.matches(".crumb__title") ? bar.querySelector(".top__logo").after(el) : bar.append(el));
    });
    return;
  }
  const btn = () => document.querySelector(".top__menu");
  const nav = () => document.getElementById("nav");
  const isOpen = () => !!nav() && nav().classList.contains("is-open");
  function setOpen(open) {
    if (!btn() || !nav()) return;
    nav().classList.toggle("is-open", open);
    btn().setAttribute("aria-expanded", String(open));
    btn().setAttribute("aria-label", open ? "Close menu" : "Open menu");
  }
  document.addEventListener("click", (e) => {
    if (e.target.closest(".top__menu")) setOpen(!isOpen());
    else if (isOpen() && (e.target.closest("#nav a") || !e.target.closest("#nav"))) setOpen(false);
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && isOpen()) { setOpen(false); btn().focus(); } });
})();
