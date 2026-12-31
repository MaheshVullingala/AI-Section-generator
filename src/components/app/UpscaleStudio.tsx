"use client";
import { useRef, useState } from "react";
import { fileStem } from "@/lib/fileName";
import { MAX_UPLOAD_BYTES, suggestScale, tooLarge, type Scale, type Size } from "@/lib/upscale/sizes";
import { useUpscale, useUpscaleAvailable } from "@/lib/upscale/useUpscale";
import { useUnsaved } from "@/lib/unsaved";
import { Button, Card, Spinner, cx } from "../ui";
import { useRole } from "./AuthGate";
import { BeforeAfter } from "./BeforeAfter";
import { FileNameFields, useNaming } from "./FileNameFields";
import { UpscaleProgress } from "./UpscaleProgress";

interface Picture {
  file: File;
  url: string;
  size: Size;
}

/** Makes a small picture 2x or 4x larger and sharper, on Imagio's own server (no AI credit). */
export function UpscaleStudio() {
  const { isMaker } = useRole();
  const available = useUpscaleAvailable(isMaker);
  const { state, start, reset } = useUpscale();
  const [picture, setPicture] = useState<Picture | null>(null);
  const [scale, setScale] = useState<Scale>(2);
  const [error, setError] = useState("");
  const [downloaded, setDownloaded] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const { naming, setNaming, products, remember } = useNaming();

  useUnsaved(state.step === "done" && !downloaded);

  if (!isMaker || available === false)
    return (
      <Card className="m-4 grid min-h-60 place-items-center text-center">
        <p className="max-w-md text-sm text-slate-600">
          {isMaker
            ? "Upscaling isn't running on this server. An admin can turn it on by following “Image upscaling” in the setup guide."
            : "Images are upscaled by the design team. Ask a designer or admin to upscale one for you."}
        </p>
      </Card>
    );

  const add = async (file?: File) => {
    if (!file) return;
    setError("");
    if (!/^image\/(jpeg|png|webp|gif)$/.test(file.type)) return setError("Use a JPG, PNG, WebP or GIF image.");
    if (file.size > MAX_UPLOAD_BYTES) return setError("That file is over 8 MB. Images this size rarely need upscaling.");
    let size: Size;
    try {
      const bitmap = await createImageBitmap(file);
      size = { w: bitmap.width, h: bitmap.height };
      bitmap.close();
    } catch {
      return setError("That file isn't an image this browser can open.");
    }
    if (tooLarge(size)) return setError(`This image is already large (${size.w} x ${size.h}). Upscaling takes images up to 2 megapixels, such as 1600 x 1200.`);
    reset();
    if (picture) URL.revokeObjectURL(picture.url);
    setScale(suggestScale(size) ?? 2);
    setPicture({ file, url: URL.createObjectURL(file), size });
  };

  const running = state.step === "running";
  const done = state.step === "done" ? state : null;
  const out = picture && { w: picture.size.w * scale, h: picture.size.h * scale };
  const ext = done?.blob.type === "image/png" ? "png" : "jpg";
  const name = out ? `${fileStem(naming, [`${out.w}x${out.h}`], picture.file.name.replace(/\.[a-z0-9]+$/i, ""))}.${ext}` : "";
  const message = error || (state.step === "error" ? state.message : "");

  return (
    <div className="flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_384px]">
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        className="hidden"
        aria-label="Image to upscale"
        onChange={(e) => {
          void add(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <main className={cx("flex min-h-0 min-w-0 flex-col gap-3 overflow-auto p-4", !picture && "lg:col-span-2")}>
        {message && (
          <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
            {message}
          </p>
        )}
        {!picture ? (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              void add(e.dataTransfer.files?.[0]);
            }}
            className="flex min-h-[320px] w-full flex-1 flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 bg-white p-8 text-center transition hover:border-indigo-500"
          >
            <span className="font-display text-lg font-bold text-slate-900">Drop an image here, or click to choose one</span>
            <span className="max-w-md text-sm text-slate-600">Makes a small or soft picture 2 or 4 times larger, with sharper edges and detail. PNG, JPG, WebP or GIF, up to 2 megapixels. Doesn&apos;t use AI credit.</span>
          </button>
        ) : (
          <div className="grid flex-1 place-items-center rounded-2xl border border-slate-200 bg-white p-4">
            {done ? (
              <BeforeAfter before={picture.url} after={done.url} width={picture.size.w} height={picture.size.h} />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={picture.url} alt={`Your image: ${picture.file.name}`} className="max-h-[60vh] max-w-full rounded-xl object-contain" />
            )}
          </div>
        )}
      </main>
      {picture && out && (
        <aside aria-label="Upscale settings" className="space-y-5 overflow-auto border-t border-slate-200 bg-white p-4 lg:border-l lg:border-t-0">
          <fieldset disabled={running} className="space-y-2">
            <legend className="text-sm font-medium text-slate-800">Make it</legend>
            <div className="grid grid-cols-2 gap-2">
              {([2, 4] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={scale === s}
                  onClick={() => {
                    if (s === scale) return;
                    reset();
                    setScale(s);
                  }}
                  className={cx(
                    "rounded-lg border px-3 py-2 text-left text-sm transition disabled:opacity-60",
                    scale === s ? "border-indigo-600 bg-indigo-50 text-slate-900" : "border-slate-300 bg-white text-slate-700 hover:border-slate-400",
                  )}
                >
                  <span className="block font-semibold">{s}x larger</span>
                  <span className="tabular-nums text-xs text-slate-600">
                    {picture.size.w * s} x {picture.size.h * s}
                  </span>
                </button>
              ))}
            </div>
            <p className="text-xs text-slate-500">
              Your image is {picture.size.w} x {picture.size.h}. Small text and logos can come out changed, so check them before you use the result.
            </p>
          </fieldset>
          {state.step === "running" ? (
            <div className="space-y-3">
              <UpscaleProgress state={state} />
              <p className="text-xs text-slate-500">Keep this page open until it&apos;s done.</p>
              <Button variant="secondary" onClick={reset}>
                Cancel
              </Button>
            </div>
          ) : done ? (
            <div className="space-y-3">
              <FileNameFields naming={naming} setNaming={setNaming} products={products} example={name} />
              <a
                href={done.url}
                download={name}
                onClick={() => {
                  remember();
                  setDownloaded(true);
                }}
                className="inline-flex rounded-lg bg-[var(--f-ink)] px-3.5 py-2 text-sm font-semibold text-[var(--f-on-ink)] hover:opacity-90"
              >
                Download
              </a>
            </div>
          ) : (
            <Button onClick={() => {
                setDownloaded(false);
                void start(() => picture.file, scale);
              }} disabled={!available}>
              {available === null && <Spinner />}
              Upscale
            </Button>
          )}
          {!running && (
            <Button variant="ghost" onClick={() => inputRef.current?.click()}>
              Choose another image
            </Button>
          )}
        </aside>
      )}
    </div>
  );
}
