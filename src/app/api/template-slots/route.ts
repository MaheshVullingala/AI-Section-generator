import { complete, errorMessage, REFINE_MODEL } from "@/lib/claude";
import { normalizeScene } from "@/lib/scene/validate";
import { authorize } from "@/lib/server/auth";
import { readJson, templateSlotsRequest } from "@/lib/server/request";
import { checkAllowance, ESTIMATE_USD, usageRecorder } from "@/lib/server/usage";
import { cleanSlots, sceneOutline } from "@/lib/template/propose";
import { fieldKey, type TemplateSlots } from "@/lib/template/types";

export const maxDuration = 300;

const SYSTEM = `You prepare website section designs to become locked templates. People will fill a template with their own content but can't change its layout. You review a draft list of editable fields and repeatable groups that was worked out automatically, and improve it. Answer with JSON only.`;

function prompt(outline: string, draft: TemplateSlots, customJs: string): string {
  return `Design outline (one line per element: #id tag, part/behavior, name, text):
${outline}

${customJs ? `The design has a custom script:\n<script>\n${customJs.slice(0, 6000)}\n</script>\n` : "The design has no custom script."}

Draft editable fields and repeatable groups:
${JSON.stringify({ fields: draft.fields.map((f) => ({ key: fieldKey(f), ...f })), groups: draft.groups }, null, 1)}

Improve the draft for the people who will fill this template:
- Give every field a short, plain label people understand ("Card title", "Hexagon link", "Main heading"), not a tag name. Inside a repeatable group, label the field for one item ("Tab title", not "Tab 1 title").
- Set maxChars so copy can't break the layout: tight for headings, buttons, tabs and labels; roomier for paragraphs. Keep it near 1.2–1.6x the current text length.
- Fields with an "attr" edit text kept in an attribute (e.g. data-text that the script shows on hover); label them by what people see ("Hover description").
- Set keep: false for things people shouldn't edit: decorative numbers or letters, technical labels, text that a script or animation rewrites, and duplicate copies of the same text.
- For groups: give a clear label ("Product hexagons") and itemLabel ("Hexagon"); set min and max so the layout still works (for example a 3-column grid works from 3 to 9 cards). Set keep: false for groups that aren't real content lists (decoration, dots, layout columns).
- If the custom script looks up elements by fixed id (e.g. $("hex-3")) or assumes a fixed count, items added later won't get that behaviour: say so in notes. Add any other risk a reviewer should check.

Answer with this JSON and nothing else:
{"fields":[{"key":"<field key from the draft>","label":"...","maxChars":40,"multiline":false,"keep":true}],"groups":[{"id":"<group id>","label":"...","itemLabel":"...","min":1,"max":6,"keep":true}],"notes":["..."]}`;
}

/** Claude improves an automatically drafted list of a template's editable parts. Admins only. */
export async function POST(request: Request) {
  const auth = await authorize(request, { admin: true });
  if ("denied" in auth) return auth.denied;
  const parsed = await readJson(request, templateSlotsRequest);
  if ("denied" in parsed) return parsed.denied;
  const body = parsed.data;
  const check = await checkAllowance(auth.member, ESTIMATE_USD.light);
  if ("denied" in check) return check.denied;
  const usage = usageRecorder(auth.member, {});
  try {
    const scene = normalizeScene(body.scene);
    const draft = cleanSlots(body.slots, scene);
    const text = await complete({
      label: "template-slots",
      model: REFINE_MODEL,
      effort: "low",
      system: SYSTEM,
      prompt: prompt(sceneOutline(scene), draft, scene.customJs ?? ""),
      maxTokens: 16000,
      onUsage: usage.onUsage,
    });
    const json = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as {
      fields?: { key?: string; node?: string; label?: string; maxChars?: number; multiline?: boolean; keep?: boolean }[];
      groups?: { id?: string; label?: string; itemLabel?: string; min?: number; max?: number; keep?: boolean }[];
      notes?: unknown[];
    };
    const f = new Map((json.fields ?? []).map((x) => [x.key ?? x.node, x]));
    const g = new Map((json.groups ?? []).map((x) => [x.id, x]));
    const merged = {
      ...draft,
      fields: draft.fields
        .filter((d) => f.get(fieldKey(d))?.keep !== false)
        .map((d) => {
          const s = f.get(fieldKey(d));
          if (!s) return d;
          return { ...d, label: s.label || d.label, maxChars: s.maxChars ?? d.maxChars, multiline: s.multiline ?? d.multiline };
        }),
      groups: draft.groups
        .filter((d) => g.get(d.id)?.keep !== false)
        .map((d) => {
          const s = g.get(d.id);
          if (!s) return d;
          return { ...d, label: s.label || d.label, itemLabel: s.itemLabel || d.itemLabel, min: s.min ?? d.min, max: s.max ?? d.max };
        }),
    };
    const notes = (json.notes ?? []).filter((n): n is string => typeof n === "string").map((n) => n.slice(0, 400)).slice(0, 8);
    return Response.json({ slots: cleanSlots(merged, scene), notes, allowance: await usage.flush() });
  } catch (err) {
    const { message, status } = errorMessage(err);
    // A call that failed after Claude answered (e.g. unreadable JSON) still cost tokens.
    return Response.json({ error: message, allowance: await usage.flush() }, { status });
  }
}
