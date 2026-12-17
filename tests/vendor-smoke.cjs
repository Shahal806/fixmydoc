const assert = require('node:assert/strict');
const path = require('node:path');
const { PDFDocument, StandardFonts } = require('@cantoo/pdf-lib');
const XLSX = require('../vendor/xlsx.full.min.js');

async function main() {
  const expected = [['Item', 'Amount'], ['Tea', 4], ['قهوة', 7]];
  const ws = XLSX.utils.aoa_to_sheet(expected);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Sample');
  for (const bookType of ['xlsx', 'ods', 'csv']) {
    const csv = bookType === 'csv';
    const data = csv ? XLSX.utils.sheet_to_csv(ws) : XLSX.write(wb, {bookType, type: 'buffer'});
    const reopened = XLSX.read(data, { type: csv ? 'string' : 'buffer' });
    assert.deepEqual(XLSX.utils.sheet_to_json(reopened.Sheets[reopened.SheetNames[0]], { header: 1 }), expected);
    console.log(bookType + ' round trip passed');
  }
  const fixture = await PDFDocument.create();
  const page = fixture.addPage([300, 200]);
  const font = await fixture.embedFont(StandardFonts.Helvetica);
  page.drawText('Invoice 4711', {x:20,y:100,font,size:16});
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({
    data: await fixture.save(),
    isEvalSupported: false, verbosity: 0,
    standardFontDataUrl: path.join(__dirname, '../vendor/pdfjs/standard_fonts') + '/',
  });
  const doc = await task.promise;
  try {
    assert.equal(doc.numPages, 1);
    assert.equal((await (await doc.getPage(1)).getTextContent()).items[0].str, 'Invoice 4711');
    console.log('PDF page count and text passed');
  } finally { await task.destroy(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
