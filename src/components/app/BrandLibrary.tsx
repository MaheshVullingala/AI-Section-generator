"use client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BRAND_ELEMENTS, brandElement, type BrandElement } from "@/lib/brand/elements";
import { motionsFor, type BrandMotion, type MotionTrigger } from "@/lib/brand/motions";
import { compileScene } from "@/lib/scene/compile";
import type { BrandRef } from "@/lib/scene/types";
import { newSection, store } from "@/lib/storage";
import type { Project } from "@/lib/types";
import { BrandThumb } from "../BrandThumb";
import { BrandColorPicker } from "../editor/BrandColorPicker";
import { Button, Select, cx, dialogRoot } from "../ui";
import { Shell } from "./Shell";

const TRIGGER: Record<MotionTrigger, string> = {
  scroll: "Plays on scroll",
  loop: "Loops",
  hover: "On hover",
  pointer: "Follows the pointer",
  scrub: "Scrubs with scroll",
  none: "Static",
};
const FAV_KEY = "forma:brand-favs";
const BG = { light: "#ffffff", dark: "#0d1a24" } as const;
const SPEEDS = [0.5, 1, 2];

/** Hands a brand pick to the workspace of a new section, which adds it to the chat composer. */
export const brandStartKey = (sectionId: string) => `forma:brand-start:${sectionId}`;

