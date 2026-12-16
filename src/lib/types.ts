import type { Intensity } from "./catalog";
import type { EnhanceRecord } from "./refine/brief";
import type { EditMeta } from "./refine/edit";
import type { Scene } from "./scene/types";
import type { InteractiveImage } from "./interactive/types";
import type { PdfDoc } from "./pdf/types";
import type { PdfTemplate } from "./pdf/templates";
import type { SectionReview } from "./template/types";

export interface Breakpoint {
  name: string;
  width: number; // px
}

export interface TypographyToken {
  name: string; // e.g. "h1", "body"
  fontFamily?: string;
  fontSize?: string;
  fontWeight?: string;
  lineHeight?: string;
  letterSpacing?: string;
}

/** Normalized design system. Every input format is converted into this shape. */
export interface DesignSystem {
  id: string;
  name: string;
  colors: Record<string, string>;
  fonts: Record<string, string>; // role -> font-family stack, e.g. heading, body
  fontImports: string[]; // e.g. Google Fonts stylesheet URLs
  typography: TypographyToken[];
  spacing: Record<string, string>;
  radii: Record<string, string>;
  shadows: Record<string, string>;
  other: Record<string, string>; // any other tokens (motion, z-index, ...)
  breakpoints: Breakpoint[];
  brandNotes: string;
  /** Brand elements (ids from src/lib/brand/elements.ts) people can add to designs in this project. */
  brandElements?: string[];
  updatedAt: number;
}

export type QuestionType = "text" | "textarea" | "select" | "number" | "boolean";

export interface Question {
  id: string;
  label: string;
  type: QuestionType;
  options?: string[];
  placeholder?: string;
  help?: string;
}

export interface SectionSpec {
  businessType: string;
  businessDescription: string;
  sectionType: string;
  answers: Record<string, string>; // question label -> answer
  followUps: { question: string; answer: string }[];
  content: {
    mode: "provided" | "generate";
    copy: string;
    images: string;
    ctas: string;
  };
  interactions: string[];
  extraInteractionNotes: string;
  constraints: {
    accessibility: string;
    targetCms: string;
    allowJs: boolean;
    darkMode: boolean;
  };
  breakpoints: Breakpoint[];
  /** Creative intensity for all 3 designs (Minimal / Balanced / Expressive). Absent means balanced. */
  intensity?: Intensity;
}

export interface SectionCode {
  html: string;
  css: string;
  js: string;
}

export interface Variant extends SectionCode {
  id: string;
  direction: string;
  name: string;
  rationale: string;
  scene: Scene;
  issues: string[]; // results of the static quality check
}

export interface SectionVersion extends SectionCode {
  id: string;
  /** The editable design. Absent only on sections saved before the visual editor existed. */
  scene?: Scene;
  instruction: string; // what produced this version
  issues?: string[]; // results of the static quality check
  createdAt: number;
  /** How a chat change was read, what it touched and how it was checked. Absent on manual saves and older versions. */
  meta?: EditMeta;
}

export interface SavedSection {
  id: string; // also the section's root CSS class
  title: string;
  designSystemId: string;
  spec: SectionSpec;
  versions: SectionVersion[];
  /** Hand edits not yet saved as a version, kept so they survive leaving the page. */
  draft?: { baseVersionId: string; scene: Scene };
  updatedAt: number;
}

export interface ProjectDefaults {
  accessibility: string;
  targetCms: string;
  allowJs: boolean;
  darkMode: boolean;
}

/** A project groups many sections (e.g. a whole site) that share one design system. */
export interface Project {
  id: string;
  name: string;
  /** "blank" projects hold quick one-off sections and use the default design system. */
  kind: "project" | "blank";
  businessType: string;
  businessDescription: string;
  designSystem: DesignSystem;
  defaults: ProjectDefaults;
  /** PDF templates made for this project (the built-in ones aren't stored). */
  pdfTemplates?: PdfTemplate[];
  /** The team workspace that owns it; null or missing = the creator's Personal space. Stored as a column. */
  workspaceId?: string | null;
  /** Read from the database, never stored in data: the creator's account id and your access. */
  ownerId?: string;
  access?: Access;
  createdAt: number;
  updatedAt: number;
}

/** What the signed-in person may do with a shared project or filled template. */
export type Access = "edit" | "view";
export interface Share {
  email: string;
  access: Access;
}

export interface ChatImage {
  name: string;
  /** data: URL (JPEG/PNG), downscaled in the browser before upload. */
  dataUrl: string;
}

/** A brand element picked in the chat composer. motion "auto" lets Claude choose. */
export interface BrandPick {
  element: string;
  motion: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  images?: ChatImage[];
  links?: string[];
  /** Brand elements the person asked to include. */
  brand?: BrandPick[];
  /** What an assistant message did, for rendering. */
  kind?: "text" | "questions" | "variants" | "refined" | "error";
  /** Selected element the user was talking about, if any. */
  focusNodeId?: string;
  createdAt: number;
}

/** A section inside a project: its chat, the latest 3 options, and the chosen design's versions. */
export interface Section extends SavedSection {
  projectId: string;
  /** Which folder it shows in: a single section (default) or a full page design. */
  kind?: "section" | "page";
  messages: ChatMessage[];
  variants: Variant[];
  /** The brief Claude assembled from the chat, once it had enough to design. */
  brief?: Record<string, unknown>;
  /** Review and approval, when the section is being (or has been) made into a template. */
  review?: SectionReview;
  /** Set when the section was made in the Image studio's Interactive images tab; it is edited there. */
  interactive?: InteractiveImage;
  /** Set when the section was converted from a PDF on the PDF to HTML page; it is edited there. */
  pdf?: { doc: PdfDoc; template: PdfTemplate };
  /** The Enhance Prompt result the person accepted, kept so the brief can be traced back to their words. */
  enhancement?: EnhanceRecord;
}

/** A person's Claude allowance for the current month (from section_gen.my_allowance()). */
export interface Allowance {
  role: string;
  /** USD for the month including approved extra, or null for no limit. */
  limit_usd: number | null;
  base_usd: number | null;
  extra_usd: number;
  /** Extra USD requested and waiting for an admin. */
  pending_usd: number;
  spent_usd: number;
  /** Fractions of the limit at which to warn, e.g. [0.7, 0.9]. */
  warn_at: number[];
  /** First day of the month, YYYY-MM-DD. */
  month: string;
}
