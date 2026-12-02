import { BRAND_ELEMENTS, brandElement, type BrandElement } from "./elements";

export type MotionTrigger = "scroll" | "loop" | "hover" | "none";

export interface BrandMotion {
  id: string;
  /** Letter used in the previews Mahesh approved (A to F). */
  letter: string;
  label: string;
  trigger: MotionTrigger;
  description: string;
  /** Where it fits, as guidance for Claude. */
  bestFor: string;
}

export const BRAND_MOTIONS: BrandMotion[] = [
  {
    id: "draw-tint",
    letter: "A",
    label: "Draw & tint",
    trigger: "scroll",
    description: "Edges draw in like a blueprint, one part after another, then faces fill with a light grey and blue tint. Plays once on scroll.",
    bestFor: "Hero openers and section intros next to the heading.",
  },
  {
    id: "stack-build",
    letter: "B",
    label: "Stack build",
    trigger: "scroll",
    description: "Parts drop in and settle onto each other with a small bounce. Plays once on scroll.",
    bestFor: "Building-blocks or platform stories, benefit sections.",
  },
  {
    id: "idle-signal",
    letter: "C",
    label: "Idle signal",
    trigger: "loop",
    description: "Parts float out of sync while a brand-gradient pulse runs around each outline. Quiet loop that pauses off screen.",
    bestFor: "Backgrounds behind text and small accents in CTA blocks. The only motion allowed behind copy.",
  },
  {
    id: "exploded",
    letter: "D",
    label: "Exploded view",
    trigger: "scroll",
    description: "Parts start pulled apart like an exploded assembly drawing, slide together and lock, with a red marker on each joint. Plays once on scroll.",
    bestFor: "Platform or product heroes, architecture stories.",
  },
  {
    id: "solidify-hover",
    letter: "E",
    label: "Solidify on hover",
    trigger: "hover",
    description: "Wireframe at rest; on hover (of the part, or of the link or button it sits in) the part lifts and turns solid blue, navy and grey.",
    bestFor: "Clickable cards, feature pickers, CTA blocks.",
  },
  {
    id: "scan-reveal",
    letter: "F",
    label: "Scan reveal",
    trigger: "scroll",
    description: "A red-orange scan line sweeps top to bottom revealing the graphic, and side faces flash the brand gradient. Plays once on scroll.",
    bestFor: "Section intros and transitions between sections.",
  },
  {
    id: "none",
    letter: "–",
    label: "No motion",
    trigger: "none",
    description: "Static line art.",
    bestFor: "Dense layouts or when another animation is already in view.",
  },
];

export function brandMotion(id: string | undefined): BrandMotion | undefined {
  return BRAND_MOTIONS.find((m) => m.id === id);
}

/** The element's SVG, with a gradient whose id is unique to this placement. */
export function brandSvg(el: BrandElement, uniqueId: string): string {
  const g = `${uniqueId.replace(/[^a-zA-Z0-9_-]/g, "-")}-grad`;
  const [, , w, h] = el.viewBox.split(/\s+/).map(Number);
  return (
    `<svg viewBox="${el.viewBox}" aria-hidden="true" focusable="false" style="--bc-grad:url(#${g})">` +
    `<defs><linearGradient id="${g}" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${w || 100}" y2="${h || 100}">` +
    `<stop offset="0" stop-color="${el.colors.gradientFrom}"/><stop offset="1" stop-color="${el.colors.gradientTo}"/></linearGradient></defs>` +
    el.markup +
    `</svg>`
  );
}

/**
 * CSS for the brand elements and motions a section uses, scoped to its root class.
 * The resting (un-animated) state is always the finished graphic, so reduced motion,
 * the editor and no-JS pages show it complete. Start states apply only once the
 * runtime has enhanced the section and before the motion plays.
 */
