"use client";
import { useEffect, useId, useMemo, useRef } from "react";
import { compileScene } from "@/lib/scene/compile";
import type { BrandRef } from "@/lib/scene/types";

const SCRIPTED = new Set(["hex-chain", "hex-light", "hex-rise", "arrow-repel"]);

/** A small live preview of a brand element playing one motion. Hover or focus replays it. */
export function BrandThumb({
  element,
  motion,
  colors,
  className,
  background = "#fff",
}: {
  element: string;
  motion: string;
  colors?: BrandRef["colors"];
  className?: string;
  background?: string;
}) {
  const rootClass = `bt-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const code = useMemo(
    () => compileScene({ version: 1, root: { id: "r", tag: "section", children: [{ id: "b", tag: "div", brand: { element, motion, colors } }] } }, { rootClass }),
    [element, motion, colors, rootClass],
  );
  // Fit the graphic to the thumbnail's height, whatever its shape.
  const fit = `.${rootClass}{height:100%;display:flex;justify-content:center}.${rootClass} [data-sg-brand]{height:100%;width:auto}.${rootClass} [data-sg-brand]>svg{height:100%;width:auto;max-width:100%}`;
  const ref = useRef<HTMLDivElement>(null);

  const play = () => {
    const root = ref.current?.querySelector(`.${rootClass}`);
    const el = root?.querySelector("[data-sg-brand]");
    if (!root || !el) return;
    root.classList.add("is-enhanced");
    el.classList.remove("is-played");
    void (el as HTMLElement).getBoundingClientRect();
    el.classList.add("is-played");
    // Scroll-scrubbed motions have no scroll here: sweep their progress once instead.
    if (el.getAttribute("data-sg-trigger") === "scrub" && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const t0 = performance.now();
      const step = (t: number) => {
        const p = Math.min(1, (t - t0) / 1600);
        (el as HTMLElement).style.setProperty("--p", p.toFixed(3));
        (el as HTMLElement & { __sgP?: (p: number) => void }).__sgP?.(p);
        if (p < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }
  };
  // Motions drawn by script (chain reaction, light, rise, repel) need the section runtime.
  useEffect(() => {
    if (code.js && SCRIPTED.has(motion)) {
      try {
        new Function(code.js)(); // our own compiled runtime, scoped to this thumbnail's root class
      } catch {
        /* the thumbnail still shows the static graphic */
      }
    }
    play();
  }, [code]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div ref={ref} className={className} style={{ background, padding: 4, overflow: "hidden" }} onMouseEnter={play} onFocus={play}>
      <style>{`${code.css}\n${fit}`}</style>
      <div className="h-full" dangerouslySetInnerHTML={{ __html: code.html }} />
    </div>
  );
}
