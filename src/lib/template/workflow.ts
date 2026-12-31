"use client";
import { same } from "../merge";
import { store } from "../storage";
import { uid } from "../tokens";
import type { Project, Section } from "../types";
import { proposeSlots } from "./propose";
import { emptyContent, type Fill, type ReviewComment, type SectionReview, type Template, type TemplateVersion } from "./types";

export const latestVersion = (t: Template): TemplateVersion => t.versions[t.versions.length - 1];
export const templateVersion = (t: Template, v: number): TemplateVersion => t.versions.find((x) => x.version === v) ?? latestVersion(t);

const comment = (by: string, text: string, kind: ReviewComment["kind"]): ReviewComment => ({ by: by || "someone", at: Date.now(), text, kind });

/** Sends the section's newest version for review, with a first draft of its editable parts. */
export function submitForReview(section: Section, project: Project, by: string, note = ""): Section {
  const v = section.versions[section.versions.length - 1];
  if (!v?.scene) throw new Error("Only editable designs can become templates. Make a change with Imagio first to turn this version into an editable one.");
  const prev = section.review;
  // Keep the reviewer's work when the same design is sent again; start over for a new version.
  const sameVersion = prev?.versionId === v.id;
  const review: SectionReview = {
    status: "in_review",
    versionId: v.id,
    title: prev?.title || section.title,
    description: prev?.description ?? "",
    tags: prev?.tags ?? [],
    slots: sameVersion && prev ? prev.slots : proposeSlots(v.scene, project.designSystem),
    notes: sameVersion ? prev?.notes : undefined,
    claudeChecked: sameVersion ? prev?.claudeChecked : false,
    checklist: sameVersion && prev ? prev.checklist : {},
    templateId: prev?.templateId,
    comments: [...(prev?.comments ?? []), comment(by, note || (prev?.templateId ? `Sent v${section.versions.length} as an update to the template.` : `Sent v${section.versions.length} for review.`), "submitted")],
    submittedBy: by,
    submittedAt: Date.now(),
  };
  return { ...section, review };
}

/** Publishes the reviewed version: a new template, or a new version of the one made earlier. */
export async function approve(section: Section, project: Project, by: string, note = ""): Promise<{ section: Section; template: Template }> {
  const review = section.review;
  if (!review) throw new Error("This section isn't in review.");
  const v = section.versions.find((x) => x.id === review.versionId);
  if (!v?.scene) throw new Error("The version under review no longer exists. Send the section for review again.");
  // The id comes from the section, so trying again after a half-finished approval finds the template it already made.
  const id = review.templateId ?? `tpl_${section.id}`;
  const existing = await store.getTemplate(id);
  const last = existing && latestVersion(existing);
  const already = !!last && review.status !== "approved" && last.sourceVersionId === v.id && same(last.slots, review.slots) && last.approvedAt >= review.submittedAt;
  const now = Date.now();
  const tv: TemplateVersion = {
    version: already ? last.version : (existing?.versions.length ?? 0) + 1,
    sourceVersionId: v.id,
    scene: v.scene,
    designSystem: project.designSystem,
    breakpoints: section.spec.breakpoints?.length ? section.spec.breakpoints : project.designSystem.breakpoints,
    slots: review.slots,
    approvedBy: by,
    approvedAt: now,
    notes: note || undefined,
  };
  const template: Template = existing
    ? { ...existing, title: review.title, description: review.description, tags: review.tags, projectName: project.name, status: "approved", versions: already ? existing.versions : [...existing.versions, tv] }
    : {
        id,
        title: review.title,
        description: review.description,
        tags: review.tags,
        projectId: project.id,
        projectName: project.name,
        sourceSectionId: section.id,
        status: "approved",
        versions: [tv],
        createdAt: now,
        updatedAt: now,
      };
  await store.saveTemplate(template);
  const next: Section = {
    ...section,
    review: { ...review, status: "approved", templateId: template.id, comments: [...review.comments, comment(by, note || `Approved as template v${tv.version}.`, "approved")] },
  };
  await store.saveSection(next);
  return { section: next, template };
}

export function requestChanges(section: Section, by: string, note: string): Section {
  if (!section.review) return section;
  return { ...section, review: { ...section.review, status: "changes_requested", comments: [...section.review.comments, comment(by, note, "changes")] } };
}

export function addComment(section: Section, by: string, note: string): Section {
  if (!section.review) return section;
  return { ...section, review: { ...section.review, comments: [...section.review.comments, comment(by, note, "comment")] } };
}

/** Starts a new section from a template's newest version. */
export async function createFill(t: Template, by: string): Promise<Fill> {
  const now = Date.now();
  const fill: Fill = {
    id: uid("sg").replace("_", "-"),
    templateId: t.id,
    templateVersion: latestVersion(t).version,
    title: t.title,
    content: emptyContent(),
    createdBy: by || undefined,
    createdAt: now,
    updatedAt: now,
  };
  await store.saveFill(fill);
  return fill;
}

/** Review status of a section for badges: in review, changes requested, approved, or approved with a newer version not yet sent. */
export function reviewBadge(s: Section): { label: string; tone: "amber" | "red" | "green" | "slate" } | null {
  const r = s.review;
  if (!r) return null;
  if (r.status === "in_review") return { label: "In review", tone: "amber" };
  if (r.status === "changes_requested") return { label: "Changes requested", tone: "red" };
  const latest = s.versions[s.versions.length - 1];
  if (latest && latest.id !== r.versionId) return { label: "Approved · newer version not sent", tone: "slate" };
  return { label: "Approved template", tone: "green" };
}
