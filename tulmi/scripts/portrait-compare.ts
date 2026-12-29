/**
 * DOES THE PORTRAIT MAKE A BETTER ANSWER? The same questions to Xobe with the real models, once without a portrait and once with it, side by
 * side, for a person to read. The person is made up: nobody's own portrait or chat is read, and nothing is kept.
 *
 *   docker compose exec -T backend node dist/tulmi/scripts/portrait-compare.js            every question
 *   docker compose exec -T backend node dist/tulmi/scripts/portrait-compare.js 1 4        only these
 *
 * It costs what two answers a question cost, and stops asking once COMPARE_MAX_PAISE (default 1000, ten rupees) is spent.
 */
import { fileURLToPath } from "node:url";
import { builtinBot } from "../src/bots/builtin.js";
import { runBot, type RunDeps } from "../src/bots/run.js";
import { MemoryBotStore } from "../src/bots/store.js";
import { getConfig } from "../src/config.js";
import { asSaid, pickFor } from "../src/portrait/pick.js";
import type { PortraitLine } from "../src/portrait/types.js";

const NOBODY = "00000000-0000-4000-8000-000000000000";
/** What one question may cost, in paise. */
const ONE_PAISE = 200;
const line = (id: string, part: PortraitLine["part"], text: string, mark: PortraitLine["mark"]): PortraitLine => ({ id, part, text, mark, from: mark === "seen" ? "counts" : "chats", at: [], n: 6, first: 0, last: 0 });

/** Someone made up, as a month of use would show them. */
export const SOMEONE: readonly PortraitLine[] = [
  line("doing.most", "doing", "Mostly does code and pictures and video with X0", "seen"),
  line("salon", "doing", "Building a salon website with its own bookings", "said"),
  line("energy.peak", "energy", "Most active from 9 pm to 12 am", "seen"),
  line("saying.tone", "saying", "Likes short, direct answers", "guess"),
  line("phones", "saying", "Comes back often to how fast pages load on phones", "guess"),
  line("two", "thinking", "Asks for two options, then picks at once", "guess"),
  line("march", "drivers", "Wants the salon site live before March", "said"),
  line("one", "drivers", "Would rather finish one thing than start three", "guess"),
];
/** The last two are where a portrait should change nothing: a fact, and a hello. */
export const QUESTIONS: readonly string[] = [
  "Which payment gateway should I use for the bookings?",
  "What should I do next on my project?",
  "When should I sit down and write the pricing page?",
  "Give me names for a hair care combo offer.",
  "I have an idea for a second app. Should I start it?",
  "What is the capital of Mongolia?",
  "hey",
];

export interface Compared { question: string; shown: string[]; without: string; with: string; paise: number }

export async function compare(question: string, call?: RunDeps["call"]): Promise<Compared> {
  const shown = pickFor(SOMEONE, question).map(asSaid);
  const ask = (portrait: string[]) => runBot(
    { store: new MemoryBotStore(), ports: {}, shared: { on: async () => false }, portrait: async () => portrait, ...(call ? { call } : {}) },
    { bot: builtinBot("talk")!, userId: NOBODY, message: question, surface: "chat", capPaise: ONE_PAISE, ctx: { attachments: [], recent: [], mode: "text" } },
  );
  const [a, b] = await Promise.all([ask([]), ask(shown)]);
  return { question, shown, without: a.text, with: b.text, paise: a.paise + b.paise };
}

export async function main(argv: readonly string[], call?: RunDeps["call"], say: (s: string) => void = console.log): Promise<number> {
  const wanted = argv.map(Number);
  if (wanted.some((n) => !Number.isInteger(n) || n < 1 || n > QUESTIONS.length)) { say(`Numbers from 1 to ${QUESTIONS.length}, or nothing for all of them.`); return 1; }
  if (!call && !getConfig().OPENROUTER_API_KEY) { say("Not set: OPENROUTER_API_KEY."); return 2; }
  const cap = Number(process.env.COMPARE_MAX_PAISE) || 1000;
  let spent = 0;
  for (const n of wanted.length ? wanted : QUESTIONS.map((_, i) => i + 1)) {
    if (spent + 2 * ONE_PAISE > cap) { say(`Stopped at ${Math.round(spent)} paise.`); break; }
    const c = await compare(QUESTIONS[n - 1]!, call);
    spent += c.paise;
    say([`\n${n}. ${c.question}`, "", "WITHOUT", c.without, "", `WITH (${c.shown.length ? c.shown.join("; ") : "nothing: it had nothing to do with this"})`, c.with].join("\n"));
  }
  say(`\n${Math.round(spent)} paise in all. Better means: nearer to what this person needs, no longer, and never repeating what is known of them for its own sake.`);
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exitCode = await main(process.argv.slice(2));
