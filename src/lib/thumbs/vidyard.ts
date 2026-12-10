/** Vidyard video IDs (UUIDs) are 22 characters of letters and digits; accept a little slack. */
export const VIDYARD_ID = /^[A-Za-z0-9_-]{10,40}$/;

/**
 * Finds the video ID in whatever people paste: a bare ID, a share or watch link
 * (video.vidyard.com/watch/ID, share.vidyard.com/watch/ID), a player link
 * (play.vidyard.com/ID.html or .jpg) or an embed code (data-uuid="ID").
 */
export function vidyardId(input: string): string | null {
  const s = input.trim();
  if (VIDYARD_ID.test(s)) return s;
  const m =
    s.match(/data-uuid=["']([A-Za-z0-9_-]{10,40})["']/) ||
    s.match(/vidyard\.com\/(?:watch\/|embed\/v4\/|)([A-Za-z0-9_-]{10,40})(?=[.?/#"'\s]|$)/) ||
    s.match(/[?&]uuid=([A-Za-z0-9_-]{10,40})/);
  return m ? m[1] : null;
}
