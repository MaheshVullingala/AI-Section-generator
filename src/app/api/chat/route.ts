import { BRIEF_MODEL, BRIEF_WEB_MODEL, complete, errorMessage, imagesFromDataUrls } from "@/lib/claude";
import { BRIEF_SYSTEM, brandPicksBlock, briefPrompt, specFromBrief } from "@/lib/prompts";
import { brandElement } from "@/lib/brand/elements";
import { brandMotion } from "@/lib/brand/motions";
import type { Scene } from "@/lib/scene/types";
import { authorize } from "@/lib/server/auth";
import { chatRequest, readJson } from "@/lib/server/request";
import { generateVariants, refineDesign } from "@/lib/server/design";
import { checkAllowance, ESTIMATE_USD, usageRecorder } from "@/lib/server/usage";
import type { BrandPick, ChatMessage, Project, Section } from "@/lib/types";

export const maxDuration = 300;

interface ChatRequest {
  project: Project;
  section: Section; // includes the new user message as the last entry
  /** "auto": brief or refine depending on state; "regenerate": 3 designs from the current brief. */
  action?: "auto" | "regenerate";
  /** The design currently shown in the editor (may include unsaved edits). */
  scene?: Scene;
  focusNodeId?: string;
  /** With "regenerate": generate only this design direction (see VARIANT_DIRECTIONS). */
  direction?: string;
  /** Use the premium model (Opus) for designs and refinements. */
  premium?: boolean;
}

