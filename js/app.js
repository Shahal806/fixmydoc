import * as ops from "./ops.js";

// ---------- tool definitions ----------

const TOOLS = {
  merge: {
    title: "Merge",
    help: "Put PDFs in the order you want, then combine them into one file. Drag to reorder.",
    accepts: "pdf", single: false, run: "Merge and download",
    empty: ["Add the PDFs to combine", "Choose two or more PDFs, or drop them anywhere on the desk."],
  },
  organize: {
    title: "Rearrange pages",
    help: "Drag pages into a new order, turn them, or take them out. Add more PDFs to mix their pages in.",
    accepts: "pdf", single: false, run: "Save and download",
    empty: ["Add a PDF to rearrange", "Every page appears on the desk so you can move, turn or remove it."],
  },
  split: {
    title: "Split",
    help: "Click between two pages to cut there, or choose a fixed split below. Several parts download as a .zip.",
    accepts: "pdf", single: true, run: "Split and download",
    empty: ["Add a PDF to split", "You'll see every page and can cut between any two of them."],
  },
  img2pdf: {
    title: "Images to PDF",
    help: "Each image becomes one page. Drag to change the order.",
    accepts: "image", single: false, run: "Make PDF and download",
    empty: ["Add photos or scans", "JPG, PNG, WebP and most other image types work."],
  },
  pdf2img: {
    title: "PDF to images",
    help: "Saves every page as a picture. Several pages download as a .zip.",
    accepts: "pdf", single: true, run: "Convert and download",
    empty: ["Add a PDF to convert", "Choose the picture type and sharpness below once it's loaded."],
  },
  pdf2txt: {
    title: "PDF to text",
    help: "Pulls out the text so you can copy or save it. Scanned pages have no text to pull out.",
    accepts: "pdf", single: true, run: "Download .txt",
    empty: ["Add a PDF to read", "The text appears here, page by page."],
  },
  watermark: {
    title: "Watermark",
    help: "Stamps the same text across every page. The preview shows roughly where it lands.",
    accepts: "pdf", single: true, run: "Stamp and download",
    empty: ["Add a PDF to stamp", "Type your watermark text below once it's loaded."],
  },
  numbers: {
    title: "Page numbers",
    help: "Adds a number to every page. Turned pages are numbered the right way up.",
    accepts: "pdf", single: true, run: "Number and download",
    empty: ["Add a PDF to number", "Pick the position and style below once it's loaded."],
  },
  compress: {
    title: "Compress",
    help: "Redraws each page as an image to shrink the file. Works best on scans. Text won't be selectable afterwards.",
    accepts: "pdf", single: true, run: "Compress and download",
    empty: ["Add a PDF to shrink", "You'll see the size before and after."],
  },
};

const state = {
  tool: "merge",
  pdfs: [],        // { id, name, bytes, view, pageCount, sizes:[{w,h}] }
  images: [],      // { id, name, blob, url }
  pages: [],       // organize: { key, file, index, turn, removed }
  cuts: new Set(), // split: cut after page index
  active: 0,       // single-file tools: which pdf
  text: null,      // pdf2txt result
  busy: false,
  opt: {
    splitMode: "cuts", splitEvery: 2,
    paper: "fit", margin: 18,
    imgFormat: "png", dpi: 150,
    wmText: "CONFIDENTIAL", wmSize: 60, wmOpacity: 0.18, wmColor: "#1D3B8F", wmDiagonal: true,
    numPos: "bottom-center", numStyle: "n", numStart: 1, numSize: 10,
    level: "balanced",
  },
};

let uid = 0;
const $ = (s, el = document) => el.querySelector(s);
const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") n.className = v;
    else if (k === "html") n.innerHTML = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (v === true) n.setAttribute(k, "");
    else if (v !== false && v != null) n.setAttribute(k, v);
  }
  for (const k of kids.flat()) if (k != null) n.append(k);
  return n;
};

