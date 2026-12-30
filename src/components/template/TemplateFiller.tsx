"use client";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { brandElement } from "@/lib/brand/elements";
import { brandMotion, motionsFor } from "@/lib/brand/motions";
import { compileScene, walk } from "@/lib/scene/compile";
import type { SceneNode } from "@/lib/scene/types";
import { applyContent, groupMembership, itemsFor, newItemKey, pathFor, setItems, templateValue } from "@/lib/template/apply";
import { cleanSvg, ICONS } from "@/lib/template/icons";
import { ANIMATION_PRESETS } from "@/lib/template/presets";
import { fieldKey, type FieldSlot, type FieldValue, type FillContent, type GroupItem, type GroupSlot, type IconValue, type ImageValue, type LinkValue, type TemplateVersion } from "@/lib/template/types";
import { uploadImage } from "@/lib/upload";
import { BrandThumb } from "../BrandThumb";
import { Preview } from "../Preview";
import { Button, Input, Textarea, cx } from "../ui";

type Change = (next: FillContent) => void;

const fieldDomId = (path: string) => `fld-${path.replace(/[^a-zA-Z0-9_-]/g, "_")}`;

/**
 * The content editor people use on an approved template: a form of the editable parts on the left,
 * a live preview on the right where text can be typed over in place. Layout and styles stay locked.
 */
