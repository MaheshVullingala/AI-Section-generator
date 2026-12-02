/**
 * Brand elements: graphics that belong to a brand (Cadence's line-art cubes, for example)
 * and can be dropped into any section with one of the shared motions.
 *
 * Adding an element is a data-only change: add an entry to BRAND_ELEMENTS.
 * Its SVG markup follows a small convention so every motion works on it:
 *
 *   <g class="bp" style="--i:0;--dx:-34px;--dy:26px;--yd:.9s">   one part (a cube, a tile…)
 *     <polygon class="bf bf-t" …/>   top face     (bf-l left face, bf-r right face)
 *     <path class="be" pathLength="1" …/>   edges, drawn as lines
 *     <path class="br" pathLength="1" …/>   the outline a signal pulse runs along (idle-signal)
 *     <rect class="bpin" …/>               the joint marker (exploded)
 *   </g>
 *
 *   --i    order the part animates in (0 first)
 *   --dx/--dy  where the part starts in the exploded view
 *   --yd   delay before the part flashes in the scan reveal (top parts first)
 *
 * The gradient is supplied by the renderer: use fill="var(--bc-grad)" or rely on the motions.
 *
 * Arrow-style elements use a second convention (see arrowField below):
 *   <g class="ba" data-cx data-cy style="--x --d --r --dist --sx --sy --rot --tx --ty">  one marker
 *   <path class="bt"/>  a trace the flow motion runs along, <path class="bm"/> the travelling markers
 *   <g class="bc"><path class="bcl"/></g>  an outline the markers morph into
 * Extra parts stay hidden unless the chosen motion shows them.
 */

export interface BrandElement {
  id: string;
  name: string;
  /** One line for people and for Claude: what it looks like. */
  description: string;
  /** Where it reads best, as guidance for Claude. */
  bestFor: string;
  viewBox: string;
  /** Inner SVG markup following the convention above. */
  markup: string;
  /** Motion ids this element supports, in the order shown to people (lettered A, B, C…). "none" is always available. */
  motions: string[];
  /** Default width when Claude or the editor adds it. */
  defaultWidth: string;
  /** Brand colours the motions use. */
  colors: {
    line: string;
    grey: string;
    blue: string;
    navy: string;
    red: string;
    tintLeft: string;
    tintRight: string;
    gradientFrom: string;
    gradientTo: string;
  };
}

const CADENCE_COLORS: BrandElement["colors"] = {
  line: "#C3C9CE",
  grey: "#F5F5F5",
  blue: "#0C72C7",
  navy: "#002C52",
  red: "#E0002A",
  tintLeft: "#E6F0F9",
  tintRight: "#CFE2F3",
  gradientFrom: "#CE0058",
  gradientTo: "#FA4616",
};

/** One isometric line-art cube with its top vertex at (x, y): 100 wide, 114 tall. */
function isoCube(x: number, y: number, i: number, dx: number, dy: number, yd: number): string {
  const P = (a: number, b: number) => `${x + a},${y + b}`;
  const outline = `M${P(0, 0)} L${P(50, 28.5)} L${P(50, 85.5)} L${P(0, 114)} L${P(-50, 85.5)} L${P(-50, 28.5)} Z`;
  const inner = `M${P(-50, 28.5)} L${P(0, 57)} L${P(50, 28.5)} M${P(0, 57)} L${P(0, 114)}`;
  return (
    `<g class="bp" style="--i:${i};--dx:${dx}px;--dy:${dy}px;--yd:${yd}s">` +
    `<polygon class="bf bf-t" points="${P(0, 0)} ${P(50, 28.5)} ${P(0, 57)} ${P(-50, 28.5)}"/>` +
    `<polygon class="bf bf-l" points="${P(-50, 28.5)} ${P(0, 57)} ${P(0, 114)} ${P(-50, 85.5)}"/>` +
    `<polygon class="bf bf-r" points="${P(50, 28.5)} ${P(0, 57)} ${P(0, 114)} ${P(50, 85.5)}"/>` +
    `<path class="be" pathLength="1" d="${outline}"/>` +
    `<path class="be" pathLength="1" d="${inner}"/>` +
    `<path class="br" pathLength="1" d="${outline}"/>` +
    `<rect class="bpin" x="${x - 3}" y="${y + 54}" width="6" height="6"/>` +
    `</g>`
  );
}

/** The 19 unique arrows from Mahesh's SVG: [baseX, yTop, yBottom, apexX, apexY]. */
const ARROWS: [number, number, number, number, number][] = [
  [263.781, 30.245, 41.573, 272.353, 35.909], [286, 58.613, 69.942, 277.428, 64.278], [263.781, 88.875, 100.187, 272.353, 94.539],
  [239.452, 88.875, 100.187, 230.88, 94.539], [218.489, 58.613, 69.942, 227.061, 64.278], [239.452, 30.246, 41.573, 230.88, 35.909],
  [286, 117.672, 129, 277.428, 123.336], [286, 0, 11.312, 277.428, 5.664], [125.077, 1.358, 12.596, 133.649, 6.977],
  [147.296, 29.499, 40.737, 138.724, 35.118], [79.785, 29.499, 40.737, 88.357, 35.118], [100.748, 1.359, 12.596, 92.177, 6.977],
  [33.703, 1.358, 12.596, 42.484, 6.977], [56.464, 29.499, 40.737, 47.683, 35.118], [8.781, 1.359, 12.596, 0, 6.977],
  [217.259, 1.358, 12.575, 225.854, 6.966], [192.865, 59.41, 70.611, 184.27, 65.019], [171.845, 29.447, 40.664, 180.44, 35.055],
  [192.865, 1.359, 12.575, 184.27, 6.967],
];

