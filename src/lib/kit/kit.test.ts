import { describe, expect, it } from "vitest";
import { compileScene } from "../scene/compile";
import { proposeSlots } from "../template/propose";
import { emptyDesignSystem } from "../tokens";
import { EXAMPLE_CONTENT, parseContent } from "./content";
import { buildDiagram, cleanLinks, closeGaps, starterDiagram } from "./diagram";
import { contrast, diagramScene, stageTones } from "./scene";
import type { Diagram } from "./types";

const names = (d: Diagram) => d.stages.map((s) => s.boxes.map((b) => b.name));
const box = (title: string, x: number, y: number, w: number, h: number, text = "") => ({ title, x, y, w, h, text });

/** Where the boxes sit in a typical four-column diagram, with captions and an outer panel. */
const PICTURE = [
  box("Panel", 0.04, 0.16, 0.92, 0.68),
  box("Foundations", 0.1, 0.09, 0.1, 0.05),
  box("Protocol IP", 0.06, 0.21, 0.2, 0.16, "From the image"),
  box("Security", 0.06, 0.64, 0.2, 0.16),
  box("Compute IP", 0.06, 0.43, 0.2, 0.16),
  box("System IP", 0.3, 0.53, 0.2, 0.27),
  box("Software", 0.3, 0.21, 0.2, 0.27),
  box("SoC", 0.53, 0.21, 0.21, 0.59),
];

describe("parseContent", () => {
  it("reads stages, captions, boxes and descriptions", () => {
    const c = parseContent(EXAMPLE_CONTENT);
    expect(c.heading).toBe("From IP to silicon");
    expect(c.stages.map((s) => [s.top, s.bottom, s.items.length])).toEqual([
      ["Foundations", "IP", 2],
      ["Integration", "Subsystem", 2],
    ]);
    expect(c.stages[0].items[0]).toEqual({ name: "Protocol IP", text: "Interfaces to memory, networks and other chips." });
    expect(c.unused).toEqual([]);
  });
  it("reads links, including lists and chains", () => {
    expect(parseContent("A, B -> C → D").links).toEqual([["A", "C"], ["B", "C"], ["C", "D"]]);
  });
  it("keeps hyphens inside names", () => {
    expect(parseContent("- Place-and-route: Wires it up").items).toEqual([{ name: "Place-and-route", text: "Wires it up" }]);
  });
  it("reads Markdown headings as the title, then stages", () => {
    const c = parseContent("# Title\n## One\n- a\n## Two\n- b");
    expect(c.heading).toBe("Title");
    expect(c.stages.map((s) => s.top)).toEqual(["One", "Two"]);
  });
});

describe("parseContent, awkward text", () => {
  it("keeps an arrow inside a description", () => {
    const c = parseContent("One\n- A: Moves data from CPU -> memory\n- B\nTwo\n- C");
    expect(c.links).toEqual([]);
    expect(c.stages.map((s) => s.items.map((i) => i.name))).toEqual([["A", "B"], ["C"]]);
  });
  it("reads Markdown stages without a title", () => {
    const c = parseContent("## One\n- A\n- B\n## Two\n- C");
    expect(c.heading).toBe("");
    expect(c.stages.map((s) => s.top)).toEqual(["One", "Two"]);
  });
  it("reads numbered stage names over bulleted boxes", () => {
    expect(parseContent("1. One\n- A\n2. Two\n- B").stages.map((s) => s.top)).toEqual(["One", "Two"]);
    expect(parseContent("One\n1. A\n2. B").stages[0].items).toHaveLength(2);
  });
});

