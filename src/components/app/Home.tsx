"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { BUSINESS_TYPES } from "@/lib/catalog";
import { buildStandalonePage } from "@/lib/export";
import { blankProject, newProject, newSection, store } from "@/lib/storage";
import type { Project, Section } from "@/lib/types";
import { reviewBadge } from "@/lib/template/workflow";
import { Button, Card, Cube, Field, Input, Select, Textarea, Waveform, cx } from "../ui";
import { SectionActions } from "./SectionActions";
import { useRole } from "./AuthGate";
import { errorText } from "./Status";
import { Shell, Swatches, timeAgo } from "./Shell";

/** Handed from Home to the workspace, which sends it as the first message. */
export const promptStartKey = (sectionId: string) => `forma:prompt-start:${sectionId}`;

const CHIPS: { label: string; text: string }[] = [
  { label: "Hero", text: "A hero for " },
  { label: "Key benefits", text: "A key benefits section with 4 benefits and icons for " },
  { label: "Pricing table", text: "A pricing section with 3 plans and a monthly / yearly toggle" },
  { label: "FAQ", text: "An FAQ accordion with 6 questions about " },
  { label: "Testimonials", text: "A testimonials carousel with customer quotes and logos" },
];

const greeting = (now: number | null) => {
  if (now === null) return "Welcome back";
  const h = new Date(now).getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
};

