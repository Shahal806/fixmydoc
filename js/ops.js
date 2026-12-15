// PDF operations. Everything runs in the browser: pdf-lib writes PDFs, pdf.js reads and renders them.
import { PDFDocument, StandardFonts, degrees, rgb } from "../vendor/pdf-lib.esm.min.js";
import * as pdfjs from "../vendor/pdf.min.mjs";
import { zipSync } from "../vendor/fflate.mjs";

pdfjs.GlobalWorkerOptions.workerSrc = new URL("../vendor/pdf.worker.min.mjs", import.meta.url).href;

export class UserError extends Error {}

const LOCKED = "This PDF is password-protected. Remove the password in a PDF reader first, then add it again.";

// ---------- loading ----------

export async function openForView(bytes) {
  try {
    return await pdfjs.getDocument({ data: bytes.slice(0), isEvalSupported: false }).promise;
  } catch (err) {
    if (err && err.name === "PasswordException") throw new UserError(LOCKED);
    throw new UserError("This file couldn't be read as a PDF. It may be damaged.");
  }
}

async function loadFresh(file) {
  try {
    return await PDFDocument.load(file.bytes, { updateMetadata: false });
  } catch (err) {
    if (/encrypt/i.test(String(err && err.message))) throw new UserError(LOCKED);
    throw new UserError(`“${file.name}” couldn't be opened for editing.`);
  }
}

const editCache = new WeakMap();
async function openForEdit(file) {
  if (editCache.has(file)) return editCache.get(file);
  const doc = await loadFresh(file);
  editCache.set(file, doc);
  return doc;
}

export async function renderPage(viewDoc, pageNumber, targetWidth, extraRotation = 0) {
  const page = await viewDoc.getPage(pageNumber);
  const base = page.getViewport({ scale: 1, rotation: (page.rotate + extraRotation) % 360 });
  const scale = targetWidth / base.width;
  const vp = page.getViewport({ scale, rotation: (page.rotate + extraRotation) % 360 });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(vp.width);
  canvas.height = Math.ceil(vp.height);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  page.cleanup();
  return canvas;
}

// ---------- helpers ----------

const pdfBlob = (bytes) => new Blob([bytes], { type: "application/pdf" });

