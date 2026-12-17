/* Convert to PDF: images, Word, Excel/CSV, PowerPoint, Markdown/Text, HTML */
'use strict';
(() => {
const { PDFDocument, StandardFonts, rgb } = PD.L;
const pageOpts = (def = 'a4') => [{ type: 'seg', id: 'size', label: 'Page size', value: def, str: true, choices: [['a4', 'A4'], ['letter', 'Letter'], ['legal', 'Legal'], ['a5', 'A5']] }, { type: 'check', id: 'land', label: 'Landscape', value: false }, { type: 'num', id: 'margin', label: 'Margin (mm)', value: 19, min: 0, max: 60 }];
const mm = v => (+v || 0) * 72 / 25.4;

PD.tool({ id: 'img2pdf', cat: 'to', icon: 'JPG', name: 'Images to PDF', desc: 'Turn JPG, PNG, WebP, GIF or HEIC-free photos and scans into a PDF.', multiple: true, accept: 'image/*,.jpg,.jpeg,.png,.webp,.gif,.bmp', action: 'Create PDF', dropLabel: 'Choose images', keywords: 'jpg png photo picture scan image convert',
  options: [{ type: 'seg', id: 'size', label: 'Page size', value: 'fit', str: true, choices: [['fit', 'Fit to image'], ['a4', 'A4'], ['letter', 'Letter']] },
    { type: 'seg', id: 'orient', label: 'Orientation', value: 'auto', str: true, choices: [['auto', 'Auto'], ['portrait', 'Portrait'], ['landscape', 'Landscape']], show: s => s.size !== 'fit' },
    { type: 'num', id: 'margin', label: 'Margin (mm)', value: 0, min: 0, max: 50 }, { type: 'check', id: 'sep', label: 'One PDF per image', value: false }],
  async run(files, o, { progress }) {
    const mk = () => PDFDocument.create(); let doc = await mk(); const out = [];
    for (let k = 0; k < files.length; k++) {
      const f = files[k]; progress(k / files.length, f.name);
      let bytes = await PD.readBytes(f), img;
      try { img = /png/i.test(f.type) || PD.ext(f.name) === 'png' ? await doc.embedPng(bytes) : /jpe?g/i.test(f.type) || /^jpe?g$/.test(PD.ext(f.name)) ? await doc.embedJpg(bytes) : null; } catch (e) { img = null; }
      if (!img) { const png = await PD.toPngBytes(f); if (!png) throw new Error(`${f.name} could not be read as an image.`); img = await doc.embedPng(png); }
      const m = mm(o.margin);
      let W, H;
      if (o.size === 'fit') { W = img.width * 0.75 + m * 2; H = img.height * 0.75 + m * 2; }
      else { [W, H] = PD.SIZES[o.size]; const land = o.orient === 'landscape' || (o.orient === 'auto' && img.width > img.height); if (land) [W, H] = [H, W]; }
      const s = Math.min((W - m * 2) / img.width, (H - m * 2) / img.height); const w = img.width * s, h = img.height * s;
      doc.addPage([W, H]).drawImage(img, { x: (W - w) / 2, y: (H - h) / 2, width: w, height: h });
      if (o.sep) { out.push(await PD.savePdf(doc, PD.base(f.name) + '.pdf')); doc = await mk(); }
    }
    if (!o.sep) out.push(await PD.savePdf(doc, files.length === 1 ? PD.base(files[0].name) + '.pdf' : 'images-' + PD.today() + '.pdf'));
    return out;
  } });

const flowRun = (getBlocks, suffix = '') => async (files, o, ctx) => {
  const out = [];
  for (let k = 0; k < files.length; k++) {
    const f = files[k]; ctx.progress(k / files.length, 'Reading ' + f.name);
    const blocks = await getBlocks(f, o);
    if (!blocks.length) throw new Error(`${f.name} has no readable content.`);
    const d = await PD.blocksToPdf(blocks, { size: o.size, landscape: o.land, margin: mm(o.margin), base: +o.fs || 11, title: PD.base(f.name) });
    out.push(await PD.savePdf(d, PD.base(f.name) + suffix + '.pdf'));
  }
  return out;
};

PD.docxToHtml = async f => { await PD.loadScript('vendor/mammoth.browser.min.js'); const r = await mammoth.convertToHtml({ arrayBuffer: await f.arrayBuffer() }, { convertImage: mammoth.images.imgElement(img => img.read('base64').then(b => ({ src: 'data:' + img.contentType + ';base64,' + b }))) }); return r.value; };

PD.tool({ id: 'word2pdf', cat: 'to', icon: 'DOC', name: 'Word to PDF', desc: 'Convert DOCX documents — headings, lists, tables, images and styles.', multiple: true, accept: '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document', action: 'Convert to PDF', dropLabel: 'Choose Word files (.docx)', keywords: 'docx word document office convert',
  options: [...pageOpts(), { type: 'num', id: 'fs', label: 'Body text size (pt)', value: 11, min: 8, max: 16 }, { type: 'notice', kind: 'info', text: 'Full UTF-8 & Arabic Unicode text is supported automatically. Legacy .doc files should be re-saved as .docx first.' }],
  run: flowRun(async f => PD.htmlToBlocks(await PD.docxToHtml(f))) });

PD.sheetRows = async f => { await PD.loadScript('vendor/xlsx.full.min.js'); const wb = XLSX.read(await f.arrayBuffer(), { type: 'array', cellDates: true }); return wb.SheetNames.map(n => ({ name: n, rows: XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: false, defval: '' }).filter(r => r.some(c => String(c).trim() !== '')) })); };
PD.tool({ id: 'excel2pdf', cat: 'to', icon: 'XLS', name: 'Excel to PDF', desc: 'Turn XLSX, XLS, ODS or CSV sheets into clean, paginated tables.', multiple: true, accept: '.xlsx,.xls,.ods,.csv,.tsv', action: 'Convert to PDF', dropLabel: 'Choose spreadsheets', keywords: 'xlsx xls csv spreadsheet sheet table convert',
  options: [...pageOpts().map(x => x.id === 'land' ? { ...x, value: true } : x), { type: 'num', id: 'fs', label: 'Text size (pt)', value: 10, min: 6, max: 14 }, { type: 'check', id: 'hdr', label: 'First row is a header', value: true }],
  run: flowRun(async (f, o) => { const sh = await PD.sheetRows(f); const bl = []; sh.forEach((s, i) => { if (i) bl.push({ t: 'break' }); if (sh.length > 1) bl.push({ t: 'h', level: 2, runs: [{ text: s.name }] }); bl.push(s.rows.length ? { t: 'table', rows: s.rows, header: o.hdr } : { t: 'p', runs: [{ text: '(empty sheet)', i: true }] }); }); return bl; }) });

