"use client";
import type { CSSProperties } from "react";
import { styleFont, toPx } from "@/lib/typeStyles";
import type { DesignSystem } from "@/lib/types";
import { BreakpointEditor, sortBreakpoints } from "../BreakpointEditor";
import { Card, cx } from "../ui";
import { SAMPLE } from "./TypographyTab";
import type { SampleFonts } from "./useSampleFonts";

const SCALE = 0.22;
const BANDS = ["bg-indigo-100", "bg-indigo-200"];

export function BreakpointsTab({ ds, onChange, fonts, readOnly }: { ds: DesignSystem; onChange: (ds: DesignSystem) => void; fonts: SampleFonts; readOnly: boolean }) {
  const list = sortBreakpoints(ds.breakpoints);
  const color = (name: string, fallback: string) => ds.colors[name] ?? ds.colors[`color-${name}`] ?? fallback;
  const blocks = [color("primary", "#64748b"), color("accent", color("text", "#334155")), color("surface", "#e2e8f0")];
  const h1 = ds.typography.find((t) => /^h1$/i.test(t.name));
  const size = toPx(h1?.fontSize) ?? 44;
  const text = (name: string): CSSProperties => ({ fontFamily: fonts.css(styleFont(ds, { name })) });
  return (
    <Card className="space-y-5">
      <div aria-hidden className="flex items-end gap-6 overflow-x-auto pb-2">
        {list.map((b, i) => {
          const phone = b.width < 600;
          const height = Math.round(phone ? b.width * 1.9 : b.width < 900 ? b.width * 1.25 : b.width * 0.625);
          const columns = phone ? 1 : b.width < 900 ? 2 : 3;
          return (
            <div key={i} className="shrink-0 text-center">
              <div className="relative mx-auto overflow-hidden rounded-xl border-4 border-slate-800" style={{ width: b.width * SCALE + 8, height: height * SCALE + 8, background: color("background", "#ffffff") }}>
                <div className="absolute left-0 top-0 origin-top-left text-left" style={{ width: b.width, height, transform: `scale(${SCALE})`, padding: phone ? "48px 24px" : "72px 64px" }}>
                  {/* Phones get a smaller heading, as sections do. */}
                  <p style={{ ...text("h1"), color: color("text", "#111111"), fontSize: phone ? Math.min(size, 36) * 1.3 : size * 1.3, fontWeight: h1?.fontWeight ?? 600, lineHeight: 1.2 }}>{SAMPLE.heading}</p>
                  <p style={{ ...text("body"), color: color("text-muted", color("text", "#333333")), fontSize: 22, lineHeight: 1.5, margin: "20px 0 32px", maxWidth: 720 }}>{SAMPLE.body}</p>
                  <div style={{ display: "grid", gap: 24, gridTemplateColumns: `repeat(${columns}, 1fr)` }}>
                    {blocks.map((c, j) => (
                      <div key={j} style={{ height: 160, background: c }} />
                    ))}
                  </div>
                </div>
              </div>
              <p className="mt-2 text-sm font-semibold text-slate-900">{b.name}</p>
              <p className="text-xs text-slate-500">{b.width}px</p>
            </div>
          );
        })}
      </div>
      {list.length > 0 && (
        <div className="flex overflow-hidden rounded-lg text-xs text-slate-900">
          {list.map((b, i) => {
            const from = i ? b.width : 0;
            const to = list[i + 1]?.width;
            return (
              <div key={i} className={cx("min-w-0 truncate border-r-2 border-white px-2 py-2.5 text-center last:border-r-0", BANDS[i % 2])} style={{ flexGrow: Math.max((to ?? b.width + 320) - from, 90), flexBasis: 0 }}>
                {b.name}: {to ? `${from} to ${to - 1}` : `${from} and up`}
              </div>
            );
          })}
        </div>
      )}
      <fieldset disabled={readOnly} className="min-w-0">
        <BreakpointEditor value={ds.breakpoints} onChange={(breakpoints) => onChange({ ...ds, breakpoints })} />
      </fieldset>
      <p className="text-sm text-slate-600">New sections start with these screen sizes. You can still change them for one section.</p>
    </Card>
  );
}
