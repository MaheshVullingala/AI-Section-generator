"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { BUSINESS_TYPES } from "@/lib/catalog";
import { buildStandalonePage } from "@/lib/export";
import { newProject, store } from "@/lib/storage";
import type { Project, Section } from "@/lib/types";
import { Button, Card, Field, Input, Select, Textarea, cx } from "../ui";
import { useRole } from "./AuthGate";
import { timeAgo } from "./Shell";
import { errorText } from "./Status";

/** A live, scaled-down render of a section's newest version. */
export function SectionThumb({ section, project, className }: { section: Section; project?: Project; className?: string }) {
  const latest = section.versions[section.versions.length - 1];
  const doc = useMemo(() => (latest && project ? buildStandalonePage(latest, project.designSystem, section.id) : ""), [latest, project, section.id]);
  if (!doc)
    return (
      <div className={cx("grid place-items-center bg-slate-100 text-xs text-slate-500", className)} aria-hidden>
        No design yet
      </div>
    );
  return (
    <div className={cx("sg-canvas relative overflow-hidden", className)} aria-hidden>
      <iframe
        title=""
        tabIndex={-1}
        sandbox="allow-scripts"
        srcDoc={doc}
        className="pointer-events-none absolute left-0 top-0 origin-top-left border-0"
        style={{ width: 1280, height: 900, transform: "scale(var(--thumb-scale, 0.25))" }}
      />
    </div>
  );
}

/**
 * Which workspace tab each project sits under: one of your workspaces, Personal (yours),
 * or Shared (someone else's, shared with you). `space` is "all", a workspace id,
 * "personal" or "shared". Without sign-in (local mode) everything is Personal.
 */
export function useProjectSpaces(projects: Project[], space: string) {
  const { isAdmin, userId, workspaces } = useRole();
  const myWs = new Set(workspaces.map((w) => w.id));
  const wsName = new Map(workspaces.map((w) => [w.id, w.name]));
  const spaceOf = (p: Project) => (p.workspaceId && myWs.has(p.workspaceId) ? p.workspaceId : !p.ownerId || p.ownerId === userId ? "personal" : "shared");
  const inSpace = (p: Project) => space === "all" || spaceOf(p) === space;
  const spaceCount = (id: string) => projects.filter((p) => p.kind === "project" && (id === "all" || spaceOf(p) === id)).length;
  const hasShared = projects.some((p) => spaceOf(p) === "shared");
  const spaces = [
    { id: "all", label: "All" },
    ...workspaces.map((w) => ({ id: w.id, label: w.name })),
    { id: "personal", label: "Personal" },
    ...(hasShared ? [{ id: "shared", label: isAdmin ? "Other people's" : "Shared with me" }] : []),
  ];
  /** Where new projects and quick sections go from the current tab. */
  const newWs = myWs.has(space) ? space : space === "personal" ? null : (workspaces[0]?.id ?? null);
  const placeLabel = (p: Project) =>
    p.workspaceId && wsName.has(p.workspaceId)
      ? wsName.get(p.workspaceId)!
      : spaceOf(p) === "shared"
        ? p.access === "view"
          ? "Shared · view only"
          : "Shared with you"
        : "Personal";
  return { spaces, spaceOf, inSpace, spaceCount, newWs, placeLabel, signedIn: Boolean(userId) };
}

/** The pill row of workspace tabs, with a count on each. Hidden when there is only All and Personal. */
export function SpaceTabs({
  spaces,
  space,
  onChange,
  count,
}: {
  spaces: { id: string; label: string }[];
  space: string;
  onChange: (id: string) => void;
  count: (id: string) => number;
}) {
  if (spaces.length <= 2) return null;
  return (
    <nav aria-label="Workspaces" className="flex flex-wrap gap-1 rounded-full border border-slate-200 bg-white p-1 sm:w-fit">
      {spaces.map((w) => (
        <button
          key={w.id}
          type="button"
          aria-pressed={space === w.id}
          onClick={() => onChange(w.id)}
          className={cx("rounded-full px-3.5 py-1.5 text-sm font-medium", space === w.id ? "bg-[var(--f-ink)] text-[var(--f-on-ink)]" : "text-slate-600 hover:bg-slate-100")}
        >
          {w.label} <span className="ml-0.5 text-xs opacity-70">{count(w.id)}</span>
        </button>
      ))}
    </nav>
  );
}

