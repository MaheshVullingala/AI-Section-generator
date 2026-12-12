import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center gap-4 px-6 py-24 text-center">
      <h1 className="font-display text-2xl font-bold text-slate-900">Page not found</h1>
      <p className="text-sm text-slate-600">This link doesn&apos;t point to anything in Imagio. It may have been moved or deleted.</p>
      <Link href="/" className="inline-flex items-center rounded-lg bg-[var(--f-ink)] px-3.5 py-2 text-sm font-semibold text-[var(--f-on-ink)] hover:opacity-90">
        Back to projects
      </Link>
    </main>
  );
}
