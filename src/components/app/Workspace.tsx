"use client";
import { allowanceLevel, publishAllowance, useAllowance } from "@/lib/allowance";
import { authHeaders } from "@/lib/supabase";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAutosave } from "@/lib/autosave";
import { whileBusy } from "@/lib/unsaved";
import { extractLinks, fileToDataUrl } from "@/lib/images";
import { dataUrlToFile } from "@/lib/interactive/fill";
import { isUntouched } from "@/lib/kit/target";
import { diagramText, handOver, missingFor, suggestVisual, type VisualKind } from "@/lib/kit/visual";
import { compileScene } from "@/lib/scene/compile";
import { findNode } from "@/lib/scene/ops";
import type { Scene } from "@/lib/scene/types";
import { store } from "@/lib/storage";
import { INTENSITIES, VARIANT_DIRECTIONS, type Intensity } from "@/lib/catalog";
import { checkSection } from "@/lib/check";
import { briefFromEnhanced, type EnhanceResult } from "@/lib/refine/brief";
import { type EditIntent, type EditMeta, rebasePatch, type SceneDiff, type ScenePatch, type ValidationCheck } from "@/lib/refine/edit";
import { uid } from "@/lib/tokens";
import { ERROR_DETAIL, retryPlan } from "@/lib/errors";
import type { Allowance, BrandPick, ChatImage, ChatMessage, Project, SavedSection, Section, SectionSpec, SectionVersion, Variant } from "@/lib/types";
import { BRAND_ELEMENTS, brandElement } from "@/lib/brand/elements";
import { brandMotion, motionsFor } from "@/lib/brand/motions";
import { BrandThumb } from "../BrandThumb";
import { makeVersion, SectionEditor } from "../editor/SectionEditor";
import { VisualPicker, VisualToggle } from "../kit/VisualPicker";
import { Preview } from "../Preview";
import { Button, Card, Cube, Waveform, cx } from "../ui";
import { brandStartKey } from "./BrandLibrary";
import { promptStartKey, visualStartKey } from "./Home";
import { reviewBadge, submitForReview } from "@/lib/template/workflow";
import { Badge } from "../template/ReviewSection";
import { useRole, useSession } from "./AuthGate";
import { EnhanceCard, type EnhanceState } from "./EnhanceCard";
import { Shell } from "./Shell";
import { errorText, LoadFailed, SaveFailed, SaveNote } from "./Status";
import { AllowanceNotice } from "./Usage";

type VariantResult = { ok: true; variant: Variant } | { ok: false; direction: string; error: string };
type ChatResponse =
  | { type: "questions"; message: string; questions: string[] }
  | { type: "brief"; message: string; brief: Record<string, unknown>; spec: SectionSpec; title?: string }
  | { type: "variants"; message: string; variants: VariantResult[]; brief?: Record<string, unknown>; spec: SectionSpec; title?: string }
  | {
      type: "refined";
      message: string;
      scene: Scene;
      html: string;
      css: string;
      js: string;
      issues: string[];
      edit: EditIntent;
      diff: SceneDiff;
      patch: ScenePatch;
      validation: ValidationCheck[];
      model: string;
      usage: EditMeta["usage"];
    };

/** The files behind images in the composer, for uses that need more than the small copy the chat sends. */
const originals = new WeakMap<ChatImage, File>();

const VISUAL_STARTERS = [
  { label: "A block diagram of how our IP becomes silicon" },
  { label: "A photo of our chip package with each layer explained" },
  { label: "A list of boxes, grouped by stage", text: "Foundations\n- Protocol IP\n- Compute IP\nIntegration\n- Software\n- System IP" },
];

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
/** The server's own limits on a chat (src/lib/server/request.ts). Longer chats send their newest part. */
const MAX_SENT_MESSAGES = 200;
const MAX_MESSAGE_CHARS = 20_000;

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
    messages: s.messages.slice(-MAX_SENT_MESSAGES).map((m) => ({
      ...m,
      text: m.text.slice(0, MAX_MESSAGE_CHARS),
      ...(m.images ? { images: m.images.map((img) => (keep.has(img) ? img : { ...img, dataUrl: "" })) } : {}),
    })),
  };
}

