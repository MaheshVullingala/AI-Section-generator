"use client";
import { useEffect, useState, type FormEvent } from "react";
import { store, type Person, type ShareKind } from "@/lib/storage";
import type { Access, Share } from "@/lib/types";
import { Button, Select } from "../ui";
import { ROLE_LABELS, useRole, type RoleName } from "./AuthGate";

const label = (role: string) => ROLE_LABELS[role as RoleName] ?? role;

/**
 * Share a project or a filled template with chosen people, as viewer or editor.
 * Projects can only go to the design team (admins, web designers, web developers), since users
 * don't work in projects; filled templates can go to anyone.
 */
export function ShareDialog({ kind, id, title, ownerEmail, note, onClose }: { kind: ShareKind; id: string; title: string; ownerEmail?: string; note?: string; onClose: () => void }) {
  const { email: me } = useRole();
  const [people, setPeople] = useState<Person[]>([]);
  const [shares, setShares] = useState<Share[] | null>(null);
  const [email, setEmail] = useState("");
  const [access, setAccess] = useState<Access>("view");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      const [p, s] = await Promise.all([store.listPeople(), store.listShares(kind, id)]);
      setPeople(p);
      setShares(s);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setShares([]);
    }
  };
  useEffect(() => {
    // Loads from the database; state updates happen after the request returns.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, id]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const taken = new Set([...(shares ?? []).map((s) => s.email), me.toLowerCase(), (ownerEmail ?? "").toLowerCase()]);
  const choices = people.filter((p) => !taken.has(p.email) && (kind === "fill" || p.role !== "user"));
  const roleOf = new Map(people.map((p) => [p.email, p.role]));

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const add = (e: FormEvent) => {
    e.preventDefault();
    if (!email) return;
    run(async () => {
      await store.setShare(kind, id, email, access);
      setEmail("");
    });
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/40 p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="share-title" className="w-full max-w-lg space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-[var(--f-shadow-lg)]" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="share-title" className="text-lg font-semibold text-slate-900">
              Share &ldquo;{title}&rdquo;
            </h2>
            <p className="mt-0.5 text-sm text-slate-600">{note ?? (kind === "project" ? "Viewers can open it; editors can change it and its sections." : "Viewers can open it and copy the code; editors can change the content.")}</p>
          </div>
          <Button variant="ghost" onClick={onClose} aria-label="Close">
            Close
          </Button>
        </div>
        {error && (
          <p role="alert" className="rounded-sm border-l-2 border-red-600 bg-red-50 px-3 py-2 text-sm text-red-800">
            {error}
          </p>
        )}
        <form onSubmit={add} className="flex flex-wrap items-end gap-2">
          <label className="block min-w-56 flex-1 space-y-1">
            <span className="text-sm font-medium text-slate-800">Person</span>
            <Select value={email} onChange={(e) => setEmail(e.target.value)} disabled={busy || !choices.length}>
              <option value="">{choices.length ? "Choose someone…" : "Nobody else to add"}</option>
              {choices.map((p) => (
                <option key={p.email} value={p.email}>
                  {p.email} · {label(p.role)}
                </option>
              ))}
            </Select>
          </label>
          <label className="block space-y-1">
            <span className="text-sm font-medium text-slate-800">Access</span>
            <Select value={access} onChange={(e) => setAccess(e.target.value as Access)} disabled={busy} className="w-28">
              <option value="view">Viewer</option>
              <option value="edit">Editor</option>
            </Select>
          </label>
          <Button disabled={busy || !email}>Share</Button>
        </form>
        <div>
          <h3 className="mb-2 text-sm font-semibold text-slate-900">People with access</h3>
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 text-sm">
            {ownerEmail && (
              <li className="flex items-center justify-between gap-3 px-3 py-2">
                <span className="truncate text-slate-800">{ownerEmail}</span>
                <span className="text-xs text-slate-500">Owner</span>
              </li>
            )}
            {shares === null ? (
              <li className="px-3 py-2 text-slate-500">Loading…</li>
            ) : (
              shares.map((s) => (
                <li key={s.email} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span className="min-w-0 truncate text-slate-800">
                    {s.email}
                    {roleOf.get(s.email) && <span className="ml-1.5 text-xs text-slate-500">{label(roleOf.get(s.email)!)}</span>}
                  </span>
                  <span className="flex shrink-0 items-center gap-1">
                    <Select aria-label={`Access for ${s.email}`} value={s.access} disabled={busy} className="w-28 py-1" onChange={(e) => run(() => store.setShare(kind, id, s.email, e.target.value as Access))}>
                      <option value="view">Viewer</option>
                      <option value="edit">Editor</option>
                    </Select>
                    <Button variant="danger" className="px-2 py-1 text-xs" disabled={busy} onClick={() => run(() => store.removeShare(kind, id, s.email))}>
                      Remove
                    </Button>
                  </span>
                </li>
              ))
            )}
            {shares !== null && !shares.length && !ownerEmail && <li className="px-3 py-2 text-slate-500">Not shared with anyone yet.</li>}
          </ul>
        </div>
      </div>
    </div>
  );
}
