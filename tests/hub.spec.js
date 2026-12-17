// End-to-end tests: every check opens the real app, uses the real UI, and inspects the real output file.
const { test, expect } = require('@playwright/test');
const fs = require('fs'), path = require('path');
const { PDFDocument } = require('@cantoo/pdf-lib');
const JSZip = require('jszip'), XLSX = require('xlsx'), mammoth = require('mammoth');
const pdfjsReady = import('pdfjs-dist/legacy/build/pdf.mjs');

const FX = n => path.join(__dirname, 'fixtures', n);
const errorsOf = page => { const e = []; page.on('pageerror', x => e.push(String(x))); page.on('console', m => { if (m.type() === 'error') e.push(m.text()); }); return e; };
async function open(page, id) { await page.goto('/#' + id); await expect(page.locator('.tool-head h1')).toBeVisible(); }
async function choose(page, files, sel = '#dz') { const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click(sel)]); await fc.setFiles([].concat(files).map(FX)); }
async function run(page, btn = '#go') { const [d] = await Promise.all([page.waitForEvent('download', { timeout: 110000 }), page.click(btn)]); const p = await d.path(); return { path: p, name: d.suggestedFilename(), buf: fs.readFileSync(p) }; }
async function runZip(page, btn = '#go') { await page.click(btn); await page.locator('#dlall, #za').first().waitFor({ timeout: 110000 }); const [d] = await Promise.all([page.waitForEvent('download'), page.locator('#dlall, #za').first().click()]); return JSZip.loadAsync(fs.readFileSync(await d.path())); }
const seg = (page, opt, v) => page.click(`[data-opt="${opt}"] button[data-v="${v}"]`);
async function pdfText(buf, password) { const task = (await pdfjsReady).getDocument({ data: new Uint8Array(buf), password, isEvalSupported: false, disableFontFace: true, standardFontDataUrl: path.join(__dirname, '../node_modules/pdfjs-dist/standard_fonts') + '/', verbosity: 0 }); const d = await task.promise; const out = []; for (let i = 1; i <= d.numPages; i++) { const tc = await (await d.getPage(i)).getTextContent(); out.push(tc.items.map(x => x.str).join(' ')); } await task.destroy(); return out; }
const pages = async buf => (await PDFDocument.load(buf)).getPageCount();

test('01 home lists every tool, groups and search work, no errors', async ({ page }) => {
  const errs = errorsOf(page); await page.goto('/');
  const n = await page.evaluate(() => PD.visible().length); expect(n).toBeGreaterThanOrEqual(45);
  await expect(page.locator('.tile')).toHaveCount(n);
  await page.fill('#q', 'redact'); await expect(page.locator('.tile')).toHaveCount(1); await expect(page.locator('.tile b')).toHaveText('Redact PDF');
  await page.fill('#q', ''); await page.click('.chip[data-c="security"]'); await expect(page.locator('.tile')).toHaveCount(await page.evaluate(() => PD.tools.filter(t => t.cat === 'security').length));
  expect(errs).toEqual([]);
});

test('02 every tool page opens cleanly', async ({ page }) => {
  const errs = errorsOf(page); await page.goto('/');
  const ids = await page.evaluate(() => PD.visible().map(t => t.id));
  for (const id of ids) { await page.goto('/#' + id); await expect(page.locator('.tool-head h1'), id).toBeVisible(); }
  expect(errs).toEqual([]);
});

test('03 merge keeps every page in the chosen order', async ({ page }) => {
  await open(page, 'merge'); await choose(page, ['three.pdf', 'second.pdf']);
  await page.click('[data-dn="0"]'); // put second.pdf first
  const r = await run(page); const t = await pdfText(r.buf);
  expect(t.length).toBe(4); expect(t[0]).toContain('Second file page'); expect(t[3]).toContain('Page three charlie');
});

