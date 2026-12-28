"use client";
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
  saveProject(p: Project): Promise<void>;
  deleteProject(id: string): Promise<void>;
  listSections(projectId?: string): Promise<Section[]>;
  getSection(id: string): Promise<Section | null>;
  saveSection(s: Section): Promise<void>;
  deleteSection(id: string): Promise<void>;
  /** Approved and retired templates (people who aren't admins only get approved ones). */
  listTemplates(): Promise<Template[]>;
  getTemplate(id: string): Promise<Template | null>;
  saveTemplate(t: Template): Promise<void>;
  /** Sections made from templates: your own, or everyone's for admins. */
  listFills(): Promise<Fill[]>;
  getFill(id: string): Promise<Fill | null>;
  saveFill(f: Fill): Promise<void>;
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
const byUpdated = <T extends { updatedAt: number }>(a: T, b: T) => b.updatedAt - a.updatedAt;

export const localStore: Store = {
  async listProjects() {
    return read<Project>(P_KEY).sort(byUpdated);
  },
  async getProject(id) {
    return read<Project>(P_KEY).find((p) => p.id === id) ?? null;
  },
  async saveProject(p) {
    write(P_KEY, [{ ...p, updatedAt: Date.now() }, ...read<Project>(P_KEY).filter((x) => x.id !== p.id)]);
  },
  async deleteProject(id) {
    write(P_KEY, read<Project>(P_KEY).filter((x) => x.id !== id));
    write(S_KEY, read<Section>(S_KEY).filter((x) => x.projectId !== id));
  },
  async listSections(projectId) {
    return read<Section>(S_KEY)
      .filter((s) => !projectId || s.projectId === projectId)
      .sort(byUpdated);
  },
  async getSection(id) {
    return read<Section>(S_KEY).find((s) => s.id === id) ?? null;
  },
  async saveSection(s) {
    write(S_KEY, [{ ...s, updatedAt: Date.now() }, ...read<Section>(S_KEY).filter((x) => x.id !== s.id)]);
  },
  async deleteSection(id) {
    write(S_KEY, read<Section>(S_KEY).filter((x) => x.id !== id));
  },
  async listTemplates() {
    return read<Template>(T_KEY).sort(byUpdated);
  },
  async getTemplate(id) {
    return read<Template>(T_KEY).find((t) => t.id === id) ?? null;
  },
  async saveTemplate(t) {
    write(T_KEY, [{ ...t, updatedAt: Date.now() }, ...read<Template>(T_KEY).filter((x) => x.id !== t.id)]);
  },
  async listFills() {
    return read<Fill>(F_KEY).sort(byUpdated);
  },
  async getFill(id) {
    return read<Fill>(F_KEY).find((f) => f.id === id) ?? null;
  },
  async saveFill(f) {
    write(F_KEY, [{ ...f, updatedAt: Date.now() }, ...read<Fill>(F_KEY).filter((x) => x.id !== f.id)]);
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
const missingColumn = (e: { message: string; code?: string } | null) => !!e && (e.code === "42703" || e.code === "PGRST204" || /column|project_my_access|fill_my_access|schema cache/i.test(e.message));

async function selectRows<R>(cols: string, build: (cols: string) => PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>): Promise<R> {
  if (teamSchema) {
    const res = await build(cols);
    if (!missingColumn(res.error)) return check(res as { data: R | null; error: { message: string } | null });
    teamSchema = false;
  }
  return check((await build("data")) as { data: R | null; error: { message: string } | null });
}
const fromProjectRow = (r: ProjectRow): Project => seen({
  ...r.data,
  ...(r.workspace_id !== undefined ? { workspaceId: r.workspace_id } : {}),
  ...(r.created_by ? { ownerId: r.created_by } : {}),
  ...(r.access ? { access: r.access } : {}),
});
const fromFillRow = (r: FillRow): Fill => seen({ ...r.data, ...(r.created_by ? { ownerId: r.created_by } : {}), ...(r.access ? { access: r.access } : {}) });
const shareTable = (kind: ShareKind) => (kind === "project" ? "project_shares" : "fill_shares");
const shareKey = (kind: ShareKind) => (kind === "project" ? "project_id" : "fill_id");

/** Ids of everything this tab has loaded or saved, to tell a new object from one that was deleted meanwhile. */
const known = new Set<string>();
function seen<T extends { id: string }>(item: T): T {
  known.add(item.id);
  return item;
}

/**
 * Saves one row: updates it, or adds it when it's new. Not an upsert: Postgres also checks an
 * upserted row against the table's read rule, and that rule looks the row up by id, so a row
 * that didn't exist yet was always refused.
 */
async function saveRow(table: "projects" | "sections" | "templates" | "fills", row: { id: string } & Record<string, unknown>): Promise<void> {
  const { id, ...values } = row;
  const update = async () => check(await sg().from(table).update(values).eq("id", id).select("id"))!.length > 0;
  if (!(await update())) {
    // Loaded earlier but not updatable now: adding it again would bring back something deleted.
    if (known.has(id)) throw new Error("This couldn't be saved. It was deleted, or you don't have permission to change it.");
    const { error } = await sg().from(table).insert(row);
    // 23505: another save added the same row a moment ago, so update that one.
    if (error && !(error.code === "23505" && (await update())))
      throw new Error(error.code === "42501" || error.code === "23505" ? "This couldn't be saved. You don't have permission to add or change it here." : error.message);
  }
  known.add(id);
}

/** Shared store in the section_gen schema of Imagio's Supabase database. */
export const supabaseStore: Store = {
  async listProjects() {
    const rows = await selectRows<ProjectRow[]>(PROJECT_COLS, (c) => sg().from("projects").select(c).order("updated_at", { ascending: false }));
    return rows.map(fromProjectRow);
  },
  async getProject(id) {
    const row = await selectRows<ProjectRow | null>(PROJECT_COLS, (c) => sg().from("projects").select(c).eq("id", id).maybeSingle());
    return row ? fromProjectRow(row) : null;
  },
  async saveProject(p) {
    const data = { ...stripProject(p), updatedAt: Date.now() };
    const row: { id: string } & Record<string, unknown> = { id: p.id, kind: p.kind, name: p.name, data };
    if (teamSchema && p.workspaceId !== undefined) row.workspace_id = p.workspaceId;
    await saveRow("projects", row);
  },
  async deleteProject(id) {
    check(await sg().from("projects").delete().eq("id", id)); // sections cascade
  },
  async listSections(projectId) {
    let q = sg().from("sections").select("data").order("updated_at", { ascending: false });
    if (projectId) q = q.eq("project_id", projectId);
    return check(await q)!.map((r: Row<Section>) => seen(r.data));
  },
  async getSection(id) {
    const row = check(await sg().from("sections").select("data").eq("id", id).maybeSingle()) as Row<Section> | null;
    return row ? seen(row.data) : null;
  },
  async saveSection(s) {
    const data = { ...s, updatedAt: Date.now() };
    await saveRow("sections", { id: s.id, project_id: s.projectId, title: s.title, data });
  },
  async deleteSection(id) {
    check(await sg().from("sections").delete().eq("id", id));
  },
  async listTemplates() {
    return check(await sg().from("templates").select("data").order("updated_at", { ascending: false }))!.map((r: Row<Template>) => seen(r.data));
  },
  async getTemplate(id) {
    const row = check(await sg().from("templates").select("data").eq("id", id).maybeSingle()) as Row<Template> | null;
    return row ? seen(row.data) : null;
  },
  async saveTemplate(t) {
    const data = { ...t, updatedAt: Date.now() };
    await saveRow("templates", { id: t.id, title: t.title, status: t.status, project_id: t.projectId, data });
  },
  async listFills() {
    const rows = await selectRows<FillRow[]>(FILL_COLS, (c) => sg().from("fills").select(c).order("updated_at", { ascending: false }));
    return rows.map(fromFillRow);
  },
  async getFill(id) {
    const row = await selectRows<FillRow | null>(FILL_COLS, (c) => sg().from("fills").select(c).eq("id", id).maybeSingle());
    return row ? fromFillRow(row) : null;
  },
  async saveFill(f) {
    const data = { ...stripFill(f), updatedAt: Date.now() };
    await saveRow("fills", { id: f.id, template_id: f.templateId, title: f.title, data });
  },
  async deleteFill(id) {
    check(await sg().from("fills").delete().eq("id", id));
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

/** A copy of a section under a new id. Its code is rebuilt for the new root class. */
export function duplicateSection(s: Section): Section {
  const id = uid("sg").replace("_", "-");
  const swap = (t: string) => t.split(s.id).join(id);
  return {
    ...structuredClone(s),
    id,
    title: `${s.title} (copy)`,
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
  await store.saveProject(p);
  return p;
}
