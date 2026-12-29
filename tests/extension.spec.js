// Unpacked Manifest V3 Chrome Extension verification across Desktop, Mobile, and 100% Offline mode
// Checks zero CSP violations, zero console/page errors, working downloads, and real PDF/Office/OCR tools.
const { test, expect, chromium } = require('@playwright/test');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { PDFDocument } = require('@cantoo/pdf-lib');
const JSZip = require('jszip');
const XLSX = require('xlsx');
const mammoth = require('mammoth');
const pdfjsReady = import('pdfjs-dist/legacy/build/pdf.mjs');

const ROOT = path.resolve(__dirname, '..');
const EXT_DIR = path.join(ROOT, 'dist', 'unpacked');
const FX = n => path.join(__dirname, 'fixtures', n);

async function pdfText(buf) {
  const task = (await pdfjsReady).getDocument({
    data: new Uint8Array(buf),
    isEvalSupported: false,
    disableFontFace: true,
    standardFontDataUrl: path.join(ROOT, 'node_modules/pdfjs-dist/standard_fonts') + '/',
    verbosity: 0
  });
  const d = await task.promise;
  const out = [];
  for (let i = 1; i <= d.numPages; i++) {
    const tc = await (await d.getPage(i)).getTextContent();
    out.push(tc.items.map(x => x.str).join(' '));
  }
  await task.destroy();
  return out;
}

async function launchExtension(viewport = { width: 1366, height: 768 }) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fixmydoc-ext-'));
  const ctx = await chromium.launchPersistentContext(userDataDir, {
    headless: false,
    channel: undefined,
    ...(process.env.PLAYWRIGHT_EXTENSION_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_EXTENSION_EXECUTABLE } : {}),
    viewport,
    acceptDownloads: true,
    args: [
      '--headless=new',
      `--disable-extensions-except=${EXT_DIR}`,
      `--load-extension=${EXT_DIR}`,
      '--no-sandbox'
    ]
  });
  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
  const extId = sw.url().split('/')[2];
  return { ctx, extId, userDataDir, baseUrl: `chrome-extension://${extId}/index.html` };
}

