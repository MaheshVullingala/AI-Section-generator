"use client";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
// The anon key works too (self-hosted Supabase and older projects use that name).
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

/**
 * Browser Supabase client, or null when the env vars aren't set (local-only mode).
 * Points at Imagio's own Supabase (self-hosted on the VM; see deploy/vm/README.md).
 */
export const supabase: SupabaseClient | null = url && key ? createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true } }) : null;

/** The section generator's own tables live in this schema. */
export const sg = () => supabase!.schema("section_gen");

/** Authorization header for our API routes, so the server can check the caller is signed in. */
export async function authHeaders(): Promise<Record<string, string>> {
  if (!supabase) return {};
  const { data } = await supabase.auth.getSession();
  return data.session ? { Authorization: `Bearer ${data.session.access_token}` } : {};
}
