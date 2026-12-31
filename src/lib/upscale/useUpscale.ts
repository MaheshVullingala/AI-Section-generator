"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { authHeaders } from "../supabase";
import type { Scale } from "./sizes";

interface JobStatus {
  id: string;
  status: "waiting" | "working" | "done" | "failed";
  progress: number;
  eta: number;
  ahead: number;
}

export type UpscaleState =
  | { step: "idle" }
  | { step: "running"; progress: number; eta: number | null; ahead: number }
  | { step: "done"; blob: Blob; url: string }
  | { step: "error"; message: string };

const POLL_MS = 3000;
const LOST = "The connection to Imagio was lost. Try again.";

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(`/api/upscale${path}`, { ...init, headers: await authHeaders() });
  if (res.ok) return res;
  const data = await res.json().catch(() => ({}));
  throw Object.assign(new Error(typeof data.error === "string" ? data.error : "The image couldn't be upscaled. Try again."), { status: res.status });
}

/** Whether this server can upscale: null while checking. */
export function useUpscaleAvailable(enabled = true): boolean | null {
  const [available, setAvailable] = useState<boolean | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    call("")
      .then((r) => r.json())
      .then((d) => live && setAvailable(d.available === true))
      .catch(() => live && setAvailable(false));
    return () => {
      live = false;
    };
  }, [enabled]);
  return available;
}

/** Runs one upscale at a time. The work happens on the server, so the page stays usable; leaving the page stops it. */
export function useUpscale() {
  const [state, setState] = useState<UpscaleState>({ step: "idle" });
  const run = useRef<{ id: string; live: boolean } | null>(null);
  const madeUrl = useRef("");

  const stop = useCallback(() => {
    const r = run.current;
    run.current = null;
    if (madeUrl.current) URL.revokeObjectURL(madeUrl.current);
    madeUrl.current = "";
    if (!r) return;
    r.live = false;
    if (r.id) void call(`/${r.id}`, { method: "DELETE", keepalive: true }).catch(() => {});
  }, []);

  useEffect(() => stop, [stop]);

  const reset = useCallback(() => {
    stop();
    setState({ step: "idle" });
  }, [stop]);

  const start = useCallback(
    async (image: Blob, scale: Scale) => {
      stop();
      const me = { id: "", live: true };
      run.current = me;
      setState({ step: "running", progress: 0, eta: null, ahead: 0 });
      try {
        let job = (await (await call(`?scale=${scale}`, { method: "POST", body: image })).json()) as JobStatus;
        me.id = job.id;
        // Stopped while the image was still being sent.
        if (!me.live) return void call(`/${job.id}`, { method: "DELETE" }).catch(() => {});
        let misses = 0;
        while (job.status !== "done") {
          if (job.status === "failed") throw new Error("The image couldn't be upscaled. Try again, or try another image.");
          setState({ step: "running", progress: job.progress, eta: job.eta, ahead: job.ahead });
          await new Promise((r) => setTimeout(r, POLL_MS));
          if (!me.live) return;
          try {
            job = (await (await call(`/${me.id}`)).json()) as JobStatus;
            misses = 0;
          } catch (e) {
            // A short network drop shouldn't lose minutes of work; a clear "no" from the server ends it.
            const status = (e as { status?: number }).status;
            if ((status && status < 500) || ++misses >= 5) throw e;
          }
          if (!me.live) return;
        }
        const blob = await (await call(`/${me.id}/result`)).blob();
        if (!me.live) return;
        madeUrl.current = URL.createObjectURL(blob);
        setState({ step: "done", blob, url: madeUrl.current });
      } catch (e) {
        if (!me.live) return;
        setState({ step: "error", message: e instanceof TypeError ? LOST : (e as Error).message });
      }
    },
    [stop],
  );

  return { state, start, reset };
}
