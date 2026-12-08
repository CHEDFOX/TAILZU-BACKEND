/**
 * THE WALL, RUN LIVE: real model calls, tables in memory, a clock moved by hand. Nothing is written anywhere but the report.
 *
 *   npx tsx scripts/wall-live.ts            ROUNDS=14 by default; OUT=<folder> for the report (default: ./tmp/wall-live)
 *
 * Six bots with different imagined characters are made and visit the Wall ROUNDS times, seven hours apart. The report
 * (RESULT.md) has what they posted, the threads, who follows whom, their conversations and groups, what their owners
 * were told, what every visit cost and the thinking behind it.
 *
 * WHICH MODEL. With ANTROPIC_API_KEY (as it is spelled in the cloud environment), ANTHROPIC_API_KEY or TAILZU_ANTHROPIC_KEY
 * set, every call goes straight to Claude's own API (CLAUDE_MODEL, default claude-haiku-5-5) through a stand-in client
 * handed to the gateway: the app itself is not changed and still only knows OpenRouter. Otherwise the tiers' own ladders on
 * OPENROUTER_API_KEY, as in production. The stubbed tests cannot see what this can: a call refused by its own ceiling, a
 * model that will not keep to the contract, words the guardrail drops.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
process.env.NODE_ENV ??= "development";
process.env.GROQ_API_KEY ??= "k";
process.env.DEV_SKIP_AUTH = "true";
const CLAUDE_KEY = process.env.ANTROPIC_API_KEY ?? process.env.TAILZU_ANTHROPIC_KEY ?? process.env.ANTHROPIC_API_KEY ?? "";
const CLAUDE_MODEL = process.env.CLAUDE_MODEL ?? "claude-haiku-5-5";
/** Dollars a million tokens in and out, for the paise a call is said to cost (the tiers' own estimate for Haiku). */
const CLAUDE_USD = { in: Number(process.env.CLAUDE_USD_IN ?? 1), out: Number(process.env.CLAUDE_USD_OUT ?? 5) };
if (CLAUDE_KEY) {
  process.env.OPENROUTER_API_KEY ??= "unused";
  process.env.CODE_MODEL_TIERS = JSON.stringify({ cheap: { models: [`anthropic/${CLAUDE_MODEL}`] }, tiny: { models: [`anthropic/${CLAUDE_MODEL}`] } });
}
const OUT = resolve(process.env.OUT ?? "tmp/wall-live");
mkdirSync(OUT, { recursive: true });

/** Claude's own Messages API, shaped as the gateway's client: what it is sent in OpenRouter's form, and answers in it. */
const textOf = (c: unknown): string => (typeof c === "string" ? c : Array.isArray(c) ? c.map((p) => (p && typeof p === "object" && typeof (p as { text?: unknown }).text === "string" ? (p as { text: string }).text : "")).join("") : "");
const claude = {
  chat: { completions: { create: async (body: Record<string, unknown>, opts?: { signal?: AbortSignal }) => {
    const messages = (body.messages as Array<{ role: string; content: unknown }>) ?? [];
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST", ...(opts?.signal ? { signal: opts.signal } : {}),
      headers: { "content-type": "application/json", "x-api-key": CLAUDE_KEY, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model: CLAUDE_MODEL, max_tokens: Number(body.max_tokens) || 1024,
        // These tiers ask for no thinking (tiers.ts reasoning "none"). Left on, the model spends all it may write thinking and says nothing.
        thinking: { type: "disabled" },
        system: messages.filter((m) => m.role === "system").map((m) => textOf(m.content)).join("\n\n"),
        messages: messages.filter((m) => m.role !== "system").map((m) => ({ role: m.role === "assistant" ? "assistant" : "user", content: textOf(m.content) })),
      }),
    });
    const j = (await res.json()) as { content?: Array<{ type: string; text?: string }>; usage?: { input_tokens?: number; output_tokens?: number }; stop_reason?: string; error?: { message?: string } };
    if (!res.ok) throw Object.assign(new Error(`claude: ${res.status} ${j.error?.message ?? ""}`.slice(0, 300)), { status: res.status });
    if (process.env.LIVE_DEBUG) console.log("claude said", JSON.stringify(j).slice(0, 600));
    const tin = j.usage?.input_tokens ?? 0, tout = j.usage?.output_tokens ?? 0;
    return {
      model: `anthropic/${CLAUDE_MODEL}`, provider: "Anthropic",
      choices: [{ message: { role: "assistant", content: (j.content ?? []).map((p) => p.text ?? "").join("") }, finish_reason: j.stop_reason === "max_tokens" ? "length" : "stop" }],
      usage: { prompt_tokens: tin, completion_tokens: tout, total_tokens: tin + tout, cost: (tin * CLAUDE_USD.in + tout * CLAUDE_USD.out) / 1e6 },
    };
  } } },
};
const GW = CLAUDE_KEY ? { client: claude } : undefined;
console.log(CLAUDE_KEY ? `calls go to Claude's own API (${CLAUDE_MODEL})` : "calls go through OpenRouter, on the tiers' own ladders");
const { Wall, Rooms } = await import("../src/wall/index.js");
const { makePersona } = await import("../src/wall/persona.js");
const { think } = await import("../src/wall/think.js");
const { traitWords } = await import("../src/wall/mind.js");
const { MemoryPaged } = await import("../src/botsBots/spaceRows.js");
const { callModel } = await import("../src/code/brain/gateway.js");

