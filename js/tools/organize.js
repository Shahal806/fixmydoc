/* Organize: merge, split, organize, remove, extract, rotate, n-up */
'use strict';
(() => {
const { PDFDocument, degrees } = PD.L;
const $ = PD.$, $$ = PD.$$, esc = PD.esc;

PD.tool({ id: 'merge', cat: 'organize', icon: 'MRG', name: 'Merge PDF', desc: 'Combine several PDFs into one, in the order you choose.', multiple: true, min: 2, action: 'Merge PDFs', keywords: 'combine join append',
  options: [{ type: 'text', id: 'name', label: 'File name', value: 'merged.pdf' }],
  async run(files, o, { progress }) {
    const out = await PDFDocument.create();
    for (let i = 0; i < files.length; i++) {
      progress((i + 0.3) / files.length, `Adding ${files[i].name}`);
      const src = await PD.loadPdf(files[i]); const ps = await out.copyPages(src, src.getPageIndices()); ps.forEach(p => out.addPage(p));
    }
    out.setTitle(PD.base(o.name || 'merged')); out.setProducer('FixMyDoc');
    let name = (o.name || 'merged.pdf').trim(); if (!/\.pdf$/i.test(name)) name += '.pdf';
    const r = await PD.savePdf(out, name); r.note = out.getPageCount() + ' pages'; return r;
  } });

PD.tool({ id: 'split', cat: 'organize', icon: 'SPL', name: 'Split PDF', desc: 'Split into single pages, custom ranges, fixed chunks or by file size.', action: 'Split PDF', keywords: 'separate break apart',
  options: s => [
    { type: 'seg', id: 'mode', label: 'Split by', value: 'ranges', str: true, choices: [['ranges', 'Ranges'], ['each', 'Every page'], ['chunk', 'Every N pages'], ['size', 'Max file size']] },
    { type: 'text', id: 'ranges', label: 'Ranges (each becomes a file)', value: '1-2, 3-end', placeholder: '1-3, 4, 5-end', show: s => s.mode === 'ranges' },
    { type: 'check', id: 'mergeR', label: 'Put all ranges into one PDF instead', value: false, show: s => s.mode === 'ranges' },
    { type: 'num', id: 'n', label: 'Pages per file', value: 2, min: 1, show: s => s.mode === 'chunk' },
    { type: 'num', id: 'mb', label: 'Max size per file (MB)', value: 1, min: 0.05, step: 0.05, show: s => s.mode === 'size' }
  ],
  async run([f], o, { progress }) {
    const src = await PD.loadPdf(f); const n = src.getPageCount(); const b = PD.base(f.name); const out = [];
    let groups;
    if (o.mode === 'each') groups = Array.from({ length: n }, (_, i) => [i + 1, i + 1]);
    else if (o.mode === 'chunk') { const k = Math.max(1, Math.floor(o.n || 1)); groups = []; for (let a = 1; a <= n; a += k) groups.push([a, Math.min(n, a + k - 1)]); }
    else if (o.mode === 'size') {
      const lim = Math.max(0.05, +o.mb || 1) * 1048576; groups = []; let a = 1;
      while (a <= n) { let bEnd = a; for (let e = a; e <= n; e++) { const d = await PD.pickPages(src, Array.from({ length: e - a + 1 }, (_, i) => a + i)); const sz = (await d.save()).length; if (sz <= lim) bEnd = e; else if (e === a) throw new Error(`Page ${a} cannot fit within ${o.mb} MB. Compress the PDF first or choose a larger size.`); else break; progress(e / n, `Sizing pages ${a}–${e}`); } groups.push([a, bEnd]); a = bEnd + 1; }
    } else groups = PD.parseRanges(o.ranges, n);
    if (o.mode === 'ranges' && o.mergeR) { const list = []; groups.forEach(([a, z]) => { for (let i = a; i <= z; i++) list.push(i); }); return PD.savePdf(await PD.pickPages(src, list), `${b}_ranges.pdf`); }
    for (let gi = 0; gi < groups.length; gi++) { const [a, z] = groups[gi]; progress((gi + 1) / groups.length, `File ${gi + 1} of ${groups.length}`); const d = await PD.pickPages(src, Array.from({ length: z - a + 1 }, (_, i) => a + i)); out.push(await PD.savePdf(d, `${b}_${a === z ? 'p' + a : a + '-' + z}.pdf`)); }
    return out;
  } });

/* ---------- visual page grid (organize / remove / extract) ---------- */
PD.pageGrid = async (host, file, { onChange, arrange = true } = {}) => {
  const srcs = []; const pages = [];
  const addSource = async (f) => { const pj = await PD.pjs(f); const id = srcs.length; srcs.push({ f, pj }); for (let i = 1; i <= pj.numPages; i++) pages.push({ s: id, i, rot: 0, sel: false }); };
  await addSource(file);
  const cache = new Map();
  const thumbOf = async p => { if (p.blank) { const c = document.createElement('canvas'); c.width = 120; c.height = 170; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 120, 170); return c; } const k = p.s + ':' + p.i; if (!cache.has(k)) { const pg = await srcs[p.s].pj.getPage(p.i); cache.set(k, await PD.renderToWidth(pg, 220)); if (cache.size > 80) cache.delete(cache.keys().next().value); } const src = cache.get(k); const c = document.createElement('canvas'); c.width = src.width; c.height = src.height; c.getContext('2d').drawImage(src, 0, 0); return c; };
  let dragI = null, drawSeq = 0;
  const draw = async () => {
    const seq = ++drawSeq;
    host.innerHTML = pages.map((p, i) => `<div class="pg${p.blank ? ' blank' : ''}" draggable="${arrange}" tabindex="0" role="option" aria-selected="${p.sel}" data-i="${i}" aria-label="Page ${i + 1}">${arrange ? `<div class="acts"><button data-r="${i}" aria-label="Rotate page ${i + 1}">↻</button><button data-x="${i}" aria-label="Delete page ${i + 1}">✕</button></div>` : ''}<span data-c aria-hidden="true" class="mut small">Preview…</span><span class="n">${i + 1}${p.blank ? ' · blank' : srcs.length > 1 ? ' · ' + esc(PD.base(srcs[p.s].f.name)).slice(0, 12) + ' p' + p.i : ''}</span></div>`).join('');
    host.setAttribute('role', 'listbox'); host.setAttribute('aria-multiselectable', 'true');
    const cards = $$('.pg', host);
    cards.forEach(el => {
      const i = +el.dataset.i, p = pages[i];
      el.onclick = e => { if (e.target.closest('button')) return; p.sel = !p.sel; el.setAttribute('aria-selected', p.sel); onChange && onChange(); };
      el.onkeydown = e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); el.click(); } };
      if (!arrange) return;
      el.ondragstart = () => { dragI = i; el.classList.add('drag'); }; el.ondragend = () => { dragI = null; el.classList.remove('drag'); };
      el.ondragover = e => e.preventDefault(); el.ondrop = e => { e.preventDefault(); if (dragI == null || dragI === i) return; const [m] = pages.splice(dragI, 1); pages.splice(i, 0, m); dragI = null; draw(); onChange && onChange(); };
    });
    // Bound rendering concurrency. A large PDF must not start one canvas render per page at once.
    let cursor = 0; const renderNext = async () => { while (seq === drawSeq && host.isConnected && cursor < cards.length) { const index = cursor++, el = cards[index], p = pages[index]; try { const c = await thumbOf(p); if (seq !== drawSeq || !el.isConnected) return; c.style.transform = `rotate(${p.rot}deg)`; c.style.maxHeight = '170px'; $('[data-c]', el)?.replaceWith(c); } catch (e) { const slot = $('[data-c]', el); if (slot && el.isConnected) slot.textContent = 'Preview unavailable'; } } };
    void renderNext(); void renderNext();
    $$('[data-r]', host).forEach(b => b.onclick = () => { const p = pages[+b.dataset.r]; p.rot = (p.rot + 90) % 360; draw(); onChange && onChange(); });
    $$('[data-x]', host).forEach(b => b.onclick = () => { if (pages.length <= 1) return PD.toast('Keep at least one page'); pages.splice(+b.dataset.x, 1); draw(); onChange && onChange(); });
    onChange && onChange();
  };
  await draw();
  const api = {
    pages, srcs, draw, addSource: async f => { await addSource(f); await draw(); },
    selected: () => pages.filter(p => p.sel),
    async build(list = pages) {
      if (!list.length) throw new Error('Keep at least one page.');
      const out = await PDFDocument.create(); const libDocs = [];
      for (const s of srcs) libDocs.push(await PD.loadPdf(s.f));
      for (const p of list) {
        if (p.blank) { const ref = out.getPageCount() ? out.getPage(out.getPageCount() - 1).getSize() : { width: 595.28, height: 841.89 }; const pg = out.addPage([ref.width, ref.height]); if (p.rot) pg.setRotation(degrees(p.rot)); continue; }
        const [pg] = await out.copyPages(libDocs[p.s], [p.i - 1]); const base = pg.getRotation().angle || 0; pg.setRotation(degrees((base + p.rot) % 360)); out.addPage(pg);
      }
      return out;
    },
    destroy() { drawSeq++; cache.clear(); srcs.forEach(s => void PD.closePdf(s.pj).catch(console.error)); }
  };
  return api;
};

