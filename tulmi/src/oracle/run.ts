/**
 * A TURN WITH THE ORACLE: THE PERSON'S SKY, THE TURNS BEFORE, AND THE ROUTE THE LAST QUESTION TOOK, SENT TO THE ORACLE'S SERVICE.
 *
 *   runOracle(deps, req) -> BotAnswer          bots/run.ts sends Chamen's turns here; every other bot runs the usual loop
 *
 *   0. who           whoever is picked on Chamen's page (people.ts readFor): themselves, someone they added, or a chart shared with them. One
 *                    chat: each question is read against the one picked when it is asked
 *   1. the sky       when and where they were born (store.ts), read only once it is whole (the cards keep the when first), with their name and
 *                    gender from the profile (the About you card's, or Chamen's last card). Not known yet and the message holds it ("13 July
 *                    1994, 9:30 am, Mumbai")? It is read (birth.ts), the place found (places/), kept, and said back in the notes. Still no whole
 *                    sky: there is no reading. The engine is not asked, nothing is charged, and the answer sends them to the cards
 *   1b. one system   "/vedic will I move?" (systems.ts): the question goes to the service with that system, which reads through it alone. A
 *                    /name Chamen does not know is answered with the ones it does, before anything is asked or charged
 *   2. the turns     what the bot's thread kept (memory.ts), as for any bot; an API caller sends its own
 *   3. the answer    the service (worker.ts), streamed: its words go out as they come, then the route is kept for the next turn
 *   4. memory        after an owner's chat turn, as for any bot
 *
 * THE MONEY: one answer is a few rupees (the reply on Sonnet 5.5 at low thinking, and the small calls before it); the service reports it in
 * dollars and it is turned into paise here. A request whose cap cannot cover one answer is refused before anything is asked (402).
 */
import { goLink } from "../bots/cards.js";
import { createHash } from "node:crypto";
import { DEFAULT_USD_INR, usdToPaise } from "../code/brain/money.js";
import { places as defaultPlaces } from "../places/index.js";
import type { Place } from "../places/types.js";
import { memoryFor, recentTurnsOf, rememberTurn } from "../bots/memory.js";
import { scrub, type RunDeps, type RunRequest } from "../bots/run.js";
import { BotError, type BotAnswer } from "../bots/types.js";
import type { AuthedUser } from "../auth/supabase.js";
import { getProfile } from "../profile/store.js";
import { isComplete, readBirth, skyLine, skyOf, type Sky } from "./birth.js";
import { namedIn, readFor, readOther } from "./people.js";
import { needButton } from "../botsBots/needs.js";
import { bareAsk, isDrawn, labelOf, menuText, systemOf } from "./systems.js";
import { oracleStore, type OracleStore } from "./store.js";
import { oracleWorker, OracleUnavailable, type OraclePerson, type OracleWorker } from "./worker.js";

export const ORACLE_SLUG = "oracle";
/** The least one answer needs, in paise (about 2.3 US cents for the reply and the calls before it). */
export const ORACLE_MIN_PAISE = 250;

export interface OracleDeps {
  store?: OracleStore;
  /** Null: not set up (no ORACLE_WORKER_URL / ORACLE_WORKER_SECRET). */
  worker?: OracleWorker | null;
  places?: { place(q: string): Promise<Place | null> };
  fx?: number;
  /** Their name and gender (the profile's when not given). */
  person?: (userId: string) => Promise<OraclePerson | null>;
}

/** Their name and gender as the profile has them: "other", and anything unknown, is left out (the engine reads only male and female). */
export async function profilePerson(userId: string): Promise<OraclePerson | null> {
  const p = await getProfile({ id: userId } as AuthedUser);
  const name = p.fullName?.trim().slice(0, 80);
  const gender = p.gender === "male" || p.gender === "female" ? p.gender : undefined;
  return name || gender ? { ...(name ? { name } : {}), ...(gender ? { gender } : {}) } : null;
}

/** What it says instead of a reading while it has no whole chart (no model is asked for these). */
export const NEEDS_SKY = "To read this, I need to know when and where you were born: the date, the time and the town. Chamen's cards ask for them. Then ask me again.";
export const NEEDS_PLACE = "I have the day you were born, but not the town yet. Add it on Chamen's card, then ask me again.";
export const FOUND_NOT = "I couldn't find that birthplace on the map. Try the nearest city, or pick it on Chamen's card.";

/** "10:42 am" at the asker's clock (India's when the device sent no offset, as everywhere else). */
export function clockAt(ms: number, tzOffsetMinutes?: number): string {
  const tz = typeof tzOffsetMinutes === "number" && Number.isFinite(tzOffsetMinutes) ? tzOffsetMinutes : 330;
  const d = new Date(ms + tz * 60_000);
  const h = d.getUTCHours(), m = d.getUTCMinutes();
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}

/** The service is told who is asking only as a hash: enough to keep one model for one person's conversation, nothing more. */
export const sessionOf = (userId: string): string => `oracle:${createHash("sha256").update(`oracle:${userId}`).digest("hex").slice(0, 24)}`;

