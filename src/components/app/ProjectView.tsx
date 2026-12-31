"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { newSection, store } from "@/lib/storage";
import type { Project, Section } from "@/lib/types";
import { Preview } from "../Preview";
import { Button, Card } from "../ui";
import { SectionActions } from "./SectionActions";
import { reviewBadge } from "@/lib/template/workflow";
import { Badge } from "../template/ReviewSection";
import { errorText, LoadFailed } from "./Status";
import { Shell, Swatches, timeAgo } from "./Shell";
import { useRole } from "./AuthGate";
import { ShareDialog } from "./ShareDialog";

type Folder = "sections" | "pages";
const FOLDERS: { id: Folder; label: string; empty: string }[] = [
  { id: "sections", label: "Sections", empty: "No sections yet. Start one and describe what you need in the chat." },
  { id: "pages", label: "Full page designs", empty: "No full page designs yet. Move a design here from Sections, or import one." },
];
/** kind wins; rows imported with the older `folder: "full-page"` tag also count as pages. */
const isPage = (s: Section) => (s.kind ? s.kind === "page" : (s as { folder?: string }).folder === "full-page");
const inFolder = (s: Section, f: Folder) => (isPage(s) ? "pages" : "sections") === f;

/** Where a section stands: its review state, else whether it has a design yet. */
export function sectionStatus(s: Section): { label: string; tone: "amber" | "red" | "green" | "slate" | "blue" } {
  const r = reviewBadge(s);
  if (r) return r;
  if (s.versions.length) return { label: "Draft", tone: "blue" };
  if (s.variants.length) return { label: "Pick a design", tone: "amber" };
  return { label: "No design yet", tone: "slate" };
}

function StatusBadge({ section }: { section: Section }) {
  const { label, tone } = sectionStatus(section);
  return <Badge label={label} tone={tone} />;
}