const ICON = {
  left: '<svg viewBox="0 0 20 20"><path d="M12 4l-6 6 6 6"/></svg>',
  right: '<svg viewBox="0 0 20 20"><path d="M8 4l6 6-6 6"/></svg>',
  ccw: '<svg viewBox="0 0 20 20"><path d="M4 8a6.5 6.5 0 1 1 1.6 6.4"/><path d="M4 3.5V8h4.5"/></svg>',
  cw: '<svg viewBox="0 0 20 20"><path d="M16 8a6.5 6.5 0 1 0-1.6 6.4"/><path d="M16 3.5V8h-4.5"/></svg>',
  remove: '<svg viewBox="0 0 20 20"><path d="M5 5l10 10M15 5L5 15"/></svg>',
  restore: '<svg viewBox="0 0 20 20"><path d="M4 10a6 6 0 1 0 2-4.5"/><path d="M4 3.5V7h3.5"/></svg>',
  cut: '<svg viewBox="0 0 20 20"><circle cx="6" cy="15" r="2.4"/><circle cx="14" cy="15" r="2.4"/><path d="M7.6 13.3L14 3M12.4 13.3L6 3"/></svg>',
  blank: '<svg viewBox="0 0 48 48"><path d="M14 8h14l8 8v24H14z"/><path d="M28 8v8h8M20 26h10M20 32h10"/></svg>',
};

// ---------- small UI helpers ----------

let toastTimer;
function toast(msg, kind = "") {
  const t = $("#toast");
  t.textContent = msg;
  t.className = `toast ${kind}`;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), kind === "error" ? 7000 : 4500);
}

function download({ blob, name }) {
  const url = URL.createObjectURL(blob);
  const a = el("a", { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

const fmtSize = (b) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

// ---------- thumbnails ----------

const thumbCache = new Map(); // key -> Promise<url>
const queue = [];
let running = 0;
function thumb(file, pageIndex) {
  const key = `${file.id}:${pageIndex}`;
  if (!thumbCache.has(key)) {
    thumbCache.set(key, new Promise((resolve) => {
      queue.push(async () => {
        try {
          const canvas = await ops.renderPage(file.view, pageIndex + 1, 320);
          const blob = await new Promise((r) => canvas.toBlob(r, "image/jpeg", 0.85));
          canvas.width = canvas.height = 0;
          resolve(URL.createObjectURL(blob));
        } catch { resolve(null); }
      });
      pump();
    }));
  }
  return thumbCache.get(key);
}
function pump() {
  while (running < 2 && queue.length) {
    running++;
    queue.shift()().finally(() => { running--; pump(); });
  }
}

const watcher = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    watcher.unobserve(e.target);
    e.target._load?.();
  }
}, { rootMargin: "400px" });

// A sheet of paper showing one page. `turn` rotates it on the desk.
function sheet(file, pageIndex, { turn = 0, stacked = false, overlay = null } = {}) {
  const box = el("div", { class: `sheet${stacked ? " stacked" : ""}` });
  const ph = el("div", { class: "paper placeholder" });
  box.append(ph);
  box._load = async () => {
    const url = await thumb(file, pageIndex);
    if (!url) return;
    const img = el("img", { class: "paper", src: url, alt: `Page ${pageIndex + 1} of ${file.name}`, draggable: "false" });
    img.onload = () => fitTurn(box, img, turn);
    ph.replaceWith(img);
  };
  watcher.observe(box);
  if (overlay) box.append(overlay);
  return box;
}

function fitTurn(box, img, turn) {
  const sideways = turn % 180 !== 0;
  let scale = 1;
  if (sideways) {
    const bw = box.clientWidth, bh = box.clientHeight;
    const iw = img.clientWidth, ih = img.clientHeight;
    scale = Math.min(bw / ih, bh / iw) / Math.min(bw / iw, bh / ih) || 1;
    scale = Math.min(scale, 1);
  }
  img.style.transform = `rotate(${turn}deg) scale(${scale})`;
}

function toolButtons(list) {
  return el("div", { class: "tools" }, list.map(([icon, label, fn, cls = ""]) =>
    el("button", { type: "button", class: cls, "aria-label": label, title: label, html: ICON[icon], onclick: fn })));
}

// ---------- drag to reorder (pointer based, works with touch) ----------

