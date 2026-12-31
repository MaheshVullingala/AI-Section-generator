import { describe, expect, it } from "vitest";
import { buildDiagram } from "./diagram";
import { diagramText, handOver, missingFor, suggestVisual, takeStart } from "./visual";

const LIST = "Foundations\n- Protocol IP\n- Compute IP\nIntegration\n- Software";

describe("suggestVisual", () => {
  it("reads the kind from the prompt's words", () => {
    expect(suggestVisual("A block diagram of how our IP becomes silicon")).toBe("diagram");
    expect(suggestVisual("A photo of our chip package with each layer explained")).toBe("image");
    expect(suggestVisual("Make this picture of our flowchart clickable")).toBe("diagram");
    expect(suggestVisual(LIST)).toBe("diagram");
  });
  it("suggests nothing without a clue", () => {
    expect(suggestVisual("")).toBeNull();
    expect(suggestVisual("Our new product for engineers")).toBeNull();
  });
});

describe("diagramText", () => {
  it("is empty for a sentence, since it names no boxes", () => {
    expect(diagramText("Show how our IP becomes silicon")).toBe("");
  });
  it("drops an opening request but keeps a title", () => {
    expect(diagramText(`Make a block diagram:\n${LIST}`)).toBe(LIST);
    expect(buildDiagram(diagramText(`From IP to silicon\n${LIST}`))!.diagram.heading).toBe("From IP to silicon");
  });
  it("keeps a first stage named with a request word", () => {
    const list = "Design\n- RTL\n- Verification\nManufacture\n- Fab\n- Test";
    expect(diagramText(list)).toBe(list);
  });
  it("passes on a single box or heading when a picture has the rest", () => {
    expect(diagramText("- Protocol IP: our own wording")).toBe("");
    expect(diagramText("- Protocol IP: our own wording", true)).toBe("- Protocol IP: our own wording");
    expect(diagramText("Make this\nHeading: Our IP", true)).toBe("Heading: Our IP");
    expect(diagramText("A diagram of our flow: from IP to silicon", true)).toBe("");
  });
  it("accepts a chain of arrows", () => {
    expect(diagramText("IP -> Subsystem -> Silicon")).not.toBe("");
  });
});

describe("missingFor", () => {
  it("asks for what each kind needs", () => {
    expect(missingFor("image", LIST, false)).toMatch(/Add the image/);
    expect(missingFor("diagram", "How it fits together", false)).toMatch(/list its boxes/);
    expect(missingFor("diagram", LIST, false)).toBe("");
    expect(missingFor("diagram", "", true)).toBe("");
  });
});

describe("handing over to the page that makes it", () => {
  it("gives it once, only to the right section and kind", () => {
    handOver({ kind: "diagram", sectionId: "a", prompt: "p", content: "c", image: null });
    expect(takeStart("diagram", "b")).toBeNull();
    expect(takeStart("image", "a")).toBeNull();
    expect(takeStart("diagram", "a")?.content).toBe("c");
    expect(takeStart("diagram", "a")).toBeNull();
  });
});
