/* =====================================================================
   XOLVE OPTIONAL DETAILS  (the "Add more details" questions on /start/ pages)

   Works from the page's markup, so new questions need no new code:
     <form class="bform" data-brief data-key="xolve-website-v2" data-title="WEBSITE DETAILS">
       <fieldset> <legend>…</legend>
         <label class="field">Question <input name="…"></label>
         <div class="chips" data-q="Question"> <label class="chipbox"><input type="checkbox" …></label> … </div>
       </fieldset> …
     </form>
   - every question is optional; answers are saved in this browser as you type
   - order.js sends XolveBrief.text() (only the questions that were answered)
     along with the order
   ===================================================================== */
(() => {
  const form = document.querySelector("form[data-brief]");
  if (!form) return;
  const KEY = form.dataset.key || "xolve-brief";
  const TITLE = form.dataset.title || "MORE DETAILS";
  form.addEventListener("submit", (e) => e.preventDefault()); // nothing to submit on its own

  const store = {
    get() { try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch { return null; } },
    set(v) { try { localStorage.setItem(KEY, JSON.stringify(v)); return true; } catch { return false; } },
  };

  const snap = () => {
    const o = {};
    [...form.elements].forEach((el) => {
      if (!el.name) return;
      if (el.type === "checkbox" || el.type === "radio") { if (el.checked) (o[el.name] = o[el.name] || []).push(el.value); }
      else o[el.name] = el.value;
    });
    return o;
  };
  const restore = (o) => {
    if (!o) return;
    [...form.elements].forEach((el) => {
      if (!el.name) return;
      if (el.type === "checkbox" || el.type === "radio") el.checked = (o[el.name] || []).includes(el.value);
      else if (o[el.name] != null) el.value = o[el.name];
    });
  };
  restore(store.get());
  let t;
  form.addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => store.set(snap()), 400); });
  form.addEventListener("change", () => store.set(snap()));

  const labelText = (label) => {
    const clone = label.cloneNode(true);
    clone.querySelectorAll("input, select, textarea, .req, .opt, .help").forEach((n) => n.remove());
    return clone.textContent.replace(/\s+/g, " ").trim();
  };

  /** The answered questions as readable text, section by section ("" when nothing was answered). */
  const text = () => {
    const out = [];
    form.querySelectorAll("fieldset").forEach((fs) => {
      const lines = [];
      fs.querySelectorAll("[data-q], label.field").forEach((node) => {
        if (node.matches("[data-q]")) {
          const vals = [...node.querySelectorAll("input:checked")].map((i) => i.value);
          if (vals.length) lines.push(`${node.dataset.q}: ${vals.join(", ")}`);
        } else {
          const c = node.querySelector("input, select, textarea");
          const v = c && c.value.trim();
          if (v) lines.push(c.tagName === "TEXTAREA" && v.length > 60 ? `${labelText(node)}:\n${v}` : `${labelText(node)}: ${v}`);
        }
      });
      if (!lines.length) return;
      const legend = fs.querySelector("legend");
      out.push((legend ? legend.textContent.replace(/^\s*\d+\s*/, "").replace(/[*()]|optional/gi, "").trim() : "").toUpperCase(), ...lines, "");
    });
    return out.length ? [TITLE, "=".repeat(TITLE.length), "", ...out].join("\n").trim() : "";
  };

  window.XolveBrief = { text };

  // pre-select a choice from the link that brought the visitor here, e.g. ?type=Portfolio%20website
  new URLSearchParams(location.search).forEach((v, k) => {
    form.querySelectorAll(`input[name="${CSS.escape(k)}"]`).forEach((i) => { if (i.value === v || (v === "1" && i.dataset.preset === k)) i.checked = true; });
  });
})();
