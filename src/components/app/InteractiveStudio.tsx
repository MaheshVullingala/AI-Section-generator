"use client";
import { useUnsaved, whileBusy } from "@/lib/unsaved";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { buildSnippet, buildStandalonePage, downloadFile } from "@/lib/export";
import { fileToDataUrl } from "@/lib/images";
import { compileInteractive } from "@/lib/interactive/compile";
import { dataUrlToFile, fillBehindParts } from "@/lib/interactive/fill";
import {
  AMBIENT_OPTIONS,
  DEFAULT_FX,
  FX_OPTIONS,
  LAYER_OPTIONS,
  cleanRegions,
  type Ambient,
  type ImageRegion,
  type InteractFx,
  type InteractiveImage,
  type LayerMotion,
} from "@/lib/interactive/types";
import { isUntouched, kitTitle } from "@/lib/kit/target";
import { takeStart } from "@/lib/kit/visual";
import { blankProject, newSection, store } from "@/lib/storage";
import { authHeaders, supabase } from "@/lib/supabase";
import { DEFAULT_BREAKPOINTS, emptyDesignSystem, uid } from "@/lib/tokens";
import type { Project, Section, SectionCode } from "@/lib/types";
import { uploadImage } from "@/lib/upload";
import { Preview } from "../Preview";
import { fileStem } from "@/lib/fileName";
import { Button, Card, Chip, Field, Input, Select, Spinner, Textarea, cx } from "../ui";
import { FileNameFields, useNaming } from "./FileNameFields";
import { useRole } from "./AuthGate";
import { UpscaleOffer } from "./UpscaleOffer";

type Panel = "parts" | "interactive" | "animate" | "look" | "save";
type Drag =
  | { kind: "move" | "size"; id: string; start: { x: number; y: number }; orig: ImageRegion }
  | { kind: "draw"; start: { x: number; y: number }; box?: { x: number; y: number; w: number; h: number } };

const DEFAULT_ACCENT = "#38b6f0";

