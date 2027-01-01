/**
 * EVERYTHING HAPPENS IN THE CHAT (docs/talk-door.md section 3d): src/experience/bots/inChat.ts, src/botsBots/talkStage.ts and the two routes.
 *
 *   - a press says so before anything is sent, a second press does nothing, and a failure gives the button back with the reason
 *   - every screen that opens in the chat draws there on both clients, touches none of the chat's own state, and has no way out but the few
 *     that are meant
 *   - a bot's page is never opened: what it holds is asked for here
 *   - a thing in 3D starts with its picture, on the turn that offered it, and goes on there
 */
import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; process.env.CINEMA = "true"; });
vi.mock("../src/auth/supabase.js", async (orig) => {
  const real = await orig<typeof import("../src/auth/supabase.js")>();
  return { ...real, resolveUser: async (h: string | undefined) => { const id = h?.replace(/^Bearer\s+/i, "").trim(); return id ? { id, email: null } : null; } };
});
type Node = import("../../shared/types/sdui.js").Node;

const { buildBotsScreen } = await import("../src/experience/bots/index.js");
const { SCREENS: S } = await import("../src/experience/bots/ids.js");
const { GO, MARK, STAGE_PATH, once, opensHere, press, stageNode, stays } = await import("../src/experience/bots/inChat.js");
const { TALK_STATE } = await import("../src/experience/bots/screens/bots/talkDoor.js");
const { TalkStages, setTalkStagesForTests, STAGE_IDLE_MS, talkStages } = await import("../src/botsBots/talkStage.js");
const { registerTalkRoutes, TALK_SLUG } = await import("../src/routes/bots/botsTalk.js");
const { cardLink } = await import("../src/bots/cards.js");
const { button } = await import("../src/experience/bots/kit.js");
const { fakeDeps, IST } = await import("./support/fixtures.js");
const { walk, lintTree } = await import("./support/lint.js");

const ME = "00000000-0000-4000-8000-00000000aaaa";
const TURN = "00000000-0000-4000-8000-0000000000b2";
const AT = Date.UTC(2026, 9, 28, 13);
const turns = (bot: Record<string, unknown> = {}) => [
  { id: "t1", role: "me", text: "x", at: AT, opens: [], approvals: [], paise: 0 },
  { id: TURN, role: "bot", text: "Here.", at: AT + 1, opens: [], approvals: [], paise: 0, by: { slug: "cinema", name: "Kutt", color: "#6b3a5e" }, ...bot },
];
async function talk(client: "phone" | "desktop", o: { bot?: Record<string, unknown>; api?: Record<string, unknown>; makes?: Record<string, unknown> } = {}) {
  const s = await buildBotsScreen({
    screenId: S.talk, client, params: {}, tzOffsetMinutes: IST, user: { id: ME, name: "Aanya" },
    can: { has: () => true } as unknown as Set<string>, desk: { pages: false, notes: true },
  }, fakeDeps({ api: { "GET /v1/botsapp/talk?limit=40&window=1": { session: null, people: [], commands: [], turns: turns(o.bot), makes: o.makes ?? {} }, ...(o.api ?? {}) } }));
  const all = walk(s.root as Node);
  return { s, all, texts: all.filter((n) => n.type === "Text").map((n) => String(n.props?.content)) };
}

