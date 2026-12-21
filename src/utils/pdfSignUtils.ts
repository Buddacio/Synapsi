import * as pdfjsLib from 'pdfjs-dist';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import {
  PdfFormData,
  PdfFormField,
  PdfInkStroke,
  PdfPageDimension,
  SavedSignature,
} from '../types/mindmap';

const PDF_WORKER_URL =
  typeof window !== 'undefined' && window.location?.origin
    ? new URL('/pdf.worker.min.js', window.location.origin).toString()
    : '/pdf.worker.min.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = PDF_WORKER_URL;

export type LoadedPdfDoc = pdfjsLib.PDFDocumentProxy;

const SAVED_SIGNATURES_KEY = 'synapsi_saved_signatures_v1';

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.replace(/^data:[^;]+;base64,/, '');
  const binary = atob(clean);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function loadPdfDocument(bytes: Uint8Array): Promise<LoadedPdfDoc> {
  // Pass a copy because PDF.js transfers the underlying ArrayBuffer to the worker
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const loadingTask = pdfjsLib.getDocument({ data: copy });
  return await loadingTask.promise;
}

export function disposePdfDocument(doc: LoadedPdfDoc | null | undefined): void {
  if (!doc) return;
  try {
    void doc.cleanup();
    const maybeDestroy = (doc as unknown as { destroy?: () => Promise<void> }).destroy;
    if (typeof maybeDestroy === 'function') {
      void maybeDestroy.call(doc);
    }
  } catch {
    // Ignore cleanup errors on already-disposed documents
  }
}

export async function extractPdfMetadataAndThumb(
  pdfDoc: LoadedPdfDoc
): Promise<{
  pageCount: number;
  pageDimensions: PdfPageDimension[];
  firstPageThumb?: string;
}> {
  const pageCount = pdfDoc.numPages;
  const pageDimensions: PdfPageDimension[] = [];

  for (let i = 1; i <= pageCount; i++) {
    const page = await pdfDoc.getPage(i);
    const vp = page.getViewport({ scale: 1 });
    pageDimensions.push({
      width: Math.round(vp.width * 100) / 100,
      height: Math.round(vp.height * 100) / 100,
    });
  }

  let firstPageThumb: string | undefined;
  if (pageCount > 0) {
    try {
      const firstPage = await pdfDoc.getPage(1);
      const baseVp = firstPage.getViewport({ scale: 1 });
      const scale = Math.min(1, 320 / Math.max(baseVp.width, 1));
      const thumbVp = firstPage.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(thumbVp.width));
      canvas.height = Math.max(1, Math.round(thumbVp.height));
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await firstPage.render({ canvasContext: ctx, viewport: thumbVp, canvas }).promise;
        firstPageThumb = canvas.toDataURL('image/jpeg', 0.72);
      }
    } catch {
      firstPageThumb = undefined;
    }
  }

  return { pageCount, pageDimensions, firstPageThumb };
}

export async function renderPdfPageToCanvas(
  pdfDoc: LoadedPdfDoc,
  pageIndex: number,
  canvas: HTMLCanvasElement,
  scale: number
): Promise<{ cssWidth: number; cssHeight: number }> {
  const page = await pdfDoc.getPage(pageIndex + 1);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssViewport = page.getViewport({ scale });
  const renderViewport = page.getViewport({ scale: scale * dpr });

  canvas.width = Math.max(1, Math.round(renderViewport.width));
  canvas.height = Math.max(1, Math.round(renderViewport.height));
  canvas.style.width = `${Math.round(cssViewport.width)}px`;
  canvas.style.height = `${Math.round(cssViewport.height)}px`;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { cssWidth: cssViewport.width, cssHeight: cssViewport.height };
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({ canvasContext: ctx, viewport: renderViewport, canvas }).promise;
  return { cssWidth: cssViewport.width, cssHeight: cssViewport.height };
}

export async function renderPdfPageForOcr(
  pdfDoc: LoadedPdfDoc,
  pageIndex: number,
  maxWidth = 1450
): Promise<{ dataUrl: string; nativeText: string }> {
  const page = await pdfDoc.getPage(pageIndex + 1);
  const baseVp = page.getViewport({ scale: 1 });
  const scale = Math.min(2.2, maxWidth / Math.max(baseVp.width, 1));
  const vp = page.getViewport({ scale });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(vp.width));
  canvas.height = Math.max(1, Math.round(vp.height));
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Impossibile inizializzare il canvas per la scansione OCR.');
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise;

  let nativeText = '';
  try {
    const content = await page.getTextContent();
    nativeText = content.items
      .map((item) => ('str' in item ? item.str : ''))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
  } catch {
    nativeText = '';
  }

  // JPEG 0.88 keeps OCR text razor sharp while keeping payload well under server limits
  const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
  return { dataUrl, nativeText };
}

