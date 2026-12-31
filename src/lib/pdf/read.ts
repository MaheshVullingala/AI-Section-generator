"use client";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { PageBox } from "./types";

/**
 * Reading PDFs in the browser with pdf.js: page pictures for Claude, the page's own text
 * (so small print and figures in tables are read exactly), and crops of figures.
 * The PDF itself never leaves the browser; only page pictures and text are sent.
 */

/** Decoders for JPEG2000 and fax-type (JBIG2) pictures, common in scans. Without them those pages come out white. */
const DECODERS: Record<string, () => URL> = {
  "openjpeg.wasm": () => new URL("pdfjs-dist/wasm/openjpeg.wasm", import.meta.url),
  "jbig2.wasm": () => new URL("pdfjs-dist/wasm/jbig2.wasm", import.meta.url),
};
class Decoders {
  async fetch({ filename }: { filename: string }): Promise<Uint8Array> {
    const url = DECODERS[filename]?.();
    if (!url) throw new Error(`${filename} isn't part of Imagio.`);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Couldn't load ${filename} (${res.status}).`);
    return new Uint8Array(await res.arrayBuffer());
  }
}

let lib: Promise<typeof import("pdfjs-dist")> | null = null;
function pdfjs() {
  lib ??= import("pdfjs-dist").then((m) => {
    m.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
    return m;
  });
  return lib;
}

export const MAX_PAGES = 120;
export const MAX_BYTES = 80 * 1024 * 1024;

export async function openPdf(file: File): Promise<PDFDocumentProxy> {
  if (file.size > MAX_BYTES) throw new Error(`${file.name} is over 80 MB. Split it or compress it first.`);
  const { getDocument } = await pdfjs();
  try {
    return await getDocument({ data: new Uint8Array(await file.arrayBuffer()), BinaryDataFactory: Decoders, useWorkerFetch: false }).promise;
  } catch (e) {
    const msg = (e as Error).message || "";
    if (/password/i.test(msg)) throw new Error(`${file.name} is password protected. Remove the password and try again.`);
    throw new Error(`${file.name} couldn't be opened as a PDF.`);
  }
}

async function renderCanvas(doc: PDFDocumentProxy, n: number, longSide: number): Promise<HTMLCanvasElement> {
  const page = await doc.getPage(n);
  const base = page.getViewport({ scale: 1 });
  const scale = Math.min(4, longSide / Math.max(base.width, base.height));
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas: null, canvasContext: ctx, viewport }).promise;
  page.cleanup();
  return canvas;
}

export interface PageRead {
  n: number;
  /** JPEG data: URL of the page, for Claude. */
  image: string;
  width: number;
  height: number;
  /** The page's own text layer (empty for scanned pages). */
  text: string;
}

/** One page as Claude sees it: a picture (about 1100 px on its long side) and its text. */
export async function readPage(doc: PDFDocumentProxy, n: number): Promise<PageRead> {
  const canvas = await renderCanvas(doc, n, 1100);
  const image = canvas.toDataURL("image/jpeg", 0.72);
  const page = await doc.getPage(n);
  const content = await page.getTextContent();
  let text = "";
  for (const item of content.items) {
    if (!("str" in item)) continue;
    text += item.str + (item.hasEOL ? "\n" : item.str.endsWith(" ") ? "" : " ");
  }
  text = text.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, 14000);
  return { n, image, width: canvas.width, height: canvas.height, text };
}

/** Cuts a figure out of a page at a good resolution (about 1800 px across the page). */
export async function cropFigure(doc: PDFDocumentProxy, n: number, box: PageBox): Promise<File> {
  const page = await renderCanvas(doc, n, 2200);
  // A little room around the box, since Claude's boxes can be tight.
  const pad = 0.008;
  const x = Math.max(0, box.x - pad) * page.width;
  const y = Math.max(0, box.y - pad) * page.height;
  const w = Math.min(page.width - x, (box.w + pad * 2) * page.width);
  const h = Math.min(page.height - y, (box.h + pad * 2) * page.height);
  const scale = Math.min(1, 1600 / Math.max(w, h));
  const out = document.createElement("canvas");
  out.width = Math.max(1, Math.round(w * scale));
  out.height = Math.max(1, Math.round(h * scale));
  out.getContext("2d")!.drawImage(page, x, y, w, h, 0, 0, out.width, out.height);
  const blob = await new Promise<Blob>((res, rej) => out.toBlob((b) => (b ? res(b) : rej(new Error("Couldn't cut out a figure."))), "image/jpeg", 0.88));
  return new File([blob], `figure-p${n}.jpg`, { type: "image/jpeg" });
}
