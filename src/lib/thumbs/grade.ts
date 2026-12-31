/**
 * Thumbnail image processing, all in the browser (no Claude tokens):
 * crop maths, high-quality resampling, colour grading, denoise and sharpening.
 */

export interface Grade {
  /** Stretch black and white points and balance colour casts, from the image's own statistics. */
  auto: boolean;
  exposure: number; // -100..100 (±1 stop)
  contrast: number; // -100..100
  highlights: number; // -100..100
  shadows: number; // -100..100
  warmth: number; // -100..100
  tint: number; // -100..100 (negative = green, positive = magenta)
  saturation: number; // -100..100
  vibrance: number; // -100..100
  denoise: number; // 0..100
  sharpen: number; // 0..100
}

export const NEUTRAL: Grade = {
  auto: false,
  exposure: 0,
  contrast: 0,
  highlights: 0,
  shadows: 0,
  warmth: 0,
  tint: 0,
  saturation: 0,
  vibrance: 0,
  denoise: 0,
  sharpen: 0,
};

export const PRESETS: { id: string; label: string; grade: Grade }[] = [
  { id: "original", label: "Original", grade: NEUTRAL },
  { id: "enhance", label: "Auto enhance", grade: { ...NEUTRAL, auto: true, contrast: 8, vibrance: 15, denoise: 20, sharpen: 35 } },
  { id: "clean", label: "Bright & clean", grade: { ...NEUTRAL, auto: true, exposure: 18, contrast: 6, shadows: 25, highlights: -15, vibrance: 10, sharpen: 30 } },
  { id: "punchy", label: "Punchy", grade: { ...NEUTRAL, auto: true, contrast: 28, shadows: 10, saturation: 10, vibrance: 30, sharpen: 45 } },
  { id: "cool", label: "Cool tech", grade: { ...NEUTRAL, auto: true, contrast: 15, warmth: -28, tint: -4, vibrance: 15, sharpen: 35 } },
  { id: "warm", label: "Warm", grade: { ...NEUTRAL, auto: true, contrast: 10, warmth: 26, vibrance: 12, sharpen: 30 } },
  { id: "soft", label: "Soft & muted", grade: { ...NEUTRAL, auto: true, contrast: -12, highlights: -20, shadows: 18, saturation: -22, denoise: 30, sharpen: 15 } },
  { id: "mono", label: "Black & white", grade: { ...NEUTRAL, auto: true, contrast: 22, saturation: -100, sharpen: 35 } },
];

export const SLIDERS: { key: Exclude<keyof Grade, "auto">; label: string; min: number }[] = [
  { key: "exposure", label: "Exposure", min: -100 },
  { key: "contrast", label: "Contrast", min: -100 },
  { key: "highlights", label: "Highlights", min: -100 },
  { key: "shadows", label: "Shadows", min: -100 },
  { key: "warmth", label: "Warmth", min: -100 },
  { key: "tint", label: "Tint", min: -100 },
  { key: "saturation", label: "Saturation", min: -100 },
  { key: "vibrance", label: "Vibrance", min: -100 },
  { key: "denoise", label: "Clean up noise", min: 0 },
  { key: "sharpen", label: "Sharpen", min: 0 },
];

export interface Size {
  w: number;
  h: number;
}

/** Crop for one aspect ratio: zoom ≥ 1 and the centre, as fractions of the source. */
export interface Crop {
  zoom: number;
  cx: number;
  cy: number;
}

export const DEFAULT_CROP: Crop = { zoom: 1, cx: 0.5, cy: 0.5 };

/** Sizes that share a ratio share one crop. */
export const ratioKey = (s: Size) => (s.w / s.h).toFixed(3);

/** The source rectangle (in source pixels) that a crop selects for a ratio. */
export function cropRect(srcW: number, srcH: number, ratio: number, crop: Crop) {
  let w = srcW;
  let h = srcW / ratio;
  if (h > srcH) {
    h = srcH;
    w = srcH * ratio;
  }
  w /= crop.zoom;
  h /= crop.zoom;
  const x = Math.min(Math.max(crop.cx * srcW - w / 2, 0), srcW - w);
  const y = Math.min(Math.max(crop.cy * srcH - h / 2, 0), srcH - h);
  return { x, y, w, h };
}

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

/**
 * Crop and resize with good quality: big reductions go down in halves, so the browser's
 * resampler never skips source pixels (a single large drawImage step aliases and looks crunchy).
 */
