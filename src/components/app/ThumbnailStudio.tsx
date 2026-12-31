"use client";
import { createPortal } from "react-dom";
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { authHeaders } from "@/lib/supabase";
import {
  DEFAULT_CROP,
  PRESETS,
  SLIDERS,
  cropRect,
  ratioKey,
  renderThumb,
  sourceStats,
  toBlob,
  type Crop,
  type Format,
  type Grade,
  type Size,
  type Stats,
} from "@/lib/thumbs/grade";
import { vidyardId } from "@/lib/thumbs/vidyard";
import { makeZip } from "@/lib/thumbs/zip";
import { fileStem, uniqueNames } from "@/lib/fileName";
import { Button, Chip, Input, Select, Spinner, cx, dialogRoot } from "../ui";
import { FileNameFields, useNaming } from "./FileNameFields";

interface Item {
  id: string;
  name: string;
  kind: "image" | "video";
  /** Object URL of the uploaded or fetched file. */
  url: string;
  /** What gets cropped: the image, or the frame grabbed from a video. */
  source: HTMLImageElement | HTMLCanvasElement | null;
  w: number;
  h: number;
  stats: Stats | null;
  crops: Record<string, Crop>;
  grade: Grade;
  preset: string;
}

interface SizeOpt extends Size {
  on: boolean;
  builtIn?: boolean;
}

const DEFAULT_SIZES: SizeOpt[] = [
  { w: 850, h: 500, on: true, builtIn: true },
  { w: 510, h: 300, on: true, builtIn: true },
];
const SIZES_KEY = "forma:thumb-sizes";
const START = PRESETS.find((p) => p.id === "enhance")!;
const sizeKey = (s: Size) => `${s.w}x${s.h}`;
const baseName = (name: string) =>
  name
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/[^a-z0-9-_]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase() || "thumbnail";
const EXT: Record<Format, string> = { jpeg: "jpg", png: "png", webp: "webp" };

function download(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error("That file isn't an image this browser can open."));
    img.src = url;
  });
}

