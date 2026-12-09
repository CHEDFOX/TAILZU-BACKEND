/**
 * TALK BY VOICE (docs/talk-door.md, "Speaking to Talk").
 *
 *   what the voice says and what the screen shows (botsBots/talkSpoken.ts): marks, links, addresses, emoji, lists, code, the cap
 *   the door (routes/bots/botsTalk.ts): spoken, shown and more only for mode "voice"; a typed message's answer is as it was
 *   the talking screen (experience/bots/screens/bots/talkVoice.ts): its actions and how they hand on to each other, and who is sent back.
 *     These are the turn loop's, which every phone without VoiceRealtime gets and the live conversation falls back to; the live
 *     conversation itself, and that these trees are unchanged by it, are tests/talk-live.test.ts
 *   the mic key and the talk key in Talk's box and a bot's chat (talkDoor.ts bar, parts.ts chatBar): who gets them, and that
 *     everyone else gets exactly the tree they had
 *   the mic card (media.ts micAsk): a tap reads the permission first, and only the card's Continue asks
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
const { talkVoicePage } = await import("../src/experience/bots/screens/bots/talkVoice.js");
const { topicsForScreen } = await import("../src/live/topics.js");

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
    return { say, read, asked };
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

// ===================================================================== 3. the talking screen

const VOICE_CAN = ["BotsKit", "BotStage", "VoiceLive", "LiveWords", "DoubleTap", "BotCall", "VoiceRecord", "MentionField", "AskStream"];

describe("the talking screen (bots.talk.voice)", () => {
  const voice = (o: { client?: "phone" | "desktop"; can?: string[]; params?: Record<string, string> } = {}) =>
    talkVoicePage(ctxFor(SCREENS.talkVoice, o.client ?? "phone", sampleLive(), { can: new Set(o.can ?? VOICE_CAN), params: o.params ?? {} }));

  it("is registered, never kept, never reloaded by a live event, and keeps to the kit", async () => {
    const s = await buildBotsScreen({
      screenId: SCREENS.talkVoice, client: "phone", params: {}, tzOffsetMinutes: IST, user: { id: "u1", name: "Aanya" },
      can: new Set(VOICE_CAN), desk: { pages: false, notes: false }, platform: "ios",
    }, fakeDeps({ api: TALK_EMPTY_API as Record<string, unknown> }));
    expect(s.root).toBeTruthy();
    expect(lintTree(s.root!)).toEqual([]);
    expect(voice().cacheTtl ?? 0).toBe(0);
    expect(topicsForScreen("bots.talk.voice")).toEqual([]);
    expect(s.liveTopics ?? []).toEqual([]);
  });

  it("every action it names is one it has", () => {
    const s = voice();
    const actions = s.actions as Record<string, unknown>;
    const names = new Set(Object.keys(actions));
    for (const k of ["start", "talk", "listen", "askMic", "reply", "spoke", "afterSpeak", "press", "end"]) expect(names, k).toContain(k);
    // Every string a handler hangs off, on the tree or inside an action, is a named action of this screen.
    const refs: string[] = [];
    const visit = (x: unknown, key = ""): void => {
      if (typeof x === "string" && (/^on[A-Z]/.test(key) || key === "then" || key === "else")) refs.push(x);
      else if (Array.isArray(x)) for (const v of x) visit(v, key === "actions" ? "then" : key);
      else if (isObj(x)) for (const [k, v] of Object.entries(x)) visit(v, k);
    };
    visit(s);
    expect(refs.length).toBeGreaterThan(5);
    for (const r of refs) expect(names, `"${r}" is named and not defined`).toContain(r);
  });

  it("listens once, hands free, into heard, and the words heard are sent", () => {
    const a = voice().actions as Record<string, Any>;
    const live = specs(a.listen).find((x) => x.kind === "voiceLive")!;
    expect(live).toMatchObject({ mode: "once", into: "heard", duplex: true, onHeard: "reply" });
    // Opening the screen reads the permission first; it never asks by itself.
    expect(a.start).toMatchObject({ kind: "checkPermission", permission: "microphone", onGranted: "listen" });
    expect(specs(a.start).some((x) => x.kind === "requestPermission")).toBe(false);
  });

  it('asks the same door as Talk, with mode "voice", streamed where the build streams', () => {
    const call = (s: ReturnType<typeof voice>) => specs((s.actions as Any).reply).find((x) => x.kind === "callEndpoint")!;
    const xobe = call(voice());
    expect(xobe).toMatchObject({ method: "POST", path: "/v1/botsapp/talk", assignTo: "turn", onSuccess: "spoke", stream: "reply" });
    expect(xobe.body).toMatchObject({ message: "$state.asked", mode: "voice", device: "phone" });
    expect(xobe.body).not.toHaveProperty("in");
    // With a bot chosen on Talk, the same chat with that bot.
    expect(call(voice({ params: { in: "gym-bot" } })).body).toMatchObject({ in: "gym-bot", mode: "voice" });
    // A build that does not stream gets the whole answer at once.
    expect(call(voice({ can: VOICE_CAN.filter((c) => c !== "AskStream") }))).not.toHaveProperty("stream");
  });

  it("says turn.spoken out loud, and listens again when it is done", () => {
    const a = voice().actions as Record<string, Any>;
    const speak = specs(a.spoke).find((x) => x.kind === "speak")!;
    expect(speak).toMatchObject({ text: "$state.turn.spoken", loud: true, onDone: "afterSpeak" });
    expect(JSON.stringify(a.spoke)).toContain('"value":"$state.turn.shown"');
    expect(a.afterSpeak).toMatchObject({ kind: "condition", if: { eq: ["phase", "speaking"] } });
    expect(JSON.stringify(a.afterSpeak)).toContain('"onGranted":"listen"');
    // End stops both and goes back.
    const end = specs(a.end).map((x) => x.kind);
    for (const k of ["voiceStop", "stopMedia", "navigateBack"]) expect(end).toContain(k);
  });

  it("says what is more in the chat, and that opens the chat", () => {
    const more = byLabel(voice().root!, "More in the chat. Open it");
    expect(more).toHaveLength(1);
    expect((more[0]!.on as Any).onPress).toBe("end");
  });

  it("a build without the pieces, the window, or a bot that is not theirs: sent back to Talk", () => {
    for (const s of [
      voice({ client: "desktop" }),
      voice({ can: VOICE_CAN.filter((c) => c !== "BotCall") }),
      voice({ can: VOICE_CAN.filter((c) => c !== "VoiceLive") }),
      voice({ params: { in: "someone-elses-bot" } }),
    ]) {
      const all = specs(s);
      expect(all.some((x) => x.kind === "voiceLive" || x.kind === "requestPermission" || x.kind === "callEndpoint")).toBe(false);
      expect(JSON.stringify(s.root)).toContain('"onAppear":{"kind":"navigateBack"}');
      expect(JSON.stringify(s)).toContain("Back to Talk");
    }
  });
});

// ===================================================================== 4. the keys in the box

const PHONE_ALL = { has: () => true } as unknown as Set<string>;
const OFF = ["VoiceRecord", "BotCall", "VoiceLive"];
const without = (gone: string[]) => ({ has: (c: string) => !gone.includes(c) }) as unknown as Set<string>;

async function talk(client: "phone" | "desktop", can: Set<string>, api: Record<string, unknown> = TALK_EMPTY_API as Record<string, unknown>) {
  return buildBotsScreen({
    screenId: SCREENS.talk, client, params: {}, tzOffsetMinutes: IST, user: { id: "u-aanya", name: "Aanya" },
    can, desk: { pages: client === "desktop", notes: true }, ...(client === "phone" ? { platform: "ios" as const } : {}),
  }, fakeDeps({ api }));
}

/**
 * A tree with the voice pieces taken out: the keys at the box's right end, the mic card and its blocked line, and the
 * "while there are words" on the plain box's send. What is left has to be the tree a build without them gets.
 */
