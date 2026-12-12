import { complete, errorMessage, imagesFromDataUrls, REFINE_MODEL } from "@/lib/claude";
import { cleanRegions } from "@/lib/interactive/types";
import { authorize } from "@/lib/server/auth";
import { imageRegionsRequest, readJson } from "@/lib/server/request";
import { checkAllowance, ESTIMATE_USD, usageRecorder } from "@/lib/server/usage";

export const maxDuration = 300;

const SYSTEM = `You turn flat images (diagrams, infographics, product shots, illustrations, photos) into interactive website graphics. You find the distinct parts a visitor would want to point at, and write short, factual text for each from what the image itself shows. Answer with JSON only.`;

function prompt(w: number, h: number, note: string): string {
  return `The image is ${w} x ${h} pixels.${note ? `\nWhat the person says about it: ${note.slice(0, 600)}` : ""}

Find the parts of this image that should react when a visitor hovers or taps them.
- Pick meaningful parts: boxes, layers, products, labelled blocks, icons with labels, objects. Skip pure decoration, borders and backgrounds.
- Prefer the level a visitor cares about: in a diagram, each labelled block; in a product shot, each component. Usually 3 to 16 parts, at most 30.
- Give each part a tight bounding box in pixels of this image: x, y (top-left corner), w, h. Boxes may nest (a panel and the blocks inside it) only when both are worth pointing at.
- label: 1 to 3 words for an editor list. title: the part's name as written in the image, or a plain name. text: one short sentence (under 120 characters) saying what it is, using only what the image shows or clearly implies. Never invent figures, claims or product facts; if the image says nothing more, describe its role or position.
- kind: diagram, infographic, illustration, product, photo or other.
- heading: a short section heading for the whole image. intro: one sentence inviting visitors to explore it.
- layers: the best layer motion for this image: "off" for photos and dense charts, "float" or "build" for stacked or layered graphics, "explode" for exploded views or stacks, "parallax" for illustrations with depth.
- ambient: zero to two of "tilt", "sweep", "scan", "zoom", "pulse" that suit it.

Answer with this JSON and nothing else:
{"kind":"diagram","heading":"...","intro":"...","alt":"<one-sentence alt text for the whole image>","layers":"off","ambient":["sweep"],"regions":[{"label":"...","title":"...","text":"...","x":0,"y":0,"w":0,"h":0}]}`;
}

const LAYERS = ["off", "float", "build", "explode", "parallax"];
const AMBIENT = ["tilt", "sweep", "scan", "zoom", "pulse"];

/** Claude looks at an uploaded image once and returns the parts worth making interactive. Admins only, like every Claude call. */
export async function POST(request: Request) {
  const auth = await authorize(request, { admin: true });
  if ("denied" in auth) return auth.denied;
  const parsed = await readJson(request, imageRegionsRequest);
  if ("denied" in parsed) return parsed.denied;
  const body = parsed.data;
  const check = await checkAllowance(auth.member, ESTIMATE_USD.light);
  if ("denied" in check) return check.denied;
  const usage = usageRecorder(auth.member, {});
  try {
    const images = imagesFromDataUrls(body.image ? [body.image] : []);
    const w = Math.round(Number(body.width) || 0);
    const h = Math.round(Number(body.height) || 0);
    if (!images.length || w < 16 || h < 16) return Response.json({ error: "Send the image as a data: URL with its width and height." }, { status: 400 });
    const text = await complete({
      label: "image-regions",
      model: REFINE_MODEL,
      effort: "low",
      system: SYSTEM,
      prompt: prompt(w, h, body.note ?? ""),
      images,
      maxTokens: 16000,
      onUsage: usage.onUsage,
    });
    const json = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as Record<string, unknown>;
    const raw = Array.isArray(json.regions) ? (json.regions as Record<string, unknown>[]) : [];
    // Pixels in the image as sent -> fractions of the image.
    const regions = cleanRegions(
      raw.map((r) => ({ ...r, x: Number(r.x) / w, y: Number(r.y) / h, w: Number(r.w) / w, h: Number(r.h) / h })),
    );
    const s = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : "");
    return Response.json({
      allowance: await usage.flush(),
      kind: s(json.kind, 30),
      heading: s(json.heading, 120),
      intro: s(json.intro, 300),
      alt: s(json.alt, 300),
      layers: LAYERS.includes(json.layers as string) ? json.layers : "off",
      ambient: (Array.isArray(json.ambient) ? json.ambient : []).filter((a): a is string => AMBIENT.includes(a as string)).slice(0, 2),
      regions,
    });
  } catch (err) {
    const { message, status } = errorMessage(err);
    // A call that failed after Claude answered (e.g. unreadable JSON) still cost tokens.
    return Response.json({ error: message, allowance: await usage.flush() }, { status });
  }
}
