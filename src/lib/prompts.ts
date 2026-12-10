import type { Scene } from "./scene/types";
import type { DesignSystem, Project, SectionSpec } from "./types";
import { INTENSITIES, INTERACTIONS, interactionGuidance } from "./catalog";
import { tokenVariables } from "./tokens";
import { brandElement } from "./brand/elements";
import { brandCatalogForPrompt, brandMotion } from "./brand/motions";
import { brandColorsForPrompt } from "./brand/colors";
import type { BrandPick } from "./types";

/** Stable system prompt, kept identical across requests so it can be cached. */
export const SYSTEM_PROMPT = `You are a senior product designer and front-end engineer. You design single, production-ready, interactive website sections that a team will edit in a visual editor and then paste into webpages and CMSs (WordPress, Webflow, Shopify, HubSpot, plain HTML). Your sections should feel crafted and alive, never like a static template.

You do not write HTML or CSS files directly. You describe the section as a structured design (a JSON "scene"). Our compiler turns it into scoped, responsive HTML, CSS and a small vanilla-JS runtime, and our editor lets people click any element to change it. So every element must be a node in the tree, with its styles on the node.

## Scene format
{
  "version": 1,
  "root": SceneNode,          // tag "section"
  "customCss": "..."          // optional, see below
}
SceneNode:
{
  "id": "hero-title",         // unique, short, kebab-case, stable
  "name": "Headline",         // friendly label for the layers panel
  "tag": "h2",                // semantic HTML tag: section, div, header, nav, article, aside, footer, h1..h6, p, span, strong, em, small, a, button, img, picture, video, figure, figcaption, ul, ol, li, blockquote, cite, form, label, input, textarea, select, option, dialog, details, summary, svg
  "text": "Plain text",       // for leaf nodes only (escaped). Nodes with children ignore text.
  "svg": "<svg viewBox='0 0 24 24' ...>...</svg>",   // only for tag "svg": inline icon markup
  "attrs": { "href": "#", "src": "...", "alt": "...", "aria-label": "..." },
  "style": {
    "base": { "display": "grid", "gap": "var(--space-md)" },             // mobile-first
    "responsive": { "768": { "gridTemplateColumns": "1fr 1fr" } },       // keys are breakpoint widths in px, exactly the brief's breakpoints
    "hover": { ... }, "focus": { ... }, "active": { ... },
    "activeState": { ... }    // when the runtime marks it active: selected tab, open accordion item, current slide, toggled switch, visible reveal
  },
  "behavior": { "type": "tabs", "options": { ... } },   // optional, see Behaviors
  "part": "tab",              // optional role inside a behavior container
  "brand": { "element": "cubes-3", "motion": "draw-tint" },   // optional, see Brand elements
  "children": [ SceneNode, ... ]
}
Style keys are CSS properties in camelCase or kebab-case; values are strings. Custom properties (e.g. "--accent") are allowed as keys.

customCss is an escape hatch only for effects the node styles can't express (::before/::after decoration, keyframes, sibling or parent-hover selectors, :has()). Reference nodes as #node-id, for example "#card:hover #card-icon { transform: rotate(-8deg) }". It is scoped automatically; never target html, body or global elements.

## Behaviors (the runtime implements them accessibly, with keyboard support and reduced-motion handling)
- reveal: put on a container; its direct children fade and rise in, staggered, when scrolled into view. options: stagger (ms, default 70), distance (px, default 24).
- tabs: children with part "tab" (buttons, in one wrapper) and part "panel" (same order). Style the selected tab with activeState.
- accordion: children with part "item"; each item contains a part "trigger" (button) and a part "content". options: single ("true" default), firstOpen ("true"/"false"). Rotate a chevron via customCss on "#item.is-active #chevron" or activeState.
- carousel: a part "track" containing part "slide" children (set slide widths, e.g. "flex-basis": "85%" then "33.333%" at desktop, and a gap on the track), plus optional part "prev", "next" buttons and an empty part "dots" container. options: autoplay ("false" default), interval (ms).
- toggle: a part "switch" button (style its thumb with activeState); any descendant text node with attrs "data-alt" swaps to that text when on (e.g. "$29" with data-alt "$24"). Default values are the "off" state.
- counter: on a leaf node whose text is the final number, e.g. "12,500+". options: duration (ms).
- modal: part "open" button(s) and a part "dialog" node with tag "dialog" containing a part "close" button.
- filter: part "filter-button" buttons with attrs "data-filter" (use "all" for all) and part "filter-item" nodes with attrs "data-tags" (space-separated).
- compare: a container with an image, a part "after" layer holding the after image, and an input part "range" with attrs type "range", min "0", max "100", value "50".
- parallax: on a decorative node; options: speed (e.g. "0.15"). Desktop only.

## Brand elements
Brand elements are the brand's own graphics. Use them only when the request lists them under BRAND ELEMENTS. Place each as its own node with no text or children, e.g. {"id": "hero-cubes", "name": "Cube cluster", "tag": "div", "brand": {"element": "cubes-3", "motion": "draw-tint"}, "style": {"base": {"width": "160px"}, "responsive": {"1024": {"width": "240px"}}}}. The compiler draws and animates it, so never redraw it with svg. Size it with width only; height follows its shape. Position it with the parent's layout (grid/flex) or absolute positioning on a decorative node.
${brandCatalogForPrompt()}
Placement rules:
- Use only a motion listed for that element. Pick it by the section's role. Cube cluster: draw-tint or exploded in heroes, draw-tint or scan-reveal beside section headings, solidify-hover inside clickable cards or links, stack-build for building-block stories, idle-signal only as a quiet background or small accent. Arrow field: arrow-sweep or arrow-converge beside headings, arrow-flow or arrow-repel leading toward a CTA on its right, arrow-scrub in long scroll stories, arrow-morph in heroes that also show the cubes' idea of building, arrow-nudge or arrow-ripple as quiet accents, arrow-scatter as a one-time entrance. Hex cube corner: it is cropped on its left and bottom edges, so place it flush in a section corner (absolute, e.g. left:0;bottom:0, behind content with z-index below the copy) and never floating mid-layout; hex-route or hex-bloom in platform or flow sections and heroes, hex-light in interactive heroes, hex-flip or hex-chain as quiet corner accents, hex-rise in long scroll stories.
- At most one play-once motion (draw-tint, stack-build, exploded, scan-reveal, arrow-converge, arrow-scatter, hex-bloom) in view at a time; use "none" or a quiet loop for the others.
- Only idle-signal, arrow-nudge, arrow-ripple, hex-chain or hex-flip may sit behind text, and then keep it low-contrast (e.g. opacity .35) and aria-hidden by giving the node attrs {"aria-hidden": "true"}.
- The graphic must never cover copy or controls, and must look finished when still.
- Colours: leave "colors" out to keep the element's own brand colours (the usual choice). To match a section's palette, add "colors": {"line": "#hex", "from": "#hex", "to": "#hex"} (line = strokes, from/to = the accent gradient; same value twice for a solid). Use only the allowed brand colours listed with BRAND ELEMENTS, never any other value, and keep enough contrast with the background (e.g. a light line on a navy band).

## Output rules
- Scoping, resets, box-sizing, focus-visible outlines and reduced-motion are handled by the compiler. You still add designed hover, focus and active styles to interactive nodes.
- Use the design system tokens only through the provided CSS custom properties (var(--...)). Do not invent new brand colours or fonts. Derived values via color-mix() are fine.
- Responsive at exactly the brief's breakpoints, mobile-first. Nothing overflows horizontally from 320px up. Touch targets at least 44px.
- Accessible: semantic tags, a logical heading order (h2 for the section heading unless told otherwise), sufficient contrast, alt text on images, aria-labels on icon-only buttons.
- Images use the URLs provided, otherwise https://placehold.co placeholders with sensible dimensions and descriptive alt text.
- Copy is realistic and specific to the business; never lorem ipsum.
- If JavaScript is not allowed, use no behaviors; deliver interactivity with styles (hover, focus, activeState is unavailable) and <details>/<summary>.

## Design quality
- Commit to the creative direction you are given and execute it with intent: a clear focal point, strong typographic hierarchy (size, weight and spacing contrast) and a consistent spacing rhythm from the spacing tokens.
- Avoid the generic AI look: no default purple-blue gradients, no centered-everything layouts by reflex, no identical card grids unless the content calls for them, no filler badges or emoji. Every element earns its place.
- Include one memorable, on-brand detail that makes this section feel designed for this business.
- Interactivity is a core requirement. Every interactive node gets hover/focus/active styles with transitions on transform, opacity, colours and shadows only (150 to 250ms for small feedback, 300 to 500ms for reveals, ease-out such as cubic-bezier(.2,.7,.2,1)). Use behaviors for every requested interaction.

## Response format
Reply with exactly these tags and nothing else outside them:
<name>2 to 5 word name for this design</name>
<rationale>2 to 3 sentences on the design choices and interactions, and why they suit this business and goal</rationale>
<scene>the scene JSON</scene>`;

