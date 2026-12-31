"use client";
import { IDLE_MINUTES } from "@/lib/idle";
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { authHeaders, sg, supabase } from "@/lib/supabase";
import { Button, Card, Input, Select, cx } from "../ui";
import { ROLE_LABELS, useRole, type RoleName } from "./AuthGate";
import { Shell } from "./Shell";
import { AdminDashboard } from "./UsageDashboard";

type AccessRequest = { id: number; email: string; name: string; note: string; status: "pending" | "approved" | "declined"; decided_by: string | null; decided_at: string | null; created_at: string };
type Data = {
  requests: AccessRequest[];
  allowed: { pattern: string; created_at: string }[];
  roles: { email: string; role: string; can_approve?: boolean }[];
  codes: { email: string; expires_at: string; attempts: number }[];
  settings: { allowed_domains: string[]; code_valid_days: number; idle_minutes?: number } | null;
  workspaces: { id: string; name: string }[];
  members: { workspace_id: string; email: string }[];
};
const ROLE_ORDER: RoleName[] = ["admin", "designer", "developer", "user"];
const isMakerRole = (r?: string) => r === "admin" || r === "designer" || r === "developer";
type Issued = { email: string; code: string; expires_at: string };

const TABS = [
  { id: "requests", label: "Access requests" },
  { id: "members", label: "Members" },
  { id: "workspaces", label: "Workspaces" },
  { id: "usage", label: "Usage and budgets" },
  { id: "settings", label: "Settings" },
] as const;
type Tab = (typeof TABS)[number]["id"];

async function api(method: "GET" | "POST", body?: object) {
  const res = await fetch("/api/admin/access", {
    method,
    headers: { "Content-Type": "application/json", ...(await authHeaders()) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? `Request failed (${res.status})`);
  return json;
}

const when = (ts: string) => new Date(ts).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/** Admin page: approve access, manage members and roles, usage and budgets, app settings. */
export function AdminPage() {
  const [tab, setTab] = useState<Tab>("requests");
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [issued, setIssued] = useState<Issued | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await api("GET"));
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    // Loads from the server; state updates happen after the request returns.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("tab");
    if (TABS.some((x) => x.id === t)) setTimeout(() => setTab(t as Tab), 0);
  }, []);

  const act = async (body: object) => {
    setBusy(true);
    setError("");
    try {
      const res = await api("POST", body);
      if (res.code) setIssued(res as Issued);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const pending = data?.requests.filter((r) => r.status === "pending") ?? [];
  return (
    <Shell crumbs={[{ label: "Admin" }]}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h1 className="font-display text-2xl font-semibold text-slate-900">Admin</h1>
          <nav className="flex flex-wrap gap-1 rounded-full border border-slate-200 bg-white p-1" aria-label="Admin sections">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                aria-pressed={tab === t.id}
                onClick={() => setTab(t.id)}
                className={cx("rounded-full px-3.5 py-1.5 text-sm font-medium", tab === t.id ? "bg-[var(--f-ink)] text-[var(--f-on-ink)]" : "text-slate-600 hover:bg-slate-100")}
              >
                {t.label}
                {t.id === "requests" && pending.length > 0 && <span className="ml-1.5 rounded-full bg-amber-500 px-1.5 text-xs text-white">{pending.length}</span>}
              </button>
            ))}
          </nav>
        </div>
        {error && (
          <p role="alert" className="rounded-sm border-l-2 border-red-600 bg-red-50 px-3 py-2 text-sm text-red-800">
            {error}
          </p>
        )}
        {issued && <CodeCard issued={issued} onClose={() => setIssued(null)} />}
        {tab === "usage" ? (
          <AdminDashboard month={new Date().toISOString().slice(0, 8) + "01"} onChange={() => {}} />
        ) : !data ? (
          !error && <p className="text-sm text-slate-500">Loading…</p>
        ) : tab === "requests" ? (
          <Requests requests={data.requests} busy={busy} act={act} />
        ) : tab === "members" ? (
          <Members data={data} busy={busy} act={act} />
        ) : tab === "workspaces" ? (
          <Workspaces data={data} busy={busy} act={act} />
        ) : (
          <Settings settings={data.settings} onSaved={load} />
        )}
      </div>
    </Shell>
  );
}

