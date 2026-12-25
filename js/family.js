/* The Xolve family picture (css/family.css): it joins up once, when you reach it. Without this script it is simply shown. */
(() => {
  if (!("IntersectionObserver" in window) || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  document.querySelectorAll("[data-fam]").forEach((el) => {
    el.classList.add("is-set");
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect(); el.classList.add("is-in"); setTimeout(() => el.classList.add("is-done"), 1500);
    }, { threshold: 0.35 });
    io.observe(el);
  });
})();