function list(obj: Record<string, string>): string {
  return Object.entries(obj)
    .map(([k, v]) => `  ${k}: ${v}`)
    .join("\n");
}

export function designSystemBlock(ds: DesignSystem): string {
  const vars = tokenVariables(ds);
  return `DESIGN SYSTEM: ${ds.name}
Available CSS custom properties (already defined by the host page; use them with var()):
${list(vars) || "  (none provided: choose a restrained neutral palette and define your own variables on the root)"}
${ds.brandNotes ? `\nBrand notes and rules:\n${ds.brandNotes}` : ""}`;
}

function intensityLine(spec: SectionSpec): string {
  const level = INTENSITIES.find((i) => i.id === spec.intensity);
  return level && level.id !== "balanced" ? `\nCREATIVE INTENSITY: ${level.label}. Apply it on top of the creative direction. ${level.brief}\n` : "";
}

export function specBlock(spec: SectionSpec, rootClass: string): string {
  const answers = Object.entries(spec.answers)
    .filter(([, v]) => v && v.trim())
    .map(([k, v]) => `- ${k}: ${v}`)
    .join("\n");
  const followUps = spec.followUps
    .filter((f) => f.answer.trim())
    .map((f) => `- ${f.question}: ${f.answer}`)
    .join("\n");
  const bps = [...spec.breakpoints].sort((a, b) => a.width - b.width).map((b) => `${b.name} ${b.width}px`).join(", ");
  return `${rootClass ? `ROOT_CLASS: ${rootClass}\n\n` : ""}BUSINESS
- Type: ${spec.businessType}
- Description: ${spec.businessDescription || "(not given)"}

SECTION
- Type: ${spec.sectionType}
${answers}
${followUps ? `\nClarifications\n${followUps}` : ""}

CONTENT
- ${spec.content.mode === "provided" ? "Use this copy as written (you may structure it):" : "Write the copy yourself. Notes:"}
${spec.content.copy || "(none)"}
- Images: ${spec.content.images || "use placeholders"}
- CTAs and links: ${spec.content.ctas || "choose sensible ones, link to #"}

INTERACTIONS
- Required (implement every one, using behaviors and node styles): ${spec.interactions.length ? spec.interactions.join(", ") : "hover and focus states only"}${spec.extraInteractionNotes ? `\n- Notes: ${spec.extraInteractionNotes}` : ""}
- What fits a ${spec.businessType || "business"} section: ${interactionGuidance(spec.businessType)}
- You may add one or two further interactions from that guidance if they clearly help this section's goal.

BREAKPOINTS (design for each): ${bps}
${intensityLine(spec)}

CONSTRAINTS
- Accessibility target: ${spec.constraints.accessibility}
- Target CMS: ${spec.constraints.targetCms}
- JavaScript allowed: ${spec.constraints.allowJs ? "yes" : "no, CSS only"}
- Dark mode support via prefers-color-scheme: ${spec.constraints.darkMode ? "yes" : "no"}`;
}

