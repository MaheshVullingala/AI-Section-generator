import { usageOf, type CallUsage } from "../claude";
import type { Allowance } from "../types";
import type { Member } from "./auth";

/** The usage functions aren't in this database (yet), so there is no budget to enforce. */
const notSetUp = (code?: string) => code === "PGRST202" || code === "42883";

async function readAllowance(member: NonNullable<Member>): Promise<{ allowance: Allowance | null; failed: boolean }> {
  const { data, error } = await member.db.schema("section_gen").rpc("my_allowance");
  if (error) {
    console.error(`[usage] couldn't read the allowance for ${member.email}: ${error.message}`);
    return { allowance: null, failed: !notSetUp(error.code) };
  }
  return { allowance: data as Allowance, failed: false };
}

/**
 * The caller's allowance for this month, or null when there's nothing to show
 * (local-only mode, the usage tables aren't set up yet, or it couldn't be read, which is logged).
 */
export async function getAllowance(member: Member): Promise<Allowance | null> {
  return member ? (await readAllowance(member)).allowance : null;
}

/**
 * What requests still running are expected to cost, per person, so several sent together don't
 * all see the same balance. Kept in memory: Imagio runs as one server. A request that never
 * reports back stops counting after RESERVE_MS.
 */
const RESERVE_MS = 6 * 60_000;
const running = new Map<string, Map<object, { usd: number; until: number }>>();

function reservedUsd(email: string): number {
  const mine = running.get(email);
  let sum = 0;
  for (const [key, r] of mine ?? []) {
    if (r.until < Date.now()) mine!.delete(key);
    else sum += r.usd;
  }
  if (mine && !mine.size) running.delete(email);
  return sum;
}

function reserve(member: NonNullable<Member>, usd: number) {
  const mine = running.get(member.email) ?? new Map();
  mine.set(member, { usd: Math.max(0, usd), until: Date.now() + RESERVE_MS });
  running.set(member.email, mine);
}

function release(member: Member) {
  if (!member) return;
  const mine = running.get(member.email);
  mine?.delete(member);
  if (mine && !mine.size) running.delete(member.email);
}

/**
 * Rough cost of one request of each kind, in USD, used as headroom before the call starts.
 * Cost is only known after Claude answers, so without this a person with $0.05 left could
 * start several designs at once and go well over. Kept on the low side of typical so people
 * aren't blocked early; the real cost is still recorded afterwards.
 */
export const ESTIMATE_USD = {
  brief: 0.02,
  enhance: 0.01,
  design: 0.15,
  designPremium: 0.4,
  refine: 0.08,
  refinePremium: 0.25,
  light: 0.03,
  pdfPages: 0.1,
  pdfPagesPremium: 0.3,
} as const;

/**
 * True when the person has used their whole allowance, or would go over it with a request
 * expected to cost `estimateUsd` (a null limit means no limit).
 */
export function isOverAllowance(a: Allowance | null, estimateUsd = 0): boolean {
  return !!a && a.limit_usd != null && (a.spent_usd >= a.limit_usd || a.spent_usd + Math.max(0, estimateUsd) > a.limit_usd);
}

/**
 * Checks the allowance before a Claude call. Returns a 402 Response when it's used up, or when
 * what's left won't cover this request; the browser then offers to ask an admin for more.
 * When the allowance can't be read, the request waits (503) instead of running unchecked.
 */
export async function checkAllowance(member: Member, estimateUsd = 0): Promise<{ denied: Response } | { allowance: Allowance | null }> {
  if (!member) return { allowance: null };
  let read = await readAllowance(member);
  if (read.failed) read = await readAllowance(member);
  if (read.failed) return { denied: Response.json({ error: "Your Imagio allowance couldn't be checked. Try again in a moment." }, { status: 503 }) };
  const { allowance } = read;
  if (isOverAllowance(allowance, estimateUsd + reservedUsd(member.email))) {
    const pending = (allowance?.pending_usd ?? 0) > 0;
    const usedUp = isOverAllowance(allowance);
    const what = usedUp ? "You've used this month's Imagio allowance." : "There isn't enough left of this month's Imagio allowance for this request.";
    return {
      denied: Response.json(
        {
          error: pending ? `${what} Your request for more is waiting for an admin.` : `${what} Ask an admin for more to keep going.`,
          code: "allowance_exceeded",
          allowance,
        },
        { status: 402 },
      ),
    };
  }
  reserve(member, estimateUsd);
  return { allowance };
}

/** Prices for a model name we don't know: the family it belongs to, or Sonnet, which most requests use. */
function familyModel(name: string): string {
  if (/opus/i.test(name)) return "claude-opus-5-5";
  if (/haiku/i.test(name)) return "claude-haiku-5-5";
  return "claude-sonnet-5-5";
}

/**
 * A gateway may report its own name for a model, which has no price in our list. Count those calls at
 * the price of the same model family, so budgets still fill up. The reported name is kept as it is.
 */
export function pricedUsage(u: CallUsage): CallUsage {
  if (u.cost != null) return u;
  const known = usageOf({
    model: familyModel(u.model),
    usage: { input_tokens: u.input, output_tokens: u.output, cache_read_input_tokens: u.cacheRead, cache_creation_input_tokens: u.cacheWrite },
  } as Parameters<typeof usageOf>[0]);
  return { ...u, cost: known.cost, cacheSavings: known.cacheSavings };
}

/**
 * Collects the usage of every Claude call in a request and saves each one to
 * section_gen.usage_events. Call flush() before responding: hosts can stop a function
 * as soon as the response is sent.
 */
export function usageRecorder(member: Member, ctx: { projectId?: string; sectionId?: string; premium?: boolean; label?: string }) {
  const pending: Promise<void>[] = [];
  let total = 0;
  const onUsage = (reported: CallUsage, label?: string) => {
    const u = pricedUsage(reported);
    total += u.cost ?? 0;
    if (!member) return;
    if (reported.cost == null) console.warn(`[usage] no price for "${u.model}"; counted at ${familyModel(u.model)} prices`);
    pending.push(
      (async () => {
        const { error } = await member.db.schema("section_gen").rpc("record_usage", {
          p_label: label ?? ctx.label ?? "claude",
          p_model: u.model,
          p_project_id: ctx.projectId ?? null,
          p_section_id: ctx.sectionId ?? null,
          p_premium: !!ctx.premium,
          p_input: u.input,
          p_output: u.output,
          p_cache_read: u.cacheRead,
          p_cache_write: u.cacheWrite,
          p_cost: u.cost ?? 0,
          p_savings: u.cacheSavings,
        });
        if (error) console.error(`[usage] couldn't record usage for ${member.email}: ${error.message}`);
      })(),
    );
  };
  return {
    onUsage,
    /** Saves the collected usage and returns the updated allowance (null when not tracked). */
    async flush(): Promise<Allowance | null> {
      await Promise.allSettled(pending);
      release(member);
      return getAllowance(member);
    },
    get totalUsd() {
      return total;
    },
  };
}