test('04 split by ranges and by every page', async ({ page }) => {
  await open(page, 'split'); await choose(page, 'ten.pdf'); await page.fill('#o-ranges', '1-3, 4, 5-end');
  let z = await runZip(page); let names = Object.keys(z.files).sort(); expect(names.length).toBe(3);
  const counts = await Promise.all(names.map(async n => pages(await z.file(n).async('uint8array')))); expect(counts.sort((a, b) => a - b)).toEqual([1, 3, 6]);
  await seg(page, 'mode', 'each'); z = await runZip(page); expect(Object.keys(z.files).length).toBe(10);
  await seg(page, 'mode', 'ranges'); await page.fill('#o-ranges', '11'); await page.click('#go'); await expect(page.locator('#er')).toContainText('does not exist');
});

test('05 rotate only even pages', async ({ page }) => {
  await open(page, 'rotate'); await choose(page, 'ten.pdf'); await seg(page, 'which', 'even');
  const d = await PDFDocument.load((await run(page)).buf); const rot = d.getPages().map(p => p.getRotation().angle);
  expect(rot).toEqual([0, 90, 0, 90, 0, 90, 0, 90, 0, 90]);
});

test('06 organize: delete a page and reverse the order', async ({ page }) => {
  await open(page, 'organize'); await choose(page, 'three.pdf'); await expect(page.locator('.pg')).toHaveCount(3);
  await page.locator('.pg[data-i="1"]').click({ position: { x: 20, y: 60 } }); await page.click('#dl'); await expect(page.locator('.pg')).toHaveCount(2);
  await page.click('#rv'); await page.click('#rr');
  const r = await run(page); const t = await pdfText(r.buf); expect(t[0]).toContain('charlie'); expect(t[1]).toContain('alpha');
  const d = await PDFDocument.load(r.buf); expect(d.getPages().map(p => p.getRotation().angle)).toEqual([90, 90]);
});

test('07 remove pages typed as a range', async ({ page }) => {
  await open(page, 'remove-pages'); await choose(page, 'ten.pdf'); await expect(page.locator('.pg')).toHaveCount(10);
  await page.fill('#rg', '2-9'); const t = await pdfText((await run(page)).buf); expect(t).toEqual(['Sheet 1', 'Sheet 10']);
});

test('08 extract chosen pages into separate files', async ({ page }) => {
  await open(page, 'extract-pages'); await choose(page, 'three.pdf'); await page.fill('#rg', '1, 3'); await page.check('#sep');
  const z = await runZip(page); const names = Object.keys(z.files).sort(); expect(names.length).toBe(2);
  expect((await pdfText(await z.file(names[1]).async('uint8array')))[0]).toContain('charlie');
});

test('09 pages per sheet (4-up) builds 3 sheets from 10 pages', async ({ page }) => {
  await open(page, 'nup'); await choose(page, 'ten.pdf'); await seg(page, 'n', '4');
  const r = await run(page); expect(await pages(r.buf)).toBe(3); const t = await pdfText(r.buf); expect(t[0]).toContain('Sheet 4'); expect(t[2]).toContain('Sheet 10');
});

test('10 compress: lossless keeps text, strong shrinks a heavy file', async ({ page }) => {
  await open(page, 'compress'); await choose(page, 'three.pdf'); let r = await run(page); expect((await pdfText(r.buf))[1]).toContain('bravo');
  await page.click('[data-rm="0"]'); await choose(page, 'heavy.pdf'); await seg(page, 'lvl', 'strong'); r = await run(page);
  expect(r.buf.length).toBeLessThan(fs.statSync(FX('heavy.pdf')).size * 0.6); expect(await pages(r.buf)).toBe(3);
});

test('11 repair recovers a PDF with a broken cross-reference table', async ({ page }) => {
  await open(page, 'repair'); await choose(page, 'damaged.pdf'); const r = await run(page);
  expect((await pdfText(r.buf))[0]).toContain('Rescued text page');
});

test('12 grayscale and PDF/A conversion', async ({ page }) => {
  await open(page, 'grayscale'); await choose(page, 'image.pdf'); let r = await run(page); expect(await pages(r.buf)).toBe(1);
  await open(page, 'pdfa'); await choose(page, 'three.pdf'); r = await run(page); const s = r.buf.toString('latin1');
  expect(s).toMatch(/pdfaid:part[^0-9]*2/); expect(s).toContain('OutputIntent'); expect((await pdfText(r.buf))[0]).toContain('alpha');
});

