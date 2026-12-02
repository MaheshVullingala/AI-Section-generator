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

export const BRAND_ELEMENTS: BrandElement[] = [
  {
    id: "cubes-3",
    name: "Cube cluster",
    description: "Three thin line-art isometric cubes: two stacked diagonally at the top right, one on its own at the lower left. Tall shape (about 2:3).",
    bestFor: "Hero visuals, section intros beside a heading, decorative accents in benefit or platform sections.",
    viewBox: "-2 -2 206 318",
    // Back to front: lower-left cube, bottom of the stack, top of the stack.
    markup: [isoCube(50, 199, 0, -34, 26, 0.89), isoCube(150, 86, 1, 40, 22, 0.38), isoCube(100, 1, 2, 0, -44, 0)].join(""),
    defaultWidth: "180px",
    colors: CADENCE_COLORS,
  },
];

export function brandElement(id: string | undefined): BrandElement | undefined {
  return BRAND_ELEMENTS.find((e) => e.id === id);
}
