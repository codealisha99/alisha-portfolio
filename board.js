// Alisha's pegboard. No framework: pan/zoom the board, drag things, draw, stick notes, play tapes.
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { console.warn("couldn't save", k, e); } },
};
const vp = $(".viewport"), board = $(".board");
const desk = matchMedia("(min-width: 821px)");
const root = document.documentElement;
const coder = () => root.dataset.mode === "coder";
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
const INTERACTIVE = "a, button, input, textarea, label, select, canvas, iframe, dialog";

/* ---------- view (infinite pan + zoom) ---------- */
const view = { x: 0, y: 0, s: 1 };
const apply = () => {
  if (!desk.matches) return;
  board.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.s})`;
  vp.style.backgroundSize = `${50 * view.s}px ${84 * view.s}px`;
  vp.style.backgroundPosition = `${view.x}px ${view.y}px`;
};
const clampS = (s) => Math.min(2.5, Math.max(0.15, s));
const setGlide = (on) => {
  board.classList.toggle("glide", on);
  vp.classList.toggle("glide", on);
};
const stopGlide = () => setGlide(false);
const defaultScale = () => (!desk.matches ? 0.58 : innerWidth < 1200 ? 0.75 : 0.9);

function zoomAt(factor, cx = innerWidth / 2, cy = innerHeight / 2) {
  const s = clampS(view.s * factor), k = s / view.s;
  view.x = cx - (cx - view.x) * k;
  view.y = cy - (cy - view.y) * k;
  view.s = s;
  apply();
}
function centerOn(el, glide = true, s = view.s) {
  const r = el.getBoundingClientRect(), br = board.getBoundingClientRect();
  const k = new DOMMatrix(getComputedStyle(board).transform).a || view.s;
  const cx = (r.left + r.width / 2 - br.left) / k, cy = (r.top + r.height / 2 - br.top) / k;
  const topPad = $(".topbar")?.getBoundingClientRect().bottom ?? 60;
  view.s = s;
  view.x = innerWidth / 2 - cx * s;
  view.y = (innerHeight + topPad) / 2 - cy * s;
  setGlide(glide);
  apply();
}
function contentBounds() {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  $$(".board > .item, .board > .scrawl, .board > .ruler").forEach((el) => {
    const x = el.offsetLeft, y = el.offsetTop, w = el.offsetWidth, h = el.offsetHeight;
    if (!w && !h) return;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x + w);
    maxY = Math.max(maxY, y + h);
  });
  return Number.isFinite(minX)
    ? { x: minX, y: minY, w: maxX - minX, h: maxY - minY }
    : { x: 0, y: 0, w: 3300, h: 2400 };
}
function fit() {
  const b = contentBounds();
  const topPad = ($(".topbar")?.getBoundingClientRect().bottom ?? 64) + 16;
  const availW = Math.max(120, innerWidth - 32);
  const availH = Math.max(120, innerHeight - topPad - 20);
  const s = clampS(Math.min(availW / b.w, availH / b.h) * 0.96);
  view.s = s;
  view.x = innerWidth / 2 - (b.x + b.w / 2) * s;
  view.y = topPad + availH / 2 - (b.y + b.h / 2) * s;
  setGlide(true);
  apply();
}
function resetView() {
  centerOn($("#intro"), true, defaultScale());
}

/* ---------- positions (dragged items remember where you left them) ---------- */
const POS = "desk:pos";
const isNum = Number.isFinite;
const isPos = (p) => p && isNum(p.x) && isNum(p.y);
let positions = store.get(POS, {});
if (typeof positions !== "object" || Array.isArray(positions)) positions = {};
let z = 10;
function place(el) {
  const p = positions[el.id];
  if (isPos(p)) { el.style.setProperty("--x", p.x + "px"); el.style.setProperty("--y", p.y + "px"); }
}

/* ---------- pointer: pan the canvas, pinch-to-zoom, or drag an item ---------- */
let drag = null, pinch = null, spaceDown = false;
const pointers = new Map();

const startPan = (cx, cy) => {
  drag = { sx: cx, sy: cy, ox: view.x, oy: view.y };
  vp.classList.add("panning");
};

vp.addEventListener("pointerdown", (e) => {
  if (!desk.matches || coder() || e.target.closest("dialog")) return;
  const isMiddle = e.button === 1;
  const isSpacePan = spaceDown && e.button === 0;
  if (!isMiddle && !isSpacePan && e.button !== 0) return;
  if (!isMiddle && !isSpacePan && e.target.closest(INTERACTIVE)) return;

  if (isMiddle) e.preventDefault();
  stopGlide();
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  vp.setPointerCapture(e.pointerId);

  if (pointers.size === 2) {
    if (drag?.item) drag.item.classList.remove("dragging");
    drag = null;
    vp.classList.add("panning");
    const [a, b] = [...pointers.values()];
    pinch = {
      dist: Math.hypot(b.x - a.x, b.y - a.y) || 1,
      midX: (a.x + b.x) / 2,
      midY: (a.y + b.y) / 2,
      startS: view.s,
      startX: view.x,
      startY: view.y,
    };
    return;
  }

  const item = (isMiddle || isSpacePan) ? null : e.target.closest(".item");
  if (item) {
    drag = { item, sx: e.clientX, sy: e.clientY, ox: parseFloat(getComputedStyle(item).getPropertyValue("--x")), oy: parseFloat(getComputedStyle(item).getPropertyValue("--y")) };
    item.classList.add("dragging");
    item.style.zIndex = ++z;
  } else {
    startPan(e.clientX, e.clientY);
  }
});

vp.addEventListener("pointermove", (e) => {
  if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinch && pointers.size >= 2) {
    const [a, b] = [...pointers.values()];
    const dist = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const midX = (a.x + b.x) / 2, midY = (a.y + b.y) / 2;
    const s = clampS(pinch.startS * (dist / pinch.dist));
    const k = s / pinch.startS;
    view.s = s;
    view.x = midX - (pinch.midX - pinch.startX) * k;
    view.y = midY - (pinch.midY - pinch.startY) * k;
    apply();
    return;
  }
  if (!drag) return;
  const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
  if (drag.item) {
    drag.item.style.setProperty("--x", drag.ox + dx / view.s + "px");
    drag.item.style.setProperty("--y", drag.oy + dy / view.s + "px");
  } else {
    view.x = drag.ox + dx; view.y = drag.oy + dy; apply();
  }
});

function endDrag(e) {
  if (e?.pointerId != null) pointers.delete(e.pointerId);
  if (pinch && pointers.size < 2) pinch = null;
  if (!drag) { if (!pointers.size) vp.classList.remove("panning"); return; }
  const { item } = drag;
  if (item?.id) {
    item.classList.remove("dragging");
    const cs = getComputedStyle(item);
    positions = { ...positions, [item.id]: { x: parseFloat(cs.getPropertyValue("--x")), y: parseFloat(cs.getPropertyValue("--y")) } };
    store.set(POS, positions);
  }
  if (!pointers.size) vp.classList.remove("panning");
  drag = null;
}
vp.addEventListener("pointerup", endDrag);
vp.addEventListener("pointercancel", endDrag);
vp.addEventListener("auxclick", (e) => { if (e.button === 1) e.preventDefault(); });

vp.addEventListener("wheel", (e) => {
  if (!desk.matches || coder() || e.target.closest("dialog")) return;
  const scroller = e.target.closest(".contrib");
  if (scroller && scroller.scrollWidth > scroller.clientWidth && Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
  e.preventDefault();
  stopGlide();
  if (e.ctrlKey || e.metaKey) zoomAt(Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY);
  else { view.x -= e.deltaX; view.y -= e.deltaY; apply(); }
}, { passive: false });

addEventListener("keydown", (e) => {
  if (!desk.matches || coder() || e.target.closest("input, textarea, dialog")) return;
  if (e.code === "Space" && !e.target.closest("button, a, select")) {
    e.preventDefault();
    spaceDown = true;
    vp.classList.add("space-pan");
    return;
  }
  const step = 120, moves = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
  if (moves[e.key]) { e.preventDefault(); setGlide(true); view.x += moves[e.key][0]; view.y += moves[e.key][1]; apply(); }
  if (e.key === "+" || e.key === "=") { setGlide(true); zoomAt(1.2); }
  if (e.key === "-") { setGlide(true); zoomAt(1 / 1.2); }
});
addEventListener("keyup", (e) => {
  if (e.code === "Space") { spaceDown = false; vp.classList.remove("space-pan"); }
});
addEventListener("blur", () => { spaceDown = false; vp.classList.remove("space-pan"); });

// keyboard users tabbing onto something off-screen get carried to it
board.addEventListener("focusin", (e) => {
  if (!desk.matches || coder()) return;
  const item = e.target.closest(".item, .ruler");
  if (!item) return;
  vp.scrollLeft = vp.scrollTop = 0; // the browser may already have scrolled the clipped viewport to reveal focus; undo it before measuring
  const r = e.target.getBoundingClientRect();
  if (r.left >= 0 && r.top >= 70 && r.right <= innerWidth && r.bottom <= innerHeight) return;
  const ir = item.getBoundingClientRect(); // show the whole card if it fits, else just the focused control
  centerOn(ir.width < innerWidth && ir.height < innerHeight - 70 ? item : e.target);
});
vp.addEventListener("scroll", () => { vp.scrollLeft = vp.scrollTop = 0; }); // focus can scroll overflow:hidden; undo it

/* ---------- top bar ---------- */
$$(".tabs a, .ruler a, .logo, [data-jump]").forEach((a) => a.addEventListener("click", (e) => {
  if (coder()) { e.preventDefault(); scrollTo({ top: 0, behavior: "smooth" }); return; }
  if (!desk.matches) return;
  const el = document.getElementById(a.getAttribute("href").slice(1));
  if (!el) return;
  e.preventDefault();
  centerOn(el, true, Math.max(view.s, defaultScale()));
  $$(".tabs a").forEach((t) => t.classList.toggle("on", t === a));
}));
$$("[data-zoom]").forEach((b) => b.addEventListener("click", () => {
  const d = +b.dataset.zoom;
  if (!d) return fit();
  setGlide(true);
  zoomAt(d > 0 ? 1.25 : 0.8);
}));
$("[data-reset-view]")?.addEventListener("click", resetView);
$("[data-tidy]").addEventListener("click", () => {
  positions = {};
  store.set(POS, positions);
  $$(".item[id]").forEach((el) => {
    const home = el.dataset.home;
    if (home) { const [x, y] = home.split(","); el.style.setProperty("--x", x); el.style.setProperty("--y", y); }
  });
});

/* ---------- switches: light/dark theme, desk/coder mode (initial values set in <head>) ---------- */
const SWITCHES = { theme: ["light", "dark"], mode: ["desk", "coder"] };
$$("[data-toggle]").forEach((b) => {
  const key = b.dataset.toggle, [off, on] = SWITCHES[key];
  const sync = () => b.setAttribute("aria-checked", root.dataset[key] === on);
  sync();
  const flip = () => {
    root.dataset[key] = root.dataset[key] === on ? off : on;
    store.set("desk:" + key, root.dataset[key]);
    sync();
    if (key === "mode") { scrollTo(0, 0); if (!coder()) start(); } // board was display:none, re-centre it
  };
  // crossfade says "same content, different view"; browsers without View Transitions switch instantly
  b.addEventListener("click", () => (document.startViewTransition && !reduceMotion.matches ? document.startViewTransition(flip) : flip()));
});

$$("[data-switch]").forEach((b) => b.addEventListener("click", () => $(`[data-toggle="${b.dataset.switch}"]`).click()));

/* ---------- github contribution graph (fills every [data-contrib]) ---------- */
(() => {
  const USER = "codealisha99";
  const boxes = $$("[data-contrib]");
  const cell = (cls, title) => { const i = document.createElement("i"); i.className = cls; if (title) i.title = title; return i; };
  const fail = () => boxes.forEach((b) => {
    const p = document.createElement("p"); p.className = "contrib-msg";
    p.innerHTML = `couldn’t load the graph — <a href="https://github.com/${USER}" target="_blank" rel="noopener">see it on GitHub →</a>`;
    b.replaceChildren(p);
  });
  // third-party API: give up after 8s and show the GitHub link instead of "loading…" forever.
  // AbortSignal.timeout is missing on Safari < 16; there we just fetch without a timeout.
  fetch(`https://github-contributions-api.jogruber.de/v4/${USER}?y=last`, { signal: AbortSignal.timeout?.(8000) })
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error("HTTP " + r.status))))
    .then(({ contributions: days }) => {
      if (!Array.isArray(days) || !days.length) throw new Error("unexpected response shape");
      const total = days.reduce((n, d) => n + (Number(d.count) || 0), 0);
      const lead = new Date(days[0].date + "T00:00").getDay(); // grid rows are Sun..Sat
      boxes.forEach((b) => {
        const grid = document.createElement("div");
        grid.className = "contrib-grid";
        grid.append(
          ...Array.from({ length: lead }, () => cell("pad")),
          ...days.map((d) => cell("l" + Math.min(4, Math.max(0, d.level | 0)), `${d.count} contribution${d.count === 1 ? "" : "s"} on ${d.date}`)),
        );
        const foot = document.createElement("p");
        foot.className = "contrib-foot";
        const sum = document.createElement("a");
        sum.href = `https://github.com/${USER}`; sum.target = "_blank"; sum.rel = "noopener";
        sum.textContent = `${total.toLocaleString()} contributions in the last year`;
        const key = document.createElement("span");
        key.className = "contrib-key";
        key.append("less", ...[0, 1, 2, 3, 4].map((l) => cell("l" + l)), "more");
        foot.append(sum, key);
        b.replaceChildren(grid, foot);
        b.scrollLeft = b.scrollWidth; // narrow screens: show the most recent weeks first
      });
    })
    .catch((e) => { console.warn("contribution graph failed", e); fail(); });
})();

