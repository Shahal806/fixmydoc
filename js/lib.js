/* FixMyDoc — PDF engine helpers: load, render, text, ranges, Unicode/Arabic flow layout */
'use strict';
(() => {
const { PDFDocument, StandardFonts, rgb, degrees } = PDFLib;
PD.L = PDFLib;

PD.readBytes = async f => f instanceof Uint8Array ? f : new Uint8Array(f instanceof ArrayBuffer ? f : await f.arrayBuffer());

/* Load with pdf-lib. Handles encrypted files cleanly and returns helpful errors for corrupted files. */
PD.loadPdf = async (src, { password } = {}) => {
  const bytes = await PD.readBytes(src);
  const name = src && src.name ? src.name : 'This file';
  if (!bytes || bytes.length < 8) {
    throw new Error(`${name} is empty or not a valid PDF file.`);
  }
  if (password != null) {
    try { return await PDFDocument.load(bytes, { password, updateMetadata: false }); }
    catch (e) { throw new Error(/password/i.test(e.message) ? 'Wrong password.' : `${name} could not be opened: ${e.message}`); }
  }
  let doc;
  try { doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false }); }
  catch (e) { throw new Error(`${name} is not a readable PDF. Try Repair PDF.`); }
  if (doc.isEncrypted) {
    try { return await PDFDocument.load(bytes, { password: '', updateMetadata: false }); }
    catch (e) { const x = new Error(`${name} is password-protected. Open it with Unlock PDF first.`); x.code = 'locked'; throw x; }
  }
  return doc;
};
PD.newPdf = () => PDFDocument.create();
PD.savePdf = async (doc, name, opts = {}) => ({ name, data: new Blob([await doc.save({ useObjectStreams: opts.objectStreams !== false })], { type: 'application/pdf' }) });

/* pdf.js */
let pdfjsReady;
PD.pdfjs = () => pdfjsReady ||= import('../vendor/pdf.min.mjs').then(lib => {
  lib.GlobalWorkerOptions.workerSrc = new URL('vendor/pdf.worker.min.mjs', document.baseURI).href;
  return lib;
}).catch(error => { pdfjsReady = undefined; throw error; });
const pdfLoadingTasks = new WeakMap();
PD.closePdf = async doc => {
  const task = pdfLoadingTasks.get(doc);
  if (task) { pdfLoadingTasks.delete(doc); await task.destroy(); }
};
PD.pjs = async (src, password) => {
  const lib = await PD.pdfjs();
  const data = (await PD.readBytes(src)).slice();
  if (!data || data.length < 8) throw new Error('This file is empty or could not be read as a PDF.');
  const task = lib.getDocument({
    data, password, isEvalSupported: false,
    standardFontDataUrl: new URL('vendor/pdfjs/standard_fonts/', document.baseURI).href,
    cMapUrl: new URL('vendor/pdfjs/cmaps/', document.baseURI).href,
    cMapPacked: true,
    wasmUrl: new URL('vendor/pdfjs/wasm/', document.baseURI).href,
  });
  try { const doc = await task.promise; pdfLoadingTasks.set(doc, task); return doc; }
  catch (e) {
    await task.destroy().catch(() => {});
    if (e && e.name === 'PasswordException') {
      const x = new Error(password ? 'Wrong password.' : 'This PDF is password-protected. Open it with Unlock PDF first.');
      x.code = 'locked';
      throw x;
    }
    throw new Error('This file could not be read as a PDF. Try Repair PDF.');
  }
};

