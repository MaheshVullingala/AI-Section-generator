"use client";
import { cloneElement, isValidElement, useEffect, useEffectEvent, useId, useRef, useState, type KeyboardEvent, type ReactElement, type Ref } from "react";
import { createPortal } from "react-dom";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";

const cx = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(" ");

export function Button({
  variant = "primary",
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" | "danger"; ref?: Ref<HTMLButtonElement> }) {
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

/**
 * A labelled control. The help text sits outside the label, so clicking it does nothing.
 * `group` is for several controls under one heading (checkboxes, rows of inputs).
 */
export function Field({ label, help, group, children }: { label: string; help?: string; group?: boolean; children: ReactNode }) {
  const id = useId();
  const helpId = help ? `${id}-help` : undefined;
  const text = "block text-sm font-medium text-slate-800";
  const helpText = help && (
    <p id={helpId} className="text-xs text-slate-500">
      {help}
    </p>
  );
  if (group)
    return (
      <div role="group" aria-labelledby={id} aria-describedby={helpId} className="space-y-1.5">
        <span id={id} className={text}>
          {label}
        </span>
        {children}
        {helpText}
      </div>
    );
  return (
    <div className="space-y-1.5">
      <label className="block space-y-1.5">
        <span className={text}>{label}</span>
        {helpId && isValidElement(children) ? cloneElement(children as ReactElement<{ "aria-describedby"?: string }>, { "aria-describedby": helpId }) : children}
      </label>
      {helpText}
    </div>
  );
}

const inputCls =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20";

export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cx(inputCls, p.className)} />;

/**
 * An input that keeps what's typed to itself and hands it over on Enter or when focus leaves, for
 * values that aren't valid halfway (a name that must be unique, a number with limits). What `onCommit`
 * doesn't accept goes back to `value`. `live` says which halfway values can be handed over at once.
 */
export function DraftInput({ value, onCommit, live, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "onBlur"> & { value: string; onCommit: (v: string) => void; live?: (v: string) => boolean }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <Input
      {...props}
      value={draft ?? value}
      onChange={(e) => {
        setDraft(e.target.value);
        if (live?.(e.target.value)) onCommit(e.target.value);
      }}
      onBlur={() => {
        if (draft !== null && draft !== value) onCommit(draft);
        setDraft(null);
      }}
      onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
    />
  );
}

/** A whole number with limits. Left empty it goes back to what it was, or is cleared if `onClear` is given. */
export function NumberInput({ value, min, max, onCommit, onClear, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "onBlur" | "min" | "max"> & { value?: number; min: number; max: number; onCommit: (n: number) => void; onClear?: () => void }) {
  return (
    <DraftInput
      {...props}
      type="number"
      min={min}
      max={max}
      value={value === undefined ? "" : String(value)}
      onCommit={(v) => {
        const n = Math.round(Number(v));
        if (!v.trim()) onClear?.();
        else if (Number.isFinite(n)) onCommit(Math.min(max, Math.max(min, n)));
      }}
    />
  );
}

/** Where dialogs go: outside the page's own layers, but inside what the sign-in screen covers (see AuthGate). */
export const DIALOGS = "dialogs";
export const dialogRoot = () => document.getElementById(DIALOGS) ?? document.body;
export const Portal = ({ children }: { children: ReactNode }) => createPortal(children, dialogRoot());

const FOCUSABLE = 'a[href],button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),summary,[tabindex]:not([tabindex="-1"])';

/**
 * Keyboard behaviour of an open dialog: focus starts inside, Tab stays inside, Escape closes, and focus
 * goes back to where it was. Put the returned ref on the dialog's box.
 */
export function useDialog(onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  const [back] = useState(() => document.activeElement as HTMLElement | null);
  const close = useEffectEvent(onClose);
  useEffect(() => {
    const items = () => [...(ref.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].filter((x) => x.tabIndex >= 0 && x.getClientRects().length > 0);
    if (!ref.current?.contains(document.activeElement)) items()[0]?.focus();
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.defaultPrevented || (e.key !== "Tab" && e.key !== "Escape")) return;
      if (ref.current?.closest("[inert]")) return;
      const at = document.activeElement;
      const inside = !!ref.current?.contains(at);
      // Another dialog on top of this one has the keyboard.
      if (!inside && at?.closest('[aria-modal="true"]')) return;
      if (e.key === "Escape") return close();
      const all = items();
      if (!all.length) return e.preventDefault();
      const edge = e.shiftKey ? all[0] : all[all.length - 1];
      if (inside && at !== edge) return;
      e.preventDefault();
      (e.shiftKey ? all[all.length - 1] : all[0]).focus();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      back?.focus?.();
    };
  }, [back]);
  return ref;
}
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
 * Imagio mark ("Spark i"): a lowercase i on a rounded tile, with a four-point
 * spark as its dot. The tile uses the active theme's gradient.
 * The same artwork is in src/app/icon.svg (favicon), with Cadence Cool colours.
 */
export function Logo({ size = 24, className }: { size?: number; className?: string }) {
  const id = `im-${useId().replace(/:/g, "")}`;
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
        <rect x="26.5" y="28" width="11" height="24" rx="3.5" />
        <path d={sparkPath(32, 16.5, 9)} />
      </g>
    </svg>
  );
}

/** "Imagio" set as the logo wordmark: Imag in medium weight, io in extra bold. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cx("font-display tracking-tight", className)}>
      <span className="font-medium">Imag</span>
      <span className="font-extrabold">io</span>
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
