// The sign-in QR with Xobe's glass in it (shell/qrFace.ts), at level H (shell/qr.ts). It was read back by two independent
// readers (jsQR, OpenCV) at the window's size and under a phone camera's tilt and blur before they were offered; these keep
// what made them readable.
import { describe, expect, it } from "vitest";
import { qrOf, qrPath } from "../src/shell/qr.js";
import { qrFace } from "../src/shell/qrFace.js";

const URL = "https://x0bot.com/l/k3J9xQ2mZp7Wt4Lb8Rv1Ns6Yc";

describe("level H", () => {
  it("is a larger symbol for the same link, marked H, and M is as it was", () => {
    const m = qrOf(URL)!, h = qrOf(URL, { level: "H" })!;
    expect(m.level).toBe("M");
    expect(h.level).toBe("H");
    expect(h.version).toBeGreaterThan(m.version);
    // The format bits next to the top-left corner square differ between the levels (H's 10, M's 00).
    const fmt = (q: typeof m) => [0, 1, 2, 3, 4, 5, 7, 8].map((y) => q.modules[y]![8]).join("");
    expect(fmt(h)).not.toBe(fmt(qrOf(URL, { level: "M", version: h.version, mask: h.mask })!));
    expect(qrPath(m).length).toBeGreaterThan(100);
  });
});

describe("Xobe's glass in the code", () => {
  const h = qrOf(URL, { level: "H" })!;
  const g = qrFace(h);
  it("is the code and its margin, every module of it outside the glass drawn", () => {
    expect(g.size).toBe(h.size + 8);
    expect(g.path).toMatch(/^[MmLlHhVvCcSsQqTtAaZz0-9 .,eE-]+$/);   // what the window's check lets through
    const kept = (g.path.match(/a0\.22/g) ?? []).length / 4;          // four soft corners a module
    let dark = 0;
    for (let y = 0; y < h.size; y++) for (let x = 0; x < h.size; x++) {
      const corner = (x < 7 && y < 7) || (x >= h.size - 7 && y < 7) || (x < 7 && y >= h.size - 7);
      if (h.modules[y]![x] && !corner) dark++;
    }
    // The glass takes a little of the code: well inside what level H mends (about 30%).
    expect(kept).toBeLessThan(dark);
    expect((dark - kept) / dark).toBeLessThan(0.12);
  });
  it("keeps its corner squares square, their middles in the visor's red, one layer each", () => {
    expect(g.layers).toHaveLength(3);
    for (const l of g.layers) {
      expect(l.d).toMatch(/^M[\d.]+ [\d.]+v3h3v-3z$/);
      expect(l.gradient?.kind).toBe("linear");
      for (const st of l.gradient!.stops) expect(st.color).toMatch(/^#[0-9a-f]{6}$/i);
    }
    expect(g.path).not.toMatch(/a\d+(\.\d+)? [\d.]+ 0 0 1 [\d.]+ [\d.]+v5/);   // no rounded corner square
  });
  it("draws the brand's own glass, in the middle, its own shape and nothing that runs", () => {
    expect(g.art).toHaveLength(1);
    const a = g.art[0]!;
    expect(a.href).toMatch(/^data:image\/svg\+xml;base64,[A-Za-z0-9+/]+=*$/);
    const svg = Buffer.from(a.href.split(",")[1]!, "base64").toString("utf8");
    expect(svg).toContain('clip-path="url(#vsglass)"');
    expect(svg).toContain("#7A212B");
    expect(svg).not.toMatch(/script|on\w+=|href=/i);
    expect(a.w / a.h).toBeCloseTo(1041 / 396, 2);
    expect(a.x + a.w / 2).toBeCloseTo(g.size / 2, 3);
    expect(a.y + a.h / 2).toBeCloseTo(g.size / 2, 3);
  });
});
