/* Xolve toolbar (css/nav.css): the phone menu, on every page.
   Loaded in the <head>, so everything here listens on the document. */
(() => {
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
