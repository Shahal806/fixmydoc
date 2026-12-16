/* Security: protect, unlock, flatten, privacy clean */
'use strict';
(() => {
const { PDFDocument, PDFName, PDFDict } = PD.L;

PD.tool({ id: 'protect', cat: 'security', icon: 'LCK', name: 'Protect PDF', desc: 'Lock a PDF with a password (AES-256) and choose what others may do with it.', multiple: true, action: 'Protect PDF', keywords: 'password encrypt lock secure protect aes',
  options: [{ type: 'pass', id: 'pw', label: 'Password to open', value: '' }, { type: 'pass', id: 'pw2', label: 'Repeat password', value: '' },
    { type: 'check', id: 'print', label: 'Allow printing', value: true }, { type: 'check', id: 'copy', label: 'Allow copying text', value: false }, { type: 'check', id: 'edit', label: 'Allow editing', value: false },
    { type: 'seg', id: 'alg', label: 'Encryption', value: 'AES-256', str: true, choices: [['AES-256', 'AES-256 (strongest)'], ['AES-128', 'AES-128 (older readers)']] }],
  async run(files, o) {
    if (!o.pw || o.pw.length < 4) throw new Error('Use a password of at least 4 characters.');
    if (o.pw !== o.pw2) throw new Error('The two passwords do not match.');
    const out = [];
    for (const f of files) {
      const d = await PD.loadPdf(f); const owner = o.pw + ':' + crypto.getRandomValues(new Uint32Array(2)).join('');
      d.encrypt({ userPassword: o.pw, ownerPassword: owner, algorithm: o.alg, permissions: { printing: o.print ? 'highResolution' : false, copying: !!o.copy, modifying: !!o.edit, annotating: !!o.edit, fillingForms: true, contentAccessibility: true, documentAssembly: !!o.edit } });
      out.push({ name: PD.base(f.name) + '_protected.pdf', data: new Blob([await d.save()], { type: 'application/pdf' }) });
    }
    return out;
  } });

PD.tool({ id: 'unlock', cat: 'security', icon: 'UNL', name: 'Unlock PDF', desc: 'Remove the password and restrictions from a PDF you have the password for.', multiple: true, action: 'Unlock PDF', keywords: 'unlock remove password decrypt restrictions',
  options: [{ type: 'pass', id: 'pw', label: 'Password', value: '', placeholder: 'Leave empty if it only blocks printing/copying' }, { type: 'note', text: 'Only unlock files you own or are allowed to open.' }],
  async run(files, o) {
    const out = [];
    for (const f of files) {
      const bytes = await PD.readBytes(f); let d;
      try { d = await PDFDocument.load(bytes, { password: o.pw || '', updateMetadata: false }); }
      catch (e) { if (!o.pw) throw new Error(`${f.name} needs its password.`); throw new Error(`Wrong password for ${f.name}.`); }
      out.push({ name: PD.base(f.name) + '_unlocked.pdf', data: new Blob([await d.save()], { type: 'application/pdf' }), note: d.isEncrypted === false ? 'was not locked' : '' });
    }
    return out;
  } });

PD.tool({ id: 'flatten', cat: 'security', icon: 'FLT', name: 'Flatten PDF', desc: 'Make form answers and comments permanent so nobody can change them.', multiple: true, action: 'Flatten', keywords: 'flatten lock form fields annotations permanent',
  options: [{ type: 'seg', id: 'how', label: 'Method', value: 'forms', str: true, choices: [['forms', 'Forms only (keeps text)'], ['all', 'Everything as images']] }, { type: 'note', text: '“Everything” turns pages into images — comments, stamps and fields all become part of the page.' }],
  async run(files, o, { progress }) {
    const out = [];
    for (let k = 0; k < files.length; k++) {
      const f = files[k]; let d;
      if (o.how === 'all') d = await PD.rasterDoc(f, { scale: 2, quality: 0.85, onPage: (i, n) => progress((k + i / n) / files.length) });
      else { d = await PD.loadPdf(f); try { d.getForm().flatten(); } catch (e) {} }
      out.push(await PD.savePdf(d, PD.base(f.name) + '_flat.pdf'));
    }
    return out;
  } });

PD.tool({ id: 'clean', cat: 'security', icon: 'PRV', name: 'Privacy clean-up', desc: 'Strip author, app, dates, hidden XMP data, scripts and attached files before sharing.', multiple: true, action: 'Clean files', keywords: 'remove metadata privacy strip hidden data scrub sanitize javascript attachments',
  options: [{ type: 'check', id: 'meta', label: 'Remove document properties (author, title, dates…)', value: true }, { type: 'check', id: 'xmp', label: 'Remove hidden XMP metadata', value: true }, { type: 'check', id: 'js', label: 'Remove scripts and auto-actions', value: true }, { type: 'check', id: 'att', label: 'Remove attached files', value: true }, { type: 'check', id: 'ann', label: 'Remove comments and annotations', value: false }],
  async run(files, o) {
    const out = [];
    for (const f of files) {
      const d = await PD.loadPdf(f); const cat = d.catalog; const removed = [];
      if (o.meta) { d.setTitle(''); d.setAuthor(''); d.setSubject(''); d.setKeywords([]); d.setCreator(''); d.setProducer(''); const info = d.context.lookup(d.context.trailerInfo.Info); if (info instanceof PDFDict) [...info.keys()].forEach(k => info.delete(k)); removed.push('properties'); }
      if (o.xmp && cat.get(PDFName.of('Metadata'))) { cat.delete(PDFName.of('Metadata')); removed.push('XMP'); }
      if (o.js) { if (cat.get(PDFName.of('OpenAction'))) { cat.delete(PDFName.of('OpenAction')); removed.push('auto-action'); } if (cat.get(PDFName.of('AA'))) cat.delete(PDFName.of('AA')); }
      const names = cat.lookupMaybe(PDFName.of('Names'), PDFDict);
      if (names) { if (o.js && names.get(PDFName.of('JavaScript'))) { names.delete(PDFName.of('JavaScript')); removed.push('scripts'); } if (o.att && names.get(PDFName.of('EmbeddedFiles'))) { names.delete(PDFName.of('EmbeddedFiles')); removed.push('attachments'); } }
      d.getPages().forEach(pg => { if (o.js && pg.node.get(PDFName.of('AA'))) pg.node.delete(PDFName.of('AA')); if (o.ann && pg.node.get(PDFName.of('Annots'))) { pg.node.delete(PDFName.of('Annots')); if (!removed.includes('annotations')) removed.push('annotations'); } });
      const bytes = await d.save({ useObjectStreams: true });
      out.push({ name: PD.base(f.name) + '_clean.pdf', data: new Blob([bytes], { type: 'application/pdf' }), note: removed.length ? 'removed: ' + removed.join(', ') : 'nothing to remove' });
    }
    return out;
  } });
})();
