import { describe, expect, it } from "vitest";
import { errorMessage } from "./claude";
import { ERROR_DETAIL, retryPlan } from "./errors";
import { pasteSteps } from "./export";
import { initials, jumpPages, mainTabs, matches, navMatch } from "./nav";
import type { ChatMessage, Section } from "./types";

const m = (role: ChatMessage["role"], text: string, kind?: ChatMessage["kind"]): ChatMessage => ({ id: text, role, text, kind, createdAt: 0 });
const section = (messages: ChatMessage[], extra: Partial<Section> = {}) => ({ messages, ...extra }) as Section;

describe("navMatch", () => {
  it("puts projects and sections under Projects", () => {
    expect(navMatch("/", "/")).toBe(true);
    expect(navMatch("/", "/p/p_1")).toBe(false);
    expect(navMatch("/projects", "/projects")).toBe(true);
    expect(navMatch("/projects", "/p/p_1")).toBe(true);
    expect(navMatch("/projects", "/s/sg-1")).toBe(true);
    expect(navMatch("/projects", "/")).toBe(false);
    expect(navMatch("/", "/brand")).toBe(false);
  });
  it("matches sub-pages but not look-alike paths", () => {
    expect(navMatch("/review", "/review/sg-1")).toBe(true);
    expect(navMatch("/templates", "/f/fill_1")).toBe(true);
    expect(navMatch("/images", "/thumbnails")).toBe(true);
    expect(navMatch("/pdf", "/pdfx")).toBe(false);
  });
});

describe("pasteSteps", () => {
  it("names the project's CMS", () => {
    expect(pasteSteps("WordPress (Custom HTML block)")).toMatch(/Custom HTML block/);
    expect(pasteSteps("Webflow (Embed)")).toMatch(/^Webflow/);
  });
  it("falls back to plain steps", () => {
    expect(pasteSteps("Any / plain HTML")).toMatch(/^Paste the snippet/);
    expect(pasteSteps(undefined)).toMatch(/^Paste the snippet/);
  });
});

describe("errorMessage", () => {
  it("leads with a plain message and keeps the setup detail apart", () => {
    const { message } = errorMessage(new Error("Could not resolve authentication method."));
    const [main, detail] = message.split(ERROR_DETAIL);
    expect(main).not.toMatch(/ANTHROPIC_API_KEY/);
    expect(detail).toMatch(/ANTHROPIC_API_KEY/);
  });
});

describe("retryPlan", () => {
  it("resends the last message after an error", () => {
    expect(retryPlan(section([m("user", "a hero"), m("assistant", "x", "error")]), false)).toEqual({ body: "a hero" });
  });
  it("asks for the designs again when only the designs failed", () => {
    const s = section([m("user", "a hero"), m("assistant", "brief", "text"), m("assistant", "x", "error")], { brief: {} });
    expect(retryPlan(s, false)).toBe("regenerate");
  });
  it("offers nothing when the last message isn't an error", () => {
    expect(retryPlan(section([m("user", "a hero")]), false)).toBeNull();
    expect(retryPlan(section([m("assistant", "hi", "text"), m("assistant", "x", "error")]), true)).toBeNull();
  });
});

describe("top bar", () => {
  it("has no Home tab: the logo goes home", () => {
    expect(mainTabs(true).map((t) => t.label)).toEqual(["Projects", "Templates", "Review", "Tools"]);
    expect(mainTabs(false).map((t) => t.label)).toEqual(["Templates", "Image studio"]);
  });
  it("only lists Admin in search for admins", () => {
    expect(jumpPages(true, true).some((p) => p.href === "/admin")).toBe(true);
    expect(jumpPages(true, false).some((p) => p.href === "/admin")).toBe(false);
    expect(jumpPages(false, false).some((p) => p.href === "/review")).toBe(false);
  });
  it("makes initials from an email", () => {
    expect(initials("jane.doe@x.com")).toBe("JD");
    expect(initials("superadmin@gmail.com")).toBe("SU");
    expect(initials("")).toBe("?");
  });
  it("matches every word", () => {
    expect(matches("pdf html", "PDF to HTML")).toBe(true);
    expect(matches("brand x", "Brand library")).toBe(false);
  });
});
