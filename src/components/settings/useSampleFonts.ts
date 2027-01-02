"use client";
import { useCallback, useEffect, useState } from "react";
import { familyOf } from "@/lib/typeStyles";

/**
 * Loads the design system's fonts for the live examples on the settings page.
 *
 * Only the @font-face rules of each font link are used, under a name of their own, so a stylesheet
 * from a project can't restyle the app. It also tells for certain whether a font arrived: a browser
 * quietly shows a substitute when it doesn't.
 */
const PREFIX = "imagio-sample ";
const SYSTEM = /^(system-ui|-apple-system|blinkmacsystemfont|ui-[a-z-]+|sans-serif|serif|monospace|cursive|fantasy|inherit|arial|arial black|helvetica|helvetica neue|segoe ui|georgia|times|times new roman|verdana|tahoma|trebuchet ms|courier|courier new)$/i;

/** Families (lower case) each link delivers; null when the link couldn't be read. */
const cache = new Map<string, Promise<string[] | null>>();

function readLink(url: string): Promise<string[] | null> {
  const known = cache.get(url);
  if (known) return known;
  const work = (async () => {
    try {
      const at = new URL(url);
      if (!/^https?:$/.test(at.protocol)) return null;
      const res = await fetch(at, { credentials: "omit", referrerPolicy: "no-referrer" });
      if (!res.ok) throw new Error(String(res.status));
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(await res.text());
      const names = new Map<string, string>();
      for (const rule of sheet.cssRules) {
        if (!(rule instanceof CSSFontFaceRule)) continue;
        const get = (p: string) => rule.style.getPropertyValue(p).trim() || undefined;
        const family = familyOf(get("font-family"));
        const src = get("src")?.replace(/url\(\s*(["']?)(.*?)\1\s*\)/g, (_, _q, u: string) => `url("${new URL(u, at).href}")`);
        if (!family || !src) continue;
        try {
          document.fonts.add(new FontFace(PREFIX + family.toLowerCase(), src, { weight: get("font-weight"), style: get("font-style"), stretch: get("font-stretch"), unicodeRange: get("unicode-range"), display: "swap" }));
          names.set(family.toLowerCase(), family);
        } catch {
          /* a rule this browser can't use */
        }
      }
      // The stylesheet can arrive while the font files don't.
      const arrived = await Promise.all([...names.keys()].map((n) => document.fonts.load(`16px "${PREFIX}${n}"`, "Aa").then((f) => (f.length ? n : ""), () => "")));
      return arrived.filter(Boolean);
    } catch {
      cache.delete(url); // may work next time
      return null;
    }
  })();
  cache.set(url, work);
  return work;
}

export interface SampleFonts {
  /** A font stack for the examples, using the loaded copy when there is one. */
  css: (stack: string) => string;
  /** True when a link couldn't be read (broken, or its site doesn't allow it), so a font may still come from it. */
  unread: boolean;
  /** False once the links were read and none of them delivered the font. */
  arrives: (stack: string) => boolean;
}

export function useSampleFonts(links: string[]): SampleFonts {
  const key = links.join("\n");
  const [found, setFound] = useState<{ key: string; names: Set<string>; unread: boolean }>({ key: "", names: new Set(), unread: false });
  useEffect(() => {
    let live = true;
    // Waits while a link is being typed.
    const timer = setTimeout(async () => {
      const results = await Promise.all(key.split("\n").filter(Boolean).map(readLink));
      if (live) setFound({ key, names: new Set(results.flatMap((n) => n ?? [])), unread: results.includes(null) });
    }, 300);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [key]);
  const css = useCallback(
    (stack: string) => {
      const name = familyOf(stack).toLowerCase();
      return found.names.has(name) ? `"${PREFIX}${name}", ${stack}` : stack;
    },
    [found],
  );
  const arrives = useCallback(
    (stack: string) => {
      const name = familyOf(stack).toLowerCase();
      return !name || SYSTEM.test(name) || found.names.has(name) || found.key !== key;
    },
    [found, key],
  );
  return { css, arrives, unread: found.unread };
}
