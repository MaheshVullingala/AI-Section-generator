"use client";
import { useEffect, useRef } from "react";

/**
 * What the open page still has to store, so signing out (by hand or after a while without activity)
 * can save it first. Pages and studios register themselves; signing out calls saveAll().
 */
interface Work {
  unsaved: () => boolean;
  /** Stores it. Problems are shown by the page itself. */
  save?: () => Promise<unknown>;
  /** Forgets it, when someone signs out without it. */
  discard?: () => void;
}
const open = new Set<Work>();
let running = 0;

export function registerWork(work: Work): () => void {
  open.add(work);
  return () => void open.delete(work);
}

export const hasUnsaved = () => [...open].some((w) => w.unsaved());

/** Saves everything that's waiting. True when nothing is left. Gives up waiting after `ms`. */
export async function saveAll(ms = 20_000): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise((done) => (timer = setTimeout(done, ms)));
  // Twice: saving one thing can hand its changes to another (the editor's draft goes to the section).
  for (let round = 0; round < 2 && hasUnsaved(); round++) {
    await Promise.race([Promise.allSettled([...open].filter((w) => w.unsaved()).map(async (w) => w.save?.())), late]);
    // Pages note that they're saved when they next render.
    await new Promise((done) => setTimeout(done, 150));
  }
  clearTimeout(timer);
  return !hasUnsaved();
}

export const discardAll = () => open.forEach((w) => w.discard?.());

/**
 * Starts the page afresh without its unsaved work. Needed when the signed-in person changes: requests and
 * saves that are still running would otherwise go on in the next person's name.
 */
export function startOver() {
  discardAll();
  // Pages ask before closing with unsaved work; that was settled before this.
  window.addEventListener("beforeunload", (e) => e.stopImmediatePropagation(), { capture: true });
  window.location.reload();
}

/** Marks a long request (a design, a conversion) as work in progress until it ends. */
export async function whileBusy<T>(work: Promise<T>): Promise<T> {
  running++;
  try {
    return await work;
  } finally {
    running--;
  }
}
export const isBusy = () => running > 0;

/** Registers a page's unsaved changes for as long as it's open. `save` is always the newest one. */
export function useUnsaved(unsaved: boolean, save?: () => Promise<unknown>) {
  const now = useRef({ unsaved, save });
  useEffect(() => {
    now.current = { unsaved, save };
  });
  useEffect(() => registerWork({ unsaved: () => now.current.unsaved, save: async () => now.current.save?.(), discard: () => void (now.current = { unsaved: false, save: undefined }) }), []);
}
