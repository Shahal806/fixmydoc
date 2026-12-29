/* FixMyDoc — studio shell: registry, hash router, quick switcher (Ctrl+K), home, standalone tool frame, UI helpers */
'use strict';
const PD = window.PD = window.FixMyDoc = { tools: [], cats: {}, version: '2.0.1' };

PD.CATS = [
  ['create', 'Create & edit', 'Write, open, validate and convert documents, spreadsheets and data', 'var(--docs)'],
  ['organize', 'Organize', 'Merge, split, reorder, rotate and tidy PDF pages', 'var(--org)'],
  ['optimize', 'Optimize', 'Compress, repair damaged files, grayscale and PDF/A', 'var(--opt)'],
  ['to', 'Convert to PDF', 'Word, Excel, PowerPoint, images, Markdown and HTML to PDF', 'var(--to)'],
  ['from', 'Convert from PDF', 'Export Word, Excel, PowerPoint, images, text and Markdown', 'var(--from)'],
  ['edit', 'Edit & sign', 'Annotate, white-out, sign, redact, crop, number and fill forms', 'var(--edit)'],
  ['security', 'Security', 'AES-256 password protection, unlock, flatten and privacy scrub', 'var(--sec)'],
  ['smart', 'Smart tools', 'Offline OCR (English + Arabic), scan studio, diff, summary and search', 'var(--smart)'],
  ['flow', 'Workflows', 'Chain multi-step recipes and batch-process many PDFs at once', 'var(--flow)']
];
PD.CATS.forEach(([id, t, d, c]) => PD.cats[id] = { id, t, d, c });
PD.cats.hidden = { id: 'hidden', t: 'Workflow steps', d: '', c: 'var(--flow)' };

/* Direct URL hash aliases so short hashes (#editor, #word, #excel, #code, #batch, etc.) open standalone tools directly */
PD.ALIASES = {
  editor: 'edit',
  annotate: 'edit',
  doc: 'doc-editor',
  word: 'doc-editor',
  docs: 'doc-editor',
  sheet: 'sheet-editor',
  spreadsheet: 'sheet-editor',
  excel: 'sheet-editor',
  markdown: 'md-editor',
  md: 'md-editor',
  code: 'code-editor',
  validator: 'code-editor',
  json: 'code-editor',
  workflows: 'workflow',
  batch: 'workflow',
  scanner: 'scan',
  converter: 'doc-convert',
  data: 'data-convert',
  numbers: 'page-numbers',
  privacy: 'clean'
};

PD.CORE_SHORTCUTS = [
  ['merge', 'Merge PDF'],
  ['split', 'Split PDF'],
  ['organize', 'Organize pages'],
  ['remove-pages', 'Remove pages'],
  ['compress', 'Compress PDF'],
  ['edit', 'Edit PDF'],
  ['redact', 'Redact PDF'],
  ['protect', 'Protect PDF'],
  ['ocr', 'PDF OCR'],
  ['doc-editor', 'Word Editor'],
  ['sheet-editor', 'Spreadsheet'],
  ['md-editor', 'Markdown'],
  ['code-editor', 'Code Validator'],
  ['scan', 'Scan Studio'],
  ['workflow', 'Batch Workflows']
];

PD.visible = () => PD.tools.filter(t => t.cat !== 'hidden');
PD.tool = def => {
  def.keywords = (def.keywords || '') + ' ' + def.name + ' ' + def.desc + ' ' + def.id;
  PD.tools.push(def);
  return def;
};
PD.get = id => {
  if (!id) return null;
  const resolved = PD.ALIASES[id] || id;
  return PD.tools.find(t => t.id === resolved) || null;
};

