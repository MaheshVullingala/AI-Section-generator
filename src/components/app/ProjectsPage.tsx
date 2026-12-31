"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { store } from "@/lib/storage";
import type { Project, Section } from "@/lib/types";
import { matches } from "@/lib/nav";
import { Button, Input, Select, Waveform } from "../ui";
import { useRole } from "./AuthGate";
import { NewProjectForm, NewProjectTile, ProjectCard, SpaceTabs, useProjectSpaces } from "./ProjectGrid";
import { Shell } from "./Shell";
import { errorText } from "./Status";

type Sort = "recent" | "name";

/** Every project you can open: your own, your workspaces' and those shared with you. */
export function ProjectsPage() {
  const router = useRouter();
  const { isMaker } = useRole();
  useEffect(() => {
    if (!isMaker) router.replace("/templates");
  }, [isMaker, router]);
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [sections, setSections] = useState<Section[]>([]);
  const [error, setError] = useState("");
  const [space, setSpace] = useState("all");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("recent");
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (!isMaker) return;
    let live = true;
    Promise.all([store.listProjects(), store.listSections()])
      .then(([p, s]) => {
        if (!live) return;
        setProjects(p);
        setSections(s);
      })
      .catch((e) => live && setError(errorText(e)));
    return () => {
      live = false;
    };
  }, [isMaker]);

  const all = projects ?? [];
  const { spaces, inSpace, spaceCount, newWs, placeLabel, signedIn } = useProjectSpaces(all, space);
  if (!isMaker) return null;

  const shown = all
    .filter((p) => p.kind === "project" && inSpace(p) && matches(query, p.name, p.businessType, signedIn ? placeLabel(p) : undefined))
    .sort((a, b) => (sort === "name" ? a.name.localeCompare(b.name) : b.updatedAt - a.updatedAt));

  return (
    <Shell crumbs={[{ label: "Projects" }]} actions={<Button onClick={() => setCreating(true)}>New project</Button>}>
      <div className="space-y-6">
        {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        {creating && <NewProjectForm defaultWs={newWs} onCancel={() => setCreating(false)} onCreated={(p) => router.push(`/p/${p.id}/settings?new=1`)} />}
        <div className="flex flex-wrap items-center gap-3">
          <SpaceTabs spaces={spaces} space={space} onChange={setSpace} count={spaceCount} />
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <label className="sr-only" htmlFor="projects-q">
              Search projects
            </label>
            <Input id="projects-q" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search projects" className="!w-64" />
            <label className="sr-only" htmlFor="projects-sort">
              Sort
            </label>
            <Select id="projects-sort" value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="!w-44">
              <option value="recent">Recently edited</option>
              <option value="name">Name A to Z</option>
            </Select>
          </div>
        </div>
        {projects === null && error ? null : projects === null ? (
          <p className="flex items-center gap-2 text-sm text-slate-500">
            <Waveform className="h-5 w-16" /> Loading projects…
          </p>
        ) : (
          <>
            {query && !shown.length && <p className="text-sm text-slate-600">No projects match “{query}”.</p>}
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {shown.map((p) => (
                <ProjectCard key={p.id} project={p} sections={sections} place={signedIn ? placeLabel(p) : undefined} />
              ))}
              {!query && <NewProjectTile onClick={() => setCreating(true)} />}
            </div>
          </>
        )}
      </div>
    </Shell>
  );
}
