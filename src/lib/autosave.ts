"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { SaveRefused } from "./storage";
import { registerWork } from "./unsaved";

export type SaveStatus = { state: "saved" | "saving" | "failed"; error: string };

/** Waits between tries after a failed save. After the last one it stays failed until the next edit or "Try again". */
const RETRY_MS = [3_000, 10_000, 30_000, 60_000];

/**
 * Saves the newest copy of one object. Nothing is dropped: an edit made during a save is saved
 * right after it, and a failed save is kept and tried again.
 */
export class Autosaver<T> {
  onSaved?: (stored: T, sent: T) => void;
  private pending: { item: T } | null = null;
  private running: Promise<boolean> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private tries = 0;
  /** Goes up on cancel(), so a save still running then is neither put back nor reported. */
  private round = 0;
  /** The round of the save that is running, or -1. */
  private sending = -1;
  /** The last save was turned down (no permission, deleted), so trying again is no use. */
  refused = false;
  private status: SaveStatus = { state: "saved", error: "" };
  private listeners = new Set<() => void>();

  constructor(private save: (item: T) => Promise<T>) {}

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  getStatus = () => this.status;
  /** True while something isn't stored yet. */
  get unsaved() {
    return !!this.pending || this.sending === this.round;
  }

  /** Saves after `delay` ms (each call restarts the wait). Resolves only for immediate saves: true when stored. */
  queue(item: T, delay = 0): Promise<boolean> {
    this.pending = { item };
    this.tries = 0;
    this.set("saving");
    if (!delay) return this.flush();
    this.wait(delay);
    return Promise.resolve(true);
  }

  /** Saves what's waiting now. True when everything is stored. */
  flush = async (): Promise<boolean> => {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.running) await this.running;
    // Another flush may have picked it up while this one waited.
    if (this.running) return this.flush();
    if (!this.pending) return this.status.state !== "failed";
    this.running = this.run(this.pending.item);
    const ok = await this.running;
    return ok && this.pending ? this.flush() : ok;
  };

  /** Forgets what's waiting, e.g. because the object was deleted. */
  cancel() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.pending = null;
    this.round++;
    this.set("saved");
  }

  private async run(item: T): Promise<boolean> {
    // Set before anyone is told: until the save ends, this item still counts as unsaved.
    const round = (this.sending = this.round);
    this.pending = null;
    this.set("saving");
    try {
      const stored = await this.save(item);
      this.tries = 0;
      this.running = null;
      this.sending = -1;
      if (round !== this.round) return true;
      this.onSaved?.(stored, item);
      if (!this.pending) this.set("saved");
      return true;
    } catch (e) {
      this.running = null;
      this.sending = -1;
      if (round !== this.round) return true;
      this.refused = e instanceof SaveRefused;
      this.pending ??= { item };
      this.set("failed", e instanceof Error ? e.message : String(e));
      // Trying again only helps when the connection was the problem.
      if (!this.refused && this.tries < RETRY_MS.length) this.wait(RETRY_MS[this.tries++]);
      return false;
    }
  }

  private wait(ms: number) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(this.flush, ms);
  }
  private set(state: SaveStatus["state"], error = "") {
    this.status = { state, error };
    this.listeners.forEach((fn) => fn());
  }
}

/** An Autosaver for a page: saves on leaving, and warns before closing the tab with unsaved work. */
export function useAutosave<T>(save: (item: T) => Promise<T>, onSaved: (stored: T, sent: T) => void) {
  const [saver] = useState(() => new Autosaver(save));
  const status = useSyncExternalStore(saver.subscribe, saver.getStatus, saver.getStatus);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/immutability -- the saver is a long-lived object, not state
    saver.onSaved = onSaved;
  }, [saver, onSaved]);
  useEffect(() => {
    const onLeave = (e: BeforeUnloadEvent) => {
      if (!saver.unsaved) return;
      saver.flush();
      e.preventDefault();
    };
    const onOnline = () => void (saver.unsaved && saver.flush());
    window.addEventListener("beforeunload", onLeave);
    window.addEventListener("online", onOnline);
    const unregister = registerWork({ unsaved: () => saver.unsaved, save: () => saver.flush(), discard: () => saver.cancel() });
    return () => {
      const close = () => {
        unregister();
        window.removeEventListener("beforeunload", onLeave);
        window.removeEventListener("online", onOnline);
      };
      // The editor hands over its last change just after this, so look once that's in.
      queueMicrotask(() => {
        if (!saver.unsaved) return close();
        // Until it's stored, signing out and closing the tab still have to know about it.
        const stop = saver.subscribe(() => {
          if (saver.unsaved && !saver.refused) return;
          stop();
          close();
        });
        saver.flush();
      });
    };
  }, [saver]);
  return { saver, status };
}