async function callChat(payload: { section: Section } & Record<string, unknown>, timeoutMs: number): Promise<ChatResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await whileBusy(fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(await authHeaders()) },
      body: JSON.stringify({ ...payload, section: slimSection(payload.section) }),
      signal: controller.signal,
    }));
    const data = (await res.json().catch(() => ({}))) as ChatResponse & { error?: string; allowance?: Allowance };
    // Every reply carries the updated monthly allowance; share it with the meters.
    publishAllowance(data.allowance);
    if (!res.ok || data.error) {
      if (res.status === 413) throw new Error("That message is too large to send. Try fewer or smaller images.");
      if (res.status === 504) throw new Error("The server ran out of time on this request. Try again, or ask for a smaller change.");
      throw new Error(data.error || `Something went wrong. Try again.${ERROR_DETAIL}Request failed (${res.status}). The server logs have more.`);
    }
    return data;
  } catch (e) {
    if (controller.signal.aborted)
      throw new Error(`No answer after ${Math.round(timeoutMs / 60_000)} minutes, so I stopped waiting. Try again.${ERROR_DETAIL}The request timed out in the browser. The server logs may show why.`);
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

async function callEnhance(payload: Record<string, unknown>): Promise<EnhanceState & { usage?: unknown }> {
  const res = await whileBusy(fetch("/api/enhance", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(await authHeaders()) },
    body: JSON.stringify(payload),
  }));
  const data = (await res.json().catch(() => ({}))) as { error?: string; allowance?: Allowance } & Omit<EnhanceState, "original">;
  publishAllowance(data.allowance);
  if (!res.ok || data.error) throw new Error(data.error || `Something went wrong. Try again.${ERROR_DETAIL}Request failed (${res.status}).`);
  return { ...data, original: String(payload.prompt ?? "") };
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


