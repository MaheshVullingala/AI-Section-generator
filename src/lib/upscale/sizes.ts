/** Limits shared by the browser and the API route. The upscaler service (deploy/vm/upscaler) has the same pixel limit. */
export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
export const MAX_PIXELS = 2_000_000;
/** Below this, an image looks soft when a section shows it across the page. */
export const SMALL_SIDE = 1200;

export type Scale = 2 | 4;
export interface Size {
  w: number;
  h: number;
}

export const tooLarge = (s: Size) => s.w * s.h > MAX_PIXELS;

/** The scale to offer for an image that is too small to fill a section, or null when it's fine as it is. */
export function suggestScale(s: Size): Scale | null {
  const side = Math.max(s.w, s.h);
  if (side >= SMALL_SIDE || Math.min(s.w, s.h) < 16) return null;
  return side * 2 >= SMALL_SIDE ? 2 : 4;
}

/** "about 2 minutes", from seconds. */
export function roughTime(seconds: number): string {
  if (seconds < 50) return "less than a minute";
  const m = Math.round(seconds / 60);
  return m <= 1 ? "about a minute" : `about ${m} minutes`;
}
