import { describe, expect, it } from "vitest";
import { emptyDesignSystem } from "../tokens";
import { inline, renderPdfDoc } from "./render";
import { BUILTIN_TEMPLATES, cleanTemplateCss, resolvePalette, scopeCss } from "./templates";
import { cleanBlock, mergeParts, type PdfDoc } from "./types";

const sizes = new Map([[2, { w: 1000, h: 1400 }]]);

describe("cleanBlock", () => {
  it("turns a figure box in page pixels into fractions and drops tiny boxes", () => {
    expect(cleanBlock({ type: "figure", page: 2, box: { x: 100, y: 140, w: 500, h: 700 }, alt: "Chip" }, sizes)).toEqual({
      type: "figure",
      page: 2,
      box: { x: 0.1, y: 0.1, w: 0.5, h: 0.5 },
      alt: "Chip",
    });
    expect(cleanBlock({ type: "figure", page: 2, box: { x: 0, y: 0, w: 10, h: 10 }, alt: "icon" }, sizes)).toBeNull();
    expect(cleanBlock({ type: "figure", page: 9, box: { x: 0, y: 0, w: 500, h: 500 } }, sizes)).toBeNull();
  });
  it("keeps headings in range and drops unknown or empty blocks", () => {
    expect(cleanBlock({ type: "heading", level: 1, text: "Intro" }, sizes)).toEqual({ type: "heading", level: 2, text: "Intro" });
    expect(cleanBlock({ type: "paragraph", text: "   " }, sizes)).toBeNull();
    expect(cleanBlock({ type: "video", src: "x" }, sizes)).toBeNull();
    expect(cleanBlock({ type: "cta", label: "Go", href: "javascript:alert(1)" }, sizes)).toBeNull();
  });
});

describe("mergeParts", () => {
  it("joins blocks that run over a page-range break", () => {
    const doc = mergeParts(
      [
        { title: "DDR5 PHY", eyebrow: "Datasheet", blocks: [{ type: "paragraph", text: "The PHY sup-" }, { type: "table", header: ["Spec", "Value"], rows: [["Rate", "8400"]] }] },
        {
          title: "",
          blocks: [
            { type: "table", header: ["Spec", "Value"], rows: [["Lanes", "x16"]], continues: true },
            { type: "paragraph", text: "Next." },
          ],
        },
      ],
      { name: "ddr5.pdf", pages: 8 },
    );
    expect(doc.title).toBe("DDR5 PHY");
    expect(doc.eyebrow).toBe("Datasheet");
    expect(doc.blocks).toHaveLength(3);
    expect(doc.blocks[1]).toEqual({ type: "table", header: ["Spec", "Value"], rows: [["Rate", "8400"], ["Lanes", "x16"]] });
  });
  it("mends a word hyphenated across the break", () => {
    const doc = mergeParts(
      [{ blocks: [{ type: "paragraph", text: "The PHY sup-" }] }, { blocks: [{ type: "paragraph", text: "ports LPDDR5X.", continues: true }] }],
      { name: "a.pdf", pages: 2 },
    );
    expect(doc.blocks).toEqual([{ type: "paragraph", text: "The PHY supports LPDDR5X." }]);
    expect(doc.title).toBe("a");
  });
});

describe("inline", () => {
  it("escapes HTML and keeps safe formatting and links only", () => {
    expect(inline("<b>x</b> **bold** *it* [site](https://cadence.com) [bad](javascript:x)")).toBe(
      '&lt;b&gt;x&lt;/b&gt; <strong>bold</strong> <em>it</em> <a href="https://cadence.com" target="_blank" rel="noopener">site</a> bad',
    );
    expect(inline("Visit www.cadence.com.")).toBe('Visit <a href="https://www.cadence.com" target="_blank" rel="noopener">www.cadence.com</a>.');
  });
});

describe("template CSS", () => {
  it("scopes selectors to the page and keeps media queries", () => {
    const css = scopeCss(".pd { color: red } .pd-h2, h3 { margin: 0 } @media (max-width: 600px) { .pd-title { font-size: 20px } } :root { --x: 1 }", "sg-1");
    expect(css).toContain(".sg-1 { color: red }");
    expect(css).toContain(".sg-1 .pd-h2, .sg-1 h3 {");
    expect(css).toContain("@media (max-width: 600px) {\n.sg-1 .pd-title {");
    expect(css).toContain(".sg-1 { --x: 1 }");
    expect(scopeCss(".pd-hero-band .pd-hero { color: red } .pd-specs-title { margin: 0 }", "sg-1")).toBe(".sg-1.pd-hero-band .pd-hero { color: red }\n.sg-1 .pd-specs-title { margin: 0 }\n");
  });
  it("strips things that could escape the page", () => {
    const out = cleanTemplateCss("</style><script>x</script> .pd{background:url(javascript:x)} @import url(x.css); .a{position:fixed}");
    expect(out).not.toMatch(/<\/?style|@import|javascript|position:\s*fixed/i);
  });
});

