import { brandGradients } from "../brand/colors";
import { walk } from "../scene/compile";
import type { Scene, SceneNode } from "../scene/types";
import type { DesignSystem } from "../types";
import { ANIMATION_PRESETS } from "./presets";
import type { BackgroundOption, FieldSlot, GroupSlot, SlotKind, TemplateSlots } from "./types";

const TEXT_LABEL: Record<string, string> = {
  h1: "Heading",
  h2: "Heading",
  h3: "Subheading",
  h4: "Subheading",
  h5: "Small heading",
  h6: "Small heading",
  p: "Text",
  li: "List item",
  span: "Label",
  small: "Small print",
  strong: "Bold text",
  em: "Emphasis",
  blockquote: "Quote",
  cite: "Quote author",
  figcaption: "Caption",
  label: "Field label",
  summary: "Question",
  button: "Button",
  a: "Link",
};

const NON_CONTENT_PARTS = new Set(["track", "dots", "range", "after", "dialog"]);

/** Names from hand-built sections are often class names ("Btn", "Svg"); only keep ones that read like words. */
const usefulName = (name?: string) => !!name && (name.includes(" ") || name.length >= 5) && !/^(svg|text|textlink|span|div|link|button|item|inner|wrap)$/i.test(name);

function labelFor(n: SceneNode, kind: SlotKind): string {
  if (usefulName(n.name)) return n.name!.slice(0, 60);
  if (kind === "image") return "Image";
  if (kind === "icon") return "Icon";
  if (kind === "link") return n.tag === "button" ? "Button" : "Link";
  return TEXT_LABEL[n.tag] ?? "Text";
}

function maxCharsFor(text: string): number {
  const len = text.trim().length;
  return len <= 20 ? len + 15 : Math.ceil(len * 1.5);
}

const isLeaf = (n: SceneNode) => !n.children?.length;

/** Editable elements of a scene: text, images, icons and links. */
function proposeFields(scene: Scene): FieldSlot[] {
  const fields: FieldSlot[] = [];
  walk(scene.root, (n) => {
    if (n.brand) return;
    if (n.tag === "img") return void fields.push({ node: n.id, kind: "image", label: labelFor(n, "image") });
    if (n.tag === "svg") {
      if (n.svg && n.svg.length < 6000) fields.push({ node: n.id, kind: "icon", label: labelFor(n, "icon") });
      return;
    }
    const linkish = n.tag === "a" || (n.tag === "button" && !n.part && !n.behavior);
    if (linkish) {
      const text = isLeaf(n) ? (n.text ?? "") : "";
      fields.push({ node: n.id, kind: "link", label: labelFor(n, "link"), ...(text ? { maxChars: maxCharsFor(text) } : {}) });
      return;
    }
    if (isLeaf(n) && n.text?.trim() && n.tag !== "input" && n.tag !== "textarea") {
      const t = n.text.trim();
      fields.push({ node: n.id, kind: "text", label: labelFor(n, "text"), maxChars: maxCharsFor(t), ...(t.length > 60 ? { multiline: true } : {}) });
    }
  });
  return fields;
}

/** A shape fingerprint, so similar siblings (cards, hexagons, list items) can be spotted. */
function signature(n: SceneNode, depth = 2): string {
  const kids = depth > 0 && n.children ? n.children.map((c) => signature(c, depth - 1)).join(",") : "";
  return `${n.tag}${n.part ? `:${n.part}` : ""}${n.brand ? ":brand" : ""}(${kids})`;
}

function nearestBehavior(scene: Scene): Map<string, string | null> {
  const out = new Map<string, string | null>();
  const visit = (n: SceneNode, b: string | null) => {
    out.set(n.id, b);
    const next = n.behavior ? n.id : b;
    n.children?.forEach((c) => visit(c, next));
  };
  visit(scene.root, null);
  return out;
}