function loadFavs(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(FAV_KEY) || "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** Standalone code for one element and motion: style, markup and the runtime that plays it. */
function snippet(el: BrandElement, motion: string, colors: BrandRef["colors"]): string {
  const rootClass = `brand-${el.id}-${motion}`;
  const code = compileScene({ version: 1, root: { id: "r", tag: "section", children: [{ id: "b", tag: "div", brand: { element: el.id, motion, colors } }] } }, { rootClass });
  return `<style>\n${code.css}\n</style>\n${code.html}${code.js ? `\n<script>\n${code.js}\n</script>` : ""}\n`;
}

/** Every brand element with every motion, playing side by side. */
export function BrandLibrary() {
  const router = useRouter();
  const [projects, setProjects] = useState<Project[]>([]);
  const [colorFrom, setColorFrom] = useState(""); // project whose colours are offered; "" = element defaults
  const [colors, setColors] = useState<BrandRef["colors"]>(undefined);
  const [bg, setBg] = useState<keyof typeof BG>("light");
  const [speed, setSpeed] = useState(1);
  const [replay, setReplay] = useState(0);
  const [favs, setFavs] = useState<string[]>([]);
  const [onlyFavs, setOnlyFavs] = useState(false);
  const [open, setOpen] = useState<{ el: BrandElement; motion: BrandMotion } | null>(null);
  const boardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    store.listProjects().then((ps) => {
      setFavs(loadFavs());
      const real = ps.filter((p) => p.kind === "project");
      setProjects(real);
      const withBrand = real.find((p) => p.designSystem.brandElements?.length);
      if (withBrand) setColorFrom(withBrand.id);
    });
  }, []);

  // Speed: scale every CSS animation and transition on the board. Script-drawn motions keep their pace.
  useEffect(() => {
    const apply = () => {
      const root = boardRef.current;
      if (!root) return;
      for (const a of root.getAnimations({ subtree: true })) if (a.playbackRate !== speed) a.playbackRate = speed;
    };
    apply();
    const t = setInterval(apply, 150);
    return () => clearInterval(t);
  }, [speed]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const colorProject = projects.find((p) => p.id === colorFrom);
  const favKey = (el: string, m: string) => `${el}:${m}`;
  const toggleFav = (k: string) => {
    const next = favs.includes(k) ? favs.filter((x) => x !== k) : [...favs, k];
    setFavs(next);
    try {
      localStorage.setItem(FAV_KEY, JSON.stringify(next));
    } catch {
      /* storage unavailable */
    }
  };

  // A picker element that has both colour slots, so one bar sets lines and accents for every tile.
  const pickerBrand = useMemo<BrandRef>(() => ({ element: BRAND_ELEMENTS.find((e) => e.colorSlots.length > 1)?.id ?? BRAND_ELEMENTS[0].id, motion: "none", colors }), [colors]);

  const rows = BRAND_ELEMENTS.map((el) => ({
    el,
    motions: motionsFor(el.id).filter((m) => m.id !== "none" && (!onlyFavs || favs.includes(favKey(el.id, m.id)))),
  })).filter((r) => r.motions.length);

  return (
    <Shell crumbs={[{ label: "Brand library" }]}>
      <div className="mb-6 space-y-1">
        <h1 className="text-3xl font-bold text-slate-900">Brand library</h1>
        <p className="text-slate-600">
          Every brand element with every motion it supports. Hover a tile to replay it, click it to see it large, copy its code or start a section with it.
        </p>
      </div>

      <div className="sticky top-[calc(var(--f-header,4rem)+0.5rem)] z-10 mb-6 flex flex-wrap items-start gap-x-6 gap-y-3 rounded-2xl border border-slate-200 bg-white/95 p-4 backdrop-blur">
        <label className="space-y-1 text-xs font-medium text-slate-700">
          <span className="block">Colours from</span>
          <Select
            value={colorFrom}
            onChange={(e) => {
              setColorFrom(e.target.value);
              setColors(undefined);
            }}
            className="w-48 py-1.5"
          >
            <option value="">Element defaults only</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </label>
        <div className="min-w-64 flex-1">
          <BrandColorPicker brand={pickerBrand} designSystem={colorProject?.designSystem} onChange={(b) => setColors(b.colors)} />
        </div>
        <div className="space-y-1">
          <span className="block text-xs font-medium text-slate-700">Background</span>
          <div className="flex gap-1" role="group" aria-label="Background">
            {(Object.keys(BG) as (keyof typeof BG)[]).map((k) => (
              <button key={k} type="button" aria-pressed={bg === k} onClick={() => setBg(k)} className={cx("rounded border px-2.5 py-1 text-xs capitalize", bg === k ? "border-indigo-600 bg-indigo-50 text-indigo-700" : "border-slate-300 text-slate-700")}>
                {k}
              </button>
            ))}
          </div>
        </div>
        <div className="space-y-1">
          <span className="block text-xs font-medium text-slate-700">Speed</span>
          <div className="flex gap-1" role="group" aria-label="Speed">
            {SPEEDS.map((s) => (
              <button key={s} type="button" aria-pressed={speed === s} onClick={() => setSpeed(s)} className={cx("rounded border px-2.5 py-1 text-xs", speed === s ? "border-indigo-600 bg-indigo-50 text-indigo-700" : "border-slate-300 text-slate-700")}>
                {s}×
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-end gap-2 self-end">
          <Button variant="secondary" className="px-3 py-1.5" onClick={() => setReplay((r) => r + 1)}>
            Replay all
          </Button>
          <Button variant={onlyFavs ? "primary" : "ghost"} className="px-3 py-1.5" aria-pressed={onlyFavs} onClick={() => setOnlyFavs(!onlyFavs)}>
            ★ Favourites{favs.length ? ` (${favs.length})` : ""}
          </Button>
        </div>
      </div>

      <div ref={boardRef} className="space-y-10" key={replay}>
        {!rows.length && <p className="text-slate-600">No favourites yet. Star a tile to keep it here.</p>}
        {rows.map(({ el, motions }) => (
          <section key={el.id} aria-labelledby={`h-${el.id}`} className="space-y-3">
            <div>
              <h2 id={`h-${el.id}`} className="text-xl font-semibold text-slate-900">
                {el.name} <span className="sg-label ml-2 align-middle">{motionsFor(el.id).length - 1} motions</span>
              </h2>
              <p className="max-w-3xl text-sm text-slate-600">{el.description}</p>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {motions.map((m) => {
                const k = favKey(el.id, m.id);
                const fav = favs.includes(k);
                return (
                  <div key={m.id} className="sg-lock group flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white">
                    <button type="button" onClick={() => setOpen({ el, motion: m })} className="block text-left focus-visible:outline-2 focus-visible:outline-indigo-500" aria-label={`Open ${el.name}, motion ${m.letter} ${m.label}`}>
                      <BrandThumb element={el.id} motion={m.id} colors={colors} background={BG[bg]} className="h-56 w-full" />
                    </button>
                    <div className="flex items-start gap-2 p-3">
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-slate-900">
                          <span className="mr-1.5 font-mono text-indigo-600">{m.letter}</span>
                          {m.label}
                        </p>
                        <p className="sg-label mt-0.5">{TRIGGER[m.trigger]}</p>
                      </div>
                      <button type="button" onClick={() => toggleFav(k)} aria-pressed={fav} aria-label={fav ? "Remove from favourites" : "Add to favourites"} className={cx("text-lg leading-none", fav ? "text-amber-500" : "text-slate-400 hover:text-amber-500")}>
                        {fav ? "★" : "☆"}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>

      {open && (
        <Detail
          el={open.el}
          motion={open.motion}
          colors={colors}
          background={BG[bg]}
          fav={favs.includes(favKey(open.el.id, open.motion.id))}
          onFav={() => toggleFav(favKey(open.el.id, open.motion.id))}
          projects={projects.filter((p) => p.designSystem.brandElements?.includes(open.el.id))}
          onClose={() => setOpen(null)}
          onUse={async (project) => {
            const s = newSection(project, `Section with ${open.el.name}`);
            try {
              await store.saveSection(s);
            } catch (e) {
              alert(e instanceof Error ? e.message : String(e));
              return;
            }
            try {
              sessionStorage.setItem(brandStartKey(s.id), JSON.stringify([{ element: open.el.id, motion: open.motion.id }]));
            } catch {
              /* the section still opens, without the pick */
            }
            router.push(`/s/${s.id}`);
          }}
        />
      )}
    </Shell>
  );
}

function Detail({
  el,
  motion,
  colors,
  background,
  fav,
  onFav,
  projects,
  onClose,
  onUse,
}: {
  el: BrandElement;
  motion: BrandMotion;
  colors: BrandRef["colors"];
  background: string;
  fav: boolean;
  onFav: () => void;
  projects: Project[];
  onClose: () => void;
  onUse: (p: Project) => Promise<void>;
}) {
  const [replay, setReplay] = useState(0);
  const [copied, setCopied] = useState(false);
  const [target, setTarget] = useState(projects[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => closeRef.current?.focus(), []);

  const copy = async () => {
    await navigator.clipboard.writeText(snippet(el, motion.id, colors));
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  // Portalled to the body so the page header can't sit on top of it.
  return createPortal(
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="bd-title" className="grid max-h-[92vh] w-full max-w-5xl gap-0 overflow-auto rounded-2xl border border-slate-200 bg-white md:grid-cols-[1fr_320px]" onClick={(e) => e.stopPropagation()}>
        <BrandThumb key={replay} element={el.id} motion={motion.id} colors={colors} background={background} className="h-[60vh] min-h-72 w-full" />
        <div className="flex flex-col gap-4 p-5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="sg-label">{brandElement(el.id)?.name}</p>
              <h2 id="bd-title" className="text-xl font-semibold text-slate-900">
                <span className="mr-1.5 font-mono text-indigo-600">{motion.letter}</span>
                {motion.label}
              </h2>
              <p className="sg-label mt-1">{TRIGGER[motion.trigger]}</p>
            </div>
            <button ref={closeRef} type="button" onClick={onClose} aria-label="Close" className="px-1 text-xl leading-none text-slate-500 hover:text-slate-900">
              ×
            </button>
          </div>
          <p className="text-sm text-slate-700">{motion.description}</p>
          <p className="text-sm text-slate-600">
            <span className="font-medium text-slate-800">Best for: </span>
            {motion.bestFor}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" className="px-3 py-1.5" onClick={() => setReplay((r) => r + 1)}>
              Replay
            </Button>
            <Button variant="secondary" className="px-3 py-1.5" onClick={copy}>
              {copied ? "Copied" : "Copy code"}
            </Button>
            <Button variant="ghost" className="px-3 py-1.5" aria-pressed={fav} onClick={onFav}>
              {fav ? "★ Favourite" : "☆ Favourite"}
            </Button>
          </div>
          <div className="mt-auto space-y-2 border-t border-slate-200 pt-4">
            <p className="text-sm font-medium text-slate-800">Use in a new section</p>
            {projects.length ? (
              <>
                <Select value={target} onChange={(e) => setTarget(e.target.value)} className="py-1.5" aria-label="Project">
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Select>
                <Button
                  className="w-full"
                  disabled={busy}
                  onClick={async () => {
                    const p = projects.find((x) => x.id === target);
                    if (!p) return;
                    setBusy(true);
                    try {
                      await onUse(p);
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Start a section with it
                </Button>
                <p className="text-xs text-slate-500">Opens a new section with this element and motion added to the chat. Describe the section and send.</p>
              </>
            ) : (
              <p className="text-xs text-slate-500">Turn this element on in a project&apos;s Design system settings to use it there.</p>
            )}
          </div>
        </div>
      </div>
    </div>,
    dialogRoot(),
  );
}
