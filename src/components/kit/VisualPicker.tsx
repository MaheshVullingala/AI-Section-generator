"use client";
import { useMemo } from "react";
import { compileInteractive } from "@/lib/interactive/compile";
import type { InteractiveImage } from "@/lib/interactive/types";
import { SAMPLE_DIAGRAM } from "@/lib/kit/diagram";
import { diagramScene } from "@/lib/kit/scene";
import type { VisualKind } from "@/lib/kit/visual";
import { compileScene } from "@/lib/scene/compile";
import type { DesignSystem } from "@/lib/types";
import { Preview } from "../Preview";
import { Card, cx } from "../ui";
import chip from "./chip-package.jpg";

const KINDS: { id: VisualKind; name: string; need: string; how: string }[] = [
  { id: "diagram", name: "Block diagram", need: "Add a picture of your diagram, or list its boxes in the prompt.", how: "Click a box to light up its path" },
  { id: "image", name: "Interactive image", need: "Add a photo, render or screenshot. It stays as it is and its parts light up.", how: "Click a layer to see what it is" },
];

/** One width, so the example always shows its desktop layout, scaled to the card. */
const EXAMPLE_WIDTH = [{ name: "Example", width: 1100 }];

const part = (id: string, title: string, text: string, x: number, y: number, w: number, h: number) => ({ id, label: title, title, text, link: "", x, y, w, h });
const SAMPLE_IMAGE: Omit<InteractiveImage, "src" | "accent"> = {
  width: 1000,
  height: 666,
  alt: "Exploded view of a chip package, with its layers floating above each other",
  heading: "Inside a chip package",
  intro: "",
  regions: [
    part("lid", "Lid", "Protects the chip and carries heat away.", 0.14, 0.135, 0.74, 0.19),
    part("dies", "Dies", "The processing blocks, set side by side.", 0.185, 0.36, 0.65, 0.17),
    part("routing", "Routing layer", "Carries signals between the dies and the base.", 0.12, 0.54, 0.78, 0.13),
    part("base", "Package base", "Connects the whole chip to the board.", 0.09, 0.68, 0.83, 0.28),
  ],
  fx: ["spotlight", "glow", "card", "hints"],
  layers: "off",
  ambient: [],
  background: "light",
};

/** The checkbox under a new section's prompt. */
export function VisualToggle({ checked, onChange, disabled }: { checked: boolean; onChange: (on: boolean) => void; disabled?: boolean }) {
  return (
    <label className={cx("flex cursor-pointer items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left transition", checked ? "border-indigo-600 bg-indigo-50" : "border-slate-300 hover:border-slate-400")}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-indigo-600" />
      <span>
        <span className="block text-sm font-semibold text-slate-900">Interactive visual</span>
        <span className="block text-xs text-slate-600">Turn a diagram or image into something visitors can click and explore</span>
      </span>
    </label>
  );
}

/** Pick the kind of interactive visual, with a working example of it in the project's style. */
export function VisualPicker({ kind, suggested, onPick, designSystem }: { kind: VisualKind; suggested: VisualKind | null; onPick: (kind: VisualKind) => void; designSystem: DesignSystem }) {
  const rootClass = `sg-example-${kind}`;
  const code = useMemo(
    () =>
      kind === "diagram"
        ? compileScene(diagramScene(SAMPLE_DIAGRAM, designSystem), { rootClass })
        : // The preview is a page of its own, so the picture needs its full address.
          compileInteractive({ ...SAMPLE_IMAGE, src: new URL(chip.src, window.location.origin).href, accent: designSystem.colors.primary || "#38b6f0" }, rootClass),
    [kind, designSystem, rootClass],
  );
  const chosen = KINDS.find((k) => k.id === kind)!;
  return (
    <Card className="space-y-4">
      <h2 className="font-display text-xl font-bold text-slate-900">What kind of interactive visual?</h2>
      <div className="flex flex-wrap gap-2.5" role="group" aria-label="Kind of interactive visual">
        {KINDS.map((k) => (
          <button
            key={k.id}
            type="button"
            aria-pressed={k.id === kind}
            onClick={() => onPick(k.id)}
            className={cx(
              "flex min-h-11 items-center gap-2.5 rounded-xl border px-4 py-2 text-sm font-semibold transition",
              k.id === kind ? "border-indigo-600 bg-indigo-50 text-indigo-700" : "border-slate-300 bg-white text-slate-900 hover:border-slate-400",
            )}
          >
            {k.name}
            {k.id === suggested && <span className="rounded-full border border-current px-2 text-xs font-medium">Suggested</span>}
          </button>
        ))}
      </div>
      <p className="text-sm text-slate-600">{chosen.need}</p>
      <div className="max-w-3xl overflow-hidden rounded-xl border border-slate-200">
        <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 border-b border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-600">
          <span>Live example with sample content. Yours will use your own.</span>
          <span>{chosen.how}</span>
        </div>
        <Preview key={kind} code={code} designSystem={designSystem} rootClass={rootClass} breakpoints={EXAMPLE_WIDTH} compact />
      </div>
    </Card>
  );
}
