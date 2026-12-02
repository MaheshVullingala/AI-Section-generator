"use client";
import type { BrandRef } from "@/lib/scene/types";
import type { DesignSystem } from "@/lib/types";
import { brandElement } from "@/lib/brand/elements";
import { brandGradients, brandPalette } from "@/lib/brand/colors";
import { cx } from "../ui";

/** Colour choices for a brand element, limited to the project's brand colours. */
export function BrandColorPicker({ brand, designSystem, onChange }: { brand: BrandRef; designSystem?: DesignSystem; onChange: (b: BrandRef) => void }) {
  const el = brandElement(brand.element);
  if (!el) return null;
  const palette = brandPalette(designSystem);
  const gradients = brandGradients(designSystem);
  const c = brand.colors ?? {};
  const set = (next: BrandRef["colors"]) => {
    const clean = Object.fromEntries(Object.entries(next ?? {}).filter(([, v]) => !!v));
    onChange({ ...brand, colors: Object.keys(clean).length ? clean : undefined });
  };
  const same = (a?: string, b?: string) => !!a && !!b && a.toUpperCase() === b.toUpperCase();
  const accentDefault = !c.from && !c.to;
  const chip = "h-6 w-6 shrink-0 rounded-sm border border-slate-300 transition";
  const on = "ring-2 ring-indigo-600 ring-offset-1";

  return (
    <div className="space-y-2">
      {el.colorSlots.includes("line") && (
        <div className="space-y-1">
          <div className="text-xs font-medium text-slate-700">Lines</div>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Line colour">
            <button type="button" role="radio" aria-checked={!c.line} title={`Brand default (${el.colors.line})`} onClick={() => set({ ...c, line: undefined })} className={cx(chip, "relative", !c.line && on)} style={{ background: el.colors.line }}>
              <span className="absolute inset-0 grid place-items-center text-[9px] font-semibold text-white mix-blend-difference">D</span>
            </button>
            {palette.map((s) => (
              <button key={s.value} type="button" role="radio" aria-checked={same(c.line, s.value)} title={`${s.name} ${s.value}`} onClick={() => set({ ...c, line: s.value })} className={cx(chip, same(c.line, s.value) && on)} style={{ background: s.value }} />
            ))}
          </div>
        </div>
      )}
      {el.colorSlots.includes("accent") && (
        <div className="space-y-1">
          <div className="text-xs font-medium text-slate-700">Accent</div>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Accent gradient">
            <button type="button" role="radio" aria-checked={accentDefault} title="Brand default" onClick={() => set({ ...c, from: undefined, to: undefined })} className={cx(chip, "relative w-10", accentDefault && on)} style={{ background: `linear-gradient(90deg,${el.colors.gradientFrom},${el.colors.gradientTo})` }}>
              <span className="absolute inset-0 grid place-items-center text-[9px] font-semibold text-white">D</span>
            </button>
            {gradients.map((g) => {
              const sel = same(c.from, g.from) && same(c.to, g.to);
              return <button key={g.name} type="button" role="radio" aria-checked={sel} title={g.name} onClick={() => set({ ...c, from: g.from, to: g.to })} className={cx(chip, "w-10", sel && on)} style={{ background: `linear-gradient(90deg,${g.from},${g.to})` }} />;
            })}
            {palette.map((s) => {
              const sel = same(c.from, s.value) && same(c.to, s.value);
              return <button key={s.value} type="button" role="radio" aria-checked={sel} title={`${s.name} ${s.value} (solid)`} onClick={() => set({ ...c, from: s.value, to: s.value })} className={cx(chip, sel && on)} style={{ background: s.value }} />;
            })}
          </div>
        </div>
      )}
      <p className="text-xs text-slate-500">Only your brand colours are offered. D is the element&apos;s own colour.</p>
    </div>
  );
}
