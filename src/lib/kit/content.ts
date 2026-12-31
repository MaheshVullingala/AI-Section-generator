/** Reads the text people paste for a block diagram. Plain rules, no AI. */

export interface ContentItem {
  name: string;
  text: string;
}

export interface ContentStage {
  top: string;
  bottom: string;
  items: ContentItem[];
}

export interface ParsedContent {
  heading: string;
  intro: string;
  stages: ContentStage[];
  /** Named items that aren't under a stage. */
  items: ContentItem[];
  /** "A -> B" lines, by name. */
  links: [string, string][];
  /** Lines that couldn't be used. */
  unused: string[];
}

export const EXAMPLE_CONTENT = `Heading: From IP to silicon
Intro: Click a box to see what it builds on.

Foundations (IP)
- Protocol IP: Interfaces to memory, networks and other chips.
- Compute IP: Processor cores for your own chip.

Integration (Subsystem)
- Software: Code that makes the hardware usable.
- System IP: Joins the blocks into one subsystem.`;

const SYMBOL = /^\s*[-*•–—]\s+/;
const BULLET = /^\s*(?:[-*•–—]|\d{1,2}[.)])\s+/;
const ARROW = /\s*(?:->|=>|→)\s*/;
/** Name and description: "Name: text", "Name - text" or a tab from a spreadsheet. */
const PAIR = /^(.{1,60}?)(?::\s+|\s+[-–—]\s+|\t+)(.+)$/;

/** How names are compared, so "Protocol IP" matches "protocol  ip." */
export const nameKey = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** An arrow line, unless the arrow is only inside a description ("Bus: moves data from CPU -> memory"). */
const isLink = (line: string) => ARROW.test(line) && !(PAIR.test(line) && !ARROW.test(line.match(PAIR)![1]));

function toItem(line: string): ContentItem {
  const m = line.match(PAIR);
  return m ? { name: m[1].trim().slice(0, 80), text: m[2].trim().slice(0, 600) } : { name: line.replace(/:$/, "").trim().slice(0, 80), text: "" };
}

export function parseContent(input: string): ParsedContent {
  const out: ParsedContent = { heading: "", intro: "", stages: [], items: [], links: [], unused: [] };
  const rows = input
    .slice(0, 20_000)
    .split(/\r?\n/)
    .filter((r) => r.replace(BULLET, "").trim());
  // "1. Foundations" with a bulleted list under it is a stage name, not a box.
  const lines = rows.map((raw, i) => ({ bullet: BULLET.test(raw) && !(!SYMBOL.test(raw) && SYMBOL.test(rows[i + 1] ?? "")), text: raw.replace(BULLET, "").trim() }));
  let stage: ContentStage | null = null;
  lines.forEach((line, i) => {
    const label = line.bullet ? null : line.text.match(/^(?:(#{1,3})\s*|(heading|title|intro|introduction|subheading)\s*:\s*)(.+)$/i);
    if (label) {
      const isIntro = /^(intro|sub)/i.test(label[2] ?? "");
      // A Markdown heading with bullets right under it is a stage.
      if (!(label[1] && lines[i + 1]?.bullet)) {
        if (isIntro) out.intro ||= label[3].trim().slice(0, 300);
        else out.heading ||= label[3].trim().slice(0, 160);
        return;
      }
      line = { ...line, text: label[3].trim() };
    }
    if (isLink(line.text)) {
      const steps = line.text.split(ARROW).map((s) =>
        s
          .split(/\s*,\s*/)
          .map((n) => n.trim().slice(0, 80))
          .filter(Boolean),
      );
      for (let s = 0; s + 1 < steps.length; s++) for (const a of steps[s]) for (const b of steps[s + 1]) out.links.push([a, b]);
      return;
    }
    if (line.bullet) {
      const item = toItem(line.text);
      if (stage) stage.items.push(item);
      else out.items.push(item);
      return;
    }
    if (lines[i + 1]?.bullet && !isLink(lines[i + 1].text)) {
      const m = line.text.replace(/:$/, "").match(/^(.+?)\s*\(([^()]+)\)$/);
      stage = { top: (m ? m[1] : line.text.replace(/:$/, "")).trim().slice(0, 60), bottom: (m ? m[2] : "").trim().slice(0, 60), items: [] };
      out.stages.push(stage);
      return;
    }
    if (PAIR.test(line.text)) {
      out.items.push(toItem(line.text));
      return;
    }
    if (!out.heading && i === 0 && line.text.length <= 100) out.heading = line.text;
    else if (!out.intro && !stage && !out.items.length) out.intro = line.text.slice(0, 300);
    else out.unused.push(line.text);
  });
  return out;
}