describe("renderPdfDoc", () => {
  const doc: PdfDoc = {
    eyebrow: "Datasheet",
    title: "Tensilica DSP",
    subtitle: "",
    summary: "",
    blocks: [
      { type: "heading", level: 2, text: "Overview" },
      { type: "paragraph", text: "Fast." },
      { type: "heading", level: 2, text: "Specs" },
      { type: "specs", items: [{ label: "Clock", value: "1 GHz" }] },
      { type: "heading", level: 2, text: "Ordering" },
      { type: "table", header: ["Part", "Note"], rows: [["A1"]] },
      { type: "figure", page: 1, box: { x: 0, y: 0, w: 1, h: 1 }, alt: "No picture yet" },
    ],
    source: { name: "dsp.pdf", pages: 3 },
  };
  it("renders accessible markup with a contents list and pads short table rows", () => {
    const ds = emptyDesignSystem("CDNS");
    const { html, css } = renderPdfDoc(doc, BUILTIN_TEMPLATES[0], ds, "sg-9");
    expect(html).toContain('<article class="sg-9 pd');
    expect(html).toContain('<nav class="pd-toc" aria-label="Contents">');
    expect(html).toContain('<h2 class="pd-h2" id="sg-9-s2">Specs</h2>');
    expect(html).toContain('<th scope="row">A1</th><td></td>');
    expect(html).not.toContain("<img");
    expect(css).toContain(".sg-9 { --pd-accent: var(--color-primary, #4f46e5)");
    expect(css).not.toMatch(/^\.pd/m);
  });
  it("leaves out the contents list for the datasheet template", () => {
    const { html } = renderPdfDoc(doc, BUILTIN_TEMPLATES[1], emptyDesignSystem(), "sg-9");
    expect(html).not.toContain("pd-toc");
    expect(html).toContain("pd-hero-band");
  });
});

describe("resolvePalette", () => {
  it("picks readable roles from a brand design system", () => {
    const ds = emptyDesignSystem();
    ds.colors = { primary: "#0C72C7", accent: "#E0002A", grey: "#F5F5F5", navy: "#002C52", text: "#33393D", "text-subtle": "#969EA3", white: "#FFFFFF" };
    const p = resolvePalette(ds);
    expect(p.accent).toContain("--color-primary");
    expect(p.ink).toContain("--color-text,");
    // #969EA3 on white is under 4.5:1, so secondary text is a lighter mix of the text colour instead.
    expect(p.muted).toBe("color-mix(in srgb, var(--pd-ink) 80%, #fff)");
    expect(p.surface).toContain("--color-grey");
    expect(p.heroBg).toContain("--color-navy");
    expect(p.heroInk).toContain("--color-white");
  });
});

describe("small print", () => {
  it("only treats stars around words as formatting", () => {
    expect(inline("5 * 3 * 2 = 30")).toBe("5 * 3 * 2 = 30");
    expect(inline("Price* and terms*")).toBe("Price* and terms*");
    expect(inline("**Bold** and *soft*")).toBe("<strong>Bold</strong> and <em>soft</em>");
  });
  it("keeps brackets in web addresses", () => {
    expect(inline("See https://x.com/A_(b).")).toContain('href="https://x.com/A_(b)"');
    expect(inline("(see https://x.com/a)")).toContain('href="https://x.com/a" target="_blank" rel="noopener">https://x.com/a</a>)');
    expect(inline("[A](https://x.com/A_(b))")).toMatch(/href="https:\/\/x.com\/A_\(b\)"[^>]*>A<\/a>$/);
  });
  it("keeps the hyphen of a part number that runs over a page", () => {
    const join = (a: string, b: string) => (mergeParts([{ blocks: [{ type: "paragraph", text: a }] }, { blocks: [{ type: "paragraph", text: b, continues: true }] }], { name: "x.pdf", pages: 2 } as never).blocks[0] as { text: string }).text;
    expect(join("up to DDR5-", "6400 speeds")).toBe("up to DDR5-6400 speeds");
    expect(join("an algo-", "rithm")).toBe("an algorithm");
    expect(join("one -", "two")).toBe("one - two");
  });
  it("falls back when a template's color was renamed", () => {
    const ds = emptyDesignSystem();
    expect(() => resolvePalette(ds, { accent: "gone", ink: "toString" })).not.toThrow();
    expect(resolvePalette(ds, { accent: "gone" })).toEqual(resolvePalette(ds));
  });
});