/** Shown once after approving or resetting: the admin copies the code and sends it by hand. */
function CodeCard({ issued, onClose }: { issued: Issued; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const message = `Your Imagio access is approved. Go to ${typeof window !== "undefined" ? window.location.origin : ""}, choose "I have a setup code", and enter your email (${issued.email}) and this code: ${issued.code}. It works once and expires on ${when(issued.expires_at)}.`;
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {}
  };
  return (
    <Card className="space-y-3 border-amber-300 bg-amber-50">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm text-slate-800">
          Setup code for <strong>{issued.email}</strong>. It&apos;s shown only now, so copy it before closing.
        </p>
        <Button variant="ghost" onClick={onClose}>
          Close
        </Button>
      </div>
      <p className="font-mono text-4xl font-semibold tracking-[0.3em] text-slate-900">{issued.code}</p>
      <p className="text-xs text-slate-600">Works once, until {when(issued.expires_at)}. Send it to the person yourself, for example from your own email.</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => copy(issued.code)}>
          Copy code
        </Button>
        <Button variant="secondary" onClick={() => copy(message)}>
          Copy a message with instructions
        </Button>
        {copied && <span className="self-center text-xs text-emerald-700">Copied</span>}
      </div>
    </Card>
  );
}

function Table({ head, children, empty }: { head: string[]; children: ReactNode[]; empty: string }) {
  if (!children.length) return <p className="text-sm text-slate-500">{empty}</p>;
  return (
    <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
          <tr>
            {head.map((h) => (
              <th key={h} className="px-4 py-2.5 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">{children}</tbody>
      </table>
    </div>
  );
}

function Requests({ requests, busy, act }: { requests: AccessRequest[]; busy: boolean; act: (b: object) => void }) {
  const pending = requests.filter((r) => r.status === "pending");
  const done = requests.filter((r) => r.status !== "pending").slice(0, 30);
  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <h2 className="font-display text-lg font-semibold text-slate-900">Waiting for you</h2>
        <Table head={["Person", "Note", "Asked", ""]} empty="No requests waiting.">
          {pending.map((r) => (
            <tr key={r.id}>
              <td className="px-4 py-3">
                <div className="font-medium text-slate-900">{r.name || r.email}</div>
                {r.name && <div className="text-xs text-slate-500">{r.email}</div>}
              </td>
              <td className="max-w-xs px-4 py-3 text-slate-600">{r.note || "—"}</td>
              <td className="px-4 py-3 text-slate-500">{when(r.created_at)}</td>
              <td className="px-4 py-3 text-right whitespace-nowrap">
                <Button disabled={busy} onClick={() => act({ action: "approve", id: r.id })}>
                  Approve
                </Button>{" "}
                <Button variant="danger" disabled={busy} onClick={() => act({ action: "decline", id: r.id })}>
                  Decline
                </Button>
              </td>
            </tr>
          ))}
        </Table>
      </section>
      {!!done.length && (
        <section className="space-y-3">
          <h2 className="font-display text-lg font-semibold text-slate-900">Recently handled</h2>
          <Table head={["Person", "Decision", "By"]} empty="">
            {done.map((r) => (
              <tr key={r.id}>
                <td className="px-4 py-3">{r.name ? `${r.name} · ${r.email}` : r.email}</td>
                <td className={cx("px-4 py-3", r.status === "approved" ? "text-emerald-700" : "text-slate-500")}>
                  {r.status === "approved" ? "Approved" : "Declined"} {r.decided_at && `· ${when(r.decided_at)}`}
                </td>
                <td className="px-4 py-3 text-slate-500">{r.decided_by}</td>
              </tr>
            ))}
          </Table>
        </section>
      )}
    </div>
  );
}

function Members({ data, busy, act }: { data: Data; busy: boolean; act: (b: object) => void }) {
  const { email: me } = useRole();
  const [newEmail, setNewEmail] = useState("");
  const [now] = useState(() => Date.now());
  const roleOf = new Map(data.roles.map((r) => [r.email, r.role]));
  const approverOf = new Map(data.roles.map((r) => [r.email, !!r.can_approve]));
  const wsName = new Map(data.workspaces.map((w) => [w.id, w.name]));
  const wsOf = (email: string) =>
    data.members
      .filter((m) => m.email === email)
      .map((m) => wsName.get(m.workspace_id))
      .filter(Boolean)
      .join(", ");
  const codeOf = new Map(data.codes.map((c) => [c.email, c]));
  const status = (email: string) => {
    const c = codeOf.get(email);
    if (!c) return <span className="text-slate-500">Active</span>;
    if (c.attempts >= 5) return <span className="text-red-700">Code locked</span>;
    if (new Date(c.expires_at).getTime() < now) return <span className="text-red-700">Code expired</span>;
    return <span className="text-amber-700">Waiting to set up · code until {when(c.expires_at)}</span>;
  };
  const add = (e: FormEvent) => {
    e.preventDefault();
    act({ action: "add", email: newEmail });
    setNewEmail("");
  };
  return (
    <div className="space-y-6">
      <Table head={["Email", "Role", "Can approve", "Workspaces", "Status", ""]} empty="Nobody has access yet.">
        {data.allowed.map(({ pattern }) => {
          const isPattern = pattern.includes("%") || pattern.includes("_");
          const self = pattern === me.toLowerCase();
          return (
            <tr key={pattern}>
              <td className="px-4 py-3 font-medium text-slate-900">
                {isPattern ? <>Anyone matching <code>{pattern}</code></> : pattern}
                {self && <span className="ml-2 text-xs text-slate-500">(you)</span>}
              </td>
              <td className="px-4 py-3">
                {isPattern ? (
                  "—"
                ) : (
                  <Select
                    aria-label={`Role for ${pattern}`}
                    className="w-40"
                    disabled={busy || self}
                    value={roleOf.get(pattern) ?? "user"}
                    onChange={(e) => act({ action: "role", email: pattern, role: e.target.value })}
                  >
                    {ROLE_ORDER.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABELS[r]}
                      </option>
                    ))}
                  </Select>
                )}
              </td>
              <td className="px-4 py-3 text-sm">
                {isPattern ? (
                  "—"
                ) : roleOf.get(pattern) === "admin" ? (
                  <span className="text-slate-500">Always</span>
                ) : roleOf.get(pattern) === "designer" || roleOf.get(pattern) === "developer" ? (
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      disabled={busy}
                      checked={approverOf.get(pattern) ?? false}
                      onChange={(e) => act({ action: "approver", email: pattern, canApprove: e.target.checked })}
                      aria-label={`${pattern} can approve designs`}
                    />
                    <span className="text-slate-600">{approverOf.get(pattern) ? "Yes" : "No"}</span>
                  </label>
                ) : (
                  <span className="text-slate-400">—</span>
                )}
              </td>
              <td className="px-4 py-3 text-sm text-slate-600">{isPattern || !isMakerRole(roleOf.get(pattern)) ? "—" : wsOf(pattern) || <span className="text-slate-400">None</span>}</td>
              <td className="px-4 py-3 text-sm">{isPattern ? "—" : status(pattern)}</td>
              <td className="px-4 py-3 text-right whitespace-nowrap">
                {!isPattern && (
                  <Button variant="secondary" disabled={busy} onClick={() => act({ action: "reset", email: pattern })} title="For a first sign-in or a forgotten password">
                    New setup code
                  </Button>
                )}{" "}
                {!self && (
                  <Button variant="danger" disabled={busy} onClick={() => confirm(`Remove ${pattern}'s access to Imagio?`) && act({ action: "remove", email: pattern })}>
                    Remove
                  </Button>
                )}
              </td>
            </tr>
          );
        })}
      </Table>
      <Card>
        <form onSubmit={add} className="flex flex-wrap items-end gap-3">
          <label className="block min-w-64 flex-1 space-y-1.5">
            <span className="text-sm font-medium text-slate-800">Add someone directly</span>
            <Input type="email" required placeholder="name@cadence.com" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} />
          </label>
          <Button disabled={busy}>Add and get a code</Button>
        </form>
        <p className="mt-2 text-xs text-slate-500">
          They join as a User; change the role in the table. Web Designers and Web Developers work like admins without the Admin page, and the Can approve switch lets
          them approve designs as templates. Add them to a workspace under Workspaces. Monthly allowances are set under Usage and budgets.
        </p>
      </Card>
    </div>
  );
}