function ChatBubble({ m, onPickQuestion, onRetry }: { m: ChatMessage; onPickQuestion?: (q: string) => void; onRetry?: () => void }) {
  const mine = m.role === "user";
  const [main, detail] = m.kind === "error" ? m.text.split(ERROR_DETAIL) : [m.text];
  const lines = main.split("\n");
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
        {detail && (
          <details className="text-xs text-red-700/80">
            <summary className="cursor-pointer select-none">Details</summary>
            <p className="mt-1 break-words">{detail}</p>
          </details>
        )}
        {onRetry && (
          <button type="button" onClick={onRetry} className="rounded-full border border-red-200 bg-white px-3 py-1 text-xs font-semibold text-red-800 hover:bg-red-100">
            Try again
          </button>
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
                ◇ {brandElement(b.element)?.name ?? b.element} · {brandMotion(b.motion)?.label ?? "Imagio chooses"}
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
      <p className="mt-2 text-xs text-slate-500">Imagio places each one where it fits. You can pick a motion for each after adding.</p>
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
  const [loadError, setLoadError] = useState("");
  /** Changes when a version is added here, so the editor reopens on it. */
  const [editorRev, setEditorRev] = useState(0);
  const [text, setText] = useState("");
  const [images, setImages] = useState<ChatImage[]>([]);
  const [brand, setBrand] = useState<BrandPick[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  /** "Interactive visual" is ticked: Generate makes a block diagram or an interactive image instead of 3 designs. */
  const [visual, setVisual] = useState(false);
  /** The kind the person picked themselves; until then Imagio's suggestion counts. */
  const [visualPick, setVisualPick] = useState<VisualKind | null>(null);
  /** Generate was pressed, so say what's still missing. */
  const [visualAsked, setVisualAsked] = useState(false);
  const [openingVisual, setOpeningVisual] = useState(false);
  const [busy, setBusy] = useState<false | "thinking" | "designing" | "refining">(false);
  const [view, setView] = useState<"options" | "editor">("editor");
  /** Designs that have arrived while the others are still generating. */
  const [partial, setPartial] = useState<Variant[]>([]);
  const [selected, setSelected] = useState<{ id: string; name: string } | null>(null);
  /** Goes up each time "Whole section" is pressed, to clear the editor's selection too. */
  const [clearSelection, setClearSelection] = useState(0);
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
  const session = useSession();
  /** Minimal / Balanced / Expressive, applied to all 3 designs. */
  const [intensity, setIntensity] = useState<Intensity>("balanced");
  const [enhance, setEnhance] = useState<EnhanceState | null>(null);
  const [enhancing, setEnhancing] = useState(false);
  const workingScene = useRef<Scene | undefined>(undefined);
  /** True while the design in the editor has edits that aren't a version yet. */
  const unsavedEdits = useRef(false);
  /** The edited design last saved as (part of) a version, so the closing editor doesn't store it as a draft again. */
  const absorbed = useRef<Scene | undefined>(undefined);
  /** True once the person has edited the enhanced brief, so new suggestions leave it alone. */
  const editedBrief = useRef(false);
  /** One AI request at a time, also for two quick presses of Enter. */
  const inFlight = useRef(false);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  /** The newest copy of the section, set whenever it is loaded or saved. */
  const sectionRef = useRef<Section | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  /** The composer's prompt went to the page that makes the visual. */
  const handedOver = useRef(false);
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
      if (s?.spec.intensity) setIntensity(s.spec.intensity);
      setOpeningVisual(false);
      const returning = handedOver.current;
      handedOver.current = false;
      if (returning && s?.versions.length) {
        // Back from making the visual, which this section now holds: its prompt is used up.
        setVisual(false);
        setText("");
        setImages([]);
      }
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
        const asVisual = sessionStorage.getItem(visualStartKey(sectionId));
        sessionStorage.removeItem(visualStartKey(sectionId));
        if (s && !s.messages.length) {
          if (asVisual) {
            setVisual(true);
            setText(brief ?? "");
          } else if (brief) setAutoBrief(brief);
        }
      } catch {
        /* no brief */
      }
    })().catch((e) => live && setLoadError(errorText(e)));
    return () => {
      live = false;
    };
  }, [sectionId]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [section?.messages.length, busy]);

  /** Projects shared with you as a viewer: changes show on screen but aren't saved. */
  const viewOnly = useRef(false);
  useEffect(() => {
    viewOnly.current = project?.access === "view";
  }, [project]);
  const onSaved = useCallback((stored: Section, sent: Section) => {
    // Pick up what others saved meanwhile, unless this copy has changed again (then the next save does).
    if (sectionRef.current !== sent) return;
    sectionRef.current = stored;
    setSection(stored);
  }, []);
  const { saver, status: saveStatus } = useAutosave<Section>(store.saveSection, onSaved);
  /** Shows and stores the section. Resolves to false when it couldn't be stored (it's tried again, and the page says so). */
  const persist = useCallback(
    async (s: Section): Promise<boolean> => {
      sectionRef.current = s;
      setSection(s);
      return viewOnly.current ? true : saver.queue(s);
    },
    [saver],
  );
  /** Changes the newest copy of the section. Use this after any wait: the section may have changed by then. */
  const change = useCallback((fn: (cur: Section) => Section) => (sectionRef.current ? persist(fn(sectionRef.current)) : Promise.resolve(false)), [persist]);
  const reply = (body: string, kind: ChatMessage["kind"]) => change((cur) => ({ ...cur, messages: [...cur.messages, msg("assistant", body, { kind })] }));
  /** Adds a version to the newest copy and opens it (or the draft, when unsaved edits stay behind). */
  const addVersion = useCallback(
    (v: SectionVersion, opts: { keepDraft: boolean; more?: (cur: Section) => Partial<Section> }) => {
      const kept = workingScene.current;
      absorbed.current = kept;
      setEditorRev((n) => n + 1);
      return change((cur) => ({ ...cur, versions: [...cur.versions, v], draft: opts.keepDraft && kept ? { baseVersionId: cur.draft?.baseVersionId ?? cur.versions[cur.versions.length - 1].id, scene: kept } : undefined, ...opts.more?.(cur) }));
    },
    [change],
  );

  /** Stores the editor's draft on the newest copy of the section, so it never overwrites a newer version. */
  const onDraftChange = useCallback(
    (draft: Section["draft"]) => {
      if (draft && draft.scene === absorbed.current) return;
      change((cur) => ({ ...cur, draft }));
    },
    [change],
  );
  const askInChat = useCallback(() => inputRef.current?.focus(), []);

  const onWorkingSceneChange = useCallback((s: Scene | undefined, unsaved: boolean) => {
    workingScene.current = s;
    unsavedEdits.current = unsaved;
    // Drop the target if the selected element no longer exists.
    setSelected((cur) => (cur && (!s || !findNode(s, cur.id)) ? null : cur));
  }, []);
  const onSelectionChange = useCallback((id: string | null) => {
    const node = id && workingScene.current ? findNode(workingScene.current, id) : undefined;
    setSelected(id && node ? { id, name: node.name || id } : null);
  }, []);

  if (loadError) return <LoadFailed error={loadError} />;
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
    await change((cur) => ({ ...cur, spec, variants: arrived, messages: [...cur.messages, msg("assistant", note, { kind: "variants" })] }));
    setView("options");
  };

  const send = async (opts: { action?: "auto" | "regenerate"; overrideText?: string; retry?: boolean } = {}) => {
    if (inFlight.current || busy || overAllowance) return;
    const cur = sectionRef.current ?? section;
    const how = opts.retry ? retryPlan(cur, hasDesign) : null;
    if (opts.retry && !how) return;
    const body = (opts.overrideText ?? text).trim();
    if (!opts.retry && !body && !images.length && !brand.length && opts.action !== "regenerate") return;
    inFlight.current = true;
    try {
      if (how) {
        // Try again: drop the error and send the same request again, without retyping anything.
        const next = { ...cur, messages: cur.messages.slice(0, -1) };
        await persist(next);
        return await (how === "regenerate" ? request(next, { action: "regenerate", body: "" }) : request(next, { action: "auto", body: how.body }));
      }
      let next = cur;
      if (opts.action !== "regenerate" || body) {
        const user = msg("user", body || (brand.length ? "Add the brand elements below." : "(reference images)"), {
          images: images.length ? images : undefined,
          links: extractLinks(body),
          focusNodeId: focus,
          brand: brand.length ? brand : undefined,
        });
        if (brand.length) rememberBrand(project.id, brand);
        next = { ...cur, messages: [...cur.messages, user] };
      }
      if (!hasDesign) next = { ...next, spec: { ...next.spec, intensity } };
      setEnhance(null);
      setText("");
      setImages([]);
      setBrand([]);
      setPickerOpen(false);
      if (next !== cur) await persist(next);
      return await request(next, { action: opts.action === "regenerate" ? "regenerate" : "auto", body });
    } finally {
      inFlight.current = false;
    }
  };

  /** Sends one chat request for a section whose messages already hold the person's message. */
  const request = async (next: Section, opts: { action: "auto" | "regenerate"; body: string }) => {
    const body = opts.body;
    const baseVersion = next.versions.length;
    const baseScene = workingScene.current;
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
          scene: refining ? baseScene : undefined,
          focusNodeId: refining ? focus : undefined,
          premium,
        },
        TIMEOUTS[stage],
      );

      if (data.type === "brief") {
        // Show the brief reply, then ask for the 3 designs in a second request.
        const briefed = (cur: Section): Section => {
          const title = cur.title.startsWith("Section ") || cur.title === "Quick section" || cur.title === "Untitled section" ? data.title || cur.title : cur.title;
          return { ...cur, title, brief: data.brief, spec: data.spec, messages: [...cur.messages, msg("assistant", data.message, { kind: "text" })] };
        };
        const withBrief = briefed(sectionRef.current ?? next);
        await persist(withBrief);
        setBusy("designing");
        await showDesigns(withBrief);
      } else if (data.type === "questions") {
        const q = data.questions.length ? `\n${data.questions.map((x) => `• ${x}`).join("\n")}` : "";
        await reply(data.message + q, "questions");
      } else if (data.type === "refined") {
        await saveRefinement(data, { body, baseVersion, baseScene });
      }
    } catch (e) {
      await reply(errorText(e), "error");
    } finally {
      setBusy(false);
    }
  };

  /**
   * Saves a chat change as a new version with how it was read and checked. If a newer version was
   * saved meanwhile, or the person kept editing, the change is re-applied on top when the two
   * touched different elements; otherwise nothing is overwritten and the person is told.
   */
  const saveRefinement = async (data: Extract<ChatResponse, { type: "refined" }>, ctx: { body: string; baseVersion: number; baseScene?: Scene }) => {
    const remote = await store.getSection(sectionId).catch(() => null);
    const cur = sectionRef.current ?? section;
    const newer = remote?.versions.filter((v) => !cur.versions.some((x) => x.id === v.id)) ?? [];
    if (newer.length) {
      const known = new Set(cur.messages.map((m) => m.id));
      await persist({ ...cur, versions: [...cur.versions, ...newer], messages: [...cur.messages, ...remote!.messages.filter((m) => !known.has(m.id))] });
    }
    const versions = (sectionRef.current ?? cur).versions;
    const ahead = versions.length > ctx.baseVersion;
    /** Edits made in the editor while waiting, not saved as a version. */
    const edits = unsavedEdits.current && workingScene.current !== ctx.baseScene ? workingScene.current : undefined;
    const onto = ahead ? versions[versions.length - 1].scene : edits;
    let scene = data.scene;
    let code: { html: string; css: string; js: string } = data;
    let issues = data.issues;
    let where = "";
    // Edits left out of this version stay in the editor as a draft.
    let keepDraft = ahead && !!edits;
    if (ahead || edits) {
      const rebased = ctx.baseScene && onto ? rebasePatch(ctx.baseScene, onto, data.patch) : ({ ok: false, conflicts: ["the whole section"] } as const);
      if (rebased.ok) {
        scene = rebased.scene;
        code = compileScene(scene, { rootClass: sectionId });
        issues = checkSection(code, sectionId, section.spec);
        where = ahead ? ", on top of the newer version" : ", together with the edits you made meanwhile";
      } else if (ahead) {
        await reply(
          `v${versions.length} was saved while I was working, and it changed ${rebased.conflicts.slice(0, 3).join(", ")} too. I didn't apply my change so that work isn't lost. Ask again to apply it to the new version.`,
          "error",
        );
        return;
      } else {
        // Both changed the same element: save this change on its own, and keep the person's edits as a draft.
        keepDraft = true;
      }
    }
    if (keepDraft) where += ". Your own unsaved edits aren't in it: they're still in the editor as a draft";
    const meta: EditMeta = {
      originalInstruction: ctx.body,
      edit: data.edit,
      diff: data.diff,
      validation: data.validation,
      baseVersion: ctx.baseVersion,
      ...(ahead ? { rebased: true } : {}),
      author: session?.user.email ?? undefined,
      model: data.model,
      usage: data.usage,
    };
    const v = { ...makeVersion(code, (focus ? `${focusName}: ` : "") + (ctx.body || "Chat change"), issues, scene), meta };
    const warnings = data.validation.filter((c) => !c.ok && c.detail && c.name === "brand").map((c) => c.detail);
    const lines = [data.message, warnings.length ? `Heads up: ${warnings.join("; ")}.` : "", `Saved as v${versions.length + 1}${where}.`].filter(Boolean);
    await addVersion(v, { keepDraft, more: (c) => ({ messages: [...c.messages, msg("assistant", lines.join("\n"), { kind: "refined" })] }) });
  };

  /** Enhance Prompt: asks for a refined brief of what's in the composer. */
  const runEnhance = async (avoid?: string[]) => {
    const prompt = (avoid ? enhance?.original : text)?.trim();
    if (!prompt || enhancing || busy || inFlight.current) return;
    inFlight.current = true;
    setEnhancing(true);
    try {
      const data = await callEnhance({ project, prompt, intensity, imageCount: images.length, linkCount: extractLinks(prompt).length, avoid });
      const edited = !!avoid && editedBrief.current;
      if (!avoid) editedBrief.current = false;
      setEnhance((cur) => {
        const fresh = { original: prompt, result: data.result, quality: data.quality, intent: data.intent };
        if (!avoid || !cur) return fresh;
        // New suggestions: keep the brief as the person has it, and the ideas they turned on.
        const on = cur.result.suggestions.filter((s) => s.status === "accepted");
        const suggestions = [...on, ...data.result.suggestions.filter((s) => !on.some((o) => o.id === s.id || o.description === s.description))];
        return { ...fresh, ...(edited ? { quality: cur.quality, intent: cur.intent } : {}), result: { ...data.result, suggestions, ...(edited ? { refinedBrief: cur.result.refinedBrief } : {}) } };
      });
    } catch (e) {
      await reply(errorText(e), "error");
    } finally {
      inFlight.current = false;
      setEnhancing(false);
    }
  };

  /** Generates the 3 designs straight from the accepted brief (no separate brief step). */
  const acceptEnhanced = async (result: EnhanceResult) => {
    if (busy || inFlight.current) return;
    inFlight.current = true;
    const base = sectionRef.current ?? section;
    const original = enhance?.original ?? text;
    const user = msg("user", original, { images: images.length ? images : undefined, links: extractLinks(original) });
    const title = base.title.startsWith("Section ") || base.title === "Quick section" || base.title === "Untitled section" ? result.refinedBrief.title : base.title;
    const accepted = result.suggestions.filter((s) => s.status === "accepted").length;
    const using = `Using your enhanced brief${accepted ? ` with ${accepted} of my idea${accepted > 1 ? "s" : ""}` : ""}: ${result.refinedBrief.summary}`;
    const next: Section = {
      ...base,
      title,
      brief: briefFromEnhanced(result),
      enhancement: { originalPrompt: original, result, intensity, acceptedAt: Date.now() },
      spec: { ...base.spec, intensity },
      messages: [...base.messages, user, msg("assistant", using, { kind: "text" })],
    };
    setEnhance(null);
    setText("");
    setImages([]);
    setBusy("designing");
    try {
      await persist(next);
      await showDesigns(next);
    } catch (e) {
      await reply(errorText(e), "error");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const choose = async (v: Variant) => {
    const code = compileScene(v.scene, { rootClass: section.id });
    const version = makeVersion(code, `Picked "${v.name}" (${v.direction})`, v.issues, v.scene);
    setView("editor");
    await addVersion(version, {
      keepDraft: false,
      more: (cur) => ({
        messages: [
          ...cur.messages,
          msg("assistant", `Opened “${v.name}” in the editor. Tell me what to change, or click any element in the preview to edit it directly. If an element is selected, my changes apply to just that element.`, { kind: "text" }),
        ],
      }),
    });
  };

  /** Sends what's on screen: unsaved edits become a version first, so an older design is never reviewed instead. */
  const sendForReview = async (note: string) => {
    try {
      let cur = sectionRef.current ?? section;
      const edits = view === "editor" && unsavedEdits.current ? workingScene.current : cur.draft && cur.versions.some((v) => v.id === cur.draft!.baseVersionId) ? cur.draft.scene : undefined;
      if (edits) {
        const compiled = compileScene(edits, { rootClass: cur.id });
        await addVersion(makeVersion(compiled, "Manual edits", checkSection(compiled, cur.id, cur.spec), edits), { keepDraft: false });
        cur = sectionRef.current ?? cur;
      }
      if (await persist(submitForReview(cur, project, role.email || "admin", note))) router.push(`/review/${cur.id}`);
    } catch (e) {
      alert(errorText(e));
    }
  };

  const addFiles = async (files: FileList | File[]) => {
    const list = [...files].filter((f) => f.type.startsWith("image/")).slice(0, 4 - images.length);
    const added = await Promise.all(
      list.map(async (f) => {
        const image: ChatImage = { name: f.name || "pasted image", dataUrl: await fileToDataUrl(f) };
        originals.set(image, f);
        return image;
      }),
    );
    setImages((prev) => [...prev, ...added].slice(0, 4));
  };

  /** Only a section nobody has worked in yet can become an interactive visual. */
  const visualOffered = project.access !== "view" && !busy && !enhance && isUntouched(section, project.id);
  const visualOn = visualOffered && visual;
  const suggested = suggestVisual(text);
  const visualKind = visualPick ?? suggested ?? "diagram";
  const visualMissing = missingFor(visualKind, text, images.length > 0);

  /** Hands the prompt and image to the page that makes this kind of visual. */
  const makeVisual = async () => {
    if (openingVisual || (images.length > 0 && overAllowance)) return;
    if (visualMissing) return setVisualAsked(true);
    setOpeningVisual(true);
    try {
      const prompt = text.trim();
      const picked = images[0];
      const file = picked && originals.get(picked);
      if (visualKind === "image") {
        const usable = file && /^image\/(jpeg|png|webp|gif)$/.test(file.type);
        handOver({ kind: "image", sectionId, prompt, file: usable ? file : dataUrlToFile(picked.dataUrl, `${picked.name.replace(/\.[a-z0-9]+$/i, "")}.jpg`) });
      } else {
        const image = picked ? { name: picked.name, url: file ? await fileToDataUrl(file, 1568) : picked.dataUrl } : null;
        handOver({ kind: "diagram", sectionId, prompt, content: diagramText(prompt, !!picked), image });
      }
      handedOver.current = true;
      setVisualAsked(false);
      router.push(visualKind === "image" ? `/images?tab=interactive&into=${sectionId}` : `/p/${project.id}/kit?section=${sectionId}`);
    } catch {
      setOpeningVisual(false);
    }
  };
  const submit = () => (visualOn ? makeVisual() : send());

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
        {section.pdf && (
          <Link href={`/pdf?section=${section.id}`} className="rounded-full bg-indigo-50 px-3 py-1.5 text-sm font-semibold text-indigo-700 hover:bg-indigo-100">
            Edit on PDF to HTML
          </Link>
        )}
        {project.access !== "view" && <SaveNote status={saveStatus} />}
        {hasDesign && project.access !== "view" && <ReviewAction section={section} onSend={sendForReview} />}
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
      <SaveFailed status={saveStatus} onRetry={saver.flush} className="mx-3 mt-3 sm:mx-4" />
      {project.access === "view" && (
        <p className="mb-3 rounded-md bg-amber-50 px-4 py-2 text-sm text-amber-900">View only: this project was shared with you as a viewer, so changes here aren&apos;t saved. Ask its owner for edit access.</p>
      )}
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
        <aside className="f-panel flex max-h-[80vh] flex-col overflow-hidden lg:sticky lg:top-[calc(var(--f-header,4rem)+1rem)] lg:h-[calc(100vh-var(--f-header,4rem)-2rem)] lg:max-h-none" aria-label="Chat">
          <div className="flex items-center gap-2.5 border-b border-slate-200 px-4 py-3">
            <Cube size={20} tone={3} />
            <h2 className="font-display text-[15px] font-bold text-slate-900">Imagio</h2>
            {focus && <span className="ml-auto truncate text-xs text-slate-500">Editing: {focusName}</span>}
          </div>
          <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
            {!section.messages.length && (
              <div className="space-y-3">
                {visualOn && <p className="text-sm text-slate-600">Describe the visual you want and add your image. I&apos;ll suggest a kind, and you can change it next to the example.</p>}
                {!visualOn && (
                  <p className="text-sm text-slate-600">
                    Tell me what this section should do. I&apos;ll ask only if something important is missing, then design 3 options using{" "}
                    <strong>{project.designSystem.name}</strong>.
                  </p>
                )}
                <div className="space-y-1.5">
                  {(visualOn ? VISUAL_STARTERS : STARTERS.map((label) => ({ label, text: label }))).map((s) => (
                    <button
                      key={s.label}
                      onClick={() => {
                        setText(s.text ?? s.label);
                        setVisualPick(null);
                      }}
                      className="block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-left text-sm text-slate-700 transition hover:border-indigo-600 hover:text-slate-900"
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {section.messages.map((m, i) => (
              <ChatBubble
                key={m.id}
                m={m}
                onPickQuestion={(q) => setText(q)}
                onRetry={i === section.messages.length - 1 && !busy && retryPlan(section, hasDesign) ? () => send({ retry: true }) : undefined}
              />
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
              submit();
            }}
          >
            {focus && (
              <div className="mb-2 flex items-center justify-between rounded-lg bg-indigo-50 px-2.5 py-1.5 text-xs font-medium text-indigo-800">
                <span>Targeting: {focusName}</span>
                <button type="button" className="underline" onClick={() => {
                  setSelected(null);
                  setClearSelection((n) => n + 1);
                }}>
                  Whole section
                </button>
              </div>
            )}
            {!hasDesign && !visualOn && (
              <div className="mb-2 flex items-center gap-2" role="radiogroup" aria-label="Creative intensity">
                <span className="sg-label text-slate-500">Intensity</span>
                {INTENSITIES.map((lvl) => (
                  <button
                    key={lvl.id}
                    type="button"
                    role="radio"
                    aria-checked={intensity === lvl.id}
                    title={lvl.brief}
                    onClick={() => setIntensity(lvl.id)}
                    className={cx(
                      "rounded border px-2 py-0.5 font-mono text-[11px] uppercase tracking-wider transition",
                      intensity === lvl.id ? "border-indigo-600 bg-indigo-50 text-indigo-700" : "border-slate-300 text-slate-600 hover:border-slate-400",
                    )}
                  >
                    {lvl.label}
                  </button>
                ))}
              </div>
            )}
            {pickerOpen && !visualOn && !offered.length && (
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
            {pickerOpen && !visualOn && offered.length > 0 && (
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
            {!!brand.length && !visualOn && (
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
                      <option value="auto">Let Imagio choose</option>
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
                  submit();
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
              maxLength={MAX_MESSAGE_CHARS}
              aria-label="Message"
              placeholder={placeholder}
              className="w-full resize-none rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
            {visualOffered && (
              <div className="mt-1.5">
                <VisualToggle
                  checked={visual}
                  onChange={(on) => {
                    setVisual(on);
                    setVisualPick(null);
                    setVisualAsked(false);
                  }}
                />
              </div>
            )}
            <div role="status">
              {visualOn && visualAsked && visualMissing && <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">{visualMissing}</p>}
              {visualOn && images.length > 1 && <p className="mt-2 text-xs text-slate-600">An interactive visual uses one image: the first one here.</p>}
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-y-2">
              <div className="flex flex-wrap items-center">
                <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => e.target.files && addFiles(e.target.files)} />
                <Button type="button" variant="ghost" className="whitespace-nowrap px-2 py-1 text-xs" onClick={() => fileRef.current?.click()} disabled={images.length >= 4}>
                  + Images
                </Button>
                {project.kind === "project" && !visualOn && (
                  <Button type="button" variant="ghost" className="whitespace-nowrap px-2 py-1 text-xs" onClick={() => setPickerOpen(!pickerOpen)} aria-expanded={pickerOpen}>
                    ◇ Brand elements
                  </Button>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {!visualOn && (
                  <label
                    className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-600"
                    title="Premium uses our strongest model for designs and changes. It can give stronger results and costs about twice as much."
                  >
                    <input type="checkbox" checked={premium} onChange={(e) => setPremiumPref(e.target.checked)} className="accent-amber-700" />
                    Premium
                  </label>
                )}
                {!hasDesign && !visualOn && (
                  <Button
                    type="button"
                    variant="secondary"
                    className="px-3 py-1.5"
                    onClick={() => runEnhance()}
                    disabled={!!busy || enhancing || overAllowance || !text.trim()}
                    title="Turn your prompt into a structured creative brief you can edit before generating"
                  >
                    {enhancing ? "Enhancing…" : "Enhance"}
                  </Button>
                )}
                <button
                  type="submit"
                  disabled={visualOn ? openingVisual || (images.length > 0 && overAllowance) : !!busy || enhancing || overAllowance || (!text.trim() && !images.length && !brand.length)}
                  className="f-spark h-9 rounded-lg px-4 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {!hasDesign && !section.messages.length ? "Generate" : "Send"}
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
              {enhance && !busy ? (
                <EnhanceCard
                  state={enhance}
                  busy={enhancing}
                  onChange={(result) => {
                    if (result.refinedBrief !== enhance.result.refinedBrief) editedBrief.current = true;
                    setEnhance({ ...enhance, result });
                  }}
                  onAccept={() => acceptEnhanced(enhance.result)}
                  onRegenerate={() => runEnhance(enhance.result.suggestions.map((s) => s.description))}
                  onRevert={() => {
                    setText(enhance.original);
                    setEnhance(null);
                  }}
                  onSkip={() => send({ overrideText: enhance.original })}
                />
              ) : busy === "designing" || (busy === "thinking" && !section.variants.length) ? (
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
              ) : visualOn ? (
                <VisualPicker kind={visualKind} suggested={suggested} onPick={setVisualPick} designSystem={project.designSystem} />
              ) : (
                <Card className="grid min-h-80 place-items-center border-dashed text-center">
                  <div className="max-w-md space-y-2">
                    <p className="font-display text-xl font-bold text-slate-900">Your 3 designs will appear here</p>
                    <p className="text-sm text-slate-600">Describe the section in the chat. Reference images and links help Imagio match the look you want.</p>
                  </div>
                </Card>
              )}
            </div>
          ) : (
            <SectionEditor
              key={`${section.id}-${editorRev}`}
              section={section as SavedSection}
              designSystem={project.designSystem}
              onCommit={addVersion}
              clearSelection={clearSelection}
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
  const edited = !!section.draft && section.versions.some((v) => v.id === section.draft!.baseVersionId);
  const fresh = !r || r.versionId !== latest?.id || r.status === "changes_requested" || edited;
  const label = !r ? "Send for review" : r.status === "changes_requested" ? "Send again for review" : r.versionId !== latest?.id || edited ? (r.templateId ? "Send update for review" : "Send newest version for review") : "Open review";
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
