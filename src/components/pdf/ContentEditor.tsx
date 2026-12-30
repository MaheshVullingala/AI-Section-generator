"use client";
import { useState } from "react";
import { same } from "@/lib/merge";
import { blockPreview, type PdfBlock, type PdfDoc } from "@/lib/pdf/types";
import { Button, Field, Input, Textarea, cx } from "../ui";

const TYPE_LABEL: Record<PdfBlock["type"], string> = {
  heading: "Heading",
  paragraph: "Paragraph",
  list: "List",
  table: "Table",
  figure: "Figure",
  callout: "Callout",
  specs: "Specs",
  quote: "Quote",
  cta: "Button",
};

/** Table rows as text: one row per line, cells split by " | ". */
const rowsToText = (rows: string[][]) => rows.map((r) => r.join(" | ")).join("\n");
const textToRows = (t: string) =>
  t
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => l.split("|").map((c) => c.trim()));
type Spec = Extract<PdfBlock, { type: "specs" }>["items"][number];
const specsToText = (items: Spec[]) => items.map((i) => (i.value || !i.label ? `${i.label}: ${i.value}` : i.label)).join("\n");
const textToSpecs = (t: string): Spec[] =>
  t
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => {
      const k = l.indexOf(":");
      return k < 0 ? { label: l.trim(), value: "" } : { label: l.slice(0, k).trim(), value: l.slice(k + 1).trim() };
    });

/** The text being typed in a box whose value is parsed: kept exactly as typed, so spaces and new lines aren't cleaned away mid-word. */
function useRawText<T>(value: T, format: (v: T) => string, parse: (t: string) => T, onChange: (v: T) => void) {
  const [raw, setRaw] = useState(() => format(value));
  const [last, setLast] = useState(value);
  if (value !== last) {
    setLast(value);
    // Changed from outside (e.g. the block moved): show the new value.
    if (!same(parse(raw), value)) setRaw(format(value));
  }
  return {
    value: raw,
    onChange: (e: { target: { value: string } }) => {
      setRaw(e.target.value);
      onChange(parse(e.target.value));
    },
  };
}
const joinCells = (cells: string[]) => cells.join(" | ");
const splitCells = (t: string) => t.split("|").map((c) => c.trim());
function CellsInput({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  return <Input {...useRawText(value, joinCells, splitCells, onChange)} />;
}
function RowsInput({ value, onChange }: { value: string[][]; onChange: (v: string[][]) => void }) {
  return <Textarea className="min-h-40 font-mono text-xs" {...useRawText(value, rowsToText, textToRows, onChange)} />;
}
function SpecsInput({ value, onChange }: { value: Spec[]; onChange: (v: Spec[]) => void }) {
  return <Textarea className="min-h-32" {...useRawText(value, specsToText, textToSpecs, onChange)} />;
}
const itemsToText = (items: string[]) => items.join("\n");
const textToItems = (t: string) => t.split("\n").map((l) => l.trim()).filter(Boolean);
function ItemsInput({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  return <Textarea {...useRawText(value, itemsToText, textToItems, onChange)} />;
}

/**
 * Edits the converted document's text: the title area, and every block in order.
 * Changes show in the preview straight away and never call Claude.
 */
export function ContentEditor({ doc, onChange }: { doc: PdfDoc; onChange: (doc: PdfDoc) => void }) {
  const setBlock = (i: number, b: PdfBlock) => onChange({ ...doc, blocks: doc.blocks.map((x, j) => (j === i ? b : x)) });
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= doc.blocks.length) return;
    const blocks = [...doc.blocks];
    [blocks[i], blocks[j]] = [blocks[j], blocks[i]];
    onChange({ ...doc, blocks });
  };
  const remove = (i: number) => onChange({ ...doc, blocks: doc.blocks.filter((_, j) => j !== i) });

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Label above the title">
          <Input value={doc.eyebrow} onChange={(e) => onChange({ ...doc, eyebrow: e.target.value.slice(0, 80) })} />
        </Field>
        <Field label="Title">
          <Input value={doc.title} onChange={(e) => onChange({ ...doc, title: e.target.value.slice(0, 240) })} />
        </Field>
        <Field label="Subtitle">
          <Input value={doc.subtitle} onChange={(e) => onChange({ ...doc, subtitle: e.target.value.slice(0, 300) })} />
        </Field>
        <Field label="Intro">
          <Textarea className="min-h-12" value={doc.summary} onChange={(e) => onChange({ ...doc, summary: e.target.value.slice(0, 800) })} />
        </Field>
      </div>
      <p className="text-xs text-slate-500">
        Text can use **bold**, *italic* and [link text](https://example.com). {doc.blocks.length} blocks from {doc.source.pages} pages.
      </p>
      <ol className="space-y-2">
        {doc.blocks.map((b, i) => (
          <li key={i} className="rounded-xl border border-slate-200 bg-white">
            <details>
              <summary className="flex cursor-pointer items-center gap-2 px-3 py-2 text-sm">
                <span className={cx("shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide", b.type === "heading" ? "bg-indigo-50 text-indigo-700" : "bg-slate-100 text-slate-600")}>
                  {TYPE_LABEL[b.type]}
                  {b.type === "heading" ? ` ${b.level}` : ""}
                </span>
                <span className="min-w-0 flex-1 truncate text-slate-700">{blockPreview(b)}</span>
              </summary>
              <div className="space-y-2 border-t border-slate-100 p-3">
                <BlockFields block={b} onChange={(nb) => setBlock(i, nb)} />
                <div className="flex gap-1">
                  <Button variant="secondary" className="py-1" onClick={() => move(i, -1)} disabled={i === 0}>
                    Up
                  </Button>
                  <Button variant="secondary" className="py-1" onClick={() => move(i, 1)} disabled={i === doc.blocks.length - 1}>
                    Down
                  </Button>
                  <Button variant="danger" className="ml-auto py-1" onClick={() => remove(i)}>
                    Remove
                  </Button>
                </div>
              </div>
            </details>
          </li>
        ))}
      </ol>
    </div>
  );
}

