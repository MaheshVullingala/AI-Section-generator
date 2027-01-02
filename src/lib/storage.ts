"use client";
import { merge3 } from "./merge";
import { sg, supabase } from "./supabase";
import { compileScene } from "./scene/compile";
import { emptyDesignSystem, uid } from "./tokens";
import type { Fill, Template } from "./template/types";
import type { Access, Project, Section, SectionSpec, Share } from "./types";

export type ShareKind = "project" | "fill";
export interface Person {
  email: string;
  role: string;
}

/**
 * Storage for projects and sections. The UI only talks to the `Store` interface,
 * so the local implementation below can be swapped for a shared (Supabase) one.
 */
export interface Store {
  listProjects(): Promise<Project[]>;
  getProject(id: string): Promise<Project | null>;
  /**
   * Every save resolves to what was stored: your changes, plus anything saved by another tab or
   * person since you loaded it. It only rejects when nothing was stored.
   */
  saveProject(p: Project): Promise<Project>;
  deleteProject(id: string): Promise<void>;
  listSections(projectId?: string): Promise<Section[]>;
  countSections(projectId: string): Promise<number>;
  getSection(id: string): Promise<Section | null>;
  saveSection(s: Section): Promise<Section>;
  deleteSection(id: string): Promise<void>;
  /** Approved and retired templates (people who aren't admins only get approved ones). */
  listTemplates(): Promise<Template[]>;
  getTemplate(id: string): Promise<Template | null>;
  saveTemplate(t: Template): Promise<Template>;
  /** Sections made from templates: your own, or everyone's for admins. */
  listFills(): Promise<Fill[]>;
  getFill(id: string): Promise<Fill | null>;
  saveFill(f: Fill): Promise<Fill>;
  deleteFill(id: string): Promise<void>;
  /** Everyone with a role, for the Share dialog. */
  listPeople(): Promise<Person[]>;
  listShares(kind: ShareKind, id: string): Promise<Share[]>;
  setShare(kind: ShareKind, id: string, email: string, access: Access): Promise<void>;
  removeShare(kind: ShareKind, id: string, email: string): Promise<void>;
}

/** Fields read from columns, never kept in the stored jsonb. */
function stripProject(p: Project): Project {
  const { access: _a, ownerId: _o, ...rest } = p;
  void _a;
  void _o;
  return rest;
}
function stripFill(f: Fill): Fill {
  const { access: _a, ownerId: _o, ...rest } = f;
  void _a;
  void _o;
  return rest;
}

const P_KEY = "sg.projects.v2";
const S_KEY = "sg.sections.v2";
const T_KEY = "sg.templates.v1";
const F_KEY = "sg.fills.v1";

function read<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T[]) : [];
  } catch {
    return [];
  }
}
function write<T>(key: string, items: T[]) {
  try {
    localStorage.setItem(key, JSON.stringify(items));
  } catch {
    throw new Error("Browser storage is full. Delete some sections or reference images and try again.");
  }
}

/**
 * Where an open object came from. It rides along on copies ({...section, title}) and is never
 * stored, so each save knows what this copy started from and what the database had then.
 * After a save, `base` is what was sent, so older copies of the object still merge correctly.
 */
type Item = { id: string; updatedAt: number };
interface Origin {
  id: string;
  base: Item;
  stored: Item;
}
const ORIGIN = Symbol("origin");
/** Origins of objects made in this tab, which carry none until they're loaded again. */
const made = new Map<string, Origin>();
function seen<T extends Item>(item: T): T {
  return { ...item, [ORIGIN]: { id: item.id, base: item, stored: item } satisfies Origin };
}
function originOf(item: Item): Origin | undefined {
  const own = (item as Item & { [ORIGIN]?: Origin })[ORIGIN];
  return own?.id === item.id ? own : made.get(item.id);
}

