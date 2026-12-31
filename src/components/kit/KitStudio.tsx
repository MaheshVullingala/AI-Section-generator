"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { fileToDataUrl } from "@/lib/images";
import { cleanRegions } from "@/lib/interactive/types";
import { EXAMPLE_CONTENT } from "@/lib/kit/content";
import { buildDiagram, SAMPLE_DIAGRAM, starterDiagram, type FoundParts } from "@/lib/kit/diagram";
import { diagramScene } from "@/lib/kit/scene";
import { isUntouched, kitTitle } from "@/lib/kit/target";
import type { Diagram } from "@/lib/kit/types";
import { compileScene } from "@/lib/scene/compile";
import { newSection, store } from "@/lib/storage";
import { authHeaders } from "@/lib/supabase";
import { useUnsaved, whileBusy } from "@/lib/unsaved";
import { DEFAULT_BREAKPOINTS, uid } from "@/lib/tokens";
import type { Project, Section } from "@/lib/types";
import { Shell } from "../app/Shell";
import { Preview } from "../Preview";
import { Button, Card, Field, Spinner, Textarea } from "../ui";
import { DiagramForm } from "./DiagramForm";

const PREVIEW_CLASS = "sg-kit-preview";

/** Asks Imagio for the parts of the picture, with the same request the Interactive images tab makes. */
async function findParts(image: string, content: string, signal: AbortSignal): Promise<FoundParts> {
  const size = await new Promise<{ w: number; h: number }>((res, rej) => {
    const i = new Image();
    i.onload = () => res({ w: i.naturalWidth, h: i.naturalHeight });
    i.onerror = () => rej(new Error("That image couldn't be read."));
    i.src = image;
  });
  const res = await fetch("/api/image-regions", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(await authHeaders()) },
    body: JSON.stringify({ image, width: size.w, height: size.h, note: `A block diagram. ${content}`.slice(0, 600) }),
    signal,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof data.error === "string" ? data.error : "Imagio couldn't read the image.");
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  return { regions: cleanRegions(data.regions), wide: size.w >= size.h, heading: str(data.heading), intro: str(data.intro) };
}

