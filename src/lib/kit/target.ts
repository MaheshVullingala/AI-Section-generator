import type { Section } from "../types";

/** Whether a section holds nothing yet, so the design kit may put its result there. */
export function isUntouched(s: Section | null | undefined, projectId: string): s is Section {
  return !!s && s.projectId === projectId && !s.messages.length && !s.versions.length && !s.variants.length && !s.draft;
}

/** The diagram's heading, unless someone already gave the section a name of their own. */
export function kitTitle(current: string, heading: string): string {
  const own = current.trim() && !/^(Section \d+|Quick section|Untitled section)$/.test(current.trim());
  return own ? current : heading.trim().slice(0, 80) || "Block diagram";
}
