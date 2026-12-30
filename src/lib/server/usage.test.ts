import { describe, expect, it, vi } from "vitest";
import { checkAllowance, isOverAllowance, pricedUsage, usageRecorder } from "./usage";

describe("isOverAllowance", () => {
  const a = (spent: number, limit: number | null) => ({ role: "creator", limit_usd: limit, base_usd: limit, extra_usd: 0, spent_usd: spent, pending_usd: 0 }) as never;
  it("allows a request that fits in what's left", () => expect(isOverAllowance(a(9.5, 10), 0.4)).toBe(false));
  it("refuses a request that would go over", () => expect(isOverAllowance(a(9.8, 10), 0.4)).toBe(true));
  it("refuses once the allowance is used up", () => expect(isOverAllowance(a(10, 10))).toBe(true));
  it("never refuses without a limit", () => expect(isOverAllowance(a(500, null), 5)).toBe(false));
});

describe("pricedUsage", () => {
  const u = (model: string, cost: number | null = null) => ({ model, input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0, cost, cacheSavings: 0 });
  it("prices a gateway's own model names by family", () => {
    expect(pricedUsage(u("vertex/claude-opus-5-5@20261001")).cost).toBe(4);
    expect(pricedUsage(u("jedai-haiku")).cost).toBe(0.5); // over 100K tokens, the long-prompt rate
    expect(pricedUsage(u("jedai-default")).cost).toBe(2);
  });
  it("keeps a known price and the reported name", () => {
    expect(pricedUsage(u("claude-sonnet-5-5", 1)).cost).toBe(1);
    expect(pricedUsage(u("jedai-default")).model).toBe("jedai-default");
  });
});

describe("checkAllowance", () => {
  const member = (reply: () => { data?: unknown; error?: { code: string; message: string } }) => ({ email: "a@b.com", db: { schema: () => ({ rpc: async () => reply() }) } }) as never;
  const left = (usd: number) => () => ({ data: { limit_usd: 10, spent_usd: 10 - usd, pending_usd: 0 } });
  it("counts requests that are still running, until they report back", async () => {
    const [a, b] = [member(left(0.3)), member(left(0.3))];
    const results = await Promise.all([checkAllowance(a, 0.2), checkAllowance(b, 0.2)]);
    expect(results.filter((r) => "denied" in r)).toHaveLength(1);
    await usageRecorder(a, {}).flush();
    expect("denied" in (await checkAllowance(b, 0.2))).toBe(false);
    await usageRecorder(b, {}).flush();
  });
  it("holds the request when the allowance can't be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await checkAllowance(member(() => ({ error: { code: "57014", message: "timeout" } })), 0.1);
    expect("denied" in r && r.denied.status).toBe(503);
    const none = await checkAllowance(member(() => ({ error: { code: "PGRST202", message: "no function" } })), 0.1);
    expect("denied" in none).toBe(false);
  });
});