export function brandCss(r: string, elements: Set<string>, motions: Set<string>): string {
  if (!elements.size) return "";
  const k = `${r}-b`;
  const B = `.${r} [data-sg-brand]`;
  const pre = (m: string) => `.${r}.is-enhanced [data-sg-motion="${m}"]:not(.is-played)`;
  const rules: string[] = [
    `${B}{position:relative;display:block;width:180px;max-width:100%}`,
    `${B}>svg{display:block;width:100%;height:auto;overflow:visible}`,
    `${B} .be{fill:none;stroke:var(--bc-line);stroke-width:1.2;stroke-linejoin:round;vector-effect:non-scaling-stroke}`,
    `${B} .bf{stroke:none;opacity:0}`,
    `${B} .br,${B} .bpin{display:none}`,
    `${B} .bp{transform-box:fill-box;transform-origin:50% 100%}`,
  ];
  for (const id of elements) {
    const el = brandElement(id);
    if (!el) continue;
    const c = el.colors;
    rules.push(
      `.${r} [data-sg-brand="${id}"]{--bc-line:${c.line};--bc-grey:${c.grey};--bc-blue:${c.blue};--bc-navy:${c.navy};--bc-red:${c.red};--bc-tint-l:${c.tintLeft};--bc-tint-r:${c.tintRight};--bc-g1:${c.gradientFrom};--bc-g2:${c.gradientTo}}`,
    );
  }
  const S = (m: string) => `.${r} [data-sg-motion="${m}"]`;
  const H = `[data-sg-motion="solidify-hover"]`;
  const by: Record<string, string[]> = {
    "draw-tint": [
      `${S("draw-tint")} .bf{opacity:1}`,
      `${S("draw-tint")} .bf-t{fill:var(--bc-grey)}`,
      `${S("draw-tint")} .bf-l{fill:var(--bc-tint-l)}`,
      `${S("draw-tint")} .bf-r{fill:var(--bc-tint-r)}`,
      `${S("draw-tint")} .be{stroke-dasharray:1}`,
      `${pre("draw-tint")} .be{stroke-dashoffset:1}`,
      `${pre("draw-tint")} .bf{opacity:0}`,
      `${S("draw-tint")}.is-played .be{animation:${k}-draw 1s cubic-bezier(.6,0,.3,1) both;animation-delay:calc(var(--i,0) * .35s)}`,
      `${S("draw-tint")}.is-played .bf{animation:${k}-fade .6s ease both;animation-delay:calc(var(--i,0) * .35s + .8s)}`,
      `@keyframes ${k}-draw{from{stroke-dashoffset:1}to{stroke-dashoffset:0}}`,
      `@keyframes ${k}-fade{from{opacity:0}to{opacity:1}}`,
    ],
    "stack-build": [
      `${S("stack-build")} .bf-t{fill:var(--bc-grey);opacity:1}`,
      `${S("stack-build")} .bf-r{fill:var(--bc-grad);opacity:.18}`,
      `${pre("stack-build")} .bp{opacity:0}`,
      `${S("stack-build")}.is-played .bp{animation:${k}-drop .7s cubic-bezier(.3,1.4,.5,1) both;animation-delay:calc(var(--i,0) * .28s)}`,
      `@keyframes ${k}-drop{0%{transform:translateY(-60px);opacity:0}60%{opacity:1}100%{transform:none;opacity:1}}`,
    ],
    "idle-signal": [
      `${S("idle-signal")} .bp{animation:${k}-float 5s ease-in-out infinite;animation-delay:calc(var(--i,0) * -1.6s)}`,
      `${S("idle-signal")} .br{display:block;fill:none;stroke:var(--bc-grad);stroke-width:2.2;stroke-linecap:square;stroke-dasharray:.12 .88;vector-effect:non-scaling-stroke;animation:${k}-run 4.8s linear infinite;animation-delay:calc(var(--i,0) * -1.6s)}`,
      `${S("idle-signal")} .bf-t{fill:var(--bc-blue);animation:${k}-blink 4.8s ease-in-out infinite;animation-delay:calc(var(--i,0) * 1.6s)}`,
      `${S("idle-signal")}.is-paused *{animation-play-state:paused}`,
      `@keyframes ${k}-float{0%,100%{transform:translateY(0)}50%{transform:translateY(-6px)}}`,
      `@keyframes ${k}-run{from{stroke-dashoffset:1}to{stroke-dashoffset:0}}`,
      `@keyframes ${k}-blink{0%,70%,100%{opacity:0}80%{opacity:.14}}`,
      `@media (prefers-reduced-motion:reduce){${S("idle-signal")} .br{display:none}}`,
    ],
    exploded: [
      `${S("exploded")} .bf-t{fill:var(--bc-grey);opacity:1}`,
      `${S("exploded")} .bpin{display:block;fill:var(--bc-red);transform-box:fill-box;transform-origin:center}`,
      `${pre("exploded")} .bp{transform:translate(var(--dx,0px),var(--dy,0px));opacity:.25}`,
      `${pre("exploded")} .bpin{opacity:0}`,
      `${S("exploded")}.is-played .bp{animation:${k}-lock .9s cubic-bezier(.7,0,.2,1) both;animation-delay:.15s}`,
      `${S("exploded")}.is-played .bpin{animation:${k}-pin .9s ease both;animation-delay:1s}`,
      `@keyframes ${k}-lock{0%{transform:translate(var(--dx,0px),var(--dy,0px));opacity:.25}100%{transform:none;opacity:1}}`,
      `@keyframes ${k}-pin{0%{opacity:0;transform:scale(.2)}30%{opacity:1;transform:scale(1.6)}100%{opacity:1;transform:scale(1)}}`,
    ],
    "solidify-hover": [
      `${S("solidify-hover")} .bp{transition:transform .35s cubic-bezier(.3,1.5,.5,1)}`,
      `${S("solidify-hover")} .bf{transition:opacity .3s ease}`,
      `${S("solidify-hover")} .be{transition:stroke .3s ease}`,
      `${S("solidify-hover")} .bf-t{fill:var(--bc-grey)}`,
      `${S("solidify-hover")} .bf-l{fill:var(--bc-blue)}`,
      `${S("solidify-hover")} .bf-r{fill:var(--bc-navy)}`,
      // a part on its own hover, or every part when the link/button/card around it is hovered or focused
      `@media (hover:hover){${S("solidify-hover")} .bp:hover{transform:translateY(-10px)}${S("solidify-hover")} .bp:hover .bf{opacity:1}${S("solidify-hover")} .bp:hover .be{stroke:#fff}}`,
      `@media (hover:hover){.${r} :is(a,button,[data-sg-hover-group]):hover ${H} .bf{opacity:1}.${r} :is(a,button,[data-sg-hover-group]):hover ${H} .be{stroke:#fff}}`,
      `.${r} :is(a,button,[data-sg-hover-group]):focus-visible ${H} .bf{opacity:1}`,
      `.${r} :is(a,button,[data-sg-hover-group]):focus-visible ${H} .be{stroke:#fff}`,
    ],
    "scan-reveal": [
      `${S("scan-reveal")} .bf-t{fill:var(--bc-grey);opacity:1}`,
      `${S("scan-reveal")} .bf-r{fill:var(--bc-grad);opacity:.14}`,
      `${S("scan-reveal")}::after{content:"";position:absolute;left:-8%;right:-8%;top:0;height:2px;background:linear-gradient(90deg,transparent,var(--bc-g1) 20%,var(--bc-g2) 80%,transparent);opacity:0;pointer-events:none}`,
      `${pre("scan-reveal")}>svg{clip-path:inset(0 0 100% 0)}`,
      `${S("scan-reveal")}.is-played>svg{animation:${k}-wipe 1.6s linear both}`,
      `${S("scan-reveal")}.is-played::after{animation:${k}-beam 1.6s linear both}`,
      `${S("scan-reveal")}.is-played .bf-r{animation:${k}-flash 1.4s ease both;animation-delay:var(--yd,0s)}`,
      `@keyframes ${k}-wipe{from{clip-path:inset(0 0 100% 0)}to{clip-path:inset(0 0 0 0)}}`,
      `@keyframes ${k}-beam{0%{top:0;opacity:1}95%{opacity:1}100%{top:100%;opacity:0}}`,
      `@keyframes ${k}-flash{0%{opacity:0}20%{opacity:.55}100%{opacity:.14}}`,
      `@media (prefers-reduced-motion:reduce){${S("scan-reveal")}::after{display:none}}`,
    ],
  };
  for (const m of motions) rules.push(...(by[m] ?? []));
  return rules.join("\n");
}

/** Compact catalog for Claude's system prompt. */
export function brandCatalogForPrompt(): string {
  const els = BRAND_ELEMENTS.map((e) => `- "${e.id}" (${e.name}): ${e.description} Best for: ${e.bestFor}`).join("\n");
  const ms = BRAND_MOTIONS.map((m) => `- "${m.id}" (${m.label}, ${m.trigger === "none" ? "static" : m.trigger === "scroll" ? "plays once on scroll" : m.trigger}): ${m.description} Fits: ${m.bestFor}`).join("\n");
  return `Elements:\n${els}\nMotions:\n${ms}`;
}
