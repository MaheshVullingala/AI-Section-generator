import { emptyDesignSystem, parseCssVariables, parseTokensJson } from "./tokens";
import { liftTextStyles } from "./typeStyles";
import type { DesignSystem, TypographyToken } from "./types";

/** Importing tokens: read a file, show what it would change, then apply it. Nothing is lost without being named first. */

const RECORDS = [
  ["colors", "Colors"],
  ["fonts", "Fonts"],
  ["spacing", "Spacing"],
  ["radii", "Corners"],
  ["shadows", "Shadows"],
  ["other", "Other values"],
] as const;

/** "add" keeps everything the file doesn't mention. "replace" swaps each group the file has, and leaves the other groups alone. */
export type ImportMode = "add" | "replace";
export interface ImportChange {
  label: string;
  added: string[];
  changed: string[];
  removed: string[];
}

/** JSON starts with a bracket, but so does CSS like [data-theme] { --color-text: #111 }. */
function isJson(text: string): boolean {
  if (!/^\s*[[{]/.test(text)) return false;
  try {
    JSON.parse(text);
    return true;
  } catch {
    // Broken JSON still counts as JSON, so people hear about the mistake.
    return !/(^|[{;/\s])--[\w-]+\s*:/.test(text);
  }
}

/** Only the fields a style really has, so an absent one can't blank a saved one. */
const filled = (t: TypographyToken) => Object.fromEntries(Object.entries(t).filter(([, v]) => v !== undefined)) as unknown as TypographyToken;

/** Reads JSON tokens or CSS variables into a design system that holds only what was in the text. */
export function readTokens(raw: string): DesignSystem {
  const text = raw.replace(/^\uFEFF/, "");
  const base: DesignSystem = { ...emptyDesignSystem("", ""), colors: {}, fonts: {}, fontImports: [], spacing: {}, radii: {}, shadows: {}, breakpoints: [] };
  let found: DesignSystem;
  if (isJson(text)) {
    try {
      found = parseTokensJson(text, base);
    } catch {
      throw new Error("This isn't valid JSON. Check for a missing bracket or comma.");
    }
  } else found = parseCssVariables(text, base);
  found = liftTextStyles({ ...found, typography: found.typography.map(filled) });
  const any = RECORDS.some(([k]) => Object.keys(found[k]).length) || found.typography.length || found.breakpoints.length || found.fontImports.length;
  if (!any) throw new Error("No design values found. Paste JSON tokens, or CSS with variables such as --color-primary.");
  return found;
}

export function applyImport(now: DesignSystem, file: DesignSystem, mode: ImportMode): DesignSystem {
  const next = { ...now };
  const keep = mode === "add";
  for (const [k] of RECORDS) if (Object.keys(file[k]).length) next[k] = { ...(keep ? now[k] : {}), ...file[k] };
  if (file.typography.length) {
    const inFile = new Map(file.typography.map((t) => [t.name, t]));
    const known = new Set(now.typography.map((t) => t.name));
    next.typography = keep ? [...now.typography.map((t) => ({ ...t, ...inFile.get(t.name) })), ...[...inFile.values()].filter((t) => !known.has(t.name))] : [...inFile.values()];
  }
  if (file.breakpoints.length) {
    const inFile = new Map(file.breakpoints.map((b) => [b.name, b]));
    const known = new Set(now.breakpoints.map((b) => b.name));
    next.breakpoints = (keep ? [...now.breakpoints.map((b) => inFile.get(b.name) ?? b), ...[...inFile.values()].filter((b) => !known.has(b.name))] : [...inFile.values()]).sort((a, b) => a.width - b.width);
  }
  if (file.fontImports.length) next.fontImports = [...new Set([...(keep ? now.fontImports : []), ...file.fontImports])];
  return next;
}

/** What applying it changes, group by group. Groups that stay the same are left out. */
export function importChanges(now: DesignSystem, next: DesignSystem): ImportChange[] {
  const compare = (label: string, a: Record<string, unknown>, b: Record<string, unknown>): ImportChange => ({
    label,
    added: Object.keys(b).filter((k) => !(k in a)),
    changed: Object.keys(b).filter((k) => k in a && JSON.stringify(a[k]) !== JSON.stringify(b[k])),
    removed: Object.keys(a).filter((k) => !(k in b)),
  });
  const named = <T extends { name: string }>(list: T[]) => Object.fromEntries(list.map((x) => [x.name, x]));
  const FIELDS: [keyof TypographyToken, string][] = [["fontFamily", "font"], ["fontSize", "size"], ["fontWeight", "weight"], ["lineHeight", "line height"], ["letterSpacing", "letter spacing"]];
  // A style that stays can still lose some of its values when it's replaced: those are named too.
  const text = compare("Text styles", named(now.typography), named(next.typography));
  for (const t of now.typography) {
    const after = next.typography.find((x) => x.name === t.name);
    const lost = after ? FIELDS.filter(([k]) => t[k] && !after[k]).map(([, l]) => l) : [];
    if (lost.length) text.removed.push(`${t.name} (${lost.join(", ")})`);
  }
  const links = (list: string[]) => Object.fromEntries(list.map((x) => [x, x]));
  return [
    ...RECORDS.map(([k, label]) => compare(label, now[k], next[k])),
    text,
    compare("Breakpoints", named(now.breakpoints), named(next.breakpoints)),
    compare("Font links", links(now.fontImports), links(next.fontImports)),
  ].filter((c) => c.added.length + c.changed.length + c.removed.length);
}