/** How saveMerged reads and writes one row. */
interface RowIO<T extends Item> {
  read(): Promise<T | null>;
  /** Replaces the row if it still has this updatedAt; false when it doesn't. */
  replace(next: T, updatedAt: number | undefined): Promise<boolean>;
  /** Adds the row; false when it's already there. */
  add(next: T): Promise<boolean>;
}
/** The save can't work however often it is tried: no permission, or deleted. */
export class SaveRefused extends Error {}
const GONE = "This couldn't be saved. It was deleted, or you don't have permission to change it.";
const REFUSED = "This couldn't be saved. You don't have permission to add or change it here.";

async function saveMerged<T extends Item>(mine: T, row: RowIO<T>): Promise<T> {
  const origin = originOf(mine);
  const done = (stored: T) => {
    if (origin) Object.assign(origin, { base: mine, stored });
    else made.set(mine.id, { id: mine.id, base: mine, stored });
    return seen(stored);
  };
  const stamp = (v: T, after = 0) => ({ ...v, updatedAt: Math.max(Date.now(), after + 1) });
  let theirs = origin?.stored as T | undefined;
  if (!theirs) {
    const next = stamp(mine);
    if (await row.add(next)) return done(next);
    // Added by another save a moment ago: that one is what we now update.
    theirs = (await row.read()) ?? undefined;
    if (!theirs) throw new SaveRefused(REFUSED);
  }
  // Each round means someone else saved in between, so a few are plenty.
  for (let i = 0; i < 5; i++) {
    const next = stamp(merge3(origin?.base as T | undefined, mine, theirs), theirs.updatedAt);
    if (await row.replace(next, theirs.updatedAt)) return done(next);
    const now: T | null = await row.read();
    if (!now) throw new SaveRefused(GONE);
    if (now.updatedAt === theirs.updatedAt) throw new SaveRefused(origin ? GONE : REFUSED);
    theirs = now;
  }
  throw new Error("This couldn't be saved because it keeps changing somewhere else. Try again in a moment.");
}

/** Saves of the same object run one after another, so an older one can't land last. */
const queues = new Map<string, Promise<unknown>>();
function inTurn<T>(id: string, fn: () => Promise<T>): Promise<T> {
  const run = (queues.get(id) ?? Promise.resolve()).then(fn, fn);
  const tail = run.catch(() => {});
  queues.set(id, tail);
  tail.then(() => queues.get(id) === tail && queues.delete(id));
  return run;
}

const saveLocal = <T extends Item>(key: string, item: T) =>
  inTurn(item.id, () => {
    const all = () => read<T>(key);
    const put = (next: T) => write(key, [next, ...all().filter((x) => x.id !== next.id)]);
    return saveMerged(item, {
      read: async () => all().find((x) => x.id === item.id) ?? null,
      replace: async (next, updatedAt) => {
        const cur = all().find((x) => x.id === item.id);
        if (!cur || cur.updatedAt !== updatedAt) return false;
        put(next);
        return true;
      },
      add: async (next) => {
        if (all().some((x) => x.id === item.id)) return false;
        put(next);
        return true;
      },
    });
  });
const readLocal = <T extends Item>(key: string) => read<T>(key).map(seen).sort(byUpdated);
const findLocal = <T extends Item>(key: string, id: string) => {
  const item = read<T>(key).find((x) => x.id === id);
  return item ? seen(item) : null;
};
const byUpdated = <T extends { updatedAt: number }>(a: T, b: T) => b.updatedAt - a.updatedAt;

