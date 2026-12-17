/* Convert from PDF: images, Word, Excel, PowerPoint, text, Markdown, extract images */
'use strict';
(() => {
const pagesOpt = { type: 'text', id: 'pages', label: 'Pages (blank = all)', value: '', placeholder: 'e.g. 1-3, 7' };
const pageList = (o, n) => (o.pages || '').trim() ? PD.expandRanges(o.pages, n) : Array.from({ length: n }, (_, i) => i + 1);

PD.tool({ id: 'pdf2img', cat: 'from', icon: 'IMG', name: 'PDF to images', desc: 'Save every page (or chosen pages) as JPG, PNG or WebP at the resolution you need.', action: 'Convert to images', keywords: 'jpg png webp image picture export page',
  options: [{ type: 'seg', id: 'fmt', label: 'Format', value: 'jpg', str: true, choices: [['jpg', 'JPG'], ['png', 'PNG'], ['webp', 'WebP']] }, { type: 'seg', id: 'dpi', label: 'Resolution', value: 150, choices: [[72, '72 dpi'], [150, '150 dpi'], [300, '300 dpi']] }, pagesOpt],
  async run([f], o, { progress }) {
    const d = await PD.pjs(f); const list = pageList(o, d.numPages); const out = []; const type = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }[o.fmt];
    for (let k = 0; k < list.length; k++) { const p = await d.getPage(list[k]); const c = await PD.renderPage(p, o.dpi / 72); out.push({ name: `${PD.base(f.name)}_p${list[k]}.${o.fmt}`, data: await PD.canvasBlob(c, type, 0.9), note: `${c.width}×${c.height}` }); progress((k + 1) / list.length, `Page ${list[k]}`); }
    await PD.closePdf(d); return out;
  } });

PD.tool({ id: 'extract-images', cat: 'from', icon: 'PIC', name: 'Extract images', desc: 'Pull out the original photos and graphics embedded inside a PDF.', action: 'Extract images', keywords: 'images photos pictures extract embedded',
  options: [{ type: 'num', id: 'min', label: 'Skip images smaller than (px)', value: 32, min: 1 }],
  async run([f], o, { progress }) {
    const lib = await PD.pdfjs(); const d = await PD.pjs(f); const out = []; const seen = new Set();
    for (let i = 1; i <= d.numPages; i++) {
      const p = await d.getPage(i); const ops = await p.getOperatorList();
      for (let k = 0; k < ops.fnArray.length; k++) {
        if (ops.fnArray[k] !== lib.OPS.paintImageXObject && ops.fnArray[k] !== lib.OPS.paintJpegXObject) continue;
        const name = ops.argsArray[k][0]; if (seen.has(i + name)) continue; seen.add(i + name);
        const img = await new Promise(r => { try { (name.startsWith('g_') ? p.commonObjs : p.objs).get(name, r); } catch (e) { r(null); } });
        if (!img || img.width < o.min || img.height < o.min) continue;
        const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const ctx = c.getContext('2d');
        if (img.bitmap) ctx.drawImage(img.bitmap, 0, 0);
        else if (img.data) { const id = ctx.createImageData(img.width, img.height); const src = img.data; const n = img.width * img.height; if (src.length === n * 4) id.data.set(src); else if (src.length === n * 3) { for (let a = 0, b = 0; a < n; a++) { id.data[b++] = src[a * 3]; id.data[b++] = src[a * 3 + 1]; id.data[b++] = src[a * 3 + 2]; id.data[b++] = 255; } } else if (src.length === n) { for (let a = 0, b = 0; a < n; a++) { id.data[b++] = id.data[b++] = id.data[b++] = src[a]; id.data[b++] = 255; } } else continue; ctx.putImageData(id, 0, 0); }
        else continue;
        out.push({ name: `${PD.base(f.name)}_p${i}_img${out.length + 1}.png`, data: await PD.canvasBlob(c, 'image/png'), note: `${img.width}×${img.height}` });
      }
      progress(i / d.numPages, `Page ${i}`);
    }
    await PD.closePdf(d); if (!out.length) throw new Error('No embedded images found (pages may be vector drawings or text only). Use PDF to images instead.'); return out;
  } });

/* ---------- structure guess from positioned text ---------- */
PD.pdfStructure = async (src, password) => {
  const pages = await PD.pdfTextPages(src, password); const all = [];
  const sizes = []; pages.forEach(p => PD.linesOf(p).forEach(l => sizes.push(Math.round(l.h))));
  const body = sizes.sort((a, b) => a - b)[Math.floor(sizes.length / 2)] || 11;
  pages.forEach((p, pi) => {
    const lines = PD.linesOf(p); const paras = []; let cur = null;
    lines.forEach((l, idx) => {
      const isHead = l.h >= body * 1.25 && l.text.length < 120; const bullet = /^([•●▪◦\-\*–]|\d+[.)])\s+/.exec(l.text);
      const prev = lines[idx - 1]; const gap = prev ? prev.y - l.y : 0; const isTable = l.cells.length >= 3;
      if (isTable) { if (!cur || cur.t !== 'table') { cur = { t: 'table', rows: [] }; paras.push(cur); } cur.rows.push(l.cells.map(c => c.text)); return; }
      if (isHead) { cur = { t: 'h', level: l.h >= body * 1.7 ? 1 : 2, text: l.text }; paras.push(cur); cur = null; return; }
      if (bullet) { cur = { t: 'li', ordered: /\d/.test(bullet[1]), text: l.text.slice(bullet[0].length) }; paras.push(cur); return; }
      if (cur && (cur.t === 'p' || cur.t === 'li') && gap < l.h * 1.9 && Math.abs((cur.h || l.h) - l.h) < 2) { cur.text += (cur.text.endsWith('-') ? '' : ' ') + l.text; if (cur.text.endsWith('-')) cur.text = cur.text.slice(0, -1); return; }
      cur = { t: 'p', text: l.text, h: l.h }; paras.push(cur);
    });
    all.push({ page: pi + 1, paras, w: p.w, h: p.h });
  });
  return all;
};