/** Design kit: pick a section type, add an image and text, check the result, save it as a section. */
export function KitStudio({ projectId }: { projectId: string }) {
  const router = useRouter();
  /** Opened from a new, still empty section: the result goes into that one. */
  const into = useSearchParams().get("section");
  const [project, setProject] = useState<Project | null | undefined>(undefined);
  const [step, setStep] = useState<"pick" | "content" | "check">("pick");
  const [image, setImage] = useState<{ name: string; url: string } | null>(null);
  const [content, setContent] = useState("");
  const [diagram, setDiagram] = useState<Diagram | null>(null);
  const [unplaced, setUnplaced] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"image" | "generate" | "save" | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const request = useRef<AbortController | null>(null);
  /** The new section, kept for another try when a save fails, so trying again never makes a second one. */
  const made = useRef<Section | null>(null);
  const versionId = useRef("");

  useEffect(() => {
    let live = true;
    store
      .getProject(projectId)
      .then((p) => live && setProject(p))
      .catch((e: Error) => {
        if (!live) return;
        setError(e.message);
        setProject(null);
      });
    return () => {
      live = false;
    };
  }, [projectId]);

  // Leaving the page only hides it (Next keeps recent pages), so put it back in a usable state for a return.
  const done = useRef(false);
  useEffect(
    () => () => {
      request.current?.abort();
      setBusy(null);
      if (!done.current) return;
      done.current = false;
      made.current = null;
      versionId.current = "";
      setDiagram(null);
      setImage(null);
      setContent("");
      setUnplaced([]);
      setNotice("");
      setStep("pick");
    },
    [],
  );

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [step]);

  // The diagram isn't saved until the end, so warn before the tab closes on it.
  const unsaved = !!diagram;
  useUnsaved(unsaved);
  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  const ds = project?.designSystem;
  const breakpoints = ds?.breakpoints.length ? ds.breakpoints : DEFAULT_BREAKPOINTS;
  const sample = useMemo(() => (ds ? compileScene(diagramScene(SAMPLE_DIAGRAM, ds), { rootClass: PREVIEW_CLASS }) : null), [ds]);
  const code = useMemo(() => (ds && diagram ? compileScene(diagramScene(diagram, ds), { rootClass: PREVIEW_CLASS }) : null), [ds, diagram]);

  async function save() {
    if (!diagram || !project || !ds) return;
    setBusy("save");
    setError("");
    versionId.current ||= uid("v");
    try {
      // Checked on every try: someone may have worked in the section since.
      const target = into ? await store.getSection(into) : null;
      if (target?.versions.some((v) => v.id === versionId.current)) {
        // The last try was stored after all; only its answer got lost.
        done.current = true;
        return router.push(`/s/${target.id}`);
      }
      const s = isUntouched(target, project.id) ? target : (made.current ??= newSection(project, ""));
      const scene = diagramScene(diagram, ds);
      const next: Section = {
        ...s,
        title: kitTitle(s.title, diagram.heading),
        spec: { ...s.spec, sectionType: "Block diagram" },
        messages: [
          {
            id: uid("m"),
            role: "assistant",
            text: "Your block diagram is ready. Click any text in the preview to edit it, or tell me what to change, such as the colours or which box feeds into which.",
            createdAt: Date.now(),
          },
        ],
        versions: [{ id: versionId.current, scene, ...compileScene(scene, { rootClass: s.id }), instruction: "Made with the design kit: block diagram", createdAt: Date.now() }],
      };
      await whileBusy(store.saveSection(next));
      done.current = true;
      router.push(`/s/${next.id}`);
    } catch (e) {
      setError((e as Error).message || "The section couldn't be saved. Try again.");
      setBusy(null);
    }
  }

  if (project === undefined) return <Shell>Loading…</Shell>;
  if (!project || !ds)
    return (
      <Shell>
        <p>
          {error || "This project doesn't exist."}{" "}
          <Link href="/" className="text-indigo-600 underline">
            Go home
          </Link>
        </p>
      </Shell>
    );
  const back = `/p/${project.id}`;
  if (project.access === "view")
    return (
      <Shell crumbs={[{ label: project.name, href: back }, { label: "Design kit" }]}>
        <p className="rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-900">You can view this project, but not add sections to it. Ask its owner for edit access.</p>
      </Shell>
    );

  const addImage = async (file?: File) => {
    if (!file) return;
    setError("");
    if (!/^image\/(jpeg|png|webp|gif)$/.test(file.type)) return setError("Use a JPG, PNG, WebP or GIF image.");
    setBusy("image");
    try {
      setImage({ name: file.name, url: await fileToDataUrl(file, 1568) });
    } catch {
      setError("That file isn't an image this browser can open.");
    } finally {
      setBusy(null);
    }
  };

  const mayReplace = () => !diagram || window.confirm("This replaces the diagram you have now, including your corrections. Continue?");

  const generate = async () => {
    if (!mayReplace()) return;
    setError("");
    setNotice("");
    setBusy("generate");
    const ctl = new AbortController();
    request.current = ctl;
    let found: FoundParts | undefined;
    let problem = "";
    try {
      if (image) found = await whileBusy(findParts(image.url, content, ctl.signal));
    } catch (e) {
      problem = (e as Error).message;
    }
    // Left the page or pressed Cancel: a late answer must not change anything.
    if (ctl.signal.aborted) return;
    setBusy(null);
    const built = buildDiagram(content, found);
    if (!built) {
      setError(problem || (image ? "Imagio couldn't find separate boxes in this image. List them in the text box, or start from an empty diagram." : "List at least two boxes, one per line. The example shows how."));
      return;
    }
    if (problem) setNotice(`The image couldn't be read (${problem}), so this uses your text only.`);
    setDiagram(built.diagram);
    setUnplaced(built.unplaced);
    setStep("check");
  };

  const cancel = () => {
    request.current?.abort();
    setBusy(null);
  };

  const startEmpty = () => {
    if (!mayReplace()) return;
    setError("");
    setNotice("");
    setUnplaced([]);
    setDiagram(starterDiagram());
    setStep("check");
  };

  const alert = error && (
    <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
      {error}
    </p>
  );

  return (
    <Shell crumbs={[{ label: project.name, href: back }, { label: "Design kit" }]}>
      {step === "pick" && (
        <div className="space-y-6">
          <div>
            <h1 className="text-3xl font-bold text-slate-900">Choose a section type</h1>
            <p className="mt-2 max-w-2xl text-slate-600">Add your image and text next. Imagio puts them into a ready-made interactive layout in this project&apos;s colours and fonts.</p>
          </div>
          <div className="grid gap-5 lg:grid-cols-2">
            <Card className="flex flex-col gap-4">
              <div className="pointer-events-none h-64 overflow-hidden rounded-xl border border-slate-200 bg-white" aria-hidden inert>
                {sample && <Preview code={sample} designSystem={ds} rootClass={PREVIEW_CLASS} breakpoints={breakpoints} compact />}
              </div>
              <div className="flex-1">
                <h2 className="font-display text-lg font-bold text-slate-900">Block diagram</h2>
                <p className="mt-1 text-sm text-slate-600">For flat diagrams with boxes and arrows. Visitors click a box to light up what it builds on and what it feeds into.</p>
              </div>
              <Button className="self-start" onClick={() => setStep("content")}>
                Use block diagram
              </Button>
            </Card>
            <Card className="flex flex-col gap-4">
              <div className="grid h-64 place-items-center rounded-xl border border-slate-200 bg-slate-50" aria-hidden>
                <svg viewBox="0 0 240 150" className="h-44 text-slate-400" fill="none" stroke="currentColor" strokeWidth="2">
                  <rect x="10" y="10" width="220" height="130" rx="6" />
                  <path d="M10 112l58-50 44 38 34-26 84 58" />
                  <circle cx="176" cy="44" r="13" />
                  <g fill="var(--f-ink)" stroke="none">
                    <circle cx="68" cy="66" r="7" />
                    <circle cx="112" cy="102" r="7" />
                    <circle cx="176" cy="44" r="7" />
                  </g>
                </svg>
              </div>
              <div className="flex-1">
                <h2 className="font-display text-lg font-bold text-slate-900">Interactive image</h2>
                <p className="mt-1 text-sm text-slate-600">For photos, renders and screenshots. The picture stays as it is, and its parts light up with details. Opens in the Image studio.</p>
              </div>
              <Link
                href="/images?tab=interactive"
                className="self-start rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-900 hover:border-slate-400 hover:bg-slate-50"
              >
                Open Image studio
              </Link>
            </Card>
          </div>
        </div>
      )}

      {step === "content" && (
        <div className="mx-auto max-w-4xl space-y-6">
          <div>
            <h1 className="text-3xl font-bold text-slate-900">Add your image and text</h1>
            <p className="mt-2 text-slate-600">Use either one, or both. Text you add replaces what Imagio reads from the image.</p>
          </div>
          {alert}
          <div className="grid gap-6 md:grid-cols-2">
            <div className="space-y-1.5">
              <p className="text-sm font-medium text-slate-800">Image of the diagram</p>
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="hidden"
                aria-label="Image of the diagram"
                onChange={(e) => {
                  void addImage(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                disabled={!!busy}
                onClick={() => fileRef.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (!busy) void addImage(e.dataTransfer.files?.[0]);
                }}
                className="grid min-h-64 w-full place-items-center rounded-2xl border-2 border-dashed border-slate-300 bg-white p-4 text-center text-sm text-slate-600 transition hover:border-indigo-500 focus-visible:outline-2 focus-visible:outline-indigo-500"
              >
                {image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={image.url} alt={`Your image: ${image.name}`} className="max-h-60 w-auto max-w-full" />
                ) : (
                  <span>
                    <span className="block font-semibold text-slate-900">{busy === "image" ? "Opening…" : "Drop an image here, or click to choose one"}</span>
                    PNG, JPG, WebP or GIF
                  </span>
                )}
              </button>
              {image && (
                <Button type="button" variant="ghost" disabled={!!busy} onClick={() => setImage(null)}>
                  Remove image
                </Button>
              )}
            </div>
            <div>
              <Field label="Text for the diagram" help="Put a stage name on its own line, then its boxes as a list. To set exact arrows, add lines like: Software -> System IP">
                <Textarea value={content} maxLength={20000} disabled={busy === "generate"} onChange={(e) => setContent(e.target.value)} placeholder={EXAMPLE_CONTENT} className="min-h-64" />
              </Field>
              {!content && (
                <Button type="button" variant="ghost" className="mt-2" onClick={() => setContent(EXAMPLE_CONTENT)}>
                  Use this example
                </Button>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={generate} disabled={!!busy || (!image && !content.trim())}>
              {busy === "generate" && <Spinner />}
              {busy === "generate" ? (image ? "Reading your image…" : "Generating…") : "Generate section"}
            </Button>
            {busy === "generate" ? (
              <Button variant="secondary" onClick={cancel}>
                Cancel
              </Button>
            ) : (
              <>
                {diagram && (
                  <Button variant="secondary" onClick={() => setStep("check")} disabled={!!busy}>
                    Return to your diagram
                  </Button>
                )}
                <Button variant="secondary" onClick={startEmpty} disabled={!!busy}>
                  Start from an empty diagram
                </Button>
                <Button variant="ghost" onClick={() => setStep("pick")} disabled={!!busy}>
                  Back
                </Button>
              </>
            )}
            {image && <span className="text-xs text-slate-500">Reading an image uses a little of your AI credit. Text alone doesn&apos;t.</span>}
          </div>
        </div>
      )}

      {step === "check" && diagram && code && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-3xl font-bold text-slate-900">Check your section</h1>
              <p className="mt-2 text-slate-600">Imagio guessed the arrows from where the boxes sit. Fix anything here, then save. You can restyle it in the editor or chat afterwards.</p>
            </div>
            <div className="flex gap-2">
              <Button variant="secondary" disabled={!!busy} onClick={() => setStep("content")}>
                Back
              </Button>
              <Button onClick={save} disabled={!!busy}>
                {busy === "save" && <Spinner />}
                Save section
              </Button>
            </div>
          </div>
          {alert}
          {notice && <p className="rounded-xl bg-amber-50 px-4 py-2.5 text-sm text-amber-900">{notice}</p>}
          {!!unplaced.length && (
            <div className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
              <p className="font-semibold">Some of your text didn&apos;t match a box, so it isn&apos;t in the section:</p>
              <ul className="mt-1 list-disc pl-5">
                {unplaced.slice(0, 12).map((t, i) => (
                  <li key={i}>{t}</li>
                ))}
              </ul>
              {unplaced.length > 12 && <p className="mt-1">And {unplaced.length - 12} more.</p>}
            </div>
          )}
          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
            <div className="min-w-0 self-start xl:sticky xl:top-[calc(var(--f-header,4rem)+1rem)]">
              <Preview code={code} designSystem={ds} rootClass={PREVIEW_CLASS} breakpoints={breakpoints} />
            </div>
            <div inert={busy === "save"}>
              <DiagramForm value={diagram} onChange={setDiagram} />
            </div>
          </div>
        </div>
      )}
    </Shell>
  );
}
