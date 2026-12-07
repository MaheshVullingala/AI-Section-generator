"use client";
import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "../ui";
import { AccountMenu, useRole } from "./AuthGate";

/** Static circuit traces behind the app. */
export function Traces() {
  const a = "M0 120 H22 L26 160 H52 L56 120 H100";
  const b = "M0 820 H30 L34 780 H70 L74 820 H100";
  return (
    <svg className="sg-traces" viewBox="0 0 100 1000" preserveAspectRatio="none" aria-hidden>
      <path d={a} />
      <path d={b} />
      <path d="M64 0 V60 L68 120 V1000" />
      <path d="M8 1000 V900 L12 860 V820" />
    </svg>
  );
}

const navCls = "rounded px-3 py-1.5 font-mono text-xs uppercase tracking-wider text-slate-600 hover:bg-slate-100 hover:text-indigo-600";

export function Shell({ children, crumbs, actions, wide }: { children: ReactNode; crumbs?: { label: string; href?: string }[]; actions?: ReactNode; wide?: boolean }) {
  const { isAdmin } = useRole();
  return (
    <div className="relative flex min-h-screen flex-col">
      <Traces />
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-slate-50/85 backdrop-blur">
        <div className={`mx-auto flex h-14 items-center gap-3 px-4 ${wide ? "" : "max-w-7xl"}`}>
          <Link href={isAdmin ? "/" : "/templates"} className="flex items-center gap-2.5 font-display text-[15px] font-bold uppercase tracking-wider text-slate-900 hover:text-indigo-600">
            <Logo />
            Forma
          </Link>
          {!crumbs?.length && <span className="sg-label hidden sm:inline">Ideas into Experiences</span>}
          {crumbs?.map((c, i) => (
            <span key={i} className="flex min-w-0 items-center gap-3 font-mono text-xs uppercase tracking-wider text-slate-500">
              <span aria-hidden>{"//"}</span>
              {c.href ? (
                <Link href={c.href} className="truncate hover:text-indigo-600">
                  {c.label}
                </Link>
              ) : (
                <span className="truncate text-slate-800">{c.label}</span>
              )}
            </span>
          ))}
          <div className="ml-auto flex items-center gap-2">
            <Link href="/templates" className={navCls}>
              Templates
            </Link>
            {isAdmin ? (
              <>
                <Link href="/review" className={navCls}>
                  Review
                </Link>
                <Link href="/brand" className={navCls}>
                  Brand library
                </Link>
              </>
            ) : (
              <Link href="/templates?tab=mine" className={navCls}>
                My sections
              </Link>
            )}
            {actions}
            <AccountMenu />
          </div>
        </div>
      </header>
      <main className={`relative z-10 mx-auto w-full flex-1 ${wide ? "" : "max-w-7xl px-4 py-8"}`}>{children}</main>
    </div>
  );
}

export function Swatches({ colors, max = 6 }: { colors: Record<string, string>; max?: number }) {
  return (
    <div className="flex gap-1">
      {Object.values(colors)
        .slice(0, max)
        .map((c, i) => (
          <span key={i} className="h-4 w-4 rounded-[3px] ring-1 ring-slate-300" style={{ background: c }} />
        ))}
    </div>
  );
}

export function timeAgo(ts: number): string {
  const s = Math.max(1, Math.round((Date.now() - ts) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return new Date(ts).toLocaleDateString();
}

/** Pages only admins use (projects, Claude workspace, review). Users are sent to the templates. */
export function AdminOnly({ children }: { children: ReactNode }) {
  const { isAdmin } = useRole();
  if (isAdmin) return <>{children}</>;
  return (
    <Shell>
      <div className="max-w-lg space-y-3 rounded-md border border-slate-200 bg-white p-6">
        <h1 className="text-lg font-semibold text-slate-900">This page is for admins</h1>
        <p className="text-sm text-slate-600">Pick an approved template to start a section with your own content.</p>
        <Link href="/templates" className="inline-block rounded bg-indigo-600 px-3.5 py-2 font-mono text-xs font-medium uppercase tracking-wider text-white hover:bg-indigo-500">
          Browse templates
        </Link>
      </div>
    </Shell>
  );
}