/** Birth details in the message, made into a sky (the place found), or null. */
export async function skyFromWords(words: string, find: (q: string) => Promise<Place | null>): Promise<{ sky: Sky | null; missing: "date" | "place" | "found" | null }> {
  const read = readBirth(words);
  if (!read) return { sky: null, missing: "date" };
  if (!read.placeWords) return { sky: null, missing: "place" };
  const place = await find(read.placeWords).catch(() => null);
  if (!place) return { sky: null, missing: "found" };
  return { sky: skyOf(read, place), missing: null };
}

export async function runOracle(d: RunDeps & { oracle?: OracleDeps }, r: RunRequest): Promise<BotAnswer> {
  const now = d.now ?? Date.now;
  const t0 = now();
  const bot = r.bot;
  const emit = r.emit ?? (() => undefined);
  const worker = d.oracle?.worker !== undefined ? d.oracle.worker : oracleWorker();
  if (!worker) throw new BotError("not_configured", "Chamen isn't set up on this server yet.", 503);
  if (r.capPaise < ORACLE_MIN_PAISE) {
    throw new BotError("budget", "One answer from Chamen costs more than this bot has left today. It starts again tomorrow.", 402);
  }
  const store = d.oracle?.store ?? oracleStore();
  const find = (d.oracle?.places ?? defaultPlaces()).place.bind(d.oracle?.places ?? defaultPlaces());
  const remember = r.surface === "chat" || r.surface === "command";
  const notes: string[] = [];

  // "/vedic will I move?" reads through that one system (systems.ts). A /name Chamen does not know is answered with the ones it does: no charge.
  const asked = systemOf(r.message);
  if (asked && "unknown" in asked) {
    const text = menuText(asked.unknown);
    r.onText?.(text);
    emit({ t: "text", text });
    const out: BotAnswer = {
      bot: { slug: bot.slug, name: bot.name, colour: bot.colour, builtin: bot.ownerId === null },
      text, paise: 0, tools: [], approvals: [], artifacts: [], opens: [], notes: [], ...(r.pickedBy ? { pickedBy: r.pickedBy } : {}), ms: now() - t0,
    };
    emit({ t: "result", result: out });
    return out;
  }
  const chosen = asked && "system" in asked ? asked.system : null;
  const question = chosen ? asked!.rest || bareAsk(chosen) : r.message;

  /** Said instead of a reading (no model, no charge), with the button for what it needs first (botsBots/needs.ts). */
  const said0 = (text: string, opens: BotAnswer["opens"]): BotAnswer => {
    r.onText?.(text);
    emit({ t: "text", text });
    const out: BotAnswer = {
      bot: { slug: bot.slug, name: bot.name, colour: bot.colour, builtin: bot.ownerId === null },
      text, paise: 0, tools: [], approvals: [], artifacts: [], opens, notes: [], ...(r.pickedBy ? { pickedBy: r.pickedBy } : {}), ms: now() - t0,
    };
    emit({ t: "result", result: out });
    return out;
  };

  emit({ t: "status", stage: "reading" });
  const [row, mem, profile] = await Promise.all([
    store.get(r.userId).catch(() => null),
    remember ? memoryFor(d.store, r.userId, bot.id).catch(() => ({ facts: [], thread: null })) : Promise.resolve({ facts: [], thread: null }),
    (d.oracle?.person ?? profilePerson)(r.userId).catch(() => null),
  ]);
  // Who this question is about: someone it names ("@" in Talk, or a name of one they added), else the one picked on the page
  // (themselves unless they picked someone).
  const named = namedIn(question, row?.others ?? [], profile?.name);
  // A name that is none of theirs: said so, with the way to add them, and not read against whoever is picked. Talk picks the
  // question up by itself once they are added (botsBots/needs.ts), and then the name finds them.
  if (named.name) {
    const text = `${named.name} isn't one of your people in Chamen yet. Add them with when and where they were born, and I'll read for them.`;
    return said0(text, [needButton({ kind: "birth_person" }, `Add ${named.name}`)]);
  }
  const who = named.person ? readOther(named.person) : await readFor(r.userId, profile, store);
  const person = who.person;

  if (!who.own && !who.sky) {
    const text = `I don't have all of ${who.name}'s birth details yet, so I can't read for them. Add the rest of theirs, and I'll read for them.`;
    return said0(text, [needButton({ kind: "birth_person", ref: who.ref }, `Add ${who.name}'s details`)]);
  }
  if (!who.own) notes.push(`Read for ${who.name}.`);

  // Birth details in the message: kept as their OWN when there were none yet, or when a whole new set is given (never while reading for
  // someone else: those are theirs, not the person's).
  let sky: Sky | null = who.own ? (isComplete(row?.sky) ? row!.sky as Sky : null) : who.sky;
  let route = row?.route ?? null;
  const said = who.own ? await skyFromWords(r.message, find) : { sky: null, missing: null };
  if (said.sky && remember) {
    sky = said.sky;
    route = null;
    await store.setSky(r.userId, sky, now()).catch(() => undefined);
    notes.push(`Kept your birth details: ${skyLine(sky)}.`);
  }

  // No reading without a chart: the engine is not asked and nothing is charged. They are sent to the cards (Chamen's page) instead.
  if (!sky) {
    const text = said.missing === "found" ? FOUND_NOT : row?.sky ? NEEDS_PLACE : NEEDS_SKY;
    return said0(text, [needButton({ kind: "birth" }, row?.sky ? "Add your birthplace" : "Add your birth details")]);
  }

  // In Talk the conversation is the THREAD's (as runBot reads it): "and next month?" after a reading there is a follow-up to it,
  // even when Chamen's own thread holds an older talk. Another bot's answer is said to be that bot's.
  const thread = (r.ctx?.recent ?? []).filter((t) => t.answer).flatMap((t) => [
    { role: "user" as const, content: t.said },
    { role: "assistant" as const, content: t.by && t.by !== bot.slug ? `(${t.by} answered) ${t.answer!}` : t.answer! },
  ]);
  const history = r.history?.length ? r.history : thread.length ? thread : remember && !r.fresh ? recentTurnsOf(mem.thread) : [];
  let answer;
  try {
    answer = await worker.answer({
      message: question, history, sky, person, route, session: sessionOf(who.own ? r.userId : `${r.userId}:${who.ref}`), ...(chosen ? { system: chosen.id } : {}),
    },
      (e) => { if (e.t === "status") emit(e); else r.onText?.(e.text); }, r.signal);
  } catch (err) {
    if ((err as { name?: unknown } | null)?.name === "AbortError") throw err;
    const message = err instanceof OracleUnavailable ? err.message : "Chamen couldn't be reached just now. Nothing was lost; try again in a moment.";
    throw new BotError("model_down", message, 503);
  }
  await store.setRoute(r.userId, answer.route ?? null, now()).catch(() => undefined);
  // What to open next (reels.ts), kept for the page to show under this answer: for the chart this question was read for.
  if (remember) await store.setSuggest(r.userId, { ref: who.ref, items: answer.suggestions ?? [], at: now() }, now()).catch(() => undefined);

  let paise = usdToPaise(answer.usd, d.oracle?.fx ?? DEFAULT_USD_INR);
  const clean = scrub(answer.text || "I couldn't put an answer together. Ask it a little differently.");
  if (clean.cleaned) { notes.push("Part of the reply was left out: it looked like it held a secret."); r.onReset?.(); }
  const text = clean.text;
  if (answer.shells) {
    const up = answer.shells.filter(Boolean).length;
    notes.push(`Thrown for you: ${up} of 16 shells mouth up${answer.cast?.picks[0]?.name ? ` (${answer.cast.picks[0].name})` : ""}.`);
  } else if (answer.cast?.picks.length) {
    notes.push(`Drawn for you (${answer.cast.title}): ${answer.cast.picks.map((p) => `${p.position}, ${p.name}${p.reversed ? " reversed" : ""}`).join("; ")}.`);
  }
  if (chosen && !isDrawn(chosen)) notes.push(`Read only through ${labelOf(chosen)}.`);
  if (answer.moment) notes.push(`Read from the minute you asked, ${clockAt(answer.moment.atMs, r.tzOffsetMinutes)}.`);
  emit({ t: "text", text });

  if (remember && !r.signal?.aborted) {
    const learned = await rememberTurn(
      { store: d.store, ...(d.call ? { call: d.call } : {}), ...(d.gateway ? { gateway: d.gateway } : {}), ...(d.now ? { now: d.now } : {}), ...(d.shared ? { shared: d.shared } : {}) },
      { userId: r.userId, botId: bot.id, said: r.message, answered: text, leftPaise: Math.max(0, r.capPaise - paise), ...(r.signal ? { signal: r.signal } : {}) },
    ).catch(() => null);
    if (learned) paise += learned.paise;
  }

  // In Xobe the notes are not drawn, and what was drawn, thrown or kept is part of the answer: said under it. "Go deeper" (reels.ts) is
  // on Chamen's page under the answer; here it is the first two as cards, each opening its reel.
  const xobe = r.everyApp === true && remember && !r.work;
  const told = xobe && notes.length ? `${text}\n\n${[...new Set(notes)].join("\n")}` : text;
  const deeper = xobe ? (answer.suggestions ?? []).slice(0, 2).map((i) => goLink("reel", i.label, { ref: i.id, line: `${i.system} · ${i.line}` })) : [];
  const out: BotAnswer = {
    bot: { slug: bot.slug, name: bot.name, colour: bot.colour, builtin: bot.ownerId === null },
    text: told, paise, tools: [], approvals: [], artifacts: [], opens: deeper, notes: [...new Set(notes)],
    ...(r.pickedBy ? { pickedBy: r.pickedBy } : {}), ms: now() - t0,
  };
  emit({ t: "result", result: out });
  return out;
}
