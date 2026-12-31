import { roughTime } from "@/lib/upscale/sizes";
import type { UpscaleState } from "@/lib/upscale/useUpscale";

export function UpscaleProgress({ state }: { state: Extract<UpscaleState, { step: "running" }> }) {
  const { eta, ahead } = state;
  const percent = Math.round(state.progress * 100);
  const left = eta === null ? "" : ` ${roughTime(eta)} left`;
  const text = eta === null ? "Sending the image…" : ahead ? `Waiting for ${ahead === 1 ? "another image" : `${ahead} other images`},${left}` : `Upscaling,${left}`;
  return (
    <div className="min-w-0 flex-1 space-y-1.5">
      <p className="text-sm text-slate-700" role="status">
        {text}
      </p>
      <div role="progressbar" aria-label="Upscaling" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="h-1.5 overflow-hidden rounded-full bg-slate-200">
        <div className="h-full rounded-full bg-indigo-600 transition-[width] duration-500" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}