function sortable(container, items, onDone) {
  let drag = null;
  container.addEventListener("pointerdown", (e) => {
    const cell = e.target.closest(".cell");
    if (!cell || e.target.closest("button") || e.button > 0) return;
    drag = { cell, from: Number(cell.dataset.i), x: e.clientX, y: e.clientY, started: false, target: null };
    cell.setPointerCapture(e.pointerId);
  });
  container.addEventListener("pointermove", (e) => {
    if (!drag) return;
    if (!drag.started) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
      drag.started = true;
      const src = drag.cell.querySelector(".paper");
      const r = src.getBoundingClientRect();
      drag.ghost = src.cloneNode(true);
      Object.assign(drag.ghost.style, { width: `${r.width}px`, height: `${r.height}px`, left: "0", top: "0" });
      drag.ghost.classList.add("ghost-sheet");
      drag.dx = e.clientX - r.left; drag.dy = e.clientY - r.top;
      document.body.append(drag.ghost);
      drag.cell.classList.add("dragging");
    }
    drag.ghost.style.translate = `${e.clientX - drag.dx}px ${e.clientY - drag.dy}px`;
    autoScroll(e.clientY);
    const cells = [...container.querySelectorAll(".cell")];
    let best = null, bestD = Infinity;
    for (const c of cells) {
      const r = c.getBoundingClientRect();
      const d = Math.hypot(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2));
      if (d < bestD) { bestD = d; best = c; }
    }
    cells.forEach((c) => c.classList.remove("drop-before", "drop-after"));
    if (best) {
      const r = best.getBoundingClientRect();
      const after = e.clientX > r.left + r.width / 2;
      best.classList.add(after ? "drop-after" : "drop-before");
      drag.target = Number(best.dataset.i) + (after ? 1 : 0);
    }
  });
  const end = () => {
    if (!drag) return;
    const d = drag; drag = null;
    if (!d.started) return;
    d.ghost.remove();
    if (d.target != null) {
      let to = d.target;
      if (to > d.from) to--;
      if (to !== d.from) {
        const [moved] = items.splice(d.from, 1);
        items.splice(to, 0, moved);
      }
    }
    onDone();
  };
  container.addEventListener("pointerup", end);
  container.addEventListener("pointercancel", end);
}

function autoScroll(y) {
  const desk = $("#desk");
  const r = desk.getBoundingClientRect();
  if (y < r.top + 60) desk.scrollBy(0, -14);
  else if (y > r.bottom - 60) desk.scrollBy(0, 14);
}

function move(arr, i, by) {
  const j = i + by;
  if (j < 0 || j >= arr.length) return;
  [arr[i], arr[j]] = [arr[j], arr[i]];
  render();
}

// ---------- adding files ----------

async function addFiles(fileList) {
  const t = TOOLS[state.tool];
  const files = [...fileList];
  if (!files.length) return;
  if (t.accepts === "image") {
    const imgs = files.filter((f) => f.type.startsWith("image/"));
    if (imgs.length < files.length) toast("Only images can be added here. Other files were left out.");
    for (const f of imgs) state.images.push({ id: ++uid, name: f.name, blob: f, url: URL.createObjectURL(f) });
    return render();
  }
  const pdfs = files.filter((f) => f.type === "application/pdf" || /\.pdf$/i.test(f.name));
  if (pdfs.length < files.length) toast("Only PDFs can be added here. Other files were left out.");
  setBusy("Opening…");
  const added = [];
  for (const f of pdfs) {
    try {
      const bytes = new Uint8Array(await f.arrayBuffer());
      const view = await ops.openForView(bytes);
      const pdf = { id: ++uid, name: f.name, bytes, view, pageCount: view.numPages };
      state.pdfs.push(pdf);
      added.push(pdf);
    } catch (err) {
      toast(err instanceof ops.UserError ? `${f.name}: ${err.message}` : `${f.name} couldn't be opened.`, "error");
    }
  }
  setBusy(false);
  for (const pdf of added) {
    for (let i = 0; i < pdf.pageCount; i++) state.pages.push({ key: `${pdf.id}:${i}:${++uid}`, file: pdf, index: i, turn: 0, removed: false });
  }
  if (TOOLS[state.tool].single && added.length) state.active = state.pdfs.indexOf(added[0]);
  state.cuts.clear();
  state.text = null;
  render();
  if (state.tool === "pdf2txt") extractText();
}

function clearAll() {
  state.pdfs.forEach((p) => p.view.destroy());
  state.images.forEach((i) => URL.revokeObjectURL(i.url));
  for (const p of thumbCache.values()) p.then((u) => u && URL.revokeObjectURL(u));
  thumbCache.clear();
  Object.assign(state, { pdfs: [], images: [], pages: [], active: 0, text: null });
  state.cuts.clear();
  render();
}

// ---------- rendering ----------

const surface = $("#surface");
const opts = $("#options");

function current() { return state.pdfs[state.active] || state.pdfs[0]; }