function BlockFields({ block: b, onChange }: { block: PdfBlock; onChange: (b: PdfBlock) => void }) {
  switch (b.type) {
    case "heading":
      return (
        <div className="flex gap-2">
          <select
            aria-label="Heading level"
            className="rounded-lg border border-slate-300 px-2 text-sm"
            value={b.level}
            onChange={(e) => onChange({ ...b, level: Number(e.target.value) as 2 | 3 | 4 })}
          >
            <option value={2}>Section</option>
            <option value={3}>Subsection</option>
            <option value={4}>Minor</option>
          </select>
          <Input value={b.text} onChange={(e) => onChange({ ...b, text: e.target.value })} />
        </div>
      );
    case "paragraph":
    case "quote":
      return <Textarea value={b.text} onChange={(e) => onChange({ ...b, text: e.target.value })} />;
    case "callout":
      return (
        <>
          <Input placeholder="Title (optional)" value={b.title ?? ""} onChange={(e) => onChange({ ...b, title: e.target.value })} />
          <Textarea value={b.text} onChange={(e) => onChange({ ...b, text: e.target.value })} />
        </>
      );
    case "list":
      return (
        <Field label="One item per line">
          <ItemsInput value={b.items} onChange={(items) => onChange({ ...b, items })} />
        </Field>
      );
    case "table":
      return (
        <>
          <Input placeholder="Caption (optional)" value={b.caption ?? ""} onChange={(e) => onChange({ ...b, caption: e.target.value })} />
          <Field label="Header row (cells split by |)">
            <CellsInput value={b.header} onChange={(header) => onChange({ ...b, header })} />
          </Field>
          <Field label="Rows: one per line, cells split by |">
            <RowsInput value={b.rows} onChange={(rows) => onChange({ ...b, rows })} />
          </Field>
        </>
      );
    case "specs":
      return (
        <>
          <Input placeholder="Title (optional)" value={b.title ?? ""} onChange={(e) => onChange({ ...b, title: e.target.value })} />
          <Field label="One per line: label: value">
            <SpecsInput value={b.items} onChange={(items) => onChange({ ...b, items })} />
          </Field>
        </>
      );
    case "figure":
      return (
        <div className="flex gap-3">
          {b.src ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={b.src} alt="" className="h-24 w-32 shrink-0 rounded border border-slate-200 object-contain" />
          ) : (
            <span className="grid h-24 w-32 shrink-0 place-items-center rounded border border-dashed border-slate-300 text-xs text-slate-500">No picture</span>
          )}
          <div className="min-w-0 flex-1 space-y-2">
            <Input aria-label="Alt text" placeholder="Alt text (read by screen readers)" value={b.alt} onChange={(e) => onChange({ ...b, alt: e.target.value })} />
            <Input aria-label="Caption" placeholder="Caption (optional)" value={b.caption ?? ""} onChange={(e) => onChange({ ...b, caption: e.target.value })} />
            <p className="text-xs text-slate-500">From page {b.page}.</p>
          </div>
        </div>
      );
    case "cta":
      return (
        <div className="grid gap-2 sm:grid-cols-2">
          <Input aria-label="Button text" value={b.label} onChange={(e) => onChange({ ...b, label: e.target.value })} />
          <Input aria-label="Link" value={b.href} onChange={(e) => onChange({ ...b, href: e.target.value })} />
        </div>
      );
  }
}
