// Captures crisp 1280x800 Chrome Web Store listing screenshots into docs/store-assets/
'use strict';
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { chromium } = require('@playwright/test');
const buildFixtures = require('../tests/fixtures.js');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'docs', 'store-assets');
const FX = n => path.join(ROOT, 'tests', 'fixtures', n);

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  await buildFixtures();

  const port = 8135;
  const srv = spawn(process.execPath, [path.join(ROOT, 'tests', 'serve.js'), String(port)], { stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 700));
  const b = await chromium.launch();

  try {
    const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();

    // 1. Bright Studio Home
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'networkidle' });
    await page.screenshot({ path: path.join(OUT, '01-studio-home-1280x800.png') });

    // 2. Standalone Merge PDF with live thumbnails
    await page.goto(`http://localhost:${port}/#merge`, { waitUntil: 'networkidle' });
    const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('#dz')]);
    await fc.setFiles([FX('three.pdf'), FX('second.pdf'), FX('table.pdf')]);
    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(OUT, '02-merge-pdf-1280x800.png') });

    // 3. Standalone Redact PDF with live page preview & irreversible notice
    await page.goto(`http://localhost:${port}/#redact`, { waitUntil: 'networkidle' });
    const [fc2] = await Promise.all([page.waitForEvent('filechooser'), page.click('#dz')]);
    await fc2.setFiles([FX('secret.pdf')]);
    await page.waitForTimeout(600);
    await page.fill('#rq', 'alice@example.com');
    await page.click('#rfind');
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT, '03-redact-pdf-1280x800.png') });

    // 4. Markdown Editor with live English + Arabic UTF-8 preview
    await page.goto(`http://localhost:${port}/#md-editor`, { waitUntil: 'networkidle' });
    await page.fill('#src', '# FixMyDoc Studio Report\n\n## تقرير المبيعات — Q4 2026\n\nExport **clean UTF-8 & Arabic PDFs** directly in your browser with zero uploads.\n\n- 100% browser-local & offline-ready\n- مرحبا بكم في FixMyDoc\n- Instant Word, PDF, HTML, and Markdown export\n\n| Region | Revenue | Status |\n| --- | --- | --- |\n| Muscat | 4,711 OMR | Verified |\n| Dubai | 9,240 AED | Verified |\n');
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(OUT, '04-markdown-arabic-1280x800.png') });

    // 5. Code & Data Validator with live validation + tree view
    await page.goto(`http://localhost:${port}/#code-editor`, { waitUntil: 'networkidle' });
    await page.fill('#src', JSON.stringify({
      app: 'FixMyDoc',
      runtime: 'Browser-local & Manifest V3',
      offlineReady: true,
      languages: ['English', 'العربية'],
      tools: 48
    }, null, 2));
    await page.click('#val');
    await page.click('#tree');
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT, '05-code-validator-1280x800.png') });

    await ctx.close();
    console.log('Captured 5 crisp 1280x800 store screenshots in docs/store-assets/');
  } finally {
    await b.close();
    srv.kill();
  }
}

main().catch(err => { console.error(err); process.exit(1); });