export function TemplateFiller({
  tv,
  content,
  onChange: onContent,
  rootClass,
  top,
  below,
}: {
  tv: TemplateVersion;
  content: FillContent;
  onChange: Change;
  rootClass: string;
  /** Shown above the form, e.g. the title field or an update banner. */
  top?: ReactNode;
  /** Shown under the preview, e.g. export. */
  below?: (code: { html: string; css: string; js: string }) => ReactNode;
}) {
  const { slots, scene } = tv;
  const [mode, setMode] = useState<"edit" | "interact">("edit");
  const [active, setActive] = useState<string | null>(null);
  const [selectedOut, setSelectedOut] = useState<string | null>(null);
  // The preview only rebuilds when typing in place stops, so the caret isn't lost.
  const [previewContent, setPreviewContent] = useState(content);
  const previewRef = useRef(previewContent);
  useEffect(() => {
    previewRef.current = previewContent;
  }, [previewContent]);
  // Errors from the design's own script for the current content (cleared when the content changes).
  const [scriptError, setScriptError] = useState<{ for: FillContent; message: string } | null>(null);
  const onScriptError = useCallback((message: string) => setScriptError((cur) => cur && cur.for === previewRef.current ? cur : { for: previewRef.current, message }), []);
  const typing = useRef(false);
  const contentRef = useRef(content);
  useEffect(() => {
    contentRef.current = content;
    if (!typing.current) {
      const t = setTimeout(() => setPreviewContent(content), 0);
      return () => clearTimeout(t);
    }
  }, [content]);

  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);
  /** Always starts from the newest content, so a change that arrives late (an upload) doesn't undo others made since. */
  const change = useCallback(
    (fn: (cur: FillContent) => FillContent) => {
      // An upload that finishes after this form closed has nowhere to go.
      if (!open.current) return;
      contentRef.current = fn(contentRef.current);
      onContent(contentRef.current);
    },
    [onContent],
  );

  const membership = useMemo(() => groupMembership(scene, slots), [scene, slots]);
  // The field shown for each element: its visible content first, attribute fields only if that's all there is.
  const fieldsByNode = useMemo(() => {
    const m = new Map<string, FieldSlot>();
    for (const f of slots.fields) if (!f.attr && !m.has(f.node)) m.set(f.node, f);
    for (const f of slots.fields) if (!m.has(f.node)) m.set(f.node, f);
    return m;
  }, [slots.fields]);

  const applied = useMemo(() => applyContent(tv, previewContent), [tv, previewContent]);
  const code = useMemo(() => compileScene(applied.scene, { rootClass }), [applied, rootClass]);
  const editorCode = useMemo(() => compileScene(applied.scene, { rootClass, editor: true }), [applied, rootClass]);
  // Exports always use the newest content, even mid-typing.
  const exportCode = useMemo(() => (previewContent === content ? code : compileScene(applyContent(tv, content).scene, { rootClass })), [previewContent, content, code, tv, rootClass]);

  const outParents = useMemo(() => {
    const m = new Map<string, string>();
    walk(applied.scene.root, (n, p) => {
      if (p) m.set(n.id, p.id);
    });
    return m;
  }, [applied]);

  const editable = useMemo(() => {
    const ids: string[] = [];
    walk(applied.scene.root, (n) => {
      const ref = applied.refs[n.id];
      const slot = ref && fieldsByNode.get(ref.node);
      if (slot && !slot.attr && (slot.kind === "text" || (slot.kind === "link" && !n.children?.length && n.text != null))) ids.push(n.id);
    });
    return ids;
  }, [applied, fieldsByNode]);

  const onSelect = useCallback(
    (outId: string) => {
      setSelectedOut(outId);
      let id: string | undefined = outId;
      while (id) {
        const ref = applied.refs[id];
        const f = ref && fieldsByNode.get(ref.node);
        if (ref && f) {
          const path = pathFor(fieldKey(f), ref.path.split("@")[1]);
          setActive(path);
          setTimeout(() => {
            const el = document.getElementById(fieldDomId(path));
            el?.scrollIntoView({ block: "center", behavior: "smooth" });
          }, 30);
          return;
        }
        id = outParents.get(id);
      }
    },
    [applied, fieldsByNode, outParents],
  );

  const onTextEdit = useCallback(
    (outId: string, text: string) => {
      const ref = applied.refs[outId];
      const slot = ref && fieldsByNode.get(ref.node);
      if (!slot || slot.attr) return;
      typing.current = true;
      const cur = contentRef.current;
      const clipped = slot.maxChars ? text.slice(0, slot.maxChars) : text;
      const prev = cur.values[ref.path] ?? templateValue(scene, slot);
      const value: FieldValue = slot.kind === "link" ? { ...(prev as LinkValue), text: clipped } : clipped;
      change((c) => ({ ...c, values: { ...c.values, [ref.path]: value } }));
      setActive(ref.path);
    },
    [applied, fieldsByNode, change, scene],
  );
  const onEditEnd = useCallback(() => {
    typing.current = false;
    setPreviewContent(contentRef.current);
  }, []);
  const binding = useMemo(() => ({ selectedId: selectedOut, onSelect, editable, onTextEdit, onEditEnd }), [selectedOut, onSelect, editable, onTextEdit, onEditEnd]);

  const topFields = slots.fields.filter((f) => !membership.has(f.node));
  const topGroups = slots.groups.filter((g) => !membership.has(g.containers[0]?.node));
  const brandTop: SceneNode[] = [];
  if (slots.brandMotions) walk(scene.root, (n) => {
    if (n.brand && brandElement(n.brand.element) && !membership.has(n.id)) brandTop.push(n);
  });
  const animations = ANIMATION_PRESETS.filter((p) => slots.animations.includes(p.id));

  const field = (f: FieldSlot, itemKey?: string) => {
    const path = pathFor(fieldKey(f), itemKey);
    return (
      <FieldEditor
        key={path}
        slot={f}
        path={path}
        active={active === path}
        value={content.values[path]}
        fallback={templateValue(scene, f)}
        onFocus={() => setActive(path)}
        onChange={(v) => change((c) => ({ ...c, values: v === undefined ? omit(c.values, path) : { ...c.values, [path]: v } }))}
        onPatch={(patch) => change((c) => ({ ...c, values: { ...c.values, [path]: { ...(c.values[path] ?? templateValue(scene, f)) as ImageValue, ...patch } } }))}
      />
    );
  };

  const group = (g: GroupSlot, outerKey?: string): ReactNode => (
    <GroupEditor
      key={pathFor(g.id, outerKey)}
      group={g}
      items={itemsFor(content, g, outerKey)}
      title={(it, i) => {
        const key = outerKey ? `${outerKey}.${it.key}` : it.key;
        const firstText = slots.fields.find((f) => f.kind === "text" && !f.attr && membership.get(f.node)?.group === g && membership.get(f.node)?.item === it.src);
        const v = firstText ? (content.values[pathFor(fieldKey(firstText), key)] ?? templateValue(scene, firstText)) : "";
        return `${g.itemLabel} ${i + 1}${typeof v === "string" && v.trim() ? ` · ${v.trim().slice(0, 28)}` : ""}`;
      }}
      onItems={(items, copyFrom) => change((cur) => {
        let next = setItems(cur, g, items, outerKey);
        if (copyFrom) {
          // Duplicate copies the item's content too.
          const [fromKey, toKey] = copyFrom.map((k) => (outerKey ? `${outerKey}.${k}` : k));
          const values = { ...next.values };
          for (const [k, v] of Object.entries(next.values)) {
            const at = k.indexOf("@");
            if (at > 0 && (k.slice(at + 1) === fromKey || k.slice(at + 1).startsWith(`${fromKey}.`))) values[`${k.slice(0, at)}@${toKey}${k.slice(at + 1 + fromKey.length)}`] = v;
          }
          next = { ...next, values };
        }
        return next;
      })}
      renderItem={(it) => {
        const key = outerKey ? `${outerKey}.${it.key}` : it.key;
        const inner = slots.fields.filter((f) => membership.get(f.node)?.group === g && membership.get(f.node)?.item === it.src);
        const innerGroups = slots.groups.filter((ig) => membership.get(ig.containers[0]?.node)?.group === g && membership.get(ig.containers[0]?.node)?.item === it.src);
        return (
          <>
            {inner.map((f) => field(f, key))}
            {innerGroups.map((ig) => group(ig, key))}
            {!inner.length && !innerGroups.length && <p className="text-xs text-slate-500">Nothing to edit in this item.</p>}
          </>
        );
      }}
    />
  );

  return (
    <div className="grid min-h-[calc(100vh-var(--f-header,4rem))] lg:grid-cols-[400px_1fr]">
      <aside className="space-y-5 overflow-y-auto border-slate-200 bg-slate-50/90 p-4 lg:sticky lg:top-[var(--f-header,4rem)] lg:h-[calc(100vh-var(--f-header,4rem))] lg:border-r" aria-label="Content">
        {top}
        {slots.backgrounds.map((b) => (
          <Block key={b.node} title={b.label}>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={b.label}>
              <Swatch on={!content.backgrounds[b.node]} label="As designed" onClick={() => change((c) => ({ ...c, backgrounds: omit(c.backgrounds, b.node) }))}>
                <span className="grid h-full place-items-center text-[10px] font-semibold text-slate-600">D</span>
              </Swatch>
              {b.options.map((o) => (
                <Swatch key={o.value} on={content.backgrounds[b.node] === o.value} label={o.label} onClick={() => change((c) => ({ ...c, backgrounds: { ...c.backgrounds, [b.node]: o.value } }))} style={{ background: o.value }} />
              ))}
            </div>
            {!b.options.length && <p className="text-xs text-slate-500">No other backgrounds were allowed for this template.</p>}
          </Block>
        ))}
        {animations.length > 1 && (
          <Block title="Animation style">
            <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Animation style">
              {animations.map((p) => {
                const on = (content.animation ?? "default") === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    title={p.description}
                    onClick={() => change((c) => ({ ...c, animation: p.id === "default" ? undefined : p.id }))}
                    className={cx("rounded border px-2 py-1.5 text-left text-xs", on ? "border-indigo-600 bg-indigo-50 text-indigo-900" : "border-slate-300 bg-white text-slate-700 hover:border-indigo-400")}
                  >
                    <span className="block font-medium">{p.label}</span>
                    <span className="block text-[11px] text-slate-500">{p.description}</span>
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-slate-500">Switch the preview to &ldquo;Try it&rdquo; to see it play.</p>
          </Block>
        )}
        {brandTop.map((n) => (
          <Block key={n.id} title={`${n.name || brandElement(n.brand!.element)?.name} · motion`}>
            <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Motion">
              {motionsFor(n.brand!.element).map((m) => {
                const on = (content.brandMotions[n.id] ?? n.brand!.motion) === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    title={m.description}
                    onClick={() => change((c) => ({ ...c, brandMotions: { ...c.brandMotions, [n.id]: m.id } }))}
                    className={cx("flex flex-col items-center gap-1 rounded border p-1 text-[10px] leading-tight", on ? "border-indigo-600 bg-indigo-50 ring-1 ring-indigo-600" : "border-slate-200 bg-white hover:border-indigo-400")}
                  >
                    <BrandThumb element={n.brand!.element} motion={m.id} colors={n.brand!.colors} className="h-16 w-full rounded-sm" />
                    <span className="text-center font-medium">{m.label}</span>
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-slate-500">{brandMotion(content.brandMotions[n.id] ?? n.brand!.motion)?.description}</p>
          </Block>
        ))}
        {topFields.length > 0 && <Block title="Content">{topFields.map((f) => field(f))}</Block>}
        {topGroups.map((g) => group(g))}
        {!slots.fields.length && !slots.groups.length && <p className="text-sm text-slate-600">This template has no editable content.</p>}
      </aside>

      <section className="min-w-0 space-y-4 p-4 lg:p-6" aria-label="Preview">
        <Preview
          code={mode === "edit" ? editorCode : code}
          designSystem={tv.designSystem}
          rootClass={rootClass}
          breakpoints={tv.breakpoints}
          editor={mode === "edit" ? binding : undefined}
          onScriptError={onScriptError}
          toolbarExtra={
            <div className="mr-2 inline-flex rounded-md border border-slate-300 bg-white p-0.5" role="group" aria-label="Preview mode">
              {(["edit", "interact"] as const).map((m) => (
                <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)} className={cx("rounded px-2.5 py-1 text-sm", mode === m ? "bg-indigo-600 text-white" : "text-slate-700")}>
                  {m === "edit" ? "Edit content" : "Try it"}
                </button>
              ))}
            </div>
          }
        />
        {scriptError && scriptError.for === previewContent && (
          <p role="status" className="rounded bg-amber-50 px-3 py-2 text-sm text-amber-900">
            Part of this design&apos;s interactive behaviour doesn&apos;t handle the current number of items yet, so it may not animate fully. Try fewer items, or ask an admin.
            <span className="mt-0.5 block font-mono text-[11px] text-amber-700">Script error: {scriptError.message}</span>
          </p>
        )}
        {mode === "edit" && <p className="text-xs text-slate-500">Click any text in the preview to type over it, or click an image, icon or button to jump to its field.</p>}
        {below?.(exportCode)}
      </section>
    </div>
  );
}

function omit<T>(o: Record<string, T>, k: string): Record<string, T> {
  const next = { ...o };
  delete next[k];
  return next;
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2.5 rounded-2xl border border-slate-200 bg-white p-3">
      <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
      {children}
    </section>
  );
}

function Swatch({ on, label, onClick, style, children }: { on: boolean; label: string; onClick: () => void; style?: React.CSSProperties; children?: ReactNode }) {
  return (
    <button type="button" role="radio" aria-checked={on} aria-label={label} title={label} onClick={onClick} style={style} className={cx("h-8 w-10 rounded-sm border border-slate-300", on && "ring-2 ring-indigo-600 ring-offset-1")}>
      {children}
    </button>
  );
}

function GroupEditor({
  group,
  items,
  title,
  onItems,
  renderItem,
}: {
  group: GroupSlot;
  items: GroupItem[];
  title: (it: GroupItem, i: number) => string;
  onItems: (items: GroupItem[], copy?: [string, string]) => void;
  renderItem: (it: GroupItem) => ReactNode;
}) {
  const [open, setOpen] = useState<string | null>(items[0]?.key ?? null);
  const canAdd = items.length < group.max;
  const canRemove = items.length > group.min;
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= items.length) return;
    const next = [...items];
    [next[i], next[j]] = [next[j], next[i]];
    onItems(next);
  };
  const add = () => {
    const src = items.length ? items[items.length - 1].src : 0;
    const it = { key: newItemKey(), src };
    onItems([...items, it]);
    setOpen(it.key);
  };
  return (
    <section className="space-y-2 rounded-2xl border border-slate-200 bg-white p-3">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-900">{group.label}</h2>
        <span className="sg-label">
          {items.length} · {group.min}–{group.max}
        </span>
      </div>
      <ol className="space-y-1.5">
        {items.map((it, i) => (
          <li key={it.key} className="rounded border border-slate-200">
            <div className="flex items-center gap-1 px-2 py-1.5">
              <button type="button" className="min-w-0 flex-1 truncate text-left text-sm font-medium text-slate-800" aria-expanded={open === it.key} onClick={() => setOpen(open === it.key ? null : it.key)}>
                <span aria-hidden className="mr-1 text-slate-400">{open === it.key ? "▾" : "▸"}</span>
                {title(it, i)}
              </button>
              <IconBtn label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>↑</IconBtn>
              <IconBtn label="Move down" disabled={i === items.length - 1} onClick={() => move(i, 1)}>↓</IconBtn>
              <IconBtn
                label={`Duplicate ${group.itemLabel.toLowerCase()}`}
                disabled={!canAdd}
                onClick={() => {
                  const copy = { key: newItemKey(), src: it.src };
                  const next = [...items];
                  next.splice(i + 1, 0, copy);
                  onItems(next, [it.key, copy.key]);
                  setOpen(copy.key);
                }}
              >
                ⧉
              </IconBtn>
              <IconBtn label={`Remove ${group.itemLabel.toLowerCase()}`} disabled={!canRemove} onClick={() => onItems(items.filter((x) => x.key !== it.key))}>
                ✕
              </IconBtn>
            </div>
            {open === it.key && <div className="space-y-3 border-t border-slate-200 p-2.5">{renderItem(it)}</div>}
          </li>
        ))}
      </ol>
      <Button variant="secondary" className="w-full" disabled={!canAdd} onClick={add}>
        + Add {group.itemLabel.toLowerCase()}
      </Button>
      {!canAdd && <p className="text-xs text-slate-500">This design allows up to {group.max}.</p>}
    </section>
  );
}

