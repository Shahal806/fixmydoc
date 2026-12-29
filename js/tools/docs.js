/* Create & edit any document: rich document editor, spreadsheet, Markdown, code/data editor, document & data converters */
'use strict';
(() => {
const $ = PD.$, $$ = PD.$$, esc = PD.esc;

/* ---------- shared converters ---------- */
const runsMd = runs => runs.map(r => { let t = r.text.replace(/([*_`[\]])/g, '\\$1'); if (!t.trim()) return t; if (r.code) t = '`' + r.text + '`'; if (r.b) t = `**${t}**`; if (r.i) t = `*${t}*`; if (r.s) t = `~~${t}~~`; if (r.link) t = `[${t}](${r.link})`; return t; }).join('').replace(/\n/g, '  \n');
PD.blocksToMd = bl => { const out = []; let n = {}; for (const b of bl) { if (b.t !== 'li') n = {}; if (b.t === 'h') out.push('#'.repeat(b.level) + ' ' + runsMd(b.runs), ''); else if (b.t === 'p') out.push(runsMd(b.runs), ''); else if (b.t === 'quote') out.push('> ' + runsMd(b.runs), ''); else if (b.t === 'li') { const l = b.level || 0; n[l] = (n[l] || 0) + 1; out.push('  '.repeat(l) + (b.ordered ? n[l] + '. ' : '- ') + runsMd(b.runs)); if (!bl[bl.indexOf(b) + 1] || bl[bl.indexOf(b) + 1].t !== 'li') out.push(''); } else if (b.t === 'table' && b.rows.length) { const c = Math.max(...b.rows.map(r => r.length)); const row = r => '| ' + Array.from({ length: c }, (_, i) => String(r[i] ?? '').replace(/\|/g, '\\|')).join(' | ') + ' |'; out.push(row(b.rows[0]), '|' + ' --- |'.repeat(c), ...b.rows.slice(1).map(row), ''); } else if (b.t === 'pre') out.push('```', b.text, '```', ''); else if (b.t === 'hr') out.push('---', ''); else if (b.t === 'img') out.push(`![image](data:${b.mime};base64,${btoa(String.fromCharCode(...b.bytes.slice(0, 0)))})`.replace(/\(data:[^)]*\)/, '(image)'), ''); } return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'; };
PD.blocksToText = bl => bl.map(b => b.t === 'table' ? b.rows.map(r => r.join('\t')).join('\n') : b.t === 'pre' ? b.text : b.runs ? (b.t === 'li' ? '• ' : '') + b.runs.map(r => r.text).join('') : b.t === 'hr' ? '----------' : '').filter(x => x !== '').join('\n\n') + '\n';
PD.blocksToDocx = async (bl, title = 'Document') => {
  await PD.loadScript('vendor/docx.iife.js'); const D = docx; const kids = [];
  const runs = rs => rs.flatMap(r => r.text.split('\n').map((t, i) => new D.TextRun({ text: t, break: i ? 1 : 0, bold: r.b, italics: r.i, underline: r.u || r.link ? {} : undefined, strike: r.s, font: r.code ? 'Consolas' : undefined, color: r.link ? '1F4FE0' : r.color ? r.color.replace('#', '') : undefined })));
  for (const b of bl) {
    if (b.t === 'h') kids.push(new D.Paragraph({ children: runs(b.runs), heading: D.HeadingLevel['HEADING_' + Math.min(6, b.level)] }));
    else if (b.t === 'p') kids.push(new D.Paragraph({ children: runs(b.runs), alignment: { center: D.AlignmentType.CENTER, right: D.AlignmentType.RIGHT, justify: D.AlignmentType.JUSTIFIED }[b.align] || undefined, spacing: { after: 120 } }));
    else if (b.t === 'quote') kids.push(new D.Paragraph({ children: runs(b.runs.map(r => ({ ...r, i: true }))), indent: { left: 567 } }));
    else if (b.t === 'li') kids.push(new D.Paragraph({ children: runs(b.runs), ...(b.ordered ? { numbering: { reference: 'num', level: Math.min(8, b.level || 0) } } : { bullet: { level: Math.min(8, b.level || 0) } }) }));
    else if (b.t === 'table' && b.rows.length) { const c = Math.max(...b.rows.map(r => r.length)); kids.push(new D.Table({ width: { size: 100, type: D.WidthType.PERCENTAGE }, rows: b.rows.map((r, ri) => new D.TableRow({ tableHeader: ri === 0, children: Array.from({ length: c }, (_, i) => new D.TableCell({ children: [new D.Paragraph({ children: [new D.TextRun({ text: String(r[i] ?? ''), bold: ri === 0 && b.header !== false })] })] })) })) })); kids.push(new D.Paragraph('')); }
    else if (b.t === 'pre') b.text.split('\n').forEach(l => kids.push(new D.Paragraph({ children: [new D.TextRun({ text: l, font: 'Consolas', size: 19 })] })));
    else if (b.t === 'hr') kids.push(new D.Paragraph({ border: { bottom: { style: D.BorderStyle.SINGLE, size: 6, color: 'BBBBBB', space: 1 } } }));
    else if (b.t === 'img' && b.bytes) { try { const bmp = await createImageBitmap(new Blob([b.bytes], { type: b.mime })); const s = Math.min(1, 600 / bmp.width); const type = /png/.test(b.mime) ? 'png' : /gif/.test(b.mime) ? 'gif' : /bmp/.test(b.mime) ? 'bmp' : 'jpg'; kids.push(new D.Paragraph({ children: [new D.ImageRun({ type, data: b.bytes, transformation: { width: Math.round(bmp.width * s), height: Math.round(bmp.height * s) } })] })); } catch (e) {} }
    else if (b.t === 'break') kids.push(new D.Paragraph({ children: [new D.PageBreak()] }));
  }
  if (!kids.length) kids.push(new D.Paragraph(''));
  const doc = new D.Document({ creator: 'FixMyDoc', title, numbering: { config: [{ reference: 'num', levels: Array.from({ length: 9 }, (_, l) => ({ level: l, format: D.LevelFormat.DECIMAL, text: `%${l + 1}.`, alignment: D.AlignmentType.START, style: { paragraph: { indent: { left: 720 * (l + 1), hanging: 360 } } } })) }] }, sections: [{ children: kids }] });
  return D.Packer.toBlob(doc);
};
/* read any document into HTML */
PD.readAsHtml = async f => {
  const e = PD.ext(f.name);
  if (e === 'docx') return PD.docxToHtml(f);
  if (e === 'md' || e === 'markdown') { await PD.loadScript('vendor/marked.min.js'); return marked.parse(await f.text()); }
  if (e === 'html' || e === 'htm') return PD.sanitize(await f.text());
  if (e === 'pdf') { const st = await PD.convertPdfToHtml(f); return st; }
  if (['csv', 'tsv', 'xlsx', 'xls', 'ods'].includes(e)) return (await PD.sheetRows(f)).map(s => `<h2>${esc(s.name)}</h2><table>${s.rows.map((r, i) => `<tr>${r.map(c => i ? `<td>${esc(c)}</td>` : `<th>${esc(c)}</th>`).join('')}</tr>`).join('')}</table>`).join('');
  const t = await f.text(); return t.split(/\n{2,}/).map(p => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
};
PD.convertPdfToHtml = async f => { const st = await PD.pdfStructure(f); return st.map(pg => pg.paras.map(p => p.t === 'h' ? `<h${p.level}>${esc(p.text)}</h${p.level}>` : p.t === 'li' ? `<ul><li>${esc(p.text)}</li></ul>` : p.t === 'table' ? `<table>${p.rows.map((r, i) => `<tr>${r.map(c => i ? `<td>${esc(c)}</td>` : `<th>${esc(c)}</th>`).join('')}</tr>`).join('')}</table>` : `<p>${esc(p.text)}</p>`).join('')).join('<hr>'); };
PD.exportHtml = async (html, fmt, base) => {
  html = PD.sanitize(html);
  const bl = PD.htmlToBlocks(html);
  if (fmt === 'docx') return { name: base + '.docx', data: await PD.blocksToDocx(bl, base) };
  if (fmt === 'pdf') return PD.savePdf(await PD.blocksToPdf(bl.length ? bl : [{ t: 'p', runs: [{ text: ' ' }] }], { title: base }), base + '.pdf');
  if (fmt === 'md') return { name: base + '.md', data: new Blob([PD.blocksToMd(bl)], { type: 'text/markdown' }) };
  if (fmt === 'txt') return { name: base + '.txt', data: new Blob([PD.blocksToText(bl)], { type: 'text/plain' }) };
  return { name: base + '.html', data: new Blob([`<!DOCTYPE html>\n<html><head><meta charset="utf-8"><title>${esc(base)}</title><style>body{font:16px/1.6 Georgia,serif;max-width:760px;margin:40px auto;padding:0 16px}table{border-collapse:collapse}td,th{border:1px solid #bbb;padding:4px 8px}img{max-width:100%}</style></head><body>\n${html}\n</body></html>`], { type: 'text/html' }) };
};

const resultCard = (host, out) => { const r = $('#res', host); r.classList.remove('hide'); r.innerHTML = `<h3>Saved</h3><div class="res"><span class="nm"><b>${esc(out.name)}</b><small>${PD.bytes(PD.toBlob(out.data).size)}</small></span><button class="btn" id="dl">Download</button></div>`; $('#dl', r).onclick = () => PD.download(out.data, out.name); PD.download(out.data, out.name); };

/* ---------- 1. document editor ---------- */
const TPL = {
  blank: '<p><br></p>',
  letter: `<p style="text-align:right">Your name<br>Street, City<br>${new Date().toLocaleDateString()}</p><p>Recipient name<br>Company<br>Address</p><p><b>Subject: </b>…</p><p>Dear …,</p><p>Write your letter here.</p><p>Kind regards,</p><p>Your name</p>`,
  notes: `<h1>Meeting notes</h1><p><b>Date:</b> ${new Date().toLocaleDateString()} · <b>Attendees:</b> …</p><h2>Agenda</h2><ol><li>…</li></ol><h2>Decisions</h2><ul><li>…</li></ul><h2>Action items</h2><table><tr><th>Action</th><th>Owner</th><th>Due</th></tr><tr><td>…</td><td>…</td><td>…</td></tr></table>`,
  invoice: `<h1>Invoice</h1><p><b>Invoice no.:</b> 001 · <b>Date:</b> ${new Date().toLocaleDateString()}</p><p><b>Bill to:</b><br>Client name<br>Address</p><table><tr><th>Item</th><th>Qty</th><th>Price</th><th>Total</th></tr><tr><td>Service</td><td>1</td><td>100.00</td><td>100.00</td></tr><tr><td></td><td></td><td><b>Total</b></td><td><b>100.00</b></td></tr></table><p>Payment terms: 30 days.</p>`,
  resume: `<h1>Your Name</h1><p>email@example.com · +000 0000 0000 · City</p><h2>Profile</h2><p>Two lines about what you do best.</p><h2>Experience</h2><h3>Job title — Company</h3><p><i>2022 – present</i></p><ul><li>Achievement with a number</li></ul><h2>Education</h2><p>Degree — School, year</p><h2>Skills</h2><p>Skill · Skill · Skill</p>`
};
PD.tool({ id: 'doc-editor', cat: 'create', icon: 'W', name: 'Document editor', desc: 'Write or edit Word, Markdown, HTML or text files — save as DOCX, PDF, MD, HTML or TXT.', keywords: 'word docx editor write document create new letter resume invoice rich text odt edit',
  view(host) {
    host.innerHTML = `<div class="work"><div><div class="toolbar" id="tb" role="toolbar" aria-label="Formatting">
      <select class="inp" id="blk" style="width:auto;min-height:40px;padding:4px 8px" aria-label="Paragraph style"><option value="p">Normal</option><option value="h1">Heading 1</option><option value="h2">Heading 2</option><option value="h3">Heading 3</option><option value="blockquote">Quote</option><option value="pre">Code</option></select>
      <button class="btn" data-c="bold" aria-label="Bold"><b>B</b></button><button class="btn" data-c="italic" aria-label="Italic"><i>I</i></button><button class="btn" data-c="underline" aria-label="Underline"><u>U</u></button><button class="btn" data-c="strikeThrough" aria-label="Strikethrough"><s>S</s></button>
      <button class="btn" data-c="insertUnorderedList" aria-label="Bullet list">• List</button><button class="btn" data-c="insertOrderedList" aria-label="Numbered list">1. List</button>
      <button class="btn" data-c="justifyLeft" aria-label="Align left">⟸</button><button class="btn" data-c="justifyCenter" aria-label="Centre">≡</button><button class="btn" data-c="justifyRight" aria-label="Align right">⟹</button>
      <input type="color" id="fc" aria-label="Text colour" value="#c62828" style="width:44px;height:40px;border:0;background:none"><button class="btn" id="lnk">Link</button><button class="btn" id="tbl">Table</button><button class="btn" id="img">Image</button><button class="btn" data-c="insertHorizontalRule">Line</button><button class="btn" data-c="removeFormat">Clear</button><button class="btn" data-c="undo" aria-label="Undo">↶</button><button class="btn" data-c="redo" aria-label="Redo">↷</button></div>
      <div class="doc" id="doc" contenteditable="true" spellcheck="true" aria-label="Document"></div></div>
      <aside class="side"><div class="card" style="display:grid;gap:12px"><h3>File</h3><div class="row"><button class="btn" id="open">Open file…</button><select class="inp" id="tpl" style="width:auto" aria-label="New from template"><option value="">New from template…</option><option value="blank">Blank</option><option value="letter">Letter</option><option value="notes">Meeting notes</option><option value="invoice">Invoice</option><option value="resume">Résumé</option></select></div>
      <div class="field"><label for="fn">File name</label><input class="inp" id="fn" value="document"></div>
      <div class="field"><span class="lb">Save as</span><div class="seg" id="fmt"><button type="button" data-f="docx" aria-pressed="true">Word</button><button type="button" data-f="pdf" aria-pressed="false">PDF</button><button type="button" data-f="md" aria-pressed="false">Markdown</button><button type="button" data-f="html" aria-pressed="false">HTML</button><button type="button" data-f="txt" aria-pressed="false">Text</button></div></div>
      <button class="btn pri big" id="save">Save</button><div class="notice notice-info" role="note"><div><strong>Browser-saved draft:</strong> <span id="st">Changes auto-save locally in this browser only — export your file before clearing browser data.</span></div></div><p class="err" id="er" role="alert"></p></div><div class="card results hide" id="res"></div></aside></div>`;
    const doc = $('#doc', host); doc.innerHTML = DOMPurifyLite(PD.store.get('draft:doc', TPL.blank)); $('#fn', host).value = PD.store.get('draft:docname', 'document');
    let t; doc.oninput = () => { clearTimeout(t); t = setTimeout(() => { PD.store.set('draft:doc', doc.innerHTML); $('#st', host).textContent = 'Draft saved ' + new Date().toLocaleTimeString(); }, 400); };
    doc.onpaste = e => { e.preventDefault(); const html = e.clipboardData?.getData('text/html'); const plain = e.clipboardData?.getData('text/plain') || ''; if (html) document.execCommand('insertHTML', false, DOMPurifyLite(html)); else document.execCommand('insertText', false, plain); doc.oninput(); };
    doc.ondrop = e => { e.preventDefault(); PD.toast('Use Open file or Image to import local content.'); };
    $('#fn', host).oninput = e => PD.store.set('draft:docname', e.target.value);
    document.execCommand('styleWithCSS', false, true);
    $$('[data-c]', host).forEach(b => b.onmousedown = e => { e.preventDefault(); document.execCommand(b.dataset.c); doc.oninput(); });
    $('#blk', host).onchange = e => { doc.focus(); document.execCommand('formatBlock', false, e.target.value); doc.oninput(); };
    $('#fc', host).oninput = e => { document.execCommand('foreColor', false, e.target.value); doc.oninput(); };
    $('#lnk', host).onmousedown = e => { e.preventDefault(); const sel = getSelection(); if (!sel.rangeCount || sel.isCollapsed) return PD.toast('Select the text to link first'); const r = sel.getRangeAt(0); const box = PD.h(`<div class="card" style="position:fixed;left:50%;top:30%;transform:translateX(-50%);z-index:40;display:grid;gap:8px;min-width:300px"><label class="lb" for="lurl">Link address</label><input class="inp" id="lurl" placeholder="https://"><div class="row"><button class="btn pri" id="lok">Add link</button><button class="btn" id="lno">Cancel</button></div></div>`); document.body.append(box); $('#lurl', box).focus(); $('#lno', box).onclick = () => box.remove(); $('#lok', box).onclick = () => { const u = $('#lurl', box).value.trim(); box.remove(); if (!/^(https?:|mailto:)/i.test(u)) return PD.toast('Use a web or mailto address'); sel.removeAllRanges(); sel.addRange(r); document.execCommand('createLink', false, u); doc.oninput(); }; };
    $('#tbl', host).onmousedown = e => { e.preventDefault(); document.execCommand('insertHTML', false, '<table><tr><th>Heading</th><th>Heading</th><th>Heading</th></tr><tr><td> </td><td> </td><td> </td></tr><tr><td> </td><td> </td><td> </td></tr></table><p><br></p>'); doc.oninput(); };
    $('#img', host).onmousedown = async e => { e.preventDefault(); const sel = getSelection(); const r = sel.rangeCount ? sel.getRangeAt(0) : null; const [f] = await PD.pick({ accept: 'image/png,image/jpeg,image/gif', multiple: false }); if (!f) return; const url = await new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(f); }); doc.focus(); if (r) { sel.removeAllRanges(); sel.addRange(r); } document.execCommand('insertHTML', false, `<img src="${url}" alt="">`); doc.oninput(); };
    $('#tpl', host).onchange = e => { const v = e.target.value; if (!v) return; if (doc.textContent.trim() && !doc.dataset.ok) { doc.dataset.ok = 1; PD.toast('Choose again to replace the current text'); e.target.value = ''; return; } delete doc.dataset.ok; doc.innerHTML = TPL[v]; $('#fn', host).value = v === 'blank' ? 'document' : v; doc.oninput(); e.target.value = ''; };
    $('#open', host).onclick = async () => { const [f] = await PD.pick({ accept: '.docx,.md,.markdown,.html,.htm,.txt,.pdf,.csv,.xlsx', multiple: false }); if (!f) return; try { doc.innerHTML = DOMPurifyLite(await PD.readAsHtml(f)); $('#fn', host).value = PD.base(f.name); doc.oninput(); PD.toast('Opened ' + f.name); } catch (er) { $('#er', host).textContent = er.message; } };
    $$('#fmt button', host).forEach(b => b.onclick = () => $$('#fmt button', host).forEach(x => x.setAttribute('aria-pressed', x === b)));
    $('#save', host).onclick = async () => { $('#er', host).textContent = ''; try { const fmt = $('#fmt [aria-pressed=true]', host).dataset.f; resultCard(host, await PD.exportHtml(doc.innerHTML, fmt, ($('#fn', host).value || 'document').trim())); } catch (e) { console.error(e); $('#er', host).textContent = e.message; } };
  } });
/* Inert, allow-listed HTML preview. Never request remote assets or run embedded markup. */
const DOMPurifyLite = html => {
  const t = document.createElement('template'); t.innerHTML = String(html || '');
  const blocked = 'script,style,iframe,object,embed,link,meta,base,head,title,form,input,button,textarea,select,svg,math,video,audio,source,track,picture,canvas,template,noscript';
  t.content.querySelectorAll(blocked).forEach(el=>el.remove());
  const tags = new Set('a abbr b blockquote br caption code col colgroup dd del div dl dt em figcaption figure font h1 h2 h3 h4 h5 h6 hr i img ins kbd li mark ol p pre q s samp small span strike strong sub sup table tbody td tfoot th thead tr u ul var'.split(' '));
  const safeStyles = new Set('color background-color font-family font-size font-weight font-style text-align text-decoration text-decoration-line vertical-align line-height margin margin-top margin-bottom margin-left margin-right padding padding-top padding-bottom padding-left padding-right border-color border-width border-style width height max-width'.split(' '));
  for (const el of [...t.content.querySelectorAll('*')]) {
    const tag = el.localName; if (!tags.has(tag)) { el.replaceWith(...el.childNodes); continue; }
    for (const a of [...el.attributes]) {
      const n = a.name.toLowerCase(), v = a.value.trim();
      if (n === 'style') {
        const saved = Array.from(el.style).filter(k=>safeStyles.has(k)).map(k=>[k,el.style.getPropertyValue(k)]).filter(([,v])=>!/[\\]|url\s*\(|@import|expression\s*\(/i.test(v));
        el.removeAttribute('style'); for (const [k,v] of saved) el.style.setProperty(k,v);
      } else if (n === 'src' && tag === 'img' && /^data:image\/(?:png|jpeg|gif|webp|bmp);base64,[a-z0-9+/=\s]+$/i.test(v)) { /* local raster only */ }
      else if (n === 'href' && tag === 'a' && /^(?:https?:|mailto:|#)/i.test(v)) { /* explicit user-opened link only */ }
      else if (!['alt','title','colspan','rowspan','width','height','align','dir','lang','start','value','color','face','size'].includes(n)) el.removeAttribute(a.name);
    }
    if (tag==='img' && !el.getAttribute('src')) el.replaceWith(document.createTextNode(el.getAttribute('alt') ? `[Image omitted: ${el.getAttribute('alt')}]` : '[External image omitted]'));
    if (tag==='a' && el.hasAttribute('href')) {el.setAttribute('rel','noopener noreferrer');el.setAttribute('target','_blank');}
  }
  return t.innerHTML;
};
PD.sanitize = DOMPurifyLite;

/* ---------- 2. spreadsheet editor with formulas ---------- */
const colName = i => { let s = ''; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
const colIdx = s => s.toUpperCase().split('').reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0) - 1;
PD.evalSheet = (grid) => {
  const memo = {}, stack = new Set();
  const val = (r, c) => { const k = r + ':' + c; if (k in memo) return memo[k]; if (stack.has(k)) throw new Error('#CYCLE'); stack.add(k); const raw = (grid[r] || [])[c]; let v; if (typeof raw === 'string' && raw.startsWith('=')) { try { v = calc(raw.slice(1)); } catch (e) { v = e.message.startsWith('#') ? e.message : '#ERROR'; } } else { const n = raw === '' || raw == null ? '' : String(raw).trim(); v = n !== '' && !isNaN(+n) ? +n : (raw ?? ''); } stack.delete(k); return memo[k] = v; };
  const range = (a, b) => { const [, c1, r1] = /([A-Z]+)(\d+)/i.exec(a), [, c2, r2] = /([A-Z]+)(\d+)/i.exec(b); const out = []; for (let r = Math.min(+r1, +r2) - 1; r <= Math.max(+r1, +r2) - 1; r++) for (let c = Math.min(colIdx(c1), colIdx(c2)); c <= Math.max(colIdx(c1), colIdx(c2)); c++) out.push(val(r, c)); return out; };
  const FN = { SUM: a => a.flat().filter(x => typeof x === 'number').reduce((s, x) => s + x, 0), AVERAGE: a => { const n = a.flat().filter(x => typeof x === 'number'); return n.length ? n.reduce((s, x) => s + x, 0) / n.length : 0; }, MIN: a => Math.min(...a.flat().filter(x => typeof x === 'number')), MAX: a => Math.max(...a.flat().filter(x => typeof x === 'number')), COUNT: a => a.flat().filter(x => typeof x === 'number').length, COUNTA: a => a.flat().filter(x => x !== '').length, ROUND: a => { const [x, d = 0] = a.flat(); return Math.round(x * 10 ** d) / 10 ** d; }, ABS: a => Math.abs(a.flat()[0]), IF: a => a[0] ? a[1] : a[2], CONCAT: a => a.flat().join(''), LEN: a => String(a.flat()[0] ?? '').length, UPPER: a => String(a.flat()[0] ?? '').toUpperCase(), LOWER: a => String(a.flat()[0] ?? '').toLowerCase() };
  function calc(expr) {
    const toks = expr.match(/\s*("(?:[^"]|"")*"|[A-Z]+\d+:[A-Z]+\d+|[A-Z]+\d+|[A-Z]+(?=\()|\d+\.?\d*(?:e[+-]?\d+)?|<=|>=|<>|[-+*/^(),&<>=%])/gi);
    if (!toks || toks.join('').replace(/\s/g, '') !== expr.replace(/\s/g, '')) throw new Error('#SYNTAX');
    let i = 0; const peek = () => (toks[i] || '').trim(), next = () => (toks[i++] || '').trim();
    const num = v => { if (v === '') return 0; if (typeof v === 'number') return v; if (typeof v === 'string' && v.startsWith('#')) throw new Error(v); const n = +v; if (isNaN(n)) throw new Error('#VALUE'); return n; };
    const prim = () => { const t = next(); if (t === '(') { const v = cmp(); next(); return v; } if (t === '-') return -num(pow()); if (t === '+') return num(pow()); if (/^"/.test(t)) return t.slice(1, -1).replace(/""/g, '"'); if (/^\d/.test(t)) return +t; if (/^[A-Z]+\d+:[A-Z]+\d+$/i.test(t)) { const [a, b] = t.split(':'); return range(a, b); } if (/^[A-Z]+\d+$/i.test(t)) { const [, c, r] = /([A-Z]+)(\d+)/i.exec(t); return val(+r - 1, colIdx(c)); } if (/^[A-Z]+$/i.test(t) && peek() === '(') { next(); const args = []; if (peek() !== ')') { args.push(cmp()); while (peek() === ',') { next(); args.push(cmp()); } } next(); const f = FN[t.toUpperCase()]; if (!f) throw new Error('#NAME?'); return f(args.map(a => Array.isArray(a) ? a : [a]).length && t.toUpperCase() === 'IF' ? args : args.map(a => Array.isArray(a) ? a : [a])); } throw new Error('#SYNTAX'); };
    const pct = () => { let v = prim(); while (peek() === '%') { next(); v = num(v) / 100; } return v; };
    const pow = () => { let v = pct(); while (peek() === '^') { next(); v = num(v) ** num(pct()); } return v; };
    const mul = () => { let v = pow(); while (peek() === '*' || peek() === '/') { const o = next(); const r = num(pow()); if (o === '/' && r === 0) throw new Error('#DIV/0!'); v = o === '*' ? num(v) * r : num(v) / r; } return v; };
    const add = () => { let v = mul(); while (peek() === '+' || peek() === '-' || peek() === '&') { const o = next(); const r = mul(); v = o === '&' ? String(v) + String(r) : o === '+' ? num(v) + num(r) : num(v) - num(r); } return v; };
    const cmp = () => { let v = add(); while (['=', '<', '>', '<=', '>=', '<>'].includes(peek())) { const o = next(); const r = add(); v = o === '=' ? v == r : o === '<>' ? v != r : o === '<' ? v < r : o === '>' ? v > r : o === '<=' ? v <= r : v >= r; } return v; };
    const v = cmp(); if (i < toks.length) throw new Error('#SYNTAX'); if (Array.isArray(v)) throw new Error('#VALUE'); return typeof v === 'number' ? Math.round(v * 1e10) / 1e10 : v;
  }
  return (r, c) => val(r, c);
};
PD.tool({ id: 'sheet-editor', cat: 'create', icon: 'XLS', name: 'Spreadsheet editor', desc: 'Create or edit XLSX, CSV and ODS sheets — formulas like SUM, AVERAGE, IF work live.', keywords: 'excel xlsx csv spreadsheet sheet table edit create formula grid ods',
  view(host) {
    host.innerHTML = `<div class="work"><div><div class="toolbar"><button class="btn" id="ar">+ Row</button><button class="btn" id="ac">+ Column</button><button class="btn" id="dr">− Row</button><button class="btn" id="dc">− Column</button><button class="btn" id="srt">Sort by column</button><span id="tabs" class="row"></span><button class="btn" id="ash">+ Sheet</button></div><div class="row small mut" style="margin-bottom:6px"><b id="ref">A1</b><input class="inp" id="fx" style="flex:1;min-height:38px" aria-label="Cell contents or formula" placeholder="Value or =SUM(A1:A5)"></div><div class="sheet-wrap"><table class="sheet" id="sh"></table></div></div>
    <aside class="side"><div class="card" style="display:grid;gap:12px"><h3>File</h3><div class="row"><button class="btn" id="open">Open file…</button><button class="btn" id="new">New sheet</button></div><div class="field"><label for="fn">File name</label><input class="inp" id="fn" value="sheet"></div><div class="field"><span class="lb">Save as</span><div class="seg" id="fmt"><button type="button" data-f="xlsx" aria-pressed="true">Excel</button><button type="button" data-f="csv" aria-pressed="false">CSV</button><button type="button" data-f="ods" aria-pressed="false">ODS</button><button type="button" data-f="pdf" aria-pressed="false">PDF</button><button type="button" data-f="json" aria-pressed="false">JSON</button></div></div><button class="btn pri big" id="save">Save</button><div class="notice notice-info" role="note"><div><strong>Browser-saved draft:</strong> Your sheet auto-saves in this browser only. Export to Excel, CSV, or PDF to keep a permanent copy.</div></div><p class="small mut" style="margin:0">Formulas: SUM, AVERAGE, MIN, MAX, COUNT, COUNTA, ROUND, ABS, IF, CONCAT, LEN, UPPER, LOWER, + − × ÷ ^ % &amp; and comparisons.</p><p class="err" id="er" role="alert"></p></div><div class="card results hide" id="res"></div></aside></div>`;
    let book = PD.store.get('draft:sheet', null) || { sheets: [{ name: 'Sheet1', g: Array.from({ length: 20 }, () => Array(8).fill('')) }], cur: 0 };
    let sel = [0, 0];
    const S = () => book.sheets[book.cur];
    const save = () => PD.store.set('draft:sheet', book);
    const draw = () => {
      const g = S().g; const cols = Math.max(...g.map(r => r.length)); g.forEach(r => { while (r.length < cols) r.push(''); });
      const ev = PD.evalSheet(g);
      $('#sh', host).innerHTML = `<thead><tr><th class="rh"></th>${Array.from({ length: cols }, (_, c) => `<th scope="col">${colName(c)}</th>`).join('')}</tr></thead><tbody>${g.map((r, ri) => `<tr><th class="rh" scope="row">${ri + 1}</th>${r.map((v, ci) => { const shown = typeof v === 'string' && v.startsWith('=') ? ev(ri, ci) : v; return `<td><input data-r="${ri}" data-c="${ci}" value="${esc(shown)}" aria-label="${colName(ci)}${ri + 1}" ${typeof v === 'string' && v.startsWith('=') ? 'data-f="1" style="color:var(--acc)"' : ''}></td>`; }).join('')}</tr>`).join('')}</tbody>`;
      $('#tabs', host).innerHTML = book.sheets.map((s, i) => `<button class="btn" data-s="${i}" aria-pressed="${i === book.cur}" style="min-height:36px;padding:4px 10px">${esc(s.name)}</button>`).join('');
      $$('[data-s]', host).forEach(b => { b.onclick = () => { book.cur = +b.dataset.s; draw(); }; b.ondblclick = () => { const n = window.prompt ? null : null; }; });
      $$('#sh input', host).forEach(inp => {
        const r = +inp.dataset.r, c = +inp.dataset.c;
        inp.onfocus = () => { sel = [r, c]; $('#ref', host).textContent = colName(c) + (r + 1); $('#fx', host).value = g[r][c]; if (inp.dataset.f) inp.value = g[r][c]; };
        inp.oninput = () => { $('#fx', host).value = inp.value; };
        inp.onchange = () => { g[r][c] = inp.value; save(); const a = document.activeElement; draw(); const nx = $(`[data-r="${a && a.dataset ? a.dataset.r : r}"][data-c="${a && a.dataset ? a.dataset.c : c}"]`, host); };
        inp.onblur = () => { if (inp.dataset.f && inp.value === g[r][c]) { const ev2 = PD.evalSheet(g); inp.value = ev2(r, c); } };
        inp.onkeydown = e => { const mv = { ArrowDown: [1, 0], Enter: [1, 0], ArrowUp: [-1, 0] }[e.key]; if (mv) { e.preventDefault(); g[r][c] = inp.value; save(); draw(); const n2 = $(`[data-r="${Math.max(0, Math.min(g.length - 1, r + mv[0]))}"][data-c="${c}"]`, host); n2 && n2.focus(); } };
      });
    };
    $('#fx', host).onchange = e => { S().g[sel[0]][sel[1]] = e.target.value; save(); draw(); };
    $('#ar', host).onclick = () => { S().g.splice(sel[0] + 1, 0, Array(S().g[0].length).fill('')); save(); draw(); };
    $('#ac', host).onclick = () => { S().g.forEach(r => r.splice(sel[1] + 1, 0, '')); save(); draw(); };
    $('#dr', host).onclick = () => { if (S().g.length > 1) { S().g.splice(sel[0], 1); sel[0] = Math.max(0, sel[0] - 1); save(); draw(); } };
    $('#dc', host).onclick = () => { if (S().g[0].length > 1) { S().g.forEach(r => r.splice(sel[1], 1)); sel[1] = Math.max(0, sel[1] - 1); save(); draw(); } };
    $('#srt', host).onclick = () => { const c = sel[1]; const [h, ...rows] = S().g; const asc = !S()._asc; S()._asc = asc; rows.sort((a, b) => { const x = a[c], y = b[c]; const nx = +x, ny = +y; const r = x === '' ? 1 : y === '' ? -1 : !isNaN(nx) && !isNaN(ny) ? nx - ny : String(x).localeCompare(String(y)); return asc ? r : -r; }); S().g = [h, ...rows]; save(); draw(); PD.toast(`Sorted by ${colName(c)} (${asc ? 'A→Z' : 'Z→A'}), row 1 kept as header`); };
    $('#ash', host).onclick = () => { book.sheets.push({ name: 'Sheet' + (book.sheets.length + 1), g: Array.from({ length: 20 }, () => Array(8).fill('')) }); book.cur = book.sheets.length - 1; save(); draw(); };
    $('#new', host).onclick = () => { book = { sheets: [{ name: 'Sheet1', g: Array.from({ length: 20 }, () => Array(8).fill('')) }], cur: 0 }; $('#fn', host).value = 'sheet'; save(); draw(); };
    $('#open', host).onclick = async () => { const [f] = await PD.pick({ accept: '.xlsx,.xls,.ods,.csv,.tsv', multiple: false }); if (!f) return; try { await PD.loadScript('vendor/xlsx.full.min.js'); const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' }); book = { cur: 0, sheets: wb.SheetNames.map(n => { const ws = wb.Sheets[n]; const ref = ws['!ref']; if (!ref) return { name: n, g: [['']] }; const rg = XLSX.utils.decode_range(ref); const g = []; for (let r = 0; r <= rg.e.r; r++) { const row = []; for (let c = 0; c <= rg.e.c; c++) { const cell = ws[XLSX.utils.encode_cell({ r, c })]; row.push(cell ? (cell.f ? '=' + cell.f : cell.w ?? String(cell.v ?? '')) : ''); } g.push(row); } return { name: n, g }; }) }; $('#fn', host).value = PD.base(f.name); save(); draw(); PD.toast('Opened ' + f.name); } catch (e) { $('#er', host).textContent = 'Could not open: ' + e.message; } };
    $$('#fmt button', host).forEach(b => b.onclick = () => $$('#fmt button', host).forEach(x => x.setAttribute('aria-pressed', x === b)));
    $('#save', host).onclick = async () => {
      $('#er', host).textContent = ''; const fmt = $('#fmt [aria-pressed=true]', host).dataset.f; const base = ($('#fn', host).value || 'sheet').trim();
      try {
        await PD.loadScript('vendor/xlsx.full.min.js');
        const computed = s => { const ev = PD.evalSheet(s.g); return s.g.map((r, ri) => r.map((v, ci) => typeof v === 'string' && v.startsWith('=') ? ev(ri, ci) : v)); };
        const trimG = g => { let rows = g.map(r => { const x = r.slice(); while (x.length && x[x.length - 1] === '') x.pop(); return x; }); while (rows.length && !rows[rows.length - 1].length) rows.pop(); return rows; };
        let out;
        if (fmt === 'xlsx' || fmt === 'ods') { const wb = XLSX.utils.book_new(); book.sheets.forEach(s => { const ev = PD.evalSheet(s.g); const ws = {}; let maxR = 0, maxC = 0; s.g.forEach((r, ri) => r.forEach((v, ci) => { if (v === '' || v == null) return; const a = XLSX.utils.encode_cell({ r: ri, c: ci }); if (typeof v === 'string' && v.startsWith('=')) { const val = ev(ri, ci); ws[a] = { f: v.slice(1), v: val, t: typeof val === 'number' ? 'n' : typeof val === 'boolean' ? 'b' : 's' }; } else { const n = +v; ws[a] = String(v).trim() !== '' && !isNaN(n) ? { v: n, t: 'n' } : { v: String(v), t: 's' }; } maxR = Math.max(maxR, ri); maxC = Math.max(maxC, ci); })); ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: maxR, c: maxC } }); XLSX.utils.book_append_sheet(wb, ws, s.name.slice(0, 31)); }); out = { name: base + '.' + fmt, data: new Blob([XLSX.write(wb, { type: 'array', bookType: fmt })], { type: PD.mime('x.' + fmt) }) }; }
        else if (fmt === 'csv') { const rows = trimG(computed(S())); out = { name: base + '.csv', data: new Blob([XLSX.utils.sheet_to_csv(XLSX.utils.aoa_to_sheet(rows))], { type: 'text/csv' }) }; }
        else if (fmt === 'json') { const rows = trimG(computed(S())); const [h, ...rest] = rows; const objs = rest.map(r => Object.fromEntries((h || []).map((k, i) => [k || colName(i), r[i] ?? '']))); out = { name: base + '.json', data: new Blob([JSON.stringify(objs, null, 2)], { type: 'application/json' }) }; }
        else { const bl = []; book.sheets.forEach((s, i) => { if (i) bl.push({ t: 'break' }); if (book.sheets.length > 1) bl.push({ t: 'h', level: 2, runs: [{ text: s.name }] }); const rows = trimG(computed(s)); bl.push(rows.length ? { t: 'table', rows: rows.map(r => r.map(String)) } : { t: 'p', runs: [{ text: '(empty)' }] }); }); out = await PD.savePdf(await PD.blocksToPdf(bl, { landscape: true, base: 10, title: base }), base + '.pdf'); }
        resultCard(host, out);
      } catch (e) { console.error(e); $('#er', host).textContent = e.message; }
    };
    draw();
  } });

/* ---------- 3. markdown editor ---------- */
PD.tool({ id: 'md-editor', cat: 'create', icon: 'MD', name: 'Markdown editor', desc: 'Write Markdown with a live preview — export to PDF, Word, HTML or .md.', keywords: 'markdown md editor notes readme write preview',
  view(host) {
    host.innerHTML = `<div class="split2"><div class="field"><label for="src">Markdown</label><textarea class="inp" id="src" style="min-height:62vh;font:14px/1.55 ui-monospace,Menlo,Consolas,monospace"></textarea></div><div class="field"><span class="lb">Preview</span><div class="doc" id="pv" style="min-height:62vh;padding:24px"></div></div></div>
    <div class="card" style="display:grid;gap:12px;margin-top:14px"><div class="row"><button class="btn" id="open">Open .md / .txt…</button><input class="inp" id="fn" value="notes" style="max-width:220px" aria-label="File name"><div class="seg" id="fmt"><button type="button" data-f="md" aria-pressed="true">.md</button><button type="button" data-f="pdf" aria-pressed="false">PDF</button><button type="button" data-f="docx" aria-pressed="false">Word</button><button type="button" data-f="html" aria-pressed="false">HTML</button></div><button class="btn pri" id="save">Save</button></div><div class="notice notice-info" role="note"><div><strong>Browser-saved draft:</strong> Markdown notes auto-save locally in this browser. Export to PDF (with UTF-8 &amp; Arabic support), Word, HTML, or .md anytime.</div></div><p class="err" id="er" role="alert"></p></div><div class="card results hide" id="res" style="margin-top:12px"></div>`;
    const src = $('#src', host); src.value = PD.store.get('draft:md', '# My notes\n\nWrite **Markdown** here. The preview updates as you type.\n\n- Lists\n- [Links](https://example.com)\n- `code`\n\n| Column | Value |\n| --- | --- |\n| A | 1 |\n');
    const pv = async () => { await PD.loadScript('vendor/marked.min.js'); $('#pv', host).innerHTML = PD.sanitize(marked.parse(src.value)); PD.store.set('draft:md', src.value); };
    src.oninput = pv; pv();
    $('#open', host).onclick = async () => { const [f] = await PD.pick({ accept: '.md,.markdown,.txt', multiple: false }); if (f) { src.value = await f.text(); $('#fn', host).value = PD.base(f.name); pv(); } };
    $$('#fmt button', host).forEach(b => b.onclick = () => $$('#fmt button', host).forEach(x => x.setAttribute('aria-pressed', x === b)));
    $('#save', host).onclick = async () => { $('#er', host).textContent = ''; try { const fmt = $('#fmt [aria-pressed=true]', host).dataset.f; const base = ($('#fn', host).value || 'notes').trim(); if (fmt === 'md') resultCard(host, { name: base + '.md', data: new Blob([src.value], { type: 'text/markdown' }) }); else { await pv(); resultCard(host, await PD.exportHtml($('#pv', host).innerHTML, fmt, base)); } } catch (e) { $('#er', host).textContent = e.message; } };
  } });

/* strict JSON scanner that reports where the first error is (browsers don't all give a position) */
PD.jsonErrorAt = s => {
  let i = 0; const ws = () => { while (i < s.length && ' \t\n\r'.includes(s[i])) i++; };
  const fail = m => { throw { pos: i, msg: m }; };
  const val = () => { ws(); const c = s[i];
    if (c === '{') { i++; ws(); if (s[i] === '}') { i++; return; } for (;;) { ws(); if (s[i] !== '"') fail('expected a "quoted" key'); str(); ws(); if (s[i] !== ':') fail('expected ":" after the key'); i++; val(); ws(); if (s[i] === ',') { i++; continue; } if (s[i] === '}') { i++; return; } fail('expected "," or "}"'); } }
    if (c === '[') { i++; ws(); if (s[i] === ']') { i++; return; } for (;;) { val(); ws(); if (s[i] === ',') { i++; continue; } if (s[i] === ']') { i++; return; } fail('expected "," or "]"'); } }
    if (c === '"') return str();
    const m = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?|^true|^false|^null/.exec(s.slice(i)); if (m && m[0]) { i += m[0].length; return; }
    fail(i >= s.length ? 'unexpected end of file' : `unexpected "${c}"`); };
  const str = () => { i++; while (i < s.length && s[i] !== '"') { if (s[i] === '\\') i++; else if (s[i] === '\n') fail('line break inside a string'); i++; } if (i >= s.length) fail('unterminated string'); i++; };
  try { val(); ws(); if (i < s.length) fail('extra text after the JSON value'); return { pos: i, msg: 'unknown error' }; } catch (e) { if (e && 'pos' in e) return e; return { pos: i, msg: String(e) }; }
};
/* ---------- 4. code & data editor ---------- */
const LANGS = { json: 'JSON', yaml: 'YAML', xml: 'XML', csv: 'CSV', html: 'HTML', css: 'CSS', js: 'JavaScript', md: 'Markdown', txt: 'Plain text', sql: 'SQL', ini: 'INI / config', py: 'Python', sh: 'Shell' };
PD.validate = async (lang, text) => {
  if (lang === 'json') { try { JSON.parse(text); return { ok: true, msg: 'Valid JSON' }; } catch (e) { const at = PD.jsonErrorAt(text); const pre = text.slice(0, at.pos); return { ok: false, msg: `JSON error at line ${pre.split('\n').length}, column ${pre.length - pre.lastIndexOf('\n')}: ${at.msg}` }; } }
  if (lang === 'yaml') { await PD.loadScript('vendor/js-yaml.min.js'); try { jsyaml.loadAll(text, () => {}); return { ok: true, msg: 'Valid YAML' }; } catch (e) { return { ok: false, msg: 'YAML error: ' + e.message.split('\n')[0] }; } }
  if (lang === 'xml') { const d = new DOMParser().parseFromString(text, 'application/xml'); const er = d.querySelector('parsererror'); return er ? { ok: false, msg: 'XML error: ' + er.textContent.split('\n').slice(0, 2).join(' ') } : { ok: true, msg: 'Well-formed XML' }; }
  if (lang === 'csv') { await PD.loadScript('vendor/xlsx.full.min.js'); const wb = XLSX.read(text, { type: 'string' }); const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1 }); const w = new Set(rows.map(r => r.length)); return { ok: w.size <= 1, msg: `${rows.length} rows` + (w.size > 1 ? ` — rows have different column counts (${[...w].join(', ')})` : `, ${[...w][0] || 0} columns`) }; }
  return { ok: null, msg: `Syntax validation is not available for ${LANGS[lang] || lang}; ${text.split('\n').length} line(s).` };
};
const fmtXml = s => { let out = '', ind = 0; s.replace(/>\s*</g, '><').replace(/(<[^>]+>)/g, '\n$1\n').split('\n').map(x => x.trim()).filter(Boolean).forEach(t => { if (/^<\//.test(t)) ind = Math.max(0, ind - 1); out += '  '.repeat(ind) + t + '\n'; if (/^<[^!?/][^>]*[^/]>$/.test(t) && !/^<[^>]+>.*<\/[^>]+>$/.test(t)) ind++; }); return out.replace(/(<([\w:.-]+)[^>]*>)\n\s*([^<\n]+)\n\s*(<\/\2>)/g, '$1$3$4'); };
PD.tool({ id: 'code-editor', cat: 'create', icon: '{ }', name: 'Code & data editor', desc: 'Edit plain code and text; validate JSON, YAML, XML and CSV locally.', keywords: 'json yaml yml xml csv code editor validate format pretty minify lint config text create file ini',
  view(host) {
    host.innerHTML = `<div class="work"><div><div class="toolbar"><select class="inp" id="lang" style="width:auto;min-height:40px;padding:4px 8px" aria-label="File type">${Object.entries(LANGS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select><button class="btn" id="val">Validate</button><button class="btn" id="fmt">Format</button><button class="btn" id="min">Minify</button><button class="btn" id="sortk">Sort keys</button><button class="btn" id="tree">Tree view</button></div>
      <textarea class="inp" id="src" spellcheck="false" style="min-height:58vh;font:14px/1.55 ui-monospace,Menlo,Consolas,monospace;white-space:pre;tab-size:2" aria-label="File contents"></textarea><p class="small" id="msg" role="status"></p><div id="tv" class="card hide" style="max-height:50vh;overflow:auto;font:13.5px ui-monospace,monospace"></div></div>
      <aside class="side"><div class="card" style="display:grid;gap:12px"><h3>File</h3><div class="row"><button class="btn" id="open">Open…</button><button class="btn" id="new">New</button></div><div class="field"><label for="fn">File name</label><input class="inp" id="fn" value="data.json"></div><button class="btn pri big" id="save">Save file</button><div class="notice notice-info" role="note"><div><strong>Browser-saved draft:</strong> Your code and data stay in this browser's local storage with live validation for JSON, YAML, XML and CSV only. Other file types are text editing.</div></div><p class="small mut" style="margin:0">Need another format? Use <a href="#data-convert">Data converter</a>.</p><p class="err" id="er" role="alert"></p></div><div class="card results hide" id="res"></div></aside></div>`;
    const src = $('#src', host), lang = $('#lang', host), msg = (t, ok) => { const m = $('#msg', host); m.textContent = t; m.style.color = ok === false ? 'var(--bad)' : ok ? 'var(--ok)' : ''; };
    const d = PD.store.get('draft:code', { lang: 'json', name: 'data.json', text: '{\n  "name": "Example",\n  "items": [1, 2, 3],\n  "active": true\n}\n' });
    lang.value = d.lang; src.value = d.text; $('#fn', host).value = d.name;
    let valT;
    const updateControls = () => { const k = lang.value; $('#fmt',host).disabled = !['json','yaml','xml','html'].includes(k); $('#min',host).disabled = !['json','xml','html'].includes(k); $('#sortk',host).disabled = $('#tree',host).disabled = !['json','yaml'].includes(k); };
    const liveVal = () => { clearTimeout(valT); valT = setTimeout(async () => { if (!src.isConnected) return; const r = await PD.validate(lang.value, src.value); msg((r.ok === null ? '' : r.ok ? '✓ ' : '✗ ') + r.msg, r.ok); }, 250); };
    const keep = () => { updateControls(); PD.store.set('draft:code', { lang: lang.value, name: $('#fn', host).value, text: src.value }); liveVal(); };
    src.oninput = keep; $('#fn', host).oninput = keep;
    updateControls(); liveVal();
    src.onkeydown = e => { if (e.key === 'Tab') { e.preventDefault(); const s = src.selectionStart; src.setRangeText('  ', s, src.selectionEnd, 'end'); keep(); } };
    lang.onchange = () => { const fn = $('#fn', host); fn.value = PD.base(fn.value || 'file') + '.' + (lang.value === 'yaml' ? 'yaml' : lang.value); keep(); };
    const parse = async () => { if (lang.value === 'json') return JSON.parse(src.value); if (lang.value === 'yaml') { await PD.loadScript('vendor/js-yaml.min.js'); return jsyaml.load(src.value); } throw new Error('Only JSON and YAML can be parsed for this.'); };
    $('#val', host).onclick = async () => { const r = await PD.validate(lang.value, src.value); msg((r.ok === null ? '' : r.ok ? '✓ ' : '✗ ') + r.msg, r.ok); };
    $('#fmt', host).onclick = async () => { try { if (lang.value === 'json') src.value = JSON.stringify(JSON.parse(src.value), null, 2) + '\n'; else if (lang.value === 'yaml') { await PD.loadScript('vendor/js-yaml.min.js'); src.value = jsyaml.dump(jsyaml.load(src.value), { lineWidth: 120 }); } else if (lang.value === 'xml' || lang.value === 'html') src.value = fmtXml(src.value); else src.value = src.value.split('\n').map(l => l.replace(/\s+$/, '')).join('\n').replace(/\n{3,}/g, '\n\n'); keep(); msg('Formatted', true); } catch (e) { msg('Cannot format: ' + e.message, false); } };
    $('#min', host).onclick = () => { try { if (lang.value === 'json') src.value = JSON.stringify(JSON.parse(src.value)); else if (lang.value === 'xml' || lang.value === 'html') src.value = src.value.replace(/>\s+</g, '><').trim(); else src.value = src.value.replace(/\n\s*\n/g, '\n').trim(); keep(); msg('Minified', true); } catch (e) { msg('Cannot minify: ' + e.message, false); } };
    const sortDeep = v => Array.isArray(v) ? v.map(sortDeep) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sortDeep(v[k])])) : v;
    $('#sortk', host).onclick = async () => { try { const v = sortDeep(await parse()); if (lang.value === 'json') src.value = JSON.stringify(v, null, 2) + '\n'; else src.value = jsyaml.dump(v); keep(); msg('Keys sorted', true); } catch (e) { msg(e.message, false); } };
    $('#tree', host).onclick = async () => { const tv = $('#tv', host); if (!tv.classList.contains('hide')) { tv.classList.add('hide'); return; } try { const v = await parse(); const node = (k, x) => x && typeof x === 'object' ? `<details open><summary>${k !== null ? `<b>${esc(k)}</b>: ` : ''}${Array.isArray(x) ? `[${x.length}]` : `{${Object.keys(x).length}}`}</summary><div style="padding-left:18px">${Object.entries(x).map(([a, b]) => node(a, b)).join('')}</div></details>` : `<div>${k !== null ? `<b>${esc(k)}</b>: ` : ''}<span style="color:${typeof x === 'string' ? 'var(--ok)' : 'var(--acc)'}">${esc(JSON.stringify(x))}</span></div>`; tv.innerHTML = node(null, v); tv.classList.remove('hide'); } catch (e) { msg(e.message, false); } };
    $('#open', host).onclick = async () => { const [f] = await PD.pick({ accept: '*/*', multiple: false }); if (!f) return; if (f.size > 20e6) return msg('That file is over 20 MB — too big for the editor.', false); src.value = await f.text(); $('#fn', host).value = f.name; const e = PD.ext(f.name); lang.value = e === 'yml' ? 'yaml' : e === 'htm' ? 'html' : LANGS[e] ? e : 'txt'; keep(); msg('Opened ' + f.name, true); };
    $('#new', host).onclick = () => { src.value = lang.value === 'json' ? '{\n  \n}\n' : ''; $('#fn', host).value = 'untitled.' + (lang.value === 'yaml' ? 'yaml' : lang.value); keep(); };
    $('#save', host).onclick = async () => { const name = ($('#fn', host).value || 'file.txt').trim(); const r = await PD.validate(lang.value, src.value); if (r.ok === false) msg('Saved, but note: ' + r.msg, false); else if (r.ok === null) msg(r.msg, null); resultCard(host, { name, data: new Blob([src.value], { type: PD.mime(name) === 'application/octet-stream' ? 'text/plain' : PD.mime(name) }) }); };
  } });

/* ---------- 5. document converter (any → any) ---------- */
PD.tool({ id: 'doc-convert', cat: 'create', icon: '⇄', name: 'Document converter', desc: 'Convert between Word, PDF, Markdown, HTML and text in any direction — many files at once.', multiple: true, accept: '.docx,.pdf,.md,.markdown,.html,.htm,.txt,.csv,.xlsx', action: 'Convert', dropLabel: 'Choose documents', keywords: 'convert docx pdf md markdown html txt word any format',
  options: [{ type: 'seg', id: 'to', label: 'Convert to', value: 'docx', str: true, choices: [['docx', 'Word'], ['pdf', 'PDF'], ['md', 'Markdown'], ['html', 'HTML'], ['txt', 'Text']] }],
  async run(files, o, { progress }) { const out = []; for (let i = 0; i < files.length; i++) { progress(i / files.length, files[i].name); const html = await PD.readAsHtml(files[i]); if (!html.replace(/<[^>]+>/g, '').trim() && !/<img/i.test(html)) throw new Error(`${files[i].name} has no readable text.`); out.push(await PD.exportHtml(PD.sanitize(html), o.to, PD.base(files[i].name))); } return out; } });

/* ---------- 6. data converter ---------- */
const DATA = [['json', 'JSON'], ['csv', 'CSV'], ['tsv', 'TSV'], ['xlsx', 'Excel'], ['yaml', 'YAML'], ['xml', 'XML'], ['md', 'Markdown table'], ['html', 'HTML table']];
PD.readData = async (text, fmt) => {
  if (fmt === 'json') { const v = JSON.parse(text); return v; }
  if (fmt === 'yaml' || fmt === 'yml') { await PD.loadScript('vendor/js-yaml.min.js'); return jsyaml.load(text); }
  if (fmt === 'xml') { const d = new DOMParser().parseFromString(text, 'application/xml'); if (d.querySelector('parsererror')) throw new Error('The XML is not well-formed.'); const conv = el => { const kids = [...el.children]; const attrs = Object.fromEntries([...el.attributes].map(a => ['@' + a.name, a.value])); if (!kids.length) return Object.keys(attrs).length ? { ...attrs, '#text': el.textContent } : el.textContent; const o = { ...attrs }; kids.forEach(k => { const v = conv(k); if (k.tagName in o) { if (!Array.isArray(o[k.tagName])) o[k.tagName] = [o[k.tagName]]; o[k.tagName].push(v); } else o[k.tagName] = v; }); return o; }; const root = d.documentElement; const v = conv(root); const arr = v && typeof v === 'object' ? Object.values(v).find(Array.isArray) : null; return arr || v; }
  if (fmt === 'md') { const rows = text.split('\n').filter(l => /^\s*\|/.test(l) && !/^\s*\|\s*:?-{2,}/.test(l)).map(l => l.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim())); return rowsToObjs(rows); }
  if (fmt === 'html') { const d = new DOMParser().parseFromString(text, 'text/html'); const t = d.querySelector('table'); if (!t) throw new Error('No <table> found.'); return rowsToObjs($$('tr', t).map(tr => $$('th,td', tr).map(td => td.textContent.trim()))); }
  await PD.loadScript('vendor/xlsx.full.min.js'); const wb = XLSX.read(text, { type: typeof text === 'string' ? 'string' : 'array', FS: fmt === 'tsv' ? '\t' : undefined }); return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' });
};
const rowsToObjs = rows => { const [h, ...r] = rows; if (!h) return []; return r.map(x => Object.fromEntries(h.map((k, i) => [k || 'col' + (i + 1), x[i] ?? '']))); };
const flatten = (o, p = '', out = {}) => { if (o && typeof o === 'object' && !Array.isArray(o)) Object.entries(o).forEach(([k, v]) => flatten(v, p ? p + '.' + k : k, out)); else out[p || 'value'] = Array.isArray(o) ? JSON.stringify(o) : o; return out; };
const toRows = v => { const arr = Array.isArray(v) ? v : v && typeof v === 'object' ? (Object.values(v).find(Array.isArray) || [v]) : [{ value: v }]; const objs = arr.map(x => x && typeof x === 'object' ? flatten(x) : { value: x }); const keys = []; objs.forEach(o => Object.keys(o).forEach(k => { if (!keys.includes(k)) keys.push(k); })); return [keys, ...objs.map(o => keys.map(k => o[k] ?? ''))]; };
const xmlEsc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
const toXml = (v, tag = 'root', ind = '') => { const t = String(tag).replace(/[^\w.-]/g, '_').replace(/^[^A-Za-z_]/, '_$&'); if (Array.isArray(v)) return v.map(x => toXml(x, t === 'root' ? 'item' : t, ind)).join(''); if (v && typeof v === 'object') return `${ind}<${t}>\n${Object.entries(v).map(([k, x]) => toXml(x, k, ind + '  ')).join('')}${ind}</${t}>\n`; return `${ind}<${t}>${xmlEsc(v)}</${t}>\n`; };
PD.writeData = async (v, fmt, base) => {
  if (fmt === 'json') return { name: base + '.json', data: new Blob([JSON.stringify(v, null, 2) + '\n'], { type: 'application/json' }) };
  if (fmt === 'yaml') { await PD.loadScript('vendor/js-yaml.min.js'); return { name: base + '.yaml', data: new Blob([jsyaml.dump(v)], { type: 'text/yaml' }) }; }
  if (fmt === 'xml') return { name: base + '.xml', data: new Blob(['<?xml version="1.0" encoding="UTF-8"?>\n' + (Array.isArray(v) ? `<root>\n${toXml(v, 'item', '  ')}</root>\n` : toXml(v, 'root'))], { type: 'application/xml' }) };
  const rows = toRows(v);
  if (fmt === 'md') { const row = r => '| ' + r.map(c => String(c).replace(/\|/g, '\\|')).join(' | ') + ' |'; return { name: base + '.md', data: new Blob([[row(rows[0]), '|' + ' --- |'.repeat(rows[0].length), ...rows.slice(1).map(row)].join('\n') + '\n'], { type: 'text/markdown' }) }; }
  if (fmt === 'html') return { name: base + '.html', data: new Blob([`<table>\n<tr>${rows[0].map(c => `<th>${esc(c)}</th>`).join('')}</tr>\n${rows.slice(1).map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('\n')}\n</table>\n`], { type: 'text/html' }) };
  await PD.loadScript('vendor/xlsx.full.min.js'); const ws = XLSX.utils.aoa_to_sheet(rows);
  if (fmt === 'xlsx') { const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Data'); return { name: base + '.xlsx', data: new Blob([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })], { type: PD.mime('x.xlsx') }) }; }
  return { name: base + '.' + fmt, data: new Blob([XLSX.utils.sheet_to_csv(ws, { FS: fmt === 'tsv' ? '\t' : ',' })], { type: 'text/csv' }) };
};
PD.tool({ id: 'data-convert', cat: 'create', icon: 'DAT', name: 'Data converter', desc: 'JSON ⇄ CSV ⇄ Excel ⇄ YAML ⇄ XML ⇄ Markdown/HTML tables — from files or pasted text.', multiple: true, min: 0, accept: '.json,.csv,.tsv,.xlsx,.xls,.ods,.yaml,.yml,.xml,.md,.html,.htm', action: 'Convert', dropLabel: 'Choose data files (optional)', keywords: 'json csv excel xlsx yaml xml convert data table markdown tsv',
  options: [{ type: 'area', id: 'paste', label: 'Or paste data', value: '', rows: 6, placeholder: '[{"name":"Ana","age":31}]' }, { type: 'select', id: 'from', label: 'Pasted data is', value: 'json', choices: DATA.filter(d => d[0] !== 'xlsx') }, { type: 'seg', id: 'to', label: 'Convert to', value: 'csv', str: true, choices: DATA }],
  async run(files, o) {
    const items = files.map(f => ({ name: f.name, fmt: PD.ext(f.name) === 'yml' ? 'yaml' : PD.ext(f.name) === 'htm' ? 'html' : PD.ext(f.name), get: () => ['xlsx', 'xls', 'ods'].includes(PD.ext(f.name)) ? f.arrayBuffer().then(b => new Uint8Array(b)) : f.text() }));
    if ((o.paste || '').trim()) items.push({ name: 'data', fmt: o.from, get: async () => o.paste });
    if (!items.length) throw new Error('Choose a file or paste some data.');
    const out = [];
    for (const it of items) { let v; try { v = await PD.readData(await it.get(), it.fmt); } catch (e) { throw new Error(`${it.name}: ${e.message}`); } out.push(await PD.writeData(v, o.to, PD.base(it.name))); }
    return out;
  } });
})();
