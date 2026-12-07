"use client";
import { useState } from "react";
import { duplicateSection, store } from "@/lib/storage";
import type { Section } from "@/lib/types";
import { Button, Input } from "../ui";

/** Title with Rename, Duplicate and Delete for a section in a list. */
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

  return (
    <div className="space-y-2">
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
      <div className="flex flex-wrap gap-1 whitespace-nowrap">
        {!renaming && (
          <Button variant="ghost" className="px-2 py-1 text-[11px]" disabled={busy} onClick={() => setRenaming(true)}>
            Rename
          </Button>
        )}
        <Button
          variant="ghost"
          className="px-2 py-1 text-[11px]"
          disabled={busy}
          onClick={() =>
            run(async () => {
              const copy = duplicateSection(section);
              await store.saveSection(copy);
              onDuplicated(copy);
            })
          }
        >
          Duplicate
        </Button>
        {onMoved && (
          <Button
            variant="ghost"
            className="px-2 py-1 text-[11px]"
            disabled={busy}
            onClick={() =>
              run(async () => {
                const page = section.kind ? section.kind === "page" : (section as { folder?: string }).folder === "full-page";
                const next: Section = { ...section, kind: page ? "section" : "page" };
                await store.saveSection(next);
                onMoved({ ...next, updatedAt: Date.now() });
              })
            }
          >
            {(section.kind ? section.kind === "page" : (section as { folder?: string }).folder === "full-page") ? "Move to Sections" : "Move to Full pages"}
          </Button>
        )}
        <Button
          variant="danger"
          className="ml-auto px-2 py-1 text-[11px]"
          disabled={busy}
          onClick={() => {
            if (!window.confirm(`Delete "${section.title}"? Its designs, versions and chat go too. This can't be undone.`)) return;
            run(async () => {
              await store.deleteSection(section.id);
              onDeleted(section.id);
            });
          }}
        >
          Delete
        </Button>
      </div>
    </div>
  );
}
