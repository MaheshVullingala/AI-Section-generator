"use client";
import { useState } from "react";
import { suggestScale, type Size } from "@/lib/upscale/sizes";
import { useUpscale, useUpscaleAvailable } from "@/lib/upscale/useUpscale";
import { Button } from "../ui";
import { BeforeAfter } from "./BeforeAfter";
import { UpscaleProgress } from "./UpscaleProgress";

/**
 * Offers to upscale an image that is too small to fill a section. Shows nothing when it's large
 * enough or this server can't upscale. Give it a key per image, so a new image starts over.
 */
export function UpscaleOffer({ size, preview, getImage, onUse, disabled }: { size: Size; preview: string; getImage: () => Promise<Blob>; onUse: (image: Blob) => void; disabled: boolean }) {
  const scale = suggestScale(size);
  const available = useUpscaleAvailable(scale !== null);
  const { state, start, reset } = useUpscale();
  const [dismissed, setDismissed] = useState(false);
  const [problem, setProblem] = useState("");
  if (!scale || !available || dismissed) return null;

  const begin = async () => {
    setProblem("");
    try {
      await start(await getImage(), scale);
    } catch {
      setProblem("The image couldn't be opened. Upload it again to upscale it.");
    }
  };
  const keep = () => {
    reset();
    setDismissed(true);
  };
  const error = problem || (state.step === "error" ? state.message : "");

  return (
    <section aria-label="Upscale this image" className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
      {state.step === "done" && <BeforeAfter before={preview} after={state.url} width={size.w} height={size.h} />}
      <div className="flex flex-wrap items-center gap-3">
        {state.step === "running" ? (
          <UpscaleProgress state={state} />
        ) : (
          <p className="min-w-0 flex-1 text-sm text-amber-900" role={error ? "alert" : undefined}>
            {error ||
              (state.step === "done"
                ? "Check small text and logos, then choose which one to use."
                : `This image is small (${size.w} x ${size.h}), so it may look soft in a wide section. Imagio can make it ${scale}x larger and sharper while you keep working. No AI credit used.`)}
          </p>
        )}
        {state.step === "done" ? (
          <Button onClick={() => onUse(state.blob)} disabled={disabled}>
            Use sharper image
          </Button>
        ) : (
          state.step !== "running" && <Button onClick={begin}>{error ? "Try again" : `Upscale ${scale}x`}</Button>
        )}
        <Button variant="ghost" onClick={keep}>
          {state.step === "running" ? "Cancel" : "Keep original"}
        </Button>
      </div>
    </section>
  );
}
