/* Docvana — app shell: registry, router, home, generic tool page, UI helpers */
'use strict';
const PD = window.PD = { tools: [], cats: {}, version: '1.0.0' };

PD.CATS = [
  ['create', 'Create & edit', 'Write, open and convert any document or data file', 'var(--docs)'],
  ['organize', 'Organize', 'Merge, split, reorder and tidy pages', 'var(--org)'],
  ['optimize', 'Optimize', 'Smaller, cleaner, repaired files', 'var(--opt)'],
  ['to', 'Convert to PDF', 'Word, Excel, slides, images, text and web pages', 'var(--to)'],
  ['from', 'Convert from PDF', 'Get Word, Excel, slides, images, text back out', 'var(--from)'],
  ['edit', 'Edit & sign', 'Write on pages, number, stamp, sign, crop, redact', 'var(--edit)'],
  ['security', 'Security', 'Passwords, unlocking and privacy clean-up', 'var(--sec)'],
  ['smart', 'Smart tools', 'OCR, compare, summarise — on your device', 'var(--smart)'],
  ['flow', 'Workflows', 'Chain tools and run them on many files at once', 'var(--flow)']
];
PD.CATS.forEach(([id, t, d, c]) => PD.cats[id] = { id, t, d, c });
PD.cats.hidden = { id: 'hidden', t: 'Workflow steps', d: '', c: 'var(--flow)' };
PD.visible = () => PD.tools.filter(t => t.cat !== 'hidden');

PD.tool = def => { def.keywords = (def.keywords || '') + ' ' + def.name + ' ' + def.desc; PD.tools.push(def); return def; };
PD.get = id => PD.tools.find(t => t.id === id);

/* ---------- tiny DOM helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
PD.$ = $; PD.$$ = $$; PD.esc = esc;
PD.h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
PD.bytes = n => n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(2) + ' MB';
PD.base = n => String(n || 'file').replace(/\.[^.]+$/, '');
PD.ext = n => (String(n).match(/\.([^.]+)$/) || [, ''])[1].toLowerCase();
PD.today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
let toastT;
PD.toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2800); };
PD.store = {
  get(k, d) { try { const v = localStorage.getItem('docvana:' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('docvana:' + k, JSON.stringify(v)); } catch (e) {} }
};
PD.toBlob = (data, type) => data instanceof Blob ? data : new Blob([data], { type: type || 'application/octet-stream' });
PD.mime = name => ({ pdf: 'application/pdf', zip: 'application/zip', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', txt: 'text/plain', md: 'text/markdown', html: 'text/html', csv: 'text/csv', json: 'application/json', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' }[PD.ext(name)] || 'application/octet-stream');
PD.download = (data, name) => {
  const b = PD.toBlob(data, PD.mime(name)); const u = URL.createObjectURL(b);
  const a = document.createElement('a'); a.href = u; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 60000);
};
PD.loadScript = (() => { const done = {}; return src => done[src] || (done[src] = new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => { delete done[src]; rej(new Error('Could not load ' + src)); }; document.head.append(s); })); })();
PD.zip = async (items, name) => { await PD.loadScript('vendor/jszip.min.js'); const z = new JSZip(); const used = {}; for (const it of items) { let n = it.name; while (used[n]) n = PD.base(it.name) + '-' + (++used[it.name]) + '.' + PD.ext(it.name); used[n] = 1; z.file(n, it.data instanceof Blob ? await it.data.arrayBuffer() : it.data); } return { name, data: await z.generateAsync({ type: 'blob', compression: 'DEFLATE' }) }; };

/* ---------- router ---------- */
PD.cleanup = null;
const route = () => {
  if (PD.cleanup) { try { PD.cleanup(); } catch (e) {} PD.cleanup = null; }
  const id = decodeURIComponent(location.hash.slice(1));
  const v = $('#view'); v.innerHTML = '';
  const t = id && PD.get(id);
  if (t) toolPage(v, t); else home(v, id && PD.cats[id] ? id : 'all');
  window.scrollTo(0, 0);
};
PD.go = h => { location.hash = h; };

