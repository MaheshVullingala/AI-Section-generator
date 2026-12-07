import { buildStandalonePage } from "../export";
import { compileScene } from "../scene/compile";
import type { Breakpoint } from "../types";
import { applyContent, groupMembership, originalItems } from "./apply";
import { emptyContent, type FillContent, type GroupItem, type GroupSlot, type TemplateSlots, type TemplateVersion, type TestResult } from "./types";
export type { TestResult, TestRun } from "./types";

/**
 * Automatic checks run during review: the template is rendered with every repeatable
 * group at its minimum and its maximum, at every breakpoint, and each render reports
 * script errors and sideways overflow.
 */

export interface TestCase {
  id: string;
  label: string;
  content: FillContent;
}

/** Items for a group with `count` entries: the template's own first, then copies of the last one. */
export function itemsWithCount(g: GroupSlot, count: number): GroupItem[] {
  const orig = originalItems(g);
  if (count <= orig.length) return orig.slice(0, count);
  const last = orig[orig.length - 1]?.src ?? 0;
  return [...orig, ...Array.from({ length: count - orig.length }, (_, i) => ({ key: `t${i + 1}`, src: last }))];
}

/** Top-level groups only: inner groups keep their default items. */
function topGroups(tv: Pick<TemplateVersion, "scene" | "slots">): GroupSlot[] {
  const m = groupMembership(tv.scene, tv.slots);
  return tv.slots.groups.filter((g) => !m.has(g.containers[0]?.node));
}

export function buildCases(tv: Pick<TemplateVersion, "scene" | "slots">): TestCase[] {
  const groups = topGroups(tv);
  const at = (pairs: [GroupSlot, number][]): FillContent => {
    const c = emptyContent();
    for (const [g, n] of pairs) c.groups[g.id] = itemsWithCount(g, n);
    return c;
  };
  const cases: TestCase[] = [{ id: "default", label: "As designed", content: emptyContent() }];
  for (const g of groups) {
    const n = g.containers[0]?.items.length ?? 0;
    if (g.min !== n) cases.push({ id: `${g.id}-min`, label: `${g.label}: ${g.min} (min)`, content: at([[g, g.min]]) });
    if (g.max !== n) cases.push({ id: `${g.id}-max`, label: `${g.label}: ${g.max} (max)`, content: at([[g, g.max]]) });
  }
  if (groups.length > 1) {
    cases.push({ id: "all-min", label: "Every group at its minimum", content: at(groups.map((g) => [g, g.min])) });
    cases.push({ id: "all-max", label: "Every group at its maximum", content: at(groups.map((g) => [g, g.max])) });
  }
  return cases;
}

/** A fingerprint of what the tests depend on. */
export function testKey(versionId: string, slots: TemplateSlots): string {
  const s = JSON.stringify(slots.groups.map((g) => [g.id, g.min, g.max, g.containers]));
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return `${versionId}:${(h >>> 0).toString(36)}`;
}

// Runs inside the test frame, before the section: collects script errors, then reports overflow once things settle.
const PROBE = `<script>(function(){var id=window.name,errs=[];window.addEventListener("error",function(e){errs.push(String(e.message))});var w=console.warn;console.warn=function(){if(arguments[0]==="Section script failed:")errs.push(String(arguments[1]&&arguments[1].message||arguments[1]));return w.apply(console,arguments)};
window.addEventListener("load",function(){setTimeout(function(){var d=document.documentElement;var over=Math.max(d.scrollWidth,document.body.scrollWidth)-window.innerWidth;parent.postMessage({sgTest:id,errors:errs.slice(0,5),overflow:over>2?over:0},"*")},1400)})})();</script>`;

export function testPage(tv: Pick<TemplateVersion, "scene" | "slots" | "designSystem">, content: FillContent, rootClass: string): string {
  const code = compileScene(applyContent(tv, content).scene, { rootClass });
  return buildStandalonePage(code, tv.designSystem, rootClass).replace("<body>", `<body>${PROBE}`);
}

/** Renders one case at one width in a hidden frame and waits for its report. */
function runOne(html: string, width: number, timeoutMs = 7000): Promise<{ errors: string[]; overflow: number; timedOut?: boolean }> {
  return new Promise((resolve) => {
    const name = `sgt-${Math.random().toString(36).slice(2)}`;
    const frame = document.createElement("iframe");
    frame.name = name;
    frame.setAttribute("sandbox", "allow-scripts");
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    Object.assign(frame.style, { position: "fixed", left: "-20000px", top: "0", width: `${width}px`, height: "900px", border: "0", visibility: "hidden" });
    const done = (r: { errors: string[]; overflow: number; timedOut?: boolean }) => {
      window.removeEventListener("message", onMsg);
      clearTimeout(timer);
      frame.remove();
      resolve(r);
    };
    const onMsg = (e: MessageEvent) => {
      if (e.data?.sgTest === name) done({ errors: e.data.errors ?? [], overflow: Number(e.data.overflow) || 0 });
    };
    const timer = setTimeout(() => done({ errors: [], overflow: 0, timedOut: true }), timeoutMs);
    window.addEventListener("message", onMsg);
    frame.srcdoc = html;
    document.body.appendChild(frame);
  });
}

/** Runs every case at every breakpoint, a few at a time. */
export async function runItemTests(
  tv: Pick<TemplateVersion, "scene" | "slots" | "designSystem">,
  breakpoints: Breakpoint[],
  rootClass: string,
  onProgress?: (done: number, total: number) => void,
): Promise<TestResult[]> {
  const jobs = buildCases(tv).flatMap((c) => breakpoints.map((b) => ({ c, b })));
  const results: TestResult[] = new Array(jobs.length);
  let next = 0;
  let finished = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const i = next++;
      const { c, b } = jobs[i];
      const r = await runOne(testPage(tv, c.content, rootClass), b.width);
      results[i] = { caseId: c.id, label: c.label, breakpoint: b.name, width: b.width, ...r };
      onProgress?.(++finished, jobs.length);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  return results;
}

export const failed = (r: TestResult) => r.errors.length > 0 || r.overflow > 0 || !!r.timedOut;
