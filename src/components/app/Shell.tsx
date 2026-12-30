"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { cx, Logo, Wordmark } from "../ui";
import { useRole } from "./AuthGate";
import { AccountMenu, SearchButton, tabCls, ToolsMenu } from "./TopBar";
import { mainTabs, navMatch, TOOLS } from "@/lib/nav";

/** The old circuit-trace background is retired; kept so older imports still work. */
export function Traces() {
  return null;
}

/**
 * App frame. One header row: the logo (the way home), the main tabs, the page's crumbs
 * and actions, search and the account menu. Below xl the crumbs and actions wrap to a
 * second line of the same header. `hero` puts the header on the Home hero's colours and
 * lets the page draw the hero band right under it; `wide` gives the page the full width.
 * `barStart` sits right after the crumbs (e.g. a page's tabs).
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
  const { isMaker, viewAsUser, setViewAsUser } = useRole();
  const path = usePathname() ?? "/";
  // The small-screen menu remembers the page it was opened on, so it closes when you navigate.
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const menuOpen = menuFor === path;
  const tabs = mainTabs(isMaker);
  // The header is one or two rows tall, so panels that stick below it read its height from --f-header.
  const header = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = header.current;
    if (!el) return;
    const ro = new ResizeObserver(() => document.documentElement.style.setProperty("--f-header", `${el.offsetHeight}px`));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const hasBar = Boolean(crumbs?.length || actions || barStart);
  return (
    <div className="relative flex min-h-screen flex-col">
      <header ref={header} className={cx("sticky top-0 z-30", hero ? "f-hero" : "border-b border-slate-200 bg-[color-mix(in_srgb,var(--t-white)_92%,transparent)] backdrop-blur")}>
        <div className={cx("relative mx-auto flex flex-wrap items-center gap-x-6 px-4 sm:px-6", !wide && "max-w-[1360px]")}>
          <Link
            href={isMaker ? "/" : "/templates"}
            aria-label="Imagio home"
            title="Home"
            className={cx("flex h-16 shrink-0 items-center gap-2.5 text-[20px]", hero ? "text-[var(--f-hero-ink)]" : "text-slate-900")}
          >
            <Logo size={28} />
            <Wordmark />
          </Link>
          <nav aria-label="Main" className="hidden items-center gap-6 md:flex">
            {tabs.map((t) =>
              t.menu ? (
                <ToolsMenu key={t.href} path={path} hero={hero} />
              ) : (
                <Link key={t.href} href={t.href} aria-current={navMatch(t.href, path) ? "page" : undefined} className={tabCls(navMatch(t.href, path), hero)}>
                  {t.label}
                </Link>
              ),
            )}
          </nav>
          {hasBar && (
            <div className="order-last -mx-4 flex min-h-12 basis-[calc(100%+2rem)] flex-wrap items-center gap-x-4 gap-y-2 border-t border-slate-200 px-4 py-1.5 sm:-mx-6 sm:basis-[calc(100%+3rem)] sm:px-6 xl:order-none xl:mx-0 xl:min-h-16 xl:min-w-0 xl:flex-1 xl:basis-0 xl:border-l xl:border-t-0 xl:py-2 xl:pl-6 xl:pr-0">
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
          )}
          <div className={cx("flex h-16 items-center gap-1.5", !hasBar && "ml-auto", hasBar && "ml-auto xl:ml-0")}>
            {viewAsUser && (
              <button
                type="button"
                onClick={() => setViewAsUser(false)}
                className="whitespace-nowrap rounded-full bg-amber-100 px-3 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-200"
                title="You're seeing Imagio the way users do. Click to go back."
              >
                Viewing as user · Exit
              </button>
            )}
            <span className={cx("hidden", hasBar ? "lg:inline xl:hidden" : "lg:inline")}>
              <SearchButton hero={hero} />
            </span>
            <span className={cx(hasBar ? "lg:hidden xl:inline" : "lg:hidden")}>
              <SearchButton hero={hero} compact />
            </span>
            <AccountMenu hero={hero} />
            <button
              type="button"
              className={cx("grid h-10 w-10 place-items-center rounded-full md:hidden", hero ? "text-[var(--f-hero-ink)] hover:bg-white/10" : "text-slate-700 hover:bg-slate-100")}
              aria-label={menuOpen ? "Close menu" : "Menu"}
              aria-expanded={menuOpen}
              aria-controls="main-menu"
              onClick={() => setMenuFor(menuOpen ? null : path)}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
                {menuOpen ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
              </svg>
            </button>
          </div>
          {menuOpen && (
            <nav
              id="main-menu"
              aria-label="Main"
              className="absolute right-4 top-16 z-40 w-64 space-y-0.5 rounded-xl border border-slate-200 bg-white p-2 text-slate-900 shadow-lg sm:right-6 md:hidden"
            >
              {(isMaker ? [{ href: "/", label: "Home" }, ...tabs.filter((t) => !t.menu), ...TOOLS] : tabs).map((n) => {
                const on = navMatch(n.href, path);
                return (
                  <Link
                    key={n.href}
                    href={n.href}
                    aria-current={on ? "page" : undefined}
                    className={cx("block rounded-lg px-3.5 py-2 text-sm font-medium", on ? "bg-slate-900 text-white" : "text-slate-700 hover:bg-slate-100")}
                  >
                    {n.label}
                  </Link>
                );
              })}
            </nav>
          )}
        </div>
      </header>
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