test('13 images to PDF, one page per image', async ({ page }) => {
  await open(page, 'img2pdf'); await choose(page, ['small.png', 'scan.jpg']); await seg(page, 'size', 'a4');
  const d = await PDFDocument.load((await run(page)).buf); expect(d.getPageCount()).toBe(2); expect(Math.round(d.getPage(0).getWidth())).toBe(842); // landscape A4 for wide image
});

test('14 Word to PDF keeps headings, bold text, lists and tables', async ({ page }) => {
  await open(page, 'word2pdf'); await choose(page, 'report.docx'); const t = (await pdfText((await run(page)).buf)).join(' ');
  for (const w of ['Quarterly Report', 'Revenue grew', 'strongly', 'First point', 'Region', 'North', '120']) expect(t).toContain(w);
});

test('15 Excel to PDF prints the sheet as a table', async ({ page }) => {
  await open(page, 'excel2pdf'); await choose(page, 'sales.xlsx'); const t = (await pdfText((await run(page)).buf)).join(' ');
  for (const w of ['Name', 'Amount', 'Alpha', 'Beta', '32']) expect(t).toContain(w);
});

test('16 Markdown and HTML to PDF from pasted text', async ({ page }) => {
  await open(page, 'md2pdf'); await page.fill('#o-txt', '# Big Title\n\nSome **bold** words.\n\n- item one\n- item two\n\n| A | B |\n| - | - |\n| 1 | 2 |');
  let t = (await pdfText((await run(page)).buf)).join(' '); for (const w of ['Big Title', 'bold', 'item two']) expect(t).toContain(w);
  await open(page, 'html2pdf'); await page.fill('#o-html', '<h1>Web Page</h1><p>Hello <b>there</b></p><table><tr><th>K</th></tr><tr><td>V9</td></tr></table>');
  t = (await pdfText((await run(page)).buf)).join(' '); for (const w of ['Web Page', 'Hello', 'V9']) expect(t).toContain(w);
});

test('17 PowerPoint to PDF keeps slide text', async ({ page }) => {
  await open(page, 'ppt2pdf'); await choose(page, 'deck.pptx'); const r = await run(page); const t = await pdfText(r.buf);
  expect(t.length).toBe(1); expect(t[0]).toContain('Hello Slides'); expect(t[0]).toContain('Point two');
});

test('18 PDF to PNG images at 150 dpi', async ({ page }) => {
  await open(page, 'pdf2img'); await choose(page, 'three.pdf'); await seg(page, 'fmt', 'png');
  const z = await runZip(page); const names = Object.keys(z.files); expect(names.length).toBe(3);
  const png = await z.file(names[0]).async('nodebuffer'); expect(png.readUInt32BE(16)).toBe(1240); expect(png.readUInt32BE(20)).toBe(1754);
});

test('19 PDF to Word produces an editable DOCX with the text', async ({ page }) => {
  await open(page, 'pdf2word'); await choose(page, 'three.pdf'); const r = await run(page); expect(r.name).toMatch(/\.docx$/);
  const { value } = await mammoth.extractRawText({ buffer: r.buf }); for (const w of ['alpha', 'bravo', 'charlie']) expect(value).toContain(w);
});

test('20 PDF to Excel puts table cells into columns as numbers', async ({ page }) => {
  await open(page, 'pdf2excel'); await choose(page, 'table.pdf'); const r = await run(page);
  const ws = XLSX.read(r.buf).Sheets['Page 1']; const rows = XLSX.utils.sheet_to_json(ws, { header: 1 });
  expect(rows[0]).toEqual(['Item', 'Qty', 'Price']); expect(rows[1]).toEqual(['Apples', 12, 3.5]); expect(rows[3]).toEqual(['Plums', 30, 1.1]);
});

