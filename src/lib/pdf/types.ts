/**
 * PDF to HTML: a PDF is read into a small, structured document (title plus a list of
 * blocks), and a template turns that document into a web page. The same document can be
 * shown with any template, so switching templates never needs Claude again.
 *
 * Inline text in blocks may use **bold**, *italic* and [link text](https://...).
 */

/** A box on a PDF page, as fractions of the page (0 to 1). */
export interface PageBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type PdfBlock =
  | { type: "heading"; level: 2 | 3 | 4; text: string }
  | { type: "paragraph"; text: string }
  | { type: "list"; ordered: boolean; items: string[] }
  | { type: "table"; caption?: string; header: string[]; rows: string[][] }
  /** A picture, chart or diagram cut out of the page. src is set once the crop is made. */
  | { type: "figure"; page: number; box: PageBox; alt: string; caption?: string; src?: string }
  | { type: "callout"; title?: string; text: string }
  /** Label and value pairs, e.g. a datasheet's key specifications. */
  | { type: "specs"; title?: string; items: { label: string; value: string }[] }
  | { type: "quote"; text: string; cite?: string }
  | { type: "cta"; label: string; href: string };

/** Pages Claude reads per request; the browser sends a long PDF a few pages at a time. */
export const PAGES_PER_REQUEST = 4;

export type PdfBlockType = PdfBlock["type"];
export const BLOCK_TYPES: PdfBlockType[] = ["heading", "paragraph", "list", "table", "figure", "callout", "specs", "quote", "cta"];

export interface PdfDoc {
  /** Short label above the title, e.g. "Datasheet" or "White paper". */
  eyebrow: string;
  title: string;
  subtitle: string;
  /** One or two sentences that open the page. */
  summary: string;
  blocks: PdfBlock[];
  source: { name: string; pages: number };
}

export const emptyDoc = (name = "", pages = 0): PdfDoc => ({ eyebrow: "", title: "", subtitle: "", summary: "", blocks: [], source: { name, pages } });

const str = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+\n/g, "\n").trim().slice(0, max) : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v));
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** A page box from Claude, given in pixels of the page image, as fractions. null when unusable. */
export function boxFromPixels(raw: unknown, w: number, h: number): PageBox | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const x = num(r.x) / w;
  const y = num(r.y) / h;
  let bw = num(r.w) / w;
  let bh = num(r.h) / h;
  if (![x, y, bw, bh].every(Number.isFinite) || w <= 0 || h <= 0) return null;
  const cx = clamp01(x);
  const cy = clamp01(y);
  bw = Math.min(bw, 1 - cx);
  bh = Math.min(bh, 1 - cy);
  // Tiny boxes are icons or slivers, not figures worth keeping.
  if (bw < 0.04 || bh < 0.03) return null;
  return { x: cx, y: cy, w: bw, h: bh };
}

/**
 * Cleans one block from Claude's answer, or returns null to drop it. Figures arrive with
 * a box in page pixels; `pages` gives each page's image size so the box becomes fractions.
 */
export function cleanBlock(raw: unknown, pages: Map<number, { w: number; h: number }>): (PdfBlock & { continues?: boolean }) | null {
  if (!raw || typeof raw !== "object") return null;
  const b = raw as Record<string, unknown>;
  const continues = b.continues === true ? { continues: true } : {};
  switch (b.type) {
    case "heading": {
      const text = str(b.text, 240);
      const level = num(b.level);
      return text ? { type: "heading", level: level <= 2 ? 2 : level >= 4 ? 4 : 3, text } : null;
    }
    case "paragraph": {
      const text = str(b.text, 6000);
      return text ? { type: "paragraph", text, ...continues } : null;
    }
    case "list": {
      const items = (Array.isArray(b.items) ? b.items : []).map((i) => str(i, 1200)).filter(Boolean).slice(0, 80);
      return items.length ? { type: "list", ordered: b.ordered === true, items, ...continues } : null;
    }
    case "table": {
      const header = (Array.isArray(b.header) ? b.header : []).map((c) => str(c, 300)).slice(0, 16);
      const rows = (Array.isArray(b.rows) ? b.rows : [])
        .filter(Array.isArray)
        .map((r) => (r as unknown[]).map((c) => str(c, 600)).slice(0, 16))
        .filter((r) => r.some(Boolean))
        .slice(0, 400);
      if (!rows.length && !header.some(Boolean)) return null;
      const caption = str(b.caption, 300);
      return { type: "table", header, rows, ...(caption ? { caption } : {}), ...continues };
    }
    case "figure": {
      const page = Math.round(num(b.page));
      const size = pages.get(page);
      const box = size ? boxFromPixels(b.box, size.w, size.h) : null;
      if (!box) return null;
      const caption = str(b.caption, 400);
      return { type: "figure", page, box, alt: str(b.alt, 300) || caption || "Figure", ...(caption ? { caption } : {}) };
    }
    case "callout": {
      const text = str(b.text, 3000);
      const title = str(b.title, 200);
      return text ? { type: "callout", text, ...(title ? { title } : {}) } : null;
    }
    case "specs": {
      const items = (Array.isArray(b.items) ? b.items : [])
        .map((i) => ({ label: str((i as Record<string, unknown>)?.label, 200), value: str((i as Record<string, unknown>)?.value, 800) }))
        .filter((i) => i.label || i.value)
        .slice(0, 120);
      const title = str(b.title, 200);
      return items.length ? { type: "specs", items, ...(title ? { title } : {}), ...continues } : null;
    }
    case "quote": {
      const text = str(b.text, 2000);
      const cite = str(b.cite, 200);
      return text ? { type: "quote", text, ...(cite ? { cite } : {}) } : null;
    }
    case "cta": {
      const label = str(b.label, 120);
      const href = safeHref(str(b.href, 600));
      return label && href ? { type: "cta", label, href } : null;
    }
    default:
      return null;
  }
}

