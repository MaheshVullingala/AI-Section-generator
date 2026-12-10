/**
 * The app's own look: two palettes, each in light and dark. Stored per browser.
 * Until someone picks a mode, it follows the computer's light/dark setting.
 * Generated sections never use these colours.
 */
export type Palette = "cool" | "coral";
export type Mode = "light" | "dark";
export const THEME_KEY = "forma.theme";

export const PALETTES: { id: Palette; label: string; from: string; to: string }[] = [
  { id: "cool", label: "Cadence Cool", from: "#2dccd3", to: "#147bd1" },
  { id: "coral", label: "Sky and Coral", from: "#ff6b5a", to: "#ffa24c" },
];

/** Runs in <head> before the first paint, so the page never flashes the wrong theme. */
export const THEME_SCRIPT = `(function(){try{var t=JSON.parse(localStorage.getItem("${THEME_KEY}")||"{}");var p=t.palette==="coral"?"coral":"cool";var m=t.mode==="dark"||t.mode==="light"?t.mode:(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");var d=document.documentElement;d.dataset.palette=p;d.dataset.mode=m;}catch(e){}})();`;

export function readTheme(): { palette: Palette; mode: Mode } {
  const d = typeof document !== "undefined" ? document.documentElement.dataset : {};
  return { palette: d.palette === "coral" ? "coral" : "cool", mode: d.mode === "dark" ? "dark" : "light" };
}

export function applyTheme(next: { palette: Palette; mode: Mode }) {
  const d = document.documentElement;
  d.dataset.palette = next.palette;
  d.dataset.mode = next.mode;
  try {
    localStorage.setItem(THEME_KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable: the choice lasts for this page only */
  }
}
