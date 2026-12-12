import { complete, designModel, errorMessage, imagesFromDataUrls } from "@/lib/claude";
import { cleanRoles, cleanStyle, cleanTemplateCss, DEFAULT_STYLE, ROLES } from "@/lib/pdf/templates";
import { authorize } from "@/lib/server/auth";
import { pdfTemplateRequest, readJson } from "@/lib/server/request";
import { checkAllowance, ESTIMATE_USD, usageRecorder } from "@/lib/server/usage";
import type { DesignSystem } from "@/lib/types";

export const maxDuration = 300;

const SYSTEM = `You are a senior web designer. You design reusable page templates that turn converted PDF documents (datasheets, brochures, white papers) into on-brand, accessible, responsive web pages. The page markup is fixed; you choose layout options, map brand colours to roles and write a small amount of extra CSS. Answer with JSON only.`;

const MARKUP = `<article class="pd pd-hero-{hero} pd-head-{headings} pd-tables-{tables} pd-specs-{specs} pd-{density} [pd-with-toc]">
  <header class="pd-hero"><div class="pd-wrap"> .pd-eyebrow  h1.pd-title  .pd-subtitle  .pd-summary </div></header>
  <div class="pd-wrap pd-main">
    nav.pd-toc > .pd-toc-title + ol > li > a        (only with toc and 3+ sections; a sticky sidebar from 1024px)
    <div class="pd-content">
      h2.pd-h2  h3.pd-h3  h4.pd-h4  p.pd-p  ul.pd-list / ol.pd-list
      div.pd-table-wrap > table.pd-table (caption, thead th, tbody th + td)
      figure.pd-figure > img + figcaption
      aside.pd-callout > p.pd-callout-title + p
      section.pd-specs > h3.pd-specs-title + dl > div.pd-spec > dt + dd
      blockquote.pd-quote > p + footer
      p.pd-cta > a.pd-btn
    </div>
  </div>
</article>
CSS variables already set on .pd: --pd-accent --pd-ink --pd-muted --pd-surface --pd-line --pd-hero-bg --pd-hero-ink --pd-font-head --pd-font-body --pd-max --pd-gap --pd-radius, plus the design system's own variables (--color-*, --font-*, --space-*, --radius-*, --text-*).
The base CSS already lays out every element well; yours only adds character.`;

function prompt(ds: Pick<DesignSystem, "name" | "colors" | "fonts" | "brandNotes">, outline: string, note: string): string {
  return `Design system "${ds.name}":
Colours: ${Object.entries(ds.colors)
    .map(([k, v]) => `${k} ${v}`)
    .join(", ")}
Fonts: ${Object.entries(ds.fonts)
    .map(([k, v]) => `${k}: ${v}`)
    .join("; ")}
${ds.brandNotes ? `Brand notes: ${ds.brandNotes.slice(0, 1500)}\n` : ""}
The images are the first pages of a PDF this template is for. What it contains: ${outline.slice(0, 1200)}
${note ? `What the person wants: ${note.slice(0, 800)}\n` : ""}
Page markup:
${MARKUP}

Design a template for this kind of document that follows the design system (not the PDF's own colours, unless they are the same brand). Take cues from the PDF's type and structure: a datasheet wants a compact, scannable page with prominent specs; a brochure an open, visual page; a white paper a calm, long-read page with a contents list.
- style: hero "band" | "plain" | "split"; toc true | false; headings "plain" | "bar" | "underline" | "numbered"; tables "lined" | "striped" | "boxed"; specs "grid" | "table"; density "comfortable" | "compact"; maxWidth 720 to 1440.
- roles: map each of ${ROLES.join(", ")} to one colour name from the design system above. heroInk must be readable on heroBg and ink on white (WCAG AA contrast, 4.5:1).
- css: up to about 60 lines of extra CSS for character (heading treatments, hero detail, table header, callout, spec cards, figure frame, link and button states). Use only the .pd-* classes and the variables above, colours only through var(--pd-*) or var(--color-*). No @import, no url() other than none, no position: fixed, no content that hides text, no animation longer than 400ms, and keep everything readable at 375px wide.
- name: 1 to 3 words. description: one sentence on what documents it suits.

Answer with this JSON and nothing else:
{"name":"...","description":"...","style":{"hero":"band","toc":false,"headings":"bar","tables":"striped","specs":"grid","density":"compact","maxWidth":1200},"roles":{"accent":"...","ink":"...","muted":"...","surface":"...","line":"...","heroBg":"...","heroInk":"..."},"css":"..."}`;
}

/** Claude designs a new PDF template from the project's design system and the PDF's first pages. Admins only. */
export async function POST(request: Request) {
  const auth = await authorize(request, { admin: true });
  if ("denied" in auth) return auth.denied;
  const parsed = await readJson(request, pdfTemplateRequest);
  if ("denied" in parsed) return parsed.denied;
  const body = parsed.data;
  const ds = body.designSystem as unknown as DesignSystem;
  if (!ds || typeof ds.colors !== "object" || !Object.keys(ds.colors).length) return Response.json({ error: "Send the project's design system." }, { status: 400 });
  const premium = !!body.premium;
  const check = await checkAllowance(auth.member, premium ? ESTIMATE_USD.designPremium : ESTIMATE_USD.design);
  if ("denied" in check) return check.denied;
  const usage = usageRecorder(auth.member, { label: "pdf-template", premium, projectId: body.projectId });
  try {
    const text = await complete({
      label: "pdf-template",
      model: designModel("generate", premium),
      effort: "medium",
      system: SYSTEM,
      prompt: prompt({ name: String(ds.name ?? ""), colors: ds.colors, fonts: ds.fonts ?? {}, brandNotes: String(ds.brandNotes ?? "") }, String(body.outline ?? ""), String(body.note ?? "")),
      images: imagesFromDataUrls((body.pages ?? []).slice(0, 2)),
      maxTokens: 16000,
      onUsage: usage.onUsage,
    });
    const json = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as Record<string, unknown>;
    const s = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
    return Response.json({
      template: {
        name: s(json.name, 40) || "Custom template",
        description: s(json.description, 240),
        style: cleanStyle(json.style, DEFAULT_STYLE),
        roles: cleanRoles(json.roles, ds),
        css: cleanTemplateCss(s(json.css, 12000)),
      },
      allowance: await usage.flush(),
      cost: usage.totalUsd,
    });
  } catch (err) {
    const { message, status } = errorMessage(err);
    return Response.json({ error: message, allowance: await usage.flush() }, { status });
  }
}
