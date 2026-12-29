// Multi-environment ("All Atmospheres") verification matrix for FixMyDoc:
// Desktop (1920x1080, 1366x768), Mobile & Tablet Touch (390x844, 360x800, 768x1024),
// Cross-Browser Engines (Chromium, WebKit, Firefox), 100% Offline SW mode, Slow 3G,
// Arabic/UTF-8 PDF export, Corrupted inputs, and Rapid hash switching.
const { test, expect, chromium, firefox, webkit } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { PDFDocument } = require('@cantoo/pdf-lib');
const pdfjsReady = import('pdfjs-dist/legacy/build/pdf.mjs');

const FX = n => path.join(__dirname, 'fixtures', n);
const BASE_URL = process.env.FIXMYDOC_URL || 'http://localhost:8123';
const WEBKIT_EXEC = process.env.PLAYWRIGHT_WEBKIT_EXECUTABLE || (fs.existsSync('/home/dell/.local/bin/pw-webkit') ? '/home/dell/.local/bin/pw-webkit' : undefined);

function trackErrors(page) {
  const errs = [];
  page.on('pageerror', e => errs.push('pageerror: ' + String(e)));
  page.on('console', m => {
    if (m.type() === 'error') errs.push('console.error: ' + m.text());
  });
  return errs;
}

async function pdfText(buf) {
  const task = (await pdfjsReady).getDocument({
    data: new Uint8Array(buf),
    isEvalSupported: false,
    disableFontFace: true,
    standardFontDataUrl: path.join(__dirname, '../node_modules/pdfjs-dist/standard_fonts') + '/',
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

async function checkNoOverflow(page, label) {
  const m = await page.evaluate(() => ({
    scrollW: document.documentElement.scrollWidth,
    innerW: window.innerWidth
  }));
  expect(m.scrollW, `${label}: horizontal overflow ${m.scrollW} > ${m.innerW}`).toBeLessThanOrEqual(m.innerW + 1);
}

/* 1. Desktop Viewports: 1920x1080 & 1366x768 */
for (const vp of [
  { name: 'Desktop 1920x1080 (Full HD)', width: 1920, height: 1080 },
  { name: 'Desktop 1366x768 (Laptop)', width: 1366, height: 768 }
]) {
  test(`M1 ${vp.name}: bright studio UI, Ctrl+K switcher, aliases, notices, zero overflow`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, acceptDownloads: true });
    const page = await ctx.newPage();
    const errs = trackErrors(page);

    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await expect(page.locator('.brand')).toContainText('FixMyDoc');
    await checkNoOverflow(page, vp.name + ' home');

    // Verify bright studio palette (light background, not dark)
    const bgLuminance = await page.evaluate(() => {
      const bg = getComputedStyle(document.body).backgroundColor;
      const m = bg.match(/\d+/g).map(Number);
      return 0.299 * m[0] + 0.587 * m[1] + 0.114 * m[2];
    });
    expect(bgLuminance).toBeGreaterThan(220);

    // Ctrl+K Quick Tool Switcher
    await page.keyboard.press('Control+k');
    await expect(page.locator('#cmdk')).toBeVisible();
    await page.fill('#cmdk-q', 'redact');
    await page.keyboard.press('Enter');
    await expect(page.locator('.tool-head h1')).toHaveText('Redact PDF');
    await expect(page.locator('.notice-warn')).toContainText('Irreversible redaction');
    await checkNoOverflow(page, vp.name + ' redact');

    // Hash aliases & inline notices
    await page.goto(BASE_URL + '/#editor');
    await expect(page.locator('.tool-head h1')).toHaveText('Edit PDF');

    await page.goto(BASE_URL + '/#word');
    await expect(page.locator('.tool-head h1')).toHaveText('Document editor');
    await expect(page.locator('.notice-info')).toContainText('Browser-saved draft');

    await page.goto(BASE_URL + '/#ocr');
    await expect(page.locator('.notice-ok')).toContainText('Offline-ready OCR');

    expect(errs).toEqual([]);
    await ctx.close();
  });
}

/* 2. Mobile & Tablet Viewports with Touch Emulation */
for (const vp of [
  { name: 'Mobile 390x844 (iPhone 14/15)', width: 390, height: 844 },
  { name: 'Mobile 360x800 (Android)', width: 360, height: 800 },
  { name: 'Tablet 768x1024 (iPad)', width: 768, height: 1024 }
]) {
  test(`M2 ${vp.name} (touch): zero overflow & working tools`, async ({ browser }) => {
    const ctx = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      hasTouch: true,
      isMobile: vp.width < 600,
      acceptDownloads: true
    });
    const page = await ctx.newPage();
    const errs = trackErrors(page);

    for (const hash of ['', '#merge', '#split', '#compress', '#edit', '#redact', '#ocr', '#doc-editor', '#sheet-editor', '#md-editor', '#code-editor', '#scan', '#workflow']) {
      await page.goto(BASE_URL + '/' + hash);
      await page.waitForTimeout(80);
      await checkNoOverflow(page, `${vp.name} ${hash || 'home'}`);
    }

    // Touch tap a quick-launch pill from home
    await page.goto(BASE_URL);
    await page.locator('.ql-pill[href="#merge"]').tap();
    await expect(page.locator('.tool-head h1')).toHaveText('Merge PDF');

    expect(errs).toEqual([]);
    await ctx.close();
  });
}

