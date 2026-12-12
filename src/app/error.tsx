"use client";
import Link from "next/link";
import { useEffect } from "react";
import { Button } from "@/components/ui";

/** Shown when a page crashes, so one broken screen doesn't blank the whole app. */
export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error("[app] page crashed:", error);
  }, [error]);
  const digest = error instanceof Error && "digest" in error ? String((error as Error & { digest?: string }).digest ?? "") : "";
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center gap-4 px-6 py-24 text-center">
      <h1 className="font-display text-2xl font-bold text-slate-900">Something went wrong on this page</h1>
      <p className="text-sm text-slate-600">Your saved work is safe. Try again, or go back to your projects.</p>
      {digest && <p className="font-mono text-xs text-slate-400">Reference: {digest}</p>}
      <div className="flex gap-3">
        <Button onClick={() => retry()}>Try again</Button>
        <Link href="/" className="inline-flex items-center rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-50">
          Back to projects
        </Link>
      </div>
    </main>
  );
}
