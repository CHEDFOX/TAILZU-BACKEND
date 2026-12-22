/**
 * THE MARKS THAT MOVE (glyphs.ts movingMark): the call's and the voice key's eyes blink, the meeting's mugs steam and toast.
 * Only for a phone that plays the motion block; everyone else gets the still marks, byte for byte.
 */
import { describe, expect, it } from "vitest";
import type { Node } from "../../shared/types/sdui.js";

process.env.OPENROUTER_API_KEY ??= "test";

const { mark, movingMark, TOAST_MS } = await import("../src/experience/bots/glyphs.js");
const { canGlyphMotion } = await import("../src/experience/bots/kit.js");
const { ctxFor } = await import("../src/experience/bots/fixtures.js");
const { modeHead } = await import("../src/experience/bots/screens/shell/modeHead.js");
const { lintScreen } = await import("../src/experience/sdui2/lint.js");
const { motionNodes } = await import("../src/experience/bots/tabMotion.js");

type Any = Record<string, any>;
const walk = (n: Node, out: Node[] = []): Node[] => { out.push(n); for (const c of n.children ?? []) walk(c, out); return out; };
const moving = (n: Node): Any[] => walk(n).filter((x) => x.motion && typeof x.motion === "object") as Any[];
const phone = (blocks: string[]) => ctxFor("bots.talk", "phone", undefined, { blocks: new Set(blocks) as never });
const head = (ctx: ReturnType<typeof phone>) => modeHead(ctx, { mode: "talk", dots: true, sessions: { list: [], current: null }, video: true, room: true });
const screenOf = (root: Node) => ({ schemaVersion: 1, screenId: "t", title: "t", needs: ["motion"], root: { type: "Screen", children: [root] } });