/* ---------- home ---------- */
const art = () => `<svg viewBox="0 0 500 400" role="img" aria-label="Pages flowing through the desk">
<defs><linearGradient id="g1" x1="0" x2="1"><stop offset="0" stop-color="#1f4fe0"/><stop offset="1" stop-color="#7f9fff"/></linearGradient></defs>
<rect width="500" height="400" fill="#17191c"/>
<g opacity=".18" stroke="#fff">${Array.from({ length: 12 }, (_, i) => `<line x1="0" y1="${i * 36}" x2="500" y2="${i * 36}"/>`).join('')}</g>
<g transform="translate(60 70) rotate(-8)"><rect width="150" height="200" rx="8" fill="#fff"/><rect x="18" y="26" width="90" height="10" rx="5" fill="#e2553c"/>${[50, 66, 82, 98, 114, 130].map(y => `<rect x="18" y="${y}" width="${114 - (y % 30)}" height="6" rx="3" fill="#c9c6bf"/>`).join('')}<rect x="18" y="150" width="60" height="30" rx="4" fill="#d99a1e"/></g>
<g transform="translate(180 110) rotate(4)"><rect width="150" height="200" rx="8" fill="#f3f1ec"/><rect x="18" y="26" width="70" height="10" rx="5" fill="#2f7de1"/>${[50, 66, 82, 98].map(y => `<rect x="18" y="${y}" width="110" height="6" rx="3" fill="#c9c6bf"/>`).join('')}<path d="M24 150 q20 -26 40 0 t40 0" stroke="#8a4fd8" stroke-width="5" fill="none" stroke-linecap="round"/></g>
<g transform="translate(300 60)"><rect width="150" height="200" rx="8" fill="#fff"/><rect x="0" y="0" width="150" height="44" rx="8" fill="url(#g1)"/><text x="16" y="30" fill="#fff" font-family="Space Grotesk,sans-serif" font-weight="700" font-size="20">PDF</text>${[64, 80, 96, 112, 128].map(y => `<rect x="18" y="${y}" width="114" height="6" rx="3" fill="#c9c6bf"/>`).join('')}<rect x="18" y="150" width="114" height="32" rx="6" fill="#2e9e5b"/><text x="75" y="171" text-anchor="middle" fill="#fff" font-family="Inter,sans-serif" font-size="13" font-weight="600">72% smaller</text></g>
<g transform="translate(70 320)"><rect width="360" height="44" rx="22" fill="#24282d"/><circle cx="22" cy="22" r="12" fill="#2e9e5b"/><path d="M16 22l4 4 8-8" stroke="#fff" stroke-width="2.6" fill="none"/><text x="44" y="27" fill="#eef0f2" font-family="Inter,sans-serif" font-size="14">Processed on this device · nothing uploaded</text></g>
</svg>`;
const tileHTML = t => `<a class="tile" href="#${t.id}" style="--c:${PD.cats[t.cat].c}"><span class="ic">${esc(t.icon)}</span><b>${esc(t.name)}</b><small>${esc(t.desc)}</small>${t.tag ? `<span class="tag">${esc(t.tag)}</span>` : ''}</a>`;
function home(v, cat) {
  document.title = 'Docvana — PDF and document tools that stay on your device';
  const q = ($('#q').value || '').trim().toLowerCase();
  v.innerHTML = `<section class="hero"><div><h1>Every document job, done on your device.</h1>
  <p>Create, edit and convert Word, Excel, PDF, Markdown, JSON and more. Merge, sign, protect, OCR and clean up scans. ${PD.visible().length} tools, all running in your browser — files never get uploaded.</p>
  <div class="facts"><span class="fact"><b>${PD.visible().length}</b> tools</span><span class="fact"><b>0</b> uploads</span><span class="fact"><b>No</b> sign-up or limits</span><span class="fact">Works <b>offline</b></span></div></div>
  <div class="hero-art">${art()}</div></section>
  <nav class="chips" aria-label="Tool groups"><button class="chip" data-c="all" aria-pressed="${cat === 'all'}">All</button>${PD.CATS.map(([id, t]) => `<button class="chip" data-c="${id}" aria-pressed="${cat === id}">${esc(t)}</button>`).join('')}</nav>
  <div id="list"></div>`;
  const draw = () => {
    const qq = ($('#q').value || '').trim().toLowerCase(); const cur = $('.chip[aria-pressed=true]', v).dataset.c;
    const match = t => !qq || qq.split(/\s+/).every(w => t.keywords.toLowerCase().includes(w));
    const groups = PD.CATS.filter(([id]) => cur === 'all' || cur === id).map(([id, t, d]) => [id, t, d, PD.tools.filter(x => x.cat === id && match(x))]).filter(g => g[3].length);
    $('#list', v).innerHTML = groups.length ? groups.map(([id, t, d, l]) => `<div class="cat-h"><h2>${esc(t)}</h2><span>${esc(d)}</span></div><div class="grid">${l.map(tileHTML).join('')}</div>`).join('') : `<p class="mut">No tool matches “${esc(qq)}”.</p>`;
  };
  $$('.chip', v).forEach(b => b.onclick = () => { $$('.chip', v).forEach(x => x.setAttribute('aria-pressed', x === b)); draw(); });
  PD.redrawHome = draw; draw();
}