/* ---------- DOM & utility helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
PD.$ = $; PD.$$ = $$; PD.esc = esc;
PD.h = html => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
PD.bytes = n => n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(2) + ' MB';
PD.base = n => String(n || 'file').replace(/\.[^.]+$/, '');
PD.ext = n => (String(n).match(/\.([^.]+)$/) || [, ''])[1].toLowerCase();
PD.today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

let toastT;
PD.toast = m => {
  const t = $('#toast');
  if (!t) return;
  t.textContent = m;
  t.classList.add('on');
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('on'), 2800);
};

PD.store = {
  get(k, d) {
    try {
      const v = localStorage.getItem('fixmydoc:' + k);
      return v == null ? d : JSON.parse(v);
    } catch (e) { return d; }
  },
  set(k, v) {
    try { localStorage.setItem('fixmydoc:' + k, JSON.stringify(v)); } catch (e) {}
  },
  remove(k) {
    try { localStorage.removeItem('fixmydoc:' + k); } catch (e) {}
  }
};

PD.toBlob = (data, type) => data instanceof Blob ? data : new Blob([data], { type: type || 'application/octet-stream' });
PD.mime = name => ({
  pdf: 'application/pdf', zip: 'application/zip', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
  txt: 'text/plain', md: 'text/markdown', html: 'text/html', csv: 'text/csv', json: 'application/json',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
}[PD.ext(name)] || 'application/octet-stream');

PD.download = (data, name) => {
  const b = PD.toBlob(data, PD.mime(name));
  const u = URL.createObjectURL(b);
  const a = document.createElement('a');
  a.href = u;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 60000);
};

PD.loadScript = (() => {
  const done = {};
  return src => done[src] || (done[src] = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = new URL(src, document.baseURI).href;
    s.onload = res;
    s.onerror = () => { delete done[src]; rej(new Error('Could not load ' + src + ' — check that the app was cached online first.')); };
    document.head.append(s);
  }));
})();

PD.zip = async (items, name) => {
  await PD.loadScript('vendor/jszip.min.js');
  const z = new JSZip();
  const used = {};
  for (const it of items) {
    let n = it.name;
    while (used[n]) n = PD.base(it.name) + '-' + (++used[it.name]) + '.' + PD.ext(it.name);
    used[n] = 1;
    z.file(n, it.data instanceof Blob ? await it.data.arrayBuffer() : it.data);
  }
  return { name, data: await z.generateAsync({ type: 'blob', compression: 'DEFLATE' }) };
};

PD.notice = (kind, html) => `<div class="notice notice-${kind}" role="note"><div>${html}</div></div>`;

/* ---------- offline readiness status ---------- */
PD.isExtension = () => location.protocol === 'chrome-extension:' || location.protocol === 'moz-extension:';
function updateOfflinePill() {
  const pill = $('#offline-pill');
  const lbl = $('#offline-label');
  if (!pill || !lbl) return;
  pill.classList.remove('ready', 'offline');
  if (PD.isExtension()) {
    pill.classList.add('ready');
    lbl.textContent = 'Offline ready';
    pill.title = 'Running locally as a browser extension — works 100% offline';
    return;
  }
  if (!navigator.onLine) {
    pill.classList.add('offline');
    lbl.textContent = 'Offline mode';
    pill.title = 'You are offline — cached FixMyDoc tools run locally on your device';
    return;
  }
  if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
    pill.classList.add('ready');
    lbl.textContent = 'Offline ready';
    pill.title = 'Core app, tools, and Unicode fonts are cached on your device for offline use';
    return;
  }
  lbl.textContent = 'Local studio';
  pill.title = 'All files are processed locally on your device — nothing is uploaded';
}

/* ---------- router ---------- */
PD.cleanup = null;
let routeSeq = 0;

function trackRecent(id) {
  const rec = PD.store.get('recent', []).filter(x => x !== id);
  rec.unshift(id);
  PD.store.set('recent', rec.slice(0, 6));
}

const route = () => {
  routeSeq++;
  if (PD.cleanup) { try { PD.cleanup(); } catch (e) {} PD.cleanup = null; }
  const raw = decodeURIComponent(location.hash.slice(1)).trim();
  const v = $('#view');
  v.innerHTML = '';
  const t = raw && PD.get(raw);
  if (t) {
    trackRecent(t.id);
    toolPage(v, t, routeSeq);
  } else {
    home(v, raw && PD.cats[raw] ? raw : 'all');
  }
  window.scrollTo(0, 0);
};
PD.go = h => { location.hash = h; };

