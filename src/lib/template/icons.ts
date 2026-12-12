import { sanitizeSvg } from "../scene/svg";
/** A small set of line icons people can swap into a template's icon slots. */
const wrap = (body: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export const ICONS: { id: string; label: string; svg: string }[] = [
  { id: "check", label: "Check", svg: wrap('<path d="M20 6 9 17l-5-5"/>') },
  { id: "check-circle", label: "Check circle", svg: wrap('<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>') },
  { id: "arrow-right", label: "Arrow right", svg: wrap('<path d="M5 12h14M13 6l6 6-6 6"/>') },
  { id: "arrow-up-right", label: "Arrow up right", svg: wrap('<path d="M7 17 17 7M8 7h9v9"/>') },
  { id: "plus", label: "Plus", svg: wrap('<path d="M12 5v14M5 12h14"/>') },
  { id: "star", label: "Star", svg: wrap('<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z"/>') },
  { id: "bolt", label: "Speed", svg: wrap('<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>') },
  { id: "chip", label: "Chip", svg: wrap('<rect x="6" y="6" width="12" height="12" rx="1"/><rect x="9.5" y="9.5" width="5" height="5"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>') },
  { id: "layers", label: "Layers", svg: wrap('<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>') },
  { id: "cube", label: "Cube", svg: wrap('<path d="m12 2 9 5v10l-9 5-9-5V7z"/><path d="m3 7 9 5 9-5M12 12v10"/>') },
  { id: "cloud", label: "Cloud", svg: wrap('<path d="M7 18a4.5 4.5 0 0 1-.6-9A6 6 0 0 1 18 9.5a4.3 4.3 0 0 1-.5 8.5z"/>') },
  { id: "shield", label: "Security", svg: wrap('<path d="M12 3 4 6v6c0 5 3.4 8.3 8 9 4.6-.7 8-4 8-9V6z"/><path d="m9 12 2 2 4-4"/>') },
  { id: "lock", label: "Lock", svg: wrap('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>') },
  { id: "globe", label: "Globe", svg: wrap('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z"/>') },
  { id: "chart", label: "Chart", svg: wrap('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>') },
  { id: "trend", label: "Growth", svg: wrap('<path d="m3 17 6-6 4 4 8-8"/><path d="M15 7h6v6"/>') },
  { id: "clock", label: "Time", svg: wrap('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>') },
  { id: "target", label: "Target", svg: wrap('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>') },
  { id: "users", label: "Team", svg: wrap('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6"/>') },
  { id: "code", label: "Code", svg: wrap('<path d="m8 7-5 5 5 5M16 7l5 5-5 5M14 4l-4 16"/>') },
  { id: "search", label: "Search", svg: wrap('<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>') },
  { id: "mail", label: "Mail", svg: wrap('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>') },
  { id: "link", label: "Link", svg: wrap('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>') },
  { id: "spark", label: "AI", svg: wrap('<path d="M12 3v4M12 17v4M3 12h4M17 12h4"/><path d="m12 8 1.5 2.5L16 12l-2.5 1.5L12 16l-1.5-2.5L8 12l2.5-1.5z"/>') },
];

/** Keeps an icon pasted by hand to a plain <svg>: no scripts, event handlers or external references. */
export function cleanSvg(raw: string): string | null {
  const s = raw.trim();
  if (!/^<svg[\s>]/i.test(s) || !/<\/svg>\s*$/i.test(s) || s.length > 20000) return null;
  if (/<script|<foreignObject|\son\w+\s*=|javascript:|<iframe|<image[^>]+href\s*=\s*["']?https?:/i.test(s)) return null;
  // Rebuilt from an allowlist too, since the check above only catches the obvious cases.
  return sanitizeSvg(s) || null;
}
