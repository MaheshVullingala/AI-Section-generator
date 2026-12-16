"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { store } from "@/lib/storage";
import { carryOver } from "@/lib/template/apply";
import type { Fill, FillContent, Template } from "@/lib/template/types";
import { latestVersion, templateVersion } from "@/lib/template/workflow";
import { Shell } from "../app/Shell";
import { useRole } from "../app/AuthGate";
import { ShareDialog } from "../app/ShareDialog";
import { ExportPanel } from "../ExportPanel";
import { Button, Input } from "../ui";
import { TemplateFiller } from "./TemplateFiller";

/** A section made from a template: fill in content, then export. Saves as you type. */
export function FillView({ fillId }: { fillId: string }) {
  const router = useRouter();
  const [fill, setFill] = useState<Fill | null | undefined>(undefined);
  const [template, setTemplate] = useState<Template | null>(null);
  const [saved, setSaved] = useState<"saved" | "saving" | "error">("saved");
  const [preview, setPreview] = useState<{ content: FillContent; dropped: number } | null>(null);
  const pending = useRef<Fill | null>(null);
  const fillRef = useRef<Fill | null>(null);
  const [sharing, setSharing] = useState(false);
  const role = useRole();

  useEffect(() => {
    let live = true;
    store.getFill(fillId).then(async (f) => {
      const t = f ? await store.getTemplate(f.templateId) : null;
      if (!live) return;
      fillRef.current = f;
      setFill(f);
      setTemplate(t);
    });
    return () => {
      live = false;
    };
  }, [fillId]);

  const flush = useCallback(async () => {
    const f = pending.current;
    if (!f) return;
    pending.current = null;
    // Shared with you as a viewer: edits stay on screen only.
    if (f.access === "view") return setSaved("saved");
    try {
      await store.saveFill(f);
      setSaved(pending.current ? "saving" : "saved");
    } catch {
      setSaved("error");
    }
  }, []);
  useEffect(() => {
    const onLeave = (e: BeforeUnloadEvent) => {
      if (!pending.current) return;
      flush();
      e.preventDefault();
    };
    window.addEventListener("beforeunload", onLeave);
    return () => {
      window.removeEventListener("beforeunload", onLeave);
      flush();
    };
  }, [flush]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const update = useCallback(
    (next: Fill) => {
      fillRef.current = next;
      setFill(next);
      pending.current = next;
      setSaved("saving");
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(flush, 700);
    },
    [flush],
  );
  const onContent = useCallback((content: FillContent) => {
    if (fillRef.current) update({ ...fillRef.current, content });
  }, [update]);

  if (fill === undefined) return <Shell>Loading…</Shell>;
  if (!fill || !template)
    return (
      <Shell>
        <p>
          This section doesn&apos;t exist, or you don&apos;t have access to it.{" "}
          <Link href="/templates" className="text-indigo-600 underline">
            Back to templates
          </Link>
        </p>
      </Shell>
    );

  const latest = latestVersion(template);
  const tv = preview ? latest : templateVersion(template, fill.templateVersion);
  const content = preview ? preview.content : fill.content;
  const hasUpdate = latest.version > fill.templateVersion;
  const viewOnly = fill.access === "view";
  const own = fill.ownerId && role.userId ? fill.ownerId === role.userId || role.isAdmin : true;

  const top = (
    <div className="space-y-3">
      <label className="block space-y-1">
        <span className="text-xs font-medium text-slate-700">Section name</span>
        <Input value={fill.title} onChange={(e) => update({ ...fill, title: e.target.value })} className="py-1.5" />
      </label>
      <p className="sg-label">
        From <Link href={`/templates?t=${template.id}`} className="underline hover:text-indigo-600">{template.title}</Link> · template v{fill.templateVersion}
        {template.status === "retired" && " · retired"}
      </p>
      {hasUpdate && !preview && (
        <div className="space-y-2 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <p>
            <strong>Update available:</strong> template v{latest.version}
            {latest.notes ? ` (“${latest.notes}”)` : ""}. Your content carries over.
          </p>
          <Button variant="secondary" className="py-1" onClick={() => setPreview(carryOver(fill.content, latest.slots))}>
            Preview the update
          </Button>
        </div>
      )}
      {preview && (
        <div className="space-y-2 rounded border border-indigo-300 bg-indigo-50 p-3 text-sm text-indigo-900">
          <p>
            Previewing template v{latest.version} with your content.
            {preview.dropped > 0 && ` ${preview.dropped} piece${preview.dropped === 1 ? "" : "s"} of content no longer fit${preview.dropped === 1 ? "s" : ""} the new design and will be left out.`}
          </p>
          <div className="flex gap-2">
            <Button
              className="py-1"
              onClick={() => {
                update({ ...fill, templateVersion: latest.version, content: preview.content });
                setPreview(null);
              }}
            >
              Accept update
            </Button>
            <Button variant="ghost" className="py-1" onClick={() => setPreview(null)}>
              Keep v{fill.templateVersion}
            </Button>
          </div>
        </div>
      )}
      {viewOnly && <p className="rounded bg-amber-50 p-3 text-sm text-amber-900">Shared with you as a viewer. You can try changes and copy the code, but they aren&apos;t saved.</p>}
      {!own && !viewOnly && fill.createdBy && <p className="text-xs text-slate-500">Shared with you by {fill.createdBy}. Your changes are saved to their section.</p>}
      <p className="text-xs text-slate-500" aria-live="polite">
        {viewOnly ? "View only." : saved === "saving" ? "Saving…" : saved === "error" ? "Couldn't save. Check your connection; your edits are still here." : "All changes saved."}
      </p>
    </div>
  );

  return (
    <Shell
      wide
      crumbs={[own ? { label: "My sections", href: "/templates?tab=mine" } : { label: "Shared with me", href: "/templates?tab=shared" }, { label: fill.title || "Untitled" }]}
      actions={
        own ? (
          <>
            {role.userId && (
              <Button variant="ghost" onClick={() => setSharing(true)}>
                Share
              </Button>
            )}
            <Button
              variant="danger"
              onClick={async () => {
                if (!window.confirm(`Delete "${fill.title}"? This can't be undone.`)) return;
                pending.current = null;
                await store.deleteFill(fill.id);
                router.push("/templates?tab=mine");
              }}
            >
              Delete
            </Button>
          </>
        ) : null
      }
    >
      {sharing && <ShareDialog kind="fill" id={fill.id} title={fill.title || template.title} ownerEmail={fill.createdBy} onClose={() => setSharing(false)} />}
      <TemplateFiller
        key={`${tv.version}-${preview ? "p" : "c"}`}
        tv={tv}
        content={content}
        onChange={preview ? (c) => setPreview({ ...preview, content: c }) : onContent}
        rootClass={fill.id}
        top={top}
        below={(code) => <ExportPanel code={code} designSystem={tv.designSystem} rootClass={fill.id} title={fill.title || template.title} />}
      />
    </Shell>
  );
}