/** What an app does with an action: enough of it to press a button twice. A write waits for `answer`. */
type Act = Record<string, any>;
function app(state: Record<string, unknown> = {}) {
  const sent: Act[] = [], toasts: string[] = [];
  let refreshed = 0;
  const at = (path: string): unknown => path.split(".").reduce<any>((v, k) => v?.[k], state);
  const is = (c: Act): boolean => {
    if (c.all) return c.all.every(is);
    if (c.any) return c.any.some(is);
    if (c.not) return !is(c.not);
    if (c.eq) return at(c.eq[0]) === c.eq[1];
    if (c.neq) return at(c.neq[0]) !== c.neq[1];
    if (c.truthy) return !!at(c.truthy);
    return !at(c.falsy);
  };
  const run = (a: Act | undefined): void => {
    if (!a) return;
    if (a.kind === "sequence") a.actions.forEach(run);
    else if (a.kind === "condition") run(is(a.if) ? a.then : a.else);
    else if (a.kind === "setState") state[a.path] = a.value;
    else if (a.kind === "callEndpoint") sent.push(a);
    else if (a.kind === "toast") toasts.push(typeof a.message === "string" && a.message.startsWith("$state.") ? String(at(a.message.slice(7))) : a.message);
    else if (a.kind === "refresh") refreshed += 1;
  };
  return {
    state, sent, toasts, run, is, refreshes: () => refreshed,
    answer: (ok: boolean, message?: string) => { const a = sent.at(-1)!; if (ok) run(a.onSuccess); else { state.lastError = message ? { message } : undefined; run(a.onError); } },
  };
}
const shown = (nodes: Node[], a: ReturnType<typeof app>): Node[] => nodes.filter((n) => !n.visibleIf || a.is(n.visibleIf as Act));
/** Every way out of a screen that is left in a tree. */
const waysOut = (v: unknown, out: Act[] = []): Act[] => {
  if (Array.isArray(v)) v.forEach((x) => waysOut(x, out));
  else if (v && typeof v === "object") {
    if (["navigate", "navigateBack", "dismiss", "switchTab"].includes(String((v as Act).kind))) out.push(v as Act);
    Object.values(v).forEach((x) => waysOut(x, out));
  }
  return out;
};

beforeEach(() => setTalkStagesForTests(new TalkStages()));
afterEach(() => setTalkStagesForTests(null));

describe("a press", () => {
  const go = () => press("t2", "m1", { path: "/v1/x", body: { a: 1 }, fail: "Couldn't start that." }) as Act;

  it("shows before it is sent, and a second press sends nothing", () => {
    const a = app({ [MARK]: "m1" });
    a.run(go());
    expect(a.state[GO]).toBe("t2@m1");
    a.run(go()); a.run(go());
    expect(a.sent).toHaveLength(1);
    const order = JSON.stringify(go());
    expect(order.indexOf(`"path":"${GO}"`)).toBeLessThan(order.indexOf('"callEndpoint"'));
  });
  it("gives the button back with the server's reason, or its own where there is none", () => {
    const a = app({ [MARK]: "m1" });
    a.run(go()); a.answer(false, "That's today's limit.");
    a.run(go()); a.answer(false);
    expect(a.toasts).toEqual(["That's today's limit.", "Couldn't start that."]);
    expect([a.sent.length, a.state[GO]]).toEqual([2, ""]);
  });
  it("is over once the page comes back changed; asks for the page itself when no news came", () => {
    const came = app({ [MARK]: "m1" });
    came.run(go()); came.state[MARK] = "m2"; came.answer(true);
    expect(came.refreshes()).toBe(0);
    const late = app({ [MARK]: "m1" });
    late.run(go()); late.answer(true);
    expect([late.refreshes(), late.state[GO]]).toEqual([1, ""]);
  });
  it("words typed in a card stay in its box until what they ask for is begun", () => {
    const go = () => press("t2", "m1", { path: "/v1/x", body: {}, begun: { kind: "setState", path: "box", value: "" } as never }) as Act;
    const a = app({ [MARK]: "m1", box: "taller" });
    a.run(go()); a.answer(false);
    expect(a.state.box).toBe("taller");
    a.run(go()); a.answer(true);
    expect(a.state.box).toBe("");
  });
  it("any button that sends something is pressed once: dimmed, 'One moment…', nothing to press", () => {
    const write = { kind: "callEndpoint", method: "POST", path: "/v1/calendar/add", body: {} } as never;
    const two = once([button("Add it", write, { kind: "primary" }), button("Look", { kind: "callEndpoint", method: "GET", path: "/v1/look" } as never, { kind: "primary" })], { turn: "t2", mark: "m1" });
    const a = app({ [MARK]: "m1" });
    const before = shown(two, a);
    expect(before).toHaveLength(2);
    a.run(before[0]!.on!.onPress as Act);
    const after = shown(two, a);
    expect(after).toHaveLength(2);
    expect(after[0]!.on).toBeUndefined();
    expect(JSON.stringify(after[0])).toContain("One moment…");
    a.run(before[0]!.on!.onPress as Act);
    expect(a.sent).toHaveLength(1);
    a.answer(false);
    expect(shown(two, a)[0]!.on, "pressable again").toBeTruthy();
  });
  it("one that only says what is missing is no press", () => {
    const act = { kind: "condition", if: { falsy: "pick" }, then: { kind: "toast", message: "Pick one" }, else: { kind: "callEndpoint", method: "POST", path: "/v1/x", body: {} } } as never;
    const [n] = once([button("Save", act, { kind: "primary" })], { turn: "t2", mark: "m1" });
    const a = app({ [MARK]: "m1" });
    a.run(n!.on!.onPress as Act);
    expect([a.state[GO], a.toasts]).toEqual([undefined, ["Pick one"]]);
  });
});

