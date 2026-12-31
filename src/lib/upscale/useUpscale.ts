"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { authHeaders } from "../supabase";
import { whileBusy } from "../unsaved";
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

/** Tries again for about 2 minutes after a network drop, which shouldn't lose minutes of work. A clear "no" from the server ends it. */
async function patiently<T>(work: () => Promise<T>, live: () => boolean, tries = 40): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await work();
    } catch (e) {
      const status = (e as { status?: number }).status;
      if ((status && status < 500) || i >= tries || !live()) throw e;
      await new Promise((r) => setTimeout(r, POLL_MS));
    }
  }
}

const discard = (id: string) => void call(`/${id}`, { method: "DELETE", keepalive: true }).catch(() => {});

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
  const mounted = useRef(false);
  const madeUrl = useRef("");

  const stop = useCallback(() => {
    const r = run.current;
    run.current = null;
    if (madeUrl.current) URL.revokeObjectURL(madeUrl.current);
    madeUrl.current = "";
    if (!r) return;
    r.live = false;
    if (r.id) discard(r.id);
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      stop();
      // Next only hides recent pages, so a return must not show a job that was stopped.
      setState({ step: "idle" });
    };
  }, [stop]);

  const reset = useCallback(() => {
    stop();
    setState({ step: "idle" });
  }, [stop]);

  const work = useCallback(
    async (getImage: () => Blob | Promise<Blob>, scale: Scale) => {
      if (!mounted.current) return;
      stop();
      const me = { id: "", live: true };
      run.current = me;
      setState({ step: "running", progress: 0, eta: null, ahead: 0 });
      try {
        const image = await getImage();
        if (!me.live) return;
        let job = (await (await call(`?scale=${scale}`, { method: "POST", body: image })).json()) as JobStatus;
        me.id = job.id;
        // Stopped while the image was still being sent.
        if (!me.live) return discard(job.id);
        while (job.status !== "done") {
          if (job.status === "failed") throw new Error("The image couldn't be upscaled. Try again, or try another image.");
          setState({ step: "running", progress: job.progress, eta: job.eta, ahead: job.ahead });
          await new Promise((r) => setTimeout(r, POLL_MS));
          if (!me.live) return;
          job = await patiently(async () => (await call(`/${me.id}`)).json() as Promise<JobStatus>, () => me.live);
          if (!me.live) return;
        }
        const blob = await patiently(async () => (await call(`/${me.id}/result`)).blob(), () => me.live);
        if (!me.live) return;
        madeUrl.current = URL.createObjectURL(blob);
        setState({ step: "done", blob, url: madeUrl.current });
      } catch (e) {
        if (!me.live) return;
        if (me.id) discard(me.id);
        setState({ step: "error", message: e instanceof TypeError ? LOST : (e as Error).message });
      }
    },
    [stop],
  );
  /** Counts as work in progress, so sitting idle meanwhile doesn't sign the person out. */
  const start = useCallback((getImage: () => Blob | Promise<Blob>, scale: Scale) => whileBusy(work(getImage, scale)), [work]);

  return { state, start, reset };
}
