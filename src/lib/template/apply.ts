import { brandElement } from "../brand/elements";
import { motionsFor } from "../brand/motions";
import { nodeClass, walk } from "../scene/compile";
import type { Scene, SceneNode } from "../scene/types";
import { applyAnimation } from "./presets";
import { fieldKey, type FieldSlot, type FieldValue, type FillContent, type GroupItem, type GroupSlot, type IconValue, type ImageValue, type LinkValue, type TemplateSlots, type TemplateVersion } from "./types";

/** Where an element on screen came from: its template node and its content key. */
export interface OutputRef {
  node: string;
  path: string;
}

export interface Applied {
  scene: Scene;
  /** Output node id -> template node and content key, for click-to-edit. */
  refs: Record<string, OutputRef>;
}

/** The content key for a template node, inside a repeatable item when itemKey is set. */
export const pathFor = (node: string, itemKey?: string) => (itemKey ? `${node}@${itemKey}` : node);
const groupPath = (groupId: string, itemKey?: string) => (itemKey ? `${groupId}@${itemKey}` : groupId);

/** The template's own items, as a group starts before anyone changes it. */
export const originalItems = (g: GroupSlot): GroupItem[] => (g.containers[0]?.items ?? []).map((_, i) => ({ key: `o${i}`, src: i }));

export function itemsFor(content: FillContent, g: GroupSlot, outerKey?: string): GroupItem[] {
  return content.groups[groupPath(g.id, outerKey)] ?? originalItems(g);
}

export function setItems(content: FillContent, g: GroupSlot, items: GroupItem[], outerKey?: string): FillContent {
  return { ...content, groups: { ...content.groups, [groupPath(g.id, outerKey)]: items } };
}

const BG_KEYS = /^(background|background-color|backgroundColor|background-image|backgroundImage)$/;

function setBackground(n: SceneNode, value: string) {
  const strip = (p?: Record<string, string>) => (p ? Object.fromEntries(Object.entries(p).filter(([k]) => !BG_KEYS.test(k))) : p);
  const style = { ...(n.style ?? {}) };
  style.base = { ...strip(style.base), background: value };
  if (style.responsive) style.responsive = Object.fromEntries(Object.entries(style.responsive).map(([w, p]) => [w, strip(p) ?? {}]));
  n.style = style;
}

const isLeaf = (n: SceneNode) => !n.children?.length;

function setField(n: SceneNode, slot: FieldSlot, value: FieldValue) {
  if (slot.attr) {
    if (typeof value === "string") n.attrs = { ...(n.attrs ?? {}), [slot.attr]: value };
    return;
  }
  if (slot.kind === "text" && typeof value === "string") {
    if (isLeaf(n)) n.text = value;
    return;
  }
  if (slot.kind === "image" && typeof value === "object" && "src" in value) {
    const v = value as ImageValue;
    const attrs = { ...(n.attrs ?? {}) };
    if (v.src) {
      attrs.src = v.src;
      delete attrs.srcset;
      delete attrs.sizes;
    }
    attrs.alt = v.alt ?? "";
    n.attrs = attrs;
    return;
  }
  if (slot.kind === "icon" && typeof value === "object" && "svg" in value) {
    const v = value as IconValue;
    if (n.tag === "svg" && v.svg.trim().startsWith("<svg")) n.svg = v.svg;
    return;
  }
  if (slot.kind === "link" && typeof value === "object" && "href" in value) {
    const v = value as LinkValue;
    const attrs = { ...(n.attrs ?? {}) };
    if (v.href) {
      if (n.tag === "button" && !n.part) {
        n.tag = "a";
        delete attrs.type;
      }
      attrs.href = v.href;
    }
    if (v.newTab) {
      attrs.target = "_blank";
      attrs.rel = "noopener";
    } else {
      delete attrs.target;
      delete attrs.rel;
    }
    n.attrs = attrs;
    if (v.text != null && isLeaf(n)) n.text = v.text;
  }
}

/**
 * Builds the scene a person sees: the template's locked design with their content,
 * repeatable items, backgrounds and motion choices applied. Copied items get new ids
 * but keep the original's class, so the design's own CSS still styles them.
 */