/* ---------- visitor stickies ---------- */
const NOTES = "desk:notes";
const COLORS = ["lime", "pink", "lilac", "peach"];
const isNote = (n) => n && typeof n.id === "string" && /^note-[a-z0-9]+$/.test(n.id)
  && typeof n.text === "string" && isPos(n) && isNum(n.r) && isNum(n.t);
const loaded = store.get(NOTES, []);
let notes = Array.isArray(loaded) ? loaded.filter(isNote) : [];

function renderNote(n) {
  const el = document.createElement("div");
  el.className = `item sticky ${COLORS.includes(n.color) ? n.color : "lime"}`;
  el.id = n.id;
  el.style.cssText = `--x:${n.x}px;--y:${n.y}px;--r:${n.r}deg`;
  el.dataset.home = `${n.x}px,${n.y}px`;
  el.textContent = n.text; // textContent: visitor text is never parsed as HTML
  const meta = document.createElement("small");
  meta.textContent = "— you, " + new Date(n.t).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const del = document.createElement("button");
  del.className = "del"; del.type = "button"; del.textContent = "×"; del.setAttribute("aria-label", "Remove this note");
  del.addEventListener("click", () => {
    notes = notes.filter((m) => m.id !== n.id);
    store.set(NOTES, notes);
    el.remove();
  });
  el.append(meta, del);
  const pin = document.createElement("span"); pin.className = "pin"; el.prepend(pin);
  place(el);
  $("#notepad").after(el);
  return el;
}

