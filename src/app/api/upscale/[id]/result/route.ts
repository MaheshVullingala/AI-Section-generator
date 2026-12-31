import { requireMember } from "@/lib/server/auth";
import { callJob } from "@/lib/server/upscaler";

/** The finished image. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return (await requireMember(request, { maker: true })) ?? callJob((await params).id, "/result");
}