export function resample(src: CanvasImageSource, rect: { x: number; y: number; w: number; h: number }, out: Size): HTMLCanvasElement {
  let cur = canvas(rect.w, rect.h);
  let ctx = cur.getContext("2d")!;
  ctx.drawImage(src, rect.x, rect.y, rect.w, rect.h, 0, 0, cur.width, cur.height);
  while (cur.width / 2 >= out.w && cur.height / 2 >= out.h) {
    const half = canvas(cur.width / 2, cur.height / 2);
    const hctx = half.getContext("2d")!;
    hctx.imageSmoothingEnabled = true;
    hctx.imageSmoothingQuality = "high";
    hctx.drawImage(cur, 0, 0, half.width, half.height);
    cur = half;
  }
  const fin = canvas(out.w, out.h);
  ctx = fin.getContext("2d")!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(cur, 0, 0, fin.width, fin.height);
  return fin;
}

/** Image statistics behind Auto: luminance black/white points and the grey-world channel gains. */
export interface Stats {
  black: number;
  white: number;
  gains: [number, number, number];
}

export function analyse(img: ImageData): Stats {
  const d = img.data;
  const hist = new Uint32Array(256);
  let r = 0,
    g = 0,
    b = 0,
    n = 0;
  const step = Math.max(1, Math.floor(d.length / 4 / 200_000)) * 4;
  for (let i = 0; i < d.length; i += step) {
    const l = Math.round(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]);
    hist[l]++;
    r += d[i];
    g += d[i + 1];
    b += d[i + 2];
    n++;
  }
  const pct = (p: number) => {
    let acc = 0;
    for (let v = 0; v < 256; v++) {
      acc += hist[v];
      if (acc >= n * p) return v;
    }
    return 255;
  };
  // Don't stretch past what the image can take: keep at least a 64-level spread.
  let black = Math.min(pct(0.004), 60);
  let white = Math.max(pct(0.996), 195);
  if (white - black < 64) {
    black = 0;
    white = 255;
  }
  const mean = (r + g + b) / (3 * n || 1);
  // Grey world, half strength and clamped, so a deliberately blue or orange scene keeps its mood.
  const gain = (c: number) => Math.min(1.12, Math.max(0.88, 1 + ((mean / (c / n || 1)) - 1) * 0.5));
  return { black, white, gains: [gain(r), gain(g), gain(b)] };
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Edge-preserving smoothing: pixels are pulled toward their 3×3 average only where the neighbourhood is flat. */
function denoise(img: ImageData, amount: number) {
  if (amount <= 0) return;
  const { width: w, height: h, data: d } = img;
  const src = new Uint8ClampedArray(d);
  const t = 6 + amount * 0.22; // edge threshold in levels
  const k = amount / 100;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) sum += src[i + (dy * w + dx) * 4 + c];
        const avg = sum / 9;
        const diff = Math.abs(src[i + c] - avg);
        const wgt = diff < t ? k * (1 - diff / t) : 0;
        d[i + c] = src[i + c] + (avg - src[i + c]) * wgt;
      }
    }
  }
}

/** Unsharp mask on luminance-ish detail, radius ~1px, with a small threshold so flat areas stay clean. */
function sharpen(img: ImageData, amount: number) {
  if (amount <= 0) return;
  const { width: w, height: h, data: d } = img;
  const src = new Uint8ClampedArray(d);
  const k = (amount / 100) * 1.4;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        const p = i + c;
        const blur =
          (4 * src[p] +
            2 * (src[p - 4] + src[p + 4] + src[p - w * 4] + src[p + w * 4]) +
            (src[p - w * 4 - 4] + src[p - w * 4 + 4] + src[p + w * 4 - 4] + src[p + w * 4 + 4])) /
          16;
        const detail = src[p] - blur;
        if (Math.abs(detail) > 2) d[p] = src[p] + detail * k;
      }
    }
  }
}

