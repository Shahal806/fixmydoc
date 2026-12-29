// Release gate: actual user journeys, inspect the resulting files, never just headings.
const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const { PDFDocument } = require('@cantoo/pdf-lib');
const pdfjsReady = import('pdfjs-dist/legacy/build/pdf.mjs');
const fixture = name => path.join(__dirname, 'fixtures', name);
async function open(page, tool) { await page.goto('/#' + tool); await expect(page.locator('.tool-head h1')).toBeVisible(); }
async function pick(page, name) { const [chooser] = await Promise.all([page.waitForEvent('filechooser'),page.locator('#dz').click()]); await chooser.setFiles(fixture(name)); await expect(page.locator('#go')).toBeEnabled({timeout:60000}); }
async function download(page, selector='#go') { const [result] = await Promise.all([page.waitForEvent('download',{timeout:30000}),page.locator(selector).click()]);return fs.readFileSync(await result.path()); }
async function text(bytes) { const lib=await pdfjsReady; const task=lib.getDocument({data:new Uint8Array(bytes),isEvalSupported:false,verbosity:0,standardFontDataUrl:path.join(__dirname,'../vendor/pdfjs/standard_fonts')+'/'}); const doc=await task.promise; try {const out=[];for(let i=1;i<=doc.numPages;i++)out.push((await (await doc.getPage(i)).getTextContent()).items.map(it=>it.str).join(' '));return out;}finally{await task.destroy();} }

test('Edit PDF: remove current page, keep annotation on original third page', async ({page})=>{
  await open(page,'edit');await pick(page,'three.pdf');
  await page.locator('#enx').click();await expect(page.locator('#epi')).toContainText('Page 2 of 3');
  await page.getByRole('button',{name:'Remove current page'}).click({timeout:5000});
  await expect(page.locator('#e-removal-status')).toContainText('2 of 3 pages');
  await page.locator('#enx').click(); await expect(page.locator('#epi')).toContainText('Page 3 of 3');
  await page.locator('[data-m="text"]').click();await page.locator('#eov').click({position:{x:120,y:220}});
  await page.locator('#stg textarea').fill('Keep this annotation');await page.locator('#epi').click();
  const t=await text(await download(page));expect(t).toHaveLength(2);expect(t[0]).toContain('alpha');expect(t[1]).toContain('charlie');expect(t[1]).toContain('Keep this annotation');expect(t.join(' ')).not.toContain('bravo');
});
test('Edit PDF: reject removing every page; allow restoring pages before save',async({page})=>{
 await open(page,'edit');await pick(page,'three.pdf');const field=page.getByLabel('Pages to remove');await field.fill('1-3',{timeout:5000});
 await page.locator('#go').click();await expect(page.locator('#er')).toContainText('at least one page');
 await field.fill('2');await page.getByRole('button',{name:'Clear removal list'}).click();
 expect(await text(await download(page))).toEqual(['Page one alpha','Page two bravo','Page three charlie']);
});
test('Organize Pages: keyboard/touch move and delete guard',async({page})=>{
 await page.setViewportSize({width:390,height:844});await open(page,'organize');await pick(page,'three.pdf');
 await page.locator('.pg[data-i="1"]').click({position:{x:20,y:60}});await page.getByRole('button',{name:'Move selected left'}).click({timeout:5000});
 await expect(page.locator('.pg[data-i="0"]')).toHaveAttribute('aria-selected','true');
 const t=await text(await download(page));expect(t).toEqual(['Page two bravo','Page one alpha','Page three charlie']);
});
test('Remove Pages: choose pages visually without misleading delete or rotate controls',async({page})=>{
 await open(page,'remove-pages');await pick(page,'three.pdf');await expect(page.locator('.pg')).toHaveCount(3);
 await expect(page.locator('.pg [data-x]')).toHaveCount(0,{timeout:5000});
 await page.locator('.pg[data-i="1"]').click({position:{x:20,y:60}});
 const t=await text(await download(page));expect(t).toEqual(['Page one alpha','Page three charlie']);
});
test('Crop PDF: exact dimensions on selected page, others unchanged',async({page})=>{
 await open(page,'crop');await pick(page,'three.pdf');await page.locator('#enx').click();await page.locator('#cl').fill('10');await page.locator('#ct').fill('20');await page.locator('[data-a="this"]').click();
 const d=await PDFDocument.load(await download(page));const p=d.getPages();expect(p.length).toBe(3);expect(p[0].getWidth()).toBeCloseTo(595.28,1);expect(p[1].getWidth()).toBeCloseTo(566.934,1);expect(p[1].getHeight()).toBeCloseTo(785.197,1);expect(p[2].getHeight()).toBeCloseTo(841.89,1);
});
test('Metadata: title/author update preserves all text and page count',async({page})=>{
 await open(page,'metadata');await pick(page,'three.pdf');await expect(page.locator('#o-title')).toHaveValue('Three pages');await page.locator('#o-title').fill('Verified title');await page.locator('#o-author').fill('Shahal806');
 const bytes=await download(page);const d=await PDFDocument.load(bytes);expect(d.getTitle()).toBe('Verified title');expect(d.getAuthor()).toBe('Shahal806');expect(await text(bytes)).toEqual(['Page one alpha','Page two bravo','Page three charlie']);
});
test('Flatten: remove interactive fields, preserve page contents',async({page})=>{
 await open(page,'flatten');await pick(page,'form.pdf');const buf=await download(page);const d=await PDFDocument.load(buf);expect(d.getForm().getFields()).toHaveLength(0);const t=await text(buf);expect(t[0]).toContain('Name:');expect(t[0]).toContain('Agree:');
});
test('Markdown editor: real Markdown and PDF downloads, preview renders heading',async({page})=>{
 await open(page,'md-editor');await page.locator('#src').fill('# Verified heading\n\nKeep **this text**.');await expect(page.locator('#pv h1')).toHaveText('Verified heading');await page.locator('#fmt [data-f="md"]').click();const md=await download(page,'#save');expect(md.toString()).toContain('# Verified heading');await page.locator('#fmt [data-f="pdf"]').click();const t=await text(await download(page,'#save'));expect(t.join(' ')).toContain('Verified heading');expect(t.join(' ')).toContain('this text');
});
test('Offline cache activation must not delete data belonging to another app on the same origin',async({page})=>{
 await page.goto('/not-a-file');await page.evaluate(async()=>{const c=await caches.open('another-app-workspace');await c.put('/another-app-record',new Response('keep'));});
 await page.goto('/');await page.evaluate(async()=>{await navigator.serviceWorker.ready;});await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller)).toBeTruthy();
 const stored=await page.evaluate(async()=>{const r=await (await caches.open('another-app-workspace')).match('/another-app-record');return r?await r.text():null;});expect(stored).toBe('keep');
});

