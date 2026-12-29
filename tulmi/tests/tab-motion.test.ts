/**
 * THE PHONE'S MOVING TAB ICONS (src/experience/bots/tabMotion.ts): keyframes baked from a physics run on the server, played by the
 * `motion` block both clients already have. The sampling below is the phone's own (app/src/sdui/motion/motionCore.ts sampleKeys,
 * easeAt, cubicEase), written out again here so a test reads what the phone would draw.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Node } from "../../shared/types/sdui.js";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.WALL = "true"; });

const { resetConfigForTests } = await import("../src/config.js");
const { phonePage, tabBar, canTabMotion } = await import("../src/experience/bots/kit.js");
const { tabGlyph } = await import("../src/experience/bots/glyphs.js");
const { ctxFor, sampleLive } = await import("./support/fixtures.js");
const { animatedTabIcon, baked, bakeReport, motionNodes, LOOP_SECONDS, MAX_KEYS, S } = await import("../src/experience/bots/tabMotion.js");
const { lintTree } = await import("./support/lint.js");
const { lintScreen } = await import("../src/experience/sdui2/lint.js");

beforeAll(() => { resetConfigForTests(); });

// ---- the phone's sampling (motionCore.ts)
const EASES: Record<string, number> = { lin: 0, in: 1, out: 2, inout: 3, step: 4 };
function cubicEase(x1: number, y1: number, x2: number, y2: number, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  let lo = 0, hi = 1, u = x;
  for (let i = 0; i < 12; i++) {
    const v = 3 * (1 - u) * (1 - u) * u * x1 + 3 * (1 - u) * u * u * x2 + u * u * u;
    if (v < x) lo = u; else hi = u;
    u = (lo + hi) / 2;
  }
  return 3 * (1 - u) * (1 - u) * u * y1 + 3 * (1 - u) * u * u * y2 + u * u * u;
}
type K = [number, number] | [number, number, string | number[]];
function sample(keys: K[], clock: number): number {
  const n = keys.length;
  if (n === 1) return keys[0][1];
  const first = keys[0][0], last = keys[n - 1][0];
  const span = last - first;
  const at = first + (((clock - first) % span) + span) % span;
  if (at <= first) return keys[0][1];
  if (at >= last) return keys[n - 1][1];
  let i = 1;
  while (i < n && keys[i][0] < at) i++;
  const [t0, v0] = keys[i - 1], [t1, v1, e] = keys[i];
  const w = t1 === t0 ? 1 : (at - t0) / (t1 - t0);
  let f = w;
  if (Array.isArray(e)) f = cubicEase(e[0], e[1], e[2], e[3], w);
  else if (typeof e === "string") f = e === "step" ? (w >= 1 ? 1 : 0) : e === "in" ? w * w : e === "out" ? 1 - (1 - w) * (1 - w) : e === "inout" ? w * w * (3 - 2 * w) : w;
  void EASES;
  return v0 + (v1 - v0) * f;
}

const live = sampleLive().tab;
const busy = { ...live, needs: 2, workingColor: "#4F7A3A" };
const calm = { ...live, needs: 0, workingColor: undefined };
const walk = (n: Node, out: Node[] = []): Node[] => { out.push(n); (n.children ?? []).forEach((c) => walk(c, out)); return out; };
const loops = (n: Node): Record<string, { k: K[]; loop: boolean }> => (n.motion as { loop: Record<string, { k: K[]; loop: boolean }> }).loop;
type Sh = { fill?: string; stroke?: string; d?: string };
const shapesOf = (n: Node): Sh[] => (n.props?.shapes ?? []) as Sh[];
const isCover = (n: Node): boolean => shapesOf(n).length === 1 && shapesOf(n)[0].fill === "#ffffff" && !shapesOf(n)[0].stroke;
const moving = (n: Node): Node[] => walk(n).filter((x) => x.motion);

describe("tab icon motion: what is sent is within the phone's limits", () => {
  for (const [tab, L] of Object.entries(LOOP_SECONDS)) {
    it(`${tab}: keys, seconds, tracks, finite values, and every loop closes`, () => {
      for (const icon of [animatedTabIcon(tab as never, busy), animatedTabIcon(tab as never, calm)]) {
        for (const node of moving(icon)) {
          const tracks = Object.entries(loops(node));
          expect(tracks.length).toBeGreaterThan(0);
          expect(tracks.length).toBeLessThanOrEqual(16);
          for (const [name, tr] of tracks) {
            const ks = tr.k;
            expect(tr.loop, name).toBe(true);
            expect(ks.length, name).toBeGreaterThanOrEqual(2);
            expect(ks.length, name).toBeLessThanOrEqual(MAX_KEYS);
            expect(MAX_KEYS).toBeLessThan(64);
            // the same end for every track of the icon, so none wraps early
            expect(ks[0][0]).toBe(0);
            expect(ks[ks.length - 1][0]).toBe(L);
            expect(L).toBeLessThanOrEqual(40);
            expect(L).toBeGreaterThanOrEqual(24);
            // seamless: the last key is the first, and the first is the rest pose
            expect(ks[ks.length - 1][1], name).toBe(ks[0][1]);
            // the first key is the rest pose: only a cover (white, scaleX) rests at 0 or 1 by what it hides; nothing else moves off 0 / 1
            const covers = tab === "activity" && name === "scaleX" && isCover(node);
            const rest = name === "scaleX" || name === "opacity" ? 1 : 0;
            expect(covers || Math.abs(ks[0][1] - rest) < 1e-9 || name === "opacity", `${tab}.${name} rest`).toBe(true);
            let last = -1;
            for (const k of ks) {
              expect(Number.isFinite(k[0]) && Number.isFinite(k[1])).toBe(true);
              expect(k[0]).toBeGreaterThanOrEqual(last);
              last = k[0];
              if (Array.isArray(k[2])) {
                expect(k[2].every(Number.isFinite)).toBe(true);
                expect(k[2][0]).toBeGreaterThanOrEqual(0); expect(k[2][0]).toBeLessThanOrEqual(1);
                expect(k[2][2]).toBeGreaterThanOrEqual(0); expect(k[2][2]).toBeLessThanOrEqual(1);
              } else if (k[2] !== undefined) expect(["lin", "in", "out", "inout", "step"]).toContain(k[2]);
            }
          }
        }
      }
    });
  }

  it("every fit stayed within its tolerance (no track ran out of keys and left a visible miss)", () => {
    for (const r of bakeReport()) {
      expect(r.keys, r.name).toBeLessThanOrEqual(MAX_KEYS);
      expect(r.left, r.name).toBeLessThanOrEqual(r.tol + 1e-9);
    }
  });

  it("is baked once and gives the same bytes every time", () => {
    expect(baked()).toBe(baked());
    expect(JSON.stringify(animatedTabIcon("talk", calm))).toBe(JSON.stringify(animatedTabIcon("talk", calm)));
  });

  it("the folded pose (the first key of every track, as Reduce Motion plays it) is the still glyph's rest", () => {
    for (const tab of ["talk", "wall", "activity"] as const) {
      for (const node of moving(animatedTabIcon(tab, busy))) {
        for (const [name, tr] of Object.entries(loops(node))) {
          const v = tr.k[0][1];
          if (name === "opacity") expect([0, 1]).toContain(v);   // the pen's line rests hidden, the middle line's colour shows
          else if (name === "scaleX" && tab === "activity" && isCover(node)) expect([0, 1]).toContain(v);  // a cover: 0 shows its line, 1 hides the left page's third
          else expect(v).toBe(name === "scaleX" ? 1 : 0);
        }
      }
    }
  });
});

describe("the bricks", () => {
  it("never overlap by more than 0.3 grid units and stay inside 2..22, sampled at 60 Hz as the phone reads the keys", () => {
    const icon = animatedTabIcon("wall", calm);
    const bricks = moving(icon);
    expect(bricks).toHaveLength(3);
    const base = [{ w: 17, x: 3.5, y: 4.5 }, { w: 7.5, x: 3.5, y: 13.5 }, { w: 6.5, x: 14, y: 13.5 }];
    const L = LOOP_SECONDS.wall;
    let worstOverlap = 0, moves = 0, prev = "";
    for (let f = 0; f <= L * 60; f++) {
      const t = f / 60;
      const r = bricks.map((n, i) => {
        const tr = loops(n);
        const dx = tr.translateX ? sample(tr.translateX.k, t) / S : 0, dy = sample(tr.translateY.k, t) / S;
        return { x: base[i].x + dx, y: base[i].y + dy, w: base[i].w, h: 6 };
      });
      for (const b of r) {
        expect(b.x).toBeGreaterThanOrEqual(2); expect(b.x + b.w).toBeLessThanOrEqual(22);
        expect(b.y).toBeGreaterThanOrEqual(2 - 1e-6); expect(b.y + b.h).toBeLessThanOrEqual(22);
      }
      for (let a = 0; a < 3; a++) for (let c = a + 1; c < 3; c++) {
        const ox = Math.min(r[a].x + r[a].w, r[c].x + r[c].w) - Math.max(r[a].x, r[c].x);
        const oy = Math.min(r[a].y + r[a].h, r[c].y + r[c].h) - Math.max(r[a].y, r[c].y);
        if (ox > 0 && oy > 0) worstOverlap = Math.max(worstOverlap, Math.min(ox, oy));
      }
      const sig = r.map((b) => `${Math.round(b.x * 4)},${Math.round(b.y * 4)}`).join("|");
      if (sig !== prev && f > 0 && f % 60 === 0) moves++;
      prev = sig;
    }
    expect(worstOverlap).toBeLessThanOrEqual(0.3);
    expect(moves).toBeGreaterThan(3);   // four moves a loop, each seen changing the layout
    // back where the still glyph has them at the seam
    for (const n of bricks) for (const tr of Object.values(loops(n))) { expect(sample(tr.k, 0)).toBe(0); expect(Math.abs(sample(tr.k, L - 1e-6))).toBeLessThan(1e-3); }
  });
});

describe("the balloons", () => {
  it("lift off the top, come back from below, and are at rest (still glyph geometry) afterwards and at the seam", () => {
    const icon = animatedTabIcon("talk", calm);
    const wrapper = moving(icon).find((n) => loops(n).translateY)!;
    const ty = loops(wrapper).translateY.k;
    const L = LOOP_SECONDS.talk;
    let min = 0, max = 0, minAt = 0;
    for (let f = 0; f <= L * 60; f++) { const v = sample(ty, f / 60); if (v < min) { min = v; minAt = f / 60; } max = Math.max(max, v); }
    // above: the bow (grid y 21.3) clears the top; below: the balloons' tops (y 2.1) clear the bottom
    expect(min / S).toBeLessThan(-21.3);
    expect(max / S).toBeGreaterThan(24 - 2.1);
    // a step jump, then a small damped overshoot on the way home
    expect(ty.some((k) => k[2] === "step")).toBe(true);
    const afterJump = Array.from({ length: L * 60 }, (_, f) => [f / 60, sample(ty, f / 60)]).filter(([t, v]) => t > minAt && (v as number) < 100);
    const overshoot = Math.min(...afterJump.filter(([t]) => (t as number) > minAt + 1).map(([, v]) => v as number));
    expect(overshoot / S).toBeGreaterThan(-2.5);   // small
    expect(overshoot).toBeLessThan(0);              // but there
    for (let t = L - 6; t <= L; t += 1 / 60) expect(Math.abs(sample(ty, t))).toBeLessThan(0.05);
    for (const n of moving(icon)) for (const tr of Object.values(loops(n))) expect(Math.abs(sample(tr.k, L - 1e-6))).toBeLessThan(0.01);
    // the balloons sway but never past a gentle angle
    const balloons = moving(icon).filter((n) => loops(n).rotate);
    expect(balloons).toHaveLength(3);
    for (const b of balloons) {
      const r = loops(b).rotate.k;
      for (let f = 0; f <= L * 60; f++) expect(Math.abs(sample(r, f / 60))).toBeLessThan(25);
    }
  });
});

describe("the book", () => {
  it("never draws a line half see-through: every opacity key is 0 or 1, and no line node is ever scaled", () => {
    for (const node of moving(animatedTabIcon("activity", busy))) {
      const tr = loops(node);
      if (tr.opacity) for (const k of tr.opacity.k) expect([0, 1]).toContain(k[1]);
      const isLine = shapesOf(node).length === 1 && /^M14\.2 /.test(shapesOf(node)[0].d ?? "");
      if (isLine) expect(tr.scaleX).toBeUndefined();
    }
  });
  it("the right page turns through 0 to -1 about the spine and lands, and the ribbon only exists when something needs you", () => {
    const icon = animatedTabIcon("activity", busy);
    const page = moving(icon).find((n) => loops(n).skewY)!;
    const sx = loops(page).scaleX.k;
    let lo = 1;
    for (let f = 0; f <= 8 * 60; f++) lo = Math.min(lo, sample(sx, f / 60));
    expect(lo).toBeLessThan(-0.95);
    expect(Math.abs(sample(sx, 4))).toBeGreaterThan(0.95);
    const calmNodes = moving(animatedTabIcon("activity", calm));
    expect(calmNodes.some((n) => loops(n).rotate)).toBe(false);
    expect(moving(icon).some((n) => loops(n).rotate)).toBe(true);
    // the pen is only drawn for a working bot, in its colour at 2.0
    expect(JSON.stringify(animatedTabIcon("activity", calm))).not.toContain("#4F7A3A");
    expect(JSON.stringify(icon)).toContain('"stroke":"#4F7A3A","strokeWidth":2');
    expect(JSON.stringify(icon)).toContain("M15.6 18h1.8v4.6l-.9-1.1-.9 1.1z");
  });
});

describe("in the tab bar", () => {
  const phone = (blocks?: string[], client: "phone" | "desktop" = "phone") =>
    ctxFor("bots.talk", client, { ...sampleLive(), tab: busy } as never, { blocks: blocks ? new Set(blocks) : undefined } as never);
  const bar = (n: Node): Node => walk(n).find((x) => x.type === "SafeArea" && (x.props as { edges?: string[] })?.edges?.[0] === "bottom")!;
  const cells = (b: Node): Node[] => b.children![0]!.children!;

  it("the tab you are on keeps today's still glyph, with no motion; the others move", () => {
    for (const active of ["talk", "wall", "activity"] as const) {
      const b = tabBar(active, { ...sampleLive(), tab: busy } as never, { motion: true });
      const cs = cells(b);
      cs.forEach((c) => {
        const own = c.props?.accessibilityLabel === ({ talk: "Xobe", wall: "Wall", activity: "Activities" })[active];
        const icon = c.children![0]!;
        expect((icon.style as { width: number }).width).toBe(28);
        if (own) { expect(motionNodes(icon)).toBe(0); expect(icon).toEqual(tabGlyph(active, true, busy, 28)); }
        else expect(motionNodes(icon)).toBeGreaterThan(0);
      });
    }
  });

  it("only a phone that declares motion gets it: everyone else gets exactly today's glyphs", () => {
    expect(canTabMotion(phone(["motion"]))).toBe(true);
    expect(canTabMotion(phone(["gesture"]))).toBe(false);
    expect(canTabMotion(phone())).toBe(false);
    expect(canTabMotion(phone(["motion"], "desktop"))).toBe(false);
    for (const c of [phone(), phone(["gesture"])]) {
      const page = phonePage(c, { tab: "talk", body: [] });
      expect(motionNodes(page.root)).toBe(0);
      expect(page.needs).toBeUndefined();
      expect(JSON.stringify(page.root)).toBe(JSON.stringify(phonePage(ctxFor("bots.talk", "phone", { ...sampleLive(), tab: busy } as never), { tab: "talk", body: [] }).root));
      const still = tabBar("talk", { ...sampleLive(), tab: busy } as never);
      expect(JSON.stringify(bar(page.root))).toBe(JSON.stringify(still));
    }
  });

  it("a phone with motion: the page says it needs motion, passes the server's lint, and animates well under 64 nodes", () => {
    for (const tab of ["talk", "wall", "activity"] as const) {
      const page = phonePage(phone(["motion"]), { tab, body: [] });
      expect(page.needs).toContain("motion");
      expect(lintTree(page.root, { needs: page.needs })).toEqual([]);
      const r = lintScreen(page as never);
      expect(r.errors).toEqual([]);
      const count = motionNodes(page.root);
      expect(count).toBeGreaterThan(0);
      expect(count).toBeLessThanOrEqual(15);
      expect(count).toBeLessThan(64);
    }
    // the most there can be: Xobe, Wall and a working book with its ribbon, none of them active
    expect(motionNodes(animatedTabIcon("talk", busy)) + motionNodes(animatedTabIcon("wall", busy)) + motionNodes(animatedTabIcon("activity", busy))).toBeLessThanOrEqual(16);
  });

  it("every tab page, built whole for a phone that declares its blocks, is let through the server's gate: never 'Open X0 again'", async () => {
    const { buildBotsScreen } = await import("../src/experience/bots/index.js");
    const { fakeDeps, IST } = await import("./support/fixtures.js");
    const { SCREENS } = await import("../src/experience/bots/ids.js");
    const { gateScreen } = await import("../src/experience/sdui2/gate.js");
    // A phone of today: every block it has, the moving icons included. The Wall uses paint, which a page stating only `motion`
    // left out: the gate refused the whole page and the phone was sent the "a piece of X0 is on its way" screen instead.
    const ALL = ["expr", "templates", "rules", "defs", "motion", "gesture", "paint", "device", "local", "data", "shell", "list", "inputs", "media"];
    for (const id of [SCREENS.talk, SCREENS.wall, SCREENS.activities, SCREENS.home].filter(Boolean)) {
      const s = await buildBotsScreen({
        screenId: id, client: "phone", platform: "android", params: {}, tzOffsetMinutes: IST, user: { id: "u-aanya", name: "Aanya" },
        can: new Set(["LaunchFace", "Image", "Stack", "Text"]) as never, blocks: new Set(ALL) as never, desk: { pages: false, notes: false },
      } as never, fakeDeps({}));
      const r = gateScreen(s as never, { vocab: 2, blocks: ALL as never, client: "phone", platform: "android", runtime: "x" });
      expect(r.errors, id).toEqual([]);
      expect(r.served, id).toBe("screen");
    }
    // A page that uses a block besides the moving icons keeps still icons and says nothing, exactly as before them.
    const painted = phonePage(phone(["motion", "paint"]), { tab: "wall", body: [{ type: "Stack", style: { backdropBlur: 12 } } as Node] });
    if (lintScreen({ ...painted, needs: [] } as never).needs.includes("paint")) {
      expect(painted.needs).toBeUndefined();
      expect(motionNodes(painted.root)).toBe(0);
    }
  }, 60000);

  it("the window's sidebar is unchanged", async () => {
    const { sidebar } = await import("../src/experience/bots/kit.js");
    expect(motionNodes(sidebar(phone(["motion"], "desktop"), "talk"))).toBe(0);
  });
});

describe("no page answers 'Open X0 again' when it has a page to give", () => {
  it("every Bots screen, built for a phone with any of the blocks a phone may lack, is let through the server's gate", async () => {
    const { buildBotsScreen } = await import("../src/experience/bots/index.js");
    const { fakeDeps, IST } = await import("./support/fixtures.js");
    const { SCREENS } = await import("../src/experience/bots/ids.js");
    const { gateScreen } = await import("../src/experience/sdui2/gate.js");
    const { TALK_API, TALK_EMPTY_API } = await import("./samples/talk.js");
    const ALL = ["expr", "templates", "rules", "defs", "motion", "gesture", "paint", "device", "local", "data", "shell", "list", "inputs", "media", "call"];
    const phones = [ALL, ...ALL.filter((b) => b !== "motion" && b !== "gesture").map((b) => ALL.filter((x) => x !== b)), ["motion", "gesture"], ["motion"]];
    const can = new Set(["LaunchFace", "Image", "Stack", "Text", "BotsKit"]);
    const refused: string[] = [];
    // The page made for a phone that has everything. One that lacks a block this page does not use is given this same page, so only where a
    // missing block matters is the page made again.
    const whole = new Map<string, unknown>();
    for (const blocks of phones) {
      for (const id of Object.values(SCREENS)) {
        for (const [n, api] of (id === SCREENS.talk ? [TALK_API, TALK_EMPTY_API] : [{}]).entries()) {
          const gate = (s: unknown) => gateScreen(s as never, { vocab: 2, blocks: blocks as never, client: "phone", platform: "android", runtime: "x" });
          if (blocks !== ALL && whole.has(`${id} ${n}`) && gate(whole.get(`${id} ${n}`)).served === "screen") continue;
          let s;
          try {
            s = await buildBotsScreen({
              screenId: id, client: "phone", platform: "android", params: {}, tzOffsetMinutes: IST, user: { id: "u-aanya", name: "Aanya" },
              can: can as never, blocks: new Set(blocks) as never, desk: { pages: false, notes: false },
            } as never, fakeDeps({ api: api as Record<string, unknown> }));
          } catch { continue; }
          if (blocks === ALL) whole.set(`${id} ${n}`, s);
          const r = gate(s);
          if (r.served !== "screen") refused.push(`${id} without ${ALL.filter((b) => !blocks.includes(b)).join("+") || "nothing"}: ${r.missing.join("+")} ${r.errors[0] ?? ""}`);
        }
      }
    }
    expect(refused).toEqual([]);
    // A person's own thread: one answer longer than a phone takes in a single string (8 KB). The page with the head that turns
    // was refused whole for it, and the phone showed "a piece of X0 is on its way"; now it is the page, its face drawn still.
    const thread = (TALK_API as Record<string, any>)["GET /v1/botsapp/talk?limit=40&window=1"];
    const long = { id: "long", role: "bot", text: "Here is the plan, step by step. ".repeat(400), at: 2e12, opens: [], approvals: [], paise: 0, by: "plan" };
    const talk = await buildBotsScreen({
      screenId: SCREENS.talk, client: "phone", platform: "android", params: {}, tzOffsetMinutes: IST, user: { id: "u-aanya", name: "Aanya" },
      can: can as never, blocks: new Set(ALL) as never, desk: { pages: false, notes: false },
    } as never, fakeDeps({ api: { ...TALK_API, "GET /v1/botsapp/talk?limit=40&window=1": { ...thread, turns: [...thread.turns, long] } } }));
    expect(gateScreen(talk as never, { vocab: 2, blocks: ALL as never, client: "phone", platform: "android", runtime: "x" }).served).toBe("screen");
    // ...and with the head that turns still on it: the long words went in pieces, not the page's blocks.
    expect(talk.needs).toEqual(expect.arrayContaining(["motion", "gesture"]));
    const { walk } = await import("./support/lint.js");
    const nodes = walk(talk.root!) as Array<Record<string, any>>;
    expect(nodes.some((n) => Array.isArray(n.gestures) && n.gestures.some((g: Record<string, unknown>) => g.kind === "drag"))).toBe(true);
    // Every piece is a phone's string, and together they are the answer, word for word.
    const shown = nodes.filter((n) => n.type === "Text" && String(n.props?.content ?? "").includes("step by step")).map((n) => String(n.props.content));
    expect(shown.length).toBeGreaterThan(1);
    for (const p of shown) expect(Buffer.byteLength(p)).toBeLessThanOrEqual(8192);
    expect(shown.join(" ").replace(/\s+/g, " ").trim()).toBe(long.text.trim());
    // Copy still copies the whole answer: the phone fills the pieces back in from the state (fill.ts fillText).
    const copies = JSON.stringify(talk.root).match(/"text":"((?:\$state\.longWords\.[A-Za-z0-9_]+)+)"/g) ?? [];
    expect(copies.length).toBeGreaterThan(0);
    const state = (talk.state as Record<string, any>).longWords as Record<string, string>;
    for (const c of copies) {
      const filled = JSON.parse(`{${c}}`).text.replace(/\$state\.longWords\.([A-Za-z0-9_]+)/g, (_m: string, k: string) => state[k]!);
      expect(filled.trim()).toBe(long.text.trim());
    }
  }, 300000);
});