function render() {
  const t = TOOLS[state.tool];
  document.querySelectorAll(".rail button").forEach((b) => {
    if (b.dataset.tool === state.tool) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  });
  $("#tool-title").textContent = t.title;
  $("#tool-help").textContent = t.help;
  $("#picker").accept = t.accepts === "image" ? "image/*" : "application/pdf,.pdf";
  $("#picker").multiple = !t.single || t.accepts === "image";
  surface.replaceChildren();
  opts.replaceChildren();

  const hasWork = t.accepts === "image" ? state.images.length > 0 : state.pdfs.length > 0;
  $("#add-more").hidden = !hasWork;
  $("#clear").hidden = !hasWork;
  $("#add-more").textContent = t.accepts === "image" ? "Add images" : t.single ? "Choose another PDF" : "Add PDFs";

  if (!hasWork) {
    surface.append(emptyState(t));
    setSummary("");
    setRun(t.run, false);
    return;
  }
  VIEWS[state.tool]();
}

function emptyState(t) {
  return el("div", { class: "empty" },
    el("div", { class: "blank", html: ICON.blank }),
    el("div", {},
      el("h3", {}, t.empty[0]),
      el("p", {}, t.empty[1]),
      el("button", { class: "primary", type: "button", onclick: () => $("#picker").click() }, t.accepts === "image" ? "Choose images" : t.single ? "Choose a PDF" : "Choose PDFs")));
}

function setSummary(html) { $("#summary").innerHTML = html; }
function setRun(label, enabled) {
  const b = $("#run");
  if (!state.busy) b.textContent = label;
  b.disabled = !enabled || state.busy;
}
function setBusy(label) {
  state.busy = !!label;
  const b = $("#run");
  if (label) { b.disabled = true; b.innerHTML = `<span class="busy">${label}</span>`; }
  else { b.textContent = TOOLS[state.tool].run; }
}

function seg(name, choices, value, onPick) {
  return el("div", { class: "seg", role: "group", "aria-label": name },
    choices.map(([v, label]) => el("button", { type: "button", "aria-pressed": String(v === value), onclick: () => onPick(v) }, label)));
}
function fileChooser() {
  if (state.pdfs.length < 2) return null;
  const s = el("select", { onchange: (e) => { state.active = Number(e.target.value); state.text = null; state.cuts.clear(); render(); if (state.tool === "pdf2txt") extractText(); } },
    state.pdfs.map((p, i) => el("option", { value: i, selected: i === state.active }, p.name)));
  return el("label", {}, "File", s);
}

// One-file page strip used by several tools; overlayFn adds a preview on each page.
function pageGrid(file, overlayFn) {
  const grid = el("div", { class: "sheets" });
  for (let i = 0; i < file.pageCount; i++) {
    grid.append(el("div", { class: "cell" },
      sheet(file, i, { overlay: overlayFn?.(i) }),
      el("div", { class: "label" }, `Page ${i + 1}`)));
  }
  return grid;
}

