"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { buildSnippet, buildStandalonePage, downloadFile, pasteSteps } from "@/lib/export";
import type { DesignSystem, SectionCode } from "@/lib/types";
import { Button, Card, cx } from "./ui";

type Tab = "full" | "html" | "css" | "js";


/** An Export button that opens the export options in a side drawer, out of the editor's way. */
export function ExportButton(props: { code: SectionCode; designSystem: DesignSystem; rootClass: string; title: string; targetCms?: string }) {
  const [open, setOpen] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-lg bg-[var(--f-ink)] px-3 py-1 text-sm font-semibold text-[var(--f-on-ink)] hover:opacity-90"
        aria-haspopup="dialog"
      >
        Export
      </button>
      {open &&
        createPortal(
          <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label="Export">
            <button type="button" aria-label="Close export" className="absolute inset-0 cursor-default bg-slate-900/30" onClick={() => setOpen(false)} tabIndex={-1} />
            <div className="relative flex h-full w-full max-w-xl flex-col gap-3 overflow-y-auto bg-[var(--t-white)] p-5 shadow-2xl">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold text-slate-900">Export “{props.title}”</h2>
                <button ref={closeRef} type="button" onClick={() => setOpen(false)} className="rounded-full px-3 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-100">
                  Close
                </button>
              </div>
              <ExportPanel {...props} bare />
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

export function ExportPanel({
  code,
  designSystem,
  rootClass,
  title,
  targetCms,
  bare,
}: {
  code: SectionCode;
  designSystem: DesignSystem;
  rootClass: string;
  title: string;
  targetCms?: string;
  /** Without the card frame and heading (inside the Export drawer). */
  bare?: boolean;
}) {
  const [tab, setTab] = useState<Tab>("full");
  const [includeTokens, setIncludeTokens] = useState(true);
  const [copied, setCopied] = useState("");
  const snippet = buildSnippet(code, designSystem, rootClass, { includeTokens });
  const text = tab === "full" ? snippet : tab === "html" ? code.html : tab === "css" ? code.css : code.js;
  const fileBase =
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "section";

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(tab);
      setTimeout(() => setCopied(""), 1500);
    } catch {
      setCopied("error");
    }
  };

  const Frame = bare ? "div" : Card;
  return (
    <Frame className="space-y-3">
      {targetCms !== undefined && <p className="rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-900">{pasteSteps(targetCms)}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {bare ? <span /> : <h3 className="font-semibold text-slate-900">Export</h3>}
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={includeTokens} onChange={(e) => setIncludeTokens(e.target.checked)} />
          Include design tokens in the snippet
        </label>
      </div>
      <p className="text-xs text-slate-500">Turn tokens off if the site already defines the same CSS variables globally. The standalone page always includes them.</p>
      <div className="flex flex-wrap gap-1">
        {(
          [
            ["full", "Full code"],
            ["html", "HTML"],
            ["css", "CSS"],
            ["js", "JS"],
          ] as [Tab, string][]
        ).map(([t, label]) => (
          <button key={t} onClick={() => setTab(t)} className={cx("rounded-md px-3 py-1.5 text-sm", tab === t ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-700")}>
            {label}
          </button>
        ))}
      </div>
      <pre className="max-h-80 overflow-auto rounded-md bg-slate-900 p-3 text-xs leading-relaxed text-slate-100">{text || "(empty)"}</pre>
      <div className="flex flex-wrap gap-2">
        <Button onClick={copy}>{copied === tab ? "Copied" : copied === "error" ? "Copy failed" : "Copy code"}</Button>
        <Button variant="secondary" onClick={() => downloadFile(`${fileBase}-snippet.html`, snippet)}>
          Download snippet .html
        </Button>
        <Button variant="secondary" onClick={() => downloadFile(`${fileBase}.html`, buildStandalonePage(code, designSystem, rootClass, title))}>
          Download standalone page
        </Button>
      </div>
    </Frame>
  );
}
