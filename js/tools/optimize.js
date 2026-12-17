/* Optimize: compress, repair, grayscale, PDF/A */
'use strict';
(() => {
const { PDFDocument } = PD.L;

PD.tool({ id: 'compress', cat: 'optimize', icon: 'CMP', name: 'Compress PDF', desc: 'Shrink PDFs. Lossless repack keeps text; stronger levels re-draw pages as images.', multiple: true, action: 'Compress', keywords: 'reduce size smaller optimize shrink',
  options: [{ type: 'seg', id: 'lvl', label: 'Level', value: 'lossless', str: true, choices: [['lossless', 'Lossless'], ['balanced', 'Balanced'], ['strong', 'Strong']] },
    { type: 'note', text: 'Lossless removes waste and repacks objects — text stays selectable. Balanced (150 dpi) and Strong (100 dpi) turn pages into images: best for scans and photos. If the result is not smaller, the original is kept.' }],
  async run(files, o, { progress }) {
    const out = []; let before = 0, after = 0;
    for (let k = 0; k < files.length; k++) {
      const f = files[k]; before += f.size; progress(k / files.length, `Compressing ${f.name}`);
      let blob;
      if (o.lvl === 'lossless') { const d = await PD.loadPdf(f); d.setProducer('FixMyDoc'); blob = new Blob([await d.save({ useObjectStreams: true })], { type: 'application/pdf' }); }
      else { const d = await PD.rasterDoc(f, { scale: o.lvl === 'strong' ? 100 / 72 : 150 / 72, quality: o.lvl === 'strong' ? 0.5 : 0.7, onPage: (i, n) => progress((k + i / n) / files.length, `${f.name}: page ${i} of ${n}`) }); blob = new Blob([await d.save({ useObjectStreams: true })], { type: 'application/pdf' }); }
      const kept = blob.size >= f.size; if (kept) blob = f;
      after += blob.size;
      out.push({ name: PD.base(f.name) + '_compressed.pdf', data: blob, note: kept ? 'already optimal — original kept' : `−${Math.round((1 - blob.size / f.size) * 100)}%` });
    }
    out.msg = `${PD.bytes(before)} → ${PD.bytes(after)} (${before ? Math.round((1 - after / before) * 100) : 0}% smaller)`;
    return out;
  } });

PD.tool({ id: 'repair', cat: 'optimize', icon: 'FIX', name: 'Repair PDF', desc: 'Rebuild damaged or oddly-made PDFs so other apps can open them.', multiple: true, action: 'Repair', keywords: 'fix corrupt damaged broken recover',
  options: [{ type: 'note', text: 'First the file structure is rebuilt. If that fails, every page that can still be read is re-drawn into a fresh PDF.' }],
  async run(files, o, { progress }) {
    const out = [];
    for (let k = 0; k < files.length; k++) {
      const f = files[k]; const bytes = await PD.readBytes(f); let res = null, how = '';
      try { const d = await PDFDocument.load(bytes, { ignoreEncryption: true, throwOnInvalidObject: false, updateMetadata: false }); if (d.isEncrypted) throw new Error('locked'); if (!d.getPageCount()) throw new Error('no pages'); res = await d.save(); how = 'structure rebuilt'; } catch (e) {}
      if (!res) {
        try { const d = await PD.rasterDoc(f, { scale: 2, quality: 0.85 }); res = await d.save(); how = 'pages recovered as images'; }
        catch (e) { throw new Error(`${f.name} is too damaged to recover.`); }
      }
      out.push({ name: PD.base(f.name) + '_repaired.pdf', data: new Blob([res], { type: 'application/pdf' }), note: how }); progress((k + 1) / files.length);
    }
    return out;
  } });

PD.tool({ id: 'grayscale', cat: 'optimize', icon: 'B/W', name: 'Grayscale PDF', desc: 'Convert colour pages to black and white for cheaper printing.', multiple: true, action: 'Convert to grayscale', keywords: 'black white gray mono print ink',
  options: [{ type: 'seg', id: 'q', label: 'Quality', value: 2, choices: [[1.5, 'Standard'], [2, 'High'], [3, 'Print']] }],
  async run(files, o, { progress }) {
    const out = [];
    for (let k = 0; k < files.length; k++) { const d = await PD.rasterDoc(files[k], { scale: +o.q, gray: true, quality: 0.82, onPage: (i, n) => progress((k + i / n) / files.length, `Page ${i} of ${n}`) }); out.push(await PD.savePdf(d, PD.base(files[k].name) + '_gray.pdf')); }
    return out;
  } });

PD.tool({ id: 'pdfa', cat: 'optimize', icon: 'A', name: 'PDF to PDF/A', desc: 'Add the archival structure (PDF/A-2B or 3B): sRGB output intent, XMP and IDs.', multiple: true, action: 'Convert to PDF/A', keywords: 'archive archival iso long term',
  options: [{ type: 'seg', id: 'c', label: 'Conformance', value: '2B', str: true, choices: [['1B', 'PDF/A-1b'], ['2B', 'PDF/A-2b'], ['3B', 'PDF/A-3b']] }, { type: 'note', text: 'Adds the required archival structure. Fonts that are not embedded in the original stay as they are — check strict compliance with a validator such as veraPDF.' }],
  async run(files, o) {
    const out = [];
    for (const f of files) { const d = await PD.loadPdf(f); if (!d.getTitle()) d.setTitle(PD.base(f.name)); d.convertToPDFA({ conformance: o.c }); out.push({ name: PD.base(f.name) + '_pdfa.pdf', data: new Blob([await d.save({ useObjectStreams: false })], { type: 'application/pdf' }) }); }
    return out;
  } });
})();