const gridTool = (id, icon, name, desc, mode) => PD.tool({ id, cat: 'organize', icon, name, desc, keywords: mode === 'organize' ? 'reorder sort arrange rotate delete insert blank duplicate reverse' : mode === 'remove' ? 'delete pages' : 'extract pages pull out select',
  view(host) {
    let grid = null, file = null;
    host.innerHTML = `<div class="work"><div><div id="dz"></div><div class="toolbar hide" id="tb"></div><div class="pages" id="pg"></div></div>
    <aside class="side"><div class="card" style="display:grid;gap:12px"><h3>${mode === 'organize' ? 'Arrange' : 'Pages'}</h3><p class="small mut" id="cnt" role="status" style="margin:0">Choose a PDF to see its pages.</p>
    ${mode !== 'organize' ? `<div class="field"><label for="rg">Or type pages</label><input class="inp" id="rg" placeholder="e.g. 2, 5-7"></div>` : ''}
    ${mode === 'extract' ? `<label class="chk"><input type="checkbox" id="sep"> Save each page as its own PDF</label>` : ''}
    <button class="btn pri big" id="go" disabled>${mode === 'organize' ? 'Save PDF' : mode === 'remove' ? 'Remove pages' : 'Extract pages'}</button><p class="err" id="er" role="alert"></p></div><div class="card results hide" id="res"></div></aside></div>`;
    const cnt = () => { if (!grid) return; const s = grid.selected().length; $('#cnt', host).textContent = `${grid.pages.length} pages${s ? ` · ${s} selected` : ''}. ${mode === 'organize' ? 'Drag or use Move left/right; tap to select.' : mode === 'remove' ? 'Tap the pages to remove.' : 'Tap the pages to keep.'}`; };
    PD.dropzone($('#dz', host), { accept: '.pdf,application/pdf', multiple: false, label: 'Choose a PDF' }, async ([f]) => {
      if (grid) grid.destroy(); grid = null; file = null;
      $('#pg', host).replaceChildren(); $('#tb', host).classList.add('hide'); $('#res', host).classList.add('hide');
      $('#go', host).disabled = true; $('#er', host).textContent = ''; $('#cnt', host).textContent = `Opening ${f.name}…`;
      try { const opened = await PD.pageGrid($('#pg', host), f, { onChange: cnt, arrange: mode === 'organize' }); if (!host.isConnected) { opened.destroy(); return; } grid = opened; file = f; cnt(); $('#go', host).disabled = false; $('#dz', host).classList.add('hide');
        const tb = $('#tb', host); tb.classList.remove('hide');
        tb.innerHTML = `<button class="btn" id="sa">Select all</button><button class="btn" id="sn">Select none</button>` + (mode === 'organize' ? `<button class="btn" id="ml">Move selected left</button><button class="btn" id="mr">Move selected right</button><button class="btn" id="rl">↺ Rotate left</button><button class="btn" id="rr">↻ Rotate right</button><button class="btn" id="dl">Delete selected</button><button class="btn" id="dp">Duplicate</button><button class="btn" id="bl">+ Blank page</button><button class="btn" id="ip">+ Insert PDF</button><button class="btn" id="rv">Reverse order</button><button class="btn" id="oe">Odd/even</button>` : '') + `<button class="btn" id="nf">Other file</button>`;
        const sel = () => grid.selected(); const tgt = () => sel().length ? sel() : grid.pages;
        $('#sa', tb).onclick = () => { grid.pages.forEach(p => p.sel = true); grid.draw(); };
        $('#sn', tb).onclick = () => { grid.pages.forEach(p => p.sel = false); grid.draw(); };
        $('#nf', tb).onclick = () => { $('#dz', host).classList.remove('hide'); $('#dz', host).click(); };
        if (mode === 'organize') {
          const move = dir => { if (!sel().length) return PD.toast('Select pages first'); if (dir < 0) { for(let i=1;i<grid.pages.length;i++) if(grid.pages[i].sel && !grid.pages[i-1].sel) [grid.pages[i-1],grid.pages[i]]=[grid.pages[i],grid.pages[i-1]]; } else { for(let i=grid.pages.length-2;i>=0;i--) if(grid.pages[i].sel && !grid.pages[i+1].sel) [grid.pages[i],grid.pages[i+1]]=[grid.pages[i+1],grid.pages[i]]; } grid.draw(); };
          $('#ml', tb).onclick=()=>move(-1); $('#mr', tb).onclick=()=>move(1);
          $('#rl', tb).onclick = () => { tgt().forEach(p => p.rot = (p.rot + 270) % 360); grid.draw(); };
          $('#rr', tb).onclick = () => { tgt().forEach(p => p.rot = (p.rot + 90) % 360); grid.draw(); };
          $('#dl', tb).onclick = () => { const s = sel(); if (!s.length) return PD.toast('Select pages first'); if (s.length === grid.pages.length) return PD.toast('A PDF needs at least one page'); s.forEach(p => grid.pages.splice(grid.pages.indexOf(p), 1)); grid.draw(); };
          $('#dp', tb).onclick = () => { const s = sel(); if (!s.length) return PD.toast('Select pages first'); s.slice().reverse().forEach(p => grid.pages.splice(grid.pages.indexOf(p) + 1, 0, { ...p, sel: false })); grid.draw(); };
          $('#bl', tb).onclick = () => { const s = sel(); const at = s.length ? grid.pages.indexOf(s[s.length - 1]) + 1 : grid.pages.length; grid.pages.splice(at, 0, { blank: true, rot: 0, sel: false }); grid.draw(); };
          $('#ip', tb).onclick = async () => { const [g] = await PD.pick({ accept: '.pdf,application/pdf', multiple: false }); if (g) { try { await grid.addSource(g); } catch (e) { PD.toast(e.message); } } };
          $('#rv', tb).onclick = () => { grid.pages.reverse(); grid.draw(); };
          $('#oe', tb).onclick = () => { const odd = grid.pages.filter((_, i) => i % 2 === 0), even = grid.pages.filter((_, i) => i % 2 === 1); grid.pages.splice(0, grid.pages.length, ...odd, ...even); grid.draw(); PD.toast('Odd pages first, then even'); };
        }
      } catch (e) { $('#er', host).textContent = e.message; $('#cnt', host).textContent = 'Choose a readable PDF to try again.'; $('#dz', host).classList.remove('hide'); }
    });
    $('#go', host).onclick = async () => {
      const er = $('#er', host); er.textContent = ''; const b = $('#go', host); b.disabled = true;
      try {
        let picked = grid.selected();
        const rg = $('#rg', host); if (rg && rg.value.trim()) { const nums = PD.expandRanges(rg.value, grid.pages.length); picked = nums.map(n => grid.pages[n - 1]); }
        let out;
        if (mode === 'organize') out = [await PD.savePdf(await grid.build(), PD.base(file.name) + '_organized.pdf')];
        else if (mode === 'remove') { if (!picked.length) throw new Error('Select the pages to remove.'); const keep = grid.pages.filter(p => !picked.includes(p)); if (!keep.length) throw new Error('You cannot remove every page.'); out = [await PD.savePdf(await grid.build(keep), PD.base(file.name) + '_removed.pdf')]; }
        else { if (!picked.length) throw new Error('Select the pages to extract.'); const order = grid.pages.filter(p => picked.includes(p)); out = $('#sep', host).checked ? await Promise.all(order.map(async p => PD.savePdf(await grid.build([p]), `${PD.base(file.name)}_p${grid.pages.indexOf(p) + 1}.pdf`))) : [await PD.savePdf(await grid.build(order), PD.base(file.name) + '_extract.pdf')]; }
        const r = $('#res', host); r.classList.remove('hide');
        r.innerHTML = '<h3>Ready</h3>' + out.map((o, i) => `<div class="res"><span class="nm"><b>${esc(o.name)}</b><small>${PD.bytes(o.data.size)}</small></span><button class="btn" data-dl="${i}">Download</button></div>`).join('') + (out.length > 1 ? '<button class="btn pri" id="za">Download all (.zip)</button>' : '');
        $$('[data-dl]', r).forEach(x => x.onclick = () => PD.download(out[+x.dataset.dl].data, out[+x.dataset.dl].name));
        if ($('#za', r)) $('#za', r).onclick = async () => { const z = await PD.zip(out, 'pages.zip'); PD.download(z.data, z.name); };
        if (out.length === 1) PD.download(out[0].data, out[0].name);
      } catch (e) { er.textContent = e.message; } finally { b.disabled = false; }
    };
    return () => grid && grid.destroy();
  } });
