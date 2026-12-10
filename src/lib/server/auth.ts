import { createClient } from "@supabase/supabase-js";

/**
 * When Supabase is configured, API routes only serve signed-in members (people whose
 * email matches section_gen.allowed_emails). Claude routes also need the admin role
 * (section_gen.user_roles), since only admins design with Claude. Returns an error Response, or null if allowed.
 */
export async function requireMember(request: Request, opts: { admin?: boolean } = {}): Promise<Response | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  // The anon key works too (older Supabase projects and content-intake use that name).
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) {
    // Local-only mode is for development. A production server without sign-in would
    // let anyone with the URL spend Claude credits, so refuse unless explicitly allowed.
    if (process.env.NODE_ENV === "production" && process.env.ALLOW_NO_AUTH !== "true") {
      return Response.json(
        { error: "Sign-in isn't configured on this server. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, then redeploy." },
        { status: 503 },
      );
    }
    return null;
  }
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return Response.json({ error: "Please sign in." }, { status: 401 });
  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: user, error } = await client.auth.getUser(token);
  if (error || !user.user) return Response.json({ error: "Your session has expired. Please sign in again." }, { status: 401 });
  const { data: member } = await client.schema("section_gen").rpc("is_member");
  if (member !== true) return Response.json({ error: "Your account doesn't have access to Ideaforge." }, { status: 403 });
  if (opts.admin) {
    const { data: admin } = await client.schema("section_gen").rpc("is_admin");
    if (admin !== true) return Response.json({ error: "Only admins can design with Claude. Pick an approved template instead." }, { status: 403 });
  }
  return null;
}