/** Thumbnails tab of the Image studio. Video thumbnails: bring in Vidyard thumbnails, video frames or any image; crop, enhance, grade and export at the team's sizes. */
export function ThumbnailStudio() {
  const [items, setItems] = useState<Item[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [sizes, setSizes] = useState<SizeOpt[]>(DEFAULT_SIZES);
  const [customW, setCustomW] = useState("");
  const [customH, setCustomH] = useState("");
  const [ratio, setRatio] = useState<string>(ratioKey(DEFAULT_SIZES[0]));
  const [format, setFormat] = useState<Format>("jpeg");
  const [quality, setQuality] = useState(90);
  const [compare, setCompare] = useState(false);
  const [vidyard, setVidyard] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [adding, setAdding] = useState(false);
  const [framePick, setFramePick] = useState(false);
  const [zoomSize, setZoomSize] = useState<Size | null>(null);
  const { naming, setNaming, products, remember } = useNaming();
  const fileRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(SIZES_KEY) || "null");
      if (Array.isArray(saved) && saved.length) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- restore saved sizes once on mount
        setSizes(saved.filter((s) => s && s.w > 0 && s.h > 0).map((s) => ({ w: Math.round(s.w), h: Math.round(s.h), on: !!s.on, builtIn: !!s.builtIn })));
      }
    } catch {
      /* storage unavailable */
    }
  }, []);
  const saveSizes = (next: SizeOpt[]) => {
    setSizes(next);
    try {
      localStorage.setItem(SIZES_KEY, JSON.stringify(next));
    } catch {
      /* storage unavailable */
    }
  };

  const active = items.find((i) => i.id === activeId) ?? null;
  const onSizes = useMemo(() => sizes.filter((s) => s.on), [sizes]);
  const ratios = useMemo(() => {
    const seen = new Map<string, Size>();
    for (const s of onSizes) if (!seen.has(ratioKey(s))) seen.set(ratioKey(s), s);
    return [...seen.entries()];
  }, [onSizes]);
  const curRatio = ratios.some(([k]) => k === ratio) ? ratio : (ratios[0]?.[0] ?? ratio);

  const patch = useCallback((id: string, p: Partial<Item> | ((it: Item) => Partial<Item>)) => {
    setItems((list) => list.map((it) => (it.id === id ? { ...it, ...(typeof p === "function" ? p(it) : p) } : it)));
  }, []);

  const addFiles = async (files: FileList | File[]) => {
    setError(null);
    const added: Item[] = [];
    for (const f of Array.from(files)) {
      const url = URL.createObjectURL(f);
      const base = { id: crypto.randomUUID(), name: f.name, url, crops: {}, grade: START.grade, preset: START.id };
      if (f.type.startsWith("video/")) {
        added.push({ ...base, kind: "video", source: null, w: 0, h: 0, stats: null });
      } else if (f.type.startsWith("image/")) {
        try {
          const img = await loadImage(url);
          added.push({ ...base, kind: "image", source: img, w: img.naturalWidth, h: img.naturalHeight, stats: sourceStats(img, img.naturalWidth, img.naturalHeight) });
        } catch (e) {
          setError((e as Error).message);
        }
      } else {
        setError(`${f.name} isn't an image or a video.`);
      }
    }
    if (added.length) {
      setItems((l) => [...l, ...added]);
      setActiveId(added[0].id);
      setAdding(false);
    }
  };

  const fetchVidyard = async () => {
    const id = vidyardId(vidyard);
    if (!id) {
      setError("Paste a Vidyard share link, player link, embed code or video ID.");
      return;
    }
    setError(null);
    setBusy("vidyard");
    try {
      const res = await fetch(`/api/vidyard-thumb?id=${encodeURIComponent(id)}`, { headers: await authHeaders() });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? "Couldn't fetch that thumbnail.");
      const blob = await res.blob();
      await addFiles([new File([blob], `vidyard-${id}.jpg`, { type: blob.type || "image/jpeg" })]);
      setVidyard("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const grabFrame = () => {
    const v = videoRef.current;
    if (!v || !active || !v.videoWidth) return;
    const c = document.createElement("canvas");
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext("2d")!.drawImage(v, 0, 0);
    const t = v.currentTime;
    const stamp = `${Math.floor(t / 60)}m${String(Math.floor(t % 60)).padStart(2, "0")}s`;
    patch(active.id, (it) => ({
      source: c,
      w: c.width,
      h: c.height,
      stats: sourceStats(c, c.width, c.height),
      name: it.name.replace(/(@\d+m\d+s)?(\.[a-z0-9]+)?$/i, `@${stamp}$2`),
    }));
    setFramePick(false);
  };

  const stepFrame = (dir: number) => {
    const v = videoRef.current;
    if (!v) return;
    v.pause();
    v.currentTime = Math.min(Math.max(v.currentTime + dir / 30, 0), v.duration || 0);
  };

  const remove = (id: string) => {
    const it = items.find((i) => i.id === id);
    if (it) URL.revokeObjectURL(it.url);
    const rest = items.filter((i) => i.id !== id);
    setItems(rest);
    if (activeId === id) setActiveId(rest[0]?.id ?? null);
  };

  const setGrade = (g: Partial<Grade>, preset = "custom") => active && patch(active.id, (it) => ({ grade: { ...it.grade, ...g }, preset }));
  const applyToAll = () => active && setItems((l) => l.map((it) => ({ ...it, grade: active.grade, preset: active.preset })));
  const crop = active?.crops[curRatio] ?? DEFAULT_CROP;
  const setCrop = (c: Partial<Crop>) => active && patch(active.id, (it) => ({ crops: { ...it.crops, [curRatio]: { ...(it.crops[curRatio] ?? DEFAULT_CROP), ...c } } }));

  /** product-type-size.ext, or the image's own name when no product or type is set. */
  const fileName = (it: Item, s: Size) => `${fileStem(naming, [sizeKey(s)], baseName(it.name))}.${EXT[format]}`;

  const exportItems = async (list: Item[]) => {
    const ready = list.filter((it) => it.source && it.stats);
    if (!ready.length || !onSizes.length) return;
    setBusy("export");
    setError(null);
    try {
      const files: { name: string; blob: Blob }[] = [];
      for (const it of ready) {
        for (const s of onSizes) {
          const c = renderThumb(it.source!, it.w, it.h, s, it.crops[ratioKey(s)] ?? DEFAULT_CROP, it.grade, it.stats!);
          files.push({ name: fileName(it, s), blob: await toBlob(c, format, quality / 100) });
        }
      }
      const names = uniqueNames(files.map((f) => f.name));
      files.forEach((f, i) => (f.name = names[i]));
      if (files.length === 1) download(files[0].blob, files[0].name);
      else download(await makeZip(files), `${fileStem(naming, [], ready.length === 1 ? baseName(ready[0].name) : "thumbnails")}.zip`);
      remember();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const addSize = () => {
    const w = Math.round(Number(customW)),
      h = Math.round(Number(customH));
    if (!(w >= 16 && h >= 16 && w <= 6000 && h <= 6000)) {
      setError("Sizes go from 16 to 6000 pixels.");
      return;
    }
    if (!sizes.some((s) => s.w === w && s.h === h)) saveSizes([...sizes, { w, h, on: true }]);
    setCustomW("");
    setCustomH("");
  };

  const addPanel = (
    <div className="space-y-3">
      <div className="space-y-2">
        <h2 className="text-sm font-semibold text-slate-900">From Vidyard</h2>
        <div className="flex gap-2">
          <Input
            value={vidyard}
            onChange={(e) => setVidyard(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && fetchVidyard()}
            placeholder="Share link or video ID"
            aria-label="Vidyard link or video ID"
          />
          <Button onClick={fetchVidyard} disabled={!vidyard.trim() || busy === "vidyard"} className="shrink-0">
            {busy === "vidyard" ? <Spinner /> : null} Get
          </Button>
        </div>
        <p className="text-xs text-slate-500">Brings in the thumbnail the video uses now. For another moment, upload the video&apos;s MP4 and pick a frame.</p>
      </div>
      <div className="flex flex-col items-center gap-2 rounded-xl border-2 border-dashed border-slate-300 p-4 text-center text-sm">
        <span className="font-semibold text-slate-900">Drop images or videos anywhere here</span>
        <span className="text-xs text-slate-500">JPG, PNG, WebP or MP4. Nothing is uploaded: it all stays in your browser.</span>
        <Button variant="secondary" onClick={() => fileRef.current?.click()}>
          Choose files
        </Button>
      </div>
    </div>
  );
  const showVideo = active?.kind === "video" && (!active.source || framePick);
  const firstSize = onSizes[0];
  const example = active && firstSize ? fileName(active, firstSize) + (onSizes.length > 1 ? `, +${onSizes.length - 1} more` : "") : `${fileStem(naming, ["850x500"], "image")}.${EXT[format]}`;
  const compareProps = {
    onPointerDown: () => setCompare(true),
    onPointerUp: () => setCompare(false),
    onPointerLeave: () => setCompare(false),
    onKeyDown: (e: React.KeyboardEvent) => e.key === " " && setCompare(true),
    onKeyUp: () => setCompare(false),
    "aria-pressed": compare,
  };

  return (
    <div
      className={cx("relative flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[88px_minmax(0,1fr)_344px]", dragOver && "outline-2 -outline-offset-4 outline-dashed outline-indigo-500")}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        addFiles(e.dataTransfer.files);
      }}
    >
      <input
        ref={fileRef}
        type="file"
        accept="image/*,video/*"
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files) addFiles(e.target.files);
          e.target.value = "";
        }}
      />

      {/* Images */}
      <aside aria-label="Images" className={cx("relative flex gap-2 overflow-x-auto border-b border-slate-200 bg-white p-3 lg:flex-col lg:items-center lg:overflow-y-auto lg:overflow-x-visible lg:border-b-0 lg:border-r", !items.length && "max-lg:hidden")}>
        {items.map((it) => (
          <div key={it.id} className="group relative shrink-0">
            <button
              onClick={() => {
                setActiveId(it.id);
                setFramePick(false);
              }}
              aria-current={it.id === activeId}
              title={`${it.name}${it.source ? ` · ${it.w}×${it.h}` : " · pick a frame"}`}
              aria-label={it.name}
              className={cx("block overflow-hidden rounded-lg border-2 transition", it.id === activeId ? "border-[var(--f-hot)]" : "border-transparent hover:border-slate-300")}
            >
              <SourceThumb item={it} />
            </button>
            <button
              onClick={() => remove(it.id)}
              aria-label={`Remove ${it.name}`}
              className="absolute -right-1.5 -top-1.5 hidden h-5 w-5 place-items-center rounded-full bg-slate-900 text-xs leading-none text-white group-hover:grid group-focus-within:grid"
            >
              ×
            </button>
          </div>
        ))}
        {items.length > 0 && (
          <button
            onClick={() => setAdding((a) => !a)}
            aria-expanded={adding}
            aria-label="Add an image, video or Vidyard link"
            title="Add an image, video or Vidyard link"
            className="grid h-14 w-14 shrink-0 place-items-center rounded-lg border-2 border-dashed border-slate-300 text-2xl text-slate-700 hover:border-slate-400"
          >
            +
          </button>
        )}
      </aside>
      {adding && items.length > 0 && (
        <div className="absolute left-3 top-20 z-20 w-[340px] max-w-[calc(100%-1.5rem)] rounded-2xl border border-slate-200 bg-white p-4 shadow-[var(--f-shadow-lg)] lg:left-[96px] lg:top-3">
          <div className="mb-2 flex justify-end">
            <button className="text-sm font-semibold text-slate-600 hover:text-slate-900" onClick={() => setAdding(false)}>
              Close
            </button>
          </div>
          {addPanel}
        </div>
      )}

      {/* Stage */}
      <main className="flex min-h-0 min-w-0 flex-col gap-3 p-4">
        {error && (
          <div role="alert" className="flex items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
            {error}
            <button className="font-semibold" onClick={() => setError(null)}>
              Dismiss
            </button>
          </div>
        )}
        {!active ? (
          <div className="grid flex-1 place-items-center rounded-2xl border border-slate-200 bg-white p-6">
            <div className="w-full max-w-md space-y-4">
              <div className="text-center">
                <p className="font-display text-lg font-bold text-slate-900">Start with an image</p>
                <p className="text-sm text-slate-600">Bring in a Vidyard thumbnail, a frame from a video or any image. Crop it, clean it up and colour grade it, then download it at your thumbnail sizes for AEM.</p>
              </div>
              {addPanel}
            </div>
          </div>
        ) : showVideo ? (
          <div className="flex min-h-0 flex-1 flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-slate-900">Pick a frame</h2>
              <span className="text-xs text-slate-500">Pause on the moment you want, then fine-tune a frame at a time.</span>
            </div>
            <div className="flex min-h-[240px] flex-1 items-center justify-center overflow-hidden rounded-lg bg-black">
              <video ref={videoRef} src={active.url} controls preload="auto" className="max-h-full max-w-full" />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={grabFrame}>Use this frame</Button>
              <Button variant="secondary" onClick={() => stepFrame(-1)} aria-label="Back one frame">
                ‹ Frame
              </Button>
              <Button variant="secondary" onClick={() => stepFrame(1)} aria-label="Forward one frame">
                Frame ›
              </Button>
              {active.source && (
                <Button variant="ghost" onClick={() => setFramePick(false)}>
                  Back to the crop
                </Button>
              )}
            </div>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              {ratios.length > 1 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-medium text-slate-700">Crop for</span>
                  {ratios.map(([k, s]) => (
                    <Chip key={k} active={k === curRatio} onClick={() => setRatio(k)}>
                      {onSizes
                        .filter((o) => ratioKey(o) === k)
                        .map(sizeKey)
                        .join(", ")
                        .replace(/x/g, "×") || sizeKey(s)}
                    </Chip>
                  ))}
                </div>
              ) : (
                <span className="truncate text-sm text-slate-600">
                  {active.name} · {active.w}×{active.h}
                </span>
              )}
              {active.kind === "video" && (
                <Button variant="ghost" onClick={() => setFramePick(true)}>
                  Pick another frame
                </Button>
              )}
              <label className="ml-auto flex w-56 items-center gap-2 text-sm text-slate-700">
                Zoom
                <input
                  type="range"
                  min={100}
                  max={400}
                  value={Math.round(crop.zoom * 100)}
                  onChange={(e) => setCrop({ zoom: Number(e.target.value) / 100 })}
                  className="min-w-0 flex-1 accent-[var(--f-ink)]"
                />
                <span className="w-10 text-right tabular-nums text-slate-500">{Math.round(crop.zoom * 100)}%</span>
              </label>
              <Button variant="secondary" {...compareProps}>
                Hold to see original
              </Button>
            </div>
            <div className="relative min-h-[280px] flex-1">
              {ratios.length ? (
                <CropEditor item={active} ratio={Number(curRatio)} crop={crop} onChange={setCrop} graded={!compare} />
              ) : (
                <p className="grid h-full place-items-center text-sm text-slate-600">Turn on at least one size on the right.</p>
              )}
            </div>
            {onSizes.length > 0 && (
              <section aria-label="Results" className="flex shrink-0 items-end gap-4 overflow-x-auto rounded-2xl border border-slate-200 bg-white px-4 py-3">
                {onSizes.map((s) => (
                  <Output key={sizeKey(s)} item={active} size={s} graded={!compare} fitHeight={110} onOpen={() => setZoomSize(s)} />
                ))}
                <p className="min-w-40 flex-1 self-center text-xs text-slate-500">Every size you turn on shows here and updates as you change it. Click one to see it at actual size.</p>
              </section>
            )}
          </>
        )}
      </main>

      {/* Settings */}
      <aside aria-label="Settings" className="flex min-h-0 flex-col border-t border-slate-200 bg-white lg:border-l lg:border-t-0">
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">Look</h2>
              {items.length > 1 && active && (
                <button className="text-xs font-semibold text-indigo-600 hover:underline" onClick={applyToAll}>
                  Use on all images
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {PRESETS.map((p) => (
                <Chip key={p.id} active={active?.preset === p.id} onClick={() => setGrade(p.grade, p.id)}>
                  {p.label}
                </Chip>
              ))}
            </div>
            <label className="flex items-center gap-2 text-sm text-slate-800">
              <input type="checkbox" checked={!!active?.grade.auto} disabled={!active} onChange={(e) => setGrade({ auto: e.target.checked })} className="accent-[var(--f-ink)]" />
              Auto levels and colour balance
            </label>
            <div className="space-y-1.5">
              {SLIDERS.map((s) => {
                const v = active?.grade[s.key] ?? 0;
                return (
                  <label key={s.key} className="grid grid-cols-[104px_minmax(0,1fr)_32px] items-center gap-2 text-xs text-slate-700" onDoubleClick={() => setGrade({ [s.key]: 0 })}>
                    {s.label}
                    <input
                      type="range"
                      min={s.min}
                      max={100}
                      value={v}
                      disabled={!active}
                      onChange={(e) => setGrade({ [s.key]: Number(e.target.value) })}
                      className="w-full accent-[var(--f-ink)]"
                    />
                    <span className="text-right tabular-nums text-slate-500">{v > 0 && s.min < 0 ? `+${v}` : v}</span>
                  </label>
                );
              })}
            </div>
            <p className="text-xs text-slate-500">Double-click a slider to reset it.</p>
          </section>

          <section className="space-y-2 border-t border-slate-200 pt-4">
            <h2 className="text-sm font-semibold text-slate-900">Sizes</h2>
            <ul className="space-y-1.5">
              {sizes.map((s, i) => (
                <li key={sizeKey(s)} className="flex items-center gap-2 text-sm text-slate-800">
                  <label className="flex flex-1 items-center gap-2">
                    <input type="checkbox" checked={s.on} onChange={() => saveSizes(sizes.map((o, j) => (j === i ? { ...o, on: !o.on } : o)))} className="accent-[var(--f-ink)]" />
                    {s.w} × {s.h}
                  </label>
                  {!s.builtIn && (
                    <button className="text-xs text-slate-500 hover:text-red-600" onClick={() => saveSizes(sizes.filter((_, j) => j !== i))} aria-label={`Remove ${s.w} by ${s.h}`}>
                      Remove
                    </button>
                  )}
                </li>
              ))}
            </ul>
            <div className="flex items-center gap-1.5">
              <Input value={customW} onChange={(e) => setCustomW(e.target.value)} placeholder="Width" inputMode="numeric" aria-label="Custom width" />
              <span className="text-slate-400">×</span>
              <Input value={customH} onChange={(e) => setCustomH(e.target.value)} placeholder="Height" inputMode="numeric" aria-label="Custom height" onKeyDown={(e) => e.key === "Enter" && addSize()} />
              <Button variant="secondary" onClick={addSize} disabled={!customW || !customH}>
                Add
              </Button>
            </div>
          </section>
        </div>

        <section aria-label="Download" className="shrink-0 space-y-3 border-t border-slate-200 p-4">
          <FileNameFields naming={naming} setNaming={setNaming} products={products} example={example} />
          <div className="flex gap-2">
            <Select value={format} onChange={(e) => setFormat(e.target.value as Format)} aria-label="Format">
              <option value="jpeg">JPG</option>
              <option value="webp">WebP</option>
              <option value="png">PNG</option>
            </Select>
            {format !== "png" && (
              <Select value={quality} onChange={(e) => setQuality(Number(e.target.value))} aria-label="Quality">
                {[100, 95, 90, 85, 80, 70].map((q) => (
                  <option key={q} value={q}>
                    Quality {q}
                  </option>
                ))}
              </Select>
            )}
          </div>
          <div className="flex gap-2">
            <Button className="flex-1" onClick={() => active && exportItems([active])} disabled={!active?.source || !onSizes.length || busy === "export"}>
              {busy === "export" ? <Spinner /> : null}
              {onSizes.length > 1 ? `Download ${onSizes.length} sizes` : "Download"}
            </Button>
            {items.filter((i) => i.source).length > 1 && (
              <Button variant="secondary" onClick={() => exportItems(items)} disabled={!onSizes.length || busy === "export"}>
                All (zip)
              </Button>
            )}
          </div>
        </section>
      </aside>

      {zoomSize && active && createPortal(
        <div role="dialog" aria-modal="true" aria-label={`${zoomSize.w} by ${zoomSize.h} at actual size`} className="fixed inset-0 z-50 grid place-items-center bg-slate-950/70 p-6" onClick={() => setZoomSize(null)} onKeyDown={(e) => e.key === "Escape" && setZoomSize(null)}>
          <div className="max-h-full max-w-full space-y-3 overflow-auto rounded-2xl bg-white p-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between gap-4">
              <span className="text-sm font-semibold text-slate-900">Actual size</span>
              <div className="flex gap-2">
                <Button variant="secondary" {...compareProps}>
                  Hold to see original
                </Button>
                <Button variant="secondary" onClick={() => setZoomSize(null)} autoFocus>
                  Close
                </Button>
              </div>
            </div>
            <Output item={active} size={zoomSize} graded={!compare} />
          </div>
        </div>,
        dialogRoot(),
      )}
    </div>
  );
}

