import Anthropic from "@anthropic-ai/sdk";
import type { Scene } from "./scene/types";
import { applyNodePatches } from "./scene/ops";
import { normalizeScene, parseSceneJson } from "./scene/validate";

// Server-only. The API key is read from ANTHROPIC_API_KEY and never sent to the browser.
let client: Anthropic | null = null;
export function getClient(): Anthropic {
  // Streams send headers quickly, so this mostly catches requests that can't connect
  // (e.g. a blocked network or proxy) instead of hanging for many minutes.
  if (!client) client = new Anthropic({ timeout: 120_000, maxRetries: 1 });
  return client;
}

// Opus writes the first 3 designs; the cheaper Sonnet handles the brief chat and refinements.
export const GENERATE_MODEL = process.env.CLAUDE_GENERATE_MODEL || "claude-opus-5-5";
export const REFINE_MODEL = process.env.CLAUDE_REFINE_MODEL || "claude-sonnet-5-5";
export const BRIEF_MODEL = process.env.CLAUDE_BRIEF_MODEL || "claude-sonnet-5-5";
type Effort = "low" | "medium" | "high" | "xhigh" | "max";
export const GENERATE_EFFORT = (process.env.CLAUDE_GENERATE_EFFORT || "medium") as Effort;
export const REFINE_EFFORT = (process.env.CLAUDE_REFINE_EFFORT || "medium") as Effort;

// USD per million tokens: [input, output, cache read, cache write (5 min)]. Only used for the cost estimate in the logs.
const PRICES: Record<string, [number, number, number, number]> = {
  "claude-opus-5-5": [4, 20, 0.2, 5],
  "claude-opus-5": [5, 25, 0.5, 6.25],
  "claude-opus-4-8": [5, 25, 0.5, 6.25],
  "claude-sonnet-5-5": [2, 10, 0.1, 2.5],
  "claude-sonnet-5": [2, 10, 0.2, 2.5],
  "claude-haiku-5-5": [0.1, 0.5, 0.01, 0.125],
};

/** Logs one line per Claude call with its token counts and an estimated cost. */
function logUsage(label: string, message: Anthropic.Beta.BetaMessage, seconds: number) {
  const u = message.usage;
  const input = u.input_tokens ?? 0;
  const output = u.output_tokens ?? 0;
  const cacheRead = u.cache_read_input_tokens ?? 0;
  const cacheWrite = u.cache_creation_input_tokens ?? 0;
  const price = PRICES[message.model];
  const cost = price ? (input * price[0] + output * price[1] + cacheRead * price[2] + cacheWrite * price[3]) / 1e6 : null;
  console.log(
    `[claude] ${label} model=${message.model} in=${input} cache_read=${cacheRead} cache_write=${cacheWrite} out=${output}` +
      ` stop=${message.stop_reason} ${seconds.toFixed(1)}s${cost != null ? ` ~$${cost.toFixed(4)}` : ""}`,
  );
}

export class ClaudeRefusal extends Error {}

export interface PromptImage {
  mediaType: "image/jpeg" | "image/png" | "image/webp" | "image/gif";
  data: string; // base64, no data: prefix
}

/** Converts browser data: URLs into image blocks; anything else is dropped. */
export function imagesFromDataUrls(urls: string[]): PromptImage[] {
  const out: PromptImage[] = [];
  for (const u of urls.slice(0, 6)) {
    const m = u.match(/^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/);
    if (m) out.push({ mediaType: m[1] as PromptImage["mediaType"], data: m[2] });
  }
  return out;
}

/**
 * Streams a request and returns the final text.
 * Server-side fallbacks re-run the request on another model if a safety
 * classifier declines it (a false positive is possible on design prompts).
 * With webFetch, Claude can open reference links the user shared.
 */
