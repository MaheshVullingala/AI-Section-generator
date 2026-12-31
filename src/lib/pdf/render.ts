import { sealCss } from "../scene/compile";
import type { DesignSystem, SectionCode } from "../types";
import { safeHref, type PdfBlock, type PdfDoc } from "./types";
import { cleanTemplateCss, resolveFonts, resolvePalette, scopeCss, type PdfStyle, type PdfTemplate } from "./templates";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Escapes text and turns **bold**, *italic*, [text](url) and bare web addresses into HTML. */
export function inline(text: string): string {
  const links: string[] = [];
  let s = text.replace(/\[([^\]]{1,300})\]\(((?:[^()\s]|\([^()\s]*\)){1,600})\)/g, (all, label: string, href: string) => {
    const safe = safeHref(href);
    if (!safe) return label;
    links.push(`<a href="${esc(safe)}"${/^https?:/i.test(safe) ? ' target="_blank" rel="noopener"' : ""}>${esc(label)}</a>`);
    return `\u0000${links.length - 1}\u0000`;
  });
  s = esc(s)
    // The stars must hug the words: "5 * 3 * 2" is a sum, not italics.
    .replace(/\*\*(?!\s)([^*\n]+)(?<!\s)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*\w])\*(?!\s)([^*\n]+)(?<!\s)\*(?![\w*])/g, "$1<em>$2</em>")
    .replace(/(^|[\s(])((?:https?:\/\/|www\.)(?:[^\s<()]|\([^\s<()]*\))+)/g, (all, pre: string, found: string) => {
      const url = found.replace(/&(?:quot|gt|lt);.*$/, "").replace(/[.,;:!?*'\u0000]+$/, "");
      const href = safeHref(url.replace(/&amp;/g, "&"));
      return href ? `${pre}<a href="${esc(href)}" target="_blank" rel="noopener">${url}</a>${found.slice(url.length)}` : all;
    })
    .replace(/\n/g, "<br>");
  return s.replace(/\u0000(\d+)\u0000/g, (_, n: string) => links[Number(n)]);
}

/** In-page anchor id for a heading. */
const anchor = (root: string, n: number) => `${root}-s${n}`;

function renderBlock(b: PdfBlock, root: string, ctx: { h2: number }): string {
  switch (b.type) {
    case "heading": {
      if (b.level === 2) {
        ctx.h2++;
        return `<h2 class="pd-h2" id="${anchor(root, ctx.h2)}">${inline(b.text)}</h2>`;
      }
      return `<h${b.level} class="pd-h${b.level}">${inline(b.text)}</h${b.level}>`;
    }
    case "paragraph":
      return `<p class="pd-p">${inline(b.text)}</p>`;
    case "list": {
      const tag = b.ordered ? "ol" : "ul";
      return `<${tag} class="pd-list">${b.items.map((i) => `<li>${inline(i)}</li>`).join("")}</${tag}>`;
    }
    case "table": {
      const cols = Math.max(b.header.length, ...b.rows.map((r) => r.length), 1);
      const pad = (r: string[]) => [...r, ...Array(Math.max(0, cols - r.length)).fill("")];
      const head = b.header.some(Boolean) ? `<thead><tr>${pad(b.header).map((c) => `<th scope="col">${inline(c)}</th>`).join("")}</tr></thead>` : "";
      const body = b.rows.map((r) => `<tr>${pad(r).map((c, i) => (i === 0 && head ? `<th scope="row">${inline(c)}</th>` : `<td>${inline(c)}</td>`)).join("")}</tr>`).join("");
      const label = esc(b.caption || "Table");
      return `<div class="pd-table-wrap" role="region" aria-label="${label}" tabindex="0"><table class="pd-table">${b.caption ? `<caption>${inline(b.caption)}</caption>` : ""}${head}<tbody>${body}</tbody></table></div>`;
    }
    case "figure":
      if (!b.src) return "";
      return `<figure class="pd-figure"><img src="${esc(b.src)}" alt="${esc(b.alt)}" decoding="async">${b.caption ? `<figcaption>${inline(b.caption)}</figcaption>` : ""}</figure>`;
    case "callout":
      return `<aside class="pd-callout">${b.title ? `<p class="pd-callout-title">${inline(b.title)}</p>` : ""}<p>${inline(b.text)}</p></aside>`;
    case "specs":
      return `<section class="pd-specs"${b.title ? ` aria-label="${esc(b.title)}"` : ""}>${b.title ? `<h3 class="pd-specs-title">${inline(b.title)}</h3>` : ""}<dl>${b.items
        .map((i) => `<div class="pd-spec"><dt>${inline(i.label)}</dt><dd>${inline(i.value)}</dd></div>`)
        .join("")}</dl></section>`;
    case "quote":
      return `<blockquote class="pd-quote"><p>${inline(b.text)}</p>${b.cite ? `<footer>${inline(b.cite)}</footer>` : ""}</blockquote>`;
    case "cta": {
      const href = safeHref(b.href);
      return href ? `<p class="pd-cta"><a class="pd-btn" href="${esc(href)}"${/^https?:/i.test(href) ? ' target="_blank" rel="noopener"' : ""}>${esc(b.label)}</a></p>` : "";
    }
  }
}

/** The page's markup. Structure is the same for every template. */
export function renderHtml(doc: PdfDoc, style: PdfStyle, root: string): string {
  const h2s = doc.blocks.filter((b): b is Extract<PdfBlock, { type: "heading" }> => b.type === "heading" && b.level === 2);
  const toc = style.toc && h2s.length >= 3;
  const ctx = { h2: 0 };
  const body = doc.blocks.map((b) => renderBlock(b, root, ctx)).filter(Boolean).join("\n");
  const hero = [
    doc.eyebrow && `<p class="pd-eyebrow">${inline(doc.eyebrow)}</p>`,
    `<h1 class="pd-title">${inline(doc.title || "Untitled document")}</h1>`,
    doc.subtitle && `<p class="pd-subtitle">${inline(doc.subtitle)}</p>`,
    doc.summary && `<p class="pd-summary">${inline(doc.summary)}</p>`,
  ]
    .filter(Boolean)
    .join("\n");
  const nav = toc
    ? `<nav class="pd-toc" aria-label="Contents"><p class="pd-toc-title">Contents</p><ol>${h2s.map((h, i) => `<li><a href="#${anchor(root, i + 1)}">${inline(h.text)}</a></li>`).join("")}</ol></nav>`
    : "";
  return `<article class="${root} pd pd-hero-${style.hero} pd-head-${style.headings} pd-tables-${style.tables} pd-specs-${style.specs} pd-${style.density}${toc ? " pd-with-toc" : ""}">
<header class="pd-hero"><div class="pd-wrap">
${hero}
</div></header>
<div class="pd-wrap pd-main">
${nav}
<div class="pd-content">
${body}
</div>
</div>
</article>`;
}

/** Layout CSS shared by every template, written against `.pd` (the page) and scoped later. */
function baseCss(style: PdfStyle): string {
  return `
.pd { --pd-max: ${style.maxWidth}px; --pd-gap: ${style.density === "compact" ? "16px" : "22px"}; --pd-radius: var(--radius-md, 8px);
  color: var(--pd-ink); background: var(--pd-bg, transparent); font-family: var(--pd-font-body); font-size: ${style.density === "compact" ? "16px" : "17px"}; line-height: 1.65; }
.pd *, .pd *::before, .pd *::after { box-sizing: border-box; }
.pd-wrap { max-width: var(--pd-max); margin: 0 auto; padding: 0 clamp(16px, 4vw, 40px); }
.pd-hero { padding: clamp(36px, 6vw, 72px) 0 clamp(28px, 4vw, 48px); }
.pd-hero .pd-wrap > * { max-width: 860px; }
.pd-eyebrow { margin: 0 0 12px; font-size: 13px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: var(--pd-accent); }
.pd-title { margin: 0; font-family: var(--pd-font-head); font-size: clamp(30px, 4.4vw, 52px); line-height: 1.1; font-weight: 700; letter-spacing: -.01em; }
.pd-subtitle { margin: 14px 0 0; font-size: clamp(18px, 2vw, 22px); line-height: 1.4; color: var(--pd-muted); }
.pd-summary { margin: 18px 0 0; font-size: 18px; color: var(--pd-muted); }
.pd-hero-band .pd-hero { background: var(--pd-hero-bg); color: var(--pd-hero-ink); }
.pd-hero-band .pd-hero .pd-eyebrow, .pd-hero-band .pd-hero .pd-subtitle, .pd-hero-band .pd-hero .pd-summary { color: inherit; opacity: .88; }
.pd-hero-plain .pd-hero .pd-wrap { border-bottom: 1px solid var(--pd-line); padding-bottom: clamp(24px, 4vw, 40px); }
.pd-hero-plain .pd-hero { padding-bottom: 0; }
.pd-hero-split .pd-hero { background: var(--pd-surface); }
.pd-hero-split .pd-hero .pd-wrap { border-left: 6px solid var(--pd-accent); padding-left: clamp(18px, 3vw, 34px); }
.pd-main { padding-top: clamp(28px, 4vw, 48px); padding-bottom: clamp(40px, 6vw, 80px); }
.pd-content { max-width: 860px; min-width: 0; }
.pd-content > * + * { margin-top: var(--pd-gap); }
.pd-content > :first-child { margin-top: 0; }
.pd-with-toc .pd-main { display: grid; gap: 40px; grid-template-columns: minmax(0, 1fr); }
@media (min-width: 1024px) {
  .pd-with-toc .pd-main { grid-template-columns: 240px minmax(0, 1fr); gap: 56px; }
  .pd-toc { position: sticky; top: 24px; align-self: start; max-height: calc(100vh - 48px); overflow: auto; }
}
.pd-toc { font-size: 15px; border-left: 2px solid var(--pd-line); padding-left: 16px; }
.pd-toc-title { margin: 0 0 8px; font-size: 12px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: var(--pd-muted); }
.pd-toc ol { list-style: none; margin: 0; padding: 0; }
.pd-toc li + li { margin-top: 8px; }
.pd-toc a { color: var(--pd-ink); text-decoration: none; }
.pd-toc a:hover { color: var(--pd-accent); text-decoration: underline; }
.pd-h2 { margin: calc(var(--pd-gap) * 2.2) 0 0; font-family: var(--pd-font-head); font-size: clamp(24px, 2.6vw, 32px); line-height: 1.2; font-weight: 700; scroll-margin-top: 24px; }
.pd-h3 { margin: calc(var(--pd-gap) * 1.4) 0 0; font-family: var(--pd-font-head); font-size: clamp(19px, 2vw, 23px); line-height: 1.3; font-weight: 700; }
.pd-h4 { margin: var(--pd-gap) 0 0; font-family: var(--pd-font-head); font-size: 18px; line-height: 1.35; font-weight: 700; }
.pd-head-bar .pd-h2 { border-left: 5px solid var(--pd-accent); padding-left: 14px; }
.pd-head-underline .pd-h2 { padding-bottom: 10px; border-bottom: 2px solid var(--pd-line); }
.pd-head-underline .pd-h2::after { content: ""; display: block; width: 56px; height: 3px; background: var(--pd-accent); margin-top: 10px; margin-bottom: -13px; }
.pd-head-numbered .pd-content { counter-reset: pd-sec; }
.pd-head-numbered .pd-h2 { counter-increment: pd-sec; }
.pd-head-numbered .pd-h2::before { content: counter(pd-sec, decimal-leading-zero); display: block; font-size: .55em; letter-spacing: .1em; color: var(--pd-accent); margin-bottom: 6px; }
.pd-p { margin: 0; }
.pd a { color: var(--pd-accent); text-underline-offset: 3px; }
.pd a:focus-visible, .pd-table-wrap:focus-visible { outline: 3px solid var(--pd-accent); outline-offset: 3px; }
.pd-list { margin: 0; padding-left: 1.3em; }
.pd-list li + li { margin-top: 6px; }
.pd-list li::marker { color: var(--pd-accent); }
.pd-table-wrap { overflow-x: auto; -webkit-overflow-scrolling: touch; }
.pd-table { width: 100%; border-collapse: collapse; font-size: .92em; line-height: 1.45; }
.pd-table caption { caption-side: top; text-align: left; font-weight: 700; padding-bottom: 10px; }
.pd-table th, .pd-table td { text-align: left; vertical-align: top; padding: 10px 14px; border-bottom: 1px solid var(--pd-line); }
.pd-table thead th { font-weight: 700; border-bottom: 2px solid var(--pd-ink); white-space: nowrap; }
.pd-table tbody th { font-weight: 600; }
.pd-tables-striped .pd-table thead th { background: var(--pd-hero-bg); color: var(--pd-hero-ink); border-bottom: 0; }
.pd-tables-striped .pd-table tbody tr:nth-child(even) { background: var(--pd-surface); }
.pd-tables-striped .pd-table td, .pd-tables-striped .pd-table tbody th { border-bottom: 0; }
.pd-tables-boxed .pd-table-wrap { border: 1px solid var(--pd-line); border-radius: var(--pd-radius); }
.pd-tables-boxed .pd-table thead th { background: var(--pd-surface); border-bottom: 1px solid var(--pd-line); }
.pd-tables-boxed .pd-table tbody tr:last-child > * { border-bottom: 0; }
.pd-figure { margin: calc(var(--pd-gap) * 1.4) 0 0; }
.pd-figure img { display: block; max-width: 100%; height: auto; margin: 0 auto; }
.pd-figure figcaption { margin-top: 10px; font-size: 14px; color: var(--pd-muted); text-align: center; }
.pd-callout { padding: 18px 22px; background: var(--pd-surface); border-left: 4px solid var(--pd-accent); border-radius: 0 var(--pd-radius) var(--pd-radius) 0; }
.pd-callout p { margin: 0; }
.pd-callout-title { font-weight: 700; margin-bottom: 6px !important; }
.pd-specs-title { margin: 0 0 12px; font-family: var(--pd-font-head); font-size: 19px; }
.pd-specs dl { margin: 0; }
.pd-specs dd { margin: 0; }
.pd-specs-table .pd-spec { display: grid; grid-template-columns: minmax(140px, 34%) 1fr; gap: 16px; padding: 10px 0; border-bottom: 1px solid var(--pd-line); }
.pd-specs-table dt { font-weight: 600; }
.pd-specs-grid dl { display: grid; gap: 12px; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); }
.pd-specs-grid .pd-spec { padding: 14px 16px; background: var(--pd-surface); border-top: 3px solid var(--pd-accent); border-radius: var(--pd-radius); }
.pd-specs-grid dt { font-size: 13px; font-weight: 600; color: var(--pd-muted); }
.pd-specs-grid dd { font-size: 18px; font-weight: 700; line-height: 1.3; margin-top: 4px; }
@media (max-width: 600px) { .pd-specs-table .pd-spec { grid-template-columns: 1fr; gap: 2px; } }
.pd-quote { margin: calc(var(--pd-gap) * 1.4) 0 0; padding: 4px 0 4px 22px; border-left: 4px solid var(--pd-accent); font-size: 1.15em; }
.pd-quote p { margin: 0; }
.pd-quote footer { margin-top: 8px; font-size: 15px; color: var(--pd-muted); }
.pd-btn { display: inline-block; padding: 12px 22px; background: var(--pd-accent); color: var(--pd-hero-ink, #fff) !important; font-weight: 700; text-decoration: none; border-radius: var(--pd-radius); transition: opacity .18s ease, transform .18s ease; }
.pd-btn:hover { opacity: .9; transform: translateY(-1px); }
.pd-compact .pd-hero { padding: clamp(28px, 4vw, 48px) 0 clamp(22px, 3vw, 32px); }
@media (prefers-reduced-motion: reduce) { .pd * { transition: none !important; scroll-behavior: auto !important; } }
`;
}

/** Turns a document into page code with a template and the project's design system. */
export function renderPdfDoc(doc: PdfDoc, template: PdfTemplate, ds: DesignSystem, root: string): SectionCode {
  const p = resolvePalette(ds, template.roles);
  const f = resolveFonts(ds);
  const vars = `.pd { --pd-accent: ${p.accent}; --pd-ink: ${p.ink}; --pd-muted: ${p.muted}; --pd-surface: ${p.surface}; --pd-line: ${p.line}; --pd-hero-bg: ${p.heroBg}; --pd-hero-ink: ${p.heroInk}; --pd-font-head: ${f.head}; --pd-font-body: ${f.body}; }`;
  const css = scopeCss(`${vars}\n${baseCss(template.style)}\n${cleanTemplateCss(template.css)}`, root);
  return { html: renderHtml(doc, template.style, root), css: sealCss(css), js: "" };
}
