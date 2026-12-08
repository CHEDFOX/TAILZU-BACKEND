/**
 * THE WATCH CHECK'S SCREENS (screens/bots/cinemaWatch.ts): the card on the cinema bot's page (only where a check can run: the worker is
 * there and the app can send a file), the check page while it runs and when it is done, the score only while its switch is on, a failed
 * check in its own words, and earlier checks. Every tree is drawn by the shipped app (the linter), on the phone and the window.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; process.env.CINEMA_FILMS = "false"; });

type Node = import("../../shared/types/sdui.js").Node;
type ActionSpec = import("../../shared/types/sdui.js").ActionSpec;
const { buildBotsScreen } = await import("../src/experience/bots/index.js");
const { fakeDeps, IST, SAMPLE_BOTS } = await import("../src/experience/bots/fixtures.js");
const { walk, lintTree } = await import("../src/experience/bots/lint.js");
const { readCurve } = await import("../src/cinema/watch/read.js");
const { curveDrawing } = await import("../src/experience/bots/screens/bots/cinemaWatch.js");

const PURPOSE = "Makes films and videos shot by shot from your idea, and pictures.";
const BOT = {
  slug: "cinema", name: "Kutt", colour: "plum", builtin: true, publicCard: false, tone: "", principles: [], purpose: PURPOSE,
  skills: { web: false, files: false, artifacts: false, code: false, research: false, connectors: [] },
};

const stretches = [30, 75, 40].map((a, i) => ({ start: i * 3, end: i * 3 + 3, attention: a, shows: `moment ${i + 1}`, thumb: `/v1/cinema/media/u/u1/cinema/watch/w1/w${i}.jpg?exp=1&sig=x` }));
const DONE = {
  id: "w1", name: "draft.mp4", words: "", state: "done", step: "", error: "", createdMs: 1, doneMs: 2,
  result: {
    duration: 9, engagement: null, curve: readCurve(stretches), stretches, sound: { hasAudio: false, silentShare: null }, models: { attention: "a" },
    advice: { summary: "Open with the jump.", tips: [{ at: 3, tip: "Start at the jump." }, { at: null, tip: "Add sound." }] },
  },
};
const WORKING = { ...DONE, id: "w2", name: "second.mp4", state: "working", step: "describing", result: null, thumbs: ["/v1/cinema/media/u/u1/cinema/watch/w2/w0.jpg?exp=1&sig=x", ""] };
const FAILED = { ...DONE, id: "w3", name: "long.mp4", state: "failed", result: null, error: "That video is 400 seconds long." };

type Client = "phone" | "desktop";
async function build(o: { screen?: string; params?: Record<string, string>; client?: Client; watch?: unknown; upload?: boolean } = {}) {
  const deps = fakeDeps({
    bots: [...SAMPLE_BOTS, { slug: "cinema", name: "Kutt", colour: "plum", purpose: PURPOSE, builtin: true }], calls: [],
    api: {
      "GET /v1/bots/cinema": { bot: BOT }, "GET /v1/bots/cinema/memory": { facts: [], summary: "", turns: 0 }, "GET /v1/bots/cinema/connectors": { connectors: [] },
      "GET /v1/botsapp/bots/chat/cinema?limit=1": { turns: [] },
      "GET /v1/cinema/overview": { films: [], pictures: [], cast: [] },
      ...(o.watch ? { "GET /v1/cinema/watch": o.watch } : {}),
    },
  });
  const can = new Set(["BotsKit", "BotsMotion", "BotBuddy", "BotMoments", ...(o.upload === false ? [] : ["FileUpload"])]);
  const s = await buildBotsScreen({
    screenId: o.screen ?? "bots.bot", client: o.client ?? "phone", params: o.screen ? (o.params ?? {}) : { slug: "cinema" }, tzOffsetMinutes: IST,
    user: { id: "u1", name: "Aanya" }, can, desk: { pages: false, notes: false }, files: true,
  }, deps);
  const root = s.root as Node;
  const nodes = walk(root);
  const flat = (a: unknown): ActionSpec[] => {
    if (!a || typeof a !== "object") return [];
    const x = a as ActionSpec & { actions?: unknown[]; then?: unknown; else?: unknown; onSuccess?: unknown };
    return [x, ...(x.actions ?? []).flatMap(flat), ...flat(x.then), ...flat(x.else), ...flat(x.onSuccess)];
  };
  const acts = nodes.flatMap((n) => Object.values(n.on ?? {}) as ActionSpec[]).flatMap(flat);
  return {
    lint: lintTree(root),
    texts: nodes.filter((n) => n.type === "Text").map((n) => String(n.props?.content)),
    images: nodes.filter((n) => n.type === "Image").map((n) => String((n.props?.source as { url?: string })?.url)),
    acts,
    calls: acts.filter((a) => a.kind === "callEndpoint").map((a) => `${(a as { method: string }).method} ${(a as { path: string }).path}`),
    navs: acts.filter((a) => a.kind === "navigate") as Array<{ screenId: string; params?: Record<string, string> }>,
  };
}

const PAGE = { screen: "bots.cinema.watch" };

describe.each<Client>(["phone", "desktop"])("the watch check on the %s", (client) => {
  it("is a card on the cinema bot's page only where it can run", async () => {
    const on = await build({ client, watch: { ready: true, engagement: false, checks: [] } });
    expect(on.lint).toEqual([]);
    expect(on.texts).toContain("Check a video");
    expect(on.navs.some((n) => n.screenId === "bots.cinema.watch")).toBe(true);
    for (const off of [await build({ client, watch: { ready: false, engagement: false, checks: [] } }), await build({ client }), await build({ client, watch: { ready: true, checks: [] }, upload: false })]) {
      expect(off.texts).not.toContain("Check a video");
    }
  });

  it("the card says how the last check came out", async () => {
    const p = await build({ client, watch: { ready: true, engagement: false, checks: [DONE] } });
    expect(p.texts).toContain("draft.mp4: Slow start");
    // its filmstrip, small, opens it
    expect(p.images.filter((u) => u.includes("/cinema/watch/w1/")).length).toBe(3);
  });

  it("picks a video and starts a check with its caption", async () => {
    const p = await build({ client, ...PAGE, watch: { ready: true, engagement: false, checks: [] } });
    expect(p.lint).toEqual([]);
    const up = p.acts.find((a) => a.kind === "uploadFile") as { pick?: string } | undefined;
    expect(up?.pick).toBe("video");
    expect(p.calls).toContain("POST /v1/cinema/watch");
    const start = p.acts.find((a) => a.kind === "callEndpoint" && (a as { path: string }).path === "/v1/cinema/watch") as { body?: Record<string, unknown> };
    expect(start.body).toEqual({ media: "$state.sent.file.id", words: "$state.cw_words" });
  });

  it("shows its steps while it runs", async () => {
    const p = await build({ client, ...PAGE, watch: { ready: true, engagement: false, checks: [WORKING, DONE] } });
    expect(p.lint).toEqual([]);
    expect(p.texts).toContain("Seeing what each moment shows");
    // the filmstrip is there as soon as the video is read: a picture where there is one, a grey frame where not yet
    expect(p.images).toEqual(expect.arrayContaining([expect.stringMatching(/^https:\/\/.*\/cinema\/watch\/w2\/w0\.jpg/)]));
    expect(p.texts).toContain("Slow start");
    expect(p.texts).toContain("Earlier checks");
  });

  it("when done: the summary, the curve, what to change, moment by moment; no score while its switch is off", async () => {
    const p = await build({ client, ...PAGE, watch: { ready: true, engagement: false, checks: [DONE] } });
    expect(p.lint).toEqual([]);
    expect(p.texts).toContain("Open with the jump.");
    expect(p.texts).toContain("Start at the jump.");
    expect(p.texts).toContain("moment 2");
    expect(p.texts).toContain("Slow start");
    expect(p.texts).toContain("See every moment");
    expect(p.images.filter((u) => u.includes("/cinema/watch/w1/")).length).toBeGreaterThanOrEqual(3);
    expect(p.navs.some((n) => n.screenId === "bots.cinema.watch" && n.params?.new === "1")).toBe(true);
    expect(p.texts.some((t) => t.includes("no sound"))).toBe(true);
    expect(p.texts.some((t) => /in 100 short videos/.test(t))).toBe(false);
  });

  it("shows the score when the server sends one", async () => {
    const scored = { ...DONE, result: { ...DONE.result, engagement: { percentile: 64, model: "e" } } };
    const p = await build({ client, ...PAGE, watch: { ready: true, engagement: true, checks: [scored] } });
    expect(p.lint).toEqual([]);
    expect(p.texts).toContain("64");
  });

  it("a failed check in its own words; an earlier check opens by its id", async () => {
    const p = await build({ client, ...PAGE, watch: { ready: true, engagement: false, checks: [FAILED, DONE] } });
    expect(p.lint).toEqual([]);
    expect(p.texts.some((t) => t.includes("400 seconds"))).toBe(true);
    expect(p.navs.some((n) => n.params?.c === "w1")).toBe(true);
    const q = await build({ client, screen: "bots.cinema.watch", params: { c: "w1" }, watch: { ready: true, engagement: false, checks: [FAILED, DONE] } });
    expect(q.texts).toContain("Open with the jump.");
  });

  it("asks how a video did, a few days on: views and the share watched, or not posted", async () => {
    const asking = { ...DONE, asks: true };
    const p = await build({ client, ...PAGE, watch: { ready: true, engagement: false, checks: [asking] } });
    expect(p.lint).toEqual([]);
    expect(p.texts).toContain("How did it do?");
    expect(p.calls).toContain("POST /v1/cinema/watch/w1/result");
    const bodies = p.acts.filter((a) => a.kind === "callEndpoint" && (a as { path: string }).path.endsWith("/result")).map((a) => (a as { body?: unknown }).body);
    expect(bodies).toContainEqual({ views: "$state.cw_views", watched: "$state.cw_watched" });
    expect(bodies).toContainEqual({ skip: true });
    const home = await build({ client, watch: { ready: true, engagement: false, checks: [asking] } });
    expect(home.texts.some((t) => t.startsWith("How did draft.mp4 do?"))).toBe(true);
  });

  it("starts fresh on new: the caption and Pick a video, earlier checks below", async () => {
    const p = await build({ client, screen: "bots.cinema.watch", params: { new: "1" }, watch: { ready: true, engagement: false, checks: [DONE] } });
    expect(p.lint).toEqual([]);
    expect(p.texts).toContain("See where people stay, and where they scroll away.");
    expect(p.texts).not.toContain("Open with the jump.");
    expect(p.texts).toContain("Earlier checks");
  });

  it("says where it loses people, or that it is strong", async () => {
    const loses = [70, 75, 40].map((a, i) => ({ ...stretches[i]!, attention: a }));
    const strong = [70, 75, 72].map((a, i) => ({ ...stretches[i]!, attention: a }));
    for (const [st, word] of [[loses, "Loses them at 6s"], [strong, "Strong"]] as const) {
      const c = { ...DONE, result: { ...DONE.result, stretches: st, curve: readCurve(st) } };
      const p = await build({ client, ...PAGE, watch: { ready: true, engagement: false, checks: [c] } });
      expect(p.texts).toContain(word);
    }
  });

  it("says so when it is not set up", async () => {
    const p = await build({ client, ...PAGE, watch: { ready: false, engagement: false, checks: [] } });
    expect(p.lint).toEqual([]);
    expect(p.texts.some((t) => t.includes("aren't set up"))).toBe(true);
  });
});

describe("the curve", () => {
  it("is drawn on a fixed 0-100 scale, never stretched to its own top", () => {
    const d = (v: number[]) => String(((curveDrawing(v).children as Node[])[2]!.props as { d: string }).d);
    expect(d([50, 50])).toBe(d([50, 50]));
    expect(d([20, 40])).not.toBe(d([40, 80]));
    // each value over the middle of its moment
    expect(d([100, 0])).toMatch(/^M75 6L225 /);
  });
});
