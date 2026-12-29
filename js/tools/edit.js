/* Edit & sign: editor (text, shapes, highlight, draw, image, white-out), page numbers/headers, watermark, sign, crop, redact, forms, metadata */
'use strict';
(() => {
const { PDFDocument, StandardFonts, rgb, degrees } = PD.L;
const $ = PD.$, $$ = PD.$$, esc = PD.esc;

/* map a displayed (rotated-view) normalized point to PDF user space */
PD.mapPt = (u, v, pg) => {
  const cb = pg.getCropBox(); const W = cb.width, H = cb.height; const r = ((pg.getRotation().angle || 0) % 360 + 360) % 360;
  let x, y;
  if (r === 90) { x = v * W; y = u * H; } else if (r === 180) { x = (1 - u) * W; y = v * H; } else if (r === 270) { x = (1 - v) * W; y = (1 - u) * H; } else { x = u * W; y = (1 - v) * H; }
  return { x: cb.x + x, y: cb.y + y, r };
};
PD.mapBox = (u0, v0, u1, v1, pg) => { const a = PD.mapPt(u0, v0, pg), b = PD.mapPt(u1, v1, pg); return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y), r: a.r }; };
/* displayed size of a page in PDF points */
PD.viewSize = pg => { const cb = pg.getCropBox(); const r = (pg.getRotation().angle || 0) % 180; return r ? { w: cb.height, h: cb.width } : { w: cb.width, h: cb.height }; };

const FONTS = { helv: StandardFonts.Helvetica, helvb: StandardFonts.HelveticaBold, times: StandardFonts.TimesRoman, timesb: StandardFonts.TimesRomanBold, cour: StandardFonts.Courier, helvi: StandardFonts.HelveticaOblique };

/* apply editor objects to a pdf-lib doc. objects: {page, kind, u0,v0,u1,v1, text, size, color, font, opacity, pts, img:{bytes,mime}} (normalized to the displayed page) */
PD.applyObjects = async (doc, objs) => {
  const fonts = {}; const font = async k => fonts[k] || (fonts[k] = await doc.embedFont(FONTS[k] || FONTS.helv));
  const imgs = new Map();
  for (const o of objs) {
    const pg = doc.getPage(o.page); const vs = PD.viewSize(pg); const col = PD.hexRgb(o.color || '#000000');
    if (o.kind === 'rect' || o.kind === 'white' || o.kind === 'hl' || o.kind === 'redact') {
      const b = PD.mapBox(o.u0, o.v0, o.u1, o.v1, pg);
      if (o.kind === 'white') pg.drawRectangle({ ...b, color: rgb(1, 1, 1) });
      else if (o.kind === 'redact') pg.drawRectangle({ ...b, color: rgb(0, 0, 0) });
      else if (o.kind === 'hl') pg.drawRectangle({ ...b, color: PD.hexRgb(o.color || '#ffe14d'), opacity: 0.38, blendMode: 'Multiply' });
      else pg.drawRectangle({ ...b, borderColor: col, borderWidth: o.stroke || 2, color: o.fill ? col : undefined, opacity: o.fill ? (o.opacity ?? 1) : undefined, borderOpacity: o.opacity ?? 1 });
    } else if (o.kind === 'ellipse') { const b = PD.mapBox(o.u0, o.v0, o.u1, o.v1, pg); pg.drawEllipse({ x: b.x + b.width / 2, y: b.y + b.height / 2, xScale: b.width / 2, yScale: b.height / 2, borderColor: col, borderWidth: o.stroke || 2 }); }
    else if (o.kind === 'line' || o.kind === 'draw') { const pts = o.kind === 'line' ? [[o.u0, o.v0], [o.u1, o.v1]] : o.pts; for (let i = 1; i < pts.length; i++) { const a = PD.mapPt(pts[i - 1][0], pts[i - 1][1], pg), b = PD.mapPt(pts[i][0], pts[i][1], pg); pg.drawLine({ start: { x: a.x, y: a.y }, end: { x: b.x, y: b.y }, thickness: o.stroke || 2, color: col, opacity: o.opacity ?? 1, lineCap: 1 }); } }
    else if (o.kind === 'text') {
      const needUni = PD.needsUnicode(o.text);
      const f = needUni ? await PD.unicodeFont(doc, /b$/.test(o.font || '')) : await font(o.font || 'helv');
      const size = o.size || 14; const lines = String(o.text || '').split('\n');
      lines.forEach((ln, i) => { const v = o.v0 + (size * 1.25 * (i + 1) - size * 0.25) / vs.h; const p = PD.mapPt(o.u0, v, pg); PD.drawSmartText(pg, ln, { x: p.x, y: p.y, size, font: f, color: col, opacity: o.opacity ?? 1, rotate: p.r ? degrees(p.r) : undefined }); });
    } else if (o.kind === 'image') {
      let im = imgs.get(o.img); if (!im) { im = /png/i.test(o.img.mime) ? await doc.embedPng(o.img.bytes) : await doc.embedJpg(o.img.bytes); imgs.set(o.img, im); }
      const p = PD.mapPt(o.u0, o.v1, pg); const w = (o.u1 - o.u0) * vs.w, h = (o.v1 - o.v0) * vs.h;
      pg.drawImage(im, { x: p.x, y: p.y, width: w, height: h, rotate: degrees(p.r), opacity: o.opacity ?? 1 });
    }
  }
};

