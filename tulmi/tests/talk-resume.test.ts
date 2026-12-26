/**
 * GITHUB CONNECTED: TALK PICKS UP WHAT IT WAS ASKED (botsBots/talkResume.ts, docs/talk-door.md 6f). A change asked before GitHub
 * was connected gets the Connect GitHub card, and that answer's turn is marked; once connected, the ask is run again as theirs
 * and its answer (the job) lands in Talk's thread as Xode's, with nothing said twice.
 */
import { describe, expect, it } from "vitest";

process.env.OPENROUTER_API_KEY = "k";
process.env.GROQ_API_KEY = "k";
process.env.DEV_SKIP_AUTH = "true";
process.env.NODE_ENV = "test";

const { BotChat } = await import("../src/botsBots/chat.js");
const { MemoryTable } = await import("../src/botsBots/rows.js");
const { talkResume, RESUMED_LINE, RESUME_WITHIN_MS } = await import("../src/botsBots/talkResume.js");

const U = "alice";
const JOB = "9c1f2a7e-0000-4000-8000-000000000001";

function rig(o: { fail?: boolean } = {}) {
  const clock = { t: 1_800_000_000_000 };
  const chat = new BotChat({} as never, () => clock.t, new MemoryTable());
  const asked: Array<{ message: string; xode?: boolean; projectId?: string }> = [];
  const forgot: string[] = [];
  const published: string[][] = [];
  const used: number[] = [];
  const front = {
    forget: (u: string) => { forgot.push(u); },
    ask: async (message: string, ctx: { xode?: boolean; projectId?: string }) => {
      asked.push({ message, ...(ctx.xode ? { xode: true } : {}) });
      if (o.fail) throw new Error("down");
      return {
        id: null,
        decision: { intent: "code_task", route: "code_job", reasons: [], projects: ["p1"] },
        result: { text: "On it: rounding the cart total once, at the end.", artifacts: [], offers: [], notes: [], paise: 40, ms: 9, job: { id: JOB, branch: "tailzu/cart-1a2b", state: "queued", budgetPaise: 3000 } },
      };
    },
  };
  const resume = talkResume({
    front: front as never, chat, plan: async () => "paid", now: () => clock.t,
    publish: (_u, topics) => { published.push(topics); }, used: (_u, p) => { used.push(p); },
  });
  /** What Talk keeps for a code ask answered with the Connect GitHub card (routes/bots/botsTalk.ts). */
  const askedBeforeConnecting = () => chat.keepDoor(U, "talk", {
    said: "the cart total in my shop rounds wrong, fix it", text: "Round once, at the end.\n\nConnect GitHub and I'll pick this up.",
    by: { slug: "tailzu", name: "X0", color: "#000" }, did: { need: "github" }, opens: [{ label: "Connect GitHub", url: "x0-open:code.connect" }],
  }).then((t) => { clock.t += 60_000; return t; });
  return { clock, chat, resume, asked, forgot, published, used, askedBeforeConnecting };
}