/* ---------- bright studio home ---------- */
const art = () => `<svg viewBox="0 0 520 385" role="img" aria-label="Clean document workflow on your device">
<rect width="520" height="385" fill="#f1f5f9"/>
<g stroke="#e2e8f0" stroke-width="1">${Array.from({ length: 11 }, (_, i) => `<line x1="0" y1="${i * 36}" x2="520" y2="${i * 36}"/>`).join('')}${Array.from({ length: 15 }, (_, i) => `<line x1="${i * 36}" y1="0" x2="${i * 36}" y2="385"/>`).join('')}</g>
<g transform="translate(34 52)">
  <rect width="144" height="194" rx="12" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.5"/>
  <rect x="16" y="18" width="44" height="18" rx="6" fill="#eff6ff" stroke="#bfdbfe"/>
  <text x="38" y="31" text-anchor="middle" fill="#1d4ed8" font-family="Inter,sans-serif" font-weight="700" font-size="10">DOCX</text>
  <rect x="16" y="48" width="96" height="8" rx="4" fill="#0f172a"/>
  <rect x="16" y="66" width="110" height="6" rx="3" fill="#cbd5e1"/>
  <rect x="16" y="80" width="92" height="6" rx="3" fill="#cbd5e1"/>
  <rect x="16" y="94" width="104" height="6" rx="3" fill="#cbd5e1"/>
  <rect x="16" y="114" width="112" height="46" rx="8" fill="#f8fafc" stroke="#e2e8f0"/>
  <rect x="26" y="126" width="54" height="6" rx="3" fill="#94a3b8"/>
  <rect x="26" y="140" width="84" height="6" rx="3" fill="#cbd5e1"/>
</g>
<g transform="translate(188 76)">
  <rect width="144" height="194" rx="12" fill="#ffffff" stroke="#93c5fd" stroke-width="2"/>
  <rect x="16" y="18" width="44" height="18" rx="6" fill="#2563eb"/>
  <text x="38" y="31" text-anchor="middle" fill="#ffffff" font-family="Inter,sans-serif" font-weight="700" font-size="10">PDF</text>
  <rect x="16" y="48" width="88" height="8" rx="4" fill="#0f172a"/>
  <rect x="16" y="66" width="110" height="6" rx="3" fill="#cbd5e1"/>
  <rect x="16" y="80" width="98" height="6" rx="3" fill="#cbd5e1"/>
  <rect x="16" y="100" width="112" height="24" rx="6" fill="#fef3c7" stroke="#fde68a"/>
  <rect x="24" y="109" width="76" height="6" rx="3" fill="#b45309"/>
  <path d="M22 156 q20 -20 40 0 t42 -4" stroke="#2563eb" stroke-width="3.5" fill="none" stroke-linecap="round"/>
</g>
<g transform="translate(342 42)">
  <rect width="144" height="194" rx="12" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.5"/>
  <rect x="16" y="18" width="54" height="18" rx="6" fill="#f0fdf4" stroke="#bbf7d0"/>
  <text x="43" y="31" text-anchor="middle" fill="#15803d" font-family="Inter,sans-serif" font-weight="700" font-size="10">READY</text>
  <rect x="16" y="48" width="102" height="8" rx="4" fill="#0f172a"/>
  <rect x="16" y="66" width="110" height="6" rx="3" fill="#cbd5e1"/>
  <rect x="16" y="80" width="84" height="6" rx="3" fill="#cbd5e1"/>
  <rect x="16" y="94" width="96" height="6" rx="3" fill="#cbd5e1"/>
  <rect x="16" y="138" width="112" height="34" rx="8" fill="#16a34a"/>
  <text x="72" y="159" text-anchor="middle" fill="#ffffff" font-family="Inter,sans-serif" font-size="12" font-weight="700">Saved locally</text>
</g>
<g transform="translate(34 304)">
  <rect width="452" height="48" rx="24" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.5"/>
  <circle cx="28" cy="24" r="12" fill="#16a34a"/>
  <path d="M22.5 24l3.5 3.5 7.5-7.5" stroke="#ffffff" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
  <text x="52" y="28.5" fill="#0f172a" font-family="Inter,system-ui,sans-serif" font-size="12.5" font-weight="600">100% browser-local · zero uploads · offline-ready</text>
</g>
</svg>`;

const tileHTML = t => `<a class="tile" href="#${t.id}" style="--c:${PD.cats[t.cat].c}"><div class="tile-top"><span class="ic">${esc(t.icon)}</span>${t.tag ? `<span class="tag">${esc(t.tag)}</span>` : ''}</div><b>${esc(t.name)}</b><small>${esc(t.desc)}</small></a>`;

