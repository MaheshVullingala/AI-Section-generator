"use client";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { cx, Logo, Wordmark } from "../ui";
import { ThemeSwitch } from "./ThemeSwitch";
import { AccountMenu, useRole } from "./AuthGate";
import { UsageMeter } from "./Usage";
import { navMatch } from "@/lib/nav";

/** The old circuit-trace background is retired; kept so older imports still work. */
export function Traces() {
  return null;
}

/**
 * App frame. `hero` puts the header on the Home hero's colours and lets the page
 * draw the hero band right under it; `wide` gives the page the full width.
 * `barStart` sits in the page bar right after the crumbs (e.g. a page's tabs).
 */
export function Shell({
  children,
  crumbs,
  actions,
  barStart,
  wide,
  hero,
}: {
  children: ReactNode;
  crumbs?: { label: string; href?: string }[];
  actions?: ReactNode;
  barStart?: ReactNode;
  wide?: boolean;
  hero?: boolean;
}) {
  const { isAdmin, isMaker } = useRole();
  const path = usePathname() ?? "/";
  // The small-screen menu remembers the page it was opened on, so it closes when you navigate.
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const menuOpen = menuFor === path;
  const nav = isMaker
    ? [
        { href: "/", label: "Home" },
        { href: "/templates", label: "Templates" },
        { href: "/review", label: "Review" },
        { href: "/brand", label: "Brand library" },
        { href: "/images", label: "Image studio" },
        { href: "/pdf", label: "PDF to HTML" },
        ...(isAdmin ? [{ href: "/admin", label: "Admin" }] : []),
      ]
    : [
        // "My sections" is a tab on the Templates page, so it isn't repeated here.
        { href: "/templates", label: "Templates" },
        { href: "/images", label: "Image studio" },
      ];
  const isOn = (href: string) => navMatch(href, path);
  const hasBar = Boolean(crumbs?.length || actions);
  const link = (n: { href: string; label: string }, block = false) => {
    const on = isOn(n.href);
    return (
      <Link
        key={n.href}
        href={n.href}
        aria-current={on ? "page" : undefined}
        className={cx(
          "whitespace-nowrap rounded-full px-3.5 py-2 text-sm font-medium transition",
          block && "block rounded-lg",
          hero && !block
            ? on
              ? "bg-[var(--f-nav-on-bg)] text-[var(--f-nav-on-ink)]"
              : "text-[var(--f-hero-mut)] hover:text-[var(--f-hero-ink)]"
            : on
              ? "bg-slate-900 text-white"
              : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
        )}
      >
        {n.label}
      </Link>
    );
  };
  return (
    <div className="relative flex min-h-screen flex-col">
      <header className={cx("sticky top-0 z-30", hero ? "f-hero" : "border-b border-slate-200 bg-[color-mix(in_srgb,var(--t-white)_88%,transparent)] backdrop-blur")}>
        <div className={cx("relative mx-auto flex h-16 items-center gap-4 px-4 sm:px-6", !wide && "max-w-[1360px]")}>
          <Link
            href={isMaker ? "/" : "/templates"}
            aria-label="Imagio home"
            className={cx("flex shrink-0 items-center gap-2.5 text-[20px]", hero ? "text-[var(--f-hero-ink)]" : "text-slate-900")}
          >
            <Logo size={28} />
            <Wordmark />
          </Link>
          <nav aria-label="Main" className="hidden items-center gap-1 xl:flex">
            {nav.map((n) => link(n))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <UsageMeter />
            <ThemeSwitch onHero={hero} />
            <span className="hidden sm:contents">
              <AccountMenu />
            </span>
            <button
              type="button"
              className={cx("rounded-full px-3 py-2 text-sm font-medium xl:hidden", hero ? "text-[var(--f-hero-ink)] hover:bg-white/10" : "text-slate-700 hover:bg-slate-100")}
              aria-expanded={menuOpen}
              aria-controls="main-menu"
              onClick={() => setMenuFor(menuOpen ? null : path)}
            >
              {menuOpen ? "Close" : "Menu"}
            </button>
          </div>
          {menuOpen && (
            <nav
              id="main-menu"
              aria-label="Main"
              className="absolute right-4 top-full z-40 mt-1 w-64 space-y-0.5 rounded-xl border border-slate-200 bg-white p-2 text-slate-900 shadow-lg sm:right-6 xl:hidden"
            >
              {nav.map((n) => link({ ...n }, true))}
              <div className="border-t border-slate-200 pt-2 sm:hidden">
                <AccountMenu />
              </div>
            </nav>
          )}
        </div>
      </header>
      {hasBar && (
        <div className="relative z-20 border-b border-slate-200 bg-[color-mix(in_srgb,var(--t-white)_70%,transparent)]">
          <div className={cx("mx-auto flex min-h-12 flex-wrap items-center gap-x-4 gap-y-2 px-4 py-1.5 sm:px-6", !wide && "max-w-[1360px]")}>
            {crumbs?.length ? (
              <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-sm">
                {crumbs.map((c, i) => (
                  <span key={i} className="flex min-w-0 items-center gap-2">
                    {i > 0 && (
                      <span aria-hidden className="text-slate-400">
                        /
                      </span>
                    )}
                    {c.href ? (
                      <Link href={c.href} className="truncate text-slate-500 hover:text-slate-900">
                        {c.label}
                      </Link>
                    ) : (
                      <span aria-current={i === crumbs.length - 1 ? "page" : undefined} className="truncate font-display font-bold text-slate-900">
                        {c.label}
                      </span>
                    )}
                  </span>
                ))}
              </nav>
            ) : null}
            {barStart}
            {actions && <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div>}
          </div>
        </div>
      )}
      <main className={cx("relative z-10 mx-auto w-full flex-1", hero ? "" : wide ? "" : "max-w-[1360px] px-4 py-8 sm:px-6")}>{children}</main>
    </div>
  );
}


export function Swatches({ colors, max = 6 }: { colors: Record<string, string>; max?: number }) {
  return (
    <div className="flex gap-1">
      {Object.values(colors)
        .slice(0, max)
        .map((c, i) => (
          <span key={i} className="h-4 w-4 rounded-[4px] ring-1 ring-black/10" style={{ background: c }} />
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

/** Pages for admins, web designers and web developers (projects, AI workspace, review). Users are sent to the templates. */
export function MakerOnly({ children }: { children: ReactNode }) {
  const { isMaker } = useRole();
  if (isMaker) return <>{children}</>;
  return (
    <Shell>
      <div className="max-w-lg space-y-3 rounded-2xl border border-slate-200 bg-white p-6">
        <h1 className="text-lg font-semibold text-slate-900">This page is for the design team</h1>
        <p className="text-sm text-slate-600">Pick an approved template to start a section with your own content.</p>
        <Link href="/templates" className="inline-block rounded-lg bg-[var(--f-ink)] px-3.5 py-2 text-sm font-semibold text-[var(--f-on-ink)] hover:opacity-90">
          Browse templates
        </Link>
      </div>
    </Shell>
  );
}

/** Admin controls only (the Admin page). */
export function AdminOnly({ children }: { children: ReactNode }) {
  const { isAdmin, isMaker } = useRole();
  if (isAdmin) return <>{children}</>;
  return (
    <Shell>
      <div className="max-w-lg space-y-3 rounded-2xl border border-slate-200 bg-white p-6">
        <h1 className="text-lg font-semibold text-slate-900">This page is for admins</h1>
        <p className="text-sm text-slate-600">{isMaker ? "Ask an admin if you need a change to members, roles, workspaces or budgets." : "Pick an approved template to start a section with your own content."}</p>
        <Link href={isMaker ? "/" : "/templates"} className="inline-block rounded-lg bg-[var(--f-ink)] px-3.5 py-2 text-sm font-semibold text-[var(--f-on-ink)] hover:opacity-90">
          {isMaker ? "Go home" : "Browse templates"}
        </Link>
      </div>
    </Shell>
  );
}
