import { afterEach, describe, expect, it, vi } from "vitest";
import { callJob, callUpscaler, upscalerReady } from "./upscaler";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("upscaler service", () => {
  it("is off without an address", async () => {
    vi.stubEnv("UPSCALE_URL", "");
    expect(await upscalerReady()).toBe(false);
    expect((await callUpscaler("/jobs")).status).toBe(503);
  });
  it("only passes on well-formed ids", async () => {
    vi.stubEnv("UPSCALE_URL", "http://up:8200/");
    const fetch = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    expect((await callJob("../health")).status).toBe(404);
    expect(fetch).not.toHaveBeenCalled();
    await callJob("a".repeat(32), "/result");
    expect(fetch).toHaveBeenCalledWith(`http://up:8200/jobs/${"a".repeat(32)}/result`, expect.anything());
  });
  it("explains when the service is down", async () => {
    vi.stubEnv("UPSCALE_URL", "http://up:8200");
    vi.stubGlobal("fetch", async () => {
      throw new Error("refused");
    });
    expect((await callUpscaler("/jobs")).status).toBe(502);
  });
});