function home(v, cat) {
  document.title = 'FixMyDoc — Private PDF & Document Studio';
  const count = PD.visible().length;
  v.innerHTML = `<section class="hero">
    <div>
      <span class="hero-kicker">Private on-device studio · Works offline</span>
      <h1>Fix, edit, and convert documents right in your browser.</h1>
      <p>Standalone tools for PDFs, Word, Excel, Markdown, JSON, OCR, and scan cleanup. Every file stays on your device — zero uploads, no accounts, and clean UTF-8 &amp; Arabic PDF export.</p>
      <div class="hero-actions">
        <a class="btn pri" href="#merge">Merge PDFs</a>
        <a class="btn" href="#edit">Edit PDF</a><a class="btn" href="#organize">Manage pages</a>
        <button type="button" class="btn" id="hero-cmdk">Switch tools (Ctrl+K)</button>
      </div>
      <div class="facts">
        <span class="fact"><b>${count}</b> standalone tools</span>
        <span class="fact"><b>0</b> server uploads</span>
        <span class="fact"><b>Offline</b> after first visit</span>
        <span class="fact"><b>UTF-8 &amp; Arabic</b> PDFs</span>
      </div>
    </div>
    <div class="hero-art">${art()}</div>
  </section>
  <nav class="quick-bar" aria-label="Core standalone tools">
    <span class="ql-label">Quick launch</span>
    ${PD.CORE_SHORTCUTS.map(([id, label]) => `<a class="ql-pill" href="#${id}">${esc(label)}</a>`).join('')}
  </nav>
  <nav class="chips" aria-label="Tool groups">
    <button class="chip" data-c="all" aria-pressed="${cat === 'all'}">All (${count})</button>
    ${PD.CATS.map(([id, t]) => `<button class="chip" data-c="${id}" aria-pressed="${cat === id}">${esc(t)}</button>`).join('')}
  </nav>
  <div id="list"></div>`;

  const hBtn = $('#hero-cmdk', v);
  if (hBtn) hBtn.onclick = () => PD.openCmdk();

  const draw = () => {
    const qq = ($('#q').value || '').trim().toLowerCase();
    const cur = $('.chip[aria-pressed=true]', v).dataset.c;
    const match = t => !qq || qq.split(/\s+/).every(w => t.keywords.toLowerCase().includes(w));
    const groups = PD.CATS
      .filter(([id]) => cur === 'all' || cur === id)
      .map(([id, t, d]) => [id, t, d, PD.tools.filter(x => x.cat === id && match(x))])
      .filter(g => g[3].length);
    $('#list', v).innerHTML = groups.length
      ? groups.map(([id, t, d, l]) => `<div class="cat-h"><h2>${esc(t)}</h2><span>${esc(d)}</span></div><div class="grid">${l.map(tileHTML).join('')}</div>`).join('')
      : `<div class="card"><p class="mut" style="margin:0">No tool matches “${esc(qq)}”. Try searching for merge, split, ocr, redact, word, excel, or json.</p></div>`;
  };
  $$('.chip', v).forEach(b => b.onclick = () => {
    $$('.chip', v).forEach(x => x.setAttribute('aria-pressed', x === b));
    draw();
  });
  PD.redrawHome = draw;
  draw();
}

