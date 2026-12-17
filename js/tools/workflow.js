/* Scan studio + Workflows (chain tools, batch run) */
'use strict';
(() => {
const { PDFDocument } = PD.L;
const $ = PD.$, $$ = PD.$$, esc = PD.esc;

/* ---------- image filters for scans ---------- */
PD.scanFilter = (c, mode) => {
  if (mode === 'original') return c;
  const x = c.getContext('2d'); const W = c.width, H = c.height; const im = x.getImageData(0, 0, W, H); const d = im.data; const n = W * H;
  if (mode === 'gray' || mode === 'bw') for (let i = 0; i < d.length; i += 4) { const y = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114; d[i] = d[i + 1] = d[i + 2] = y; }
  if (mode === 'enhance' || mode === 'gray') {
    const hist = new Uint32Array(256); for (let i = 0; i < d.length; i += 4) hist[(d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) | 0]++;
    let lo = 0, hi = 255, acc = 0; for (; lo < 255; lo++) { acc += hist[lo]; if (acc > n * 0.01) break; } acc = 0; for (; hi > 0; hi--) { acc += hist[hi]; if (acc > n * 0.04) break; }
    const k = 255 / Math.max(1, hi - lo); const lut = new Uint8ClampedArray(256); for (let v = 0; v < 256; v++) lut[v] = (v - lo) * k;
    for (let i = 0; i < d.length; i += 4) { d[i] = lut[d[i]]; d[i + 1] = lut[d[i + 1]]; d[i + 2] = lut[d[i + 2]]; }
  }
  if (mode === 'bw') {
    const g = new Float64Array((W + 1) * (H + 1)); for (let yy = 0; yy < H; yy++) { let row = 0; for (let xx = 0; xx < W; xx++) { row += d[(yy * W + xx) * 4]; g[(yy + 1) * (W + 1) + xx + 1] = g[yy * (W + 1) + xx + 1] + row; } }
    const r = Math.max(8, Math.round(Math.min(W, H) / 40));
    for (let yy = 0; yy < H; yy++) { const y0 = Math.max(0, yy - r), y1 = Math.min(H, yy + r + 1); for (let xx = 0; xx < W; xx++) { const x0 = Math.max(0, xx - r), x1 = Math.min(W, xx + r + 1); const s = g[y1 * (W + 1) + x1] - g[y0 * (W + 1) + x1] - g[y1 * (W + 1) + x0] + g[y0 * (W + 1) + x0]; const mean = s / ((x1 - x0) * (y1 - y0)); const p = (yy * W + xx) * 4; const v = d[p] < mean * 0.88 ? 0 : 255; d[p] = d[p + 1] = d[p + 2] = v; } }
  }
  x.putImageData(im, 0, 0); return c;
};
const loadScanPages = async files => {
  const pages = [];
  for (const f of files) {
    if (PD.ext(f.name) === 'pdf') { const d = await PD.pjs(f); for (let i = 1; i <= d.numPages; i++) { const p = await d.getPage(i); const c = await PD.renderPage(p, 2); pages.push({ src: c, name: `${f.name} p${i}`, rot: 0, crop: null, mode: 'enhance' }); } await PD.closePdf(d); }
    else { const bmp = await createImageBitmap(f); const s = Math.min(1, 3000 / Math.max(bmp.width, bmp.height)); const c = document.createElement('canvas'); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s); c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); pages.push({ src: c, name: f.name, rot: 0, crop: null, mode: 'enhance' }); }
  }
  return pages;
};
PD.processScan = p => {
  let c = p.src;
  if (p.crop) { const [u0, v0, u1, v1] = p.crop; const o = document.createElement('canvas'); o.width = Math.max(1, Math.round((u1 - u0) * c.width)); o.height = Math.max(1, Math.round((v1 - v0) * c.height)); o.getContext('2d').drawImage(c, u0 * c.width, v0 * c.height, o.width, o.height, 0, 0, o.width, o.height); c = o; }
  if (p.rot) { const o = document.createElement('canvas'); const sw = p.rot % 180; o.width = sw ? c.height : c.width; o.height = sw ? c.width : c.height; const x = o.getContext('2d'); x.translate(o.width / 2, o.height / 2); x.rotate(p.rot * Math.PI / 180); x.drawImage(c, -c.width / 2, -c.height / 2); c = o; }
  const o = document.createElement('canvas'); o.width = c.width; o.height = c.height; o.getContext('2d').drawImage(c, 0, 0); return PD.scanFilter(o, p.mode);
};
PD.tool({ id: 'scan', cat: 'smart', icon: 'SCN', name: 'Scan studio', desc: 'Turn phone photos of paper into clean PDFs: crop, rotate, sharpen to black & white, then OCR.', keywords: 'scan camera photo document paper clean enhance black white crop deskew scanner cam',
  view(host) {
    let pages = [], cur = 0;
    host.innerHTML = `<div class="work"><div><div id="dz"></div><div id="ws" class="hide"><div class="toolbar"><button class="btn" id="prev">‹ Prev</button><span class="small" id="pi"></span><button class="btn" id="next">Next ›</button><button class="btn" id="rl">↺</button><button class="btn" id="rr">↻</button><button class="btn" id="crop" aria-pressed="false">Crop</button><button class="btn" id="unc">Undo crop</button><button class="btn" id="del">Remove page</button><button class="btn" id="add">+ Add photos</button></div>
      <div class="seg" id="modes" role="group" aria-label="Look"><button type="button" data-v="original">Original</button><button type="button" data-v="enhance">Auto enhance</button><button type="button" data-v="gray">Grayscale</button><button type="button" data-v="bw">Black &amp; white document</button></div>
      <div class="stage" id="stg" style="margin-top:10px;max-width:720px"><canvas id="cv"></canvas><canvas class="ov" id="ov"></canvas></div></div></div>
      <aside class="side"><div class="card" style="display:grid;gap:12px"><h3>Make PDF</h3><label class="chk"><input type="checkbox" id="all" checked> Apply look to every page</label><div class="field"><span class="lb">Page size</span><div class="seg" id="ps"><button type="button" data-p="fit" aria-pressed="false">Fit</button><button type="button" data-p="a4" aria-pressed="true">A4</button><button type="button" data-p="letter" aria-pressed="false">Letter</button></div></div><label class="chk"><input type="checkbox" id="ocr"> Make text searchable (OCR, English + Arabic)</label><button class="btn pri big" id="go" disabled>Create PDF</button><div class="prog hide" id="pr"><i></i></div><p class="small mut" id="pl"></p><p class="err" id="er" role="alert"></p><div class="notice notice-ok" role="note"><div><strong>Offline-ready scan studio:</strong> Filters, cropping, and English/Arabic OCR run locally on your device.</div></div><p class="small mut" style="margin:0">To change words on a scan afterwards, open the PDF in <a href="#edit">Edit PDF</a> and use White-out + Text.</p></div><div class="card results hide" id="res"></div></aside></div>`;
    const show = () => {
      const p = pages[cur]; if (!p) return; $('#pi', host).textContent = `Page ${cur + 1} of ${pages.length}`;
      const shown = PD.processScan({ ...p, crop: null }); const cv = $('#cv', host); const s = Math.min(1, 1200 / Math.max(shown.width, shown.height)); cv.width = Math.round(shown.width * s); cv.height = Math.round(shown.height * s); cv.getContext('2d').drawImage(shown, 0, 0, cv.width, cv.height);
      const ov = $('#ov', host); ov.width = cv.width; ov.height = cv.height; const x = ov.getContext('2d'); x.clearRect(0, 0, ov.width, ov.height);
      if (p.crop) { const [a, b, c, d] = p.crop; x.fillStyle = 'rgba(0,0,0,.45)'; x.fillRect(0, 0, ov.width, ov.height); x.clearRect(a * ov.width, b * ov.height, (c - a) * ov.width, (d - b) * ov.height); x.strokeStyle = '#1f4fe0'; x.lineWidth = 3; x.strokeRect(a * ov.width, b * ov.height, (c - a) * ov.width, (d - b) * ov.height); }
      $$('#modes button', host).forEach(b => b.setAttribute('aria-pressed', b.dataset.v === p.mode));
    };
    const add = async fs => { try { $('#pl', host).textContent = 'Loading…'; pages = pages.concat(await loadScanPages(fs)); $('#pl', host).textContent = ''; $('#dz', host).classList.add('hide'); $('#ws', host).classList.remove('hide'); $('#go', host).disabled = !pages.length; show(); } catch (e) { $('#er', host).textContent = e.message; } };
    PD.dropzone($('#dz', host), { accept: 'image/*,.pdf', multiple: true, label: 'Choose photos or scans', hint: 'JPG, PNG, WebP or a scanned PDF' }, add);
    $('#add', host).onclick = async () => { const fs = await PD.pick({ accept: 'image/*,.pdf', multiple: true }); if (fs.length) add(fs); };
    $('#prev', host).onclick = () => { if (cur > 0) { cur--; show(); } }; $('#next', host).onclick = () => { if (cur < pages.length - 1) { cur++; show(); } };
    $('#rl', host).onclick = () => { const p = pages[cur]; p.rot = (p.rot + 270) % 360; p.crop = null; show(); }; $('#rr', host).onclick = () => { const p = pages[cur]; p.rot = (p.rot + 90) % 360; p.crop = null; show(); };
    $('#del', host).onclick = () => { pages.splice(cur, 1); cur = Math.max(0, cur - 1); if (!pages.length) { $('#ws', host).classList.add('hide'); $('#dz', host).classList.remove('hide'); $('#go', host).disabled = true; } else show(); };
    $('#unc', host).onclick = () => { pages[cur].crop = null; show(); };
    $$('#modes button', host).forEach(b => b.onclick = () => { if ($('#all', host).checked) pages.forEach(p => p.mode = b.dataset.v); else pages[cur].mode = b.dataset.v; show(); });
    $$('#ps button', host).forEach(b => b.onclick = () => $$('#ps button', host).forEach(z => z.setAttribute('aria-pressed', z === b)));
    const cb = $('#crop', host); let cropOn = false, st = null; cb.onclick = () => { cropOn = !cropOn; cb.setAttribute('aria-pressed', cropOn); if (cropOn) PD.toast('Drag a box around the paper'); };
    const ov = $('#ov', host); const pt = e => { const r = ov.getBoundingClientRect(); return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))]; };
    ov.onpointerdown = e => { if (!cropOn) return; ov.setPointerCapture(e.pointerId); st = pt(e); };
    ov.onpointermove = e => { if (!st) return; const [u, v] = pt(e); pages[cur].crop = [Math.min(st[0], u), Math.min(st[1], v), Math.max(st[0], u), Math.max(st[1], v)]; show(); };
    ov.onpointerup = () => { if (st && pages[cur].crop) { const [a, b, c, d] = pages[cur].crop; if (c - a < 0.02 || d - b < 0.02) pages[cur].crop = null; } st = null; cropOn = false; cb.setAttribute('aria-pressed', false); show(); };
    $('#go', host).onclick = async () => {
      const er = $('#er', host); er.textContent = ''; const b = $('#go', host); b.disabled = true; const pr = $('#pr', host); pr.classList.remove('hide');
      try {
        const size = $('#ps [aria-pressed=true]', host).dataset.p; const doc = await PDFDocument.create(); const canv = [];
        for (let i = 0; i < pages.length; i++) { $('#pl', host).textContent = `Cleaning page ${i + 1}`; $('#pr i', host).style.width = (i / pages.length * 60) + '%'; await new Promise(r => setTimeout(r)); canv.push(PD.processScan(pages[i])); }
        let out;
        if ($('#ocr', host).checked) {
          const w = await PD.ocrWorker('eng+ara');
          try { for (let i = 0; i < canv.length; i++) { $('#pl', host).textContent = `Reading text on page ${i + 1}`; $('#pr i', host).style.width = (60 + i / canv.length * 40) + '%'; const { data } = await w.recognize(canv[i], {}, { pdf: true }); const one = await PDFDocument.load(new Uint8Array(data.pdf)); const [pg] = await doc.copyPages(one, [0]); const [W, H] = size === 'fit' ? [canv[i].width * 0.5, canv[i].height * 0.5] : PD.SIZES[size]; const s = Math.min(W / pg.getWidth(), H / pg.getHeight()); pg.scale(s, s); doc.addPage(pg); } } finally { await w.terminate(); }
        } else {
          for (const c of canv) { const bytes = new Uint8Array(await (await PD.canvasBlob(c, 'image/jpeg', 0.85)).arrayBuffer()); const img = await doc.embedJpg(bytes); let [W, H] = size === 'fit' ? [c.width * 0.5, c.height * 0.5] : PD.SIZES[size]; if (size !== 'fit' && c.width > c.height) [W, H] = [H, W]; const s = Math.min(W / c.width, H / c.height); const w = c.width * s, h = c.height * s; doc.addPage([W, H]).drawImage(img, { x: (W - w) / 2, y: (H - h) / 2, width: w, height: h }); }
        }
        out = await PD.savePdf(doc, 'scan-' + PD.today() + '.pdf'); $('#pr i', host).style.width = '100%'; $('#pl', host).textContent = 'Done';
        const r = $('#res', host); r.classList.remove('hide'); r.innerHTML = `<h3>Ready</h3><div class="res"><span class="nm"><b>${esc(out.name)}</b><small>${PD.bytes(out.data.size)} · ${pages.length} pages</small></span><button class="btn" id="dl">Download</button></div>`; $('#dl', r).onclick = () => PD.download(out.data, out.name); PD.download(out.data, out.name);
      } catch (e) { console.error(e); er.textContent = e.message; } finally { b.disabled = false; }
    };
  } });

