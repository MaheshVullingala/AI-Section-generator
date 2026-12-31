import type { ImageRegion } from "../interactive/types";
import { nameKey, parseContent, type ContentItem, type ContentStage } from "./content";
import { MAX_BOXES, MAX_STAGES, type Diagram, type DiagramBox, type DiagramStage } from "./types";

type Box = Pick<ImageRegion, "title" | "text" | "x" | "y" | "w" | "h">;

const median = (n: number[]) => [...n].sort((a, b) => a - b)[Math.floor(n.length / 2)] ?? 0;

/** Groups boxes whose extents overlap along one axis, in order: the columns (x) or rows (y) of a diagram. */
function lanes(boxes: Box[], axis: "x" | "y"): Box[][] {
  const size = axis === "x" ? "w" : "h";
  const out: { from: number; to: number; boxes: Box[] }[] = [];
  for (const b of [...boxes].sort((a, c) => a[axis] + a[size] / 2 - (c[axis] + c[size] / 2))) {
    const lane = out.find((l) => {
      const overlap = Math.min(l.to, b[axis] + b[size]) - Math.max(l.from, b[axis]);
      return overlap > 0.4 * Math.min(l.to - l.from, b[size]);
    });
    if (lane) lane.boxes.push(b);
    else out.push({ from: b[axis], to: b[axis] + b[size], boxes: [b] });
  }
  return out.map((l) => l.boxes);
}

/**
 * Turns the parts found in a picture into stages. Boxes in the same column form a stage
 * (or the same row, for diagrams that read top to bottom). Panels around other boxes are
 * dropped, and small captions at the ends of a column become the stage's labels.
 */
export function stagesFromRegions(regions: Box[], wide: boolean): ContentStage[] {
  const holds = (a: Box, b: Box) => a !== b && a.w * a.h > b.w * b.h * 1.2 && b.x + b.w / 2 > a.x && b.x + b.w / 2 < a.x + a.w && b.y + b.h / 2 > a.y && b.y + b.h / 2 < a.y + a.h;
  const boxes = regions.filter((r) => {
    // A panel goes; so does a small icon or label inside a single box.
    const inside = regions.filter((o) => holds(r, o));
    if (inside.length > 1 || (inside.length === 1 && inside[0].w * inside[0].h > 0.35 * r.w * r.h)) return false;
    return !regions.some((o) => holds(o, r) && regions.filter((x) => holds(o, x)).length === 1 && r.w * r.h <= 0.35 * o.w * o.h);
  });
  const cols = lanes(boxes, "x");
  const rows = lanes(boxes, "y");
  const byColumn = wide ? cols.length > 1 || rows.length < 2 : rows.length < 2;
  const [along, size] = byColumn ? (["y", "h"] as const) : (["x", "w"] as const);
  const typical = median(boxes.map((b) => b.h));
  return (byColumn ? cols : rows).map((lane) => {
    const sorted = [...lane].sort((a, b) => a[along] + a[size] / 2 - (b[along] + b[size] / 2));
    // A caption is much flatter than the boxes, and a stage keeps at least one box.
    const caption = (b?: Box) => byColumn && !!b && sorted.length > 1 && b.h < 0.5 * typical;
    const top = caption(sorted[0]) ? sorted.shift()!.title : "";
    const bottom = caption(sorted[sorted.length - 1]) ? sorted.pop()!.title : "";
    return { top, bottom, items: sorted.map((b) => ({ name: b.title, text: b.text })) };
  });
}

/** Orders loose items by their links: a box sits one stage after everything that feeds it. */
function stagesFromLinks(items: ContentItem[], links: [string, string][]): ContentStage[] {
  const all = [...items];
  for (const n of links.flat()) if (!all.some((i) => nameKey(i.name) === nameKey(n))) all.push({ name: n, text: "" });
  const level = new Map(all.map((i) => [nameKey(i.name), 0]));
  // Bounded passes, so a loop in the links can't hang.
  for (let pass = 0; pass < MAX_STAGES; pass++)
    for (const [a, b] of links) {
      const next = Math.min(MAX_STAGES - 1, level.get(nameKey(a))! + 1);
      if (nameKey(a) !== nameKey(b) && level.get(nameKey(b))! < next) level.set(nameKey(b), next);
    }
  const used = [...new Set(level.values())].sort((a, b) => a - b);
  return used.map((l) => ({ top: "", bottom: "", items: all.filter((i) => level.get(nameKey(i.name)) === l) }));
}

/** Every box feeds every box in the next stage: the usual reading, and a starting point people correct. */
export function linkStages(stages: DiagramStage[]): DiagramStage[] {
  return stages.map((s, i) => ({ ...s, boxes: s.boxes.map((b) => ({ ...b, to: stages[i + 1]?.boxes.map((n) => n.id) ?? [] })) }));
}

/** Drops links that don't lead to the next stage, e.g. after a box was moved or removed. */
export function cleanLinks(d: Diagram): Diagram {
  return {
    ...d,
    stages: d.stages.map((s, i) => {
      const next = new Set(d.stages[i + 1]?.boxes.map((b) => b.id));
      return { ...s, boxes: s.boxes.map((b) => ({ ...b, to: b.to.filter((t) => next.has(t)) })) };
    }),
  };
}