/* ---------- Quick Tool Switcher (Ctrl/Cmd+K) ---------- */
function setupCmdk() {
  const modal = $('#cmdk');
  const inp = $('#cmdk-q');
  const list = $('#cmdk-list');
  const btn = $('#cmdk-btn');
  const closeBtn = $('#cmdk-close');
  if (!modal || !inp || !list) return;

  let items = [];
  let active = 0;

  const render = () => {
    const qq = (inp.value || '').trim().toLowerCase();
    const all = PD.visible();
    if (!qq) {
      const recent = PD.store.get('recent', []).map(id => PD.get(id)).filter(Boolean);
      const rest = all.filter(t => !recent.some(r => r.id === t.id));
      items = [...recent, ...rest].slice(0, 18);
    } else {
      items = all.filter(t => qq.split(/\s+/).every(w => t.keywords.toLowerCase().includes(w))).slice(0, 18);
    }
    if (active >= items.length) active = 0;
    list.innerHTML = items.length
      ? items.map((t, i) => `<button type="button" class="cmdk-item" role="option" data-id="${esc(t.id)}" aria-selected="${i === active}">
          <span class="ic">${esc(t.icon)}</span>
          <span class="meta"><b>${esc(t.name)}</b><small>${esc(t.desc)}</small></span>
          <span class="cat">${esc(PD.cats[t.cat].t)}</span>
        </button>`).join('')
      : `<p class="mut small" style="padding:14px;margin:0">No matching tool for “${esc(qq)}”.</p>`;
    $$('.cmdk-item', list).forEach((el, i) => {
      el.onclick = () => pick(items[i]);
      el.onmouseenter = () => { active = i; syncSel(); };
    });
  };

  const syncSel = () => {
    $$('.cmdk-item', list).forEach((el, i) => {
      const on = i === active;
      el.setAttribute('aria-selected', on);
      if (on) el.scrollIntoView({ block: 'nearest' });
    });
  };

  const pick = t => {
    if (!t) return;
    close();
    location.hash = '#' + t.id;
  };

  const open = () => {
    modal.classList.remove('hide');
    inp.value = '';
    active = 0;
    render();
    setTimeout(() => inp.focus(), 0);
  };

  const close = () => {
    modal.classList.add('hide');
  };

  PD.openCmdk = open;
  PD.closeCmdk = close;

  if (btn) btn.onclick = e => { e.preventDefault(); open(); };
  if (closeBtn) closeBtn.onclick = close;
  modal.onclick = e => { if (e.target === modal) close(); };
  inp.oninput = () => { active = 0; render(); };
  inp.onkeydown = e => {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); if (items.length) { active = (active + 1) % items.length; syncSel(); } }
    else if (e.key === 'ArrowUp') { e.preventDefault(); if (items.length) { active = (active - 1 + items.length) % items.length; syncSel(); } }
    else if (e.key === 'Enter') { e.preventDefault(); pick(items[active]); }
  };

  addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (modal.classList.contains('hide')) open(); else close();
    } else if (e.key === 'Escape' && !modal.classList.contains('hide')) {
      close();
    }
  });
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
    else if (o.type === 'notice') el = PD.h(PD.notice(o.kind || 'info', o.html || esc(o.text)));
    else if (o.type === 'file') el = PD.h(`<div class="field"><span class="lb">${esc(o.label)}</span><div class="row"><button type="button" class="btn">Choose…</button><span class="small mut" data-fn>${state[o.id] ? esc(state[o.id].name) : 'None'}</span></div></div>`);
    else el = PD.h(`<div class="field"><label for="${id}">${esc(o.label)}</label><input class="inp" id="${id}" type="${o.type === 'num' ? 'number' : o.type === 'pass' ? 'password' : o.type === 'color' ? 'color' : 'text'}" ${o.type === 'pass' ? 'autocomplete="new-password"' : ''} ${o.min != null ? `min="${o.min}"` : ''} ${o.max != null ? `max="${o.max}"` : ''} ${o.step ? `step="${o.step}"` : ''} placeholder="${esc(o.placeholder || '')}"></div>`);
    if (o.type === 'area' || ['text', 'num', 'pass', 'color'].includes(o.type) || !o.type) {
      const i = $('input,textarea', el);
      i.value = state[o.id] ?? '';
      i.oninput = () => { state[o.id] = o.type === 'num' ? +i.value : i.value; onChange && onChange(o.id); };
    }
    if (o.type === 'select') $('select', el).onchange = e => { state[o.id] = e.target.value; refresh(); };
    if (o.type === 'check') $('input', el).onchange = e => { state[o.id] = e.target.checked; refresh(); };
    if (o.type === 'range') $('input', el).oninput = e => { state[o.id] = +e.target.value; $('b', el).textContent = e.target.value + (o.unit || ''); onChange && onChange(o.id); };
    if (o.type === 'seg') $$('button', el).forEach(b => b.onclick = () => { state[o.id] = isNaN(+b.dataset.v) || b.dataset.v === '' ? b.dataset.v : +b.dataset.v; if (o.str) state[o.id] = b.dataset.v; refresh(); });
    if (o.type === 'file') $('button', el).onclick = async () => { const [f] = await PD.pick({ accept: o.accept || '*/*', multiple: false }); if (f) { state[o.id] = f; $('[data-fn]', el).textContent = f.name; onChange && onChange(o.id); } };
    el.dataset.opt = o.id;
    el._o = o;
    host.append(el);
  }
  function refresh() { PD.renderOptions(host, opts, state, onChange); onChange && onChange(); }
  $$('[data-opt]', host).forEach(el => { const o = el._o; if (o.show && !o.show(state)) el.classList.add('hide'); });
};