/** Team workspaces: groups that own projects together. Every member sees the workspace's projects. */
function Workspaces({ data, busy, act }: { data: Data; busy: boolean; act: (b: object) => void }) {
  const [name, setName] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [adding, setAdding] = useState<Record<string, string>>({});
  const makers = data.roles.filter((r) => isMakerRole(r.role)).map((r) => r.email);
  const roleOf = new Map(data.roles.map((r) => [r.email, r.role]));
  const create = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    act({ action: "ws_create", name });
    setName("");
  };
  return (
    <div className="space-y-6">
      <p className="max-w-3xl text-sm text-slate-600">
        Every project belongs to a workspace (or to its creator&apos;s Personal space). Members of a workspace can open and edit all of its projects. Admins see every workspace.
        Users don&apos;t join workspaces; they work from templates.
      </p>
      <div className="grid gap-4 lg:grid-cols-2">
        {data.workspaces.map((w) => {
          const members = data.members.filter((m) => m.workspace_id === w.id).map((m) => m.email);
          const candidates = makers.filter((e) => !members.includes(e));
          return (
            <Card key={w.id} className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                {renaming?.id === w.id ? (
                  <form
                    className="flex flex-1 gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      act({ action: "ws_rename", workspaceId: w.id, name: renaming.name });
                      setRenaming(null);
                    }}
                  >
                    <Input aria-label="Workspace name" value={renaming.name} onChange={(e) => setRenaming({ id: w.id, name: e.target.value })} className="py-1.5" autoFocus />
                    <Button disabled={busy}>Save</Button>
                    <Button type="button" variant="ghost" onClick={() => setRenaming(null)}>
                      Cancel
                    </Button>
                  </form>
                ) : (
                  <>
                    <h2 className="font-display text-lg font-semibold text-slate-900">{w.name}</h2>
                    <span className="flex gap-1">
                      <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => setRenaming({ id: w.id, name: w.name })}>
                        Rename
                      </Button>
                      <Button
                        variant="danger"
                        className="px-2 py-1 text-xs"
                        disabled={busy}
                        onClick={() => confirm(`Delete the ${w.name} workspace? It must have no projects left.`) && act({ action: "ws_delete", workspaceId: w.id })}
                      >
                        Delete
                      </Button>
                    </span>
                  </>
                )}
              </div>
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 text-sm">
                {members.length ? (
                  members.map((m) => (
                    <li key={m} className="flex items-center justify-between gap-2 px-3 py-2">
                      <span className="min-w-0 truncate">
                        {m} <span className="text-xs text-slate-500">{ROLE_LABELS[roleOf.get(m) as RoleName] ?? ""}</span>
                      </span>
                      <Button variant="danger" className="px-2 py-1 text-xs" disabled={busy} onClick={() => act({ action: "ws_remove", workspaceId: w.id, email: m })}>
                        Remove
                      </Button>
                    </li>
                  ))
                ) : (
                  <li className="px-3 py-2 text-slate-500">No members yet.</li>
                )}
              </ul>
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const email = adding[w.id];
                  if (!email) return;
                  act({ action: "ws_add", workspaceId: w.id, email });
                  setAdding({ ...adding, [w.id]: "" });
                }}
              >
                <Select aria-label={`Add someone to ${w.name}`} value={adding[w.id] ?? ""} onChange={(e) => setAdding({ ...adding, [w.id]: e.target.value })} disabled={busy || !candidates.length}>
                  <option value="">{candidates.length ? "Add a person…" : "Everyone on the design team is in"}</option>
                  {candidates.map((e) => (
                    <option key={e} value={e}>
                      {e} · {ROLE_LABELS[roleOf.get(e) as RoleName]}
                    </option>
                  ))}
                </Select>
                <Button disabled={busy || !adding[w.id]}>Add</Button>
              </form>
            </Card>
          );
        })}
      </div>
      <Card>
        <form onSubmit={create} className="flex flex-wrap items-end gap-3">
          <label className="block min-w-64 flex-1 space-y-1.5">
            <span className="text-sm font-medium text-slate-800">New workspace</span>
            <Input placeholder="e.g. Brand team" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <Button disabled={busy || !name.trim()}>Create workspace</Button>
        </form>
      </Card>
    </div>
  );
}