export function baseName(name) {
  return name.replace(/\.[^.]+$/, "").replace(/[\\/:*?"<>|]+/g, "-").trim() || "document";
}

function zipBlob(entries) {
  const files = {};
  for (const [name, data] of entries) files[name] = [data, { level: 0 }];
  return new Blob([zipSync(files)], { type: "application/zip" });
}

const canvasToBlob = (canvas, type, quality) =>
  new Promise((resolve) => canvas.toBlob(resolve, type, quality));

// Map a point on the page as you see it (rotation applied) to PDF user space.
function toUserSpace(page, vx, vy) {
  const { width: W, height: H } = page.getSize();
  switch (((page.getRotation().angle % 360) + 360) % 360) {
    case 90: return [W - vy, vx];
    case 180: return [W - vx, H - vy];
    case 270: return [vy, H - vx];
    default: return [vx, vy];
  }
}
function visualSize(page) {
  const { width, height } = page.getSize();
  const r = ((page.getRotation().angle % 360) + 360) % 360;
  return r === 90 || r === 270 ? { width: height, height: width } : { width, height };
}
// Draw text whose box starts at visual (vx, vy), turned by visualAngle degrees, upright on screen.
function drawVisualText(page, text, { vx, vy, size, font, color, opacity, visualAngle = 0 }) {
  const rot = ((page.getRotation().angle % 360) + 360) % 360;
  const [x, y] = toUserSpace(page, vx, vy);
  page.drawText(text, { x, y, size, font, color, opacity, rotate: degrees(rot + visualAngle) });
}

// ---------- tools ----------

export async function merge(files) {
  const out = await PDFDocument.create();
  for (const file of files) {
    const src = await openForEdit(file);
    const pages = await out.copyPages(src, src.getPageIndices());
    pages.forEach((p) => out.addPage(p));
  }
  return { blob: pdfBlob(await out.save()), name: "merged.pdf" };
}

// pages: [{ file, index, turn }] in the order to keep
export async function buildFromPages(pages, name) {
  const out = await PDFDocument.create();
  for (const p of pages) {
    const src = await openForEdit(p.file);
    const [copy] = await out.copyPages(src, [p.index]);
    const current = copy.getRotation().angle;
    if (p.turn) copy.setRotation(degrees((current + p.turn) % 360));
    out.addPage(copy);
  }
  return { blob: pdfBlob(await out.save()), name };
}

export async function split(file, groups) {
  const stem = baseName(file.name);
  const src = await openForEdit(file);
  const parts = [];
  for (const g of groups) {
    const out = await PDFDocument.create();
    const pages = await out.copyPages(src, g);
    pages.forEach((p) => out.addPage(p));
    const label = g.length === 1 ? `page-${g[0] + 1}` : `pages-${g[0] + 1}-${g[g.length - 1] + 1}`;
    parts.push([`${stem}-${label}.pdf`, await out.save()]);
  }
  if (parts.length === 1) return { blob: pdfBlob(parts[0][1]), name: parts[0][0] };
  return { blob: zipBlob(parts), name: `${stem}-split.zip` };
}

const PAPER = { a4: [595.28, 841.89], letter: [612, 792] };

async function imageToEmbeddable(file) {
  const type = file.type || "";
  if (type === "image/jpeg" || type === "image/png") return { kind: type === "image/png" ? "png" : "jpg", bytes: await file.arrayBuffer() };
  // Other formats (WebP, GIF, BMP...) go through a canvas.
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) throw new UserError(`“${file.name}” isn't an image this browser can read.`);
  const c = document.createElement("canvas");
  c.width = bitmap.width; c.height = bitmap.height;
  c.getContext("2d").drawImage(bitmap, 0, 0);
  const blob = await canvasToBlob(c, "image/png");
  return { kind: "png", bytes: await blob.arrayBuffer() };
}

export async function imagesToPdf(images, { paper = "fit", margin = 0 }) {
  const out = await PDFDocument.create();
  for (const img of images) {
    const { kind, bytes } = await imageToEmbeddable(img.blob);
    const embedded = kind === "png" ? await out.embedPng(bytes) : await out.embedJpg(bytes);
    const iw = embedded.width, ih = embedded.height;
    if (paper === "fit") {
      const page = out.addPage([iw * 0.75, ih * 0.75]); // 96 dpi pixels to points
      page.drawImage(embedded, { x: 0, y: 0, width: iw * 0.75, height: ih * 0.75 });
      continue;
    }
    let [pw, ph] = PAPER[paper];
    if (iw > ih) [pw, ph] = [ph, pw]; // landscape images get landscape pages
    const page = out.addPage([pw, ph]);
    const m = margin;
    const s = Math.min((pw - 2 * m) / iw, (ph - 2 * m) / ih);
    const w = iw * s, h = ih * s;
    page.drawImage(embedded, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
  }
  const name = images.length === 1 ? `${baseName(images[0].name)}.pdf` : "images.pdf";
  return { blob: pdfBlob(await out.save()), name };
}

export async function pdfToImages(file, viewDoc, { dpi = 150, format = "png" }, onProgress) {
  const stem = baseName(file.name);
  const type = format === "jpg" ? "image/jpeg" : "image/png";
  const entries = [];
  for (let n = 1; n <= viewDoc.numPages; n++) {
    onProgress?.(n, viewDoc.numPages);
    const page = await viewDoc.getPage(n);
    const widthPx = page.getViewport({ scale: 1, rotation: page.rotate }).width * (dpi / 72);
    const canvas = await renderPage(viewDoc, n, widthPx);
    const blob = await canvasToBlob(canvas, type, 0.9);
    canvas.width = canvas.height = 0;
    entries.push([`${stem}-page-${String(n).padStart(3, "0")}.${format}`, new Uint8Array(await blob.arrayBuffer())]);
  }
  if (entries.length === 1) return { blob: new Blob([entries[0][1]], { type }), name: entries[0][0] };
  return { blob: zipBlob(entries), name: `${stem}-images.zip` };
}

export async function pdfToText(viewDoc) {
  const pages = [];
  for (let n = 1; n <= viewDoc.numPages; n++) {
    const page = await viewDoc.getPage(n);
    const content = await page.getTextContent();
    let text = "";
    for (const item of content.items) {
      if (!("str" in item)) continue;
      text += item.str;
      if (item.hasEOL) text += "\n";
    }
    pages.push(text.replace(/[ \t]+\n/g, "\n").trim());
  }
  return pages;
}

export async function watermark(file, { text, size = 48, opacity = 0.18, color = "#1D3B8F", diagonal = true }) {
  const doc = await loadFresh(file);
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  const c = hexToRgb(color);
  for (const page of doc.getPages()) {
    const { width, height } = visualSize(page);
    const angle = diagonal ? Math.atan2(height, width) * 180 / Math.PI : 0;
    const fit = Math.min(size, (Math.hypot(width, height) * (diagonal ? 0.8 : 0.85)) / Math.max(1, font.widthOfTextAtSize(text, 1)));
    const w = font.widthOfTextAtSize(text, fit);
    const h = font.heightAtSize(fit, { descender: false });
    const rad = angle * Math.PI / 180;
    // Start point so the text's centre sits on the page's centre.
    const vx = width / 2 - (Math.cos(rad) * w - Math.sin(rad) * h) / 2;
    const vy = height / 2 - (Math.sin(rad) * w + Math.cos(rad) * h) / 2;
    drawVisualText(page, text, { vx, vy, size: fit, font, color: c, opacity, visualAngle: angle });
  }
  return { blob: pdfBlob(await doc.save()), name: `${baseName(file.name)}-watermarked.pdf` };
}

export async function pageNumbers(file, { position = "bottom-center", style = "n", start = 1, size = 10 }) {
  const doc = await loadFresh(file);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = doc.getPages();
  const total = pages.length + start - 1;
  const margin = 28;
  pages.forEach((page, i) => {
    const n = i + start;
    const label = style === "of" ? `Page ${n} of ${total}` : style === "dash" ? `– ${n} –` : String(n);
    const { width, height } = visualSize(page);
    const w = font.widthOfTextAtSize(label, size);
    const [v, hpos] = position.split("-");
    const vy = v === "top" ? height - margin - size * 0.7 : margin;
    const vx = hpos === "left" ? margin : hpos === "right" ? width - margin - w : (width - w) / 2;
    drawVisualText(page, label, { vx, vy, size, font, color: rgb(0.16, 0.18, 0.17) });
  });
  return { blob: pdfBlob(await doc.save()), name: `${baseName(file.name)}-numbered.pdf` };
}

// Re-draws every page as a JPEG. Good for scans; text stops being selectable.
export async function compress(file, viewDoc, { level = "balanced" }, onProgress) {
  const settings = { light: { dpi: 150, q: 0.82 }, balanced: { dpi: 120, q: 0.7 }, strong: { dpi: 96, q: 0.55 } }[level];
  const out = await PDFDocument.create();
  for (let n = 1; n <= viewDoc.numPages; n++) {
    onProgress?.(n, viewDoc.numPages);
    const page = await viewDoc.getPage(n);
    const vp = page.getViewport({ scale: 1, rotation: page.rotate });
    const canvas = await renderPage(viewDoc, n, vp.width * (settings.dpi / 72));
    const blob = await canvasToBlob(canvas, "image/jpeg", settings.q);
    canvas.width = canvas.height = 0;
    const img = await out.embedJpg(await blob.arrayBuffer());
    const p = out.addPage([vp.width, vp.height]);
    p.drawImage(img, { x: 0, y: 0, width: vp.width, height: vp.height });
  }
  const bytes = await out.save();
  return { blob: pdfBlob(bytes), name: `${baseName(file.name)}-compressed.pdf`, before: file.bytes.byteLength, after: bytes.byteLength };
}

function hexToRgb(hex) {
  const n = parseInt(hex.replace("#", ""), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}
