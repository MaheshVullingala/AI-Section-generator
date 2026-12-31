import { describe, expect, it } from "vitest";
import { merge3 } from "./merge";

describe("merge3", () => {
  it("keeps what each side changed, and lets the later save win on the same value", () => {
    expect(merge3({ a: 1, b: 1, c: 1 }, { a: 2, b: 1, c: 2 }, { a: 1, b: 3, c: 3 })).toEqual({ a: 2, b: 3, c: 2 });
  });
  it("keeps both new versions, mine last", () => {
    const v = (id: string) => ({ id });
    expect(merge3([v("1")], [v("1"), v("mine")], [v("1"), v("theirs")])).toEqual([v("1"), v("theirs"), v("mine")]);
  });
  it("applies a removal, unless the other side changed that item", () => {
    const base = [{ id: "a", n: 1 }, { id: "b", n: 1 }];
    expect(merge3(base, [{ id: "a", n: 1 }], base.map((x) => ({ ...x })))).toEqual([{ id: "a", n: 1 }]);
    expect(merge3(base, [{ id: "a", n: 1 }], [{ id: "a", n: 1 }, { id: "b", n: 2 }])).toEqual([{ id: "a", n: 1 }, { id: "b", n: 2 }]);
  });
  it("keeps my new order and their added item", () => {
    const [a, b, c, d] = ["a", "b", "c", "d"].map((id) => ({ id }));
    expect(merge3([a, b, c], [c, a, b], [a, b, d, c])).toEqual([c, a, b, d]);
  });
  it("treats a removed key as a change", () => {
    expect(merge3({ a: 1, b: 1 }, { b: 1 }, { a: 1, b: 2 })).toEqual({ b: 2 });
  });
  it("never mixes two people's drafts of a design", () => {
    const draft = (t: string, u: string) => ({ draft: { scene: { t, u } } });
    expect(merge3(draft("0", "0"), draft("mine", "0"), draft("0", "theirs"))).toEqual(draft("mine", "0"));
  });
});