PD.tool({ id: 'md2pdf', cat: 'to', icon: 'TXT', name: 'Text & Markdown to PDF', desc: 'Type, paste or drop .txt / .md — Markdown headings, lists, tables and code are formatted.', noFiles: false, multiple: true, min: 0, accept: '.txt,.md,.markdown,text/plain,text/markdown', action: 'Create PDF', dropLabel: 'Choose text files (optional)', keywords: 'markdown md text txt notes write convert',
  options: [{ type: 'area', id: 'txt', label: 'Or type / paste here', value: '', rows: 8, placeholder: '# Title\n\nSome **bold** text and a list:\n\n- one\n- two' }, { type: 'seg', id: 'as', label: 'Read as', value: 'md', str: true, choices: [['md', 'Markdown'], ['plain', 'Plain text'], ['mono', 'Code / monospace']] }, ...pageOpts(), { type: 'num', id: 'fs', label: 'Text size (pt)', value: 11, min: 7, max: 18 }],
  async run(files, o, ctx) {
    const items = files.map(f => ({ name: f.name, get: () => f.text() }));
    if ((o.txt || '').trim()) items.push({ name: 'text-' + PD.today() + '.txt', get: async () => o.txt });
    if (!items.length) throw new Error('Type some text or choose a file.');
    await PD.loadScript('vendor/marked.min.js');
    const out = [];
    for (const it of items) {
      const t = await it.get();
      const bl = o.as === 'md' ? PD.htmlToBlocks(marked.parse(t)) : o.as === 'mono' ? [{ t: 'pre', text: t }] : t.split(/\n{2,}/).map(p => ({ t: 'p', runs: [{ text: p }] }));
      const d = await PD.blocksToPdf(bl.length ? bl : [{ t: 'p', runs: [{ text: ' ' }] }], { size: o.size, landscape: o.land, margin: mm(o.margin), base: +o.fs || 11, title: PD.base(it.name) });
      out.push(await PD.savePdf(d, PD.base(it.name) + '.pdf'));
    }
    return out;
  } });

