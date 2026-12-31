import { normalizeScene } from "../scene/validate";
import type { Scene, SceneNode, StyleProps } from "../scene/types";
import { tokenVariables } from "../tokens";
import type { DesignSystem } from "../types";
import type { Diagram } from "./types";

function rgb(value: string): [number, number, number] | null {
  const v = value.trim();
  const fn = v.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i);
  if (fn) return [Number(fn[1]), Number(fn[2]), Number(fn[3])];
  const m = v.match(/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i);
  if (!m) return null;
  const h = m[1].length < 6 ? [...m[1]].map((c) => c + c).join("") : m[1];
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}

function luminance(c: [number, number, number]): number {
  const [r, g, b] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const x = rgb(a);
  const y = rgb(b);
  if (!x || !y) return 1;
  const [hi, lo] = [luminance(x), luminance(y)].sort((p, q) => q - p);
  return (hi + 0.05) / (lo + 0.05);
}

export interface Tone {
  background: string;
  ink: string;
}

const FALLBACK = { name: "--color-primary", value: "#4f46e5" };

/** One brand colour per stage, each with black or white text, whichever reads better on it. */
export function stageTones(ds: DesignSystem, count: number): Tone[] {
  const rank = (n: string) => {
    const i = ["primary", "accent", "secondary", "navy"].indexOf(n.replace("--color-", ""));
    return i < 0 ? 9 : i;
  };
  const seen = new Set<string>();
  const strong = Object.entries(tokenVariables(ds))
    .filter(([n]) => n.startsWith("--color-") && !/hover|contrast|text|focus|border|divider|background|surface|link|error|danger|success|warning|muted/.test(n))
    .map(([name, value]) => ({ name, value: value.trim().toLowerCase() }))
    .filter(({ value }) => {
      const c = rgb(value);
      // Greys and near-whites don't tell stages apart.
      if (!c || Math.max(...c) - Math.min(...c) < 40 || seen.has(value)) return false;
      seen.add(value);
      return true;
    })
    .sort((a, b) => rank(a.name) - rank(b.name));
  // Two near-identical blues look like one stage, so keep only colours that are clearly different.
  const apart: typeof strong = [];
  for (const s of strong) {
    const c = rgb(s.value)!;
    if (apart.every((o) => Math.hypot(...rgb(o.value)!.map((v, i) => v - c[i])) > 70)) apart.push(s);
  }
  // A brand with only greys still gets text that reads on its own primary colour.
  const primary = tokenVariables(ds)["--color-primary"]?.trim().toLowerCase();
  const list = apart.length ? apart : [primary && rgb(primary) ? { name: "--color-primary", value: primary } : FALLBACK];
  return Array.from({ length: count }, (_, i) => {
    const { name, value } = list[i % list.length];
    return { background: `var(${name}, ${value})`, ink: contrast(value, "#ffffff") >= contrast(value, "#111111") ? "#ffffff" : "#111111" };
  });
}

const node = (id: string, tag: string, name: string, base: StyleProps, rest: Partial<SceneNode> & { responsive?: Record<string, StyleProps> } = {}): SceneNode => {
  const { responsive, ...more } = rest;
  return { id, tag, name, style: { base, ...(responsive ? { responsive } : {}) }, ...more };
};

/**
 * Everything the section needs to know is in the markup: each box lists the boxes it
 * feeds in data-to. The arrows are measured from the boxes as they are on the page, so
 * they stay right when text is edited, the width changes, or boxes come and go.
 */
