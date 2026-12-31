"use client";
import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";
import { buildStandalonePage } from "@/lib/export";
import type { Breakpoint, DesignSystem, SectionCode } from "@/lib/types";
import { sortBreakpoints } from "./BreakpointEditor";
import { cx } from "./ui";

// Reports the content height (documentElement.scrollHeight never drops below the frame, so it would only grow) to the parent so the iframe can size itself.
// The iframe is sandboxed without allow-same-origin, so postMessage is the only channel.
const HEIGHT_REPORTER = `<script>(function(){var id=window.name;function s(){parent.postMessage({sgFrame:id,height:Math.max(document.body.scrollHeight,Math.ceil(document.documentElement.getBoundingClientRect().height))},"*")}var o=new ResizeObserver(s);o.observe(document.documentElement);o.observe(document.body);window.addEventListener("load",s);s();})();</script>`;
// Tells the app someone is using the preview, so they aren't signed out for being idle (see IdleGuard).
const ACTIVITY_REPORTER = `<script>(function(){var t=0,at="";["pointerdown","pointermove","keydown","wheel","touchstart"].forEach(function(k){window.addEventListener(k,function(e){if(!e.isTrusted)return;if(k==="pointermove"){var p=e.screenX+","+e.screenY;if(p===at)return;at=p}var n=Date.now();if(n-t<10000)return;t=n;parent.postMessage({sgActive:true},"*")},{passive:true,capture:true})})})();</script>`;
// Reports errors from the section's own scripts, e.g. a script written for a fixed number of items.
const ERROR_REPORTER = `<script>(function(){var id=window.name,sent=0;function r(m){if(sent++<5)parent.postMessage({sgFrame:id,scriptError:String(m).slice(0,300)},"*")}window.addEventListener("error",function(e){r(e.message)});var w=console.warn;console.warn=function(){if(arguments[0]==="Section script failed:")r(arguments[1]&&arguments[1].message||arguments[1]);return w.apply(console,arguments)}})();</script>`;

// In edit mode: clicks select the nearest [data-sg-id] element instead of interacting,
// hovered elements get a dashed outline, and the parent can highlight the selection.
const EDITOR_SCRIPT = `<style>*,*::before,*::after{animation:none!important;transition:none!important}[data-sg-reveal]{opacity:1!important;transform:none!important}[data-sg-id]{cursor:default}[data-sg-id]:hover{outline:1px dashed #6366f1!important;outline-offset:-1px}.sg-selected{outline:2px solid #4f46e5!important;outline-offset:-2px}</style><script>(function(){var id=window.name;
document.addEventListener("click",function(e){var el=e.target.closest&&e.target.closest("[data-sg-id]");e.preventDefault();e.stopPropagation();if(el)parent.postMessage({sgFrame:id,select:el.getAttribute("data-sg-id")},"*")},true);
["submit","keydown"].forEach(function(t){document.addEventListener(t,function(e){if(t==="submit"||e.key==="Enter")e.preventDefault()},true)});
window.addEventListener("message",function(e){if(!e.data||e.data.sgSelect===undefined)return;document.querySelectorAll(".sg-selected").forEach(function(x){x.classList.remove("sg-selected")});var el=e.data.sgSelect&&document.querySelector('[data-sg-id="'+e.data.sgSelect+'"]');if(el){el.classList.add("sg-selected")}});
window.addEventListener("message",function(e){if(!e.data||!e.data.sgEditable)return;e.data.sgEditable.forEach(function(sid){var el=document.querySelector('[data-sg-id="'+sid+'"]');if(!el||el.__sgEdit)return;el.__sgEdit=true;try{el.contentEditable="plaintext-only"}catch(x){el.contentEditable="true"}if(el.contentEditable!=="plaintext-only")el.contentEditable="true";el.style.cursor="text";
el.addEventListener("input",function(){parent.postMessage({sgFrame:id,edit:{id:sid,text:el.textContent}},"*")});el.addEventListener("blur",function(){parent.postMessage({sgFrame:id,editEnd:true},"*")})})});
parent.postMessage({sgFrame:id,ready:true},"*");})();</script>`;

interface EditorBinding {
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** Element ids whose text can be typed over in place. */
  editable?: string[];
  onTextEdit?: (id: string, text: string) => void;
  /** Typing in place finished (the element lost focus). */
  onEditEnd?: () => void;
}

