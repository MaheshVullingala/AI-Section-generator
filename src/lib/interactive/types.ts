/**
 * Interactive images: an uploaded picture with regions (the parts Claude found or
 * people drew) that react to hover, tap and scroll, and can come apart as layers.
 * Region boxes are fractions of the image (0 to 1), so they survive resizing.
 */
export interface ImageRegion {
  id: string;
  /** Short name shown in the editor list. */
  label: string;
  /** Tooltip and card heading. */
  title: string;
  /** Tooltip and card text. */
  text: string;
  /** Optional link opened from the card. */
  link: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export type LayerMotion = "off" | "float" | "build" | "explode" | "parallax";
export type Ambient = "tilt" | "sweep" | "scan" | "zoom" | "pulse";
export type InteractFx = "spotlight" | "lift" | "glow" | "tooltip" | "card" | "hints" | "reveal";

export interface InteractiveImage {
  /** The original picture (a public URL once uploaded, or a data: URL without storage). */
  src: string;
  /** The picture with the parts filled in behind them, used when layers move. */
  baseSrc?: string;
  width: number;
  height: number;
  alt: string;
  heading: string;
  intro: string;
  regions: ImageRegion[];
  fx: InteractFx[];
  layers: LayerMotion;
  ambient: Ambient[];
  background: "light" | "dark";
  accent: string;
}

export const FX_OPTIONS: { id: InteractFx; label: string; help: string }[] = [
  { id: "spotlight", label: "Spotlight", help: "Dims everything except the part under the pointer" },
  { id: "lift", label: "Lift", help: "Raises the part with a shadow" },
  { id: "glow", label: "Glow edge", help: "Outlines the part in the accent colour" },
  { id: "tooltip", label: "Tooltip", help: "Shows the part's name and text on hover" },
  { id: "card", label: "Click opens card", help: "A detail card under the image, with the link" },
  { id: "hints", label: "Hint dots", help: "Pulsing dots invite a first tap, then disappear" },
  { id: "reveal", label: "Intro reveal", help: "Parts light up one by one when scrolled into view" },
];

export const LAYER_OPTIONS: { id: LayerMotion; label: string; help: string }[] = [
  { id: "off", label: "Off", help: "The picture stays still; only the interactive effects play" },
  { id: "float", label: "Float", help: "Each part drifts gently, out of step with the others" },
  { id: "build", label: "Build in", help: "Parts drop into place one by one when scrolled into view" },
  { id: "explode", label: "Spread on scroll", help: "Parts move apart as the image scrolls through the screen" },
  { id: "parallax", label: "Depth parallax", help: "Parts shift at different depths as the pointer moves" },
];

export const AMBIENT_OPTIONS: { id: Ambient; label: string; help: string }[] = [
  { id: "tilt", label: "3D tilt", help: "The whole image tilts toward the pointer" },
  { id: "sweep", label: "Light sweep", help: "A soft band of light passes across now and then" },
  { id: "scan", label: "Scan line", help: "A thin line scans down the image" },
  { id: "zoom", label: "Slow zoom", help: "A slow push-in and back" },
  { id: "pulse", label: "Glow pulse", help: "Parts glow in turn, like a signal passing through" },
];

export const DEFAULT_FX: InteractFx[] = ["spotlight", "lift", "tooltip", "card", "reveal"];

const clamp01 = (n: unknown) => Math.min(1, Math.max(0, Number(n) || 0));
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

/** Cleans a region list (from Claude, storage or the editor): boxes inside the image, sane text. */
export function cleanRegions(list: unknown): ImageRegion[] {
  if (!Array.isArray(list)) return [];
  const out: ImageRegion[] = [];
  for (const r of list.slice(0, 40) as Record<string, unknown>[]) {
    if (!r || typeof r !== "object") continue;
    const x = clamp01(r.x);
    const y = clamp01(r.y);
    const w = Math.min(clamp01(r.w), 1 - x);
    const h = Math.min(clamp01(r.h), 1 - y);
    if (w < 0.01 || h < 0.01) continue;
    const title = str(r.title, 120) || str(r.label, 60) || "Part";
    out.push({
      id: str(r.id, 40) || `r${out.length + 1}-${Math.random().toString(36).slice(2, 6)}`,
      label: str(r.label, 60) || title.slice(0, 40),
      title,
      text: str(r.text, 600),
      link: /^(https?:\/\/|\/|#|mailto:)/i.test(str(r.link, 500)) ? str(r.link, 500) : "",
      x,
      y,
      w,
      h,
    });
  }
  return out;
}