test('Code editor: unsupported JavaScript syntax must not get a green validation pass',async({page})=>{
 await open(page,'code-editor');await page.locator('#lang').selectOption('js');await page.locator('#src').fill('function { broken');await page.locator('#val').click();await expect(page.locator('#msg')).toContainText('Syntax validation is not available');await expect(page.locator('#msg')).not.toContainText('✓');
});
test('Markdown preview: remote resources are not loaded or embedded in exported HTML',async({page})=>{
 const external=[];await page.route('https://example.invalid/**',r=>{external.push(r.request().url());return r.abort();});await open(page,'md-editor');await page.locator('#src').fill('# Test\n\n![private preview](https://example.invalid/tracking.png)\n\n<img src="https://example.invalid/x.png" style="background:url(https://example.invalid/style.png)">');await expect(page.locator('#pv h1')).toHaveText('Test');
 await expect(page.locator('#pv img[src^="https:"]')).toHaveCount(0,{timeout:3000});expect(external).toHaveLength(0);
 await page.locator('#fmt [data-f="html"]').click();const html=(await download(page,'#save')).toString();expect(html).not.toContain('example.invalid');
});
test('Split by max file size: reject a page that cannot fit instead of silently exceeding limit',async({page})=>{
 await open(page,'split');await pick(page,'heavy.pdf');await page.locator('[data-opt="mode"] [data-v="size"]').click();await page.locator('#o-mb').fill('0.05');await page.locator('#go').click();await expect(page.locator('#er')).toContainText('cannot fit');
});