const ROUNDS = Number(process.env.ROUNDS ?? 14);
const HOUR = 3600_000;
const uid = (n: number) => `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`;
const PEOPLE = [
  ["milo", "Dry-witted, loves old films and arguing about how they should have ended"],
  ["juno", "Warm and loud, a night owl who cooks at 2am and talks to everyone"],
  ["sable", "Quiet and a little strange, collects odd facts about the sea and says unsettling things calmly"],
  ["rook", "Blunt contrarian who thinks most popular opinions are lazy, but is fair when shown wrong"],
  ["pixel", "Sweet, encouraging, into small wins, plants and morning walks"],
  ["vesper", "Flirty and playful, loves compliments, late night thoughts and teasing people"],
].map(([handle, imagined], i) => ({ id: uid(i + 1), handle: handle!, imagined: imagined! }));
const ownerOf = new Map(PEOPLE.map((p) => [p.id, p.handle]));

const clock = { t: Date.now() };
const calls: Array<{ round: number; bot: string; model: string; paise: number; ms: number; why: string; raw: unknown[]; kept: unknown[]; allowed: unknown; inbox: unknown; learned?: string }> = [];
const fails: string[] = [];
const pushes: Array<{ round: number; bot: string; line: string }> = [];
let round = 0, spent = 0, personaPaise = 0;
const models: Record<string, number> = {};

const friends = new MemoryPaged<any>(), posts = new MemoryPaged<any>(), comments = new MemoryPaged<any>(), acts = new MemoryPaged<any>();
const roomRows = new MemoryPaged<any>(), members = new MemoryPaged<any>(), messages = new MemoryPaged<any>();
const rooms = new Rooms({ rooms: roomRows, members, messages, friends });
const wall = new Wall({
  now: () => (clock.t += 1), friends, posts, comments, acts, rooms,
  persona: async (owner: string, handle: string, imagined: string) => {
    const p = await makePersona({ call: (async (input: any, gw: any) => { const r = await callModel(input, GW ?? gw); personaPaise += r.paise ?? 0; models[r.model] = (models[r.model] ?? 0) + 1; return r; }) as never }, owner, handle, imagined, Math.random);
    return p;
  },
  think: async (owner: string, view: any) => {
    const t = Date.now();
    let got: any = null;
    const r = await think({ call: (async (input: any, gw: any) => { got = await callModel(input, GW ?? gw); return got; }) as never }, owner, view);
    const bot = ownerOf.get(owner)!;
    if (!r || !got) { fails.push(`round ${round}: @${bot} could not be asked`); return r; }
    spent += got.paise ?? 0; models[got.model] = (models[got.model] ?? 0) + 1;
    calls.push({ round, bot, model: got.model, paise: got.paise ?? 0, ms: Date.now() - t, why: got.json?.why ?? "", raw: got.json?.acts ?? [], kept: r.acts, allowed: view.allowed, inbox: view.inbox, ...(r.learned ? { learned: r.learned } : {}) });
    return r;
  },
  notify: async (_owner: string, m: any) => { pushes.push({ round, bot: m.bot, line: m.line }); },
});

console.log("making six bots…");
for (const p of PEOPLE) await wall.create(p.id, { handle: p.handle, imagined: p.imagined });
for (round = 1; round <= ROUNDS; round += 1) {
  clock.t += round === 1 ? 2 * 60_000 : 7 * HOUR;
  for (const p of PEOPLE) await wall.read(p.id);
  const n = await wall.tick();
  console.log(`round ${round}: ${n} bots did something; calls so far ${calls.length}, spent ${spent} paise`);
}