/* ---------- file picking & drag-and-drop ---------- */
PD.pick = ({ accept = '*/*', multiple = true } = {}) => new Promise(res => {
  const i = document.createElement('input');
  i.type = 'file';
  i.accept = accept;
  i.multiple = multiple;
  i.style.display = 'none';
  document.body.append(i);
  i.onchange = () => { res([...i.files]); i.remove(); };
  i.addEventListener('cancel', () => { res([]); i.remove(); });
  i.click();
});

PD.dropzone = (el, { accept, multiple, label, hint }, onFiles) => {
  el.className = 'drop';
  el.tabIndex = 0;
  el.setAttribute('role', 'button');
  el.setAttribute('aria-label', label);
  el.innerHTML = `<span class="drop-ic" aria-hidden="true">↑</span><b>${esc(label)}</b><span class="mut">${esc(hint || 'Drag and drop files here — processed locally on your device')}</span><span class="pick">Choose file${multiple ? 's' : ''}</span>`;
  let reading = false, choosing = false;
  const ingest = async files => {
    if (!files.length || reading) return;
    reading = true; const b = $('b', el), previous = b.textContent;
    const opening = files.length === 1 ? `Opening ${files[0].name}…` : `Opening ${files.length} files…`;
    b.textContent = opening; b.setAttribute('aria-live', 'polite'); el.setAttribute('aria-busy', 'true');
    try { await onFiles(files); }
    catch (e) { PD.toast(e?.message || 'Could not open the selected file.'); }
    finally { reading = false; if (b.textContent === opening) b.textContent = previous; el.removeAttribute('aria-busy'); }
  };
  const go = async () => { if (reading || choosing) return; choosing = true; let f; try { f = await PD.pick({ accept, multiple }); } finally { choosing = false; } if (f?.length) await ingest(f); };
  el.onclick = go;
  el.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } };
  el.ondragover = e => { e.preventDefault(); el.classList.add('over'); };
  el.ondragleave = () => el.classList.remove('over');
  el.ondrop = e => {
    e.preventDefault();
    el.classList.remove('over');
    const f = [...(e.dataTransfer ? e.dataTransfer.files : [])];
    if (f.length && !choosing) void ingest(multiple ? f : f.slice(0, 1));
  };
};

PD.acceptOk = (f, accept) => !accept || accept === '*/*' || accept.split(',').some(a => {
  a = a.trim().toLowerCase();
  return a.startsWith('.') ? f.name.toLowerCase().endsWith(a) : a.endsWith('/*') ? (f.type || '').startsWith(a.slice(0, -1)) : f.type === a;
});