/** A live, scaled-down render of a section's newest version. */
function SectionThumb({ section, project, className }: { section: Section; project?: Project; className?: string }) {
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

/** Three option cards fanning out over the brand cubes: what Imagio does, at a glance. */
function HeroArt() {
  const card = (variant: 0 | 1 | 2) => (
    <div className="h-full w-full overflow-hidden rounded-xl bg-[#fff] p-3 shadow-[0_18px_40px_rgb(0_0_0/0.3)]">
      {variant === 1 ? (
        <div className="grid h-full grid-cols-[1.1fr_1fr] gap-3 rounded-md bg-[#f4f6f8] p-3">
          <div className="flex flex-col justify-center gap-2">
            <div className="h-1.5 w-1/3 rounded bg-[#a4b0bb]" />
            <div className="h-2.5 w-11/12 rounded bg-[#33393d]" />
            <div className="h-2.5 w-3/4 rounded bg-[#33393d]" />
            <div className="mt-1 flex gap-1.5">
              <div className="h-3.5 w-12 rounded-sm" style={{ background: "var(--f-g1)" }} />
              <div className="h-3.5 w-12 rounded-sm border border-[#a4b0bb]" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-1.5 rounded-md border border-[#d7dde0] bg-white p-1.5">
            <div className="rounded-sm bg-[#e7ebee]" />
            <div className="rounded-sm border-2" style={{ borderColor: "var(--f-g2)", background: "color-mix(in srgb, var(--f-g2) 12%, white)" }} />
            <div className="rounded-sm bg-[#e7ebee]" />
            <div className="rounded-sm bg-[#e7ebee]" />
          </div>
        </div>
      ) : variant === 0 ? (
        <div className="flex h-full flex-col justify-center gap-2 rounded-md bg-[#0d2238] p-3">
          <div className="h-2.5 w-2/3 rounded bg-white/90" />
          <div className="h-2.5 w-1/2 rounded bg-white/90" />
          <svg viewBox="0 0 100 40" className="mt-1 h-10 w-full" aria-hidden>
            <path d="M2 38 C25 34 35 12 60 8 S90 4 98 3" fill="none" stroke="var(--f-g1)" strokeWidth="2" />
          </svg>
        </div>
      ) : (
        <div className="flex h-full flex-col gap-2 rounded-md bg-white p-1">
          <div className="h-2.5 w-3/4 rounded bg-[#33393d]" />
          <div className="flex gap-1">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-1.5 flex-1 rounded" style={{ background: i < 2 ? "var(--f-g2)" : "#d7dde0" }} />
            ))}
          </div>
          <div className="grid flex-1 grid-cols-3 gap-1.5">
            {[0, 1, 2].map((i) => (
              <div key={i} className="rounded-sm border-t-2 bg-[#f4f6f8]" style={{ borderColor: "var(--f-g1)" }} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
  return (
    <div className="relative mx-auto hidden h-[320px] w-full max-w-[520px] lg:block" aria-hidden>
      <div className="absolute right-0 top-[-24px] h-[240px] w-[220px]">
        <Cube size={96} tone={1} className="f-bob absolute left-[60px] top-0" />
        <Cube size={84} tone={2} className="f-bob absolute left-[118px] top-[34px] [animation-delay:-1.6s]" />
        <Cube size={70} tone={3} className="f-bob absolute left-[26px] top-[92px] [animation-delay:-3.2s]" />
      </div>
      <div className="f-fan-l absolute left-0 top-[86px] h-[150px] w-[230px]">{card(0)}</div>
      <div className="f-fan-r absolute left-[260px] top-[96px] h-[150px] w-[230px]">{card(2)}</div>
      <div className="absolute left-[120px] top-[48px] z-10 h-[176px] w-[270px] rounded-xl outline outline-[3px] outline-[#fff]">
        {card(1)}
        <span className="absolute -right-3 -top-3 rounded-full px-2.5 py-1 text-xs font-semibold text-white" style={{ background: "var(--f-hot)" }}>
          Option 2 of 3
        </span>
      </div>
    </div>
  );
}

export function Home() {
  const router = useRouter();
  const { isMaker, isAdmin, email, userId, workspaces } = useRole();
  useEffect(() => {
    // Users work from the template gallery; projects and Claude are for admins.
    if (!isMaker) router.replace("/templates");
  }, [isMaker, router]);
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [sections, setSections] = useState<Section[]>([]);
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState({ name: "", businessType: "", businessDescription: "", workspaceId: "" });
  /** "all", a workspace id, "personal" or "shared". */
  const [space, setSpace] = useState("all");
  const [error, setError] = useState("");
  const [createError, setCreateError] = useState("");
  const [brief, setBrief] = useState("");
  const [target, setTarget] = useState("");
  const [starting, setStarting] = useState(false);
  /** Read in the browser only, so the server render never depends on the clock. */
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    if (!isMaker) return;
    let live = true;
    Promise.all([store.listProjects(), store.listSections()])
      .then(([p, s]) => {
        if (!live) return;
        setProjects(p);
        setSections(s);
        setNow(Date.now());
      })
      .catch((e) => live && setError(errorText(e)));
    return () => {
      live = false;
    };
  }, [isMaker]);

  if (!isMaker) return null;

  const myWs = new Set(workspaces.map((w) => w.id));
  const wsName = new Map(workspaces.map((w) => [w.id, w.name]));
  /** Which Home tab a project sits under. Without sign-in (local mode) everything is Personal. */
  const spaceOf = (p: Project) => (p.workspaceId && myWs.has(p.workspaceId) ? p.workspaceId : !p.ownerId || p.ownerId === userId ? "personal" : "shared");
  const inSpace = (p: Project) => space === "all" || spaceOf(p) === space;
  const all = projects ?? [];
  const spaceCount = (id: string) => all.filter((p) => p.kind === "project" && (id === "all" || spaceOf(p) === id)).length;
  const hasShared = all.some((p) => spaceOf(p) === "shared");
  const spaces = [
    { id: "all", label: "All" },
    ...workspaces.map((w) => ({ id: w.id, label: w.name })),
    { id: "personal", label: "Personal" },
    ...(hasShared ? [{ id: "shared", label: isAdmin ? "Other people's" : "Shared with me" }] : []),
  ];
  /** Where new projects and quick sections go from the current tab. */
  const newWs = myWs.has(space) ? space : space === "personal" ? null : (workspaces[0]?.id ?? null);
  const placeLabel = (p: Project) =>
    p.workspaceId && wsName.has(p.workspaceId) ? wsName.get(p.workspaceId)! : spaceOf(p) === "shared" ? (p.access === "view" ? "Shared · view only" : "Shared with you") : "Personal";
  const real = all.filter((p) => p.kind === "project" && inSpace(p));
  const blanks = new Set(all.filter((p) => p.kind === "blank" && inSpace(p)).map((p) => p.id));
  const quick = sections.filter((s) => blanks.has(s.projectId));
  const count = (id: string) => sections.filter((s) => s.projectId === id).length;
  const projectOf = (s: Section) => projects?.find((p) => p.id === s.projectId);
  const chosen = real.find((p) => p.id === target) ?? (target === "quick" ? undefined : real[0]);
  const recent = [...sections].sort((a, b) => b.updatedAt - a.updatedAt);
  const resume = recent.find((s) => s.versions.length > 0);
  const waiting = sections.filter((s) => s.review?.status === "in_review");
  const monthStart = now === null ? Infinity : new Date(new Date(now).getFullYear(), new Date(now).getMonth(), 1).getTime();
  const designsThisMonth = sections.reduce((n, s) => n + s.versions.filter((v) => v.createdAt >= monthStart).length, 0);
  const approved = sections.filter((s) => reviewBadge(s)?.tone === "green").length;
  const name = email ? email.split("@")[0].replace(/[._-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) : "";

  const createProject = async () => {
    setCreateError("");
    const ws = draft.workspaceId === "personal" ? null : draft.workspaceId || newWs;
    const p = { ...newProject(draft.name.trim() || "Untitled project", "project", ws), businessType: draft.businessType, businessDescription: draft.businessDescription };
    try {
      await store.saveProject(p);
      router.push(`/p/${p.id}/settings?new=1`);
    } catch (e) {
      setCreateError(errorText(e));
    }
  };

  const createBlank = async () => {
    setError("");
    try {
      const p = await blankProject(newWs);
      const s = newSection(p, "Quick section");
      await store.saveSection(s);
      router.push(`/s/${s.id}`);
    } catch (e) {
      setError(errorText(e));
    }
  };

  /** Starts a section in the chosen project and hands the brief to the workspace to send. */
  const generate = async () => {
    const text = brief.trim();
    if (!text || starting) return;
    setStarting(true);
    try {
      const p = chosen ?? (await blankProject(newWs));
      const s = newSection(p, p.kind === "blank" ? "Quick section" : "Untitled section");
      await store.saveSection(s);
      try {
        sessionStorage.setItem(promptStartKey(s.id), text);
      } catch {
        /* the workspace opens with an empty composer instead */
      }
      router.push(`/s/${s.id}`);
    } catch (e) {
      setError(errorText(e));
      setStarting(false);
    }
  };

  return (
    <Shell hero>
      {/* Hero: ask first */}
      <section className="f-hero relative overflow-hidden">
        <div className="mx-auto grid max-w-[1360px] items-center gap-10 px-4 pb-16 pt-8 sm:px-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          <div className="space-y-5">
            <p className="text-[15px] font-medium text-[var(--f-hero-mut)]">
              {greeting(now)}
              {name ? `, ${name}` : ""}
            </p>
            <h1 className="font-display text-[clamp(32px,4.2vw,48px)] font-bold leading-[1.06] tracking-[-0.025em]">What are we building today?</h1>
            <p className="max-w-xl text-base leading-relaxed text-[var(--f-hero-mut)]">
              Describe a section in plain words. Imagio designs three options in your brand, ready to edit and export.
            </p>
            <form
              className="max-w-2xl rounded-[18px] bg-white p-4 text-slate-900 shadow-[var(--f-shadow-lg)] sm:p-5"
              onSubmit={(e) => {
                e.preventDefault();
                generate();
              }}
            >
              <label htmlFor="home-brief" className="sr-only">
                Describe the section
              </label>
              <textarea
                id="home-brief"
                value={brief}
                onChange={(e) => setBrief(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    generate();
                  }
                }}
                rows={2}
                placeholder="A pricing section with three plans and a monthly / yearly toggle"
                className="w-full resize-none bg-transparent text-lg leading-relaxed text-slate-900 placeholder:text-slate-400 focus:outline-none"
              />
              <div className="mb-3 mt-2 flex flex-wrap gap-2">
                {CHIPS.map((c) => (
                  <button
                    key={c.label}
                    type="button"
                    onClick={() => {
                      setBrief(c.text);
                      document.getElementById("home-brief")?.focus();
                    }}
                    className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-[13px] font-medium text-slate-800 transition hover:border-slate-300 hover:bg-slate-100"
                  >
                    {c.label}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-3 border-t border-slate-200 pt-3">
                <label className="flex min-w-0 items-center gap-2 text-[13px] font-medium text-slate-600">
                  {chosen ? <Swatches colors={chosen.designSystem.colors} max={4} /> : null}
                  <span className="sr-only">Design system</span>
                  <select
                    value={chosen ? chosen.id : "quick"}
                    onChange={(e) => setTarget(e.target.value)}
                    className="max-w-56 truncate rounded-md bg-transparent py-1 pr-1 font-medium text-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                  >
                    {real.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} design system
                      </option>
                    ))}
                    <option value="quick">Default design system</option>
                  </select>
                </label>
                <span className="ml-auto hidden text-[13px] text-slate-500 sm:inline">3 designs · about 1 to 3 min</span>
                <button
                  type="submit"
                  disabled={!brief.trim() || starting}
                  className="f-spark h-11 rounded-xl px-6 font-display text-[15px] font-bold shadow-[0_8px_20px_-8px_var(--f-g2)] transition disabled:cursor-not-allowed disabled:opacity-60 sm:ml-0"
                >
                  {starting ? "Starting…" : "Generate"}
                </button>
              </div>
            </form>
          </div>
          <HeroArt />
        </div>
        <div className="f-spark h-1" aria-hidden />
      </section>

      <div className="mx-auto max-w-[1360px] space-y-10 px-4 py-8 sm:px-6">
        {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

        {/* At a glance */}
        {projects !== null && (resume || waiting.length > 0 || sections.length > 0) && (
          <div className="grid gap-5 lg:grid-cols-12">
            {resume && (
              <Card lock className="lg:col-span-7">
                <div className="mb-4 flex items-center justify-between gap-3">
                  <h2 className="text-[17px] font-bold text-slate-900">Continue where you left off</h2>
                  <Link href={`/s/${resume.id}`} className="text-sm font-semibold text-indigo-600 hover:underline">
                    Open editor
                  </Link>
                </div>
                <div className="grid items-center gap-5 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
                  <SectionThumb section={resume} project={projectOf(resume)} className="h-[210px] rounded-xl border border-slate-200 [--thumb-scale:0.36]" />
                  <div className="space-y-2 text-sm text-slate-600">
                    <p className="font-display text-xl font-bold leading-tight text-slate-900">{resume.title}</p>
                    <p>
                      {projectOf(resume)?.kind === "blank" ? "Quick section" : projectOf(resume)?.name} · {reviewBadge(resume)?.label ?? "Draft"} · edited {timeAgo(resume.updatedAt)}
                    </p>
                    <p>
                      {resume.versions.length} version{resume.versions.length === 1 ? "" : "s"}
                    </p>
                    <Link
                      href={`/s/${resume.id}`}
                      className="mt-2 inline-flex rounded-lg bg-[var(--f-ink)] px-4 py-2 text-sm font-semibold text-[var(--f-on-ink)] hover:opacity-90"
                    >
                      Resume
                    </Link>
                  </div>
                </div>
              </Card>
            )}
            <div className={cx("flex flex-col gap-5", resume ? "lg:col-span-5" : "lg:col-span-12")}>
              <Card lock>
                <h2 className="text-[17px] font-bold text-slate-900">Waiting for review</h2>
                {waiting.length ? (
                  <ul className="mt-3 space-y-2.5">
                    {waiting.slice(0, 3).map((s) => (
                      <li key={s.id} className="flex items-center gap-3">
                        <SectionThumb section={s} project={projectOf(s)} className="h-10 w-16 shrink-0 rounded-md border border-slate-200 [--thumb-scale:0.05]" />
                        <span className="min-w-0 flex-1 truncate text-sm font-medium text-slate-900">{s.title}</span>
                        <Link href={`/review/${s.id}`} className="text-sm font-semibold text-indigo-600 hover:underline">
                          Review
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-sm text-slate-600">Nothing waiting. Sections sent for review show up here.</p>
                )}
              </Card>
              <Card lock>
                <h2 className="text-[17px] font-bold text-slate-900">Your month in Imagio</h2>
                <dl className="mt-3 grid grid-cols-3 gap-3 text-[13px] text-slate-500">
                  {[
                    [designsThisMonth, "designs saved"],
                    [approved, "approved templates"],
                    [real.length, real.length === 1 ? "project" : "projects"],
                  ].map(([n, l]) => (
                    <div key={String(l)}>
                      <dd className="font-display text-[26px] font-extrabold text-slate-900">{n}</dd>
                      <dt>{l}</dt>
                    </div>
                  ))}
                </dl>
              </Card>
            </div>
          </div>
        )}

        {creating && (
          <Card className="max-w-2xl space-y-4">
            <h2 className="text-lg font-bold text-slate-900">New project</h2>
            <Field label="Project name">
              <Input autoFocus value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="e.g. Acme website relaunch" />
            </Field>
            {workspaces.length > 0 && (
              <Field label="Workspace" help="Everyone in the workspace can open and edit it. Personal projects are only for you until you share them.">
                <Select value={draft.workspaceId || (newWs ?? "personal")} onChange={(e) => setDraft({ ...draft, workspaceId: e.target.value })}>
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
            {createError && (
              <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
                {createError}
              </p>
            )}
            <div className="flex gap-2">
              <Button onClick={createProject}>Create and set up design system</Button>
              <Button variant="ghost" onClick={() => setCreating(false)}>
                Cancel
              </Button>
            </div>
          </Card>
        )}

        {/* Projects */}
        <section aria-labelledby="projects-h" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="projects-h" className="text-[22px] font-bold text-slate-900">
              Projects
            </h2>
            <div className="flex gap-2">
              <Button variant="secondary" onClick={createBlank}>
                Blank section
              </Button>
              <Button onClick={() => setCreating(true)}>New project</Button>
            </div>
          </div>
          {spaces.length > 2 && (
            <nav aria-label="Workspaces" className="flex flex-wrap gap-1 rounded-full border border-slate-200 bg-white p-1 sm:w-fit">
              {spaces.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  aria-pressed={space === w.id}
                  onClick={() => setSpace(w.id)}
                  className={cx("rounded-full px-3.5 py-1.5 text-sm font-medium", space === w.id ? "bg-[var(--f-ink)] text-[var(--f-on-ink)]" : "text-slate-600 hover:bg-slate-100")}
                >
                  {w.label} <span className="ml-0.5 text-xs opacity-70">{spaceCount(w.id)}</span>
                </button>
              ))}
            </nav>
          )}
          {projects === null && error ? null : projects === null ? (
            <p className="flex items-center gap-2 text-sm text-slate-500">
              <Waveform className="h-5 w-16" /> Loading projects…
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {real.map((p) => {
                const own = recent.filter((s) => s.projectId === p.id && s.versions.length).slice(0, 4);
                return (
                  <Link key={p.id} href={`/p/${p.id}`} className="sg-lock group block overflow-hidden rounded-[18px] border border-slate-200 bg-white shadow-[var(--f-shadow)]">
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
                          {count(p.id)} section{count(p.id) === 1 ? "" : "s"}
                        </span>
                      </div>
                      <p className="mb-4 mt-0.5 text-[13px] text-slate-500">
                        {userId ? `${placeLabel(p)} · ` : ""}
                        {p.businessType || "No business type yet"} · {timeAgo(p.updatedAt)}
                      </p>
                      {own.length ? (
                        <div className="grid grid-cols-4 gap-2">
                          {own.map((s) => (
                            <SectionThumb key={s.id} section={s} project={p} className="h-[62px] rounded-lg border border-slate-200 [--thumb-scale:0.075]" />
                          ))}
                        </div>
                      ) : (
                        <div className="grid h-[62px] place-items-center rounded-lg border-[1.5px] border-dashed border-slate-300 text-[13px] text-slate-500">Start your first section</div>
                      )}
                    </div>
                  </Link>
                );
              })}
              <button
                type="button"
                onClick={() => setCreating(true)}
                className="sg-lock flex min-h-[170px] flex-col items-center justify-center gap-2 rounded-[18px] border-[1.5px] border-dashed border-slate-300 font-display text-[15px] font-bold text-slate-600 hover:border-slate-400"
              >
                <span className="f-spark grid h-11 w-11 place-items-center rounded-xl text-2xl" aria-hidden>
                  +
                </span>
                New project
              </button>
            </div>
          )}
        </section>

        {quick.length > 0 && (
          <section aria-labelledby="quick-h" className="space-y-3">
            <h2 id="quick-h" className="text-[22px] font-bold text-slate-900">
              Quick sections <span className="ml-1 align-middle text-sm font-medium text-slate-500">default design system</span>
            </h2>
            <ul className="divide-y divide-slate-200 rounded-[18px] border border-slate-200 bg-white shadow-[var(--f-shadow)]">
              {quick.map((s) => (
                <li key={s.id} className="px-4 py-3">
                  <SectionActions
                    section={s}
                    title={
                      <Link href={`/s/${s.id}`} className="flex items-center justify-between text-sm hover:text-indigo-600">
                        <span className="font-medium text-slate-800">{s.title}</span>
                        <span className="sg-label">{timeAgo(s.updatedAt)}</span>
                      </Link>
                    }
                    onRenamed={(n) => setSections((all) => all.map((x) => (x.id === n.id ? n : x)))}
                    onDuplicated={(c) => setSections((all) => [c, ...all])}
                    onDeleted={(id) => setSections((all) => all.filter((x) => x.id !== id))}
                  />
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </Shell>
  );
}