const VIEWS = {
  merge() {
    const grid = el("div", { class: "sheets" });
    state.pdfs.forEach((f, i) => {
      grid.append(el("div", { class: "cell", "data-i": i },
        el("div", { style: "position:relative;width:100%;display:grid;place-items:center" },
          sheet(f, 0, { stacked: f.pageCount > 1 }),
          f.pageCount > 1 ? el("span", { class: "count" }, String(f.pageCount)) : null),
        el("div", { class: "label", title: f.name }, el("strong", {}, f.name)),
        toolButtons([["left", "Move earlier", () => move(state.pdfs, i, -1)], ["right", "Move later", () => move(state.pdfs, i, 1)], ["remove", `Remove ${f.name}`, () => removePdf(f), "danger"]])));
    });
    sortable(grid, state.pdfs, render);
    surface.append(grid);
    const pages = state.pdfs.reduce((s, f) => s + f.pageCount, 0);
    setSummary(`<strong>${plural(state.pdfs.length, "file")}</strong>, ${plural(pages, "page")}`);
    if (state.pdfs.length < 2) opts.append(el("span", { class: "note" }, "Add at least one more PDF to merge."));
    setRun(TOOLS.merge.run, state.pdfs.length >= 2);
  },

  organize() {
    const grid = el("div", { class: "sheets" });
    const multi = state.pdfs.length > 1;
    state.pages.forEach((p, i) => {
      const cell = el("div", { class: `cell${p.removed ? " removed" : ""}`, "data-i": i },
        sheet(p.file, p.index, { turn: p.turn }),
        p.removed ? el("span", { class: "stamp" }, "Removed") : null,
        el("div", { class: "label", title: p.file.name }, el("strong", {}, `${i + 1}`), multi ? ` ${ops.baseName(p.file.name)} p${p.index + 1}` : ` (was ${p.index + 1})`),
        toolButtons(p.removed
          ? [["restore", "Put page back", () => { p.removed = false; render(); }]]
          : [["ccw", "Turn left", () => turn(p, -90, cell)], ["cw", "Turn right", () => turn(p, 90, cell)], ["left", "Move earlier", () => move(state.pages, i, -1)], ["right", "Move later", () => move(state.pages, i, 1)], ["remove", "Remove page", () => { p.removed = true; render(); }, "danger"]]));
      grid.append(cell);
    });
    sortable(grid, state.pages, render);
    surface.append(grid);
    const kept = state.pages.filter((p) => !p.removed).length;
    const removed = state.pages.length - kept;
    setSummary(`<strong>${plural(kept, "page")}</strong> kept${removed ? `, ${removed} removed` : ""}`);
    setRun(TOOLS.organize.run, kept > 0);
  },

  split() {
    const f = current();
    const o = state.opt;
    const groups = splitGroups(f.pageCount);
    const row = el("div", { class: "split-row" });
    const partOf = new Map();
    groups.forEach((g, gi) => g.forEach((p) => partOf.set(p, gi)));
    for (let i = 0; i < f.pageCount; i++) {
      const starts = i === 0 || partOf.get(i) !== partOf.get(i - 1);
      row.append(el("div", { class: "cell" },
        sheet(f, i),
        el("div", { class: "label" }, `Page ${i + 1}`, groups.length > 1 && starts ? el("div", { class: "part-tag" }, `Part ${partOf.get(i) + 1}`) : null)));
      if (i < f.pageCount - 1) {
        const cut = partOf.get(i) !== partOf.get(i + 1);
        row.append(el("div", { class: "gap" }, el("button", {
          type: "button", html: ICON.cut, "aria-pressed": String(cut), disabled: o.splitMode !== "cuts",
          "aria-label": `${cut ? "Remove cut" : "Cut"} between page ${i + 1} and ${i + 2}`, title: cut ? "Remove this cut" : "Cut here",
          onclick: () => { state.cuts.has(i) ? state.cuts.delete(i) : state.cuts.add(i); render(); },
        })));
      }
    }
    surface.append(row);
    opts.append(...[fileChooser(),
      seg("Split mode", [["cuts", "Where I cut"], ["every", "Every page"], ["chunk", "Every few pages"]], o.splitMode, (v) => { o.splitMode = v; render(); }),
      o.splitMode === "chunk" ? el("label", {}, "Pages per part", el("input", { type: "number", min: 1, max: f.pageCount, value: o.splitEvery, onchange: (e) => { o.splitEvery = Math.max(1, Math.min(f.pageCount, Number(e.target.value) || 1)); render(); } })) : null,
    ].filter(Boolean));
    setSummary(`<strong>${plural(groups.length, "part")}</strong> from ${plural(f.pageCount, "page")}`);
    if (o.splitMode === "cuts" && groups.length < 2) opts.append(el("span", { class: "note" }, f.pageCount > 1 ? "Click the scissors between pages to cut." : "This PDF has only one page."));
    setRun(TOOLS.split.run, groups.length > 1);
  },

  img2pdf() {
    const grid = el("div", { class: "sheets" });
    state.images.forEach((im, i) => {
      grid.append(el("div", { class: "cell", "data-i": i },
        el("div", { class: "sheet" }, el("img", { class: "paper", src: im.url, alt: im.name, draggable: "false" })),
        el("div", { class: "label", title: im.name }, el("strong", {}, `${i + 1}`), ` ${im.name}`),
        toolButtons([["left", "Move earlier", () => move(state.images, i, -1)], ["right", "Move later", () => move(state.images, i, 1)], ["remove", `Remove ${im.name}`, () => { URL.revokeObjectURL(im.url); state.images.splice(i, 1); render(); }, "danger"]])));
    });
    sortable(grid, state.images, render);
    surface.append(grid);
    const o = state.opt;
    opts.append(el("label", {}, "Page size", seg("Page size", [["fit", "Same as image"], ["a4", "A4"], ["letter", "Letter"]], o.paper, (v) => { o.paper = v; render(); })));
    if (o.paper !== "fit") opts.append(el("label", {}, "Margin", seg("Margin", [[0, "None"], [18, "Small"], [40, "Wide"]], o.margin, (v) => { o.margin = v; render(); })));
    setSummary(`<strong>${plural(state.images.length, "image")}</strong>`);
    setRun(TOOLS.img2pdf.run, state.images.length > 0);
  },

  pdf2img() {
    const f = current();
    surface.append(pageGrid(f));
    const o = state.opt;
    opts.append(...[fileChooser(),
      el("label", {}, "Type", seg("Image type", [["png", "PNG"], ["jpg", "JPG"]], o.imgFormat, (v) => { o.imgFormat = v; render(); })),
      el("label", {}, "Sharpness", seg("Sharpness", [[72, "Screen"], [150, "Standard"], [300, "Print"]], o.dpi, (v) => { o.dpi = v; render(); })),
    ].filter(Boolean));
    setSummary(`<strong>${plural(f.pageCount, "page")}</strong> to ${o.imgFormat.toUpperCase()}`);
    setRun(TOOLS.pdf2img.run, true);
  },

  pdf2txt() {
    const f = current();
    opts.append(...[fileChooser()].filter(Boolean));
    if (!state.text) {
      surface.append(el("div", { class: "panel" }, el("p", { class: "busy" }, "Reading text…")));
      setSummary(`<strong>${f.name}</strong>`);
      setRun(TOOLS.pdf2txt.run, false);
      return;
    }
    const joined = joinText(state.text);
    const words = state.text.join(" ").split(/\s+/).filter(Boolean).length;
    if (!words) {
      surface.append(el("div", { class: "panel" },
        el("h3", { style: "margin:0 0 6px" }, "No text found"),
        el("p", { style: "margin:0;color:var(--graphite-soft)" }, "This looks like a scanned PDF, which holds pictures of pages rather than text. Reading text from scans (OCR) isn't part of PDF Desk yet.")));
      setSummary(`<strong>${plural(f.pageCount, "page")}</strong>, no text`);
      setRun(TOOLS.pdf2txt.run, false);
      return;
    }
    const area = el("textarea", { readonly: true, "aria-label": "Extracted text", spellcheck: "false" });
    area.value = joined;
    surface.append(el("div", { class: "panel" }, area,
      el("div", { class: "row" }, el("button", { class: "ghost", type: "button", onclick: async () => {
        try { await navigator.clipboard.writeText(joined); toast("Text copied."); }
        catch { area.select(); toast("Select all and copy with Ctrl+C."); }
      } }, "Copy text"))));
    setSummary(`<strong>${words.toLocaleString()} words</strong> from ${plural(f.pageCount, "page")}`);
    setRun(TOOLS.pdf2txt.run, true);
  },

  watermark() {
    const f = current();
    const o = state.opt;
    surface.append(pageGrid(f, () => {
      const span = el("span", { class: "wm-preview" }, o.wmText);
      Object.assign(span.style, {
        position: "absolute", left: "50%", top: "50%", whiteSpace: "nowrap", fontWeight: "700",
        color: o.wmColor, opacity: String(Math.min(1, o.wmOpacity * 1.6)), pointerEvents: "none",
        fontSize: `${Math.max(7, o.wmSize * 0.26)}px`, fontFamily: "Helvetica, Arial, sans-serif",
        transform: `translate(-50%, -50%) rotate(${o.wmDiagonal ? -54.7 : 0}deg)`,
      });
      return span;
    }));
    opts.append(...[fileChooser(),
      el("label", {}, "Text", el("input", { type: "text", value: o.wmText, maxlength: 60, oninput: (e) => { o.wmText = e.target.value; document.querySelectorAll(".wm-preview").forEach((s) => (s.textContent = o.wmText)); setRun(TOOLS.watermark.run, !!o.wmText.trim()); } })),
      el("label", {}, "Size", el("input", { type: "range", min: 20, max: 140, value: o.wmSize, onchange: (e) => { o.wmSize = Number(e.target.value); render(); } })),
      el("label", {}, "Strength", el("input", { type: "range", min: 5, max: 60, value: Math.round(o.wmOpacity * 100), onchange: (e) => { o.wmOpacity = Number(e.target.value) / 100; render(); } })),
      el("label", {}, "Colour", el("input", { type: "color", value: o.wmColor, onchange: (e) => { o.wmColor = e.target.value; render(); } })),
      seg("Angle", [[true, "Diagonal"], [false, "Straight"]], o.wmDiagonal, (v) => { o.wmDiagonal = v; render(); }),
    ].filter(Boolean));
    setSummary(`<strong>${plural(f.pageCount, "page")}</strong>`);
    setRun(TOOLS.watermark.run, !!o.wmText.trim());
  },

  numbers() {
    const f = current();
    const o = state.opt;
    const total = f.pageCount + o.numStart - 1;
    surface.append(pageGrid(f, (i) => {
      const n = i + o.numStart;
      const label = o.numStyle === "of" ? `Page ${n} of ${total}` : o.numStyle === "dash" ? `– ${n} –` : String(n);
      const [v, h] = o.numPos.split("-");
      const span = el("span", {}, label);
      Object.assign(span.style, {
        position: "absolute", [v]: "6%", fontSize: "9px", color: "var(--graphite)", background: "rgba(227,233,247,.9)", padding: "0 3px", borderRadius: "2px", pointerEvents: "none",
        ...(h === "center" ? { left: "50%", transform: "translateX(-50%)" } : { [h]: "8%" }),
      });
      return span;
    }));
    opts.append(...[fileChooser(),
      el("label", {}, "Position", el("select", { onchange: (e) => { o.numPos = e.target.value; render(); } },
        [["bottom-center", "Bottom middle"], ["bottom-right", "Bottom right"], ["bottom-left", "Bottom left"], ["top-center", "Top middle"], ["top-right", "Top right"], ["top-left", "Top left"]]
          .map(([v, l]) => el("option", { value: v, selected: v === o.numPos }, l)))),
      el("label", {}, "Style", el("select", { onchange: (e) => { o.numStyle = e.target.value; render(); } },
        [["n", "1"], ["dash", "– 1 –"], ["of", "Page 1 of 9"]].map(([v, l]) => el("option", { value: v, selected: v === o.numStyle }, l)))),
      el("label", {}, "Start at", el("input", { type: "number", min: 0, max: 9999, value: o.numStart, onchange: (e) => { o.numStart = Math.max(0, Number(e.target.value) || 1); render(); } })),
      el("label", {}, "Size", el("input", { type: "number", min: 6, max: 24, value: o.numSize, onchange: (e) => { o.numSize = Math.max(6, Math.min(24, Number(e.target.value) || 10)); } })),
    ].filter(Boolean));
    setSummary(`<strong>${plural(f.pageCount, "page")}</strong>`);
    setRun(TOOLS.numbers.run, true);
  },

  compress() {
    const f = current();
    surface.append(pageGrid(f));
    const o = state.opt;
    opts.append(...[fileChooser(),
      el("label", {}, "Strength", seg("Strength", [["light", "Light"], ["balanced", "Balanced"], ["strong", "Strong"]], o.level, (v) => { o.level = v; render(); })),
    ].filter(Boolean));
    setSummary(`<strong>${fmtSize(f.bytes.byteLength)}</strong> now`);
    setRun(TOOLS.compress.run, true);
  },
};

