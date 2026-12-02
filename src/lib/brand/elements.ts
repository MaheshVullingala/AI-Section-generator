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
 *
 * The hex cubes (hexCorner below) add: <g class="hc" data-x data-y data-w data-s data-h> cubes with
 * .be edges (.hx outline, .hy inner Y, .hyi the flipped Y), .bf faces (bf-t/l/r/b),
 * .hcell honeycomb cells, .hroute/.hpulse the circuit route, .hseed and .hglow for script-driven motions.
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
  /** Which colours people can change: "line" (strokes) and "accent" (the gradient). */
  colorSlots: ("line" | "accent")[];
  /** Clip the graphic to its viewBox (for corner graphics whose shapes run off the edge). */
  clip?: boolean;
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


/** Mahesh's orange corner graphic: 45 arrows on a honeycomb, [baseX, yTop, yBottom, apexX, apexY]. */
const HEX_ARROWS: [number, number, number, number, number][] = [[6.57,0.0,6.75,12.22,3.37],[19.94,17.3,24.06,14.3,20.68],[36.24,17.3,24.06,41.88,20.68],[6.57,34.97,41.73,12.22,38.35],[50.95,34.97,41.73,45.31,38.35],[66.77,34.97,41.73,72.42,38.35],[21.81,51.36,58.11,16.16,54.73],[37.63,51.36,58.11,43.28,54.73],[82.85,51.36,58.11,77.21,54.73],[98.67,51.36,58.11,104.32,54.73],[7.09,68.66,75.42,12.74,72.04],[51.0,68.66,75.42,45.35,72.04],[68.14,68.66,75.42,73.78,72.04],[112.05,68.66,75.42,106.4,72.04],[21.81,86.33,93.08,16.16,89.71],[37.63,86.33,93.08,43.28,89.71],[82.85,86.33,93.08,77.21,89.71],[98.67,86.33,93.08,104.32,89.71],[51.8,103.78,110.53,46.15,107.15],[67.62,103.78,110.53,73.26,107.15],[112.31,103.78,110.53,106.66,107.15],[37.08,121.08,127.84,42.73,124.46],[80.99,121.08,127.84,75.34,124.46],[97.59,121.08,127.84,103.24,124.46],[51.8,138.75,145.51,46.15,142.13],[67.62,138.75,145.51,73.26,142.13],[112.31,138.75,145.51,106.66,142.13],[21.81,156.21,162.96,16.16,159.58],[37.63,156.21,162.96,43.28,159.58],[82.85,156.21,162.96,77.21,159.58],[98.67,156.21,162.96,104.32,159.58],[7.09,173.51,180.27,12.74,176.89],[51.0,173.51,180.27,45.35,176.89],[68.14,173.51,180.27,73.78,176.89],[112.05,173.51,180.27,106.4,176.89],[21.81,191.18,197.94,16.16,194.56],[37.63,191.18,197.94,43.28,194.56],[82.85,191.18,197.94,77.21,194.56],[98.67,191.18,197.94,104.32,194.56],[6.57,208.64,215.39,12.22,212.01],[51.49,208.64,215.39,45.84,212.01],[67.31,208.64,215.39,72.96,212.01],[19.94,225.94,232.7,14.3,229.32],[36.77,225.94,232.7,42.42,229.32],[6.57,243.61,250.37,12.22,246.99]];
/** Centres of the honeycomb cells the arrows sit on (radius 20). */
const HEX_CELLS: [number, number][] = [[28.1,38.0],[28.4,212.0],[29.7,72.0],[29.7,107.0],[29.7,142.3],[29.7,176.9],[58.9,55.6],[59.4,194.7],[59.6,89.3],[59.6,159.6],[59.7,124.5],[89.3,107.2],[89.3,141.8],[90.8,72.0],[90.8,176.9]];
/** The circuit route from the left cube's corner to the lower cube. */
const HEX_ROUTE: [number, number][] = [[61.94, 87.4], [89.3, 103.2], [89.3, 154], [124.38, 174.2], [124.38, 196.66], [187.33, 160.32]];