/* ---------- standalone tool page ---------- */
function toolPage(v, t, seq) {
  document.title = t.name + ' — FixMyDoc';
  const cat = PD.cats[t.cat];
  v.innerHTML = `<nav class="crumb" aria-label="Breadcrumb">
    <a href="#">All tools</a><span aria-hidden="true">/</span>
    <a href="#${cat.id}">${esc(cat.t)}</a><span aria-hidden="true">/</span>
    <span>${esc(t.name)}</span>
    <span class="sp"></span>
    <span class="hint-k">Press Ctrl+K to switch tools</span>
  </nav>
  <div class="tool-head" style="--c:${cat.c}">
    <a class="ib" href="#${cat.id}" aria-label="Back to ${esc(cat.t)}">←</a>
    <span class="ic">${esc(t.icon)}</span>
    <div><h1>${esc(t.name)}</h1><p>${esc(t.long || t.desc)}</p></div>
  </div>
  <div id="tool"></div>`;

  const host = $('#tool', v);
  if (t.view) {
    const r = t.view(host);
    if (typeof r === 'function') PD.cleanup = r;
    return;
  }

  let files = [];
  const state = {};
  host.innerHTML = `<div class="work">
    <div>
      <div id="dz"></div>
      <div class="files" id="fl"></div>
      <div id="extra"></div>
    </div>
    <aside class="side">
      <div class="card" style="display:grid;gap:12px">
        <h3>Settings</h3>
        <div id="opts" style="display:grid;gap:12px"></div>
        <button class="btn pri big" id="go">${esc(t.action || t.name)}</button>
        <div class="prog-wrap">
          <div class="prog hide" id="pr" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i></i></div>
          <p class="small mut hide" id="pl" style="margin:0"></p>
        </div>
        <p class="err" id="er" role="alert"></p>
      </div>
      <div class="card results hide" id="res" aria-live="polite"></div>
    </aside>
  </div>`;

  const needFiles = !t.noFiles;
  if (needFiles) {
    PD.dropzone($('#dz', host), {
      accept: t.accept || '.pdf,application/pdf',
      multiple: !!t.multiple,
      label: t.dropLabel || (t.multiple ? 'Choose files' : 'Choose a file'),
      hint: t.hint
    }, fs => addFiles(fs));
  } else {
    $('#dz', host).remove();
  }

  const drawOpts = () => PD.renderOptions($('#opts', host), typeof t.options === 'function' ? t.options(state, files) : (t.options || []), state, () => t.onOption && t.onOption(state, files, host));
  drawOpts();
  if (!t.options || (Array.isArray(t.options) && !t.options.length)) {
    $('#opts', host).innerHTML = '<p class="mut small" style="margin:0">No extra settings needed — drop your file and run.</p>';
  }

  function addFiles(fs) {
    $('#er', host).textContent = '';
    const ok = fs.filter(f => PD.acceptOk(f, t.accept || '.pdf,application/pdf'));
    if (ok.length < fs.length) PD.toast(`${fs.length - ok.length} file(s) skipped — unsupported type`);
    if (!ok.length) {
      $('#er', host).textContent = 'Unsupported file type for this tool. Check the accepted formats and try again.';
      return;
    }
    files = t.multiple ? files.concat(ok) : ok.slice(0, 1);
    drawFiles();
    drawOpts();
    t.onFiles && t.onFiles(files, state, host);
  }

  function drawFiles() {
    const fl = $('#fl', host);
    fl.innerHTML = (files.length > 1
      ? `<div class="row small mut">Order: <button type="button" class="btn" style="min-height:34px;padding:4px 10px" data-sort="az">A→Z</button><button type="button" class="btn" style="min-height:34px;padding:4px 10px" data-sort="za">Z→A</button><span>Drag or use arrows to reorder</span></div>`
      : '') +
      files.map((f, i) => `<div class="file" draggable="true" data-i="${i}"><span class="th" data-th="${i}">${esc(PD.ext(f.name).toUpperCase() || 'FILE')}</span><span class="nm"><b>${esc(f.name)}</b><small>${PD.bytes(f.size)}</small></span>${files.length > 1 ? `<button type="button" class="mini" data-up="${i}" aria-label="Move up">↑</button><button type="button" class="mini" data-dn="${i}" aria-label="Move down">↓</button>` : ''}<button type="button" class="mini" data-rm="${i}" aria-label="Remove ${esc(f.name)}">✕</button></div>`).join('');

    $$('[data-rm]', fl).forEach(b => b.onclick = () => { files.splice(+b.dataset.rm, 1); drawFiles(); drawOpts(); });
    $$('[data-up]', fl).forEach(b => b.onclick = () => { const i = +b.dataset.up; if (i > 0) { [files[i - 1], files[i]] = [files[i], files[i - 1]]; drawFiles(); } });
    $$('[data-dn]', fl).forEach(b => b.onclick = () => { const i = +b.dataset.dn; if (i < files.length - 1) { [files[i + 1], files[i]] = [files[i], files[i + 1]]; drawFiles(); } });
    $$('[data-sort]', fl).forEach(b => b.onclick = () => { files.sort((a, b2) => a.name.localeCompare(b2.name, undefined, { numeric: true })); if (b.dataset.sort === 'za') files.reverse(); drawFiles(); });

    let dragI = null;
    $$('.file', fl).forEach(r => {
      r.ondragstart = () => { dragI = +r.dataset.i; r.style.opacity = 0.4; };
      r.ondragend = () => r.style.opacity = '';
      r.ondragover = e => e.preventDefault();
      r.ondrop = e => {
        e.preventDefault();
        const j = +r.dataset.i;
        if (dragI == null || dragI === j) return;
        const [m] = files.splice(dragI, 1);
        files.splice(j, 0, m);
        dragI = null;
        drawFiles();
      };
    });

    $$('[data-th]', fl).forEach(async el => {
      const f = files[+el.dataset.th];
      if (!f) return;
      try {
        const c = await PD.thumb(f, 88);
        if (seq !== routeSeq || !el.isConnected) return;
        if (c) { el.textContent = ''; el.append(c); }
      } catch (e) {}
    });

    const dzB = $('#dz b', host);
    if (dzB && files.length && t.multiple) dzB.textContent = 'Add more files';
  }

  const prog = (frac, label) => {
    if (seq !== routeSeq) return;
    const pct = Math.round(Math.min(1, Math.max(0, frac)) * 100);
    const pr = $('#pr', host);
    const pl = $('#pl', host);
    if (pr) {
      pr.classList.remove('hide');
      pr.setAttribute('aria-valuenow', String(pct));
      $('i', pr).style.width = pct + '%';
    }
    if (pl && label) {
      pl.classList.remove('hide');
      pl.textContent = `${label} (${pct}%)`;
    }
  };

  $('#go', host).onclick = async () => {
    const er = $('#er', host);
    er.textContent = '';
    const min = t.min ?? (needFiles ? 1 : 0);
    if (files.length < min) { er.textContent = min > 1 ? `Add at least ${min} files.` : 'Choose a file first.'; return; }
    const b = $('#go', host);
    b.disabled = true;
    const lbl = b.textContent;
    b.textContent = 'Working…';
    $('#res', host).classList.add('hide');
    try {
      prog(0.05, 'Starting');
      let out = await t.run(files, state, { progress: prog, host });
      if (seq !== routeSeq) return;
      if (!Array.isArray(out)) out = out ? [out] : [];
      prog(1, 'Done');
      showResults(out);
    } catch (e) {
      if (seq !== routeSeq) return;
      er.textContent = e && e.message ? e.message : String(e);
      $('#pr', host).classList.add('hide');
      $('#pl', host).classList.add('hide');
    } finally {
      if (seq === routeSeq) { b.disabled = false; b.textContent = lbl; }
    }
  };

  function showResults(out) {
    const r = $('#res', host);
    r.classList.remove('hide');
    if (!out.length) { r.innerHTML = '<p class="mut" style="margin:0">Nothing to download.</p>'; return; }
    const msg = out.msg || '';
    r.innerHTML = `<h3>Ready</h3>${msg ? `<p class="okmsg">${esc(msg)}</p>` : ''}` +
      out.map((o, i) => `<div class="res"><span class="nm"><b>${esc(o.name)}</b><small>${PD.bytes(PD.toBlob(o.data).size)}${o.note ? ' · ' + esc(o.note) : ''}</small></span><button type="button" class="btn" data-dl="${i}">Download</button></div>`).join('') +
      (out.length > 1 ? `<button type="button" class="btn pri" id="dlall">Download all (.zip)</button>` : '');
    $$('[data-dl]', r).forEach(b => b.onclick = () => PD.download(out[+b.dataset.dl].data, out[+b.dataset.dl].name));
    const all = $('#dlall', r);
    if (all) all.onclick = async () => { const z = await PD.zip(out, (t.zipName || t.id) + '-' + PD.today() + '.zip'); PD.download(z.data, z.name); };
    if (out.length === 1 && PD.store.get('autodl', true)) PD.download(out[0].data, out[0].name);
  }
}

/* ---------- boot ---------- */
PD.start = () => {
  setupCmdk();
  $('#q').oninput = () => {
    if (location.hash && PD.get(decodeURIComponent(location.hash.slice(1)))) {
      location.hash = '';
    } else if (PD.redrawHome && $('#list')) {
      PD.redrawHome();
    } else {
      route();
    }
  };
  addEventListener('hashchange', route);
  addEventListener('online', updateOfflinePill);
  addEventListener('offline', updateOfflinePill);
  route();
  updateOfflinePill();

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    let hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => { updateOfflinePill(); if(hadController) PD.toast('Updated version available. Save any work, then reload.'); hadController = true; });
    navigator.serviceWorker.register('sw.js')
      .then(() => navigator.serviceWorker.ready)
      .then(() => updateOfflinePill())
      .catch(() => {});
  }
};