export function applyContent(tv: Pick<TemplateVersion, "scene" | "slots">, content: FillContent): Applied {
  const { slots } = tv;
  const fields = new Map<string, FieldSlot[]>();
  for (const f of slots.fields) fields.set(f.node, [...(fields.get(f.node) ?? []), f]);
  const backgrounds = new Set(slots.backgrounds.map((b) => b.node));
  const containerOf = new Map<string, { group: GroupSlot; index: number }>();
  slots.groups.forEach((g) => g.containers.forEach((c, index) => containerOf.set(c.node, { group: g, index })));
  const refs: Record<string, OutputRef> = {};
  // HTML ids inside repeatable items: copies get the same suffix on ids and on references to them
  // (aria-controls, for, #anchors), so a copied tab still points at its own copied panel.
  const itemHtmlIds = new Set<string>();
  const byId = new Map<string, SceneNode>();
  walk(tv.scene.root, (n) => byId.set(n.id, n));
  for (const g of slots.groups)
    for (const c of g.containers)
      for (const i of c.items) {
        const child = byId.get(c.node)?.children?.[i];
        if (child) walk(child, (d) => {
          if (d.attrs?.id) itemHtmlIds.add(d.attrs.id);
        });
      }
  const REF_ATTRS = ["aria-controls", "aria-labelledby", "aria-describedby", "for", "data-target", "data-panel"];

  const build = (n: SceneNode, itemKey: string | undefined, suffix: string): SceneNode => {
    const out: SceneNode = { ...structuredClone({ ...n, children: undefined }) };
    if (suffix) {
      out.id = `${n.id}${suffix}`;
      const attrs = { ...(out.attrs ?? {}) };
      attrs.class = [attrs.class, nodeClass(n.id)].filter(Boolean).join(" ");
      if (attrs.id && itemHtmlIds.has(attrs.id)) attrs.id = `${attrs.id}${suffix}`;
      for (const k of REF_ATTRS) if (attrs[k]) attrs[k] = attrs[k].split(/\s+/).map((v) => (itemHtmlIds.has(v) ? `${v}${suffix}` : v)).join(" ");
      if (attrs.href?.startsWith("#") && itemHtmlIds.has(attrs.href.slice(1))) attrs.href = `${attrs.href}${suffix}`;
      out.attrs = attrs;
    }
    const path = pathFor(n.id, itemKey);
    refs[out.id] = { node: n.id, path };
    for (const slot of fields.get(n.id) ?? []) {
      const value = content.values[pathFor(fieldKey(slot), itemKey)];
      if (value !== undefined) setField(out, slot, value);
    }
    if (backgrounds.has(n.id) && content.backgrounds[path]) setBackground(out, content.backgrounds[path]);
    const motion = content.brandMotions[path];
    if (out.brand && motion && slots.brandMotions && motionsFor(out.brand.element).some((m) => m.id === motion)) out.brand = { ...out.brand, motion };
    if (!n.children) return out;

    const cont = containerOf.get(n.id);
    if (!cont) {
      out.children = n.children.map((c) => build(c, itemKey, suffix));
      return out;
    }
    const spec = cont.group.containers[cont.index];
    const itemIdx = new Set(spec.items);
    const tmplItems = spec.items.map((i) => n.children![i]).filter(Boolean);
    const items = itemsFor(content, cont.group, itemKey);
    const built = items
      .filter((it) => tmplItems[it.src])
      .map((it) => {
        const key = itemKey ? `${itemKey}.${it.key}` : it.key;
        const own = it.key === `o${it.src}` ? "" : `--${it.key}`;
        return build(tmplItems[it.src], key, suffix + own);
      });
    const children: SceneNode[] = [];
    let placed = false;
    n.children.forEach((c, i) => {
      if (!itemIdx.has(i)) children.push(build(c, itemKey, suffix));
      else if (!placed) {
        children.push(...built);
        placed = true;
      }
    });
    if (!placed) children.push(...built);
    out.children = children;
    return out;
  };

  let scene: Scene = { ...tv.scene, root: build(tv.scene.root, undefined, "") };
  if (content.animation && slots.animations.includes(content.animation)) {
    scene = applyAnimation(scene, content.animation, slots.groups.map((g) => g.containers[0]?.node).filter(Boolean));
  }
  return { scene, refs };
}