export function rasterizePdfInkStrokesForOcr(
  strokes: PdfInkStroke[],
  pageWidth: number,
  pageHeight: number
): {
  dataUrl: string;
  boundsPct: { xPct: number; yPct: number; wPct: number; hPct: number };
} | null {
  const allPts = strokes.flatMap((s) => s.points);
  if (allPts.length < 2) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of allPts) {
    if (p.xPct < minX) minX = p.xPct;
    if (p.yPct < minY) minY = p.yPct;
    if (p.xPct > maxX) maxX = p.xPct;
    if (p.yPct > maxY) maxY = p.yPct;
  }

  const padPct = 1.5;
  const x0 = Math.max(0, minX - padPct);
  const y0 = Math.max(0, minY - padPct);
  const x1 = Math.min(100, maxX + padPct);
  const y1 = Math.min(100, maxY + padPct);

  const boxW = Math.max(20, ((x1 - x0) / 100) * pageWidth);
  const boxH = Math.max(20, ((y1 - y0) / 100) * pageHeight);
  const scale = Math.min(3, Math.max(1.5, 640 / Math.max(boxW, boxH)));

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(64, Math.round(boxW * scale) + 48);
  canvas.height = Math.max(64, Math.round(boxH * scale) + 48);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  for (const st of strokes) {
    if (st.points.length < 2) continue;
    ctx.beginPath();
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = Math.max(2.6, (st.width / 1000) * pageWidth * scale * 1.35);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    st.points.forEach((p, idx) => {
      const px = 24 + (((p.xPct - x0) / 100) * pageWidth) * scale;
      const py = 24 + (((p.yPct - y0) / 100) * pageHeight) * scale;
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
  }

  return {
    dataUrl: canvas.toDataURL('image/png'),
    boundsPct: {
      xPct: Number(minX.toFixed(2)),
      yPct: Number(minY.toFixed(2)),
      wPct: Number(Math.max(16, maxX - minX + 4).toFixed(2)),
      hPct: Number(Math.max(4, maxY - minY + 1.8).toFixed(2)),
    },
  };
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  return {
    r: ((num >> 16) & 255) / 255,
    g: ((num >> 8) & 255) / 255,
    b: (num & 255) / 255,
  };
}

function isWinAnsiSafe(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code === 10 || code === 13 || code === 9) continue;
    if (code < 32 || (code > 126 && code < 160) || code > 255) {
      if (code !== 0x20ac) return false;
    }
  }
  return true;
}

