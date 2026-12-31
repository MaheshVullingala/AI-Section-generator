/**
 * Allowlist sanitizer for inline SVG icons.
 *
 * Icon markup can come from Claude, from the editor's SVG box, or from people filling a
 * template, and it ends up in exported HTML that goes onto live websites. So it is rebuilt
 * from scratch: only known drawing elements and attributes are written back out, every
 * attribute value is re-escaped, and anything else (scripts, event handlers, foreignObject,
 * external links, animations that could rewrite links) is dropped. Because the output is
 * always our own serialization, markup the parser misreads turns into escaped text, never
 * into live HTML.
 */

const ELEMENTS = new Set([
  "svg",
  "g",
  "path",
  "circle",
  "ellipse",
  "rect",
  "line",
  "polyline",
  "polygon",
  "text",
  "tspan",
  "defs",
  "symbol",
  "use",
  "title",
  "desc",
  "lineargradient",
  "radialgradient",
  "stop",
  "pattern",
  "clippath",
  "mask",
  "marker",
  "filter",
  "fegaussianblur",
  "feoffset",
  "feblend",
  "fecolormatrix",
  "femerge",
  "femergenode",
  "feflood",
  "fecomposite",
  "fedropshadow",
  "animatetransform",
]);

/** Elements whose content is dropped along with them (unknown ones are unwrapped instead). */
const DROP_WITH_CONTENT = new Set([
  "script",
  "style",
  "foreignobject",
  "iframe",
  "object",
  "embed",
  "noscript",
  "template",
  "animate",
  "set",
  "a",
  "image",
  "audio",
  "video",
  "canvas",
  "math",
]);

/** Proper SVG spelling, since the allowlist is checked in lower case. */
const CASE: Record<string, string> = {
  lineargradient: "linearGradient",
  radialgradient: "radialGradient",
  clippath: "clipPath",
  fegaussianblur: "feGaussianBlur",
  feoffset: "feOffset",
  feblend: "feBlend",
  fecolormatrix: "feColorMatrix",
  femerge: "feMerge",
  femergenode: "feMergeNode",
  feflood: "feFlood",
  fecomposite: "feComposite",
  fedropshadow: "feDropShadow",
  animatetransform: "animateTransform",
  viewbox: "viewBox",
  preserveaspectratio: "preserveAspectRatio",
  gradientunits: "gradientUnits",
  gradienttransform: "gradientTransform",
  patternunits: "patternUnits",
  patterncontentunits: "patternContentUnits",
  patterntransform: "patternTransform",
  clippathunits: "clipPathUnits",
  maskunits: "maskUnits",
  maskcontentunits: "maskContentUnits",
  markerwidth: "markerWidth",
  markerheight: "markerHeight",
  markerunits: "markerUnits",
  refx: "refX",
  refy: "refY",
  stddeviation: "stdDeviation",
  attributename: "attributeName",
  repeatcount: "repeatCount",
  textlength: "textLength",
  lengthadjust: "lengthAdjust",
  pathlength: "pathLength",
  filterunits: "filterUnits",
  primitiveunits: "primitiveUnits",
};

const ATTRIBUTES = new Set([
  "id",
  "class",
  "style",
  "role",
  "tabindex",
  "focusable",
  "lang",
  "xmlns",
  "version",
  "viewbox",
  "preserveaspectratio",
  "width",
  "height",
  "x",
  "y",
  "x1",
  "y1",
  "x2",
  "y2",
  "cx",
  "cy",
  "r",
  "rx",
  "ry",
  "fx",
  "fy",
  "d",
  "points",
  "transform",
  "pathlength",
  "fill",
  "fill-opacity",
  "fill-rule",
  "stroke",
  "stroke-width",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-miterlimit",
  "stroke-dasharray",
  "stroke-dashoffset",
  "stroke-opacity",
  "opacity",
  "color",
  "clip-path",
  "clip-rule",
  "mask",
  "filter",
  "marker-start",
  "marker-mid",
  "marker-end",
  "vector-effect",
  "shape-rendering",
  "paint-order",
  "display",
  "visibility",
  "overflow",
  "offset",
  "stop-color",
  "stop-opacity",
  "gradientunits",
  "gradienttransform",
  "spreadmethod",
  "patternunits",
  "patterncontentunits",
  "patterntransform",
  "clippathunits",
  "maskunits",
  "maskcontentunits",
  "markerwidth",
  "markerheight",
  "markerunits",
  "orient",
  "refx",
  "refy",
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "letter-spacing",
  "text-anchor",
  "dominant-baseline",
  "alignment-baseline",
  "dx",
  "dy",
  "textlength",
  "lengthadjust",
  "filterunits",
  "primitiveunits",
  "in",
  "in2",
  "result",
  "stddeviation",
  "mode",
  "values",
  "type",
  "operator",
  "k1",
  "k2",
  "k3",
  "k4",
  "flood-color",
  "flood-opacity",
  "attributename",
  "from",
  "to",
  "by",
  "dur",
  "begin",
  "end",
  "repeatcount",
  "fill-mode",
  "additive",
  "accumulate",
  "calcmode",
  "keytimes",
  "keysplines",
]);

