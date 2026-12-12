import { describe, expect, it } from "vitest";
import { sanitizeSvg } from "./svg";

const live = (s: string) => /<script|\son\w+\s*=|javascript:|<foreignObject|<iframe|<a[\s>]|<image|<animate[\s>]|<set[\s>]/i.test(s);

describe("sanitizeSvg", () => {
  it("keeps a normal icon as it was", () => {
    const icon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14M12 5l7 7-7 7"/><circle cx="12" cy="12" r="10"/></svg>`;
    expect(sanitizeSvg(icon)).toBe(icon);
  });

  it("keeps gradients, text and internal references with their SVG spelling", () => {
    const out = sanitizeSvg(`<svg viewbox="0 0 10 10"><defs><lineargradient id="g"><stop offset="0" stop-color="#CE0058"/></lineargradient></defs><rect fill="url(#g)" width="10" height="10"/><use href="#g"/><text x="1">A &amp; B</text></svg>`);
    expect(out).toContain('viewBox="0 0 10 10"');
    expect(out).toContain("<linearGradient");
    expect(out).toContain('fill="url(#g)"');
    expect(out).toContain('<use href="#g"/>');
    expect(out).toContain("A &amp; B");
  });

  it.each([
    [`<svg/onload=alert(1)>`],
    [`<svg onload='alert(1)'><path d="M0 0"/></svg>`],
    [`<svg><script>alert(1)</script><path d="M0 0"/></svg>`],
    [`<svg><a href="javascript:alert(1)"><path d="M0 0"/></a></svg>`],
    [`<svg><animate attributeName="href" values="javascript:alert(1)"/></svg>`],
    [`<svg><set attributeName="onmouseover" to="alert(1)"/></svg>`],
    [`<svg><foreignObject><iframe src="https://evil.example"></iframe></foreignObject></svg>`],
    [`<svg><image href="https://evil.example/x.png"/></svg>`],
    [`<svg><use href="https://evil.example/sprite.svg#x"/></svg>`],
    [`<svg><g onclick="alert(1)"/></svg>`],
    [`<svg><style>@import url(https://evil.example/x.css)</style></svg>`],
    [`<svg><rect style="background:url(https://evil.example/t.gif)"/></svg>`],
    [`<svg><path d="M0 0"/></svg><img src=x onerror=alert(1)>`],
    [`<svg><!--<script>alert(1)</script>--><path d="M0 0"/></svg>`],
    [`<svg><![CDATA[<script>alert(1)</script>]]></svg>`],
    [`<svg><path d="M0 0" "onload=alert(1)"/></svg>`],
    [`<svg><text><</text><script>alert(1)</script></svg>`],
  ])("neutralizes %s", (input) => {
    const out = sanitizeSvg(input);
    expect(live(out)).toBe(false);
    expect(out).not.toContain("evil.example");
  });

  it("returns nothing when there is no <svg> root", () => {
    expect(sanitizeSvg(`<path d="M0 0"/>`)).toBe("");
    expect(sanitizeSvg(`hello`)).toBe("");
  });

  it("escapes stray text instead of letting it become markup", () => {
    expect(sanitizeSvg(`<svg><text>1 < 2 > 0</text></svg>`)).toBe("<svg><text>1 &lt; 2 &gt; 0</text></svg>");
  });
});