PD.tool({ id: 'pdf2word', cat: 'from', icon: 'DOC', name: 'PDF to Word', desc: 'Get an editable DOCX — headings, paragraphs, lists and simple tables are rebuilt.', action: 'Convert to Word', keywords: 'docx word editable convert',
  options: [{ type: 'check', id: 'breaks', label: 'Keep page breaks', value: true }, { type: 'note', text: 'Text-based PDFs convert best. For scans, run OCR first.' }],
  async run([f], o, { progress }) {
    progress(0.1, 'Reading text'); const st = await PD.pdfStructure(f);
    if (!st.some(p => p.paras.length)) throw new Error('No text found — this looks like a scan. Run OCR PDF first, then convert.');
    await PD.loadScript('vendor/docx.iife.js'); const D = docx; const kids = [];
    st.forEach((pg, i) => {
      pg.paras.forEach(p => {
        if (p.t === 'h') kids.push(new D.Paragraph({ text: p.text, heading: p.level === 1 ? D.HeadingLevel.HEADING_1 : D.HeadingLevel.HEADING_2 }));
        else if (p.t === 'li') kids.push(new D.Paragraph({ text: p.text, bullet: { level: 0 } }));
        else if (p.t === 'table') { const cols = Math.max(...p.rows.map(r => r.length)); kids.push(new D.Table({ width: { size: 100, type: D.WidthType.PERCENTAGE }, rows: p.rows.map(r => new D.TableRow({ children: Array.from({ length: cols }, (_, c) => new D.TableCell({ children: [new D.Paragraph(r[c] || '')] })) })) })); kids.push(new D.Paragraph('')); }
        else kids.push(new D.Paragraph({ children: [new D.TextRun(p.text)], spacing: { after: 120 } }));
      });
      if (o.breaks && i < st.length - 1) kids.push(new D.Paragraph({ children: [new D.PageBreak()] }));
    });
    progress(0.8, 'Writing DOCX');
    const blob = await D.Packer.toBlob(new D.Document({ creator: 'FixMyDoc', title: PD.base(f.name), sections: [{ children: kids }] }));
    return { name: PD.base(f.name) + '.docx', data: blob };
  } });

