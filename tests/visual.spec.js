const{test,expect}=require('@playwright/test');const path=require('node:path'),fs=require('node:fs');const{PDFDocument}=require('@cantoo/pdf-lib');
const PDF=path.join(__dirname,'fixtures','three.pdf');
async function open(page){await page.goto('/#edit');await expect(page.locator('.tool-head h1')).toHaveText('Edit PDF');const[fc]=await Promise.all([page.waitForEvent('filechooser'),page.locator('#dz').click()]);await fc.setFiles(PDF);await expect(page.locator('#go')).toBeEnabled({timeout:60000});}
test('Editor canvas displays actual document beneath the annotation overlay',async({page})=>{
 await open(page);const actual=await page.locator('#ecv').evaluate(c=>{const x=c.getContext('2d').getImageData(0,0,c.width,c.height).data;return [...x].some((value,i)=>i%4===0&&value<150);});expect(actual).toBe(true);
 const bg=await page.locator('#eov').evaluate(e=>getComputedStyle(e).backgroundColor);expect(bg).toBe('rgba(0, 0, 0, 0)');
 await page.locator('#ecv').scrollIntoViewIfNeeded();const preview=await page.locator('#stg').screenshot();const visible=await page.evaluate(async b64=>{const img=new Image();img.src='data:image/png;base64,'+b64;await img.decode();const c=document.createElement('canvas');c.width=img.width;c.height=img.height;const x=c.getContext('2d');x.drawImage(img,0,0);const p=x.getImageData(10,10,c.width-20,c.height-20).data;let n=0;for(let i=0;i<p.length;i+=4)if(p[i]<120&&p[i+1]<120&&p[i+2]<120)n++;return n;},preview.toString('base64'));expect(visible).toBeGreaterThan(20);
});
test('Mobile: current page can be marked with one tap once loaded, then omitted on export',async({browser})=>{
 const ctx=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,acceptDownloads:true});try{const page=await ctx.newPage();await open(page);await page.getByRole('button',{name:'Remove current page'}).tap();await expect(page.locator('#e-removal-status')).toContainText('2 of 3 pages');await expect(page.locator('#e-remove-current')).toHaveText('Keep current page');const[d]=await Promise.all([page.waitForEvent('download'),page.locator('#go').tap()]);expect((await PDFDocument.load(fs.readFileSync(await d.path()))).getPageCount()).toBe(2);expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);}finally{await ctx.close();}
});

for(const tool of ['sign','redact','crop']) test(`${tool}: shared annotation canvas leaves the PDF preview visible`,async({page})=>{
 await page.goto('/#'+tool);const[fc]=await Promise.all([page.waitForEvent('filechooser'),page.locator('#dz').click()]);await fc.setFiles(PDF);await expect(page.locator('#go')).toBeEnabled({timeout:60000});expect(await page.locator('#eov').evaluate(e=>getComputedStyle(e).backgroundColor)).toBe('rgba(0, 0, 0, 0)');expect(await page.locator('#ecv').evaluate(c=>{const p=c.getContext('2d').getImageData(0,0,c.width,c.height).data;for(let i=0;i<p.length;i+=4)if(p[i]<120&&p[i+1]<120&&p[i+2]<120)return true;return false;})).toBe(true);
});
test('Scan studio displays the actual photo under the crop overlay',async({page})=>{
 await page.goto('/#scan');const[fc]=await Promise.all([page.waitForEvent('filechooser'),page.locator('#dz').click()]);await fc.setFiles(path.join(__dirname,'fixtures','scan.jpg'));await expect(page.locator('#go')).toBeEnabled({timeout:60000});expect(await page.locator('#ov').evaluate(e=>getComputedStyle(e).backgroundColor)).toBe('rgba(0, 0, 0, 0)');const dark=await page.locator('#cv').evaluate(c=>{const p=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let n=0;for(let i=0;i<p.length;i+=4)if(p[i]<150&&p[i+1]<150&&p[i+2]<150)n++;return n;});expect(dark).toBeGreaterThan(20);
});

test('Page manager shows opening state immediately while the PDF engine loads',async({browser})=>{
 const ctx=await browser.newContext({serviceWorkers:'block'});const p=await ctx.newPage();let allow;const gate=new Promise(r=>allow=r);await p.route('**/vendor/pdf.min.mjs',async route=>{await gate;await route.continue();});
 try{await p.goto('/#remove-pages');const[fc]=await Promise.all([p.waitForEvent('filechooser'),p.locator('#dz').click()]);await fc.setFiles(PDF);try{await expect(p.locator('#cnt')).toContainText('Opening three.pdf',{timeout:5000});await expect(p.locator('#go')).toBeDisabled();}finally{allow();}await expect(p.locator('.pg')).toHaveCount(3,{timeout:60000});await expect(p.locator('#go')).toBeEnabled();}finally{allow();await ctx.close();}
});

test('Redact: search controls wait for the document and export waits for search',async({page})=>{
 await page.goto('/#redact');await expect(page.locator('#rfind')).toBeVisible();
 await page.evaluate(()=>{const load=PD.loadPdf;let release;window.releasePdf=()=>release();const gate=new Promise(r=>release=r);PD.loadPdf=async(...a)=>{await gate;return load(...a);};});
 const[fc]=await Promise.all([page.waitForEvent('filechooser'),page.locator('#dz').click()]);await fc.setFiles(path.join(__dirname,'fixtures','secret.pdf'));
 try{await expect(page.locator('#rfind')).toBeDisabled();await expect(page.locator('#go')).toBeDisabled();}finally{await page.evaluate(()=>window.releasePdf());}
 await expect(page.locator('#rfind')).toBeEnabled({timeout:60000});await page.fill('#rq','alice@example.com');
 await page.evaluate(()=>{const search=PD.pdfTextPages;let release;window.releaseSearch=()=>release();const gate=new Promise(r=>release=r);PD.pdfTextPages=async(...a)=>{await gate;return search(...a);};});
 await page.click('#rfind');try{await expect(page.locator('#go')).toBeDisabled();await expect(page.locator('#rinfo')).toContainText('Searching');}finally{await page.evaluate(()=>window.releaseSearch());}
 await expect(page.locator('#rinfo')).toContainText('1 match',{timeout:60000});await expect(page.locator('#go')).toBeEnabled();const[d]=await Promise.all([page.waitForEvent('download',{timeout:110000}),page.click('#go')]);const b=fs.readFileSync(await d.path());const reader=await import('pdfjs-dist/legacy/build/pdf.mjs');const task=reader.getDocument({data:new Uint8Array(b),isEvalSupported:false});const pdf=await task.promise;try{expect((await (await pdf.getPage(1)).getTextContent()).items.map(x=>x.str).join(' ')).not.toContain('alice');expect((await (await pdf.getPage(2)).getTextContent()).items.map(x=>x.str).join(' ')).toContain('Public text only');}finally{await task.destroy();}
});
