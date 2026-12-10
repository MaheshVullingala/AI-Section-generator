"use client";
import { allowanceLevel, publishAllowance, useAllowance } from "@/lib/allowance";
import { authHeaders } from "@/lib/supabase";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { extractLinks, fileToDataUrl } from "@/lib/images";
import { compileScene } from "@/lib/scene/compile";
import { findNode } from "@/lib/scene/ops";
import type { Scene } from "@/lib/scene/types";
import { store } from "@/lib/storage";
import { VARIANT_DIRECTIONS } from "@/lib/catalog";
import { uid } from "@/lib/tokens";
import type { Allowance, BrandPick, ChatImage, ChatMessage, Project, SavedSection, Section, SectionSpec, Variant } from "@/lib/types";
import { BRAND_ELEMENTS, brandElement } from "@/lib/brand/elements";
import { brandMotion, motionsFor } from "@/lib/brand/motions";
import { BrandThumb } from "../BrandThumb";
import { makeVersion, SectionEditor } from "../editor/SectionEditor";
import { Preview } from "../Preview";
import { Button, Card, Cube, Waveform, cx } from "../ui";
import { brandStartKey } from "./BrandLibrary";
import { promptStartKey } from "./Home";
import { reviewBadge, submitForReview } from "@/lib/template/workflow";
import { Badge } from "../template/ReviewSection";
import { useRole } from "./AuthGate";
import { Shell } from "./Shell";
import { AllowanceNotice } from "./Usage";

type VariantResult = { ok: true; variant: Variant } | { ok: false; direction: string; error: string };
type ChatResponse =
  | { type: "questions"; message: string; questions: string[] }
  | { type: "brief"; message: string; brief: Record<string, unknown>; spec: SectionSpec; title?: string }
  | { type: "variants"; message: string; variants: VariantResult[]; brief?: Record<string, unknown>; spec: SectionSpec; title?: string }
  | { type: "refined"; message: string; scene: Scene; html: string; css: string; js: string; issues: string[] };

const STARTERS = [
  "A pricing section with 3 plans and a monthly/yearly toggle",
  "A hero for our product launch with a product screenshot and two CTAs",
  "An FAQ accordion with 6 questions about shipping and returns",
  "A testimonials carousel with star ratings",
];

/** Longest we wait for one chat request before showing an error. Each design is its own request. */
const TIMEOUTS = { thinking: 3 * 60_000, designing: 6 * 60_000, refining: 6 * 60_000 } as const;

/**
 * The 2nd and 3rd designs start this long after the 1st. They share the design system,
 * brief and images with it, and a prompt cache entry can only be read once the first
 * request has started answering, so a short head start lets them pay the cached rate.
 */
const CACHE_HEAD_START_MS = 6_000;

const PREMIUM_KEY = "forma.premium";

/** Claude only sees the newest reference images (see /api/chat), so older ones aren't uploaded. */
const MAX_SENT_IMAGES = 4;

/**
 * The section as the server needs it. Hosts cap request size (4.5 MB on Vercel),
 * so leave out saved versions and designs, and blank all but the newest images.
 * Blanked images stay in the list so the server can still say how many there were.
 */
function slimSection(s: Section): Section {
  const last = s.messages[s.messages.length - 1];
  let budget = MAX_SENT_IMAGES;
  const keep = new Set<ChatImage>(last?.images ?? []);
  for (let i = s.messages.length - 1; i >= 0 && budget > 0; i--) {
    const m = s.messages[i];
    if (m.role !== "user" || !m.images) continue;
    for (let j = m.images.length - 1; j >= 0 && budget > 0; j--, budget--) keep.add(m.images[j]);
  }
  return {
    ...s,
    versions: [],
    variants: [],
    draft: undefined,
    messages: s.messages.map((m) => (m.images ? { ...m, images: m.images.map((img) => (keep.has(img) ? img : { ...img, dataUrl: "" })) } : m)),
  };
}