export function ProjectView({ projectId }: { projectId: string }) {
  const router = useRouter();
  const folder: Folder = useSearchParams().get("folder") === "pages" ? "pages" : "sections";
  const [project, setProject] = useState<Project | null | undefined>(undefined);
  const [sections, setSections] = useState<Section[]>([]);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [sharing, setSharing] = useState(false);
  const { workspaces, userId } = useRole();

  useEffect(() => {
    let live = true;
    Promise.all([store.getProject(projectId), store.listSections(projectId)]).then(([p, s]) => {
      if (!live) return;
      setProject(p);
      setSections(s);
    }).catch((e) => live && setLoadError(errorText(e)));
    return () => {
      live = false;
    };
  }, [projectId]);

  if (loadError) return <LoadFailed error={loadError} />;
  if (project === undefined) return <Shell>Loading…</Shell>;
  if (!project)
    return (
      <Shell>
        <p>This project doesn&apos;t exist. <Link href="/" className="text-indigo-600 underline">Go home</Link></p>
      </Shell>
    );

  const create = async () => {
    const s = newSection(project, `Section ${sections.length + 1}`);
    try {
      await store.saveSection(s);
      router.push(`/s/${s.id}`);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const shown = sections.filter((s) => inFolder(s, folder));
  const viewOnly = project.access === "view";
  const ws = workspaces.find((w) => w.id === project.workspaceId);
  const place = ws ? `${ws.name} workspace` : !project.ownerId || project.ownerId === userId ? "Personal" : viewOnly ? "Shared with you · view only" : "Shared with you";

  return (
    <Shell
      crumbs={[{ label: project.name }]}
      actions={
        <>
          {!viewOnly && userId && (
            <Button variant="ghost" onClick={() => setSharing(true)}>
              Share
            </Button>
          )}
          <Link href={`/p/${project.id}/settings`} className="rounded px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 hover:text-indigo-600">
            Design system & settings
          </Link>
          {!viewOnly && (
            <Link href={`/p/${project.id}/kit`} className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-900 hover:border-slate-400 hover:bg-slate-50">
              Design kit
            </Link>
          )}
          {!viewOnly && <Button onClick={create}>New section</Button>}
        </>
      }
    >
      {error && (
        <p role="alert" className="mb-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
      <div className="mb-6 flex flex-wrap items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold text-slate-900">{project.name}</h1>
          <p className="sg-label mt-1">
            {userId ? `${place} · ` : ""}
            {project.businessType || "Business type not set"} · {project.designSystem.name}
          </p>
        </div>
        <Swatches colors={project.designSystem.colors} max={8} />
      </div>

      {sharing && <ShareDialog kind="project" id={project.id} title={project.name} note={ws ? `Everyone in ${ws.name} already has access. Add people from outside the workspace here.` : undefined} onClose={() => setSharing(false)} />}
      {viewOnly && (
        <p className="mb-5 rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-900">You can view this project, but not change it. Ask its owner for edit access.</p>
      )}
      <nav className="mb-5 flex gap-1 border-b border-slate-200" aria-label="Folders">
        {FOLDERS.map((f) => {
          const on = folder === f.id;
          return (
            <Link
              key={f.id}
              href={f.id === "sections" ? `/p/${project.id}` : `/p/${project.id}?folder=pages`}
              aria-current={on ? "page" : undefined}
              className={`-mb-px flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium ${on ? "border-indigo-600 text-slate-900" : "border-transparent text-slate-600 hover:text-slate-900"}`}
            >
              <span aria-hidden>{on ? "▾" : "▸"}</span>
              {f.label}
              <span className="sg-label">{sections.filter((s) => inFolder(s, f.id)).length}</span>
            </Link>
          );
        })}
      </nav>

      {folder === "sections" && !viewOnly && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-2xl border border-slate-200 bg-white px-5 py-4">
          <div className="min-w-0">
            <h2 className="font-display text-base font-bold text-slate-900">Design kit</h2>
            <p className="mt-0.5 text-sm text-slate-600">Pick a section type, add your image and text, and get an interactive section.</p>
          </div>
          <Link href={`/p/${project.id}/kit`} className="shrink-0 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-900 hover:border-slate-400 hover:bg-slate-50">
            Open design kit
          </Link>
        </div>
      )}

      {shown.length === 0 ? (
        <Card className="flex flex-col items-start gap-3">
          <p className="text-slate-700">{FOLDERS.find((f) => f.id === folder)?.empty}</p>
          {folder === "sections" && !viewOnly && (
            <div className="flex flex-wrap items-center gap-3">
              <Button onClick={create}>Create a section</Button>
            </div>
          )}
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((s) => {
            const v = s.versions[s.versions.length - 1];
            return (
              <div key={s.id} className="sg-lock group flex flex-col rounded-2xl border border-slate-200 bg-white transition hover:border-slate-300">
                <Link href={`/s/${s.id}`} className="block rounded-t-md focus-visible:outline-2 focus-visible:outline-indigo-500" aria-label={`Open ${s.title}`}>
                  <div className="pointer-events-none h-48 overflow-hidden rounded-t-md border-b border-slate-200 bg-slate-50 p-2">
                    {v ? (
                      <Preview code={v} designSystem={project.designSystem} rootClass={s.id} breakpoints={project.designSystem.breakpoints} compact />
                    ) : (
                      <div className="sg-label grid h-full place-items-center">{s.variants.length ? "3 options to choose from" : "No design yet"}</div>
                    )}
                  </div>
                </Link>
                <div className="p-4 pb-3">
                  <SectionActions
                    section={s}
                    title={
                      <div>
                        <Link href={`/s/${s.id}`} className="font-semibold text-slate-900 hover:text-indigo-600">
                          <h2>{s.title}</h2>
                        </Link>
                        <p className="mt-1.5 flex flex-wrap items-center gap-2">
                          <StatusBadge section={s} />
                          <span className="sg-label">
                            {s.versions.length ? `v${s.versions.length}` : ""}
                            {s.draft ? " + unsaved edits" : ""}
                            {s.versions.length || s.draft ? " · " : ""}
                            {timeAgo(s.updatedAt)}
                          </span>
                        </p>
                      </div>
                    }
                    onRenamed={(n) => setSections((all) => all.map((x) => (x.id === n.id ? n : x)))}
                    onDuplicated={(c) => setSections((all) => [c, ...all])}
                    onDeleted={(id) => setSections((all) => all.filter((x) => x.id !== id))}
                    onMoved={(n) => setSections((all) => all.map((x) => (x.id === n.id ? n : x)))}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Shell>
  );
}
