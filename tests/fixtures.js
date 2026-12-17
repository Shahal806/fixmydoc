// Builds the test files from scratch before every run (nothing binary is committed).
const fs = require('fs'), path = require('path');
const { PDFDocument, StandardFonts, rgb } = require('@cantoo/pdf-lib');
const { chromium } = require('@playwright/test');
const JSZip = require('jszip');
const XLSX = require('xlsx');
const D = require('docx');

const OUT = path.join(__dirname, 'fixtures');

async function textPdf(pages, meta = {}) {
  const d = await PDFDocument.create(); const f = await d.embedFont(StandardFonts.Helvetica);
  pages.forEach(t => { const p = d.addPage([595.28, 841.89]); String(t).split('\n').forEach((l, i) => p.drawText(l, { x: 60, y: 760 - i * 22, size: 16, font: f })); });
  if (meta.title) d.setTitle(meta.title); if (meta.author) d.setAuthor(meta.author);
  return d;
}
const save = async (name, doc) => fs.writeFileSync(path.join(OUT, name), await doc.save());

module.exports = async () => {
  fs.mkdirSync(OUT, { recursive: true });
  await save('three.pdf', await textPdf(['Page one alpha', 'Page two bravo', 'Page three charlie'], { title: 'Three pages', author: 'Test Author' }));
  await save('ten.pdf', await textPdf(Array.from({ length: 10 }, (_, i) => `Sheet ${i + 1}`)));
  await save('second.pdf', await textPdf(['Second file page']));
  await save('secret.pdf', await textPdf(['Contact alice@example.com today', 'Public text only']));

  // table with aligned columns
  { const d = await PDFDocument.create(); const f = await d.embedFont(StandardFonts.Helvetica); const p = d.addPage([595.28, 841.89]);
    [['Item', 'Qty', 'Price'], ['Apples', '12', '3.50'], ['Pears', '7', '4.25'], ['Plums', '30', '1.10']].forEach((r, i) => r.forEach((c, j) => p.drawText(c, { x: 60 + j * 160, y: 760 - i * 24, size: 14, font: f })));
    await save('table.pdf', d); }

  // fillable form
  { const d = await PDFDocument.create(); const p = d.addPage([595.28, 841.89]); const form = d.getForm(); const f = await d.embedFont(StandardFonts.Helvetica);
    p.drawText('Name:', { x: 50, y: 760, size: 14, font: f }); const name = form.createTextField('name'); name.addToPage(p, { x: 110, y: 750, width: 250, height: 24 });
    p.drawText('Agree:', { x: 50, y: 710, size: 14, font: f }); const cb = form.createCheckBox('agree'); cb.addToPage(p, { x: 110, y: 705, width: 18, height: 18 });
    const dd = form.createDropdown('color'); dd.addOptions(['Red', 'Blue']); dd.addToPage(p, { x: 110, y: 660, width: 120, height: 24 });
    await save('form.pdf', d); }

  // locked
  { const d = await textPdf(['Locked content here']); d.encrypt({ userPassword: 's3cret', ownerPassword: 'owner-x' }); await save('locked.pdf', d); }

  // damaged: break the cross-reference section
  { const good = Buffer.from(await (await textPdf(['Rescued text page'])).save({ useObjectStreams: false })); const s = good.toString('latin1'); const i = s.lastIndexOf('xref'); fs.writeFileSync(path.join(OUT, 'damaged.pdf'), Buffer.from(s.slice(0, i) + 'xref\n0 garbage\ntrailer <<>>\nstartxref\n999999\n%%EOF', 'latin1')); }

  // images rendered by the browser
  const b = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {}); const pg = await b.newPage({ viewport: { width: 900, height: 300 } });
  await pg.setContent('<body style="margin:0;background:#fff"><div style="font:bold 64px Arial;padding:60px 40px;color:#000">INVOICE 4711 TOTAL</div></body>');
  fs.writeFileSync(path.join(OUT, 'ocr.png'), await pg.screenshot());
  await pg.setViewportSize({ width: 1200, height: 900 });
  await pg.setContent('<canvas id=c width=1200 height=900></canvas><script>const c=document.getElementById("c"),x=c.getContext("2d"),im=x.createImageData(1200,900);for(let i=0;i<im.data.length;i+=4){im.data[i]=Math.random()*255;im.data[i+1]=(i/4)%255;im.data[i+2]=Math.random()*200;im.data[i+3]=255}x.putImageData(im,0,0)</script>');
  const noisy = await pg.screenshot({ type: 'png' }); fs.writeFileSync(path.join(OUT, 'photo.png'), noisy);
  await pg.setViewportSize({ width: 400, height: 300 }); await pg.setContent('<body style="margin:0;background:linear-gradient(135deg,#e2553c,#1f4fe0);width:400px;height:300px"></body>');
  fs.writeFileSync(path.join(OUT, 'small.png'), await pg.screenshot());
  // a phone-photo style scan: grey paper with text
  await pg.setViewportSize({ width: 800, height: 1000 }); await pg.setContent('<body style="margin:0;background:#8a8a80"><div style="margin:60px;background:#d9d6cc;height:860px;font:28px Georgia;padding:40px;color:#333">Scanned letter<br><br>Dear reader, this is a test page for the scan studio.</div></body>');
  fs.writeFileSync(path.join(OUT, 'scan.jpg'), await pg.screenshot({ type: 'jpeg', quality: 80 }));
  await b.close();

  // PDF with embedded image + heavy image PDF
  { const d = await PDFDocument.create(); const img = await d.embedPng(fs.readFileSync(path.join(OUT, 'small.png'))); const p = d.addPage([595.28, 841.89]); p.drawImage(img, { x: 100, y: 400, width: 300, height: 225 }); await save('image.pdf', d); }
  { const d = await PDFDocument.create(); const img = await d.embedPng(noisy); for (let i = 0; i < 3; i++) d.addPage([595.28, 841.89]).drawImage(img, { x: 0, y: 0, width: 595.28, height: 841.89 }); await save('heavy.pdf', d); }

  // DOCX
  { const doc = new D.Document({ numbering: { config: [] }, sections: [{ children: [new D.Paragraph({ text: 'Quarterly Report', heading: D.HeadingLevel.HEADING_1 }), new D.Paragraph({ children: [new D.TextRun({ text: 'Revenue grew ' }), new D.TextRun({ text: 'strongly', bold: true }), new D.TextRun('.')] }), new D.Paragraph({ text: 'First point', bullet: { level: 0 } }), new D.Table({ rows: [['Region', 'Sales'], ['North', '120']].map(r => new D.TableRow({ children: r.map(c => new D.TableCell({ children: [new D.Paragraph(c)] })) })) })] }] });
    fs.writeFileSync(path.join(OUT, 'report.docx'), await D.Packer.toBuffer(doc)); }

  // XLSX
  { const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Name', 'Amount'], ['Alpha', 10], ['Beta', 32]]), 'Sales'); XLSX.writeFile(wb, path.join(OUT, 'sales.xlsx')); }

  // PPTX with a title and bullet
  { const z = new JSZip(); const ns = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
    z.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/></Types>');
    z.file('_rels/.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/></Relationships>');
    z.file('ppt/presentation.xml', `<?xml version="1.0"?><p:presentation ${ns}><p:sldIdLst><p:sldId id="256" r:id="rId2"/></p:sldIdLst><p:sldSz cx="9144000" cy="6858000"/></p:presentation>`);
    z.file('ppt/_rels/presentation.xml.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/></Relationships>');
    const sp = (id, ph, x, y, w, h, paras) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="s${id}"/><p:cNvSpPr/><p:nvPr><p:ph type="${ph}"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm></p:spPr><p:txBody><a:bodyPr/>${paras.map(t => `<a:p><a:r><a:t>${t}</a:t></a:r></a:p>`).join('')}</p:txBody></p:sp>`;
    z.file('ppt/slides/slide1.xml', `<?xml version="1.0"?><p:sld ${ns}><p:cSld><p:spTree>${sp(2, 'title', 457200, 274638, 8229600, 1143000, ['Hello Slides'])}${sp(3, 'body', 457200, 1600200, 8229600, 4525963, ['Point one', 'Point two'])}</p:spTree></p:cSld></p:sld>`);
    fs.writeFileSync(path.join(OUT, 'deck.pptx'), await z.generateAsync({ type: 'nodebuffer' })); }

  fs.writeFileSync(path.join(OUT, 'v1.txt'), 'The quick brown fox\njumps over the lazy dog\nThe end');
  fs.writeFileSync(path.join(OUT, 'v2.txt'), 'The quick red fox\njumps over the lazy dog\nA new closing line');
  fs.writeFileSync(path.join(OUT, 'people.json'), JSON.stringify([{ name: 'Ana', age: 31, city: { name: 'Muscat' } }, { name: 'Ben', age: 44, city: { name: 'Rome' } }]));
  fs.writeFileSync(path.join(OUT, 'article.txt'), 'Solar panels convert sunlight into electricity. Solar power is renewable and solar panels need little maintenance. Wind power is another renewable source of electricity. The cost of solar panels has fallen sharply over the last decade. Many homes now install solar panels on their roofs to cut electricity bills. Batteries store solar electricity for use at night.');
};
