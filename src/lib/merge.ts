/**
 * Three-way merge of saved objects, so two tabs or two people working on the same project,
 * section or page don't overwrite each other: what each side changed since the common
 * starting point is kept, and only when both changed the very same value does the later save win.
 */

/** Values that only make sense whole. Mixing two people's halves would break the design. */
const WHOLE = new Set(["scene", "draft", "variants", "interactive", "pdf", "brief", "enhancement", "tests"]);

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);

/** Equal as stored: undefined and a missing key are the same, as they are in JSON. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => same(x, b[i]));
  if (!isObj(a) || !isObj(b)) return false;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (!same(a[k], b[k])) return false;
  return true;
}

/** What tells one list item from another, or null when the list has no such thing. */
function keyOf(v: unknown): string | null {
  if (typeof v === "string") return `s:${v}`;
  if (!isObj(v)) return null;
  for (const k of ["id", "key"]) if (typeof v[k] === "string" && v[k]) return `${k}:${v[k]}`;
  if (typeof v.at === "number" && typeof v.text === "string") return `c:${v.at}:${String(v.by)}:${v.text}`;
  return null;
}
function keyed(list: unknown[]): Map<string, unknown> | null {
  const out = new Map<string, unknown>();
  for (const v of list) {
    const k = keyOf(v);
    if (k === null || out.has(k)) return null;
    out.set(k, v);
  }
  return out;
}

function mergeLists(base: unknown[], mine: unknown[], theirs: unknown[]): unknown[] {
  const b = keyed(base);
  const m = keyed(mine);
  const t = keyed(theirs);
  if (!b || !m || !t) return mine;
  const result = new Map<string, unknown>();
  for (const k of new Set([...t.keys(), ...m.keys()])) {
    const inB = b.has(k);
    if (m.has(k) && t.has(k)) result.set(k, merge3(b.get(k), m.get(k), t.get(k)));
    // Removed by one side: gone, unless the other side changed it in the meantime.
    else if (m.has(k)) {
      if (!inB || !same(b.get(k), m.get(k))) result.set(k, m.get(k));
    } else if (!inB || !same(b.get(k), t.get(k))) result.set(k, t.get(k));
  }
  // The order comes from whoever reordered the list; items only the other side has slot in after their neighbour.
  const common = [...b.keys()].filter((k) => m.has(k) && t.has(k));
  const orderIn = (x: Map<string, unknown>) => [...x.keys()].filter((k) => common.includes(k));
  const iReordered = !same(common, orderIn(m));
  const [lead, other] = iReordered ? [m, t] : [t, m];
  const order = [...lead.keys()].filter((k) => result.has(k));
  const otherKeys = [...other.keys()];
  otherKeys.forEach((k, i) => {
    if (!result.has(k) || order.includes(k)) return;
    const before = otherKeys.slice(0, i).reverse().find((x) => order.includes(x));
    let at = before === undefined ? 0 : order.indexOf(before) + 1;
    // Mine goes after what they added in the same spot, so my newest version stays the newest.
    while (at < order.length && !b.has(order[at]) && !other.has(order[at])) at++;
    order.splice(at, 0, k);
  });
  return order.map((k) => result.get(k));
}

/** `mine` with everything `theirs` changed since `base` added to it. */
export function merge3<T>(base: T | undefined, mine: T, theirs: T): T {
  if (same(base, theirs) || same(mine, theirs)) return mine;
  if (same(base, mine)) return theirs;
  if (Array.isArray(mine) && Array.isArray(theirs)) return mergeLists(Array.isArray(base) ? base : [], mine, theirs) as T;
  if (!isObj(mine) || !isObj(theirs)) return mine;
  const b: Obj = isObj(base) ? base : {};
  const out: Obj = {};
  for (const k of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
    const v = WHOLE.has(k) ? (same(b[k], mine[k]) ? theirs[k] : mine[k]) : merge3(b[k], mine[k], theirs[k]);
    if (v !== undefined) out[k] = v;
  }
  return out as T;
}