/* ---------- workflows ---------- */
const STEPS = ['rotate', 'remove-pages-r', 'page-numbers', 'watermark', 'grayscale', 'compress', 'clean', 'flatten', 'pdfa', 'protect'];
PD.tool({ id: 'remove-pages-r', cat: 'hidden', icon: 'DEL', name: 'Remove pages', desc: 'Remove pages by number.', options: [{ type: 'text', id: 'pages', label: 'Pages to remove', value: '1' }],
  async run(files, o) { const out = []; for (const f of files) { const d = await PD.loadPdf(f); const n = d.getPageCount(); const kill = PD.expandRanges(o.pages, n); if (kill.length >= n) throw new Error('That would remove every page.'); kill.sort((a, b) => b - a).forEach(i => d.removePage(i - 1)); out.push(await PD.savePdf(d, PD.base(f.name) + '.pdf')); } return out; } });
const PRESETS = { 'Share safely': [['clean', {}], ['flatten', {}], ['compress', { lvl: 'lossless' }]], 'Number and stamp': [['page-numbers', { fmt: 'Page {n} of {total}' }], ['watermark', { text: 'DRAFT', op: 15 }]], 'Archive': [['clean', { ann: false }], ['pdfa', { c: '2B' }]], 'Print in B/W': [['grayscale', { q: 2 }]] };
PD.tool({ id: 'workflow', cat: 'flow', icon: '▶▶', name: 'Workflow builder', desc: 'Chain steps (e.g. clean → number → watermark → compress → protect) and run them on many PDFs.', keywords: 'workflow automate chain batch pipeline steps preset recipe',
  view(host) {
    let steps = PD.store.get('workflow', [['page-numbers', {}], ['compress', { lvl: 'lossless' }]]).filter(s => PD.get(s[0])); let files = [];
    host.innerHTML = `<div class="work"><div><div class="card" style="display:grid;gap:12px"><div class="row"><h3 style="flex:1">Steps</h3><select class="inp" id="pre" style="width:auto" aria-label="Load a preset"><option value="">Presets…</option>${Object.keys(PRESETS).map(k => `<option>${esc(k)}</option>`).join('')}</select></div><div class="steps" id="st"></div><div class="row"><select class="inp" id="addsel" style="width:auto" aria-label="Step to add">${STEPS.map(id => `<option value="${id}">${esc(PD.get(id).name)}</option>`).join('')}</select><button class="btn" id="add">+ Add step</button></div></div>
      <div style="margin-top:14px"><div id="dz"></div><div class="files" id="fl"></div></div></div>
      <aside class="side"><div class="card" style="display:grid;gap:12px"><h3>Run</h3><p class="small mut" style="margin:0" id="sum"></p><button class="btn pri big" id="go">Run workflow</button><div class="prog hide" id="pr"><i></i></div><p class="small mut" id="pl"></p><p class="err" id="er" role="alert"></p><div class="notice notice-info" role="note"><div><strong>Browser-saved recipe:</strong> Workflow steps (excluding passwords) are saved locally in this browser for reuse.</div></div></div><div class="card results hide" id="res"></div></aside></div>`;
    const keep = () => PD.store.set('workflow', steps.map(([id, o]) => [id, Object.fromEntries(Object.entries(o).filter(([k, v]) => !(v instanceof File) && k !== 'pw' && k !== 'pw2'))]));
    const drawSteps = () => {
      const st = $('#st', host); st.innerHTML = steps.map(([id], i) => `<div class="step"><span class="k">${i + 1}</span><div class="b"><b>${esc(PD.get(id).name)}</b><div data-o="${i}" style="display:grid;gap:10px"></div></div><div style="display:grid;gap:4px"><button class="mini" data-u="${i}" aria-label="Move step up">↑</button><button class="mini" data-d="${i}" aria-label="Move step down">↓</button><button class="mini" data-x="${i}" aria-label="Remove step">✕</button></div></div>`).join('') || '<p class="mut small">No steps yet.</p>';
      steps.forEach(([id, o], i) => { const t = PD.get(id); PD.renderOptions($(`[data-o="${i}"]`, st), (typeof t.options === 'function' ? t.options(o, []) : t.options || []).filter(x => x.type !== 'note'), o, keep); });
      $$('[data-u]', st).forEach(b => b.onclick = () => { const i = +b.dataset.u; if (i) { [steps[i - 1], steps[i]] = [steps[i], steps[i - 1]]; keep(); drawSteps(); } });
      $$('[data-d]', st).forEach(b => b.onclick = () => { const i = +b.dataset.d; if (i < steps.length - 1) { [steps[i + 1], steps[i]] = [steps[i], steps[i + 1]]; keep(); drawSteps(); } });
      $$('[data-x]', st).forEach(b => b.onclick = () => { steps.splice(+b.dataset.x, 1); keep(); drawSteps(); });
      $('#sum', host).textContent = `${steps.length} step${steps.length === 1 ? '' : 's'} · ${files.length} file${files.length === 1 ? '' : 's'}`;
    };
    $('#add', host).onclick = () => { steps.push([$('#addsel', host).value, {}]); keep(); drawSteps(); };
    $('#pre', host).onchange = e => { const p = PRESETS[e.target.value]; if (p) { steps = p.map(([a, b]) => [a, { ...b }]); keep(); drawSteps(); } e.target.value = ''; };
    PD.dropzone($('#dz', host), { accept: '.pdf,application/pdf', multiple: true, label: 'Choose PDFs to process' }, fs => { files = files.concat(fs.filter(f => PD.ext(f.name) === 'pdf')); $('#fl', host).innerHTML = files.map(f => `<div class="file"><span class="th">PDF</span><span class="nm"><b>${esc(f.name)}</b><small>${PD.bytes(f.size)}</small></span></div>`).join(''); drawSteps(); });
    $('#go', host).onclick = async () => {
      const er = $('#er', host); er.textContent = ''; if (!steps.length) return er.textContent = 'Add at least one step.'; if (!files.length) return er.textContent = 'Choose PDFs to process.';
      const b = $('#go', host); b.disabled = true; $('#pr', host).classList.remove('hide'); const out = [];
      try {
        for (let fi = 0; fi < files.length; fi++) {
          let cur = files[fi];
          for (let si = 0; si < steps.length; si++) {
            const [id, o] = steps[si]; const t = PD.get(id); const opts = typeof t.options === 'function' ? t.options(o, [cur]) : t.options || []; opts.forEach(x => { if (!(x.id in o) && 'value' in x) o[x.id] = x.value; });
            $('#pl', host).textContent = `${cur.name}: ${t.name}`; $('#pr i', host).style.width = ((fi + si / steps.length) / files.length * 100) + '%';
            let res; try { res = await t.run([cur], o, { progress: () => {}, host }); } catch (e) { throw new Error(`${files[fi].name}, step ${si + 1} (${t.name}): ${e.message}`); }
            res = Array.isArray(res) ? res[0] : res; cur = new File([res.data], files[fi].name, { type: 'application/pdf' });
          }
          out.push({ name: PD.base(files[fi].name) + '_done.pdf', data: cur });
        }
        $('#pr i', host).style.width = '100%'; $('#pl', host).textContent = 'Done';
        const r = $('#res', host); r.classList.remove('hide'); r.innerHTML = '<h3>Ready</h3>' + out.map((o, i) => `<div class="res"><span class="nm"><b>${esc(o.name)}</b><small>${PD.bytes(o.data.size)}</small></span><button class="btn" data-dl="${i}">Download</button></div>`).join('') + (out.length > 1 ? '<button class="btn pri" id="za">Download all (.zip)</button>' : '');
        $$('[data-dl]', r).forEach(x => x.onclick = () => PD.download(out[+x.dataset.dl].data, out[+x.dataset.dl].name)); if ($('#za', r)) $('#za', r).onclick = async () => { const z = await PD.zip(out, 'workflow-' + PD.today() + '.zip'); PD.download(z.data, z.name); };
        if (out.length === 1) PD.download(out[0].data, out[0].name);
      } catch (e) { console.error(e); er.textContent = e.message; } finally { b.disabled = false; }
    };
    drawSteps();
  } });
})();