function hexCorner(): string {
  const f = (n: number) => +n.toFixed(2);
  const P = (p: number[]) => `${f(p[0])} ${f(p[1])}`;
  const seed = (x: number, y: number) => f(Math.hypot(x - 61.9, y - 124) / 170);
  const segs = HEX_ROUTE.slice(1).map((b, i) => [HEX_ROUTE[i], b] as const);
  const total = segs.reduce((t, [a, b]) => t + Math.hypot(b[0] - a[0], b[1] - a[1]), 0);
  const along = (x: number, y: number) => {
    let best = 1e9, at = 0, acc = 0;
    for (const [[ax, ay], [bx, by]] of segs) {
      const dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy);
      const u = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (l * l)));
      const d = Math.hypot(ax + u * dx - x, ay + u * dy - y);
      if (d < best) { best = d; at = acc + u * l; }
      acc += l;
    }
    return best < 24 ? at / total : -1;
  };
  const cube = (cls: string, x: number, y: number) => {
    const w = 62.94, s = 36.35, h = 72.68;
    const T = [x, y], UR = [x + w, y + s], C = [x, y + 2 * s], UL = [x - w, y + s];
    const LR = [x + w, y + s + h], B = [x, y + 2 * s + h], LL = [x - w, y + s + h], Ci = [x, y + h];
    const poly = (cl: string, ps: number[][]) => `<polygon class="bf ${cl}" points="${ps.map(P).join(" ")}"/>`;
    const line = (cl: string, a: number[], b: number[]) => `<path class="be ${cl}" pathLength="1" d="M${P(a)} L${P(b)}"/>`;
    return (
      `<g class="hc ${cls}" data-x="${x}" data-y="${y}" data-w="${w}" data-s="${s}" data-h="${h}">` +
      poly("bf-t", [T, UR, C, UL]) + poly("bf-l", [UL, C, B, LL]) + poly("bf-r", [UR, C, B, LR]) + poly("bf-b", [B, LR, Ci, LL]) +
      `<path class="be hx" pathLength="1" d="M${[T, UR, LR, B, LL, UL].map(P).join(" L")} Z"/>` +
      line("hy", C, UL) + line("hy", C, UR) + line("hy", C, B) +
      line("hyi", Ci, LL) + line("hyi", Ci, LR) + line("hyi", Ci, T) +
      `</g>`
    );
  };
  const hex = (cx: number, cy: number) => "M" + [0, 60, 120, 180, 240, 300].map((a) => P([cx + 20 * Math.cos((a * Math.PI) / 180), cy + 20 * Math.sin((a * Math.PI) / 180)])).join(" L") + " Z";
  const cells = HEX_CELLS.map(([x, y]) => `<path class="hcell" pathLength="1" data-hx="${x}" data-hy="${y}" style="--sd:${seed(x, y)}" d="${hex(x, y)}"/>`).join("");
  const arrows = HEX_ARROWS.map(([bx, y1, y2, ax, ay], i) => {
    const cx = (2 * bx + ax) / 3, cy = (y1 + y2 + ay) / 3, rs = along(cx, cy);
    const r = (((Math.sin((i + 1) * 12.9898) * 43758.5453) % 1) + 1) % 1;
    return `<g class="ba${rs < 0 ? " hoff" : ""}" data-cx="${f(cx)}" data-cy="${f(cy)}" style="--sd:${seed(cx, cy)};--rd:${f(r)};--rs:${f(Math.max(rs, 0))};--yy:${f(cy / 269)}"><path d="M${bx} ${y1}L${bx} ${y2}L${ax} ${ay}Z" fill="var(--bc-grad)"/></g>`;
  }).join("");
  const route = "M" + HEX_ROUTE.map(P).join(" L");
  return (
    `<circle class="hglow" r="70" cx="-200" cy="-200" fill="var(--bc-glow)"/>` + cells + `<path class="hroute" d="${route}"/>` +
    cube("hc1", -1, 51.06) + cube("hc2", 187.33, 160.32) + arrows +
    `<path class="hpulse" pathLength="1" d="${route}"/><path class="hseed" d="M0 0"/>`
  );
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
    colorSlots: ["line", "accent"],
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
    colorSlots: ["accent"],
    defaultWidth: "280px",
    colors: { ...CADENCE_COLORS, gradientFrom: "#FA4616", gradientTo: "#FFB81C" },
  },
  {
    id: "hex-cubes",
    name: "Hex cube corner",
    description: "A corner graphic: two orange line-art isometric cubes running off the left and bottom edges, with a honeycomb of 45 small arrows on the left. Its shapes are cropped, so it reads as coming from the edge. Slightly wide (about 7:6).",
    bestFor: "Placed flush against a section corner or edge (absolute, behind or beside content), hero backgrounds, platform or flow sections.",
    viewBox: "0 0 313 269",
    markup: hexCorner(),
    motions: ["hex-bloom", "hex-chain", "hex-flip", "hex-route", "hex-light", "hex-rise"],
    colorSlots: ["line", "accent"],
    clip: true,
    defaultWidth: "300px",
    colors: { ...CADENCE_COLORS, line: "#FF8200", gradientFrom: "#FFB81C", gradientTo: "#FA4616" },
  },
];

export function brandElement(id: string | undefined): BrandElement | undefined {
  return BRAND_ELEMENTS.find((e) => e.id === id);
}
