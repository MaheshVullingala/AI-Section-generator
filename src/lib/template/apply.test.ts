import { describe, expect, it } from "vitest";
import type { Scene, SceneNode } from "../scene/types";
import { carryOver } from "./apply";
import { emptyContent, type FillContent, type TemplateSlots } from "./types";

const card = (id: string): SceneNode => ({ id, tag: "div", children: [{ id: `${id}-t`, tag: "p", text: id }] }) as SceneNode;
/** A list of cards, each with one text field, under a heading. */
const design = (cards: string[], over: Partial<TemplateSlots> = {}): { scene: Scene; slots: TemplateSlots } => ({
  scene: { root: { id: "root", tag: "section", children: [{ id: "h", tag: "h2", text: "Hi" }, { id: "list", tag: "div", children: cards.map(card) }] } } as unknown as Scene,
  slots: {
    fields: [{ node: "h", kind: "text", label: "Heading" }, ...cards.map((c) => ({ node: `${c}-t`, kind: "text" as const, label: c }))],
    groups: [{ id: "g-list", label: "Cards", itemLabel: "Card", containers: [{ node: "list", items: cards.map((_, i) => i) }], min: 1, max: 8 }],
    backgrounds: [],
    animations: [],
    brandMotions: false,
    ...over,
  },
});
const filled = (values: FillContent["values"], groups: FillContent["groups"] = {}): FillContent => ({ ...emptyContent(), values, groups });

describe("carryOver", () => {
  it("keeps text with its item when the new version adds one in front and reorders", () => {
    const out = carryOver(filled({ h: "Head", "a-t@o0": "A text", "b-t@o1": "B text" }), design(["a", "b"]), design(["new", "b", "a"]));
    expect(out).toMatchObject({ dropped: 0, content: { values: { h: "Head", "a-t@o2": "A text", "b-t@o1": "B text" } } });
  });
  it("keeps copied items, their order and their text", () => {
    const content = filled({ "a-t@n1": "Copy of A", "b-t@o1": "B" }, { "g-list": [{ key: "o1", src: 1 }, { key: "n1", src: 0 }] });
    const out = carryOver(content, design(["a", "b"]), design(["new", "a", "b"]));
    expect(out.dropped).toBe(0);
    expect(out.content.groups).toEqual({ "g-list": [{ key: "o2", src: 2 }, { key: "n1", src: 1 }] });
    expect(out.content.values).toEqual({ "a-t@n1": "Copy of A", "b-t@o2": "B" });
  });
  it("counts text whose item is gone", () => {
    const out = carryOver(filled({ "a-t@o0": "A", "b-t@o1": "B" }), design(["a", "b"]), design(["b"]));
    expect(out).toMatchObject({ dropped: 1, content: { values: { "b-t@o0": "B" } } });
  });
  it("counts each item left out once, with the new limit applied", () => {
    const g = design(["a", "b"]).slots.groups[0];
    const content = filled({ "a-t@n1": "x" }, { "g-list": [{ key: "o0", src: 0 }, { key: "o1", src: 1 }, { key: "n1", src: 0 }] });
    const out = carryOver(content, design(["a", "b"]), design(["a", "b"], { groups: [{ ...g, max: 2 }] }));
    expect(out.dropped).toBe(1);
    expect(out.content.groups["g-list"]).toHaveLength(2);
    expect(out.content.values).toEqual({});
  });
  it("leaves another list's text alone when an item goes", () => {
    const two = (cards: string[]) => {
      const d = design(cards);
      (d.scene.root.children as SceneNode[]).push({ id: "faq", tag: "div", children: [card("q"), card("r")] } as SceneNode);
      d.slots.fields.push({ node: "r-t", kind: "text", label: "r" });
      d.slots.groups.push({ ...d.slots.groups[0], id: "g-faq", containers: [{ node: "faq", items: [0, 1] }] });
      return d;
    };
    const content = filled({ "b-t@o1": "B", "r-t@o1": "FAQ two" }, { "g-list": [{ key: "o1", src: 1 }, { key: "o0", src: 0 }] });
    const out = carryOver(content, two(["a", "b"]), two(["a"]));
    expect(out.content.values).toEqual({ "r-t@o1": "FAQ two" });
    expect(out.dropped).toBe(1);
  });
  it("moves text along when a list becomes repeatable, or stops being it", () => {
    const fixed = design(["a", "b"], { groups: [] });
    expect(carryOver(filled({ "b-t": "B" }), fixed, design(["a", "b"]))).toMatchObject({ dropped: 0, content: { values: { "b-t@o1": "B" } } });
    expect(carryOver(filled({ "b-t@o1": "B", "a-t@n1": "copy" }), design(["a", "b"]), fixed)).toMatchObject({ dropped: 1, content: { values: { "b-t": "B" } } });
  });
});
