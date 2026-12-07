import { walk } from "../scene/compile";
import type { Scene, SceneNode } from "../scene/types";

/**
 * Entrance animation styles people can pick for a template. They only tune the
 * section's reveal motion (scroll-in), never its layout. "default" keeps the design's own.
 */
export interface AnimationPreset {
  id: string;
  label: string;
  description: string;
  /** Reveal options: distance in px, stagger in ms. */
  distance?: string;
  stagger?: string;
  /** Start state for revealed items, replacing the default slide up. */
  from?: string;
}

export const ANIMATION_PRESETS: AnimationPreset[] = [
  { id: "default", label: "As designed", description: "The motion the designer chose." },
  { id: "none", label: "No motion", description: "Everything is visible straight away." },
  { id: "fade-up", label: "Fade up", description: "Items rise gently into place.", distance: "24", stagger: "70" },
  { id: "fade", label: "Fade", description: "Items fade in where they are.", distance: "0", stagger: "60" },
  { id: "cascade", label: "Cascade", description: "A slower, bigger rise, one item after another.", distance: "48", stagger: "140" },
  { id: "slide", label: "Slide in", description: "Items slide in from the left.", stagger: "80", from: "translateX(-32px)" },
  { id: "zoom", label: "Zoom", description: "Items grow slightly into place.", stagger: "70", from: "scale(.94)" },
];

export const animationPreset = (id: string | undefined) => ANIMATION_PRESETS.find((p) => p.id === id);

/**
 * Applies an animation preset to a scene. If the design has no reveal motion, the
 * preset is added to the repeatable groups' containers (or the whole section).
 */
export function applyAnimation(scene: Scene, presetId: string | undefined, groupContainers: string[]): Scene {
  const preset = animationPreset(presetId);
  if (!preset || preset.id === "default") return scene;
  const out = structuredClone(scene);
  if (preset.id === "none") {
    walk(out.root, (n) => {
      if (n.behavior?.type === "reveal") delete n.behavior;
    });
    return out;
  }
  const reveals: SceneNode[] = [];
  walk(out.root, (n) => {
    if (n.behavior?.type === "reveal") reveals.push(n);
  });
  if (!reveals.length) {
    const wanted = new Set(groupContainers);
    walk(out.root, (n) => {
      if (wanted.has(n.id) && !n.behavior && !n.part) {
        n.behavior = { type: "reveal" };
        reveals.push(n);
      }
    });
    if (!reveals.length && !out.root.behavior) {
      out.root.behavior = { type: "reveal" };
      reveals.push(out.root);
    }
  }
  for (const n of reveals) {
    const options = { ...(n.behavior!.options ?? {}) };
    if (preset.distance != null) options.distance = preset.distance;
    if (preset.stagger != null) options.stagger = preset.stagger;
    n.behavior = { type: "reveal", options };
  }
  if (preset.from) {
    const rule = `#${out.root.id}.is-enhanced [data-sg-reveal]{transform:${preset.from}}`;
    out.customCss = [out.customCss ?? "", rule].filter(Boolean).join("\n");
  }
  return out;
}
