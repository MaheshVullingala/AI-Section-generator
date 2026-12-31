import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown> & { data?: Record<string, unknown> };
/** A tiny stand-in for the database API: rows by id, and ids this person may not change. */
const db = vi.hoisted(() => ({
  rows: new Map<string, Row>(),
  locked: new Set<string>(),
  beforeInsert: null as null | (() => void),
  beforeUpdate: null as null | (() => void),
  insertError: null as null | { code: string; message: string },
  selectError: null as null | { code: string; message: string },
  selected: [] as string[],
}));

vi.mock("./supabase", () => {
  /** Collects filters, then runs when awaited, like the real query builder. */
  const query = (run: (match: (r: Row, id: string) => boolean) => { data: unknown; error: unknown }) => {
    const filters: ((r: Row, id: string) => boolean)[] = [];
    const q = {
      eq: (col: string, v: string) => (filters.push(col === "id" ? (_r, id) => id === v : (r) => String(r.data?.updatedAt) === v), q),
      is: (_col: string, v: null) => (filters.push((r) => (r.data?.updatedAt ?? null) === v), q),
      select: () => q,
      order: () => q,
      maybeSingle: async () => {
        const res = run((r, id) => filters.every((f) => f(r, id)));
        return { ...res, data: (res.data as unknown[] | null)?.[0] ?? null };
      },
      then: (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) => Promise.resolve(run((r, id) => filters.every((f) => f(r, id)))).then(ok, no),
    };
    return q;
  };
  const matching = (m: (r: Row, id: string) => boolean) => [...db.rows].filter(([id, r]) => m(r, id));
  return {
    supabase: {},
    sg: () => ({
      from: () => ({
        select: (cols: string) =>
          query((m) => {
            db.selected.push(cols);
            return db.selectError ? { data: null, error: db.selectError } : { data: matching(m).map(([, r]) => structuredClone(r)), error: null };
          }),
        update: (values: Row) =>
          query((m) => {
            db.beforeUpdate?.();
            const hit = matching(m).filter(([id]) => !db.locked.has(id));
            for (const [id, r] of hit) db.rows.set(id, { ...r, ...structuredClone(values) });
            return { data: hit.map(([id]) => ({ id })), error: null };
          }),
        delete: () =>
          query((m) => {
            const hit = matching(m).filter(([id]) => !db.locked.has(id));
            for (const [id] of hit) db.rows.delete(id);
            return { data: hit.map(([id]) => ({ id })), error: null };
          }),
        insert: async (row: Row & { id: string }) => {
          db.beforeInsert?.();
          if (db.insertError) return { data: null, error: db.insertError };
          if (db.rows.has(row.id)) return { data: null, error: { code: "23505", message: "duplicate key value" } };
          db.rows.set(row.id, structuredClone(row));
          return { data: null, error: null };
        },
        // The database refuses upserts of new rows (see saveRow), so saving must never use one.
        upsert: async () => ({ data: null, error: { code: "42501", message: "new row violates row-level security policy" } }),
      }),
    }),
  };
});

import { duplicateSection, newProject, newSection, store } from "./storage";
import type { Fill } from "./template/types";
import type { Section, SectionVersion } from "./types";

// Each test gets its own id: the store remembers what this tab made for as long as it is open.
let fill: Fill;
let n = 0;
const newFill = (): Fill => ({ id: `sg-new-${++n}`, templateId: "tpl", templateVersion: 1, title: "Mine", content: { values: {}, groups: {}, backgrounds: {}, brandMotions: {} }, createdAt: 1, updatedAt: 1 });
const version = (id: string): SectionVersion => ({ id, html: "", css: "", js: "", instruction: id, createdAt: 1 });
const stored = <T>(id: string) => db.rows.get(id)!.data as T;

beforeEach(() => {
  fill = newFill();
  db.rows.clear();
  db.locked.clear();
  db.beforeInsert = null;
  db.beforeUpdate = null;
  db.insertError = null;
  db.selectError = null;
  db.selected = [];
});