/* 3. Cross-Browser Engines: Chromium, Firefox, WebKit */
for (const [engName, engine] of [
  ['Chromium', chromium],
  ['Firefox', firefox],
  ['WebKit', webkit]
]) {
  test(`M3 Cross-browser (${engName}): home, Ctrl+K, Merge PDF, Arabic PDF, Code Validator`, async () => {
    const executablePath = engName === 'WebKit' ? WEBKIT_EXEC : engName === 'Chromium' ? process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE : engName === 'Firefox' ? process.env.PLAYWRIGHT_FIREFOX_EXECUTABLE : undefined;
    const launchOpts = executablePath ? { executablePath } : {};
    const b = await engine.launch(launchOpts);
    const ctx = await b.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true });
    const page = await ctx.newPage();
    const errs = trackErrors(page);

    try {
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });
      await expect(page.locator('.brand')).toContainText('FixMyDoc');

      // Merge two PDFs and verify page count
      await page.goto(BASE_URL + '/#merge');
      const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('#dz')]);
      await fc.setFiles([FX('three.pdf'), FX('second.pdf')]);
      const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#go')]);
      const buf = fs.readFileSync(await dl.path());
      expect((await PDFDocument.load(buf)).getPageCount()).toBe(4);

      // Arabic/UTF-8 Markdown -> PDF
      await page.goto(BASE_URL + '/#md2pdf');
      await page.fill('#o-txt', '# فاتورة رقم 4711\n\nمرحبا بالعالم — Hello Café & قهوة');
      const [dl2] = await Promise.all([page.waitForEvent('download'), page.click('#go')]);
      const arBuf = fs.readFileSync(await dl2.path());
      const arTxt = (await pdfText(arBuf)).join(' ');
      expect(arTxt).not.toContain('?');
      expect(arTxt).toContain('4711');
      expect(arTxt).toContain('Hello');
      expect(/[\u0600-\u06FF]/.test(arTxt)).toBe(true);

      // Live JSON validation in Code Editor
      await page.goto(BASE_URL + '/#code-editor');
      await page.fill('#src', '{"bad": }');
      await expect(page.locator('#msg')).toContainText(/JSON error/);

      expect(errs).toEqual([]);
    } finally {
      await ctx.close();
      await b.close();
    }
  });
}

/* 4A. Network & 100% Offline Service Worker Mode */
test('M4A 100% Offline Mode: SW cache, hard reload, standalone navigation & PDF processing with zero network', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true, serviceWorkers: 'allow' });
  const page = await ctx.newPage();
  const errs = trackErrors(page);

  // First-visit online load & wait until SW controls the page and caches core assets
  await page.goto(BASE_URL, { waitUntil: 'networkidle' });
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  // Reload once so SW is active controller
  await page.reload({ waitUntil: 'networkidle' });
  const swReady = await page.evaluate(async () => {
    const keys = await caches.keys();
    const hasCtrl = !!navigator.serviceWorker.controller;
    return { keys, hasCtrl };
  });
  expect(swReady.hasCtrl).toBe(true);
  expect(swReady.keys.some(k => k.startsWith('fixmydoc-'))).toBe(true);
  await expect(page.locator('#offline-label')).toHaveText('Offline ready');

  // Switch to 100% OFFLINE mode
  await ctx.setOffline(true);

  // Hard reload while completely offline
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('.brand')).toContainText('FixMyDoc');
  await expect(page.locator('#offline-label')).toHaveText('Offline mode');

  // Navigate between standalone tools offline & run Merge PDF + Arabic PDF offline
  await page.goto(BASE_URL + '/#merge', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.tool-head h1')).toHaveText('Merge PDF');
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('#dz')]);
  await fc.setFiles([FX('three.pdf'), FX('second.pdf')]);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#go')]);
  expect((await PDFDocument.load(fs.readFileSync(await dl.path()))).getPageCount()).toBe(4);

  // Arabic/UTF-8 PDF offline (verifies DejaVuSans.ttf & fontkit were precached by SW!)
  await page.goto(BASE_URL + '/#md2pdf', { waitUntil: 'domcontentloaded' });
  await page.fill('#o-txt', '# تقرير أوفلاين\n\nمرحبا من وضع عدم الاتصال 2026');
  const [dl2] = await Promise.all([page.waitForEvent('download'), page.click('#go')]);
  const arTxt = (await pdfText(fs.readFileSync(await dl2.path()))).join(' ');
  expect(arTxt).not.toContain('?');
  expect(/[\u0600-\u06FF]/.test(arTxt)).toBe(true);

  expect(errs).toEqual([]);
  await ctx.close();
});

