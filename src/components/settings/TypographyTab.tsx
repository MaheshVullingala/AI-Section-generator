"use client";
import { type CSSProperties, useState } from "react";
import {
  addFontLinks,
  familyOf,
  fontRole,
  GOOGLE_FONTS,
  isHeadingStyle,
  lineRatio,
  resize,
  setFont,
  STANDARD_STYLES,
  styleFont,
  styleLabel,
  toPx,
  trackingEm,
  withUnit,
} from "@/lib/typeStyles";
import type { DesignSystem, TypographyToken } from "@/lib/types";
import { Button, Card, cx, DraftInput, Field, Input, Select, Textarea } from "../ui";
import { TokenRows } from "./TokenRows";
import type { SampleFonts } from "./useSampleFonts";

const MIN = 6;
const MAX = 200;
const WEIGHTS: [string, string][] = [
  ["300", "Light"],
  ["400", "Regular"],
  ["500", "Medium"],
  ["600", "Semibold"],
  ["700", "Bold"],
  ["800", "Extra bold"],
];

export const SAMPLE = {
  heading: "Design smarter products, faster",
  body: "Bring your ideas together in one place, so your team can move on to the next project with confidence.",
};

/** How a text style looks, as inline CSS for an example. */
export function sampleStyle(ds: DesignSystem, t: TypographyToken, fonts: SampleFonts): CSSProperties {
  const px = toPx(t.fontSize);
  return {
    fontFamily: fonts.css(styleFont(ds, t)),
    fontSize: px === null ? t.fontSize : `${px}px`,
    fontWeight: t.fontWeight,
    lineHeight: t.lineHeight || 1.4,
    letterSpacing: t.letterSpacing,
  };
}

/** A number that updates the example while it's typed. Values that aren't plain numbers are edited as text. */
function Measure({ label, value, raw, min, max, step, onNumber, onRaw, className }: { label: string; value: number | null; raw: string; min: number; max: number; step: number; onNumber: (n: number) => void; onRaw: (v: string) => void; className?: string }) {
  // Kept until it's finished: half a value could read as a plain number and swap the field while typing.
  if (value === null) return <DraftInput aria-label={label} value={raw} onCommit={(v) => v.trim() && onRaw(v.trim())} className={className} />;
  const ok = (v: string) => !!v.trim() && Number(v) >= min && Number(v) <= max;
  return (
    <DraftInput
      aria-label={label}
      type="number"
      min={min}
      max={max}
      step={step}
      value={String(value)}
      live={ok}
      onCommit={(v) => v.trim() && Number.isFinite(Number(v)) && onNumber(Math.min(max, Math.max(min, Number(v))))}
      className={className}
    />
  );
}