/** Removes stages left without boxes, and joins up the stages on either side of each gap. */
export function closeGaps(d: Diagram): Diagram {
  const kept = d.stages.filter((s) => s.boxes.length);
  return {
    ...d,
    stages: kept.map((s, i) => {
      const next = kept[i + 1];
      const wasNext = d.stages[d.stages.indexOf(s) + 1];
      return !next || next === wasNext ? s : { ...s, boxes: s.boxes.map((b) => ({ ...b, to: next.boxes.map((n) => n.id) })) };
    }),
  };
}

export interface FoundParts {
  regions: Box[];
  /** The picture is wider than it is tall. */
  wide: boolean;
  heading?: string;
  intro?: string;
}

export interface BuiltDiagram {
  diagram: Diagram;
  /** Text that couldn't be placed, shown to the person so nothing disappears silently. */
  unplaced: string[];
}

/**
 * Combines the pasted text with the parts found in the picture. Text that names its own
 * stages decides the structure; otherwise the picture does, and the text replaces the
 * descriptions of the boxes it names. Returns null when neither has enough to draw.
 */
export function buildDiagram(content: string, found?: FoundParts): BuiltDiagram | null {
  const text = parseContent(content);
  const unplaced = [...text.unused];
  const regions = found?.regions ?? [];
  const show = (i: ContentItem) => (i.text ? `${i.name}: ${i.text}` : i.name);
  const loose = [...text.items];
  let stages: ContentStage[];

  if (text.stages.length > 1) {
    stages = text.stages;
    unplaced.push(...loose.map(show));
  } else if (regions.length > 1) {
    stages = stagesFromRegions(regions, found!.wide);
    loose.push(...text.stages.flatMap((s) => s.items));
    for (const item of loose) {
      const hit = stages.flatMap((s) => s.items).find((i) => nameKey(i.name) === nameKey(item.name));
      if (!hit) unplaced.push(show(item));
      else if (item.text) hit.text = item.text;
    }
  } else {
    loose.push(...text.stages.flatMap((s) => s.items));
    if (text.links.length) stages = stagesFromLinks(loose, text.links);
    else if (loose.length > 1) stages = loose.map((i) => ({ top: "", bottom: "", items: [i] }));
    else return null;
  }

  // Descriptions the picture had, for boxes the text only names.
  for (const item of stages.flatMap((s) => s.items)) item.text ||= regions.find((r) => nameKey(r.title) === nameKey(item.name))?.text ?? "";

  const kept = stages.filter((s) => s.items.length).slice(0, MAX_STAGES);
  unplaced.push(...stages.filter((s) => s.items.length).slice(MAX_STAGES).flatMap((s) => s.items.map(show)));
  let n = 0;
  let out: DiagramStage[] = kept.map((s, i) => {
    unplaced.push(...s.items.slice(MAX_BOXES).map(show));
    return { id: `s${i + 1}`, top: s.top, bottom: s.bottom, boxes: s.items.slice(0, MAX_BOXES).map((b): DiagramBox => ({ id: `b${++n}`, name: b.name, text: b.text, to: [] })) };
  });
  out = linkStages(out);

  if (text.links.length) {
    // Named connections replace the guess.
    const boxes = out.flatMap((s) => s.boxes);
    const find = (name: string) => boxes.find((b) => nameKey(b.name) === nameKey(name));
    for (const b of boxes) b.to = [];
    for (const [a, b] of text.links) {
      const from = find(a);
      const to = find(b);
      const next = from && out[out.findIndex((s) => s.boxes.includes(from)) + 1]?.boxes.includes(to!);
      if (from && to && next) from.to = [...new Set([...from.to, to.id])];
      else unplaced.push(`${a} → ${b}`);
    }
  }
  return { diagram: { heading: text.heading || found?.heading || "", intro: text.intro || found?.intro || "", stages: out }, unplaced };
}

/** Three empty stages to fill in by hand. */
export function starterDiagram(): Diagram {
  const stages = ["First stage", "Second stage", "Third stage"].map((top, i) => ({
    id: `s${i + 1}`,
    top,
    bottom: "",
    boxes: [{ id: `b${i + 1}`, name: `Box ${i + 1}`, text: "", to: [] }],
  }));
  return { heading: "How it fits together", intro: "Click a box to see what it builds on and what it feeds into.", stages: linkStages(stages) };
}

/** The example shown when someone ticks Interactive visual. */
export const SAMPLE_DIAGRAM: Diagram = buildDiagram(`Heading: From IP to silicon
Foundations (IP)
- Protocol IP: Ready-made interfaces to memory, networks and other chips.
- Compute IP: Processor cores for a custom chip.
- Security: Building blocks that protect the chip and its data.
Integration (Subsystem)
- Software: The code that makes the hardware usable.
- System IP: Joins separate blocks into one subsystem.
Realization (Silicon)
- SoC and chiplets: A complete chip, or chiplets in one package.`)!.diagram;