/* ---------- page editor component ---------- */
PD.Editor = class {
  constructor(host, { modes, onReady, sidebar = '' } = {}) { this.host = host; this.modes = modes; this.objs = []; this.undo = []; this.mode = modes[0][0]; this.pageI = 0; this.sel = null; this.style = { color: '#1f1f1f', size: 16, font: 'helv', stroke: 2, opacity: 1 }; this.onReady = onReady; this.sidebar = sidebar; }
  async open(file) {
    this.file = file; if (this.pj) await PD.closePdf(this.pj); this.pj = await PD.pjs(file); this.n = this.pj.numPages; this.lib = await PD.loadPdf(file); this.pageI = 0; this.objs = []; this.undo = []; this.sel = null; await this.render(); this.onReady && this.onReady(this);
  }
  async render() {
    const h = this.host;
    if (!h.querySelector('.stage')) {
      h.innerHTML = `<div class="toolbar" id="etb">${this.modes.map(([m, l]) => `<button class="btn" data-m="${m}" aria-pressed="${m === this.mode}">${esc(l)}</button>`).join('')}<span style="flex:1"></span><button class="btn" id="eun" aria-label="Undo">↶ Undo</button><button class="btn" id="edel">Delete</button></div>
      <div class="toolbar" id="est"><label class="small mut">Colour <input type="color" id="ecol" value="${this.style.color}" style="width:44px;height:36px;border:0;background:none"></label><label class="small mut">Size <input type="number" id="esz" class="inp" style="width:80px;min-height:36px;padding:4px 8px" value="${this.style.size}" min="6" max="96"></label><label class="small mut">Font <select id="efn" class="inp" style="width:auto;min-height:36px;padding:4px 8px"><option value="helv">Sans</option><option value="helvb">Sans bold</option><option value="helvi">Sans italic</option><option value="times">Serif</option><option value="timesb">Serif bold</option><option value="cour">Mono</option></select></label><label class="small mut">Line <input type="number" id="est2" class="inp" style="width:70px;min-height:36px;padding:4px 8px" value="${this.style.stroke}" min="0.5" max="20" step="0.5"></label></div>
      <div class="row" style="justify-content:center;margin-bottom:8px"><button class="ib" id="epv" aria-label="Previous page">‹</button><span class="small" id="epi"></span><button class="ib" id="enx" aria-label="Next page">›</button></div>
      <div class="stage" id="stg"><canvas id="ecv"></canvas><canvas class="ov" id="eov"></canvas></div>`;
      $$('[data-m]', h).forEach(b => b.onclick = () => { this.mode = b.dataset.m; $$('[data-m]', h).forEach(x => x.setAttribute('aria-pressed', x === b)); this.sel = null; this.draw(); if (this.mode === 'image' && this.onImageMode) this.onImageMode(); });
      $('#eun', h).onclick = () => { const s = this.undo.pop(); if (s) { this.objs = s; this.sel = null; this.draw(); } };
      $('#edel', h).onclick = () => { if (this.sel) { this.push(); this.objs = this.objs.filter(o => o !== this.sel); this.sel = null; this.draw(); } };
      const st = () => { this.style = { ...this.style, color: $('#ecol', h).value, size: +$('#esz', h).value || 16, font: $('#efn', h).value, stroke: +$('#est2', h).value || 2 }; if (this.sel) { Object.assign(this.sel, { color: this.style.color, size: this.style.size, font: this.style.font, stroke: this.style.stroke }); this.draw(); } };
      ['#ecol', '#esz', '#efn', '#est2'].forEach(s => $(s, h).oninput = st);
      $('#epv', h).onclick = () => { if (this.pageI > 0) { this.sel = null; this.pageI--; this.render().catch(e => PD.toast(e.message)); } };
      $('#enx', h).onclick = () => { if (this.pageI < this.n - 1) { this.sel = null; this.pageI++; this.render().catch(e => PD.toast(e.message)); } };
      this.bind();
    }
    const seq = this.renderSeq = (this.renderSeq || 0) + 1;
    $('#epi', h).textContent = `Page ${this.pageI + 1} of ${this.n}`;
    $('#epv', h).disabled = this.pageI === 0; $('#enx', h).disabled = this.pageI === this.n - 1;
    this.onPageChange && this.onPageChange();
    const p = await this.pj.getPage(this.pageI + 1); const vp = p.getViewport({ scale: 1 });
    const cw = Math.min(1100, Math.max(600, (h.clientWidth || 800) * devicePixelRatio));
    const c = await PD.renderPage(p, cw / vp.width); if (seq !== this.renderSeq || !h.isConnected) return; const cv = $('#ecv', h); cv.width = c.width; cv.height = c.height; cv.getContext('2d').drawImage(c, 0, 0);
    const ov = $('#eov', h); ov.width = c.width; ov.height = c.height; this.ptW = vp.width; this.ptH = vp.height; this.draw();
  }
  push() { this.undo.push(this.objs.map(o => ({ ...o }))); if (this.undo.length > 60) this.undo.shift(); }
  bind() {
    const ov = $('#eov', this.host); let start = null, cur = null, moving = null;
    const pt = e => { const r = ov.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
    const hit = (u, v) => [...this.objs].reverse().find(o => o.page === this.pageI && (o.kind === 'draw' ? o.pts.some(([a, b]) => Math.hypot(a - u, b - v) < 0.015) : o.kind === 'text' ? u >= o.u0 && u <= o.u0 + this.textW(o) && v >= o.v0 && v <= o.v0 + this.textH(o) : u >= Math.min(o.u0, o.u1) - 0.01 && u <= Math.max(o.u0, o.u1) + 0.01 && v >= Math.min(o.v0, o.v1) - 0.01 && v <= Math.max(o.v0, o.v1) + 0.01));
    ov.onpointerdown = e => {
      ov.setPointerCapture(e.pointerId); const [u, v] = pt(e); start = [u, v];
      if (this.mode === 'select') { const o = hit(u, v); this.sel = o || null; if (o) { this.push(); moving = { o, u, v, snap: JSON.parse(JSON.stringify({ u0: o.u0, v0: o.v0, u1: o.u1, v1: o.v1, pts: o.pts })) }; } this.syncStyle(); this.draw(); return; }
      if (this.mode === 'text') { e.preventDefault(); start = null; setTimeout(() => this.addText(u, v), 0); return; }
      if (this.mode === 'image' || this.mode === 'sign') { if (this.pending) { this.push(); const asp = this.pending.h / this.pending.w; const w = this.pending.wFrac || 0.3; const hh = w * asp * (this.ptW / this.ptH); const o = { page: this.pageI, kind: 'image', img: this.pending.img, u0: u - w / 2, v0: v - hh / 2, u1: u + w / 2, v1: v + hh / 2 }; this.objs.push(o); this.sel = o; this.draw(); this.onPlaced && this.onPlaced(o); } else PD.toast(this.mode === 'sign' ? 'Create your signature first' : 'Choose an image first'); start = null; return; }
      this.push(); cur = { page: this.pageI, kind: this.mode, u0: u, v0: v, u1: u, v1: v, color: this.mode === 'hl' ? '#ffe14d' : this.style.color, stroke: this.style.stroke, opacity: 1 };
      if (this.mode === 'draw') cur.pts = [[u, v]]; this.objs.push(cur);
    };
    ov.onpointermove = e => {
      const [u, v] = pt(e);
      if (moving) { const du = u - moving.u, dv = v - moving.v, o = moving.o, s = moving.snap; o.u0 = s.u0 + du; o.v0 = s.v0 + dv; if (s.u1 != null) { o.u1 = s.u1 + du; o.v1 = s.v1 + dv; } if (s.pts) o.pts = s.pts.map(([a, b]) => [a + du, b + dv]); this.draw(); return; }
      if (!cur) return; if (cur.kind === 'draw') cur.pts.push([u, v]); else { cur.u1 = u; cur.v1 = v; } this.draw();
    };
    ov.onpointerup = () => {
      if (cur && cur.kind !== 'draw' && cur.kind !== 'line') { const a = { u0: Math.min(cur.u0, cur.u1), v0: Math.min(cur.v0, cur.v1), u1: Math.max(cur.u0, cur.u1), v1: Math.max(cur.v0, cur.v1) }; Object.assign(cur, a); if (a.u1 - a.u0 < 0.004 || a.v1 - a.v0 < 0.004) { this.objs.pop(); this.undo.pop(); } }
      if (cur && cur.kind === 'draw' && cur.pts.length < 2) { this.objs.pop(); this.undo.pop(); }
      if (cur) this.onAdded && this.onAdded(cur); cur = null; moving = null; this.draw();
    };
    ov.ondblclick = e => { const [u, v] = pt(e); const o = hit(u, v); if (o && o.kind === 'text') this.editText(o); };
    this._key = e => { if ((e.key === 'Delete' || e.key === 'Backspace') && this.sel && !/input|textarea|select/i.test(document.activeElement.tagName)) { e.preventDefault(); $('#edel', this.host).click(); } if ((e.ctrlKey || e.metaKey) && e.key === 'z') $('#eun', this.host).click(); };
    addEventListener('keydown', this._key);
  }
  syncStyle() { const o = this.sel; if (!o) return; const h = this.host; if (o.color) $('#ecol', h).value = o.color; if (o.size) $('#esz', h).value = o.size; if (o.font) $('#efn', h).value = o.font; }
  textW(o) { const ctx = $('#eov', this.host).getContext('2d'); ctx.font = `${o.size}px Helvetica, Arial, sans-serif`; return Math.max(...String(o.text).split('\n').map(l => ctx.measureText(l).width)) / this.ptW; }
  textH(o) { return String(o.text).split('\n').length * o.size * 1.25 / this.ptH; }
  addText(u, v) { this.editText(null, u, v); }
  editText(o, u, v) {
    const stg = $('#stg', this.host); const ta = document.createElement('textarea'); ta.className = 'inp'; ta.style.cssText = `position:absolute;left:${(o ? o.u0 : u) * 100}%;top:${(o ? o.v0 : v) * 100}%;min-width:160px;min-height:44px;z-index:5;font-size:16px`; ta.value = o ? o.text : ''; ta.setAttribute('aria-label', 'Text to add'); stg.append(ta); ta.focus();
    const done = () => { const t = ta.value.replace(/\s+$/, ''); ta.remove(); if (o) { this.push(); if (t) o.text = t; else this.objs = this.objs.filter(x => x !== o); } else if (t) { this.push(); const n = { page: this.pageI, kind: 'text', u0: u, v0: v, text: t, color: this.style.color, size: this.style.size, font: this.style.font, opacity: 1 }; this.objs.push(n); this.sel = n; } this.draw(); };
    ta.onblur = done; ta.onkeydown = e => { if (e.key === 'Escape') { ta.value = o ? o.text : ''; ta.blur(); } if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) ta.blur(); };
  }
  draw() {
    const ov = $('#eov', this.host); if (!ov) return; const x = ov.getContext('2d'); const W = ov.width, H = ov.height; x.clearRect(0, 0, W, H); const k = W / this.ptW;
    for (const o of this.objs.filter(o => o.page === this.pageI)) {
      x.save(); x.globalAlpha = o.opacity ?? 1; x.strokeStyle = x.fillStyle = o.color || '#000'; x.lineWidth = (o.stroke || 2) * k; x.lineCap = x.lineJoin = 'round';
      const X0 = o.u0 * W, Y0 = o.v0 * H, X1 = (o.u1 ?? o.u0) * W, Y1 = (o.v1 ?? o.v0) * H;
      if (o.kind === 'white') { x.fillStyle = '#fff'; x.fillRect(X0, Y0, X1 - X0, Y1 - Y0); x.strokeStyle = '#bbb'; x.lineWidth = 1; x.setLineDash([4, 3]); x.strokeRect(X0, Y0, X1 - X0, Y1 - Y0); }
      else if (o.kind === 'redact') { x.fillStyle = '#000'; x.globalAlpha = 0.85; x.fillRect(X0, Y0, X1 - X0, Y1 - Y0); }
      else if (o.kind === 'hl') { x.globalAlpha = 0.38; x.fillStyle = o.color; x.fillRect(X0, Y0, X1 - X0, Y1 - Y0); }
      else if (o.kind === 'rect') x.strokeRect(X0, Y0, X1 - X0, Y1 - Y0);
      else if (o.kind === 'ellipse') { x.beginPath(); x.ellipse((X0 + X1) / 2, (Y0 + Y1) / 2, Math.abs(X1 - X0) / 2, Math.abs(Y1 - Y0) / 2, 0, 0, 7); x.stroke(); }
      else if (o.kind === 'line') { x.beginPath(); x.moveTo(X0, Y0); x.lineTo(X1, Y1); x.stroke(); }
      else if (o.kind === 'draw') { x.beginPath(); o.pts.forEach(([a, b], i) => i ? x.lineTo(a * W, b * H) : x.moveTo(a * W, b * H)); x.stroke(); }
      else if (o.kind === 'text') { const fam = /times/.test(o.font) ? 'Times New Roman, serif' : o.font === 'cour' ? 'Courier New, monospace' : 'Helvetica, Arial, sans-serif'; x.font = `${/b$/.test(o.font) ? 'bold ' : ''}${o.font === 'helvi' ? 'italic ' : ''}${o.size * k}px ${fam}`; x.textBaseline = 'alphabetic'; String(o.text).split('\n').forEach((l, i) => x.fillText(l, X0, Y0 + (o.size * 1.25 * (i + 1) - o.size * 0.25) * k)); }
      else if (o.kind === 'image') { if (!o._el) { o._el = new Image(); o._el.onload = () => this.draw(); o._el.src = URL.createObjectURL(new Blob([o.img.bytes], { type: o.img.mime })); } if (o._el.complete) x.drawImage(o._el, X0, Y0, X1 - X0, Y1 - Y0); }
      x.restore();
      if (o === this.sel) { x.save(); x.strokeStyle = '#1f4fe0'; x.lineWidth = 2; x.setLineDash([6, 4]); let bx; if (o.kind === 'text') bx = [X0, Y0, this.textW(o) * W, this.textH(o) * H]; else if (o.kind === 'draw') { const us = o.pts.map(p => p[0]), vs = o.pts.map(p => p[1]); bx = [Math.min(...us) * W, Math.min(...vs) * H, (Math.max(...us) - Math.min(...us)) * W, (Math.max(...vs) - Math.min(...vs)) * H]; } else bx = [Math.min(X0, X1), Math.min(Y0, Y1), Math.abs(X1 - X0), Math.abs(Y1 - Y0)]; x.strokeRect(bx[0] - 4, bx[1] - 4, bx[2] + 8, bx[3] + 8); x.restore(); }
    }
  }
  destroy() { if (this.pj) void PD.closePdf(this.pj).catch(console.error); removeEventListener('keydown', this._key); }
};

