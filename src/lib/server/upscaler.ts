/** Talks to the upscaler service (deploy/vm/upscaler). No AI credit is involved: it runs on our own server. */
const base = () => process.env.UPSCALE_URL?.trim().replace(/\/+$/, "") || null;

const DOWN = "The upscaler isn't answering. Try again in a minute, or ask an admin to check it.";
const OFF = "Upscaling isn't set up on this server. An admin can turn it on.";

export async function upscalerReady(): Promise<boolean> {
  if (!base()) return false;
  try {
    return (await fetch(`${base()}/health`, { cache: "no-store", signal: AbortSignal.timeout(3000) })).ok;
  } catch {
    return false;
  }
}

/** Passes one request on and returns its answer as is: JSON, or the finished image. */
export async function callUpscaler(path: string, init: { method?: string; body?: ArrayBuffer } = {}): Promise<Response> {
  if (!base()) return Response.json({ error: OFF }, { status: 503 });
  let res: Response;
  // The limit is for getting an answer. A large picture may take longer than that to download.
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 60_000);
  try {
    res = await fetch(`${base()}${path}`, { ...init, cache: "no-store", signal: ctl.signal });
  } catch {
    return Response.json({ error: DOWN }, { status: 502 });
  } finally {
    clearTimeout(timer);
  }
  const headers = { "Content-Type": res.headers.get("content-type") ?? "application/json", "Cache-Control": "no-store" };
  return new Response(res.body, { status: res.status, headers });
}

const ID = /^[0-9a-f]{32}$/;

/** Like callUpscaler, for one job. Only well-formed ids reach the service. */
export function callJob(id: string, tail = "", method = "GET"): Promise<Response> | Response {
  if (!ID.test(id)) return Response.json({ error: "Not found." }, { status: 404 });
  return callUpscaler(`/jobs/${id}${tail}`, { method });
}