/* 4B. Slow 3G Throttling */
test('M4B Slow 3G Throttling: clean load, progress indicator, no UI freeze', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errs = trackErrors(page);
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 400,
    downloadThroughput: (500 * 1024) / 8, // Standard Chrome DevTools Slow 3G (500 kbps, 400ms RTT)
    uploadThroughput: (500 * 1024) / 8
  });

  await page.goto(BASE_URL + '/#merge', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await expect(page.locator('.tool-head h1')).toHaveText('Merge PDF', { timeout: 30000 });
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('#dz')]);
  await fc.setFiles([FX('ten.pdf'), FX('three.pdf')]);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#go')]);
  await expect(page.locator('#pr')).toBeVisible();
  await expect(page.locator('#pl')).toContainText('Done');
  expect((await PDFDocument.load(fs.readFileSync(await dl.path()))).getPageCount()).toBe(13);

  expect(errs).toEqual([]);
  await ctx.close();
});

/* 5. Edge-Case Inputs & Stress Conditions: Corrupted files, Arabic/UTF-8 across tools, Rapid hash switching */
test('M5 Edge cases: corrupted files, Arabic/UTF-8 across PDF tools, rapid hash switching', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errs = trackErrors(page);

  // Create synthetic corrupted fixtures in memory/tmp
  const badPdf = path.join(__dirname, 'fixtures', 'corrupt.pdf');
  fs.writeFileSync(badPdf, Buffer.from('NOT_A_REAL_PDF_GARBAGE_BYTES_1234567890'));
  const badDocx = path.join(__dirname, 'fixtures', 'corrupt.docx');
  fs.writeFileSync(badDocx, Buffer.from('NOT_A_ZIP_OR_DOCX'));

  // Corrupted PDF in Merge -> graceful error banner, zero uncaught pageerror
  await page.goto(BASE_URL + '/#merge');
  let [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('#dz')]);
  await fc.setFiles([badPdf, FX('three.pdf')]);
  await page.click('#go');
  await expect(page.locator('#er')).toContainText(/not a readable PDF|Repair PDF/i);

  // Corrupted PDF in Repair -> graceful error
  await page.goto(BASE_URL + '/#repair');
  [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('#dz')]);
  await fc.setFiles([badPdf]);
  await page.click('#go');
  await expect(page.locator('#er')).toContainText(/too damaged|could not/i);

  // Corrupted DOCX in Word to PDF -> graceful error
  await page.goto(BASE_URL + '/#word2pdf');
  [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('#dz')]);
  await fc.setFiles([badDocx]);
  await page.click('#go');
  await expect(page.locator('#er')).not.toBeEmpty();

  // Arabic/UTF-8 in Document Editor -> PDF
  await page.goto(BASE_URL + '/#doc-editor');
  await page.evaluate(() => {
    document.querySelector('#doc').innerHTML = '<h1>تقرير المبيعات 2026</h1><p>مرحبا بكم في FixMyDoc — Café &amp; قهوة عربية</p>';
  });
  await page.click('#fmt [data-f="pdf"]');
  const [dlDoc] = await Promise.all([page.waitForEvent('download'), page.click('#save')]);
  const docTxt = (await pdfText(fs.readFileSync(await dlDoc.path()))).join(' ');
  expect(docTxt).not.toContain('?');
  expect(docTxt).toContain('2026');
  expect(docTxt).toContain('FixMyDoc');
  expect(/[\u0600-\u06FF]/.test(docTxt)).toBe(true);

  // Arabic/UTF-8 in Watermark PDF
  await page.goto(BASE_URL + '/#watermark');
  [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('#dz')]);
  await fc.setFiles([FX('three.pdf')]);
  await page.fill('#o-text', 'سري للغاية');
  const [dlWm] = await Promise.all([page.waitForEvent('download'), page.click('#go')]);
  const wmTxt = (await pdfText(fs.readFileSync(await dlWm.path()))).join(' ');
  expect(wmTxt).not.toContain('?');
  expect(/[\u0600-\u06FF]/.test(wmTxt)).toBe(true);

  // Rapid tool switching via URL hashes (20 rapid transitions)
  const hashes = ['merge', 'split', 'compress', 'edit', 'redact', 'protect', 'unlock', 'ocr', 'doc-editor', 'sheet-editor', 'md-editor', 'code-editor', 'scan', 'workflow', 'compare', 'summary', 'word2pdf', 'pdf2excel', 'editor', 'merge'];
  await page.evaluate(list => {
    for (const h of list) location.hash = '#' + h;
  }, hashes);
  await page.waitForTimeout(250);
  await expect(page.locator('.tool-head h1')).toHaveText('Merge PDF');

  expect(errs).toEqual([]);
  await ctx.close();
});
