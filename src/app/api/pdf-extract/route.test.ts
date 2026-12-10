import { describe, expect, it, vi } from "vitest";

const calls: { prompt: string; images: unknown[]; model: string }[] = [];
vi.mock("@/lib/claude", async (orig) => {
  const actual = await orig<typeof import("@/lib/claude")>();
  return {
    ...actual,
    complete: vi.fn(async (opts: { prompt: string; images: unknown[]; model: string; onUsage?: (u: unknown) => void }) => {
      calls.push(opts);
      opts.onUsage?.({ model: opts.model, input: 3000, output: 900, cacheRead: 0, cacheWrite: 0, cost: 0.015, cacheSavings: 0 });
      return `Here you go: {"eyebrow":"Datasheet","title":"Q9","subtitle":"","summary":"","blocks":[{"type":"heading","level":2,"text":"Overview"},{"type":"figure","page":1,"box":{"x":52,"y":392,"w":379,"h":287},"alt":"Block diagram"},{"type":"script","text":"x"}]}`;
    }),
  };
});

const { POST } = await import("./route");
const img = "data:image/jpeg;base64,/9j/AAAA";
const req = (body: unknown) => new Request("http://x/api/pdf-extract", { method: "POST", body: JSON.stringify(body) });

describe("POST /api/pdf-extract", () => {
  it("sends the pages with their text layer and returns cleaned blocks with figure boxes as fractions", async () => {
    const res = await POST(req({ pages: [{ n: 1, image: img, width: 778, height: 1100, text: "Vision Q9 DSP" }], total: 2, name: "q9.pdf" }));
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(calls[0].prompt).toContain("--- page 1 (image 778 x 1100 px) ---\nVision Q9 DSP");
    expect(calls[0].prompt).toContain("This is the start of the document");
    expect(calls[0].model).toBe("claude-sonnet-5-5");
    expect(data.part.title).toBe("Q9");
    expect(data.part.blocks).toHaveLength(2);
    expect(data.part.blocks[1].box.x).toBeCloseTo(52 / 778);
    expect(data.part.blocks[1].box.h).toBeCloseTo(287 / 1100);
    expect(data.cost).toBeCloseTo(0.015);
  });
  it("uses Opus for premium and refuses pages without images", async () => {
    await POST(req({ pages: [{ n: 5, image: img, width: 778, height: 1100, text: "" }], total: 9, premium: true }));
    expect(calls[1].model).toBe("claude-opus-5-5");
    expect(calls[1].prompt).toContain('Leave eyebrow, title, subtitle and summary as ""');
    const bad = await POST(req({ pages: [{ n: 1, image: "http://evil", width: 10, height: 10 }] }));
    expect(bad.status).toBe(400);
  });
});