/** A project card: design-system colour strip, name, place, business type and its newest designs. */
export function ProjectCard({ project: p, sections, place }: { project: Project; sections: Section[]; place?: string }) {
  const mine = sections.filter((s) => s.projectId === p.id);
  const shown = [...mine]
    .filter((s) => s.versions.length)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 4);
  return (
    <Link href={`/p/${p.id}`} className="sg-lock group block overflow-hidden rounded-[18px] border border-slate-200 bg-white shadow-[var(--f-shadow)]">
      <div className="flex h-2.5" aria-hidden>
        {Object.values(p.designSystem.colors)
          .slice(0, 5)
          .map((c, i) => (
            <i key={i} className="flex-1" style={{ background: c }} />
          ))}
      </div>
      <div className="p-5">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="font-display text-lg font-bold text-slate-900 group-hover:text-indigo-600">{p.name}</h3>
          <span className="shrink-0 text-xs text-slate-500">
            {mine.length} section{mine.length === 1 ? "" : "s"}
          </span>
        </div>
        <p className="mb-4 mt-0.5 text-[13px] text-slate-500">
          {place ? `${place} · ` : ""}
          {p.businessType || "No business type yet"} · {timeAgo(p.updatedAt)}
        </p>
        {shown.length ? (
          <div className="grid grid-cols-4 gap-2">
            {shown.map((s) => (
              <SectionThumb key={s.id} section={s} project={p} className="h-[62px] rounded-lg border border-slate-200 [--thumb-scale:0.075]" />
            ))}
          </div>
        ) : (
          <div className="grid h-[62px] place-items-center rounded-lg border-[1.5px] border-dashed border-slate-300 text-[13px] text-slate-500">Start your first section</div>
        )}
      </div>
    </Link>
  );
}

/** The dashed "+ New project" tile at the end of a grid. */
export function NewProjectTile({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="sg-lock flex min-h-[170px] flex-col items-center justify-center gap-2 rounded-[18px] border-[1.5px] border-dashed border-slate-300 font-display text-[15px] font-bold text-slate-600 hover:border-slate-400"
    >
      <span className="f-spark grid h-11 w-11 place-items-center rounded-xl text-2xl" aria-hidden>
        +
      </span>
      New project
    </button>
  );
}

/** Name, workspace, business type and description; saves and opens the design-system setup. */
export function NewProjectForm({ defaultWs, onCancel, onCreated }: { defaultWs: string | null; onCancel: () => void; onCreated: (p: Project) => void }) {
  const { workspaces } = useRole();
  const [draft, setDraft] = useState({ name: "", businessType: "", businessDescription: "", workspaceId: "" });
  const [error, setError] = useState("");
  const create = async () => {
    setError("");
    const ws = draft.workspaceId === "personal" ? null : draft.workspaceId || defaultWs;
    const p = { ...newProject(draft.name.trim() || "Untitled project", "project", ws), businessType: draft.businessType, businessDescription: draft.businessDescription };
    try {
      await store.saveProject(p);
      onCreated(p);
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <Card className="max-w-2xl space-y-4">
      <h2 className="text-lg font-bold text-slate-900">New project</h2>
      <Field label="Project name">
        <Input autoFocus value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="e.g. Acme website relaunch" />
      </Field>
      {workspaces.length > 0 && (
        <Field label="Workspace" help="Everyone in the workspace can open and edit it. Personal projects are only for you until you share them.">
          <Select value={draft.workspaceId || (defaultWs ?? "personal")} onChange={(e) => setDraft({ ...draft, workspaceId: e.target.value })}>
            {workspaces.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
            <option value="personal">Personal (only me)</option>
          </Select>
        </Field>
      )}
      <Field label="Business or product type">
        <Select value={draft.businessType} onChange={(e) => setDraft({ ...draft, businessType: e.target.value })}>
          <option value="">Choose…</option>
          {BUSINESS_TYPES.map((b) => (
            <option key={b}>{b}</option>
          ))}
        </Select>
      </Field>
      <Field label="Describe the business" help="What it sells, who it's for, what makes it different. Used for every section in this project.">
        <Textarea value={draft.businessDescription} onChange={(e) => setDraft({ ...draft, businessDescription: e.target.value })} />
      </Field>
      {error && (
        <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button onClick={create}>Create and set up design system</Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </Card>
  );
}