async function callChat(payload: { section: Section } & Record<string, unknown>, timeoutMs: number): Promise<ChatResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(await authHeaders()) },
      body: JSON.stringify({ ...payload, section: slimSection(payload.section) }),
      signal: controller.signal,
    });
    const data = (await res.json().catch(() => ({}))) as ChatResponse & { error?: string; allowance?: Allowance };
    // Every reply carries the updated monthly allowance; share it with the meters.
    publishAllowance(data.allowance);
    if (!res.ok || data.error) {
      if (res.status === 413) throw new Error("That message is too large to send. Try fewer or smaller images.");
      if (res.status === 504) throw new Error("The server ran out of time on this request. Try again, or ask for a smaller change.");
      throw new Error(data.error || `Request failed (${res.status}). Check the server logs for details.`);
    }
    return data;
  } catch (e) {
    if (controller.signal.aborted)
      throw new Error(`No answer after ${Math.round(timeoutMs / 60_000)} minutes, so I stopped waiting. Check the server logs for errors, then try again.`);
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/** Seconds since the component mounted, updated every second. */
function Elapsed() {
  const [start] = useState(() => Date.now());
  const [now, setNow] = useState(start);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const s = Math.floor((now - start) / 1000);
  return <span className="tabular-nums text-slate-400">{s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`}</span>;
}

function msg(role: ChatMessage["role"], text: string, extra: Partial<ChatMessage> = {}): ChatMessage {
  return { id: uid("m"), role, text, createdAt: Date.now(), ...extra };
}

function ChatBubble({ m, onPickQuestion }: { m: ChatMessage; onPickQuestion?: (q: string) => void }) {
  const mine = m.role === "user";
  const lines = m.text.split("\n");
  return (
    <div className={cx("flex", mine ? "justify-end" : "justify-start")}>
      <div
        className={cx(
          "max-w-[92%] space-y-2 rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed",
          mine ? "rounded-br-md bg-[var(--f-ink)] text-[var(--f-on-ink)]" : m.kind === "error" ? "rounded-bl-md bg-red-50 text-red-800" : "rounded-bl-md bg-slate-100 text-slate-900",
        )}
      >
        {m.kind === "error" && <p className="text-xs font-semibold">Something went wrong</p>}
        {m.focusNodeId && <p className={cx("text-xs font-medium", mine ? "opacity-75" : "text-slate-500")}>About the selected element</p>}
        {lines.map((l, i) =>
          l.startsWith("• ") && onPickQuestion ? (
            <p key={i} className="pl-1">
              {l}
            </p>
          ) : (
            <p key={i}>{l || " "}</p>
          ),
        )}
        {!!m.images?.length && (
          <div className="flex flex-wrap gap-1.5">
            {m.images.map((img, i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={i} src={img.dataUrl} alt={img.name} className="h-16 w-16 rounded-md object-cover" />
            ))}
          </div>
        )}
        {!!m.brand?.length && (
          <ul className="flex flex-wrap gap-1.5">
            {m.brand.map((b) => (
              <li key={b.element} className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-800">
                ◇ {brandElement(b.element)?.name ?? b.element} · {brandMotion(b.motion)?.label ?? "Claude chooses"}
              </li>
            ))}
          </ul>
        )}
        {!!m.links?.length && (
          <ul className="space-y-0.5 text-xs">
            {m.links.map((l) => (
              <li key={l} className="truncate">
                🔗 {l}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function VariantCard({ variant: v, project, section, onChoose, disabled }: { variant: Variant; project: Project; section: Section; onChoose?: () => void; disabled?: boolean }) {
  return (
    <Card lock className="flex flex-col gap-3 p-4">
      <div>
        <p className="text-xs font-semibold text-indigo-600">{v.direction}</p>
        <h2 className="font-display text-lg font-bold text-slate-900">{v.name}</h2>
      </div>
      <Preview code={v} designSystem={project.designSystem} rootClass={v.id} breakpoints={section.spec.breakpoints} compact />
      <p className="text-sm text-slate-600">{v.rationale}</p>
      {v.issues.length > 0 && <p className="text-xs text-amber-700">Quality check: {v.issues.length} issue(s), fixable in the editor.</p>}
      <Button className="mt-auto" onClick={onChoose} disabled={disabled}>
        {onChoose ? "Use this design" : "Waiting for the others…"}
      </Button>
    </Card>
  );
}

const brandKey = (projectId: string) => `forma:brand:${projectId}`;

/** The brand elements last sent in this project, so the picker starts with them ticked. */
function recallBrand(projectId: string): BrandPick[] {
  try {
    const v = JSON.parse(localStorage.getItem(brandKey(projectId)) || "[]");
    return Array.isArray(v) ? v.filter((b) => b && typeof b.element === "string" && typeof b.motion === "string") : [];
  } catch {
    return [];
  }
}
function rememberBrand(projectId: string, picks: BrandPick[]) {
  try {
    localStorage.setItem(brandKey(projectId), JSON.stringify(picks));
  } catch {
    /* storage unavailable */
  }
}

/** Lets people tick which brand elements to include in the next design or change. */
function BrandPicker({ offered, initial, onAdd, onCancel }: { offered: typeof BRAND_ELEMENTS; initial: string[]; onAdd: (ids: string[]) => void; onCancel: () => void }) {
  const [picked, setPicked] = useState<string[]>(initial.filter((id) => offered.some((e) => e.id === id)));
  return (
    <div className="mb-2 rounded border border-indigo-300 bg-white p-3 shadow-sm" role="group" aria-label="Brand elements">
      <p className="sg-label mb-2 text-indigo-600">Add brand elements</p>
      <div className="grid grid-cols-2 gap-2">
        {offered.map((e) => {
          const on = picked.includes(e.id);
          return (
            <button
              key={e.id}
              type="button"
              aria-pressed={on}
              onClick={() => setPicked(on ? picked.filter((x) => x !== e.id) : [...picked, e.id])}
              className={cx("flex flex-col items-center gap-1 rounded border p-2 text-xs transition", on ? "border-indigo-600 bg-indigo-50 text-indigo-900" : "border-slate-200 text-slate-700 hover:border-indigo-400")}
            >
              <BrandThumb element={e.id} motion="draw-tint" className="h-24 w-16 rounded-sm bg-white" />
              <span className="font-medium">{e.name}</span>
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-xs text-slate-500">Claude places each one where it fits. You can pick a motion for each after adding.</p>
      <div className="mt-2 flex justify-end gap-2">
        <Button type="button" variant="ghost" className="px-2 py-1 text-xs" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="button" className="px-2 py-1 text-xs" onClick={() => onAdd(picked)}>
          {picked.length ? `Add ${picked.length}` : "Add none"}
        </Button>
      </div>
    </div>
  );
}

export function Workspace({ sectionId }: { sectionId: string }) {
  const router = useRouter();
  const role = useRole();
  const [section, setSection] = useState<Section | null | undefined>(undefined);
  const [project, setProject] = useState<Project | null>(null);
  const [text, setText] = useState("");
  const [images, setImages] = useState<ChatImage[]>([]);
  const [brand, setBrand] = useState<BrandPick[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [busy, setBusy] = useState<false | "thinking" | "designing" | "refining">(false);
  const [view, setView] = useState<"options" | "editor">("editor");
  /** Designs that have arrived while the others are still generating. */
  const [partial, setPartial] = useState<Variant[]>([]);
  const [selected, setSelected] = useState<{ id: string; name: string } | null>(null);
  const [allowance] = useAllowance();
  const overAllowance = allowanceLevel(allowance) === "over";
  // Premium (Opus) is off by default and remembered per browser. The composer only
  // renders after the section loads in the browser, so reading storage here is safe.
  const [premium, setPremium] = useState(() => {
    try {
      return typeof window !== "undefined" && localStorage.getItem(PREMIUM_KEY) === "1";
    } catch {
      return false;
    }
  });
  const setPremiumPref = (on: boolean) => {
    setPremium(on);
    try {
      localStorage.setItem(PREMIUM_KEY, on ? "1" : "0");
    } catch {}
  };
  const workingScene = useRef<Scene | undefined>(undefined);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  /** The newest copy of the section, set whenever it is loaded or saved. */
  const sectionRef = useRef<Section | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  /** A brief typed on Home, sent once the section has loaded. */
  const [autoBrief, setAutoBrief] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    (async () => {
      const s = await store.getSection(sectionId);
      const p = s ? await store.getProject(s.projectId) : null;
      if (!live) return;
      sectionRef.current = s;
      setSection(s);
      setProject(p);
      // A brand pick handed over from the Brand library starts in the composer.
      try {
        const start = JSON.parse(sessionStorage.getItem(brandStartKey(sectionId)) || "null");
        if (Array.isArray(start) && start.length) setBrand(start);
        sessionStorage.removeItem(brandStartKey(sectionId));
      } catch {
        /* no pick */
      }
      try {
        const brief = sessionStorage.getItem(promptStartKey(sectionId));
        sessionStorage.removeItem(promptStartKey(sectionId));
        if (brief && s && !s.messages.length) {
          setAutoBrief(brief);
        }
      } catch {
        /* no brief */
      }
    })();
    return () => {
      live = false;
    };
  }, [sectionId]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [section?.messages.length, busy]);

  const persist = useCallback(async (s: Section) => {
    sectionRef.current = s;
    setSection(s);
    try {
      await store.saveSection(s);
    } catch (e) {
      alert(e instanceof Error ? e.message : String(e));
    }
  }, []);

  /** Stores the editor's draft on the newest copy of the section, so it never overwrites a newer version. */
  const onDraftChange = useCallback(
    (draft: Section["draft"]) => {
      const cur = sectionRef.current;
      if (cur) persist({ ...cur, draft });
    },
    [persist],
  );
  const askInChat = useCallback(() => inputRef.current?.focus(), []);

  const onWorkingSceneChange = useCallback((s: Scene | undefined) => {
    workingScene.current = s;
    // Drop the target if the selected element no longer exists.
    setSelected((cur) => (cur && (!s || !findNode(s, cur.id)) ? null : cur));
  }, []);
  const onSelectionChange = useCallback((id: string | null) => {
    const node = id && workingScene.current ? findNode(workingScene.current, id) : undefined;
    setSelected(id && node ? { id, name: node.name || id } : null);
  }, []);

  if (section === undefined) return <Shell>Loading…</Shell>;
  if (!section || !project)
    return (
      <Shell>
        <p>
          This section doesn&apos;t exist.{" "}
          <Link href="/" className="text-indigo-600 underline">
            Go home
          </Link>
        </p>
      </Shell>
    );

  const hasDesign = section.versions.length > 0;
  const showOptions = !hasDesign || view === "options";
  const focus = hasDesign && view === "editor" && selected ? selected.id : undefined;
  const focusName = selected?.name ?? "";

  /** Asks for each design in its own request, shows each one as it arrives, then saves them. */
  const showDesigns = async (next: Section) => {
    setPartial([]);
    const arrived: Variant[] = [];
    const errors: string[] = [];
    let spec = next.spec;
    await Promise.all(
      VARIANT_DIRECTIONS.map(async (d, i) => {
        try {
          if (i > 0) await new Promise((r) => setTimeout(r, CACHE_HEAD_START_MS));
          const data = await callChat({ project, section: next, action: "regenerate", direction: d.id, premium }, TIMEOUTS.designing);
          if (data.type !== "variants") throw new Error("Unexpected reply from the server.");
          spec = data.spec;
          for (const v of data.variants) {
            if (v.ok) arrived.push(v.variant);
            else errors.push(v.error);
          }
        } catch (e) {
          errors.push(e instanceof Error ? e.message : String(e));
        }
        setPartial([...arrived]);
      }),
    );
    setPartial([]);
    // Keep the designs in direction order, whatever order they arrived in.
    const order = VARIANT_DIRECTIONS.map((d) => d.label);
    arrived.sort((a, b) => order.indexOf(a.direction) - order.indexOf(b.direction));
    if (!arrived.length) throw new Error(errors[0] || "No designs could be generated. Try again.");
    const note = `Here ${arrived.length === 1 ? "is 1 option" : `are ${arrived.length} options`} on the right. Pick one to open it in the editor.${errors.length ? ` (${errors.length} couldn't be generated.)` : ""}`;
    await persist({ ...next, spec, variants: arrived, messages: [...next.messages, msg("assistant", note, { kind: "variants" })] });
    setView("options");
  };

  const send = async (opts: { action?: "auto" | "regenerate"; overrideText?: string } = {}) => {
    const body = (opts.overrideText ?? text).trim();
    if (busy || overAllowance || (!body && !images.length && !brand.length && opts.action !== "regenerate")) return;
    let next = section;
    if (opts.action !== "regenerate" || body) {
      const user = msg("user", body || (brand.length ? "Add the brand elements below." : "(reference images)"), {
        images: images.length ? images : undefined,
        links: extractLinks(body),
        focusNodeId: focus,
        brand: brand.length ? brand : undefined,
      });
      if (brand.length) rememberBrand(project.id, brand);
      next = { ...section, messages: [...section.messages, user] };
      await persist(next);
    }
    setText("");
    setImages([]);
    setBrand([]);
    setPickerOpen(false);
    const refining = hasDesign && view === "editor" && opts.action !== "regenerate";
    setBusy(refining ? "refining" : opts.action === "regenerate" ? "designing" : "thinking");
    const stage = refining ? "refining" : opts.action === "regenerate" ? "designing" : "thinking";
    try {
      if (opts.action === "regenerate" && !refining) {
        await showDesigns(next);
        return;
      }
      const data = await callChat(
        {
          project,
          section: next,
          action: "auto",
          scene: refining ? workingScene.current : undefined,
          focusNodeId: refining ? focus : undefined,
          premium,
        },
        TIMEOUTS[stage],
      );

      if (data.type === "brief") {
        // Show the brief reply, then ask for the 3 designs in a second request.
        const title = next.title.startsWith("Section ") || next.title === "Quick section" || next.title === "Untitled section" ? data.title || next.title : next.title;
        next = { ...next, title, brief: data.brief, spec: data.spec, messages: [...next.messages, msg("assistant", data.message, { kind: "text" })] };
        await persist(next);
        setBusy("designing");
        await showDesigns(next);
      } else if (data.type === "questions") {
        const q = data.questions.length ? `\n${data.questions.map((x) => `• ${x}`).join("\n")}` : "";
        await persist({ ...next, messages: [...next.messages, msg("assistant", data.message + q, { kind: "questions" })] });
      } else if (data.type === "refined") {
        const v = makeVersion({ html: data.html, css: data.css, js: data.js }, (focus ? `${focusName}: ` : "") + (body || "Chat change"), data.issues, data.scene);
        await persist({
          ...next,
          versions: [...next.versions, v],
          draft: undefined,
          messages: [...next.messages, msg("assistant", `${data.message}\nSaved as v${next.versions.length + 1}.`, { kind: "refined" })],
        });
      }
    } catch (e) {
      await persist({ ...next, messages: [...next.messages, msg("assistant", e instanceof Error ? e.message : String(e), { kind: "error" })] });
    } finally {
      setBusy(false);
    }
  };

  const choose = async (v: Variant) => {
    const code = compileScene(v.scene, { rootClass: section.id });
    const version = makeVersion(code, `Picked "${v.name}" (${v.direction})`, v.issues, v.scene);
    await persist({
      ...section,
      versions: [...section.versions, version],
      draft: undefined,
      messages: [
        ...section.messages,
        msg("assistant", `Opened “${v.name}” in the editor. Tell me what to change, or click any element in the preview to edit it directly. If an element is selected, my changes apply to just that element.`, { kind: "text" }),
      ],
    });
    setView("editor");
  };

  const addFiles = async (files: FileList | File[]) => {
    const list = [...files].filter((f) => f.type.startsWith("image/")).slice(0, 4 - images.length);
    const added = await Promise.all(list.map(async (f) => ({ name: f.name || "pasted image", dataUrl: await fileToDataUrl(f) })));
    setImages((prev) => [...prev, ...added].slice(0, 4));
  };

  const offered = BRAND_ELEMENTS.filter((e) => project.designSystem.brandElements?.includes(e.id));

  const placeholder = !section.messages.length
    ? "Describe the section you need. Add reference images or links…"
    : hasDesign && view === "editor"
      ? focus
        ? "Describe a change to the selected element…"
        : "Describe a change, or click an element to target it…"
      : "Reply, or ask for changes to the brief…";

  return (
    <Shell
      wide
      crumbs={[
        project.kind === "blank" ? { label: "Quick sections" } : { label: project.name, href: `/p/${project.id}` },
        { label: section.title },
      ]}
      actions={
        <>
        {section.interactive && (
          <Link href={`/images?tab=interactive&section=${section.id}`} className="rounded-full bg-indigo-50 px-3 py-1.5 text-sm font-semibold text-indigo-700 hover:bg-indigo-100">
            Edit in Image studio
          </Link>
        )}
        {hasDesign && <ReviewAction section={section} onSend={async (note) => {
          try {
            await persist(submitForReview(section, project, role.email || "admin", note));
            router.push(`/review/${section.id}`);
          } catch (e) {
            alert(e instanceof Error ? e.message : String(e));
          }
        }} />}
        {project.kind === "project" ? (
          <Link href={`/p/${project.id}/settings`} className="rounded-full px-3 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-indigo-600">
            Design system
          </Link>
        ) : (
          <Link href={`/p/${project.id}/settings`} className="rounded-full px-3 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-indigo-600">
            Default design system
          </Link>
        )}
        </>
      }
    >
      {autoBrief && !busy && (
        <RunOnce
          run={() => {
            setAutoBrief(null);
            send({ overrideText: autoBrief });
          }}
        />
      )}
      <div className="f-dots grid min-h-[calc(100vh-4rem)] gap-4 p-3 sm:p-4 lg:grid-cols-[360px_1fr]">
        {/* Chat */}
        <aside className="f-panel flex max-h-[80vh] flex-col overflow-hidden lg:sticky lg:top-20 lg:h-[calc(100vh-6rem)] lg:max-h-none" aria-label="Chat">
          <div className="flex items-center gap-2.5 border-b border-slate-200 px-4 py-3">
            <Cube size={20} tone={3} />
            <h2 className="font-display text-[15px] font-bold text-slate-900">Claude</h2>
            {focus && <span className="ml-auto truncate text-xs text-slate-500">Editing: {focusName}</span>}
          </div>
          <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
            {!section.messages.length && (
              <div className="space-y-3">
                <p className="text-sm text-slate-600">
                  Tell me what this section should do. I&apos;ll ask only if something important is missing, then design 3 options using{" "}
                  <strong>{project.designSystem.name}</strong>.
                </p>
                <div className="space-y-1.5">
                  {STARTERS.map((s) => (
                    <button key={s} onClick={() => setText(s)} className="block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-left text-sm text-slate-700 transition hover:border-indigo-600 hover:text-slate-900">
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {section.messages.map((m) => (
              <ChatBubble key={m.id} m={m} onPickQuestion={(q) => setText(q)} />
            ))}
            {busy && (
              <div className="flex items-center gap-2 text-sm text-slate-500">
                <Waveform className="h-5 w-14 shrink-0" />
                <span>{busy === "thinking" ? "Reading your brief…" : busy === "designing" ? `Designing 3 options, ${partial.length} of 3 ready (usually 1 to 3 minutes)…` : "Updating the design…"}</span>
                <Elapsed key={busy} />
              </div>
            )}
          </div>

          {allowanceLevel(allowance) !== "ok" && allowanceLevel(allowance) !== "none" && (
            <div className="border-t border-slate-200 bg-slate-50 px-3 pt-3">
              <AllowanceNotice allowance={allowance} />
            </div>
          )}
          <form
            className="border-t border-slate-200 bg-white p-3"
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
          >
            {focus && (
              <div className="mb-2 flex items-center justify-between rounded-lg bg-indigo-50 px-2.5 py-1.5 text-xs font-medium text-indigo-800">
                <span>Targeting: {focusName}</span>
                <button type="button" className="underline" onClick={() => setSelected(null)}>
                  Whole section
                </button>
              </div>
            )}
            {pickerOpen && !offered.length && (
              <div className="mb-2 rounded border border-indigo-300 bg-white p-3 text-xs text-slate-700">
                <p className="sg-label mb-1 text-indigo-600">No brand elements yet</p>
                <p>
                  Turn them on for this project under{" "}
                  <Link href={`/p/${project.id}/settings`} className="text-indigo-600 underline">
                    Design system › Brand elements
                  </Link>
                  , then pick them here.
                </p>
              </div>
            )}
            {pickerOpen && offered.length > 0 && (
              <BrandPicker
                offered={offered}
                initial={brand.length ? brand.map((b) => b.element) : recallBrand(project.id).map((b) => b.element)}
                onCancel={() => setPickerOpen(false)}
                onAdd={(ids) => {
                  const remembered = recallBrand(project.id);
                  setBrand(ids.map((id) => brand.find((b) => b.element === id) ?? remembered.find((b) => b.element === id) ?? { element: id, motion: "auto" }));
                  setPickerOpen(false);
                }}
              />
            )}
            {!!brand.length && (
              <ul className="mb-2 space-y-1.5" aria-label="Brand elements to include">
                {brand.map((b) => (
                  <li key={b.element} className="flex items-center gap-2 rounded border border-indigo-200 bg-white py-1 pl-1 pr-2 text-xs">
                    <BrandThumb element={b.element} motion={b.motion === "auto" ? "none" : b.motion} className="h-10 w-7 shrink-0" />
                    <span className="min-w-0 flex-1 truncate font-medium text-slate-800">{brandElement(b.element)?.name ?? b.element}</span>
                    <label className="sr-only" htmlFor={`motion-${b.element}`}>
                      Motion
                    </label>
                    <select
                      id={`motion-${b.element}`}
                      value={b.motion}
                      onChange={(e) => setBrand(brand.map((x) => (x.element === b.element ? { ...x, motion: e.target.value } : x)))}
                      className="rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[11px]"
                    >
                      <option value="auto">Let Claude choose</option>
                      {motionsFor(b.element).map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.letter === "–" ? m.label : `${m.letter}. ${m.label}`}
                        </option>
                      ))}
                    </select>
                    <button type="button" aria-label={`Remove ${brandElement(b.element)?.name ?? b.element}`} onClick={() => setBrand(brand.filter((x) => x !== b))} className="px-1 text-slate-400 hover:text-red-600">
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {!!images.length && (
              <div className="mb-2 flex flex-wrap gap-2">
                {images.map((img, i) => (
                  <div key={i} className="relative">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={img.dataUrl} alt={img.name} className="h-14 w-14 rounded-md object-cover ring-1 ring-slate-200" />
                    <button
                      type="button"
                      aria-label={`Remove ${img.name}`}
                      onClick={() => setImages(images.filter((_, j) => j !== i))}
                      className="absolute -right-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full bg-slate-900 text-xs text-white"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
            <textarea
              ref={inputRef}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
              onPaste={(e) => {
                const files = [...e.clipboardData.files];
                if (files.length) {
                  e.preventDefault();
                  addFiles(files);
                }
              }}
              rows={3}
              aria-label="Message"
              placeholder={placeholder}
              className="w-full resize-none rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
            <div className="mt-2 flex items-center justify-between">
              <div>
                <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => e.target.files && addFiles(e.target.files)} />
                <Button type="button" variant="ghost" className="px-2 py-1 text-xs" onClick={() => fileRef.current?.click()} disabled={images.length >= 4}>
                  + Images
                </Button>
                {project.kind === "project" && (
                  <Button type="button" variant="ghost" className="px-2 py-1 text-xs" onClick={() => setPickerOpen(!pickerOpen)} aria-expanded={pickerOpen}>
                    ◇ Brand elements
                  </Button>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-3">
                <label
                  className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-600"
                  title="Premium uses Claude Opus for designs and changes. It can give stronger results and costs about twice as much."
                >
                  <input type="checkbox" checked={premium} onChange={(e) => setPremiumPref(e.target.checked)} className="accent-amber-700" />
                  Premium
                </label>
                <button
                  type="submit"
                  disabled={!!busy || overAllowance || (!text.trim() && !images.length && !brand.length)}
                  className="f-spark h-9 rounded-lg px-4 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Send
                </button>
              </div>
            </div>
          </form>
        </aside>

        {/* Designs */}
        <section className="min-w-0 p-1 sm:p-2 lg:p-3" aria-label="Designs">
          {showOptions ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h1 className="font-display text-2xl font-bold text-slate-900">
                  {section.variants.length ? (
                    <>
                      Choose a design
                    </>
                  ) : (
                    section.title
                  )}
                </h1>
                <div className="flex gap-2">
                  {hasDesign && (
                    <Button variant="secondary" onClick={() => setView("editor")}>
                      Back to the editor
                    </Button>
                  )}
                  {!!section.brief && (
                    <Button variant="secondary" onClick={() => send({ action: "regenerate" })} disabled={!!busy || overAllowance}>
                      3 new options
                    </Button>
                  )}
                </div>
              </div>
              {busy === "designing" || (busy === "thinking" && !section.variants.length) ? (
                <div className="grid gap-4 xl:grid-cols-3">
                  {partial.map((v) => (
                    <VariantCard key={v.id} variant={v} project={project} section={section} disabled />
                  ))}
                  {Array.from({ length: Math.max(0, VARIANT_DIRECTIONS.length - partial.length) }, (_, i) => (
                    <div key={i} className="sg-scan flex h-80 flex-col items-center justify-center gap-3 rounded-2xl border border-slate-200 bg-white shadow-[var(--f-shadow)]">
                      <Waveform className="h-16 w-3/4" />
                      <span className="text-sm font-medium text-slate-500">Designing…</span>
                    </div>
                  ))}
                </div>
              ) : section.variants.length ? (
                <div className="grid gap-4 xl:grid-cols-3">
                  {section.variants.map((v) => (
                    <VariantCard key={v.id} variant={v} project={project} section={section} onChoose={() => choose(v)} disabled={!!busy} />
                  ))}
                </div>
              ) : (
                <Card className="grid min-h-80 place-items-center border-dashed text-center">
                  <div className="max-w-md space-y-2">
                    <p className="font-display text-xl font-bold text-slate-900">Your 3 designs will appear here</p>
                    <p className="text-sm text-slate-600">Describe the section in the chat. Reference images and links help Claude match the look you want.</p>
                  </div>
                </Card>
              )}
            </div>
          ) : (
            <SectionEditor
              key={`${section.id}-${section.versions.length}`}
              section={section as SavedSection}
              designSystem={project.designSystem}
              onChange={(s) => persist({ ...section, ...s })}
              onBackToVariants={section.variants.length ? () => setView("options") : undefined}
              hideRefinePanel
              onWorkingSceneChange={onWorkingSceneChange}
              onSelectionChange={onSelectionChange}
              onDraftChange={onDraftChange}
              onAskInChat={askInChat}
            />
          )}
        </section>
      </div>
    </Shell>
  );
}

/** Review status and the next review step for a section. */
function ReviewAction({ section, onSend }: { section: Section; onSend: (note: string) => void }) {
  const r = section.review;
  const badge = reviewBadge(section);
  const latest = section.versions[section.versions.length - 1];
  const fresh = !r || r.versionId !== latest?.id || r.status === "changes_requested";
  const label = !r ? "Send for review" : r.status === "changes_requested" ? "Send again for review" : r.versionId !== latest?.id ? (r.templateId ? "Send update for review" : "Send newest version for review") : "Open review";
  return (
    <span className="flex items-center gap-2">
      {badge && <Badge {...badge} />}
      {fresh ? (
        <Button
          className="py-1.5"
          title={latest?.scene ? "An admin reviews it, chooses what users can edit, and publishes it as a template" : "Only editable designs can become templates"}
          disabled={!latest?.scene}
          onClick={() => onSend("")}
        >
          {label}
        </Button>
      ) : (
        <Link href={`/review/${section.id}`} className="rounded-lg px-3 py-1.5 text-sm font-semibold text-indigo-600 hover:bg-slate-100">
          {label}
        </Link>
      )}
    </span>
  );
}

/** Calls `run` once, after it first renders. */
function RunOnce({ run }: { run: () => void }) {
  useEffect(() => {
    run();
    // Only on mount: `run` is a fresh closure on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}