test('21 PDF to PowerPoint makes one slide per page', async ({ page }) => {
  await open(page, 'pdf2ppt'); await choose(page, 'three.pdf'); const z = await JSZip.loadAsync((await run(page)).buf);
  expect(Object.keys(z.files).filter(n => /^ppt\/slides\/slide\d+\.xml$/.test(n)).length).toBe(3);
  expect(await z.file('ppt/presentation.xml').async('string')).toContain('sldId id="258"');
});

test('22 PDF to text and to Markdown', async ({ page }) => {
  await open(page, 'pdf2text'); await choose(page, 'three.pdf'); let s = (await run(page)).buf.toString();
  expect(s).toMatch(/--- Page 1 ---\nPage one alpha/); expect(s).toContain('Page three charlie');
  await open(page, 'pdf2md'); await choose(page, 'table.pdf'); s = (await run(page)).buf.toString();
  expect(s).toContain('| Item | Qty | Price |'); expect(s).toContain('| Pears | 7 | 4.25 |');
});

test('23 extract embedded images', async ({ page }) => {
  await open(page, 'extract-images'); await choose(page, 'image.pdf'); const r = await run(page);
  expect(r.name).toMatch(/\.png$/); expect(r.buf.readUInt32BE(16)).toBe(400);
  await open(page, 'extract-images'); await choose(page, 'three.pdf'); await page.click('#go'); await expect(page.locator('#er')).toContainText('No embedded images');
});

test('24 edit: typed text is written into the PDF', async ({ page }) => {
  await open(page, 'edit'); await choose(page, 'three.pdf'); await page.click('[data-m="text"]');
  const ov = page.locator('#eov'); await ov.click({ position: { x: 120, y: 300 } });
  await page.locator('#stg textarea').fill('Approved by QA'); await page.click('#epi'); // blur saves the text
  await page.click('[data-m="white"]'); const b = await ov.boundingBox(); await page.mouse.move(b.x + 50, b.y + 500); await page.mouse.down(); await page.mouse.move(b.x + 250, b.y + 560); await page.mouse.up();
  const r = await run(page); const t = await pdfText(r.buf); expect(t[0]).toContain('Approved by QA'); expect(t[1]).toContain('bravo');
});

test('25 sign: drawn signature lands on every page', async ({ page }) => {
  await open(page, 'sign'); await choose(page, 'three.pdf');
  const pad = await page.locator('#spc').boundingBox(); await page.mouse.move(pad.x + 20, pad.y + 40); await page.mouse.down(); for (let i = 1; i < 12; i++) await page.mouse.move(pad.x + 20 + i * 20, pad.y + 40 + (i % 2) * 30); await page.mouse.up();
  await page.click('#spuse'); await page.locator('#eov').click({ position: { x: 300, y: 600 } }); await page.check('#every');
  const r = await run(page); const d = await PDFDocument.load(r.buf);
  d.getPages().forEach(p => { const xo = p.node.Resources().lookup(require('@cantoo/pdf-lib').PDFName.of('XObject')); expect(xo && xo.keys().length).toBeGreaterThan(0); });
});

test('26 redact destroys matched text but leaves other pages searchable', async ({ page }) => {
  await open(page, 'redact'); await choose(page, 'secret.pdf'); await page.fill('#rq', 'alice@example.com'); await page.click('#rfind');
  await expect(page.locator('#rinfo')).toContainText('1 match'); const t = await pdfText((await run(page)).buf);
  expect(t[0]).not.toContain('alice'); expect(t[1]).toContain('Public text only');
});

test('27 page numbers and watermark', async ({ page }) => {
  await open(page, 'page-numbers'); await choose(page, 'three.pdf'); await page.selectOption('#o-fmt', 'Page {n} of {total}');
  let t = await pdfText((await run(page)).buf); expect(t[1]).toContain('Page 2 of 3');
  await open(page, 'watermark'); await choose(page, 'three.pdf'); await page.fill('#o-text', 'TOPSECRET'); await seg(page, 'layout', 'tile');
  t = await pdfText((await run(page)).buf); t.forEach(p => expect(p).toContain('TOPSECRET'));
});