export const localStore: Store = {
  async listProjects() {
    return readLocal<Project>(P_KEY);
  },
  async getProject(id) {
    return findLocal<Project>(P_KEY, id);
  },
  async saveProject(p) {
    return saveLocal(P_KEY, p);
  },
  async deleteProject(id) {
    write(P_KEY, read<Project>(P_KEY).filter((x) => x.id !== id));
    write(S_KEY, read<Section>(S_KEY).filter((x) => x.projectId !== id));
  },
  async listSections(projectId) {
    return readLocal<Section>(S_KEY).filter((s) => !projectId || s.projectId === projectId);
  },
  async countSections(projectId) {
    return read<Section>(S_KEY).filter((s) => s.projectId === projectId).length;
  },
  async getSection(id) {
    return findLocal<Section>(S_KEY, id);
  },
  async saveSection(s) {
    return saveLocal(S_KEY, s);
  },
  async deleteSection(id) {
    write(S_KEY, read<Section>(S_KEY).filter((x) => x.id !== id));
  },
  async listTemplates() {
    return readLocal<Template>(T_KEY);
  },
  async getTemplate(id) {
    return findLocal<Template>(T_KEY, id);
  },
  async saveTemplate(t) {
    return saveLocal(T_KEY, t);
  },
  async listFills() {
    return readLocal<Fill>(F_KEY);
  },
  async getFill(id) {
    return findLocal<Fill>(F_KEY, id);
  },
  async saveFill(f) {
    return saveLocal(F_KEY, f);
  },
  async deleteFill(id) {
    write(F_KEY, read<Fill>(F_KEY).filter((x) => x.id !== id));
  },
  // This browser only: nobody to share with.
  async listPeople() {
    return [];
  },
  async listShares() {
    return [];
  },
  async setShare() {
    throw new Error("Sharing needs the shared database. Set up Supabase to share with your team.");
  },
  async removeShare() {},
};

/** Rows hold the whole object as jsonb, plus a few columns for listing and filtering. */
type Row<T> = { data: T };
function check<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
}

type ProjectRow = { data: Project; workspace_id?: string | null; created_by?: string | null; access?: Access | null };
type FillRow = { data: Fill; created_by?: string | null; access?: Access | null };
const PROJECT_COLS = "data, workspace_id, created_by, access:project_my_access";
const FILL_COLS = "data, created_by, access:fill_my_access";
/**
 * Until the team-roles migration (20261216000000) runs, the workspace and access columns don't
 * exist. Then reads fall back to the plain data column, and the app works as it did before.
 */
let teamSchema = true;
// Exact codes only: "schema cache" also shows up in passing errors, which must not turn these features off.
const missingColumn = (e: { message: string; code?: string } | null) => !!e && ["42703", "PGRST204", "PGRST200"].includes(e.code ?? "");

async function selectRows<R>(cols: string, build: (cols: string) => PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>): Promise<R> {
  if (teamSchema) {
    const res = await build(cols);
    if (!missingColumn(res.error)) return check(res as { data: R | null; error: { message: string } | null });
    teamSchema = false;
  }
  return check((await build("data")) as { data: R | null; error: { message: string } | null });
}
const fromProjectRow = (r: ProjectRow): Project => ({
  ...r.data,
  ...(r.workspace_id !== undefined ? { workspaceId: r.workspace_id } : {}),
  ...(r.created_by ? { ownerId: r.created_by } : {}),
  ...(r.access ? { access: r.access } : {}),
});
const fromFillRow = (r: FillRow): Fill => ({ ...r.data, ...(r.created_by ? { ownerId: r.created_by } : {}), ...(r.access ? { access: r.access } : {}) });
/** One row as the app sees it, or null when it's gone or you can't open it. */
const fetchProject = async (id: string) => {
  const row = await selectRows<ProjectRow | null>(PROJECT_COLS, (c) => sg().from("projects").select(c).eq("id", id).maybeSingle());
  return row && fromProjectRow(row);
};
const fetchFill = async (id: string) => {
  const row = await selectRows<FillRow | null>(FILL_COLS, (c) => sg().from("fills").select(c).eq("id", id).maybeSingle());
  return row && fromFillRow(row);
};
const fetchData = async <T,>(table: "sections" | "templates", id: string) =>
  (check(await sg().from(table).select("data").eq("id", id).maybeSingle()) as Row<T> | null)?.data ?? null;
const shareTable = (kind: ShareKind) => (kind === "project" ? "project_shares" : "fill_shares");
const shareKey = (kind: ShareKind) => (kind === "project" ? "project_id" : "fill_id");