/* shared shell for editor-based tools */
const editorTool = (def) => PD.tool({ ...def, view(host) {
  host.innerHTML = `<div class="work"><div><div id="dz"></div><div id="ed"></div></div><aside class="side"><div class="card" style="display:grid;gap:12px"><h3>${esc(def.panelTitle || 'Tools')}</h3><div id="pnl" style="display:grid;gap:12px">${def.panel || ''}</div><button class="btn pri big" id="go" disabled>${esc(def.action)}</button><p class="err" id="er" role="alert"></p></div><div class="card results hide" id="res"></div></aside></div>`;
  const ed = new PD.Editor($('#ed', host), { modes: def.modes });
  def.setup && def.setup(ed, host);
  PD.dropzone($('#dz', host), { accept: '.pdf,application/pdf', multiple: false, label: 'Choose a PDF' }, async ([f]) => { try { await ed.open(f); $('#dz', host).classList.add('hide'); $('#go', host).disabled = false; def.opened && def.opened(ed, host); } catch (e) { $('#er', host).textContent = e.message; } });
  $('#go', host).onclick = async () => {
    const er = $('#er', host); er.textContent = ''; const b = $('#go', host); b.disabled = true; b.textContent = 'Working…';
    try { const out = await def.save(ed, host); const r = $('#res', host); r.classList.remove('hide'); r.innerHTML = `<h3>Ready</h3><div class="res"><span class="nm"><b>${esc(out.name)}</b><small>${PD.bytes(out.data.size)}</small></span><button class="btn" id="dl">Download</button></div>`; $('#dl', r).onclick = () => PD.download(out.data, out.name); PD.download(out.data, out.name); }
    catch (e) { console.error(e); er.textContent = e.message; } finally { b.disabled = false; b.textContent = def.action; }
  };
  return () => ed.destroy();
} });

