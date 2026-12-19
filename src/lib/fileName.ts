/**
 * Image studio file naming: product-imagetype-extra.ext, for example
 * virtuoso-thumbnail-850x500.jpg. Every part is cleaned so the name is safe for AEM:
 * lower case, words joined by hyphens, no spaces or special characters.
 */

export const IMAGE_TYPES = ["Thumbnail", "Overview", "Hero", "Banner", "Diagram", "Icon"] as const;

export interface Naming {
  product: string;
  /** One of IMAGE_TYPES, or any text the person typed under Other. */
  type: string;
}

export const NAMING_KEY = "forma:file-naming";
export const PRODUCTS_KEY = "forma:file-naming-products";

/** One part of a file name: lower case, a–z and 0–9 joined by single hyphens. */
export function slugPart(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** product-type-extra..., skipping empty parts; `fallback` when nothing is left. */
export function fileStem(naming: Naming, extra: string[] = [], fallback = "image"): string {
  const head = [naming.product, naming.type].map(slugPart).filter(Boolean);
  const parts = [...head, ...extra.map(slugPart).filter(Boolean)];
  return (head.length ? parts : [slugPart(fallback) || "image", ...parts]).join("-");
}

/** Makes every name in the list unique by adding -2, -3 before the extension. */
export function uniqueNames(names: string[]): string[] {
  const seen = new Set<string>();
  return names.map((n) => {
    const dot = n.lastIndexOf(".");
    const stem = dot > 0 ? n.slice(0, dot) : n;
    const ext = dot > 0 ? n.slice(dot) : "";
    let out = n;
    for (let i = 2; seen.has(out); i++) out = `${stem}-${i}${ext}`;
    seen.add(out);
    return out;
  });
}

export function loadNaming(): { naming: Naming; products: string[] } {
  try {
    const n = JSON.parse(localStorage.getItem(NAMING_KEY) || "null");
    const p = JSON.parse(localStorage.getItem(PRODUCTS_KEY) || "[]");
    return {
      naming: { product: typeof n?.product === "string" ? n.product : "", type: typeof n?.type === "string" ? n.type : IMAGE_TYPES[0] },
      products: Array.isArray(p) ? p.filter((x): x is string => typeof x === "string").slice(0, 30) : [],
    };
  } catch {
    return { naming: { product: "", type: IMAGE_TYPES[0] }, products: [] };
  }
}

export function saveNaming(naming: Naming) {
  try {
    localStorage.setItem(NAMING_KEY, JSON.stringify(naming));
  } catch {
    /* storage unavailable */
  }
}

/** Remembers a product name for the suggestions list, most recent first. */
export function rememberProduct(products: string[], product: string): string[] {
  const p = product.trim();
  if (!p) return products;
  const next = [p, ...products.filter((x) => x.toLowerCase() !== p.toLowerCase())].slice(0, 30);
  try {
    localStorage.setItem(PRODUCTS_KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable */
  }
  return next;
}
