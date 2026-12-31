import { unsafeUrl } from "../scene/compile";
import type { SectionCode } from "../types";
import type { InteractiveImage } from "./types";

const escAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escText = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const pct = (n: number) => `${+(n * 100).toFixed(3)}%`;
/** A CSS url() value that is safe inside a style attribute. */
const cssUrl = (u: string) => `url(&quot;${u.replace(/["\\\n\r]/g, (c) => encodeURIComponent(c))}&quot;)`;
const safeColor = (c: string) => (/^#[0-9a-f]{3,8}$|^(rgb|hsl)a?\([\d\s.,%/]+\)$/i.test(c.trim()) ? c.trim() : "#38b6f0");

/**
 * Builds the section's HTML, CSS and JS from an interactive image. Everything is
 * scoped to the section's root class, so several can sit on one page.
 */
export function compileInteractive(cfg: InteractiveImage, rootClass: string): SectionCode {
  const R = `.${rootClass}`;
  const layered = cfg.layers !== "off";
  const base = layered && cfg.baseSrc ? cfg.baseSrc : cfg.src;
  const dark = cfg.background === "dark";
  const accent = safeColor(cfg.accent);
  const n = cfg.regions.length;

  const regions = cfg.regions
    .map((r, i) => {
      const cx = r.x + r.w / 2 - 0.5;
      const cy = r.y + r.h / 2 - 0.5;
      const style = [
        `left:${pct(r.x)}`,
        `top:${pct(r.y)}`,
        `width:${pct(r.w)}`,
        `height:${pct(r.h)}`,
        `--i:${i}`,
        `--dx:${(cx * 2).toFixed(3)}`,
        `--dy:${(cy * 2).toFixed(3)}`,
        `--z:${(0.35 + (i % 4) * 0.22).toFixed(2)}`,
        `--bs:${+((1 / r.w) * 100).toFixed(3)}% ${+((1 / r.h) * 100).toFixed(3)}%`,
        `--bp:${r.w >= 1 ? 0 : +((r.x / (1 - r.w)) * 100).toFixed(3)}% ${r.h >= 1 ? 0 : +((r.y / (1 - r.h)) * 100).toFixed(3)}%`,
      ].join(";");
      const label = r.text ? `${r.title}. ${r.text}` : r.title;
      return `      <button type="button" class="ii-r" style="${style}" aria-label="${escAttr(label.slice(0, 300))}" data-t="${escAttr(r.title)}" data-d="${escAttr(r.text)}"${r.link && !unsafeUrl(r.link) ? ` data-l="${escAttr(r.link)}"` : ""}><i></i></button>`;
    })
    .join("\n");

  const head =
    cfg.heading || cfg.intro
      ? `  <div class="ii-head">${cfg.heading ? `\n    <h2>${escText(cfg.heading)}</h2>` : ""}${cfg.intro ? `\n    <p>${escText(cfg.intro)}</p>` : ""}\n  </div>\n`
      : "";

  const html = `<section class="${rootClass} ii" data-fx="${cfg.fx.join(" ")}" data-layers="${cfg.layers}" data-amb="${cfg.ambient.join(" ")}">
  <div class="ii-wrap">
${head}  <div class="ii-stage">
    <div class="ii-tilt">
    <div class="ii-img" style="aspect-ratio:${cfg.width} / ${cfg.height};--src:${cssUrl(cfg.src)}">
     <div class="ii-zoom">
      <img class="ii-base" src="${escAttr(base)}" alt="${escAttr(cfg.alt)}" width="${cfg.width}" height="${cfg.height}" draggable="false">
${regions}
     </div>
      <div class="ii-sweep" aria-hidden="true"></div>
      <div class="ii-scan" aria-hidden="true"></div>
      <div class="ii-tip" role="tooltip" aria-hidden="true"></div>
    </div>
    </div>
  </div>
  <div class="ii-card" aria-live="polite" hidden></div>
  </div>
</section>`;

  const ink = dark ? "#f2f5f7" : "#33393D";
  const mute = dark ? "#a9b4bb" : "#5A6268";
  const css = `${R}{--acc:${accent};--s:1;--e:0;--px:0;--py:0;--n:${Math.max(1, n)};position:relative;padding:clamp(32px,5vw,72px) 0;background:${dark ? "#05080d" : "#ffffff"};color:${ink};font-family:var(--font-body,system-ui,sans-serif);overflow-x:clip}
${R} *{box-sizing:border-box}
${R} .ii-wrap{max-width:1320px;margin:0 auto;padding:0 max(4vw,16px)}
${R} .ii-head{margin:0 0 clamp(18px,2.4vw,32px);max-width:760px}
${R} .ii-head h2{margin:0;font-family:var(--font-heading,inherit);font-size:clamp(26px,3vw,38px);line-height:1.15;font-weight:400;color:${ink};text-wrap:balance}
${R} .ii-head p{margin:10px 0 0;font-size:clamp(15px,1.2vw,18px);line-height:1.6;color:${mute}}
${R} .ii-stage{perspective:1600px}
${R} .ii-tilt{transition:transform .25s ease-out;transform-style:preserve-3d}
${R} .ii-img{position:relative;width:100%;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}
${R} .ii-zoom{position:absolute;inset:0}
${R} .ii-base{display:block;width:100%;height:100%;object-fit:fill;transition:filter .35s}
${R} .ii-r{position:absolute;margin:0;padding:0;border:0;background:transparent;cursor:pointer;border-radius:2px;-webkit-tap-highlight-color:transparent;transition:transform .3s cubic-bezier(.2,.8,.2,1),box-shadow .3s,opacity .6s,translate .8s cubic-bezier(.2,.75,.2,1);transition-delay:0s,0s,var(--rd,0s),var(--rd,0s)}
${R} .ii-r:focus-visible{outline:3px solid var(--acc);outline-offset:2px;z-index:4}
${R} .ii-r i{position:absolute;inset:0;background-image:var(--src);background-size:var(--bs);background-position:var(--bp);background-repeat:no-repeat;opacity:0;transition:opacity .3s,filter .35s;border-radius:inherit;pointer-events:none}
${R} .ii-r.on i{opacity:1}
${R} .ii-img.hov[data-spot] .ii-base,${R} .ii-img.hov[data-spot] .ii-r:not(.on) i{filter:brightness(.42) saturate(.7)}
${R}[data-fx~=lift] .ii-r.on{transform:translateY(calc(-5px * var(--s))) scale(1.025);box-shadow:0 16px 30px rgba(0,0,0,.4);z-index:3}
${R}[data-fx~=glow] .ii-r.on{box-shadow:0 0 0 2px #fff,0 0 22px 4px var(--acc);z-index:3}
${R}[data-fx~=glow][data-fx~=lift] .ii-r.on{box-shadow:0 0 0 2px #fff,0 0 22px 4px var(--acc),0 16px 30px rgba(0,0,0,.4)}
${R}[data-fx~=hints] .ii-r:not(.seen)::after{content:"";position:absolute;right:6px;top:6px;width:10px;height:10px;border-radius:50%;background:#fff;border:2px solid var(--acc);animation:ii-ping 2s infinite;animation-delay:calc(var(--i) * .13s);pointer-events:none}
${R}.ii-touched .ii-r::after{display:none}
@keyframes ii-ping{0%{box-shadow:0 0 0 0 rgba(255,255,255,.85)}70%{box-shadow:0 0 0 10px rgba(255,255,255,0)}100%{box-shadow:0 0 0 0 rgba(255,255,255,0)}}
${R} .ii-img.rev .ii-base{filter:brightness(.25)}
${R} .ii-img.rev .ii-r i{opacity:0;transition:opacity .5s}
${R} .ii-img.rev .ii-r.lit i{opacity:1}
${R} .ii-tip{position:absolute;z-index:6;left:0;top:0;max-width:min(280px,80%);padding:10px 12px;border-radius:8px;background:#0b1b28;color:#fff;font-size:13px;line-height:1.45;pointer-events:none;opacity:0;transform:translate(-50%,calc(-100% - 10px)) translateY(4px);transition:opacity .2s,transform .2s;box-shadow:0 10px 24px rgba(0,0,0,.35)}
${R} .ii-tip.below{transform:translate(-50%,10px)}
${R} .ii-tip.show{opacity:1;transform:translate(-50%,calc(-100% - 10px))}
${R} .ii-tip.below.show{transform:translate(-50%,12px)}
${R} .ii-tip b{display:block;font-weight:600;margin-bottom:2px}
${R} .ii-card{margin-top:16px;padding:16px 18px;border-left:3px solid var(--acc);background:${dark ? "#0f1a24" : "#F5F5F5"};color:${ink};font-size:15px;line-height:1.6}
${R} .ii-card b{display:block;font-size:17px;font-weight:500;margin-bottom:2px}
${R} .ii-card p{margin:0;color:${mute}}
${R} .ii-card a{display:inline-block;margin-top:6px;color:var(--acc);font-weight:500}
${R} .ii-sweep,${R} .ii-scan{display:none;position:absolute;inset:0;pointer-events:none;overflow:hidden}
/* layers: the parts sit over a filled-in copy of the picture and can move */
${R}:not([data-layers=off]) .ii-r i{opacity:1}
${R}:not([data-layers=off]) .ii-r i{filter:drop-shadow(0 4px 8px rgba(0,0,0,.25))}
${R}:not([data-layers=off]) .ii-img.hov[data-spot] .ii-r:not(.on) i{filter:brightness(.42) saturate(.7)}
${R}[data-layers=float] .ii-r i{animation:ii-float 6s ease-in-out infinite;animation-delay:calc(var(--i) * -1.1s)}
@keyframes ii-float{50%{transform:translateY(calc(-4px * var(--s)))}}
${R}[data-layers=build] .ii-r{--rd:calc(var(--i) * .12s)}
${R}[data-layers=build]:not(.in) .ii-r{opacity:0;translate:0 calc(-70px * var(--s))}
${R}[data-layers=explode] .ii-r{translate:calc(var(--dx) * var(--e) * 36px * var(--s)) calc(var(--dy) * var(--e) * 44px * var(--s));transition-property:transform,box-shadow,opacity,translate;transition-duration:.3s,.3s,.6s,.12s}
${R}[data-layers=parallax] .ii-r{translate:calc(var(--px) * var(--z) * 18px * var(--s)) calc(var(--py) * var(--z) * 14px * var(--s));transition-property:transform,box-shadow,opacity,translate;transition-duration:.3s,.3s,.6s,.4s}
${R}[data-layers=parallax] .ii-base{translate:calc(var(--px) * -4px * var(--s)) calc(var(--py) * -3px * var(--s));transition:translate .4s,filter .35s}
/* whole-image motion */
${R}[data-amb~=sweep] .ii-sweep{display:block}
${R} .ii-sweep::before{content:"";position:absolute;top:-20%;bottom:-20%;width:22%;left:-30%;background:linear-gradient(100deg,transparent,rgba(255,255,255,.38),transparent);mix-blend-mode:screen;filter:blur(4px);animation:ii-sweep 7s ease-in-out infinite;transform:skewX(-12deg)}
@keyframes ii-sweep{0%{left:-30%}55%,100%{left:120%}}
${R}[data-amb~=scan] .ii-scan{display:block}
${R} .ii-scan::before{content:"";position:absolute;left:0;right:0;height:10%;top:-12%;background:linear-gradient(180deg,transparent,color-mix(in srgb,var(--acc) 35%,transparent),transparent);mix-blend-mode:screen;animation:ii-scan 8s linear infinite 1.5s}
@keyframes ii-scan{0%{top:-12%}45%,100%{top:102%}}
${R}[data-amb~=zoom] .ii-zoom{animation:ii-zoom 18s ease-in-out infinite alternate;transform-origin:50% 50%}
${R}[data-amb~=zoom] .ii-img{overflow:hidden}
@keyframes ii-zoom{to{transform:scale(1.06)}}
${R}[data-amb~=pulse] .ii-r:not(.on){animation:ii-pulse calc(var(--n) * .7s) ease-in-out infinite;animation-delay:calc(var(--i) * .7s)}
@keyframes ii-pulse{0%,${Math.max(8, Math.round(100 / Math.max(1, n)) * 2)}%,100%{box-shadow:0 0 0 0 transparent}${Math.max(4, Math.round(100 / Math.max(1, n)))}%{box-shadow:0 0 0 2px var(--acc),0 0 18px 2px var(--acc)}}
@media (hover:none){${R} .ii-tip{display:none}}
@media (prefers-reduced-motion:reduce){${R} *,${R} *::before,${R} *::after{animation:none!important;transition-duration:.01s!important}${R} .ii-r{translate:none!important}}`;

  const js = `(function(){
var reduce=window.matchMedia&&matchMedia("(prefers-reduced-motion: reduce)").matches;
document.querySelectorAll("section.${rootClass}").forEach(function(root){
  if(root.__ii)return;root.__ii=1;
  var fx=(root.getAttribute("data-fx")||"").split(" "),amb=(root.getAttribute("data-amb")||"").split(" "),lay=root.getAttribute("data-layers");
  var has=function(a,k){return a.indexOf(k)>=0};
  var img=root.querySelector(".ii-img"),tilt=root.querySelector(".ii-tilt"),tip=root.querySelector(".ii-tip"),card=root.querySelector(".ii-card");
  var rs=[].slice.call(root.querySelectorAll(".ii-r"));
  if(has(fx,"spotlight"))img.setAttribute("data-spot","");
  function scale(){root.style.setProperty("--s",Math.max(.35,Math.min(1.4,img.clientWidth/1000)).toFixed(3))}
  scale();if(window.ResizeObserver)new ResizeObserver(scale).observe(img);
  var cur=null;
  function show(b){
    cur=b;img.classList.add("hov");rs.forEach(function(x){x.classList.toggle("on",x===b)});b.classList.add("seen");root.classList.add("ii-touched");
    if(has(fx,"tooltip")){
      var t=b.getAttribute("data-t"),d=b.getAttribute("data-d");tip.textContent="";var h=document.createElement("b");h.textContent=t;tip.appendChild(h);if(d)tip.appendChild(document.createTextNode(d));
      var top=b.offsetTop/img.clientHeight,cx=(b.offsetLeft+b.offsetWidth/2)/img.clientWidth*100;
      tip.style.left=Math.min(85,Math.max(15,cx))+"%";var below=top<.22;tip.classList.toggle("below",below);
      tip.style.top=(below?b.offsetTop+b.offsetHeight:b.offsetTop)+"px";tip.classList.add("show");
    }
  }
  function hide(){cur=null;img.classList.remove("hov");rs.forEach(function(x){x.classList.remove("on")});tip.classList.remove("show")}
  function open(b){
    var l=b.getAttribute("data-l");
    if(!has(fx,"card")){if(l)location.href=l;return}
    card.textContent="";var h=document.createElement("b");h.textContent=b.getAttribute("data-t");card.appendChild(h);
    var d=b.getAttribute("data-d");if(d){var p=document.createElement("p");p.textContent=d;card.appendChild(p)}
    if(l){var a=document.createElement("a");a.href=l;a.textContent="Learn more";card.appendChild(a)}
    card.hidden=false;
  }
  rs.forEach(function(b){
    b.addEventListener("pointerenter",function(e){if(e.pointerType!=="touch")show(b)});
    b.addEventListener("focus",function(){show(b)});
    b.addEventListener("click",function(){show(b);open(b)});
  });
  img.addEventListener("pointerleave",function(e){if(e.pointerType!=="touch")hide()});
  root.addEventListener("focusout",function(e){if(!root.contains(e.relatedTarget))hide()});
  root.addEventListener("keydown",function(e){if(e.key==="Escape"){hide();card.hidden=true}});
  document.addEventListener("pointerdown",function(e){if(!img.contains(e.target))hide()});
  function pointer(e){
    var r=img.getBoundingClientRect(),px=(e.clientX-r.left)/r.width*2-1,py=(e.clientY-r.top)/r.height*2-1;
    px=Math.max(-1,Math.min(1,px));py=Math.max(-1,Math.min(1,py));
    if(lay==="parallax"){root.style.setProperty("--px",px.toFixed(3));root.style.setProperty("--py",py.toFixed(3))}
    if(has(amb,"tilt"))tilt.style.transform="rotateY("+(px*5).toFixed(2)+"deg) rotateX("+(-py*4).toFixed(2)+"deg)";
  }
  if(!reduce&&(lay==="parallax"||has(amb,"tilt"))){
    root.querySelector(".ii-stage").addEventListener("pointermove",function(e){if(e.pointerType!=="touch")pointer(e)});
    root.querySelector(".ii-stage").addEventListener("pointerleave",function(){root.style.setProperty("--px",0);root.style.setProperty("--py",0);tilt.style.transform=""});
  }
  if(lay==="explode"&&!reduce){
    var ticking=0;function spread(){ticking=0;var r=img.getBoundingClientRect(),vh=window.innerHeight||800;
      var p=1-Math.abs((r.top+r.height/2)-vh/2)/(vh/2+r.height/2);root.style.setProperty("--e",Math.max(0,Math.min(1,p*1.6-.3)).toFixed(3))}
    var stage=root.querySelector(".ii-stage");
    // A page that can't scroll (e.g. a preview frame sized to the section) spreads on hover instead.
    var still=function(){return document.documentElement.scrollHeight<=(window.innerHeight||0)+4};
    window.addEventListener("scroll",function(){if(!ticking&&!still()){ticking=1;requestAnimationFrame(spread)}},{passive:true});
    stage.addEventListener("pointerenter",function(){if(still())root.style.setProperty("--e",1)});
    stage.addEventListener("pointerleave",function(){if(still())root.style.setProperty("--e",0)});
    if(!still())spread();
  }
  function reveal(){
    if(!has(fx,"reveal")||reduce||lay!=="off")return;
    img.classList.add("rev");rs.forEach(function(b,i){setTimeout(function(){b.classList.add("lit")},150+i*110)});
    setTimeout(function(){img.classList.remove("rev");rs.forEach(function(b){b.classList.remove("lit")})},150+rs.length*110+700);
  }
  function enter(){root.classList.add("in");reveal()}
  if(window.IntersectionObserver){var io=new IntersectionObserver(function(es){if(es[0].isIntersecting){io.disconnect();enter()}},{threshold:.35});io.observe(img)}else enter();
});
})();`;

  // Keyframe names are shared by the whole page, and these differ per section.
  return { html, css: css.replace(/(@keyframes |animation:)ii-/g, `$1${rootClass}-ii-`), js };
}
