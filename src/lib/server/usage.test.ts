import { describe, expect, it } from "vitest";
import { isOverAllowance } from "./usage";

describe("isOverAllowance", () => {
  const a = (spent: number, limit: number | null) => ({ role: "creator", limit_usd: limit, base_usd: limit, extra_usd: 0, spent_usd: spent, pending_usd: 0 }) as never;
  it("allows a request that fits in what's left", () => expect(isOverAllowance(a(9.5, 10), 0.4)).toBe(false));
  it("refuses a request that would go over", () => expect(isOverAllowance(a(9.8, 10), 0.4)).toBe(true));
  it("refuses once the allowance is used up", () => expect(isOverAllowance(a(10, 10))).toBe(true));
  it("never refuses without a limit", () => expect(isOverAllowance(a(500, null), 5)).toBe(false));
});
