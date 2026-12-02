import type { DesignSystem } from "../types";
import { BRAND_ELEMENTS, brandElement } from "./elements";

/** Colours a brand element may use: the project's own colours plus the brand graphics' colours. */
export interface BrandSwatch {
  name: string;
  value: string;
}
export interface BrandGradient {
  name: string;
  from: string;
  to: string;
}
export interface BrandColors {
  line?: string;
  from?: string;
  to?: string;
}

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
export const isHex = (v: unknown): v is string => typeof v === "string" && HEX.test(v.trim());
const norm = (v: string) => v.trim().toUpperCase();
const HEX_IN = /#(?:[0-9a-f]{6}|[0-9a-f]{3})\b/gi;

/** Solid swatches: design-system colours (minus hover/focus states) and the colours of the project's brand elements. */
export function brandPalette(ds: DesignSystem | undefined): BrandSwatch[] {
  const out: BrandSwatch[] = [];
  const seen = new Set<string>();
  const add = (name: string, value: string) => {
    if (!isHex(value) || seen.has(norm(value))) return;
    seen.add(norm(value));
    out.push({ name, value: norm(value) });
  };
  for (const [k, v] of Object.entries(ds?.colors ?? {})) if (!/hover|focus|active|contrast/i.test(k)) add(k, v);
  for (const g of brandGradients(ds)) {
    add(`${g.name} start`, g.from);
    add(`${g.name} end`, g.to);
  }
  const els = ds?.brandElements?.length ? ds.brandElements.map((id) => brandElement(id)).filter(Boolean) : BRAND_ELEMENTS;
  for (const el of els) if (el) add(`${el.name} line`, el.colors.line);
  return out;
}

/** Gradients from the design system's tokens (e.g. other.gradient-brand) and from the brand elements' own defaults. */
export function brandGradients(ds: DesignSystem | undefined): BrandGradient[] {
  const out: BrandGradient[] = [];
  const seen = new Set<string>();
  const add = (name: string, from: string, to: string) => {
    const key = `${norm(from)}>${norm(to)}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ name, from: norm(from), to: norm(to) });
  };
  for (const [k, v] of Object.entries({ ...(ds?.other ?? {}), ...(ds?.colors ?? {}) })) {
    if (!/gradient/i.test(v)) continue;
    const hexes = v.match(HEX_IN);
    if (hexes && hexes.length >= 2) add(k, hexes[0], hexes[hexes.length - 1]);
  }
  const els = ds?.brandElements?.length ? ds.brandElements.map((id) => brandElement(id)).filter(Boolean) : BRAND_ELEMENTS;
  for (const el of els) if (el) add(`${el.name} default`, el.colors.gradientFrom, el.colors.gradientTo);
  return out;
}

/** Keeps only valid hex values; returns undefined when nothing is overridden. */
export function cleanBrandColors(v: unknown): BrandColors | undefined {
  if (!v || typeof v !== "object") return undefined;
  const r = v as Record<string, unknown>;
  const c: BrandColors = {};
  if (isHex(r.line)) c.line = norm(r.line);
  if (isHex(r.from)) c.from = norm(r.from);
  if (isHex(r.to)) c.to = norm(r.to);
  return Object.keys(c).length ? c : undefined;
}

/** Inline CSS variables for a placement's colour overrides. */
export function brandColorVars(c: BrandColors | undefined): string {
  const clean = cleanBrandColors(c);
  if (!clean) return "";
  return [clean.line && `--bc-line:${clean.line}`, clean.from && `--bc-g1:${clean.from}`, clean.to && `--bc-g2:${clean.to}`].filter(Boolean).join(";");
}

/** The allowed colours, one line each, for Claude. */
export function brandColorsForPrompt(ds: DesignSystem | undefined): string {
  const sw = brandPalette(ds).map((s) => `${s.value} (${s.name})`).join(", ");
  const gr = brandGradients(ds).map((g) => `${g.from}→${g.to} (${g.name})`).join(", ");
  return `Allowed solid colours: ${sw}\nAllowed gradients: ${gr}`;
}