/** Colour grade in place. `stats` come from the uncropped source so every size grades the same way. */
export function applyGrade(img: ImageData, g: Grade, stats: Stats) {
  denoise(img, g.denoise);
  const d = img.data;
  const black = g.auto ? stats.black / 255 : 0;
  const range = g.auto ? (stats.white - stats.black) / 255 : 1;
  const wb = g.auto ? stats.gains : [1, 1, 1];
  const exp = Math.pow(2, g.exposure / 100);
  const warm = g.warmth / 100;
  const tint = g.tint / 100;
  const gainR = wb[0] * (1 + warm * 0.12) * (1 + tint * 0.04);
  const gainG = wb[1] * (1 - tint * 0.08);
  const gainB = wb[2] * (1 - warm * 0.12) * (1 + tint * 0.04);
  const con = g.contrast / 100;
  const hi = g.highlights / 100;
  const sh = g.shadows / 100;
  const sat = 1 + g.saturation / 100;
  const vib = g.vibrance / 100;

  // Tone curve as a LUT over luminance 0..1 (1024 steps).
  const N = 1024;
  const lut = new Float32Array(N + 1);
  for (let i = 0; i <= N; i++) {
    let v = i / N;
    v = v * exp;
    // Contrast: smooth S-curve around mid grey.
    if (con !== 0) {
      const s = clamp01(v);
      const curve = s < 0.5 ? 2 * s * s : 1 - 2 * (1 - s) * (1 - s);
      v = con > 0 ? s + (curve - s) * con : 0.5 + (s - 0.5) * (1 + con * 0.6);
    }
    const s = clamp01(v);
    v += sh * 0.45 * Math.pow(1 - s, 2.5) * s * 2; // lifts/darkens shadows without moving pure black
    v += hi * 0.45 * Math.pow(s, 2.5) * (1 - s) * 2 + (hi < 0 ? hi * 0.06 * Math.pow(s, 6) : 0);
    lut[i] = clamp01(v);
  }

  for (let i = 0; i < d.length; i += 4) {
    let r = d[i] / 255,
      gg = d[i + 1] / 255,
      b = d[i + 2] / 255;
    r = clamp01(((r - black) / range) * gainR);
    gg = clamp01(((gg - black) / range) * gainG);
    b = clamp01(((b - black) / range) * gainB);
    const l = 0.2126 * r + 0.7152 * gg + 0.0722 * b;
    const nl = lut[Math.round(l * N)];
    const f = l > 1e-4 ? nl / l : 0;
    r = l > 1e-4 ? r * f : nl;
    gg = l > 1e-4 ? gg * f : nl;
    b = l > 1e-4 ? b * f : nl;
    // Saturation and vibrance (vibrance favours muted colours and spares skin-ish reds a little).
    const mx = Math.max(r, gg, b),
      mn = Math.min(r, gg, b);
    const cs = mx - mn;
    const amt = sat * (1 + vib * (1 - cs) * (r >= gg && r >= b ? 0.7 : 1));
    if (amt !== 1) {
      const l2 = 0.2126 * r + 0.7152 * gg + 0.0722 * b;
      r = l2 + (r - l2) * amt;
      gg = l2 + (gg - l2) * amt;
      b = l2 + (b - l2) * amt;
    }
    d[i] = clamp01(r) * 255;
    d[i + 1] = clamp01(gg) * 255;
    d[i + 2] = clamp01(b) * 255;
  }
  sharpen(img, g.sharpen);
}

/** One finished thumbnail: crop, resize, grade. */
export function renderThumb(src: CanvasImageSource, srcW: number, srcH: number, size: Size, crop: Crop, grade: Grade, stats: Stats, graded = true): HTMLCanvasElement {
  const rect = cropRect(srcW, srcH, size.w / size.h, crop);
  const out = resample(src, rect, size);
  if (!graded) return out;
  const ctx = out.getContext("2d", { willReadFrequently: true })!;
  const img = ctx.getImageData(0, 0, out.width, out.height);
  applyGrade(img, grade, stats);
  ctx.putImageData(img, 0, 0);
  return out;
}

/** Statistics from a downscaled copy of the whole source (fast, and stable across crops). */
export function sourceStats(src: CanvasImageSource, w: number, h: number): Stats {
  const scale = Math.min(1, 640 / Math.max(w, h));
  const c = canvas(w * scale, h * scale);
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return analyse(ctx.getImageData(0, 0, c.width, c.height));
}

export type Format = "jpeg" | "png" | "webp";

export function toBlob(c: HTMLCanvasElement, format: Format, quality: number): Promise<Blob> {
  let out = c;
  if (format === "jpeg") {
    // JPG has no see-through pixels: put them on white, or the browser makes them black.
    out = canvas(c.width, c.height);
    const ctx = out.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(c, 0, 0);
  }
  return new Promise((res, rej) => out.toBlob((b) => (b ? res(b) : rej(new Error("Couldn't encode the image."))), `image/${format}`, quality));
}
