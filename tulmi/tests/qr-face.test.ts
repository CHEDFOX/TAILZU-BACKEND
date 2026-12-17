// The sign-in QR with Blip in it (shell/qrFace.ts), at level H (shell/qr.ts). Both versions were read back by two independent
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

describe("Blip in the code", () => {
  const h = qrOf(URL, { level: "H" })!;
  it("classic: the square code, a clear middle, and Blip drawn in it, in a view the size of the code and its margin", () => {
    const c = qrFace(h, "classic");
    expect(c.size).toBe(h.size + 8);
    expect(c.path).toMatch(/^M/);
    // His head, eye and pupil are circles (arcs) in the middle; the modules are squares.
    expect(c.path).toMatch(/a\d/);
  });
  it("face: the code on his face, his colours as layers (a gradient visor, the dome's gloss), every colour a hex", () => {
    const f = qrFace(h, "face");
    expect(f.size).toBeGreaterThan(h.size + 8);
    expect(f.path.length).toBeGreaterThan(c0().length);
    expect(f.layers.length).toBeGreaterThanOrEqual(4);
    expect(f.layers.length).toBeLessThanOrEqual(8);   // the window draws eight at most
    for (const l of f.layers) {
      expect(l.fill).toMatch(/^#[0-9a-f]{3,8}$/i);
      expect(l.d).toMatch(/^[MmLlHhVvCcSsQqTtAaZz0-9 .,eE-]+$/);
      for (const st of l.gradient?.stops ?? []) expect(st.color).toMatch(/^#[0-9a-f]{3,8}$/i);
    }
    expect(f.layers.some((l) => l.gradient?.kind === "linear") && f.layers.some((l) => l.gradient?.kind === "radial")).toBe(true);
  });
  const c0 = () => qrFace(h, "classic").path;
});
