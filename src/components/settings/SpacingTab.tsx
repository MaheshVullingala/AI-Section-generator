"use client";
import type { DesignSystem } from "@/lib/types";
import { Card } from "../ui";
import { isGradient } from "./ColorsTab";
import { TokenRows } from "./TokenRows";

const SHADOWS = {
  None: "none",
  Soft: "0 1px 2px rgba(15,23,42,.08)",
  Medium: "0 8px 24px rgba(15,23,42,.10)",
  Strong: "0 16px 40px rgba(15,23,42,.22)",
};
const box = "h-9 w-9 shrink-0 rounded border border-slate-300 bg-slate-100";

export function SpacingTab({ ds, onChange, readOnly }: { ds: DesignSystem; onChange: (ds: DesignSystem) => void; readOnly: boolean }) {
  // Gradients show on the Colors tab, but stay in the same place in the data.
  const others = Object.fromEntries(Object.entries(ds.other).filter(([, v]) => !isGradient(v)));
  const gradients = Object.fromEntries(Object.entries(ds.other).filter(([, v]) => isGradient(v)));
  return (
    <fieldset disabled={readOnly} className="min-w-0 space-y-5">
      <Card>
        <h3 className="mb-1 font-semibold text-slate-900">Spacing</h3>
        <TokenRows
          label="Spacing"
          length
          slider={160}
          values={ds.spacing}
          onChange={(spacing) => onChange({ ...ds, spacing })}
          addLabel="Add spacing"
          start="32px"
          draw={(v) => (
            <div className="flex items-center overflow-hidden">
              <span className={box} />
              <span className="h-5 shrink-0 border-x border-indigo-500 bg-indigo-100" style={{ width: v }} />
              <span className={box} />
            </div>
          )}
        />
      </Card>
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <Card>
          <h3 className="mb-1 font-semibold text-slate-900">Corners</h3>
          <TokenRows
            label="Corner"
            length
            values={ds.radii}
            onChange={(radii) => onChange({ ...ds, radii })}
            addLabel="Add corner"
            start="8px"
            draw={(v) => <div className="h-14 w-28 border-2 border-indigo-500 bg-indigo-50" style={{ borderRadius: v }} />}
          />
        </Card>
        <Card>
          <h3 className="mb-1 font-semibold text-slate-900">Shadows</h3>
          <TokenRows
            label="Shadow"
            presets={SHADOWS}
            values={ds.shadows}
            onChange={(shadows) => onChange({ ...ds, shadows })}
            addLabel="Add shadow"
            start={SHADOWS.Soft}
            draw={(v) => (
              <div className="w-28 rounded-lg bg-[#f5f7f8] p-4">
                <div className="h-10 border border-[#d9e5ec] bg-[#ffffff]" style={{ boxShadow: v }} />
              </div>
            )}
          />
        </Card>
      </div>
      <Card>
        <h3 className="font-semibold text-slate-900">Other values</h3>
        <p className="mb-2 mt-1 text-sm text-slate-600">Anything else Imagio can use, such as a maximum page width or animation timing.</p>
        <TokenRows label="Other value" values={others} onChange={(v) => onChange({ ...ds, other: { ...v, ...gradients } })} addLabel="Add value" />
      </Card>
    </fieldset>
  );
}
