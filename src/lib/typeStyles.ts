import type { DesignSystem, TypographyToken } from "./types";

/** Text styles and fonts for the Typography settings: reading their CSS values and changing them safely. */

export const ROOT_PX = 16;

/** A plain length as a number and its unit, or null for anything else (clamp(), calc(), var()...). */
export function parseLength(v: string | undefined): { n: number; unit: string } | null {
  const m = v?.trim().match(/^(-?(?:\d+\.?\d*|\.\d+))(px|rem|em|%)?$/i);
  return m ? { n: Number(m[1]), unit: (m[2] ?? "").toLowerCase() } : null;
}
const trim = (n: number, digits = 3) => String(Number(n.toFixed(digits)));

/** A size in pixels, or null when it isn't a plain px or rem size. A bare number counts as pixels. */
export function toPx(v: string | undefined): number | null {
  const l = parseLength(v);
  if (!l || l.unit === "em" || l.unit === "%") return null;
  return Number(trim(l.unit === "rem" ? l.n * ROOT_PX : l.n));
}
/** Adds the unit people leave out: "24" becomes "24px". Anything else stays as typed. */
export const withUnit = (v: string) => (/^-?[\d.]+$/.test(v.trim()) && Number(v) ? `${v.trim()}px` : v.trim());
/** `px` written in the unit `like` uses. */
export const fromPx = (px: number, like?: string) => (parseLength(like)?.unit === "rem" ? `${trim(px / ROOT_PX, 4)}rem` : `${trim(px)}px`);

/** Line height as a multiple of the text size, or null when it can't be worked out. */
export function lineRatio(t: TypographyToken): number | null {
  const l = parseLength(t.lineHeight);
  if (!l) return null;
  if (!l.unit || l.unit === "em") return l.n;
  if (l.unit === "%") return Number(trim(l.n / 100));
  const size = toPx(t.fontSize);
  const px = toPx(t.lineHeight);
  return size && px !== null ? Number(trim(px / size)) : null;
}
/** Letter spacing as a multiple of the text size (em), or null when it can't be worked out. */
export function trackingEm(t: TypographyToken): number | null {
  if (!t.letterSpacing || t.letterSpacing.trim() === "normal") return 0;
  const l = parseLength(t.letterSpacing);
  if (!l) return null;
  if (l.unit === "em" || !l.n) return l.n;
  const size = toPx(t.fontSize);
  const px = toPx(t.letterSpacing);
  return size && px !== null ? Number(trim(px / size)) : null;
}

/** A new size. Line height and letter spacing held in pixels become relative, so they follow the size. */
export function resize(t: TypographyToken, px: number): TypographyToken {
  const next: TypographyToken = { ...t, fontSize: fromPx(px, t.fontSize) };
  const line = lineRatio(t);
  if (/px|rem/i.test(t.lineHeight ?? "") && line !== null) next.lineHeight = String(line);
  const em = trackingEm(t);
  if (/px|rem/i.test(t.letterSpacing ?? "") && em !== null) next.letterSpacing = `${em}em`;
  return next;
}

export const isHeadingStyle = (name: string) => /(^|-)(h[1-6]|display|heading|headline|title|hero)(-|$)/i.test(name);

const LABELS: Record<string, string> = { "h1-display": "Display heading", lead: "Intro paragraph", body: "Body text", p: "Body text", small: "Small text", description: "Small description" };
export function styleLabel(name: string): string {
  const h = name.match(/^h([1-6])$/i);
  if (h) return `Heading ${h[1]}`;
  const words = name.replace(/[-_]+/g, " ").trim();
  return LABELS[name.toLowerCase()] ?? (words.charAt(0).toUpperCase() + words.slice(1) || "Unnamed style");
}

/** Which entry of `fonts` a text style uses when it has no font of its own. */
export function fontRole(ds: DesignSystem, name: string): string | undefined {
  const keys = Object.keys(ds.fonts);
  const want = isHeadingStyle(name) ? /head|display|title/i : /body|base|text|paragraph/i;
  return keys.find((k) => want.test(k)) ?? keys[0];
}
export function styleFont(ds: DesignSystem, t: TypographyToken): string {
  return t.fontFamily || ds.fonts[fontRole(ds, t.name) ?? ""] || "system-ui, sans-serif";
}

