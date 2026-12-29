/**
 * WHAT A MADE BOT IS FOR (src/bots/brief.ts): written when it is made, again when its job changes, kept on the bot, and
 * read by Talk's router (door.ts pickerUser) so it decides from what the bot does rather than from words in common.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.NODE_ENV = "test"; process.env.OPENROUTER_API_KEY = "k"; process.env.GROQ_API_KEY = "k"; process.env.DEV_SKIP_AUTH = "true"; });

const { ALICE, rig, def } = await import("./bots-rig.js");
const { pickerUser } = await import("../src/bots/door.js");
const { jobChanged } = await import("../src/bots/brief.js");

const BRIEF = { for: "workout plans, sets and reps, and fitting training into their week", not: "diet and meal plans" };
const answer = (b = BRIEF) => (sent: { purpose: string }) => (sent.purpose === "bot.brief" ? { json: b } : "ok");

describe("a made bot's brief", () => {
  it("is written when it is made, from its name, purpose, rules and skills", async () => {
    const r = await rig(answer());
    const { bot } = await r.bots.create(ALICE, def({ slug: "workout-buddy" }));
    expect(bot.brief).toEqual(BRIEF);
    expect((await r.store.getBySlug("workout-buddy"))!.brief).toEqual(BRIEF);
    const sent = r.model.of("bot.brief")[0]!;
    expect(sent.tier).toBe("tiny");
    expect(sent.user).toContain("Plans my workouts and checks my calendar.");
    expect(sent.user).toContain("Keep answers short.");
  });

  it("is written again when its job changes, and kept when it does not", async () => {
    const r = await rig(answer());
    await r.bots.create(ALICE, def({ slug: "workout-buddy" }));
    const before = r.model.of("bot.brief").length;
    await r.bots.update(ALICE, "workout-buddy", { colour: "sea" });
    expect(r.model.of("bot.brief")).toHaveLength(before);
    await r.bots.update(ALICE, "workout-buddy", { purpose: "Plans my runs for a half marathon." });
    expect(r.model.of("bot.brief")).toHaveLength(before + 1);
  });

  it("is cleared, not left stale, when its job changes and a new one cannot be written", async () => {
    let up = true;
    const r = await rig((sent) => (sent.purpose === "bot.brief" ? (up ? { json: BRIEF } : new Error("down")) : "ok"));
    await r.bots.create(ALICE, def({ slug: "workout-buddy" }));
    up = false;
    const { bot } = await r.bots.update(ALICE, "workout-buddy", { purpose: "Plans my runs for a half marathon." });
    expect(bot.brief).toBeUndefined();
  });

  it("is saved without one when the model cannot be asked", async () => {
    const r = await rig((sent) => (sent.purpose === "bot.brief" ? new Error("down") : "ok"));
    const { bot } = await r.bots.create(ALICE, def({ slug: "workout-buddy" }));
    expect(bot.brief).toBeUndefined();
  });

  it("is what the router reads for that bot", async () => {
    const r = await rig(answer());
    const { bot } = await r.bots.create(ALICE, def({ slug: "workout-buddy" }));
    const user = pickerUser("what should I do at the gym today", [bot as never]);
    expect(user).toContain(`For: ${BRIEF.for}.`);
    expect(user).toContain(`Not for: ${BRIEF.not}.`);
  });

  it("knows what changes a job", () => {
    const a = { name: "A", purpose: "p", principles: ["r"], skills: { web: false, files: false, artifacts: false, code: false, research: false, connectors: [] } } as never;
    expect(jobChanged(a, a)).toBe(false);
    expect(jobChanged(a, { ...(a as object), purpose: "q" } as never)).toBe(true);
    expect(jobChanged(a, { ...(a as object), skills: { ...(a as { skills: object }).skills, web: true } } as never)).toBe(true);
  });
});
