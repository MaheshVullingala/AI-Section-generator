import { describe, expect, it } from "vitest";
import { parseCssVariables, parseTokensJson } from "./tokens";

describe("parseCssVariables", () => {
  it("keeps the light values and follows links", () => {
    const ds = parseCssVariables(`
      :root { --blue-500: #0c72c7; --color-primary: var(--blue-500); --color-text: #111; --shadow-md: 0 4px 8px rgba(0, 0, 0, .2); --color-muted: var(--nope, #777) }
      @media (prefers-color-scheme: dark) { :root { --color-primary: #fff; --color-text: #eee } }
      [data-theme="dark"] { --color-text: #ddd; --color-glow: #0ff }`);
    expect(ds.colors).toMatchObject({ primary: "#0c72c7", text: "#111", muted: "#777", glow: "#0ff" });
    expect(ds.shadows.md).toBe("0 4px 8px rgba(0, 0, 0, .2)");
  });
  it("survives links that go in a circle", () => {
    expect(parseCssVariables(":root{--color-a:var(--color-b);--color-b:var(--color-a)}").colors.a).toContain("var(");
  });
});

describe("parseTokensJson", () => {
  it("resolves linked tokens, with or without the set name", () => {
    const ds = parseTokensJson(JSON.stringify({ core: { blue: { 500: { value: "#0c72c7", type: "color" } }, gap: { value: 4, type: "spacing" } }, sem: { color: { primary: { value: "{blue.500}", type: "color" }, link: { value: "{core.blue.500}", type: "color" }, lost: { value: "{nope}", type: "color" } } } }));
    expect(ds.colors).toMatchObject({ "color-primary": "#0c72c7", "color-link": "#0c72c7" });
    expect(Object.values(ds.colors).join()).not.toContain("{");
  });
  it("keeps the light side of a light and dark pair", () => {
    const ds = parseTokensJson(JSON.stringify({ color: { light: { text: { $value: "#111", $type: "color" } }, dark: { text: { $value: "#eee", $type: "color" } } } }));
    expect(Object.values(ds.colors)).toEqual(["#111"]);
    // "dark" on its own is just a color name
    expect(Object.values(parseTokensJson(JSON.stringify({ color: { grey: { dark: { $value: "#333" }, soft: { $value: "#eee" } } } })).colors)).toEqual(["#333", "#eee"]);
  });
  it("writes shadows and colors as CSS", () => {
    const ds = parseTokensJson(
      JSON.stringify({
        shadow: {
          a: { $type: "shadow", $value: { offsetX: { value: 0, unit: "px" }, offsetY: { value: 4, unit: "px" }, blur: { value: 8, unit: "px" }, spread: { value: 0, unit: "px" }, color: "#0003" } },
          b: { type: "boxShadow", value: [{ x: "0", y: "2", blur: "4", spread: "0", color: "#0002", type: "innerShadow" }] },
        },
        color: { brand: { $type: "color", $value: { colorSpace: "srgb", components: [0, 0.5, 1], alpha: 0.5 } } },
      }),
    );
    expect(ds.shadows).toMatchObject({ a: "0px 4px 8px 0px #0003", b: "inset 0 2px 4px 0 #0002" });
    expect(ds.colors.brand).toBe("color(srgb 0 0.5 1 / 0.5)");
  });
});