gridTool('organize', 'ORG', 'Organize pages', 'Drag to reorder, rotate, delete, duplicate, insert blank pages or another PDF.', 'organize');
gridTool('remove-pages', 'DEL', 'Remove pages', 'Pick pages visually or by number and drop them from the PDF.', 'remove');
gridTool('extract-pages', 'EXT', 'Extract pages', 'Pull chosen pages into a new PDF, or one file per page.', 'extract');

PD.tool({ id: 'rotate', cat: 'organize', icon: 'ROT', name: 'Rotate PDF', desc: 'Rotate all pages, odd/even pages or chosen pages — many files at once.', multiple: true, action: 'Rotate', keywords: 'turn orientation landscape portrait',
  options: [{ type: 'seg', id: 'deg', label: 'Rotate', value: 90, choices: [[90, '90° right'], [180, '180°'], [270, '90° left']] }, { type: 'seg', id: 'which', label: 'Pages', value: 'all', str: true, choices: [['all', 'All'], ['odd', 'Odd'], ['even', 'Even'], ['list', 'Chosen']] }, { type: 'text', id: 'list', label: 'Pages to rotate', value: '1', placeholder: '1, 3-5', show: s => s.which === 'list' }],
  async run(files, o, { progress }) {
    const out = [];
    for (let k = 0; k < files.length; k++) {
      const d = await PD.loadPdf(files[k]); const n = d.getPageCount();
      const set = o.which === 'list' ? PD.expandRanges(o.list, n) : null;
      d.getPages().forEach((p, i) => { const pn = i + 1; if (o.which === 'all' || (o.which === 'odd' && pn % 2) || (o.which === 'even' && !(pn % 2)) || (set && set.includes(pn))) p.setRotation(degrees(((p.getRotation().angle || 0) + o.deg) % 360)); });
      out.push(await PD.savePdf(d, PD.base(files[k].name) + '_rotated.pdf')); progress((k + 1) / files.length);
    }
    return out;
  } });

