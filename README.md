# FixMyDoc

**FixMyDoc** is a private, offline-ready PDF and document studio that runs entirely in your browser. Merge, split, compress, edit, sign, redact, protect, OCR, and convert PDFs, Word, Excel, PowerPoint, Markdown, JSON, YAML, XML, and CSV files — with zero server uploads, no accounts, and full UTF-8 & Arabic PDF export.

**Live Studio:** https://shahal806.github.io/fixmydoc/

---

## Standalone Tool Directory

Every tool opens directly via its URL hash (or instantly via `Ctrl+K` / `Cmd+K` Quick Switcher):

| Category | Standalone Tool | Direct Hash | What It Does |
| --- | --- | --- | --- |
| **Organize** | Merge PDF | `#merge` | Combine multiple PDFs with drag-and-drop & A→Z/Z→A ordering |
| **Organize** | Split PDF | `#split` | Split by custom ranges, every page, every N pages, or max file size |
| **Organize** | Organize Pages | `#organize` | Visual thumbnail grid: reorder, rotate, delete, duplicate, insert blank/PDF |
| **Organize** | Remove / Extract / Rotate / N-up | `#remove-pages`, `#extract-pages`, `#rotate`, `#nup` | Drop or pull pages, batch rotate, or lay out 2/4/6/9 pages per sheet |
| **Optimize** | Compress PDF | `#compress` | Lossless object repack (keeps selectable text) or Balanced/Strong raster |
| **Optimize** | Repair / Grayscale / PDF/A | `#repair`, `#grayscale`, `#pdfa` | Rebuild broken PDFs, convert to B&W for print, or add PDF/A-1b/2b/3b structure |
| **Edit & Sign** | Edit PDF | `#edit` (`#editor`) | Add text (Latin + UTF-8/Arabic), highlights, shapes, pen ink, images, white-out |
| **Edit & Sign** | Sign PDF | `#sign` | Draw, type, or upload a signature and stamp across one or all pages |
| **Edit & Sign** | Redact PDF | `#redact` | Permanently black out & flatten areas/regex/emails/phones so text cannot be recovered |
| **Edit & Sign** | Crop / Numbers / Watermark / Forms / Metadata | `#crop`, `#page-numbers`, `#watermark`, `#forms`, `#metadata` | Trim margins, stamp headers/watermarks, fill & flatten AcroForms, edit properties |
| **Security** | Protect & Unlock PDF | `#protect`, `#unlock` | AES-256 / AES-128 password encryption and permission/password removal |
| **Security** | Flatten & Privacy Clean-up | `#flatten`, `#clean` | Lock forms/annotations permanently or strip author, XMP, scripts, and attachments |
| **Smart Tools** | PDF OCR (Offline) | `#ocr` | Make scans & photos searchable in English, Arabic, or English + Arabic offline |
| **Smart Tools** | Scan Studio | `#scan` | Crop, rotate, enhance/B&W clean phone photos of paper, with optional OCR |
| **Smart Tools** | Compare / Summary / Search | `#compare`, `#summary`, `#search` | Word-level redline diff, extractive summary & stats, multi-file regex search |
| **Create & Edit** | Word / Document Editor | `#doc-editor` (`#word`) | Rich editor with templates (letter, notes, invoice, CV); export DOCX, PDF, MD, HTML, TXT |
| **Create & Edit** | Spreadsheet Editor | `#sheet-editor` (`#excel`) | Live formulas (`SUM`, `AVERAGE`, `IF`, `ROUND`, etc.); open/save XLSX, CSV, ODS, PDF, JSON |
| **Create & Edit** | Markdown Editor | `#md-editor` (`#markdown`) | Split-pane Markdown editor with live sanitized preview; export MD, PDF, DOCX, HTML |
| **Create & Edit** | Code & Data Validator | `#code-editor` (`#code`) | Real-time JSON/YAML/XML/CSV validation with line/column errors, format, minify, sort, tree view |
| **Create & Edit** | Document & Data Converters | `#doc-convert`, `#data-convert` | Batch convert DOCX/PDF/MD/HTML/TXT and JSON/CSV/TSV/XLSX/YAML/XML/tables |
| **Convert To/From PDF** | Office, Images, Web & Text | `#img2pdf`, `#word2pdf`, `#excel2pdf`, `#ppt2pdf`, `#md2pdf`, `#html2pdf`, `#pdf2img`, `#pdf2word`, `#pdf2excel`, `#pdf2ppt`, `#pdf2text`, `#pdf2md`, `#extract-images` | Full two-way conversion locally in the browser |
| **Workflows** | Batch Workflows | `#workflow` (`#batch`) | Chain steps (clean → number → watermark → compress → protect) across batches of PDFs |

---

## Privacy, Offline & Keyboard Shortcuts

- **Zero uploads:** Every operation runs inside your browser tab using locally vendored libraries.
- **Offline-ready:** After the first visit, the service worker caches the app shell, tools, and Unicode PDF fonts so hard reloads, navigation, and file processing work with zero network requests. OCR models (`eng` and `ara`) are bundled locally and cached on use.
- **Browser-saved drafts:** Document, Spreadsheet, Markdown, Code, and Workflow drafts save automatically in `localStorage` on your device only. Export your files before clearing browser storage.
- **Quick switcher:** Press `Ctrl+K` (or `Cmd+K` on macOS) anywhere to jump directly to any standalone tool.

---

## Running Locally

FixMyDoc is a zero-build static web app. Start the local server:

```bash
node tests/serve.js 8080
```

Then open [http://localhost:8080](http://localhost:8080).

---

## Automated Playwright Verification

FixMyDoc includes 35 core end-to-end tests (`tests/hub.spec.js`) plus a multi-environment verification matrix (`tests/matrix.spec.js`) covering Desktop (1920×1080, 1366×768), Mobile & Tablet touch viewports (390×844, 360×800, 768×1024), Chromium/WebKit/Firefox engines, 100% Offline mode, Slow 3G throttling, Arabic/UTF-8 PDF export, corrupted file handling, and rapid hash switching.

```bash
npm install
npx playwright install chromium webkit firefox
npm test
npm run test:matrix
```

---

## Chrome Extension (Manifest V3)

Build a clean, strict-CSP Manifest V3 package (`dist/fixmydoc-cws.zip` and `dist/unpacked/`):

```bash
npm run build:cws
npx playwright test tests/extension.spec.js
```

Store-ready `1280×800` screenshots are included in [`docs/store-assets/`](docs/store-assets/).

---

## Honest Limits

- **Complex Office layouts:** Word and PowerPoint conversion preserves headings, paragraphs, lists, tables, images, and basic slide positioning. Complex multi-column layouts, embedded charts, macros, and SmartArt are not reproduced identically.
- **Arabic & UTF-8 PDFs:** Generated PDFs automatically embed subsetted DejaVu Sans Unicode fonts for Latin, Extended Latin, Arabic, Cyrillic, Greek, and common symbols without `"?"` placeholders. Very complex right-to-left nested punctuation or CJK scripts may require a dedicated desktop typesetter.
- **Irreversible redaction:** Redact PDF permanently rasterizes pages containing redaction boxes so text underneath cannot be extracted; keep a backup of your original file.
- **PDF/A validation:** PDF/A conversion adds archival metadata, output intent, and document IDs; validate strict institutional archives with veraPDF.
- **Browser memory:** Very large PDFs (100+ high-resolution pages) depend on available browser tab RAM.

---

## Licence

MIT. See [LICENSE](LICENSE). Bundled libraries and fonts in `vendor/` keep their own licences listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