function turn(p, by, cell) {
  p.turn = (p.turn + by + 360) % 360;
  const box = cell.querySelector(".sheet");
  const img = box.querySelector("img.paper");
  if (img) fitTurn(box, img, p.turn);
  else render();
}

function removePdf(f) {
  state.pdfs = state.pdfs.filter((x) => x !== f);
  state.pages = state.pages.filter((p) => p.file !== f);
  state.active = 0;
  f.view.destroy();
  render();
}

function splitGroups(count) {
  const o = state.opt;
  const all = [...Array(count).keys()];
  if (o.splitMode === "every") return all.map((i) => [i]);
  if (o.splitMode === "chunk") {
    const out = [];
    for (let i = 0; i < count; i += o.splitEvery) out.push(all.slice(i, i + o.splitEvery));
    return out;
  }
  const out = [[]];
  for (const i of all) {
    out[out.length - 1].push(i);
    if (state.cuts.has(i) && i < count - 1) out.push([]);
  }
  return out;
}

function joinText(pages) {
  return pages.length === 1 ? pages[0] : pages.map((t, i) => `— Page ${i + 1} —\n${t}`).join("\n\n");
}

async function extractText() {
  const f = current();
  if (!f) return;
  try {
    state.text = await ops.pdfToText(f.view);
  } catch {
    state.text = [""];
  }
  if (state.tool === "pdf2txt" && current() === f) render();
}

