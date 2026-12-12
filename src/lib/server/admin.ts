import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Server-only Supabase client with the service role key. It bypasses row level security,
 * so only admin-checked routes and the setup-code check use it. null when not configured.
 */
export function serviceClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export const NO_SERVICE_KEY = "Admin actions need SUPABASE_SERVICE_ROLE_KEY on the server (see deploy/vm/README.md).";

/** Wrong guesses allowed before a code locks and an admin has to issue a new one. */
export const MAX_CODE_ATTEMPTS = 5;

/** A random 6-digit code, as a string with leading zeros kept. */
export function newCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

/** Keyed hash of a code, so the database never holds codes people could read back. */
export function hashCode(email: string, code: string, secret: string): string {
  return createHmac("sha256", secret).update(`${email.toLowerCase()}:${code}`).digest("hex");
}

export function codeMatches(email: string, code: string, hash: string, secret: string): boolean {
  const a = Buffer.from(hashCode(email, code, secret), "hex");
  const b = Buffer.from(hash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Basic password rule for the password people set with their code. */
export function passwordProblem(pw: string): string | null {
  if (pw.length < 10) return "Use at least 10 characters.";
  if (pw.length > 72) return "Use at most 72 characters.";
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return "Use letters and at least one number.";
  return null;
}

export const isEmail = (e: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) && e.length <= 254;
