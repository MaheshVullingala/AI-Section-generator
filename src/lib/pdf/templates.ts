import { splitList } from "../scene/compile";
import type { DesignSystem } from "../types";

/**
 * A PDF template decides how a converted document looks: a few layout choices, which
 * design-system colours play which role, and (for templates Claude designs) extra CSS.
 * The page structure is always the same (see render.ts), so any document fits any template.
 */
export interface PdfStyle {
  /** Title area: a full-width colour band, plain on the page, or split with an accent edge. */
  hero: "band" | "plain" | "split";
  /** Contents list beside the text on wide screens (shown when there are 3 or more sections). */
  toc: boolean;
  headings: "plain" | "bar" | "underline" | "numbered";
  tables: "lined" | "striped" | "boxed";
  specs: "grid" | "table";
  density: "comfortable" | "compact";
  /** Widest the page content gets, in px. */
  maxWidth: number;
}

/** Colour roles in a template, each mapped to a design-system colour name. */
export const ROLES = ["accent", "ink", "muted", "surface", "line", "heroBg", "heroInk"] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_LABELS: Record<Role, string> = {
  accent: "Accent (links, bars, buttons)",
  ink: "Text",
  muted: "Secondary text",
  surface: "Panels and striped rows",
  line: "Lines and borders",
  heroBg: "Title band",
  heroInk: "Text on the title band",
};

export interface PdfTemplate {
  id: string;
  name: string;
  description: string;
  /** Built-in templates come with Imagio; custom ones are saved on a project. */
  kind: "builtin" | "custom";
  style: PdfStyle;
  /** Role -> design-system colour name. Missing roles are picked from the design system. */
  roles: Partial<Record<Role, string>>;
  /** Extra CSS using only the .pd-* classes, already cleaned (see cleanTemplateCss). */
  css: string;
  createdBy?: string;
  createdAt: number;
}

export const DEFAULT_STYLE: PdfStyle = { hero: "plain", toc: true, headings: "underline", tables: "lined", specs: "table", density: "comfortable", maxWidth: 1120 };

export const BUILTIN_TEMPLATES: PdfTemplate[] = [
  {
    id: "builtin-article",
    name: "Article",
    description: "Clean reading page with a contents list. Good for guides, white papers and long documents.",
    kind: "builtin",
    style: { hero: "plain", toc: true, headings: "underline", tables: "lined", specs: "table", density: "comfortable", maxWidth: 1160 },
    roles: {},
    css: "",
    createdAt: 0,
  },
  {
    id: "builtin-datasheet",
    name: "Datasheet",
    description: "Compact page with a colour title band, striped tables and a spec grid. Good for product and IP datasheets.",
    kind: "builtin",
    style: { hero: "band", toc: false, headings: "bar", tables: "striped", specs: "grid", density: "compact", maxWidth: 1200 },
    roles: {},
    css: "",
    createdAt: 0,
  },
  {
    id: "builtin-brochure",
    name: "Brochure",
    description: "Open, visual page with large headings, boxed tables and feature callouts. Good for brochures and solution briefs.",
    kind: "builtin",
    style: { hero: "split", toc: false, headings: "plain", tables: "boxed", specs: "grid", density: "comfortable", maxWidth: 1080 },
    roles: {},
    css: "",
    createdAt: 0,
  },
  {
    id: "builtin-whitepaper",
    name: "White paper",
    description: "Numbered sections with a contents list and a formal title band. Good for technical papers and reports.",
    kind: "builtin",
    style: { hero: "band", toc: true, headings: "numbered", tables: "lined", specs: "table", density: "comfortable", maxWidth: 1180 },
    roles: {},
    css: "",
    createdAt: 0,
  },
];

const pick = <T extends string>(v: unknown, options: readonly T[], fallback: T): T => (options.includes(v as T) ? (v as T) : fallback);

/** Fills gaps and drops anything not allowed in a style. */
export function cleanStyle(raw: unknown, base: PdfStyle = DEFAULT_STYLE): PdfStyle {
  const s = (raw ?? {}) as Record<string, unknown>;
  const width = Number(s.maxWidth);
  return {
    hero: pick(s.hero, ["band", "plain", "split"], base.hero),
    toc: typeof s.toc === "boolean" ? s.toc : base.toc,
    headings: pick(s.headings, ["plain", "bar", "underline", "numbered"], base.headings),
    tables: pick(s.tables, ["lined", "striped", "boxed"], base.tables),
    specs: pick(s.specs, ["grid", "table"], base.specs),
    density: pick(s.density, ["comfortable", "compact"], base.density),
    maxWidth: Number.isFinite(width) ? Math.round(Math.min(1440, Math.max(720, width))) : base.maxWidth,
  };
}