export async function complete(opts: {
  /** Short name for the usage log, e.g. "brief" or "design:clean". */
  label: string;
  model: string;
  effort: Effort;
  system: string;
  prompt: string;
  images?: PromptImage[];
  webFetch?: boolean;
  maxTokens?: number;
}): Promise<string> {
  const content: Anthropic.Beta.BetaContentBlockParam[] = [
    ...(opts.images ?? []).map(
      (img): Anthropic.Beta.BetaContentBlockParam => ({ type: "image", source: { type: "base64", media_type: img.mediaType, data: img.data } }),
    ),
    { type: "text", text: opts.prompt },
  ];
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content }];
  let text = "";
  // A server tool (web fetch) can pause a long turn; resume it a few times.
  for (let turn = 0; turn < 4; turn++) {
    const started = Date.now();
    const stream = getClient().beta.messages.stream({
      model: opts.model,
      max_tokens: opts.maxTokens ?? 64000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: opts.effort },
      // The system prompt is identical across requests, so cache it.
      system: [{ type: "text", text: opts.system, cache_control: { type: "ephemeral" } }],
      ...(opts.webFetch ? { tools: [{ type: "web_fetch_20260209" as const, name: "web_fetch" as const, max_uses: 4 }] } : {}),
      messages,
    });
    const message = await stream.finalMessage();
    logUsage(turn ? `${opts.label} (turn ${turn + 1})` : opts.label, message, (Date.now() - started) / 1000);
    if (message.stop_reason === "refusal") {
      throw new ClaudeRefusal("Claude declined this request. Try rephrasing it.");
    }
    for (const block of message.content) {
      if (block.type === "text") text += block.text;
    }
    if (message.stop_reason === "max_tokens") {
      throw new Error("The response was cut off before it finished. Try a simpler request.");
    }
    if (message.stop_reason !== "pause_turn") break;
    messages.push({ role: "assistant", content: message.content as Anthropic.Beta.BetaContentBlockParam[] });
  }
  return text;
}

function tag(text: string, name: string): string {
  const m = text.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`));
  return m ? m[1].trim() : "";
}

/** Parses the tagged response format defined in the system prompt. */
export function parseSceneResponse(text: string): { name: string; rationale: string; scene: Scene } {
  const start = text.indexOf("<scene>");
  const end = text.lastIndexOf("</scene>");
  const body = start >= 0 && end > start ? text.slice(start + 7, end) : text;
  return { name: tag(text, "name") || "Untitled design", rationale: tag(text, "rationale"), scene: parseSceneJson(body) };
}

/**
 * Parses a refinement: either a <patch> with only the changed nodes, merged into
 * the current scene, or a full <scene> when Claude rewrote most of the design.
 */
export function parseRefineResponse(text: string, current: Scene): { rationale: string; scene: Scene; patched: boolean } {
  const rationale = tag(text, "rationale");
  const patchRaw = tag(text, "patch");
  if (!patchRaw || text.includes("<scene>")) return { rationale, scene: parseSceneResponse(text).scene, patched: false };
  const patch = JSON.parse(patchRaw.slice(patchRaw.indexOf("{"), patchRaw.lastIndexOf("}") + 1)) as { nodes?: unknown; customCss?: unknown; customJs?: unknown };
  const nodes = Array.isArray(patch.nodes) ? patch.nodes : [];
  const { scene, applied } = applyNodePatches(current, nodes);
  const cssChanged = typeof patch.customCss === "string";
  const jsChanged = typeof patch.customJs === "string";
  if (!applied && !cssChanged && !jsChanged) throw new Error("Claude's change didn't match any element in the design. Try rephrasing it.");
  const merged = normalizeScene({
    ...scene,
    customCss: cssChanged ? patch.customCss : scene.customCss,
    customJs: jsChanged ? patch.customJs : scene.customJs,
  });
  return { rationale, scene: merged, patched: true };
}

export function errorMessage(err: unknown): { message: string; status: number } {
  if (err instanceof ClaudeRefusal) return { message: err.message, status: 422 };
  if (err instanceof Anthropic.AuthenticationError)
    return { message: "The Anthropic API key is missing or invalid. Set ANTHROPIC_API_KEY on the server.", status: 500 };
  if (err instanceof Anthropic.RateLimitError) return { message: "Rate limited by the Anthropic API. Try again in a minute.", status: 429 };
  if (err instanceof Anthropic.APIConnectionTimeoutError)
    return { message: "Claude didn't respond in time. Check this computer can reach api.anthropic.com (VPN or proxy), then try again.", status: 504 };
  if (err instanceof Anthropic.APIConnectionError)
    return { message: "Couldn't reach the Anthropic API. Check your internet connection, VPN or proxy, then try again.", status: 502 };
  if (err instanceof Anthropic.APIError) return { message: `Anthropic API error (${err.status}): ${err.message}`, status: 502 };
  if (err instanceof Error && /authentication method/i.test(err.message))
    return { message: "No Anthropic API key found. Add ANTHROPIC_API_KEY to .env.local (or your Vercel project settings) and restart.", status: 500 };
  if (err instanceof SyntaxError) return { message: "Claude returned a design that couldn't be read. Please try again.", status: 502 };
  if (err instanceof Error) return { message: err.message, status: 500 };
  return { message: "Unknown error", status: 500 };
}