function tag(text: string, name: string): string {
  const m = text.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`));
  return m ? m[1].trim() : "";
}

/** The brand elements from the newest message that picked any, limited to ones this project offers. */
function latestBrandPicks(messages: ChatMessage[], project: Project): BrandPick[] {
  const allowed = new Set(project.designSystem.brandElements ?? []);
  for (let i = messages.length - 1; i >= 0; i--) {
    const picks = messages[i].role === "user" ? messages[i].brand : undefined;
    if (picks?.length) return picks.filter((p) => allowed.has(p.element) && brandElement(p.element));
  }
  return [];
}

const brandNote = (picks: BrandPick[]) =>
  picks.map((p) => `${brandElement(p.element)?.name ?? p.element} (${brandMotion(p.motion)?.label ?? "motion: designer's choice"})`).join(", ");

function transcript(messages: ChatMessage[]): string {
  return messages
    .map((m) => {
      const extras = [m.images?.length ? `[${m.images.length} reference image(s)]` : "", m.links?.length ? `[links: ${m.links.join(", ")}]` : "", m.brand?.length ? `[brand elements to include: ${brandNote(m.brand)}]` : ""]
        .filter(Boolean)
        .join(" ");
      const text = m.kind === "variants" ? `${m.text} (3 designs were shown)` : m.text;
      return `${m.role === "user" ? "Person" : "You"}: ${text}${extras ? ` ${extras}` : ""}`;
    })
    .join("\n");
}

/**
 * One chat turn. Before a design is chosen, Claude either asks follow-up questions
 * or writes a brief and generates 3 designs. After a design is chosen, the message
 * is applied as a refinement to the current design.
 */
export async function POST(request: Request) {
  const auth = await authorize(request, { admin: true });
  if ("denied" in auth) return auth.denied;
  const { member } = auth;
  const parsed = await readJson(request, chatRequest);
  if ("denied" in parsed) return parsed.denied;
  // The schema checked the fields used here and capped their sizes; the rest is passed through as saved.
  const { project, section, action = "auto", scene, focusNodeId, direction, premium = false } = parsed.data as unknown as ChatRequest;
  // Stop before calling Claude if this month's allowance is used up.
  const estimate =
    action === "regenerate"
      ? (premium ? ESTIMATE_USD.designPremium : ESTIMATE_USD.design) * (direction ? 1 : 3)
      : scene
        ? premium
          ? ESTIMATE_USD.refinePremium
          : ESTIMATE_USD.refine
        : ESTIMATE_USD.brief;
  const check = await checkAllowance(member, estimate);
  if ("denied" in check) return check.denied;
  const usage = usageRecorder(member, { projectId: project.id, sectionId: section.id, premium });
  // Every reply carries the updated allowance, so the browser can show warnings.
  const reply = async (data: Record<string, unknown>, init?: ResponseInit) => Response.json({ ...data, allowance: await usage.flush() }, init);
  const last = section.messages[section.messages.length - 1];
  // The client strips older images to keep requests small, leaving empty data URLs.
  const userImages = section.messages.filter((m) => m.role === "user").flatMap((m) => (m.images ?? []).filter((i) => i.dataUrl));

  const started = Date.now();
  const log = (step: string) => console.log(`[chat] ${section.id} ${step} in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  try {
    // Refine the chosen design. The client sends the current scene only when refining.
    if (action === "auto" && scene && last?.role === "user") {
      const links = last.links ?? [];
      const picks = last.brand?.length ? latestBrandPicks([last], project) : [];
      const instruction = [
        last.text,
        links.length ? `Reference links (open them with web_fetch if useful): ${links.join(", ")}` : "",
        picks.length ? `Add these brand elements to the design where they fit best:${brandPicksBlock(picks, project.designSystem)}` : "",
      ]
        .filter(Boolean)
        .join("\n");
      const result = await refineDesign({
        ds: project.designSystem,
        spec: section.spec,
        rootClass: section.id,
        scene,
        instruction,
        focusNodeId,
        images: imagesFromDataUrls((last.images ?? []).map((i) => i.dataUrl)),
        webFetch: links.length > 0,
        premium,
        onUsage: usage.onUsage,
      });
      if (result.type === "question") {
        log("asked which element");
        return reply({ type: "questions", message: result.question, questions: [], edit: result.edit });
      }
      log("refined");
      return reply({ ...result, type: "refined", message: result.rationale || "Done. I've updated the design." });
    }

    // Regenerate from the existing brief.
    if (action === "regenerate" && section.brief) {
      const spec = specFromBrief(project, section.brief, section.spec);
      const variants = await generateVariants(project.designSystem, spec, imagesFromDataUrls(userImages.slice(-4).map((i) => i.dataUrl)), section.id, direction, latestBrandPicks(section.messages, project), { premium, onUsage: usage.onUsage });
      log(`designed ${direction ?? "all"} (${variants.filter((v) => v.ok).length}/${variants.length} ok)`);
      for (const v of variants) if (!v.ok) console.error(`[chat] ${section.id} ${v.direction} failed: ${v.error}`);
      if (variants.every((v) => !v.ok)) return reply({ error: (variants[0] as { error: string }).error }, { status: 502 });
      return reply({ type: "variants", message: "", variants, spec });
    }

    if (action === "regenerate") return Response.json({ error: "Describe the section in the chat first." }, { status: 400 });

    // Brief: ask follow-ups, or write the brief.
    const links = section.messages.flatMap((m) => m.links ?? []);
    const text = await complete({
      label: "brief",
      // Haiku writes the brief; a brief that has to open reference links goes to Sonnet.
      model: links.length > 0 ? BRIEF_WEB_MODEL : BRIEF_MODEL,
      effort: "low",
      system: BRIEF_SYSTEM,
      prompt: briefPrompt(project, transcript(section.messages), links),
      images: imagesFromDataUrls(userImages.slice(-4).map((i) => i.dataUrl)),
      webFetch: links.length > 0,
      maxTokens: 16000,
      onUsage: usage.onUsage,
    });
    const message = tag(text, "message") || "Got it.";
    const questionsRaw = tag(text, "questions");
    const briefRaw = tag(text, "brief");
    if (!briefRaw && questionsRaw) {
      let questions: string[] = [];
      try {
        const parsed: unknown = JSON.parse(questionsRaw);
        if (Array.isArray(parsed)) questions = parsed.filter((q): q is string => typeof q === "string").slice(0, 3);
      } catch {
        questions = [questionsRaw];
      }
      log("asked questions");
      return reply({ type: "questions", message, questions });
    }
    if (!briefRaw) throw new Error("Imagio didn't return a brief or questions. Try sending your message again.");
    const brief = JSON.parse(briefRaw.slice(briefRaw.indexOf("{"), briefRaw.lastIndexOf("}") + 1)) as Record<string, unknown>;
    const spec = specFromBrief(project, brief, section.spec);
    log("brief written");
    // The client asks for the designs in a second request, so it can show progress.
    return reply({ type: "brief", message, brief, spec, title: typeof brief.title === "string" ? brief.title : undefined });
  } catch (err) {
    const { message, status } = errorMessage(err);
    console.error(`[chat] ${section.id} failed after ${((Date.now() - started) / 1000).toFixed(1)}s:`, err);
    // A call that failed after Claude answered (e.g. an unreadable design) still cost tokens.
    return reply({ error: message }, { status });
  }
}