editorTool({ id: 'edit', cat: 'edit', icon: 'EDT', name: 'Edit PDF', desc: 'Remove unwanted pages and add text, highlights, shapes, ink or images in one PDF.', action: 'Save edited PDF', keywords: 'annotate write text add image shape highlight draw whiteout white out correct fill typewriter delete remove pages', panelTitle: 'Edit and manage pages',
  modes: [['select', 'Select / move'], ['text', 'Text'], ['hl', 'Highlight'], ['rect', 'Box'], ['ellipse', 'Circle'], ['line', 'Line'], ['draw', 'Pen'], ['white', 'White-out'], ['image', 'Image']],
  panel: `<p class="small mut" style="margin:0">Choose a PDF, then navigate to any page. Add annotations or mark pages you do not want in the exported copy. Your original stays untouched.</p>
    <div class="field"><label for="e-remove-pages">Pages to remove</label><input class="inp" id="e-remove-pages" placeholder="e.g. 2, 5-7" disabled aria-describedby="e-removal-status"><p class="small mut" id="e-removal-status" role="status">Choose a PDF first.</p></div>
    <button class="btn" id="e-remove-current" disabled>Remove current page</button><button class="btn" id="e-clear-removal" disabled>Clear removal list</button>
    <p class="small mut" style="margin:0">Page numbers refer to the original. Marked pages remain visible for review and are omitted on export. For permanent removal of sensitive text, use <a href="#redact">Redact PDF</a>; white-out alone only covers it.</p><button class="btn" id="pimg">Choose image…</button>`,
  setup(ed, host) {
    const field = $('#e-remove-pages', host), status = $('#e-removal-status', host), toggle = $('#e-remove-current', host), clear = $('#e-clear-removal', host);
    const update = () => {
      if (!ed.n || field.disabled) return;
      try {
        const removed = field.value.trim() ? PD.expandRanges(field.value, ed.n) : [];
        const remaining = ed.n - removed.length;
        status.textContent = remaining ? `${remaining} of ${ed.n} pages will be kept${removed.includes(ed.pageI + 1) ? ' · current page marked for removal' : ''}.` : 'Keep at least one page before saving.';
        const marked = removed.includes(ed.pageI + 1); toggle.textContent = marked ? 'Keep current page' : 'Remove current page'; toggle.setAttribute('aria-pressed', String(marked)); $('#stg', ed.host)?.classList.toggle('marked-removal', marked);
        toggle.disabled = false; clear.disabled = !field.value;
      } catch (e) { status.textContent = e.message; toggle.disabled = true; clear.disabled = false; $('#stg', ed.host)?.classList.remove('marked-removal'); }
    };
    field.oninput = update; ed.onPageChange = update;
    toggle.onclick = () => { try { const ids = new Set(field.value.trim() ? PD.expandRanges(field.value, ed.n) : []); const page = ed.pageI + 1; if (ids.has(page)) ids.delete(page); else ids.add(page); field.value = [...ids].sort((a,b)=>a-b).join(', '); update(); } catch(e) {status.textContent=e.message;} };
    clear.onclick = () => { field.value = ''; update(); };
    ed.onReady = () => { field.value = ''; field.disabled = false; $('#epi', ed.host).parentElement.append(toggle); update(); };
    const pickImg = async () => { const [f] = await PD.pick({ accept: 'image/png,image/jpeg,image/webp', multiple: false }); if (!f) return; try { let bytes = await PD.readBytes(f), mime = f.type; if (!/png|jpe?g/.test(mime)) { bytes = await PD.toPngBytes(f); mime = 'image/png'; } const bmp = await createImageBitmap(new Blob([bytes], { type: mime })); ed.pending = { img: { bytes, mime }, w: bmp.width, h: bmp.height, wFrac: 0.3 }; PD.toast('Now tap the page where the image goes'); } catch(e) { PD.toast(e.message); } }; $('#pimg', host).onclick = pickImg; ed.onImageMode = () => { if (!ed.pending) pickImg(); };
  },
  async save(ed, host) { const field = $('#e-remove-pages', host).value.trim(); const d = await PD.loadPdf(ed.file); const removed = new Set(field ? PD.expandRanges(field, d.getPageCount()) : []); const keep = d.getPageIndices().filter(i => !removed.has(i + 1)).map(i => i + 1); if (!keep.length) throw new Error('Keep at least one page before saving.'); await PD.applyObjects(d, ed.objs.filter(o => !removed.has(o.page + 1))); return PD.savePdf(removed.size ? await PD.pickPages(d, keep) : d, PD.base(ed.file.name) + '_edited.pdf'); } });