describe("the marks that move", () => {
  it("a moving mark is the still mark's own shapes, cut into layers, and none of them is lost", () => {
    for (const name of ["videoCall", "voiceChat", "meeting"] as const) {
      const still = (mark(name, { size: 22 }).props as Any).shapes as Any[];
      const live = movingMark(name, { size: 22 });
      expect(live.style).toMatchObject({ width: 22, height: 22 });
      const drawn = walk(live).filter((n) => n.type === "SVG").flatMap((n) => (n.props as Any).shapes as Any[]);
      // (The steam is drawn twice: each wisp has a second one following it.)
      expect([...new Set(drawn.map((x) => JSON.stringify(x)))].sort()).toEqual(still.map((x) => JSON.stringify(x)).sort());
    }
    // The marks that do not move come back as they are.
    expect(movingMark("like")).toEqual(mark("like"));
  });

  it("every loop starts at the still glyph and ends where it starts: Reduce Motion stops it there", () => {
    for (const name of ["videoCall", "voiceChat", "meeting"] as const) {
      const loops = moving(movingMark(name)).map((n) => n.motion.loop as Record<string, { k: Array<[number, number, unknown?]>; loop: boolean }>);
      expect(loops.length).toBe(name === "meeting" ? 4 : 1);
      // A wisp of steam that follows another starts out of sight (its opacity 0); everything else starts as it is drawn.
      const seen = loops.filter((l) => !l.opacity || l.opacity.k[0]![1] === 1);
      expect(seen.length).toBe(name === "meeting" ? 2 : 1);
      for (const loop of loops) {
        const hidden = !!loop.opacity && loop.opacity.k[0]![1] === 0;
        const ends = new Set<number>();
        for (const [key, track] of Object.entries(loop)) {
          expect(track.loop).toBe(true);
          if (!hidden) expect(track.k[0]).toEqual([0, key === "opacity" || key.startsWith("scale") ? 1 : 0]);
          // The loop is whole at its seam: it ends on the value it starts on.
          expect(track.k.at(-1)![1]).toBe(track.k[0]![1]);
          expect(track.k.length).toBeLessThanOrEqual(60);
          for (let i = 1; i < track.k.length; i++) expect(track.k[i]![0]).toBeGreaterThan(track.k[i - 1]![0]!);
          ends.add(track.k.at(-1)![0]!);
        }
        // One node's tracks share one clock, so they must be the same length or they drift apart.
        expect(ends.size).toBe(1);
      }
    }
  });

  it("the eyes blink shut and open again, and only now and then", () => {
    for (const name of ["videoCall", "voiceChat"] as const) {
      const [eyes] = moving(movingMark(name));
      const k = eyes!.motion.loop.scaleY.k as number[][];
      const shut = k.filter((x) => x[1]! < 0.5);
      expect(shut.length).toBeGreaterThanOrEqual(2);
      const L = k.at(-1)![0]!;
      // Shut for well under a tenth of the loop: a blink, not a wink held.
      expect(shut.length * 0.17).toBeLessThan(L / 10);
    }
    // The two faces on Talk do not blink together.
    const len = (n: "videoCall" | "voiceChat") => (moving(movingMark(n))[0]!.motion.loop.scaleY.k as number[][]).at(-1)![0];
    expect(len("videoCall")).not.toBe(len("voiceChat"));
  });

  it("the steam never stops: it is moving through the whole of its loop", () => {
    const wisps = moving(movingMark("meeting", { size: 22 }));
    expect(wisps).toHaveLength(4);
    for (const wisp of wisps) {
      const y = wisp.motion.loop.translateY.k as number[][];
      for (let i = 1; i < y.length; i++) expect(y[i]![1]).not.toBe(y[i - 1]![1]);
      expect(Math.min(...y.map((k) => k[1]!))).toBeLessThan(-2);
      expect(Object.keys(wisp.motion.loop)).toEqual(expect.arrayContaining(["translateX", "translateY", "opacity"]));
    }
  });

  it("the toast: while the page says so the mugs lean in and come back, in less than the wait before the tap is followed", () => {
    const live = movingMark("meeting", { size: 22, toast: "roomToast" });
    const on = walk(live).filter((n) => JSON.stringify(n.visibleIf) === JSON.stringify({ truthy: "roomToast" }));
    const off = walk(live).filter((n) => JSON.stringify(n.visibleIf) === JSON.stringify({ falsy: "roomToast" }));
    expect(on).toHaveLength(3);
    expect(off).toHaveLength(5);
    const tilts = on.flatMap(moving).map((n) => n.motion.enter).filter((e) => e.rotate);
    expect(tilts).toHaveLength(2);
    // They lean towards each other, and every track ends at rest.
    expect(Math.sign(tilts[0]!.rotate.k[1][1])).toBe(-Math.sign(tilts[1]!.rotate.k[1][1]));
    for (const e of on.flatMap(moving).map((n) => n.motion.enter as Record<string, { k: number[][] }>)) {
      for (const [key, t] of Object.entries(e)) {
        expect(t.k.at(-1)![0]! * 1000).toBeLessThanOrEqual(TOAST_MS);
        if (key !== "opacity" && key !== "scale") expect(t.k.at(-1)![1]).toBe(0);
      }
    }
  });

  it("Talk's head: a phone that plays motion gets them, lint lets them through, and the mugs' tap toasts before it opens the room", () => {
    const ctx = phone(["motion"]);
    expect(canGlyphMotion(ctx)).toBe(true);
    const h = head(ctx);
    expect(motionNodes(h)).toBe(1 + 4 + 3);
    const r = lintScreen(screenOf(h) as never);
    expect(r.errors).toEqual([]);
    expect(r.needs).toContain("motion");
    const mugs = walk(h).find((n) => (n.props as Any)?.accessibilityLabel === "Meeting in the room")!;
    const tap = JSON.stringify((mugs.on as Any).onPress);
    expect(tap).toContain(`{"kind":"delay","ms":${TOAST_MS}}`);
    expect(tap.indexOf('"value":true')).toBeLessThan(tap.indexOf('"kind":"delay"'));
    expect(tap.indexOf('"kind":"delay"')).toBeLessThan(tap.indexOf('"screenId":"bots.room"'));
  });

  it("the send key's plane: it lands as the key arrives, and a tap takes off before the words are sent", async () => {
    const { roundButton, icon, SEND_FLYING, SEND_TAKEOFF_MS } = await import("../src/experience/bots/kit.js");
    const send = { kind: "refresh" } as const;
    const key = roundButton("send", send, { size: 40, label: "Send", fly: true });
    expect(key.style).toMatchObject({ width: 40, height: 40, overflow: "hidden" });
    const [landing, leaving] = key.children as Any[];
    expect(landing.visibleIf).toEqual({ falsy: SEND_FLYING });
    expect(leaving.visibleIf).toEqual({ truthy: SEND_FLYING });
    // It comes in from under the key's foot and stops at the middle; it leaves over the top, in the time the tap waits.
    const down = landing.motion.enter.translateY.k as number[][], up = leaving.motion.enter.translateY.k as number[][];
    expect(down[0]![1]).toBeGreaterThanOrEqual(20);
    expect(down.at(-1)![1]).toBe(0);
    expect(up[0]![1]).toBe(0);
    expect(up.at(-1)![1]).toBeLessThanOrEqual(-20);
    expect(up.at(-1)![0]! * 1000).toBe(SEND_TAKEOFF_MS);
    expect(down.at(-1)![0]).toBeGreaterThan(3 * up.at(-1)![0]!);
    const tap = JSON.stringify((key.on as Any).onPress);
    expect(tap.indexOf('"kind":"delay"')).toBeLessThan(tap.indexOf('"kind":"refresh"'));
    expect(lintScreen(screenOf(key) as never).errors).toEqual([]);
    // Without `fly`, and for any other glyph, the key is as it always was.
    expect(roundButton("send", send, { size: 40, label: "Send" })).toEqual(roundButton("send", send, { size: 40, label: "Send", fly: false }));
    expect((roundButton("send", send, { size: 40 }).children as Any[])[0]).toEqual(icon("send", { size: 20, color: "#ffffff" }));
    expect(JSON.stringify(roundButton("plus", send, { fly: true }))).not.toContain("motion");
  });

  it("everyone else gets the still marks and the plain tap, byte for byte", () => {
    for (const ctx of [phone([]), ctxFor("bots.talk", "desktop", undefined, { blocks: new Set(["motion"]) as never })]) {
      expect(canGlyphMotion(ctx)).toBe(false);
      const h = head(ctx);
      expect(motionNodes(h)).toBe(0);
      const text = JSON.stringify(h);
      for (const name of ["videoCall", "meeting"] as const) expect(text).toContain(JSON.stringify((mark(name).props as Any).shapes));
      expect(text).not.toContain('"kind":"delay"');
      expect(text).not.toContain("roomToast");
    }
  });
});

