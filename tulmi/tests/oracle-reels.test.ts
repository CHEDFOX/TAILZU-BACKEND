/**
 * CHAMEN'S REELS (src/oracle/reels.ts) AND THEIR SCREEN (screens/bots/oracleReel.ts): nothing written or charged until asked; written, charged
 * to Chamen's day and kept; free again while it holds; written afresh after; per chart; the budget and a failure said in words.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; });

const { resetConfigForTests } = await import("../src/config.js");
const { openReel, freshUntil, resetReelCatalog, REEL_PRICE_PAISE } = await import("../src/oracle/reels.js");
const { MemoryOracleStore } = await import("../src/oracle/store.js");
const { OracleUnavailable } = await import("../src/oracle/worker.js");
const { oracleReelPage, suggestionChips, commandFor, REEL_AT } = await import("../src/experience/bots/screens/bots/oracleReel.js");
const { walk } = await import("../src/experience/bots/lint.js");

const ON = { ORACLE_WORKER_URL: "http://oracle-worker:8000", ORACLE_WORKER_SECRET: "oracle-secret-0123456789abcdef0123456789" };
beforeEach(() => { Object.assign(process.env, ON); resetConfigForTests(); resetReelCatalog(); });
afterEach(() => { for (const k of Object.keys(ON)) delete process.env[k]; resetConfigForTests(); });

const U = "11111111-1111-4111-8111-111111111111";
const WHOLE = { year: 1994, month: 7, day: 13, hour: 9, minute: 30, timeKnown: true, lat: 19.07, lng: 72.87, place: "Mumbai, Maharashtra, India" };
const YOGAS = { id: "bphs.yogas", label: "Yogas", line: "The classical combinations", system: "Vedic (BPHS)", group: "bphs", fresh: "day" as const };
const TAROT = { id: "draw.tarot", label: "Tarot", line: "Tarot, laid for you now", system: "Draws", group: "draw", fresh: "hour" as const };
const PAGES = Array.from({ length: 5 }, (_, i) => ({ heading: `Page ${i + 1}`, body: `Words ${i + 1}.` }));

function rig(o: { left?: number; fail?: boolean } = {}) {
  const asked: Array<Record<string, unknown>> = [];
  const spent: Array<[string, string, number]> = [];
  const events: Array<Record<string, unknown>> = [];
  let t = Date.UTC(2026, 11, 3, 6, 0);                                 // 11:30 am in India
  const worker = {
    answer: async () => { throw new Error("not this"); },
    catalog: async () => [YOGAS, TAROT],
    reel: async (x: Record<string, unknown>) => {
      asked.push(x);
      if (o.fail) throw new OracleUnavailable("models_down", "The oracle can't reach a model right now. Nothing was charged; try again in a moment.");
      const item = x.item === "draw.tarot" ? TAROT : YOGAS;
      return { title: `Your ${item.label}`, cover: "What it reads.", pages: PAGES, item, usd: 0.0091 };
    },
  };
  const store = new MemoryOracleStore();
  const d = {
    worker: worker as never, store,
    meter: { leftToday: () => o.left ?? 1000, spendToday: (u: string, b: string, p: number) => { spent.push([u, b, p]); } },
    events: { add: async (_u: string, e: Record<string, unknown>) => { events.push(e); } },
    person: async () => ({ name: "Aanya", gender: "female" as const }),
    now: () => t,
  };
  return { d, store, asked, spent, events, later: (ms: number) => { t += ms; } };
}

describe("a reel: paid, written for one chart, of its time", () => {
  it("is not written or charged until asked, and says what one costs", async () => {
    const r = rig();
    await r.store.setSky(U, WHOLE, 1);
    const got = await openReel(r.d, { userId: U, item: "bphs.yogas", write: false });
    expect(got).toMatchObject({ ok: true, item: YOGAS, reel: null, price: REEL_PRICE_PAISE, paise: 0, whose: "you" });
    expect(r.asked).toHaveLength(0);
    expect(r.spent).toHaveLength(0);
  });

  it("written: charged to Chamen's day, written down in their activity, kept, and free to open again while it holds", async () => {
    const r = rig();
    await r.store.setSky(U, WHOLE, 1);
    const w = await openReel(r.d, { userId: U, item: "bphs.yogas", write: true, tzOffsetMinutes: 330, language: "hi" });
    expect(w).toMatchObject({ ok: true, reel: { title: "Your Yogas", pages: PAGES }, paise: 81 });   // 0.0091 dollars at 88 rupees
    expect(r.asked[0]).toMatchObject({ item: "bphs.yogas", language: "hi", person: { name: "Aanya", gender: "female" } });
    expect(r.asked[0]!.session).not.toContain(U);
    expect(r.spent).toEqual([[U, "oracle", 81]]);
    expect(r.events[0]).toMatchObject({ kind: "ask", bot: "oracle", title: "Yogas (Vedic (BPHS))", paise: 81 });
    r.later(60 * 60_000);
    const again = await openReel(r.d, { userId: U, item: "bphs.yogas", write: true, tzOffsetMinutes: 330, language: "hi" });
    expect(again).toMatchObject({ ok: true, paise: 0, reel: { title: "Your Yogas" } });
    expect(r.asked).toHaveLength(1);
    // A new day: the reading has moved on, so a new one is written and paid for.
    r.later(13 * 60 * 60_000);
    expect(await openReel(r.d, { userId: U, item: "bphs.yogas", write: false, tzOffsetMinutes: 330, language: "hi" })).toMatchObject({ reel: null });
    await openReel(r.d, { userId: U, item: "bphs.yogas", write: true, tzOffsetMinutes: 330, language: "hi" });
    expect(r.asked).toHaveLength(2);
  });

  it("a draw holds an hour; anything else until the end of their day", () => {
    const at = Date.UTC(2026, 11, 3, 6, 0);
    expect(freshUntil("hour", at)).toBe(at + 3_600_000);
    expect(freshUntil("day", at, 330)).toBe(Date.UTC(2026, 11, 3, 18, 30));      // midnight in India
    expect(freshUntil("day", at, -300)).toBe(Date.UTC(2026, 11, 4, 5, 0));       // midnight in New York
  });

  it("is kept per chart: someone they added has their own", async () => {
    const r = rig();
    await r.store.setSky(U, WHOLE, 1);
    await openReel(r.d, { userId: U, item: "draw.tarot", write: true });
    await r.store.setCircle(U, { others: [{ id: "m1", name: "Mom", gender: "female", sky: { ...WHOLE, year: 1966 }, at: 1 }], active: "p:m1" }, 2);
    const mom = await openReel(r.d, { userId: U, item: "draw.tarot", write: false });
    expect(mom).toMatchObject({ reel: null, whose: "Mom" });
    await openReel(r.d, { userId: U, item: "draw.tarot", write: true });
    expect((r.asked[1]!.sky as { year: number }).year).toBe(1966);
  });

  it("refuses before writing when the day's budget is used, and charges nothing when it can't be written", async () => {
    const poor = rig({ left: 20 });
    await poor.store.setSky(U, WHOLE, 1);
    expect(await openReel(poor.d, { userId: U, item: "bphs.yogas", write: true })).toMatchObject({ ok: false, status: 429, code: "bot_daily_limit" });
    expect(poor.asked).toHaveLength(0);
    const down = rig({ fail: true });
    await down.store.setSky(U, WHOLE, 1);
    const r = await openReel(down.d, { userId: U, item: "bphs.yogas", write: true });
    expect(r).toMatchObject({ ok: false, status: 503, code: "models_down" });
    expect(down.spent).toHaveLength(0);
  });

  it("needs a whole chart, and an item the catalog holds", async () => {
    const r = rig();
    expect(await openReel(r.d, { userId: U, item: "bphs.yogas", write: true })).toMatchObject({ ok: false, status: 409, code: "needs_sky" });
    await r.store.setSky(U, WHOLE, 1);
    expect(await openReel(r.d, { userId: U, item: "no.such", write: true })).toMatchObject({ ok: false, status: 404 });
  });
});

describe("the reel's screen", () => {
  const ctx = (o: Record<string, unknown> = {}) => ({
    screenId: "bots.oracle.reel", client: "phone", params: { item: "bphs.yogas" }, tzOffsetMinutes: 330, user: { id: U, name: "Aanya" },
    can: new Set(["BotsKit"]), desk: { pages: false, notes: false }, live: { bots: [] }, ...o,
  }) as never;

  it("not written yet: what it is, and Write my reading (no price: it comes out of Chamen's day budget, as the chat does)", () => {
    const s = oracleReelPage(ctx(), { item: YOGAS, reel: null, price: 100, whose: "you" });
    const nodes = walk(s.root as never);
    const texts = nodes.filter((n) => n.type === "Text").map((n) => String(n.props?.content));
    expect(texts).toEqual(expect.arrayContaining(["Yogas", "VEDIC (BPHS)", "Write my reading"]));
    expect(JSON.stringify(s.root)).not.toContain("₹");
    expect(JSON.stringify(s.root)).toContain('"path":"/v1/oracle/reel","body":{"item":"bphs.yogas","tz":330}');
  });

  it("written: the cover, then one page at a time under the screen's own state, the last asking Chamen through its system", () => {
    const s = oracleReelPage(ctx(), { item: YOGAS, reel: { title: "Your Yogas", cover: "What it reads.", pages: PAGES }, freshUntil: Date.now() + 3_600_000 });
    const json = JSON.stringify(s.root);
    for (let i = 0; i <= 5; i++) expect(json).toContain(`{"eq":["${REEL_AT}",${i}]}`);
    expect((s as unknown as { state: Record<string, unknown> }).state).toMatchObject({ reel: { at: 0, writing: false } });
    expect(json).toContain("/vedic tell me more about my yogas");
    expect(commandFor(TAROT)).toBe("tarot");
    expect(commandFor({ ...YOGAS, group: "mahabote" })).toBe("mahabote");
    expect(commandFor({ ...YOGAS, group: "zurhai" })).toBeNull();
  });

  it("the chips under an answer: three at most, each with its system, each opening its reel", () => {
    const open = (i: typeof YOGAS) => ({ kind: "navigate", screenId: "bots.oracle.reel", params: { item: i.id } }) as never;
    const nodes = suggestionChips([YOGAS, TAROT, YOGAS, TAROT], open).flatMap((n) => walk(n));
    const texts = nodes.filter((n) => n.type === "Text").map((n) => String(n.props?.content));
    expect(texts).toEqual(["Go deeper", "Yogas", `Vedic (BPHS) · ${YOGAS.line}`, "Tarot", `Draws · ${TAROT.line}`, "Yogas", `Vedic (BPHS) · ${YOGAS.line}`]);
    // All from one system: named once, over the list.
    const same = suggestionChips([YOGAS, { ...YOGAS, id: "bphs.dashas", label: "Dashas", line: "Your periods" }], open).flatMap((n) => walk(n));
    expect(same.filter((n) => n.type === "Text").map((n) => String(n.props?.content))).toEqual(["Go deeper · Vedic (BPHS)", "Yogas", YOGAS.line, "Dashas", "Your periods"]);
    // One row each, pressable, a hairline between: nothing wraps to a second line of cards.
    expect(nodes.filter((n) => (n as { on?: { onPress?: unknown } }).on?.onPress).length).toBe(3);
    expect(suggestionChips([], open)).toEqual([]);
  });

  describe("on a phone with the gesture and motion blocks: the vertical reel, like Plutto's", () => {
    const H = 844;
    const phone = (o: Record<string, unknown> = {}) => ctx({ blocks: new Set(["gesture", "motion"]), viewport: { width: 390, height: H }, ...o });
    const written = { item: YOGAS, reel: { title: "Your Yogas", cover: "What it reads.", pages: PAGES }, freshUntil: Date.now() + 3_600_000 };
    const pagerOf = (s: { root?: unknown }) => walk(s.root as never).find((n) => Array.isArray((n as { gestures?: unknown }).gestures)) as unknown as
      { style: Record<string, unknown>; gestures: Array<Record<string, unknown>>; children: Array<{ motion: { drive: Record<string, { by: string; k: number[][] }> }; children: Array<{ style: Record<string, unknown>; motion: { drive: Record<string, { k: number[][] }> } }> }> };

    it("a screen tall; every page the same drag on y, settling only one page on, ticking; the pages moved by its progress", () => {
      const s = oracleReelPage(phone(), written) as unknown as { root: unknown; needs: string[] };
      const n = PAGES.length;
      const all = walk(s.root as never) as unknown as Array<{ style?: Record<string, unknown>; gestures?: Array<Record<string, unknown>>; motion?: { drive?: Record<string, { by: string; k: number[][] }> }; children?: unknown[] }>;
      const pager = all.find((x) => x.style?.overflow === "hidden" && x.style?.height === H)!;
      const track = pager.children![0] as (typeof all)[number];
      expect(track.motion!.drive!.translateY).toEqual({ by: "ui.reel.progress", k: [[0, -n * H], [1, 0]] });
      const faces = track.children as typeof all;
      expect(faces.length).toBe(n + 1);
      faces.forEach((f, i) => {
        expect(f.style!.height).toBe(H);
        expect(f.gestures).toHaveLength(1);
        // The same run on every page (so its progress reads the same), but only itself and its neighbours to land on.
        expect(f.gestures![0]).toMatchObject({ kind: "drag", axis: "y", into: "reel", min: -n * H, max: 0, do: { kind: "haptic", style: "selection" } });
        expect(f.gestures![0]!.snap).toEqual([i - 1, i, i + 1].filter((j) => j >= 0 && j <= n).map((j) => (j ? -j * H : 0)));
      });
      // The cover at progress 1 at full size, its neighbour at Plutto's 0.92 and 0.4.
      expect(faces[0]!.motion!.drive!.scale!.k).toEqual([[1 - 1 / n, 0.92], [1, 1]]);
      expect(faces[0]!.motion!.drive!.opacity!.k).toEqual([[1 - 1 / n, 0.4], [1, 1]]);
      expect(s.needs).toEqual(expect.arrayContaining(["gesture", "motion"]));
      const json = JSON.stringify(s.root);
      expect(json).toContain("/vedic tell me more about my yogas");
      expect(json).toContain("Swipe up to read");
      expect(json).not.toContain(`{"eq":["${REEL_AT}"`);
    });

    it("passes the server's lint for vocabulary 2", async () => {
      const { lintScreen } = await import("../src/experience/sdui2/lint.js");
      for (const d of [written, { item: YOGAS, reel: null, whose: "you" }]) {
        const r = lintScreen(oracleReelPage(phone(), d as never) as never);
        expect(r.errors).toEqual([]);
      }
    });

    it("the window, a phone without the blocks, or one that did not say how tall it is: the pages one at a time", async () => {
      const { canReel } = await import("../src/experience/bots/screens/bots/oracleReel.js");
      expect(canReel(ctx({ client: "desktop", blocks: new Set(["gesture", "motion"]), viewport: { width: 1280, height: 800 } }))).toBe(false);
      for (const c of [ctx({ viewport: { width: 390, height: H } }), ctx({ blocks: new Set(["gesture", "motion"]) })]) {
        const s = oracleReelPage(c, written);
        expect(pagerOf(s)).toBeUndefined();
        expect(JSON.stringify(s.root)).toContain(`{"eq":["${REEL_AT}",1]}`);
      }
    });
  });
});