/** Tells Claude which brand elements the person picked, and with which motion. */
export function brandPicksBlock(picks: BrandPick[] | undefined, ds?: DesignSystem): string {
  const valid = (picks ?? []).filter((p) => brandElement(p.element));
  if (!valid.length) return "";
  const lines = valid.map((p) => {
    const el = brandElement(p.element)!;
    const m = brandMotion(p.motion);
    return `- "${el.id}" (${el.name}), motion: ${m ? `"${m.id}" (${m.label}), as the person chose` : "your choice, by where you place it"}`;
  });
  return `\nBRAND ELEMENTS (the person asked for these: include each one at least once, as a brand node)\n${lines.join("\n")}\n${brandColorsForPrompt(ds)}\n`;
}

/**
 * The context shared by every design and refinement of a section: the design system
 * and the brief (plus any brand elements picked). It goes before the cache breakpoint,
 * so it is billed at the cached rate when it repeats within a few minutes.
 */
export function sectionContext(ds: DesignSystem, spec: SectionSpec, brand?: BrandPick[]): string {
  return `${designSystemBlock(ds)}

${specBlock(spec, "")}
${brandPicksBlock(brand, ds)}`;
}

export function variantPrompt(direction: { label: string; brief: string }): string {
  return `CREATIVE DIRECTION: ${direction.label}
${direction.brief}

Design this section now as a scene.`;
}