/* ---------- options UI ---------- */
PD.renderOptions = (host, opts, state, onChange) => {
  host.innerHTML = '';
  for (const o of opts) {
    if (!(o.id in state) && 'value' in o) state[o.id] = o.value;
    let el;
    const id = 'o-' + o.id;
    if (o.type === 'seg') el = PD.h(`<div class="field"><span class="lb">${esc(o.label)}</span><div class="seg" role="group" aria-label="${esc(o.label)}">${o.choices.map(([val, l]) => `<button type="button" data-v="${esc(val)}" aria-pressed="${String(state[o.id]) === String(val)}">${esc(l)}</button>`).join('')}</div></div>`);
    else if (o.type === 'select') el = PD.h(`<div class="field"><label for="${id}">${esc(o.label)}</label><select class="inp" id="${id}">${o.choices.map(([val, l]) => `<option value="${esc(val)}" ${String(state[o.id]) === String(val) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>`);
    else if (o.type === 'check') el = PD.h(`<label class="chk"><input type="checkbox" id="${id}" ${state[o.id] ? 'checked' : ''}> ${esc(o.label)}</label>`);
    else if (o.type === 'area') el = PD.h(`<div class="field"><label for="${id}">${esc(o.label)}</label><textarea class="inp" id="${id}" placeholder="${esc(o.placeholder || '')}" rows="${o.rows || 5}"></textarea></div>`);
    else if (o.type === 'range') el = PD.h(`<div class="field"><label for="${id}">${esc(o.label)}: <b>${esc(state[o.id])}${esc(o.unit || '')}</b></label><input type="range" id="${id}" min="${o.min}" max="${o.max}" step="${o.step || 1}" value="${esc(state[o.id])}"></div>`);
    else if (o.type === 'note') el = PD.h(`<p class="mut small" style="margin:0">${o.html || esc(o.text)}</p>`);
    else if (o.type === 'file') el = PD.h(`<div class="field"><span class="lb">${esc(o.label)}</span><div class="row"><button type="button" class="btn">Choose…</button><span class="small mut" data-fn>${state[o.id] ? esc(state[o.id].name) : 'None'}</span></div></div>`);
    else el = PD.h(`<div class="field"><label for="${id}">${esc(o.label)}</label><input class="inp" id="${id}" type="${o.type === 'num' ? 'number' : o.type === 'pass' ? 'password' : o.type === 'color' ? 'color' : 'text'}" ${o.type === 'pass' ? 'autocomplete="new-password"' : ''} ${o.min != null ? `min="${o.min}"` : ''} ${o.max != null ? `max="${o.max}"` : ''} ${o.step ? `step="${o.step}"` : ''} placeholder="${esc(o.placeholder || '')}"></div>`);
    if (o.type === 'area' || ['text', 'num', 'pass', 'color'].includes(o.type) || !o.type) { const i = $('input,textarea', el); i.value = state[o.id] ?? ''; i.oninput = () => { state[o.id] = o.type === 'num' ? +i.value : i.value; onChange && onChange(o.id); }; }
    if (o.type === 'select') $('select', el).onchange = e => { state[o.id] = e.target.value; refresh(); };
    if (o.type === 'check') $('input', el).onchange = e => { state[o.id] = e.target.checked; refresh(); };
    if (o.type === 'range') $('input', el).oninput = e => { state[o.id] = +e.target.value; $('b', el).textContent = e.target.value + (o.unit || ''); onChange && onChange(o.id); };
    if (o.type === 'seg') $$('button', el).forEach(b => b.onclick = () => { state[o.id] = isNaN(+b.dataset.v) || b.dataset.v === '' ? b.dataset.v : +b.dataset.v; if (o.str) state[o.id] = b.dataset.v; refresh(); });
    if (o.type === 'file') $('button', el).onclick = async () => { const [f] = await PD.pick({ accept: o.accept || '*/*', multiple: false }); if (f) { state[o.id] = f; $('[data-fn]', el).textContent = f.name; onChange && onChange(o.id); } };
    el.dataset.opt = o.id; el._o = o;
    host.append(el);
  }
  function refresh() { PD.renderOptions(host, opts, state, onChange); onChange && onChange(); }
  $$('[data-opt]', host).forEach(el => { const o = el._o; if (o.show && !o.show(state)) el.classList.add('hide'); });
};

/* ---------- file picking ---------- */
PD.pick = ({ accept = '*/*', multiple = true } = {}) => new Promise(res => {
  const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.multiple = multiple; i.style.display = 'none'; document.body.append(i);
  i.onchange = () => { res([...i.files]); i.remove(); }; i.addEventListener('cancel', () => { res([]); i.remove(); }); i.click();
});
PD.dropzone = (el, { accept, multiple, label, hint }, onFiles) => {
  el.className = 'drop'; el.tabIndex = 0; el.setAttribute('role', 'button'); el.setAttribute('aria-label', label);
  el.innerHTML = `<span style="font-size:34px" aria-hidden="true">⇪</span><b>${esc(label)}</b><span class="mut">${esc(hint || 'or drop files here')}</span><span class="pick">Choose file${multiple ? 's' : ''}</span>`;
  const go = async () => { const f = await PD.pick({ accept, multiple }); if (f.length) onFiles(f); };
  el.onclick = go; el.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } };
  el.ondragover = e => { e.preventDefault(); el.classList.add('over'); }; el.ondragleave = () => el.classList.remove('over');
  el.ondrop = e => { e.preventDefault(); el.classList.remove('over'); const f = [...e.dataTransfer.files]; if (f.length) onFiles(multiple ? f : f.slice(0, 1)); };
};
PD.acceptOk = (f, accept) => !accept || accept === '*/*' || accept.split(',').some(a => { a = a.trim().toLowerCase(); return a.startsWith('.') ? f.name.toLowerCase().endsWith(a) : a.endsWith('/*') ? (f.type || '').startsWith(a.slice(0, -1)) : f.type === a; });

/* ---------- generic tool page ---------- */
function toolPage(v, t) {
  document.title = t.name + ' — Docvana';
  const c = PD.cats[t.cat].c;
  v.innerHTML = `<div class="tool-head" style="--c:${c}"><a class="ib" href="#${t.cat}" aria-label="Back to ${esc(PD.cats[t.cat].t)}">←</a><span class="ic">${esc(t.icon)}</span><div><h1>${esc(t.name)}</h1><p>${esc(t.long || t.desc)}</p></div></div><div id="tool"></div>`;
  const host = $('#tool', v);
  if (t.view) { const r = t.view(host); if (typeof r === 'function') PD.cleanup = r; return; }
  let files = [];
  const state = {};
  host.innerHTML = `<div class="work"><div><div id="dz"></div><div class="files" id="fl"></div><div id="extra"></div></div>
  <aside class="side"><div class="card" style="display:grid;gap:12px"><h3>Options</h3><div id="opts" style="display:grid;gap:12px"></div>
  <button class="btn pri big" id="go">${esc(t.action || t.name)}</button><div class="prog hide" id="pr"><i></i></div><p class="small mut hide" id="pl"></p><p class="err" id="er" role="alert"></p></div>
  <div class="card results hide" id="res" aria-live="polite"></div></aside></div>`;
  const needFiles = !t.noFiles;
  if (needFiles) PD.dropzone($('#dz', host), { accept: t.accept || '.pdf,application/pdf', multiple: !!t.multiple, label: t.dropLabel || (t.multiple ? 'Choose files' : 'Choose a file'), hint: t.hint }, fs => addFiles(fs));
  else $('#dz', host).remove();
  const drawOpts = () => PD.renderOptions($('#opts', host), typeof t.options === 'function' ? t.options(state, files) : (t.options || []), state, () => t.onOption && t.onOption(state, files, host));
  drawOpts();
  if (!t.options || (Array.isArray(t.options) && !t.options.length)) $('#opts', host).innerHTML = '<p class="mut small" style="margin:0">No settings needed.</p>';
  function addFiles(fs) {
    const ok = fs.filter(f => PD.acceptOk(f, t.accept || '.pdf,application/pdf'));
    if (ok.length < fs.length) PD.toast(`${fs.length - ok.length} file(s) skipped — wrong type`);
    files = t.multiple ? files.concat(ok) : ok.slice(0, 1);
    drawFiles(); drawOpts(); t.onFiles && t.onFiles(files, state, host);
  }
  function drawFiles() {
    const fl = $('#fl', host);
    fl.innerHTML = (files.length > 1 ? `<div class="row small mut">Order: <button class="btn" style="min-height:34px;padding:4px 10px" data-sort="az">A→Z</button><button class="btn" style="min-height:34px;padding:4px 10px" data-sort="za">Z→A</button><span>Drag or use arrows to reorder</span></div>` : '') +
      files.map((f, i) => `<div class="file" draggable="true" data-i="${i}"><span class="th" data-th="${i}">${esc(PD.ext(f.name).toUpperCase())}</span><span class="nm"><b>${esc(f.name)}</b><small>${PD.bytes(f.size)}</small></span>${files.length > 1 ? `<button class="mini" data-up="${i}" aria-label="Move up">↑</button><button class="mini" data-dn="${i}" aria-label="Move down">↓</button>` : ''}<button class="mini" data-rm="${i}" aria-label="Remove ${esc(f.name)}">✕</button></div>`).join('');
    $$('[data-rm]', fl).forEach(b => b.onclick = () => { files.splice(+b.dataset.rm, 1); drawFiles(); drawOpts(); });
    $$('[data-up]', fl).forEach(b => b.onclick = () => { const i = +b.dataset.up; if (i > 0) { [files[i - 1], files[i]] = [files[i], files[i - 1]]; drawFiles(); } });
    $$('[data-dn]', fl).forEach(b => b.onclick = () => { const i = +b.dataset.dn; if (i < files.length - 1) { [files[i + 1], files[i]] = [files[i], files[i + 1]]; drawFiles(); } });
    $$('[data-sort]', fl).forEach(b => b.onclick = () => { files.sort((a, b2) => a.name.localeCompare(b2.name, undefined, { numeric: true })); if (b.dataset.sort === 'za') files.reverse(); drawFiles(); });
    let dragI = null;
    $$('.file', fl).forEach(r => { r.ondragstart = () => { dragI = +r.dataset.i; r.style.opacity = .4; }; r.ondragend = () => r.style.opacity = ''; r.ondragover = e => e.preventDefault(); r.ondrop = e => { e.preventDefault(); const j = +r.dataset.i; if (dragI == null || dragI === j) return; const [m] = files.splice(dragI, 1); files.splice(j, 0, m); dragI = null; drawFiles(); }; });
    $$('[data-th]', fl).forEach(async el => { const f = files[+el.dataset.th]; try { const c = await PD.thumb(f, 88); if (c) { el.textContent = ''; el.append(c); } } catch (e) {} });
    if (files.length && t.multiple) $('#dz', host).querySelector('b').textContent = 'Add more files';
  }
  const prog = (frac, label) => { $('#pr', host).classList.remove('hide'); $('#pr i', host).style.width = Math.round(Math.min(1, Math.max(0, frac)) * 100) + '%'; if (label) { $('#pl', host).classList.remove('hide'); $('#pl', host).textContent = label; } };
  $('#go', host).onclick = async () => {
    const er = $('#er', host); er.textContent = '';
    const min = t.min ?? (needFiles ? 1 : 0);
    if (files.length < min) { er.textContent = min > 1 ? `Add at least ${min} files.` : 'Choose a file first.'; return; }
    const b = $('#go', host); b.disabled = true; const lbl = b.textContent; b.textContent = 'Working…';
    $('#res', host).classList.add('hide');
    try {
      prog(0.02, 'Starting…');
      let out = await t.run(files, state, { progress: prog, host });
      if (!Array.isArray(out)) out = out ? [out] : [];
      prog(1, 'Done');
      showResults(out);
    } catch (e) { console.error(e); er.textContent = e && e.message ? e.message : String(e); $('#pr', host).classList.add('hide'); $('#pl', host).classList.add('hide'); }
    finally { b.disabled = false; b.textContent = lbl; }
  };
  function showResults(out) {
    const r = $('#res', host); r.classList.remove('hide');
    if (!out.length) { r.innerHTML = '<p class="mut" style="margin:0">Nothing to download.</p>'; return; }
    const msg = out.msg || '';
    r.innerHTML = `<h3>Ready</h3>${msg ? `<p class="okmsg">${esc(msg)}</p>` : ''}` + out.map((o, i) => `<div class="res"><span class="nm"><b>${esc(o.name)}</b><small>${PD.bytes(PD.toBlob(o.data).size)}${o.note ? ' · ' + esc(o.note) : ''}</small></span><button class="btn" data-dl="${i}">Download</button></div>`).join('') + (out.length > 1 ? `<button class="btn pri" id="dlall">Download all (.zip)</button>` : '');
    $$('[data-dl]', r).forEach(b => b.onclick = () => PD.download(out[+b.dataset.dl].data, out[+b.dataset.dl].name));
    const all = $('#dlall', r); if (all) all.onclick = async () => { const z = await PD.zip(out, (t.zipName || t.id) + '-' + PD.today() + '.zip'); PD.download(z.data, z.name); };
    if (out.length === 1 && PD.store.get('autodl', true)) PD.download(out[0].data, out[0].name);
  }
}

/* ---------- boot ---------- */
PD.start = () => {
  const th = PD.store.get('theme', '');
  if (th) document.documentElement.dataset.theme = th;
  $('#theme').onclick = () => { const cur = document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'); const n = cur === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = n; PD.store.set('theme', n); };
  $('#q').oninput = () => { if (location.hash && PD.get(decodeURIComponent(location.hash.slice(1)))) { location.hash = ''; } else if (PD.redrawHome && $('#list')) PD.redrawHome(); else route(); };
  addEventListener('hashchange', route);
  route();
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(() => {});
};