function SourceThumb({ item }: { item: Item }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c || !item.source) return;
    const ctx = c.getContext("2d")!;
    const s = Math.max(c.width / item.w, c.height / item.h);
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.drawImage(item.source, (c.width - item.w * s) / 2, (c.height - item.h * s) / 2, item.w * s, item.h * s);
  }, [item.source, item.w, item.h]);
  return item.source ? (
    <canvas ref={ref} width={112} height={112} className="block h-14 w-14 bg-slate-100" />
  ) : (
    <span className="grid h-14 w-14 place-items-center bg-slate-900 text-[10px] font-bold text-white">VIDEO</span>
  );
}

/**
 * The whole source, fitted to the space it has, with the crop box over it; drag the box
 * to move it. Shown with the current look applied, so this is the live result.
 */
function CropEditor({ item, ratio, crop, onChange, graded }: { item: Item; ratio: number; crop: Crop; onChange: (c: Partial<Crop>) => void; graded: boolean }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const ref = useRef<HTMLCanvasElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; cx: number; cy: number } | null>(null);
  const [avail, setAvail] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setAvail({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const fit = avail.w && avail.h ? Math.min(avail.w / item.w, avail.h / item.h) : 0;
  const dw = Math.max(1, Math.floor(item.w * fit));
  const dh = Math.max(1, Math.floor(item.h * fit));
  useEffect(() => {
    const c = ref.current;
    if (!c || !item.source || !item.stats || !fit) return;
    const raf = requestAnimationFrame(() => {
      // Draw at screen resolution, capped so dragging a slider stays smooth.
      const s = Math.min(1, (Math.min(2, window.devicePixelRatio || 1) * dw) / item.w, 1600 / item.w);
      const size = { w: Math.max(1, Math.round(item.w * s)), h: Math.max(1, Math.round(item.h * s)) };
      const out = renderThumb(item.source!, item.w, item.h, size, DEFAULT_CROP, item.grade, item.stats!, graded);
      c.width = out.width;
      c.height = out.height;
      c.getContext("2d")!.drawImage(out, 0, 0);
    });
    return () => cancelAnimationFrame(raf);
  }, [item.source, item.stats, item.w, item.h, item.grade, graded, dw, fit]);
  const r = cropRect(item.w, item.h, ratio, crop);

  const onDown = (e: ReactPointerEvent) => {
    (e.target as Element).setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, cx: (r.x + r.w / 2) / item.w, cy: (r.y + r.h / 2) / item.h };
  };
  const onMove = (e: ReactPointerEvent) => {
    const d = drag.current;
    const box = boxRef.current?.getBoundingClientRect();
    if (!d || !box) return;
    onChange({ cx: d.cx + (e.clientX - d.x) / box.width, cy: d.cy + (e.clientY - d.y) / box.height });
  };
  const onKey = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 0.05 : 0.01;
    const cx = (r.x + r.w / 2) / item.w,
      cy = (r.y + r.h / 2) / item.h;
    const m: Record<string, Partial<Crop>> = { ArrowLeft: { cx: cx - step }, ArrowRight: { cx: cx + step }, ArrowUp: { cy: cy - step }, ArrowDown: { cy: cy + step } };
    if (m[e.key]) {
      e.preventDefault();
      onChange(m[e.key]);
    }
  };

  return (
    <div ref={wrapRef} className="absolute inset-0 grid place-items-center">
      {fit > 0 && (
        <div ref={boxRef} className="relative overflow-hidden rounded-lg bg-slate-100 shadow-[var(--f-shadow)] select-none" style={{ width: dw, height: dh }}>
          <canvas ref={ref} className="block h-full w-full" />
          <div
            role="slider"
            tabIndex={0}
            aria-label="Crop area. Drag or use the arrow keys to move it."
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(((r.x + r.w / 2) / item.w) * 100)}
            aria-valuetext={`${Math.round(r.w)} by ${Math.round(r.h)} pixels from the source`}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={() => (drag.current = null)}
            onKeyDown={onKey}
            className="absolute cursor-move touch-none outline-none ring-2 ring-white focus-visible:ring-indigo-400"
            style={{
              left: `${(r.x / item.w) * 100}%`,
              top: `${(r.y / item.h) * 100}%`,
              width: `${(r.w / item.w) * 100}%`,
              height: `${(r.h / item.h) * 100}%`,
              boxShadow: "0 0 0 9999px rgba(8, 15, 25, 0.55)",
            }}
          >
            <span className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
              {Array.from({ length: 9 }).map((_, i) => (
                <span key={i} className="border border-white/25" />
              ))}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * One output size, rendered exactly as it will download. With `fitHeight` it is shown
 * scaled down to that height (the strip under the stage) and opens at actual size on click.
 */
function Output({ item, size, graded, fitHeight, onOpen }: { item: Item; size: Size; graded: boolean; fitHeight?: number; onOpen?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const crop = item.crops[ratioKey(size)] ?? DEFAULT_CROP;
  const rect = item.source ? cropRect(item.w, item.h, size.w / size.h, crop) : null;
  const upscale = rect ? size.w / rect.w : 1;
  const shownW = fitHeight ? Math.round((size.w / size.h) * Math.min(fitHeight, size.h)) : size.w;
  useEffect(() => {
    if (!item.source || !item.stats || !ref.current) return;
    const host = ref.current;
    const raf = requestAnimationFrame(() => {
      const c = renderThumb(item.source!, item.w, item.h, size, crop, item.grade, item.stats!, graded);
      c.className = "block h-auto max-w-full rounded-md shadow-sm ring-1 ring-black/10";
      c.style.width = `${shownW}px`;
      c.setAttribute("role", "img");
      c.setAttribute("aria-label", `${size.w} by ${size.h} thumbnail${graded ? "" : ", original colours"}`);
      host.replaceChildren(c);
    });
    return () => cancelAnimationFrame(raf);
  }, [item.source, item.stats, item.w, item.h, size, crop, item.grade, graded, shownW]);
  const soft =
    upscale > 1.05 ? (
      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-800" title="Zoom out or use a bigger source to keep it sharp.">
        {fitHeight ? `Soft: enlarged ${Math.round(upscale * 100)}%` : `Enlarged ${Math.round(upscale * 100)}% from ${Math.round(rect!.w)}px wide, so it may look soft. Zoom out or use a bigger source.`}
      </span>
    ) : null;
  return (
    <figure className="shrink-0 space-y-1.5">
      <figcaption className="flex flex-wrap items-center gap-2 text-xs text-slate-500" style={fitHeight ? { maxWidth: Math.max(shownW, 160) } : undefined}>
        <span className="font-semibold text-slate-800">
          {size.w} × {size.h}
        </span>
        {soft}
      </figcaption>
      {onOpen ? (
        <button type="button" onClick={onOpen} aria-label={`See ${size.w} by ${size.h} at actual size`} className="block cursor-zoom-in rounded-md focus-visible:outline-2 focus-visible:outline-indigo-500">
          <div ref={ref} style={{ width: shownW, height: fitHeight ? Math.min(fitHeight, size.h) : undefined }} />
        </button>
      ) : (
        <div ref={ref} className="min-h-10" />
      )}
    </figure>
  );
}
