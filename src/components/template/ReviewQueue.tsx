"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { store } from "@/lib/storage";
import type { Template } from "@/lib/template/types";
import { reviewBadge } from "@/lib/template/workflow";
import type { Project, Section } from "@/lib/types";
import { Shell, timeAgo } from "../app/Shell";
import { Card, Waveform } from "../ui";
import { Badge } from "./ReviewSection";

const ORDER = { in_review: 0, changes_requested: 1, approved: 2 } as const;

/** Everything waiting for review, sent back for changes, or already published as a template. */
export function ReviewQueue() {
  const [data, setData] = useState<{ sections: Section[]; projects: Project[]; templates: Template[] } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    Promise.all([store.listSections(), store.listProjects(), store.listTemplates()])
      .then(([sections, projects, templates]) => setData({ sections, projects, templates }))
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  const reviewed = (data?.sections ?? []).filter((s) => s.review).sort((a, b) => ORDER[a.review!.status] - ORDER[b.review!.status] || b.review!.submittedAt - a.review!.submittedAt);
  const projectName = (id: string) => data?.projects.find((p) => p.id === id)?.name ?? "";
  const waiting = reviewed.filter((s) => s.review!.status === "in_review").length;

  return (
    <Shell crumbs={[{ label: "Review" }]}>
      {error && <p className="mb-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <div className="mb-6 flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h1 className="text-3xl font-bold text-slate-900">Review</h1>
        <span className="sg-label">{`// ${waiting} waiting · approve designs to publish them as templates`}</span>
      </div>
      {!data && error ? null : !data ? (
        <p className="sg-label flex items-center gap-2">
          <Waveform className="h-5 w-16" /> Loading…
        </p>
      ) : reviewed.length === 0 ? (
        <Card>
          <p className="text-slate-700">Nothing to review yet. Open a section you designed with Imagio and click Send for review.</p>
        </Card>
      ) : (
        <ul className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white">
          {reviewed.map((s) => {
            const r = s.review!;
            const badge = reviewBadge(s)!;
            const t = r.templateId ? data.templates.find((x) => x.id === r.templateId) : undefined;
            const last = r.comments[r.comments.length - 1];
            return (
              <li key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <Link href={`/review/${s.id}`} className="font-medium text-slate-900 hover:text-indigo-600">
                    {r.title || s.title}
                  </Link>
                  <p className="sg-label mt-0.5">
                    {projectName(s.projectId)} · sent by {r.submittedBy || "someone"} {timeAgo(r.submittedAt)}
                    {t ? ` · template v${t.versions.length}${t.status === "retired" ? " (retired)" : ""}` : ""}
                  </p>
                  {last && <p className="mt-1 truncate text-xs text-slate-500">{last.by}: {last.text}</p>}
                </div>
                <Badge {...badge} />
                <Link href={`/review/${s.id}`} className="rounded-lg bg-[var(--f-ink)] px-3 py-1.5 text-sm font-semibold text-[var(--f-on-ink)] hover:opacity-90">
                  {r.status === "in_review" ? "Review" : "Open"}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Shell>
  );
}
