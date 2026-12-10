"use client";
import { useId } from "react";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";

const cx = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(" ");

export function Button({
  variant = "primary",
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" | "danger" }) {
  return (
    <button
      {...props}
      className={cx(
        "inline-flex items-center justify-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500",
        variant === "primary" && "bg-[var(--f-ink)] text-[var(--f-on-ink)] hover:opacity-90",
        variant === "secondary" && "border border-slate-300 bg-white text-slate-900 hover:border-slate-400 hover:bg-slate-50",
        variant === "ghost" && "text-slate-700 hover:bg-slate-100",
        variant === "danger" && "text-red-600 hover:bg-red-50",
        className,
      )}
    />
  );
}

export function Field({ label, help, children }: { label: string; help?: string; children: ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-sm font-medium text-slate-800">{label}</span>
      {children}
      {help && <span className="block text-xs text-slate-500">{help}</span>}
    </label>
  );
}

const inputCls =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20";

export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cx(inputCls, p.className)} />;
export const Textarea = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => (
  <textarea {...p} className={cx(inputCls, "min-h-24 font-[inherit]", p.className)} />
);
export const Select = (p: SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={cx(inputCls, p.className)} />;

export function Card({ children, className, lock }: { children: ReactNode; className?: string; lock?: boolean }) {
  return <div className={cx("rounded-2xl border border-slate-200 bg-white p-5 shadow-[var(--f-shadow)]", lock && "sg-lock", className)}>{children}</div>;
}

export function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cx(
        "rounded-full border px-3 py-1.5 text-sm transition",
        active ? "border-indigo-600 bg-indigo-50 text-indigo-700" : "border-slate-300 bg-white text-slate-700 hover:border-slate-400",
      )}
    >
      {children}
    </button>
  );
}

export function Spinner() {
  return <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-r-transparent" aria-hidden />;
}

/** A live signal trace, used in place of a spinner while Claude works. */
export function Waveform({ className }: { className?: string }) {
  return (
    <svg className={cx("sg-wave", className)} viewBox="0 0 120 40" preserveAspectRatio="none" aria-hidden>
      <path d="M0 20 L12 20 L18 6 L26 34 L34 10 L42 30 L50 20 L62 20 L68 8 L76 32 L84 12 L92 28 L100 20 L120 20" />
    </svg>
  );
}

/** Four-point spark path centred on (cx, cy) with radius r, in the 64-unit logo grid. */
function sparkPath(cx: number, cy: number, r: number) {
  const k = r * 0.22;
  return `M${cx} ${cy - r}C${cx + k} ${cy - k} ${cx + k} ${cy - k} ${cx + r} ${cy}C${cx + k} ${cy + k} ${cx + k} ${cy + k} ${cx} ${cy + r}C${cx - k} ${cy + k} ${cx - k} ${cy + k} ${cx - r} ${cy}C${cx - k} ${cy - k} ${cx - k} ${cy - k} ${cx} ${cy - r}Z`;
}

/**
 * Ideaforge mark: the letters i and f joined by one crossbar on a rounded tile,
 * with a spark as the dot of the i. The tile uses the active theme's gradient.
 * The same artwork is in src/app/icon.svg (favicon), with Cadence Cool colours.
 */
export function Logo({ size = 24, className }: { size?: number; className?: string }) {
  const id = `if-${useId().replace(/:/g, "")}`;
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className={className} aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" style={{ stopColor: "var(--f-g1)" }} />
          <stop offset="1" style={{ stopColor: "var(--f-g2)" }} />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="15" fill={`url(#${id})`} />
      <g fill="#fff">
        <rect x="17" y="27" width="8" height="23" rx="2" />
        <path d="M33 50V22c0-6 4-10 10-10h4v8h-3c-2 0-3 1-3 3v27z" />
        <rect x="13" y="27" width="34" height="7" rx="2" />
        <path d={sparkPath(21, 17, 6)} />
      </g>
    </svg>
  );
}

/** "Ideaforge" set as the logo wordmark: Idea in medium weight, forge in extra bold. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cx("font-display tracking-tight", className)}>
      <span className="font-medium">Idea</span>
      <span className="font-extrabold">forge</span>
    </span>
  );
}

/** One isometric brand cube. Tones 1 to 3 follow the active theme's cube colours. */
export function Cube({ size = 24, tone = 1, className }: { size?: number; tone?: 1 | 2 | 3; className?: string }) {
  const c = (f: string) => `var(--f-c${tone}${f})`;
  return (
    <svg width={size} height={(size * 118) / 104} viewBox="-52 -2 104 118" className={className} aria-hidden>
      <polygon points="0,0 50,28.5 0,57 -50,28.5" fill={c("t")} />
      <polygon points="-50,28.5 0,57 0,114 -50,85.5" fill={c("l")} />
      <polygon points="50,28.5 0,57 0,114 50,85.5" fill={c("r")} />
    </svg>
  );
}

export { cx };
