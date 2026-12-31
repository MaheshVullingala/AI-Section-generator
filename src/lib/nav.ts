/**
 * Which main-menu item a path belongs to. Projects and their sections live under Projects,
 * a section being reviewed under Review, and a section made from a template under Templates.
 */
export function navMatch(href: string, path: string): boolean {
  const base = href.split("?")[0];
  if (base === "/") return path === "/";
  if (base === "/projects") return path === "/projects" || path.startsWith("/p/") || path.startsWith("/s/");
  if (base === "/templates") return path.startsWith("/templates") || path.startsWith("/f/");
  if (base === "/images") return path.startsWith("/images") || path.startsWith("/thumbnails");
  return path === base || path.startsWith(base + "/");
}

export interface NavItem {
  href: string;
  label: string;
  /** One line under the label in menus and search. */
  hint?: string;
}

/** Pages grouped under the Tools menu for admins, web designers and web developers. */
export const TOOLS: NavItem[] = [
  { href: "/brand", label: "Brand library", hint: "Brand elements and their motions" },
  { href: "/images", label: "Image studio", hint: "Thumbnails, interactive images and upscaling" },
  { href: "/pdf", label: "PDF to HTML", hint: "Datasheets and documents as web pages" },
];

/**
 * The top bar's tabs. The logo is the way home, so Home is not a tab.
 * Users get templates and the Image studio only; everyone else gets Projects first and Tools as a menu.
 */
export function mainTabs(isMaker: boolean): (NavItem & { menu?: NavItem[] })[] {
  if (!isMaker) {
    return [
      { href: "/templates", label: "Templates" },
      { href: "/images", label: "Image studio" },
    ];
  }
  return [
    { href: "/projects", label: "Projects" },
    { href: "/templates", label: "Templates" },
    { href: "/review", label: "Review" },
    { href: "/tools", label: "Tools", menu: TOOLS },
  ];
}

/** Every page the search box can jump to, for this person. */
export function jumpPages(isMaker: boolean, isAdmin: boolean): NavItem[] {
  if (!isMaker) {
    return [
      { href: "/templates", label: "Templates", hint: "Start a section from an approved template" },
      { href: "/templates?tab=mine", label: "My sections" },
      { href: "/images", label: "Image studio", hint: "Thumbnails and interactive images" },
      { href: "/usage", label: "Usage", hint: "This month's AI credit" },
    ];
  }
  return [
    { href: "/", label: "Home", hint: "Start a section and pick up recent work" },
    { href: "/projects", label: "Projects", hint: "Your projects and those shared with you" },
    { href: "/templates", label: "Templates" },
    { href: "/review", label: "Review", hint: "Designs waiting for approval" },
    ...TOOLS,
    { href: "/usage", label: "Usage", hint: "This month's AI credit" },
    ...(isAdmin ? [{ href: "/admin", label: "Admin", hint: "Members, roles, workspaces and budgets" }] : []),
  ];
}

/** Two letters for the account button: "jane.doe@x.com" gives "JD", "admin@x.com" gives "AD". */
export function initials(email: string): string {
  const name = email.split("@")[0] ?? "";
  const parts = name.split(/[._\-+]+/).filter(Boolean);
  const s = parts.length > 1 ? parts[0][0] + parts[1][0] : name.slice(0, 2);
  return s.toUpperCase() || "?";
}

/** Case-insensitive match on every word of the query, against a label and its hint. */
export function matches(query: string, ...text: (string | undefined)[]): boolean {
  const hay = text.filter(Boolean).join(" ").toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => hay.includes(w));
}
