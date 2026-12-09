/**
 * TALK BY VOICE (docs/talk-door.md, "Speaking to Talk").
 *
 *   what the voice says and what the screen shows (botsBots/talkSpoken.ts): marks, links, addresses, emoji, lists, code, the cap
 *   the door (routes/bots/botsTalk.ts): spoken, shown and more only for mode "voice"; a typed message's answer is as it was
 *   talking by voice inside Talk (experience/bots/screens/bots/talkVoice.ts, placed by talkDoor.ts): who gets it, the voice key,
 *     the state and the actions it adds, the strip, the turn loop, and that a send, a starter chip or a tap on the thread lands
 *     exactly as before with no conversation on and keeps the conversation while one is. The live conversation itself is
 *     tests/talk-live.test.ts
 *   the mic key and the voice key in Talk's box and a bot's chat (talkDoor.ts bar, parts.ts chatBar): who gets them, and that
 *     everyone else gets exactly the tree they had, byte for byte
 *   the mic card (media.ts micAsk) and the conversation's own: a tap reads the permission first, and only a card's Continue asks
 *   a send that fails puts the words back where the field reads them (askMoment.ts failed)
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import Fastify from "fastify";
import type { Node } from "../../shared/types/sdui.js";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
  process.env.MEDIA_INGEST = "true";
});

vi.mock("../src/auth/supabase.js", async (orig) => {
  const real = await orig<typeof import("../src/auth/supabase.js")>();
  return {
    ...real,
    resolveUser: async (h: string | undefined) => {
      const id = h?.replace(/^Bearer\s+/i, "").trim();
      return id ? { id, email: "aanya@example.in" } : null;
    },
  };
});

const { spokenOf, shownOf, capAtSentence, moreOf, SPOKEN_MAX, ON_SCREEN } = await import("../src/botsBots/talkSpoken.js");
const { registerTalkRoutes } = await import("../src/routes/bots/botsTalk.js");
const { registerBotsShellRoutes } = await import("../src/routes/bots/botsShell.js");
const { botsAreaParts, resetAreaTablesForTests } = await import("../src/botsBots/index.js");
const { MemoryEventStore } = await import("../src/shell/events.js");
const { buildBotsScreen } = await import("../src/experience/bots/index.js");
const { fakeDeps, IST, ctxFor, sampleLive } = await import("../src/experience/bots/fixtures.js");
const { SCREENS } = await import("../src/experience/bots/ids.js");
const { TALK_API, TALK_EMPTY_API } = await import("../scripts/bots-render/samples/talk.js");
const { lintTree } = await import("../src/experience/bots/lint.js");
const { chatBar } = await import("../src/experience/bots/screens/bots/parts.js");
const { quietTaps, talkHears, TALK_REFRESH, VOICE, voiceOn, voiceOff } = await import("../src/experience/bots/screens/bots/talkVoice.js");
const { BOTS_SCREENS } = await import("../src/experience/bots/index.js");
const { C } = await import("../src/experience/bots/palette.js");

type Any = Record<string, unknown>;
const isObj = (v: unknown): v is Any => !!v && typeof v === "object" && !Array.isArray(v);

/** Every node of a tree. */
function nodes(n: Node, out: Node[] = []): Node[] {
  out.push(n);
  for (const c of n.children ?? []) nodes(c, out);
  return out;
}
/** Every action object, however deep. */
function specs(x: unknown, out: Any[] = []): Any[] {
  if (Array.isArray(x)) { for (const v of x) specs(v, out); return out; }
  if (!isObj(x)) return out;
  if (typeof x.kind === "string") out.push(x);
  for (const v of Object.values(x)) specs(v, out);
  return out;
}
const label = (n: Node): string => String((n.props as Any | undefined)?.accessibilityLabel ?? "");
const byLabel = (root: Node, l: string): Node[] => nodes(root).filter((n) => label(n) === l);

const MIC = "Speak, and it is written in the box";
const TALK_KEY = "Talk by voice";

// ===================================================================== 1. what is said, and what is shown

describe("what the voice says (spokenOf)", () => {
  it("takes the marks off and keeps the words", () => {
    expect(spokenOf("**Leave by 10:20.** It's _about_ 25 minutes.")).toBe("Leave by 10:20. It's about 25 minutes.");
    expect(spokenOf("## Tomorrow\nThree things.")).toBe("Tomorrow. Three things.");
    expect(spokenOf("> A quote, said plainly.")).toBe("A quote, said plainly.");
    expect(spokenOf("Run `npm test` first.")).toBe("Run npm test first.");
  });

  it("says a link by its words, and an address not at all", () => {
    expect(spokenOf("Read [the guide](https://x.com/guide) first.")).toBe("Read the guide first.");
    expect(spokenOf("Book it on https://x.com today.")).toBe("Book it today.");
    expect(spokenOf("Read the guide at www.x.com for more.")).toBe("Read the guide for more.");
    expect(spokenOf("Done. More here: <https://a.b/c> Thanks!")).toBe("Done. Thanks!");
    expect(spokenOf("![a chart](https://x.com/c.png) That's the week.")).toBe("That's the week.");
    expect(spokenOf("Booked.")).not.toMatch(/https?:|www\./);
  });

  it('never leaves a stub where an address was: "See https://…" is not said as "See."', () => {
    expect(spokenOf("Hi. See https://x.com")).toBe("Hi.");
    expect(spokenOf("I found it. Check out https://x.com/a. Want me to book?")).toBe("I found it. Want me to book?");
    // Nothing else left to say: the voice says where it is, never nothing.
    expect(spokenOf("See https://x.com")).toBe(ON_SCREEN);
    expect(spokenOf("https://x.com")).toBe(ON_SCREEN);
  });

  it("drops emoji, and their skin tones and joiners", () => {
    expect(spokenOf("Done 🎉 See you at 9 👍🏽.")).toBe("Done See you at 9.");
    expect(spokenOf("👨‍👩‍👧 Family dinner at 8.")).toBe("Family dinner at 8.");
  });

  it("says a list's items as sentences, so the voice pauses between them", () => {
    expect(spokenOf("Tomorrow:\n- Gym at 7\n- Call Mom\n1. Pay rent")).toBe("Tomorrow: Gym at 7. Call Mom. Pay rent.");
  });

  it("skips a code block, and says where it is when the answer was only code", () => {
    expect(spokenOf("Here it is:\n```ts\nconst a = 1;\n```\nThat's all.")).toBe("Here it is: That's all.");
    expect(spokenOf("```\nrm -rf build\n```")).toBe(ON_SCREEN);
  });

  it("stops at about a minute, on a sentence", () => {
    const long = Array.from({ length: 60 }, (_, i) => `Sentence number ${i + 1} is here.`).join(" ");
    const s = spokenOf(long);
    expect(s.length).toBeLessThanOrEqual(SPOKEN_MAX);
    expect(s).toMatch(/\.$/);
    expect(long.startsWith(s)).toBe(true);
    // No sentence end in reach: a cut at a word, with a stop.
    const run = capAtSentence(`${"word ".repeat(300)}end`, 50);
    expect(run.length).toBeLessThanOrEqual(51);
    expect(run).toMatch(/^word( word)*\.$/);
    // Short enough: as it is.
    expect(capAtSentence("Short.", 50)).toBe("Short.");
  });

  it("has nothing to say of nothing", () => {
    expect(spokenOf("")).toBe("");
    expect(spokenOf("   \n  ")).toBe("");
    expect(spokenOf(undefined as unknown as string)).toBe("");
  });
});