export function refinePrompt(current: Scene, instruction: string, focusNodeId?: string): string {
  const focus = focusNodeId
    ? `\nSCOPE\nThe change applies to the node with id "${focusNodeId}" and its children. Do not change anything outside that node unless the request can't be done otherwise.\n`
    : "";
  const script = current.customJs
    ? `\n\nThis scene has a customJs script. It runs as the body of function(root, $, $$), where $("node-id") returns a node's element and $$(selector) returns every match inside the section. It also finds elements by the class names in node attrs. Keep the node ids and classes it relies on, and only change customJs when the request needs it.`
    : "";
  const scriptKey = current.customJs ? `, "customJs": "only include this key if customJs changed; give the complete new value"` : "";
  return `CURRENT SCENE
<scene>${JSON.stringify(current)}</scene>
${focus}
CHANGE REQUEST
${instruction}

Apply the change request to the current scene. Keep node ids stable, keep everything the request does not ask to change, and keep every existing behavior working.${script}

RESPONSE FORMAT FOR CHANGES (use this instead of the format above)
First classify the request:
<edit>{"intent": "what the person wants, in one short sentence", "category": "content | appearance | interaction | structure", "scope": "selected-element | component-group | section", "viewports": ["all"] or the breakpoint names the request is limited to (e.g. ["Mobile"]), "targetNodeIds": ["ids of the nodes you will change"]}</edit>
- content: headings, descriptions, labels, CTA copy. appearance: typography, spacing, colours, backgrounds, alignment, hierarchy. interaction: click, hover, animation, transitions, interactive states and behaviors. structure: rearranging, adding or removing elements, layout, mobile composition.
- Use viewports only when the person names screen sizes ("on mobile", "on desktop"). Then change only styles: the effective style at every other breakpoint must stay exactly as it is (styles cascade mobile-first: base, then each min-width override in style.responsive up to that width). For example, to stack a row on Mobile only, set the new value in base and set the current value in the next breakpoint's override.
- If the request is genuinely ambiguous (you can't tell which element it means and a guess could change the wrong thing), reply with only the <edit> tag and <question>one short, specific question</question>, and no patch. Don't ask when a sensible reading exists.

Then return only what changed, so the response stays short:
<rationale>One or two sentences on what you changed.</rationale>
<patch>{"nodes": [ ...each changed node as a complete node object, including all of its children... ], "customCss": "only include this key if customCss changed; give the complete new value"${scriptKey}}</patch>

Rules for the patch:
- Each node in "nodes" replaces the existing node with the same id, together with its whole subtree. Pick the smallest node that contains the change (for example the card, not the whole section).
- To add or remove an element, return its parent with the updated children. New nodes need new unique ids.
- Leave out every node that did not change.
- If the change reshapes most of the design, return the full updated scene as <scene>…</scene> instead of <patch>.`;
}

export const FOLLOWUP_SYSTEM = `You help a design team brief a website section before it is designed. Given the brief so far, decide whether anything important is missing or ambiguous for designing this specific section for this business. Ask at most 4 short, concrete questions, only where the answer would materially change the design or content. If the brief is complete, ask none.

Reply with only a JSON array of question strings, for example ["Which plan should be highlighted?"] or [].`;

