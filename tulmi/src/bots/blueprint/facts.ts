/**
 * WHAT IS REALLY THERE, READ BEFORE A BOT'S JOBS ARE THOUGHT THROUGH (think.ts): its sites and pages as they are now, what its apps can
 * do, and the rows it has. A way of working planned from these fits the owner's own site; one planned without them fits nobody's.
 *
 * Nothing is kept and nobody is asked. What a signed-in page said goes only into the thinking (docs/made-bots.md "Sites they are signed in to").
 */
import { neutral } from "../prompt.js";
import type { StoredBot } from "../types.js";
import { look, type LookDeps, type Looked } from "./look.js";
import type { BotRecord } from "./records.js";
import { sourceOf, sourceWords, type Blueprint, type Connection } from "./types.js";

export interface FactDeps extends LookDeps {
  /** What an app lets a bot do there; null when it is not connected. */
  tools?: (userId: string, app: string) => Promise<Array<{ name: string; description?: string }> | null>;
  rows?: (userId: string, bot: Pick<StoredBot, "id" | "blueprint">, table: string) => Promise<BotRecord[]>;
}

const PLACES = 6;
const PAGES = 8;
const PAGE_CHARS = 1_400;
const TOOLS = 14;
const ROWS = 3;
const cutTo = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n).replace(/[\ud800-\udbff]$/, "")}…` : s);

/** Each of its sites and pages once, looked at the way its own job will. */
async function places(d: FactDeps, userId: string, b: Blueprint, about: { name: string; task: string }): Promise<Looked[]> {
  const mine = b.connections.filter((c): c is Exclude<Connection, { kind: "app" }> => c.kind !== "app").slice(0, PLACES);
  const jobOf = (src: string) => b.jobs.find((j) => j.trigger.kind === "watch" && j.trigger.sources.includes(src)) ?? about;
  return (await Promise.all(mine.map((c) => look(d, userId, [c], [], jobOf(sourceOf(c))).catch(() => [] as Looked[])))).flat();
}

export async function factsOf(d: FactDeps, userId: string, bot: Pick<StoredBot, "id" | "name" | "purpose" | "blueprint">): Promise<string> {
  const b = bot.blueprint!;
  const [seen, apps, rows] = await Promise.all([
    places(d, userId, b, { name: bot.name, task: bot.purpose }),
    Promise.all(b.connections.flatMap((c) => (c.kind === "app" ? [c.id] : [])).map(async (id) => ({ id, tools: d.tools ? await d.tools(userId, id).catch(() => null) : null }))),
    Promise.all(b.tables.map(async (t) => ({ t, rows: d.rows ? await d.rows(userId, bot, t.key).catch(() => [] as BotRecord[]) : [] }))),
  ]);
  const parts = [
    ...seen.slice(0, PAGES).map((l) => `== ${sourceWords(l.source)}\n${l.text ? cutTo(l.text, PAGE_CHARS) : `(could not be read just now: ${l.down || "nothing on it"})`}`),
    ...apps.map((a) => `== App ${a.id}\n${a.tools ? a.tools.slice(0, TOOLS).map((t) => `- ${t.name}: ${cutTo((t.description ?? "").replace(/\s+/g, " "), 100)}`).join("\n") : "(not connected yet)"}`),
    ...rows.map(({ t, rows: r }) => `== Table ${t.key}\n${r.length ? `${r.length} rows. The newest:\n${r.slice(0, ROWS).map((x) => JSON.stringify(x.data)).join("\n")}` : "No rows yet."}`),
  ];
  return neutral(parts.join("\n\n"));
}