function wrapTextLines(
  text: string,
  maxWidth: number,
  font: { widthOfTextAtSize: (t: string, s: number) => number },
  fontSize: number
): string[] {
  const paragraphs = text.split(/\r?\n/);
  const lines: string[] = [];

  for (const para of paragraphs) {
    if (!para.trim()) {
      lines.push('');
      continue;
    }
    const words = para.split(/\s+/);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth || !current) {
        current = candidate;
      } else {
        lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

function renderOverlayCanvasToPngBytes(
  pageWidth: number,
  pageHeight: number,
  overlayFields: PdfFormField[],
  strokes: PdfInkStroke[]
): Uint8Array | null {
  if (overlayFields.length === 0 && strokes.length === 0) return null;

  const scale = 2.5;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(pageWidth * scale));
  canvas.height = Math.max(1, Math.round(pageHeight * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.scale(scale, scale);

  // Draw checkmarks, crosses, and non-WinAnsi Unicode text fields
  for (const field of overlayFields) {
    const x = (field.xPct / 100) * pageWidth;
    const y = (field.yPct / 100) * pageHeight;
    const w = (field.wPct / 100) * pageWidth;
    const h = (field.hPct / 100) * pageHeight;

    if (field.kind === 'checkbox' && field.value === 'true') {
      const side = Math.min(w, h);
      const cx = x + w / 2;
      const cy = y + h / 2;
      const r = side * 0.36;
      ctx.beginPath();
      ctx.strokeStyle = field.color || '#0F172A';
      ctx.lineWidth = Math.max(1.8, side * 0.14);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.moveTo(cx - r * 0.9, cy + r * 0.05);
      ctx.lineTo(cx - r * 0.2, cy + r * 0.75);
      ctx.lineTo(cx + r * 0.95, cy - r * 0.72);
      ctx.stroke();
    } else if (field.kind === 'cross' && field.value === 'true') {
      const side = Math.min(w, h);
      const cx = x + w / 2;
      const cy = y + h / 2;
      const r = side * 0.32;
      ctx.beginPath();
      ctx.strokeStyle = field.color || '#0F172A';
      ctx.lineWidth = Math.max(1.8, side * 0.14);
      ctx.lineCap = 'round';
      ctx.moveTo(cx - r, cy - r);
      ctx.lineTo(cx + r, cy + r);
      ctx.moveTo(cx + r, cy - r);
      ctx.lineTo(cx - r, cy + r);
      ctx.stroke();
    } else if ((field.kind === 'text' || field.kind === 'date') && field.value.trim()) {
      const displayVal = field.uppercase
        ? field.value.toLocaleUpperCase('it-IT')
        : field.value;
      const fontSize = Math.max(7, field.fontSize || 12);
      ctx.font = `${field.bold ? '700' : '400'} ${fontSize}px "Plus Jakarta Sans", Arial, sans-serif`;
      ctx.fillStyle = field.color || '#0F172A';
      ctx.textBaseline = 'top';
      const lineHeight = fontSize * 1.25;
      const words = displayVal.split(/\s+/);
      let line = '';
      let cursorY = y + 2;
      for (const word of words) {
        const test = line ? `${line} ${word}` : word;
        if (ctx.measureText(test).width > Math.max(20, w - 4) && line) {
          ctx.fillText(line, x + 2, cursorY);
          line = word;
          cursorY += lineHeight;
        } else {
          line = test;
        }
      }
      if (line) {
        ctx.fillText(line, x + 2, cursorY);
      }
    }
  }

  // Draw freehand ink strokes
  for (const st of strokes) {
    if (st.points.length < 2) continue;
    ctx.beginPath();
    ctx.strokeStyle = st.color || '#1D4ED8';
    ctx.lineWidth = Math.max(1.1, (st.width / 1000) * pageWidth);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    st.points.forEach((p, idx) => {
      const px = (p.xPct / 100) * pageWidth;
      const py = (p.yPct / 100) * pageHeight;
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
  }

  const dataUrl = canvas.toDataURL('image/png');
  return base64ToUint8Array(dataUrl);
}

export async function exportCompiledPdf(
  originalBytes: Uint8Array,
  pdfForm: PdfFormData,
  outputBaseName: string
): Promise<void> {
  const pdfDoc = await PDFDocument.load(originalBytes, { ignoreEncryption: true });
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const pages = pdfDoc.getPages();

  const embeddedPngCache = new Map<string, Awaited<ReturnType<PDFDocument['embedPng']>>>();

  for (let pageIndex = 0; pageIndex < pages.length; pageIndex++) {
    const page = pages[pageIndex];
    const { width: pageWidth, height: pageHeight } = page.getSize();
    const pageFields = pdfForm.fields.filter((f) => f.pageIndex === pageIndex);
    const pageStrokes = pdfForm.strokes.filter((s) => s.pageIndex === pageIndex);

    const canvasFallbackFields: PdfFormField[] = [];

    for (const field of pageFields) {
      const boxX = (field.xPct / 100) * pageWidth;
      const boxTopY = (field.yPct / 100) * pageHeight;
      const boxW = (field.wPct / 100) * pageWidth;
      const boxH = (field.hPct / 100) * pageHeight;

      if (field.kind === 'signature') {
        if (!field.signatureDataUrl) continue;
        try {
          let pngImage = embeddedPngCache.get(field.signatureDataUrl);
          if (!pngImage) {
            const pngBytes = base64ToUint8Array(field.signatureDataUrl);
            pngImage = await pdfDoc.embedPng(pngBytes);
            embeddedPngCache.set(field.signatureDataUrl, pngImage);
          }
          const imgRatio = pngImage.width / Math.max(1, pngImage.height);
          const boxRatio = boxW / Math.max(1, boxH);
          let drawW = boxW;
          let drawH = boxH;
          if (imgRatio > boxRatio) {
            drawH = boxW / imgRatio;
          } else {
            drawW = boxH * imgRatio;
          }
          const drawX = boxX + (boxW - drawW) / 2;
          const drawY = pageHeight - boxTopY - boxH + (boxH - drawH) / 2;
          page.drawImage(pngImage, {
            x: drawX,
            y: drawY,
            width: drawW,
            height: drawH,
          });
        } catch (err) {
          console.warn('Errore embed firma PNG:', err);
        }
        continue;
      }

      if (field.kind === 'checkbox' || field.kind === 'cross') {
        if (field.value === 'true') {
          canvasFallbackFields.push(field);
        }
        continue;
      }

      const rawText = field.value.trim();
      if (!rawText) continue;
      const displayVal = field.uppercase ? rawText.toLocaleUpperCase('it-IT') : rawText;

      if (!isWinAnsiSafe(displayVal)) {
        canvasFallbackFields.push(field);
        continue;
      }

      const font = field.bold ? fontBold : fontRegular;
      const fontSize = Math.max(7, Math.min(36, field.fontSize || 12));
      const { r, g, b } = hexToRgb(field.color || '#0F172A');
      const lines = wrapTextLines(displayVal, Math.max(24, boxW - 4), font, fontSize);
      const lineHeight = fontSize * 1.24;

      lines.forEach((line, lineIdx) => {
        if (!line) return;
        const pdfY = pageHeight - boxTopY - fontSize - lineIdx * lineHeight - 2;
        if (pdfY < 4) return;
        page.drawText(line, {
          x: boxX + 2,
          y: pdfY,
          size: fontSize,
          font,
          color: rgb(r, g, b),
        });
      });
    }

    const overlayBytes = renderOverlayCanvasToPngBytes(
      pageWidth,
      pageHeight,
      canvasFallbackFields,
      pageStrokes
    );
    if (overlayBytes) {
      const overlayImg = await pdfDoc.embedPng(overlayBytes);
      page.drawImage(overlayImg, {
        x: 0,
        y: 0,
        width: pageWidth,
        height: pageHeight,
      });
    }
  }

  const outBytes = await pdfDoc.save();
  const blob = new Blob([new Uint8Array(outBytes)], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeBase = (outputBaseName || 'documento')
    .replace(/\.pdf$/i, '')
    .replace(/[^a-zA-Z0-9À-ÿ _-]/g, '')
    .trim();
  a.href = url;
  a.download = `${safeBase || 'documento'}-compilato-firmato.pdf`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function loadSavedSignatures(): SavedSignature[] {
  try {
    const raw = localStorage.getItem(SAVED_SIGNATURES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedSignature[];
    return Array.isArray(parsed)
      ? parsed.filter((s) => Boolean(s && s.id && s.dataUrl))
      : [];
  } catch {
    return [];
  }
}

export function saveSavedSignatures(list: SavedSignature[]): void {
  try {
    localStorage.setItem(SAVED_SIGNATURES_KEY, JSON.stringify(list.slice(0, 12)));
  } catch {
    // Ignore quota error
  }
}

export function cropCanvasToTransparentPng(source: HTMLCanvasElement, padding = 10): string | null {
  const ctx = source.getContext('2d');
  if (!ctx) return null;
  const { width, height } = source;
  const data = ctx.getImageData(0, 0, width, height).data;

  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  let found = false;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const alpha = data[(y * width + x) * 4 + 3];
      if (alpha > 12) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
        found = true;
      }
    }
  }

  if (!found) return null;

  const cropX = Math.max(0, minX - padding);
  const cropY = Math.max(0, minY - padding);
  const cropW = Math.min(width - cropX, maxX - minX + padding * 2);
  const cropH = Math.min(height - cropY, maxY - minY + padding * 2);

  const out = document.createElement('canvas');
  out.width = Math.max(1, cropW);
  out.height = Math.max(1, cropH);
  const outCtx = out.getContext('2d');
  if (!outCtx) return null;
  outCtx.drawImage(source, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);
  return out.toDataURL('image/png');
}

export function processUploadedSignatureImage(
  img: HTMLImageElement,
  removeWhiteBg: boolean,
  threshold = 225
): string | null {
  const maxDim = 900;
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
  const w = Math.max(1, Math.round((img.naturalWidth || 300) * scale));
  const h = Math.max(1, Math.round((img.naturalHeight || 120) * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, w, h);

  if (removeWhiteBg) {
    const imgData = ctx.getImageData(0, 0, w, h);
    const d = imgData.data;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (lum >= threshold) {
        d[i + 3] = 0;
      } else if (lum > threshold - 45) {
        const factor = (threshold - lum) / 45;
        d[i + 3] = Math.round(d[i + 3] * factor);
      }
    }
    ctx.putImageData(imgData, 0, 0);
  }

  return cropCanvasToTransparentPng(canvas, 8) ?? canvas.toDataURL('image/png');
}