function unvoiced(x: unknown): unknown {
  if (Array.isArray(x)) {
    const out: unknown[] = [];
    for (let i = 0; i < x.length; i++) {
      const n = x[i] as Any;
      if (isObj(n) && isObj(n.visibleIf)) {
        const v = n.visibleIf as Any;
        if (v.truthy === "micAsk") { i++; continue; } // the card, and the blocked line that follows it
        const json = JSON.stringify(n);
        if ("falsy" in v && (json.includes(MIC) || json.includes(TALK_KEY))) continue;
      }
      out.push(unvoiced(n));
    }
    return out;
  }
  if (!isObj(x)) return x;
  const o: Any = {};
  for (const [k, v] of Object.entries(x)) o[k] = unvoiced(v);
  if (isObj(o.visibleIf) && "truthy" in (o.visibleIf as Any) && (o.props as Any | undefined)?.accessibilityLabel === "Send") delete o.visibleIf;
  return o;
}

describe("the mic key and the talk key", () => {
  it("a phone that records gets the mic; one that also talks by voice gets the talk key beside it", async () => {
    const all = await talk("phone", PHONE_ALL);
    expect(byLabel(all.root!, MIC)).toHaveLength(1);
    expect(byLabel(all.root!, TALK_KEY)).toHaveLength(1);
    const key = byLabel(all.root!, TALK_KEY)[0]!;
    expect((key.on as Any).onPress).toMatchObject({ kind: "navigate", screenId: SCREENS.talkVoice });
    // Records, but no live voice or no call: the mic alone.
    for (const gone of [["BotCall"], ["VoiceLive"], ["LiveWords"]]) {
      const s = await talk("phone", without(gone));
      expect(byLabel(s.root!, MIC), gone.join()).toHaveLength(1);
      expect(byLabel(s.root!, TALK_KEY), gone.join()).toHaveLength(0);
    }
    // Talks by voice, but does not record: the talk key alone.
    const noRec = await talk("phone", without(["VoiceRecord"]));
    expect(byLabel(noRec.root!, MIC)).toHaveLength(0);
    expect(byLabel(noRec.root!, TALK_KEY)).toHaveLength(1);
  });

  it("the keys stand only while the box is empty, where the field's own send comes", async () => {
    const all = await talk("phone", PHONE_ALL);
    const json = JSON.stringify(all.root);
    const holder = nodes(all.root!).find((n) => isObj(n.visibleIf) && (n.visibleIf as Any).falsy === "draft.text" && JSON.stringify(n).includes(MIC));
    expect(holder, "the keys are not behind an empty box").toBeTruthy();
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
    // And on the plain box the send comes back with the first word.
    const send = byLabel(plain.root!, "Send");
    expect(send.some((n) => JSON.stringify(n.visibleIf) === '{"truthy":"talk"}')).toBe(true);
  });

  it("a bot's own chat: the mic, on both its boxes, and never the talk key", () => {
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

  describe("everyone else gets exactly the tree they had", () => {
    it("Talk, on a phone without them, empty and with a thread: the same tree with the voice pieces taken out", async () => {
      for (const api of [TALK_API, TALK_EMPTY_API] as Array<Record<string, unknown>>) {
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
      for (const api of [TALK_API, TALK_EMPTY_API] as Array<Record<string, unknown>>) {
        const all = await talk("desktop", PHONE_ALL, api);
        expect(all).toEqual(await talk("desktop", without(OFF), api));
        expect(JSON.stringify(all)).not.toContain(MIC);
        expect(JSON.stringify(all)).not.toContain(TALK_KEY);
        expect(JSON.stringify(all)).not.toContain("micAsk");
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
    // The one ask on the screen hangs off the card's Continue, and that card says what the microphone is for.
    const asks = specs(s.root).filter((x) => x.kind === "requestPermission");
    expect(asks).toHaveLength(1);
    expect(asks[0]).toMatchObject({ permission: "microphone", primed: true });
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
