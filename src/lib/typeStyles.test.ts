import { describe, expect, it } from "vitest";
import { applyImport, importChanges, readTokens } from "./importTokens";
import { emptyDesignSystem, tokenVariables } from "./tokens";
import { addFontLinks, fontRole, googleFontLink, GOOGLE_FONTS, isHeadingStyle, liftTextStyles, lineRatio, resize, setFont, styleLabel, toPx, trackingEm, withUnit } from "./typeStyles";

describe("text sizes", () => {
  it("reads plain sizes and leaves the rest alone", () => {
    expect([toPx("18px"), toPx("1.5rem"), toPx("20"), toPx("clamp(1rem, 2vw, 3rem)"), toPx("2em"), toPx(undefined)]).toEqual([18, 24, 20, null, null, null]);
    expect([withUnit("24"), withUnit("0"), withUnit("1rem"), withUnit(" auto ")]).toEqual(["24px", "0", "1rem", "auto"]);
  });
  it("makes line height and letter spacing follow a new size", () => {
    const h1 = { name: "h1", fontSize: "42px", lineHeight: "54.6px", letterSpacing: "-0.84px", fontWeight: "300" };
    expect(lineRatio(h1)).toBe(1.3);
    expect(resize(h1, 60)).toEqual({ name: "h1", fontSize: "60px", lineHeight: "1.3", letterSpacing: "-0.02em", fontWeight: "300" });
    expect(resize({ name: "h1", fontSize: "2rem", lineHeight: "1.2" }, 40)).toEqual({ name: "h1", fontSize: "2.5rem", lineHeight: "1.2" });
  });
  it("reads relative and unusual line heights and spacing", () => {
    expect(lineRatio({ name: "x", fontSize: "20px", lineHeight: "150%" })).toBe(1.5);
    expect(lineRatio({ name: "x", fontSize: "clamp(1rem,2vw,3rem)", lineHeight: "24px" })).toBeNull();
    expect([trackingEm({ name: "x" }), trackingEm({ name: "x", letterSpacing: "0.1em" }), trackingEm({ name: "x", letterSpacing: "var(--a)" })]).toEqual([0, 0.1, null]);
  });
  it("names and groups styles", () => {
    expect(["h1-display", "h6", "section-heading", "heading-xl"].every(isHeadingStyle)).toBe(true);
    expect(["body", "lead", "section-label", "h7"].some(isHeadingStyle)).toBe(false);
    expect([styleLabel("h2"), styleLabel("body"), styleLabel("section-label")]).toEqual(["Heading 2", "Body text", "Section label"]);
  });
});

describe("setFont", () => {
  const ds = { ...emptyDesignSystem("A", "a"), fonts: { heading: "Rubik, sans-serif", body: "Rubik, sans-serif" }, fontImports: [googleFontLink("Rubik")] };
  it("adds the new font's link, and drops the old one only when nothing uses it", () => {
    const one = setFont(ds, "heading", "Open Sans");
    expect(one.fontImports).toEqual([googleFontLink("Rubik"), googleFontLink("Open Sans")]);
    expect(setFont(one, "body", "Open Sans").fontImports).toEqual([googleFontLink("Open Sans")]);
  });
  it("keeps links it didn't add, and uses them when they have the font", () => {
    const mine = ["https://fonts.googleapis.com/css2?family=Inter&family=Open+Sans:wght@400&display=swap"];
    expect(setFont({ ...ds, fontImports: mine }, "heading", "Open Sans").fontImports).toEqual(mine);
    expect(setFont({ ...ds, fontImports: mine }, "heading", "Lato").fontImports).toEqual([...mine, googleFontLink("Lato")]);
  });
  it("finds the font a style follows", () => {
    expect([fontRole(ds, "h1"), fontRole(ds, "lead"), fontRole({ ...ds, fonts: {} }, "h1")]).toEqual(["heading", "body", undefined]);
    expect(Object.keys(GOOGLE_FONTS)).toContain("Rubik");
  });
});

