/* Smart tools: OCR (offline), compare, summary & stats, search across files */
'use strict';
(() => {
const { PDFDocument } = PD.L;
const $ = PD.$, $$ = PD.$$, esc = PD.esc;

/* any document -> plain text */
PD.anyText = async f => {
  const e = PD.ext(f.name);
  if (e === 'pdf') return (await PD.pdfPlainText(f)).join('\n\n');
  if (e === 'docx') { await PD.loadScript('vendor/mammoth.browser.min.js'); return (await mammoth.extractRawText({ arrayBuffer: await f.arrayBuffer() })).value; }
  if (['xlsx', 'xls', 'ods', 'csv', 'tsv'].includes(e)) return (await PD.sheetRows(f)).map(s => s.rows.map(r => r.join('\t')).join('\n')).join('\n\n');
  if (e === 'html' || e === 'htm') return new DOMParser().parseFromString(await f.text(), 'text/html').body.innerText || '';
  return f.text();
};
const ANY = '.pdf,.docx,.txt,.md,.markdown,.html,.htm,.csv,.tsv,.xlsx,.xls,.json,.xml,.yaml,.yml';

/* ---------- OCR ---------- */
PD.ocrWorker = async (langs, onProg) => {
  await PD.loadScript('vendor/ocr/tesseract.min.js');
  return Tesseract.createWorker(langs, 1, { workerPath: new URL('vendor/ocr/worker.min.js', location.href).href, corePath: new URL('vendor/ocr/', location.href).href, langPath: new URL('vendor/ocr/lang', location.href).href, workerBlobURL: false, gzip: true, logger: m => onProg && onProg(m) });
};
PD.tool({ id: 'ocr', cat: 'smart', icon: 'OCR', name: 'OCR — make scans searchable', desc: 'Recognise text in scanned PDFs and photos. Get a searchable PDF and the text. Works offline.', multiple: true, accept: '.pdf,application/pdf,image/*', action: 'Run OCR', dropLabel: 'Choose scanned PDFs or photos', keywords: 'ocr scan recognize text searchable image to text arabic english',
  options: [{ type: 'seg', id: 'lang', label: 'Language', value: 'eng', str: true, choices: [['eng', 'English'], ['ara', 'Arabic'], ['eng+ara', 'English + Arabic']] }, { type: 'seg', id: 'q', label: 'Accuracy', value: 2.5, choices: [[1.8, 'Fast'], [2.5, 'Good'], [3.5, 'Best (slow)']] }, { type: 'check', id: 'txt', label: 'Also save the text as .txt', value: true }, { type: 'notice', kind: 'ok', html: '<strong>Offline-ready OCR:</strong> English and Arabic recognition models are bundled locally and run entirely in your browser with zero uploads.' }],
  async run(files, o, { progress }) {
    let status = ''; const w = await PD.ocrWorker(o.lang, m => { if (m.status) status = m.status; });
    const out = [];
    try {
      for (let fi = 0; fi < files.length; fi++) {
        const f = files[fi]; const outDoc = await PDFDocument.create(); let allText = '';
        const pages = [];
        if (PD.ext(f.name) === 'pdf') { const d = await PD.pjs(f); for (let i = 1; i <= d.numPages; i++) { const p = await d.getPage(i); const vp = p.getViewport({ scale: 1 }); pages.push({ get: () => PD.renderPage(p, +o.q), w: vp.width, h: vp.height }); } }
        else { const bmp = await createImageBitmap(f); pages.push({ get: async () => { const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; c.getContext('2d').drawImage(bmp, 0, 0); return c; }, w: bmp.width * 0.75, h: bmp.height * 0.75 }); }
        for (let i = 0; i < pages.length; i++) {
          progress((fi + i / pages.length) / files.length, `${f.name}: reading page ${i + 1} of ${pages.length}${status ? ' · ' + status : ''}`);
          const c = await pages[i].get();
          const { data } = await w.recognize(c, {}, { text: true, pdf: true });
          allText += (pages.length > 1 ? `--- Page ${i + 1} ---\n` : '') + (data.text || '') + '\n';
          const one = await PDFDocument.load(new Uint8Array(data.pdf)); const [pg] = await outDoc.copyPages(one, [0]);
          const s = pages[i].w / pg.getWidth(); pg.scale(s, s); outDoc.addPage(pg);
        }
        outDoc.setProducer('FixMyDoc OCR');
        out.push(await PD.savePdf(outDoc, PD.base(f.name) + '_ocr.pdf'));
        if (o.txt) out.push({ name: PD.base(f.name) + '_ocr.txt', data: new Blob([allText], { type: 'text/plain' }), note: allText.split(/\s+/).filter(Boolean).length + ' words' });
      }
    } finally { await w.terminate(); }
    return out;
  } });

/* ---------- compare ---------- */
const myers = (a, b, eq = (x, y) => x === y) => {
  const n = a.length, m = b.length, max = n + m, v = { 1: 0 }, trace = [];
  for (let d = 0; d <= max; d++) {
    trace.push({ ...v });
    for (let k = -d; k <= d; k += 2) {
      let x = (k === -d || (k !== d && v[k - 1] < v[k + 1])) ? v[k + 1] : v[k - 1] + 1; let y = x - k;
      while (x < n && y < m && eq(a[x], b[y])) { x++; y++; } v[k] = x;
      if (x >= n && y >= m) { const ops = []; let X = n, Y = m;
        for (let D = d; D > 0; D--) { const V = trace[D]; const K = X - Y; const prevK = (K === -D || (K !== D && V[K - 1] < V[K + 1])) ? K + 1 : K - 1; const pX = V[prevK], pY = pX - prevK; while (X > pX && Y > pY) { ops.push(['=', a[X - 1]]); X--; Y--; } if (X === pX) ops.push(['+', b[Y - 1]]); else ops.push(['-', a[X - 1]]); X = pX; Y = pY; }
        while (X > 0 && Y > 0) { ops.push(['=', a[X - 1]]); X--; Y--; } return ops.reverse(); }
    }
    if (d > 6000) break;
  }
  return [...a.map(x => ['-', x]), ...b.map(x => ['+', x])];
};
PD.diff = (t1, t2) => {
  const L1 = t1.split('\n').map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean), L2 = t2.split('\n').map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const ops = myers(L1, L2); const out = []; let add = 0, del = 0;
  for (let i = 0; i < ops.length; i++) {
    const [op, s] = ops[i];
    if (op === '-' && ops[i + 1] && ops[i + 1][0] === '+') { const w = myers(s.split(' '), ops[i + 1][1].split(' ')); out.push(w.map(([o2, t]) => o2 === '=' ? esc(t) : o2 === '-' ? (del++, `<del>${esc(t)}</del>`) : (add++, `<ins>${esc(t)}</ins>`)).join(' ')); i++; }
    else if (op === '=') out.push(esc(s)); else if (op === '-') { del++; out.push(`<del>${esc(s)}</del>`); } else { add++; out.push(`<ins>${esc(s)}</ins>`); }
  }
  return { html: out.join('\n'), add, del, same: !add && !del };
};
PD.tool({ id: 'compare', cat: 'smart', icon: 'CMP', name: 'Compare documents', desc: 'Spot every added, removed and changed word between two versions — PDF, Word or text.', multiple: true, min: 2, accept: ANY, action: 'Compare', dropLabel: 'Choose the two versions', keywords: 'compare diff difference changes versions redline',
  options: [{ type: 'note', text: 'Add the older version first and the newer second. Struck red = removed, green = added.' }],
  async run(files, o, { progress, host }) {
    if (files.length !== 2) throw new Error('Choose exactly two files.');
    progress(0.2, 'Reading both files'); const [a, b] = await Promise.all(files.map(PD.anyText));
    const d = PD.diff(a, b); progress(0.9);
    let box = $('#cmpout', host); if (!box) { box = PD.h('<div class="card" id="cmpout" style="margin-top:14px"></div>'); $('#extra', host).append(box); }
    box.innerHTML = `<h3>${d.same ? 'No differences in the text' : `${d.add} additions · ${d.del} removals`}</h3><p class="small mut">${esc(files[0].name)} → ${esc(files[1].name)}</p><div class="diff" id="diffv">${d.html || '<span class="mut">Both files are empty.</span>'}</div>`;
    const report = `<!DOCTYPE html><meta charset="utf-8"><title>Comparison</title><style>body{font:14px/1.6 system-ui;margin:24px;max-width:900px}del{background:#fdd;text-decoration:line-through}ins{background:#dfd;text-decoration:none}pre{white-space:pre-wrap}</style><h1>Comparison</h1><p>${esc(files[0].name)} → ${esc(files[1].name)} · ${d.add} additions · ${d.del} removals · ${new Date().toLocaleString()}</p><pre>${d.html}</pre>`;
    const r = [{ name: 'comparison-' + PD.today() + '.html', data: new Blob([report], { type: 'text/html' }), note: d.same ? 'identical text' : `${d.add}+ / ${d.del}−` }]; r.msg = d.same ? 'The text is identical.' : `${d.add} additions and ${d.del} removals found.`; return r;
  } });

/* ---------- summary & stats ---------- */
const STOP = new Set('a an the and or but if then so of to in on at by for with from as is are was were be been being it its this that these those i you he she we they them his her our your their not no yes do does did have has had will would can could should may might must shall about into over under than too very just also more most such only own same other some any each few all both up down out off again further once here there when where why how what which who whom whose am s t don now'.split(' '));
PD.summarize = (text, n = 5) => {
  const clean = text.replace(/--- Page \d+ ---/g, ' ').replace(/\s+/g, ' ').trim();
  const sents = clean.match(/[^.!?]+[.!?]+(?=\s|$)|[^.!?]+$/g) || [];
  const words = clean.toLowerCase().match(/[\p{L}\p{N}']+/gu) || [];
  const freq = {}; words.forEach(w => { if (!STOP.has(w) && w.length > 2) freq[w] = (freq[w] || 0) + 1; });
  const top = Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, 12);
  const mx = top.length ? top[0][1] : 1;
  const scored = sents.map((s, i) => { const ws = s.toLowerCase().match(/[\p{L}\p{N}']+/gu) || []; const sc = ws.reduce((a, w) => a + (freq[w] || 0) / mx, 0) / Math.max(4, ws.length) * (i < 3 ? 1.25 : 1); return { s: s.trim(), i, sc, len: ws.length }; }).filter(x => x.len >= 5 && x.len <= 60);
  const pick = scored.sort((a, b) => b.sc - a.sc).slice(0, n).sort((a, b) => a.i - b.i).map(x => x.s);
  return { pick, keywords: top.map(x => x[0]), words: words.length, sentences: sents.length, chars: clean.length, minutes: Math.max(1, Math.round(words.length / 230)) };
};
PD.tool({ id: 'summary', cat: 'smart', icon: 'SUM', name: 'Summary & stats', desc: 'Key sentences, keywords, word count and reading time — computed on your device, no AI upload.', multiple: true, accept: ANY, action: 'Summarise', keywords: 'summary summarize tldr key points word count reading time stats keywords',
  options: [{ type: 'seg', id: 'n', label: 'Summary length', value: 5, choices: [[3, 'Short'], [5, 'Medium'], [9, 'Long']] }, { type: 'note', text: 'Picks the most representative sentences from the document itself (extractive), so nothing is invented.' }],
  async run(files, o, { host }) {
    const out = []; let html = '';
    for (const f of files) { const t = await PD.anyText(f); const s = PD.summarize(t, +o.n); if (!s.words) throw new Error(`${f.name} has no readable text (scanned? run OCR first).`);
      const md = `# Summary — ${f.name}\n\n${s.pick.map(x => '- ' + x).join('\n')}\n\n**Keywords:** ${s.keywords.join(', ')}\n\n**Stats:** ${s.words} words · ${s.sentences} sentences · ${s.chars} characters · about ${s.minutes} min to read\n`;
      out.push({ name: PD.base(f.name) + '_summary.md', data: new Blob([md], { type: 'text/markdown' }) });
      html += `<div class="card" style="margin-top:14px"><h3>${esc(f.name)}</h3><p class="small mut">${s.words} words · ${s.sentences} sentences · ~${s.minutes} min read</p><ul>${s.pick.map(x => `<li>${esc(x)}</li>`).join('')}</ul><p class="small"><b>Keywords:</b> ${s.keywords.map(esc).join(', ')}</p></div>`; }
    $('#extra', host).innerHTML = html; PD.store.set('autodl', PD.store.get('autodl', true)); out.msg = 'Summary shown below the files.'; return out;
  } });

PD.tool({ id: 'search', cat: 'smart', icon: 'FND', name: 'Search inside files', desc: 'Find a word or phrase across many PDFs and documents, with page numbers and context.', multiple: true, accept: ANY, action: 'Search', keywords: 'find search grep word phrase lookup across files',
  options: [{ type: 'text', id: 'q', label: 'Find', value: '', placeholder: 'word, phrase or pattern' }, { type: 'check', id: 're', label: 'Pattern (regex)', value: false }, { type: 'check', id: 'cs', label: 'Match case', value: false }],
  async run(files, o, { host }) {
    if (!(o.q || '').trim()) throw new Error('Type what to find.');
    let re; try { re = new RegExp(o.re ? o.q : o.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), o.cs ? 'g' : 'gi'); } catch (e) { throw new Error('That pattern is not valid.'); }
    const hits = [];
    for (const f of files) {
      const pages = PD.ext(f.name) === 'pdf' ? await PD.pdfPlainText(f) : [await PD.anyText(f)];
      pages.forEach((t, i) => { re.lastIndex = 0; let m; while ((m = re.exec(t)) && m[0]) hits.push({ f: f.name, p: PD.ext(f.name) === 'pdf' ? i + 1 : null, ctx: t.slice(Math.max(0, m.index - 60), m.index), hit: m[0], after: t.slice(m.index + m[0].length, m.index + m[0].length + 60) }); });
    }
    $('#extra', host).innerHTML = `<div class="card" style="margin-top:14px"><h3>${hits.length} match${hits.length === 1 ? '' : 'es'}</h3>${hits.slice(0, 500).map(h => `<p class="small" style="margin:6px 0"><b>${esc(h.f)}</b>${h.p ? ' · page ' + h.p : ''}: …${esc(h.ctx)}<mark>${esc(h.hit)}</mark>${esc(h.after)}…</p>`).join('')}</div>`;
    const csv = 'file,page,match,context\n' + hits.map(h => [h.f, h.p ?? '', h.hit, (h.ctx + h.hit + h.after).replace(/\s+/g, ' ')].map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const r = [{ name: 'search-results.csv', data: new Blob([csv], { type: 'text/csv' }), note: hits.length + ' matches' }]; r.msg = `${hits.length} matches in ${files.length} file(s).`; return r;
  } });
})();