/** Only web, mail and phone links, or in-page anchors. Anything else becomes "". */
export function safeHref(href: string): string {
  const h = href.trim();
  if (/^(https?:\/\/|mailto:|tel:|#)/i.test(h)) return h;
  if (/^www\.[^\s]+\.[a-z]{2,}/i.test(h)) return `https://${h}`;
  return "";
}

/** One part of the PDF as Claude read it (a few pages at a time). */
export interface DocPart {
  eyebrow?: string;
  title?: string;
  subtitle?: string;
  summary?: string;
  blocks: (PdfBlock & { continues?: boolean })[];
}

/** Joins text that ran over a page break. "algo-" + "rithm" is one word; "DDR5-" + "6400" keeps its hyphen. */
function joinText(a: string, b: string): string {
  if (/[a-z][-\u2010]$/.test(a) && /^[a-z]/.test(b)) return a.slice(0, -1) + b;
  return /[^\s-][-\u2010]$/.test(a) ? a + b : `${a} ${b}`;
}

/**
 * Joins the parts read from consecutive page ranges into one document. A part that starts
 * with { continues: true } carries on the previous part's last paragraph, list, table or
 * spec list (text that ran over a page break), so they are merged back into one block.
 */
export function mergeParts(parts: DocPart[], source: PdfDoc["source"]): PdfDoc {
  const doc = emptyDoc(source.name, source.pages);
  for (const part of parts) {
    for (const k of ["eyebrow", "title", "subtitle", "summary"] as const) if (!doc[k] && part[k]) doc[k] = part[k]!;
    part.blocks.forEach((raw, i) => {
      const { continues, ...block } = raw;
      const prev = doc.blocks[doc.blocks.length - 1];
      if (i === 0 && continues && prev && prev.type === block.type) {
        if (prev.type === "paragraph" && block.type === "paragraph") {
          prev.text = joinText(prev.text, block.text);
          return;
        }
        if (prev.type === "list" && block.type === "list") {
          prev.items.push(...block.items);
          return;
        }
        if (prev.type === "specs" && block.type === "specs") {
          prev.items.push(...block.items);
          return;
        }
        if (prev.type === "table" && block.type === "table") {
          // A repeated header row on the next page isn't data.
          const sameHeader = block.header.join("|") === prev.header.join("|");
          if (!sameHeader && block.header.some(Boolean)) prev.rows.push(block.header);
          prev.rows.push(...block.rows);
          return;
        }
      }
      doc.blocks.push(block as PdfBlock);
    });
  }
  if (!doc.title) {
    const h = doc.blocks.find((b) => b.type === "heading");
    doc.title = h && h.type === "heading" ? h.text : source.name.replace(/\.pdf$/i, "");
  }
  return doc;
}

/** Short text of a block for lists in the editor. */
export function blockPreview(b: PdfBlock): string {
  switch (b.type) {
    case "heading":
    case "paragraph":
    case "quote":
    case "callout":
      return b.text.slice(0, 90);
    case "list":
      return b.items[0]?.slice(0, 90) ?? "";
    case "table":
      return `${b.rows.length} rows${b.caption ? `: ${b.caption}` : ""}`;
    case "specs":
      return `${b.items.length} specs${b.title ? `: ${b.title}` : ""}`;
    case "figure":
      return b.caption || b.alt;
    case "cta":
      return b.label;
  }
}