function Settings({ settings, onSaved }: { settings: Data["settings"]; onSaved: () => void }) {
  const [domains, setDomains] = useState((settings?.allowed_domains ?? ["cadence.com"]).join(", "));
  const [days, setDays] = useState(String(settings?.code_valid_days ?? 7));
  const [idle, setIdle] = useState(String(settings?.idle_minutes ?? IDLE_MINUTES));
  // Not in the database until migration 20261230000000 has run.
  const hasIdle = settings?.idle_minutes != null;
  const [msg, setMsg] = useState("");
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const list = domains
      .split(/[,\s]+/)
      .map((d) => d.trim().toLowerCase().replace(/^@/, ""))
      .filter(Boolean);
    const n = Math.round(Number(days));
    if (!list.length) return setMsg("Add at least one domain.");
    if (!(n >= 1 && n <= 30)) return setMsg("Codes can last 1 to 30 days.");
    const minutes = Math.round(Number(idle));
    if (!(minutes >= 5 && minutes <= 480)) return setMsg("Signing out can happen after 5 to 480 minutes.");
    if (!supabase) return;
    const { error } = await sg().from("app_settings").update({ allowed_domains: list, code_valid_days: n, ...(hasIdle ? { idle_minutes: minutes } : {}), updated_at: new Date().toISOString() }).eq("id", true);
    setMsg(error ? error.message : "Saved.");
    if (!error) onSaved();
  };
  return (
    <Card className="max-w-xl">
      <form onSubmit={save} className="space-y-4">
        <label className="block space-y-1.5">
          <span className="text-sm font-medium text-slate-800">Who can request access</span>
          <Input value={domains} onChange={(e) => setDomains(e.target.value)} placeholder="cadence.com" />
          <span className="block text-xs text-slate-500">Email domains, separated by commas. Admins can still add anyone directly on Members.</span>
        </label>
        <label className="block space-y-1.5">
          <span className="text-sm font-medium text-slate-800">Setup codes last (days)</span>
          <Input type="number" min={1} max={30} className="w-28" value={days} onChange={(e) => setDays(e.target.value)} />
        </label>
        {hasIdle && (
          <label className="block space-y-1.5">
            <span className="text-sm font-medium text-slate-800">Sign people out after (minutes without activity)</span>
            <Input type="number" min={5} max={480} className="w-28" value={idle} onChange={(e) => setIdle(e.target.value)} />
            <span className="block text-xs text-slate-500">Changes are saved first. People get a one-minute warning and can stay signed in. A new time applies the next time each person opens or reloads Imagio.</span>
          </label>
        )}
        <div className="flex items-center gap-3">
          <Button>Save settings</Button>
          {msg && <span className={cx("text-sm", msg === "Saved." ? "text-emerald-700" : "text-red-700")}>{msg}</span>}
        </div>
      </form>
    </Card>
  );
}