/** The first font of a stack, without quotes. */
export const familyOf = (stack: string | undefined) => (stack ?? "").split(",")[0].trim().replace(/^["']|["']$/g, "");

/** Google Fonts offered in the lists, with the weights each one has. */
export const GOOGLE_FONTS: Record<string, string> = {
  "DM Sans": "100..1000",
  Figtree: "300..900",
  "IBM Plex Sans": "300;400;500;600;700",
  Inter: "100..900",
  Lato: "300;400;700;900",
  Manrope: "200..800",
  Merriweather: "300..900",
  Montserrat: "100..900",
  "Noto Sans": "100..900",
  Nunito: "200..1000",
  "Open Sans": "300..800",
  "Playfair Display": "400..900",
  "Plus Jakarta Sans": "200..800",
  Poppins: "300;400;500;600;700;800",
  Raleway: "100..900",
  Roboto: "100..900",
  Rubik: "300..900",
  "Source Sans 3": "200..900",
  "Space Grotesk": "300..700",
  "Work Sans": "100..900",
};
const SERIF = new Set(["Merriweather", "Playfair Display"]);
const plus = (family: string) => family.replace(/ /g, "+");
export const googleFontLink = (family: string) => `https://fonts.googleapis.com/css2?family=${plus(family)}:wght@${GOOGLE_FONTS[family]}&display=swap`;

/** Picks a font from the list for a role, adds its link, and drops the link of a listed font nothing uses any more. */
export function setFont(ds: DesignSystem, role: string, family: string): DesignSystem {
  const before = familyOf(ds.fonts[role]);
  const fonts = { ...ds.fonts, [role]: `'${family}', ${SERIF.has(family) ? "Georgia, serif" : "system-ui, sans-serif"}` };
  const used = new Set([...Object.values(fonts), ...ds.typography.map((t) => t.fontFamily)].map((f) => familyOf(f).toLowerCase()));
  let fontImports = ds.fontImports;
  if (before in GOOGLE_FONTS && !used.has(before.toLowerCase())) fontImports = fontImports.filter((u) => u !== googleFontLink(before));
  return addFontLinks({ ...ds, fonts, fontImports }, [family]);
}

/** Whether a Google Fonts link already has this family. */
const linkHas = (url: string, family: string) => {
  try {
    const at = new URL(url);
    return at.hostname === "fonts.googleapis.com" && at.searchParams.getAll("family").some((f) => f.split("|").some((x) => x.split(":")[0] === family));
  } catch {
    return false;
  }
};
/** Adds the links that are missing for fonts from the list. */
export function addFontLinks(ds: DesignSystem, families: string[]): DesignSystem {
  const fontImports = [...ds.fontImports];
  for (const f of families) if (f in GOOGLE_FONTS && !fontImports.some((u) => linkHas(u, f))) fontImports.push(googleFontLink(f));
  return { ...ds, fontImports };
}

/** A usual starting set for a design system without text styles. */
export const STANDARD_STYLES: TypographyToken[] = [
  { name: "h1", fontSize: "48px", fontWeight: "700", lineHeight: "1.15", letterSpacing: "-0.02em" },
  { name: "h2", fontSize: "36px", fontWeight: "700", lineHeight: "1.2", letterSpacing: "-0.01em" },
  { name: "h3", fontSize: "28px", fontWeight: "600", lineHeight: "1.25" },
  { name: "h4", fontSize: "22px", fontWeight: "600", lineHeight: "1.3" },
  { name: "h5", fontSize: "18px", fontWeight: "600", lineHeight: "1.4" },
  { name: "h6", fontSize: "16px", fontWeight: "600", lineHeight: "1.4" },
  { name: "lead", fontSize: "20px", fontWeight: "400", lineHeight: "1.6" },
  { name: "body", fontSize: "16px", fontWeight: "400", lineHeight: "1.6" },
  { name: "small", fontSize: "14px", fontWeight: "400", lineHeight: "1.5" },
];

const STYLE_VAR = /^text-(.+)-(size|weight|line-height|letter-spacing|family)$/;
const PART: Record<string, keyof TypographyToken> = { size: "fontSize", weight: "fontWeight", "line-height": "lineHeight", "letter-spacing": "letterSpacing", family: "fontFamily" };
export const isStyleVar = (name: string) => STYLE_VAR.test(name);

/** Some token files hold sizes as bare numbers, which browsers ignore: "48" becomes "48px". */
function sizesWithUnits(ds: DesignSystem): DesignSystem {
  // Not line height: a bare number is right there.
  const bare = (v: string | undefined) => !!v && withUnit(v) !== v;
  const fixed = (t: TypographyToken) =>
    bare(t.fontSize) || bare(t.letterSpacing) ? { ...t, ...(t.fontSize && { fontSize: withUnit(t.fontSize) }), ...(t.letterSpacing && { letterSpacing: withUnit(t.letterSpacing) }) } : t;
  return ds.typography.some((t) => fixed(t) !== t) ? { ...ds, typography: ds.typography.map(fixed) } : ds;
}

/**
 * Turns "other" values such as text-h1-size into text styles. They are written after the text styles,
 * so until they're moved they win and changing the style does nothing.
 */
export function liftTextStyles(ds: DesignSystem): DesignSystem {
  const found = Object.entries(ds.other).filter(([k]) => isStyleVar(k));
  if (!found.length) return sizesWithUnits(ds);
  const typography = ds.typography.map((t) => ({ ...t }));
  for (const [k, v] of found) {
    const [, name, part] = k.match(STYLE_VAR)!;
    let t = typography.find((x) => x.name.toLowerCase() === name.toLowerCase());
    if (!t) typography.push((t = { name }));
    t[PART[part]] = v;
  }
  return sizesWithUnits({ ...ds, typography, other: Object.fromEntries(Object.entries(ds.other).filter(([k]) => !isStyleVar(k))) });
}
