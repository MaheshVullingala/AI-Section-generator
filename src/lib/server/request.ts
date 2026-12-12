import { z } from "zod";

/**
 * Request parsing for the API routes: a size cap, valid JSON, then a schema check, so a bad
 * request gets a clear 400 or 413 instead of a crash halfway through a paid Claude call.
 *
 * The schemas check the fields a route relies on and cap anything that turns into prompt
 * tokens. Large nested objects (design systems, scenes) are checked as objects here and
 * normalized by the code that uses them (normalizeScene, cleanSlots and so on).
 */

/** Just under the 4.5 MB request limit on Vercel; the client already keeps requests below it. */
export const MAX_BODY_BYTES = 4_500_000;

export type Parsed<T> = { data: T } | { denied: Response };

export async function readJson<S extends z.ZodType>(request: Request, schema: S, opts: { maxBytes?: number } = {}): Promise<Parsed<z.infer<S>>> {
  const max = opts.maxBytes ?? MAX_BODY_BYTES;
  const declared = Number(request.headers.get("content-length"));
  if (declared > max) return { denied: tooLarge() };
  let text: string;
  try {
    text = await request.text();
  } catch {
    return { denied: Response.json({ error: "The request couldn't be read. Try again." }, { status: 400 }) };
  }
  if (text.length > max) return { denied: tooLarge() };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { denied: Response.json({ error: "Send the request as JSON." }, { status: 400 }) };
  }
  const result = schema.safeParse(raw);
  if (!result.success) {
    const issue = result.error.issues[0];
    const where = issue?.path.length ? issue.path.join(".") : "request";
    return { denied: Response.json({ error: `Invalid request: ${where}: ${issue?.message ?? "not valid"}.`, code: "invalid_request" }, { status: 400 }) };
  }
  return { data: result.data };
}

function tooLarge() {
  return Response.json({ error: "That request is too large. Use fewer or smaller images, or a shorter message." }, { status: 413 });
}

// ---- Shared pieces -------------------------------------------------------------------------

/** Section and variant root classes go straight into CSS selectors, so they must be plain class names. */
export const cssClass = z.string().regex(/^[A-Za-z][\w-]{0,99}$/, "must be a plain CSS class name");
export const id = z.string().min(1).max(100);
/** A data: URL image (the 4.5 MB body cap bounds the total). Empty strings are older, stripped images. */
const dataUrl = z.string().max(MAX_BODY_BYTES);
/** Any JSON object; its contents are checked by the code that uses it. */
const object = z.record(z.string(), z.unknown());
/** Optional, and also accepts null (older clients and saved data send null for "none"). */
const opt = <T extends z.ZodType>(s: T) => s.nullish().transform((v) => v ?? undefined);

const designSystem = z.looseObject({
  name: z.string().max(200).optional(),
  colors: z.record(z.string(), z.string().max(400)).optional(),
  fonts: z.record(z.string(), z.unknown()).optional(),
  brandNotes: z.string().max(20_000).optional(),
});

const project = z.looseObject({
  id,
  name: z.string().max(200).optional(),
  businessType: z.string().max(200).optional(),
  businessDescription: z.string().max(10_000).optional(),
  designSystem,
});

const brandPick = z.looseObject({ element: z.string().max(100), motion: opt(z.string().max(100)) });

const message = z.looseObject({
  role: z.enum(["user", "assistant"]),
  text: z.string().max(20_000),
  images: opt(z.array(z.looseObject({ dataUrl: opt(dataUrl) })).max(10)),
  links: opt(z.array(z.string().max(2_000)).max(10)),
  brand: opt(z.array(brandPick).max(20)),
});

// ---- Route schemas ---------------------------------------------------------------------------

export const chatRequest = z.object({
  project,
  section: z.looseObject({
    id: cssClass,
    messages: z.array(message).min(1).max(200),
    spec: opt(object),
    brief: opt(object),
  }),
  action: opt(z.enum(["auto", "regenerate"])),
  scene: opt(object),
  focusNodeId: opt(id),
  direction: opt(z.string().max(40)),
  premium: opt(z.boolean()),
});

export const refineRequest = z.object({
  designSystem,
  spec: object,
  rootClass: cssClass,
  scene: object,
  instruction: z.string().trim().min(1, "describe the change").max(20_000),
  focusNodeId: opt(id),
  premium: opt(z.boolean()),
});

export const enhanceRequest = z.object({
  project,
  prompt: z.string().trim().min(1, "write a prompt first").max(20_000, "that prompt is too long to enhance; shorten it, or generate without enhancing"),
  intensity: z.string().max(40).optional(),
  imageCount: z.number().int().min(0).max(100).optional(),
  linkCount: z.number().int().min(0).max(100).optional(),
  avoid: z.array(z.string().max(500)).max(8).optional(),
});

export const imageRegionsRequest = z.object({
  image: dataUrl,
  width: z.number().min(16).max(20_000),
  height: z.number().min(16).max(20_000),
  note: opt(z.string().max(2_000)),
});

export const templateSlotsRequest = z.object({
  scene: object,
  slots: z.unknown().optional(),
});

export const pdfExtractRequest = z.object({
  pages: z
    .array(
      z.looseObject({
        n: z.number(),
        image: dataUrl,
        width: z.number(),
        height: z.number(),
        text: opt(z.string().max(100_000)),
      }),
    )
    .min(1)
    .max(20),
  total: z.number().optional(),
  name: z.string().max(1_000).optional(),
  prev: z.string().max(10_000).optional(),
  note: z.string().max(5_000).optional(),
  premium: z.boolean().optional(),
  projectId: z.string().max(100).optional(),
});

export const pdfTemplateRequest = z.object({
  designSystem,
  pages: z.array(dataUrl).max(10).optional(),
  outline: z.string().max(20_000).optional(),
  note: z.string().max(5_000).optional(),
  premium: z.boolean().optional(),
  projectId: z.string().max(100).optional(),
});