$("#notepad").addEventListener("submit", (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const text = form.querySelector("textarea").value.trim().slice(0, 140);
  if (!text) return;
  const n = {
    id: "note-" + Date.now().toString(36),
    text,
    color: new FormData(form).get("c"),
    // new notes pile onto my sticky cluster, never over the receipt
    x: 260 + (notes.length % 4) * 70,
    y: 250 + (notes.length % 3) * 60,
    r: +(Math.random() * 8 - 4).toFixed(1),
    t: Date.now(),
  };
  notes = [...notes, n];
  store.set(NOTES, notes);
  const el = renderNote(n);
  el.style.zIndex = ++z;
  form.reset();
  if (desk.matches) centerOn(el);
});

/* ---------- whiteboard ---------- */
(() => {
  const wb = $("#whiteboard"), cv = $("canvas", wb), ctx = cv.getContext("2d");
  const KEY = "desk:wb";
  let color = "#1d1b2f", erasing = false, last = null;
  ctx.lineCap = ctx.lineJoin = "round";

  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch { /* storage blocked: start with a blank board */ }
  if (saved?.startsWith("data:image/png")) {
    const img = new Image();
    img.onload = () => { ctx.drawImage(img, 0, 0); wb.classList.add("drawn"); };
    img.src = saved;
  }
  // board can be scaled/rotated; map client coords back to canvas pixels
  const pt = (e) => {
    const r = cv.getBoundingClientRect();
    return { x: (e.clientX - r.left) * (cv.width / r.width), y: (e.clientY - r.top) * (cv.height / r.height) };
  };
  cv.addEventListener("pointerdown", (e) => {
    cv.setPointerCapture(e.pointerId);
    last = pt(e);
    wb.classList.add("drawn");
  });
  cv.addEventListener("pointermove", (e) => {
    if (!last) return;
    const p = pt(e);
    ctx.globalCompositeOperation = erasing ? "destination-out" : "source-over";
    ctx.strokeStyle = color;
    ctx.lineWidth = erasing ? 40 : 6 + Math.min(4, (e.pressure || 0.5) * 4);
    ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke();
    last = p;
  });
  const up = () => {
    if (!last) return;
    last = null;
    try { localStorage.setItem(KEY, cv.toDataURL()); } catch (e) { console.warn("whiteboard too big to save", e); }
  };
  cv.addEventListener("pointerup", up);
  cv.addEventListener("pointercancel", up);

  $$(".marker", wb).forEach((m) => m.addEventListener("click", () => {
    color = m.dataset.color; erasing = false;
    $$(".marker", wb).forEach((o) => o.setAttribute("aria-pressed", o === m));
  }));
  $("[data-erase]", wb).addEventListener("click", () => {
    ctx.clearRect(0, 0, cv.width, cv.height);
    try { localStorage.removeItem(KEY); } catch { /* storage blocked: nothing to remove */ }
    wb.classList.remove("drawn");
  });
})();