function Frame({
  srcDoc,
  width,
  maxWidth,
  maxHeight,
  editor,
  onScriptError,
}: {
  srcDoc: string;
  width: number;
  maxWidth: number;
  maxHeight?: number;
  editor?: EditorBinding;
  onScriptError?: (message: string) => void;
}) {
  const name = `sgf-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const ref = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(400);
  const selectedId = editor?.selectedId ?? null;
  const onSelect = editor?.onSelect;
  const editable = editor?.editable;
  const onTextEdit = editor?.onTextEdit;
  const onEditEnd = editor?.onEditEnd;
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (!e.data || e.data.sgFrame !== name) return;
      if (typeof e.data.height === "number") setHeight(Math.min(e.data.height, 6000));
      if (typeof e.data.select === "string") onSelect?.(e.data.select);
      if (e.data.edit && typeof e.data.edit.id === "string") onTextEdit?.(e.data.edit.id, String(e.data.edit.text ?? ""));
      if (e.data.editEnd) onEditEnd?.();
      if (typeof e.data.scriptError === "string") onScriptError?.(e.data.scriptError);
      if (e.data.ready) {
        ref.current?.contentWindow?.postMessage({ sgSelect: selectedId }, "*");
        if (editable?.length) ref.current?.contentWindow?.postMessage({ sgEditable: editable }, "*");
      }
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [name, onSelect, selectedId, editable, onTextEdit, onEditEnd, onScriptError]);
  useEffect(() => {
    ref.current?.contentWindow?.postMessage({ sgSelect: selectedId }, "*");
  }, [selectedId]);
  const scale = Math.min(1, maxWidth / width);
  const h = maxHeight ? Math.min(height, maxHeight) : height;
  return (
    <div style={{ width: width * scale, height: h * scale }} className="sg-canvas relative overflow-hidden rounded-lg shadow-[var(--f-shadow-lg)]">
      <iframe
        ref={ref}
        name={name}
        title="Section preview"
        sandbox="allow-scripts allow-popups allow-forms"
        srcDoc={(editor ? srcDoc.replace("<body>", "<body><script>window.SG_EDITOR=1</script>") : srcDoc).replace("<body>", `<body>${onScriptError ? ERROR_REPORTER : ""}`).replace("</body>", `${HEIGHT_REPORTER}${ACTIVITY_REPORTER}${editor ? EDITOR_SCRIPT : ""}</body>`)}
        style={{ width, height: h, transform: `scale(${scale})`, transformOrigin: "top left" }}
        className="absolute left-0 top-0 border-0"
      />
    </div>
  );
}

export function Preview({
  code,
  designSystem,
  rootClass,
  breakpoints,
  compact,
  editor,
  toolbarExtra,
  toolbarEnd,
  onScriptError,
}: {
  code: SectionCode;
  designSystem: DesignSystem;
  rootClass: string;
  breakpoints: Breakpoint[];
  compact?: boolean;
  /** When set, clicking in the preview selects elements instead of interacting with them. */
  editor?: EditorBinding;
  toolbarExtra?: ReactNode;
  /** Shown at the right end of the toolbar (e.g. Export). */
  toolbarEnd?: ReactNode;
  /** Called when the section's own script throws in the preview. */
  onScriptError?: (message: string) => void;
}) {
  const bps = sortBreakpoints(breakpoints);
  const [mode, setMode] = useState<"single" | "all">("single");
  const [width, setWidth] = useState(bps[bps.length - 1]?.width ?? 1280);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [avail, setAvail] = useState(1000);
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setAvail(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const srcDoc = useMemo(() => buildStandalonePage(code, designSystem, rootClass), [code, designSystem, rootClass]);

  if (compact) {
    return (
      <div ref={wrapRef} className="w-full">
        <Frame srcDoc={srcDoc} width={bps[bps.length - 1]?.width ?? 1280} maxWidth={avail} maxHeight={1200} />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="f-panel flex flex-wrap items-center gap-2 px-3 py-2">
        {toolbarExtra}
        <div className="inline-flex flex-wrap rounded-lg bg-slate-100 p-0.5" role="group" aria-label="Breakpoint">
        {bps.map((b) => (
          <button
            key={b.name + b.width}
            onClick={() => {
              setMode("single");
              setWidth(b.width);
            }}
            className={cx(
              "rounded-md px-3 py-1 text-sm font-medium",
              mode === "single" && width === b.width ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900",
            )}
          >
            {b.name} <span className="text-slate-500">{b.width}</span>
          </button>
        ))}
        <button
          onClick={() => setMode("all")}
          className={cx(
            "rounded-md px-3 py-1 text-sm font-medium",
            mode === "all" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900",
          )}
        >
          All side by side
        </button>
        </div>
        {mode === "single" && (
          <label className="ml-auto flex items-center gap-2 text-sm text-slate-600">
            Custom
            <input type="range" min={320} max={1920} value={width} onChange={(e) => setWidth(Number(e.target.value))} className="accent-indigo-600" />
            <span className="w-16 tabular-nums">{width}px</span>
          </label>
        )}
        {toolbarEnd && <div className={cx("flex items-center", mode !== "single" && "ml-auto")}>{toolbarEnd}</div>}
      </div>
      <div ref={wrapRef} className="w-full overflow-x-auto rounded-2xl p-3">
        {mode === "single" ? (
          <div className="flex justify-center">
            <Frame srcDoc={srcDoc} width={width} maxWidth={avail - 24} editor={editor} onScriptError={onScriptError} />
          </div>
        ) : (
          <div className="flex items-start gap-4">
            {bps.map((b) => (
              <div key={b.name + b.width} className="shrink-0 space-y-1">
                <p className="text-xs font-medium text-slate-600">
                  {b.name} · {b.width}px
                </p>
                <Frame srcDoc={srcDoc} width={b.width} maxWidth={Math.max(220, b.width * 0.4)} editor={editor} onScriptError={onScriptError} />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