function IconBtn({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick} className="grid h-6 w-6 place-items-center rounded text-xs text-slate-600 hover:bg-slate-100 hover:text-indigo-600 disabled:opacity-30">
      {children}
    </button>
  );
}

function FieldEditor({
  slot,
  path,
  active,
  value,
  fallback,
  onFocus,
  onChange,
  onPatch,
}: {
  slot: FieldSlot;
  path: string;
  active: boolean;
  value: FieldValue | undefined;
  fallback: FieldValue;
  onFocus: () => void;
  onChange: (v: FieldValue | undefined) => void;
  /** Changes part of an image field as it is by then, not as it was when the change began. */
  onPatch: (patch: Partial<ImageValue>) => void;
}) {
  const v = value ?? fallback;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!active) return;
    const el = ref.current?.querySelector<HTMLElement>("input,textarea");
    if (el && document.activeElement?.tagName !== "IFRAME") el.focus({ preventScroll: true });
  }, [active]);
  const reset = value !== undefined && (
    <button type="button" className="text-[11px] text-slate-500 underline hover:text-indigo-600" onClick={() => onChange(undefined)}>
      Reset
    </button>
  );
  const head = (
    <div className="flex items-baseline justify-between gap-2">
      <span className="text-xs font-medium text-slate-700">{slot.label}</span>
      {reset}
    </div>
  );
  return (
    <div ref={ref} id={fieldDomId(path)} onFocus={onFocus} className={cx("space-y-1 rounded p-1 -m-1", active && "bg-indigo-50 ring-1 ring-indigo-300")}>
      {slot.kind === "text" && <TextInput slot={slot} label={slot.label} head={head} value={v as string} onChange={onChange} />}
      {slot.kind === "link" && <LinkInput slot={slot} head={head} value={v as LinkValue} onChange={onChange} />}
      {slot.kind === "image" && <ImageInput head={head} value={v as ImageValue} onPatch={onPatch} />}
      {slot.kind === "icon" && <IconInput head={head} value={v as IconValue} onChange={onChange} />}
    </div>
  );
}

