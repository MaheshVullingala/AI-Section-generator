"use client";
import { useUnsaved, whileBusy } from "@/lib/unsaved";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { publishAllowance } from "@/lib/allowance";
import { buildSnippet, buildStandalonePage, downloadFile } from "@/lib/export";
import { cropFigure, MAX_PAGES, openPdf, readPage } from "@/lib/pdf/read";
import { renderPdfDoc } from "@/lib/pdf/render";
import { BUILTIN_TEMPLATES, ROLE_LABELS, ROLES, cleanStyle, type PdfStyle, type PdfTemplate, type Role } from "@/lib/pdf/templates";
import { mergeParts, PAGES_PER_REQUEST, type DocPart, type PdfBlock, type PdfDoc } from "@/lib/pdf/types";
import { blankProject, newSection, store } from "@/lib/storage";
import { authHeaders, supabase } from "@/lib/supabase";
import { makeZip } from "@/lib/thumbs/zip";
import { DEFAULT_BREAKPOINTS, emptyDesignSystem, uid } from "@/lib/tokens";
import type { Project, Section } from "@/lib/types";
import { uploadImage } from "@/lib/upload";
import { useRole } from "../app/AuthGate";
import { Preview } from "../Preview";
import { Button, Card, Chip, Field, Input, Select, Spinner, Textarea, cx } from "../ui";
import { ContentEditor } from "./ContentEditor";

/** Rough Claude cost per page on Sonnet, from test runs (picture + text in, blocks out). Opus is about twice that. */
const COST_PER_PAGE = 0.015;
const TEMPLATE_COST = 0.06;

type Status = "queued" | "working" | "done" | "error";
interface Item {
  id: string;
  /** Section id once saved (also the page's root CSS class). */
  root: string;
  name: string;
  file: File | null;
  pages: number;
  status: Status;
  progress: string;
  doc?: PdfDoc;
  template?: PdfTemplate;
  error?: string;
  cost: number;
  section?: Section;
  dirty?: boolean;
}

const slugify = (s: string) => s.toLowerCase().replace(/\.pdf$/i, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "document";
const money = (n: number) => (n < 0.01 ? "under $0.01" : `$${n.toFixed(2)}`);

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await whileBusy(fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...(await authHeaders()) }, body: JSON.stringify(body) }));
  const data = await res.json().catch(() => ({ error: `The server answered ${res.status}.` }));
  publishAllowance(data.allowance);
  if (!res.ok) throw new Error(data.error ?? `The server answered ${res.status}.`);
  return data as T;
}

/** A short description of a block, so Claude can tell whether the next pages carry it on. */
function blockHint(b: PdfBlock | undefined): string {
  if (!b) return "";
  if (b.type === "table") return `a table with columns ${b.header.join(" | ")} (last row: ${b.rows[b.rows.length - 1]?.join(" | ") ?? ""})`;
  if (b.type === "list") return `a list ending "${b.items[b.items.length - 1]?.slice(-160) ?? ""}"`;
  if (b.type === "specs") return `a spec list ending "${b.items[b.items.length - 1]?.label ?? ""}"`;
  if (b.type === "paragraph") return `a paragraph ending "${b.text.slice(-200)}"`;
  return `a ${b.type}`;
}

function outlineOf(doc: PdfDoc): string {
  const count: Record<string, number> = {};
  for (const b of doc.blocks) count[b.type] = (count[b.type] ?? 0) + 1;
  const heads = doc.blocks.filter((b) => b.type === "heading" && b.level === 2).map((b) => (b as { text: string }).text);
  return `"${doc.title}"${doc.eyebrow ? ` (${doc.eyebrow})` : ""}, ${doc.source.pages} pages; blocks: ${Object.entries(count)
    .map(([k, v]) => `${v} ${k}`)
    .join(", ")}; sections: ${heads.slice(0, 12).join("; ")}`;
}

/**
 * PDF to HTML: upload one or many PDFs, pick a template (a built-in one, one saved on the
 * project, or a new one Claude designs), and convert. Each converted PDF is saved as a page
 * in the project, and can be edited, re-templated and exported here without calling Claude again.
 */
