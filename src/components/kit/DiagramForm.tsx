"use client";
import { cleanLinks } from "@/lib/kit/diagram";
import { MAX_BOXES, MAX_STAGES, type Diagram, type DiagramBox, type DiagramStage } from "@/lib/kit/types";
import { uid } from "@/lib/tokens";
import { Button, Chip, Field, Input, Select, Textarea } from "../ui";

/** Correct what Imagio read: names, descriptions, stages and what feeds into what. */
export function DiagramForm({ value, onChange }: { value: Diagram; onChange: (d: Diagram) => void }) {
  const set = (d: Diagram) => onChange(cleanLinks(d));
  const setStage = (id: string, patch: Partial<DiagramStage>) => set({ ...value, stages: value.stages.map((s) => (s.id === id ? { ...s, ...patch } : s)) });
  const setBox = (id: string, patch: Partial<DiagramBox>) =>
    set({ ...value, stages: value.stages.map((s) => ({ ...s, boxes: s.boxes.map((b) => (b.id === id ? { ...b, ...patch } : b)) })) });

  const addBox = (stage: number) => {
    const box: DiagramBox = { id: uid("b"), name: "New box", text: "", to: value.stages[stage + 1]?.boxes.map((b) => b.id) ?? [] };
    set({
      ...value,
      stages: value.stages.map((s, i) =>
        i === stage ? { ...s, boxes: [...s.boxes, box] } : i === stage - 1 ? { ...s, boxes: s.boxes.map((b) => ({ ...b, to: [...b.to, box.id] })) } : s,
      ),
    });
  };
  // A stage without boxes can't be drawn, so it goes with its last box.
  const removeBox = (id: string) => set({ ...value, stages: value.stages.map((s) => ({ ...s, boxes: s.boxes.filter((b) => b.id !== id) })).filter((s) => s.boxes.length) });
  const moveBox = (box: DiagramBox, stageId: string) => {
    const target = value.stages.findIndex((s) => s.id === stageId);
    const moved = { ...box, to: value.stages[target + 1]?.boxes.filter((b) => b.id !== box.id).map((b) => b.id) ?? [] };
    set({
      ...value,
      stages: value.stages
        .map((s, i) => {
          const boxes = s.boxes.filter((b) => b.id !== box.id);
          if (i === target) return { ...s, boxes: [...boxes, moved] };
          return i === target - 1 ? { ...s, boxes: boxes.map((b) => ({ ...b, to: [...new Set([...b.to, box.id])] })) } : { ...s, boxes };
        })
        .filter((s) => s.boxes.length),
    });
  };
  const addStage = () => {
    const box: DiagramBox = { id: uid("b"), name: "New box", text: "", to: [] };
    const last = value.stages.length - 1;
    set({
      ...value,
      stages: [...value.stages.map((s, i) => (i === last ? { ...s, boxes: s.boxes.map((b) => ({ ...b, to: [box.id] })) } : s)), { id: uid("s"), top: "New stage", bottom: "", boxes: [box] }],
    });
  };
  const count = value.stages.reduce((n, s) => n + s.boxes.length, 0);

  return (
    <div className="space-y-5">
      <Field label="Heading">
        <Input value={value.heading} maxLength={160} onChange={(e) => set({ ...value, heading: e.target.value })} />
      </Field>
      <Field label="Intro">
        <Textarea value={value.intro} maxLength={300} rows={2} className="min-h-16" onChange={(e) => set({ ...value, intro: e.target.value })} />
      </Field>
      {value.stages.map((s, i) => {
        const next = value.stages[i + 1];
        return (
          <fieldset key={s.id} className="space-y-3 rounded-xl border border-slate-200 p-4">
            <legend className="px-1 text-sm font-semibold text-slate-900">Stage {i + 1}</legend>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Label above">
                <Input value={s.top} maxLength={60} onChange={(e) => setStage(s.id, { top: e.target.value })} />
              </Field>
              <Field label="Label below">
                <Input value={s.bottom} maxLength={60} onChange={(e) => setStage(s.id, { bottom: e.target.value })} />
              </Field>
            </div>
            {s.boxes.map((b, n) => (
              <details key={b.id} className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                <summary className="cursor-pointer text-sm font-medium text-slate-800">{b.name || `Box ${n + 1}`}</summary>
                <div className="space-y-3 pb-2 pt-3">
                  <Field label="Name">
                    <Input value={b.name} maxLength={80} onChange={(e) => setBox(b.id, { name: e.target.value })} />
                  </Field>
                  <Field label="Description">
                    <Textarea value={b.text} maxLength={600} rows={3} onChange={(e) => setBox(b.id, { text: e.target.value })} />
                  </Field>
                  {next && (
                    <div role="group" aria-label={`${b.name || `Box ${n + 1}`} feeds into`}>
                      <p className="mb-1.5 text-sm font-medium text-slate-800">Feeds into</p>
                      <div className="flex flex-wrap gap-2">
                        {next.boxes.map((t) => (
                          <Chip key={t.id} active={b.to.includes(t.id)} onClick={() => setBox(b.id, { to: b.to.includes(t.id) ? b.to.filter((x) => x !== t.id) : [...b.to, t.id] })}>
                            {t.name || "Unnamed box"}
                          </Chip>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="flex flex-wrap items-end justify-between gap-3">
                    <Field label="Stage">
                      <Select value={s.id} onChange={(e) => moveBox(b, e.target.value)}>
                        {value.stages.map((o, j) => (
                          <option key={o.id} value={o.id} disabled={o.id !== s.id && o.boxes.length >= MAX_BOXES}>
                            {j + 1}. {o.top || "No label"}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Button type="button" variant="danger" disabled={count < 2} onClick={() => removeBox(b.id)}>
                      Remove box
                    </Button>
                  </div>
                </div>
              </details>
            ))}
            <Button type="button" variant="ghost" disabled={s.boxes.length >= MAX_BOXES} title={s.boxes.length >= MAX_BOXES ? `A stage holds up to ${MAX_BOXES} boxes` : undefined} onClick={() => addBox(i)}>
              Add a box
            </Button>
          </fieldset>
        );
      })}
      <Button type="button" variant="secondary" disabled={value.stages.length >= MAX_STAGES} title={value.stages.length >= MAX_STAGES ? `A diagram holds up to ${MAX_STAGES} stages` : undefined} onClick={addStage}>
        Add a stage
      </Button>
    </div>
  );
}
