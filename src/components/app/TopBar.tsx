"use client";
import { discardAll, isBusy, saveAll, startOver } from "@/lib/unsaved";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { cx, Portal, useDialog } from "../ui";
import { ThemeSwitch } from "./ThemeSwitch";
import { ROLE_LABELS, useRole, useSession } from "./AuthGate";
import { allowanceLevel, usd, usedFraction, useAllowance } from "@/lib/allowance";
import { initials, jumpPages, matches, navMatch, TOOLS, type NavItem } from "@/lib/nav";
import { store } from "@/lib/storage";
import { supabase } from "@/lib/supabase";

/** Closes a popover on a click outside `ref` or on Escape. */
function useDismiss(open: boolean, close: () => void, ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close, ref]);
}

const Chevron = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M6 9l6 6 6-6" />
  </svg>
);

const panel = "absolute top-full z-40 mt-2 rounded-xl border border-slate-200 bg-white p-1.5 text-slate-900 shadow-[var(--f-shadow-lg)]";
const itemCls = "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm text-slate-800 hover:bg-slate-100 focus-visible:bg-slate-100 focus-visible:outline-none";

/** Underlined tab style for the top bar, on the plain header or on the Home hero. */
export function tabCls(on: boolean, hero?: boolean) {
  return cx(
    "flex h-16 items-center gap-1 whitespace-nowrap border-b-2 px-1 text-sm transition",
    hero
      ? on
        ? "border-[var(--f-hero-ink)] font-semibold text-[var(--f-hero-ink)]"
        : "border-transparent font-medium text-[var(--f-hero-mut)] hover:text-[var(--f-hero-ink)]"
      : on
        ? "border-indigo-600 font-semibold text-slate-900"
        : "border-transparent font-medium text-slate-600 hover:text-slate-900",
  );
}

