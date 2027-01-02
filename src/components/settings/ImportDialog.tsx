"use client";
import { useState } from "react";
import { applyImport, importChanges, type ImportMode, readTokens } from "@/lib/importTokens";
import { tokensToCss } from "@/lib/tokens";
import type { DesignSystem } from "@/lib/types";
import { Button, cx, Field, Portal, Textarea, useDialog } from "../ui";

const names = (list: string[]) => (list.length > 8 ? `${list.slice(0, 8).join(", ")} and ${list.length - 8} more` : list.join(", "));

/** Brings in tokens from text or a file. Shows what would change, and what would go, before anything does. */
export function ImportDialog({ ds, onApply, onClose }: { ds: DesignSystem; onApply: (ds: DesignSystem) => void; onClose: () => void }) {
  const box = useDialog(onClose);
  const [view, setView] = useState<"import" | "css">("import");
  const [raw, setRaw] = useState("");
  const [mode, setMode] = useState<ImportMode>("add");
  const [found, setFound] = useState<DesignSystem | null>(null);
  const [error, setError] = useState("");

  const read = (text: string) => {
    setError("");
    setFound(null);
    try {
      setFound(readTokens(text));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't read that.");
    }
  };
  const next = found && applyImport(ds, found, mode);
  const changes = next ? importChanges(ds, next) : [];
  const gone = changes.some((c) => c.removed.length);

  return (
    <Portal>
      <div className="fixed inset-0 z-50 grid place-items-center p-4">
        <button type="button" aria-label="Close import" className="absolute inset-0 cursor-default bg-black/45" onClick={onClose} tabIndex={-1} />
        <div ref={box} role="dialog" aria-modal="true" aria-label="Import a design system" className="relative flex max-h-full w-full max-w-2xl flex-col gap-4 overflow-y-auto rounded-2xl bg-[var(--t-white)] p-6 shadow-2xl">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-bold text-slate-900">Import a design system</h2>
            <Button type="button" variant="ghost" onClick={onClose}>
              Close
            </Button>
          </div>
          <div role="group" aria-label="View" className="flex gap-2">
            {(
              [
                ["import", "Import values"],
                ["css", "See current CSS"],
              ] as const
            ).map(([v, l]) => (
              <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={cx("rounded-full border px-3 py-1.5 text-sm", view === v ? "border-indigo-600 bg-indigo-50 text-indigo-700" : "border-slate-300 text-slate-700 hover:border-slate-400")}>
                {l}
              </button>
            ))}
          </div>
          {view === "css" ? (
            <pre tabIndex={0} className="max-h-96 overflow-auto rounded-md bg-slate-100 p-3 font-mono text-xs text-slate-900">
              {tokensToCss(ds)}
            </pre>
          ) : (
            <>
              <Field label="Paste JSON tokens or CSS variables" help="Design Tokens, Tokens Studio, plain JSON, or a block of CSS variables. Imagio works out which it is.">
                <Textarea
                  value={raw}
                  onChange={(e) => {
                    setRaw(e.target.value);
                    setFound(null);
                    setError("");
                  }}
                  spellCheck={false}
                  className="min-h-40 font-mono text-xs"
                  placeholder={":root {\n  --color-primary: #4f46e5;\n  --font-heading: 'Inter', sans-serif;\n}"}
                />
              </Field>
              <div className="flex flex-wrap items-center gap-3">
                <Button type="button" variant="secondary" disabled={!raw.trim()} onClick={() => read(raw)}>
                  Check what changes
                </Button>
                <label className="text-sm text-slate-700">
                  <span className="mr-2">or choose a file</span>
                  <input
                    type="file"
                    accept=".json,.css,application/json,text/css"
                    className="max-w-60 text-sm"
                    onChange={async (e) => {
                      const input = e.target;
                      const file = input.files?.[0];
                      if (!file) return;
                      const text = await file.text();
                      input.value = ""; // the same file can be chosen again
                      setRaw(text);
                      read(text);
                    }}
                  />
                </label>
              </div>
              {error && (
                <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
                  {error}
                </p>
              )}
              {found && (
                <div className="space-y-3">
                  <fieldset className="space-y-1.5 text-sm text-slate-800">
                    <legend className="mb-1 font-medium">What should happen to the values you have now?</legend>
                    <label className="flex items-center gap-2">
                      <input type="radio" name="import-mode" checked={mode === "add"} onChange={() => setMode("add")} />
                      Keep them, and add or update what&apos;s in the file
                    </label>
                    <label className="flex items-center gap-2">
                      <input type="radio" name="import-mode" checked={mode === "replace"} onChange={() => setMode("replace")} />
                      Replace each group the file has
                    </label>
                  </fieldset>
                  <div role="status" className="rounded-md bg-slate-100 px-3 py-2 text-sm text-slate-800">
                    {changes.length ? (
                      <ul className="space-y-1.5">
                        {changes.map((c) => (
                          <li key={c.label}>
                            <b>{c.label}:</b> {[c.added.length && `${c.added.length} new`, c.changed.length && `${c.changed.length} changed`, c.removed.length && `${c.removed.length} removed`].filter(Boolean).join(", ")}
                            {c.removed.length > 0 && <span className="block text-red-700">Removes {names(c.removed)}</span>}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      "Nothing changes: you already have all of these values."
                    )}
                  </div>
                  <div className="flex items-center justify-end gap-3">
                    <span className="text-xs text-slate-500">You can undo this. Nothing is stored until you save.</span>
                    <Button
                      type="button"
                      disabled={!changes.length}
                      onClick={() => {
                        if (next) onApply(next);
                        onClose();
                      }}
                    >
                      {gone ? "Replace" : "Import"}
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </Portal>
  );
}
