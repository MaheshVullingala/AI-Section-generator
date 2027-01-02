"use client";
import { useState } from "react";
import { contrast } from "@/lib/kit/scene";
import { styleFont } from "@/lib/typeStyles";
import type { DesignSystem } from "@/lib/types";
import { Button, Card, cx, DraftInput, Field, Input } from "../ui";
import { freeName, setEntry } from "./TokenRows";
import { SAMPLE } from "./TypographyTab";
import type { SampleFonts } from "./useSampleFonts";

/** Gradients are kept with the "other" values, but people look for them with the colors. */
export const isGradient = (v: string) => /gradient\(/i.test(v);
const isHex = (v: string) => /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v.trim());
const toHex6 = (v: string) => (/^#[0-9a-f]{3}$/i.test(v.trim()) ? `#${[...v.trim().slice(1)].map((c) => c + c).join("")}` : v.trim());

const GROUPS = ["Brand", "Text", "Backgrounds and lines", "More colors", "Gradients"] as const;
function groupOf(name: string): (typeof GROUPS)[number] {
  if (/(^|-)(text|link|ink|heading|body)(-|$)/i.test(name)) return "Text";
  if (/(^|-)(background|bg|surface|border|divider|line|focus|outline)(-|$)/i.test(name)) return "Backgrounds and lines";
  if (/(^|-)(primary|secondary|tertiary|accent|brand)(-|$)/i.test(name)) return "Brand";
  return "More colors";
}

type Pick = { in: "colors" | "other"; name: string };

export function ColorsTab({ ds, onChange, fonts, readOnly }: { ds: DesignSystem; onChange: (ds: DesignSystem) => void; fonts: SampleFonts; readOnly: boolean }) {
  const swatches: (Pick & { value: string; group: string })[] = [
    ...Object.entries(ds.colors).map(([name, value]) => ({ in: "colors" as const, name, value, group: isGradient(value) ? "Gradients" : groupOf(name) })),
    ...Object.entries(ds.other)
      .filter(([, v]) => isGradient(v))
      .map(([name, value]) => ({ in: "other" as const, name, value, group: "Gradients" })),
  ];
  const [pick, setPick] = useState<Pick | null>(null);
  const now = swatches.find((s) => s.in === pick?.in && s.name === pick.name) ?? swatches[0];
  const change = (name: string, value: string) => {
    const values = ds[now.in];
    onChange({ ...ds, [now.in]: setEntry(values, Object.keys(values).indexOf(now.name), name, value) });
    setPick({ in: now.in, name });
  };
  const add = () => {
    const name = freeName(ds.colors);
    onChange({ ...ds, colors: { ...ds.colors, [name]: "#888888" } });
    setPick({ in: "colors", name });
  };
  const remove = () => onChange({ ...ds, [now.in]: Object.fromEntries(Object.entries(ds[now.in]).filter(([k]) => k !== now.name)) });

  const color = (name: string) => ds.colors[name] ?? ds.colors[`color-${name}`];
  const back = color("background") ?? "#ffffff";
  const ink = color("text") ?? "#111111";
  const radius = ds.radii.md ?? "0";
  const head = ds.typography.find((t) => /^h3$/i.test(t.name));
  const button = (bg: string, fg: string, label: string) => <span style={{ background: bg, color: fg, borderRadius: radius, padding: "9px 16px", fontWeight: 500, fontSize: 14 }}>{label}</span>;
  const checks = (
    [
      ["Text", color("text"), back],
      ["Muted text", color("text-muted"), back],
      ["Subtle text", color("text-subtle"), back],
      ["Button label", color("primary-contrast"), color("primary")],
    ] as [string, string | undefined, string | undefined][]
  ).filter((c): c is [string, string, string] => !!c[1] && !!c[2] && isHex(c[1]) && isHex(c[2]));

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <Card className="space-y-5">
        {GROUPS.map((g) => {
          const list = swatches.filter((s) => s.group === g);
          if (!list.length) return null;
          return (
            <section key={g} aria-label={g}>
              <h3 className="mb-2 text-sm font-semibold text-slate-900">{g}</h3>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-2.5">
                {list.map((s) => {
                  const on = s === now;
                  return (
                    <button
                      key={`${s.in}-${s.name}`}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setPick({ in: s.in, name: s.name })}
                      className={cx("overflow-hidden rounded-lg border bg-white text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500", on ? "border-indigo-600 ring-2 ring-indigo-500" : "border-slate-300 hover:border-slate-400")}
                    >
                      <span className="block h-14 border-b border-slate-200" style={{ background: s.value }} />
                      <span className="block truncate px-2.5 pt-1.5 text-xs font-semibold text-slate-900">{s.name}</span>
                      <span className="block truncate px-2.5 pb-2 text-xs text-slate-500">{s.group === "Gradients" ? "Gradient" : s.value || "No value"}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          );
        })}
        {!swatches.length && <p className="text-sm text-slate-600">No colors yet.</p>}
        {!readOnly && (
          <Button type="button" variant="secondary" onClick={add}>
            Add color
          </Button>
        )}
      </Card>
      <Card className="space-y-4 lg:sticky lg:top-[calc(var(--f-header,4rem)+4rem)]">
        {now && (
          <fieldset disabled={readOnly} className="min-w-0 space-y-3">
            <div className="flex items-end gap-2">
              <input
                type="color"
                aria-label={`Pick ${now.name}`}
                title={isHex(now.value) ? undefined : "Type this value below"}
                disabled={!!now.value && !isHex(now.value)}
                value={isHex(now.value) ? toHex6(now.value) : "#888888"}
                onChange={(e) => change(now.name, e.target.value)}
                className="h-10 w-12 shrink-0 cursor-pointer rounded border border-slate-300 disabled:cursor-not-allowed disabled:opacity-40"
              />
              <div className="min-w-0 flex-1">
                <Field label="Name">
                  <DraftInput value={now.name} onCommit={(v) => v.trim() && !(v.trim() in ds[now.in]) && change(v.trim(), now.value)} />
                </Field>
              </div>
            </div>
            <Field label="Value">
              <Input value={now.value} spellCheck={false} onChange={(e) => change(now.name, e.target.value)} />
            </Field>
          </fieldset>
        )}
        <div className="border border-slate-300 p-5" style={{ background: back, borderColor: color("border"), borderRadius: radius }}>
          <p style={{ color: ink, fontFamily: fonts.css(styleFont(ds, head ?? { name: "h3" })), fontWeight: head?.fontWeight ?? 600, fontSize: 22, lineHeight: 1.25 }}>{SAMPLE.heading}</p>
          <p className="mb-4 mt-2" style={{ color: color("text-muted") ?? ink, fontFamily: fonts.css(styleFont(ds, { name: "body" })), fontSize: 14, lineHeight: 1.5 }}>
            A short line of supporting text.
          </p>
          <div className="flex flex-wrap gap-2" style={{ fontFamily: fonts.css(styleFont(ds, { name: "body" })) }}>
            {color("primary") && button(color("primary"), color("primary-contrast") ?? "#ffffff", "Learn more")}
            {color("accent") && button(color("accent"), "#ffffff", "Contact us")}
          </div>
        </div>
        {checks.length > 0 && (
          <dl className="divide-y divide-slate-200 text-sm">
            {checks.map(([l, a, b]) => {
              const r = contrast(a, b);
              return (
                <div key={l} className="flex justify-between gap-3 py-2">
                  <dt className="text-slate-700">{l}</dt>
                  <dd className={cx("font-semibold", r >= 4.5 ? "text-emerald-700" : "text-red-700")}>
                    {r >= 4.5 ? "Easy to read" : "Hard to read"} · {(Math.floor(r * 10) / 10).toFixed(1)}:1
                  </dd>
                </div>
              );
            })}
          </dl>
        )}
        {now && !readOnly && (
          <Button type="button" variant="danger" onClick={remove}>
            Remove {now.name}
          </Button>
        )}
      </Card>
    </div>
  );
}