describe("another domain: the @ as a ringed world", () => {
  it("still, it is the world and the sign's sweep; moving, a satellite flies all the way round the orbit, aerial first, and starts out of sight", async () => {
    const { mark, movingMark } = await import("../src/experience/bots/glyphs.js");
    const { walk } = await import("../src/experience/bots/lint.js");
    const look = { size: 24, color: "#ffffff", ground: "#0a0a0a" };
    const still = (mark("addDomain", look).props as { shapes: Array<{ d?: string; circle?: number[] }> }).shapes;
    expect(still).toHaveLength(2);
    expect(still[0]!.circle).toBeDefined();
    // The sweep is one line: a stem, a hook, and the long way round an ellipse that leans.
    expect(still[1]!.d).toMatch(/^M[\d. ]+L[\d. ]+A[\d. -]+L[\d. ]+A9\.4 6\.9 -20 1 0 [\d. ]+$/);
    const moving = movingMark("addDomain", look);
    const svgs = walk(moving as never).filter((n) => n.type === "SVG");
    expect((svgs[0]!.props as { shapes: unknown[] }).shapes).toEqual(still);
    expect(svgs).toHaveLength(2);
    // The rider is a satellite (its rim, its body and panels, its struts and aerial), unless the send key's airplane is asked for.
    const { ICONS } = await import("../src/experience/bots/glyphs.js");
    const riding = (svgs[1]!.props as { shapes: Array<{ d: string }> }).shapes.map((x) => x.d);
    expect(riding).toHaveLength(3);
    expect(riding).not.toContain(ICONS.send);
    const plane = walk(movingMark("addDomain", { ...look, rider: "plane" }) as never).filter((n) => n.type === "SVG")[1]!;
    expect((plane.props as { shapes: Array<{ d: string }> }).shapes.map((x) => x.d)).toEqual([ICONS.send, ICONS.send]);
    const loop = (svgs[1] as unknown as { motion: { loop: Record<string, { k: Array<[number, number]> }> } }).motion.loop;
    expect(Object.keys(loop).sort()).toEqual(["opacity", "rotate", "scale", "translateX", "translateY"]);
    // One clock, whole at its seam; and out of sight at the first key, where Reduce Motion leaves it.
    expect(new Set(Object.values(loop).map((t) => t.k.at(-1)![0])).size).toBe(1);
    for (const t of Object.values(loop)) expect(t.k.at(-1)![1]).toBe(t.k[0]![1]);
    expect(loop.opacity!.k[0]![1]).toBe(0);
    // It goes right round: as far left of the middle as right of it, as far up as down, and back to where it set off.
    const xs = loop.translateX!.k.map((k) => k[1]), ys = loop.translateY!.k.map((k) => k[1]);
    expect(Math.min(...xs)).toBeLessThan(-7);
    expect(Math.max(...xs)).toBeGreaterThan(7);
    expect(Math.min(...ys)).toBeLessThan(-5);
    expect(Math.max(...ys)).toBeGreaterThan(5);
    // Nose first: it turns one way only, a whole turn in all, before the seam sets it back.
    const turns = loop.rotate!.k.slice(0, -1).map((k) => k[1]);
    for (let i = 1; i < turns.length; i++) expect(turns[i]!).toBeLessThanOrEqual(turns[i - 1]!);
    expect(turns[0]! - turns.at(-1)!).toBeCloseTo(360, 0);
  });
});

