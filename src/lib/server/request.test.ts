import { describe, expect, it } from "vitest";
import { chatRequest, readJson, refineRequest } from "./request";

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("http://localhost/api/x", { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });

const refine = { designSystem: { name: "CDNS", colors: { primary: "#0C72C7" } }, spec: {}, rootClass: "sg-cdnshero1", scene: { root: {} }, instruction: "Make it bolder" };

describe("readJson", () => {
  it("returns the parsed body when it matches the schema", async () => {
    const r = await readJson(post(refine), refineRequest);
    expect("data" in r && r.data.rootClass).toBe("sg-cdnshero1");
  });

  it("answers 400 for a body that isn't JSON", async () => {
    const r = await readJson(post("{not json"), refineRequest);
    expect("denied" in r && r.denied.status).toBe(400);
  });

  it("answers 400 and names the field when the schema fails", async () => {
    const r = await readJson(post({ ...refine, instruction: "  " }), refineRequest);
    if (!("denied" in r)) throw new Error("expected a 400");
    expect(r.denied.status).toBe(400);
    expect((await r.denied.json()).error).toMatch(/instruction/);
  });

  it("rejects a root class that could break out of a CSS selector", async () => {
    const r = await readJson(post({ ...refine, rootClass: "x{} body{display:none}" }), refineRequest);
    expect("denied" in r && r.denied.status).toBe(400);
  });

  it("answers 413 when the body is over the size cap", async () => {
    const r = await readJson(post(refine), refineRequest, { maxBytes: 20 });
    expect("denied" in r && r.denied.status).toBe(413);
  });

  it("treats null as 'not set' for optional chat fields", async () => {
    const body = {
      project: { id: "p_1", designSystem: {} },
      section: { id: "sg_abc", messages: [{ role: "user", text: "Hero for a chip launch", images: null, brand: [{ element: "cubes", motion: null }] }], spec: null },
      scene: null,
      focusNodeId: null,
    };
    const r = await readJson(post(body), chatRequest);
    if (!("data" in r)) throw new Error(await r.denied.text());
    expect(r.data.scene).toBeUndefined();
    expect(r.data.section.messages[0].brand?.[0].motion).toBeUndefined();
  });

  it("caps the number of chat messages", async () => {
    const messages = Array.from({ length: 201 }, () => ({ role: "user", text: "hi" }));
    const r = await readJson(post({ project: { id: "p", designSystem: {} }, section: { id: "sg_a", messages } }), chatRequest);
    expect("denied" in r && r.denied.status).toBe(400);
  });
});
