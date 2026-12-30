import { describe, expect, it } from "vitest";
import { compileScene, scopeCustomCss, unsafeUrl } from "./compile";
import { sanitizeSvg, scopeSvgIds } from "./svg";
import type { Scene, SceneNode } from "./types";

const scene = (children: SceneNode[], more: Partial<Scene> = {}) => ({ root: { id: "root", tag: "section", children }, ...more }) as Scene;
const css = (text: string) => scopeCustomCss(text, scene([]), "sg-1");

describe("custom CSS", () => {
  it("prefixes selectors, maps ids and renames keyframes", () => {
    expect(css("#card:hover, .a{color:red;animation:spin 1s}\n@keyframes spin{to{rotate:1turn}}")).toBe(
      ".sg-1 .n-card:hover,.sg-1 .a{color:red;animation:sg-1-spin 1s;}@keyframes sg-1-spin{to{rotate:1turn;}}",
    );
    expect(css("#root.is-enhanced [data-sg-reveal]{transform:scale(.9)}")).toBe(".sg-1.is-enhanced [data-sg-reveal]:not(.is-visible){transform:scale(.9);}");
  });
  it("drops statements that load files or change the host page", () => {
    expect(css('@import url("https://x.com/a;b.css");.a{color:red}@page{margin:0}@layer x, y;.b{color:blue}')).toBe(".sg-1 .a{color:red;}.sg-1 .b{color:blue;}");
  });
  it("keeps :is() lists and nested rules inside the section", () => {
    expect(css(":is(h1, h2){margin:0}")).toBe(".sg-1 :is(h1, h2){margin:0;}");
    expect(css(".a{color:red;&:hover, .b{color:blue}@media (min-width:9px){color:green}}")).toBe(".sg-1 .a{color:red;&:hover,.b{color:blue;}@media (min-width:9px){color:green;}}");
    expect(css("@media (min-width:9px){.a{color:red}}")).toBe("@media (min-width:9px){.sg-1 .a{color:red;}}");
  });
  it("closes what was left open, and carries on after a stray brace", () => {
    expect(css(".a{color:red")).toBe(".sg-1 .a{color:red;}");
    expect(css(".a{color:red}}.b{color:blue}")).toBe(".sg-1 .a{color:red;}.sg-1 .b{color:blue;}");
  });
  it("keeps data URLs and quoted text whole", () => {
    expect(css('.a{background:url(data:image/png;base64,AA==);content:"};"}')).toBe('.sg-1 .a{background:url(data:image/png;base64,AA==);content:"};";}');
  });
});

describe("compileScene", () => {
  it("never lets CSS close its style tag", () => {
    const code = compileScene(scene([], { customCss: '.a{content:"<</style>/style><script>x</script>"}' }), { rootClass: "sg-1" });
    expect(code.css).not.toMatch(/<\/style/i);
  });
  it("leaves out links that run code", () => {
    for (const href of ["javascript:x", "java\tscript:x", "\u0001javascript:x", " JaVaScRiPt:x", "vbscript:x", "data:text/html,x"]) expect(unsafeUrl(href)).toBe(true);
    for (const href of ["/a", "https://x.com/javascript:1", "#a", "mailto:a@b.c", "data:image/png;base64,AA"]) expect(unsafeUrl(href)).toBe(false);
    const { html } = compileScene(scene([{ id: "a", tag: "button", attrs: { formaction: "java\nscript:x" } } as SceneNode]), { rootClass: "sg-1" });
    expect(html).not.toContain("formaction");
  });
  it("leaves a script with a typing mistake out, so the rest still runs", () => {
    const js = compileScene(scene([{ id: "t", tag: "div", behavior: { type: "tabs" } } as SceneNode], { customJs: "if (x { }" }), { rootClass: "sg-1" }).js;
    expect(() => new Function(js)).not.toThrow();
    expect(js).toContain("Section script failed:");
    expect(js).not.toContain("if (x {");
    expect(compileScene(scene([], { customJs: "root.x = 1" }), { rootClass: "sg-1" }).js).toContain("root.x = 1");
  });
  it("gives icon ids their own names per element, unless the script uses them", () => {
    const icon = { id: "i", tag: "svg", svg: '<svg><linearGradient id="g"/><path id="p" fill="url(#g)"/></svg>' } as SceneNode;
    const { html } = compileScene(scene([icon]), { rootClass: "sg-1" });
    expect(html).toContain('id="sg-1-i-g"');
    expect(html).toContain('fill="url(#sg-1-i-g)"');
    expect(html).toContain('id="p"');
    expect(scopeSvgIds('<svg><use href="#g"/><g id="g"/></svg>', "x", "root.querySelector('#g')")).toContain('id="g"');
    // A name that only looks like it (linear-gradient) doesn't count.
    expect(scopeSvgIds('<svg><use href="#grad"/><g id="grad"/></svg>', "x", "background:linear-gradient(red,blue)")).toContain('id="x-grad"');
  });
});

describe("sanitizeSvg", () => {
  it("handles a half-written icon right away", () => {
    const start = performance.now();
    sanitizeSvg(`<svg><path ${"a".repeat(50_000)}`);
    sanitizeSvg(`<svg>${"<a b='".repeat(20_000)}`);
    sanitizeSvg(`<svg><path d="M0 0" ${"x ".repeat(50_000)}`);
    expect(performance.now() - start).toBeLessThan(1000);
  });
  it("refuses addresses written in code", () => {
    for (const v of ["url&#40;https://x.com/a.svg#b)", "url&lpar;https://x.com)", "\\75rl(https://x.com)", "url(https://x.com", "image-set('https://x.com/a.png' 1x)"])
      expect(sanitizeSvg(`<svg><rect fill="${v}" style="background:${v}"/></svg>`)).toBe("<svg><rect/></svg>");
    expect(sanitizeSvg('<svg><rect fill="url(#g)"/></svg>')).toBe('<svg><rect fill="url(#g)"/></svg>');
  });
});