test('28 protect, wrong password, unlock and locked-file handling', async ({ page }) => {
  await open(page, 'protect'); await choose(page, 'three.pdf'); await page.fill('#o-pw', 'abc12'); await page.fill('#o-pw2', 'abc99'); await page.click('#go'); await expect(page.locator('#er')).toContainText('do not match');
  await page.fill('#o-pw2', 'abc12'); const r = await run(page);
  await expect(pdfText(r.buf)).rejects.toThrow(); expect((await pdfText(r.buf, 'abc12'))[0]).toContain('alpha');
  await open(page, 'merge'); await choose(page, ['locked.pdf', 'three.pdf']); await page.click('#go'); await expect(page.locator('#er')).toContainText('password-protected');
  await open(page, 'unlock'); await choose(page, 'locked.pdf'); await page.fill('#o-pw', 'nope'); await page.click('#go'); await expect(page.locator('#er')).toContainText('Wrong password');
  await page.fill('#o-pw', 's3cret'); const u = await run(page); expect((await pdfText(u.buf))[0]).toContain('Locked content here');
});

test('29 fill and flatten a PDF form', async ({ page }) => {
  await open(page, 'forms'); await choose(page, 'form.pdf'); await expect(page.locator('#fi')).toContainText('3 fields');
  await page.fill('#ff0', 'Shahal Test'); await page.check('#ff1'); await page.selectOption('#ff2', 'Blue');
  let r = await run(page); let f = (await PDFDocument.load(r.buf)).getForm();
  expect(f.getTextField('name').getText()).toBe('Shahal Test'); expect(f.getCheckBox('agree').isChecked()).toBe(true); expect(f.getDropdown('color').getSelected()).toEqual(['Blue']);
  await page.check('#flat'); r = await run(page); expect((await PDFDocument.load(r.buf)).getForm().getFields().length).toBe(0); expect((await pdfText(r.buf))[0]).toContain('Shahal Test');
});

test('30 privacy clean-up strips author and hidden metadata', async ({ page }) => {
  await open(page, 'clean'); await choose(page, 'three.pdf'); const r = await run(page); const d = await PDFDocument.load(r.buf, { updateMetadata: false });
  expect(d.getAuthor() || '').toBe(''); expect(d.getTitle() || '').toBe(''); expect(r.buf.toString('latin1')).not.toContain('Test Author');
  expect((await pdfText(r.buf))[2]).toContain('charlie');
});

test('31 OCR turns a picture of text into a searchable PDF, offline', async ({ page }) => {
  test.setTimeout(180000);
  await page.route(/^https?:\/\/(?!localhost)/, r => r.abort()); // prove it needs no internet
  await open(page, 'ocr'); await choose(page, 'ocr.png'); await page.click('#go');
  await page.locator('#dlall').waitFor({ timeout: 170000 });
  const [d] = await Promise.all([page.waitForEvent('download'), page.click('[data-dl="0"]')]);
  const t = (await pdfText(fs.readFileSync(await d.path()))).join(' ');
  expect(t).toContain('INVOICE'); expect(t).toContain('4711');
});

test('32 compare, summary and search across files', async ({ page }) => {
  await open(page, 'compare'); await choose(page, ['v1.txt', 'v2.txt']); await run(page);
  await expect(page.locator('#diffv del')).toContainText(['brown']); await expect(page.locator('#diffv ins').first()).toContainText('red');
  await open(page, 'summary'); await choose(page, 'article.txt'); await seg(page, 'n', '3'); const s = (await run(page)).buf.toString();
  expect(s).toContain('**Keywords:** solar'); expect((s.match(/^- /gm) || []).length).toBe(3);
  await open(page, 'search'); await choose(page, ['three.pdf', 'ten.pdf']); await page.fill('#o-q', 'Sheet 1'); const csv = (await run(page)).buf.toString();
  expect(csv.split('\n').length - 1).toBe(2); expect(csv).toContain('"ten.pdf","1","Sheet 1"');
});

