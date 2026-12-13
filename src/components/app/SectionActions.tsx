"use client";
import { useEffect, useRef, useState } from "react";
import { duplicateSection, store } from "@/lib/storage";
import type { Section } from "@/lib/types";
import { Button, Input } from "../ui";

/** Title with a "⋯" menu (Rename, Duplicate, Move, Delete) for a section in a list. */
export function SectionActions({
  section,
  onRenamed,
  onDuplicated,
  onDeleted,
  onMoved,
  title,
}: {
  section: Section;
  onRenamed: (s: Section) => void;
  onDuplicated: (copy: Section) => void;
  onDeleted: (id: string) => void;
  /** Moves it between the Sections and Full page designs folders. */
  onMoved?: (s: Section) => void;
  /** How the title shows when it isn't being renamed. */
  title: React.ReactNode;
}) {
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(section.title);
  const [busy, setBusy] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // Close the menu on a click outside it or on Escape.
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenuOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      alert(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const saveName = () =>
    run(async () => {
      const t = name.trim();
      if (t && t !== section.title) {
        const next = { ...section, title: t };
        await store.saveSection(next);
        onRenamed({ ...next, updatedAt: Date.now() });
      }
      setRenaming(false);
    });

  const isPage = section.kind ? section.kind === "page" : (section as { folder?: string }).folder === "full-page";
  const item = "block w-full rounded-md px-3 py-1.5 text-left text-sm text-slate-700 hover:bg-slate-100 disabled:opacity-50";

  return (
    <div className="flex items-start gap-2">
      <div className="min-w-0 flex-1">
        {renaming ? (
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              saveName();
            }}
          >
            <Input
              autoFocus
              aria-label="Section name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setName(section.title);
                  setRenaming(false);
                }
              }}
              className="py-1.5"
            />
            <Button type="submit" className="px-2.5 py-1" disabled={busy}>
              Save
            </Button>
          </form>
        ) : (
          title
        )}
      </div>
      {!renaming && (
        <div className="relative shrink-0" ref={menuRef}>
          <button
            type="button"
            aria-label={`More actions for ${section.title}`}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            disabled={busy}
            onClick={() => setMenuOpen((o) => !o)}
            className="grid h-8 w-8 place-items-center rounded-full text-lg leading-none text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            ⋯
          </button>
          {menuOpen && (
            <div role="menu" className="absolute right-0 top-full z-20 mt-1 w-48 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg">
              <button role="menuitem" className={item} onClick={() => (setMenuOpen(false), setRenaming(true))}>
                Rename
              </button>
              <button
                role="menuitem"
                className={item}
                onClick={() =>
                  run(async () => {
                    setMenuOpen(false);
                    const copy = duplicateSection(section);
                    await store.saveSection(copy);
                    onDuplicated(copy);
                  })
                }
              >
                Duplicate
              </button>
              {onMoved && (
                <button
                  role="menuitem"
                  className={item}
                  onClick={() =>
                    run(async () => {
                      setMenuOpen(false);
                      const next: Section = { ...section, kind: isPage ? "section" : "page" };
                      await store.saveSection(next);
                      onMoved({ ...next, updatedAt: Date.now() });
                    })
                  }
                >
                  {isPage ? "Move to Sections" : "Move to Full page designs"}
                </button>
              )}
              <div className="my-1 border-t border-slate-200" />
              <button
                role="menuitem"
                className={item + " text-red-600 hover:bg-red-50"}
                onClick={() => {
                  setMenuOpen(false);
                  if (!window.confirm(`Delete "${section.title}"? Its designs, versions and chat go too. This can't be undone.`)) return;
                  run(async () => {
                    await store.deleteSection(section.id);
                    onDeleted(section.id);
                  });
                }}
              >
                Delete…
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
