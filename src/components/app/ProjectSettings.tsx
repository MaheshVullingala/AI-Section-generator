"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { BUSINESS_TYPES } from "@/lib/catalog";
import { store } from "@/lib/storage";
import type { Project } from "@/lib/types";
import { DesignSystemEditor } from "../DesignSystemEditor";
import { Button, Card, Field, Input, Select, Textarea } from "../ui";
import { Shell } from "./Shell";
import { errorText, LoadFailed } from "./Status";
import { useUnsaved } from "@/lib/unsaved";
import { useRole } from "./AuthGate";

const CMS = ["Any / plain HTML", "WordPress (Custom HTML block)", "Webflow (Embed)", "Shopify (Custom Liquid)", "HubSpot", "Framer (Embed)", "Squarespace (Code block)"];

export function ProjectSettings({ projectId }: { projectId: string }) {
  const router = useRouter();
  const isNew = useSearchParams().get("new") === "1";
  const [project, setProject] = useState<Project | null | undefined>(undefined);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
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
      })
      .catch((e) => live && setLoadError(errorText(e)));
    return () => {
      live = false;
    };
  }, [projectId]);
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
      const stored = await store.saveProject(sent);
      // Something was changed while this saved: it stays on screen, waiting for the next save.
      if (latest.current !== sent) return false;
      latest.current = stored;
      setProject(stored);
      setDirty(false);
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
    setDirty(true);
    latest.current = { ...(latest.current ?? project), ...p };
    setProject(latest.current);
  };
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
          {!viewOnly && <Button onClick={save} disabled={saving}>{saving ? "Saving…" : isNew ? "Save and continue" : "Save"}</Button>}
        </>
      }
    >
      <fieldset disabled={viewOnly} className="min-w-0 space-y-6">
        {error && (
          <p role="alert" className="rounded-sm border-l-2 border-red-600 bg-red-50 px-3 py-2 text-sm text-red-800">
            {error}
          </p>
        )}
        {viewOnly && <p className="rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-900">You can view these settings, but not change them.</p>}
        {isNew && (
          <p className="rounded-md bg-indigo-50 px-4 py-3 text-sm text-indigo-900">
            Set up this project&apos;s design system. Every section you create here will use it. You can change it any time.
          </p>
        )}
        {isBlank && (
          <p className="rounded-md bg-slate-100 px-4 py-3 text-sm text-slate-700">
            This is the default design system used by quick (blank) sections.
          </p>
        )}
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

        <div>
          <h2 className="mb-3 text-lg font-semibold text-slate-900">Design system</h2>
          <DesignSystemEditor value={project.designSystem} onChange={(designSystem) => patch({ designSystem })} />
        </div>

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

        <div className="flex items-center justify-between">
          {!isBlank && mayManage ? (
            <Button variant="danger" onClick={remove}>
              Delete project
            </Button>
          ) : (
            <Link href="/" className="text-sm text-slate-600 underline">
              Back home
            </Link>
          )}
          {!viewOnly && <Button onClick={save} disabled={saving}>{saving ? "Saving…" : isNew ? "Save and continue" : "Save"}</Button>}
        </div>
      </fieldset>
    </Shell>
  );
}