type Table = "projects" | "sections" | "templates" | "fills";
/**
 * Saves one row: adds it when it's new, or updates it if nobody saved it since (and merges when
 * they did). Not an upsert: Postgres also checks an upserted row against the table's read rule,
 * and that rule looks the row up by id, so a row that didn't exist yet was always refused.
 */
function saveRow<T extends Item>(table: Table, item: T, fetch: (id: string) => Promise<T | null>, columns: (next: T) => Record<string, unknown>, strip: (v: T) => T = (v) => v): Promise<T> {
  return inTurn(item.id, () =>
    saveMerged<T>(item, {
      read: () => fetch(item.id),
      replace: async (next, updatedAt) => {
        const q = sg().from(table).update({ ...columns(next), data: strip(next) }).eq("id", item.id);
        const same = updatedAt === undefined ? q.is("data->>updatedAt", null) : q.eq("data->>updatedAt", String(updatedAt));
        return check(await same.select("id"))!.length > 0;
      },
      add: async (next) => {
        const { error } = await sg().from(table).insert({ id: item.id, ...columns(next), data: strip(next) });
        if (!error) return true;
        if (error.code === "23505") return false; // already there
        throw error.code === "42501" ? new SaveRefused(REFUSED) : new Error(error.message);
      },
    }),
  );
}

/** Deletes one row, and says so when the database refused (it reports that as "0 rows", not as an error). */
async function deleteRow(table: Table, id: string): Promise<void> {
  if (check(await sg().from(table).delete().eq("id", id).select("id"))!.length) return;
  if (check(await sg().from(table).select("id").eq("id", id).maybeSingle())) throw new Error("You don't have permission to delete this. Ask its owner or an admin.");
}

/** Shared store in the section_gen schema of Imagio's Supabase database. */
export const supabaseStore: Store = {
  async listProjects() {
    const rows = await selectRows<ProjectRow[]>(PROJECT_COLS, (c) => sg().from("projects").select(c).order("updated_at", { ascending: false }));
    return rows.map((r) => seen(fromProjectRow(r)));
  },
  async getProject(id) {
    const p = await fetchProject(id);
    return p && seen(p);
  },
  async saveProject(p) {
    return saveRow("projects", p, fetchProject, (n) => ({ kind: n.kind, name: n.name, ...(teamSchema && n.workspaceId !== undefined ? { workspace_id: n.workspaceId } : {}) }), stripProject);
  },
  async deleteProject(id) {
    await deleteRow("projects", id); // sections cascade
  },
  async listSections(projectId) {
    let q = sg().from("sections").select("data").order("updated_at", { ascending: false });
    if (projectId) q = q.eq("project_id", projectId);
    return check(await q)!.map((r: Row<Section>) => seen(r.data));
  },
  async countSections(projectId) {
    const { count, error } = await sg().from("sections").select("id", { count: "exact", head: true }).eq("project_id", projectId);
    if (error) throw error;
    return count ?? 0;
  },
  async getSection(id) {
    const s = await fetchData<Section>("sections", id);
    return s && seen(s);
  },
  async saveSection(s) {
    return saveRow("sections", s, (id) => fetchData<Section>("sections", id), (n) => ({ project_id: n.projectId, title: n.title }));
  },
  async deleteSection(id) {
    await deleteRow("sections", id);
  },
  async listTemplates() {
    return check(await sg().from("templates").select("data").order("updated_at", { ascending: false }))!.map((r: Row<Template>) => seen(r.data));
  },
  async getTemplate(id) {
    const t = await fetchData<Template>("templates", id);
    return t && seen(t);
  },
  async saveTemplate(t) {
    return saveRow("templates", t, (id) => fetchData<Template>("templates", id), (n) => ({ title: n.title, status: n.status, project_id: n.projectId }));
  },
  async listFills() {
    const rows = await selectRows<FillRow[]>(FILL_COLS, (c) => sg().from("fills").select(c).order("updated_at", { ascending: false }));
    return rows.map((r) => seen(fromFillRow(r)));
  },
  async getFill(id) {
    const f = await fetchFill(id);
    return f && seen(f);
  },
  async saveFill(f) {
    return saveRow("fills", f, fetchFill, (n) => ({ template_id: n.templateId, title: n.title }), stripFill);
  },
  async deleteFill(id) {
    await deleteRow("fills", id);
  },
  async listPeople() {
    return (check(await sg().rpc("team_people")) as Person[] | null) ?? [];
  },
  async listShares(kind, id) {
    return (check(await sg().from(shareTable(kind)).select("email, access").eq(shareKey(kind), id).order("email")) as Share[] | null) ?? [];
  },
  async setShare(kind, id, email, access) {
    const shared_by = (await supabase?.auth.getUser())?.data.user?.email?.toLowerCase() ?? null;
    check(await sg().from(shareTable(kind)).upsert({ [shareKey(kind)]: id, email: email.trim().toLowerCase(), access, shared_by }, { onConflict: `${shareKey(kind)},email` }));
  },
  async removeShare(kind, id, email) {
    check(await sg().from(shareTable(kind)).delete().eq(shareKey(kind), id).eq("email", email));
  },
};