describe("nothing leaves the chat", () => {
  const here = { turn: "t2", mark: "m1", say: (words: string, bot?: string) => ({ kind: "said", words, bot }) as never };
  const to = (screenId: string, params: Record<string, unknown> = {}) => ({ kind: "navigate", screenId, params }) as never;

  it("a screen opens under its turn; a bot's page is asked for in words; a step's ways back are steps", () => {
    expect(JSON.stringify(stays(to(S.lingoSet, { target: "es" }), here))).toContain(STAGE_PATH);
    expect(stays(to(S.bot, { slug: "cinema" }), here)).toEqual({ kind: "said", words: "Show me what I've made", bot: "cinema" });
    expect(stays(to(S.plan), here)).toMatchObject({ kind: "said", bot: "plan" });
    const inside = { ...here, inside: true };
    expect(JSON.stringify(stays({ kind: "navigateBack" } as never, inside))).toContain('"back":true');
    for (const out of [{ kind: "switchTab", tabId: "activity" }, to(S.bot, { slug: "mail" }), to(S.code), to(S.codeStart, { step: "home" })]) expect(JSON.stringify(stays(out as never, inside))).toContain('"close":true');
  });
  it("the editor by hand keeps its whole screen, and a bot's own page is not a step", () => {
    expect(opensHere(S.cinemaEdit, { id: "e1" })).toBe(true);
    expect(opensHere(S.cinemaEdit, { id: "e1", hand: "1" })).toBe(false);
    expect(opensHere(S.chat, { slug: "oracle", edit: "1" })).toBe(true);
    expect(opensHere(S.chat, { slug: "oracle" })).toBe(false);
    expect(opensHere(S.settings)).toBe(false);
  });

  const SCREENS_HERE: Array<[string, Record<string, unknown>]> = [
    ...[S.lingoWhy, S.lingoAdd, S.lingoDone, S.planCapture, S.planCaptureItem, S.planLink, S.cinemaSubs, S.cinemaDub, S.cinemaWatch, S.media, S.oracleReel, S.travel, S.sitePanel, S.make, S.failed, S.done, S.apps, S.sites, S.newProject]
      .map((s): [string, Record<string, unknown>] => [s, {}]),
    [S.lingoSet, { target: "es" }], [S.meetMeeting, { id: "m1" }], [S.cinemaScene, { id: "s1" }], [S.cinemaEdit, { id: "e1" }], [S.cinemaRecipe, { r: "r1" }], [S.design, { project: "p1" }],
    [S.siteAct, { token: "x" }], [S.siteOrder, { token: "x" }], [S.appConnect, { app: "gcal" }], [S.approve, { id: "a1" }], [S.job, { slug: "shop" }], [S.codeJob, { id: "j1" }],
    [S.mailBrief, { b: "b1" }], [S.mailDns, { b: "b1" }], [S.note, { id: "n1" }], [S.share, { kind: "text", title: "x", text: "y" }], [S.report, { kind: "answer", text: "y" }],
    [S.codeStart, { step: "meet" }], [S.codeStart, { step: "pick" }], [S.codeStart, { step: "read", project: "p1" }],
    [S.chat, { slug: "oracle", edit: "1" }], [S.chat, { slug: "oracle", add: "1", name: "Ravi" }], [S.bot, { slug: "mail", add: "1" }],
  ];
  /** What may still be left in a step: a page with its own long work in it, opened on purpose. */
  const MEANT = new Set<string>([S.cinemaEdit, S.attach, S.codeSafety, S.codePlan, S.noteSlack, S.edit].filter(Boolean));
  it.each(["phone", "desktop"] as const)("every screen that opens here draws here (%s)", async (client) => {
    for (const [screen, params] of SCREENS_HERE) {
      const name = `${screen} ${JSON.stringify(params)}`;
      expect(opensHere(screen, params), name).toBe(true);
      setTalkStagesForTests(new TalkStages());
      const st = talkStages().open(ME, TURN, { screen, params });
      const p = await talk(client);
      const body = p.all.find((n) => n.id === `stage-${st.n}`);
      expect(body, name).toBeTruthy();
      expect(lintTree(p.s.root as Node), name).toEqual([]);
      expect(walk(body!).some((n) => n.type === "Text"), `${name} says something`).toBe(true);
      const frame = p.all.find((n) => n.children?.some((c) => c.id === `stage-on-${st.n}`))!;
      const title = walk(frame.children![0]!).find((n) => n.type === "Text")!.props!.content;
      // The first words on it that are not a button's.
      const still = (n: Node): Node[] => (n.on ? [] : [n, ...(n.children ?? []).flatMap(still)]);
      expect(still(body!).find((n) => n.type === "Text")?.props?.content, `${name} says its name once`).not.toBe(title);
      const starts = JSON.stringify(p.all.find((n) => n.id === `stage-on-${st.n}`)!.on);
      for (const k of Object.keys(TALK_STATE).filter((k) => k !== "stageHold")) expect(starts, `${name} leaves ${k} alone`).not.toContain(`"path":"${k}"`);
      expect(waysOut(body).filter((a) => !(a.kind === "navigate" && MEANT.has(a.screenId))), name).toEqual([]);
    }
  });
  it("a step starts its own state once, when it is first seen", () => {
    const n = stageNode({ turn: "t2", n: 7, screen: S.make, title: "Make a bot", root: { type: "Stack" } as Node, state: { words: "", sent: "mine" }, live: [], deeper: false }, { ...here, keeps: { sent: null } });
    const on = n.children!.find((c) => c.id === "stage-on-7")!.on!.onAppear as Act;
    const a = app({ sent: "theirs" });
    a.run(on);
    expect(a.state).toMatchObject({ words: "", sent: "theirs", stageOn: 7 });
    a.state.words = "keep my stock"; a.run(on);
    expect(a.state.words).toBe("keep my stock");
  });
});

