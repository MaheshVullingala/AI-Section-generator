import { describe, expect, it } from "vitest";
import type { Section } from "../types";
import { isUntouched, kitTitle } from "./target";

const empty = { projectId: "p", messages: [], versions: [], variants: [] } as unknown as Section;

describe("section for an interactive visual", () => {
  it("only accepts a section nobody has worked in", () => {
    expect(isUntouched(empty, "p")).toBe(true);
    expect(isUntouched(null, "p")).toBe(false);
    expect(isUntouched(empty, "other")).toBe(false);
    for (const part of [{ messages: [{}] }, { versions: [{}] }, { variants: [{}] }, { draft: {} }]) expect(isUntouched({ ...empty, ...part } as Section, "p")).toBe(false);
  });
  it("keeps a name someone chose", () => {
    expect(kitTitle("Pricing diagram", "From IP")).toBe("Pricing diagram");
    expect(kitTitle("Section 13", "From IP")).toBe("From IP");
    expect(kitTitle("", " ")).toBe("Block diagram");
  });
});