test('33 document editor writes DOCX and Markdown; converter turns DOCX into Markdown', async ({ page }) => {
  await open(page, 'doc-editor'); await page.click('#doc'); await page.keyboard.press('Control+A'); await page.keyboard.type('Launch plan');
  await page.selectOption('#blk', 'h1'); await page.keyboard.press('End'); await page.keyboard.press('Enter'); await page.selectOption('#blk', 'p'); await page.keyboard.type('Ship on Monday.');
  await page.fill('#fn', 'plan'); let r = await run(page, '#save'); expect(r.name).toBe('plan.docx');
  let { value } = await mammoth.convertToHtml({ buffer: r.buf }); expect(value).toContain('<h1>Launch plan</h1>'); expect(value).toContain('Ship on Monday.');
  await page.click('#fmt [data-f="md"]'); r = await run(page, '#save'); expect(r.buf.toString()).toContain('# Launch plan');
  await open(page, 'doc-convert'); await choose(page, 'report.docx'); await seg(page, 'to', 'md'); const md = (await run(page)).buf.toString();
  expect(md).toContain('# Quarterly Report'); expect(md).toContain('**strongly**'); expect(md).toContain('| Region | Sales |');
});

test('34 spreadsheet formulas, code validation and data conversion', async ({ page }) => {
  await open(page, 'sheet-editor');
  for (const [r, v] of [[0, '5'], [1, '7'], [2, '=SUM(A1:A2)*2']]) { const c = page.locator(`[data-r="${r}"][data-c="0"]`); await c.fill(v); await c.press('Enter'); }
  await expect(page.locator('[data-r="2"][data-c="0"]')).toHaveValue('24');
  const x = await run(page, '#save'); const ws = XLSX.read(x.buf).Sheets.Sheet1; expect(ws.A3.f).toBe('SUM(A1:A2)*2'); expect(ws.A3.v).toBe(24);
  await open(page, 'code-editor'); await page.fill('#src', '{\n  "a": 1,\n  "b": ,\n}'); await page.click('#val'); await expect(page.locator('#msg')).toContainText(/JSON error.*line 3/);
  await page.fill('#src', '{"b":2,"a":{"z":1,"y":2}}'); await page.click('#sortk'); await expect(page.locator('#src')).toHaveValue(/"a": \{\n    "y": 2/);
  await open(page, 'data-convert'); await choose(page, 'people.json'); await seg(page, 'to', 'csv'); let s = (await run(page)).buf.toString();
  expect(s.split('\n')[0]).toBe('name,age,city.name'); expect(s).toContain('Ben,44,Rome');
  await page.click('[data-rm="0"]'); await page.fill('#o-paste', 'name: Zed\nlist: [1, 2]'); await page.selectOption('#o-from', 'yaml'); await seg(page, 'to', 'xml'); s = (await run(page)).buf.toString();
  expect(s).toContain('<name>Zed</name>'); expect(s).toContain('<list>2</list>');
});

test('35 scan studio cleans a photo; workflow numbers, watermarks and locks a batch', async ({ page }) => {
  await open(page, 'scan'); await choose(page, 'scan.jpg'); await page.click('#modes [data-v="bw"]'); const r = await run(page); expect(await pages(r.buf)).toBe(1);
  await open(page, 'workflow'); await page.selectOption('#addsel', 'watermark'); await page.click('#add'); await page.selectOption('#addsel', 'protect'); await page.click('#add');
  await page.locator('[data-o="3"] #o-pw').fill('flow1'); await page.locator('[data-o="3"] #o-pw2').fill('flow1');
  await choose(page, ['three.pdf', 'ten.pdf']); const z = await runZip(page); const names = Object.keys(z.files).sort(); expect(names.length).toBe(2);
  const buf = await z.file(names.find(n => n.startsWith('ten'))).async('uint8array'); await expect(pdfText(buf)).rejects.toThrow();
  const t = await pdfText(buf, 'flow1'); expect(t.length).toBe(10); expect(t[4]).toContain('Sheet 5'); expect(t[4]).toContain('CONFIDENTIAL'); expect(t[4]).toMatch(/\b5\b/);
});
