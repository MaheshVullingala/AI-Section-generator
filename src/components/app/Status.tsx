"use client";
import type { ReactNode } from "react";
import type { SaveStatus } from "@/lib/autosave";
import { cx } from "../ui";
import { Shell } from "./Shell";

/** Small "Saving… / All changes saved" note for pages that save as you go. */
export function SaveNote({ status, className }: { status: SaveStatus; className?: string }) {
  return (
    <span aria-live="polite" className={cx("whitespace-nowrap text-xs", status.state === "failed" ? "font-semibold text-red-700" : "text-slate-500", className)}>
      {status.state === "saving" ? "Saving…" : status.state === "failed" ? "Not saved" : "All changes saved"}
    </span>
  );
}

/** Shown while the last save hasn't gone through. The work is still on screen, and saving goes on in the background. */
export function SaveFailed({ status, onRetry, className }: { status: SaveStatus; onRetry: () => void; className?: string }) {
  if (status.state !== "failed") return null;
  return (
    <div role="alert" className={cx("flex flex-wrap items-center justify-between gap-3 rounded-md bg-red-50 px-4 py-2.5 text-sm text-red-800", className)}>
      <span>Your latest changes aren&apos;t saved yet. Keep this page open. {status.error}</span>
      <button type="button" className="font-semibold underline" onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}

/** A page whose data couldn't be loaded, instead of an endless "Loading…". */
export function LoadFailed({ error, children }: { error: string; children?: ReactNode }) {
  return (
    <Shell>
      <div role="alert" className="max-w-lg space-y-3 rounded-2xl border border-slate-200 bg-white p-6">
        <h1 className="text-lg font-semibold text-slate-900">This page couldn&apos;t load</h1>
        <p className="text-sm text-slate-600">{error}</p>
        <button type="button" onClick={() => window.location.reload()} className="rounded-lg bg-[var(--f-ink)] px-3.5 py-2 text-sm font-semibold text-[var(--f-on-ink)] hover:opacity-90">
          Try again
        </button>
        {children}
      </div>
    </Shell>
  );
}

export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
