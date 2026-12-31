"use client";
import type { Session } from "@supabase/supabase-js";
import { createContext, useContext, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { sg, supabase, pageOwner, setPageOwner } from "@/lib/supabase";
import { idleMinutes, idleTimeUp, markActive, setIdleMinutes } from "@/lib/idle";
import { hasUnsaved, saveAll, startOver } from "@/lib/unsaved";
import { Logo, Wordmark, DIALOGS } from "../ui";
import { IdleGuard } from "./IdleGuard";

/** "locked": signed out while a page was open. It stays loaded behind the sign-in screen, with anything unsaved. */
type Access = "loading" | "signed-out" | "locked" | "no-access" | "unreachable" | "ok";
const SessionContext = createContext<Session | null>(null);
export const useSession = () => useContext(SessionContext);

export type RoleName = "admin" | "designer" | "developer" | "user";
export const ROLE_LABELS: Record<RoleName, string> = { admin: "Admin", designer: "Web Designer", developer: "Web Developer", user: "User" };
export interface WorkspaceRef {
  id: string;
  name: string;
}

/**
 * Four roles. Admins have everything. Web designers and web developers ("makers") build sections
 * with AI and work on projects, without admin controls; some also have the Can approve switch.
 * Users fill approved templates and copy the code. Makers can view the app as a user.
 */
export interface Role {
  role: RoleName;
  /** Admin controls (Admin page, budgets). false while viewing as a user. */
  isAdmin: boolean;
  /** Projects, AI design, studios and review. false while viewing as a user. */
  isMaker: boolean;
  /** Can approve designs as templates. false while viewing as a user. */
  canApprove: boolean;
  /** Workspaces the person belongs to (admins: all of them). */
  workspaces: WorkspaceRef[];
  realAdmin: boolean;
  realMaker: boolean;
  viewAsUser: boolean;
  setViewAsUser: (v: boolean) => void;
  email: string;
  /** The signed-in account's id, to tell your own projects and fills from shared ones. */
  userId: string;
}
type Profile = { role: RoleName; is_admin: boolean; is_maker: boolean; can_approve: boolean; workspaces: WorkspaceRef[]; idle_minutes?: number };
// Without Supabase (local development) everyone is an admin.
const LOCAL: Profile = { role: "admin", is_admin: true, is_maker: true, can_approve: true, workspaces: [] };
const RoleContext = createContext<Role>({
  role: "admin",
  isAdmin: true,
  isMaker: true,
  canApprove: true,
  workspaces: [],
  realAdmin: true,
  realMaker: true,
  viewAsUser: false,
  setViewAsUser: () => {},
  email: "",
  userId: "",
});
export const useRole = () => useContext(RoleContext);
const VIEW_KEY = "forma.viewAsUser";

/**
 * Sign-in gate for Imagio's own Supabase accounts (email + password; new people request
 * access and set a password with an admin's one-time code). With no Supabase env, the app runs open.
 */
export function AuthGate({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [access, setAccess] = useState<Access>(supabase ? "loading" : "ok");
  const [profile, setProfile] = useState<Profile | null>(supabase ? null : LOCAL);
  const [viewAsUser, setViewAs] = useState(false);
  /** Signed out because nothing happened for a while. */
  const [timedOut, setTimedOut] = useState(false);
  /** Goes up on "Try again", to check access once more. */
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    // Read after mount so server and browser render the same first frame.
    const t = setTimeout(() => setViewAs(sessionStorage.getItem(VIEW_KEY) === "1"), 0);
    return () => clearTimeout(t);
  }, []);
  const setViewAsUser = (v: boolean) => {
    setViewAs(v);
    try {
      if (v) sessionStorage.setItem(VIEW_KEY, "1");
      else sessionStorage.removeItem(VIEW_KEY);
    } catch {}
  };

  useEffect(() => {
    if (!supabase) return;
    let cancelled = false;
    /** The account already let in on this page, and which check is the newest. */
    let admitted = "";
    let turn = 0;
    const evaluate = async (s: Session | null) => {
      if (cancelled) return;
      const mine = ++turn;
      if (!s) {
        const idle = idleTimeUp();
        setTimedOut(idle);
        // Keep the page: signing in again brings it back as it was, and saves what's left.
        if (admitted && (idle || hasUnsaved())) return setAccess("locked");
        admitted = "";
        setSession(null);
        return setAccess("signed-out");
      }
      // The browser was opened again after the time was up.
      if (!admitted && idleTimeUp()) {
        await supabase!.auth.signOut({ scope: "local" });
        return;
      }
      setSession(s);
      // A failed check says nothing about access: keep the page (and any unsaved work) open, or offer to try again.
      const unreachable = () => {
        if (cancelled || mine !== turn) return;
        setAccess((a) => (admitted !== s.user.id ? "unreachable" : a === "locked" ? "ok" : a));
      };
      let member: { data: unknown; error: unknown };
      let next: Profile | null;
      try {
        const [m, prof] = await Promise.all([sg().rpc("is_member"), sg().rpc("my_profile")]);
        member = m;
        next = (prof.data as Profile | null) ?? null;
        if (prof.error) {
          // Before the roles migration runs there's no my_profile (PGRST202): fall back to the two old roles.
          if (prof.error.code !== "PGRST202" && prof.error.code !== "42883") return unreachable();
          const admin = await sg().rpc("is_admin");
          if (admin.error) return unreachable();
          next = admin.data === true ? { ...LOCAL } : { role: "user", is_admin: false, is_maker: false, can_approve: false, workspaces: [] };
        }
      } catch {
        return unreachable();
      }
      if (member.error) return unreachable();
      const { data } = member;
      if (cancelled || mine !== turn) return;
      const back = admitted === s.user.id;
      admitted = data === true ? s.user.id : "";
      if (admitted) setPageOwner(admitted);
      setIdleMinutes(next?.idle_minutes);
      setProfile(next);
      setAccess(data === true ? "ok" : "no-access");
      if (back && data === true && hasUnsaved()) void saveAll();
    };
    supabase.auth.getSession().then(({ data }) => evaluate(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => {
      if (s && pageOwner() && s.user.id !== pageOwner()) {
        // Someone else signed in: nothing of the earlier person's page may stay, run on or be saved.
        cancelled = true;
        setAccess("loading");
        return startOver();
      }
      // Defer: calling Supabase inside this callback can deadlock the auth lock.
      setTimeout(() => evaluate(s), 0);
    });
    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, [attempt]);

  if (access === "loading") return <div className="grid min-h-screen place-items-center text-sm text-slate-500">Loading…</div>;
  if (access === "signed-out") return <SignIn timedOut={timedOut} />;
  if (access === "unreachable")
    return (
      <Centered title="Can't reach Imagio">
        <p className="text-sm text-slate-600">Your access couldn&apos;t be checked. Check your connection and try again.</p>
        <button
          className="mt-4 text-sm font-medium text-indigo-600 hover:underline"
          onClick={() => {
            setAccess("loading");
            setAttempt((n) => n + 1);
          }}
        >
          Try again
        </button>
      </Centered>
    );
  if (access === "no-access")
    return (
      <Centered title="No access yet">
        <p className="text-sm text-slate-600">
          You&apos;re signed in as <strong>{session?.user.email}</strong>, but this account isn&apos;t on Imagio&apos;s access list. Ask an admin to add you on the Admin page.
        </p>
        <button className="mt-4 text-sm font-medium text-indigo-600 hover:underline" onClick={() => supabase!.auth.signOut()}>
          Sign in with another account
        </button>
      </Centered>
    );
  const p = profile ?? { role: "user" as const, is_admin: false, is_maker: false, can_approve: false, workspaces: [] };
  const asUser = p.is_maker && viewAsUser;
  const role: Role = {
    role: p.role,
    isAdmin: p.is_admin && !asUser,
    isMaker: p.is_maker && !asUser,
    canApprove: p.can_approve && !asUser,
    workspaces: p.workspaces ?? [],
    realAdmin: p.is_admin,
    realMaker: p.is_maker,
    viewAsUser: asUser,
    setViewAsUser,
    email: session?.user.email ?? "",
    userId: session?.user.id ?? "",
  };
  return (
    <SessionContext.Provider value={session}>
      <RoleContext.Provider value={role}>
        <div className={access === "locked" ? "invisible" : "contents"} inert={access === "locked"}>
          {children}
          {/* Dialogs open in here, so the sign-in screen covers and blocks them too. */}
          <div id={DIALOGS} className="contents" />
        </div>
        {access === "ok" && session && <IdleGuard />}
      </RoleContext.Provider>
      {access === "locked" && (
        <div className="fixed inset-0 z-[1000] overflow-auto bg-white">
          <SignIn timedOut={timedOut} locked />
        </div>
      )}
    </SessionContext.Provider>
  );
}

function Centered({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="f-hero relative grid min-h-screen place-items-center px-4">
      <div className="relative z-10 w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 text-slate-900 shadow-[var(--f-shadow-lg)]">
        <div className="mb-5 flex items-center gap-2.5 text-xl text-slate-900">
          <Logo size={30} />
          <Wordmark />
        </div>
        <p className="sg-label -mt-3 mb-5">Imagination to experience</p>
        <h1 className="mb-2 text-lg font-semibold text-slate-900">{title}</h1>
        {children}
      </div>
    </div>
  );
}

const fieldCls =
  "w-full rounded border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-600/20";

function TextField({ label, ...p }: { label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-medium text-slate-700">{label}</span>
      <input {...p} className={fieldCls} />
    </label>
  );
}

/**
 * No email is ever sent. New people request access; an admin approves them and passes on a
 * one-time 6-digit setup code by hand; they use it once to set a password.
 */
function SignIn({ timedOut, locked }: { timedOut?: boolean; locked?: boolean }) {
  const [mode, setMode] = useState<"password" | "setup" | "request">("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const addr = email.trim().toLowerCase();
  const go = (m: typeof mode) => {
    setMode(m);
    setError("");
    setPassword("");
    setConfirm("");
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    // Signing in starts the clock again, before anything checks it.
    markActive();
    try {
      if (mode === "password") {
        const res = await supabase!.auth.signInWithPassword({ email: addr, password });
        if (res.error) setError(res.error.message === "Invalid login credentials" ? "That email and password don't match." : res.error.message);
      } else if (mode === "setup") {
        if (password !== confirm) return setError("The two passwords don't match.");
        const res = await fetch("/api/auth/setup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: addr, code, password }) });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) return setError(json.error ?? "Couldn't set up your account.");
        const signIn = await supabase!.auth.signInWithPassword({ email: addr, password });
        if (signIn.error) setError(`Your password is set. Sign in with it now. (${signIn.error.message})`);
      } else {
        const { data, error } = await sg().rpc("request_access", { p_email: addr, p_name: name.trim(), p_note: note.trim() });
        if (error) return setError(error.message);
        setDone(
          data === "member"
            ? "You already have access. Sign in with your password, or use the setup code an admin gave you."
            : "Thanks. An admin will review your request. Once approved, they'll send you a 6-digit setup code themselves.",
        );
      }
    } finally {
      setBusy(false);
    }
  }

  if (done)
    return (
      <Centered title={mode === "request" ? "Request sent" : "Done"}>
        <p className="text-sm text-slate-600">{done}</p>
        <button className="mt-4 text-sm font-medium text-indigo-600 hover:underline" onClick={() => { setDone(""); go("password"); }}>
          Back to sign in
        </button>
      </Centered>
    );

  const title = mode === "password" ? "Sign in" : mode === "setup" ? "Set up your account" : "Request access";
  const intro =
    mode === "password"
      ? "Use your Imagio email and password."
      : mode === "setup"
        ? "Enter the 6-digit code an admin gave you and choose a password. The code works once."
        : "Tell us who you are. An admin reviews every request.";
  return (
    <Centered title={title}>
      {(timedOut || locked) && (
        <p role="status" className="mb-4 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {timedOut ? `You were signed out after ${idleMinutes()} minutes without activity.` : "You were signed out."}
          {locked && " Sign in again to carry on where you left off."}
        </p>
      )}
      <p className="mb-4 text-sm text-slate-600">{intro}</p>
      <form onSubmit={submit} className="space-y-3">
        <TextField label="Work email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        {mode === "password" && <TextField label="Password" type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
        {mode === "setup" && (
          <>
            <TextField label="Setup code" required inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
            <TextField label="New password" type="password" required minLength={10} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            <TextField label="Repeat the password" type="password" required autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            <p className="text-xs text-slate-500">At least 10 characters, with letters and a number.</p>
          </>
        )}
        {mode === "request" && (
          <>
            <TextField label="Your name" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
            <TextField label="Team or reason (optional)" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </>
        )}
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <button disabled={busy} className="f-spark w-full rounded-lg px-3 py-2.5 text-sm font-bold disabled:opacity-60">
          {busy ? "One moment…" : mode === "password" ? "Sign in" : mode === "setup" ? "Set password and sign in" : "Send request"}
        </button>
      </form>
      <div className="mt-4 flex flex-col items-start gap-1.5 text-sm">
        {mode !== "password" && (
          <button type="button" className="text-indigo-600 hover:underline" onClick={() => go("password")}>
            I have a password
          </button>
        )}
        {mode !== "setup" && (
          <button type="button" className="text-indigo-600 hover:underline" onClick={() => go("setup")}>
            I have a setup code
          </button>
        )}
        {mode !== "request" && (
          <button type="button" className="text-indigo-600 hover:underline" onClick={() => go("request")}>
            New here? Request access
          </button>
        )}
        {mode === "password" && <p className="text-xs text-slate-500">Forgot your password? Ask an admin for a new setup code.</p>}
      </div>
    </Centered>
  );
}