/** "Tools ▾": Brand library, Image studio and PDF to HTML. */
export function ToolsMenu({ path, hero }: { path: string; hero?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  useDismiss(open, () => setOpen(false), ref);
  const on = TOOLS.some((t) => navMatch(t.href, path));
  return (
    <div ref={ref} className="relative">
      <button type="button" className={tabCls(on, hero)} aria-haspopup="menu" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>
        Tools
        <Chevron />
      </button>
      {open && (
        <div id={id} role="menu" className={cx(panel, "left-0 w-72")}>
          {TOOLS.map((t) => (
            <Link key={t.href} role="menuitem" href={t.href} onClick={() => setOpen(false)} className={cx(itemCls, navMatch(t.href, path) && "bg-slate-100")}>
              <span className="min-w-0">
                <span className="block font-medium">{t.label}</span>
                {t.hint && <span className="block text-xs text-slate-500">{t.hint}</span>}
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

/** The avatar button and its menu: who you are, usage, Admin, View as user, theme, Sign out. */
export function AccountMenu({ hero }: { hero?: boolean }) {
  const session = useSession();
  const role = useRole();
  const [a] = useAllowance();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  useDismiss(open, () => setOpen(false), ref);
  const email = session?.user.email ?? "";
  const level = allowanceLevel(a);
  const f = usedFraction(a);
  const alert = level === "warn" || level === "high" || level === "over";
  const close = () => setOpen(false);
  const [leaving, setLeaving] = useState(false);
  const signOut = async () => {
    if (isBusy() && !window.confirm("Imagio is still working on something. Sign out and stop it?")) return;
    setLeaving(true);
    try {
      if (!(await saveAll())) {
        if (!window.confirm("Some changes couldn't be saved. Sign out and lose them?")) return;
        discardAll();
      }
      await supabase!.auth.signOut({ scope: "local" });
      startOver();
    } finally {
      setLeaving(false);
    }
  };
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label={`Account menu${alert ? ", AI credit running low" : ""}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className={cx("relative flex items-center gap-1 rounded-full p-1", hero ? "text-[var(--f-hero-ink)] hover:bg-white/10" : "text-slate-600 hover:bg-slate-100")}
      >
        <span
          className={cx(
            "grid h-8 w-8 place-items-center rounded-full bg-[var(--f-ink)] text-[13px] font-semibold text-[var(--f-on-ink)]",
            hero && "ring-1 ring-[color-mix(in_srgb,var(--f-hero-ink)_45%,transparent)]",
          )}
        >
          {email ? initials(email) : "IM"}
        </span>
        <Chevron />
        {alert && (
          <span className={cx("absolute right-6 top-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-white", level === "warn" ? "bg-amber-500" : "bg-red-600")} aria-hidden />
        )}
      </button>
      {open && (
        <div id={id} role="menu" className={cx(panel, "right-0 w-80")}>
          <div className="px-3 pb-2 pt-1.5">
            <p className="truncate text-sm font-semibold">{email || "Local mode"}</p>
            <p className="text-xs text-slate-500">
              {ROLE_LABELS[role.role]}
              {role.canApprove && role.role !== "admin" ? " · can approve" : ""}
              {role.viewAsUser ? " · viewing as a user" : ""}
            </p>
          </div>
          {a && (
            <Link role="menuitem" href="/usage" onClick={close} className={itemCls}>
              <span className="flex-1">Usage this month</span>
              <span className={cx("font-mono text-xs", level === "warn" ? "text-amber-700" : level === "high" || level === "over" ? "text-red-700" : "text-slate-500")}>
                {usd(a.spent_usd)}
                {a.limit_usd != null && ` / ${usd(a.limit_usd)}`}
              </span>
              {f != null && (
                <span className="h-1.5 w-12 overflow-hidden rounded-full bg-slate-200" aria-hidden>
                  <span className={cx("block h-full", level === "warn" ? "bg-amber-700" : level === "high" || level === "over" ? "bg-red-600" : "bg-indigo-600")} style={{ width: `${Math.min(100, Math.round(f * 100))}%` }} />
                </span>
              )}
            </Link>
          )}
          {role.isAdmin && (
            <Link role="menuitem" href="/admin" onClick={close} className={itemCls}>
              <span className="flex-1">Admin</span>
              <span className="text-xs text-slate-500">Members, roles, budgets</span>
            </Link>
          )}
          {role.realMaker && (
            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={role.viewAsUser}
              className={itemCls}
              title="See Imagio the way users do: templates and their own sections only"
              onClick={() => {
                role.setViewAsUser(!role.viewAsUser);
                close();
              }}
            >
              <span className="flex-1">{role.viewAsUser ? `Back to ${ROLE_LABELS[role.role]}` : "View as user"}</span>
            </button>
          )}
          <div className="flex items-center justify-between gap-3 px-3 py-2 text-sm text-slate-800">
            <span>Theme</span>
            <ThemeSwitch />
          </div>
          {supabase && session && (
            <>
              <div className="my-1 border-t border-slate-200" />
              <button type="button" role="menuitem" className={itemCls} onClick={signOut} disabled={leaving}>
                {leaving ? "Saving and signing out…" : "Sign out"}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

type Hit = NavItem & { group: string };

/** Search button, and the dialog it opens (also on Ctrl K / ⌘K): jump to a page, project or section. */
export function SearchButton({ hero, compact }: { hero?: boolean; compact?: boolean }) {
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [mac, setMac] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setMac(/Mac|iPhone|iPad/.test(navigator.platform)), 0);
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        // The header has a wide and a small search button; only the one on screen answers.
        if (!button.current?.getClientRects().length) return setOpen(false);
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener("keydown", onKey);
    };
  }, []);
  const key = mac ? "⌘K" : "Ctrl K";
  return (
    <>
      {compact ? (
        <button
          type="button"
          aria-label={`Search (${key})`}
          title={`Search (${key})`}
          ref={button}
          onClick={() => setOpen(true)}
          className={cx("grid h-10 w-10 place-items-center rounded-full", hero ? "text-[var(--f-hero-ink)] hover:bg-white/10" : "text-slate-600 hover:bg-slate-100")}
        >
          <SearchIcon />
        </button>
      ) : (
        <button
          type="button"
          ref={button}
          onClick={() => setOpen(true)}
          className={cx(
            "flex h-9 w-56 items-center gap-2 rounded-lg border px-3 text-sm",
            hero
              ? "border-[color-mix(in_srgb,var(--f-hero-ink)_25%,transparent)] text-[var(--f-hero-mut)] hover:text-[var(--f-hero-ink)]"
              : "border-slate-200 bg-slate-50 text-slate-500 hover:border-slate-300",
          )}
        >
          <SearchIcon />
          <span className="flex-1 text-left">Search</span>
          <kbd className={cx("rounded border px-1.5 font-sans text-[11px]", hero ? "border-current/30" : "border-slate-200 bg-white")}>{key}</kbd>
        </button>
      )}
      {/* On the page itself: inside the header, it would only cover the header. */}
      {open && (
        <Portal>
          <SearchDialog onClose={() => setOpen(false)} />
        </Portal>
      )}
    </>
  );
}

const SearchIcon = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
    <circle cx="11" cy="11" r="7" />
    <path d="M20 20l-3.5-3.5" />
  </svg>
);

function SearchDialog({ onClose }: { onClose: () => void }) {
  const role = useRole();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const [found, setFound] = useState<Hit[]>([]);
  const listId = useId();
  const box = useDialog(onClose);
  // Projects and sections (makers) or your template sections (users), loaded once per opening.
  useEffect(() => {
    let live = true;
    const load = role.isMaker
      ? Promise.all([store.listProjects(), store.listSections()]).then(([ps, ss]) => {
          const names = new Map(ps.map((p) => [p.id, p.kind === "blank" ? "Quick sections" : p.name]));
          return [
            ...ps.filter((p) => p.kind === "project").map((p) => ({ href: `/p/${p.id}`, label: p.name, hint: p.businessType, group: "Projects" })),
            ...ss.map((s) => ({ href: `/s/${s.id}`, label: s.title || "Untitled section", hint: names.get(s.projectId), group: "Sections" })),
          ];
        })
      : store.listFills().then((fs) => fs.map((f) => ({ href: `/f/${f.id}`, label: f.title || "Untitled", group: "My sections" })));
    load.then((h) => live && setFound(h)).catch(() => {});
    return () => {
      live = false;
    };
  }, [role.isMaker]);
  const hits = useMemo(() => {
    const pages = jumpPages(role.isMaker, role.isAdmin).map((p) => ({ ...p, group: "Go to" }));
    const all = [...pages, ...found].filter((h) => matches(q, h.label, h.hint));
    // At most 8 of each group, in group order.
    const seen: Record<string, number> = {};
    return all.filter((h) => (seen[h.group] = (seen[h.group] ?? 0) + 1) <= (q ? 8 : h.group === "Go to" ? 12 : 5));
  }, [q, found, role.isMaker, role.isAdmin]);
  const cur = Math.min(sel, Math.max(0, hits.length - 1));
  const go = (h?: Hit) => {
    if (!h) return;
    onClose();
    router.push(h.href);
  };
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/45 px-4 pt-[12vh]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} role="dialog" aria-modal="true" aria-label="Search" className="w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-[var(--f-shadow-lg)]">
        <div className="flex items-center gap-3 border-b border-slate-200 px-4 text-slate-500">
          <SearchIcon />
          <input
            autoFocus
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={hits.length ? `${listId}-${cur}` : undefined}
            aria-label="Search pages, projects and sections"
            placeholder={role.isMaker ? "Go to a page, project or section" : "Go to a page or one of your sections"}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setSel(0);
            }}
            onKeyDown={(e) => {
              const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
              if (step) {
                e.preventDefault();
                setSel(Math.max(0, Math.min(cur + step, hits.length - 1)));
              } else if (e.key === "Enter") {
                e.preventDefault();
                go(hits[cur]);
              }
            }}
            className="h-14 flex-1 bg-transparent text-base text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
          <kbd className="rounded border border-slate-200 px-1.5 text-[11px]">Esc</kbd>
        </div>
        <ul id={listId} role="listbox" aria-label="Results" className="max-h-[60vh] overflow-y-auto p-1.5">
          {hits.map((h, i) => (
            <SearchRow key={h.group + h.href} first={i === 0 || hits[i - 1].group !== h.group} group={h.group}>
              <li
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === cur}
                onMouseMove={() => setSel(i)}
                onClick={() => go(h)}
                className={cx("flex cursor-pointer items-baseline gap-3 rounded-lg px-3 py-2 text-sm", i === cur && "bg-slate-100")}
              >
                <span className="truncate font-medium">{h.label}</span>
                {h.hint && <span className="truncate text-xs text-slate-500">{h.hint}</span>}
              </li>
            </SearchRow>
          ))}
          {!hits.length && <li className="px-3 py-6 text-center text-sm text-slate-500">Nothing matches “{q}”.</li>}
        </ul>
      </div>
    </div>
  );
}

function SearchRow({ first, group, children }: { first: boolean; group: string; children: ReactNode }) {
  return (
    <>
      {first && (
        <li role="presentation" className="px-3 pb-1 pt-2 text-xs font-medium text-slate-500">
          {group}
        </li>
      )}
      {children}
    </>
  );
}