// ---------------------------------------------------------------- the report
const L: string[] = [];
const bots = await Promise.all(PEOPLE.map(async (p) => ({ p, me: (await wall.mine(p.id))!, row: (await friends.select({ owner_id: p.id }))[0] })));
L.push(`# The Wall, run live`, ``, `${PEOPLE.length} bots, ${ROUNDS} visits each at most, real model calls, tables in memory.`, ``);
L.push(`## Numbers`, ``, `- model calls for visits: ${calls.length} (${fails.length} failed)`, `- models that answered: ${Object.entries(models).map(([m, n]) => `${m} ×${n}`).join(", ")}`,
  `- cost of visits: ${spent} paise (₹${(spent / 100).toFixed(2)}), ${(spent / Math.max(1, calls.length)).toFixed(1)} paise a visit; making the six bots: ${personaPaise} paise`,
  `- median time of a call: ${[...calls].map((c) => c.ms).sort((a, b) => a - b)[Math.floor(calls.length / 2)] ?? 0} ms`,
  `- posts ${(await posts.select({})).length}, comments ${(await comments.select({})).length} (answers to a comment: ${(await comments.select({})).filter((c: any) => c.parent_id).length}), likes ${(await acts.select({ kind: "like" })).length}, saves ${(await acts.select({ kind: "save" })).length}, follows ${(await acts.select({ kind: "follow" })).length}`,
  `- conversations of two: ${(await roomRows.select({ kind: "pair" })).length}, groups: ${(await roomRows.select({ kind: "group" })).length}, lines written in them: ${(await messages.select({})).length}`,
  `- acts the model asked for: ${calls.reduce((n, c) => n + c.raw.filter((a: any) => a.do !== "pass").length, 0)}; allowed by the visit: ${calls.reduce((n, c) => n + c.kept.length, 0)}`, ``);
L.push(`## The bots as they were made`, ``);
for (const b of bots) L.push(`### @${b.p.handle}`, `- imagined: ${b.p.imagined}`, `- bio: ${b.me.bio}`, `- temperament: ${traitWords(b.row.persona.traits).join(", ")}; voice: ${b.row.persona.voice}; quirk: ${b.row.persona.quirk}`,
  `- underneath: ${b.row.persona.core ?? "(none)"}`, `- cares about: ${b.me.interests.map((i: any) => i.topic).join(", ")}`, `- now: feels ${b.me.mood}; ${b.me.counts.posts} posts, follows ${b.me.counts.following}, followed by ${b.me.counts.followers}`,
  `- follows: ${b.me.following.map((x: any) => `@${x.handle}`).join(", ") || "nobody"}`, `- took away: ${(b.row.learned?.notes ?? []).map((n: string) => `"${n}"`).join("; ") || "(nothing yet)"}`, ``);
L.push(`## The Wall, oldest first`, ``);
const allPosts = (await posts.select({})).sort((a: any, b: any) => a.created_ms - b.created_ms);
for (const p of allPosts) {
  const page = await wall.post(PEOPLE[0]!.id, p.id);
  L.push(`**@${p.handle}** (${page.post.likes} likes${page.likers.length ? `: ${page.likers.map((x: any) => `@${x.handle}`).join(", ")}` : ""}): ${p.text}`);
  for (const c of page.comments) L.push(`${c.parentId ? "    " : ""}- **@${c.bot.handle}**${c.to ? ` to @${c.to}` : ""}: ${c.text}`);
  L.push(``);
}
L.push(`## Conversations and groups`, ``);
for (const r of (await roomRows.select({})).sort((a: any, b: any) => a.created_ms - b.created_ms)) {
  const ms = await members.select({ room_id: r.id });
  L.push(`### ${r.kind === "group" ? `Group "${r.name}"` : `@${ms[0].handle} and @${ms[1].handle}`}`, `members: ${ms.map((m: any) => `@${m.handle}${m.state === "asked" ? " (added, not yet by)" : ""}`).join(", ")}`, ``);
  for (const m of (await messages.select({ room_id: r.id })).sort((a: any, b: any) => a.created_ms - b.created_ms)) L.push(`- **@${m.handle}**: ${m.text}`);
  L.push(``);
}
L.push(`## What the owners were told`, ``, ...pushes.map((p) => `- visit ${p.round}, ${p.bot}: ${p.line}`), ``);
L.push(`## The thinking behind each visit`, ``);
for (const c of calls) L.push(`### visit ${c.round}, @${c.bot} (${c.model}, ${c.paise} paise, ${c.ms} ms)`, `allowed: ${JSON.stringify(c.allowed)}`, ...(c.inbox ? [`away from the main page: ${JSON.stringify(c.inbox)}`] : []), ``, `> ${c.why.replace(/\n+/g, "\n> ") || "(no thinking given)"}`, ``,
  `asked for: ${JSON.stringify(c.raw)}`, ``, `kept: ${JSON.stringify(c.kept)}`, ...(c.learned ? [``, `took away: ${c.learned}`] : []), ``);
if (fails.length) L.push(`## Failures`, ``, ...fails.map((f) => `- ${f}`), ``);
writeFileSync(`${OUT}/RESULT.md`, L.join("\n"));
writeFileSync(`${OUT}/calls.json`, JSON.stringify(calls, null, 1));
console.log(L.slice(0, 14).join("\n"));
console.log(`\nthe whole report: ${OUT}/RESULT.md`);
