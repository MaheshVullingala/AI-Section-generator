import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("./supabase", () => ({ supabase: null, sg: () => null }));
import { Autosaver } from "./autosave";
import { SaveRefused } from "./storage";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it("waits for a pause, then saves only the newest", async () => {
  const saved: number[] = [];
  const s = new Autosaver<number>(async (n) => (saved.push(n), n));
  s.queue(1, 600);
  s.queue(2, 600);
  expect(s.getStatus().state).toBe("saving");
  await vi.advanceTimersByTimeAsync(600);
  expect(saved).toEqual([2]);
  expect(s.getStatus().state).toBe("saved");
});

it("saves an edit made during a save right after it, and isn't saved until then", async () => {
  const saved: number[] = [];
  const s = new Autosaver<number>((n) => new Promise((res) => setTimeout(() => (saved.push(n), res(n)), 100)));
  const first = s.queue(1);
  await vi.advanceTimersByTimeAsync(50);
  s.queue(2);
  await vi.advanceTimersByTimeAsync(60);
  expect(s.getStatus().state).toBe("saving");
  await vi.advanceTimersByTimeAsync(200);
  expect(await first).toBe(true);
  expect(saved).toEqual([1, 2]);
  expect(s.unsaved).toBe(false);
});

it("keeps a failed save and tries again", async () => {
  let online = false;
  const saved: number[] = [];
  const s = new Autosaver<number>(async (n) => {
    if (!online) throw new Error("Failed to fetch");
    saved.push(n);
    return n;
  });
  expect(await s.queue(1)).toBe(false);
  expect(s.getStatus()).toEqual({ state: "failed", error: "Failed to fetch" });
  expect(s.unsaved).toBe(true);
  online = true;
  await vi.advanceTimersByTimeAsync(3000);
  expect(saved).toEqual([1]);
  expect(s.getStatus().state).toBe("saved");
});

it("doesn't keep trying when the database refused", async () => {
  const save = vi.fn(async () => {
    throw new SaveRefused("No permission");
  });
  const s = new Autosaver<number>(save);
  await s.queue(1);
  await vi.advanceTimersByTimeAsync(200_000);
  expect(save).toHaveBeenCalledTimes(1);
  expect(s.getStatus().error).toBe("No permission");
});

it("doesn't bring back a save that was running when it was cancelled", async () => {
  const save = vi.fn(() => new Promise<number>((_, no) => setTimeout(() => no(new Error("offline")), 100)));
  const s = new Autosaver<number>(save);
  s.queue(1);
  await vi.advanceTimersByTimeAsync(50);
  s.cancel();
  expect(s.unsaved).toBe(false);
  await vi.advanceTimersByTimeAsync(200_000);
  expect(save).toHaveBeenCalledTimes(1);
  expect(s.unsaved).toBe(false);
});

it("never looks stored in between while a save is going on or failing", async () => {
  const s = new Autosaver<number>(async () => {
    throw new Error("offline");
  });
  const seen: boolean[] = [];
  s.subscribe(() => seen.push(s.unsaved));
  await s.queue(1);
  await vi.advanceTimersByTimeAsync(200_000);
  expect(seen.length).toBeGreaterThan(5);
  expect(seen).not.toContain(false);
});
