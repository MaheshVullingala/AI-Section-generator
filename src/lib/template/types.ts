import type { Scene } from "../scene/types";
import type { Breakpoint, DesignSystem } from "../types";

/**
 * Templates: an approved design that people fill with their own content.
 * The layout, styles and scripts are locked; only the parts marked here can change.
 */

export type SlotKind = "text" | "image" | "icon" | "link";

/** One editable element of the design, by its node id in the template's scene. */
export interface FieldSlot {
  node: string;
  kind: SlotKind;
  label: string;
  /** Longest text allowed, so copy can't break the layout. */
  maxChars?: number;
  /** Text that can run over several lines (paragraphs), shown as a textarea. */
  multiline?: boolean;
  /**
   * For text kept in an attribute rather than shown directly, e.g. data-text that a
   * script shows on hover, or a title tooltip. The field edits that attribute.
   */
  attr?: string;
}

/** A field's content key: its node, plus the attribute for attribute fields. */
export const fieldKey = (f: Pick<FieldSlot, "node" | "attr">) => (f.attr ? `${f.node}~${f.attr}` : f.node);

/** A list of items in one container, e.g. the tab buttons in a tab list. Items are child indexes in the template's scene. */
export interface GroupContainer {
  node: string;
  items: number[];
}

/**
 * Repeatable items, e.g. tabs, hexagons, cards or buttons. Containers listed together
 * stay in step: adding a tab adds its button in the tab list and its panel in the panels container.
 */
export interface GroupSlot {
  id: string;
  label: string;
  /** What one item is called, e.g. "Tab" or "Hexagon". */
  itemLabel: string;
  containers: GroupContainer[];
  min: number;
  max: number;
}

export interface BackgroundOption {
  label: string;
  /** A CSS background value made only from design-system colours or gradients. */
  value: string;
}

/** A background people can change, limited to the options the reviewer allowed. */
export interface BackgroundSlot {
  node: string;
  label: string;
  options: BackgroundOption[];
}

export interface TemplateSlots {
  fields: FieldSlot[];
  groups: GroupSlot[];
  backgrounds: BackgroundSlot[];
  /** Animation preset ids people can pick from (see presets.ts). Empty means the design's own motion only. */
  animations: string[];
  /** People may switch the motion of brand elements (cubes, arrows, hex corner) among that element's motions. */
  brandMotions: boolean;
}

/** One approved state of a template. Versions are never changed once approved. */
export interface TemplateVersion {
  version: number;
  /** The section version this was approved from. */
  sourceVersionId: string;
  scene: Scene;
  /** A copy of the project's design system at approval, so people filling it never need the project. */
  designSystem: DesignSystem;
  breakpoints: Breakpoint[];
  slots: TemplateSlots;
  approvedBy: string;
  approvedAt: number;
  notes?: string;
}

export interface Template {
  id: string;
  title: string;
  description: string;
  tags: string[];
  projectId: string;
  projectName: string;
  sourceSectionId: string;
  /** Retired templates leave the gallery; sections already made from them keep working. */
  status: "approved" | "retired";
  versions: TemplateVersion[];
  createdAt: number;
  updatedAt: number;
}

export interface ImageValue {
  src: string;
  alt: string;
}
export interface LinkValue {
  href: string;
  /** Only for links whose text is the whole element. */
  text?: string;
  newTab?: boolean;
}
export interface IconValue {
  svg: string;
}
export type FieldValue = string | ImageValue | LinkValue | IconValue;

/** One repeatable item: `src` is the template item it copies, `key` keeps its content apart from the others. */
export interface GroupItem {
  key: string;
  src: number;
}

/**
 * What a person put into a template. Keys are template node ids; inside a repeatable item
 * they become "nodeId@itemKey" (and "@outer.inner" for an item inside an item).
 */
export interface FillContent {
  values: Record<string, FieldValue>;
  /** Keyed by group id, or "groupId@itemKey" for a group inside a repeatable item. */
  groups: Record<string, GroupItem[]>;
  backgrounds: Record<string, string>;
  animation?: string;
  brandMotions: Record<string, string>;
}

/** A section someone made from a template. */
export interface Fill {
  id: string; // also the root CSS class of its export
  templateId: string;
  templateVersion: number;
  title: string;
  content: FillContent;
  createdBy?: string; // email
  /** Read from the database, never stored in data: the owner's account id and your access. */
  ownerId?: string;
  access?: "edit" | "view";
  createdAt: number;
  updatedAt: number;
}

export interface ReviewComment {
  by: string;
  at: number;
  text: string;
  kind: "submitted" | "comment" | "changes" | "approved";
}

export interface TestResult {
  caseId: string;
  label: string;
  breakpoint: string;
  width: number;
  errors: string[];
  /** Pixels the page scrolls sideways (0 when it fits). */
  overflow: number;
  /** True when the render never reported back. */
  timedOut?: boolean;
}

export interface TestRun {
  /** Which template setup the results belong to; a change to the groups makes them stale. */
  key: string;
  at: number;
  results: TestResult[];
}

/** Review state, stored on the section that is being turned into a template. */
export interface SectionReview {
  status: "in_review" | "changes_requested" | "approved";
  /** The section version under review. */
  versionId: string;
  title: string;
  description: string;
  tags: string[];
  slots: TemplateSlots;
  /** Claude's notes about risks, e.g. a custom script that won't handle extra items. */
  notes?: string[];
  claudeChecked?: boolean;
  checklist: Record<string, boolean>;
  /** Automatic min/max item tests (see autotest.ts). */
  tests?: TestRun;
  templateId?: string;
  comments: ReviewComment[];
  submittedBy: string;
  submittedAt: number;
}

export const emptyContent = (): FillContent => ({ values: {}, groups: {}, backgrounds: {}, brandMotions: {} });

export const REVIEW_CHECKLIST: { id: string; label: string }[] = [
  { id: "brand", label: "On brand: colours, fonts and brand elements follow the design system" },
  { id: "responsive", label: "Works at every breakpoint (mobile, tablet, desktop)" },
  { id: "a11y", label: "Accessible: contrast, alt text, keyboard and focus states" },
  { id: "content", label: "Placeholder copy reads as an example, nothing confidential" },
  { id: "editing", label: "Tested as a user: adding and removing items keeps the layout intact" },
];