describe("what is open (talkStage.ts)", () => {
  const place = (screen: string) => ({ screen, params: {} });
  it("goes on, goes back, is read again, and closes", () => {
    const t = new TalkStages();
    const one = t.open("u", "t2", place("a"));
    t.open("u", "t2", place("b"));
    expect(t.at("u")).toMatchObject({ screen: "b", before: [{ screen: "a" }] });
    t.open("u", "t2", place("c"), { instead: true });
    expect(t.at("u")).toMatchObject({ screen: "c", before: [{ screen: "a" }] });
    expect(t.again("u")!.n).toBeGreaterThan(one.n);
    expect(t.back("u")).toMatchObject({ screen: "a", before: [] });
    expect(t.back("u")).toBeNull();
    expect(t.at("u")).toBeNull();
  });
  it("is one thing, of one person, under one turn, for half a day", () => {
    let now = 1;
    const t = new TalkStages(() => now);
    t.open("u", "t2", place("a")); t.open("u", "t4", place("b"));
    expect(t.at("u")).toMatchObject({ turn: "t4", before: [] });
    expect(t.at("v")).toBeNull();
    now += STAGE_IDLE_MS + 1;
    expect(t.at("u")).toBeNull();
  });
  it("holds the thread's first turn while something is open, so nothing in it is moved", () => {
    const t = new TalkStages(), ids = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `t${i}` }));
    expect(t.firstTurn("u", ids(50), 40)).toBe(40);
    t.open("u", "t49", place("a"));
    expect(t.firstTurn("u", ids(50), 40)).toBe(40);
    expect(t.firstTurn("u", ids(54), 40)).toBe(44);
    t.close("u");
    expect(t.firstTurn("u", ids(54), 40)).toBe(40);
  });
  it("a step that could not be read is read again when they pull", async () => {
    talkStages().open(ME, TURN, { screen: S.cinemaSubs, params: {} });
    await talk("phone");
    expect(talkStages().at(ME)!.made).toBeUndefined();
  });
  it("a step with no news of its own is not read again under the person; one read again on purpose is", async () => {
    let n = 0;
    const api = { "GET /v1/botsapp/talk?limit=40&window=1": { session: null, people: [], commands: [], turns: turns(), makes: {} } };
    const deps = { ...fakeDeps({ api }), api: async (m: string, p: string) => { if (p.startsWith("/v1/botsapp/talk?")) return api["GET /v1/botsapp/talk?limit=40&window=1"]; n += 1; throw Object.assign(new Error("none"), { status: 404 }); } } as never;
    const draw = () => buildBotsScreen({ screenId: S.talk, client: "phone", params: {}, tzOffsetMinutes: IST, user: { id: ME, name: "A" }, can: { has: () => true } as unknown as Set<string>, desk: { pages: false, notes: true } }, deps);
    await draw(); const bare = n;
    talkStages().open(ME, TURN, { screen: S.lingoSet, params: { target: "es" } });
    n = 0; await draw(); const first = n;
    n = 0; await draw(); const second = n;
    n = 0; talkStages().again(ME); await draw(); const again = n;
    expect(first).toBeGreaterThan(bare);
    expect([second, again]).toEqual([bare, first]);
  });
});