/** Builds the arrow field with everything its motions need baked in as CSS variables. */
function arrowField(): string {
  const rnd = (i: number) => (((Math.sin(i * 12.9898) * 43758.5453) % 1) + 1) % 1;
  const f = (n: number) => +n.toFixed(2);
  // Cube cluster corners the markers fly to in the morph motion (cluster scaled to fit the field).
  const s = 0.36;
  const corners: [number, number][] = [];
  for (const [x, y] of [[100, 1], [150, 86], [50, 199]])
    for (const [a, b] of [[0, 0], [50, 28.5], [50, 85.5], [0, 114], [-50, 85.5], [-50, 28.5], [0, 57]]) corners.push([143 + (x + a - 100) * s, 64 + (y + b - 157) * s]);
  const arrows = ARROWS.map(([bx, y1, y2, ax, ay], i) => {
    const d = ax > bx ? 1 : -1;
    const cx = (bx + ax) / 2;
    const cy = (y1 + y2) / 2;
    const [tx, ty] = corners[i];
    const vars = [
      `--x:${f(cx / 286)}`, `--d:${d}`, `--r:${f(rnd(i + 1))}`, `--dist:${f(Math.hypot(cx - 252, cy - 65) / 260)}`,
      `--sx:${f((rnd(i + 7) - 0.5) * 120)}px`, `--sy:${f((rnd(i + 13) - 0.5) * 90)}px`, `--rot:${Math.round((rnd(i + 3) - 0.5) * 360)}deg`,
      `--tx:${f(tx - cx)}px`, `--ty:${f(ty - cy)}px`,
    ].join(";");
    return `<g class="ba" data-cx="${f(cx)}" data-cy="${f(cy)}" style="${vars}"><path d="M${bx} ${y1}L${bx} ${y2}L${ax} ${ay}Z" fill="var(--bc-grad)"/></g>`;
  }).join("");
  const trace = "M0 100 H118 L148 70 H252 L282 100 H300";
  const movers = [0, 0.8, 1.6, 2.4]
    .map((dl) => `<path class="bm" style="offset-path:path('${trace}');animation-delay:-${dl}s" d="M-5 -5.6L-5 5.6L4.5 0Z" fill="var(--bc-grad)"/>`)
    .join("");
  const cube = (x: number, y: number) => {
    const P = (a: number, b: number) => `${x + a},${y + b}`;
    return `<path class="bcl" pathLength="1" d="M${P(0, 0)} L${P(50, 28.5)} L${P(50, 85.5)} L${P(0, 114)} L${P(-50, 85.5)} L${P(-50, 28.5)} Z"/><path class="bcl" pathLength="1" d="M${P(-50, 28.5)} L${P(0, 57)} L${P(50, 28.5)} M${P(0, 57)} L${P(0, 114)}"/>`;
  };
  const morph = `<g class="bc" transform="translate(${f(143 - 100 * s)} ${f(64 - 157 * s)}) scale(${s})">${cube(50, 199)}${cube(150, 86)}${cube(100, 1)}</g>`;
  return `<path class="bt" d="${trace}"/>${arrows}${movers}${morph}`;
}

export const BRAND_ELEMENTS: BrandElement[] = [
  {
    id: "cubes-3",
    name: "Cube cluster",
    description: "Three thin line-art isometric cubes: two stacked diagonally at the top right, one on its own at the lower left. Tall shape (about 2:3).",
    bestFor: "Hero visuals, section intros beside a heading, decorative accents in benefit or platform sections.",
    viewBox: "-2 -2 206 318",
    // Back to front: lower-left cube, bottom of the stack, top of the stack.
    markup: [isoCube(50, 199, 0, -34, 26, 0.89), isoCube(150, 86, 1, 40, 22, 0.38), isoCube(100, 1, 2, 0, -44, 0)].join(""),
    motions: ["draw-tint", "stack-build", "idle-signal", "exploded", "solidify-hover", "scan-reveal"],
    defaultWidth: "180px",
    colors: CADENCE_COLORS,
  },
  {
    id: "arrow-field",
    name: "Arrow field",
    description: "A wide scatter of 19 small orange-to-yellow arrow markers pointing left and right, denser on the right. Wide shape (about 2.2:1).",
    bestFor: "Accents beside headings, backgrounds behind short copy, leading the eye toward a CTA placed to its right.",
    viewBox: "-6 -6 298 141",
    markup: arrowField(),
    motions: ["arrow-sweep", "arrow-converge", "arrow-nudge", "arrow-scatter", "arrow-repel", "arrow-ripple", "arrow-scrub", "arrow-flow", "arrow-morph"],
    defaultWidth: "280px",
    colors: { ...CADENCE_COLORS, gradientFrom: "#FA4616", gradientTo: "#FFB81C" },
  },
];

export function brandElement(id: string | undefined): BrandElement | undefined {
  return BRAND_ELEMENTS.find((e) => e.id === id);
}
