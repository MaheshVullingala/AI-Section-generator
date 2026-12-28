import { beforeEach, describe, expect, it, vi } from "vitest";

/** A tiny stand-in for the database API: rows by id, and ids this person may not change. */
const db = vi.hoisted(() => ({ rows: new Map<string, Record<string, unknown>>(), locked: new Set<string>(), beforeInsert: null as null | (() => void), insertError: null as null | { code: string; message: string } }));

vi.mock("./supabase", () => ({
  supabase: {},
  sg: () => ({
    from: () => ({
      update: (values: Record<string, unknown>) => ({
        eq: (_col: string, id: string) => ({
          select: async () => {
            if (!db.rows.has(id) || db.locked.has(id)) return { data: [], error: null };
            db.rows.set(id, { ...db.rows.get(id), ...values });
            return { data: [{ id }], error: null };
          },
        }),
      }),
      insert: async (row: { id: string }) => {
        db.beforeInsert?.();
        if (db.insertError) return { data: null, error: db.insertError };
        if (db.rows.has(row.id)) return { data: null, error: { code: "23505", message: "duplicate key value" } };
        db.rows.set(row.id, row);
        return { data: null, error: null };
      },
      // The database refuses upserts of new rows (see saveRow), so saving must never use one.
      upsert: async () => ({ data: null, error: { code: "42501", message: "new row violates row-level security policy" } }),
    }),
  }),
}));

import { newProject, store } from "./storage";
import type { Fill } from "./template/types";

const fill: Fill = { id: "sg-1", templateId: "tpl", templateVersion: 1, title: "Mine", content: { values: {}, groups: {}, backgrounds: {}, brandMotions: {} }, createdAt: 1, updatedAt: 1 };

beforeEach(() => {
  db.rows.clear();
  db.locked.clear();
  db.beforeInsert = null;
  db.insertError = null;
});

describe("saving to the shared database", () => {
  it("adds a new project and a new page made from a template", async () => {
    const p = newProject("Launch");
    await store.saveProject(p);
    await store.saveFill(fill);
    expect(db.rows.get(p.id)).toMatchObject({ name: "Launch", kind: "project", workspace_id: null });
    expect(db.rows.get("sg-1")).toMatchObject({ template_id: "tpl", title: "Mine" });
  });

  it("updates a row that is already there", async () => {
    await store.saveFill(fill);
    await store.saveFill({ ...fill, title: "Renamed" });
    expect(db.rows.size).toBe(1);
    expect(db.rows.get("sg-1")).toMatchObject({ title: "Renamed" });
  });

  it("still saves when another save adds the row first", async () => {
    db.beforeInsert = () => db.rows.set("sg-1", { id: "sg-1", title: "First" });
    await store.saveFill({ ...fill, title: "Second" });
    expect(db.rows.get("sg-1")).toMatchObject({ title: "Second" });
  });

  it("says so when the person may not change the row", async () => {
    db.rows.set("sg-1", { id: "sg-1", title: "Theirs" });
    db.locked.add("sg-1");
    await expect(store.saveFill(fill)).rejects.toThrow(/permission/);
    expect(db.rows.get("sg-1")).toMatchObject({ title: "Theirs" });
  });

  it("passes on other database errors", async () => {
    db.insertError = { code: "23503", message: "template is missing" };
    await expect(store.saveFill(fill)).rejects.toThrow("template is missing");
  });
});
