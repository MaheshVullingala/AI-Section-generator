import { randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { authorize } from "@/lib/server/auth";
import { hashCode, isEmail, newCode, NO_SERVICE_KEY, serviceClient } from "@/lib/server/admin";

/**
 * Admin page: access requests and members. Admins only. Uses the service role key because
 * creating accounts and setup codes can't be done with a signed-in user's rights.
 */
type Body = { action: "approve" | "decline" | "add" | "reset" | "remove" | "role"; id?: number; email?: string; role?: string };

const fail = (error: string, status = 400) => Response.json({ error }, { status });

async function admin(request: Request) {
  const auth = await authorize(request, { admin: true });
  if ("denied" in auth) return { denied: auth.denied };
  const db = serviceClient();
  if (!db) return { denied: fail(NO_SERVICE_KEY, 503) };
  return { db, me: auth.member?.email.toLowerCase() ?? "" };
}

export async function GET(request: Request) {
  const a = await admin(request);
  if ("denied" in a) return a.denied;
  const sg = a.db.schema("section_gen");
  const [requests, allowed, roles, codes, settings] = await Promise.all([
    sg.from("access_requests").select("*").order("created_at", { ascending: false }).limit(100),
    sg.from("allowed_emails").select("pattern, created_at").order("pattern"),
    sg.from("user_roles").select("email, role"),
    sg.from("setup_codes").select("email, expires_at, attempts"),
    sg.from("app_settings").select("allowed_domains, code_valid_days").single(),
  ]);
  const err = requests.error ?? allowed.error ?? roles.error ?? codes.error;
  if (err) return fail(`Couldn't load access data: ${err.message}. Is the Imagio schema migration applied?`, 500);
  return Response.json({ requests: requests.data, allowed: allowed.data, roles: roles.data, codes: codes.data, settings: settings.data });
}

/** Creates the account if needed (unusable random password until the code is used). */
async function ensureAccount(db: SupabaseClient, email: string): Promise<string | null> {
  const { error } = await db.auth.admin.createUser({ email, email_confirm: true, password: randomBytes(24).toString("base64url") });
  if (error && !/already|exists|registered/i.test(error.message)) return error.message;
  return null;
}

async function issueCode(db: SupabaseClient, email: string, by: string): Promise<{ code: string; expires_at: string } | { error: string }> {
  const { data: s } = await db.schema("section_gen").from("app_settings").select("code_valid_days").single();
  const days = s?.code_valid_days ?? 7;
  const code = newCode();
  const expires_at = new Date(Date.now() + days * 86_400_000).toISOString();
  const { error } = await db
    .schema("section_gen")
    .from("setup_codes")
    .upsert({ email, code_hash: hashCode(email, code, process.env.SUPABASE_SERVICE_ROLE_KEY!), expires_at, attempts: 0, created_by: by, created_at: new Date().toISOString() });
  return error ? { error: error.message } : { code, expires_at };
}

async function grantAccess(db: SupabaseClient, email: string, by: string) {
  const sg = db.schema("section_gen");
  const accountError = await ensureAccount(db, email);
  if (accountError) return { error: `Couldn't create the account: ${accountError}` };
  const a = await sg.from("allowed_emails").upsert({ pattern: email }, { onConflict: "pattern", ignoreDuplicates: true });
  if (a.error) return { error: a.error.message };
  const r = await sg.from("user_roles").upsert({ email, role: "user" }, { onConflict: "email", ignoreDuplicates: true });
  if (r.error) return { error: r.error.message };
  return issueCode(db, email, by);
}

export async function POST(request: Request) {
  const a = await admin(request);
  if ("denied" in a) return a.denied;
  const { db, me } = a;
  const sg = db.schema("section_gen");
  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return fail("Invalid request.");
  }
  const email = (body.email ?? "").trim().toLowerCase();

  switch (body.action) {
    case "approve":
    case "decline": {
      if (typeof body.id !== "number") return fail("Missing request id.");
      const { data: req } = await sg.from("access_requests").select("*").eq("id", body.id).single();
      if (!req || req.status !== "pending") return fail("That request was already handled.", 409);
      const decided = { decided_by: me, decided_at: new Date().toISOString() };
      if (body.action === "decline") {
        const { error } = await sg.from("access_requests").update({ status: "declined", ...decided }).eq("id", body.id);
        return error ? fail(error.message, 500) : Response.json({ ok: true });
      }
      const res = await grantAccess(db, req.email, me);
      if ("error" in res) return fail(res.error, 500);
      await sg.from("access_requests").update({ status: "approved", ...decided }).eq("id", body.id);
      return Response.json({ email: req.email, ...res });
    }
    case "add": {
      if (!isEmail(email)) return fail("Enter a valid email address.");
      const res = await grantAccess(db, email, me);
      return "error" in res ? fail(res.error, 500) : Response.json({ email, ...res });
    }
    case "reset": {
      if (!isEmail(email)) return fail("Enter a valid email address.");
      const accountError = await ensureAccount(db, email);
      if (accountError) return fail(accountError, 500);
      const res = await issueCode(db, email, me);
      return "error" in res ? fail(res.error, 500) : Response.json({ email, ...res });
    }
    case "remove": {
      if (!email) return fail("Missing email.");
      if (email === me) return fail("You can't remove your own access.");
      const results = await Promise.all([
        sg.from("allowed_emails").delete().eq("pattern", email),
        sg.from("user_roles").delete().eq("email", email),
        sg.from("setup_codes").delete().eq("email", email),
      ]);
      const err = results.find((r) => r.error)?.error;
      return err ? fail(err.message, 500) : Response.json({ ok: true });
    }
    case "role": {
      if (!email || (body.role !== "admin" && body.role !== "user")) return fail("Pick admin or user.");
      if (email === me && body.role !== "admin") return fail("You can't remove your own admin role.");
      const { error } = await sg.from("user_roles").upsert({ email, role: body.role, updated_at: new Date().toISOString() }, { onConflict: "email" });
      return error ? fail(error.message, 500) : Response.json({ ok: true });
    }
    default:
      return fail("Unknown action.");
  }
}