PD.tool({ id: 'pdf2excel', cat: 'from', icon: 'XLS', name: 'PDF to Excel', desc: 'Pull tables and lines into spreadsheet columns (XLSX or CSV).', action: 'Convert to Excel', keywords: 'xlsx excel csv table data extract spreadsheet',
  options: [{ type: 'seg', id: 'fmt', label: 'Format', value: 'xlsx', str: true, choices: [['xlsx', 'Excel (.xlsx)'], ['csv', 'CSV']] }, { type: 'seg', id: 'sheets', label: 'Layout', value: 'page', str: true, choices: [['page', 'Sheet per page'], ['one', 'One sheet']], show: s => s.fmt === 'xlsx' }, { type: 'check', id: 'num', label: 'Turn number-looking cells into numbers', value: true }],
  async run([f], o, { progress }) {
    const pages = await PD.pdfTextPages(f); await PD.loadScript('vendor/xlsx.full.min.js');
    const toVal = s => { if (!o.num) return s; const t = s.replace(/,/g, '').replace(/^\((.*)\)$/, '-$1'); return /^-?\d+(\.\d+)?$/.test(t) ? +t : s; };
    /* column anchors per page: cluster cell x starts */
    const sheetRows = pages.map(p => { const lines = PD.linesOf(p); const xs = []; lines.forEach(l => l.cells.forEach(c => xs.push(c.x))); xs.sort((a, b) => a - b); const anchors = []; xs.forEach(x => { if (!anchors.length || x - anchors[anchors.length - 1] > 18) anchors.push(x); }); return lines.map(l => { const row = []; l.cells.forEach(c => { let ci = 0; anchors.forEach((a, i) => { if (c.x >= a - 9) ci = i; }); while (row[ci] !== undefined) ci++; row[ci] = toVal(c.text); }); for (let i = 0; i < row.length; i++) if (row[i] === undefined) row[i] = ''; return row; }); });
    if (!sheetRows.some(r => r.length)) throw new Error('No text found — run OCR PDF first if this is a scan.');
    progress(0.8);
    if (o.fmt === 'csv') { const all = sheetRows.flat(); const ws = XLSX.utils.aoa_to_sheet(all); return { name: PD.base(f.name) + '.csv', data: new Blob([XLSX.utils.sheet_to_csv(ws)], { type: 'text/csv' }) }; }
    const wb = XLSX.utils.book_new();
    if (o.sheets === 'one') XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sheetRows.flat()), 'All pages');
    else sheetRows.forEach((r, i) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(r.length ? r : [['(no text)']]), 'Page ' + (i + 1)));
    return { name: PD.base(f.name) + '.xlsx', data: new Blob([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })], { type: PD.mime('x.xlsx') }) };
  } });

