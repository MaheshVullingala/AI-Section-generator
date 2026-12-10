import { requireMember } from "@/lib/server/auth";
import { VIDYARD_ID } from "@/lib/thumbs/vidyard";

const MAX_BYTES = 15 * 1024 * 1024;

/**
 * Fetches a Vidyard video's public thumbnail (play.vidyard.com/<id>.jpg) for the thumbnail
 * tool. Going through the server lets the browser edit and export it (Vidyard's images
 * would otherwise taint the canvas). Only Vidyard's fixed host is ever requested.
 */
export async function GET(request: Request) {
  const denied = await requireMember(request);
  if (denied) return denied;
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!VIDYARD_ID.test(id)) return Response.json({ error: "That doesn't look like a Vidyard video ID." }, { status: 400 });
  let res: Response;
  try {
    res = await fetch(`https://play.vidyard.com/${id}.jpg`, { redirect: "follow", cache: "no-store" });
  } catch {
    return Response.json({ error: "Couldn't reach Vidyard. Try again, or download the thumbnail and upload it." }, { status: 502 });
  }
  const type = res.headers.get("content-type") ?? "";
  if (!res.ok || !type.startsWith("image/")) {
    return Response.json({ error: res.status === 404 ? "Vidyard has no video with that ID." : "Vidyard didn't return an image for that video. It may be private." }, { status: 404 });
  }
  const buf = await res.arrayBuffer();
  if (buf.byteLength > MAX_BYTES) return Response.json({ error: "That thumbnail is too large." }, { status: 413 });
  return new Response(buf, { headers: { "Content-Type": type, "Cache-Control": "private, max-age=300" } });
}
