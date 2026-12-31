import { describe, expect, it } from "vitest";
import { BUSY_CAP_MS, idlePhase, WARN_MS } from "./idle";
import { hasUnsaved, registerWork, saveAll } from "./unsaved";

describe("idlePhase", () => {
  const limit = 15 * 60_000;
  const at = (idle: number, busy = false) => idlePhase(1_000_000_000 + idle, 1_000_000_000, limit, busy);
  it("warns a minute before signing out", () => {
    expect(at(limit - WARN_MS - 1)).toBe("active");
    expect(at(limit - WARN_MS)).toBe("warning");
    expect(at(limit - 1)).toBe("warning");
    expect(at(limit)).toBe("out");
  });
  it("waits for running work, but not forever", () => {
    expect(at(limit, true)).toBe("waiting");
    expect(at(limit + BUSY_CAP_MS, true)).toBe("out");
  });
});

describe("saveAll", () => {
  it("saves what one page hands to another, and says when something is left", async () => {
    let draft = true;
    let section = false;
    const offs = [
      registerWork({ unsaved: () => section, save: async () => void (section = false) }),
      registerWork({
        unsaved: () => draft,
        save: async () => {
          draft = false;
          section = true;
        },
      }),
    ];
    expect(await saveAll()).toBe(true);
    offs.push(registerWork({ unsaved: () => true, save: () => Promise.reject(new Error("offline")) }));
    expect(await saveAll()).toBe(false);
    offs.forEach((off) => off());
    expect(hasUnsaved()).toBe(false);
  });
  it("doesn't wait forever for a save that hangs", async () => {
    const off = registerWork({ unsaved: () => true, save: () => new Promise(() => {}) });
    expect(await saveAll(20)).toBe(false);
    off();
  });
});
