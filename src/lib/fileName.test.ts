import { describe, expect, it } from "vitest";
import { fileStem, slugPart, uniqueNames } from "./fileName";

describe("file naming", () => {
  it("joins product, type and extra parts, AEM-safe", () => {
    expect(fileStem({ product: "Virtuoso Studio", type: "Thumbnail" }, ["850x500"])).toBe("virtuoso-studio-thumbnail-850x500");
    expect(slugPart("  Café / Overview!! ")).toBe("cafe-overview");
  });
  it("falls back to the image name when product and type are empty", () => {
    expect(fileStem({ product: "", type: "" }, ["510x300"], "Webinar Hero")).toBe("webinar-hero-510x300");
    expect(fileStem({ product: "Spectre", type: "" }, [], "x")).toBe("spectre");
  });
  it("numbers duplicates", () => {
    expect(uniqueNames(["a.jpg", "a.jpg", "b.jpg", "a.jpg"])).toEqual(["a.jpg", "a-2.jpg", "b.jpg", "a-3.jpg"]);
  });
});
