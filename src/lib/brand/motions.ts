import { BRAND_ELEMENTS, brandElement, type BrandElement } from "./elements";

export type MotionTrigger = "scroll" | "loop" | "hover" | "pointer" | "scrub" | "none";

export interface BrandMotion {
  id: string;
  /** Letter used in the previews Mahesh approved (A to F for the cubes, A to I for the arrows). */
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
    id: "arrow-sweep",
    letter: "A",
    label: "Signal sweep",
    trigger: "loop",
    description: "A wave of brightness travels across the arrows from left to right, like a signal passing through a circuit. Quiet loop.",
    bestFor: "Backgrounds behind short copy and accents next to headings. Safe behind text.",
  },
  {
    id: "arrow-converge",
    letter: "B",
    label: "Converge",
    trigger: "scroll",
    description: "Each arrow slides in along the direction it points, left to right, and the field locks into its pattern. Plays once on scroll.",
    bestFor: "Openers next to a section heading.",
  },
  {
    id: "arrow-nudge",
    letter: "C",
    label: "Pulse nudge",
    trigger: "loop",
    description: "Arrows tap forward in their own direction at random moments, like clock pulses. Lively loop.",
    bestFor: "Small accents; not behind copy.",
  },
  {
    id: "arrow-scatter",
    letter: "D",
    label: "Scatter & settle",
    trigger: "scroll",
    description: "Arrows tumble in from scattered spots, spinning, and click into their grid. Plays once on scroll.",
    bestFor: "Hero visuals and 'how it works' intros.",
  },
  {
    id: "arrow-repel",
    letter: "E",
    label: "Repel on hover",
    trigger: "pointer",
    description: "Arrows drift away from the pointer (or a finger) and ease back.",
    bestFor: "Interactive accents in heroes or CTA blocks where people will move the mouse over it.",
  },
  {
    id: "arrow-ripple",
    letter: "F",
    label: "Ripple",
    trigger: "loop",
    description: "A pop spreads outward from the right-hand cluster, each arrow briefly growing as the wave reaches it.",
    bestFor: "Accents that suggest broadcasting or connectivity.",
  },
  {
    id: "arrow-scrub",
    letter: "G",
    label: "Scroll-scrubbed",
    trigger: "scrub",
    description: "The arrows assemble as the page scrolls and rewind when it scrolls back, so the reader controls the motion.",
    bestFor: "Long storytelling sections and section transitions.",
  },
  {
    id: "arrow-flow",
    letter: "H",
    label: "Flow to a CTA",
    trigger: "loop",
    description: "Arrows leave the field and travel along a circuit trace that exits on the right, leading the eye to whatever sits there.",
    bestFor: "Directly to the left of a CTA button or link.",
  },
  {
    id: "arrow-morph",
    letter: "I",
    label: "Morph into cubes",
    trigger: "loop",
    description: "The arrows fly to the corners of the cube cluster, the cubes draw in, hold, then break back into the field.",
    bestFor: "Hero visuals and brand moments that tie the arrow and cube graphics together.",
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

BRAND_MOTIONS.push(
  {
    id: "hex-bloom",
    letter: "A",
    label: "Honeycomb bloom",
    trigger: "scroll",
    description: "A faint honeycomb draws outward from the cube corner, each arrow spins onto its vertex, then the grid fades. Plays once on scroll.",
    bestFor: "Hero or section-intro entrances.",
  },
  {
    id: "hex-chain",
    letter: "B",
    label: "Chain reaction",
    trigger: "loop",
    description: "Every few seconds a random cell fires and a flip spreads to its neighbours, like a signal through logic.",
    bestFor: "Background accents and how-it-works sections.",
  },
  {
    id: "hex-flip",
    letter: "C",
    label: "Perspective flip",
    trigger: "loop",
    description: "The cubes flip between seen-from-above and seen-from-below, and the arrows reverse with them. Slow loop.",
    bestFor: "Decorative corners of heroes or quote bands.",
  },
  {
    id: "hex-route",
    letter: "D",
    label: "Circuit route",
    trigger: "loop",
    description: "A pulse leaves the left cube, routes along the honeycomb like a PCB trace lighting each arrow, and powers up the second cube.",
    bestFor: "Platform or flow sections, beside a CTA.",
  },
  {
    id: "hex-light",
    letter: "E",
    label: "Light source",
    trigger: "pointer",
    description: "The pointer is a lamp: cube faces turned toward it brighten and nearby arrows glow. Drifts on its own when idle.",
    bestFor: "Interactive heroes and feature panels.",
  },
  {
    id: "hex-rise",
    letter: "F",
    label: "Rise on scroll",
    trigger: "scrub",
    description: "The cubes extrude up from flat footprints as the page scrolls and the arrows lift in row by row.",
    bestFor: "Long scroll stories and section transitions.",
  },
);

export function brandMotion(id: string | undefined): BrandMotion | undefined {
  return BRAND_MOTIONS.find((m) => m.id === id);
}

/** The motions one element supports, in display order, ending with "No motion". */
export function motionsFor(elementId: string | undefined): BrandMotion[] {
  const el = brandElement(elementId);
  const ids = [...(el?.motions ?? []), "none"];
  return ids.map((id) => brandMotion(id)).filter((m): m is BrandMotion => !!m);
}

/** The motion to use for an element: the requested one if the element supports it, otherwise none. */
export function validMotion(elementId: string | undefined, motionId: string | undefined): string {
  return motionsFor(elementId).some((m) => m.id === motionId) ? (motionId as string) : "none";
}

/** The element's SVG, with a gradient whose id is unique to this placement. */
export function brandSvg(el: BrandElement, uniqueId: string): string {
  const g = `${uniqueId.replace(/[^a-zA-Z0-9_-]/g, "-")}-grad`;
  const [, , w, h] = el.viewBox.split(/\s+/).map(Number);
  const c = el.colors;
  // Stops read --bc-g1/--bc-g2 so a placement can swap the gradient for another brand colour.
  return (
    `<svg viewBox="${el.viewBox}" aria-hidden="true" focusable="false" style="--bc-grad:url(#${g});--bc-glow:url(#${g}-glow)">` +
    `<defs><linearGradient id="${g}" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${w || 100}" y2="${h || 100}">` +
    `<stop offset="0" stop-color="${c.gradientFrom}" style="stop-color:var(--bc-g1,${c.gradientFrom})"/><stop offset="1" stop-color="${c.gradientTo}" style="stop-color:var(--bc-g2,${c.gradientTo})"/></linearGradient>` +
    `<radialGradient id="${g}-glow"><stop offset="0" stop-color="${c.gradientFrom}" stop-opacity=".35" style="stop-color:var(--bc-g1,${c.gradientFrom})"/><stop offset="1" stop-color="${c.gradientFrom}" stop-opacity="0" style="stop-color:var(--bc-g1,${c.gradientFrom})"/></radialGradient></defs>` +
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
    `${B} .br,${B} .bpin,${B} .bt,${B} .bm,${B} .bc{display:none}`,
    `${B} .ba{transform-box:fill-box;transform-origin:center}`,
    `${B} .hyi,${B} .hcell,${B} .hroute,${B} .hpulse,${B} .hseed,${B} .hglow{display:none}`,
    `${B} .bp{transform-box:fill-box;transform-origin:50% 100%}`,
  ];
  for (const id of elements) {
    const el = brandElement(id);
    if (!el) continue;
    const c = el.colors;
    rules.push(
      `.${r} [data-sg-brand="${id}"]{--bc-line:${c.line};--bc-grey:${c.grey};--bc-blue:${c.blue};--bc-navy:${c.navy};--bc-red:${c.red};--bc-tint-l:${c.tintLeft};--bc-tint-r:${c.tintRight};--bc-g1:${c.gradientFrom};--bc-g2:${c.gradientTo};width:${el.defaultWidth}}`,
    );
    if (el.clip) rules.push(`.${r} [data-sg-brand="${id}"]>svg{overflow:hidden}`);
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
  const A = (m: string) => `${S(m)} .ba`;
  Object.assign(by, {
    "arrow-sweep": [
      `${A("arrow-sweep")}{animation:${k}-sweep 2.6s ease-in-out infinite;animation-delay:calc(var(--x,0) * 1.4s)}`,
      `${S("arrow-sweep")}.is-paused *{animation-play-state:paused}`,
      `@keyframes ${k}-sweep{0%,100%{opacity:.22}35%{opacity:1}60%{opacity:.22}}`,
    ],
    "arrow-converge": [
      `${pre("arrow-converge")} .ba{opacity:0}`,
      `${S("arrow-converge")}.is-played .ba{animation:${k}-converge .8s cubic-bezier(.2,.8,.2,1) both;animation-delay:calc(var(--x,0) * .9s)}`,
      `@keyframes ${k}-converge{from{opacity:0;transform:translateX(calc(var(--d,1) * -36px))}to{opacity:1;transform:none}}`,
    ],
    "arrow-nudge": [
      `${A("arrow-nudge")}{animation:${k}-nudge 2.2s cubic-bezier(.5,0,.2,1) infinite;animation-delay:calc(var(--r,0) * -2.2s)}`,
      `${S("arrow-nudge")}.is-paused *{animation-play-state:paused}`,
      `@keyframes ${k}-nudge{0%,70%,100%{transform:none;opacity:.55}80%{transform:translateX(calc(var(--d,1) * 5px));opacity:1}}`,
    ],
    "arrow-scatter": [
      `${pre("arrow-scatter")} .ba{opacity:0}`,
      `${S("arrow-scatter")}.is-played .ba{animation:${k}-settle 1.1s cubic-bezier(.2,.9,.25,1.15) both;animation-delay:calc(var(--r,0) * .5s)}`,
      `@keyframes ${k}-settle{from{opacity:0;transform:translate(var(--sx,0px),var(--sy,0px)) rotate(var(--rot,0deg)) scale(.4)}to{opacity:1;transform:none}}`,
    ],
    "arrow-repel": [`${A("arrow-repel")}{transform:translate(var(--px,0px),var(--py,0px));transition:transform .35s cubic-bezier(.2,.8,.2,1)}`],
    "arrow-ripple": [
      `${A("arrow-ripple")}{animation:${k}-ripple 3s ease-out infinite;animation-delay:calc(var(--dist,0) * 1.2s)}`,
      `${S("arrow-ripple")}.is-paused *{animation-play-state:paused}`,
      `@keyframes ${k}-ripple{0%,30%,100%{transform:none;opacity:.6}10%{transform:scale(1.45);opacity:1}}`,
    ],
    "arrow-scrub": [
      // --p (0..1) comes from the runtime's scroll listener; without it the field shows complete
      `${A("arrow-scrub")}{--pi:clamp(0, calc((var(--p, 1) - var(--x,0) * .55) / .45), 1);opacity:calc(.08 + var(--pi) * .92);transform:translateX(calc(var(--d,1) * -70px * (1 - var(--pi)))) rotate(calc((1 - var(--pi)) * var(--rot,0deg)))}`,
    ],
    "arrow-flow": [
      `${A("arrow-flow")}{opacity:.22}`,
      `${S("arrow-flow")} .bt{display:block;fill:none;stroke:var(--bc-line);stroke-width:1.4;stroke-dasharray:4 4;vector-effect:non-scaling-stroke}`,
      `${S("arrow-flow")} .bm{display:block;offset-rotate:auto;animation:${k}-travel 3.2s linear infinite}`,
      `${S("arrow-flow")}.is-paused *{animation-play-state:paused}`,
      `@keyframes ${k}-travel{0%{offset-distance:0%;opacity:0}8%{opacity:1}92%{opacity:1}100%{offset-distance:100%;opacity:0}}`,
      `@media (prefers-reduced-motion:reduce){${S("arrow-flow")} .bm{display:none}${A("arrow-flow")}{opacity:1}}`,
    ],
    "arrow-morph": [
      `${A("arrow-morph")}{animation:${k}-tocube 7s cubic-bezier(.6,0,.3,1) infinite}`,
      `${S("arrow-morph")} .bc{display:block}`,
      `${S("arrow-morph")} .bcl{fill:none;stroke:var(--bc-g1);stroke-width:1.3;stroke-linejoin:round;vector-effect:non-scaling-stroke;stroke-dasharray:1;stroke-dashoffset:1;animation:${k}-cubedraw 7s ease-in-out infinite}`,
      `${S("arrow-morph")}.is-paused *{animation-play-state:paused}`,
      `@keyframes ${k}-tocube{0%,12%{transform:none;opacity:1}36%{transform:translate(var(--tx,0px),var(--ty,0px)) scale(.45);opacity:1}46%,74%{transform:translate(var(--tx,0px),var(--ty,0px)) scale(.45);opacity:0}84%{transform:translate(var(--tx,0px),var(--ty,0px)) scale(.45);opacity:1}100%{transform:none;opacity:1}}`,
      `@keyframes ${k}-cubedraw{0%,34%{stroke-dashoffset:1}50%,72%{stroke-dashoffset:0}86%,100%{stroke-dashoffset:1}}`,
      `@media (prefers-reduced-motion:reduce){${S("arrow-morph")} .bc{display:none}}`,
    ],
  });
  const X = (m: string) => S(m);
  const still = (m: string, extra = "") =>
    `@media (prefers-reduced-motion:reduce){${X(m)} *{animation:none!important;transition:none!important}${extra}}`;
  Object.assign(by, {
    "hex-bloom": [
      `${X("hex-bloom")} .be{stroke-dasharray:1}`,
      `${pre("hex-bloom")} .be{stroke-dashoffset:1}`,
      `${pre("hex-bloom")} .ba{opacity:0}`,
      `${X("hex-bloom")}.is-played .be{animation:${k}-hdraw 1s ease-out both}`,
      `${X("hex-bloom")}.is-played .hc2 .be{animation-delay:.9s}`,
      `${X("hex-bloom")}.is-played .hcell{display:block;fill:none;stroke:var(--bc-g1);stroke-width:1;vector-effect:non-scaling-stroke;stroke-dasharray:1;stroke-dashoffset:1;opacity:0;animation:${k}-cell 1.9s ease-out both;animation-delay:calc(var(--sd,0) * 1.1s)}`,
      `${X("hex-bloom")}.is-played .ba{animation:${k}-hpop .6s cubic-bezier(.2,.9,.3,1.3) both;animation-delay:calc(var(--sd,0) * 1.1s + .25s)}`,
      `@keyframes ${k}-hdraw{from{stroke-dashoffset:1}to{stroke-dashoffset:0}}`,
      `@keyframes ${k}-cell{0%{stroke-dashoffset:1;opacity:1}35%{stroke-dashoffset:0;opacity:1}100%{stroke-dashoffset:0;opacity:0}}`,
      `@keyframes ${k}-hpop{from{opacity:0;transform:rotate(-120deg) scale(0)}to{opacity:1;transform:none}}`,
      still("hex-bloom", `${X("hex-bloom")} .hcell{display:none}`),
    ],
    "hex-chain": [
      // the runtime toggles .on/.hot on arrows and sets --cd (delay by distance from the firing cell)
      `@media (prefers-reduced-motion:no-preference){.${r}.is-enhanced [data-sg-motion="hex-chain"] .ba{opacity:.6}}`,
      `${X("hex-chain")} .ba{transition:transform .45s cubic-bezier(.5,0,.2,1),opacity .45s;transition-delay:calc(var(--cd,0) * 1s)}`,
      `${X("hex-chain")} .ba.on{transform:scaleX(-1)}`,
      `.${r}.is-enhanced [data-sg-motion="hex-chain"] .ba.hot{opacity:1}`,
      `${X("hex-chain")} .hseed{display:block;fill:none;stroke:var(--bc-g2);stroke-width:1.2;vector-effect:non-scaling-stroke;opacity:0;transform-box:fill-box;transform-origin:center}`,
      `${X("hex-chain")} .hseed.go{animation:${k}-seed 1s ease-out}`,
      `@keyframes ${k}-seed{0%{opacity:1;transform:scale(.4)}100%{opacity:0;transform:scale(1.6)}}`,
      still("hex-chain"),
    ],
    "hex-flip": [
      `${X("hex-flip")} .hyi{display:block}`,
      `${X("hex-flip")} .hy,${X("hex-flip")} .hyi{stroke-dasharray:1}`,
      `${X("hex-flip")} .hyi{stroke-dashoffset:1}`,
      `${X("hex-flip")} .hy{animation:${k}-yout 5s cubic-bezier(.6,0,.3,1) infinite}`,
      `${X("hex-flip")} .hyi{animation:${k}-yin 5s cubic-bezier(.6,0,.3,1) infinite}`,
      `${X("hex-flip")} .bf-t,${X("hex-flip")} .bf-b{fill:var(--bc-line)}`,
      `${X("hex-flip")} .bf-t{animation:${k}-ta 5s ease-in-out infinite}`,
      `${X("hex-flip")} .bf-b{animation:${k}-tb 5s ease-in-out infinite}`,
      `${X("hex-flip")} .ba{animation:${k}-rev 5s cubic-bezier(.6,0,.3,1) infinite;animation-delay:calc(var(--rd,0) * .25s)}`,
      `${X("hex-flip")}.is-paused *{animation-play-state:paused}`,
      `@keyframes ${k}-yout{0%,38%{stroke-dashoffset:0}48%,88%{stroke-dashoffset:1}98%,100%{stroke-dashoffset:0}}`,
      `@keyframes ${k}-yin{0%,40%{stroke-dashoffset:1}50%,86%{stroke-dashoffset:0}96%,100%{stroke-dashoffset:1}}`,
      `@keyframes ${k}-ta{0%,36%,100%{opacity:.1}48%,88%{opacity:0}}`,
      `@keyframes ${k}-tb{0%,40%,98%,100%{opacity:0}50%,86%{opacity:.1}}`,
      `@keyframes ${k}-rev{0%,40%{transform:none}50%,88%{transform:scaleX(-1)}98%,100%{transform:none}}`,
      still("hex-flip"),
    ],
    "hex-route": [
      `${X("hex-route")} .hroute{display:block;fill:none;stroke:var(--bc-line);stroke-opacity:.35;stroke-width:1.2;vector-effect:non-scaling-stroke;stroke-dasharray:3 3}`,
      `${X("hex-route")} .hpulse{display:block;fill:none;stroke:var(--bc-g2);stroke-width:2.4;stroke-linecap:round;vector-effect:non-scaling-stroke;stroke-dasharray:.1 1.2;stroke-dashoffset:.1;animation:${k}-pulse 3.6s cubic-bezier(.45,0,.55,1) infinite}`,
      `${X("hex-route")} .ba{opacity:.3;animation:${k}-lit 3.6s infinite;animation-delay:calc(var(--rs,0) * 1.98s)}`,
      `${X("hex-route")} .ba.hoff{animation:none}`,
      `${X("hex-route")} .hc1 .bf-t{fill:var(--bc-line);animation:${k}-charge 3.6s infinite}`,
      `${X("hex-route")} .hc2 .bf:not(.bf-b){fill:var(--bc-line);animation:${k}-charge 3.6s infinite;animation-delay:1.98s}`,
      `${X("hex-route")} .hc2 .be{animation:${k}-gline 3.6s infinite;animation-delay:1.98s}`,
      `${X("hex-route")}.is-paused *{animation-play-state:paused}`,
      `@keyframes ${k}-pulse{0%{stroke-dashoffset:.1}55%,100%{stroke-dashoffset:-1}}`,
      `@keyframes ${k}-lit{0%{opacity:1;transform:scale(1.5)}12%{opacity:.85;transform:none}70%{opacity:.85}90%,100%{opacity:.3}}`,
      `@keyframes ${k}-charge{0%{opacity:.22}40%,100%{opacity:0}}`,
      `@keyframes ${k}-gline{0%{stroke:var(--bc-g2);stroke-width:2}40%,100%{stroke:var(--bc-line);stroke-width:1.2}}`,
      still("hex-route", `${X("hex-route")} .hpulse{display:none}${X("hex-route")} .ba{opacity:1}`),
    ],
    "hex-light": [
      // the runtime moves the glow and sets face and arrow opacity from the pointer (or an idle drift)
      `${X("hex-light")} .hglow{display:block}`,
      `${X("hex-light")} .bf{fill:var(--bc-line);transition:opacity .25s}`,
      `${X("hex-light")} .ba{transition:opacity .25s}`,
    ],
    "hex-rise": [
      // the runtime redraws the cubes at the scroll progress; without it they show complete
      `${X("hex-rise")} .bf-t{fill:var(--bc-line);opacity:.08}`,
    ],
  });
  for (const m of motions) rules.push(...(by[m] ?? []));
  return rules.join("\n");
}

/** Compact catalog for Claude's system prompt. */
export function brandCatalogForPrompt(): string {
  const when: Record<MotionTrigger, string> = { scroll: "plays once on scroll", loop: "loop", hover: "on hover", pointer: "follows the pointer", scrub: "tied to scroll position", none: "static" };
  return BRAND_ELEMENTS.map((e) => {
    const ms = motionsFor(e.id)
      .map((m) => `  - "${m.id}" (${m.label}, ${when[m.trigger]}): ${m.description} Fits: ${m.bestFor}`)
      .join("\n");
    return `- Element "${e.id}" (${e.name}): ${e.description} Best for: ${e.bestFor} Default width ${e.defaultWidth}.\n  Motions for this element (use only these):\n${ms}`;
  }).join("\n");
}