PD.tool({ id: 'html2pdf', cat: 'to', icon: 'WEB', name: 'HTML to PDF', desc: 'Convert saved web pages (.html) or pasted HTML into a readable PDF.', multiple: true, min: 0, accept: '.html,.htm,text/html', action: 'Create PDF', dropLabel: 'Choose .html files (optional)', keywords: 'web page html website convert',
  options: [{ type: 'area', id: 'html', label: 'Or paste HTML', value: '', rows: 6, placeholder: '<h1>Hello</h1><p>Text…</p>' }, ...pageOpts()],
  async run(files, o) {
    const items = files.map(f => ({ name: f.name, get: () => f.text() })); if ((o.html || '').trim()) items.push({ name: 'page-' + PD.today() + '.html', get: async () => o.html });
    if (!items.length) throw new Error('Paste HTML or choose a file.');
    const out = [];
    for (const it of items) { const html = await it.get(); const title = (/<title>([^<]*)<\/title>/i.exec(html) || [])[1]; const d = await PD.blocksToPdf(PD.htmlToBlocks(html), { size: o.size, landscape: o.land, margin: mm(o.margin), title: title || PD.base(it.name) }); out.push(await PD.savePdf(d, PD.base(it.name) + '.pdf')); }
    return out;
  } });

/* ---------- PowerPoint: position-faithful text and pictures ---------- */
const xml = s => new DOMParser().parseFromString(s, 'application/xml');
const NS = { a: 'http://schemas.openxmlformats.org/drawingml/2006/main', p: 'http://schemas.openxmlformats.org/presentationml/2006/main', r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships' };
const q = (el, ns, tag) => [...el.getElementsByTagNameNS(NS[ns], tag)];
const relsOf = async (zip, path) => { const dir = path.replace(/[^/]+$/, ''), base = path.split('/').pop(); const f = zip.file(dir + '_rels/' + base + '.rels'); const m = {}; if (!f) return m; const d = xml(await f.async('string')); [...d.getElementsByTagName('Relationship')].forEach(r => { const t = r.getAttribute('Target'); m[r.getAttribute('Id')] = t.startsWith('/') ? t.slice(1) : new URL(t, 'http://x/' + dir).pathname.slice(1); }); return m; };
PD.pptxToPdf = async (f, ctx) => {
  await PD.loadScript('vendor/jszip.min.js');
  const zip = await JSZip.loadAsync(await f.arrayBuffer());
  const pres = xml(await zip.file('ppt/presentation.xml').async('string')); const prel = await relsOf(zip, 'ppt/presentation.xml');
  const sz = q(pres, 'p', 'sldSz')[0]; const EW = +(sz && sz.getAttribute('cx')) || 12192000, EH = +(sz && sz.getAttribute('cy')) || 6858000;
  const W = 720, H = W * EH / EW, k = W / EW;
  const ids = q(pres, 'p', 'sldId').map(s => prel[s.getAttributeNS(NS.r, 'id')]).filter(Boolean);
  const doc = await PDFDocument.create();
  let fr = await doc.embedFont(StandardFonts.Helvetica), fb = await doc.embedFont(StandardFonts.HelveticaBold);
  let uniReady = false;
  const ensureUni = async () => { if (!uniReady) { const u = await PD.ensureUnicodeFonts(doc); fr = u.r; fb = u.b; uniReady = true; } };
  for (let si = 0; si < ids.length; si++) {
    ctx && ctx.progress(si / ids.length, `Slide ${si + 1} of ${ids.length}`);
    const sx = xml(await zip.file(ids[si]).async('string')); const rel = await relsOf(zip, ids[si]);
    const page = doc.addPage([W, H]); page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: rgb(1, 1, 1) });
    const bgFill = q(sx, 'p', 'bg')[0]; const bgClr = bgFill && q(bgFill, 'a', 'srgbClr')[0]; if (bgClr) page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: PD.hexRgb(bgClr.getAttribute('val')) });
    let autoY = H - 40;
    for (const node of [...q(sx, 'p', 'pic'), ...q(sx, 'p', 'sp')]) {
      const off = q(node, 'a', 'off')[0], ext = q(node, 'a', 'ext')[0];
      const box = off && ext ? { x: +off.getAttribute('x') * k, y: H - (+off.getAttribute('y') + +ext.getAttribute('cy')) * k, w: +ext.getAttribute('cx') * k, h: +ext.getAttribute('cy') * k } : null;
      if (node.localName === 'pic') {
        const blip = q(node, 'a', 'blip')[0]; const target = blip && rel[blip.getAttributeNS(NS.r, 'embed')]; const file = target && zip.file(target);
        if (file && box) { const b = await file.async('uint8array'); let img = null; try { img = /\.png$/i.test(target) ? await doc.embedPng(b) : /\.jpe?g$/i.test(target) ? await doc.embedJpg(b) : null; } catch (e) {} if (!img) { const png = await PD.toPngBytes(new Blob([b])); if (png) img = await doc.embedPng(png); } if (img) page.drawImage(img, { x: box.x, y: box.y, width: box.w, height: box.h }); }
        continue;
      }
      const ph = q(node, 'p', 'ph')[0]; const type = ph ? ph.getAttribute('type') || '' : ''; const isTitle = /title|ctrTitle/i.test(type);
      const paras = q(node, 'a', 'p').map(p => { const rs = q(p, 'a', 'r'); const t = rs.map(r => (q(r, 'a', 't')[0] || {}).textContent || '').join(''); const rp = rs.length && q(rs[0], 'a', 'rPr')[0]; const s = rp && rp.getAttribute('sz'); const lvl = +((q(p, 'a', 'pPr')[0] || { getAttribute: () => 0 }).getAttribute('lvl') || 0); const bold = rp && rp.getAttribute('b') === '1'; return { t, size: s ? +s / 100 : null, lvl, bold }; }).filter(p => p.t.trim());
      if (!paras.length) continue;
      const b = box || { x: 40, y: 40, w: W - 80, h: autoY - 40 };
      let y = (box ? b.y + b.h : autoY) - 6;
      for (const p of paras) {
        if (PD.needsUnicode(p.t)) await ensureUni();
        const size = Math.max(7, (p.size || (isTitle ? 32 : 18)) * (W / 960) * 1.33 * 0.75); const font = isTitle || p.bold ? fb : fr;
        const indent = !isTitle && type !== 'ctrTitle' && type !== 'subTitle' && ph ? 14 + p.lvl * 18 : 0;
        const words = PD.safeText(font, p.t).split(/\s+/); let line = ''; const lines = [];
        for (const w of words) { const t2 = line ? line + ' ' + w : w; if (font.widthOfTextAtSize(t2, size) > b.w - indent - 8 && line) { lines.push(line); line = w; } else line = t2; } lines.push(line);
        lines.forEach((ln, i) => { y -= size * 1.2; if (y < 4) return; if (i === 0 && indent) page.drawText('•', { x: b.x + 4 + p.lvl * 18, y, size, font: fr, color: rgb(0.2, 0.2, 0.25) }); PD.drawSmartText(page, ln, { x: b.x + 4 + indent, y, size, font, color: rgb(0.1, 0.1, 0.12) }); });
        y -= size * 0.35;
      }
      if (!box) autoY = y;
    }
  }
  if (!ids.length) throw new Error('No slides found in this file.');
  doc.setTitle(PD.base(f.name)); return doc;
};
PD.tool({ id: 'ppt2pdf', cat: 'to', icon: 'PPT', name: 'PowerPoint to PDF', desc: 'Convert PPTX slides — text and pictures kept in place, one slide per page.', multiple: true, accept: '.pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation', action: 'Convert to PDF', dropLabel: 'Choose slides (.pptx)', keywords: 'pptx powerpoint slides presentation deck convert',
  options: [{ type: 'note', text: 'Text, bullet levels, pictures and slide backgrounds are placed where they sit on the slide. Charts, SmartArt and animations are not drawn.' }],
  async run(files, o, ctx) { const out = []; for (const f of files) out.push(await PD.savePdf(await PD.pptxToPdf(f, ctx), PD.base(f.name) + '.pdf')); return out; } });
})();
