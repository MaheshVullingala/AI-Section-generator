import { parseContent } from "./content";
import { buildDiagram } from "./diagram";

/** The kinds of interactive visual people can make from the new section prompt. */
export type VisualKind = "diagram" | "image";

const count = (text: string, re: RegExp) => text.match(re)?.length ?? 0;

/** The kind the prompt's words point to, or null when they don't favour one. Plain rules, no AI. */
export function suggestVisual(prompt: string): VisualKind | null {
  // "A picture of our block diagram" is about the diagram, so naming one outweighs the general words.
  const diagram = 3 * count(prompt, /\b(diagrams?|flow ?charts?)\b/gi) + count(prompt, /\b(blocks?|flows?|connects?|feeds?|arrows?|stages?|architecture|pipeline|process)\b|->|→/gi) + 2 * count(prompt, /^\s*[-*•]\s+\S/gm);
  const image = count(prompt, /\b(photos?|photographs?|pictures?|images?|renders?|screenshots?|hotspots?|layers?)\b/gi);
  return diagram === image ? null : diagram > image ? "diagram" : "image";
}

/** A first line that asks for something ("A block diagram of…") rather than naming the section. */
const REQUEST = /^(an?|please|create|make|build|design|draw|show|turn|generate|add|use|explain|i|we|can|could)\b/i;

const BULLET = /^\s*[-*•]\s+\S/m;

/** Whether the first line is such a request. Right above a bullet it may be a stage called "Design" or "Build". */
function opensWithRequest(lines: string[]): boolean {
  const first = lines[0].trim();
  if (!REQUEST.test(first)) return false;
  const next = lines.slice(1).find((l) => l.trim());
  if (!next) return false;
  return !BULLET.test(next) || /\b(diagrams?|flow ?charts?|visual|section)\b/i.test(first) || (first.endsWith(":") && first.split(/\s+/).length > 2);
}

/**
 * The part of a prompt that describes a diagram's boxes, or "" when it has none. An opening request is
 * left out, so it doesn't become the section's heading. With a picture, one box or a heading is enough,
 * since the picture has the rest.
 */
export function diagramText(prompt: string, hasImage = false): string {
  const lines = prompt.trim().split(/\r?\n/);
  const text = opensWithRequest(lines) ? lines.slice(1).join("\n").trim() : prompt.trim();
  if (buildDiagram(text)) return text;
  return hasImage && (BULLET.test(text) || /^\s*(heading|title|intro|introduction|subheading)\s*:/im.test(text) || parseContent(text).links.length > 0) ? text : "";
}

/** What still has to be added before this kind of visual can be made, or "" when nothing is missing. */
export function missingFor(kind: VisualKind, prompt: string, hasImage: boolean): string {
  if (hasImage) return "";
  if (kind === "image") return "Almost there. Add the image you want to make interactive.";
  return diagramText(prompt) ? "" : "Almost there. Add a picture of the diagram, or list its boxes, one per line.";
}

/** What someone gave in a section's chat, on its way to the page that makes the visual. */
export type VisualStart = { sectionId: string; prompt: string } & ({ kind: "diagram"; content: string; image: { name: string; url: string } | null } | { kind: "image"; file: File });

/** Kept in memory only: a file can't go through the address, and it must not outlive the tab. */
let waiting: VisualStart | null = null;

export function handOver(start: VisualStart) {
  waiting = start;
}

/** Takes what was handed over for this section, once. */
export function takeStart<K extends VisualKind>(kind: K, sectionId: string | null): Extract<VisualStart, { kind: K }> | null {
  if (!waiting || waiting.kind !== kind || waiting.sectionId !== sectionId) return null;
  const start = waiting;
  waiting = null;
  return start as Extract<VisualStart, { kind: K }>;
}