describe("what the screen shows (shownOf)", () => {
  it("keeps the lines and the words, without the marks", () => {
    expect(shownOf("**Tomorrow**\n- Gym at 7\n- [Call Mom](tel:1)\n\n\n\nDone.")).toBe("Tomorrow\n• Gym at 7\n• Call Mom\n\nDone.");
    // An address the person can read is kept on screen.
    expect(shownOf("Book on https://x.com")).toBe("Book on https://x.com");
    // A code block keeps its lines; only the fences go.
    expect(shownOf("```ts\nconst a = 1;\n```")).toBe("const a = 1;");
  });
});

describe("what a voice screen cannot draw (moreOf)", () => {
  it("reads the last bot turn only", () => {
    expect(moreOf([{ role: "me" }, { role: "bot" }])).toBe(false);
    expect(moreOf([{ role: "bot", show: { blocks: [] } }])).toBe(true);
    expect(moreOf([{ role: "bot", approvals: [{}] }])).toBe(true);
    expect(moreOf([{ role: "bot", did: { job: "j1" } }])).toBe(true);
    expect(moreOf([{ role: "bot", did: { job: null } }])).toBe(false);
    expect(moreOf([{ role: "bot", show: {} }, { role: "bot" }])).toBe(false);
    expect(moreOf(undefined)).toBe(false);
  });
});

// ===================================================================== 2. the door

describe("the Talk door, by voice", () => {
  beforeEach(() => resetAreaTablesForTests());
  const RL = { rateLimit: { max: 1000, timeWindow: 60_000 } };
  const NONE = { code: null, jobs: null, connectors: null, media: null, artifacts: null };
  const who = { authorization: "Bearer u-aanya" };
  const MINE = [{ slug: "talk", name: "Talk" }, { slug: "plan", name: "Nudj" }];
  const TEXT = "**Leave by 10:20.** Book it on https://x.com today 🎉";

  function served(show = false) {
    const app = Fastify();
    const asked: Any[] = [];
    app.post("/v1/ask", async (req, reply) => {
      asked.push(req.body as Any);
      return reply.code(200).send({
        result: { text: TEXT, paise: 4 },
        bot: { slug: "plan", name: "Nudj", colour: "ochre", builtin: true },
        answer: { ...(show ? { show: { blocks: [{ type: "text", style: "body", text: "Leave by 10:20" }] } } : {}), opens: [], approvals: [] },
      });
    });
    const bots = { list: async () => MINE.map((b) => ({ ...b, colour: "ochre" })) } as never;
    registerBotsShellRoutes(app, { rateLimit: RL, ...NONE, bots } as never, { events: new MemoryEventStore() });
    let clock = Date.UTC(2026, 11, 9, 9, 0, 0);
    const parts = botsAreaParts({ bots, connectors: null, now: () => (clock += 1000) });
    const threads = { contacts: async () => ({ people: [] }) } as never;
    registerTalkRoutes(app, { rateLimit: RL, ...NONE, bots }, { chat: parts.chat, sessions: parts.sessions, threads });
    const say = (payload: Any) => app.inject({ method: "POST", url: "/v1/botsapp/talk", headers: who, payload });
    const read = () => app.inject({ method: "GET", url: "/v1/botsapp/talk?limit=40", headers: who });
    const mark = (payload: Any) => app.inject({ method: "POST", url: "/v1/botsapp/talk", headers: { ...who, "x-talk-live": "ask" }, payload });
    return { say, read, asked, mark };
  }

  it('adds spoken, shown and more for mode "voice", and keeps the answer itself as it was', async () => {
    const t = served(true);
    const r = await t.say({ message: "when do I leave?", mode: "voice" });
    expect(r.statusCode).toBe(200);
    const j = r.json() as Any;
    expect(j.spoken).toBe("Leave by 10:20. Book it today.");
    expect(j.shown).toBe("Leave by 10:20. Book it on https://x.com today 🎉");
    expect(j.more).toBe(true);
    // The answer the chat keeps is the one written for the chat.
    expect((j.shell as Any).text).toBe(TEXT);
    const turns = (await t.read()).json().turns as Array<{ text: string }>;
    expect(turns.map((x) => x.text)).toEqual(["when do I leave?", TEXT]);
    // The door was asked the same way a typed message asks it.
    expect(t.asked[0]).toMatchObject({ message: "when do I leave?" });
  });

  it("an answer with nothing only the chat can draw is not more", async () => {
    const j = (await served(false).say({ message: "when do I leave?", mode: "voice" })).json() as Any;
    expect(j.more).toBe(false);
  });

  it("a message typed while a live conversation is on is told to it, with its answer; never an ask of that conversation's own", async () => {
    const { setTalkLive } = await import("../src/botsBots/talkLive.js");
    const told: unknown[][] = [];
    setTalkLive({ told: (...a: unknown[]) => { told.push(a); return true; } } as never);
    try {
      const t = served(false);
      const r = await t.say({ message: "when do I leave?" });
      expect(r.statusCode).toBe(200);
      expect(told).toEqual([["u-aanya", "", "when do I leave?", "Leave by 10:20. Book it today."]]);
      // The answer itself is untouched by it.
      expect(Object.keys(r.json() as Any).sort()).toEqual(["session", "shell", "turns"]);
      // The live conversation's own ask carries the mark, and is not told back to it.
      told.length = 0;
      expect((await t.mark({ message: "what's on tomorrow?", mode: "voice" })).statusCode).toBe(200);
      expect(told).toEqual([]);
    } finally {
      setTalkLive(null);
    }
  });

  it('a typed message (mode "text", or none) gets exactly the answer it got before', async () => {
    for (const mode of ["text", undefined]) {
      const t = served(true);
      const j = (await t.say({ message: "when do I leave?", ...(mode ? { mode } : {}) })).json() as Any;
      expect(j).not.toHaveProperty("spoken");
      expect(j).not.toHaveProperty("shown");
      expect(j).not.toHaveProperty("more");
      expect(Object.keys(j).sort()).toEqual(["session", "shell", "turns"]);
    }
  });
});

