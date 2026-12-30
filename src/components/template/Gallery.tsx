"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { compileScene } from "@/lib/scene/compile";
import { store } from "@/lib/storage";
import { applyContent } from "@/lib/template/apply";
import type { Fill, Template } from "@/lib/template/types";
import { createFill, latestVersion, templateVersion } from "@/lib/template/workflow";
import { uid } from "@/lib/tokens";
import { useRole } from "../app/AuthGate";
import { ShareDialog } from "../app/ShareDialog";
import { Shell, timeAgo } from "../app/Shell";
import { Preview } from "../Preview";
import { Button, Card, Input, Waveform, cx } from "../ui";

/** Approved templates to start from, and the sections people made from them. */
export function Gallery() {
  const router = useRouter();
  const params = useSearchParams();
  const tabParam = params.get("tab");
  const tab = tabParam === "mine" || tabParam === "shared" ? tabParam : "templates";
  const only = params.get("t");
  const role = useRole();
  const [templates, setTemplates] = useState<Template[] | null>(null);
  const [fills, setFills] = useState<Fill[]>([]);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState("");
  const [project, setProject] = useState("");
  const [showRetired, setShowRetired] = useState(false);
  const [everyone, setEveryone] = useState(false);
  const [busy, setBusy] = useState("");
  const [sharing, setSharing] = useState<Fill | null>(null);

  useEffect(() => {
    let live = true;
    Promise.all([store.listTemplates(), store.listFills()])
      .then(([t, f]) => {
        if (!live) return;
        setTemplates(t);
        setFills(f);
      })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
  }, []);

  const byId = useMemo(() => new Map((templates ?? []).map((t) => [t.id, t])), [templates]);
  const visible = (templates ?? []).filter((t) => (role.isMaker && showRetired) || t.status === "approved");
  const tags = [...new Set(visible.flatMap((t) => t.tags))].sort();
  const projects = [...new Set(visible.map((t) => t.projectName))].sort();
  const q = query.trim().toLowerCase();
  const shown = visible.filter(
    (t) =>
      (!only || t.id === only) &&
      (!tag || t.tags.includes(tag)) &&
      (!project || t.projectName === project) &&
      (!q || `${t.title} ${t.description} ${t.tags.join(" ")} ${t.projectName}`.toLowerCase().includes(q)),
  );
  /** Your own fills. ownerId comes from the database; older rows and local mode go by email. */
  const isMine = (f: Fill) => (f.ownerId && role.userId ? f.ownerId === role.userId : !role.email || f.createdBy === role.email);
  const sharedFills = fills.filter((f) => !isMine(f) && f.access && !role.isAdmin);
  const myFills = fills.filter((f) => (role.isAdmin && everyone) || isMine(f));
  const listed = tab === "shared" ? sharedFills : myFills;

  const attempt = async (fn: () => Promise<void>) => {
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };
  const use = async (t: Template) => {
    setBusy(t.id);
    try {
      const f = await createFill(t, role.email);
      router.push(`/f/${f.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy("");
    }
  };

  const setStatus = async (t: Template, status: Template["status"]) => {
    await attempt(async () => {
      const next = await store.saveTemplate({ ...t, status });
      setTemplates((all) => (all ?? []).map((x) => (x.id === t.id ? next : x)));
    });
  };

  return (
    <Shell>
      {error && <p role="alert" className="mb-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <div className="mb-6 flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h1 className="text-3xl font-bold text-slate-900">{tab === "mine" ? "My sections" : tab === "shared" ? "Shared with me" : "Templates"}</h1>
        <span className="sg-label">{tab === "mine" ? "Your content in approved designs" : tab === "shared" ? "Sections other people shared with you" : "Approved designs, ready for your content"}</span>
      </div>
      <nav className="mb-5 flex gap-1 border-b border-slate-200" aria-label="Views">
        {(
          [
            ["templates", "Templates", "/templates", visible.length],
            ["mine", "My sections", "/templates?tab=mine", myFills.length],
            ...(sharedFills.length || tab === "shared" ? ([["shared", "Shared with me", "/templates?tab=shared", sharedFills.length]] as const) : []),
          ] as const
        ).map(([id, label, href, n]) => (
          <Link key={id} href={href} aria-current={tab === id ? "page" : undefined} className={cx("-mb-px flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium", tab === id ? "border-indigo-600 text-slate-900" : "border-transparent text-slate-600 hover:text-slate-900")}>
            {label} <span className="sg-label">{n}</span>
          </Link>
        ))}
      </nav>

      {templates === null && error ? null : templates === null ? (
        <p className="sg-label flex items-center gap-2">
          <Waveform className="h-5 w-16" /> Loading…
        </p>
      ) : tab === "templates" ? (
        <>
          <div className="mb-5 flex flex-wrap items-center gap-2">
            <Input aria-label="Search templates" placeholder="Search templates…" value={query} onChange={(e) => setQuery(e.target.value)} className="max-w-xs py-1.5" />
            {projects.length > 1 && (
              <select aria-label="Design system" value={project} onChange={(e) => setProject(e.target.value)} className="rounded border border-slate-300 bg-slate-50 px-2 py-1.5 text-sm">
                <option value="">All brands</option>
                {projects.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            )}
            {tags.map((t) => (
              <button key={t} type="button" aria-pressed={tag === t} onClick={() => setTag(tag === t ? "" : t)} className={cx("rounded-full border px-2.5 py-1 text-xs", tag === t ? "border-indigo-600 bg-indigo-50 text-indigo-700" : "border-slate-300 text-slate-700 hover:border-indigo-400")}>
                {t}
              </button>
            ))}
            {role.isMaker && (
              <label className="ml-auto flex items-center gap-2 text-xs text-slate-600">
                <input type="checkbox" checked={showRetired} onChange={(e) => setShowRetired(e.target.checked)} /> Show retired
              </label>
            )}
          </div>
          {only && (
            <p className="mb-4 text-sm">
              <Link href="/templates" className="text-indigo-600 underline">
                Show all templates
              </Link>
            </p>
          )}
          {shown.length === 0 ? (
            <Card>
              <p className="text-slate-700">
                {visible.length
                  ? "No templates match."
                  : role.isMaker
                    ? "No approved templates yet. Open a section, then use Send for review to turn it into a template."
                    : "No templates yet. The design team is still preparing them."}
              </p>
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {shown.map((t) => (
                <TemplateCard key={t.id} t={t} busy={busy === t.id} onUse={() => use(t)} maker={role.isMaker} approver={role.canApprove} onStatus={(s) => setStatus(t, s)} used={fills.filter((f) => f.templateId === t.id).length} />
              ))}
            </div>
          )}
        </>
      ) : (
        <>
          {sharing && (
            <ShareDialog kind="fill" id={sharing.id} title={sharing.title || "Untitled"} ownerEmail={sharing.createdBy} onClose={() => setSharing(null)} />
          )}
          {role.isAdmin && tab === "mine" && (
            <label className="mb-4 flex items-center gap-2 text-xs text-slate-600">
              <input type="checkbox" checked={everyone} onChange={(e) => setEveryone(e.target.checked)} /> Show everyone&apos;s sections
            </label>
          )}
          {listed.length === 0 ? (
            <Card className="flex flex-col items-start gap-3">
              <p className="text-slate-700">{tab === "shared" ? "Nobody has shared a section with you yet." : "No sections yet. Pick a template to start one."}</p>
              <Link href="/templates" className="text-sm font-medium text-indigo-600 underline">
                Browse templates
              </Link>
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {listed.map((f) => (
                <FillCard
                  key={f.id}
                  f={f}
                  t={byId.get(f.templateId)}
                  showOwner={everyone || tab === "shared"}
                  own={isMine(f) || role.isAdmin}
                  onShare={role.userId ? () => setSharing(f) : undefined}
                  onDuplicate={() => attempt(async () => {
                    const copy: Fill = { ...structuredClone(f), id: uid("sg").replace("_", "-"), title: `${f.title} (copy)`, createdBy: role.email || f.createdBy, ownerId: role.userId || undefined, access: "edit", createdAt: Date.now(), updatedAt: Date.now() };
                    const stored = await store.saveFill(copy);
                    setFills((all) => [stored, ...all]);
                  })}
                  onDelete={() => attempt(async () => {
                    if (!window.confirm(`Delete "${f.title}"? This can't be undone.`)) return;
                    await store.deleteFill(f.id);
                    setFills((all) => all.filter((x) => x.id !== f.id));
                  })}
                />
              ))}
            </div>
          )}
        </>
      )}
    </Shell>
  );
}