describe("importing", () => {
  const now = { ...emptyDesignSystem("Mine", "a"), typography: [{ name: "h1", fontSize: "40px", fontWeight: "300" }] };
  it("keeps what the file doesn't mention", () => {
    const file = readTokens(JSON.stringify({ color: { primary: { $value: "#123456", $type: "color" } } }));
    const next = applyImport(now, file, "add");
    expect(next.colors).toEqual({ ...now.colors, primary: "#123456" });
    expect([next.fonts, next.spacing, next.typography, next.breakpoints, next.name]).toEqual([now.fonts, now.spacing, now.typography, now.breakpoints, "Mine"]);
    expect(importChanges(now, next)).toEqual([{ label: "Colors", added: [], changed: ["primary"], removed: [] }]);
  });
  it("replaces only the groups in the file, and says what goes", () => {
    const next = applyImport(now, readTokens(":root{--color-primary:#123456}"), "replace");
    expect(next.colors).toEqual({ primary: "#123456" });
    expect(next.spacing).toEqual(now.spacing);
    expect(importChanges(now, next)[0].removed).toContain("background");
  });
  it("turns CSS text sizes into text styles, so the sliders work on them", () => {
    const next = applyImport(now, readTokens(":root{--text-h1-size:48px;--text-h1-line-height:1.1;--text-h1-family:'Lato';--text-muted:#777777}"), "add");
    expect(next.typography).toEqual([{ name: "h1", fontSize: "48px", fontWeight: "300", lineHeight: "1.1", fontFamily: "'Lato'" }]);
    expect(Object.keys(next.other)).toEqual([]);
    expect(next.fonts).toEqual(now.fonts);
  });
  it("refuses text without values", () => {
    expect(() => readTokens("{ nope")).toThrow(/valid JSON/);
    expect(() => readTokens("hello")).toThrow(/No design values/);
  });
  it("lifts old loose text sizes without changing the variables", () => {
    const old = { ...now, other: { "text-h1-size": "50px", motion: "0.2s" } };
    const lifted = liftTextStyles(old);
    expect(lifted.other).toEqual({ motion: "0.2s" });
    expect(tokenVariables(lifted)).toEqual(tokenVariables(old));
    expect(liftTextStyles(now)).toBe(now);
  });
});

it("adds only the font links that are missing", () => {
  const ds = { ...emptyDesignSystem("A", "a"), fontImports: [googleFontLink("Lato")] };
  expect(addFontLinks(ds, ["Lato", "Inter", "Acme"]).fontImports).toEqual([googleFontLink("Lato"), googleFontLink("Inter")]);
});

describe("importing JSON text styles", () => {
  const h1 = { name: "h1", fontFamily: "Lato", fontSize: "40px", fontWeight: "700", lineHeight: "1.2" };
  const now = { ...emptyDesignSystem("Mine", "a"), typography: [h1] };
  const file = readTokens(JSON.stringify({ text: { h1: { $type: "typography", $value: { fontSize: 48 } } } }));
  it("keeps the fields the file leaves out, and gives bare sizes a unit", () => {
    expect(applyImport(now, file, "add").typography).toEqual([{ ...h1, fontSize: "48px" }]);
  });
  it("names the fields a replaced style loses", () => {
    expect(importChanges(now, applyImport(now, file, "replace"))[0].removed).toEqual(["h1 (font, weight, line height)"]);
  });
  it("reads CSS that starts with an attribute selector", () => {
    expect(readTokens('[data-theme="light"] { --color-primary: #123456; }').colors).toEqual({ primary: "#123456" });
    expect(readTokens("[data-theme=light]{/*x*/--color-primary:#123456}").colors).toEqual({ primary: "#123456" });
  });
  it("isn't fooled by CSS names inside JSON text", () => {
    expect(readTokens(JSON.stringify({ color: { primary: { $value: "#123456", $type: "color", $description: "Maps to --color-primary: main blue" } } })).colors).toEqual({ primary: "#123456" });
  });
  it("gives bare letter spacing a unit but leaves line height", () => {
    const t = readTokens(JSON.stringify({ text: { h1: { $type: "typography", $value: { letterSpacing: -0.5, lineHeight: 1.2 } } } })).typography[0];
    expect(t).toEqual({ name: "h1", letterSpacing: "-0.5px", lineHeight: "1.2" });
  });
});