// ===================================================================== 3. talking by voice, inside Talk

const PHONE_ALL = { has: () => true } as unknown as Set<string>;
const OFF = ["VoiceRecord", "BotCall", "VoiceLive"];
const without = (gone: string[]) => ({ has: (c: string) => !gone.includes(c) }) as unknown as Set<string>;
/** A phone with everything the turn loop needs and no VoiceRealtime: the conversation turn by turn. */
const VOICE_CAN = without(["VoiceRealtime"]);

async function talk(client: "phone" | "desktop", can: Set<string>, api: Record<string, unknown> = TALK_EMPTY_API as Record<string, unknown>) {
  return buildBotsScreen({
    screenId: SCREENS.talk, client, params: {}, tzOffsetMinutes: IST, user: { id: "u-aanya", name: "Aanya" },
    can, desk: { pages: client === "desktop", notes: true }, ...(client === "phone" ? { platform: "ios" as const } : {}),
  }, fakeDeps({ api }));
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
/** The node a node sits in, and the path down to it. */
function pathTo(root: Node, hit: (n: Node) => boolean, up: Node[] = []): Node[] | null {
  if (hit(root)) return [...up, root];
  for (const c of root.children ?? []) { const p = pathTo(c, hit, [...up, root]); if (p) return p; }
  return null;
}
/** The typed send: the POST to Talk's door with mode "text" that the box sends (not a starter chip's). */
const typedSends = (x: unknown): Any[] => specs(x).filter((a) => a.kind === "callEndpoint" && a.path === "/v1/botsapp/talk" && (a.body as Any | undefined)?.mode === "text");
/** What was sent, as the moment above the box keeps it (askMoment.ts). */
const SENT = "sent";
const NEWEST = (TALK_API["GET /v1/botsapp/talk?limit=40"] as { turns: Array<{ id: string }> }).turns.at(-1)!.id;

describe("talking by voice, inside Talk: who gets it", () => {
  it("a phone that listens and talks back gets the voice key, the state under v and the turn loop; no live call without VoiceRealtime", async () => {
    const s = await talk("phone", VOICE_CAN);
    expect(byLabel(s.root!, TALK_KEY)).toHaveLength(1);
    expect((s.state as Any)[VOICE]).toMatchObject({ phase: "off", card: false, blocked: false, at: "none", wait: "" });
    const a = s.actions as Record<string, Any>;
    expect(specs(a.vListen).some((x) => x.kind === "voiceLive")).toBe(true);
    expect(specs(a).some((x) => x.kind === "voiceCall" || x.kind === "voiceCallSet")).toBe(false);
    expect((s.state as Any)[VOICE]).not.toHaveProperty("mode");
    expect(lintTree(s.root!)).toEqual([]);
  });

  it("no key, no state, no actions: the window, a phone missing a piece, and a thread that could not be read", async () => {
    const cases = [
      await talk("desktop", PHONE_ALL),
      await talk("phone", without(["BotCall"])),
      await talk("phone", without(["VoiceLive"])),
      await talk("phone", without(["LiveWords"])),
      await talk("phone", PHONE_ALL, {}),
    ];
    for (const s of cases) {
      expect(byLabel(s.root!, TALK_KEY)).toHaveLength(0);
      expect(JSON.stringify(s)).not.toContain(TALK_KEY);
      expect(s.state as Any).not.toHaveProperty(VOICE);
      expect(s).not.toHaveProperty("actions");
      expect(JSON.stringify(s)).not.toContain('"v.phase"');
    }
  });

  it("the voice key: a bold white soundwave on an ink circle, the size of the box's keys, and it taps vTap", async () => {
    const s = await talk("phone", VOICE_CAN);
    const key = byLabel(s.root!, TALK_KEY)[0]!;
    expect((key.on as Any).onPress).toBe("vTap");
    expect(key.style).toMatchObject({ width: 36, height: 36, borderRadius: 18, backgroundColor: C.ink });
    const wave = nodes(key).find((n) => n.type === "SVG")!;
    const lines = (wave.props as Any).shapes as Any[];
    expect(lines).toHaveLength(5);
    for (const l of lines) expect(l).toMatchObject({ stroke: C.paper, strokeWidth: 3, linecap: "round" });
    // The plain box (40) gets a key its own size.
    const plain = byLabel((await talk("phone", without(["VoiceRealtime", "MentionField"]))).root!, TALK_KEY)[0]!;
    expect(plain.style).toMatchObject({ width: 40, height: 40, borderRadius: 20 });
  });

  it("every piece of its state is under v, every action it adds starts with v, and every name it hangs off is one it has", async () => {
    const on = await talk("phone", VOICE_CAN);
    const off = await talk("phone", without(OFF));
    const added = Object.keys(on.state as Any).filter((k) => !(k in (off.state as Any)));
    expect(added).toEqual([VOICE]);
    for (const k of Object.keys(off.state as Any)) expect((on.state as Any)[k], k).toEqual((off.state as Any)[k]);
    const names = Object.keys(on.actions as Any);
    expect(names.length).toBeGreaterThan(5);
    for (const k of names) expect(k).toMatch(/^v[A-Z]/);
    // Every path it writes is under v, but for the mic key's card, which the voice key closes as it opens.
    const writes = specs([on.actions, on.root]).filter((a) => a.kind === "setState" && String(a.path).startsWith("v"));
    for (const w of writes) expect(String(w.path)).toMatch(/^v\./);
    const outside = specs(on.actions).filter((a) => (a.kind === "setState" || a.kind === "clearState") && !String(a.path).startsWith("v."));
    expect(outside.map((a) => a.path)).toEqual(["micAsk"]);
    // Every name a handler hangs off, in its actions or in what it draws, is one of the screen's actions.
    const refs: string[] = [];
    const visit = (x: unknown, key = ""): void => {
      if (typeof x === "string" && /^v[A-Z]/.test(x) && (/^on[A-Z]/.test(key) || key === "then" || key === "else")) refs.push(x);
      else if (Array.isArray(x)) for (const v of x) visit(v, key === "actions" ? "then" : key);
      else if (isObj(x)) for (const [k, v] of Object.entries(x)) visit(v, k);
    };
    visit(on);
    expect(refs.length).toBeGreaterThan(5);
    for (const r of refs) expect(names, `"${r}" is named and not defined`).toContain(r);
  });
});

describe("talking by voice, inside Talk: the turn loop", () => {
  const actions = async () => (await talk("phone", VOICE_CAN)).actions as Record<string, Any>;

  it("listens once, hands free, into v.heard, and the words heard are sent to Talk's door with mode voice", async () => {
    const a = await actions();
    expect(specs(a.vListen).find((x) => x.kind === "voiceLive")).toMatchObject({ mode: "once", statePath: "v.listen", into: "v.heard", duplex: true, onHeard: "vReply" });
    const call = specs(a.vReply).find((x) => x.kind === "callEndpoint")!;
    expect(call).toMatchObject({ method: "POST", path: "/v1/botsapp/talk", assignTo: "v.turn", onSuccess: "vSpoke" });
    expect(call.body).toMatchObject({ message: "$state.v.asked", mode: "voice", device: "phone" });
    expect(call.body).not.toHaveProperty("in");
  });

  it("says v.turn.spoken out loud only while it is still waited for, and listens again when it is done", async () => {
    const a = await actions();
    expect(a.vSpoke).toMatchObject({ kind: "condition", if: { eq: ["v.phase", "thinking"] } });
    expect(specs(a.vSpoke).find((x) => x.kind === "speak")).toMatchObject({ text: "$state.v.turn.spoken", loud: true, onDone: "vAfter" });
    expect(a.vAfter).toMatchObject({ kind: "condition", if: { eq: ["v.phase", "speaking"] } });
    expect(JSON.stringify(a.vAfter)).toContain('"onGranted":"vListen"');
  });

  it("pause stops what is heard and said; End does too, and the strip goes; neither leaves Talk or refreshes it", async () => {
    const a = await actions();
    expect(specs(a.vPress).map((x) => x.kind)).toEqual(expect.arrayContaining(["voiceStop", "stopMedia"]));
    const end = specs(a.vEnd);
    expect(end.map((x) => x.kind)).toEqual(expect.arrayContaining(["voiceStop", "stopMedia"]));
    expect(end.some((x) => x.kind === "setState" && x.path === "v.phase" && x.value === "off")).toBe(true);
    for (const k of ["navigateBack", "navigate", "refresh"]) expect(specs(a).some((x) => x.kind === k), k).toBe(false);
    // Nothing starts by itself.
    expect(JSON.stringify(await talk("phone", VOICE_CAN))).not.toContain('"onAppear":{"kind":"checkPermission"');
  });

  it("with a bot chosen on Talk, the same chat with that bot", async () => {
    const api = { ...TALK_EMPTY_API, "GET /v1/botsapp/talk?limit=40&in=plan": { ...(TALK_EMPTY_API["GET /v1/botsapp/talk?limit=40"] as Any), in: { slug: "plan", name: "Nudj" } } };
    const s = await buildBotsScreen({
      screenId: SCREENS.talk, client: "phone", params: { in: "plan" }, tzOffsetMinutes: IST, user: { id: "u-aanya", name: "Aanya" },
      can: VOICE_CAN, desk: { pages: false, notes: true }, platform: "ios",
    }, fakeDeps({ api: api as Record<string, unknown> }));
    const call = specs((s.actions as Any).vReply).find((x) => x.kind === "callEndpoint")!;
    expect(call.body).toMatchObject({ in: "plan", mode: "voice" });
    expect(JSON.stringify(s.root)).toContain("End the conversation with Nudj");
  });
});

describe("talking by voice, inside Talk: the conversation's microphone card", () => {
  it("the voice key reads the permission first; allowed, it listens; not yet, its card opens; only the card's Continue asks", async () => {
    const s = await talk("phone", VOICE_CAN);
    const a = s.actions as Record<string, Any>;
    expect(a.vTap).toMatchObject({ kind: "condition", if: { truthy: "v.card" }, then: { kind: "setState", path: "v.card", value: false } });
    const read = specs(a.vTap.else).find((x) => x.kind === "checkPermission")!;
    expect(read).toMatchObject({ permission: "microphone", onGranted: "vListen" });
    expect(JSON.stringify(read.onDenied)).toContain('"path":"v.card","value":true');
    // It closes the mic key's card as it goes, so the two cards never stand together.
    expect(JSON.stringify(a.vTap.else)).toContain('"path":"micAsk","value":false');
    expect(specs(a.vTap).some((x) => x.kind === "requestPermission")).toBe(false);
    // The conversation's one ask is vAskMic, primed, and only the card's Continue names it.
    const asks = specs(a).filter((x) => x.kind === "requestPermission");
    expect(asks).toHaveLength(1);
    expect(a.vAskMic).toMatchObject({ kind: "requestPermission", permission: "microphone", primed: true, onGranted: "vListen" });
    const cardNode = nodes(s.root!).find((n) => same(n.visibleIf, { truthy: "v.card" }))!;
    expect(JSON.stringify(cardNode)).toMatch(/uses the microphone to talk with you out loud/);
    const taps = nodes(cardNode).map((n) => (n.on as Any | undefined)?.onPress).filter(Boolean);
    expect(taps).toContain("vAskMic");
    expect(nodes(s.root!).filter((n) => (n.on as Any | undefined)?.onPress === "vAskMic")).toHaveLength(1);
  });
});

describe("talking by voice, inside Talk: what shows when", () => {
  it("the strip shows only while a conversation is on, with pause and End; the mic and voice keys only while it is off", async () => {
    const s = await talk("phone", PHONE_ALL);
    const foot = s.root!;
    const strips = nodes(foot).filter((n) => same(n.visibleIf, voiceOn));
    expect(strips).toHaveLength(1);
    expect(JSON.stringify(strips[0])).toContain('"onPress":"vEnd"');
    expect(JSON.stringify(strips[0])).toContain('"onPress":"vPress"');
    expect(voiceOn).toEqual({ in: ["v.phase", ["connecting", "listening", "thinking", "speaking", "idle", "ended"]] });
    // Both keys sit inside one holder that shows only while no conversation is on.
    for (const l of [TALK_KEY, MIC]) {
      const up = pathTo(foot, (n) => label(n) === l)!;
      expect(up, l).toBeTruthy();
      expect(up.some((n) => same(n.visibleIf, voiceOff)), l).toBe(true);
    }
    // The box itself is always there: typing goes on while talking.
    const field = nodes(foot).find((n) => n.type === "MentionField")!;
    expect(pathTo(foot, (n) => n === field)!.some((n) => same(n.visibleIf, voiceOn) || same(n.visibleIf, voiceOff))).toBe(false);
  });

  it("a typed answer that lands while talking stays drawn until the thread has it: the moment's shown condition", async () => {
    for (const [api, newest] of [[TALK_API, NEWEST], [TALK_EMPTY_API, "none"]] as Array<[Record<string, unknown>, string]>) {
      const s = await talk("phone", VOICE_CAN, api);
      expect(((s.state as Any)[VOICE] as Any).at).toBe(newest);
      const shown = { any: [{ falsy: "v.wait" }, { eq: ["v.wait", newest] }] };
      const foot = s.root!;
      expect(nodes(foot).filter((n) => same(n.visibleIf, { all: [{ truthy: SENT }, shown] }))).toHaveLength(1);
      // And without a conversation's pieces, the bubble's condition is what it always was.
      const off = (await talk("phone", without(OFF), api)).root!;
      expect(nodes(off).filter((n) => same(n.visibleIf, { truthy: SENT }))).toHaveLength(1);
    }
  });
});

describe("talking by voice, inside Talk: sends and taps keep the conversation", () => {
  it("the typed send: today's exact sequence with no conversation on; while one is on, no refresh, and wait takes at", async () => {
    for (const can of [VOICE_CAN, without(["VoiceRealtime", "MentionField"])]) {
      const on = typedSends(await talk("phone", can, TALK_API as Record<string, unknown>));
      const off = typedSends(await talk("phone", without([...OFF, ...(can.has("MentionField") ? [] : ["MentionField"])]), TALK_API as Record<string, unknown>));
      expect(on.length).toBeGreaterThan(0);
      expect(on.length).toBe(off.length);
      on.forEach((call, i) => {
        const was = off[i]!;
        expect(call.onSuccess).toMatchObject({ kind: "condition", if: voiceOn });
        expect((call.onSuccess as Any).else).toEqual(was.onSuccess);
        expect(JSON.stringify(was.onSuccess)).toContain('{"kind":"refresh"}');
        const then = (call.onSuccess as Any).then;
        expect(specs(then).some((x) => x.kind === "refresh")).toBe(false);
        expect(specs(then)).toEqual(expect.arrayContaining([
          expect.objectContaining({ kind: "setState", path: "asking", value: false }),
          expect.objectContaining({ kind: "setState", path: "v.wait", value: "$state.v.at" }),
        ]));
        expect(call.onError).toEqual(was.onError);
        expect({ ...call, onSuccess: null }).toEqual({ ...was, onSuccess: null });
      });
    }
  });

  it("a starter chip: the same, and it clears wait first", async () => {
    const chips = async (can: Set<string>) => nodes((await talk("phone", can)).root!)
      .filter((n) => JSON.stringify((n.on as Any | undefined)?.onPress ?? null).includes('"path":"fixed"')).map((n) => (n.on as Any).onPress as Any);
    const on = await chips(VOICE_CAN);
    const off = await chips(without(OFF));
    expect(on.length).toBeGreaterThan(1);
    expect(on.length).toBe(off.length);
    on.forEach((tap, i) => {
      const call = specs(tap).find((x) => x.kind === "callEndpoint")!;
      const was = specs(off[i]).find((x) => x.kind === "callEndpoint")!;
      expect((call.onSuccess as Any).else).toEqual(was.onSuccess);
      expect(specs((call.onSuccess as Any).then).some((x) => x.kind === "refresh")).toBe(false);
      expect(JSON.stringify(tap)).toContain('{"kind":"setState","path":"v.wait","value":""}');
    });
  });

  it("the thread's taps: a write Talk hears refreshes only with no conversation on; one it does not hear keeps its refresh", () => {
    const write = (path: string, method = "POST") => ({
      kind: "callEndpoint", method, path, body: {},
      onSuccess: { kind: "sequence", actions: [{ kind: "toast", message: "Done" }, { kind: "refresh" }] },
      onError: { kind: "refresh" },
    });
    // An approval, a job's question, a drawn choice answered, and a bot's own chat: Talk hears each.
    for (const p of ["/v1/tasks/t1/approve", "/v1/tasks/t1/deny", "/v1/code/jobs/j1/answer", "/v1/botsapp/talk", "/v1/botsapp/bots/chat/plan"]) {
      expect(talkHears("POST", p), p).toBe(true);
      const out = quietTaps({ type: "Button", on: { onPress: write(p) } }) as Any;
      expect(out.on.onPress.onSuccess.actions[1], p).toEqual(TALK_REFRESH);
      expect(out.on.onPress.onError, p).toEqual(TALK_REFRESH);
      expect(TALK_REFRESH).toEqual({ kind: "condition", if: voiceOff, then: { kind: "refresh" } });
    }
    // Adding a person (Spaces) and saving a routine publish nothing Talk listens to: the refresh stays, and ends the conversation.
    for (const p of ["/v1/botsapp/bots/spaces/people", "/v1/routines"]) {
      expect(talkHears("POST", p), p).toBe(false);
      const tree = { type: "Button", on: { onPress: write(p) } };
      expect(quietTaps(tree), p).toEqual(tree);
    }
    // A read is never a write; a refresh that follows no write ("Try again") is left alone.
    const read = { type: "Button", on: { onPress: write("/v1/botsapp/talk", "GET") } };
    expect(quietTaps(read)).toEqual(read);
    const again = { type: "Button", on: { onPress: { kind: "refresh" } } };
    expect(quietTaps(again)).toEqual(again);
    // A write inside a write's answer decides by its own route.
    const nested = write("/v1/tasks/t1/approve") as Any;
    nested.onSuccess.actions[0] = write("/v1/botsapp/bots/spaces/people");
    const out = quietTaps(nested) as Any;
    expect(out.onSuccess.actions[1]).toEqual(TALK_REFRESH);
    expect(out.onSuccess.actions[0].onSuccess.actions[1]).toEqual({ kind: "refresh" });
  });

  it("on Talk's own thread: the drawn choice's answer keeps the conversation, and with no voice it is the plain refresh it was", async () => {
    const answers = (x: unknown) => specs(x).filter((a) => a.kind === "callEndpoint" && a.path === "/v1/botsapp/talk" && !((a.body as Any | undefined)?.mode === "text"));
    const on = answers((await talk("phone", VOICE_CAN, TALK_API as Record<string, unknown>)).root);
    const off = answers((await talk("phone", without(OFF), TALK_API as Record<string, unknown>)).root);
    expect(on.length).toBeGreaterThan(0);
    expect(on.length).toBe(off.length);
    expect(JSON.stringify(on)).toContain(JSON.stringify(TALK_REFRESH));
    expect(JSON.stringify(on)).not.toMatch(/(?<!"then":)\{"kind":"refresh"\}/);
    expect(JSON.stringify(off)).not.toContain('"v.phase"');
    expect(JSON.stringify(off)).toContain('{"kind":"refresh"}');
  });
});

describe("the separate talking screen is gone", () => {
  it("bots.talk.voice is not registered, has no id, and is not among the screens a live event never reloads", async () => {
    expect(BOTS_SCREENS.has("bots.talk.voice")).toBe(false);
    expect(Object.values(SCREENS)).not.toContain("bots.talk.voice");
    const fs = await import("node:fs");
    const topics = fs.readFileSync(new URL("../src/live/topics.ts", import.meta.url), "utf8");
    expect(topics).not.toContain("bots.talk.voice");
    // Nothing in Talk opens it.
    expect(JSON.stringify(await talk("phone", PHONE_ALL, TALK_API as Record<string, unknown>))).not.toContain("bots.talk.voice");
  });
});

// ===================================================================== 4. the keys in the box

const VOICE_KEY_LABEL = TALK_KEY;

/**
 * A tree with the conversation's pieces taken out: its state and actions, the strip and its card, the holder that hides the keys
 * while it is on and the voice key in it, the moment's `shown`, a send's "while talking" and the wait it clears, and the thread's
 * TALK_REFRESH. What is left has to be, byte for byte, the tree a build without the conversation gets.
 */
function unvoice(x: unknown): unknown {
  if (Array.isArray(x)) {
    const out: unknown[] = [];
    for (const n of x) {
      if (isObj(n) && (same(n.visibleIf, voiceOn) || same(n.visibleIf, { truthy: "v.card" }))) continue;
      if (isObj(n) && (n.props as Any | undefined)?.accessibilityLabel === VOICE_KEY_LABEL) continue;
      if (isObj(n) && same(n.visibleIf, voiceOff)) { out.push(...(unvoice(n.children ?? []) as unknown[])); continue; }
      if (isObj(n) && n.kind === "setState" && n.path === "v.wait") continue;
      out.push(unvoice(n));
    }
    return out;
  }
  if (!isObj(x)) return x;
  if (same(x, TALK_REFRESH)) return { kind: "refresh" };
  if (x.kind === "condition" && same(x.if, voiceOn) && "else" in x) return unvoice(x.else);
  const o: Any = {};
  for (const [k, v] of Object.entries(x)) o[k] = unvoice(v);
  const vis = o.visibleIf as Any | undefined;
  if (isObj(vis) && Array.isArray(vis.all) && vis.all.length === 2 && isObj(vis.all[1]) && JSON.stringify(vis.all[1]).includes('"v.wait"')) o.visibleIf = vis.all[0];
  if (isObj(o.state) && VOICE in (o.state as Any)) { const st = { ...(o.state as Any) }; delete st[VOICE]; o.state = st; }
  if (isObj(o.actions) && Object.keys(o.actions as Any).every((k) => /^v[A-Z]/.test(k))) delete o.actions;
  // The plain box with no mic: its right end held only the voice key, and a box with nothing there has no `empty` at all.
  if (Array.isArray(o.empty) && !(o.empty as unknown[]).length) delete o.empty;
  return o;
}

/**
 * A tree with the mic's pieces taken out: its keys at the box's right end, its card and the blocked line, and the "while there
 * are words" on the plain box's send. With unvoice first, what is left has to be the tree a build with neither gets.
 */
function unmic(x: unknown): unknown {
  if (Array.isArray(x)) {
    const out: unknown[] = [];
    for (let i = 0; i < x.length; i++) {
      const n = x[i] as Any;
      if (isObj(n) && isObj(n.visibleIf)) {
        const v = n.visibleIf as Any;
        if (v.truthy === "micAsk") { i++; continue; } // the card, and the blocked line that follows it
        const json = JSON.stringify(n);
        // `all`: on a phone that attaches, the keys stand while the box is empty AND nothing is on the message.
        if (("falsy" in v || "truthy" in v || "eq" in v || "not" in v || "in" in v || "all" in v) && json.includes(MIC)) continue;
        if (json.includes('"recordVoice"') || json.includes("Listening. Tap when you're done") || json.includes("Writing down what you said")) continue;
      }
      out.push(unmic(n));
    }
    return out;
  }
  if (!isObj(x)) return x;
  const o: Any = {};
  for (const [k, v] of Object.entries(x)) o[k] = unmic(v);
  // The plain box's send "while there are words" (or, where files are drawn in the box, "words or files"): without a mic it always stands.
  if (isObj(o.visibleIf) && ("truthy" in (o.visibleIf as Any) || "any" in (o.visibleIf as Any)) && (o.props as Any | undefined)?.accessibilityLabel === "Send") delete o.visibleIf;
  if (Array.isArray(o.empty) && !(o.empty as unknown[]).length) delete o.empty;
  return o;
}
const unvoiced = (x: unknown): unknown => unmic(unvoice(x));

describe("the mic key and the voice key", () => {
  it("a phone that records gets the mic; one that also talks by voice gets the voice key beside it", async () => {
    const all = await talk("phone", PHONE_ALL);
    expect(byLabel(all.root!, MIC)).toHaveLength(1);
    expect(byLabel(all.root!, TALK_KEY)).toHaveLength(1);
    expect((byLabel(all.root!, TALK_KEY)[0]!.on as Any).onPress).toBe("vTap");
    // Records, but no live voice or no call: the mic alone.
    for (const gone of [["BotCall"], ["VoiceLive"], ["LiveWords"]]) {
      const s = await talk("phone", without(gone));
      expect(byLabel(s.root!, MIC), gone.join()).toHaveLength(1);
      expect(byLabel(s.root!, TALK_KEY), gone.join()).toHaveLength(0);
    }
    // Talks by voice, but does not record: the voice key alone.
    const noRec = await talk("phone", without(["VoiceRecord"]));
    expect(byLabel(noRec.root!, MIC)).toHaveLength(0);
    expect(byLabel(noRec.root!, TALK_KEY)).toHaveLength(1);
  });

  it("the keys stand only while the box is empty, where the field's own send comes", async () => {
    const all = await talk("phone", PHONE_ALL);
    const json = JSON.stringify(all.root);
    // An empty box with nothing on the message: with a file on it and no words, the box's own send stands there instead (box-files.test.ts).
    const holder = nodes(all.root!).find((n) => isObj(n.visibleIf) && JSON.stringify(n.visibleIf).includes('{"falsy":"draft.text"}') && JSON.stringify(n).includes(MIC));
    expect(holder, "the keys are not behind an empty box").toBeTruthy();
    expect((holder!.visibleIf as Any).all?.[0]).toEqual({ falsy: "draft.text" });
    expect(JSON.stringify((holder!.visibleIf as Any).all?.[1])).toContain('"not"');
    expect(JSON.stringify(holder)).toContain(TALK_KEY);
    expect(json).toContain('"type":"MentionField"');
  });

  it("the mic writes into the box the field reads: draft.text on the \"/\" field, the plain path on a plain box", async () => {
    const mention = await talk("phone", PHONE_ALL);
    const rec = specs(mention.root).filter((x) => x.kind === "recordVoice");
    expect(rec.length).toBeGreaterThan(0);
    for (const r of rec) expect(r.assignTo).toBe("draft.text");
    const plain = await talk("phone", without(["MentionField"]));
    const recPlain = specs(plain.root).filter((x) => x.kind === "recordVoice");
    expect(recPlain.length).toBeGreaterThan(0);
    for (const r of recPlain) expect(r.assignTo).toBe("talk");
    // And on the plain box the send comes back with the first word (or the first file on the message).
    const send = byLabel(plain.root!, "Send");
    expect(send.some((n) => ((n.visibleIf as Any | undefined)?.any as unknown[] | undefined)?.some((c) => same(c, { truthy: "talk" })))).toBe(true);
  });

  it("a bot's own chat: the mic, on both its boxes, and never the voice key", () => {
    const ctx = (can: string[], client: "phone" | "desktop" = "phone") => ctxFor(SCREENS.chat, client, sampleLive(), { can: new Set(can) });
    const base = ["BotsKit", "MentionField", "VoiceRecord", "VoiceLive", "LiveWords", "DoubleTap", "BotCall"];
    const plain = chatBar(ctx(base), "plan", "Nudj");
    expect(byLabel(plain, MIC)).toHaveLength(1);
    expect(byLabel(plain, TALK_KEY)).toHaveLength(0);
    for (const r of specs(plain).filter((x) => x.kind === "recordVoice")) expect(r.assignTo).toBe("say");
    const slashed = chatBar(ctx([...base, "MentionCommands"]), "plan", "Nudj", undefined, undefined, { commands: [{ name: "tarot" }] });
    expect(byLabel(slashed, MIC)).toHaveLength(1);
    for (const r of specs(slashed).filter((x) => x.kind === "recordVoice")) expect(r.assignTo).toBe("sayDraft.text");
    expect(nodes(slashed).some((n) => isObj(n.visibleIf) && (n.visibleIf as Any).falsy === "sayDraft.text" && JSON.stringify(n).includes(MIC))).toBe(true);
  });

  describe("everyone else gets exactly the tree they had, byte for byte", () => {
    const APIS = [TALK_API, TALK_EMPTY_API] as Array<Record<string, unknown>>;

    it("Talk on a phone without the conversation's pieces: the whole screen deep-equals the full tree with the conversation taken out", async () => {
      for (const api of APIS) {
        for (const gone of [["BotCall"], ["VoiceLive"], ["LiveWords"]]) {
          const off = await talk("phone", without(gone), api);
          expect(JSON.stringify(off)).not.toMatch(/"v\.|"vTap"|Talk by voice/);
          // Taking away BotCall, VoiceLive or LiveWords takes away the conversation and nothing else Talk draws.
          expect(unvoice(await talk("phone", PHONE_ALL, api))).toEqual(off);
          expect(JSON.stringify(unvoice(await talk("phone", PHONE_ALL, api)))).toBe(JSON.stringify(off));
        }
        // The plain box an older build draws, too.
        const plainOff = await talk("phone", without(["MentionField", "BotCall"]), api);
        expect(unvoice(await talk("phone", without(["MentionField"]), api))).toEqual(plainOff);
      }
    });

    it("Talk on a phone without the mic or the conversation: the same tree with both taken out", async () => {
      for (const api of APIS) {
        for (const gone of [OFF, ["VoiceRecord", "BotCall"]]) {
          const off = await talk("phone", without(gone), api);
          expect(byLabel(off.root!, MIC)).toHaveLength(0);
          expect(byLabel(off.root!, TALK_KEY)).toHaveLength(0);
          expect(JSON.stringify(off)).not.toContain("micAsk");
          expect(unvoiced(await talk("phone", PHONE_ALL, api))).toEqual(off);
        }
      }
    });

    it("Talk in the window: nothing of it, with every capability or without them", async () => {
      for (const api of APIS) {
        const all = await talk("desktop", PHONE_ALL, api);
        expect(all).toEqual(await talk("desktop", without(OFF), api));
        expect(JSON.stringify(all)).not.toContain(MIC);
        expect(JSON.stringify(all)).not.toContain(TALK_KEY);
        expect(JSON.stringify(all)).not.toContain("micAsk");
        expect(JSON.stringify(all)).not.toContain('"v.phase"');
      }
    });

    it("a bot's chat, on a phone without them and in the window, both boxes", () => {
      const ctx = (can: string[], client: "phone" | "desktop") => ctxFor(SCREENS.chat, client, sampleLive(), { can: new Set(can) });
      const base = ["BotsKit", "MentionField", "FileUpload", "VoiceLive", "LiveWords", "DoubleTap", "BotCall", "VoiceRecord"];
      for (const extra of [[], ["MentionCommands"]]) {
        const bar = (can: string[], client: "phone" | "desktop") => chatBar(ctx([...can, ...extra], client), "plan", "Nudj", undefined, undefined, { commands: [{ name: "tarot" }] });
        const off = bar(base.filter((c) => !OFF.includes(c)), "phone");
        expect(byLabel(off, MIC)).toHaveLength(0);
        expect(unvoiced(bar(base, "phone"))).toEqual(off);
        const desk = bar(base, "desktop");
        expect(desk).toEqual(bar(base.filter((c) => !OFF.includes(c)), "desktop"));
        expect(JSON.stringify(desk)).not.toContain(MIC);
      }
    });
  });
});

// ===================================================================== 5. the mic card

describe("the mic card", () => {
  it("a tap reads the permission first; allowed, it listens; not yet, the card opens; only its Continue asks", async () => {
    const s = await talk("phone", PHONE_ALL);
    const key = byLabel(s.root!, MIC)[0]!;
    const tap = (key.on as Any).onPress as Any;
    // A second tap with the card open closes it.
    expect(tap).toMatchObject({ kind: "condition", if: { truthy: "micAsk" }, then: { kind: "setState", path: "micAsk", value: false } });
    const read = tap.else as Any;
    expect(read).toMatchObject({ kind: "checkPermission", permission: "microphone", onDenied: { kind: "setState", path: "micAsk", value: true } });
    expect((read.onGranted as Any).kind).toBe("recordVoice");
    expect(specs(tap).some((x) => x.kind === "requestPermission")).toBe(false);
    // The mic's one ask on the tree hangs off its card's Continue, and that card says what the microphone is for. (The
    // conversation's own ask is a named action, vAskMic, behind its own card: section 3.)
    const asks = specs(s.root).filter((x) => x.kind === "requestPermission");
    expect(asks).toHaveLength(1);
    expect(asks[0]).toMatchObject({ permission: "microphone", primed: true });
    expect(specs(s.actions).filter((x) => x.kind === "requestPermission")).toHaveLength(1);
    const cont = nodes(s.root!).find((n) => (n.on as Any | undefined)?.onPress === asks[0]);
    expect(JSON.stringify(cont)).toContain('"content":"Continue"');
    const cardNode = nodes(s.root!).find((n) => isObj(n.visibleIf) && (n.visibleIf as Any).truthy === "micAsk")!;
    expect(JSON.stringify(cardNode)).toMatch(/uses the microphone/);
    // Continue is the only thing to tap in it.
    expect(nodes(cardNode).filter((n) => (n.on as Any | undefined)?.onPress)).toHaveLength(1);
  });
});

// ===================================================================== 6. a send that fails

describe("a send that fails puts the words back where the field reads them", () => {
  const restores = (x: unknown, path: string) =>
    specs(x).some((a) => a.kind === "setState" && a.path === path && a.value === "$state.sent");

  it("Talk's \"/\" field: draft.text, not over the draft object", async () => {
    const s = await talk("phone", PHONE_ALL);
    expect(restores(s.root, "draft.text")).toBe(true);
    expect(restores(s.root, "draft")).toBe(false);
    // The plain box keeps its own path.
    const plain = await talk("phone", without(["MentionField"]));
    expect(restores(plain.root, "talk")).toBe(true);
  });

  it("a bot's chat with \"/\" commands: sayDraft.text; its plain box: say", () => {
    const ctx = (can: string[]) => ctxFor(SCREENS.chat, "phone", sampleLive(), { can: new Set(can) });
    const slashed = chatBar(ctx(["BotsKit", "MentionField", "MentionCommands"]), "plan", "Nudj", undefined, undefined, { commands: [{ name: "tarot" }] });
    expect(restores(slashed, "sayDraft.text")).toBe(true);
    expect(restores(slashed, "sayDraft")).toBe(false);
    expect(restores(chatBar(ctx(["BotsKit"]), "plan", "Nudj"), "say")).toBe(true);
  });
});