/** The template's current value of a field, used as the starting value in the form. */
export function templateValue(scene: Scene, slot: FieldSlot): FieldValue {
  let node: SceneNode | null = null;
  walk(scene.root, (n) => {
    if (n.id === slot.node) node = n;
  });
  const n = node as SceneNode | null;
  if (!n) return slot.kind === "image" ? { src: "", alt: "" } : slot.kind === "link" ? { href: "" } : slot.kind === "icon" ? { svg: "" } : "";
  if (slot.attr) return n.attrs?.[slot.attr] ?? "";
  switch (slot.kind) {
    case "text":
      return n.text ?? "";
    case "image":
      return { src: n.attrs?.src ?? "", alt: n.attrs?.alt ?? "" };
    case "icon":
      return { svg: n.svg ?? "" };
    case "link":
      return { href: n.attrs?.href ?? "", text: isLeaf(n) ? (n.text ?? "") : undefined, newTab: n.attrs?.target === "_blank" };
  }
}

/** Which repeatable item (if any) each template node belongs to; the innermost group wins. */
export function groupMembership(scene: Scene, slots: TemplateSlots): Map<string, { group: GroupSlot; item: number }> {
  const containerOf = new Map<string, { group: GroupSlot; items: number[] }>();
  for (const g of slots.groups) for (const c of g.containers) containerOf.set(c.node, { group: g, items: c.items });
  const out = new Map<string, { group: GroupSlot; item: number }>();
  const visit = (n: SceneNode, ctx: { group: GroupSlot; item: number } | null) => {
    if (ctx) out.set(n.id, ctx);
    const cont = containerOf.get(n.id);
    n.children?.forEach((c, i) => {
      const ord = cont ? cont.items.indexOf(i) : -1;
      visit(c, ord >= 0 ? { group: cont!.group, item: ord } : ctx);
    });
  };
  visit(scene.root, null);
  return out;
}

/** A short random key for a new repeatable item. */
export const newItemKey = () => `n${Math.random().toString(36).slice(2, 7)}`;

/**
 * Moves content onto a newer template version: values for elements that still exist carry
 * over; items are clamped to the new limits. Returns how many values were left behind.
 */
export function carryOver(content: FillContent, next: TemplateSlots): { content: FillContent; dropped: number } {
  const fieldIds = new Set(next.fields.map(fieldKey));
  const groups = new Map(next.groups.map((g) => [g.id, g]));
  const bgs = new Map(next.backgrounds.map((b) => [b.node, b]));
  let dropped = 0;
  const values: FillContent["values"] = {};
  for (const [k, v] of Object.entries(content.values)) {
    if (fieldIds.has(k.split("@")[0])) values[k] = v;
    else dropped++;
  }
  const outGroups: FillContent["groups"] = {};
  for (const [k, items] of Object.entries(content.groups)) {
    const g = groups.get(k.split("@")[0]);
    if (!g) {
      dropped++;
      continue;
    }
    const n = g.containers[0]?.items.length ?? 0;
    const kept = items.filter((it) => it.src < n).slice(0, g.max);
    if (kept.length !== items.length) dropped += items.length - kept.length;
    outGroups[k] = kept;
  }
  const backgrounds: FillContent["backgrounds"] = {};
  for (const [k, v] of Object.entries(content.backgrounds)) {
    if (bgs.get(k.split("@")[0])?.options.some((o) => o.value === v)) backgrounds[k] = v;
    else dropped++;
  }
  const animation = content.animation && next.animations.includes(content.animation) ? content.animation : undefined;
  return { content: { values, groups: outGroups, backgrounds, animation, brandMotions: next.brandMotions ? content.brandMotions : {} }, dropped };
}

/** Brand element nodes in the template, for the motion picker. */
export function brandNodes(scene: Scene): SceneNode[] {
  const out: SceneNode[] = [];
  walk(scene.root, (n) => {
    if (n.brand && brandElement(n.brand.element)) out.push(n);
  });
  return out;
}