/** The store the app uses: shared Supabase when configured, otherwise this browser only. */
export const store: Store = supabase ? supabaseStore : localStore;

export function newProject(name: string, kind: Project["kind"] = "project", workspaceId: string | null = null): Project {
  const now = Date.now();
  return {
    id: uid("p"),
    name,
    kind,
    workspaceId,
    businessType: "",
    businessDescription: "",
    designSystem: emptyDesignSystem(kind === "blank" ? "Default" : `${name} design system`),
    defaults: { accessibility: "WCAG 2.2 AA", targetCms: "Any / plain HTML", allowJs: true, darkMode: false },
    createdAt: now,
    updatedAt: now,
  };
}

export function specForProject(project: Project): SectionSpec {
  return {
    businessType: project.businessType,
    businessDescription: project.businessDescription,
    sectionType: "Custom",
    answers: {},
    followUps: [],
    content: { mode: "generate", copy: "", images: "", ctas: "" },
    interactions: [],
    extraInteractionNotes: "",
    constraints: { ...project.defaults },
    breakpoints: project.designSystem.breakpoints,
  };
}

export function newSection(project: Project, title = "Untitled section"): Section {
  return {
    id: uid("sg").replace("_", "-"),
    projectId: project.id,
    title,
    designSystemId: project.designSystem.id,
    spec: specForProject(project),
    versions: [],
    messages: [],
    variants: [],
    updatedAt: Date.now(),
  };
}

/**
 * A copy of a section under a new id. Its code is rebuilt for the new root class. The review stays
 * with the original: approving the copy would otherwise publish over the original's template.
 */
export function duplicateSection(s: Section): Section {
  const id = uid("sg").replace("_", "-");
  const swap = (t: string) => t.split(s.id).join(id);
  return {
    ...structuredClone(s),
    id,
    title: `${s.title} (copy)`,
    review: undefined,
    versions: s.versions.map((v) => (v.scene ? { ...v, ...compileScene(v.scene, { rootClass: id }) } : { ...v, html: swap(v.html), css: swap(v.css), js: swap(v.js) })),
    updatedAt: Date.now(),
  };
}

/**
 * The "Quick sections" project that holds blank sections: one you can edit, preferably in the
 * given workspace. Made in that workspace (or your Personal space) when there isn't one.
 */
export async function blankProject(workspaceId: string | null = null): Promise<Project> {
  const mine = (await store.listProjects()).filter((p) => p.kind === "blank" && p.access !== "view");
  const existing = mine.find((p) => (p.workspaceId ?? null) === workspaceId) ?? (workspaceId === null ? mine[0] : undefined);
  if (existing) return existing;
  const p = newProject("Quick sections", "blank", workspaceId);
  return store.saveProject(p);
}