function Counter({ n, max }: { n: number; max?: number }) {
  if (!max) return null;
  return <span className={cx("text-[11px] tabular-nums", n > max ? "text-red-600" : "text-slate-400")}>{n}/{max}</span>;
}

function TextInput({ slot, label, head, value, onChange }: { slot: FieldSlot; label: string; head: ReactNode; value: string; onChange: (v: string) => void }) {
  const props = { "aria-label": label, value, maxLength: slot.maxChars, onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(e.target.value) };
  return (
    <>
      {head}
      {slot.multiline ? <Textarea {...props} className="min-h-20 py-1.5" /> : <Input {...props} className="py-1.5" />}
      <div className="text-right">
        <Counter n={value.length} max={slot.maxChars} />
      </div>
    </>
  );
}

function LinkInput({ slot, head, value, onChange }: { slot: FieldSlot; head: ReactNode; value: LinkValue; onChange: (v: LinkValue) => void }) {
  const badUrl = !!value.href && !/^(https?:\/\/|\/|#|mailto:|tel:)/i.test(value.href.trim());
  return (
    <>
      {head}
      {value.text !== undefined && (
        <>
          <Input aria-label={`${slot.label} text`} placeholder="Button text" value={value.text} maxLength={slot.maxChars} onChange={(e) => onChange({ ...value, text: e.target.value })} className="py-1.5" />
          <div className="text-right">
            <Counter n={value.text.length} max={slot.maxChars} />
          </div>
        </>
      )}
      <Input aria-label={`${slot.label} link`} placeholder="https://… or /page" value={value.href} onChange={(e) => onChange({ ...value, href: e.target.value })} className="py-1.5 font-mono text-xs" />
      {badUrl && <p className="text-[11px] text-amber-700">Links usually start with https://, / or #.</p>}
      <label className="flex items-center gap-2 text-xs text-slate-600">
        <input type="checkbox" checked={!!value.newTab} onChange={(e) => onChange({ ...value, newTab: e.target.checked })} />
        Open in a new tab
      </label>
    </>
  );
}

function ImageInput({ head, value, onPatch }: { head: ReactNode; value: ImageValue; onPatch: (patch: Partial<ImageValue>) => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <>
      {head}
      <div className="flex gap-2">
        {value.src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={value.src} alt="" className="h-16 w-20 shrink-0 rounded border border-slate-200 bg-slate-100 object-cover" />
        ) : (
          <div className="grid h-16 w-20 shrink-0 place-items-center rounded border border-dashed border-slate-300 text-[10px] text-slate-400">No image</div>
        )}
        <div className="min-w-0 flex-1 space-y-1.5">
          <Button
            type="button"
            variant="secondary"
            className="w-full py-1.5"
            disabled={busy}
            onClick={() => fileRef.current?.click()}
          >
            {busy ? "Uploading…" : "Upload image"}
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            className="hidden"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              setBusy(true);
              setError("");
              try {
                onPatch({ src: await uploadImage(file) });
              } catch (err) {
                setError(err instanceof Error ? err.message : String(err));
              } finally {
                setBusy(false);
              }
            }}
          />
          <Input aria-label="Image URL" placeholder="or paste an image URL" value={value.src.startsWith("data:") ? "" : value.src} onChange={(e) => onPatch({ src: e.target.value })} className="py-1 font-mono text-[11px]" />
        </div>
      </div>
      <Input aria-label="Alt text" placeholder="Describe the image for screen readers" value={value.alt} onChange={(e) => onPatch({ alt: e.target.value })} className="py-1.5" />
      {!value.alt.trim() && <p className="text-[11px] text-amber-700">Add alt text, unless the image is only decoration.</p>}
      {error && <p className="text-[11px] text-red-600">{error}</p>}
    </>
  );
}