const escapeAttr = (v: string) => v.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0", colon: ":", lpar: "(", rpar: ")", sol: "/", bsol: "\\", num: "#", period: ".", comma: ",", semi: ";", commat: "@", Tab: "\t", NewLine: "\n" };
/** What the browser will read. Checking this, and writing it back escaped, leaves no room for encoded tricks. */
const decode = (v: string) =>
  v.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]+));?/gi, (all, dec: string, hex: string, name: string) => {
    if (name) return NAMED[name] ?? all;
    const code = dec ? parseInt(dec, 10) : parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });
const escapeText = (v: string) =>
  v
    .replace(/&(?!(?:#\d+|#x[0-9a-f]+|[a-z]+\d*);)/gi, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

function cleanAttr(tag: string, name: string, value: string): [string, string] | null {
  const n = name.toLowerCase();
  // Links may only point inside the icon (gradients, symbols, clip paths).
  if (n === "href" || n === "xlink:href") return tag === "use" && /^#[\w-]+$/.test(value.trim()) ? [name.includes(":") ? "xlink:href" : "href", value.trim()] : null;
  if (n === "attributename" && /href/i.test(value)) return null;
  const allowed = ATTRIBUTES.has(n) || /^aria-[a-z-]+$/.test(n) || /^data-[\w-]+$/.test(n) || n === "xmlns:xlink";
  if (!allowed) return null;
  if (n === "xmlns" || n === "xmlns:xlink") return [n, n === "xmlns" ? "http://www.w3.org/2000/svg" : "http://www.w3.org/1999/xlink"];
  // CSS may only reference things inside the icon: no external url(), imports or old IE expressions.
  if (!/^(aria-|data-)/.test(n)) {
    // A backslash could spell url( in another way; drawing attributes never need one.
    if (value.includes("\\") || /(?:image-set|cross-fade|\bimage|\bsrc|\belement|\bpaint|expression)\s*\(|@import|javascript:|behavior\s*:/i.test(value)) return null;
    const urls = [...value.matchAll(/url\(\s*(['"]?)([^)'"]*)\1\s*\)/gi)].map((m) => m[2].trim());
    if (urls.length !== (value.match(/url\(/gi) ?? []).length || urls.some((u) => !u.startsWith("#"))) return null;
  }
  return [CASE[n] ?? n, value];
}

interface Token {
  index: number;
  end: number;
  /** Missing for comments, CDATA, doctypes and processing instructions. */
  name?: string;
  closing: boolean;
  selfClosing: boolean;
  attrs: string;
}

/**
 * Splits markup into tags, reading each character once. (One regular expression for a whole tag
 * can take forever on a half-written icon, which froze the server.) A tag that never ends is
 * left out, along with everything after it.
 */
function* tokens(src: string): Generator<Token> {
  const skip = (from: string, at: number) => {
    const i = src.indexOf(from, at);
    return i < 0 ? src.length : i + from.length;
  };
  const NAME = /[a-zA-Z][\w:.-]*/y;
  let i = src.indexOf("<");
  while (i >= 0) {
    const none = { index: i, closing: false, selfClosing: false, attrs: "" };
    let end: number;
    if (src.startsWith("<!--", i)) end = skip("-->", i + 4);
    else if (src.startsWith("<![CDATA[", i)) end = skip("]]>", i + 9);
    else if (src[i + 1] === "!" || src[i + 1] === "?") end = skip(">", i + 2);
    else {
      const closing = src[i + 1] === "/";
      NAME.lastIndex = i + (closing ? 2 : 1);
      const name = NAME.exec(src)?.[0];
      if (!name) {
        i = src.indexOf("<", i + 1);
        continue;
      }
      const start = NAME.lastIndex;
      let j = start;
      let slash = false;
      while (j < src.length && src[j] !== ">") {
        const c = src[j++];
        if (c === "/") slash = true;
        else if (!/\s/.test(c)) slash = false;
        if (c !== "=") continue;
        while (j < src.length && /\s/.test(src[j])) j++;
        if (src[j] === '"' || src[j] === "'") j = skip(src[j], j + 1);
        else while (j < src.length && !/[\s>"']/.test(src[j])) j++;
      }
      if (j >= src.length) return void (yield { ...none, end: src.length });
      yield { index: i, end: j + 1, name, closing, selfClosing: slash, attrs: src.slice(start, j) };
      i = src.indexOf("<", j + 1);
      continue;
    }
    yield { ...none, end };
    i = src.indexOf("<", end);
  }
}
const ATTR = /([^\s=>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+)))?/g;

/** Returns safe SVG markup, or "" when nothing safe is left. */
export function sanitizeSvg(raw: string): string {
  const src = String(raw ?? "").slice(0, 200_000);
  const out: string[] = [];
  const open: string[] = [];
  let dropDepth = 0;
  let dropTag = "";
  let last = 0;
  const text = (t: string) => {
    if (!dropDepth && open.length && t) out.push(escapeText(t));
  };
  for (const { index, end, name, closing, selfClosing, attrs: rawAttrs } of tokens(src)) {
    text(src.slice(last, index));
    last = end;
    if (!name) continue; // comment, CDATA, doctype or processing instruction
    const tag = name.toLowerCase();
    if (dropDepth) {
      if (tag === dropTag) dropDepth += closing ? -1 : selfClosing ? 0 : 1;
      continue;
    }
    if (DROP_WITH_CONTENT.has(tag)) {
      if (!closing && !selfClosing) {
        dropDepth = 1;
        dropTag = tag;
      }
      continue;
    }
    if (!ELEMENTS.has(tag)) continue; // unknown element: unwrap, keep its children
    if (!open.length && tag !== "svg") continue; // content must sit inside the root <svg>
    if (closing) {
      const i = open.lastIndexOf(tag);
      if (i === -1) continue;
      while (open.length > i) {
        const t = open.pop()!;
        out.push(`</${CASE[t] ?? t}>`);
      }
      if (!open.length) {
        last = src.length; // root closed: ignore anything after it
        break;
      }
      continue;
    }
    const attrs: string[] = [];
    const seen = new Set<string>();
    for (const a of rawAttrs.matchAll(ATTR)) {
      const cleaned = cleanAttr(tag, a[1], decode(a[2] ?? a[3] ?? a[4] ?? ""));
      if (!cleaned || seen.has(cleaned[0])) continue;
      seen.add(cleaned[0]);
      attrs.push(` ${cleaned[0]}="${escapeAttr(cleaned[1])}"`);
    }
    out.push(`<${CASE[tag] ?? tag}${attrs.join("")}${selfClosing ? "/" : ""}>`);
    if (!selfClosing) open.push(tag);
  }
  if (last < src.length && !dropDepth) text(src.slice(last));
  while (open.length) {
    const t = open.pop()!;
    out.push(`</${CASE[t] ?? t}>`);
  }
  return out.join("");
}

/**
 * Gives the ids inside an icon their own names. Icons often use the same ones ("a", "grad"), and on a
 * page with several sections the browser takes the first match, so an icon showed another's colors.
 * Only ids the icon itself points to change; `keep` lists text (the section's script) that may use one.
 */
export function scopeSvgIds(svg: string, prefix: string, keep = ""): string {
  const used = new Set([...svg.matchAll(/(?:url\(\s*(?:&quot;|')?#|href="#)([\w-]+)/g)].map((m) => m[1]));
  const ids = new Set([...svg.matchAll(/\sid="([\w-]+)"/g)].map((m) => m[1]).filter((id) => used.has(id) && !new RegExp(`#${id}(?![\\w-])|(["'\`])${id}\\1`).test(keep)));
  if (!ids.size) return svg;
  const name = (id: string) => (ids.has(id) ? `${prefix}-${id}` : id);
  return svg
    .replace(/(\sid=")([\w-]+)(")/g, (_, a, id, z) => a + name(id) + z)
    .replace(/(url\(\s*(?:&quot;|')?#|href="#)([\w-]+)/g, (_, a, id) => a + name(id));
}