/* ---------- voice notes: real audio if data-src, otherwise read aloud ---------- */
(() => {
  let current = null; // { el, stop }
  const stopCurrent = () => { current?.stop(); current = null; };
  $$(".cassette").forEach((c) => {
    const btn = $("button", c);
    const done = () => { c.classList.remove("playing"); btn.textContent = "▶"; };
    btn.addEventListener("click", () => {
      const wasMe = current?.el === c;
      stopCurrent();
      if (wasMe) return;
      c.classList.add("playing"); btn.textContent = "■";
      if (c.dataset.src) {
        const audio = new Audio(c.dataset.src);
        audio.onended = () => { done(); current = null; };
        audio.play().catch((e) => { console.warn("audio failed", e); done(); });
        current = { el: c, stop: () => { audio.pause(); done(); } };
      } else if ("speechSynthesis" in window) {
        const u = new SpeechSynthesisUtterance(c.dataset.say);
        u.rate = 0.98; u.pitch = 1.1;
        u.onend = u.onerror = () => { done(); if (current?.el === c) current = null; };
        speechSynthesis.speak(u);
        current = { el: c, stop: () => { speechSynthesis.cancel(); done(); } };
      } else {
        done();
        alert(c.dataset.say);
      }
    });
  });
})();

/* ---------- tv: static until you press play, then a real screen recording of the live site ---------- */
(() => {
  const tv = $("#video"), cv = $(".screen canvas", tv), ctx = cv.getContext("2d");
  const video = $("video", tv), btn = $(".tv-play", tv), text = $(".screen-text", tv);
  const img = ctx.createImageData(cv.width, cv.height);
  let timer = 0;
  const frame = () => {
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) { const v = Math.random() * 255; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; }
    ctx.putImageData(img, 0, 0);
  };
  frame();
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
    new IntersectionObserver(([e]) => {
      clearInterval(timer);
      if (e.isIntersecting && !tv.classList.contains("on")) timer = setInterval(frame, 70);
    }).observe(cv);
  }
  const setPlaying = (on) => {
    tv.classList.toggle("on", on);
    btn.textContent = on ? "❚❚" : "▶";
    btn.setAttribute("aria-label", on ? "Pause demo tape" : "Play demo tape");
    if (on) clearInterval(timer);
  };
  video.addEventListener("play", () => setPlaying(true));
  video.addEventListener("pause", () => setPlaying(false));
  // the tape is WebM; browsers that can't play it get a link to the live site instead of a dead button
  const cannotPlay = !video.canPlayType('video/webm; codecs="vp9"');
  const offerLive = () => {
    text.replaceChildren("can’t play this tape here", document.createElement("br"));
    const a = document.createElement("a");
    a.href = tv.dataset.live; a.target = "_blank"; a.rel = "noopener"; a.textContent = "watch it live ↗";
    text.append(a);
  };
  btn.addEventListener("click", () => {
    if (cannotPlay) return offerLive();
    if (!video.paused) return video.pause();
    video.play().catch((e) => { console.warn("demo tape failed", e); offerLive(); });
  });
})();

