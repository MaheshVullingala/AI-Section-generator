"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { cx } from "../ui";
import { Shell } from "./Shell";
import { InteractiveStudio } from "./InteractiveStudio";
import { ThumbnailStudio } from "./ThumbnailStudio";
import { UpscaleStudio } from "./UpscaleStudio";

/**
 * Image studio: one page for the image tools, one tab each. Add a tool by adding a
 * tab here and rendering its component below (the tab id is the ?tab= value).
 * On large screens the studio fills the window (header 4rem + page bar 3rem) so the
 * picture and its controls are always on screen together; each panel scrolls on its own.
 */
const TABS = [
  { id: "thumbnails", label: "Thumbnails" },
  { id: "interactive", label: "Interactive images" },
  { id: "upscale", label: "Upscale" },
] as const;
type TabId = (typeof TABS)[number]["id"];

export function ImageStudio() {
  const param = useSearchParams().get("tab");
  const tab: TabId = TABS.some((t) => t.id === param) ? (param as TabId) : "thumbnails";
  // A tab stays in place once opened, so switching tabs never empties the other one.
  const [opened, setOpened] = useState<TabId[]>([tab]);
  if (!opened.includes(tab)) setOpened([...opened, tab]);
  return (
    <Shell
      crumbs={[{ label: "Image studio" }]}
      wide
      barStart={
        <nav aria-label="Image tools" className="flex gap-0.5 rounded-lg bg-slate-100 p-0.5">
          {TABS.map((t) => (
            <Link
              key={t.id}
              href={`/images?tab=${t.id}`}
              scroll={false}
              aria-current={t.id === tab ? "page" : undefined}
              className={cx(
                "rounded-md px-3 py-1 text-sm font-semibold transition",
                t.id === tab ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900",
              )}
            >
              {t.label}
            </Link>
          ))}
        </nav>
      }
    >
      {TABS.filter((t) => opened.includes(t.id)).map((t) => (
        <div key={t.id} className={t.id === tab ? "flex flex-col lg:h-[calc(100dvh-7rem)] lg:min-h-[560px] xl:h-[calc(100dvh-4rem)]" : "hidden"}>
          {t.id === "thumbnails" ? <ThumbnailStudio /> : t.id === "interactive" ? <InteractiveStudio /> : <UpscaleStudio />}
        </div>
      ))}
    </Shell>
  );
}
