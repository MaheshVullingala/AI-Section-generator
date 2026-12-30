"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAutosave } from "@/lib/autosave";
import { whileBusy } from "@/lib/unsaved";
import { compileScene, walk } from "@/lib/scene/compile";
import { same } from "@/lib/merge";
import { findNode, findParent } from "@/lib/scene/ops";
import type { Scene, SceneNode } from "@/lib/scene/types";
import { store } from "@/lib/storage";
import { authHeaders } from "@/lib/supabase";
import { failed, runItemTests, testKey } from "@/lib/template/autotest";
import { ANIMATION_PRESETS } from "@/lib/template/presets";
import { backgroundOptions, cleanSlots } from "@/lib/template/propose";
import { emptyContent, fieldKey, REVIEW_CHECKLIST, type FieldSlot, type FillContent, type GroupSlot, type SectionReview, type SlotKind, type TemplateSlots, type TemplateVersion } from "@/lib/template/types";
import { addComment, approve, requestChanges, reviewBadge } from "@/lib/template/workflow";
import type { Project, Section } from "@/lib/types";
import { useRole } from "../app/AuthGate";
import { Shell, timeAgo } from "../app/Shell";
import { errorText, LoadFailed, SaveFailed, SaveNote } from "../app/Status";
import { Preview } from "../Preview";
import { Button, Card, Input, Spinner, Textarea, cx } from "../ui";
import { TemplateFiller } from "./TemplateFiller";

const TONES = {
  amber: "bg-amber-100 text-amber-800",
  red: "bg-red-100 text-red-700",
  green: "bg-emerald-100 text-emerald-800",
  slate: "bg-slate-100 text-slate-700",
  blue: "bg-sky-100 text-sky-800",
};
export function Badge({ label, tone }: { label: string; tone: keyof typeof TONES }) {
  return <span className={cx("rounded-full px-2.5 py-0.5 text-xs font-medium", TONES[tone])}>{label}</span>;
}

/**
 * Review a design before it becomes a template: choose what people can edit (text, images,
 * icons, links, repeatable items, backgrounds, animation styles), test it as a user, then approve.
 */
