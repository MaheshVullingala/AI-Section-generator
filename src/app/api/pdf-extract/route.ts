import { complete, designModel, errorMessage, imagesFromDataUrls } from "@/lib/claude";
import { cleanBlock, PAGES_PER_REQUEST, type DocPart } from "@/lib/pdf/types";
import { authorize } from "@/lib/server/auth";
import { pdfExtractRequest, readJson } from "@/lib/server/request";
import { checkAllowance, ESTIMATE_USD, usageRecorder } from "@/lib/server/usage";

export const maxDuration = 300;


const SYSTEM = `You convert PDF pages (datasheets, brochures, white papers, guides, reports) into a clean, structured web document. You keep every piece of real content, in reading order, and drop print-only furniture. You never summarise, shorten, reword or invent content. Answer with JSON only.`;

interface PageIn {
  n: number;
  image: string;
  width: number;
  height: number;
  text: string;
}

function prompt(pages: PageIn[], total: number, name: string, first: boolean, prev: string, note: string): string {
  const range = pages.length === 1 ? `page ${pages[0].n}` : `pages ${pages[0].n} to ${pages[pages.length - 1].n}`;
  return `File: ${name.slice(0, 200)}, ${total} pages. These are ${range}, shown as images in order.${note ? `\nWhat the person says about it: ${note.slice(0, 600)}` : ""}
${prev ? `\nThe previous pages ended with this block: ${prev.slice(0, 400)}\n` : ""}
Each page's own text layer, for exact spelling and figures (empty for scanned pages; then read the image):
${pages.map((p) => `--- page ${p.n} (image ${p.width} x ${p.height} px) ---\n${p.text || "(no text layer)"}`).join("\n")}

Turn ${range} into blocks, in reading order (follow columns: down the left column, then the right).
- Keep all real content word for word: headings, body text, lists, tables, specifications, captions, notes, quotes, contact details and calls to action. Join words broken by hyphens or line breaks. Prefer the text layer's spelling and numbers over what you read in the image.
- Drop print furniture: running headers and footers, page numbers, crop marks, repeated logos, "continued" labels, and the same legal footer repeated on every page (keep it once, at its last appearance, as a paragraph).
- Block types:
  {"type":"heading","level":2,"text":"..."}  level 2 for main sections, 3 and 4 below them. The document title is not a block.
  {"type":"paragraph","text":"..."}  inline **bold**, *italic* and [text](https://...) for links that are visible in the PDF.
  {"type":"list","ordered":false,"items":["..."]}
  {"type":"table","caption":"...","header":["..."],"rows":[["..."]]}  every row as a real row; merged cells repeat their text or stay "".
  {"type":"specs","title":"...","items":[{"label":"...","value":"..."}]}  label and value pairs (key specifications, features with values, ordering info).
  {"type":"figure","page":3,"box":{"x":0,"y":0,"w":0,"h":0},"alt":"...","caption":"..."}  a photo, chart, diagram, screenshot or illustration worth keeping. box is a tight bounding box in pixels of that page's image (x, y = top-left). Include the figure's own labels inside the box, but not the caption or body text around it. Skip logos, icons, decorative shapes and background art. alt describes what it shows in one sentence.
  {"type":"callout","title":"...","text":"..."}  boxed highlights, sidebars, notes and key takeaways.
  {"type":"quote","text":"...","cite":"..."}  testimonials and pull quotes. A pull quote that repeats body text is skipped.
  {"type":"cta","label":"...","href":"https://..."}  only when the PDF shows a call to action with a web address.
- If this range starts in the middle of the previous block (a sentence, list, table or spec list that ran over the page break), make it the first block, of the same type, with "continues": true, holding only the new part (no repeated table header).
${
  first
    ? `- This is the start of the document: also give eyebrow (the document type, e.g. "Datasheet", "White paper", or ""), title (the document's main title), subtitle (its subtitle or tagline, or "") and summary (its opening one or two sentences if the cover has them, word for word, or ""). Don't repeat the title, subtitle or summary as blocks.`
    : `- Leave eyebrow, title, subtitle and summary as "".`
}

Answer with this JSON and nothing else:
{"eyebrow":"","title":"","subtitle":"","summary":"","blocks":[]}`;
}

/** Claude reads a few PDF pages (pictures plus their text layer) into document blocks. Admins only, like every Claude call. */
export async function POST(request: Request) {
  const auth = await authorize(request, { admin: true });
  if ("denied" in auth) return auth.denied;
  const parsed = await readJson(request, pdfExtractRequest);
  if ("denied" in parsed) return parsed.denied;
  const body = parsed.data;
  const premium = !!body.premium;
  const check = await checkAllowance(auth.member, premium ? ESTIMATE_USD.pdfPagesPremium : ESTIMATE_USD.pdfPages);
  if ("denied" in check) return check.denied;
  const pages = (Array.isArray(body.pages) ? body.pages : [])
    .slice(0, PAGES_PER_REQUEST)
    .map((p) => ({ n: Math.round(Number(p.n)), image: String(p.image ?? ""), width: Math.round(Number(p.width)), height: Math.round(Number(p.height)), text: String(p.text ?? "").slice(0, 14000) }))
    .filter((p) => p.n > 0 && p.width > 16 && p.height > 16);
  const images = imagesFromDataUrls(pages.map((p) => p.image));
  if (!pages.length || images.length !== pages.length) return Response.json({ error: "Send the pages as JPEG or PNG data: URLs with their size." }, { status: 400 });
  const usage = usageRecorder(auth.member, { label: "pdf-extract", premium, projectId: body.projectId });
  try {
    const total = Math.max(Number(body.total) || 0, pages[pages.length - 1].n);
    const first = pages[0].n === 1;
    const text = await complete({
      label: "pdf-extract",
      model: designModel("refine", premium),
      effort: "low",
      system: SYSTEM,
      prompt: prompt(pages, total, String(body.name ?? "document.pdf"), first, String(body.prev ?? ""), String(body.note ?? "")),
      images,
      maxTokens: 48000,
      onUsage: usage.onUsage,
    });
    const json = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as Record<string, unknown>;
    const sizes = new Map(pages.map((p) => [p.n, { w: p.width, h: p.height }]));
    const s = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
    const part: DocPart = {
      eyebrow: s(json.eyebrow, 80),
      title: s(json.title, 240),
      subtitle: s(json.subtitle, 300),
      summary: s(json.summary, 800),
      blocks: (Array.isArray(json.blocks) ? json.blocks : []).map((b) => cleanBlock(b, sizes)).filter((b): b is NonNullable<typeof b> => !!b),
    };
    return Response.json({ part, allowance: await usage.flush(), cost: usage.totalUsd });
  } catch (err) {
    const { message, status } = errorMessage(err);
    // A call that failed after Claude answered (e.g. unreadable JSON) still cost tokens.
    return Response.json({ error: message, allowance: await usage.flush() }, { status });
  }
}
