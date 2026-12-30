/**
 * Signing out after a while without activity. The clock is shared by every open Imagio tab (through
 * localStorage), so working in one tab keeps the others signed in.
 */
export const IDLE_MINUTES = 15;
/** How long the "Stay signed in" question shows before signing out. */
export const WARN_MS = 60_000;
/** A design or conversion still running puts signing out off, but not for longer than this. */
export const BUSY_CAP_MS = 30 * 60_000;
/** Another tab's "still working" note counts for this long (background tabs may only wake once a minute). */
const BUSY_FRESH_MS = 90_000;

const ACTIVE = "imagio.lastActive";
const BUSY = "imagio.busy";
const MINUTES = "imagio.idleMinutes";

export type IdlePhase = "active" | "warning" | "waiting" | "out";

/** Where the clock stands. "waiting" = time is up, but something is still running. */
export function idlePhase(now: number, lastActive: number, limitMs: number, busy: boolean): IdlePhase {
  const idle = now - lastActive;
  if (idle >= limitMs) return busy && idle < limitMs + BUSY_CAP_MS ? "waiting" : "out";
  return idle >= limitMs - WARN_MS ? "warning" : "active";
}

const read = (key: string) => {
  try {
    return Number(localStorage.getItem(key)) || 0;
  } catch {
    return 0;
  }
};
const write = (key: string, n: number) => {
  try {
    localStorage.setItem(key, String(n));
  } catch {}
};

// Also kept in this tab, for browsers that block localStorage.
let lastHere = 0;
export const lastActive = () => Math.max(lastHere, read(ACTIVE));
export function markActive(now = Date.now()) {
  lastHere = now;
  write(ACTIVE, now);
}
export const markBusy = () => write(BUSY, Date.now());
export const busyElsewhere = () => Date.now() - read(BUSY) < BUSY_FRESH_MS;

export const idleMinutes = () => read(MINUTES) || IDLE_MINUTES;
/** Remembers the time set on the Admin page, for the check made before the profile is loaded. */
export function setIdleMinutes(minutes: number | null | undefined) {
  write(MINUTES, minutes && minutes >= 5 ? minutes : IDLE_MINUTES);
}
/** True when the time is up, e.g. when the browser is opened again the next day. */
export const idleTimeUp = (now = Date.now()) => lastActive() > 0 && idlePhase(now, lastActive(), idleMinutes() * 60_000, busyElsewhere()) === "out";
