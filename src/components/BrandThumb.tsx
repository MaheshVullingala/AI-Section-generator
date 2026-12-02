"use client";
import { useEffect, useId, useMemo, useRef } from "react";
import { brandElement } from "@/lib/brand/elements";
import { compileScene } from "@/lib/scene/compile";

/** A small live preview of a brand element playing one motion. Hover or focus replays it. */
export function BrandThumb({ element, motion, className }: { element: string; motion: string; className?: string }) {
  const rootClass = `bt-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const code = useMemo(() => {
    const [, , w, h] = (brandElement(element)?.viewBox ?? "0 0 1 1").split(/\s+/).map(Number);
    return compileScene(
      {
        version: 1,
        root: {
          id: "r",
          tag: "section",
          style: { base: { display: "grid", placeItems: "center", height: "100%" } },
          children: [
            {
              id: "b",
              tag: "div",
              brand: { element, motion },
              style: { base: { height: "100%", width: "auto", maxWidth: "100%", aspectRatio: `${w || 1} / ${h || 1}` } },
            },
          ],
        },
      },
      { rootClass },
    );
  }, [element, motion, rootClass]);
  const ref = useRef<HTMLDivElement>(null);

  const play = () => {
    const root = ref.current?.querySelector(`.${rootClass}`);
    const el = root?.querySelector("[data-sg-brand]");
    if (!root || !el) return;
    root.classList.add("is-enhanced");
    el.classList.remove("is-played");
    void (el as HTMLElement).getBoundingClientRect();
    el.classList.add("is-played");
  };
  useEffect(play, [code]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div ref={ref} className={className} style={{ background: "#fff", padding: 4 }} onMouseEnter={play} onFocus={play}>
      <style>{code.css}</style>
      <div className="h-full" dangerouslySetInnerHTML={{ __html: code.html }} />
    </div>
  );
}