function IconInput({ head, value, onChange }: { head: ReactNode; value: IconValue; onChange: (v: IconValue) => void }) {
  const [paste, setPaste] = useState("");
  const [error, setError] = useState("");
  return (
    <>
      {head}
      <div className="grid grid-cols-8 gap-1" role="radiogroup" aria-label="Icon">
        {ICONS.map((i) => (
          <button
            key={i.id}
            type="button"
            role="radio"
            aria-checked={value.svg === i.svg}
            title={i.label}
            onClick={() => onChange({ svg: i.svg })}
            className={cx("grid aspect-square place-items-center rounded border p-1 text-slate-700 [&>svg]:h-4 [&>svg]:w-4", value.svg === i.svg ? "border-indigo-600 bg-indigo-50 text-indigo-700" : "border-slate-200 bg-white hover:border-indigo-400")}
            dangerouslySetInnerHTML={{ __html: i.svg }}
          />
        ))}
      </div>
      <details className="text-xs">
        <summary className="cursor-pointer text-slate-600">Paste your own SVG</summary>
        <Textarea aria-label="SVG code" value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="<svg viewBox=…>…</svg>" className="mt-1 min-h-16 font-mono text-[11px]" />
        <Button
          type="button"
          variant="secondary"
          className="mt-1 py-1"
          onClick={() => {
            const svg = cleanSvg(paste);
            if (!svg) return setError("That isn't a plain SVG icon (scripts and external links aren't allowed).");
            setError("");
            onChange({ svg });
          }}
        >
          Use this SVG
        </Button>
        {error && <p className="mt-1 text-red-600">{error}</p>}
      </details>
    </>
  );
}
