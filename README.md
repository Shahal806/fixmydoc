# PDF Desk

Everyday PDF jobs in the browser: merge, split, rearrange pages, convert to and from images, pull out text, add a watermark or page numbers, and shrink scans.

Your files never leave your device. There's no server and no upload. All the work happens in the page itself.

## Tools

| Tool | What it does |
| --- | --- |
| Merge | Combine several PDFs into one, in the order you set. |
| Rearrange pages | Drag pages around, turn them, or take them out. Pages from more than one PDF can be mixed. |
| Split | Cut between any two pages, every page, or every few pages. Several parts download as a .zip. |
| Images to PDF | One page per image, at the image's own size or on A4/Letter. |
| PDF to images | Every page as PNG or JPG, at screen, standard or print sharpness. |
| PDF to text | Copy or save the text. Scanned PDFs have no text to pull out (no OCR yet). |
| Watermark | The same text across every page, diagonal or straight. |
| Page numbers | Six positions and three styles. Turned pages are numbered the right way up. |
| Compress | Redraws pages as images to shrink scans. Text stops being selectable, and it won't download a file that would come out bigger. |

Password-protected PDFs aren't supported. Remove the password in a PDF reader first.

## Run it yourself

It's a static site with no build step and no dependencies to install. Browsers block the PDF engine when a page is opened straight from disk, so serve the folder:

```
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Built with

- [pdf-lib](https://github.com/Hopding/pdf-lib) (MIT) for writing PDFs
- [PDF.js](https://github.com/mozilla/pdf.js) (Apache 2.0) for reading and drawing pages
- [fflate](https://github.com/101arrowz/fflate) (MIT) for .zip downloads
- [Schibsted Grotesk](https://github.com/schibsted/schibsted-grotesk) (SIL OFL 1.1) for the type

Copies of these are kept in `vendor/` and `fonts/` with their licences, so the app works offline.

## Licence

MIT. See [LICENSE](LICENSE).
