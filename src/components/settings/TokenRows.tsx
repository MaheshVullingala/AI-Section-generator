"use client";
import type { ReactNode } from "react";
import { fromPx, toPx, withUnit } from "@/lib/typeStyles";
import { Button, DraftInput, Select } from "../ui";

type Values = Record<string, string>;

/** The same values with entry `i` renamed or changed, in the same order. */
export const setEntry = (values: Values, i: number, name: string, value: string): Values => Object.fromEntries(Object.entries(values).map((e, j) => (j === i ? [name, value] : e)));
export function freeName(values: Values, stem = "new") {
  let n = Object.keys(values).length + 1;
  while (`${stem}-${n}` in values) n++;
  return `${stem}-${n}`;
}

const SIZES = ["none", "3xs", "2xs", "xs", "sm", "md", "lg", "xl", "2xl", "3xl", "4xl", "5xl", "6xl"];
/** Small to large by the usual names, since the database doesn't keep the order. Other names stay where they are. */
const rank = (name: string) => (SIZES.includes(name) ? SIZES.indexOf(name) : name === "full" ? 99 : 50);

/** Named values as rows: a drawing of the value, its name, and the value itself. */
export function TokenRows({
  label,
  values,
  onChange,
  draw,
  slider,
  presets,
  length,
  addLabel,
  start = "",
}: {
  label: string;
  values: Values;
  onChange: (v: Values) => void;
  draw?: (value: string) => ReactNode;
  /** Largest pixel value of a slider, for plain sizes. */
  slider?: number;
  presets?: Record<string, string>;
  /** The values are sizes: a bare number gets "px". */
  length?: boolean;
  addLabel: string;
  start?: string;
}) {
  const entries = Object.entries(values).sort(([a], [b]) => rank(a) - rank(b));
  const put = (from: string, name: string, value: string) => onChange(setEntry(values, Object.keys(values).indexOf(from), name, value));
  return (
    <div role="group" aria-label={label}>
      {entries.map(([name, value], i) => {
        const px = slider ? toPx(value) : null;
        const preset = presets && (Object.keys(presets).find((p) => presets[p] === value) ?? "Custom");
        return (
          <div key={i} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-slate-200 py-3 first:border-t-0">
            {draw && (
              <div aria-hidden className="min-w-0 basis-full sm:min-w-32 sm:flex-1 sm:basis-32">
                {draw(value)}
              </div>
            )}
            <DraftInput
              aria-label={`${label} name`}
              value={name}
              onCommit={(v) => {
                const k = v.trim();
                // A name that's taken would replace the other value, so the old name stays.
                if (k && !(k in values)) put(name, k, value);
              }}
              className="max-w-32"
            />
            {slider && px !== null && (
              <input
                type="range"
                aria-label={`${name} slider`}
                min={0}
                max={Math.max(slider, px)}
                value={px}
                onChange={(e) => put(name, name, fromPx(Number(e.target.value), value))}
                className="hidden w-40 accent-indigo-600 lg:block"
              />
            )}
            {presets && (
              <Select aria-label={`${name} preset`} value={preset} onChange={(e) => e.target.value in presets && put(name, name, presets[e.target.value])} className="max-w-32">
                {Object.keys(presets).map((p) => (
                  <option key={p}>{p}</option>
                ))}
                {preset === "Custom" && <option>Custom</option>}
              </Select>
            )}
            <DraftInput
              aria-label={`${name} value`}
              value={value}
              live={() => !length}
              onCommit={(v) => put(name, name, length ? withUnit(v) : v)}
              className={length ? "max-w-28" : "min-w-0 flex-1 basis-32"}
            />
            <Button variant="danger" type="button" aria-label={`Remove ${name}`} onClick={() => onChange(Object.fromEntries(Object.entries(values).filter(([k]) => k !== name)))}>
              ×
            </Button>
          </div>
        );
      })}
      <Button variant="secondary" type="button" className="mt-2" onClick={() => onChange({ ...values, [freeName(values)]: start })}>
        {addLabel}
      </Button>
    </div>
  );
}
