"use client";
import { publishAllowance } from "@/lib/allowance";
import { authHeaders } from "@/lib/supabase";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { checkSection, fixIssuesInstruction } from "@/lib/check";
import { compileScene } from "@/lib/scene/compile";
import { duplicateNode, findNode, findParent, moveNode, removeNode, updateNode } from "@/lib/scene/ops";
import { minimalPatch, rebasePatch } from "@/lib/refine/edit";
import type { Scene } from "@/lib/scene/types";
import { uid } from "@/lib/tokens";
import { registerWork, whileBusy } from "@/lib/unsaved";
import type { Allowance, DesignSystem, SavedSection, SectionCode, SectionVersion } from "@/lib/types";
import { ExportButton } from "../ExportPanel";
import { Preview } from "../Preview";
import { Button, Card, Spinner, Textarea, cx } from "../ui";
import { Inspector } from "./Inspector";
import { Layers } from "./Layers";

const QUICK_ACTIONS = [
  "Improve the mobile layout",
  "Increase contrast and readability",
  "Tighten spacing",
  "Add tasteful motion",
  "Run an accessibility pass and fix issues",
  "Make the copy shorter and punchier",
  "Make the primary CTA more prominent",
];

export function makeVersion(code: SectionCode, instruction: string, issues: string[] = [], scene?: Scene): SectionVersion {
  return { id: uid("v"), scene, html: code.html, css: code.css, js: code.js, instruction, issues, createdAt: Date.now() };
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await whileBusy(fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...(await authHeaders()) }, body: JSON.stringify(body) }));
  const data = await res.json().catch(() => ({}));
  publishAllowance((data as { allowance?: Allowance }).allowance);
  if (!res.ok) throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  return data as T;
}

