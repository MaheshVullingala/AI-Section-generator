import { brandGradients } from "../brand/colors";
import { walk } from "../scene/compile";
import type { Scene, SceneNode } from "../scene/types";
import type { DesignSystem } from "../types";
import { ANIMATION_PRESETS } from "./presets";
import { fieldKey, type BackgroundOption, type FieldSlot, type GroupSlot, type SlotKind, type TemplateSlots } from "./types";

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
const CONTROL_LABEL = /\b(prev|previous|next|back|forward|play|pause|stop|close|scroll)\b/i;
/** A script control such as a previous/next arrow: a plain button with a direction or a control label. */
const isControl = (n: SceneNode) =>
  n.tag === "button" && !n.attrs?.href && (n.attrs?.["data-dir"] !== undefined || CONTROL_LABEL.test(n.attrs?.["aria-label"] ?? ""));

const ATTR_OK = /^(data-[a-z0-9-]+|title|aria-label)$/;
const ATTR_LABEL: Record<string, string> = { title: "Tooltip", "aria-label": "Screen reader label", "data-text": "Description", "data-role": "Category", "data-desc": "Description" };

/** Human text kept in attributes (shown by a script on hover, or as a tooltip): words, not ids, numbers or links. */
function attrFields(n: SceneNode): FieldSlot[] {
  const out: FieldSlot[] = [];
  // What the text changes to when a toggle is switched on, such as the yearly price.
  const alt = n.attrs?.["data-alt"]?.trim();
  if (alt && isLeaf(n) && n.tag !== "img") out.push({ node: n.id, kind: "text", attr: "data-alt", label: "Text when switched on", maxChars: maxCharsFor(alt), ...(alt.length > 60 ? { multiline: true } : {}) });
  for (const [k, v] of Object.entries(n.attrs ?? {})) {
    if (!ATTR_OK.test(k) || k === "data-sg-id" || /^data-(count|tags|filter|target|panel|alt)$/.test(k)) continue;
    const t = v.trim();
    if (t.length < 3 || !/[a-z]{3}/i.test(t) || !/\s/.test(t) && t.length < 12 || /^(https?:|\/|#|\{|\[)/.test(t)) continue;
    if (k === "aria-label" && n.children?.length) continue;
    const name = ATTR_LABEL[k] ?? k.replace(/^data-/, "").replace(/-/g, " ").replace(/^\w/, (c) => c.toUpperCase());
    out.push({ node: n.id, kind: "text", attr: k, label: name, maxChars: maxCharsFor(t), ...(t.length > 60 ? { multiline: true } : {}) });
  }
  return out;
}

/** Editable elements of a scene: text, images, icons and links. */
function proposeFields(scene: Scene): FieldSlot[] {
  const fields: FieldSlot[] = [];
  walk(scene.root, (n) => {
    if (n.brand) return;
    fields.push(...attrFields(n));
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
    // Previous/next, play/pause and similar script controls are not content.
    if (best.some((i) => isControl(n.children![i]))) return;
    const first = n.children[best[0]];
    const itemLabel = first.name?.replace(/\s*\d+$/, "").slice(0, 40) || TEXT_LABEL[first.tag] || (first.tag === "a" || first.tag === "button" ? "Button" : "Item");
    groups.push({ id: `g-${n.id}`, label: n.name || `${itemLabel}s`, itemLabel, containers: [{ node: n.id, items: best }], ...limits(best.length, 1) });
  });
  return pairDecorative(scene, pairByAria(scene, groups), hasContent);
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

/**
 * Decoration that mirrors a list, such as progress dots under a row of hexagons, has to
 * grow with it or a script indexing both falls over. A nearby run of exactly as many
 * look-alike, content-free siblings joins the group.
 */
function pairDecorative(scene: Scene, groups: GroupSlot[], hasContent: (n: SceneNode) => boolean): GroupSlot[] {
  const parents = new Map<string, SceneNode>();
  const byId = new Map<string, SceneNode>();
  walk(scene.root, (n, p) => {
    byId.set(n.id, n);
    if (p) parents.set(n.id, p);
  });
  const used = new Set(groups.flatMap((g) => g.containers.map((c) => c.node)));
  const ancestors = (id: string, depth: number) => {
    const out: string[] = [];
    let cur = parents.get(id);
    while (cur && out.length < depth) {
      out.push(cur.id);
      cur = parents.get(cur.id);
    }
    return out;
  };
  const inside = (id: string, g: GroupSlot) =>
    g.containers.some((c) => c.items.some((i) => {
      const child = byId.get(c.node)?.children?.[i];
      let hit = false;
      if (child) walk(child, (d) => {
        if (d.id === id) hit = true;
      });
      return hit;
    }));
  return groups.map((g) => {
    const n = g.containers[0].items.length;
    if (n < 2) return g;
    const near = new Set(ancestors(g.containers[0].node, 2));
    const extra: { node: string; items: number[] }[] = [];
    walk(scene.root, (d) => {
      if (used.has(d.id) || !d.children || d.children.length < n || inside(d.id, g)) return;
      if (!ancestors(d.id, 2).some((a) => near.has(a))) return;
      const bySig = new Map<string, number[]>();
      d.children.forEach((c, i) => bySig.set(signature(c), [...(bySig.get(signature(c)) ?? []), i]));
      const run = [...bySig.values()].find((idx) => idx.length === n && idx.every((i) => !hasContent(d.children![i])));
      if (run) {
        used.add(d.id);
        extra.push({ node: d.id, items: run });
      }
    });
    return extra.length ? { ...g, containers: [...g.containers, ...extra] } : g;
  });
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
    const attr = typeof r.attr === "string" && ATTR_OK.test(r.attr) ? r.attr : undefined;
    const key = fieldKey({ node, attr });
    if (!kind || !byId.has(node) || seen.has(key) || (attr && kind !== "text")) continue;
    seen.add(key);
    const slot: FieldSlot = { node, kind, label: str(r.label) || "Field", ...(attr ? { attr } : {}) };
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
    const attrs = Object.entries(n.attrs ?? {}).filter(([k]) => ATTR_OK.test(k)).map(([k, v]) => ` ${k}=${JSON.stringify(v.slice(0, 40))}`).join("");
    lines.push(`${"  ".repeat(depth)}#${n.id} ${bits.filter(Boolean).join(" ")}${attrs}${text}${n.children?.length ? ` [${n.children.length} children]` : ""}`);
  });
  return lines.join("\n");
}