/* ---------- dialogs, PDF viewer, save PDF & print ---------- */
const RESUME_PDF = "assets/Alisha_Karma_Resume.pdf";
let pdfRendered = false;

async function renderResumePdf() {
  if (pdfRendered) return;
  const host = $("#pdf-pages");
  if (!host) return;
  try {
    const pdfjsLib = await import("https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.8.69/pdf.min.mjs");
    pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.8.69/pdf.worker.min.mjs";
    const pdf = await pdfjsLib.getDocument(RESUME_PDF).promise;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const targetWidth = Math.max(320, Math.min(host.clientWidth - 32 || 820, 960));
    host.replaceChildren();
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const base = page.getViewport({ scale: 1 });
      const scale = targetWidth / base.width;
      const vpPage = page.getViewport({ scale: scale * dpr });
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(vpPage.width);
      canvas.height = Math.floor(vpPage.height);
      canvas.style.width = `${Math.floor(base.width * scale)}px`;
      canvas.style.height = `${Math.floor(base.height * scale)}px`;
      await page.render({ canvasContext: canvas.getContext("2d"), viewport: vpPage }).promise;
      host.append(canvas);
    }
    pdfRendered = true;
  } catch (err) {
    console.warn("PDF.js fallback to iframe", err);
    const iframe = document.createElement("iframe");
    iframe.className = "resume-pdf";
    iframe.src = `${RESUME_PDF}#view=FitH`;
    iframe.title = "Alisha Karma Résumé PDF";
    host.replaceChildren(iframe);
  }
}