function Issues({ issues }: { issues: string[] }) {
  return (
    <div className="rounded-md bg-amber-50 p-3 text-xs text-amber-900">
      <p className="mb-1 font-semibold">Quality check found {issues.length} issue{issues.length > 1 ? "s" : ""}</p>
      <ul className="list-disc space-y-0.5 pl-4">
        {issues.map((i) => (
          <li key={i}>{i}</li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The editing workspace: preview with click-to-select, layers, inspector, Claude refinements,
 * version history and export. Manual edits collect in a draft with undo/redo until saved as a version.
 * The draft is stored with the section as you edit, so leaving the page never loses it.
 */
export function SectionEditor({
  section,
  designSystem,
  onCommit,
  onBackToVariants,
  initialVersion,
  hideRefinePanel,
  onWorkingSceneChange,
  onSelectionChange,
  onAskInChat,
  onDraftChange,
  clearSelection = 0,
}: {
  section: SavedSection;
  designSystem: DesignSystem;
  /** Adds a version. keepDraft: the unsaved edits on screen aren't part of it, so they stay as a draft. */
  onCommit: (version: SectionVersion, opts: { keepDraft: boolean }) => void;
  onBackToVariants?: () => void;
  initialVersion?: number;
  /** When a chat drives refinements, the built-in refine panel is hidden. */
  hideRefinePanel?: boolean;
  /** Reports the design on screen, and whether it has unsaved edits. */
  onWorkingSceneChange?: (scene: Scene | undefined, unsaved: boolean) => void;
  onSelectionChange?: (id: string | null) => void;
  /** When a chat drives refinements, sends the person there to ask about the selected element. */
  onAskInChat?: () => void;
  /** Stores hand edits that aren't a version yet (undefined clears them). */
  onDraftChange: (draft: SavedSection["draft"]) => void;
  /** Clears the selected element whenever this number changes. */
  clearSelection?: number;
}) {
  // Opens on the stored draft and the version it was made on, so unsaved edits are never out of sight.
  const [versionIdx, setVersionIdx] = useState(() => {
    const drafted = section.draft ? section.versions.findIndex((v) => v.id === section.draft!.baseVersionId) : -1;
    return initialVersion ?? (drafted >= 0 ? drafted : section.versions.length - 1);
  });
  // Draft states; last is current.
  const [history, setHistory] = useState<Scene[]>(() => {
    const d = section.draft;
    return d && section.versions[versionIdx]?.id === d.baseVersionId ? [d.scene] : [];
  });
  const [future, setFuture] = useState<Scene[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [cleared, setCleared] = useState(clearSelection);
  if (cleared !== clearSelection) {
    setCleared(clearSelection);
    setSelectedId(null);
  }
  const [mode, setMode] = useState<"edit" | "interact">("edit");
  const [panel, setPanel] = useState<"design" | "refine">("design");
  /** Which half of the side panel shows: the selected element, or the layer tree. */
  const [side, setSide] = useState<"design" | "layers">("design");
  const [instruction, setInstruction] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const version = section.versions[versionIdx];
  const scene = history.length ? history[history.length - 1] : version.scene;
  const dirty = history.length > 0;
  const rootClass = section.id;

  const code = useMemo<SectionCode>(() => (scene ? compileScene(scene, { rootClass }) : version), [scene, rootClass, version]);
  const editorCode = useMemo<SectionCode | null>(() => (scene ? compileScene(scene, { rootClass, editor: true }) : null), [scene, rootClass]);
  const issues = useMemo(() => (dirty ? checkSection(code, rootClass, section.spec) : (version.issues ?? [])), [dirty, code, rootClass, section.spec, version.issues]);
  const selected = scene && selectedId ? findNode(scene, selectedId) : null;

  /** The design on screen right now, for replies that arrive after more edits. */
  const live = useRef({ scene, dirty });
  useEffect(() => {
    live.current = { scene, dirty };
    onWorkingSceneChange?.(scene, dirty);
  }, [scene, dirty, onWorkingSceneChange]);

  // Keep the draft stored with the section, shortly after each edit and when the editor closes.
  const saveDraftRef = useRef(onDraftChange);
  useEffect(() => {
    saveDraftRef.current = onDraftChange;
  }, [onDraftChange]);
  const draft = dirty && scene ? { baseVersionId: version.id, scene } : undefined;
  const pendingDraft = useRef<SavedSection["draft"] | null>(null);
  const flushDraft = useCallback(() => {
    if (pendingDraft.current === null) return;
    const d = pendingDraft.current;
    pendingDraft.current = null;
    saveDraftRef.current(d);
  }, []);
  useEffect(() => {
    const stored = section.draft;
    if (draft?.scene === stored?.scene && draft?.baseVersionId === stored?.baseVersionId) {
      pendingDraft.current = null;
      return;
    }
    pendingDraft.current = draft;
    const t = setTimeout(flushDraft, 600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [history]);
  useEffect(() => flushDraft, [flushDraft]);
  useEffect(() => {
    // Warn only while the latest edits haven't been handed to storage yet.
    const onLeave = (e: BeforeUnloadEvent) => {
      if (pendingDraft.current === null) return;
      flushDraft();
      e.preventDefault();
    };
    window.addEventListener("beforeunload", onLeave);
    const unregister = registerWork({ unsaved: () => pendingDraft.current !== null, save: async () => flushDraft(), discard: () => void (pendingDraft.current = null) });
    return () => {
      window.removeEventListener("beforeunload", onLeave);
      unregister();
    };
  }, [flushDraft]);
  useEffect(() => onSelectionChange?.(selected ? selected.id : null), [selected, onSelectionChange]);

  const edit = (next: Scene) => {
    setHistory((h) => [...h.slice(-49), next]);
    setFuture([]);
  };
  const undo = () => {
    if (!history.length) return;
    setFuture((f) => [history[history.length - 1], ...f]);
    setHistory((h) => h.slice(0, -1));
  };
  const redo = () => {
    if (!future.length) return;
    setHistory((h) => [...h, future[0]]);
    setFuture((f) => f.slice(1));
  };

  /** Adds a version after the newest one, whichever version it was made from. */
  const commit = (s: Scene, label: string, opts: { issues?: string[]; keepDraft?: boolean } = {}) => {
    const compiled = compileScene(s, { rootClass });
    const from = versionIdx < section.versions.length - 1 ? ` (from v${versionIdx + 1})` : "";
    if (!opts.keepDraft) pendingDraft.current = null;
    onCommit(makeVersion(compiled, label + from, opts.issues ?? checkSection(compiled, rootClass, section.spec), s), { keepDraft: !!opts.keepDraft });
  };

  const askClaude = async (text: string, focusNodeId?: string) => {
    if (!scene || !text.trim()) return;
    setBusy(true);
    setError("");
    try {
      const res = await postJson<{ scene: Scene; issues: string[] }>("/api/refine", {
        designSystem,
        spec: section.spec,
        rootClass,
        scene,
        instruction: text,
        focusNodeId,
      });
      const label = text.startsWith("Fix these issues")
        ? "Fix quality-check issues"
        : focusNodeId
          ? `${findNode(scene, focusNodeId)?.name || focusNodeId}: ${text}`
          : text;
      // Edits made while waiting: put the change on top of them, or keep them as a draft if both touched the same element.
      const now = live.current;
      const edited = now.dirty && now.scene !== scene && now.scene;
      const merged = edited ? rebasePatch(scene, edited, minimalPatch(scene, res.scene)) : null;
      if (merged?.ok) commit(merged.scene, label);
      else commit(res.scene, label, { issues: res.issues, keepDraft: !!merged });
      if (focusNodeId && !findNode(res.scene, focusNodeId)) setSelectedId(null);
      setInstruction("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const onSelect = useCallback((id: string) => {
    setSelectedId(id);
    setPanel("design");
    setSide("design");
  }, []);
  const editorBinding = useMemo(() => ({ selectedId, onSelect }), [selectedId, onSelect]);

  const switchVersion = (i: number) => {
    if (dirty && !window.confirm("Discard your draft edits?")) return;
    setHistory([]);
    setFuture([]);
    setVersionIdx(i);
  };

  const modeToggle = scene ? (
    <div className="mr-2 inline-flex rounded-lg bg-slate-100 p-0.5" role="group" aria-label="Preview mode">
      {(["edit", "interact"] as const).map((m) => (
        <button
          key={m}
          type="button"
          aria-pressed={mode === m}
          onClick={() => setMode(m)}
          className={cx("rounded-md px-3 py-1 text-sm font-medium", mode === m ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900")}
        >
          {m === "edit" ? "Edit" : "Preview"}
        </button>
      ))}
    </div>
  ) : null;

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-4">
        {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <Preview
          code={mode === "edit" && editorCode ? editorCode : code}
          designSystem={designSystem}
          rootClass={rootClass}
          breakpoints={section.spec.breakpoints}
          editor={mode === "edit" && scene ? editorBinding : undefined}
          toolbarExtra={modeToggle}
          toolbarEnd={<ExportButton code={code} designSystem={designSystem} rootClass={rootClass} title={section.title} targetCms={section.spec.constraints?.targetCms} />}
        />
        {!scene && (
          <p className="rounded-md bg-slate-100 px-3 py-2 text-sm text-slate-600">
            {"interactive" in section && section.interactive
              ? "This is an interactive image. Change its parts, effects and motion with Edit in Image studio at the top; an Imagio refinement here would replace it with a regular design."
              : "pdf" in section && section.pdf
              ? "This page was converted from a PDF. Edit its text and look with Edit on PDF to HTML at the top; an Imagio refinement here would replace it with a regular design."
              : "This version was made before the visual editor, so it can only be refined with Imagio. Any refinement creates an editable version."}
          </p>
        )}
        {scene && (
          <div className="sticky bottom-4 z-20 mx-auto flex w-fit max-w-full flex-wrap items-center gap-1 rounded-2xl bg-[var(--f-dock)] p-1.5 text-sm text-[var(--f-dock-mut)] shadow-[var(--f-shadow-lg)]" role="toolbar" aria-label="Edit history">
            <button type="button" onClick={undo} disabled={!history.length} aria-label="Undo" title="Undo" className="grid h-9 w-9 place-items-center rounded-xl hover:bg-[var(--f-dock-on)] hover:text-[var(--f-dock-ink)] disabled:opacity-40">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden><path d="M5 3L2 6l3 3M2 6h8a4 4 0 010 8H7" /></svg>
            </button>
            <button type="button" onClick={redo} disabled={!future.length} aria-label="Redo" title="Redo" className="grid h-9 w-9 place-items-center rounded-xl hover:bg-[var(--f-dock-on)] hover:text-[var(--f-dock-ink)] disabled:opacity-40">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden><path d="M11 3l3 3-3 3M14 6H6a4 4 0 000 8h3" /></svg>
            </button>
            <span className="mx-1 h-5 w-px bg-current opacity-30" aria-hidden />
            {dirty ? (
              <>
                <span className="px-2 text-amber-300" title="Your edits are kept as a draft until you save them as a version.">Unsaved edits</span>
                <button type="button" onClick={() => commit(scene, "Manual edits")} className="rounded-xl bg-[var(--f-dock-ink)] px-3 py-2 font-semibold text-[var(--f-dock)]">
                  Save version
                </button>
                <button type="button" onClick={() => switchVersion(versionIdx)} className="rounded-xl px-3 py-2 hover:bg-[var(--f-dock-on)] hover:text-[var(--f-dock-ink)]">
                  Discard
                </button>
              </>
            ) : (
              <span className="px-2">
                v{versionIdx + 1} of {section.versions.length} · saved
              </span>
            )}
          </div>
        )}
      </div>

      <aside className="space-y-4">
        {issues.length > 0 && (
          <Card className="space-y-3">
            <Issues issues={issues} />
            <Button variant="secondary" className="w-full" disabled={busy || !scene} onClick={() => askClaude(fixIssuesInstruction(issues))}>
              {busy && <Spinner />} Fix these with Imagio
            </Button>
          </Card>
        )}

        {!hideRefinePanel && (
        <div className="flex gap-1 rounded-xl bg-slate-100 p-1" role="tablist">
          {(
            [
              ["design", "Design"],
              ["refine", "Refine with Imagio"],
            ] as const
          ).map(([p, label]) => (
            <button
              key={p}
              role="tab"
              aria-selected={panel === p}
              onClick={() => setPanel(p)}
              className={cx("flex-1 rounded-md py-1.5 text-sm font-medium", panel === p ? "bg-white text-slate-900 shadow-sm" : "text-slate-600")}
            >
              {label}
            </button>
          ))}
        </div>
        )}

        {(panel === "design" || hideRefinePanel) && scene && (
          <Card className="space-y-4 p-4">
            <div className="flex rounded-xl bg-slate-100 p-1" role="tablist" aria-label="Side panel">
              {(
                [
                  ["design", "Design"],
                  ["layers", "Layers"],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  role="tab"
                  aria-selected={side === k}
                  onClick={() => setSide(k)}
                  className={cx("flex-1 rounded-lg py-1.5 text-sm", side === k ? "bg-white font-semibold text-slate-900 shadow-sm" : "font-medium text-slate-600 hover:text-slate-900")}
                >
                  {label}
                </button>
              ))}
            </div>
            {side === "layers" ? (
              <Layers scene={scene} selectedId={selectedId} onSelect={onSelect} onMove={(id, dir) => edit(moveNode(scene, id, dir))} />
            ) : (
              <>
              {selected ? (
                <Inspector
                  key={selected.id}
                  node={selected}
                  isRoot={selected.id === scene.root.id}
                  breakpoints={section.spec.breakpoints}
                  onChange={(n) => edit(updateNode(scene, selected.id, () => n))}
                  onDuplicate={() => {
                    const r = duplicateNode(scene, selected.id);
                    edit(r.scene);
                    if (r.newId) setSelectedId(r.newId);
                  }}
                  onDelete={() => {
                    const parent = findParent(scene, selected.id);
                    edit(removeNode(scene, selected.id));
                    setSelectedId(parent?.id ?? null);
                  }}
                  onAskClaude={hideRefinePanel ? undefined : (text) => askClaude(text, selected.id)}
                  onAskInChat={onAskInChat}
                  asking={busy}
                  designSystem={designSystem}
                />
              ) : (
                <p className="text-sm text-slate-600">Click any element in the preview, or pick a layer, to edit it.</p>
              )}
              </>
            )}
          </Card>
        )}

        {!hideRefinePanel && (panel === "refine" || !scene) && (
          <Card className="space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {QUICK_ACTIONS.map((a) => (
                <button
                  key={a}
                  disabled={busy || !scene}
                  onClick={() => askClaude(a)}
                  className="rounded-full border border-slate-300 px-2.5 py-1 text-xs text-slate-700 hover:border-indigo-400 disabled:opacity-50"
                >
                  {a}
                </button>
              ))}
            </div>
            <Textarea
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              placeholder="Describe a change to the whole section, e.g. add a yearly billing toggle with a 20% discount badge"
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) askClaude(instruction);
              }}
            />
            <Button onClick={() => askClaude(instruction)} disabled={busy || !instruction.trim() || !scene} className="w-full">
              {busy && <Spinner />} {busy ? "Applying change…" : "Apply change"}
            </Button>
          </Card>
        )}

        <Card className="space-y-2">
          <h3 className="font-display font-bold text-slate-900">Versions</h3>
          <ol className="max-h-64 space-y-1 overflow-auto">
            {section.versions.map((v, i) => (
              <li key={v.id}>
                <button
                  onClick={() => switchVersion(i)}
                  className={cx("w-full rounded-md px-2 py-1.5 text-left text-sm", i === versionIdx ? "bg-indigo-50 text-indigo-800" : "text-slate-700 hover:bg-slate-100")}
                >
                  <span className="font-medium">v{i + 1}</span> · {v.instruction}
                  {v.meta && (
                    <span
                      className="sg-label ml-1.5 rounded bg-slate-100 px-1 text-slate-500"
                      title={[
                        v.meta.edit.intent,
                        `${v.meta.diff.changed.length} changed, ${v.meta.diff.added.length} added, ${v.meta.diff.removed.length} removed`,
                        v.meta.edit.viewports.includes("all") ? "" : `Only: ${v.meta.edit.viewports.join(", ")}`,
                        v.meta.author ? `By ${v.meta.author}` : "",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    >
                      {v.meta.edit.category}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ol>
        </Card>
        {onBackToVariants && (
          <Button variant="secondary" className="w-full" onClick={onBackToVariants}>
            See the 3 options again
          </Button>
        )}
      </aside>
    </div>
  );
}