describe("saving to the shared database", () => {
  it("adds a new project and a new page made from a template", async () => {
    const p = newProject("Launch");
    await store.saveProject(p);
    await store.saveFill(fill);
    expect(db.rows.get(p.id)).toMatchObject({ name: "Launch", kind: "project", workspace_id: null });
    expect(db.rows.get(fill.id)).toMatchObject({ template_id: "tpl", title: "Mine" });
  });

  it("updates a row that is already there", async () => {
    await store.saveFill(fill);
    await store.saveFill({ ...fill, title: "Renamed" });
    expect(db.rows.size).toBe(1);
    expect(db.rows.get(fill.id)).toMatchObject({ title: "Renamed" });
  });

  it("updates a row stored without a time", async () => {
    db.rows.set(fill.id, { id: fill.id, data: { ...fill, updatedAt: undefined } });
    await store.saveFill({ ...(await store.getFill(fill.id))!, title: "Renamed" });
    expect(stored<Fill>(fill.id).title).toBe("Renamed");
  });

  it("still saves when another save adds the row first", async () => {
    db.beforeInsert = () => db.rows.set(fill.id, { id: fill.id, title: "First", data: { ...fill, title: "First" } });
    await store.saveFill({ ...fill, title: "Second" });
    expect(db.rows.get(fill.id)).toMatchObject({ title: "Second" });
  });

  it("doesn't bring back something that was deleted while it was open", async () => {
    await store.saveFill(fill);
    db.rows.delete(fill.id);
    await expect(store.saveFill({ ...fill, title: "Late autosave" })).rejects.toThrow(/deleted/);
    expect(db.rows.has(fill.id)).toBe(false);
  });

  it("says so in plain words when the person may not add the row", async () => {
    db.insertError = { code: "42501", message: "new row violates row-level security policy" };
    await expect(store.saveFill(fill)).rejects.toThrow(/don't have permission/);
  });

  it("says so when the person may not change the row", async () => {
    db.rows.set(fill.id, { id: fill.id, title: "Theirs", data: { ...fill } });
    db.locked.add(fill.id);
    const open = (await store.getFill(fill.id))!;
    await expect(store.saveFill({ ...open, title: "x" })).rejects.toThrow(/permission/);
    expect(db.rows.get(fill.id)).toMatchObject({ title: "Theirs" });
  });

  it("passes on other database errors", async () => {
    db.insertError = { code: "23503", message: "template is missing" };
    await expect(store.saveFill(fill)).rejects.toThrow("template is missing");
  });

  it("says so when a delete was refused, and not when it was already gone", async () => {
    await store.saveFill(fill);
    db.locked.add(fill.id);
    await expect(store.deleteFill(fill.id)).rejects.toThrow(/permission/);
    db.locked.clear();
    await store.deleteFill(fill.id);
    await store.deleteFill(fill.id);
    expect(db.rows.has(fill.id)).toBe(false);
  });
});

describe("two tabs or two people", () => {
  const setup = async () => {
    const s: Section = { ...newSection(newProject("P")), versions: [version("v1")] };
    await store.saveSection(s);
    return [(await store.getSection(s.id))!, (await store.getSection(s.id))!];
  };

  it("keeps a new version when another tab renames the section", async () => {
    const [a, b] = await setup();
    await store.saveSection({ ...a, versions: [...a.versions, version("v2")] });
    const out = await store.saveSection({ ...b, title: "Renamed" });
    expect(stored<Section>(a.id)).toMatchObject({ title: "Renamed", versions: [{ id: "v1" }, { id: "v2" }] });
    expect(out.versions).toHaveLength(2);
  });

  it("keeps merging for a tab that never picked up the other one's changes", async () => {
    const [a, b] = await setup();
    await store.saveSection({ ...a, versions: [...a.versions, version("v2")] });
    await store.saveSection({ ...b, title: "One" });
    await store.saveSection({ ...b, title: "Two" });
    expect(stored<Section>(a.id)).toMatchObject({ title: "Two", versions: [{ id: "v1" }, { id: "v2" }] });
  });

  it("merges a save that lands in between, and for something made in this tab", async () => {
    const s = { ...newSection(newProject("P")), versions: [version("v1")] };
    await store.saveSection(s);
    const other = (await store.getSection(s.id))!;
    await store.saveSection({ ...other, versions: [...other.versions, version("theirs")] });
    await store.saveSection({ ...s, title: "One" });
    await store.saveSection({ ...s, title: "Two" });
    expect(stored<Section>(s.id)).toMatchObject({ title: "Two", versions: [{ id: "v1" }, { id: "theirs" }] });
  });

  it("stores the newest of several quick saves", async () => {
    const [a] = await setup();
    await Promise.all(["1", "2", "3"].map((title) => store.saveSection({ ...a, title })));
    expect(stored<Section>(a.id).title).toBe("3");
  });

  it("keeps an unsaved change when a save fails and the next one works", async () => {
    const [a] = await setup();
    db.beforeUpdate = () => {
      db.beforeUpdate = null;
      throw new Error("offline");
    };
    const next = { ...a, title: "Kept" };
    await expect(store.saveSection(next)).rejects.toThrow("offline");
    await store.saveSection({ ...next, kind: "page" });
    expect(stored<Section>(a.id)).toMatchObject({ title: "Kept", kind: "page" });
  });
});

it("a passing database error doesn't switch the team features off", async () => {
  db.selectError = { code: "PGRST002", message: "Could not query the database for the schema cache. Retrying." };
  await expect(store.listProjects()).rejects.toThrow();
  db.selectError = null;
  await store.listProjects();
  expect(db.selected.at(-1)).toContain("workspace_id");
});

it("a copy of a section starts without the original's review", () => {
  const s = { ...newSection(newProject("P")), review: { status: "approved", templateId: "tpl" } as Section["review"] };
  expect(duplicateSection(s).review).toBeUndefined();
});
