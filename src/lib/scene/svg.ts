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

const escapeAttr = (v: string) =>
  v
    .replace(/&(?!(?:#\d+|#x[0-9a-f]+|[a-z]+\d*);)/gi, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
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
  if (n === "style" || /url\(/i.test(value)) {
    const urls = [...value.matchAll(/url\(\s*(['"]?)([^)'"]*)\1\s*\)/gi)].map((m) => m[2].trim());
    if (urls.some((u) => !u.startsWith("#")) || /@import|expression\s*\(|javascript:|behavior\s*:/i.test(value)) return null;
  }
  return [CASE[n] ?? n, value];
}

const TOKEN = /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<[!?][^>]*>?|<\/?([a-zA-Z][\w:.-]*)((?:\s*[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>"']+))?)*)\s*(\/?)>/g;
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
  for (const m of src.matchAll(TOKEN)) {
    text(src.slice(last, m.index));
    last = m.index! + m[0].length;
    const name = m[1];
    if (!name) continue; // comment, CDATA, doctype or processing instruction
    const tag = name.toLowerCase();
    const closing = m[0].startsWith("</");
    const selfClosing = m[3] === "/";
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
    for (const a of (m[2] ?? "").matchAll(ATTR)) {
      const cleaned = cleanAttr(tag, a[1], a[2] ?? a[3] ?? a[4] ?? "");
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