function TemplateCard({
  t,
  busy,
  onUse,
  maker,
  approver,
  onStatus,
  used,
}: {
  t: Template;
  busy: boolean;
  onUse: () => void;
  maker: boolean;
  approver: boolean;
  onStatus: (s: Template["status"]) => void;
  used: number;
}) {
  const tv = latestVersion(t);
  const code = useMemo(() => compileScene(tv.scene, { rootClass: t.id }), [tv, t.id]);
  return (
    <div className={cx("sg-lock flex flex-col rounded-2xl border border-slate-200 bg-white", t.status === "retired" && "opacity-60")}>
      <div className="pointer-events-none h-48 overflow-hidden rounded-t-md border-b border-slate-200 bg-slate-50 p-2">
        <Preview code={code} designSystem={tv.designSystem} rootClass={t.id} breakpoints={tv.breakpoints} compact />
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div>
          <h2 className="font-semibold text-slate-900">{t.title}</h2>
          <p className="sg-label mt-1">
            {t.projectName} · v{tv.version}
            {t.status === "retired" ? " · retired" : ""}
            {maker ? ` · used ${used}×` : ""}
          </p>
        </div>
        {t.description && <p className="text-sm text-slate-600">{t.description}</p>}
        {!!t.tags.length && (
          <ul className="flex flex-wrap gap-1">
            {t.tags.map((x) => (
              <li key={x} className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                {x}
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-slate-500">
          {tv.slots.fields.length} editable field{tv.slots.fields.length === 1 ? "" : "s"}
          {tv.slots.groups.length ? ` · ${tv.slots.groups.map((g) => `${g.label} (${g.min}–${g.max})`).join(" · ")}` : ""}
        </p>
        <div className="mt-auto flex flex-wrap items-center gap-2 pt-2">
          <Button onClick={onUse} disabled={busy || t.status !== "approved"}>
            {busy ? "Starting…" : "Use template"}
          </Button>
          {maker && (
            <Link href={`/s/${t.sourceSectionId}`} className="rounded px-2 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100">
              Source
            </Link>
          )}
          {approver && (
            <>
              <Button variant={t.status === "approved" ? "danger" : "ghost"} className="ml-auto px-2 py-1 text-[11px]" onClick={() => onStatus(t.status === "approved" ? "retired" : "approved")}>
                {t.status === "approved" ? "Retire" : "Restore"}
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function FillCard({
  f,
  t,
  showOwner,
  own,
  onShare,
  onDuplicate,
  onDelete,
}: {
  f: Fill;
  t?: Template;
  showOwner: boolean;
  own: boolean;
  onShare?: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const tv = t ? templateVersion(t, f.templateVersion) : null;
  const code = useMemo(() => (tv ? compileScene(applyContent(tv, f.content).scene, { rootClass: f.id }) : null), [tv, f]);
  const update = t && latestVersion(t).version > f.templateVersion;
  return (
    <div className="sg-lock flex flex-col rounded-2xl border border-slate-200 bg-white">
      <Link href={`/f/${f.id}`} className="block rounded-t-md" aria-label={`Open ${f.title}`}>
        <div className="pointer-events-none h-48 overflow-hidden rounded-t-md border-b border-slate-200 bg-slate-50 p-2">
          {code && tv ? <Preview code={code} designSystem={tv.designSystem} rootClass={f.id} breakpoints={tv.breakpoints} compact /> : <div className="sg-label grid h-full place-items-center">Template not available</div>}
        </div>
      </Link>
      <div className="space-y-2 p-4">
        <Link href={`/f/${f.id}`} className="font-semibold text-slate-900 hover:text-indigo-600">
          <h2>{f.title || "Untitled"}</h2>
        </Link>
        <p className="sg-label">
          {t?.title ?? "Unknown template"} · {timeAgo(f.updatedAt)}
          {showOwner && f.createdBy ? ` · ${f.createdBy}` : ""}
          {!own && f.access === "view" ? " · view only" : ""}
        </p>
        {update && <p className="text-xs font-medium text-amber-700">Template update available</p>}
        <div className="flex gap-1">
          <Button variant="ghost" className="px-2 py-1 text-[11px]" onClick={onDuplicate}>
            Duplicate
          </Button>
          {own && onShare && (
            <Button variant="ghost" className="px-2 py-1 text-[11px]" onClick={onShare}>
              Share
            </Button>
          )}
          {own && (
            <Button variant="danger" className="ml-auto px-2 py-1 text-[11px]" onClick={onDelete}>
              Delete
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