function StyleRow({ ds, t, text, fonts, open, readOnly, onToggle, onChange, onRemove, taken }: { ds: DesignSystem; t: TypographyToken; text: string; fonts: SampleFonts; open: boolean; readOnly: boolean; onToggle: () => void; onChange: (t: TypographyToken) => void; onRemove: () => void; taken: (name: string) => boolean }) {
  const px = toPx(t.fontSize);
  const label = styleLabel(t.name);
  const top = Math.max(isHeadingStyle(t.name) ? 96 : 40, px ?? 0);
  const weight = { normal: "400", bold: "700" }[t.fontWeight ?? "400"] ?? t.fontWeight ?? "400";
  return (
    <li className={cx("border-t border-slate-200 px-5 py-4 first:border-t-0", open && "bg-slate-50")}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h3 className="text-sm font-semibold text-slate-900">{label}</h3>
        <span className="text-sm text-slate-500">{t.name}</span>
        {!readOnly && (
          <button type="button" aria-expanded={open} aria-label={`${open ? "Close" : "Adjust"} ${label}`} onClick={onToggle} className="rounded px-1.5 py-1 text-sm font-medium text-indigo-700 hover:underline focus-visible:outline-2 focus-visible:outline-indigo-500">
            {open ? "Close" : "Adjust"}
          </button>
        )}
        <div className="ml-auto flex items-center gap-1.5 text-sm text-slate-500">
          <Measure label={`${label} size`} value={t.fontSize ? px : 16} raw={t.fontSize ?? ""} min={MIN} max={MAX} step={0.1} onNumber={(n) => onChange(resize(t, n))} onRaw={(v) => onChange({ ...t, fontSize: withUnit(v) })} className="max-w-24 text-right" />
          {px !== null && "px"}
        </div>
      </div>
      <p className="mt-2 overflow-hidden text-slate-900 [overflow-wrap:anywhere]" style={sampleStyle(ds, t, fonts)}>
        {text}
      </p>
      {open && (
        <div className="mt-4 grid gap-4 border-t border-dashed border-slate-300 pt-4 sm:grid-cols-2 lg:grid-cols-4">
          {px !== null && (
            <div className="sm:col-span-2 lg:col-span-4">
              <Field label="Size">
                <input type="range" min={8} max={top} step={0.1} value={px} onChange={(e) => onChange(resize(t, Number(e.target.value)))} className="block w-full accent-indigo-600" />
              </Field>
            </div>
          )}
          <Field label="Weight">
            <Select value={weight} onChange={(e) => onChange({ ...t, fontWeight: e.target.value })}>
              {WEIGHTS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l} ({v})
                </option>
              ))}
              {!WEIGHTS.some(([v]) => v === weight) && <option>{weight}</option>}
            </Select>
          </Field>
          <Field group label="Line height" help="Times the text size.">
            <Measure label="Line height" value={t.lineHeight ? lineRatio(t) : 1.4} raw={t.lineHeight ?? ""} min={0.8} max={3} step={0.05} onNumber={(n) => onChange({ ...t, lineHeight: String(n) })} onRaw={(lineHeight) => onChange({ ...t, lineHeight })} />
          </Field>
          <Field group label="Letter spacing" help="Times the text size. 0 is normal.">
            <Measure label="Letter spacing" value={trackingEm(t)} raw={t.letterSpacing ?? ""} min={-0.2} max={1} step={0.01} onNumber={(n) => onChange({ ...t, letterSpacing: n ? `${n}em` : undefined })} onRaw={(letterSpacing) => onChange({ ...t, letterSpacing })} />
          </Field>
          <Field label="Style name">
            <DraftInput value={t.name} onCommit={(v) => v.trim() && !taken(v.trim()) && onChange({ ...t, name: v.trim() })} />
          </Field>
          <div className="flex flex-wrap items-center gap-3 text-sm sm:col-span-2 lg:col-span-4">
            {t.fontFamily && (
              <>
                <span className="text-slate-600">This style has its own font: {familyOf(t.fontFamily)}.</span>
                <Button type="button" variant="ghost" onClick={() => onChange({ ...t, fontFamily: undefined })}>
                  Use the {isHeadingStyle(t.name) ? "heading" : "body"} font
                </Button>
              </>
            )}
            <Button type="button" variant="danger" className="ml-auto" onClick={onRemove}>
              Remove style
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

/** Font links, one per line. Keeps the text as typed (new lines included) while it's being edited. */
function FontLinks({ value, onChange, ...props }: { value: string[]; onChange: (v: string[]) => void; "aria-describedby"?: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <Textarea
      {...props}
      spellCheck={false}
      value={draft ?? value.join("\n")}
      onChange={(e) => {
        setDraft(e.target.value);
        onChange(e.target.value.split("\n").map((s) => s.trim()).filter(Boolean));
      }}
      onBlur={() => setDraft(null)}
    />
  );
}

const roleLabel = (role: string) => `${role.charAt(0).toUpperCase()}${role.slice(1).replace(/[-_]+/g, " ")}${/font/i.test(role) ? "" : " font"}`;

export function TypographyTab({ ds, onChange, fonts, readOnly }: { ds: DesignSystem; onChange: (ds: DesignSystem) => void; fonts: SampleFonts; readOnly: boolean }) {
  const [group, setGroup] = useState<"heading" | "body">("heading");
  const [open, setOpen] = useState<number | null>(null);
  const [text, setText] = useState(SAMPLE);
  // The database doesn't keep the order, so headings are put first here.
  const roles = Object.keys(ds.fonts).length ? Object.keys(ds.fonts).sort((a, b) => Number(/head|display|title/i.test(b)) - Number(/head|display|title/i.test(a))) : ["heading", "body"];
  const rows = ds.typography.map((t, i) => ({ t, i })).filter(({ t }) => isHeadingStyle(t.name) === (group === "heading"));
  const missing = [...new Set([...Object.values(ds.fonts), ...ds.typography.map((t) => t.fontFamily ?? "")].filter((f) => f && !fonts.arrives(f)).map(familyOf))];
  const fixed = addFontLinks(ds, missing);
  const fixable = fixed.fontImports.length > ds.fontImports.length;
  const setStyle = (i: number, t: TypographyToken) => onChange({ ...ds, typography: ds.typography.map((x, j) => (j === i ? t : x)) });
  const taken = (name: string) => ds.typography.some((t) => t.name.toLowerCase() === name.toLowerCase());
  const addStyle = () => {
    const stem = group === "heading" ? "heading" : "text";
    let n = 1;
    while (taken(`${stem}-${n}`)) n++;
    onChange({ ...ds, typography: [...ds.typography, { name: `${stem}-${n}`, fontSize: group === "heading" ? "32px" : "16px", fontWeight: "400", lineHeight: group === "heading" ? "1.2" : "1.6" }] });
    setOpen(ds.typography.length);
  };
  return (
    <div className="space-y-5">
      <Card className="space-y-4">
        <fieldset disabled={readOnly} className="grid min-w-0 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {roles.map((role) => {
            const now = familyOf(ds.fonts[role]);
            return (
              <Field key={role} label={roleLabel(role)}>
                <Select value={now} onChange={(e) => e.target.value in GOOGLE_FONTS && onChange(setFont(ds, role, e.target.value))}>
                  {!(now in GOOGLE_FONTS) && <option value={now}>{now || "Choose…"}</option>}
                  {Object.keys(GOOGLE_FONTS).map((f) => (
                    <option key={f}>{f}</option>
                  ))}
                </Select>
              </Field>
            );
          })}
        </fieldset>
        {missing.length > 0 && (
          <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <p className="min-w-0 flex-1 basis-72">
              {missing.join(", ")} {fonts.unread
                ? "couldn't be checked, because one of the font links can't be read from here. The examples may show a substitute font. Check the link, or look at a section's preview."
                : fixable
                  ? "has no font link, so the examples and your sections may show a substitute font."
                  : "didn't load from your font links, so the examples and your sections may show a substitute font. Check the links below, or pick another font."}
            </p>
            {fixable && !readOnly && (
              <Button type="button" variant="secondary" onClick={() => onChange(fixed)}>
                Add a Google Fonts link
              </Button>
            )}
          </div>
        )}
        <details className="text-sm">
          <summary className="cursor-pointer font-medium text-slate-700">Use a font that isn&apos;t in the list</summary>
          <fieldset disabled={readOnly} className="mt-3 grid min-w-0 gap-6 md:grid-cols-2">
            <Field group label="Fonts" help="The font's name, then substitutes. Example: 'Acme Sans', Arial, sans-serif">
              <TokenRows label="Font" values={ds.fonts} onChange={(v) => onChange({ ...ds, fonts: v })} addLabel="Add font" />
            </Field>
            <Field label="Font links" help="One stylesheet address per line, for example from Google Fonts. Added to exports.">
              <FontLinks value={ds.fontImports} onChange={(fontImports) => onChange({ ...ds, fontImports })} />
            </Field>
          </fieldset>
        </details>
      </Card>

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div role="group" aria-label="Text styles" className="inline-flex rounded-lg bg-slate-200 p-1">
          {(
            [
              ["heading", "Headings"],
              ["body", "Body text"],
            ] as const
          ).map(([g, l]) => (
            <button
              key={g}
              type="button"
              aria-pressed={group === g}
              onClick={() => {
                setGroup(g);
                setOpen(null);
              }}
              className={cx("rounded-md px-3.5 py-1.5 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-indigo-500", group === g ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900")}
            >
              {l}
            </button>
          ))}
        </div>
        <div className="w-full sm:w-96">
          <Field label="Sample text">
            <Input value={text[group]} onChange={(e) => setText({ ...text, [group]: e.target.value })} />
          </Field>
        </div>
      </div>

      <fieldset disabled={readOnly} className="min-w-0 space-y-4">
        {rows.length > 0 ? (
          <ul className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[var(--f-shadow)]">
            {rows.map(({ t, i }) => (
              <StyleRow
                key={i}
                ds={ds}
                t={t}
                text={text[group] || SAMPLE[group]}
                fonts={fonts}
                open={open === i}
                readOnly={readOnly}
                taken={(name) => ds.typography.some((x, j) => j !== i && x.name.toLowerCase() === name.toLowerCase())}
                onToggle={() => setOpen(open === i ? null : i)}
                onChange={(next) => {
                  // Renaming can move a style to the other group: follow it there.
                  if (next.name !== t.name) setGroup(isHeadingStyle(next.name) ? "heading" : "body");
                  setStyle(i, next);
                }}
                onRemove={() => {
                  setOpen(null);
                  onChange({ ...ds, typography: ds.typography.filter((_, j) => j !== i) });
                }}
              />
            ))}
          </ul>
        ) : (
          <Card className="space-y-3">
            <p className="font-semibold text-slate-900">{ds.typography.length ? `No ${group === "heading" ? "heading" : "body"} styles yet` : "No text sizes yet"}</p>
            <p className="max-w-2xl text-sm text-slate-600">
              {ds.typography.length
                ? "Add one below."
                : "Imagio chooses the sizes for each design by itself. To keep them the same everywhere, start from a standard set of headings and body text, then adjust it. New designs will use these sizes."}
            </p>
            {!ds.typography.length && !readOnly && (
              <Button type="button" onClick={() => onChange({ ...ds, typography: STANDARD_STYLES.map((t) => ({ ...t })) })}>
                Add standard styles
              </Button>
            )}
          </Card>
        )}
        {!readOnly && (
          <Button type="button" variant="secondary" onClick={addStyle}>
            {group === "heading" ? "Add heading style" : "Add body style"}
          </Button>
        )}
      </fieldset>
      {/* Which font a style follows is by its name, so say when a role is missing. */}
      {rows.some(({ t }) => !t.fontFamily && !fontRole(ds, t.name)) && <p className="text-sm text-slate-600">Pick a font above to see these styles in it.</p>}
    </div>
  );
}
