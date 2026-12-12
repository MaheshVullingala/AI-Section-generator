import { describe, expect, it } from "vitest";
import { codeMatches, hashCode, isEmail, newCode, passwordProblem } from "./admin";

describe("setup codes", () => {
  it("makes 6-digit codes", () => {
    for (let i = 0; i < 200; i++) expect(newCode()).toMatch(/^\d{6}$/);
  });
  it("matches only the right code, email and secret", () => {
    const h = hashCode("a@cadence.com", "012345", "s");
    expect(codeMatches("A@cadence.com", "012345", h, "s")).toBe(true);
    expect(codeMatches("a@cadence.com", "012346", h, "s")).toBe(false);
    expect(codeMatches("b@cadence.com", "012345", h, "s")).toBe(false);
    expect(codeMatches("a@cadence.com", "012345", h, "t")).toBe(false);
    expect(codeMatches("a@cadence.com", "012345", "abc", "s")).toBe(false);
  });
});

describe("checks", () => {
  it("password rule", () => {
    expect(passwordProblem("short1")).toBeTruthy();
    expect(passwordProblem("longenoughbutnonumber")).toBeTruthy();
    expect(passwordProblem("imagio-2026-pass")).toBeNull();
  });
  it("email", () => {
    expect(isEmail("x@cadence.com")).toBe(true);
    expect(isEmail("nope")).toBe(false);
  });
});