// ---------- running a tool ----------

async function run() {
  const t = state.tool;
  const f = current();
  const o = state.opt;
  const progress = (n, total) => setBusy(`Page ${n} of ${total}…`);
  try {
    setBusy("Working…");
    let result;
    if (t === "merge") result = await ops.merge(state.pdfs);
    else if (t === "organize") {
      const kept = state.pages.filter((p) => !p.removed).map((p) => ({ file: p.file, index: p.index, turn: p.turn }));
      const name = state.pdfs.length === 1 ? `${ops.baseName(state.pdfs[0].name)}-rearranged.pdf` : "rearranged.pdf";
      result = await ops.buildFromPages(kept, name);
    }
    else if (t === "split") result = await ops.split(f, splitGroups(f.pageCount));
    else if (t === "img2pdf") result = await ops.imagesToPdf(state.images, { paper: o.paper, margin: o.margin });
    else if (t === "pdf2img") result = await ops.pdfToImages(f, f.view, { dpi: o.dpi, format: o.imgFormat }, progress);
    else if (t === "pdf2txt") result = { blob: new Blob([joinText(state.text)], { type: "text/plain;charset=utf-8" }), name: `${ops.baseName(f.name)}.txt` };
    else if (t === "watermark") {
      if (/[^\x20-\x7E -ÿ]/.test(o.wmText)) throw new ops.UserError("Watermark text can use English letters, numbers and common symbols for now.");
      result = await ops.watermark(f, { text: o.wmText.trim(), size: o.wmSize, opacity: o.wmOpacity, color: o.wmColor, diagonal: o.wmDiagonal });
    }
    else if (t === "numbers") result = await ops.pageNumbers(f, { position: o.numPos, style: o.numStyle, start: o.numStart, size: o.numSize });
    else if (t === "compress") {
      result = await ops.compress(f, f.view, { level: o.level }, progress);
      if (result.after >= result.before) {
        setBusy(false); render();
        return toast(`Already compact: this would grow it to ${fmtSize(result.after)} from ${fmtSize(result.before)}, so nothing was downloaded.`);
      }
      const saved = Math.round((1 - result.after / result.before) * 100);
      download(result);
      setBusy(false); render();
      return toast(`Downloaded ${result.name}: ${fmtSize(result.before)} to ${fmtSize(result.after)}, ${saved}% smaller.`);
    }
    download(result);
    setBusy(false);
    render();
    toast(`Downloaded ${result.name}.`);
  } catch (err) {
    setBusy(false);
    render();
    console.error(err);
    toast(err instanceof ops.UserError ? err.message : "Something went wrong with this file. Try again, or try a different PDF.", "error");
  }
}