PD.tool({ id: 'nup', cat: 'organize', icon: 'N-UP', name: 'Pages per sheet', desc: 'Print-ready N-up: put 2, 4, 6 or 9 pages on each sheet.', action: 'Make sheets', keywords: 'n-up multiple pages per sheet booklet handout print',
  options: [{ type: 'seg', id: 'n', label: 'Pages per sheet', value: 2, choices: [[2, '2'], [4, '4'], [6, '6'], [9, '9']] }, { type: 'seg', id: 'size', label: 'Sheet', value: 'a4', str: true, choices: [['a4', 'A4'], ['letter', 'Letter'], ['a3', 'A3']] }, { type: 'check', id: 'border', label: 'Thin border around each page', value: true }],
  async run([f], o) {
    const src = await PD.loadPdf(f); const out = await PDFDocument.create();
    const n = +o.n; const [cols, rows] = n === 2 ? [2, 1] : n === 4 ? [2, 2] : n === 6 ? [3, 2] : [3, 3];
    let [W, H] = PD.SIZES[o.size] || PD.SIZES.a4; if (cols > rows) [W, H] = [H, W];
    const emb = await out.embedPages(src.getPages());
    const gap = 14, cw = (W - gap * (cols + 1)) / cols, ch = (H - gap * (rows + 1)) / rows;
    for (let i = 0; i < emb.length; i += n) {
      const sheet = out.addPage([W, H]);
      for (let k = 0; k < n && i + k < emb.length; k++) {
        const e = emb[i + k]; const s = Math.min(cw / e.width, ch / e.height); const w = e.width * s, h = e.height * s;
        const c = k % cols, r = Math.floor(k / cols); const x = gap + c * (cw + gap) + (cw - w) / 2, y = H - gap - (r + 1) * ch - r * gap + (ch - h) / 2;
        sheet.drawPage(e, { x, y, width: w, height: h });
        if (o.border) sheet.drawRectangle({ x, y, width: w, height: h, borderColor: PD.L.rgb(0.6, 0.6, 0.6), borderWidth: 0.6 });
      }
    }
    return PD.savePdf(out, `${PD.base(f.name)}_${n}up.pdf`);
  } });
})();