const SCRIPT = `var board=$("board");if(!board)return;
var boxes=$$("[data-box]"),notes=$$("[data-note]"),editing=root.hasAttribute("data-sg-id"),current=null;
var NS="http://www.w3.org/2000/svg",svg=document.createElementNS(NS,"svg");
svg.setAttribute("aria-hidden","true");svg.setAttribute("class","kd-wires");board.appendChild(svg);
var id=function(b){return b.getAttribute("data-box")},to=function(b){return (b.getAttribute("data-to")||"").split(" ").filter(Boolean)};
var feeds=function(a,b){return to(a).indexOf(id(b))>=0};
// A duplicated box shares its id, so the second copy goes with the second description, if there is one.
var noteOf=function(b){
  var same=function(list,attr){return list.filter(function(x){return x.getAttribute(attr)===id(b)})};
  return same(notes,"data-note")[same(boxes,"data-box").indexOf(b)]||null;
};
function title(b){var h=document.createElement("h3");h.className="kd-name";h.textContent=b.textContent;return h}
var area=$("notes"),head=null;
if(editing)boxes.forEach(function(b){var n=noteOf(b);if(n)n.insertBefore(title(b),n.firstChild)});
function trace(start,forward){
  var found=[start],queue=[start];
  while(queue.length){var x=queue.shift();boxes.forEach(function(b){if(found.indexOf(b)<0&&(forward?feeds(x,b):feeds(b,x))){found.push(b);queue.push(b)}})}
  return found;
}
function draw(){
  var R=board.getBoundingClientRect(),down=getComputedStyle(board).flexDirection==="column",out="",glow="";
  if(!R.width)return;
  var lit=current?trace(current,true).concat(trace(current,false)):null,on=function(b){return !lit||lit.indexOf(b)>=0};
  var at=function(b){var q=b.getBoundingClientRect(),x=q.left-R.left-board.clientLeft,y=q.top-R.top-board.clientTop;return down?{mid:x+q.width/2,from:y,to:y+q.height}:{mid:y+q.height/2,from:x,to:x+q.width}};
  var pt=function(a,m){a=Math.round(a*10)/10;m=Math.round(m*10)/10;return down?m+" "+a:a+" "+m};
  boxes.forEach(function(a){
    boxes.forEach(function(b){
      if(!feeds(a,b))return;
      var p=at(a),q=at(b),gap=q.from-p.to;if(gap<8)return;
      var turn=p.to+(down?Math.min(11,gap/2):gap/2-3),dim=!on(a)||!on(b);
      var line=["M"+pt(p.to,p.mid),pt(turn,p.mid),pt(turn,q.mid),pt(q.from-9,q.mid)].join("L");
      out+='<path class="kd-line'+(dim?" kd-off":"")+'" d="'+line+'"/><path class="kd-tip'+(dim?" kd-off":"")+'" d="M'+pt(q.from-1,q.mid)+"L"+pt(q.from-11,q.mid-6)+"L"+pt(q.from-11,q.mid+6)+'Z"/>';
      if(lit&&!dim)glow+='<path class="kd-go" d="'+line+'"/>';
    });
  });
  svg.innerHTML=out+glow;
}
function show(b){
  current=b;
  var lit=b?trace(b,true).concat(trace(b,false)):null;
  boxes.forEach(function(x){x.classList.toggle("kd-dim",!!lit&&lit.indexOf(x)<0);x.setAttribute("aria-pressed",x===b?"true":"false")});
  if(!editing){
    var mine=b&&noteOf(b);
    notes.forEach(function(n){n.hidden=b?n!==mine:n.getAttribute("data-note")!=="all"});
    if(head){head.remove();head=null}
    if(b&&area){head=title(b);area.insertBefore(head,area.firstChild)}
  }
  draw();
}
boxes.forEach(function(b){b.addEventListener("click",function(){show(b===current?null:b)})});
root.addEventListener("keydown",function(e){if(e.key==="Escape"&&current)show(null)});
show(null);
// Reveal animations move boxes without resizing them.
root.addEventListener("transitionend",function(e){if(e.propertyName==="transform")draw()});
root.addEventListener("animationend",draw);
if(window.ResizeObserver){var ro=new ResizeObserver(draw);ro.observe(board);boxes.forEach(function(b){ro.observe(b)})}else window.addEventListener("resize",draw);
if(document.fonts&&document.fonts.ready)document.fonts.ready.then(draw);`;

const CSS = `#board .kd-wires{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible}
#board .kd-line{fill:none;stroke:var(--color-text,#33393d);stroke-width:2}
#board .kd-tip{fill:var(--color-text,#33393d)}
#board .kd-off{opacity:.15}
#board .kd-go{fill:none;stroke:var(--color-primary,#4f46e5);stroke-width:4;stroke-linecap:round;stroke-dasharray:2 14;animation:kd-go .8s linear infinite}
@keyframes kd-go{to{stroke-dashoffset:-16}}
#board [data-box]{transition:opacity .25s,box-shadow .25s}
#board [data-box].kd-dim{opacity:.3}
#board [data-box][aria-pressed="true"]{box-shadow:0 0 0 3px var(--color-background,#fff),0 0 0 6px var(--color-primary,#4f46e5)}
@media (hover:hover){#board [data-box]:hover{box-shadow:0 0 0 3px var(--color-background,#fff),0 0 0 5px var(--color-text,#33393d)}}
#notes .kd-name{margin:0;font-family:var(--font-heading,inherit);font-size:20px;font-weight:500;line-height:1.3;color:var(--color-text,#33393d)}
#notes [hidden]{display:none}`;