test('EXT1 Unpacked MV3 Extension (Desktop + 100% Offline): zero CSP/console errors, Merge, Split ZIP, Arabic PDF, Word/Excel, OCR', async () => {
  test.setTimeout(180000);
  expect(fs.existsSync(path.join(EXT_DIR, 'manifest.json')), 'Run npm run build:cws first').toBe(true);

  const { ctx, baseUrl, userDataDir } = await launchExtension({ width: 1366, height: 768 });
  const page = await ctx.newPage();
  const errs = [];
  const cspViolations = [];

  await page.addInitScript(() => {
    window.__csp = [];
    document.addEventListener('securitypolicyviolation', e => {
      window.__csp.push(`${e.violatedDirective}: ${e.blockedURI || e.sourceFile || 'inline'}`);
    });
  });
  page.on('pageerror', e => errs.push('pageerror: ' + String(e)));
  page.on('console', m => {
    if (m.type() === 'error') errs.push('console.error: ' + m.text());
  });

  try {
    // 100% Offline mode inside extension runtime
    await ctx.setOffline(true);

    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    await expect(page.locator('.brand')).toContainText('FixMyDoc');
    await expect(page.locator('#offline-label')).toHaveText('Offline ready');

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
    expect(overflow).toBe(true);

    // 1. Merge PDF
    await page.goto(baseUrl + '#merge');
    let [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('#dz')]);
    await fc.setFiles([FX('three.pdf'), FX('second.pdf')]);
    let [dl] = await Promise.all([page.waitForEvent('download'), page.click('#go')]);
    expect((await PDFDocument.load(fs.readFileSync(await dl.path()))).getPageCount()).toBe(4);

    // 2. Split PDF -> ZIP download (exercises JSZip under strict MV3 CSP)
    await page.goto(baseUrl + '#split');
    [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('#dz')]);
    await fc.setFiles([FX('three.pdf')]);
    await page.click('[data-opt="mode"] button[data-v="each"]');
    await page.click('#go');
    await page.locator('#dlall').waitFor({ timeout: 30000 });
    [dl] = await Promise.all([page.waitForEvent('download'), page.click('#dlall')]);
    const zip = await JSZip.loadAsync(fs.readFileSync(await dl.path()));
    expect(Object.keys(zip.files).length).toBe(3);

    // 3. Arabic & UTF-8 Markdown -> PDF (exercises marked + fontkit + DejaVuSans.ttf offline)
    await page.goto(baseUrl + '#md2pdf');
    await page.fill('#o-txt', '# إضافة FixMyDoc\n\nمرحبا بكم — Invoice 4711 Café');
    [dl] = await Promise.all([page.waitForEvent('download'), page.click('#go')]);
    const arTxt = (await pdfText(fs.readFileSync(await dl.path()))).join(' ');
    expect(arTxt).not.toContain('?');
    expect(arTxt).toContain('4711');
    expect(/[\u0600-\u06FF]/.test(arTxt)).toBe(true);

    // 4. Word to PDF (exercises mammoth under strict MV3 CSP)
    await page.goto(baseUrl + '#word2pdf');
    [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('#dz')]);
    await fc.setFiles([FX('report.docx')]);
    [dl] = await Promise.all([page.waitForEvent('download'), page.click('#go')]);
    const wTxt = (await pdfText(fs.readFileSync(await dl.path()))).join(' ');
    expect(wTxt).toContain('Quarterly Report');

    // 5. Spreadsheet Editor -> XLSX (exercises SheetJS under strict MV3 CSP)
    await page.goto(baseUrl + '#sheet-editor');
    await page.locator('[data-r="0"][data-c="0"]').fill('10');
    await page.locator('[data-r="0"][data-c="0"]').press('Enter');
    await page.locator('[data-r="1"][data-c="0"]').fill('=A1*3');
    await page.locator('[data-r="1"][data-c="0"]').press('Enter');
    [dl] = await Promise.all([page.waitForEvent('download'), page.click('#save')]);
    const wb = XLSX.read(fs.readFileSync(await dl.path()));
    expect(wb.Sheets.Sheet1.A2.v).toBe(30);

    // 6. Document Editor -> DOCX (exercises docx.iife.js under strict MV3 CSP)
    await page.goto(baseUrl + '#doc-editor');
    await page.evaluate(() => { document.querySelector('#doc').innerHTML = '<h1>Extension Doc</h1><p>Saved offline.</p>'; });
    [dl] = await Promise.all([page.waitForEvent('download'), page.click('#save')]);
    const { value: docxText } = await mammoth.extractRawText({ buffer: fs.readFileSync(await dl.path()) });
    expect(docxText).toContain('Extension Doc');

    // 7. Offline OCR (exercises Tesseract WASM worker under MV3 'wasm-unsafe-eval' CSP)
    await page.goto(baseUrl + '#ocr');
    [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('#dz')]);
    await fc.setFiles([FX('ocr.png')]);
    await page.click('#go');
    await page.locator('#dlall').waitFor({ timeout: 120000 });
    [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-dl="0"]')]);
    const ocrTxt = (await pdfText(fs.readFileSync(await dl.path()))).join(' ');
    expect(ocrTxt).toContain('INVOICE');
    expect(ocrTxt).toContain('4711');

    cspViolations.push(...(await page.evaluate(() => window.__csp || [])));
    expect(cspViolations).toEqual([]);
    expect(errs).toEqual([]);
  } finally {
    await ctx.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
});

test('EXT2 Unpacked MV3 Extension (Mobile 390x844 + Offline): zero overflow, zero CSP/console errors', async () => {
  const { ctx, baseUrl, userDataDir } = await launchExtension({ width: 390, height: 844 });
  const page = await ctx.newPage();
  const errs = [];

  await page.addInitScript(() => {
    window.__csp = [];
    document.addEventListener('securitypolicyviolation', e => {
      window.__csp.push(`${e.violatedDirective}: ${e.blockedURI || 'inline'}`);
    });
  });
  page.on('pageerror', e => errs.push('pageerror: ' + String(e)));
  page.on('console', m => {
    if (m.type() === 'error') errs.push('console.error: ' + m.text());
  });

  try {
    await ctx.setOffline(true);
    for (const hash of ['', '#merge', '#redact', '#ocr', '#doc-editor', '#code-editor']) {
      await page.goto(baseUrl + hash);
      await page.waitForTimeout(100);
      const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
      expect(m.sw, `Mobile extension ${hash}: ${m.sw} > ${m.iw}`).toBeLessThanOrEqual(m.iw + 1);
    }
    expect(await page.evaluate(() => window.__csp || [])).toEqual([]);
    expect(errs).toEqual([]);
  } finally {
    await ctx.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
});
