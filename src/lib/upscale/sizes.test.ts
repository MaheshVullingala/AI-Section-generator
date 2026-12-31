import { describe, expect, it } from "vitest";
import { roughTime, suggestScale, tooLarge } from "./sizes";

describe("upscale sizes", () => {
  it("offers the smallest scale that fills a section", () => {
    expect(suggestScale({ w: 841, h: 560 })).toBe(2);
    expect(suggestScale({ w: 300, h: 400 })).toBe(4);
    expect(suggestScale({ w: 1200, h: 400 })).toBeNull();
    expect(suggestScale({ w: 500, h: 4 })).toBeNull();
  });
  it("knows the limit", () => {
    expect(tooLarge({ w: 1600, h: 1200 })).toBe(false);
    expect(tooLarge({ w: 2000, h: 1200 })).toBe(true);
  });
  it("words times", () => {
    expect([10, 60, 130, 600].map(roughTime)).toEqual(["less than a minute", "about a minute", "about 2 minutes", "about 10 minutes"]);
  });
});