describe("a page with no tab bar and marks that move", () => {
  const biz = { id: "leaf-co", name: "Leaf & Co", domain: "leafandco.in", email: "hello@leafandco.in", signature: "", ready: true, allowance: { spentUsd: 0, capUsd: 1 },
    addresses: [{ id: 1, email: "hello@leafandco.in", label: "", isPrimary: true, aiMode: "send", displayName: "", autoReply: null }] };
  const addresses = async (blocks: string[]) => {
    const { buildBotsScreen } = await import("../src/experience/bots/index.js");
    const { fakeDeps, IST } = await import("../src/experience/bots/fixtures.js");
    return buildBotsScreen({ screenId: "bots.mail.addresses", client: "phone", params: { b: "leaf-co" }, tzOffsetMinutes: IST, user: { id: "u", name: "A" },
      can: new Set(["BotsKit"]), blocks: new Set(blocks), desk: { pages: false, notes: false } } as never, fakeDeps({ api: { "GET /v1/mail/businesses/leaf-co": { business: biz } } }));
  };
  const moving = async (s: { root?: unknown }) => {
    const { walk } = await import("../src/experience/bots/lint.js");
    return walk(s.root as never).filter((n) => (n as { motion?: unknown }).motion);
  };

  it("states the motion block for a phone that has it, so its keyframes are played, and passes the app's own check", async () => {
    const { lintTree } = await import("../src/experience/bots/lint.js");
    const s = await addresses(["motion"]);
    expect(s.needs).toEqual(["motion"]);
    expect(await moving(s)).toHaveLength(1);
    expect(lintTree(s.root as never, { needs: s.needs as never })).toEqual([]);
  }, 30_000);

  it("is the same page still for a phone without the block: no keyframes, no needs, and no moon that only they would bring into sight", async () => {
    const s = await addresses([]);
    expect(s.needs).toBeUndefined();
    expect(await moving(s)).toEqual([]);
    expect(JSON.stringify(s.root)).not.toContain('"loop"');
  }, 30_000);
});