/* signature pad helper */
PD.sigPad = (host, onDone) => {
  host.innerHTML = `<div class="seg" role="group" aria-label="Signature type"><button type="button" data-t="draw" aria-pressed="true">Draw</button><button type="button" data-t="type" aria-pressed="false">Type</button><button type="button" data-t="upload" aria-pressed="false">Upload</button></div>
  <div id="sp-draw"><canvas id="spc" width="900" height="300" style="width:100%;height:130px;background:#fff;border:1px solid var(--line);border-radius:10px;touch-action:none"></canvas><div class="row"><button type="button" class="btn" id="spclr">Clear</button><input type="color" id="spcol" value="#0b2a6b" aria-label="Ink colour" style="width:44px;height:40px;border:0;background:none"></div></div>
  <div id="sp-type" class="hide"><input class="inp" id="spname" placeholder="Your name"><div class="seg" style="margin-top:6px"><button type="button" data-f="cursive" aria-pressed="true" style="font-family:'Brush Script MT','Segoe Script',cursive">Script</button><button type="button" data-f="serif" aria-pressed="false" style="font-family:Georgia,serif;font-style:italic">Serif</button></div></div>
  <div id="sp-up" class="hide"><button type="button" class="btn" id="spup">Choose signature image…</button></div>
  <button type="button" class="btn" id="spuse">Use this signature</button>`;
  const c = $('#spc', host), x = c.getContext('2d'); let dn = false, any = false, fam = 'cursive', tab = 'draw', upl = null;
  const p = e => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) * c.width / r.width, (e.clientY - r.top) * c.height / r.height]; };
  c.onpointerdown = e => { dn = true; c.setPointerCapture(e.pointerId); const [a, b] = p(e); x.beginPath(); x.moveTo(a, b); x.lineWidth = 6; x.lineCap = x.lineJoin = 'round'; x.strokeStyle = $('#spcol', host).value; };
  c.onpointermove = e => { if (!dn) return; const [a, b] = p(e); x.lineTo(a, b); x.stroke(); any = true; };
  c.onpointerup = () => dn = false;
  $('#spclr', host).onclick = () => { x.clearRect(0, 0, c.width, c.height); any = false; };
  $$('[data-t]', host).forEach(b => b.onclick = () => { tab = b.dataset.t; $$('[data-t]', host).forEach(z => z.setAttribute('aria-pressed', z === b)); $('#sp-draw', host).classList.toggle('hide', tab !== 'draw'); $('#sp-type', host).classList.toggle('hide', tab !== 'type'); $('#sp-up', host).classList.toggle('hide', tab !== 'upload'); });
  $$('[data-f]', host).forEach(b => b.onclick = () => { fam = b.dataset.f; $$('[data-f]', host).forEach(z => z.setAttribute('aria-pressed', z === b)); });
  $('#spup', host).onclick = async () => { const [f] = await PD.pick({ accept: 'image/png,image/jpeg', multiple: false }); if (f) { upl = f; PD.toast(f.name + ' ready'); } };
  const trim = cv => { const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data; let x0 = cv.width, y0 = cv.height, x1 = 0, y1 = 0; for (let yy = 0; yy < cv.height; yy += 2) for (let xx = 0; xx < cv.width; xx += 2) if (d[(yy * cv.width + xx) * 4 + 3] > 10) { x0 = Math.min(x0, xx); y0 = Math.min(y0, yy); x1 = Math.max(x1, xx); y1 = Math.max(y1, yy); } if (x1 <= x0) return null; const o = document.createElement('canvas'); o.width = x1 - x0 + 16; o.height = y1 - y0 + 16; o.getContext('2d').drawImage(cv, x0 - 8, y0 - 8, o.width, o.height, 0, 0, o.width, o.height); return o; };
  $('#spuse', host).onclick = async () => {
    let cv = null;
    if (tab === 'draw') { if (!any) return PD.toast('Draw your signature first'); cv = trim(c); }
    else if (tab === 'type') { const n = $('#spname', host).value.trim(); if (!n) return PD.toast('Type your name first'); const t = document.createElement('canvas'); t.width = 1400; t.height = 300; const tx = t.getContext('2d'); tx.fillStyle = $('#spcol', host).value; tx.font = fam === 'cursive' ? "italic 150px 'Brush Script MT','Segoe Script','Snell Roundhand',cursive" : 'italic 130px Georgia, serif'; tx.textBaseline = 'middle'; tx.fillText(n, 20, 150); cv = trim(t); }
    else { if (!upl) return PD.toast('Choose an image first'); const bmp = await createImageBitmap(upl); cv = document.createElement('canvas'); cv.width = bmp.width; cv.height = bmp.height; cv.getContext('2d').drawImage(bmp, 0, 0); }
    if (!cv) return PD.toast('Signature is empty');
    const bytes = new Uint8Array(await (await PD.canvasBlob(cv, 'image/png')).arrayBuffer()); onDone({ img: { bytes, mime: 'image/png' }, w: cv.width, h: cv.height });
  };
};

editorTool({ id: 'sign', cat: 'edit', icon: 'SGN', name: 'Sign PDF', desc: 'Draw, type or upload your signature and place it — add initials and the date too.', action: 'Sign and save', keywords: 'signature esign autograph initials sign document',
  modes: [['sign', 'Place signature'], ['text', 'Text / date'], ['select', 'Select / move']], panelTitle: '1 · Your signature', panel: `<div id="pad" style="display:grid;gap:8px"></div><div class="field"><span class="lb">2 · Tap the page to place it</span><span class="small mut" id="sst">No signature yet</span></div><label class="chk"><input type="checkbox" id="every"> Also put it on every page (same spot)</label><button type="button" class="btn" id="date">Add today's date at last spot</button>`,
  setup(ed, host) {
    PD.sigPad($('#pad', host), s => { ed.pending = { ...s, wFrac: 0.28 }; ed.mode = 'sign'; $$('[data-m]', host).forEach(b => b.setAttribute('aria-pressed', b.dataset.m === 'sign')); $('#sst', host).textContent = 'Signature ready — tap the page'; });
    ed.onPlaced = o => { ed.last = o; };
    $('#date', host).onclick = () => { const o = ed.last; if (!o) return PD.toast('Place your signature first'); ed.push(); ed.objs.push({ page: o.page, kind: 'text', u0: o.u0, v0: o.v1 + 0.005, text: new Date().toLocaleDateString(), size: 11, color: '#1f1f1f', font: 'helv' }); ed.draw(); };
  },
  async save(ed, host) {
    const sig = ed.objs.filter(o => o.kind === 'image'); if (!sig.length) throw new Error('Place your signature on the page first.');
    let objs = ed.objs;
    if ($('#every', host).checked) { const extra = []; for (let p = 0; p < ed.n; p++) sig.forEach(s => { if (s.page !== p) extra.push({ ...s, page: p }); }); objs = objs.concat(extra); }
    const d = await PD.loadPdf(ed.file); await PD.applyObjects(d, objs); return PD.savePdf(d, PD.base(ed.file.name) + '_signed.pdf');
  } });