/** Repeatable groups: paired tabs and panels, accordion items, slides, and runs of look-alike siblings. */
function proposeGroups(scene: Scene, fields: FieldSlot[]): GroupSlot[] {
  const fieldIds = new Set(fields.map((f) => f.node));
  const parents = new Map<string, SceneNode>();
  walk(scene.root, (n, p) => {
    if (p) parents.set(n.id, p);
  });
  const owner = nearestBehavior(scene);
  const groups: GroupSlot[] = [];
  const used = new Set<string>();
  const hasContent = (n: SceneNode) => {
    let hit = false;
    walk(n, (d) => {
      if (fieldIds.has(d.id) || d.brand) hit = true;
    });
    return hit;
  };
  const containerFor = (nodes: SceneNode[]) => {
    const parent = nodes.length ? parents.get(nodes[0].id) : undefined;
    if (!parent || nodes.some((x) => parents.get(x.id) !== parent)) return null;
    return { node: parent.id, items: nodes.map((x) => parent.children!.indexOf(x)) };
  };
  const limits = (count: number, min: number) => ({ min, max: Math.min(24, Math.max(count + 4, count * 2)) });

  // Behaviors first, so tabs stay paired with their panels.
  walk(scene.root, (b) => {
    if (!b.behavior) return;
    const parts = (name: string) => {
      const out: SceneNode[] = [];
      walk(b, (d) => {
        if (d !== b && d.part === name && owner.get(d.id) === b.id) out.push(d);
      });
      return out;
    };
    const add = (id: string, label: string, itemLabel: string, sets: SceneNode[][], min: number) => {
      const containers = sets.map(containerFor);
      if (containers.some((c) => !c) || !sets[0].length) return;
      const n = Math.min(...sets.map((s) => s.length));
      if (n < 1) return;
      containers.forEach((c) => used.add(c!.node));
      groups.push({ id, label, itemLabel, containers: containers.map((c) => ({ node: c!.node, items: c!.items.slice(0, n) })), ...limits(n, min) });
    };
    const t = b.behavior.type;
    if (t === "tabs") add(`g-${b.id}`, b.name ? `${b.name} tabs` : "Tabs", "Tab", [parts("tab"), parts("panel")], 2);
    if (t === "accordion") add(`g-${b.id}`, b.name || "Accordion items", "Item", [parts("item")], 1);
    if (t === "carousel") add(`g-${b.id}`, b.name || "Slides", "Slide", [parts("slide")], 1);
    if (t === "filter") add(`g-${b.id}`, b.name || "Filtered items", "Item", [parts("filter-item")], 1);
  });

  // Then any run of two or more look-alike siblings that hold content.
  walk(scene.root, (n) => {
    if (used.has(n.id) || !n.children || n.children.length < 2 || NON_CONTENT_PARTS.has(n.part ?? "")) return;
    const bySig = new Map<string, number[]>();
    n.children.forEach((c, i) => {
      if (c.part && ["tab", "panel", "item", "slide", "filter-item"].includes(c.part)) return;
      const s = signature(c);
      bySig.set(s, [...(bySig.get(s) ?? []), i]);
    });
    const best = [...bySig.values()].sort((a, b) => b.length - a.length)[0];
    if (!best || best.length < 2) return;
    if (!best.every((i) => hasContent(n.children![i]))) return;
    // Single elements only repeat as list items, links or buttons; pairs of spans are usually label + value.
    const sample = n.children[best[0]];
    if (isLeaf(sample) && !["li", "a", "button"].includes(sample.tag)) return;
    const first = n.children[best[0]];
    const itemLabel = first.name?.replace(/\s*\d+$/, "").slice(0, 40) || TEXT_LABEL[first.tag] || (first.tag === "a" || first.tag === "button" ? "Button" : "Item");
    groups.push({ id: `g-${n.id}`, label: n.name || `${itemLabel}s`, itemLabel, containers: [{ node: n.id, items: best }], ...limits(best.length, 1) });
  });
  return pairByAria(scene, groups);
}