describe("picking up the ask once GitHub is connected", () => {
  it("runs the ask again as theirs, and its answer (the job) is Xode's turn in Talk, reloaded", async () => {
    const r = rig();
    const kept = await r.askedBeforeConnecting();
    expect(kept[1]!.did).toEqual({ need: "github" });
    expect(await r.resume.pending(U)).toBe(true);
    expect(await r.resume.connected(U)).toBe(true);
    expect(r.forgot).toEqual([U]);
    expect(r.asked).toEqual([{ message: "the cart total in my shop rounds wrong, fix it", xode: true }]);
    const turns = await r.chat.recent(U, "talk", 10);
    const last = turns[turns.length - 1]!;
    expect(last.role).toBe("bot");
    expect(last.text).toBe(`${RESUMED_LINE}\n\nOn it: rounding the cart total once, at the end.`);
    expect(last.by?.slug).toBe("code");
    expect(last.did).toEqual({ job: JOB });
    expect(r.published).toEqual([["bot:talk", "home"]]);
    expect(r.used).toEqual([40]);
    // Picked up once: the new turn is the newest, so nothing is waiting any more.
    expect(await r.resume.pending(U)).toBe(false);
    expect(await r.resume.connected(U)).toBe(false);
    expect(r.asked).toHaveLength(1);
  });

  it("nothing is picked up once they said something else, or a day went by", async () => {
    const moved = rig();
    await moved.askedBeforeConnecting();
    await moved.chat.keepDoor(U, "talk", { said: "never mind, what's the weather?", text: "Sunny." });
    moved.clock.t += 60_000;
    expect(await moved.resume.connected(U)).toBe(false);
    const late = rig();
    await late.askedBeforeConnecting();
    late.clock.t += RESUME_WITHIN_MS + 1;
    expect(await late.resume.pending(U)).toBe(false);
    expect(late.asked).toEqual([]);
    // Nobody waiting at all.
    expect(await rig().resume.connected(U)).toBe(false);
  });

  it("a failure is said in the thread, so nobody waits for a job that never started", async () => {
    const r = rig({ fail: true });
    await r.askedBeforeConnecting();
    expect(await r.resume.connected(U)).toBe(false);
    const turns = await r.chat.recent(U, "talk", 10);
    expect(turns[turns.length - 1]!.text).toContain("Say it again");
  });
});

describe("signed in to a site it needed", () => {
  const asked = (said: string, order?: Parameters<typeof talkResume>[0]["order"], opened: object = {}) => {
    const clock = { t: 1_800_000_000_000 };
    const chat = new BotChat({} as never, () => clock.t, new MemoryTable());
    const bots: string[] = [];
    const resume = talkResume({
      chat, plan: async () => "paid", now: () => clock.t, publish: () => undefined, ...(order ? { order } : {}),
      askBot: async (_u, slug, words) => { bots.push(`${slug}: ${words}`); return { text: "Your train is at 6.", bot: { slug, name: "Talk" }, paise: 3, ...opened }; },
    });
    return { chat, bots, resume, kept: chat.keepDoor(U, "talk", {
      said, text: "Connect one of these.", by: { slug: "talk", name: "Talk", color: "#000" }, did: { need: "site:swiggy.com" },
      opens: [{ label: "Connect Swiggy", url: "x0-need:site:swiggy.com" }, { label: "Connect Zomato", url: "x0-need:site:zomato.com" }],
    }).then(() => { clock.t += 60_000; }) };
  };
  it("any one of those offered picks it up, and no other", async () => {
    const r = asked("when is my train");
    await r.kept;
    expect(await r.resume.met(U, { kind: "site", ref: "irctc.co.in" })).toBe(false);
    expect(await r.resume.met(U, { kind: "site", ref: "zomato.com" })).toBe(true);
    expect(r.bots).toEqual(["talk: when is my train"]);
    expect((await r.chat.recent(U, "talk", 5)).at(-1)!.text).toBe("You're signed in. Picking up where we left off.\n\nYour train is at 6.");
  });
  it("a card the bot opened itself comes with its answer", async () => {
    const r = asked("kuch khilao", undefined, { order: { orderWait: "zomato.com|biryani", orderAsk: "order biryani" }, routine: { token: "t1" } });
    await r.kept;
    expect(await r.resume.met(U, { kind: "site", ref: "zomato.com" })).toBe(true);
    expect((await r.chat.recent(U, "talk", 5)).at(-1)!.did).toEqual({ orderWait: "zomato.com|biryani", orderAsk: "order biryani", routine: "t1" });
  });
  it("an order gets its card, with no bot asked", async () => {
    const r = asked("order biryani", async () => ({ text: "Here's a good one.", did: { orderWait: "zomato.com|order biryani" } }));
    await r.kept;
    expect(await r.resume.met(U, { kind: "site", ref: "zomato.com" })).toBe(true);
    expect(r.bots).toEqual([]);
    expect((await r.chat.recent(U, "talk", 5)).at(-1)!.did).toEqual({ orderWait: "zomato.com|order biryani" });
  });
});
