import { codeMatches, isEmail, MAX_CODE_ATTEMPTS, passwordProblem, serviceClient } from "@/lib/server/admin";

/**
 * First sign-in: a person uses the 6-digit code an admin gave them to set their password.
 * The code works once, expires, and locks after MAX_CODE_ATTEMPTS wrong tries.
 */
export async function POST(request: Request) {
  const db = serviceClient();
  if (!db) return Response.json({ error: "Account setup isn't available on this server yet." }, { status: 503 });
  let body: { email?: string; code?: string; password?: string };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }
  const email = String(body.email ?? "").trim().toLowerCase();
  const code = String(body.code ?? "").replace(/\s/g, "");
  const password = String(body.password ?? "");
  if (!isEmail(email) || !/^\d{6}$/.test(code)) return Response.json({ error: "Enter your email and the 6-digit code." }, { status: 400 });
  const problem = passwordProblem(password);
  if (problem) return Response.json({ error: problem }, { status: 400 });

  const sg = db.schema("section_gen");
  const invalid = Response.json({ error: "That code isn't valid or has expired. Ask an admin for a new one." }, { status: 400 });
  const { data: row } = await sg.from("setup_codes").select("*").eq("email", email).maybeSingle();
  if (!row || new Date(row.expires_at).getTime() < Date.now()) return invalid;
  if (row.attempts >= MAX_CODE_ATTEMPTS) return Response.json({ error: "This code is locked after too many tries. Ask an admin for a new one." }, { status: 429 });
  // Count this try before looking at the code. Of several guesses sent at the same moment only one
  // gets the update through, so each checked guess costs one of the tries.
  const { data: counted } = await sg
    .from("setup_codes")
    .update({ attempts: row.attempts + 1 })
    .eq("email", email)
    .eq("code_hash", row.code_hash)
    .eq("attempts", row.attempts)
    .select("email");
  if (!counted?.length) return Response.json({ error: "That didn't go through. Try again." }, { status: 409 });
  if (!codeMatches(email, code, row.code_hash, process.env.SUPABASE_SERVICE_ROLE_KEY!)) {
    const left = MAX_CODE_ATTEMPTS - row.attempts - 1;
    return Response.json({ error: left > 0 ? `That code doesn't match. ${left} ${left === 1 ? "try" : "tries"} left.` : "This code is now locked. Ask an admin for a new one." }, { status: 400 });
  }
  // Use the code up first, so it can't be replayed even if the password update fails.
  const { data: used } = await sg.from("setup_codes").delete().eq("email", email).eq("code_hash", row.code_hash).select("email");
  if (!used?.length) return invalid;
  const { data: id } = await sg.rpc("auth_user_id", { p_email: email });
  if (!id) return Response.json({ error: "Your account wasn't found. Ask an admin to approve you again." }, { status: 404 });
  const { error } = await db.auth.admin.updateUserById(id as string, { password, email_confirm: true });
  if (error) return Response.json({ error: `Couldn't set your password: ${error.message}. Ask an admin for a new code.` }, { status: 500 });
  return Response.json({ ok: true });
}
