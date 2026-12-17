# Docvana

Docvana is a set of document tools that runs entirely in your browser. You can merge, split, compress, convert, edit, sign, protect and OCR PDFs, and also write and convert Word, Excel, Markdown, JSON, YAML, XML and CSV files. Nothing is uploaded. The files stay on your computer or phone, and the core app is cached for offline use after the first visit. OCR and other features that load extra files on demand need a first online use.

**Use it here:** https://shahal806.github.io/pdf-desk/

I built it because I deal with documents all day and I didn't want to send them to someone else's server just to merge two files or fix a typo in a scan.

## What it can do

**Create and edit**
- Document editor: write or open .docx, .md, .html or .txt and save as Word, PDF, Markdown, HTML or text. Templates for a letter, meeting notes, an invoice and a CV.
- Spreadsheet editor: open or create .xlsx, .csv or .ods. Formulas (SUM, AVERAGE, MIN, MAX, COUNT, IF, ROUND and more) work as you type and are kept when you save to Excel.
- Markdown editor with live preview.
- Code and data editor for JSON, YAML, XML, CSV, HTML and config files: validate with the exact line and column of an error, format, minify, sort keys, tree view.
- Document converter (Word, PDF, Markdown, HTML, text in any direction) and data converter (JSON, CSV, TSV, Excel, YAML, XML, Markdown and HTML tables).

**Organize:** merge, split (ranges, every page, every N pages, by file size), visual page organizer (drag, rotate, delete, duplicate, insert blank pages or another PDF), remove pages, extract pages, rotate, pages per sheet.

**Optimize:** compress (lossless or image-based), repair damaged files, grayscale, PDF/A.

**Convert to PDF:** images, Word, Excel/CSV, PowerPoint, Markdown/text, HTML.
**Convert from PDF:** images (JPG, PNG, WebP), Word, Excel, PowerPoint, text, Markdown, and extracting the embedded images.

**Edit and sign:** write text, boxes, highlights, freehand and images on pages, white-out, sign (draw, type or upload), redact (the content under the box is destroyed, not hidden), crop, page numbers and headers, watermarks, fill and flatten forms, edit properties.

**Security:** password protection with AES-256, unlock, flatten, and a privacy clean-up that strips author data, hidden XMP, scripts and attachments.

**Smart tools:** OCR in English and Arabic (offline after the first online use), scan studio (crop, rotate and clean up phone photos of paper, then OCR), compare two versions word by word, summary and stats, search across many files.

**Workflows:** chain steps such as clean-up, page numbers, watermark, compress and password, then run them on a whole batch of PDFs.

## Running it locally

There is no build step. Any static file server works:

```
node tests/serve.js 8080
```

Then open http://localhost:8080.

## Tests

35 end-to-end tests drive the real interface in Chromium and check the files that come out: page counts, extracted text, rotation, encryption, form values, spreadsheet formulas, OCR results and so on. The test files are generated fresh on each run.

```
npm install
npx playwright install chromium
npx playwright test
```

## Limits worth knowing

- Generated PDFs (from Word, Markdown, HTML and so on) use the standard PDF fonts, so characters outside Western European scripts show as "?". OCR does read Arabic.
- Word and PowerPoint conversion keeps text, headings, lists, tables and pictures. Complex layouts, charts and SmartArt are not reproduced exactly.
- PDF/A conversion adds the archival structure. Run strict archives through a validator such as veraPDF.

## Licence

MIT. See [LICENSE](LICENSE). The libraries in `vendor/` keep their own licences, listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
