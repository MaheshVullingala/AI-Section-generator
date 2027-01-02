"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { BRAND_ELEMENTS } from "@/lib/brand/elements";
import { BUSINESS_TYPES } from "@/lib/catalog";
import { same } from "@/lib/merge";
import { store } from "@/lib/storage";
import { liftTextStyles } from "@/lib/typeStyles";
import type { DesignSystem, Project } from "@/lib/types";
import { BrandThumb } from "../BrandThumb";
import { BreakpointsTab } from "../settings/BreakpointsTab";
import { ColorsTab, isGradient } from "../settings/ColorsTab";
import { ImportDialog } from "../settings/ImportDialog";
import { SpacingTab } from "../settings/SpacingTab";
import { TypographyTab } from "../settings/TypographyTab";
import { useSampleFonts } from "../settings/useSampleFonts";
import { Button, Card, cx, Field, Input, Select, Textarea } from "../ui";
import { Shell } from "./Shell";
import { errorText, LoadFailed } from "./Status";
import { useUnsaved } from "@/lib/unsaved";
import { useRole } from "./AuthGate";

const CMS = ["Any / plain HTML", "WordPress (Custom HTML block)", "Webflow (Embed)", "Shopify (Custom Liquid)", "HubSpot", "Framer (Embed)", "Squarespace (Code block)"];

const gradients = (ds: DesignSystem) => Object.entries(ds.other).filter(([, v]) => isGradient(v));
const plain = (ds: DesignSystem) => Object.entries(ds.other).filter(([, v]) => !isGradient(v));

/** The tabs, each with the values it edits: a dot shows on a tab when one of them isn't saved yet. */
const TABS: { id: string; label: string; intro: string; part: (p: Project, ds: DesignSystem) => unknown }[] = [
  {
    id: "basics",
    label: "Basics",
    intro: "What this project is, and the notes Imagio follows when it designs.",
    part: (p, ds) => [p.name, p.workspaceId ?? null, p.businessType, p.businessDescription, ds.name, ds.brandNotes],
  },
  { id: "colors", label: "Colors", intro: "Pick a swatch to change it. The example updates as you go.", part: (_, ds) => [Object.entries(ds.colors), gradients(ds)] },
  { id: "typography", label: "Typography", intro: "Every text style at its real size, in your own font. Press Adjust to change one.", part: (_, ds) => [Object.entries(ds.fonts), ds.fontImports, ds.typography] },
  { id: "spacing", label: "Spacing and shape", intro: "The gaps, corners and shadows your sections use, drawn at real size.", part: (_, ds) => [ds.spacing, ds.radii, ds.shadows].map((x) => Object.entries(x)).concat([plain(ds)]) },
  { id: "breakpoints", label: "Breakpoints", intro: "The screen widths sections are designed for, drawn to scale.", part: (_, ds) => ds.breakpoints },
  { id: "brand", label: "Brand and defaults", intro: "Graphics people can add from the chat, and the settings new designs start with.", part: (p, ds) => [ds.brandElements ?? [], p.defaults] },
];
/** Design system fields that change how existing sections look (they read them as CSS variables). */
const look = (ds: DesignSystem) => [ds.colors, ds.fonts, ds.fontImports, ds.typography, ds.spacing, ds.radii, ds.shadows, ds.other];
const HISTORY = 50;