$$("[data-open]").forEach((b) => b.addEventListener("click", () => {
  const dlg = $("#" + b.dataset.open);
  dlg?.showModal();
  if (b.dataset.open === "resume") renderResumePdf();
}));
$$("dialog").forEach((d) => d.addEventListener("click", (e) => { if (e.target === d) d.close(); }));

async function saveResumePdf(e) {
  e.preventDefault();
  try {
    const res = await fetch(RESUME_PDF);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "Alisha_Karma_Resume.pdf";
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (err) {
    console.error("Failed to download résumé PDF", err);
    alert("Could not download Alisha_Karma_Resume.pdf. Please try again.");
  }
}
$$("[data-save-pdf]").forEach((a) => a.addEventListener("click", saveResumePdf));

function printResumePdf() {
  const dlg = $("#resume");
  const frame = $("#resume iframe");
  if (dlg?.open && frame?.contentWindow) {
    try {
      frame.contentWindow.focus();
      frame.contentWindow.print();
      return;
    } catch {
      // Fall through to temporary rendered iframe
    }
  }
  const tmp = document.createElement("iframe");
  tmp.src = RESUME_PDF;
  tmp.style.cssText = "position:fixed;right:0;bottom:0;width:1px;height:1px;opacity:0;pointer-events:none;border:0;";
  tmp.addEventListener("load", () => {
    try {
      tmp.contentWindow.focus();
      tmp.contentWindow.print();
    } catch {
      window.open(RESUME_PDF, "_blank", "noopener");
    }
    setTimeout(() => tmp.remove(), 60000);
  }, { once: true });
  document.body.append(tmp);
}
$$("[data-print]").forEach((b) => b.addEventListener("click", printResumePdf));

/* ---------- boot ---------- */
$$(".item[id]").forEach((el) => {
  el.dataset.home ||= `${el.style.getPropertyValue("--x")},${el.style.getPropertyValue("--y")}`;
  place(el);
});
notes.forEach(renderNote);
function start() {
  if (coder()) return;
  if (!desk.matches) {
    board.style.transform = "";
    vp.style.backgroundSize = "";
    vp.style.backgroundPosition = "";
    return;
  }
  const target = location.hash && document.getElementById(location.hash.slice(1));
  centerOn(target || $("#intro"), false, defaultScale());
}
// first load: things settle onto the pegboard in a ripple outward from the intro (≤ ~1.1s, never blocks input)
function settle() {
  if (coder() || !desk.matches || reduceMotion.matches) return;
  const o = $("#intro"), ox = o.offsetLeft + o.offsetWidth / 2, oy = o.offsetTop + o.offsetHeight / 2;
  $$(".board > .item").forEach((el) => {
    const d = Math.hypot(el.offsetLeft + el.offsetWidth / 2 - ox, el.offsetTop + el.offsetHeight / 2 - oy);
    el.style.setProperty("--d", Math.round(Math.min(600, d * 0.3)) + "ms");
  });
  board.classList.add("settle");
  setTimeout(() => board.classList.remove("settle"), 1200);
}
start();
settle();
desk.addEventListener("change", start);
const hideHint = () => $(".hint")?.classList.add("gone");
vp.addEventListener("pointerdown", hideHint, { once: true });
vp.addEventListener("wheel", hideHint, { once: true, passive: true });
setTimeout(hideHint, 12000);
