import { requireMember } from "@/lib/server/auth";
import { callJob } from "@/lib/server/upscaler";

type Context = { params: Promise<{ id: string }> };

/** How far along an upscale is. */
export async function GET(request: Request, { params }: Context) {
  return (await requireMember(request, { maker: true })) ?? callJob((await params).id);
}

/** Stops an upscale. */
export async function DELETE(request: Request, { params }: Context) {
  return (await requireMember(request, { maker: true })) ?? callJob((await params).id, "", "DELETE");
}