/**
 * Hand-built tabs and accordions keep buttons and panels in separate lists, linked by
 * aria-controls. Groups linked that way are merged, so adding a tab also adds its panel.
 */
function pairByAria(scene: Scene, groups: GroupSlot[]): GroupSlot[] {
  const byId = new Map<string, SceneNode>();
  walk(scene.root, (n) => byId.set(n.id, n));
  const itemsOf = (g: GroupSlot) => g.containers.flatMap((c) => c.items.map((i) => byId.get(c.node)?.children?.[i]).filter((x): x is SceneNode => !!x));
  const htmlIds = (g: GroupSlot) => {
    const ids = new Set<string>();
    for (const it of itemsOf(g)) walk(it, (d) => {
      if (d.attrs?.id) ids.add(d.attrs.id);
    });
    return ids;
  };
  const controls = (g: GroupSlot) => {
    const out = new Set<string>();
    for (const it of itemsOf(g)) walk(it, (d) => {
      for (const k of ["aria-controls", "data-target", "data-panel"]) d.attrs?.[k]?.split(/\s+/).forEach((v) => v && out.add(v.replace(/^#/, "")));
    });
    return out;
  };
  const merged = new Set<GroupSlot>();
  const out: GroupSlot[] = [];
  for (const a of groups) {
    if (merged.has(a)) continue;
    const refs = controls(a);
    const partner = refs.size ? groups.find((b) => b !== a && !merged.has(b) && b.containers[0].items.length === a.containers[0].items.length && [...htmlIds(b)].some((id) => refs.has(id))) : undefined;
    if (partner) {
      merged.add(partner);
      const isTabs = itemsOf(a).some((x) => x.attrs?.role === "tab");
      out.push({ ...a, label: isTabs ? "Tabs" : a.label, itemLabel: isTabs ? "Tab" : a.itemLabel, min: isTabs ? Math.min(2, a.containers[0].items.length) : a.min, containers: [...a.containers, ...partner.containers] });
    } else out.push(a);
  }
  return out.filter((g) => !merged.has(g));
}

/** Background choices from the design system: its colours (not hover/focus states) and gradients. */
export function backgroundOptions(ds: DesignSystem): BackgroundOption[] {
  const out: BackgroundOption[] = [];
  const seen = new Set<string>();
  const add = (label: string, value: string) => {
    const k = value.toLowerCase();
    if (seen.has(k) || /[;{}<>]/.test(value)) return;
    seen.add(k);
    out.push({ label, value });
  };
  for (const [k, v] of Object.entries(ds.colors ?? {})) {
    if (/hover|focus|active|border|shadow|text|foreground|muted/i.test(k)) continue;
    if (/^#|^rgb|^hsl/i.test(v.trim())) add(k, v.trim());
  }
  for (const g of brandGradients(ds)) if (!/default$/.test(g.name)) add(g.name, `linear-gradient(135deg, ${g.from}, ${g.to})`);
  return out;
}

/** A first draft of a template's editable parts, worked out from the design alone. */
export function proposeSlots(scene: Scene, ds: DesignSystem): TemplateSlots {
  const fields = proposeFields(scene);
  let hasBrand = false;
  walk(scene.root, (n) => {
    if (n.brand) hasBrand = true;
  });
  return {
    fields,
    groups: proposeGroups(scene, fields),
    backgrounds: [{ node: scene.root.id, label: "Section background", options: backgroundOptions(ds) }],
    animations: ANIMATION_PRESETS.map((p) => p.id),
    brandMotions: hasBrand,
  };
}

const KINDS: SlotKind[] = ["text", "image", "icon", "link"];
const str = (v: unknown, max = 80) => (typeof v === "string" ? v.slice(0, max) : "");
const int = (v: unknown, lo: number, hi: number, dflt: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
};

/** Makes untrusted or outdated slots safe for a scene: drops missing nodes, keeps groups in step, clamps limits. */
export function cleanSlots(input: unknown, scene: Scene): TemplateSlots {
  const s = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const byId = new Map<string, SceneNode>();
  walk(scene.root, (n) => byId.set(n.id, n));
  const fields: FieldSlot[] = [];
  const seen = new Set<string>();
  for (const f of Array.isArray(s.fields) ? s.fields : []) {
    const r = f as Record<string, unknown>;
    const node = str(r.node, 120);
    const kind = KINDS.includes(r.kind as SlotKind) ? (r.kind as SlotKind) : null;
    if (!kind || !byId.has(node) || seen.has(node)) continue;
    seen.add(node);
    const slot: FieldSlot = { node, kind, label: str(r.label) || "Field" };
    if (r.maxChars != null) slot.maxChars = int(r.maxChars, 1, 5000, 200);
    if (r.multiline) slot.multiline = true;
    fields.push(slot);
  }
  const groups: GroupSlot[] = [];
  const gIds = new Set<string>();
  for (const g of Array.isArray(s.groups) ? s.groups : []) {
    const r = g as Record<string, unknown>;
    const id = str(r.id, 120);
    if (!id || gIds.has(id) || /@/.test(id)) continue;
    const containers = (Array.isArray(r.containers) ? r.containers : [])
      .map((c) => {
        const cr = c as Record<string, unknown>;
        const node = byId.get(str(cr.node, 120));
        const items = (Array.isArray(cr.items) ? cr.items : []).map((i) => Number(i)).filter((i) => Number.isInteger(i) && node?.children?.[i]);
        return node && items.length ? { node: node.id, items } : null;
      })
      .filter((c): c is { node: string; items: number[] } => !!c);
    if (!containers.length) continue;
    const n = Math.min(...containers.map((c) => c.items.length));
    gIds.add(id);
    const min = int(r.min, 0, 24, 1);
    groups.push({
      id,
      label: str(r.label) || "Items",
      itemLabel: str(r.itemLabel, 40) || "Item",
      containers: containers.map((c) => ({ node: c.node, items: c.items.slice(0, n) })),
      min,
      max: int(r.max, Math.max(1, min), 24, Math.max(min, n)),
    });
  }
  const backgrounds = (Array.isArray(s.backgrounds) ? s.backgrounds : [])
    .map((b) => {
      const r = b as Record<string, unknown>;
      const node = str(r.node, 120);
      if (!byId.has(node)) return null;
      const options = (Array.isArray(r.options) ? r.options : [])
        .map((o) => ({ label: str((o as Record<string, unknown>).label), value: str((o as Record<string, unknown>).value, 200) }))
        .filter((o) => o.value && !/[;{}<>]/.test(o.value));
      return { node, label: str(r.label) || "Background", options };
    })
    .filter((b): b is NonNullable<typeof b> => !!b);
  const ids = new Set(ANIMATION_PRESETS.map((p) => p.id));
  const animations = (Array.isArray(s.animations) ? s.animations : []).filter((a): a is string => typeof a === "string" && ids.has(a));
  return { fields, groups, backgrounds, animations, brandMotions: !!s.brandMotions };
}

/** A compact outline of the scene for Claude: ids, tags, names and short text. */
export function sceneOutline(scene: Scene): string {
  const lines: string[] = [];
  walk(scene.root, (n, _p, depth) => {
    const bits = [n.tag, n.part ? `part=${n.part}` : "", n.behavior ? `behavior=${n.behavior.type}` : "", n.brand ? `brand=${n.brand.element}` : "", n.name ? `"${n.name}"` : ""];
    const text = n.text?.trim() ? ` · ${JSON.stringify(n.text.trim().slice(0, 60))}` : "";
    lines.push(`${"  ".repeat(depth)}#${n.id} ${bits.filter(Boolean).join(" ")}${text}${n.children?.length ? ` [${n.children.length} children]` : ""}`);
  });
  return lines.join("\n");
}