describe("the two routes", () => {
  const CARD = { k: "make", kind: "scene", concept: "a brass desk lamp", seconds: 10, aspect: "1:1" } as const;
  async function server(o: { card?: Record<string, unknown>; fail?: { status: number; body: object }; slow?: boolean } = {}) {
    const turn: Record<string, any> = { id: TURN, role: "bot", opens: [cardLink({ ...CARD, ...o.card } as never, "x")], did: {} };
    const asked: Array<{ url: string; body: any }> = [];
    let id = 0;
    const scene: Record<string, unknown> = { status: "working", creation: "c1", ask: "a brass desk lamp" };
    const a = Fastify();
    const door = (url: string, answer: () => object) => a.post(url, async (req, reply) => {
      asked.push({ url, body: req.body });
      if (o.slow) await new Promise((r) => setTimeout(r, 30));
      return o.fail ? reply.code(o.fail.status).send(o.fail.body) : reply.code(202).send(answer());
    });
    door("/v1/cinema/pictures", () => ({ id: `pic_${(id += 1)}` }));
    door("/v1/cinema/scenes", () => ({ id: `scn_${(id += 1)}` }));
    door("/v1/cinema/films", () => ({ film: { id: `f${(id += 1)}` } }));
    a.get("/v1/cinema/scenes/:id", async () => scene);
    const chat = {
      botTurn: async (u: string, slug: string, t: string) => (u === ME && slug === TALK_SLUG && t === TURN ? turn : null),
      setMake: async (_u: string, _s: string, _t: string, make: string) => { turn.did = { ...turn.did, make }; return true; },
    };
    registerTalkRoutes(a, { rateLimit: { rateLimit: { max: 1000, timeWindow: 1000 } }, bots: {} } as never, { chat } as never);
    await a.ready();
    const post = async (url: string, payload: object, who = ME) => { const r = await a.inject({ method: "POST", url, payload, headers: { authorization: `Bearer ${who}` } }); return { status: r.statusCode, body: r.json() as any }; };
    return { turn, asked, scene, make: (b: object, who?: string) => post("/v1/botsapp/talk/make", { turn: TURN, ...b }, who), stage: (b: object, who?: string) => post(STAGE_PATH, b, who) };
  }

  it("3D starts with its picture, and is built from that picture, all on the one turn", async () => {
    const s = await server();
    expect((await s.make({ do: "start" })).body.make).toBe("idea:pic_1");
    expect(s.asked).toEqual([{ url: "/v1/cinema/pictures", body: { words: "a brass desk lamp", aspect: "1:1", for3d: true, later: true } }]);
    expect((await s.make({ do: "another" })).body.make).toBe("idea:pic_2");
    expect((await s.make({ do: "build" })).body.make).toBe("scene:scn_3");
    expect(s.asked.at(-1)).toEqual({ url: "/v1/cinema/scenes", body: { picture: "pic_2" } });
    // Still being built: a change waits for it.
    await s.make({ do: "change", words: "taller" });
    expect(s.asked).toHaveLength(3);
    s.scene.status = "done";
    expect((await s.make({ do: "change", words: "taller" })).body.make).toBe("scene:scn_4");
    expect(s.asked.at(-1)!.body).toEqual({ creation: "c1", ask: "a brass desk lamp\n\nChange: taller" });
  });
  it("pressed many times, one thing is begun", async () => {
    const s = await server({ slow: true });
    const all = await Promise.all([s.make({ do: "start" }), s.make({ do: "start" }), s.make({ do: "start" })]);
    expect(all.map((r) => r.status)).toEqual([200, 200, 200]);
    await s.make({ do: "start" });
    expect(s.asked).toHaveLength(1);
  });
  it("a film's card starts the film", async () => {
    const s = await server({ card: { kind: "film", seconds: 20, aspect: "9:16" } });
    expect((await s.make({ do: "start" })).body.make).toBe("film:f1");
    expect(s.asked[0]).toEqual({ url: "/v1/cinema/films", body: { idea: "a brass desk lamp", length: 20, aspect: "9:16" } });
  });
  it("a refusal comes through as it was said, and the card is still there to press", async () => {
    const s = await server({ fail: { status: 429, body: { code: "limit", message: "That's all for today." } } });
    expect(await s.make({ do: "start" })).toEqual({ status: 429, body: { code: "limit", message: "That's all for today." } });
    expect(s.turn.did.make).toBeUndefined();
  });
  it("someone else's turn, or a thing that is not there to do, is refused", async () => {
    const s = await server();
    expect((await s.make({ do: "start" }, "someone")).status).toBe(404);
    expect((await s.make({ do: "build" })).status).toBe(409);
    expect(s.asked).toEqual([]);
  });
  it("opens the screens that open here, for the one who asked, and no others", async () => {
    const s = await server();
    expect((await s.stage({ turn: TURN, screen: S.planLink, params: {} })).body).toEqual({ open: true });
    expect(talkStages().at(ME)).toMatchObject({ turn: TURN, screen: S.planLink });
    expect(talkStages().at("someone")).toBeNull();
    for (const bad of [{ turn: TURN, screen: S.settings }, { turn: TURN, screen: S.cinemaEdit, params: { hand: "1" } }, { turn: "../x", screen: S.planLink }, { turn: TURN, screen: S.planLink, params: { x: "y".repeat(50_000) } }]) expect((await s.stage(bad)).status).toBe(400);
    expect((await s.stage({ back: true })).body).toEqual({ open: false });
    expect(talkStages().at(ME)).toBeNull();
  });
});

describe("the 3D card in the thread", () => {
  const card = cardLink({ k: "make", kind: "scene", concept: "a brass desk lamp", seconds: 10, aspect: "1:1" }, "x");
  it.each(["phone", "desktop"] as const)("offers the picture first, starts where it is, and says so at the press (%s)", async (client) => {
    const p = await talk(client, { bot: { opens: [card] } });
    expect(lintTree(p.s.root as Node)).toEqual([]);
    const press1 = p.all.find((n) => n.on?.onPress && JSON.stringify(n.on.onPress).includes("/v1/botsapp/talk/make"));
    expect(press1, "a press that stays").toBeTruthy();
    const a = app({ ...(p.s.state as object) });
    a.run(press1!.on!.onPress as Act); a.run(press1!.on!.onPress as Act);
    expect(a.sent.map((x) => x.body)).toEqual([{ turn: TURN, do: "start" }]);
    expect(String(a.state[GO])).toContain("@");
    expect(waysOut(press1)).toEqual([]);
  });
});