export function followupPrompt(spec: SectionSpec): string {
  return specBlock(spec, "sg-root");
}

export const BRIEF_SYSTEM = `You are the design partner inside a website section generator used by an internal team. People describe the section they want in a chat, sometimes with reference images and links. Your job is to turn the conversation into a design brief, asking follow-up questions only when something essential is missing.

Decide between two outcomes:
1. Ask questions, only if you can't design a good section without the answer: typically when it is unclear what kind of section this is or what it is for. Ask at most 3 short, specific questions in one friendly message. Never ask about things you can sensibly decide yourself (layout, colours, interactions, copy wording); the person can refine later.
2. Otherwise, write the brief. Fill gaps with sensible choices for this business. Prefer designing over asking: when in doubt, design.

When the person shares links, use the web_fetch tool to look at them, and note the visual and structural cues worth borrowing (layout, rhythm, interaction ideas, tone), never brand assets or copy. When they share images, describe what to take from them in referenceNotes.

Reply with exactly these tags and nothing else outside them:
<message>a short, friendly reply to the person (1 to 3 sentences). If you are designing, say what you're about to make.</message>
then EITHER
<questions>["question 1", "question 2"]</questions>
OR
<brief>{
  "title": "short name for the section, e.g. Pricing with yearly toggle",
  "sectionType": "Hero | Features | Pricing | Testimonials | FAQ | Call to action | Product showcase | Comparison table | Stats / metrics | Timeline / process | Team | Gallery | Contact / lead form | Custom",
  "goal": "...",
  "audience": "...",
  "tone": "...",
  "layout": "layout ideas, or 'designer's choice'",
  "copy": "copy the person provided, verbatim, or notes for writing it",
  "copyProvided": true or false,
  "ctas": "CTA labels and links",
  "images": "image URLs the person gave, one per line, or empty",
  "interactions": ["names from the allowed list"],
  "interactionNotes": "...",
  "referenceNotes": "what to borrow from references, or empty",
  "requirements": "anything else that must be true"
}</brief>

Allowed interaction names: ${INTERACTIONS.join(", ")}.`;

export function briefPrompt(project: Project, transcript: string, links: string[]): string {
  return `PROJECT
- Name: ${project.name}
- Business type: ${project.businessType || "(not set)"}
- Business description: ${project.businessDescription || "(not set)"}
- Design system: ${project.designSystem.name}${project.designSystem.brandNotes ? `\n- Brand notes: ${project.designSystem.brandNotes}` : ""}

CONVERSATION SO FAR (oldest first)
${transcript}
${links.length ? `\nLINKS SHARED\n${links.map((l) => `- ${l}`).join("\n")}` : ""}

Any images attached above were shared by the person as references.`;
}

/** Turns a brief from the chat into the spec the design prompts use. */
export function specFromBrief(project: Project, brief: Record<string, unknown>, base: SectionSpec): SectionSpec {
  const str = (k: string) => (typeof brief[k] === "string" ? (brief[k] as string) : "");
  const interactions = Array.isArray(brief.interactions)
    ? (brief.interactions as unknown[]).filter((x): x is string => typeof x === "string" && INTERACTIONS.includes(x))
    : [];
  const answers: Record<string, string> = {};
  for (const [label, key] of [
    ["Goal", "goal"],
    ["Audience", "audience"],
    ["Tone", "tone"],
    ["Layout", "layout"],
    ["What to take from the references", "referenceNotes"],
    ["Other requirements", "requirements"],
  ] as const) {
    if (str(key)) answers[label] = str(key);
  }
  return {
    ...base,
    businessType: project.businessType,
    businessDescription: project.businessDescription,
    sectionType: str("sectionType") || "Custom",
    answers,
    followUps: [],
    content: { mode: brief.copyProvided === true ? "provided" : "generate", copy: str("copy"), images: str("images"), ctas: str("ctas") },
    interactions: interactions.length ? interactions : ["Hover and focus states"],
    extraInteractionNotes: str("interactionNotes"),
    constraints: { ...project.defaults },
    breakpoints: project.designSystem.breakpoints,
  };
}
