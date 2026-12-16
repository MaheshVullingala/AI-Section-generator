import type { Section } from "./types";

/**
 * Error texts shown to people lead with a plain-language message. Any technical reason
 * follows this marker, and the chat shows it folded away under "Details".
 */
export const ERROR_DETAIL = "\n\nDetails: ";

/**
 * How to retry when the last chat message is an error: resend the person's last message,
 * or, when the brief was written but the designs failed, ask for the designs again.
 */
export function retryPlan(section: Section, hasDesign: boolean): "regenerate" | { body: string } | null {
  const msgs = section.messages;
  if (msgs[msgs.length - 1]?.kind !== "error") return null;
  const prev = msgs[msgs.length - 2];
  if (!prev) return null;
  if (prev.role === "user") return { body: prev.text };
  if (!hasDesign && section.brief && prev.kind === "text") return "regenerate";
  return null;
}
