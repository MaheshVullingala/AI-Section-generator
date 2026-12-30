"use client";
import { useEffect, useRef, useState } from "react";
import { busyElsewhere, idleMinutes, idlePhase, lastActive, markActive, markBusy, WARN_MS, type IdlePhase } from "@/lib/idle";
import { supabase } from "@/lib/supabase";
import { isBusy, saveAll } from "@/lib/unsaved";
import { Button } from "../ui";

const EVENTS = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart"] as const;

/**
 * Signs out after a while without activity (15 minutes, or what the Admin page says). A minute before,
 * it saves what's open and asks whether to stay. Changes that can't be saved stay on the page, behind
 * the sign-in screen (see AuthGate).
 */
export function IdleGuard() {
  const [phase, setPhase] = useState<IdlePhase>("active");
  const [seconds, setSeconds] = useState(60);
  const phaseRef = useRef<IdlePhase>("active");
  const stayRef = useRef<HTMLButtonElement>(null);
  const asking = phase !== "active";

  useEffect(() => {
    let leaving = false;
    let marked = 0;
    const limit = () => idleMinutes() * 60_000;
    const show = (p: IdlePhase) => {
      phaseRef.current = p;
      setPhase(p);
    };
    const tick = () => {
      if (leaving) return;
      const now = Date.now();
      const working = isBusy();
      const before = phaseRef.current;
      const p = idlePhase(now, lastActive(), limit(), working || busyElsewhere());
      if (working && p !== "active") markBusy();
      if (p === "warning") setSeconds(Math.max(1, Math.ceil((lastActive() + limit() - now) / 1000)));
      if (p !== before) show(p);
      // Save while still signed in, in every open tab.
      if (p !== "active" && before === "active") void saveAll();
      if (p !== "out") return;
      leaving = true;
      void saveAll()
        .then(() => {
          // Someone came back (here or in another tab) while it saved.
          if (idlePhase(Date.now(), lastActive(), limit(), false) !== "out") return;
          return supabase?.auth.signOut({ scope: "local" });
        })
        .catch(() => {})
        .finally(() => (leaving = false));
    };
    let at = "";
    const onActivity = (e?: Event) => {
      // Browsers also send a move when the page shifts under a still pointer.
      if (e?.type === "pointermove") {
        const { screenX, screenY } = e as PointerEvent;
        if (at === (at = `${screenX},${screenY}`)) return;
      }
      const now = Date.now();
      // Once the question shows, only its button counts. After sleep, the clock is checked before the first move.
      if (phaseRef.current !== "active" || now - marked < 5_000) return;
      if (idlePhase(now, lastActive(), limit(), false) !== "active") return tick();
      marked = now;
      markActive(now);
    };
    // Previews are separate frames, so they report activity themselves.
    const onMessage = (e: MessageEvent) => void (e.data?.sgActive === true && onActivity());
    if (!lastActive()) markActive();
    const timer = setInterval(tick, 1000);
    EVENTS.forEach((e) => window.addEventListener(e, onActivity, { passive: true, capture: true }));
    window.addEventListener("message", onMessage);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      EVENTS.forEach((e) => window.removeEventListener(e, onActivity, { capture: true }));
      window.removeEventListener("message", onMessage);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);

  useEffect(() => {
    if (!asking) return;
    const back = document.activeElement as HTMLElement | null;
    stayRef.current?.focus();
    return () => back?.focus?.();
  }, [asking]);

  if (!asking) return null;
  const stay = () => {
    markActive();
    phaseRef.current = "active";
    setPhase("active");
  };
  return (
    <div
      className="fixed inset-0 z-[900] grid place-items-center bg-slate-900/50 px-4"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="idle-title"
      aria-describedby="idle-text"
      onKeyDown={(e) => {
        if (e.key === "Tab") {
          // The button is the only thing to reach here.
          e.preventDefault();
          stayRef.current?.focus();
        }
        if (e.key === "Escape") stay();
      }}
    >
      <div className="w-full max-w-sm space-y-4 rounded-2xl border border-slate-200 bg-white p-6 text-slate-900 shadow-[var(--f-shadow-lg)]">
        <h2 id="idle-title" className="text-lg font-semibold">
          Still there?
        </h2>
        <p id="idle-text" className="text-sm text-slate-600">
          {phase === "warning"
            ? `You'll be signed out in ${Math.min(seconds, WARN_MS / 1000)} seconds because nothing has happened for a while. Your changes are being saved.`
            : phase === "waiting"
              ? "Imagio is finishing the work you started. You'll be signed out once it's done and saved."
              : "Saving your changes and signing out…"}
        </p>
        <Button ref={stayRef} onClick={stay}>
          Stay signed in
        </Button>
      </div>
    </div>
  );
}