// ---------- wiring ----------

document.querySelectorAll(".rail button").forEach((b) => b.addEventListener("click", () => {
  if (state.busy) return;
  state.tool = b.dataset.tool;
  state.text = null;
  state.cuts.clear();
  if (TOOLS[state.tool].single && state.active >= state.pdfs.length) state.active = 0;
  history.replaceState(null, "", `#${state.tool}`);
  render();
  $("#desk").scrollTop = 0;
  if (state.tool === "pdf2txt" && state.pdfs.length) extractText();
}));

$("#picker").addEventListener("change", (e) => { addFiles(e.target.files); e.target.value = ""; });
$("#add-more").addEventListener("click", () => $("#picker").click());
$("#clear").addEventListener("click", clearAll);
$("#run").addEventListener("click", run);

let dragDepth = 0;
const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
window.addEventListener("dragenter", (e) => { if (!hasFiles(e)) return; e.preventDefault(); dragDepth++; $("#drop-veil").hidden = false; });
window.addEventListener("dragover", (e) => { if (hasFiles(e)) e.preventDefault(); });
window.addEventListener("dragleave", (e) => { if (!hasFiles(e)) return; dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) $("#drop-veil").hidden = true; });
window.addEventListener("drop", (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0;
  $("#drop-veil").hidden = true;
  if (!state.busy) addFiles(e.dataTransfer.files);
});

const fromHash = location.hash.slice(1);
if (TOOLS[fromHash]) state.tool = fromHash;
render();