/* Redact: true removal — affected pages are re-drawn as images with black boxes, so hidden text cannot be recovered */
editorTool({ id: 'redact', cat: 'edit', icon: 'RDX', name: 'Redact PDF', desc: 'Black out text and areas for good — content under the boxes is destroyed, not hidden.', action: 'Redact and save', keywords: 'redact blackout hide sensitive remove private censor gdpr',
  modes: [['redact', 'Draw box'], ['select', 'Select / move']], panelTitle: 'Redaction',
  panel: `<div class="notice notice-warn" role="note"><div><strong>Irreversible redaction:</strong> Affected pages are flattened to images before saving so redacted text and metadata underneath are permanently destroyed and cannot be recovered. Keep a backup copy of your original PDF.</div></div><div class="field"><label for="rq">Find and redact text</label><div class="row" style="flex-wrap:nowrap"><input class="inp" id="rq" disabled placeholder="e.g. a name, email, IBAN"><button type="button" class="btn" id="rfind" disabled>Mark</button></div></div><label class="chk"><input type="checkbox" id="rre" disabled> Treat as a pattern (regex)</label><div class="row"><button type="button" class="btn" id="remail" disabled>Mark emails</button><button type="button" class="btn" id="rphone" disabled>Mark phone numbers</button></div><p class="small mut" style="margin:0" id="rinfo">Mark areas on the page or search text above, review the black boxes, then save.</p>`,
  opened(ed, host) { ['#rq', '#rfind', '#rre', '#remail', '#rphone'].forEach(s => $(s, host).disabled = false); },
  setup(ed, host) {
    let marking = false;
    const controls = ['#rq', '#rfind', '#rre', '#remail', '#rphone', '#go'];
    const mark = async re => {
      if (marking || !ed.lib || $('#go', host).disabled) return;
      marking = true; controls.forEach(s => $(s, host).disabled = true);
      $('#rinfo', host).textContent = 'Searching pages…'; let count = 0;
      try {
      const pages = await PD.pdfTextPages(ed.file); ed.push();
      pages.forEach((p, pi) => p.items.forEach(it => { re.lastIndex = 0; let m; const s = it.str; while ((m = re.exec(s)) && m[0]) { const cw = it.w / Math.max(1, s.length); const x0 = it.x + cw * m.index, x1 = x0 + cw * m[0].length; ed.objs.push({ page: pi, kind: 'redact', u0: (x0 - 1) / p.w, u1: (x1 + 1) / p.w, v0: 1 - (it.y + it.h * 1.05) / p.h, v1: 1 - (it.y - it.h * 0.28) / p.h }); count++; if (!re.global) break; } }));
      ed.draw(); $('#rinfo', host).textContent = `${count} match${count === 1 ? '' : 'es'} marked. Review the boxes, then redact.`;
      } catch (e) { $('#rinfo', host).textContent = 'Search failed: ' + e.message; }
      finally { marking = false; controls.forEach(s => $(s, host).disabled = false); }
    };
    $('#rfind', host).onclick = () => { const q = $('#rq', host).value; if (!q) return; let re; try { re = $('#rre', host).checked ? new RegExp(q, 'gi') : new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'); } catch (e) { return PD.toast('That pattern is not valid'); } mark(re); };
    $('#remail', host).onclick = () => { mark(/[\w.+-]+@[\w-]+\.[\w.-]+/g); };
    $('#rphone', host).onclick = () => { mark(/\+?\d[\d\s().-]{6,}\d/g); };
  },
  async save(ed) {
    const boxes = ed.objs.filter(o => o.kind === 'redact'); if (!boxes.length) throw new Error('Mark something to redact first.');
    const pagesHit = [...new Set(boxes.map(b => b.page))];
    const raster = await PD.rasterDoc(ed.file, { scale: 2, quality: 0.9, paint: (c, i) => { const x = c.getContext('2d'); x.fillStyle = '#000'; boxes.filter(b => b.page === i - 1).forEach(b => x.fillRect(b.u0 * c.width, b.v0 * c.height, (b.u1 - b.u0) * c.width, (b.v1 - b.v0) * c.height)); } });
    const src = await PD.loadPdf(ed.file); const out = await PDFDocument.create();
    for (let i = 0; i < src.getPageCount(); i++) { const [pg] = await out.copyPages(pagesHit.includes(i) ? raster : src, [i]); out.addPage(pg); }
    out.setProducer('FixMyDoc'); out.setTitle(''); out.setAuthor(''); out.setSubject(''); out.setKeywords([]);
    const r = await PD.savePdf(out, PD.base(ed.file.name) + '_redacted.pdf'); return r;
  } });

editorTool({ id: 'crop', cat: 'edit', icon: 'CRP', name: 'Crop PDF', desc: 'Trim margins by drawing a box or typing sizes — for one page or the whole file.', action: 'Crop and save', keywords: 'crop trim margins cut resize',
  modes: [['rect', 'Draw crop box']], panelTitle: 'Crop',
  panel: `<p class="small mut" style="margin:0">Draw the area to keep on the page — or set margins below.</p><div class="split2"><div class="field"><label for="ct">Top (mm)</label><input class="inp" id="ct" type="number" value="0" min="0"></div><div class="field"><label for="cb">Bottom (mm)</label><input class="inp" id="cb" type="number" value="0" min="0"></div><div class="field"><label for="cl">Left (mm)</label><input class="inp" id="cl" type="number" value="0" min="0"></div><div class="field"><label for="cr">Right (mm)</label><input class="inp" id="cr" type="number" value="0" min="0"></div></div><div class="seg" role="group" aria-label="Apply to"><button type="button" data-a="all" aria-pressed="true">All pages</button><button type="button" data-a="this" aria-pressed="false">This page</button></div>`,
  setup(ed, host) { ed.onAdded = o => { ed.objs = [o]; ed.draw(); }; $$('[data-a]', host).forEach(b => b.onclick = () => $$('[data-a]', host).forEach(z => z.setAttribute('aria-pressed', z === b))); },
  async save(ed, host) {
    const d = await PD.loadPdf(ed.file); const all = $('[data-a=all]', host).getAttribute('aria-pressed') === 'true'; const box = ed.objs.find(o => o.kind === 'rect');
    const mmv = id => (+$(id, host).value || 0) * 72 / 25.4; const mt = mmv('#ct'), mb = mmv('#cb'), ml = mmv('#cl'), mr = mmv('#cr');
    if (!box && !(mt || mb || ml || mr)) throw new Error('Draw a crop box or enter margins.');
    d.getPages().forEach((pg, i) => {
      if (!all && i !== ed.pageI) return;
      if (box) { const b = PD.mapBox(box.u0, box.v0, box.u1, box.v1, pg); pg.setCropBox(b.x, b.y, b.width, b.height); pg.setMediaBox(b.x, b.y, b.width, b.height); }
      else { const cb = pg.getCropBox(); const w = cb.width - ml - mr, h = cb.height - mt - mb; if (w < 20 || h < 20) throw new Error('Those margins remove the whole page.'); pg.setCropBox(cb.x + ml, cb.y + mb, w, h); pg.setMediaBox(cb.x + ml, cb.y + mb, w, h); }
    });
    return PD.savePdf(d, PD.base(ed.file.name) + '_cropped.pdf');
  } });

/* ---------- stamping tools: page numbers / header-footer, watermark ---------- */
const POS = [['bc', 'Bottom centre'], ['br', 'Bottom right'], ['bl', 'Bottom left'], ['tc', 'Top centre'], ['tr', 'Top right'], ['tl', 'Top left']];
const stampXY = (pos, pg, w, size, margin) => { const cb = pg.getCropBox(); const x = pos[1] === 'l' ? cb.x + margin : pos[1] === 'r' ? cb.x + cb.width - margin - w : cb.x + (cb.width - w) / 2; const y = pos[0] === 'b' ? cb.y + margin : cb.y + cb.height - margin - size; return { x, y }; };
PD.tool({ id: 'page-numbers', cat: 'edit', icon: '123', name: 'Page numbers & headers', desc: 'Number pages or add headers/footers with file name, date and page counts.', multiple: true, action: 'Add numbers', keywords: 'page numbers numbering header footer bates',
  options: [{ type: 'select', id: 'pos', label: 'Position', value: 'bc', choices: POS },
    { type: 'select', id: 'fmt', label: 'Text', value: '{n}', choices: [['{n}', '1'], ['Page {n}', 'Page 1'], ['Page {n} of {total}', 'Page 1 of 9'], ['{n} / {total}', '1 / 9'], ['- {n} -', '- 1 -'], ['custom', 'Custom…']] },
    { type: 'text', id: 'custom', label: 'Custom text', value: '{file} · {date} · {n}/{total}', show: s => s.fmt === 'custom' }, { type: 'note', text: 'Placeholders: {n} page number, {total} pages, {file} file name, {date} today.', show: s => s.fmt === 'custom' },
    { type: 'num', id: 'start', label: 'First number', value: 1 }, { type: 'text', id: 'pages', label: 'Pages (blank = all)', value: '', placeholder: '2-end' },
    { type: 'num', id: 'size', label: 'Font size', value: 11, min: 5, max: 48 }, { type: 'color', id: 'color', label: 'Colour', value: '#333333' }, { type: 'num', id: 'margin', label: 'Distance from edge (mm)', value: 10, min: 0, max: 60 }],
  async run(files, o) {
    const out = [];
    for (const f of files) {
      const d = await PD.loadPdf(f); const tmpl = o.fmt === 'custom' ? o.custom : o.fmt; const today = PD.today();
      const useUni = PD.needsUnicode(tmpl) || PD.needsUnicode(PD.base(f.name));
      const font = useUni ? await PD.unicodeFont(d, false) : await d.embedFont(StandardFonts.Helvetica); const n = d.getPageCount(); const list = (o.pages || '').trim() ? PD.expandRanges(o.pages, n) : null; const tot = list ? list.length : n;
      let k = 0;
      d.getPages().forEach((pg, i) => { if (list && !list.includes(i + 1)) return; const num = (+o.start || 1) + k++; const txt = PD.safeText(font, tmpl.replace(/\{n\}/g, num).replace(/\{total\}/g, tot + (+o.start || 1) - 1).replace(/\{file\}/g, PD.base(f.name)).replace(/\{date\}/g, today)); const w = font.widthOfTextAtSize(txt, o.size); const r = (pg.getRotation().angle || 0) % 360; const m = o.margin * 72 / 25.4;
        if (r) { const vs = PD.viewSize(pg); const u = o.pos[1] === 'l' ? m / vs.w : o.pos[1] === 'r' ? 1 - (m + w) / vs.w : 0.5 - w / 2 / vs.w; const v = o.pos[0] === 'b' ? 1 - m / vs.h : (m + o.size) / vs.h; const p = PD.mapPt(u, v, pg); pg.drawText(txt, { x: p.x, y: p.y, size: o.size, font, color: PD.hexRgb(o.color), rotate: degrees(p.r) }); }
        else { const xy = stampXY(o.pos, pg, w, o.size, m); pg.drawText(txt, { ...xy, size: o.size, font, color: PD.hexRgb(o.color) }); } });
      out.push(await PD.savePdf(d, PD.base(f.name) + '_numbered.pdf'));
    }
    return out;
  } });

PD.tool({ id: 'watermark', cat: 'edit', icon: 'WM', name: 'Watermark', desc: 'Stamp text or a logo across pages — opacity, angle, size, tiling and position.', multiple: true, action: 'Add watermark', keywords: 'watermark stamp confidential draft logo overlay',
  options: [{ type: 'seg', id: 'kind', label: 'Type', value: 'text', str: true, choices: [['text', 'Text'], ['image', 'Image']] },
    { type: 'text', id: 'text', label: 'Text', value: 'CONFIDENTIAL', show: s => s.kind === 'text' }, { type: 'file', id: 'img', label: 'Logo / image', accept: 'image/png,image/jpeg', show: s => s.kind === 'image' },
    { type: 'seg', id: 'layout', label: 'Placement', value: 'center', str: true, choices: [['center', 'Centre'], ['tile', 'Tiled'], ['tl', 'Top left'], ['br', 'Bottom right']] },
    { type: 'range', id: 'op', label: 'Opacity', value: 20, min: 5, max: 100, unit: '%' }, { type: 'range', id: 'angle', label: 'Angle', value: 45, min: -90, max: 90, unit: '°' }, { type: 'range', id: 'scale', label: 'Size', value: 60, min: 10, max: 100, unit: '%' },
    { type: 'color', id: 'color', label: 'Colour', value: '#c62828', show: s => s.kind === 'text' }, { type: 'check', id: 'bold', label: 'Bold', value: true, show: s => s.kind === 'text' }, { type: 'text', id: 'pages', label: 'Pages (blank = all)', value: '' }],
  async run(files, o) {
    if (o.kind === 'image' && !o.img) throw new Error('Choose a watermark image.');
    if (o.kind === 'text' && !(o.text || '').trim()) throw new Error('Enter watermark text.');
    const out = [];
    for (const f of files) {
      const d = await PD.loadPdf(f); const useUni = o.kind !== 'image' && PD.needsUnicode(o.text);
      const font = useUni ? await PD.unicodeFont(d, !!o.bold) : await d.embedFont(o.bold ? StandardFonts.HelveticaBold : StandardFonts.Helvetica); let img = null;
      if (o.kind === 'image') { let b = await PD.readBytes(o.img); img = /png/i.test(o.img.type) ? await d.embedPng(b) : await d.embedJpg(b).catch(async () => d.embedPng(await PD.toPngBytes(o.img))); }
      const n = d.getPageCount(); const list = (o.pages || '').trim() ? PD.expandRanges(o.pages, n) : null; const txt = img ? '' : PD.safeText(font, o.text);
      d.getPages().forEach((pg, i) => {
        if (list && !list.includes(i + 1)) return; const cb = pg.getCropBox(); const W = cb.width, H = cb.height; const ang = o.angle * Math.PI / 180;
        let w, h, size = 0; if (img) { w = W * o.scale / 100; h = w * img.height / img.width; } else { size = 10; const tw = font.widthOfTextAtSize(txt, 10); size = Math.max(6, (W * o.scale / 100) / tw * 10); w = font.widthOfTextAtSize(txt, size); h = size * 0.7; }
        const drawAt = (cx, cy) => { const x = cx - (w / 2) * Math.cos(ang) + (h / 2) * Math.sin(ang), y = cy - (w / 2) * Math.sin(ang) - (h / 2) * Math.cos(ang); if (img) pg.drawImage(img, { x, y, width: w, height: h, rotate: degrees(o.angle), opacity: o.op / 100 }); else pg.drawText(txt, { x, y, size, font, color: PD.hexRgb(o.color), opacity: o.op / 100, rotate: degrees(o.angle) }); };
        if (o.layout === 'tile') { const stepX = Math.max(w * 0.9, 120), stepY = Math.max(h * 3, 120); for (let yy = cb.y - H; yy < cb.y + H * 2; yy += stepY) for (let xx = cb.x - W; xx < cb.x + W * 2; xx += stepX) drawAt(xx, yy); }
        else if (o.layout === 'tl') drawAt(cb.x + w / 2 + 24, cb.y + H - h / 2 - 24); else if (o.layout === 'br') drawAt(cb.x + W - w / 2 - 24, cb.y + h / 2 + 24); else drawAt(cb.x + W / 2, cb.y + H / 2);
      });
      out.push(await PD.savePdf(d, PD.base(f.name) + '_watermarked.pdf'));
    }
    return out;
  } });

/* ---------- forms ---------- */
/* class names are minified in the library build, so detect field types with instanceof */
PD.fieldType = fd => { const L = PD.L; return fd instanceof L.PDFCheckBox ? 'CheckBox' : fd instanceof L.PDFDropdown ? 'Dropdown' : fd instanceof L.PDFOptionList ? 'OptionList' : fd instanceof L.PDFRadioGroup ? 'RadioGroup' : fd instanceof L.PDFTextField ? 'TextField' : fd instanceof L.PDFButton ? 'Button' : fd instanceof L.PDFSignature ? 'Signature' : 'Field'; };
PD.tool({ id: 'forms', cat: 'edit', icon: 'FRM', name: 'Fill PDF forms', desc: 'Fill in text boxes, ticks, dropdowns and radio buttons — then lock the answers if you like.', action: 'Save filled PDF', keywords: 'form fill fillable acroform field checkbox',
  view(host) {
    host.innerHTML = `<div class="work"><div><div id="dz"></div><div class="card hide" id="fl" style="display:grid;gap:12px"></div></div><aside class="side"><div class="card" style="display:grid;gap:12px"><h3>Form</h3><p class="small mut" id="fi" style="margin:0">Choose a fillable PDF.</p><label class="chk"><input type="checkbox" id="flat"> Flatten (answers can no longer be changed)</label><button class="btn pri big" id="go" disabled>Save filled PDF</button><p class="err" id="er"></p></div><div class="card results hide" id="res"></div></aside></div>`;
    let file, doc, form;
    PD.dropzone($('#dz', host), { accept: '.pdf,application/pdf', multiple: false, label: 'Choose a PDF form' }, async ([f]) => {
      try { file = f; doc = await PD.loadPdf(f); form = doc.getForm(); const fields = form.getFields(); const fl = $('#fl', host);
        if (!fields.length) { $('#fi', host).textContent = 'This PDF has no fillable fields. Use Edit PDF to type on it instead.'; fl.classList.add('hide'); return; }
        $('#fi', host).textContent = fields.length + ' fields found.'; fl.classList.remove('hide'); $('#dz', host).classList.add('hide'); $('#go', host).disabled = false;
        fl.innerHTML = fields.map((fd, i) => { const n = fd.getName(), t = PD.fieldType(fd); const id = 'ff' + i;
          if (/CheckBox/.test(t)) return `<label class="chk"><input type="checkbox" id="${id}" data-i="${i}" ${fd.isChecked() ? 'checked' : ''}> ${esc(n)}</label>`;
          if (/Dropdown|OptionList/.test(t)) { const sel = fd.getSelected(); return `<div class="field"><label for="${id}">${esc(n)}</label><select class="inp" id="${id}" data-i="${i}"><option value=""></option>${fd.getOptions().map(op => `<option ${sel.includes(op) ? 'selected' : ''}>${esc(op)}</option>`).join('')}</select></div>`; }
          if (/RadioGroup/.test(t)) { const sel = fd.getSelected(); return `<div class="field"><span class="lb">${esc(n)}</span><div class="seg">${fd.getOptions().map(op => `<label class="chk"><input type="radio" name="${id}" data-i="${i}" value="${esc(op)}" ${sel === op ? 'checked' : ''}> ${esc(op)}</label>`).join('')}</div></div>`; }
          if (/TextField/.test(t)) { const v = fd.getText() || ''; const ml = fd.isMultiline(); return `<div class="field"><label for="${id}">${esc(n)}</label>${ml ? `<textarea class="inp" id="${id}" data-i="${i}">${esc(v)}</textarea>` : `<input class="inp" id="${id}" data-i="${i}" value="${esc(v)}">`}</div>`; }
          return `<p class="small mut" style="margin:0">${esc(n)} (${esc(t.replace('PDF', ''))}) — not editable here</p>`; }).join('');
      } catch (e) { $('#er', host).textContent = e.message; }
    });
    $('#go', host).onclick = async () => {
      const er = $('#er', host); er.textContent = '';
      try { const fields = form.getFields();
        $$('[data-i]', host).forEach(el => { const fd = fields[+el.dataset.i]; const t = PD.fieldType(fd);
          if (/CheckBox/.test(t)) el.checked ? fd.check() : fd.uncheck();
          else if (/RadioGroup/.test(t)) { if (el.checked) fd.select(el.value); }
          else if (/Dropdown|OptionList/.test(t)) { if (el.value) fd.select(el.value); else fd.clear && fd.clear(); }
          else if (/TextField/.test(t)) { const ml = fd.getMaxLength(); fd.setText(ml ? el.value.slice(0, ml) : el.value); } });
        const font = await doc.embedFont(StandardFonts.Helvetica); form.updateFieldAppearances(font);
        if ($('#flat', host).checked) form.flatten();
        const out = await PD.savePdf(doc, PD.base(file.name) + '_filled.pdf'); doc = await PD.loadPdf(out.data); form = doc.getForm();
        const r = $('#res', host); r.classList.remove('hide'); r.innerHTML = `<h3>Ready</h3><div class="res"><span class="nm"><b>${esc(out.name)}</b><small>${PD.bytes(out.data.size)}</small></span><button class="btn" id="dl">Download</button></div>`; $('#dl', r).onclick = () => PD.download(out.data, out.name); PD.download(out.data, out.name);
      } catch (e) { console.error(e); er.textContent = e.message; }
    };
  } });

/* ---------- metadata ---------- */
PD.tool({ id: 'metadata', cat: 'edit', icon: 'INF', name: 'Properties & metadata', desc: 'See page count, size and dates; edit title, author, subject and keywords.', action: 'Save properties', keywords: 'metadata properties info title author keywords',
  options: (s, files) => [{ type: 'note', html: s._info || 'Choose a PDF to read its properties.' }, { type: 'text', id: 'title', label: 'Title', value: '' }, { type: 'text', id: 'author', label: 'Author', value: '' }, { type: 'text', id: 'subject', label: 'Subject', value: '' }, { type: 'text', id: 'keywords', label: 'Keywords (comma separated)', value: '' }, { type: 'text', id: 'creator', label: 'Creator app', value: '' }],
  async onFiles([f], s, host) {
    if (!f) return; try { const d = await PD.loadPdf(f); const pg = d.getPage(0).getSize(); Object.assign(s, { title: d.getTitle() || '', author: d.getAuthor() || '', subject: d.getSubject() || '', keywords: d.getKeywords() || '', creator: d.getCreator() || '' });
      const dt = x => x ? x.toLocaleString() : '—'; s._info = `<b>${d.getPageCount()}</b> pages · first page ${Math.round(pg.width * 25.4 / 72)}×${Math.round(pg.height * 25.4 / 72)} mm · ${PD.bytes(f.size)}<br>Producer: ${esc(d.getProducer() || '—')}<br>Created: ${esc(dt(d.getCreationDate()))} · Modified: ${esc(dt(d.getModificationDate()))}`;
      PD.renderOptions($('#opts', host), PD.get('metadata').options(s), s); } catch (e) { $('#er', host).textContent = e.message; }
  },
  async run([f], o) { const d = await PD.loadPdf(f); d.setTitle(o.title || ''); d.setAuthor(o.author || ''); d.setSubject(o.subject || ''); d.setKeywords((o.keywords || '').split(',').map(x => x.trim()).filter(Boolean)); d.setCreator(o.creator || ''); d.setModificationDate(new Date()); return PD.savePdf(d, PD.base(f.name) + '.pdf'); } });
})();
