import { requireMember } from "@/lib/server/auth";
import { callUpscaler, upscalerReady } from "@/lib/server/upscaler";
import { MAX_UPLOAD_BYTES } from "@/lib/upscale/sizes";

/** Is upscaling available on this server? */
export async function GET(request: Request) {
  const denied = await requireMember(request, { maker: true });
  return denied ?? Response.json({ available: await upscalerReady() });
}

/** Starts an upscale: the body is the image file, ?scale= is 2 or 4. Answers at once with the job. */
export async function POST(request: Request) {
  const denied = await requireMember(request, { maker: true });
  if (denied) return denied;
  const scale = new URL(request.url).searchParams.get("scale");
  if (scale !== "2" && scale !== "4") return Response.json({ error: "Pick 2x or 4x." }, { status: 400 });
  const tooBig = () => Response.json({ error: "That file is too large to upscale." }, { status: 413 });
  if (Number(request.headers.get("content-length")) > MAX_UPLOAD_BYTES) return tooBig();
  const body = await request.arrayBuffer();
  if (body.byteLength > MAX_UPLOAD_BYTES) return tooBig();
  return callUpscaler(`/jobs?scale=${scale}`, { method: "POST", body });
}
