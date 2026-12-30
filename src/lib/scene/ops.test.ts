import { describe, expect, it } from "vitest";
import { compileScene } from "./compile";
import { duplicateNode } from "./ops";
import type { Scene } from "./types";

const scene = (customCss: string): Scene => ({
  version: 1,
  root: { id: "root", tag: "section", children: [{ id: "card", tag: "div", children: [{ id: "title", tag: "h3", text: "One" }] }] },
  customCss,
});

describe("duplicating an element", () => {
  it("gives the copy the same custom styles, hover and nested ones too", () => {
    const { scene: next, newId } = duplicateNode(
      scene('/* cards */ #card:hover, .x { color: red; background: url("a;{b}.png") } @media (min-width: 600px) { #root #card #title { color: blue } } @keyframes spin { to { rotate: 1turn } }'),
      "card",
    );
    expect(newId).toBe("card-copy");
    expect(next.customCss).toContain("#card:hover, .x, #card-copy:hover {");
    expect(next.customCss).toContain("#root #card #title, #root #card-copy #title-copy {");
    expect(next.customCss).toContain('url("a;{b}.png")');
    expect(next.customCss).toContain("/* cards */");
    expect(next.customCss).toContain("@keyframes spin { to { rotate: 1turn } }");
    expect(compileScene(next, { rootClass: "s1" }).css).toMatch(/card-copy:hover\{/);
  });
  it("leaves other styles alone", () => {
    const css = "#title-x { color: red } #cards { color: red }";
    expect(duplicateNode(scene(css), "card").scene.customCss).toBe(css);
    expect(duplicateNode(scene(""), "card").scene.customCss).toBe("");
  });
});
