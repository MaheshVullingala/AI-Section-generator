"use client";
import type { ImageRegion } from "./types";

/**
 * Makes the picture that sits behind moving layers: every part is painted over with
 * the colours around it and blurred, so a part that moves leaves a soft smear of
 * background instead of a copy of itself. Returns a JPEG data: URL.
 */
export async function fillBehindParts(src: string, regions: ImageRegion[], maxSide = 2000): Promise<string> {
  const img = await new Promise<HTMLImageElement>((res, rej) => {
    const i = new Image();
    i.crossOrigin = "anonymous";
    i.onload = () => res(i);
    i.onerror = () => rej(new Error("Couldn't read the image to fill behind the parts."));
    i.src = src;
  });
  const k = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const W = Math.round(img.naturalWidth * k);
  const H = Math.round(img.naturalHeight * k);
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, W, H);
  const px = ctx.getImageData(0, 0, W, H).data;

  /** Average colour of a thin ring just outside a box. */
  const ring = (x0: number, y0: number, x1: number, y1: number) => {
    let r = 0, g = 0, b = 0, n = 0;
    const add = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= W || y >= H) return;
      const o = (y * W + x) * 4;
      r += px[o];
      g += px[o + 1];
      b += px[o + 2];
      n++;
    };
    const step = Math.max(1, Math.round((x1 - x0 + y1 - y0) / 200));
    for (let d = 2; d <= 5; d += 3) {
      for (let x = x0; x <= x1; x += step) {
        add(x, y0 - d);
        add(x, y1 + d);
      }
      for (let y = y0; y <= y1; y += step) {
        add(x0 - d, y);
        add(x1 + d, y);
      }
    }
    return n ? `rgb(${Math.round(r / n)},${Math.round(g / n)},${Math.round(b / n)})` : "#000";
  };

  const boxes = regions.map((r) => {
    const x0 = Math.max(0, Math.floor(r.x * W) - 2);
    const y0 = Math.max(0, Math.floor(r.y * H) - 2);
    const x1 = Math.min(W - 1, Math.ceil((r.x + r.w) * W) + 2);
    const y1 = Math.min(H - 1, Math.ceil((r.y + r.h) * H) + 2);
    return { x0, y0, x1, y1, color: ring(x0, y0, x1, y1) };
  });
  for (const b of boxes) {
    ctx.fillStyle = b.color;
    ctx.fillRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0);
  }
  // Soften: a blurred copy, drawn only inside the filled boxes (a little past their edges).
  const blur = document.createElement("canvas");
  blur.width = W;
  blur.height = H;
  const bctx = blur.getContext("2d")!;
  bctx.filter = `blur(${Math.max(6, Math.round(Math.max(W, H) / 90))}px)`;
  bctx.drawImage(c, 0, 0);
  ctx.save();
  ctx.beginPath();
  const pad = Math.round(Math.max(W, H) / 200);
  for (const b of boxes) ctx.rect(b.x0 - pad, b.y0 - pad, b.x1 - b.x0 + pad * 2, b.y1 - b.y0 + pad * 2);
  ctx.clip();
  ctx.drawImage(blur, 0, 0);
  // Darken a touch so the gap reads as depth under the parts.
  ctx.fillStyle = "rgba(0,0,0,.18)";
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
  return c.toDataURL("image/jpeg", 0.86);
}

/** Turns a data: URL into a File for upload. */
export function dataUrlToFile(dataUrl: string, name: string): File {
  const [head, body] = dataUrl.split(",");
  const type = head.match(/data:([^;]+)/)?.[1] ?? "image/jpeg";
  const bin = atob(body);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new File([bytes], name, { type });
}
