/* Xolve at Christmas. Loaded in the <head> of the website's pages, with css/xmas.css.

   It puts itself up on 1 December and takes itself down after 6 January: nothing to switch on or off by hand.
   To see it at any other time, add ?xmas=1 to the address.

     - Home page: a garland with ornaments that swing when you pass, and each one plays a note. The glow shows
       which to tap next; follow it and you've played Jingle Bells (James Pierpont, 1857: free for anyone to use).
     - Three gift boxes to open, each with one of Xolve's free tools inside.
     - Every page: fairy lights along the toolbar and a little snow that moves out of the cursor's way.
     - A switch at the bottom left turns it all off, and the browser remembers.
     - The Budget Planner and Invoice Maker (data-apps on the script tag) join in only as apps: on Windows, on Mac, or
       added to a phone's home screen. Smaller garland, less snow, so the figures stay easy to read.
   With "reduce motion" on, the decorations are simply there: no snow and no swinging. The notes still play. */
(() => {
  "use strict";
  const now = new Date(), month = now.getMonth(), day = now.getDate();
  const asked = new URLSearchParams(location.search).get("xmas") === "1";
  if (!(asked || month === 11 || (month === 0 && day <= 6))) return;
  const tool = !!(document.currentScript && document.currentScript.hasAttribute("data-apps"));
  const desktop = !!window.__TAURI__ || location.protocol === "tauri:" || location.hostname === "tauri.localhost";
  if (tool && !(asked || desktop || matchMedia("(display-mode: standalone)").matches || navigator.standalone)) return;
  const newYear = (month === 11 && day === 31) || month === 0;

  const root = document.documentElement;
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const KEY = "xolve-xmas";
  const read = () => { try { return localStorage.getItem(KEY) !== "off"; } catch (e) { return true; } };
  let on = read();
  root.classList.toggle("xm-on", on);
  root.classList.toggle("xm-tool", tool);

  const el = (tag, cls, html) => { const n = document.createElement(tag); if (cls) n.className = cls; if (html) n.innerHTML = html; return n; };
  const ART = "/assets/xmas/";

  // ---------- sound: small glass bells, made here (no files) ----------
  const NOTE = { B: 493.88, C: 523.25, D: 587.33, E: 659.26, F: 698.46, G: 783.99, A: 880 };
  let audio = null, out = null, sound = true, hush = null, hushT = 0;
  /* An iPhone on silent mutes sounds a page makes for itself, unless the page asks to be treated like music. The visitor
     taps an ornament to hear it, and there is a mute button beside the tune, so ask. iPhones from before iOS 17 cannot be
     asked; playing a silent clip alongside does the same there, and it stops a few seconds after the last note. */
  function asMusic() {
    if (navigator.audioSession) { try { navigator.audioSession.type = "playback"; } catch (e) {} return; }
    if (!/iP(hone|ad|od)/.test(navigator.userAgent) && !(navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) return;
    if (!hush) {
      const n = 4000, b = new Uint8Array(44 + n).fill(128), v = new DataView(b.buffer), put = (at, t) => [...t].forEach((c, k) => { b[at + k] = c.charCodeAt(0); });
      put(0, "RIFF"); v.setUint32(4, 36 + n, true); put(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
      v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); put(36, "data"); v.setUint32(40, n, true);
      hush = new Audio(URL.createObjectURL(new Blob([b], { type: "audio/wav" }))); hush.loop = true;
    }
    if (hush.paused) { const p = hush.play(); if (p) p.catch(() => {}); }
    clearTimeout(hushT); hushT = setTimeout(() => hush.pause(), 4000);
  }
  function ring(note, at = 0, loud = 0.2) {
    if (!sound) return;
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    asMusic();
    if (!audio) {
      try { audio = new AC(); } catch (e) { return; }
      // loud enough for a phone's small speaker; the limiter keeps chords from crackling
      out = audio.createGain(); out.gain.value = 2.4;
      const lim = audio.createDynamicsCompressor(); lim.threshold.value = -8; lim.knee.value = 6; lim.ratio.value = 16; lim.attack.value = 0.002; lim.release.value = 0.12;
      out.connect(lim).connect(audio.destination);
    }
    const play = () => strike(note, at, loud);
    // "suspended" before the first tap, "interrupted" on an iPhone after a call or a switch of app
    if (audio.state === "running") play(); else { const p = audio.resume(); if (p) p.then(play, () => {}); else play(); }
  }
  function strike(note, at, loud) {
    const t = audio.currentTime + at + 0.01;
    [[1, 1, 1.5], [2.01, 0.55, 1], [3.9, 0.24, 0.5], [6.1, 0.09, 0.25]].forEach(([times, vol, len]) => {
      const o = audio.createOscillator(), g = audio.createGain();
      o.frequency.value = NOTE[note] * times;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(loud * vol, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      o.connect(g).connect(out); o.start(t); o.stop(t + len + 0.05);
    });
  }
  document.addEventListener("visibilitychange", () => { if (document.hidden && hush) hush.pause(); });

  // ---------- snow ----------
  const snow = (() => {
    if (calm) return { start() {}, stop() {}, puff() {} };
    const cv = el("canvas", "xm-snow"); cv.setAttribute("aria-hidden", "true");
    const c = cv.getContext("2d"); let w = 0, h = 0, flakes = [], bits = [], raf = 0, last = 0, full = 0;
    const ptr = { x: -999, y: -999, vx: 0 };
    // two little pictures, drawn once: a soft round flake and a six-armed one. The thin blue edge keeps them visible on white.
    const pic = (draw) => { const p = el("canvas"); p.width = p.height = 48; const k = p.getContext("2d"); k.translate(24, 24); draw(k); return p; };
    const round = pic((k) => { const g = k.createRadialGradient(0, 0, 0, 0, 0, 20); g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.55, "rgba(250,253,255,.95)"); g.addColorStop(0.78, "rgba(150,186,220,.5)"); g.addColorStop(1, "rgba(150,186,220,0)"); k.fillStyle = g; k.beginPath(); k.arc(0, 0, 20, 0, 7); k.fill(); });
    const star = pic((k) => { [["rgba(130,170,210,.6)", 6], ["#fff", 3]].forEach(([col, lw]) => { k.strokeStyle = col; k.lineWidth = lw; k.lineCap = "round"; for (let i = 0; i < 6; i++) { k.save(); k.rotate(i * Math.PI / 3); k.beginPath(); k.moveTo(0, 0); k.lineTo(0, -19); k.moveTo(0, -11); k.lineTo(5.5, -16); k.moveTo(0, -11); k.lineTo(-5.5, -16); k.stroke(); k.restore(); } }); });
    const home = () => document.body.classList.contains("home");
    const wanted = () => (home() && scrollY < innerHeight * 0.8 ? full : Math.round(full * (tool ? 0.2 : 0.35)));
    const make = (y) => { const z = Math.random(); return { x: Math.random() * w, y, z, r: 1.8 + z * 3.8, pic: z > 0.86 ? star : round, vx: 0, vy: 0.35 + z * 0.75, ph: Math.random() * 7, a: Math.random() * 7, va: (Math.random() - 0.5) * 0.02 }; };
    function size() {
      const d = Math.min(devicePixelRatio || 1, 1.5); w = innerWidth; h = innerHeight;
      cv.width = w * d; cv.height = h * d; c.setTransform(d, 0, 0, d, 0, 0); full = w < 700 ? 26 : Math.min(84, Math.round(w / 18));
    }
    function frame(t) {
      raf = requestAnimationFrame(frame);
      const k = Math.min(3, (t - last) / 16.7 || 1); last = t; c.clearRect(0, 0, w, h);
      const n = wanted(); if (flakes.length < n && Math.random() < 0.35) flakes.push(make(-12));
      ptr.vx *= 0.9;
      flakes = flakes.filter((f) => {
        const dx = f.x - ptr.x, dy = f.y - ptr.y, d2 = dx * dx + dy * dy;
        if (d2 < 12100) { const d = Math.sqrt(d2) || 1, p = (1 - d / 110) * 0.55; f.vx += (dx / d) * p + ptr.vx * 0.012; f.y += (dy / d) * p; }
        f.vx *= 0.965; f.x += (f.vx + Math.sin(t * 0.0007 + f.ph) * 0.35 * (0.4 + f.z)) * k; f.y += f.vy * k; f.a += f.va * k;
        if (f.x < -14) f.x = w + 12; else if (f.x > w + 14) f.x = -12;
        if (f.y > h + 12) { if (flakes.length > n) return false; f.y = -12; f.x = Math.random() * w; f.vx = 0; }
        c.globalAlpha = 0.4 + f.z * 0.42;
        if (f.pic === star) { c.save(); c.translate(f.x, f.y); c.rotate(f.a); c.drawImage(star, -f.r * 1.7, -f.r * 1.7, f.r * 3.4, f.r * 3.4); c.restore(); }
        else c.drawImage(round, f.x - f.r, f.y - f.r, f.r * 2, f.r * 2);
        return true;
      });
      bits = bits.filter((b) => {
        b.age += k; if (b.age > b.life) return false;
        b.vy += 0.075 * k; b.vx *= 0.985; b.x += b.vx * k; b.y += b.vy * k;
        c.globalAlpha = Math.min(1, (b.life - b.age) / 24);
        if (b.col) { c.fillStyle = b.col; c.save(); c.translate(b.x, b.y); c.rotate(b.age * b.spin); c.fillRect(-b.r, -b.r * 0.55, b.r * 2, b.r * 1.1); c.restore(); }
        else c.drawImage(round, b.x - b.r, b.y - b.r, b.r * 2, b.r * 2);
        return true;
      });
      c.globalAlpha = 1;
    }
    let quit = 0;
    addEventListener("pointermove", (e) => { ptr.vx = Math.max(-40, Math.min(40, e.clientX - ptr.x)); if (ptr.x < 0) ptr.vx = 0; ptr.x = e.clientX; ptr.y = e.clientY; }, { passive: true });
    addEventListener("pointerup", (e) => { if (e.pointerType !== "mouse") ptr.x = ptr.y = -999; }, { passive: true });
    let sizing = 0; addEventListener("resize", () => { clearTimeout(sizing); sizing = setTimeout(size, 150); });
    document.addEventListener("visibilitychange", () => { if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else if (on && cv.isConnected && !raf) raf = requestAnimationFrame(frame); });
    return {
      start() {
        clearTimeout(quit); if (!cv.isConnected) document.body.append(cv);
        size(); if (!flakes.length) flakes = Array.from({ length: Math.round(wanted() * 0.6) }, () => make(Math.random() * h));
        if (!raf && !document.hidden) raf = requestAnimationFrame(frame);
      },
      stop() { quit = setTimeout(() => { cancelAnimationFrame(raf); raf = 0; flakes = []; bits = []; c.clearRect(0, 0, w, h); }, 650); },
      puff(x, y, n, party) { // a burst: snow, or gold, red and green paper for a celebration
        const cols = ["#FFCB4A", "#E7BE6A", "#E0302A", "#2FBF77", "#FFFFFF"];
        for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, s = (party ? 3 : 1.4) + Math.random() * (party ? 6.5 : 2.6); bits.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - (party ? 3.4 : 1.2), r: 2.4 + Math.random() * 3.4, age: 0, life: 60 + Math.random() * 60, col: party ? cols[i % 5] : null, spin: (Math.random() - 0.5) * 0.3 }); }
      },
    };
  })();

  // ---------- fairy lights along the toolbar ----------
  function bulbs() {
    const bar = document.querySelector(".top"); if (!bar) return;
    const cols = ["#FF5148", "#FFCB4A", "#38D98A", "#FFFFFF"], xs = [26, 78, 130, 182];
    const svg = (body) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="208" height="20">${body}</svg>`)}")`;
    const bulb = (i) => `<circle cx="${xs[i]}" cy="12" r="7.5" fill="${cols[i]}" opacity=".28"/><path d="M${xs[i] - 2} 4h4v3h-4z" fill="#8A5A12"/><ellipse cx="${xs[i]}" cy="11.5" rx="3.3" ry="4.7" fill="${cols[i]}" stroke="#0A0A0A" stroke-opacity=".25" stroke-width=".7"/>`;
    const box = el("span", "xm-bulbs", "<i></i><i></i><i></i>"); box.setAttribute("aria-hidden", "true");
    const [wire, a, b] = box.children;
    wire.style.backgroundImage = svg('<path d="M0 2Q13 6 26 5T78 5T130 5T182 5T208 2" fill="none" stroke="#5B6168" stroke-width="1.3"/>');
    a.style.backgroundImage = svg(bulb(0) + bulb(2)); b.style.backgroundImage = svg(bulb(1) + bulb(3));
    bar.append(box);
  }

  // ---------- the garland ----------
  const LIGHTS = [[0, 55], [120, 61], [240, 33], [360, 27], [480, 55], [600, 61], [720, 33], [840, 27]]; // on a strip 1920 wide and 138 high; mirrored on the right
  const SPOTS = [ // note, picture, place (share of the width), string, size. The middle one is E, which starts the tune.
    ["B", "o-green", -0.405, 106, 62], ["C", "o-deer", -0.27, 84, 62], ["D", "o-red", -0.135, 106, 62], ["E", "o-x", 0, 88, 80],
    ["F", "o-pearl", 0.135, 106, 62], ["G", "o-gold", 0.27, 84, 62], ["A", "o-green", 0.405, 106, 62],
  ];
  const SPOTS_PHONE = [["C", "o-deer", -0.39, 66, 70], ["D", "o-red", -0.2, 96, 70], ["E", "o-x", 0, 86, 82], ["F", "o-pearl", 0.2, 96, 70], ["G", "o-gold", 0.39, 66, 70]];
  const TUNE = "EEEEEEEGCDE".split("");
  const WHOLE = "E1E1E2E1E1E2E1G1C1.5D.5E4F1F1F1.5F.5F1E1E1E.5E.5E1D1D1E1D2G2E1E1E2E1E1E2E1G1C1.5D.5E4F1F1F1F1F1E1E1E.5E.5G1G1F1D1C4".match(/[A-G][\d.]+/g).map((s) => [s[0], +s.slice(1)]);
  const NAMES = { B: "B", C: "C", D: "D", E: "E", F: "F", G: "G", A: "A" };
  let garland = null;

  function hang() {
    // in the apps it hangs in a slim band of its own, above whatever screen is open
    const main = tool && document.querySelector("main"), band = main && el("div", "xm-band");
    if (band) { band.inert = !on; main.prepend(band); }
    const hero = band || document.querySelector(".hx"); if (!hero) return null;
    const top = el("div", "xm-top"), strip = el("div", "xm-gar", `<img src="${ART}garland.webp" alt="" width="2400" height="173">`);
    [...LIGHTS, ...LIGHTS.map(([x, y]) => [1920 - x, y])].forEach(([x, y], i) => {
      const l = el("i"); l.style.cssText = `left:${x / 19.2}%;top:${y / 1.384}%;--c:${i % 2 ? "#FFCB4A" : "#FFE9A8"};--t:${-(i % 8) * 0.55}s`; strip.append(l);
    });
    const bow = el("img", "xm-bow"); bow.src = ART + "bow.webp"; bow.alt = ""; bow.width = 329; bow.height = 259;
    const row = el("div", "xm-row"); row.setAttribute("role", "group"); row.setAttribute("aria-label", "Christmas ornaments. Each one plays a note.");
    top.append(row, strip, bow); hero.append(top);

    const play = el("div", "xm-play", `<span class="xm-play__say" role="status">Tap the glowing ornament</span><span class="xm-play__dots" aria-hidden="true">${"<i></i>".repeat(TUNE.length)}</span>
      <button type="button" aria-pressed="true" aria-label="Sound"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path class="xm-wave" d="M15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/><path class="xm-mute" d="M16 9.5l5 5M21 9.5l-5 5"/></svg></button>`);
    hero.append(play);
    const say = play.querySelector(".xm-play__say"), dots = [...play.querySelectorAll(".xm-play__dots i")], speaker = play.querySelector("button");
    speaker.addEventListener("click", () => { sound = !sound; speaker.setAttribute("aria-pressed", String(sound)); if (sound) ring("E"); });

    let balls = [], step = 0, busy = false, shape = "";
    const mark = () => {
      dots.forEach((d, i) => d.classList.toggle("is-lit", i < step));
      balls.forEach((b) => b.el.classList.toggle("is-next", !busy && b.note === TUNE[step]));
    };
    function swing(b, push) { if (!calm) b.v += push; }
    function hit(b) {
      ring(b.note); b.el.classList.add("is-hit"); clearTimeout(b.t); b.t = setTimeout(() => b.el.classList.remove("is-hit"), 190);
      // set, not added: quick taps never build up into a wild swing that crosses the next ornament
      if (!calm) b.v = (b.a > 0 ? -1 : 1) * (shape === "phone" ? 0.017 : 0.032);
      const r = b.img.getBoundingClientRect(); snow.puff(r.left + r.width / 2, r.top + r.height / 2, 7);
    }
    // where an ornament hangs when still: a tap there counts for the glowing one even if a neighbour has swung across
    function meant(b, e) {
      const n = balls.find((x) => x.note === TUNE[step]); if (busy || !n || n === b || !e.clientX) return b;
      const box = n.el.offsetParent.getBoundingClientRect(), w = n.el.offsetWidth;
      return Math.hypot(e.clientX - box.left - n.el.offsetLeft - w / 2, e.clientY - box.top - n.el.offsetTop - n.el.offsetHeight + w / 2) < w * 0.6 ? n : b;
    }
    function tap(b, e) {
      lettering(); if (band) band.classList.add("is-playing"); b = meant(b, e);
      hit(b); if (busy) return;
      if (b.note !== TUNE[step]) return; // any ornament plays; only the glowing one moves the tune on
      step++;
      if (step === 1) say.textContent = shape === "phone" && sound ? "Volume up, follow the glow" : "Follow the glow";
      if (step === 7) say.textContent = "You're playing Jingle Bells!";
      if (step >= TUNE.length) { busy = true; mark(); say.textContent = "Beautifully played"; setTimeout(done, 650); return; }
      mark();
    }
    function done() {
      ["C", "E", "G"].forEach((n, i) => ring(n, i * 0.09, 0.13));
      snow.puff(innerWidth * 0.5, innerHeight * 0.34, 110, true); snow.puff(innerWidth * 0.22, innerHeight * 0.4, 45, true); snow.puff(innerWidth * 0.78, innerHeight * 0.4, 45, true);
      setTimeout(() => greet(whole, again), calm ? 0 : 550);
    }
    function again() { if (band) band.classList.remove("is-playing"); step = 0; busy = false; say.textContent = "Tap the glowing ornament"; mark(); }
    let song = [];
    function whole() { // plays the chorus by itself, each ornament swinging on its note
      busy = true; mark(); if (band) band.classList.add("is-playing"); say.textContent = "Jingle Bells"; let t = 350; const beat = 270;
      song = WHOLE.map(([n, len]) => { const at = t; t += len * beat; return setTimeout(() => { const b = balls.find((x) => x.note === n); if (b && on) hit(b); }, at); });
      song.push(setTimeout(again, t + 600));
    }
    function build() {
      const phone = innerWidth <= 860, kind = phone ? "phone" : "wide"; if (kind === shape) return; shape = kind; row.textContent = "";
      balls = (phone ? SPOTS_PHONE : SPOTS).map(([note, pic, x, y, d], i, all) => {
        const b = el("button", "xm-o", `<img src="${ART}${pic}.webp" alt="" width="168" height="213" draggable="false">`); b.type = "button";
        b.setAttribute("aria-label", `Ornament ${i + 1} of ${all.length}, plays ${NAMES[note]}`);
        b.style.cssText = `--x:${x};--y:${y};--d:${d}`; row.append(b);
        const o = { el: b, img: b.firstChild, note, a: calm ? 0 : (i % 2 ? 0.2 : -0.2), v: 0, k: 0.0032 + (100 - y) * 0.000022, t: 0 };
        b.addEventListener("click", (e) => tap(o, e)); return o;
      });
      mark();
    }
    build(); addEventListener("resize", build);

    // swinging: each ornament is a small pendulum, nudged by the cursor and by scrolling
    let raf = 0, near = true, lastY = scrollY;
    function frame() {
      raf = 0; if (!on || !near || document.hidden) return;
      const gust = Math.max(-1, Math.min(1, (scrollY - lastY) * 0.02)); lastY = scrollY;
      const most = shape === "phone" ? 0.34 : 0.7;
      balls.forEach((b, i) => {
        b.v += -b.k * Math.sin(b.a) + Math.sin(performance.now() * 0.0009 + i * 1.3) * 0.000035 + gust * 0.004 * (i % 2 ? 1 : -1);
        b.v *= 0.988; b.a = Math.max(-most, Math.min(most, b.a + b.v)); b.el.style.transform = `rotate(${b.a.toFixed(4)}rad)`;
      });
      raf = requestAnimationFrame(frame);
    }
    const kick = () => { if (!raf && !calm && on) raf = requestAnimationFrame(frame); };
    let px = null;
    addEventListener("pointermove", (e) => {
      const dx = px === null ? 0 : e.clientX - px; px = e.clientX; if (!near || !on || e.clientY > 420) return;
      balls.forEach((b) => { const r = b.img.getBoundingClientRect(), d = Math.hypot(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2); if (d < 62) swing(b, -Math.max(-26, Math.min(26, dx)) * 0.0011); });
    }, { passive: true });
    if ("IntersectionObserver" in window) new IntersectionObserver(([x]) => { near = x.isIntersecting; kick(); }).observe(hero);
    document.addEventListener("visibilitychange", kick);
    hero.addEventListener("pointerdown", (e) => { if (on && !e.target.closest("a, button")) snow.puff(e.clientX, e.clientY, 12); }, { passive: true });

    const show = () => setTimeout(() => { top.classList.add("is-in"); play.classList.add("is-in"); kick(); }, 120);
    if (root.classList.contains("intro-wait")) addEventListener("xolve:lit", () => setTimeout(show, 700), { once: true }); else show();
    return { set() { if (band) band.inert = !on; if (on) kick(); else { song.forEach(clearTimeout); again(); } } };
  }

  // ---------- the greeting ----------
  function lettering() { // the script lettering, fetched with the first tap so it is ready when the card opens
    if (document.getElementById("xm-font")) return;
    const f = el("link"); f.id = "xm-font"; f.rel = "stylesheet"; f.href = "https://fonts.googleapis.com/css2?family=Style+Script&text=MeryChistmaHpNwYa%20&display=swap"; document.head.append(f);
    f.onload = () => { if (document.fonts) document.fonts.load('400 70px "Style Script"', "Mery"); };
  }
  function greet(replay, after) {
    lettering();
    const d = el("dialog", "xm-card", `<div class="xm-card__gar" aria-hidden="true"><img src="${ART}garland.webp" alt=""><img src="${ART}bow.webp" alt=""></div>
      <div class="xm-card__in"><h2 id="xm-hi">${newYear ? "<span>Happy</span> New Year" : "<span>Merry</span> Christmas"}</h2>
      <p>${newYear ? "Beautifully played. Thank you for starting the year with us. Bring us the problem you'd most like to leave behind, and we'll Xolve it." : "Beautifully played. Rest well, laugh loudly and hold your people close. We'll Xolve the rest in the new year."}</p>
      <div class="xm-card__go"><button type="button" class="btn btn--neon" data-a="play">Hear the whole tune</button><button type="button" class="btn btn--outline" data-a="shut">Close</button></div></div>`);
    d.setAttribute("aria-labelledby", "xm-hi"); document.body.append(d);
    let next = after, gone = false;
    const shut = () => { if (gone) return; gone = true; d.classList.add("is-going"); setTimeout(() => { d.close(); d.remove(); next(); }, calm ? 0 : 230); };
    d.addEventListener("cancel", (e) => { e.preventDefault(); shut(); });
    d.addEventListener("click", (e) => { const b = e.target.closest("[data-a]"); if (b && b.dataset.a === "play") next = replay; if (b || e.target === d) shut(); });
    d.showModal();
  }

  // ---------- three gifts ----------
  const BOX = (paper, side, band, edge) => `<svg viewBox="0 0 176 176" aria-hidden="true">
    <ellipse cx="88" cy="163" rx="70" ry="7" fill="#0A0A0A" opacity=".1"/>
    <path d="M26 78h124v76a8 8 0 0 1-8 8H34a8 8 0 0 1-8-8z" fill="${paper}"/><path d="M26 78h124v12H26z" fill="#0A0A0A" opacity=".16"/><path d="M118 78h32v76a8 8 0 0 1-8 8h-24z" fill="${side}" opacity=".5"/>
    <path d="M76 78h24v84H76z" fill="${band}"/><path d="M96 78h4v84h-4z" fill="${edge}" opacity=".55"/>
    <g class="lid"><path d="M22 54h132a6 6 0 0 1 6 6v18a4 4 0 0 1-4 4H20a4 4 0 0 1-4-4V60a6 6 0 0 1 6-6z" fill="${paper}"/><path d="M118 54h36a6 6 0 0 1 6 6v18a4 4 0 0 1-4 4h-38z" fill="${side}" opacity=".5"/><path d="M75 54h26v28H75z" fill="${band}"/>
    <path d="M88 52C70 18 38 16 40 36c1 14 28 18 48 16z" fill="${band}"/><path d="M88 52c18-34 50-36 48-16-1 14-28 18-48 16z" fill="${band}"/><path d="M80 49C68 30 50 26 51 36c1 8 16 13 29 13zM96 49c12-19 30-23 29-13-1 8-16 13-29 13z" fill="${edge}" opacity=".6"/><rect x="78" y="40" width="20" height="17" rx="6" fill="${band}" stroke="${edge}" stroke-width="1.5"/></g></svg>`;
  const GIFTS = [
    [BOX("#C5201A", "#7E0B08", "#F0CF86", "#A8752A"), "A plan for your money", "The Budget Planner splits what you earn into needs, wants, savings and investments.", "/budget/", "Plan my money", "C"],
    [BOX("#F6F1E7", "#CDBFA6", "#C5201A", "#7E0B08"), "An invoice in a minute", "Type what you sold, then send a clean PDF on WhatsApp or email. No sign-up needed.", "/invoices/", "Make an invoice", "E"],
    [BOX("#14824F", "#064C2A", "#F0CF86", "#A8752A"), "Fresh AI work", "The latest AI Gigs from the top platforms, in one place and refreshed through the day.", "/gigs/", "See the AI Gigs", "G"],
  ];
  let gifts = null;
  function wrap() {
    const before = document.getElementById("xolutions"); if (!before || !document.body.classList.contains("home")) return;
    gifts = el("section", "section xm-gifts", `<div class="wrap"><div class="sec-head"><p class="kicker">From us to you</p><h2>Three little gifts to unwrap.</h2><p class="section__lead">Free to start, and useful all year. Tap a box to open it.</p></div>
      <div class="xm-gifts__row">${GIFTS.map(([svg, head, text, href, go], i) => `<article class="xm-gift"><button type="button" class="xm-gift__box" aria-expanded="false" aria-controls="xm-gift-${i}">${svg}<span>Open gift ${i + 1}</span></button>
      <div class="xm-gift__in" id="xm-gift-${i}"><h3>${head}</h3><p>${text}</p><a class="btn btn--ink" href="${href}">${go} <span aria-hidden="true">→</span></a></div></article>`).join("")}</div></div>`);
    gifts.setAttribute("aria-label", "Three gifts from Xolve"); gifts.hidden = !on;
    gifts.addEventListener("click", (e) => {
      const b = e.target.closest(".xm-gift__box"); if (!b || b.getAttribute("aria-expanded") === "true") return;
      const card = b.parentElement, i = [...card.parentElement.children].indexOf(card), r = b.getBoundingClientRect();
      card.classList.add("is-open"); b.setAttribute("aria-expanded", "true");
      ["C", "E", "G"].slice(0, 3).forEach((n, k) => ring(k === 0 ? GIFTS[i][5] : n, k * 0.08, 0.1)); snow.puff(r.left + r.width / 2, r.top + r.height * 0.36, 46, true);
    });
    before.before(gifts);
  }

  // ---------- the switch ----------
  function knob() {
    const b = el("button", "xm-switch", `<img src="${ART}o-red.webp" alt="" width="168" height="213"><span></span>`); b.type = "button";
    const word = b.querySelector("span"), name = () => { word.textContent = on ? "Turn Christmas off" : "Turn Christmas on"; };
    name(); let t = 0;
    b.addEventListener("click", () => {
      on = !on; try { if (on) localStorage.removeItem(KEY); else localStorage.setItem(KEY, "off"); } catch (e) {}
      root.classList.toggle("xm-on", on); name(); b.classList.add("is-telling"); clearTimeout(t); t = setTimeout(() => b.classList.remove("is-telling"), 1800);
      if (on) snow.start(); else snow.stop();
      if (garland) garland.set(); if (gifts) gifts.hidden = !on;
      dispatchEvent(new Event("xm:change")); // the particle mark in the hero moves to make room (js/xhero.js)
    });
    document.body.append(b);
  }

  function up() { bulbs(); garland = hang(); wrap(); knob(); if (on) snow.start(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", up, { once: true }); else up();
})();
