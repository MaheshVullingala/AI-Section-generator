import { sanitizeSvg, scopeSvgIds } from "./svg";
import type { SectionCode } from "../types";
import { brandElement } from "../brand/elements";
import { brandCss, brandMotion, brandSvg, validMotion } from "../brand/motions";
import { brandColorVars } from "../brand/colors";
import { runtimeJs } from "./runtime";
import type { NodeStyle, Scene, SceneNode, StyleProps } from "./types";

const VOID = new Set(["img", "input", "br", "hr", "source", "meta", "link", "area", "col", "embed", "track", "wbr"]);
const ALLOWED_TAG = /^[a-z][a-z0-9-]*$/;
const BLOCKED_TAGS = new Set(["script", "style", "iframe", "object", "link", "meta", "base", "html", "head", "body"]);

export const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const kebab = (k: string) => (k.startsWith("--") ? k : k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`));
const cleanValue = (v: string) => String(v).replace(/[{}]/g, "").replace(/;/g, "").replace(/\/\*|\*\//g, "").replace(/<\/?style/gi, "").trim();
/** CSS can't end the <style> tag it sits in, however it was put together. */
export const sealCss = (css: string) => css.replace(/<\/(?=style)/gi, "<\\/");
const URL_ATTRS = new Set(["href", "xlink:href", "src", "action", "formaction", "poster", "background", "cite", "ping", "data"]);
/** True for links that run code. Browsers skip spaces and control characters in the scheme, so this does too. */
export function unsafeUrl(value: string): boolean {
  const v = [...value].filter((c) => c > " " && !(c >= "\u007f" && c <= "\u00a0")).join("");
  return /^(javascript|vbscript|livescript):/i.test(v) || (/^data:/i.test(v) && !/^data:(image|video|audio|font)\//i.test(v));
}
const cleanId = (id: string) => String(id).replace(/[^a-zA-Z0-9_-]/g, "-");

export function nodeClass(id: string) {
  return `n-${cleanId(id)}`;
}

function decls(props?: StyleProps): string {
  if (!props) return "";
  return Object.entries(props)
    .filter(([k, v]) => k && v != null && String(v).trim() !== "" && /^-{0,2}[a-zA-Z][a-zA-Z0-9-]*$/.test(k))
    .map(([k, v]) => `${kebab(k)}:${cleanValue(v)}`)
    .join(";");
}

interface CompileOptions {
  rootClass: string;
  /** Adds data-sg-id to every element so the editor can select it. */
  editor?: boolean;
  /** The section's own script, whose icon ids must keep their names (set by compileScene). */
  script?: string;
}

/** Walks the tree in document order. */
export function walk(node: SceneNode, fn: (n: SceneNode, parent: SceneNode | null, depth: number) => void, parent: SceneNode | null = null, depth = 0) {
  fn(node, parent, depth);
  node.children?.forEach((c) => walk(c, fn, node, depth + 1));
}

function selectorFor(node: SceneNode, root: SceneNode, rootClass: string) {
  return node === root ? `.${rootClass}` : `.${rootClass} .${nodeClass(node.id)}`;
}

function nodeCss(node: SceneNode, root: SceneNode, rootClass: string, out: { base: string[]; media: Map<number, string[]> }) {
  const st: NodeStyle = node.style ?? {};
  const sel = selectorFor(node, root, rootClass);
  const push = (s: string, d: string) => d && out.base.push(`${s}{${d}}`);
  push(sel, decls(st.base));
  if (st.hover) out.base.push(`@media (hover:hover){${sel}:hover{${decls(st.hover)}}}`);
  push(`${sel}:focus-visible`, decls(st.focus));
  push(`${sel}:active`, decls(st.active));
  push(`${sel}.is-active`, decls(st.activeState));
  for (const [w, props] of Object.entries(st.responsive ?? {})) {
    const width = parseInt(w, 10);
    const d = decls(props);
    if (!Number.isFinite(width) || !d) continue;
    if (!out.media.has(width)) out.media.set(width, []);
    out.media.get(width)!.push(`${sel}{${d}}`);
  }
}

/** At-rules that hold ordinary rules. Everything else with a block holds declarations. */
const GROUP_RULE = /^@(media|supports|container|layer|scope|starting-style)\b/i;
/** Block at-rules kept as they are. Others (@page, @view-transition…) would change the host page. */
const DATA_RULE = /^@(font-face|property|counter-style|font-feature-values|font-palette-values)\b/i;

/** Splits at top-level commas: `:is(a, b), c` is two selectors, not three. */
export function splitList(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote = "";
  let from = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "\\") i++;
    else if (quote) quote = c === quote ? "" : quote;
    else if (c === '"' || c === "'") quote = c;
    else if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    else if (c === "," && depth <= 0) {
      out.push(s.slice(from, i));
      from = i + 1;
    }
  }
  return [...out, s.slice(from)].map((x) => x.trim()).filter(Boolean);
}

/** Reads up to the next `;`, `{` or `}` that isn't inside quotes or brackets. */
function readUntilBreak(css: string, from: number): number {
  let depth = 0;
  let quote = "";
  for (let i = from; i < css.length; i++) {
    const c = css[i];
    if (c === "\\") i++;
    else if (quote) quote = c === quote || c === "\n" ? "" : quote;
    else if (c === '"' || c === "'") quote = c;
    else if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth = Math.max(0, depth - 1);
    // A brace always counts: an unclosed bracket must not swallow the rules after it.
    else if (c === "{" || c === "}" || (c === ";" && !depth)) return i;
  }
  return css.length;
}

/**
 * Scopes the escape-hatch CSS: #id becomes the node's class, and every selector is prefixed with the
 * root class. Understands nested rules, `:is(a, b)` and grouping at-rules. Drops @import and other
 * statements that load files or change the host page.
 */
export function scopeCustomCss(css: string, scene: Scene, rootClass: string): string {
  if (!css?.trim()) return "";
  const rootId = scene.root.id;
  const root = new RegExp(`^\\.${rootClass}(?![\\w-])`);
  // ".root .root" can appear when the root is referenced mid-selector
  const twice = new RegExp(`\\.${rootClass} \\.${rootClass}(?![\\w-])`, "g");
  const mapIds = (sel: string) => sel.replace(/(\[[^\]]*\])|#([a-zA-Z0-9_-]+)/g, (all, attr, id) => (attr ? all : id === rootId ? `.${rootClass}` : `.${nodeClass(id)}`));
  const scope = (sel: string) => {
    // "[data-sg-reveal]{transform:…}" is where a reveal starts from (see the animation presets), so it
    // must stop applying once the element has appeared.
    const s = mapIds(sel).replace(/\[data-sg-reveal\]$/, "[data-sg-reveal]:not(.is-visible)");
    return (root.test(s) ? s : `.${rootClass} ${s}`).replace(twice, `.${rootClass}`);
  };
  const cleaned = css.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, "").replace(/<\/?style[^>]*>/gi, "");
  // Keyframe names get a prefix so they can't clash with the host page, here and where they're used.
  const frames = [...new Set([...cleaned.matchAll(/@(?:-webkit-)?keyframes\s+([\w-]+)/gi)].map((x) => x[1]))];
  const frame = frames.length ? new RegExp(`(?<![\\w-])(${frames.join("|")})(?![\\w-])`, "g") : null;
  const declaration = (d: string) => (frame && /^\s*(-webkit-)?animation(-name)?\s*:/i.test(d) ? d.replace(/:[\s\S]*/, (v) => v.replace(frame, `${rootClass}-$1`)) : d);

  let i = 0;
  /** mode: "rules" = selectors get the prefix, "nested" = inside a rule, "raw" = copied (keyframes, fonts). */
  const block = (mode: "rules" | "nested" | "raw"): string => {
    let out = "";
    while (i < cleaned.length) {
      const at = readUntilBreak(cleaned, i);
      const text = cleaned.slice(i, at).trim();
      const stop = cleaned[at];
      i = at + 1;
      if (stop !== "{") {
        // Only declarations belong here. @import, @charset and stray text at the top are dropped.
        if (text && mode !== "rules" && !text.startsWith("@")) out += `${declaration(text)};`;
        if (stop === "}" || stop === undefined) return out;
        continue;
      }
      if (/^@(-webkit-)?keyframes\b/i.test(text)) out += `${text.replace(/\s+([\w-]+)$/, ` ${rootClass}-$1`)}{${block("raw")}}`;
      else if (GROUP_RULE.test(text)) out += `${text}{${block(mode)}}`;
      else if (DATA_RULE.test(text)) out += `${text}{${block("raw")}}`;
      else if (text.startsWith("@") || !text) block("raw");
      else if (mode === "raw") out += `${text}{${block("raw")}}`;
      else out += `${splitList(text).map(mode === "rules" ? scope : mapIds).join(",")}{${block("nested")}}`;
    }
    return out;
  };
  let out = "";
  // A stray "}" at the top ends one round early; carry on after it.
  while (i < cleaned.length) out += block("rules");
  return out;
}

function behaviorCss(r: string, used: Set<string>): string {
  // Base styles for every section, plus what each behavior in use needs; the design's own styles layer on top.
  const rules = [
    `.${r},.${r} *,.${r} *::before,.${r} *::after{box-sizing:border-box}`,
    `.${r}{margin:0}`,
    `.${r} :where(h1,h2,h3,h4,h5,h6,p,figure,blockquote,ul,ol,dl,dd){margin:0}`,
    `.${r} :where(img,video){display:block;max-width:100%;height:auto}`,
    `.${r} :where(svg){display:inline-block;width:1.5em;height:1.5em;flex-shrink:0;vertical-align:middle}`,
    `.${r} :where(button){font:inherit;cursor:pointer}`,
    `.${r} :where(a,button,input,select,textarea,summary,[tabindex]):focus-visible{outline:2px solid var(--color-primary,currentColor);outline-offset:3px}`,
  ];
  const by: Record<string, string[]> = {
    reveal: [
      // only hidden once JS has enhanced the section
      `.${r}.is-enhanced [data-sg-reveal]:not(.is-visible){opacity:0;transform:translateY(var(--sg-reveal-distance,24px))}`,
      // then it fades to the design's own opacity and position, which hover styles can change again
      `.${r}.is-enhanced [data-sg-reveal].is-revealing{transition:opacity .6s cubic-bezier(.2,.7,.2,1),transform .6s cubic-bezier(.2,.7,.2,1);transition-delay:calc(var(--i,0) * var(--sg-stagger,70ms))}`,
    ],
    tabs: [
      `.${r} [data-sg-part="panel"][hidden]{display:none}`,
      `.${r} [data-sg-part="panel"].is-active{animation:${r}-fade .35s cubic-bezier(.2,.7,.2,1)}`,
      `@keyframes ${r}-fade{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}`,
    ],
    accordion: [
      `.${r}.is-enhanced [data-sg-part="content"]{display:grid;grid-template-rows:0fr;visibility:hidden;transition:grid-template-rows .35s cubic-bezier(.2,.7,.2,1),visibility 0s .35s}`,
      `.${r}.is-enhanced [data-sg-part="item"].is-active [data-sg-part="content"]{grid-template-rows:1fr;visibility:visible;transition-delay:0s}`,
      `.${r} [data-sg-part="content"]>.sg-inner{overflow:hidden;min-height:0}`,
    ],
    carousel: [
      `.${r} [data-sg-part="track"]{display:flex;overflow-x:auto;scroll-snap-type:x mandatory;scroll-behavior:smooth;scrollbar-width:none;-webkit-overflow-scrolling:touch}`,
      `.${r} [data-sg-part="track"]::-webkit-scrollbar{display:none}`,
      `.${r} [data-sg-part="slide"]{flex:0 0 auto;scroll-snap-align:start}`,
      `.${r} [data-sg-part="dots"]{display:flex;gap:8px}`,
      `.${r} [data-sg-part="dots"] button{width:10px;height:10px;min-width:10px;padding:0;border-radius:999px;border:0;background:currentColor;opacity:.3;transition:opacity .2s,transform .2s}`,
      `.${r} [data-sg-part="dots"] button[aria-current="true"]{opacity:1;transform:scale(1.2)}`,
    ],
    filter: [
      `.${r} [data-sg-part="filter-item"]{transition:opacity .3s,transform .3s}`,
      `.${r} [data-sg-part="filter-item"].is-hidden{display:none}`,
    ],
    compare: [
      `.${r} [data-sg-behavior="compare"]{position:relative}`,
      `.${r} [data-sg-part="after"]{position:absolute;inset:0;clip-path:inset(0 calc(100% - var(--sg-pos,50%)) 0 0)}`,
      `.${r} [data-sg-part="range"]{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:ew-resize;margin:0}`,
      `.${r} [data-sg-behavior="compare"]:has([data-sg-part="range"]:focus-visible){outline:2px solid var(--color-primary,currentColor);outline-offset:3px}`,
    ],
    // A design's own display (flex, grid) would otherwise show a closed dialog.
    modal: [`.${r} dialog:not([open]){display:none!important}`, `.${r} dialog::backdrop{background:rgb(0 0 0 / .55)}`],
    counter: [`.${r} [data-sg-behavior="counter"]{font-variant-numeric:tabular-nums}`],
  };
  for (const b of used) rules.push(...(by[b] ?? []));
  rules.push(
    `@media (prefers-reduced-motion:reduce){.${r},.${r} *{transition:none!important;animation:none!important;scroll-behavior:auto!important}${used.has("reveal") ? `.${r}.is-enhanced [data-sg-reveal]:not(.is-visible){opacity:1;transform:none}` : ""}}`,
  );
  return rules.join("\n");
}

function renderNode(node: SceneNode, rootClass: string, isRoot: boolean, opts: CompileOptions, revealIndex: { i: number } | null): string {
  let tag = (node.tag || "div").toLowerCase();
  if (!ALLOWED_TAG.test(tag) || BLOCKED_TAGS.has(tag)) tag = "div";
  if (isRoot) tag = "section";

  const classes = [isRoot ? rootClass : nodeClass(node.id)];
  const attrs: Record<string, string> = {};
  for (const [k, v] of Object.entries(node.attrs ?? {})) {
    const key = k.toLowerCase();
    if (!/^[a-z][a-z0-9:_-]*$/.test(key) || key.startsWith("on") || key === "style") continue;
    if (key === "srcdoc" || (URL_ATTRS.has(key) && unsafeUrl(String(v)))) continue;
    if (key === "class") {
      classes.push(...String(v).split(/\s+/).filter(Boolean));
      continue;
    }
    attrs[key] = String(v);
  }
  if (node.behavior) {
    attrs["data-sg-behavior"] = node.behavior.type;
    if (node.behavior.options && Object.keys(node.behavior.options).length) attrs["data-sg-opts"] = JSON.stringify(node.behavior.options);
  }
  if (node.part) attrs["data-sg-part"] = node.part;
  if (revealIndex) {
    attrs["data-sg-reveal"] = "";
    attrs.style = `--i:${revealIndex.i++}`;
  }
  const brand = node.brand && brandElement(node.brand.element);
  if (brand && node.brand) {
    const motion = brandMotion(validMotion(brand.id, node.brand.motion))!;
    attrs["data-sg-brand"] = brand.id;
    attrs["data-sg-motion"] = motion.id;
    attrs["data-sg-trigger"] = motion.trigger;
    if (!attrs.role) attrs.role = "img";
    if (!attrs["aria-label"]) attrs["aria-label"] = brand.name;
    const vars = brandColorVars(node.brand.colors);
    if (vars) attrs.style = attrs.style ? `${attrs.style};${vars}` : vars;
  }
  if (opts.editor) attrs["data-sg-id"] = node.id;
  if (tag === "img" && !("alt" in attrs)) attrs.alt = "";
  if (tag === "button" && !("type" in attrs)) attrs.type = "button";

  const attrStr = [`class="${escapeHtml(classes.join(" "))}"`, ...Object.entries(attrs).map(([k, v]) => (v === "" ? k : `${k}="${escapeHtml(v)}"`))].join(" ");

  if (tag === "svg") {
    const raw = scopeSvgIds(sanitizeSvg(node.svg || ""), `${rootClass}-${cleanId(node.id)}`, opts.script);
    const inner = raw.replace(/^\s*<svg[^>]*>|<\/svg>\s*$/g, "");
    const own = raw.match(/^\s*<svg([^>]*)>/)?.[1] ?? ' viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"';
    const cleanedOwn = own.replace(/\sclass="[^"]*"/, "");
    return `<svg ${attrStr}${cleanedOwn} aria-hidden="${attrs["aria-label"] ? "false" : "true"}">${inner}</svg>`;
  }
  if (VOID.has(tag)) return `<${tag} ${attrStr}>`;
  if (brand) return `<${tag} ${attrStr}>${brandSvg(brand, `${rootClass}-${node.id}`)}</${tag}>`;

  // children of a reveal container get staggered indexes
  const childReveal = node.behavior?.type === "reveal" ? { i: 0 } : null;
  let inner = node.children?.length
    ? node.children.map((c) => renderNode(c, rootClass, false, opts, childReveal)).join("")
    : escapeHtml(node.text ?? "");
  if (node.part === "content") inner = `<div class="sg-inner">${inner}</div>`;
  return `<${tag} ${attrStr}>${inner}</${tag}>`;
}

export function behaviorsUsed(scene: Scene): Set<string> {
  const used = new Set<string>();
  walk(scene.root, (n) => {
    if (n.behavior) used.add(n.behavior.type);
  });
  return used;
}

const checked = new Map<string, string>();
/** What's wrong with a script's syntax, or "". Only reads it; nothing runs. */
function syntaxError(body: string): string {
  const known = checked.get(body);
  if (known !== undefined) return known;
  let problem = "";
  try {
    new Function("root", "$", "$$", body);
  } catch (e) {
    // Anything else means this page can't check scripts, which says nothing about this one.
    if (e instanceof SyntaxError) problem = e.message || "The script has a mistake.";
  }
  if (checked.size > 50) checked.clear();
  checked.set(body, problem);
  return problem;
}

/** Wraps the scene's custom script so it runs once per section instance, with node lookups by id. */
export function customJsFor(scene: Scene, rootClass: string): string {
  const body = scene.customJs?.trim();
  if (!body) return "";
  // All of a section's code is one script, so a typing mistake here would stop its tabs and carousels too.
  const mistake = syntaxError(body);
  if (mistake) return `console.warn("Section script failed:",new SyntaxError(${JSON.stringify(mistake).replace(/</g, "\\u003c")}));`;
  const safe = body.replace(/<\/script/gi, "<\\/script").replace(/<!--/g, "<\\!--");
  return `(function(){var R=${JSON.stringify(rootClass)};document.querySelectorAll("."+R).forEach(function(root){if(root.__sgCustom)return;root.__sgCustom=true;
var $=function(id){return root.querySelector(".n-"+String(id).replace(/[^a-zA-Z0-9_-]/g,"-"))};var $$=function(sel){return Array.prototype.slice.call(root.querySelectorAll(sel))};
try{(function(root,$,$$){
${safe}
})(root,$,$$)}catch(e){console.warn("Section script failed:",e)}});})();`;
}

/** Brand elements and motions placed in the scene, so exports carry only those. */
export function brandUsed(scene: Scene): { elements: Set<string>; motions: Set<string> } {
  const elements = new Set<string>();
  const motions = new Set<string>();
  walk(scene.root, (n) => {
    if (n.brand && brandElement(n.brand.element)) {
      elements.add(n.brand.element);
      motions.add(validMotion(n.brand.element, n.brand.motion));
    }
  });
  return { elements, motions };
}

export function compileScene(scene: Scene, opts: CompileOptions): SectionCode {
  const { rootClass } = opts;
  const out = { base: [] as string[], media: new Map<number, string[]>() };
  walk(scene.root, (n) => nodeCss(n, scene.root, rootClass, out));
  const media = [...out.media.entries()].sort((a, b) => a[0] - b[0]).map(([w, rules]) => `@media (min-width:${w}px){${rules.join("")}}`);
  const used = behaviorsUsed(scene);
  const brand = brandUsed(scene);
  const css = [behaviorCss(rootClass, used), brandCss(rootClass, brand.elements, brand.motions), out.base.join("\n"), media.join("\n"), scopeCustomCss(scene.customCss ?? "", scene, rootClass)]
    .filter(Boolean)
    .join("\n");
  const html = renderNode(scene.root, rootClass, true, { ...opts, script: `${scene.customJs ?? ""} ${scene.customCss ?? ""}` }, null);
  const needsRuntime = used.size > 0 || [...brand.motions].some((m) => { const t = brandMotion(m)?.trigger; return !!t && t !== "hover" && t !== "none"; });
  const js = [needsRuntime ? runtimeJs(rootClass) : "", customJsFor(scene, rootClass)].filter(Boolean).join("\n");
  return { html, css: sealCss(css), js };
}