export function ProjectSettings({ projectId }: { projectId: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const isNew = params.get("new") === "1";
  const tab = TABS.find((t) => t.id === params.get("tab")) ?? TABS[0];
  const [project, setProject] = useState<Project | null | undefined>(undefined);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  /** As last loaded or saved, to tell what has changed since. */
  const [stored, setStored] = useState<Project | null>(null);
  /** Earlier states, newest last. Quick edits of the same thing (dragging a slider, typing) are one step. */
  const [history, setHistory] = useState<Project[]>([]);
  const lastEdit = useRef<{ at: number; field: Element | null }>({ at: 0, field: null });
  const [importing, setImporting] = useState(false);
  const [sections, setSections] = useState(0);
  const [loadError, setLoadError] = useState("");
  /** The newest edits, to tell whether something changed while a save ran. */
  const latest = useRef<Project | null>(null);
  const [error, setError] = useState("");
  const { workspaces, userId, isAdmin } = useRole();

  useEffect(() => {
    let live = true;
    store
      .getProject(projectId)
      .then((p) => {
        if (!live) return;
        latest.current = p;
        setProject(p);
        setStored(p);
        // Only for the note beside unsaved changes, so it may fail quietly.
        if (p) store.countSections(p.id).then((n) => live && setSections(n), () => {});
      })
      .catch((e) => live && setLoadError(errorText(e)));
    return () => {
      live = false;
    };
  }, [projectId]);
  const sampleFonts = useSampleFonts(project?.designSystem.fontImports ?? []);
  const dirty = !!project && !!stored && project !== stored && !same(project, stored);
  useEffect(() => {
    if (!dirty) return;
    const onLeave = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, [dirty]);

  /** Stores what's on screen. True when it's stored. */
  const storeNow = async () => {
    const sent = latest.current;
    if (!sent) return false;
    setError("");
    setSaving(true);
    try {
      const result = await store.saveProject(sent);
      // Something was changed while this saved: it stays on screen, waiting for the next save.
      if (latest.current !== sent) {
        setStored(sent);
        return false;
      }
      latest.current = result;
      setProject(result);
      setStored(result);
      // Going back past a save could undo what someone else saved in the meantime.
      setHistory([]);
      setSaved(true);
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    } finally {
      setSaving(false);
    }
  };
  useUnsaved(dirty, storeNow);

  if (loadError) return <LoadFailed error={loadError} />;

  if (project === undefined) return <Shell>Loading…</Shell>;
  if (!project) return <Shell>Project not found.</Shell>;

  const patch = (p: Partial<Project>) => {
    if (project.access === "view") return;
    setSaved(false);
    const before = latest.current ?? project;
    const now = performance.now();
    const last = lastEdit.current;
    const at = document.activeElement;
    const field = at instanceof HTMLInputElement || at instanceof HTMLTextAreaElement ? at : null;
    if (now - last.at > 800 || !field || last.field !== field || !history.length) setHistory((h) => [...h, before].slice(-HISTORY));
    lastEdit.current = { at: now, field };
    latest.current = { ...before, ...p };
    setProject(latest.current);
  };
  const undo = () => {
    const before = history.at(-1);
    if (!before) return;
    lastEdit.current = { at: 0, field: null };
    setHistory(history.slice(0, -1));
    setSaved(false);
    latest.current = before;
    setProject(before);
  };
  const openTab = (id: string) => {
    const next = new URLSearchParams(params);
    next.set("tab", id);
    window.history.replaceState(null, "", `?${next}`);
  };
  const onTabKey = (e: KeyboardEvent) => {
    const i = TABS.indexOf(tab);
    const to = { ArrowRight: (i + 1) % TABS.length, ArrowLeft: (i + TABS.length - 1) % TABS.length, Home: 0, End: TABS.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    openTab(TABS[to].id);
    document.getElementById(`tab-${TABS[to].id}`)?.focus();
  };
  // Text styles imported as loose values are shown, and from the first edit kept, as text styles.
  const ds = liftTextStyles(project.designSystem);
  const setDs = (designSystem: DesignSystem) => patch({ designSystem });
  const storedDs = stored && liftTextStyles(stored.designSystem);
  const changed = (t: (typeof TABS)[number]) => dirty && !!stored && !!storedDs && !same(t.part(project, ds), t.part(stored, storedDs));
  const restyles = dirty && !!storedDs && !same(look(ds), look(storedDs));
  const save = async () => {
    if ((await storeNow()) && isNew) router.push(`/p/${project.id}`);
  };
  const remove = async () => {
    if (!window.confirm(`Delete "${project.name}" and all its sections? This can't be undone.`)) return;
    try {
      await store.deleteProject(project.id);
      router.push("/");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const isBlank = project.kind === "blank";
  const viewOnly = project.access === "view";
  const mine = !project.ownerId || project.ownerId === userId;
  const inWs = !!project.workspaceId && workspaces.some((w) => w.id === project.workspaceId);
  // Moving and deleting are for the owner, workspace members and admins, not for people it was shared with.
  const mayManage = !viewOnly && (mine || inWs || isAdmin);
  const canMove = !!userId && mayManage;

  return (
    <Shell
      crumbs={[{ label: project.name, href: isBlank ? undefined : `/p/${project.id}` }, { label: "Settings" }]}
      actions={
        <>
          {saved ? <span className="text-sm text-emerald-700">Saved</span> : dirty ? <span className="text-sm text-amber-700">Unsaved changes</span> : null}
          {!viewOnly && (
            <>
              <Button variant="ghost" onClick={undo} disabled={!history.length || saving}>
                Undo
              </Button>
              <Button variant="secondary" onClick={() => setImporting(true)}>
                Import
              </Button>
              <Button onClick={save} disabled={saving}>
                {saving ? "Saving…" : isNew ? "Save and continue" : "Save"}
              </Button>
            </>
          )}
        </>
      }
    >
      <div className="min-w-0 space-y-5">
        {error && (
          <p role="alert" className="rounded-sm border-l-2 border-red-600 bg-red-50 px-3 py-2 text-sm text-red-800">
            {error}
          </p>
        )}
        {viewOnly && <p className="rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-900">You can view these settings, but not change them.</p>}
        {isNew && (
          <p className="rounded-md bg-indigo-50 px-4 py-3 text-sm text-indigo-900">
            Every section you create here uses these settings. Basics, Colors and Typography are enough to start. The rest already has sensible values, and you can change everything later.
          </p>
        )}
        {isBlank && <p className="rounded-md bg-slate-100 px-4 py-3 text-sm text-slate-700">This is the default design system used by quick (blank) sections.</p>}

        <div className="sticky top-[var(--f-header,4rem)] z-20 -mx-4 overflow-x-auto border-b border-slate-200 bg-slate-50 px-4 sm:-mx-6 sm:px-6">
          <div role="tablist" aria-label="Settings" onKeyDown={onTabKey} className="flex w-max gap-6">
            {TABS.map((t) => {
              const on = t === tab;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  id={`tab-${t.id}`}
                  aria-selected={on}
                  aria-controls="settings-panel"
                  tabIndex={on ? 0 : -1}
                  onClick={() => openTab(t.id)}
                  className={cx(
                    "flex items-center gap-2 whitespace-nowrap border-b-2 px-1 py-3 text-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-indigo-500",
                    on ? "border-indigo-600 font-semibold text-slate-900" : "border-transparent font-medium text-slate-600 hover:text-slate-900",
                  )}
                >
                  {t.label}
                  {changed(t) && <span role="img" aria-label="unsaved changes" className="h-1.5 w-1.5 rounded-full bg-amber-500" />}
                </button>
              );
            })}
          </div>
        </div>

        {restyles && sections > 0 && (
          <p role="status" className="rounded-md bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
            {sections === 1 ? "This project has 1 section. Saving also updates its look" : `This project has ${sections} sections. Saving also updates their look`} wherever these values are used. Code already pasted into a website stays as it is.
          </p>
        )}

        <div role="tabpanel" id="settings-panel" aria-labelledby={`tab-${tab.id}`} className="space-y-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">{tab.label}</h2>
            <p className="text-sm text-slate-600">{tab.intro}</p>
          </div>

          {tab.id === "basics" && (
            <fieldset disabled={viewOnly} className="min-w-0 space-y-5">
              {!isBlank && (
                <Card className="grid gap-4 md:grid-cols-2">
                  <Field label="Project name">
                    <Input value={project.name} onChange={(e) => patch({ name: e.target.value })} />
                  </Field>
                  {canMove && (workspaces.length > 0 || project.workspaceId) && (
                    <Field label="Workspace" help="Everyone in the workspace can open and edit this project. Personal: only you (and admins).">
                      <Select value={project.workspaceId ?? "personal"} onChange={(e) => patch({ workspaceId: e.target.value === "personal" ? null : e.target.value })}>
                        {workspaces.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.name}
                          </option>
                        ))}
                        {project.workspaceId && !inWs && <option value={project.workspaceId}>Current workspace</option>}
                        {(mine || isAdmin) && <option value="personal">{mine ? "Personal (only me)" : "The owner's Personal space"}</option>}
                      </Select>
                    </Field>
                  )}
                  <Field label="Business or product type">
                    <Select value={project.businessType} onChange={(e) => patch({ businessType: e.target.value })}>
                      <option value="">Choose…</option>
                      {BUSINESS_TYPES.map((b) => (
                        <option key={b}>{b}</option>
                      ))}
                    </Select>
                  </Field>
                  <div className="md:col-span-2">
                    <Field label="Describe the business">
                      <Textarea value={project.businessDescription} onChange={(e) => patch({ businessDescription: e.target.value })} />
                    </Field>
                  </div>
                </Card>
              )}
              <Card className="space-y-4">
                <Field label="Design system name">
                  <Input value={ds.name} onChange={(e) => setDs({ ...ds, name: e.target.value })} />
                </Field>
                <Field label="Brand notes" help="Tone of voice, do's and don'ts, imagery style, anything Imagio should respect.">
                  <Textarea value={ds.brandNotes} onChange={(e) => setDs({ ...ds, brandNotes: e.target.value })} className="min-h-56" />
                </Field>
              </Card>
              {!isBlank && mayManage && (
                <Button type="button" variant="danger" onClick={remove}>
                  Delete project
                </Button>
              )}
            </fieldset>
          )}
          {tab.id === "colors" && <ColorsTab ds={ds} onChange={setDs} fonts={sampleFonts} readOnly={viewOnly} />}
          {tab.id === "typography" && <TypographyTab ds={ds} onChange={setDs} fonts={sampleFonts} readOnly={viewOnly} />}
          {tab.id === "spacing" && <SpacingTab ds={ds} onChange={setDs} readOnly={viewOnly} />}
          {tab.id === "breakpoints" && <BreakpointsTab ds={ds} onChange={setDs} fonts={sampleFonts} readOnly={viewOnly} />}
          {tab.id === "brand" && (
            <fieldset disabled={viewOnly} className="min-w-0 space-y-5">
              <Card>
                <h3 className="font-semibold text-slate-900">Brand elements</h3>
                <p className="mb-3 mt-1 text-sm text-slate-600">Brand graphics people can add to designs from the chat. Each one can animate.</p>
                <div className="grid gap-4 sm:grid-cols-3">
                  {BRAND_ELEMENTS.map((el) => {
                    const on = ds.brandElements?.includes(el.id) ?? false;
                    return (
                      <label key={el.id} className={cx("block cursor-pointer overflow-hidden rounded-xl border", on ? "border-indigo-600" : "border-slate-300")}>
                        <BrandThumb element={el.id} motion={el.motions[0]} className={cx("pointer-events-none h-44", !on && "opacity-40")} />
                        <span className="flex items-center gap-2 border-t border-slate-200 px-3 py-2.5 text-sm font-medium text-slate-800">
                          <input
                            type="checkbox"
                            checked={on}
                            onChange={() => setDs({ ...ds, brandElements: on ? (ds.brandElements ?? []).filter((x) => x !== el.id) : [...(ds.brandElements ?? []), el.id] })}
                          />
                          {el.name}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </Card>
              <Card className="grid gap-4 md:grid-cols-2">
                <h2 className="font-semibold text-slate-900 md:col-span-2">Defaults for new designs</h2>
                <Field label="Accessibility target">
                  <Select value={project.defaults.accessibility} onChange={(e) => patch({ defaults: { ...project.defaults, accessibility: e.target.value } })}>
                    <option>WCAG 2.2 AA</option>
                    <option>WCAG 2.2 AAA</option>
                  </Select>
                </Field>
                <Field label="Where sections will be pasted">
                  <Select value={project.defaults.targetCms} onChange={(e) => patch({ defaults: { ...project.defaults, targetCms: e.target.value } })}>
                    {CMS.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </Select>
                </Field>
                <label className="flex items-center gap-2 text-sm text-slate-800">
                  <input type="checkbox" checked={project.defaults.allowJs} onChange={(e) => patch({ defaults: { ...project.defaults, allowJs: e.target.checked } })} />
                  Allow JavaScript (uncheck for CSS-only sections)
                </label>
                <label className="flex items-center gap-2 text-sm text-slate-800">
                  <input type="checkbox" checked={project.defaults.darkMode} onChange={(e) => patch({ defaults: { ...project.defaults, darkMode: e.target.checked } })} />
                  Support dark mode
                </label>
              </Card>
            </fieldset>
          )}
        </div>
      </div>
      {importing && <ImportDialog ds={ds} onApply={setDs} onClose={() => setImporting(false)} />}
    </Shell>
  );
}
