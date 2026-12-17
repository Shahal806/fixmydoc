// Builds clean Manifest V3 Chrome Web Store package -> dist/unpacked/ & dist/fixmydoc-cws.zip
'use strict';
const fs = require('fs');
const path = require('path');
const JSZip = require('jszip');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const UNPACKED = path.join(DIST, 'unpacked');
const ZIP_OUT = path.join(DIST, 'fixmydoc-cws.zip');

const PROD_ENTRIES = [
  'manifest.json',
  'extension-bg.js',
  'index.html',
  'css',
  'js',
  'icons',
  'vendor',
  'LICENSE',
  'THIRD_PARTY_NOTICES.md'
];

function copyRecursive(src, dst) {
  const st = fs.statSync(src);
  if (st.isDirectory()) {
    fs.mkdirSync(dst, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      if (entry === '.DS_Store') continue;
      copyRecursive(path.join(src, entry), path.join(dst, entry));
    }
  } else {
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
  }
}

function auditCsp(dir) {
  const issues = [];
  const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');

  // 1. Check inline <script> tags
  const scriptTags = html.match(/<script\b[^>]*>[\s\S]*?<\/script>/gi) || [];
  for (const tag of scriptTags) {
    const hasSrc = /\bsrc\s*=/i.test(tag);
    const body = tag.replace(/^<script\b[^>]*>/i, '').replace(/<\/script>$/i, '').trim();
    if (!hasSrc || body.length > 0) issues.push('Inline <script> tag found in index.html: ' + tag.slice(0, 80));
    if (/\bsrc\s*=\s*["']https?:/i.test(tag)) issues.push('Remote <script src> found in index.html: ' + tag.slice(0, 80));
  }

  // 2. Check inline event handlers in index.html
  if (/\son[a-z]+\s*=/i.test(html)) issues.push('Inline event handler attribute found in index.html');

  // 3. Check app JS files for eval(), new Function(), or external script fetches
  const jsFiles = [];
  const walk = d => {
    for (const e of fs.readdirSync(d)) {
      const p = path.join(d, e);
      if (fs.statSync(p).isDirectory()) walk(p);
      else if (/\.(js|mjs)$/.test(e)) jsFiles.push(p);
    }
  };
  walk(path.join(dir, 'js'));
  jsFiles.push(path.join(dir, 'extension-bg.js'));

  for (const f of jsFiles) {
    const s = fs.readFileSync(f, 'utf8');
    const rel = path.relative(dir, f);
    if (/\beval\s*\(/.test(s)) issues.push(`eval() found in ${rel}`);
    if (/\bnew\s+Function\s*\(/.test(s)) issues.push(`new Function() found in ${rel}`);
    if (/cdn\.jsdelivr|unpkg\.com|cdnjs\.cloudflare|fonts\.googleapis/.test(s)) issues.push(`Remote CDN reference in ${rel}`);
  }

  // 4. Verify manifest.json validity
  const mf = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  if (mf.manifest_version !== 3) issues.push('manifest_version must be 3');
  if (!mf.icons || !mf.icons['128'] || !fs.existsSync(path.join(dir, mf.icons['128']))) {
    issues.push('Missing 128x128 PNG icon referenced in manifest.json');
  }
  if ((mf.permissions || []).length > 0) issues.push('Expected minimal (empty) permissions array');

  return issues;
}

async function addDirToZip(zip, dir, base = '') {
  for (const entry of fs.readdirSync(dir).sort()) {
    const full = path.join(dir, entry);
    const rel = base ? `${base}/${entry}` : entry;
    if (fs.statSync(full).isDirectory()) {
      await addDirToZip(zip, full, rel);
    } else {
      zip.file(rel, fs.readFileSync(full));
    }
  }
}

async function main() {
  fs.rmSync(DIST, { recursive: true, force: true });
  fs.mkdirSync(UNPACKED, { recursive: true });

  for (const entry of PROD_ENTRIES) {
    const src = path.join(ROOT, entry);
    if (!fs.existsSync(src)) throw new Error('Missing production entry: ' + entry);
    copyRecursive(src, path.join(UNPACKED, entry));
  }

  // Remove PWA webmanifest link in the extension build (MV3 uses manifest.json)
  const extHtmlPath = path.join(UNPACKED, 'index.html');
  const extHtml = fs.readFileSync(extHtmlPath, 'utf8').replace(/\s*<link rel="manifest" href="manifest\.webmanifest">\s*/i, '\n');
  fs.writeFileSync(extHtmlPath, extHtml);

  const issues = auditCsp(UNPACKED);
  if (issues.length) {
    console.error('CSP / MV3 audit FAILED:\n - ' + issues.join('\n - '));
    process.exit(1);
  }
  console.log('CSP & Manifest V3 static audit passed (0 issues)');

  const zip = new JSZip();
  await addDirToZip(zip, UNPACKED);
  const buf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 9 } });
  fs.writeFileSync(ZIP_OUT, buf);
  console.log(`Built ${path.relative(ROOT, ZIP_OUT)} (${(buf.length / 1048576).toFixed(2)} MB)`);
}

main().catch(err => { console.error(err); process.exit(1); });
