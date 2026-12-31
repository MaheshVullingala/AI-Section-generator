"use client";
import { useState } from "react";

/** Two versions of one picture, with a slider that uncovers the second. Both are drawn at the same size. */
export function BeforeAfter({ before, after, width, height }: { before: string; after: string; width: number; height: number }) {
  const [at, setAt] = useState(50);
  const img = "absolute inset-0 h-full w-full";
  return (
    <div className="mx-auto w-full" style={{ maxWidth: `calc(${width / height} * 60vh)` }}>
      <div className="relative select-none overflow-hidden rounded-xl bg-slate-100" style={{ aspectRatio: `${width} / ${height}` }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={after} alt="After" draggable={false} className={img} />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={before} alt="Before" draggable={false} className={img} style={{ clipPath: `inset(0 ${100 - at}% 0 0)` }} />
        <span className="pointer-events-none absolute inset-y-0 w-0.5 bg-white shadow-[0_0_0_1px_rgb(0_0_0/0.35)]" style={{ left: `calc(${at}% - 1px)` }} />
        <span className="pointer-events-none absolute left-2 top-2 rounded bg-black/70 px-2 py-0.5 text-xs font-semibold text-white">Before</span>
        <span className="pointer-events-none absolute right-2 top-2 rounded bg-black/70 px-2 py-0.5 text-xs font-semibold text-white">After</span>
        <input
          type="range"
          min={0}
          max={100}
          value={at}
          onChange={(e) => setAt(Number(e.target.value))}
          aria-label="Compare before and after"
          className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0"
        />
      </div>
      <p className="mt-2 text-center text-xs text-slate-500">Drag across the image to compare.</p>
    </div>
  );
}