/** Keeps only roles that name a colour of this design system. */
export function cleanRoles(raw: unknown, ds: DesignSystem): Partial<Record<Role, string>> {
  const r = (raw ?? {}) as Record<string, unknown>;
  const out: Partial<Record<Role, string>> = {};
  for (const role of ROLES) if (typeof r[role] === "string" && Object.hasOwn(ds.colors, r[role])) out[role] = r[role] as string;
  return out;
}

// ---------- colours ----------

function hexToRgb(c: string): [number, number, number] | null {
  const m = c.trim().match(/^#([0-9a-f]{3,8})$/i);
  if (!m) {
    const rgb = c.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i);
    return rgb ? [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])] : null;
  }
  let h = m[1];
  if (h.length <= 4) h = h.split("").map((x) => x + x).join("");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

/** Relative luminance (0 dark to 1 light), or null for values that aren't plain colours. */
export function luminance(c: string): number | null {
  const rgb = hexToRgb(c);
  if (!rgb) return null;
  const [r, g, b] = rgb.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

/**
 * Picks a design-system colour for each role: the template's choice when it set one,
 * otherwise by name (primary, text, border, ...) and lightness. Values are CSS, linked to
 * the design-system variables so a token change still flows through.
 */
export function resolvePalette(ds: DesignSystem, chosen: Partial<Record<Role, string>> = {}): Record<Role, string> {
  // A color the template picked may have been renamed or removed since; those roles go by name again.
  const roles = cleanRoles(chosen, ds);
  const entries = Object.entries(ds.colors).filter(([, v]) => luminance(v) != null);
  const lum = (k: string) => luminance(ds.colors[k]) ?? 0.5;
  const find = (re: RegExp, ok: (k: string) => boolean = () => true, not = /contrast|inverse|on-|hover|active/) =>
    entries.find(([k]) => re.test(k.toLowerCase()) && !not.test(k.toLowerCase()) && ok(k))?.[0];
  const darkest = [...entries].sort((a, b) => lum(a[0]) - lum(b[0]))[0]?.[0];
  const lightest = [...entries].sort((a, b) => lum(b[0]) - lum(a[0]))[0]?.[0];

  const keys: Partial<Record<Role, string>> = {};
  keys.ink = roles.ink ?? find(/^(text|ink|foreground|body|copy)$|^text-?(primary|default|body)?$/, (k) => lum(k) < 0.3) ?? find(/text|ink|foreground/, (k) => lum(k) < 0.3) ?? darkest;
  // Secondary text must still be readable on white (WCAG AA, 4.5:1); light greys are left out.
  keys.muted = roles.muted ?? find(/muted|subtle|secondary-text|text-secondary|grey-text|gray-text/, (k) => contrast(lum(k), 1) >= 4.5 && k !== keys.ink);
  keys.accent = roles.accent ?? find(/^primary$|^brand$/, (k) => lum(k) < 0.7) ?? find(/primary|brand|accent|blue/, (k) => lum(k) < 0.7) ?? darkest;
  keys.surface = roles.surface ?? find(/surface|grey|gray|light|panel|muted-bg|subtle-bg|neutral/, (k) => lum(k) > 0.75 && lum(k) < 0.99);
  keys.line = roles.line ?? find(/border|line|divider|rule|stroke/);
  keys.heroBg = roles.heroBg ?? find(/navy|dark|secondary|deep|night/, (k) => lum(k) < 0.15) ?? keys.accent;
  const heroLum = keys.heroBg ? lum(keys.heroBg) : 0;
  keys.heroInk =
    roles.heroInk ??
    (heroLum < 0.4 ? find(/white|primary-contrast|on-primary|contrast|inverse|background|^bg$/, (k) => contrast(lum(k), heroLum) >= 4.5, /hover|active/) ?? lightest : keys.ink);

  const v = (k: string | undefined, fallback: string) => (k ? `var(--color-${slug(k)}, ${ds.colors[k]})` : fallback);
  return {
    ink: v(keys.ink, "#1f2328"),
    muted: v(keys.muted, "color-mix(in srgb, var(--pd-ink) 80%, #fff)"),
    accent: v(keys.accent, "#2563eb"),
    surface: v(keys.surface, "color-mix(in srgb, var(--pd-ink) 5%, transparent)"),
    line: v(keys.line, "color-mix(in srgb, var(--pd-ink) 16%, transparent)"),
    heroBg: v(keys.heroBg, "var(--pd-accent)"),
    heroInk: keys.heroInk === keys.ink && heroLum < 0.4 ? "#fff" : v(keys.heroInk, "#fff"),
  };
}

const slug = (s: string) =>
  s
    .trim()
    .replace(/([a-z])([A-Z])/g, "$1-$2")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();

/** The heading and body font stacks, linked to the design-system variables. */
export function resolveFonts(ds: DesignSystem): { head: string; body: string } {
  const keys = Object.keys(ds.fonts);
  const head = keys.find((k) => /head|display|title/i.test(k)) ?? keys[0];
  const body = keys.find((k) => /body|text|base|copy|sans/i.test(k)) ?? keys[0];
  const v = (k: string | undefined) => (k ? `var(--font-${slug(k)}, ${ds.fonts[k]})` : "system-ui, -apple-system, 'Segoe UI', sans-serif");
  return { head: v(head), body: v(body) };
}

// ---------- template CSS ----------

/**
 * Makes CSS from Claude (or a person) safe to ship inside a CMS page: no imports, no
 * scripts in url()/expression(), nothing that escapes the <style> tag, no fixed overlays.
 */
export function cleanTemplateCss(css: string, max = 8000): string {
  return css
    .replace(/<\/?\s*style/gi, "")
    .replace(/<!--|-->/g, "")
    .replace(/@import[^;]*;?/gi, "")
    .replace(/@charset[^;]*;?/gi, "")
    .replace(/expression\s*\(/gi, "(")
    .replace(/(javascript|vbscript)\s*:/gi, "")
    .replace(/behavior\s*:[^;}]*;?/gi, "")
    .replace(/-moz-binding\s*:[^;}]*;?/gi, "")
    .replace(/url\(\s*(['"]?)(?!data:image\/|https:\/\/)[^)]*\)/gi, "none")
    .replace(/position\s*:\s*fixed/gi, "position:relative")
    .slice(0, max)
    .trim();
}

/** Classes the renderer puts on the page element itself (see renderHtml). */
const ROOT_MODIFIER = /^\.pd-(hero-(band|plain|split)|head-(plain|bar|underline|numbered)|tables-(lined|striped|boxed)|specs-(grid|table)|with-toc|compact|comfortable)(?![\w-])/;

/**
 * Scopes CSS to one page: every selector is put under the page's root class, and
 * `.pd`, `:root`, `html` and `body` mean the page itself. Handles @media and @supports;
 * keeps @keyframes and @font-face as they are.
 */
export function scopeCss(css: string, root: string): string {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, "");
  let out = "";
  let i = 0;
  while (i < src.length) {
    const open = src.indexOf("{", i);
    if (open < 0) break;
    const head = src.slice(i, open).trim();
    // Find the matching close brace.
    let depth = 1;
    let j = open + 1;
    while (j < src.length && depth > 0) {
      if (src[j] === "{") depth++;
      else if (src[j] === "}") depth--;
      j++;
    }
    const body = src.slice(open + 1, j - 1);
    if (/^@(media|supports|container)/i.test(head)) out += `${head} {\n${scopeCss(body, root)}}\n`;
    else if (/^@(-webkit-)?keyframes|^@font-face/i.test(head)) out += `${head} {${body}}\n`;
    else if (head.startsWith("@")) {
      /* other at-rules are dropped */
    } else if (head) {
      const sel = splitList(head)
        .map((s) => {
          if (/^(:root|html|body)$/i.test(s)) return `.${root}`;
          if (/^(html|body)\s+/i.test(s)) s = s.replace(/^(html|body)\s+/i, "");
          if (/^\.pd(?![\w-])/.test(s)) return s.replace(/^\.pd(?![\w-])/, `.${root}`);
          // Layout classes that sit on the page element itself, e.g. .pd-hero-band .pd-hero.
          if (ROOT_MODIFIER.test(s)) return `.${root}${s}`;
          return `.${root} ${s}`;
        })
        .join(", ");
      out += `${sel} {${body}}\n`;
    }
    i = j;
  }
  return out;
}
