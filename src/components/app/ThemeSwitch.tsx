"use client";
import { useEffect, useState } from "react";
import { applyTheme, PALETTES, readTheme, type Mode, type Palette } from "@/lib/theme";
import { cx } from "../ui";

/** Two palette dots and a light/dark toggle. `onHero` matches the Home hero's colours. */
export function ThemeSwitch({ onHero }: { onHero?: boolean }) {
  const [t, setT] = useState<{ palette: Palette; mode: Mode } | null>(null);
  useEffect(() => {
    const id = setTimeout(() => setT(readTheme()), 0);
    return () => clearTimeout(id);
  }, []);
  const set = (patch: Partial<{ palette: Palette; mode: Mode }>) => {
    const next = { ...(t ?? readTheme()), ...patch };
    applyTheme(next);
    setT(next);
  };
  const ink = onHero ? "text-[var(--f-hero-ink)]" : "text-slate-700";
  return (
    <div
      className={cx("flex items-center gap-1.5 rounded-full border px-1.5 py-1", onHero ? "border-[color-mix(in_srgb,var(--f-hero-ink)_25%,transparent)]" : "border-slate-200 bg-white", ink)}
      role="group"
      aria-label="App theme"
    >
      {PALETTES.map((p) => (
        <button
          key={p.id}
          type="button"
          title={p.label}
          aria-label={`${p.label} theme`}
          aria-pressed={t?.palette === p.id}
          onClick={() => set({ palette: p.id })}
          className={cx("h-5 w-5 rounded-full transition", t?.palette === p.id ? "ring-2 ring-current ring-offset-2 ring-offset-transparent" : "opacity-80 hover:opacity-100")}
          style={{ background: `linear-gradient(135deg, ${p.from}, ${p.to})` }}
        />
      ))}
      <span className="mx-0.5 h-4 w-px bg-current opacity-25" aria-hidden />
      {(["light", "dark"] as const).map((m) => (
        <button
          key={m}
          type="button"
          aria-label={m === "light" ? "Light mode" : "Dark mode"}
          title={m === "light" ? "Light mode" : "Dark mode"}
          aria-pressed={t?.mode === m}
          onClick={() => set({ mode: m })}
          className={cx(
            "grid h-7 w-7 place-items-center rounded-full transition",
            t?.mode === m ? (onHero ? "bg-[var(--f-hero-ink)] text-[var(--f-hero-bg)]" : "bg-slate-900 text-white") : "hover:bg-[color-mix(in_srgb,currentColor_12%,transparent)]",
          )}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.5">
            {m === "light" ? (
              <>
                <circle cx="8" cy="8" r="3" />
                <path d="M8 1v2M8 13v2M1 8h2M13 8h2M3 3l1.4 1.4M11.6 11.6L13 13M3 13l1.4-1.4M11.6 4.4L13 3" />
              </>
            ) : (
              <path d="M12.5 10.5A5.5 5.5 0 015.5 3.5a5.5 5.5 0 107 7z" />
            )}
          </svg>
        </button>
      ))}
    </div>
  );
}