/** Lays the diagram out as an editable scene in the project's colours and fonts. */
export function diagramScene(d: Diagram, ds: DesignSystem): Scene {
  const tones = stageTones(ds, d.stages.length);
  const label: StyleProps = { "font-size": "16px", "line-height": "1.4", color: "var(--color-text, #33393d)", "text-align": "center", "overflow-wrap": "anywhere" };
  const hasTop = d.stages.some((s) => s.top);
  const hasBottom = d.stages.some((s) => s.bottom);

  const stages = d.stages.map((s, i) => {
    const tight = s.boxes.length > 3;
    const kids: SceneNode[] = [];
    // An empty label still holds its row, so the boxes of every stage line up.
    if (hasTop)
      kids.push(
        node(`${s.id}-top`, "p", "Stage label", { ...label, position: "relative", "z-index": "1", width: "max-content", "max-width": "100%", margin: "0 auto 16px", padding: "2px 8px", background: "var(--color-surface, #f5f5f5)", ...(s.top ? {} : { display: "none" }) }, {
          text: s.top,
          responsive: { "768": { display: "block", margin: "0 auto 14px", "align-self": "end" } },
        }),
      );
    kids.push(
      node(`${s.id}-boxes`, "div", "Boxes", { display: "flex", gap: tight ? "6px" : "10px" }, {
        responsive: { "768": { "flex-direction": "column", gap: "20px" } },
        children: s.boxes.map((b) =>
          node(b.id, "button", b.name || "Box", {
            flex: "1 1 0",
            "min-width": "0",
            "min-height": "72px",
            padding: tight ? "8px 4px" : "10px 8px",
            border: "0",
            "border-radius": "var(--radius-md, 0px)",
            background: tones[i].background,
            color: tones[i].ink,
            "font-size": tight ? "13px" : "15px",
            "font-weight": "500",
            "line-height": "1.3",
            "text-align": "center",
            "overflow-wrap": "break-word",
          }, {
            text: b.name,
            attrs: { "data-box": b.id, ...(b.to.length ? { "data-to": b.to.join(" ") } : {}) },
            responsive: { "768": { padding: "14px 12px", "font-size": d.stages.length > 4 ? "15px" : "18px" } },
          }),
        ),
      }),
    );
    if (hasBottom)
      kids.push(node(`${s.id}-bottom`, "p", "Stage caption", { ...label, display: "none" }, { text: s.bottom, responsive: { "768": { display: "block", margin: "14px 0 0" } } }));
    return node(s.id, "div", s.top || `Stage ${i + 1}`, { "min-width": "0" }, {
      responsive: { "768": { flex: "1 1 0", display: "grid", "grid-template-rows": [hasTop && "auto", "1fr", hasBottom && "auto"].filter(Boolean).join(" "), "align-items": "stretch" } },
      children: kids,
    });
  });

  // The script adds the box's name above its description, so a renamed box is renamed in one place.
  const note = (id: string, name: string, text: string) =>
    node(`note-${id}`, "div", `${name || "Box"} description`, { "max-width": "65ch" }, {
      attrs: { "data-note": id },
      children: text ? [node(`note-${id}-text`, "p", "Description", { "font-size": "16px", "line-height": "1.6", color: "var(--color-text, #33393d)" }, { text })] : [],
    });

  const head: SceneNode[] = [
    ...(d.heading
      ? [
          node("heading", "h2", "Heading", { "font-family": "var(--font-heading, inherit)", "font-size": "28px", "font-weight": "400", "line-height": "1.2", "text-wrap": "balance", color: "var(--color-text, #33393d)" }, {
            text: d.heading,
            responsive: { "768": { "font-size": "36px" } },
          }),
        ]
      : []),
    ...(d.intro ? [node("intro", "p", "Intro", { "margin-top": "10px", "font-size": "17px", "line-height": "1.6", color: "var(--color-text, #33393d)", "max-width": "65ch" }, { text: d.intro })] : []),
  ];

  // Through the same checks as any other design: safe ids, string values, known fields.
  return normalizeScene({
    version: 1,
    root: node("root", "section", "Section", { padding: "40px 16px", background: "var(--color-background, #ffffff)", "font-family": "var(--font-body, system-ui, sans-serif)" }, {
      attrs: d.heading ? {} : { "aria-label": "Block diagram" },
      responsive: { "768": { padding: "64px 32px" } },
      children: [
        node("inner", "div", "Content", { "max-width": "1280px", margin: "0 auto" }, {
          children: [
            ...(head.length ? [node("head", "header", "Header", { "margin-bottom": "28px" }, { children: head })] : []),
            node("board", "div", "Diagram", { position: "relative", display: "flex", "flex-direction": "column", gap: "26px", padding: "18px 14px", background: "var(--color-surface, #f5f5f5)", "border-radius": "var(--radius-md, 0px)" }, {
              responsive: { "768": { "flex-direction": "row", gap: d.stages.length > 4 ? "36px" : "52px", padding: "24px", "min-height": "340px" } },
              children: stages,
            }),
            node("notes", "div", "Descriptions", { "margin-top": "24px", "min-height": "88px", display: "grid", gap: "6px", "align-content": "start" }, {
              attrs: { "aria-live": "polite" },
              children: [
                note("all", "Starting", "Choose any box to light up its path."),
                ...d.stages.flatMap((s) => s.boxes.map((b) => note(b.id, b.name, b.text))),
              ],
            }),
          ],
        }),
      ],
    }),
    customCss: CSS,
    customJs: SCRIPT,
  });
}
