"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { cx } from "../ui";
import { Shell } from "./Shell";
import { ThumbnailStudio } from "./ThumbnailStudio";

/**
 * Image studio: one page for the image tools, one tab each. Add a tool by adding a
 * tab here and rendering its component below (the tab id is the ?tab= value).
 */
const TABS = [
  { id: "thumbnails", label: "Thumbnails" },
  { id: "interactive", label: "Interactive images" },
] as const;
type TabId = (typeof TABS)[number]["id"];

export function ImageStudio() {
  const param = useSearchParams().get("tab");
  const tab: TabId = TABS.some((t) => t.id === param) ? (param as TabId) : "thumbnails";
  return (
    <Shell crumbs={[{ label: "Image studio" }]} wide>
      <div className="mx-auto max-w-[1500px] px-4 py-8 sm:px-6">
        <h1 className="mb-4 text-3xl font-bold text-slate-900">Image studio</h1>
        <nav aria-label="Image tools" className="mb-5 flex gap-1 border-b border-slate-200">
          {TABS.map((t) => (
            <Link
              key={t.id}
              href={`/images?tab=${t.id}`}
              scroll={false}
              aria-current={t.id === tab ? "page" : undefined}
              className={cx(
                "-mb-px border-b-2 px-4 py-2.5 text-sm font-semibold transition",
                t.id === tab ? "border-[var(--f-ink)] text-slate-900" : "border-transparent text-slate-500 hover:text-slate-900",
              )}
            >
              {t.label}
            </Link>
          ))}
        </nav>
        {tab === "thumbnails" && <ThumbnailStudio />}
        {tab === "interactive" && (
          <div className="flex min-h-[360px] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
            <p className="font-display text-lg font-bold text-slate-900">Interactive images are coming</p>
            <p className="max-w-md text-sm text-slate-600">Upload an image and turn it into an interactive section with hotspots, spotlights and tooltips.</p>
          </div>
        )}
      </div>
    </Shell>
  );
}