export function PdfStudio() {
  const { isMaker, email } = useRole();
  const router = useRouter();
  const sectionParam = useSearchParams().get("section");
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [templateId, setTemplateId] = useState<string>(BUILTIN_TEMPLATES[0].id);
  const [templateNote, setTemplateNote] = useState("");
  const [note, setNote] = useState("");
  const [premium, setPremium] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"preview" | "content" | "look">("preview");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState<null | "save" | "zip" | "template">(null);
  const pdfs = useRef(new Map<string, PDFDocumentProxy>());
  /** Pages already read (and paid for), so a retry picks up where it stopped. */
  const readSoFar = useRef(new Map<string, { parts: DocPart[]; next: number; cost: number }>());
  const stop = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    store
      .listProjects()
      .then((ps) => {
        setProjects(ps);
        setProjectId((cur) => cur || ps.find((p) => p.kind === "project")?.id || ps[0]?.id || "");
      })
      .catch(() => {});
  }, []);

  // Reopen a saved conversion (?section=id).
  const loaded = useRef<string | null>(null);
  useEffect(() => {
    if (!sectionParam || loaded.current === sectionParam) return;
    loaded.current = sectionParam;
    let off = false;
    store
      .getSection(sectionParam)
      .then((s) => {
        if (off || !s) return;
        if (!s.pdf) throw new Error("That section wasn't converted from a PDF.");
        const it: Item = { id: uid("pdf"), root: s.id, name: s.pdf.doc.source.name, file: null, pages: s.pdf.doc.source.pages, status: "done", progress: "", doc: s.pdf.doc, template: s.pdf.template, cost: 0, section: s };
        setProjectId(s.projectId);
        setItems((xs) => [it, ...xs]);
        setActiveId(it.id);
      })
      .catch((e) => !off && setError((e as Error).message));
    return () => {
      off = true;
    };
  }, [sectionParam]);

  const project = projects.find((p) => p.id === projectId) ?? null;
  const ds = useMemo(() => project?.designSystem ?? emptyDesignSystem("Default"), [project]);
  const templates = useMemo(() => [...BUILTIN_TEMPLATES, ...(project?.pdfTemplates ?? [])], [project]);
  const active = items.find((i) => i.id === activeId) ?? null;
  /** The page is saved in another project than the one chosen: saving makes a copy. */
  const elsewhere = !!active?.section && !!projectId && active.section.projectId !== projectId;
  const code = useMemo(() => (active?.doc && active.template ? renderPdfDoc(active.doc, active.template, ds, active.root) : null), [active, ds]);
  const queuedPages = items.filter((i) => i.status === "queued" && !i.doc).reduce((n, i) => n + Math.min(i.pages, MAX_PAGES), 0);
  const queued = items.filter((i) => i.status === "queued" && i.pages > 0).length;
  const estimate = queuedPages * COST_PER_PAGE * (premium ? 2 : 1) + (templateId === "new" && queued ? TEMPLATE_COST * (premium ? 2 : 1) : 0);

  const unsaved = items.some((i) => i.dirty) || running;
  useEffect(() => {
    if (!unsaved) return;
    const onLeave = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, [unsaved]);

  const patch = (id: string, p: Partial<Item>) => setItems((xs) => xs.map((x) => (x.id === id ? { ...x, ...p } : x)));

  async function addFiles(list: FileList | File[]) {
    setError(null);
    const files = [...list].filter((f) => f.type === "application/pdf" || /\.pdf$/i.test(f.name));
    if (!files.length) return setError("Choose PDF files.");
    for (const file of files) {
      const id = uid("pdf");
      const it: Item = { id, root: uid("sg").replace("_", "-"), name: file.name, file, pages: 0, status: "queued", progress: "Opening…", cost: 0 };
      setItems((xs) => [...xs, it]);
      setActiveId((a) => a ?? id);
      try {
        const doc = await openPdf(file);
        pdfs.current.set(id, doc);
        patch(id, { pages: doc.numPages, progress: doc.numPages > MAX_PAGES ? `Only the first ${MAX_PAGES} of ${doc.numPages} pages will be converted.` : "" });
      } catch (e) {
        patch(id, { status: "error", error: (e as Error).message, progress: "" });
      }
    }
  }

  async function ensureProject(): Promise<Project> {
    if (project) return project;
    const p = await blankProject();
    setProjects((ps) => (ps.some((x) => x.id === p.id) ? ps : [...ps, p]));
    setProjectId(p.id);
    return p;
  }

  /** Saves a conversion as a page section in the project (a new version when it was saved before). */
  async function saveItem(it: Item, target: Project): Promise<Section> {
    if (!it.doc || !it.template) throw new Error("Convert the PDF first.");
    // Saving into another project makes a copy there under its own id. The page in the first project stays as it is.
    const base: Section =
      it.section && it.section.projectId === target.id ? { ...it.section } : { ...newSection(target, it.doc.title || it.name), ...(it.section ? {} : { id: it.root }), kind: "page" };
    const compiled = renderPdfDoc(it.doc, it.template, target.designSystem, base.id);
    const next: Section = {
      ...base,
      title: base.versions.length ? base.title : (it.doc.title || it.name).slice(0, 120),
      kind: "page",
      pdf: { doc: it.doc, template: it.template },
      versions: [...base.versions, { id: uid("v"), ...compiled, instruction: base.versions.length ? "Updated on PDF to HTML" : `Converted from ${it.name}`, createdAt: Date.now() }],
    };
    return store.saveSection(next);
  }

  async function designTemplate(it: Item, doc: PdfDoc, target: Project): Promise<PdfTemplate> {
    patch(it.id, { progress: "Designing a new template…" });
    const pdf = pdfs.current.get(it.id)!;
    const pages = await Promise.all([1, 2].filter((n) => n <= pdf.numPages).map((n) => readPage(pdf, n).then((p) => p.image)));
    const data = await postJson<{ template: Omit<PdfTemplate, "id" | "kind" | "createdAt">; cost: number }>("/api/pdf-template", {
      designSystem: target.designSystem,
      pages,
      outline: outlineOf(doc),
      note: templateNote,
      premium,
      projectId: target.id,
    });
    const t: PdfTemplate = { ...data.template, id: uid("pdft"), kind: "custom", createdBy: email || undefined, createdAt: Date.now() };
    // Save it on the project so the next PDFs (and other people) can pick it.
    setTemplateId(t.id);
    patch(it.id, { cost: it.cost + (data.cost ?? 0) });
    try {
      const fresh = (await store.getProject(target.id)) ?? target;
      const stored = await store.saveProject({ ...fresh, pdfTemplates: [...(fresh.pdfTemplates ?? []), t] });
      setProjects((ps) => ps.map((p) => (p.id === stored.id ? stored : p)));
    } catch (e) {
      // The page can still use the new template; only reusing it on other PDFs needs it saved.
      setError(`The new template couldn't be saved to the project: ${(e as Error).message} This page keeps it, and you can save it again from the Look tab.`);
      setTemplateId(BUILTIN_TEMPLATES[0].id);
    }
    return t;
  }

  async function convert(it: Item, target: Project, tpl: PdfTemplate | "new"): Promise<PdfTemplate | "new"> {
    const pdf = pdfs.current.get(it.id);
    if (!pdf) throw new Error("This PDF isn't open any more. Add it again.");
    const total = Math.min(pdf.numPages, MAX_PAGES);
    let doc = it.doc;
    let cost = it.cost;
    if (!doc) {
      const done = readSoFar.current.get(it.id) ?? { parts: [], next: 1, cost: 0 };
      readSoFar.current.set(it.id, done);
      const { parts } = done;
      cost = done.cost;
      while (done.next <= total) {
        if (stop.current) throw new Error("Stopped.");
        const start = done.next;
        const end = Math.min(total, start + PAGES_PER_REQUEST - 1);
        patch(it.id, { progress: `Reading pages ${start}–${end} of ${total}…` });
        const pages = [];
        for (let n = start; n <= end; n++) pages.push(await readPage(pdf, n));
        const lastPart = parts[parts.length - 1];
        const data = await postJson<{ part: DocPart; cost: number }>("/api/pdf-extract", {
          pages,
          total,
          name: it.name,
          prev: blockHint(lastPart?.blocks[lastPart.blocks.length - 1]),
          note,
          premium,
          projectId: target.id,
        });
        parts.push(data.part);
        done.next = end + 1;
        cost = done.cost += data.cost ?? 0;
        patch(it.id, { cost });
      }
      doc = mergeParts(structuredClone(parts), { name: it.name, pages: pdf.numPages });
      // Cut the figures out of the pages and store them.
      const figures = doc.blocks.filter((b): b is Extract<PdfBlock, { type: "figure" }> => b.type === "figure");
      for (let k = 0; k < figures.length; k++) {
        patch(it.id, { progress: `Cutting out figures (${k + 1} of ${figures.length})…` });
        try {
          figures[k].src = await uploadImage(await cropFigure(pdf, figures[k].page, figures[k].box));
        } catch (e) {
          console.warn("[pdf] figure crop failed", e);
        }
      }
      // From here on the reading is kept, whatever happens to the template or the save.
      patch(it.id, { doc });
      readSoFar.current.delete(it.id);
    }
    const template = tpl === "new" ? await designTemplate({ ...it, cost }, doc, target) : tpl;
    const done: Item = { ...it, doc, template, status: "done", progress: "" };
    patch(it.id, { progress: "Saving…" });
    try {
      const section = await saveItem(done, target);
      setItems((xs) => xs.map((x) => (x.id === it.id ? { ...done, cost: x.cost, section, root: section.id, dirty: false } : x)));
    } catch (e) {
      // Converted but not stored: it opens like any other, with Save changes ready to try again.
      setItems((xs) => xs.map((x) => (x.id === it.id ? { ...done, cost: x.cost, dirty: true } : x)));
      setError(`"${it.name}" was converted but not saved: ${(e as Error).message} Open it below and press Save changes.`);
    }
    return template;
  }

  async function convertAll() {
    setError(null);
    setRunning(true);
    stop.current = false;
    try {
      const target = await ensureProject();
      let tpl: PdfTemplate | "new" = templateId === "new" ? "new" : (templates.find((t) => t.id === templateId) ?? BUILTIN_TEMPLATES[0]);
      for (const it of items.filter((i) => i.status === "queued")) {
        if (stop.current) break;
        patch(it.id, { status: "working", error: undefined });
        setActiveId(it.id);
        try {
          tpl = await convert(it, target, tpl);
        } catch (e) {
          const msg = (e as Error).message;
          patch(it.id, { status: stop.current ? "queued" : "error", error: stop.current ? undefined : msg, progress: "" });
          // Out of allowance or signed out: the rest would fail the same way.
          if (/allowance|sign in|admins/i.test(msg)) {
            setError(msg);
            break;
          }
        }
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRunning(false);
    }
  }

  function updateActive(p: Partial<Item>) {
    if (!active) return;
    patch(active.id, { ...p, dirty: true });
  }

  function setStyle(s: Partial<PdfStyle>) {
    if (!active?.template) return;
    const t = active.template;
    updateActive({ template: { ...t, style: cleanStyle({ ...t.style, ...s }, t.style) } });
  }
  function setRole(role: Role, key: string) {
    if (!active?.template) return;
    const roles = { ...active.template.roles };
    if (key) roles[role] = key;
    else delete roles[role];
    updateActive({ template: { ...active.template, roles } });
  }

  /** One save at a time: signing out during a save waits for it instead of storing the same page twice. */
  const saving = useRef<Promise<void> | null>(null);
  const once = (save: () => Promise<void>) =>
    (saving.current ??= save().finally(() => {
      saving.current = null;
    }));
  async function storeActive() {
    if (!active) return;
    setBusy("save");
    setError(null);
    try {
      const target = await ensureProject();
      const section = await saveItem(active, target);
      // Edits made while it saved still need saving.
      setItems((xs) => xs.map((x) => (x.id === active.id ? { ...x, section, root: section.id, dirty: x.doc !== active.doc || x.template !== active.template } : x)));
      loaded.current = section.id;
      if (sectionParam && sectionParam !== section.id) router.replace(`/pdf?section=${section.id}`, { scroll: false });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  /** Saves every changed page where it already lives, before signing out. */
  async function saveChanged() {
    for (const it of items.filter((i) => i.dirty && i.doc && i.template)) {
      try {
        const home = projects.find((p) => p.id === it.section?.projectId);
        const section = await saveItem(it, home ?? (await ensureProject()));
        setItems((xs) => xs.map((x) => (x.id === it.id ? { ...x, section, root: section.id, dirty: x.doc !== it.doc || x.template !== it.template } : x)));
      } catch (e) {
        setError((e as Error).message);
      }
    }
  }
  useUnsaved(items.some((i) => i.dirty), () => once(saveChanged));

  /** Saves the active page's look (after tweaks) as a template on the project. */
  async function saveLookAsTemplate() {
    if (!active?.template) return;
    const name = window.prompt("Name for this template", active.template.kind === "custom" ? active.template.name : `${active.template.name} (custom)`);
    if (!name?.trim()) return;
    setBusy("template");
    try {
      const target = await ensureProject();
      const fresh = (await store.getProject(target.id)) ?? target;
      const existing = (fresh.pdfTemplates ?? []).find((t) => t.name === name.trim());
      const t: PdfTemplate = { ...active.template, id: existing?.id ?? uid("pdft"), kind: "custom", name: name.trim().slice(0, 40), createdBy: email || undefined, createdAt: Date.now() };
      const saved: Project = { ...fresh, pdfTemplates: [...(fresh.pdfTemplates ?? []).filter((x) => x.id !== t.id), t] };
      const stored = await store.saveProject(saved);
      setProjects((ps) => ps.map((p) => (p.id === stored.id ? stored : p)));
      updateActive({ template: t });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function deleteTemplate(id: string) {
    if (!project || !window.confirm("Delete this template? Pages already converted with it keep their look.")) return;
    const saved: Project = { ...project, pdfTemplates: (project.pdfTemplates ?? []).filter((t) => t.id !== id) };
    try {
      const stored = await store.saveProject(saved);
      setProjects((ps) => ps.map((p) => (p.id === stored.id ? stored : p)));
    } catch (e) {
      return setError((e as Error).message);
    }
    if (templateId === id) setTemplateId(BUILTIN_TEMPLATES[0].id);
  }

  const fileBase = (it: Item) => slugify(it.doc?.title || it.name);
  function exportHtml() {
    if (!active?.doc || !code) return;
    downloadFile(`${fileBase(active)}.html`, buildStandalonePage(code, ds, active.root, active.doc.title));
  }
  async function copyCode() {
    if (!active || !code) return;
    await navigator.clipboard.writeText(buildSnippet(code, ds, active.root, { includeTokens: true }));
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  }
  async function downloadAll() {
    const done = items.filter((i) => i.doc && i.template);
    if (!done.length) return;
    setBusy("zip");
    try {
      const used = new Set<string>();
      const files = done.map((it) => {
        let name = fileBase(it);
        while (used.has(name)) name += "-2";
        used.add(name);
        const c = renderPdfDoc(it.doc!, it.template!, ds, it.root);
        return { name: `${name}.html`, blob: new Blob([buildStandalonePage(c, ds, it.root, it.doc!.title)], { type: "text/html" }) };
      });
      const zip = await makeZip(files);
      const url = URL.createObjectURL(zip);
      const a = document.createElement("a");
      a.href = url;
      a.download = "converted-pdfs.zip";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } finally {
      setBusy(null);
    }
  }

  if (!isMaker) {
    return (
      <Card className="grid min-h-60 place-items-center text-center">
        <p className="max-w-md text-sm text-slate-600">PDFs are converted by the design team, since conversion uses AI credits. Ask a designer, developer or admin to convert a PDF for you.</p>
      </Card>
    );
  }

  const tplCard = (t: PdfTemplate | null) => {
    const id = t?.id ?? "new";
    const on = templateId === id;
    return (
      <div key={id} className="relative">
        <button
          type="button"
          role="radio"
          aria-checked={on}
          onClick={() => setTemplateId(id)}
          className={cx("h-full w-full rounded-xl border p-3 text-left transition", on ? "border-indigo-500 bg-indigo-50 ring-2 ring-indigo-500/20" : "border-slate-200 bg-white hover:border-slate-300")}
        >
          {t ? <TemplateSwatch template={t} /> : <span className="grid h-14 place-items-center rounded-lg border border-dashed border-indigo-300 text-2xl text-indigo-500">+</span>}
          <span className="mt-2 block text-sm font-semibold text-slate-900">{t ? t.name : "New template"}</span>
          <span className="mt-0.5 block text-xs leading-snug text-slate-500">
            {t ? t.description : "Imagio designs one from this project's design system and the first PDF, and saves it for reuse."}
          </span>
        </button>
        {t?.kind === "custom" && (
          <button type="button" onClick={() => deleteTemplate(t.id)} className="absolute right-2 top-2 rounded px-1.5 text-xs text-slate-400 hover:bg-red-50 hover:text-red-600" aria-label={`Delete template ${t.name}`}>
            ✕
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <p className="max-w-3xl text-slate-600">
        Upload PDFs and pick a template. Imagio reads every page, keeping the text, tables, specs and figures, and the template turns them into an on-brand web page. Each one is saved
        as a page in the project. You can edit it, switch templates and export it here without spending more.
      </p>
      {error && (
        <div role="alert" className="flex items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
          <button className="font-semibold" onClick={() => setError(null)}>
            Dismiss
          </button>
        </div>
      )}
      <input
        ref={inputRef}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files) addFiles(e.target.files);
          e.target.value = "";
        }}
      />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <Card className="space-y-4">
          <h2 className="font-display text-lg font-bold text-slate-900">1. PDFs</h2>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (e.dataTransfer.files?.length) addFiles(e.dataTransfer.files);
            }}
            className="grid w-full place-items-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center hover:border-indigo-400 hover:bg-indigo-50/40"
          >
            <span className="text-sm font-semibold text-slate-800">Drop PDFs here, or click to choose</span>
            <span className="mt-1 text-xs text-slate-500">Several at once is fine. Up to {MAX_PAGES} pages each. The PDF stays in your browser; only page pictures and text go to Imagio.</span>
          </button>
          {items.length > 0 && (
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
              {items.map((it) => (
                <li key={it.id}>
                  <button type="button" onClick={() => setActiveId(it.id)} className={cx("flex w-full items-center gap-3 px-3 py-2 text-left text-sm", it.id === activeId && "bg-indigo-50/60")}>
                    <StatusDot status={it.status} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-slate-900">{it.doc?.title || it.name}</span>
                      <span className={cx("block truncate text-xs", it.status === "error" ? "text-red-600" : "text-slate-500")}>
                        {it.error || it.progress || `${it.pages} pages${it.status === "done" ? ` · converted${it.cost ? ` · ${money(it.cost)}` : ""}${it.dirty ? " · unsaved changes" : ""}` : ""}`}
                      </span>
                    </span>
                    {it.status === "error" && it.file && (
                      <span
                        role="button"
                        tabIndex={0}
                        className="text-xs font-semibold text-indigo-700"
                        onClick={(e) => {
                          e.stopPropagation();
                          patch(it.id, { status: "queued", error: undefined });
                        }}
                      >
                        Retry
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Save into project" help="Its design system styles the pages.">
              <Select value={projectId} onChange={(e) => setProjectId(e.target.value)} disabled={running}>
                {projects.length === 0 && <option value="">Quick sections</option>}
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Notes for Imagio (optional)" help="e.g. Skip the ordering page.">
              <Input value={note} onChange={(e) => setNote(e.target.value.slice(0, 600))} disabled={running} />
            </Field>
          </div>
        </Card>

        <Card className="space-y-4">
          <h2 className="font-display text-lg font-bold text-slate-900">2. Template</h2>
          <div role="radiogroup" aria-label="Template" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {templates.map((t) => tplCard(t))}
            {tplCard(null)}
          </div>
          {templateId === "new" && (
            <Field label="What should the new template feel like? (optional)">
              <Textarea className="min-h-16" value={templateNote} onChange={(e) => setTemplateNote(e.target.value.slice(0, 800))} placeholder="e.g. Compact datasheet with a navy title band and spec cards" />
            </Field>
          )}
          <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4">
            {running ? (
              <Button variant="secondary" onClick={() => (stop.current = true)}>
                <Spinner /> Stop after this page range
              </Button>
            ) : (
              <Button onClick={() => whileBusy(convertAll())} disabled={!queued}>
                Convert {items.filter((i) => i.status === "queued").length || ""} PDF{items.filter((i) => i.status === "queued").length === 1 ? "" : "s"}
              </Button>
            )}
            <label className="flex items-center gap-2 text-sm text-slate-700" title="Premium uses our strongest model. It reads hard layouts better and costs about twice as much.">
              <input type="checkbox" checked={premium} onChange={(e) => setPremium(e.target.checked)} disabled={running} className="accent-amber-700" />
              Premium
            </label>
            {queuedPages > 0 && <span className="text-sm text-slate-500">About {money(estimate)} for {queuedPages} pages, from your allowance.</span>}
          </div>
        </Card>
      </div>

      {active?.doc && active.template && code && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="mr-auto font-display text-xl font-bold text-slate-900">{active.doc.title || active.name}</h2>
            <Button onClick={() => once(storeActive)} disabled={busy !== null || (!active.dirty && !elsewhere)}>
              {busy === "save" ? <Spinner /> : null} {elsewhere ? "Save a copy to this project" : active.dirty ? "Save changes" : "Saved"}
            </Button>
            <Button variant="secondary" onClick={exportHtml}>
              Export HTML
            </Button>
            <Button variant="secondary" onClick={copyCode}>
              {copied ? "Copied" : "Copy code"}
            </Button>
            {items.filter((i) => i.doc).length > 1 && (
              <Button variant="secondary" onClick={downloadAll} disabled={busy !== null}>
                {busy === "zip" ? <Spinner /> : null} Download all (ZIP)
              </Button>
            )}
            {active.section && (
              <Link href={`/s/${active.section.id}`} className="text-sm font-semibold text-indigo-700 underline">
                Open in project
              </Link>
            )}
          </div>
          <nav aria-label="Converted page" className="flex gap-1 border-b border-slate-200">
            {(["preview", "content", "look"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                aria-current={tab === t ? "page" : undefined}
                className={cx("-mb-px border-b-2 px-4 py-2 text-sm font-semibold", tab === t ? "border-[var(--f-ink)] text-slate-900" : "border-transparent text-slate-500 hover:text-slate-900")}
              >
                {t === "preview" ? "Preview" : t === "content" ? "Content" : "Look"}
              </button>
            ))}
          </nav>
          {tab === "content" && (
            <div className="grid gap-5 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
              <ContentEditor doc={active.doc} onChange={(doc) => updateActive({ doc })} />
              <div className="xl:sticky xl:top-4 xl:self-start">
                <Preview code={code} designSystem={ds} rootClass={active.root} breakpoints={ds.breakpoints?.length ? ds.breakpoints : DEFAULT_BREAKPOINTS} compact />
              </div>
            </div>
          )}
          {tab === "look" && (
            <div className="grid gap-5 xl:grid-cols-[minmax(0,0.75fr)_minmax(0,1.25fr)]">
              <Card className="space-y-4">
                <div className="space-y-2">
                  <span className="text-sm font-medium text-slate-800">Template</span>
                  <div className="flex flex-wrap gap-2">
                    {templates.map((t) => (
                      <Chip key={t.id} active={active.template!.id === t.id} onClick={() => updateActive({ template: t })}>
                        {t.name}
                      </Chip>
                    ))}
                  </div>
                </div>
                <Options label="Title area" value={active.template.style.hero} options={[["band", "Colour band"], ["plain", "Plain"], ["split", "Accent edge"]]} onChange={(v) => setStyle({ hero: v as PdfStyle["hero"] })} />
                <Options label="Section headings" value={active.template.style.headings} options={[["plain", "Plain"], ["bar", "Side bar"], ["underline", "Underline"], ["numbered", "Numbered"]]} onChange={(v) => setStyle({ headings: v as PdfStyle["headings"] })} />
                <Options label="Tables" value={active.template.style.tables} options={[["lined", "Lined"], ["striped", "Striped"], ["boxed", "Boxed"]]} onChange={(v) => setStyle({ tables: v as PdfStyle["tables"] })} />
                <Options label="Specs" value={active.template.style.specs} options={[["table", "List"], ["grid", "Cards"]]} onChange={(v) => setStyle({ specs: v as PdfStyle["specs"] })} />
                <Options label="Spacing" value={active.template.style.density} options={[["comfortable", "Comfortable"], ["compact", "Compact"]]} onChange={(v) => setStyle({ density: v as PdfStyle["density"] })} />
                <Options label="Contents list" value={active.template.style.toc ? "on" : "off"} options={[["on", "Show"], ["off", "Hide"]]} onChange={(v) => setStyle({ toc: v === "on" })} />
                <div className="space-y-2">
                  <span className="text-sm font-medium text-slate-800">Colours</span>
                  {ROLES.map((r) => (
                    <label key={r} className="flex items-center gap-2 text-sm">
                      <span className="w-44 shrink-0 text-slate-600">{ROLE_LABELS[r]}</span>
                      <Select value={active.template!.roles[r] ?? ""} onChange={(e) => setRole(r, e.target.value)} className="py-1.5">
                        <option value="">Automatic</option>
                        {Object.entries(ds.colors).map(([k, v]) => (
                          <option key={k} value={k}>
                            {k} ({v})
                          </option>
                        ))}
                      </Select>
                    </label>
                  ))}
                  <p className="text-xs text-slate-500">Only the project&apos;s design-system colours.</p>
                </div>
                <Button variant="secondary" onClick={saveLookAsTemplate} disabled={busy !== null}>
                  {busy === "template" ? <Spinner /> : null} Save this look as a template
                </Button>
              </Card>
              <Preview code={code} designSystem={ds} rootClass={active.root} breakpoints={ds.breakpoints?.length ? ds.breakpoints : DEFAULT_BREAKPOINTS} compact />
            </div>
          )}
          {tab === "preview" && <Preview code={code} designSystem={ds} rootClass={active.root} breakpoints={ds.breakpoints?.length ? ds.breakpoints : DEFAULT_BREAKPOINTS} />}
          {!supabase && <p className="text-xs text-slate-500">Local mode: figures are kept inline in the page instead of uploaded.</p>}
        </div>
      )}
    </div>
  );
}

function Options({ label, value, options, onChange }: { label: string; value: string; options: [string, string][]; onChange: (v: string) => void }) {
  return (
    <div className="space-y-1.5">
      <span className="text-sm font-medium text-slate-800">{label}</span>
      <div className="flex flex-wrap gap-2">
        {options.map(([v, l]) => (
          <Chip key={v} active={value === v} onClick={() => onChange(v)}>
            {l}
          </Chip>
        ))}
      </div>
    </div>
  );
}

function StatusDot({ status }: { status: Status }) {
  if (status === "working") return <Spinner />;
  return (
    <span
      aria-label={status}
      className={cx("h-2.5 w-2.5 shrink-0 rounded-full", status === "done" ? "bg-emerald-500" : status === "error" ? "bg-red-500" : "bg-slate-300")}
    />
  );
}

/** A tiny sketch of a template's layout for its card. */
function TemplateSwatch({ template: t }: { template: PdfTemplate }) {
  const s = t.style;
  return (
    <span aria-hidden className="block h-14 overflow-hidden rounded-lg border border-slate-200 bg-white">
      <span className={cx("block h-5 px-2 pt-1.5", s.hero === "band" ? "bg-slate-800" : s.hero === "split" ? "border-l-4 border-indigo-500 bg-slate-100" : "border-b border-slate-200")}>
        <span className={cx("block h-1.5 w-1/2 rounded", s.hero === "band" ? "bg-white/80" : "bg-slate-700")} />
      </span>
      <span className="flex gap-1.5 px-2 pt-1.5">
        {s.toc && <span className="block h-6 w-3 rounded-sm bg-slate-100" />}
        <span className="flex-1 space-y-1">
          <span className={cx("block h-1 w-1/3 rounded", s.headings === "bar" ? "border-l-2 border-indigo-500 bg-slate-500" : "bg-slate-500")} />
          <span className="block h-1 w-full rounded bg-slate-200" />
          {s.specs === "grid" ? (
            <span className="flex gap-1">
              <span className="block h-2 flex-1 rounded-sm bg-slate-100" />
              <span className="block h-2 flex-1 rounded-sm bg-slate-100" />
              <span className="block h-2 flex-1 rounded-sm bg-slate-100" />
            </span>
          ) : (
            <span className={cx("block h-2 w-full rounded-sm", s.tables === "striped" ? "bg-slate-200" : "border border-slate-200")} />
          )}
        </span>
      </span>
    </span>
  );
}