describe("buildDiagram", () => {
  it("groups the picture's boxes into stages in reading order", () => {
    const { diagram } = buildDiagram("", { regions: PICTURE, wide: true })!;
    expect(names(diagram)).toEqual([["Protocol IP", "Compute IP", "Security"], ["Software", "System IP"], ["SoC"]]);
    expect(diagram.stages[0].top).toBe("Foundations");
    expect(diagram.stages[0].boxes[0].to).toEqual(diagram.stages[1].boxes.map((b) => b.id));
    expect(diagram.stages[2].boxes[0].to).toEqual([]);
  });
  it("reads a tall picture from top to bottom", () => {
    const { diagram } = buildDiagram("", { regions: [box("A", 0.1, 0.1, 0.3, 0.2), box("B", 0.6, 0.1, 0.3, 0.2), box("C", 0.1, 0.6, 0.8, 0.2)], wide: false })!;
    expect(names(diagram)).toEqual([["A", "B"], ["C"]]);
  });
  it("lets the text replace descriptions, and reports what it couldn't place", () => {
    const { diagram, unplaced } = buildDiagram("- protocol ip: Mine\n- Analog IP: Not in the image", { regions: PICTURE, wide: true })!;
    expect(diagram.stages[0].boxes[0].text).toBe("Mine");
    expect(unplaced).toEqual(["Analog IP: Not in the image"]);
  });
  it("uses the text's own stages over the picture, keeping the picture's descriptions", () => {
    const { diagram } = buildDiagram("One\n- Protocol IP\nTwo\n- SoC", { regions: PICTURE, wide: true })!;
    expect(names(diagram)).toEqual([["Protocol IP"], ["SoC"]]);
    expect(diagram.stages[0].boxes[0].text).toBe("From the image");
  });
  it("draws only the arrows the text names", () => {
    const { diagram, unplaced } = buildDiagram("One\n- A\n- B\nTwo\n- C\nA -> C\nB -> Nowhere")!;
    expect(diagram.stages[0].boxes.map((b) => b.to.length)).toEqual([1, 0]);
    expect(unplaced).toEqual(["B → Nowhere"]);
  });
  it("orders boxes by their links when there are no stages, even in a loop", () => {
    expect(names(buildDiagram("A -> B -> C")!.diagram)).toEqual([["A"], ["B"], ["C"]]);
    expect(buildDiagram("A -> B\nB -> A")!.diagram.stages.length).toBeGreaterThan(0);
  });
  it("needs at least two boxes", () => {
    expect(buildDiagram("Just a sentence about our product.")).toBeNull();
    expect(buildDiagram("", { regions: [box("One", 0, 0, 1, 1)], wide: true })).toBeNull();
  });
  it("reports boxes over the limit instead of dropping them silently", () => {
    const { diagram, unplaced } = buildDiagram(`One\n${Array.from({ length: 8 }, (_, i) => `- Box ${i}`).join("\n")}\nTwo\n- End`)!;
    expect(diagram.stages[0].boxes).toHaveLength(6);
    expect(unplaced).toEqual(["Box 6", "Box 7"]);
  });
  it("drops a panel around one box, and an icon inside a box", () => {
    const { diagram } = buildDiagram("", { regions: [box("Panel", 0, 0, 0.45, 1), box("A", 0.02, 0.1, 0.4, 0.8), box("B", 0.55, 0.1, 0.4, 0.8), box("Icon", 0.6, 0.2, 0.05, 0.1)], wide: true })!;
    expect(names(diagram)).toEqual([["A"], ["B"]]);
  });
  it("joins the stages on either side of an emptied one", () => {
    const d = starterDiagram();
    const out = closeGaps({ ...d, stages: d.stages.map((s, i) => (i === 1 ? { ...s, boxes: [] } : s)) });
    expect(out.stages).toHaveLength(2);
    expect(out.stages[0].boxes[0].to).toEqual(["b3"]);
  });
  it("drops links to boxes that are no longer in the next stage", () => {
    const d = starterDiagram();
    expect(cleanLinks({ ...d, stages: [d.stages[0], d.stages[2]] }).stages[0].boxes[0].to).toEqual([]);
  });
});

describe("diagramScene", () => {
  const ds = emptyDesignSystem();
  it("compiles to a scoped, escaped section with its links in the markup", () => {
    const { diagram } = buildDiagram("One\n- <img src=x onerror=alert(1)>: a \"quoted\" text\nTwo\n- End")!;
    const code = compileScene(diagramScene(diagram, ds), { rootClass: "sg-x" });
    expect(code.html).not.toContain("<img");
    expect(code.html).toContain('data-to="b2"');
    expect(code.css).toContain(".sg-x .n-board .kd-line");
    expect(code.js).toContain("sg-x");
  });
  it("gives every box name and description its own editable node", () => {
    const { diagram } = buildDiagram(EXAMPLE_CONTENT)!;
    const labels = proposeSlots(diagramScene(diagram, ds), ds).fields.map((f) => f.node);
    for (const b of diagram.stages.flatMap((s) => s.boxes)) expect(labels).toEqual(expect.arrayContaining([b.id, `note-${b.id}-text`]));
  });
  it("picks text for the project's own primary colour, in any common format", () => {
    for (const primary of ["rgb(255, 230, 0)", "#ffe600ff", "#e5e5e5"]) expect(stageTones({ ...ds, colors: { primary } }, 1)[0].ink).toBe("#111111");
  });
  it("picks readable text on every brand colour and skips greys", () => {
    const tones = stageTones({ ...ds, colors: { primary: "#0C72C7", accent: "#E0002A", cyan: "#00C9DB", surface: "#F5F5F5", grey: "#969EA3" } }, 4);
    expect(tones.map((t) => t.background)).toEqual(["var(--color-primary, #0c72c7)", "var(--color-accent, #e0002a)", "var(--color-cyan, #00c9db)", "var(--color-primary, #0c72c7)"]);
    for (const t of tones) expect(contrast(t.background.match(/#\w+/)![0], t.ink)).toBeGreaterThan(4.5);
  });
});