function loadSize(url: string): Promise<{ w: number; h: number }> {
  return new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => res({ w: i.naturalWidth, h: i.naturalHeight });
    i.onerror = () => rej(new Error("That file isn't an image this browser can open."));
    i.src = url;
  });
}

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** Interactive images tab of the Image studio: upload a picture, let Claude find its parts, tune effects and motion, save as a section. */
export function InteractiveStudio() {
  const { isMaker } = useRole();
  const router = useRouter();
  const params = useSearchParams();
  const sectionParam = params.get("section");
  /** Opened from a new, still empty section: the image goes into that one. */
  const into = params.get("into");
  const [cfg, setCfg] = useState<InteractiveImage | null>(null);
  /** The original file, kept for Claude and the fill-in (no network or CORS needed). */
  const [localUrl, setLocalUrl] = useState<string | null>(null);
  const fileRef = useRef<File | null>(null);
  const [busy, setBusy] = useState<null | "upload" | "claude" | "save" | "load">(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [panel, setPanel] = useState<Panel>("parts");
  const [sel, setSel] = useState<string | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState("");
  const [section, setSection] = useState<Section | null>(null);
  const [title, setTitle] = useState("Interactive image");
  const [saved, setSaved] = useState<string | null>(null);
  const [savedAs, setSavedAs] = useState<{ cfg: InteractiveImage; title: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [fill, setFill] = useState<{ key: string; url: string } | null>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [ghost, setGhost] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [stage, setStage] = useState<"edit" | "live">("edit");
  const hasImage = cfg !== null;
  const [showMini, setShowMini] = useState(true);
  /** The picture made by the last upscale, so it isn't offered again for the result. */
  const [upscaledSrc, setUpscaledSrc] = useState("");
  const { naming, setNaming, products, remember } = useNaming();
  // Fit the editing board to the space it has, keeping the image's shape.
  const fitRef = useRef<HTMLDivElement>(null);
  const [avail, setAvail] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = fitRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const w = Math.max(0, el.clientWidth - 16),
        h = Math.max(0, el.clientHeight - 16);
      setAvail((a) => (a.w === w && a.h === h ? a : { w, h }));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [hasImage, stage]);

  useEffect(() => {
    store
      .listProjects()
      .then((ps) => {
        setProjects(ps);
        setProjectId((cur) => cur || ps.find((p) => p.kind === "project")?.id || ps[0]?.id || "");
      })
      .catch(() => {});
  }, []);

  const unsaved = !!cfg && (savedAs?.cfg !== cfg || savedAs.title !== title);
  /** What's on screen now, to tell whether it changed while something else ran. */
  const shown = useRef({ cfg, title, unsaved, section: section?.id });
  useEffect(() => {
    shown.current = { cfg, title, unsaved, section: section?.id };
  });

  // Reopen a saved interactive image (?section=id).
  const loaded = useRef<string | null>(null);
  useEffect(() => {
    if (!sectionParam) loaded.current = null;
    // Load each opened section once: replacing the picture or saving must not bring the stored one back.
    if (!sectionParam || loaded.current === sectionParam) return;
    const open = shown.current;
    // Coming back to it (e.g. from another tab of the studio): what's on screen may hold newer edits.
    if (open.cfg && open.section === sectionParam) return void (loaded.current = sectionParam);
    if (open.unsaved && !window.confirm("This interactive image has changes that aren't saved. Open the other one and lose them?")) return;
    loaded.current = sectionParam;
    let off = false;
    (async () => {
      setBusy("load");
      try {
        const s = await store.getSection(sectionParam);
        if (off) return;
        if (!s?.interactive) throw new Error("That section wasn't made as an interactive image.");
        setSection(s);
        setTitle(s.title);
        setProjectId(s.projectId);
        const opened = { ...s.interactive, regions: cleanRegions(s.interactive.regions) };
        setCfg(opened);
        setSavedAs({ cfg: opened, title: s.title });
        setLocalUrl(null);
        fileRef.current = null;
      } catch (e) {
        if (!off) setError((e as Error).message);
      } finally {
        if (!off) setBusy(null);
      }
    })();
    return () => {
      off = true;
      setBusy((b) => (b === "load" ? null : b));
      if (loaded.current === sectionParam) loaded.current = null;
    };
  }, [sectionParam]);

  const project = projects.find((p) => p.id === projectId) ?? null;
  const ds = useMemo(() => project?.designSystem ?? emptyDesignSystem("Default"), [project]);
  const swatches = useMemo(() => {
    const vals = Object.values(project?.designSystem.colors ?? {}).filter((c) => /^#[0-9a-f]{3,8}$/i.test(c.trim()));
    return [...new Set([DEFAULT_ACCENT, ...vals.map((c) => c.trim().toLowerCase())])].slice(0, 12);
  }, [project]);

  const update = useCallback((patch: Partial<InteractiveImage>) => setCfg((c) => (c ? { ...c, ...patch } : c)), []);
  useEffect(() => {
    if (!unsaved) return;
    const onLeave = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, [unsaved]);
  const setRegion = (id: string, patch: Partial<ImageRegion>) =>
    setCfg((c) => (c ? { ...c, regions: c.regions.map((r) => (r.id === id ? { ...r, ...patch } : r)) } : c));

  /** Goes up with each upload or search for parts, so a late answer for an earlier image is ignored. */
  const run = useRef(0);
  /** Resolves to true once the image is on screen. */
  async function addFile(file: File): Promise<boolean> {
    setError(null);
    setSaved(null);
    if (!/^image\/(jpeg|png|webp|gif)$/.test(file.type)) {
      setError("Use a JPG, PNG, WebP or GIF image.");
      return false;
    }
    setBusy("upload");
    const mine = ++run.current;
    try {
      const url = URL.createObjectURL(file);
      const size = await loadSize(url);
      const src = await uploadImage(file);
      const opened = into ? await store.getSection(into) : null;
      if (mine !== run.current) return false;
      const empty = opened && isUntouched(opened, opened.projectId) ? opened : null;
      if (localUrl) URL.revokeObjectURL(localUrl);
      fileRef.current = file;
      setLocalUrl(url);
      setSection(empty);
      if (empty) setProjectId(empty.projectId);
      setTitle(kitTitle(empty?.title ?? "", file.name.replace(/\.[a-z0-9]+$/i, "").replace(/[-_]+/g, " "), "Interactive image"));
      setCfg({
        src,
        width: size.w,
        height: size.h,
        alt: "",
        heading: "",
        intro: "",
        regions: [],
        fx: [...DEFAULT_FX],
        layers: "off",
        ambient: [],
        background: "light",
        accent: DEFAULT_ACCENT,
      });
      setSel(null);
      setPanel("parts");
      if (sectionParam) router.replace("/images?tab=interactive", { scroll: false });
      return true;
    } catch (e) {
      if (mine === run.current) setError((e as Error).message);
      return false;
    } finally {
      if (mine === run.current) setBusy(null);
    }
  }

  /** Swaps in the upscaled picture. Parts keep their place, since they are stored as fractions of the image. */
  async function applyUpscaled(blob: Blob) {
    setBusy("upload");
    setError(null);
    try {
      const file = new File([blob], blob.type === "image/png" ? "upscaled.png" : "upscaled.jpg", { type: blob.type });
      const src = await uploadImage(file);
      const url = URL.createObjectURL(file);
      const size = await loadSize(url);
      if (localUrl) URL.revokeObjectURL(localUrl);
      fileRef.current = file;
      setLocalUrl(url);
      setUpscaledSrc(src);
      update({ src, width: size.w, height: size.h });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  /** `about` is what the person said about an image that was only just added. */
  async function findParts(about?: string) {
    if (!cfg && about === undefined) return;
    setBusy("claude");
    setError(null);
    const mine = ++run.current;
    try {
      let dataUrl: string;
      if (fileRef.current) dataUrl = await fileToDataUrl(fileRef.current, 1568);
      else {
        // A saved image: fetch it back and shrink it the same way.
        const blob = await (await fetch(cfg!.src)).blob();
        dataUrl = await fileToDataUrl(new File([blob], "image", { type: blob.type || "image/jpeg" }), 1568);
      }
      const size = await loadSize(dataUrl);
      const res = await whileBusy(fetch("/api/image-regions", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await authHeaders()) },
        body: JSON.stringify({ image: dataUrl, width: size.w, height: size.h, note: about ?? note }),
      }));
      const data = await res.json();
      if (mine !== run.current) return;
      if (!res.ok) throw new Error(data.error ?? "Imagio couldn't read the image.");
      const regions = cleanRegions(data.regions);
      if (!regions.length) throw new Error("Imagio didn't find any parts. Draw them on the image instead.");
      setCfg((c) =>
        c
          ? {
              ...c,
              regions,
              heading: c.heading || data.heading || "",
              intro: c.intro || data.intro || "",
              alt: c.alt || data.alt || "",
              layers: c.regions.length ? c.layers : (data.layers as LayerMotion) || "off",
              ambient: c.regions.length ? c.ambient : ((data.ambient as Ambient[]) ?? []),
            }
          : c,
      );
      setSel(regions[0].id);
    } catch (e) {
      if (mine === run.current) setError((e as Error).message);
    } finally {
      if (mine === run.current) setBusy(null);
    }
  }

  // An image and prompt from a new section's chat: add the image and find its parts right away.
  const startFromChat = useEffectEvent(async () => {
    const start = takeStart("image", into);
    if (!start) return;
    if (unsaved && !window.confirm("This interactive image has changes that aren't saved. Start the new one and lose them?")) return;
    const about = start.prompt.slice(0, 600);
    setNote(about);
    if (await addFile(start.file)) await findParts(about);
  });
  useEffect(() => {
    if (!into || !isMaker) return;
    // After this pass, since React runs effects twice in development.
    const t = setTimeout(startFromChat, 0);
    return () => clearTimeout(t);
  }, [into, isMaker]);

  // Filled-in picture behind the layers, rebuilt when the parts settle.
  const layered = !!cfg && cfg.layers !== "off" && cfg.regions.length > 0;
  const fillKey = cfg ? `${cfg.src}|${cfg.regions.map((r) => [r.x, r.y, r.w, r.h].map((n) => n.toFixed(4)).join(",")).join(";")}` : "";
  const debouncedFillKey = useDebounced(layered ? fillKey : "", 500);
  useEffect(() => {
    if (!debouncedFillKey || !cfg || fill?.key === debouncedFillKey) return;
    let off = false;
    fillBehindParts(localUrl ?? cfg.src, cfg.regions)
      .then((url) => !off && setFill({ key: debouncedFillKey, url }))
      .catch((e) => !off && setError((e as Error).message));
    return () => {
      off = true;
    };
    // cfg is read for its regions, which the key already covers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedFillKey, localUrl]);

  const rootClass = section?.id ?? "ii-image";
  const previewCfg = useMemo<InteractiveImage | null>(() => {
    if (!cfg) return null;
    let baseSrc: string | undefined;
    if (layered) {
      if (fill?.key === fillKey) baseSrc = fill.url;
      else if (cfg.baseSrc && section?.interactive && cfgKey(section.interactive) === fillKey) baseSrc = cfg.baseSrc;
      else baseSrc = fill?.url;
    }
    return { ...cfg, baseSrc };
  }, [cfg, layered, fill, fillKey, section]);
  const debouncedCfg = useDebounced(previewCfg, 350);
  const code = useMemo<SectionCode | null>(() => (debouncedCfg ? compileInteractive(debouncedCfg, rootClass) : null), [debouncedCfg, rootClass]);

  // ---- region board: move, resize, draw ----
  const at = (e: ReactPointerEvent) => {
    const b = boardRef.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - b.left) / b.width)), y: Math.min(1, Math.max(0, (e.clientY - b.top) / b.height)) };
  };
  function down(e: ReactPointerEvent) {
    if (!cfg || e.button !== 0) return;
    e.preventDefault();
    const p = at(e);
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-rid]");
    if (el) {
      const r = cfg.regions.find((x) => x.id === el.dataset.rid);
      if (!r) return;
      setSel(r.id);
      setPanel("parts");
      drag.current = { kind: (e.target as HTMLElement).dataset.handle ? "size" : "move", id: r.id, start: p, orig: r };
    } else drag.current = { kind: "draw", start: p };
    boardRef.current!.setPointerCapture(e.pointerId);
  }
  function move(e: ReactPointerEvent) {
    const d = drag.current;
    if (!d) return;
    const p = at(e);
    const dx = p.x - d.start.x;
    const dy = p.y - d.start.y;
    if (d.kind !== "draw" && d.kind === "move") {
      const o = d.orig;
      setRegion(d.id, { x: Math.min(1 - o.w, Math.max(0, o.x + dx)), y: Math.min(1 - o.h, Math.max(0, o.y + dy)) });
    } else if (d.kind !== "draw") {
      const o = d.orig;
      setRegion(d.id, { w: Math.min(1 - o.x, Math.max(0.015, o.w + dx)), h: Math.min(1 - o.y, Math.max(0.015, o.h + dy)) });
    } else if (d.kind === "draw") {
      d.box = { x: Math.min(p.x, d.start.x), y: Math.min(p.y, d.start.y), w: Math.abs(dx), h: Math.abs(dy) };
      setGhost(d.box);
    }
  }
  function up() {
    const d = drag.current;
    drag.current = null;
    setGhost(null);
    if (d?.kind === "draw" && d.box && d.box.w > 0.015 && d.box.h > 0.015 && cfg) {
      const n = cfg.regions.length + 1;
      const r: ImageRegion = { id: uid("r"), label: `Part ${n}`, title: `Part ${n}`, text: "", link: "", ...d.box };
      update({ regions: [...cfg.regions, r] });
      setSel(r.id);
      setPanel("parts");
    }
  }
  function nudge(e: React.KeyboardEvent, r: ImageRegion) {
    const step = e.shiftKey ? 0.01 : 0.002;
    const map: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      removeRegion(r.id);
      return;
    }
    const m = map[e.key];
    if (!m) return;
    e.preventDefault();
    setRegion(r.id, { x: Math.min(1 - r.w, Math.max(0, r.x + m[0])), y: Math.min(1 - r.h, Math.max(0, r.y + m[1])) });
  }
  function removeRegion(id: string) {
    if (!cfg) return;
    const i = cfg.regions.findIndex((r) => r.id === id);
    const regions = cfg.regions.filter((r) => r.id !== id);
    update({ regions });
    setSel(regions[Math.min(i, regions.length - 1)]?.id ?? null);
  }
  function moveRegion(id: string, by: -1 | 1) {
    if (!cfg) return;
    const i = cfg.regions.findIndex((r) => r.id === id);
    const j = i + by;
    if (i < 0 || j < 0 || j >= cfg.regions.length) return;
    const regions = [...cfg.regions];
    [regions[i], regions[j]] = [regions[j], regions[i]];
    update({ regions });
  }
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  // ---- save and export ----
  /** One save at a time: signing out during a save waits for it instead of making a second section. */
  const saving = useRef<Promise<void> | null>(null);
  const save = () =>
    (saving.current ??= storeNow().finally(() => {
      saving.current = null;
    }));
  async function storeNow() {
    if (!cfg) return;
    setBusy("save");
    setError(null);
    try {
      // With no project chosen (or none yet), it goes into Quick sections.
      const target = project ?? (await blankProject());
      if (!project) {
        setProjects((ps) => (ps.some((p) => p.id === target.id) ? ps : [...ps, target]));
        setProjectId(target.id);
      }
      let baseSrc: string | undefined;
      if (layered) {
        const url = fill?.key === fillKey ? fill.url : await fillBehindParts(localUrl ?? cfg.src, cfg.regions);
        baseSrc = supabase ? await uploadImage(dataUrlToFile(url, "interactive-base.jpg")) : url;
      }
      const final: InteractiveImage = { ...cfg, baseSrc };
      const s: Section = section && section.projectId === target.id ? { ...section } : newSection(target, title);
      const compiled = compileInteractive(final, s.id);
      const next: Section = {
        ...s,
        title: title.trim() || "Interactive image",
        interactive: final,
        versions: [
          ...s.versions,
          { id: uid("v"), ...compiled, instruction: s.versions.length ? "Updated in the Image studio" : "Interactive image from the Image studio", createdAt: Date.now() },
        ],
      };
      const stored = await store.saveSection(next);
      setSection(stored);
      // Changes made while it saved stay on screen, and still count as unsaved.
      const same = shown.current.cfg === cfg;
      if (same) setCfg(final);
      setSavedAs({ cfg: same ? final : cfg, title });
      setSaved(next.id);
      loaded.current = next.id;
      // Only while this tab is showing: don't pull the person off the one they moved to.
      if (window.location.pathname === "/images" && new URLSearchParams(window.location.search).get("tab") === "interactive") router.replace(`/images?tab=interactive&section=${next.id}`, { scroll: false });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }
  useUnsaved(unsaved, save);
  const exportName = `${fileStem(naming, [], title || "interactive-image")}.html`;
  const breakpoints = project?.designSystem.breakpoints?.length ? project.designSystem.breakpoints : DEFAULT_BREAKPOINTS;
  const fitScale = cfg && avail.w && avail.h ? Math.min(avail.w / cfg.width, avail.h / cfg.height) : 0;
  const fitBox = { w: cfg ? Math.floor(cfg.width * fitScale) : 0, h: cfg ? Math.floor(cfg.height * fitScale) : 0 };
  function exportHtml() {
    if (!code) return;
    downloadFile(exportName, buildStandalonePage(code, ds, rootClass, title));
    remember();
  }
  async function copyCode() {
    if (!code) return;
    await navigator.clipboard.writeText(buildSnippet(code, ds, rootClass, { includeTokens: true }));
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  }

  if (!isMaker) {
    return (
      <Card className="grid min-h-60 place-items-center text-center">
        <p className="max-w-md text-sm text-slate-600">Interactive images are made by the design team, since they use AI credits. Ask a designer or admin to make one, or pick an approved template.</p>
      </Card>
    );
  }

  const selected = cfg?.regions.find((r) => r.id === sel) ?? null;
  const imgSrc = localUrl ?? cfg?.src ?? "";

  return (
    <div className="flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_384px]">
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) addFile(f);
          e.target.value = "";
        }}
      />

      {/* Stage */}
      <main className={cx("flex min-h-0 min-w-0 flex-col gap-3 p-4", !cfg && "lg:col-span-2")}>
        {error && (
          <div role="alert" className="flex items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
            {error}
            <button className="font-semibold" onClick={() => setError(null)}>
              Dismiss
            </button>
          </div>
        )}
        {!cfg ? (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const f = e.dataTransfer.files?.[0];
              if (f) addFile(f);
            }}
            className="flex min-h-[320px] w-full flex-1 flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 bg-white p-8 text-center transition hover:border-indigo-500"
            disabled={busy !== null}
          >
            {busy ? <Spinner /> : null}
            <span className="font-display text-lg font-bold text-slate-900">{busy === "load" ? "Opening…" : busy ? "Uploading…" : "Drop an image here, or click to choose one"}</span>
            <span className="max-w-md text-sm text-slate-600">
              Upload a diagram, product shot or illustration. Imagio finds its parts; you pick how they react and move, then save it as a section or export the code. PNG, JPG, WebP or GIF.
            </span>
          </button>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg bg-slate-100 p-0.5" role="tablist" aria-label="Stage">
                {(
                  [
                    ["edit", "Edit parts"],
                    ["live", "Live preview"],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    role="tab"
                    aria-selected={stage === id}
                    onClick={() => setStage(id)}
                    className={cx("whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium", stage === id ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900")}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <Input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="What is this image? e.g. our AI stack: agents on top, platform below (optional)"
                aria-label="What is this image? Optional, helps Imagio name the parts."
                className="min-w-[200px] flex-1"
              />
              <Button onClick={() => findParts()} disabled={busy !== null} title={cfg.regions.length ? "Replaces the current parts and their text. Each run costs a few cents." : undefined}>
                {busy === "claude" ? <Spinner /> : null} {cfg.regions.length ? "Find parts again" : "Find parts with Imagio"}
              </Button>
              <Button variant="secondary" onClick={() => inputRef.current?.click()} disabled={busy !== null}>
                Replace image
              </Button>
            </div>

            {cfg.src !== upscaledSrc && (
              <UpscaleOffer
                key={cfg.src}
                size={{ w: cfg.width, h: cfg.height }}
                preview={imgSrc}
                getImage={async () => {
                  if (fileRef.current) return fileRef.current;
                  const res = await fetch(cfg.src).catch(() => null);
                  if (!res?.ok) throw new Error("The image couldn't be opened. Upload it again to upscale it.");
                  return res.blob();
                }}
                onUse={applyUpscaled}
                disabled={busy !== null}
              />
            )}

            {stage === "edit" ? (
              <div className="relative flex min-h-[320px] flex-1 flex-col rounded-2xl border border-slate-200 bg-white p-3">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-500">
                  <span>Drag on the image to draw a part. Drag a box to move it, its corner to resize. Arrow keys nudge the selected part.</span>
                  <span className="tabular-nums">{cfg.regions.length} parts</span>
                </div>
                <div ref={fitRef} className="relative min-h-0 flex-1 rounded-xl bg-[repeating-conic-gradient(#eef2f5_0_25%,transparent_0_50%)] bg-[length:16px_16px]">
                  <div className="absolute inset-2 grid place-items-center">
                    {fitBox.w > 0 && (
                <div
                  ref={boardRef}
                  className="relative cursor-crosshair touch-none select-none"
                  style={{ width: fitBox.w, height: fitBox.h }}
                  onPointerDown={down}
                  onPointerMove={move}
                  onPointerUp={up}
                  onPointerCancel={up}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={imgSrc} alt="" draggable={false} className="pointer-events-none block h-full w-full" />
                  {cfg.regions.map((r, i) => (
                    <div
                      key={r.id}
                      data-rid={r.id}
                      role="button"
                      tabIndex={0}
                      aria-label={`Part ${i + 1}: ${r.label}`}
                      aria-pressed={r.id === sel}
                      onFocus={() => setSel(r.id)}
                      onKeyDown={(e) => nudge(e, r)}
                      className={cx(
                        "absolute cursor-move outline-offset-[-1px] focus-visible:outline-2",
                        r.id === sel ? "bg-sky-400/25 outline outline-2 outline-sky-500" : "bg-sky-400/10 outline-dashed outline-[1.5px] outline-sky-400",
                      )}
                      style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` }}
                    >
                      <span className="pointer-events-none absolute left-0 top-0 max-w-full -translate-y-full truncate bg-sky-500 px-1 py-0.5 text-[10px] font-semibold leading-none text-white">
                        {i + 1} {r.label}
                      </span>
                      {r.id === sel && <span data-handle="1" className="absolute -bottom-1.5 -right-1.5 h-3 w-3 cursor-nwse-resize border-2 border-sky-500 bg-white" />}
                    </div>
                  ))}
                  {ghost && (
                    <div
                      className="pointer-events-none absolute border-2 border-dashed border-sky-500 bg-sky-400/15"
                      style={{ left: `${ghost.x * 100}%`, top: `${ghost.y * 100}%`, width: `${ghost.w * 100}%`, height: `${ghost.h * 100}%` }}
                    />
                  )}
                </div>
                    )}
                  </div>
                </div>
                {code && showMini && (
                  <figure className="absolute bottom-4 right-4 z-10 w-72 rounded-xl bg-[var(--f-ink)] p-2 text-[var(--f-on-ink)] shadow-[var(--f-shadow-lg)]">
                    <figcaption className="mb-1.5 flex items-center justify-between gap-2 px-1 text-xs font-semibold">
                      <span>Live</span>
                      <span className="flex gap-3">
                        <button className="underline-offset-2 hover:underline" onClick={() => setStage("live")}>
                          Expand
                        </button>
                        <button className="underline-offset-2 hover:underline" onClick={() => setShowMini(false)}>
                          Hide
                        </button>
                      </span>
                    </figcaption>
                    <div className="max-h-64 overflow-hidden rounded-md bg-white">
                      <Preview code={code} designSystem={ds} rootClass={rootClass} breakpoints={breakpoints} compact />
                    </div>
                  </figure>
                )}
                {code && !showMini && (
                  <button className="absolute bottom-4 right-4 z-10 rounded-lg bg-[var(--f-ink)] px-3 py-1.5 text-xs font-semibold text-[var(--f-on-ink)] shadow" onClick={() => setShowMini(true)}>
                    Show live preview
                  </button>
                )}
              </div>
            ) : (
              <div className="min-h-[320px] flex-1 overflow-auto rounded-2xl border border-slate-200 bg-white p-3">
                {code ? (
                  <>
                    <p className="mb-2 px-1 text-sm text-slate-600">Hover, tap and scroll it here. This is exactly what Export HTML and Copy code give you.</p>
                    <Preview code={code} designSystem={ds} rootClass={rootClass} breakpoints={breakpoints} />
                  </>
                ) : (
                  <p className="grid h-full place-items-center text-sm text-slate-600">The preview appears once the image has loaded.</p>
                )}
              </div>
            )}
          </>
        )}
      </main>

      {/* Settings */}
      {cfg && (
        <aside aria-label="Settings" className="flex min-h-0 flex-col border-t border-slate-200 bg-white lg:border-l lg:border-t-0">
          <div className="shrink-0 p-4 pb-0">
            <div className="inline-flex w-full rounded-lg bg-slate-100 p-0.5" role="tablist" aria-label="Settings">
              {(
                [
                  ["parts", "Parts"],
                  ["interactive", "Interactive"],
                  ["animate", "Animate"],
                  ["look", "Look"],
                  ["save", "Save"],
                ] as [Panel, string][]
              ).map(([id, label]) => (
                <button
                  key={id}
                  role="tab"
                  aria-selected={panel === id}
                  onClick={() => setPanel(id)}
                  className={cx("flex-1 rounded-md px-1.5 py-1.5 text-sm font-medium", panel === id ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900")}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-4">
              {panel === "parts" && (
                <div className="space-y-3">
                  {cfg.regions.length === 0 ? (
                    <p className="text-sm text-slate-600">No parts yet. Use “Find parts with Imagio”, or drag on the image to draw them yourself.</p>
                  ) : (
                    <ol className="max-h-56 space-y-1 overflow-auto pr-1">
                      {cfg.regions.map((r, i) => (
                        <li key={r.id}>
                          <button
                            onClick={() => setSel(r.id)}
                            className={cx(
                              "flex w-full items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-sm",
                              r.id === sel ? "border-indigo-500 bg-indigo-50 text-slate-900" : "border-transparent text-slate-700 hover:bg-slate-50",
                            )}
                          >
                            <span className="w-5 text-xs tabular-nums text-slate-500">{i + 1}</span>
                            <span className="flex-1 truncate">{r.label}</span>
                            {!r.text && <span className="text-xs text-amber-700">no text</span>}
                          </button>
                        </li>
                      ))}
                    </ol>
                  )}
                  {selected && (
                    <div className="space-y-3 border-t border-slate-200 pt-3">
                      <Field label="Name in the list">
                        <Input value={selected.label} onChange={(e) => setRegion(selected.id, { label: e.target.value.slice(0, 60) })} />
                      </Field>
                      <Field label="Title">
                        <Input value={selected.title} onChange={(e) => setRegion(selected.id, { title: e.target.value.slice(0, 120) })} />
                      </Field>
                      <Field label="Text" help="Shown in the tooltip and the card.">
                        <Textarea value={selected.text} onChange={(e) => setRegion(selected.id, { text: e.target.value.slice(0, 600) })} className="min-h-20" />
                      </Field>
                      <Field label="Link (optional)">
                        <Input value={selected.link} placeholder="https://" onChange={(e) => setRegion(selected.id, { link: e.target.value.trim().slice(0, 500) })} />
                      </Field>
                      {selected.link && !/^(https?:\/\/|\/|#|mailto:)/i.test(selected.link) && (
                        <p className="text-xs text-amber-700">Links need to start with https://, / or #. This one will be left out.</p>
                      )}
                      <div className="flex flex-wrap gap-2">
                        <Button variant="secondary" className="py-1.5" onClick={() => moveRegion(selected.id, -1)}>
                          Earlier
                        </Button>
                        <Button variant="secondary" className="py-1.5" onClick={() => moveRegion(selected.id, 1)}>
                          Later
                        </Button>
                        <Button variant="danger" className="ml-auto py-1.5" onClick={() => removeRegion(selected.id)}>
                          Delete part
                        </Button>
                      </div>
                      <p className="text-xs text-slate-500">Order sets the reveal, build and pulse sequence, and the keyboard order.</p>
                    </div>
                  )}
                </div>
              )}

              {panel === "interactive" && (
                <div className="space-y-2">
                  <p className="text-sm text-slate-600">What happens when people point at or tap a part.</p>
                  {FX_OPTIONS.map((o) => (
                    <Toggle key={o.id} on={cfg.fx.includes(o.id)} label={o.label} help={o.help} onClick={() => update({ fx: toggle<InteractFx>(cfg.fx, o.id) })} />
                  ))}
                  {cfg.layers !== "off" && cfg.fx.includes("reveal") && <p className="text-xs text-slate-500">Intro reveal is replaced by the layer motion while layers are on.</p>}
                </div>
              )}

              {panel === "animate" && (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <h3 className="text-sm font-semibold text-slate-900">Parts as layers</h3>
                    <p className="text-xs text-slate-500">The parts are cut out and the gap behind them is filled, so they can move on their own.</p>
                    {LAYER_OPTIONS.map((o) => (
                      <Toggle key={o.id} radio on={cfg.layers === o.id} label={o.label} help={o.help} onClick={() => update({ layers: o.id })} />
                    ))}
                    {cfg.layers !== "off" && !cfg.regions.length && <p className="text-xs text-amber-700">Add parts first: layers move the parts.</p>}
                  </div>
                  <div className="space-y-2">
                    <h3 className="text-sm font-semibold text-slate-900">Whole-image motion</h3>
                    {AMBIENT_OPTIONS.map((o) => (
                      <Toggle key={o.id} on={cfg.ambient.includes(o.id)} label={o.label} help={o.help} onClick={() => update({ ambient: toggle<Ambient>(cfg.ambient, o.id) })} />
                    ))}
                  </div>
                </div>
              )}

              {panel === "look" && (
                <div className="space-y-3">
                  <Field label="Heading (optional)">
                    <Input value={cfg.heading} onChange={(e) => update({ heading: e.target.value.slice(0, 120) })} />
                  </Field>
                  <Field label="Intro (optional)">
                    <Textarea value={cfg.intro} onChange={(e) => update({ intro: e.target.value.slice(0, 300) })} className="min-h-16" />
                  </Field>
                  <Field label="Alt text for the whole image" help="Read out by screen readers.">
                    <Input value={cfg.alt} onChange={(e) => update({ alt: e.target.value.slice(0, 300) })} />
                  </Field>
                  <div className="space-y-1.5">
                    <span className="text-sm font-medium text-slate-800">Background</span>
                    <div className="flex gap-2">
                      <Chip active={cfg.background === "light"} onClick={() => update({ background: "light" })}>
                        White
                      </Chip>
                      <Chip active={cfg.background === "dark"} onClick={() => update({ background: "dark" })}>
                        Dark
                      </Chip>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <span className="text-sm font-medium text-slate-800">Accent (glow, outlines, links)</span>
                    <div className="flex flex-wrap gap-2">
                      {swatches.map((c) => (
                        <button
                          key={c}
                          aria-label={`Accent ${c}`}
                          aria-pressed={cfg.accent.toLowerCase() === c}
                          onClick={() => update({ accent: c })}
                          className={cx("h-8 w-8 rounded-full border-2", cfg.accent.toLowerCase() === c ? "border-slate-900" : "border-white shadow")}
                          style={{ background: c }}
                        />
                      ))}
                    </div>
                    <p className="text-xs text-slate-500">Colours come from the chosen project&apos;s design system.</p>
                  </div>
                </div>
              )}

              {panel === "save" && (
                <div className="space-y-4">
                  <Field label="Section name">
                    <Input value={title} onChange={(e) => setTitle(e.target.value.slice(0, 120))} />
                  </Field>
                  <Field label="Project">
                    <Select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                      {projects.length === 0 && <option value="">Quick sections</option>}
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <div className="space-y-2 border-t border-slate-200 pt-4">
                    <h3 className="text-sm font-semibold text-slate-900">File name for exported HTML</h3>
                    <FileNameFields naming={naming} setNaming={setNaming} products={products} example={exportName} />
                  </div>
                </div>
              )}
          </div>
          <div className="shrink-0 space-y-2 border-t border-slate-200 p-4">
            <div className="flex flex-wrap gap-2">
              <Button onClick={save} disabled={busy !== null} className="flex-1 whitespace-nowrap">
                {busy === "save" ? <Spinner /> : null} {section && section.projectId === projectId ? "Save new version" : "Save to project"}
              </Button>
              <Button variant="secondary" onClick={exportHtml} disabled={!code}>
                Export HTML
              </Button>
              <Button variant="secondary" onClick={copyCode} disabled={!code}>
                {copied ? "Copied" : "Copy code"}
              </Button>
            </div>
            {saved && (
              <span className="block text-sm text-emerald-700">
                {unsaved ? "Saved, but you've made changes since." : "Saved."}{" "}
                <Link href={`/s/${saved}`} className="font-semibold underline">
                  Open the section
                </Link>{" "}
                to review it or send it for review.
              </span>
            )}
          </div>
        </aside>
      )}
    </div>
  );
}

/** Key of a saved config's parts, to know whether its stored fill-in still matches. */
function cfgKey(c: InteractiveImage): string {
  return `${c.src}|${c.regions.map((r) => [r.x, r.y, r.w, r.h].map((n) => n.toFixed(4)).join(",")).join(";")}`;
}

function Toggle({ on, label, help, onClick, radio }: { on: boolean; label: string; help: string; onClick: () => void; radio?: boolean }) {
  return (
    <button
      type="button"
      role={radio ? "radio" : "switch"}
      aria-checked={on}
      onClick={onClick}
      className={cx(
        "flex w-full items-start gap-3 rounded-lg border px-3 py-2 text-left transition",
        on ? "border-indigo-500 bg-indigo-50" : "border-slate-200 bg-white hover:border-slate-300",
      )}
    >
      <span className={cx("mt-0.5 grid h-4 w-4 shrink-0 place-items-center border-2", radio ? "rounded-full" : "rounded", on ? "border-indigo-600 bg-indigo-600" : "border-slate-400")}>
        {on && <span className={cx("bg-white", radio ? "h-1.5 w-1.5 rounded-full" : "h-1.5 w-1.5")} />}
      </span>
      <span>
        <span className="block text-sm font-medium text-slate-900">{label}</span>
        <span className="block text-xs text-slate-500">{help}</span>
      </span>
    </button>
  );
}