/* minimal PPTX writer: one full-bleed picture per slide */
PD.imagesToPptx = async (imgs, { w = 10, h = 7.5 } = {}) => {
  await PD.loadScript('vendor/jszip.min.js'); const z = new JSZip(); const EMU = 914400; const cx = Math.round(w * EMU), cy = Math.round(h * EMU);
  const n = imgs.length;
  z.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpeg" ContentType="image/jpeg"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>${imgs.map((_, i) => `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`).join('')}</Types>`);
  z.file('_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/></Relationships>`);
  z.file('ppt/presentation.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${imgs.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`).join('')}</p:sldIdLst><p:sldSz cx="${cx}" cy="${cy}"/><p:notesSz cx="${cy}" cy="${cx}"/></p:presentation>`);
  z.file('ppt/_rels/presentation.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>${imgs.map((_, i) => `<Relationship Id="rId${i + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${i + 1}.xml"/>`).join('')}<Relationship Id="rId${n + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/></Relationships>`);
  const sp = '<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>';
  const ns = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
  z.file('ppt/slideMasters/slideMaster1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldMaster ${ns}>${sp}<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`);
  z.file('ppt/slideMasters/_rels/slideMaster1.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/></Relationships>`);
  z.file('ppt/slideLayouts/slideLayout1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldLayout ${ns} type="blank">${sp}</p:sldLayout>`);
  z.file('ppt/slideLayouts/_rels/slideLayout1.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/></Relationships>`);
  const clr = (n2, v) => `<a:${n2}><a:srgbClr val="${v}"/></a:${n2}>`;
  z.file('ppt/theme/theme1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Plain"><a:themeElements><a:clrScheme name="Plain">${clr('dk1', '000000')}${clr('lt1', 'FFFFFF')}${clr('dk2', '1F1F1F')}${clr('lt2', 'EEEEEE')}${clr('accent1', '1F4FE0')}${clr('accent2', 'E2553C')}${clr('accent3', '2E9E5B')}${clr('accent4', 'D99A1E')}${clr('accent5', '8A4FD8')}${clr('accent6', '0E9AA7')}${clr('hlink', '1F4FE0')}${clr('folHlink', '8A4FD8')}</a:clrScheme><a:fontScheme name="Plain"><a:majorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="Plain"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`);
  for (let i = 0; i < n; i++) {
    const im = imgs[i]; const s = Math.min(cx / im.w, cy / im.h); const iw = Math.round(im.w * s), ih = Math.round(im.h * s);
    z.file(`ppt/media/image${i + 1}.jpeg`, im.bytes);
    z.file(`ppt/slides/slide${i + 1}.xml`, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld ${ns}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/><p:pic><p:nvPicPr><p:cNvPr id="2" name="Page ${i + 1}"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="${Math.round((cx - iw) / 2)}" y="${Math.round((cy - ih) / 2)}"/><a:ext cx="${iw}" cy="${ih}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`);
    z.file(`ppt/slides/_rels/slide${i + 1}.xml.rels`, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image${i + 1}.jpeg"/></Relationships>`);
  }
  return z.generateAsync({ type: 'blob', mimeType: PD.mime('x.pptx') });
};
PD.tool({ id: 'pdf2ppt', cat: 'from', icon: 'PPT', name: 'PDF to PowerPoint', desc: 'Each page becomes a crisp slide in a PPTX you can present or add to.', action: 'Convert to PowerPoint', keywords: 'pptx powerpoint slides presentation',
  options: [{ type: 'seg', id: 'q', label: 'Slide quality', value: 2, choices: [[1.5, 'Standard'], [2, 'High'], [3, 'Very high']] }],
  async run([f], o, { progress }) {
    const d = await PD.pjs(f); const imgs = []; let ratio = null;
    for (let i = 1; i <= d.numPages; i++) { const p = await d.getPage(i); const c = await PD.renderPage(p, +o.q); if (!ratio) ratio = c.width / c.height; imgs.push({ w: c.width, h: c.height, bytes: new Uint8Array(await (await PD.canvasBlob(c, 'image/jpeg', 0.88)).arrayBuffer()) }); progress(i / d.numPages, `Page ${i}`); }
    await PD.closePdf(d); const w = 10, h = +(w / (ratio || 4 / 3)).toFixed(3);
    return { name: PD.base(f.name) + '.pptx', data: await PD.imagesToPptx(imgs, { w, h }) };
  } });

PD.tool({ id: 'pdf2text', cat: 'from', icon: 'TXT', name: 'PDF to text', desc: 'Extract all text in reading order, page by page — copy it or save as .txt.', action: 'Extract text', keywords: 'text txt extract copy',
  options: [{ type: 'check', id: 'marks', label: 'Mark page breaks', value: true }, pagesOpt],
  async run([f], o) {
    const pages = await PD.pdfPlainText(f); const list = pageList(o, pages.length);
    const txt = list.map(i => (o.marks ? `--- Page ${i} ---\n` : '') + pages[i - 1]).join('\n\n');
    if (!txt.replace(/--- Page \d+ ---/g, '').trim()) throw new Error('No text found — this looks like a scan. Run OCR PDF first.');
    const r = [{ name: PD.base(f.name) + '.txt', data: new Blob([txt], { type: 'text/plain' }), note: txt.split(/\s+/).filter(Boolean).length + ' words' }]; return r;
  } });

PD.tool({ id: 'pdf2md', cat: 'from', icon: 'MD', name: 'PDF to Markdown', desc: 'Clean Markdown with headings, lists and tables — ideal for notes, wikis and AI tools.', action: 'Convert to Markdown', keywords: 'markdown md notes llm ai wiki',
  options: [{ type: 'check', id: 'pb', label: 'Add page markers', value: false }],
  async run([f], o) {
    const st = await PD.pdfStructure(f); const md = [];
    st.forEach(pg => { if (o.pb) md.push(`<!-- page ${pg.page} -->`); pg.paras.forEach(p => { if (p.t === 'h') md.push('#'.repeat(p.level) + ' ' + p.text); else if (p.t === 'li') md.push((p.ordered ? '1. ' : '- ') + p.text); else if (p.t === 'table') { const cols = Math.max(...p.rows.map(r => r.length)); const fix = r => '| ' + Array.from({ length: cols }, (_, i) => String(r[i] ?? '').replace(/\|/g, '\\|')).join(' | ') + ' |'; md.push(fix(p.rows[0]), '|' + ' --- |'.repeat(cols), ...p.rows.slice(1).map(fix)); } else md.push(p.text); md.push(''); }); });
    const text = md.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
    if (text.trim().length < 2) throw new Error('No text found — run OCR PDF first.');
    return { name: PD.base(f.name) + '.md', data: new Blob([text], { type: 'text/markdown' }) };
  } });
})();