PD.renderPage = async (page, scale = 1, rotation) => {
  const vp = page.getViewport({ scale, rotation: rotation ?? page.rotate });
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(vp.width)); c.height = Math.max(1, Math.round(vp.height));
  const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  await page.render({ canvas: c, canvasContext: ctx, viewport: vp }).promise;
  return c;
};
PD.renderToWidth = async (page, w) => { const vp = page.getViewport({ scale: 1 }); return PD.renderPage(page, w / vp.width); };
PD.canvasBlob = (c, type = 'image/png', q = 0.92) => new Promise(r => c.toBlob(r, type, q));
PD.thumb = async (f, h = 88) => {
  if (/^image\//.test(f.type)) { const im = new Image(); im.src = URL.createObjectURL(f); im.alt = ''; return im; }
  if (PD.ext(f.name) !== 'pdf') return null;
  const d = await PD.pjs(f); const p = await d.getPage(1); const vp = p.getViewport({ scale: 1 }); const c = await PD.renderPage(p, h * 2 / vp.height); await PD.closePdf(d); return c;
};

/* text extraction with positions */
PD.pdfTextPages = async (src, password) => {
  const d = await PD.pjs(src, password); const pages = [];
  for (let i = 1; i <= d.numPages; i++) {
    const p = await d.getPage(i); const vp = p.getViewport({ scale: 1 }); const tc = await p.getTextContent();
    const items = tc.items.filter(it => it.str !== undefined).map(it => ({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width, h: Math.abs(it.transform[3]) || it.height || 10, eol: it.hasEOL }));
    pages.push({ w: vp.width, h: vp.height, items });
  }
  await PD.closePdf(d); return pages;
};
/* group items into lines (top to bottom), each line = cells split by big x gaps */
PD.linesOf = page => {
  const its = page.items.filter(i => i.str.trim() !== '').sort((a, b) => b.y - a.y || a.x - b.x);
  const lines = [];
  for (const it of its) { const tol = Math.max(2, it.h * 0.45); let L = lines.find(l => Math.abs(l.y - it.y) <= tol); if (!L) { L = { y: it.y, h: it.h, items: [] }; lines.push(L); } L.items.push(it); L.h = Math.max(L.h, it.h); }
  lines.sort((a, b) => b.y - a.y);
  for (const L of lines) {
    L.items.sort((a, b) => a.x - b.x);
    const cells = []; let cur = null;
    for (const it of L.items) {
      const gap = cur ? it.x - (cur.x2) : 0;
      if (!cur || gap > Math.max(it.h * 1.6, 12)) { cur = { x: it.x, x2: it.x + it.w, text: it.str }; cells.push(cur); }
      else { cur.text += (gap > it.h * 0.15 && !cur.text.endsWith(' ') && !it.str.startsWith(' ') ? ' ' : '') + it.str; cur.x2 = it.x + it.w; }
    }
    L.cells = cells.map(c => ({ ...c, text: c.text.replace(/\s+/g, ' ').trim() })).filter(c => c.text);
    L.text = L.cells.map(c => c.text).join('   ');
  }
  return lines.filter(l => l.cells.length);
};
PD.pdfPlainText = async (src, password) => (await PD.pdfTextPages(src, password)).map(p => PD.linesOf(p).map(l => l.text).join('\n'));

/* page ranges "1-3, 5, 8-end" -> [[1,3],[5,5],[8,n]] */
PD.parseRanges = (s, n) => {
  const out = [];
  for (const part of String(s).split(/[,;\s]+/).map(x => x.trim()).filter(Boolean)) {
    const m = /^(\d+|end)(?:-(\d+|end))?$/i.exec(part);
    if (!m) throw new Error(`“${part}” is not a page range. Use forms like 1-3, 5, 8-end.`);
    const a = m[1].toLowerCase() === 'end' ? n : +m[1]; const b = m[2] ? (m[2].toLowerCase() === 'end' ? n : +m[2]) : a;
    if (a < 1 || b < 1 || a > n || b > n) throw new Error(`Page ${Math.max(a, b)} does not exist — this PDF has ${n} page${n > 1 ? 's' : ''}.`);
    out.push(a <= b ? [a, b] : [b, a]);
  }
  if (!out.length) throw new Error('Enter at least one page or range.');
  return out;
};
PD.expandRanges = (s, n) => { const set = []; for (const [a, b] of PD.parseRanges(s, n)) for (let i = a; i <= b; i++) if (!set.includes(i)) set.push(i); return set; };

/* copy selected pages (1-based, in order) into a new doc */
PD.pickPages = async (src, list) => { const o = await PDFDocument.create(); const ps = await o.copyPages(src, list.map(i => i - 1)); ps.forEach(p => o.addPage(p)); return o; };

/* ---------- Unicode / Arabic font support (offline, subsetted, zero '?' for Arabic & UTF-8) ---------- */
const RTL_RE = /[\u0590-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
const NON_WINANSI_RE = /[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026]/;
PD.needsUnicode = s => NON_WINANSI_RE.test(String(s || ''));
PD.hasRtl = s => RTL_RE.test(String(s || ''));

const fontBytesCache = {};
const loadFontBytes = name => fontBytesCache[name] || (fontBytesCache[name] = fetch(new URL('vendor/fonts/' + name, document.baseURI).href)
  .then(r => { if (!r.ok) throw new Error('Font asset unavailable: ' + name); return r.arrayBuffer(); })
  .then(b => new Uint8Array(b))
  .catch(err => { delete fontBytesCache[name]; throw err; }));

const docUnicodeCache = new WeakMap();
PD.ensureUnicodeFonts = async doc => {
  if (docUnicodeCache.has(doc)) return docUnicodeCache.get(doc);
  await PD.loadScript('vendor/fontkit.umd.min.js');
  const fk = (window.fontkit && window.fontkit.default) || window.fontkit;
  if (!fk || typeof fk.create !== 'function') throw new Error('Unicode font engine failed to initialize.');
  doc.registerFontkit(fk);
  const [regBytes, boldBytes] = await Promise.all([loadFontBytes('DejaVuSans.ttf'), loadFontBytes('DejaVuSans-Bold.ttf')]);
  const r = await doc.embedFont(regBytes, { subset: true });
  const b = await doc.embedFont(boldBytes, { subset: true });
  r.__unicode = true;
  b.__unicode = true;
  const pack = { r, b, i: r, bi: b, mono: r };
  docUnicodeCache.set(doc, pack);
  return pack;
};

PD.unicodeFont = async (doc, bold = false) => {
  const pack = await PD.ensureUnicodeFonts(doc);
  return bold ? pack.b : pack.r;
};

/* Split mixed LTR/RTL text into directional runs so fontkit shapes Arabic RTL without reversing neighbouring English runs */
PD.splitBidiRuns = text => {
  const s = String(text || '');
  if (!RTL_RE.test(s)) return [{ text: s, rtl: false }];
  const tokens = s.match(/[\u0590-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]+(?:\s+[\u0590-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]+)*|[^\u0590-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]+/g) || [s];
  return tokens.map(t => ({ text: t, rtl: RTL_RE.test(t) }));
};

/* Draw text cleanly with bidi segmentation when Unicode/Arabic characters are present */
PD.drawSmartText = (page, text, opts) => {
  const { font, size, x, y, color, opacity, rotate } = opts;
  const clean = PD.safeText(font, text);
  if (!font.__unicode || !RTL_RE.test(clean) || rotate) {
    page.drawText(clean, { x, y, size, font, color, opacity, rotate });
    return;
  }
  const segs = PD.splitBidiRuns(clean);
  const rtlBase = segs.length > 0 && segs[0].rtl;
  const ordered = rtlBase ? [...segs].reverse() : segs;
  let cx = x;
  for (const seg of ordered) {
    if (!seg.text) continue;
    page.drawText(seg.text, { x: cx, y, size, font, color, opacity });
    cx += font.widthOfTextAtSize(seg.text, size);
  }
};

/* Normalize typography punctuation for StandardFonts; preserve all Unicode glyphs for embedded Unicode fonts */
PD.safeText = (font, s) => {
  s = String(s).replace(/\u00A0/g, ' ').replace(/\t/g, '    ').replace(/[\u200B-\u200D\uFEFF]/g, '');
  if (!font.__unicode) {
    s = s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...');
  }
  const cache = font.__ok || (font.__ok = new Map());
  let out = '';
  for (const ch of s) {
    let ok = cache.get(ch);
    if (ok === undefined) {
      try { font.encodeText(ch); ok = true; } catch (e) { ok = false; }
      cache.set(ch, ok);
    }
    out += ok ? ch : '?';
  }
  return out;
};

PD.hexRgb = h => { const m = /^#?([0-9a-f]{6})$/i.exec(h || '') || [, '000000']; const n = parseInt(m[1], 16); return rgb((n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255); };
PD.SIZES = { a4: [595.28, 841.89], letter: [612, 792], legal: [612, 1008], a3: [841.89, 1190.55], a5: [419.53, 595.28] };

function blocksNeedUnicode(bl) {
  for (const b of bl || []) {
    if (b.runs && b.runs.some(r => PD.needsUnicode(r.text))) return true;
    if (b.text && PD.needsUnicode(b.text)) return true;
    if (b.rows && b.rows.some(r => r.some(c => PD.needsUnicode(c)))) return true;
  }
  return false;
}

/* ---------- flow layout: blocks -> PDF ---------- */
PD.Flow = class {
  constructor(doc, { size = 'a4', landscape = false, margin = 54, base = 11, unicode = false } = {}) {
    this.doc = doc; let [w, h] = PD.SIZES[size] || PD.SIZES.a4; if (landscape) [w, h] = [h, w];
    this.W = w; this.H = h; this.m = margin; this.base = base; this.unicode = unicode; this.page = null; this.y = 0;
  }
  async init() {
    const d = this.doc;
    if (this.unicode) {
      this.f = await PD.ensureUnicodeFonts(d);
    } else {
      this.f = {
        r: await d.embedFont(StandardFonts.Helvetica),
        b: await d.embedFont(StandardFonts.HelveticaBold),
        i: await d.embedFont(StandardFonts.HelveticaOblique),
        bi: await d.embedFont(StandardFonts.HelveticaBoldOblique),
        mono: await d.embedFont(StandardFonts.Courier)
      };
    }
    this.newPage();
    return this;
  }
  newPage() { this.page = this.doc.addPage([this.W, this.H]); this.y = this.H - this.m; }
  need(h) { if (this.y - h < this.m) this.newPage(); }
  font(r) { return r.code ? this.f.mono : r.b && r.i ? this.f.bi : r.b ? this.f.b : r.i ? this.f.i : this.f.r; }
  /* runs: [{text,b,i,code,link,color}] */
  text(runs, { size = this.base, indent = 0, bullet = null, color, gap = 0.45, align = 'left', lead = 1.35 } = {}) {
    const maxW = this.W - this.m * 2 - indent;
    const words = [];
    const joinedText = runs.map(r => r.text || '').join('');
    const autoRtl = this.unicode && align === 'left' && RTL_RE.test(joinedText.trim().slice(0, 1));
    const effAlign = autoRtl ? 'right' : align;

    for (const r of runs) {
      const f = this.font(r);
      const t = PD.safeText(f, r.text);
      const parts = t.split(/(\s+|\n)/);
      for (const p of parts) {
        if (p === '') continue;
        if (p === '\n') { words.push({ br: true }); continue; }
        words.push({ t: p, f, r, sp: /^\s+$/.test(p) });
      }
    }
    const lines = []; let line = [], w = 0;
    const push = () => { while (line.length && line[line.length - 1].sp) line.pop(); lines.push(line); line = []; w = 0; };
    for (const wd of words) {
      if (wd.br) { push(); continue; }
      if (wd.sp && !line.length) continue;
      const ww = wd.f.widthOfTextAtSize(wd.sp ? ' ' : wd.t, size);
      if (w + ww > maxW && line.length && !wd.sp) {
        push();
      }
      if (ww > maxW && !wd.sp) {
        let chunk = '';
        for (const ch of wd.t) {
          if (wd.f.widthOfTextAtSize(chunk + ch, size) > maxW) {
            line.push({ ...wd, t: chunk, w: wd.f.widthOfTextAtSize(chunk, size) });
            push();
            chunk = '';
          }
          chunk += ch;
        }
        wd.t = chunk;
      }
      const w2 = wd.f.widthOfTextAtSize(wd.sp ? ' ' : wd.t, size);
      line.push({ ...wd, t: wd.sp ? ' ' : wd.t, w: w2 });
      w += w2;
    }
    if (line.length) push();
    const lh = size * lead;
    lines.forEach((ln, idx) => {
      this.need(lh);
      const lw = ln.reduce((a, b) => a + b.w, 0);
      let x = this.m + indent + (effAlign === 'center' ? (maxW - lw) / 2 : effAlign === 'right' ? maxW - lw : 0);
      const yb = this.y - size;
      if (idx === 0 && bullet) {
        this.page.drawText(PD.safeText(this.f.r, bullet), { x: this.m + indent - this.f.r.widthOfTextAtSize(bullet, size) - 6, y: yb, size, font: this.f.r, color: color || rgb(0.06, 0.09, 0.16) });
      }
      const key = s => s.sp ? null : [s.f.name, s.r.link || '', s.r.color || '', !!s.r.code, !!s.r.u, !!s.r.s].join('|');
      const groups = [];
      for (const s of ln) {
        const g = groups[groups.length - 1];
        const k = key(s);
        if (g && (s.sp ? true : g.k === k)) { g.t += s.t; g.w += s.w; if (!s.sp) g.k = k; }
        else groups.push({ k: k || (g && g.k), t: s.t, w: s.w, s });
      }
      for (const g of groups) {
        const s = g.s;
        const t = g.t.replace(/\s+$/, '');
        const tw = t === g.t ? g.w : s.f.widthOfTextAtSize(t, size);
        if (t.trim()) {
          const col = s.r.link ? rgb(0.15, 0.39, 0.92) : s.r.color ? PD.hexRgb(s.r.color) : color || rgb(0.06, 0.09, 0.16);
          if (s.r.code) this.page.drawRectangle({ x: x - 1, y: yb - 2, width: tw + 2, height: size + 3, color: rgb(0.95, 0.96, 0.98) });
          PD.drawSmartText(this.page, t, { x, y: yb, size, font: s.f, color: col });
          if (s.r.link || s.r.u) this.page.drawLine({ start: { x, y: yb - 1.5 }, end: { x: x + tw, y: yb - 1.5 }, thickness: 0.6, color: col });
          if (s.r.s) this.page.drawLine({ start: { x, y: yb + size * 0.3 }, end: { x: x + tw, y: yb + size * 0.3 }, thickness: 0.6, color: col });
        }
        x += g.w;
      }
      this.y -= lh;
    });
    if (!lines.length) this.y -= lh;
    this.y -= size * gap;
  }
  heading(runs, level = 1) { const size = [0, 22, 17, 14.5, 13, 12, 11][level] || 12; this.need(size * 2.4); this.y -= level <= 2 ? size * 0.5 : size * 0.3; this.text(runs.map(r => ({ ...r, b: true })), { size, gap: 0.35, lead: 1.2 }); }
  rule() { this.need(14); this.y -= 6; this.page.drawLine({ start: { x: this.m, y: this.y }, end: { x: this.W - this.m, y: this.y }, thickness: 0.8, color: rgb(0.8, 0.83, 0.88) }); this.y -= 10; }
  pre(text) { const size = this.base - 1.5; const lines = String(text).replace(/\t/g, '    ').split('\n'); for (const l of lines) this.text([{ text: l || ' ', code: true }], { size, gap: 0, lead: 1.3 }); this.y -= size * 0.6; }
  table(rows, { header = true, size = this.base - 1.5 } = {}) {
    if (!rows.length) return;
    const cols = Math.max(...rows.map(r => r.length)); const maxW = this.W - this.m * 2;
    const nat = Array(cols).fill(30);
    rows.forEach((r, ri) => r.forEach((c, i) => { const f = header && ri === 0 ? this.f.b : this.f.r; nat[i] = Math.max(nat[i], Math.min(220, f.widthOfTextAtSize(PD.safeText(f, String(c ?? '')), size) + 12)); }));
    const tot = nat.reduce((a, b) => a + b, 0);
    const scale = tot > maxW ? maxW / tot : 1;
    const ws = nat.map(n => n * scale);
    const wrap = (txt, w, f) => {
      const out = []; let cur = ''; const fits = s => f.widthOfTextAtSize(s, size) <= w - 8;
      for (let word of PD.safeText(f, String(txt ?? '')).split(/\s+/)) {
        while (word && !fits(word)) {
          let k = word.length - 1;
          while (k > 1 && !fits(word.slice(0, k))) k--;
          if (cur) { out.push(cur); cur = ''; }
          out.push(word.slice(0, k));
          word = word.slice(k);
        }
        const tryS = cur ? cur + ' ' + word : word;
        if (!fits(tryS) && cur) { out.push(cur); cur = word; } else cur = tryS;
      }
      out.push(cur); return out;
    };
    rows.forEach((r, ri) => {
      const f = header && ri === 0 ? this.f.b : this.f.r;
      const cells = Array.from({ length: cols }, (_, i) => wrap(r[i] ?? '', ws[i], f));
      const rh = Math.max(...cells.map(c => c.length)) * size * 1.3 + 6;
      this.need(rh);
      let x = this.m;
      if (header && ri === 0) this.page.drawRectangle({ x, y: this.y - rh, width: ws.reduce((a, b) => a + b, 0), height: rh, color: rgb(0.95, 0.96, 0.98) });
      cells.forEach((c, i) => {
        this.page.drawRectangle({ x, y: this.y - rh, width: ws[i], height: rh, borderColor: rgb(0.78, 0.82, 0.87), borderWidth: 0.5 });
        c.forEach((l, li) => PD.drawSmartText(this.page, l, { x: x + 4, y: this.y - 4 - size - li * size * 1.3 + 1, size, font: f, color: rgb(0.06, 0.09, 0.16) }));
        x += ws[i];
      });
      this.y -= rh;
    });
    this.y -= this.base * 0.8;
  }
  async image(bytes, mime, { maxH } = {}) {
    let img; try { img = /png/i.test(mime) ? await this.doc.embedPng(bytes) : await this.doc.embedJpg(bytes); } catch (e) { const conv = await PD.toPngBytes(new Blob([bytes], { type: mime })); if (!conv) return; img = await this.doc.embedPng(conv); }
    const maxW = this.W - this.m * 2; maxH = maxH || (this.H - this.m * 2) * 0.8;
    const s = Math.min(1, maxW / img.width, maxH / img.height); const w = img.width * s, h = img.height * s;
    this.need(h + 6); this.page.drawImage(img, { x: this.m, y: this.y - h, width: w, height: h }); this.y -= h + this.base * 0.8;
  }
  async blocks(bl) {
    let olN = {};
    for (const b of bl) {
      if (b.t !== 'li') olN = {};
      if (b.t === 'h') this.heading(b.runs, b.level);
      else if (b.t === 'p') this.text(b.runs, { align: b.align, size: b.size || this.base });
      else if (b.t === 'quote') this.text(b.runs, { indent: 18, color: rgb(0.28, 0.33, 0.41) });
      else if (b.t === 'li') { const lvl = b.level || 0; olN[lvl] = (olN[lvl] || 0) + 1; this.text(b.runs, { indent: 18 + lvl * 16, bullet: b.ordered ? (olN[lvl]) + '.' : ['•', '-', '·'][lvl % 3], gap: 0.2 }); }
      else if (b.t === 'table') this.table(b.rows, { header: b.header !== false });
      else if (b.t === 'pre') this.pre(b.text);
      else if (b.t === 'hr') this.rule();
      else if (b.t === 'img' && b.bytes) await this.image(b.bytes, b.mime);
      else if (b.t === 'break') this.newPage();
    }
  }
};
PD.toPngBytes = async blob => { try { const bmp = await createImageBitmap(blob); const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; c.getContext('2d').drawImage(bmp, 0, 0); return new Uint8Array(await (await PD.canvasBlob(c, 'image/png')).arrayBuffer()); } catch (e) { return null; } };

/* HTML -> blocks */
const dataUrlBytes = u => { const m = /^data:([^;,]+)(;base64)?,(.*)$/s.exec(u || ''); if (!m) return null; const raw = m[2] ? atob(m[3]) : decodeURIComponent(m[3]); const b = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) b[i] = raw.charCodeAt(i); return { bytes: b, mime: m[1] }; };
PD.htmlToBlocks = html => {
  const doc = new DOMParser().parseFromString(PD.sanitize ? PD.sanitize(html) : html, 'text/html'); const out = [];
  const runsOf = (node, st = {}) => {
    const runs = [];
    node.childNodes.forEach(n => {
      if (n.nodeType === 3) { const t = n.textContent.replace(/\s+/g, ' '); if (t) runs.push({ text: t, ...st }); return; }
      if (n.nodeType !== 1) return;
      const tg = n.tagName.toLowerCase();
      if (tg === 'br') { runs.push({ text: '\n', ...st }); return; }
      if (tg === 'img') return;
      const s2 = { ...st };
      if (tg === 'b' || tg === 'strong' || (n.style && /bold|[6-9]00/.test(n.style.fontWeight))) s2.b = true;
      if (tg === 'i' || tg === 'em' || (n.style && n.style.fontStyle === 'italic')) s2.i = true;
      if (tg === 'u') s2.u = true; if (tg === 's' || tg === 'strike' || tg === 'del') s2.s = true;
      if (tg === 'code' || tg === 'kbd') s2.code = true;
      if (tg === 'a' && n.getAttribute('href')) s2.link = n.getAttribute('href');
      if (n.style && n.style.color) { const c = n.style.color; const m = /rgb\((\d+),\s*(\d+),\s*(\d+)/.exec(c); if (m) s2.color = '#' + [m[1], m[2], m[3]].map(v => (+v).toString(16).padStart(2, '0')).join(''); }
      runs.push(...runsOf(n, s2));
    });
    return runs;
  };
  const trimRuns = r => { if (r.length) { r[0].text = r[0].text.replace(/^\s+/, ''); r[r.length - 1].text = r[r.length - 1].text.replace(/\s+$/, ''); } return r.filter(x => x.text !== ''); };
  const imgsIn = n => $$('img', n).forEach(im => { const d = dataUrlBytes(im.getAttribute('src')); if (d) out.push({ t: 'img', ...d }); });
  const walk = (n, lvl = 0) => {
    for (const c of n.children) {
      const tg = c.tagName.toLowerCase();
      if (/^h[1-6]$/.test(tg)) out.push({ t: 'h', level: +tg[1], runs: trimRuns(runsOf(c)) });
      else if (tg === 'p' || tg === 'div' && !c.querySelector('p,table,ul,ol,h1,h2,h3,h4,pre,div')) { const r = trimRuns(runsOf(c)); if (r.length) out.push({ t: 'p', runs: r, align: c.style.textAlign || (c.getAttribute('align') || '').toLowerCase() || 'left' }); imgsIn(c); }
      else if (tg === 'ul' || tg === 'ol') for (const li of c.children) { if (li.tagName.toLowerCase() !== 'li') continue; const clone = li.cloneNode(true); $$('ul,ol', clone).forEach(x => x.remove()); out.push({ t: 'li', ordered: tg === 'ol', level: lvl, runs: trimRuns(runsOf(clone)) }); for (const sub of li.children) if (/^(ul|ol)$/i.test(sub.tagName)) walk({ children: [sub] }, lvl + 1); }
      else if (tg === 'table') { const rows = $$('tr', c).map(tr => $$('th,td', tr).map(td => td.textContent.replace(/\s+/g, ' ').trim())); out.push({ t: 'table', rows, header: !!c.querySelector('th') || true }); }
      else if (tg === 'pre') out.push({ t: 'pre', text: c.textContent.replace(/\n$/, '') });
      else if (tg === 'blockquote') out.push({ t: 'quote', runs: trimRuns(runsOf(c)) });
      else if (tg === 'hr') out.push({ t: 'hr' });
      else if (tg === 'img') { const d = dataUrlBytes(c.getAttribute('src')); if (d) out.push({ t: 'img', ...d }); }
      else if (['script', 'style', 'head', 'title', 'meta'].includes(tg)) continue;
      else if (c.children.length) walk(c, lvl);
      else { const r = trimRuns(runsOf(c)); if (r.length) out.push({ t: 'p', runs: r }); }
    }
  };
  walk(doc.body);
  return out;
};

PD.blocksToPdf = async (blocks, opts = {}) => {
  const d = await PDFDocument.create();
  const unicode = !!opts.unicode || blocksNeedUnicode(blocks);
  const fl = await new PD.Flow(d, { ...opts, unicode }).init();
  await fl.blocks(blocks);
  if (opts.title) d.setTitle(opts.title);
  d.setProducer('FixMyDoc');
  d.setCreator('FixMyDoc');
  return d;
};

/* rasterise a page to an image page (used by compress, grayscale, redact, flatten) */
PD.rasterDoc = async (src, { scale = 1.5, type = 'image/jpeg', quality = 0.75, gray = false, password, onPage, paint } = {}) => {
  const pd = await PD.pjs(src, password); const out = await PDFDocument.create();
  for (let i = 1; i <= pd.numPages; i++) {
    const p = await pd.getPage(i); const vp1 = p.getViewport({ scale: 1 });
    const c = await PD.renderPage(p, scale);
    if (paint) paint(c, i, scale);
    if (gray) { const ctx = c.getContext('2d'); const im = ctx.getImageData(0, 0, c.width, c.height); const d = im.data; for (let k = 0; k < d.length; k += 4) { const y = d[k] * 0.299 + d[k + 1] * 0.587 + d[k + 2] * 0.114; d[k] = d[k + 1] = d[k + 2] = y; } ctx.putImageData(im, 0, 0); }
    const bytes = new Uint8Array(await (await PD.canvasBlob(c, type, quality)).arrayBuffer());
    const img = type === 'image/png' ? await out.embedPng(bytes) : await out.embedJpg(bytes);
    const pg = out.addPage([vp1.width, vp1.height]); pg.drawImage(img, { x: 0, y: 0, width: vp1.width, height: vp1.height });
    onPage && onPage(i, pd.numPages);
  }
  await PD.closePdf(pd); return out;
};
})();