export function ReviewSection({ sectionId }: { sectionId: string }) {
  const router = useRouter();
  const role = useRole();
  const [section, setSection] = useState<Section | null | undefined>(undefined);
  const [project, setProject] = useState<Project | null>(null);
  const [view, setView] = useState<"setup" | "test">("setup");
  const [selected, setSelected] = useState<string | null>(null);
  const [claude, setClaude] = useState<"idle" | "busy" | "error">("idle");
  const [claudeError, setClaudeError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [testContent, setTestContent] = useState<FillContent>(emptyContent);
  const [testing, setTesting] = useState<{ done: number; total: number } | null>(null);
  const [acceptProblems, setAcceptProblems] = useState(false);
  const sectionRef = useRef<Section | null>(null);

  useEffect(() => {
    let live = true;
    (async () => {
      const s = await store.getSection(sectionId);
      const p = s ? await store.getProject(s.projectId) : null;
      if (!live) return;
      sectionRef.current = s;
      setSection(s);
      setProject(p);
    })().catch((e) => live && setLoadError(errorText(e)));
    return () => {
      live = false;
    };
  }, [sectionId]);

  const onSaved = useCallback((stored: Section, sent: Section) => {
    if (sectionRef.current !== sent) return;
    sectionRef.current = stored;
    setSection(stored);
  }, []);
  const { saver, status } = useAutosave<Section>(store.saveSection, onSaved);
  /** Shows and stores the section, right away or after a pause in typing. */
  const persist = useCallback(
    (next: Section, now = false) => {
      sectionRef.current = next;
      setSection(next);
      return saver.queue(next, now ? 0 : 600);
    },
    [saver],
  );
  const updateReview = useCallback(
    (fn: (r: SectionReview) => SectionReview) => {
      const cur = sectionRef.current;
      if (cur?.review) persist({ ...cur, review: fn(cur.review) });
    },
    [persist],
  );

  const version = section?.review ? section.versions.find((v) => v.id === section.review!.versionId) : undefined;
  const scene = version?.scene;

  // Claude improves the automatic draft once, the first time the review is opened.
  const asked = useRef(false);
  const askClaude = useCallback(async () => {
    const cur = sectionRef.current;
    const sent = cur?.review?.slots;
    const sc = cur?.review && cur.versions.find((v) => v.id === cur.review!.versionId)?.scene;
    if (!cur?.review || !sc) return;
    setClaude("busy");
    setClaudeError("");
    try {
      const res = await whileBusy(fetch("/api/template-slots", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await authHeaders()) },
        body: JSON.stringify({ scene: sc, slots: cur.review.slots }),
      }));
      const data = (await res.json().catch(() => ({}))) as { slots?: TemplateSlots; notes?: string[]; error?: string };
      if (!res.ok || !data.slots) throw new Error(data.error || `Request failed (${res.status})`);
      // Keep the reviewer's own background, animation and brand choices, and every field or group they changed while this ran.
      updateReview((r) => ({ ...r, slots: cleanSlots(withReviewerEdits(sent!, r.slots, data.slots!), sc), notes: data.notes, claudeChecked: true }));
      setClaude("idle");
    } catch (e) {
      setClaude("error");
      setClaudeError(e instanceof Error ? e.message : String(e));
    }
  }, [updateReview]);
  useEffect(() => {
    if (section?.review && !section.review.claudeChecked && section.review.status === "in_review" && !asked.current) {
      asked.current = true;
      const t = setTimeout(askClaude, 0);
      return () => clearTimeout(t);
    }
  }, [section, askClaude]);

  const code = scene ? compileScene(scene, { rootClass: sectionId, editor: true }) : null;
  const onSelect = useCallback((id: string) => setSelected(id), []);
  const binding = useMemo(() => ({ selectedId: selected, onSelect }), [selected, onSelect]);
  const reviewSlots = section?.review?.slots;
  const specBps = section?.spec.breakpoints;
  // The React compiler memoizes this; TemplateFiller only needs a stable value between edits.
  const testTv: TemplateVersion | null =
    scene && reviewSlots && project && version
      ? { version: 0, sourceVersionId: version.id, scene, designSystem: project.designSystem, breakpoints: specBps?.length ? specBps : project.designSystem.breakpoints, slots: reviewSlots, approvedBy: "", approvedAt: 0 }
      : null;

  if (loadError) return <LoadFailed error={loadError} />;
  if (section === undefined) return <Shell>Loading…</Shell>;
  if (!section || !project)
    return (
      <Shell>
        <p>
          This section doesn&apos;t exist. <Link href="/review" className="text-indigo-600 underline">Back to review</Link>
        </p>
      </Shell>
    );
  const review = section.review;
  if (!review || !scene || !version || !testTv)
    return (
      <Shell crumbs={[{ label: "Review", href: "/review" }, { label: section.title }]}>
        <Card className="max-w-xl space-y-3">
          <p className="text-slate-700">{review ? "The version that was sent for review no longer exists." : "This section hasn't been sent for review."}</p>
          <Link href={`/s/${section.id}`} className="text-sm font-medium text-indigo-600 underline">
            Open the section and use Send for review
          </Link>
        </Card>
      </Shell>
    );

  const slots = review.slots;
  const setSlots = (s: TemplateSlots) => updateReview((r) => ({ ...r, slots: cleanSlots(s, scene) }));
  const badge = reviewBadge(section)!;
  const checklistDone = REVIEW_CHECKLIST.every((c) => review.checklist[c.id]);
  const key = testKey(version.id, slots);
  const tests = review.tests?.key === key ? review.tests : undefined;
  const problems = tests?.results.filter(failed) ?? [];
  const testsOk = !!tests && (problems.length === 0 || acceptProblems);
  const canApprove = checklistDone && testsOk && (slots.fields.length > 0 || slots.groups.length > 0) && !!review.title.trim();
  const versionNo = section.versions.findIndex((v) => v.id === version.id) + 1;

  /** Stores a decision or comment right away. The note is only cleared once it's stored. */
  const decide = async (next: Section) => {
    const before = sectionRef.current!;
    if (await persist(next, true)) return setNote("");
    // Not stored: take it back off the screen, so it doesn't look done and isn't added twice.
    const why = saver.getStatus().error;
    saver.cancel();
    persist({ ...sectionRef.current!, review: { ...sectionRef.current!.review!, status: before.review!.status, comments: before.review!.comments } });
    throw new Error(`That wasn't saved, so your note is still here. ${why}`);
  };
  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell
      wide
      crumbs={[{ label: "Review", href: "/review" }, { label: review.title || section.title }]}
      actions={
        <>
          <SaveNote status={status} />
          <Link href={`/s/${section.id}`} className="rounded-full px-3 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-indigo-600">
            Open section
          </Link>
        </>
      }
    >
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 bg-white/70 px-4 py-2.5">
        <Badge {...badge} />
        <span className="sg-label">
          v{versionNo} · sent by {review.submittedBy || "someone"} {timeAgo(review.submittedAt)}
          {review.templateId ? " · updates an existing template" : ""}
        </span>
        <div className="ml-auto inline-flex rounded-md border border-slate-300 bg-white p-0.5" role="tablist">
          {(
            [
              ["setup", "Set up editing"],
              ["test", "Test as a user"],
            ] as const
          ).map(([v, label]) => (
            <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)} className={cx("rounded px-3 py-1 text-sm", view === v ? "bg-indigo-600 text-white" : "text-slate-700")}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <SaveFailed status={status} onRetry={saver.flush} className="mx-4 mt-3" />
      {error && <p role="alert" className="mx-4 mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      {view === "test" ? (
        <>
          <p className="mx-4 mt-3 rounded bg-indigo-50 px-3 py-2 text-sm text-indigo-900">
            This is exactly what users will get. Try adding and removing items, long text and other backgrounds. Nothing here is saved.
          </p>
          <TemplateFiller tv={testTv} content={testContent} onChange={setTestContent} rootClass={section.id} />
        </>
      ) : (
        <div className="grid gap-6 p-4 xl:grid-cols-[1fr_440px]">
          <div className="min-w-0 space-y-3">
            <Preview code={code!} designSystem={project.designSystem} rootClass={sectionId} breakpoints={testTv.breakpoints} editor={binding} />
            <SelectionPanel scene={scene} selected={selected} slots={slots} onSlots={setSlots} />
            {!!version.issues?.length && (
              <div className="rounded-md bg-amber-50 p-3 text-xs text-amber-900">
                <p className="mb-1 font-semibold">The quality check found {version.issues.length} issue{version.issues.length > 1 ? "s" : ""} in this version</p>
                <ul className="list-disc space-y-0.5 pl-4">
                  {version.issues.map((i) => (
                    <li key={i}>{i}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <aside className="space-y-4">
            <Card className="space-y-3 p-4">
              <h2 className="font-semibold text-slate-900">Template details</h2>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">Name in the gallery</span>
                <Input value={review.title} onChange={(e) => updateReview((r) => ({ ...r, title: e.target.value }))} className="py-1.5" />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">When to use it</span>
                <Textarea value={review.description} onChange={(e) => updateReview((r) => ({ ...r, description: e.target.value }))} className="min-h-16 py-1.5" placeholder="e.g. Product overview with 3 to 8 product hexagons" />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">Tags, comma separated</span>
                <TagInput tags={review.tags} onChange={(tags) => updateReview((r) => ({ ...r, tags }))} />
              </label>
            </Card>

            <Card className="space-y-2 p-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-semibold text-slate-900">Imagio&apos;s check</h2>
                <Button variant="ghost" className="px-2 py-1 text-[11px]" disabled={claude === "busy"} onClick={askClaude}>
                  {claude === "busy" ? <Spinner /> : null} {review.claudeChecked ? "Ask again" : "Ask Imagio"}
                </Button>
              </div>
              {claude === "busy" ? (
                <p className="text-sm text-slate-600">Imagio is naming the fields, setting text limits and looking for risks…</p>
              ) : claude === "error" ? (
                <p className="text-sm text-red-700">{claudeError} The automatic draft below still works.</p>
              ) : review.notes?.length ? (
                <ul className="list-disc space-y-1 pl-4 text-sm text-slate-700">
                  {review.notes.map((n, i) => (
                    <li key={i}>{n}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-slate-600">{review.claudeChecked ? "No risks found." : "Not checked yet."}</p>
              )}
            </Card>

            <FieldsCard scene={scene} slots={slots} onSlots={setSlots} selected={selected} onSelect={setSelected} />
            <GroupsCard scene={scene} slots={slots} onSlots={setSlots} onSelect={setSelected} />
            <OptionsCard project={project} scene={scene} slots={slots} onSlots={setSlots} />

            <Card className="space-y-2 p-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-semibold text-slate-900">Item tests</h2>
                <Button
                  variant="ghost"
                  className="px-2 py-1 text-[11px]"
                  disabled={!!testing}
                  onClick={async () => {
                    setTesting({ done: 0, total: 1 });
                    setAcceptProblems(false);
                    const results = await runItemTests(testTv, testTv.breakpoints, `${section.id}-t`, (done, total) => setTesting({ done, total }));
                    setTesting(null);
                    updateReview((r) => ({ ...r, tests: { key, at: Date.now(), results } }));
                  }}
                >
                  {testing ? <Spinner /> : null} {tests ? "Run again" : "Run tests"}
                </Button>
              </div>
              <p className="text-xs text-slate-500">Renders the template with every repeatable group at its minimum and maximum, at each breakpoint, and checks for script errors and sideways scrolling.</p>
              {testing ? (
                <p className="text-sm text-slate-600">
                  Testing… {testing.done} of {testing.total}
                </p>
              ) : !tests ? (
                <p className="text-sm text-amber-700">{review.tests ? "The groups changed since the last run. Run the tests again." : "Not run yet. Needed before approving."}</p>
              ) : problems.length === 0 ? (
                <p className="text-sm text-emerald-700">All {tests.results.length} renders passed.</p>
              ) : (
                <div className="space-y-2">
                  <p className="text-sm text-red-700">
                    {problems.length} of {tests.results.length} renders had problems:
                  </p>
                  <ul className="max-h-48 space-y-1 overflow-auto text-xs text-slate-700">
                    {problems.map((r, i) => (
                      <li key={i} className="rounded bg-red-50 px-2 py-1">
                        <span className="font-medium">{r.label}</span> · {r.breakpoint} {r.width}px
                        {r.errors.map((e, j) => (
                          <span key={j} className="block font-mono text-[11px] text-red-700">Script error: {e}</span>
                        ))}
                        {r.overflow > 0 && <span className="block text-amber-800">Scrolls sideways by {r.overflow}px</span>}
                        {r.timedOut && <span className="block text-amber-800">Didn&apos;t finish loading</span>}
                      </li>
                    ))}
                  </ul>
                  <p className="text-xs text-slate-500">Lower the max (or raise the min) for the group that fails, or fix the design first. Use &ldquo;Test as a user&rdquo; to see it.</p>
                  <label className="flex items-start gap-2 text-xs text-slate-700">
                    <input type="checkbox" className="mt-0.5" checked={acceptProblems} onChange={(e) => setAcceptProblems(e.target.checked)} />
                    I&apos;ve looked at these and want to approve anyway
                  </label>
                </div>
              )}
            </Card>

            <Card className="space-y-2 p-4">
              <h2 className="font-semibold text-slate-900">Checklist</h2>
              {REVIEW_CHECKLIST.map((c) => (
                <label key={c.id} className="flex items-start gap-2 text-sm text-slate-700">
                  <input type="checkbox" className="mt-1" checked={!!review.checklist[c.id]} onChange={(e) => updateReview((r) => ({ ...r, checklist: { ...r.checklist, [c.id]: e.target.checked } }))} />
                  {c.label}
                </label>
              ))}
            </Card>

            <Card className="space-y-3 p-4">
              <h2 className="font-semibold text-slate-900">Decision</h2>
              <ol className="max-h-48 space-y-2 overflow-auto text-sm">
                {review.comments.map((c, i) => (
                  <li key={i} className="border-l-2 border-slate-200 pl-2">
                    <p className="sg-label">
                      {c.by} · {timeAgo(c.at)} · {c.kind === "changes" ? "changes requested" : c.kind}
                    </p>
                    <p className="text-slate-700">{c.text}</p>
                  </li>
                ))}
              </ol>
              <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Comment, or what to change. With Approve, it's shown to users as the update note." className="min-h-16 py-1.5" />
              <div className="flex flex-wrap gap-2">
                {role.canApprove && (
                  <Button
                    disabled={busy || !canApprove}
                    title={canApprove ? "" : "Run the item tests, tick every checklist item, name the template and keep at least one editable field"}
                    onClick={() =>
                      act(async () => {
                        // Everything on screen has to be stored before it's published.
                        if (!(await saver.flush())) throw new Error("Your latest changes couldn't be saved, so nothing was published. Try again.");
                        const { template } = await approve(sectionRef.current!, project, role.email || "admin", note.trim());
                        router.push(`/templates?t=${template.id}`);
                      })
                    }
                  >
                    {review.templateId ? "Approve update" : "Approve and publish"}
                  </Button>
                )}
                {role.canApprove && (
                  <Button
                    variant="secondary"
                    disabled={busy || !note.trim()}
                    onClick={() =>
                      act(async () => {
                        await decide(requestChanges(sectionRef.current!, role.email || "admin", note.trim()));
                      })
                    }
                  >
                    Request changes
                  </Button>
                )}
                <Button
                  variant="ghost"
                  disabled={busy || !note.trim()}
                  onClick={() =>
                    act(async () => {
                      await decide(addComment(sectionRef.current!, role.email || "admin", note.trim()));
                    })
                  }
                >
                  Comment
                </Button>
              </div>
              {!role.canApprove && <p className="text-xs text-slate-500">You can comment and set up the editable parts. An approver or admin approves or asks for changes.</p>}
              {role.canApprove && (!checklistDone || !testsOk) && <p className="text-xs text-slate-500">To approve, run the item tests and tick every checklist item.</p>}
            </Card>
          </aside>
        </div>
      )}
    </Shell>
  );
}

/** The AI's fields and groups, with whatever the reviewer changed, added or locked since it was asked put back on top. */
function withReviewerEdits(asked: TemplateSlots, now: TemplateSlots, ai: TemplateSlots): TemplateSlots {
  const pick = <T,>(a: T[], n: T[], x: T[], key: (v: T) => string): T[] => {
    const before = new Map(a.map((v) => [key(v), v]));
    const current = new Map(n.map((v) => [key(v), v]));
    const touched = (k: string) => !same(before.get(k), current.get(k));
    const out = x.flatMap((v) => (touched(key(v)) ? (current.has(key(v)) ? [current.get(key(v))!] : []) : [v]));
    const has = new Set(out.map(key));
    return [...out, ...n.filter((v) => touched(key(v)) && !has.has(key(v)))];
  };
  return { ...now, fields: pick(asked.fields, now.fields, ai.fields, fieldKey), groups: pick(asked.groups, now.groups, ai.groups, (g) => g.id) };
}

function TagInput({ tags, onChange }: { tags: string[]; onChange: (t: string[]) => void }) {
  const [text, setText] = useState(tags.join(", "));
  return (
    <Input
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        onChange([...new Set(e.target.value.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean))].slice(0, 12));
      }}
      placeholder="hero, benefits, tabs"
      className="py-1.5"
    />
  );
}

const KIND_LABEL: Record<SlotKind, string> = { text: "Text", image: "Image", icon: "Icon", link: "Link / button" };

/** Shows what's selected in the preview and turns it into an editable field or a repeatable group. */
function SelectionPanel({ scene, selected, slots, onSlots }: { scene: Scene; selected: string | null; slots: TemplateSlots; onSlots: (s: TemplateSlots) => void }) {
  const node = selected ? findNode(scene, selected) : null;
  if (!node) return <p className="text-xs text-slate-500">Click an element in the preview to see or change how users can edit it.</p>;
  const field = slots.fields.find((f) => f.node === node.id && !f.attr);
  const parent = findParent(scene, node.id);
  const inGroup = slots.groups.find((g) => g.containers.some((c) => c.node === parent?.id));
  const kinds: SlotKind[] = node.tag === "img" ? ["image"] : node.tag === "svg" ? ["icon"] : !node.children?.length ? ["text", "link"] : ["link"];
  const lookAlikes = parent?.children?.map((c, i) => (c.tag === node.tag ? i : -1)).filter((i) => i >= 0) ?? [];
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white px-3 py-2 text-sm">
      <span className="font-mono text-xs text-slate-500">
        Selected: {node.name || node.tag} <span className="text-slate-400">#{node.id}</span>
      </span>
      {field ? (
        <>
          <span className="text-emerald-700">Editable as {KIND_LABEL[field.kind].toLowerCase()}</span>
          <Button variant="ghost" className="px-2 py-1 text-[11px]" onClick={() => onSlots({ ...slots, fields: slots.fields.filter((f) => f !== field) })}>
            Lock it
          </Button>
        </>
      ) : (
        kinds.map((k) => (
          <Button
            key={k}
            variant="secondary"
            className="px-2 py-1 text-[11px]"
            onClick={() => {
              const f: FieldSlot = { node: node.id, kind: k, label: node.name || KIND_LABEL[k], ...(k === "text" && node.text ? { maxChars: Math.ceil(node.text.length * 1.5) + 10 } : {}) };
              onSlots({ ...slots, fields: [...slots.fields, f] });
            }}
          >
            Make editable: {KIND_LABEL[k]}
          </Button>
        ))
      )}
      {parent && !inGroup && lookAlikes.length >= 2 && (
        <Button
          variant="ghost"
          className="px-2 py-1 text-[11px]"
          onClick={() =>
            onSlots({
              ...slots,
              groups: [...slots.groups, { id: `g-${parent.id}`, label: parent.name || `${node.name || node.tag} items`, itemLabel: (node.name || "Item").replace(/\s*\d+$/, ""), containers: [{ node: parent.id, items: lookAlikes }], min: 1, max: Math.max(lookAlikes.length + 4, lookAlikes.length * 2) }],
            })
          }
        >
          Make these {lookAlikes.length} repeatable
        </Button>
      )}
    </div>
  );
}

function rowsByOrder(scene: Scene, fields: FieldSlot[]): FieldSlot[] {
  const order = new Map<string, number>();
  let i = 0;
  walk(scene.root, (n) => order.set(n.id, i++));
  return [...fields].sort((a, b) => (order.get(a.node) ?? 0) - (order.get(b.node) ?? 0));
}

function FieldsCard({ scene, slots, onSlots, selected, onSelect }: { scene: Scene; slots: TemplateSlots; onSlots: (s: TemplateSlots) => void; selected: string | null; onSelect: (id: string) => void }) {
  const set = (key: string, patch: Partial<FieldSlot>) => onSlots({ ...slots, fields: slots.fields.map((f) => (fieldKey(f) === key ? { ...f, ...patch } : f)) });
  const rows = rowsByOrder(scene, slots.fields);
  const ref = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (selected) ref.current?.querySelector(`[data-node="${CSS.escape(selected)}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [selected]);
  return (
    <Card className="space-y-2 p-4">
      <h2 className="font-semibold text-slate-900">
        Editable fields <span className="sg-label ml-1">{slots.fields.length}</span>
      </h2>
      <p className="text-xs text-slate-500">Everything else stays locked. Fields inside a repeatable item apply to every item.</p>
      <ol ref={ref} className="max-h-96 space-y-1.5 overflow-auto pr-1">
        {rows.map((f) => (
          <li key={fieldKey(f)} data-node={f.node} className={cx("rounded border p-2", selected === f.node ? "border-indigo-400 bg-indigo-50" : "border-slate-200")}>
            <div className="flex items-center gap-1.5">
              <button type="button" className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] uppercase text-slate-600 hover:bg-indigo-100" title="Show in preview" onClick={() => onSelect(f.node)}>
                {f.attr ? "Hidden text" : KIND_LABEL[f.kind]}
              </button>
              <Input aria-label="Field label" value={f.label} onChange={(e) => set(fieldKey(f), { label: e.target.value })} className="py-1 text-xs" />
              <button type="button" aria-label={`Lock ${f.label}`} title="Lock (not editable)" className="shrink-0 px-1 text-slate-400 hover:text-red-600" onClick={() => onSlots({ ...slots, fields: slots.fields.filter((x) => fieldKey(x) !== fieldKey(f)) })}>
                ✕
              </button>
            </div>
            {(f.kind === "text" || f.kind === "link") && (
              <div className="mt-1.5 flex items-center gap-3 pl-1 text-[11px] text-slate-600">
                <label className="flex items-center gap-1">
                  Max
                  <input type="number" min={1} max={5000} value={f.maxChars ?? ""} onChange={(e) => set(fieldKey(f), { maxChars: e.target.value ? Number(e.target.value) : undefined })} className="w-16 rounded border border-slate-300 px-1 py-0.5" />
                  chars
                </label>
                {f.kind === "text" && (
                  <label className="flex items-center gap-1">
                    <input type="checkbox" checked={!!f.multiline} onChange={(e) => set(fieldKey(f), { multiline: e.target.checked || undefined })} /> Paragraph
                  </label>
                )}
                <span className="truncate font-mono text-slate-400">#{f.node}{f.attr ? ` ${f.attr}` : ""}</span>
              </div>
            )}
          </li>
        ))}
      </ol>
    </Card>
  );
}

function GroupsCard({ scene, slots, onSlots, onSelect }: { scene: Scene; slots: TemplateSlots; onSlots: (s: TemplateSlots) => void; onSelect: (id: string) => void }) {
  const set = (id: string, patch: Partial<GroupSlot>) => onSlots({ ...slots, groups: slots.groups.map((g) => (g.id === id ? { ...g, ...patch } : g)) });
  const label = (id: string) => {
    const n = findNode(scene, id);
    return n?.name || n?.tag || id;
  };
  return (
    <Card className="space-y-2 p-4">
      <h2 className="font-semibold text-slate-900">
        Repeatable items <span className="sg-label ml-1">{slots.groups.length}</span>
      </h2>
      <p className="text-xs text-slate-500">Users can add, remove, duplicate and reorder these within the limits. Test them in &ldquo;Test as a user&rdquo;.</p>
      {!slots.groups.length && <p className="text-sm text-slate-600">None. Select an item in the preview and use &ldquo;Make these repeatable&rdquo;.</p>}
      {slots.groups.map((g) => {
        const n = g.containers[0]?.items.length ?? 0;
        return (
          <div key={g.id} className="space-y-1.5 rounded border border-slate-200 p-2">
            <div className="flex items-center gap-1.5">
              <Input aria-label="Group name" value={g.label} onChange={(e) => set(g.id, { label: e.target.value })} className="py-1 text-xs" />
              <button type="button" aria-label={`Remove ${g.label}`} title="Not repeatable" className="shrink-0 px-1 text-slate-400 hover:text-red-600" onClick={() => onSlots({ ...slots, groups: slots.groups.filter((x) => x.id !== g.id) })}>
                ✕
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
              <label className="flex items-center gap-1">
                One item is a
                <input value={g.itemLabel} onChange={(e) => set(g.id, { itemLabel: e.target.value })} className="w-24 rounded border border-slate-300 px-1 py-0.5" />
              </label>
              <label className="flex items-center gap-1">
                Min
                <input type="number" min={0} max={24} value={g.min} onChange={(e) => set(g.id, { min: Number(e.target.value) })} className="w-12 rounded border border-slate-300 px-1 py-0.5" />
              </label>
              <label className="flex items-center gap-1">
                Max
                <input type="number" min={1} max={24} value={g.max} onChange={(e) => set(g.id, { max: Number(e.target.value) })} className="w-12 rounded border border-slate-300 px-1 py-0.5" />
              </label>
            </div>
            <p className="text-[11px] text-slate-500">
              {n} in the design ·{" "}
              {g.containers.map((c, i) => (
                <button key={c.node} type="button" className="underline hover:text-indigo-600" onClick={() => onSelect(c.node)}>
                  {i ? " + " : ""}
                  {label(c.node)}
                </button>
              ))}
              {g.containers.length > 1 ? " stay in step" : ""}
            </p>
          </div>
        );
      })}
    </Card>
  );
}

function OptionsCard({ project, scene, slots, onSlots }: { project: Project; scene: Scene; slots: TemplateSlots; onSlots: (s: TemplateSlots) => void }) {
  const all = backgroundOptions(project.designSystem);
  const bg = slots.backgrounds[0];
  const hasBrand = useMemo(() => {
    let found = false;
    walk(scene.root, (n: SceneNode) => {
      if (n.brand) found = true;
    });
    return found;
  }, [scene]);
  const toggleBg = (value: string) => {
    const base = bg ?? { node: scene.root.id, label: "Section background", options: [] };
    const has = base.options.some((o) => o.value === value);
    const options = has ? base.options.filter((o) => o.value !== value) : [...base.options, all.find((o) => o.value === value)!];
    onSlots({ ...slots, backgrounds: [{ ...base, options }, ...slots.backgrounds.slice(1)] });
  };
  const toggleAnim = (id: string) => onSlots({ ...slots, animations: slots.animations.includes(id) ? slots.animations.filter((a) => a !== id) : [...slots.animations, id] });
  return (
    <Card className="space-y-3 p-4">
      <h2 className="font-semibold text-slate-900">Backgrounds and motion</h2>
      <div className="space-y-1.5">
        <p className="text-xs font-medium text-slate-700">Backgrounds users can pick (from {project.designSystem.name})</p>
        <div className="flex flex-wrap gap-1.5">
          {all.map((o) => {
            const on = !!bg?.options.some((x) => x.value === o.value);
            return (
              <button key={o.value} type="button" aria-pressed={on} title={o.label} onClick={() => toggleBg(o.value)} className={cx("h-8 w-10 rounded-sm border border-slate-300", on ? "ring-2 ring-indigo-600 ring-offset-1" : "opacity-40")} style={{ background: o.value }} />
            );
          })}
        </div>
        <p className="text-[11px] text-slate-500">Leave out colours the text wouldn&apos;t be readable on. &ldquo;As designed&rdquo; is always offered.</p>
      </div>
      <div className="space-y-1.5">
        <p className="text-xs font-medium text-slate-700">Animation styles users can pick</p>
        <div className="flex flex-wrap gap-1.5">
          {ANIMATION_PRESETS.map((p) => (
            <button key={p.id} type="button" aria-pressed={slots.animations.includes(p.id)} title={p.description} onClick={() => toggleAnim(p.id)} className={cx("rounded-full border px-2.5 py-1 text-xs", slots.animations.includes(p.id) ? "border-indigo-600 bg-indigo-50 text-indigo-700" : "border-slate-300 text-slate-500")}>
              {p.label}
            </button>
          ))}
        </div>
      </div>
      {hasBrand && (
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={slots.brandMotions} onChange={(e) => onSlots({ ...slots, brandMotions: e.target.checked })} />
          Users can switch brand element motions
        </label>
      )}
    </Card>
  );
}

