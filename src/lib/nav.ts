/**
 * Which main-menu item a path belongs to. Projects and sections live under Home,
 * a section being reviewed under Review, and a section made from a template under Templates.
 */
export function navMatch(href: string, path: string): boolean {
  const base = href.split("?")[0];
  if (base === "/") return path === "/" || path.startsWith("/p/") || path.startsWith("/s/");
  if (base === "/templates") return path.startsWith("/templates") || path.startsWith("/f/");
  if (base === "/images") return path.startsWith("/images") || path.startsWith("/thumbnails");
  return path === base || path.startsWith(base + "/");
}
