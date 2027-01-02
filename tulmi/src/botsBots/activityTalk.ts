/**
 * ACTIVITIES: WHAT ASK DID ON THEIR COMPUTER, AND WHAT TALK FOUND, PICKED OR MADE (docs/activities.md "What X0 did when it was asked").
 *
 *   talkRows(input, bot)  ->  WorkItem[]     called by activityWork.ts workFrom, whose rows these are among
 *
 * MOST OF WHAT X0 DOES IS ASKED FOR IN ONE SENTENCE, and leaves no record of its own the way a film or a job does. Without these a week of it was a tab with nothing on it.
 * Each is one row, from what is kept already:
 *
 *   found    a thing looked into on a site and compared (sites/research), an order picked for them, flights or hotels found, links ready to open, a table or a chart made
 *   did      what an Ask run on their computer came to, in the words it ended with
 *   order    a cart filled for them on a site
 *   errand   a job of several parts X0 took on (src/errands)
 *   talk     the plain answers of a day, counted: one quiet row, however many there were. Not a word of them: Talk has those
 *
 * WHAT HAS A RECORD OF ITS OWN SPEAKS FOR ITSELF. A turn that made a picture, started a job, waits for a yes or a payment is that thing's row (activityWork.ts) and
 * none here; an order that was placed speaks for its cart, and a cart for the picks it came from; a task sent to the computer speaks for the run that did it, and what a bot
 * made and left in Talk for the run that handed it over.
 *
 * WHAT IT CAME TO, BY RULE. The line is read off the record: the site that was looked on and the one that was picked, how many links there are. Ask's own closing words are
 * the one line that was written for them, so they are drawn as they came, and not at all where there is an amount in them. "Looking on Flipkart" is said only for as long
 * as a look can take; after that it did not finish.
 *
 * DONE IS WHAT WAS DONE. A run ends the same way whether it did the thing or says it could not: "I couldn't find Riya's number" is one that did not work, and is never
 * counted among the things done (undone). One that ended with a question of its own, and a reply in Talk that only asks back, came to nothing yet.
 *
 * NOTHING THAT WAS NOT MEANT TO BE KEPT. An ask from a private window or a private app was never written down (context/keep.ts), so it cannot be here. Words that hold a
 * password or a code are not put on a list, and a sum they said ("under 20k") is taken out of the name.
 *
 * THE NAME IS WHAT THEY ASKED, and a tap opens the talk it was asked in (`chat`), or its own page (activityOne.ts).
 *
 * Pure.
 */
import { secretish } from "../context/keep.js";
import { SCREENS } from "../experience/bots/ids.js";
import { v, w, type Line, type Phrase } from "../experience/say.js";
import { readByRules } from "../front/rules.js";
import type { Block } from "../show/types.js";
import { readOrderToken } from "../sites/history/token.js";
import type { ResearchState } from "../sites/research/types.js";
import { DAY, dayKey, HOUR, MIN } from "./activityWhen.js";
import { count, named, sumIn, trim, withoutSum } from "./activityWords.js";
import type { ActivityBot, WorkComputer, WorkInput, WorkItem } from "./activityWork.js";
import type { ChatTurn } from "./chat.js";
import { PAGE_SCHEME } from "./needs.js";

// ===================================================================== what is handed in

/** A thing they named, looked into on a site (sites/research). `site`: its name. `pick`: the first of what it offered. */
export interface WorkResearch { want: string; site: string; host: string; state: ResearchState; at: number; pick?: string }
/** A cart X0 filled for them. `name`: the site's. */
export interface WorkCart { id: string; site: string; name: string; title: string; at: number }
/** An Ask run on their computer that was kept: what they said, the words it ended with, and whether it did something there or only answered. */
export interface WorkAsk { id: string; said: string; result: string; acted: boolean; at: number }
/** A job of several parts X0 took on. */
export interface WorkErrand {
  id: string; title: string; state: "working" | "done" | "stopped"; createdAt: number; updatedAt: number;
  /** When its server looks at it next. */
  nextAt: number;
  steps: ReadonlyArray<{ state: string; needsAt?: number; work?: { waits?: string }; at?: number }>;
}

// ===================================================================== how long each can stand

/** Looking on a site takes a minute or two; its phone may have been put away meanwhile. */
const LOOK_MS = 10 * MIN;
/** A cart filled this long after the picks is their cart, and an order placed this long after a cart is that cart. */
const CART_MS = 3 * HOUR, PLACED_MS = 6 * HOUR;
/** A task for the computer is made, and Talk says so, within this long of each other. */
const SENT_MS = 10_000;
/** A run on the computer ends no longer than this from when its task says it did. */
const SAME_RUN_MS = 10 * MIN;
/** What a run on the computer handed to a bot is put in Talk by it no longer than this before the run ends (agent/botDoor.ts). */
const HANDED_MS = 2 * MIN;
/** Nothing was written on a job for this long, and nothing is set for later: nobody is on it. */
const ERRAND_MS = HOUR;
/** What a job needs before it can go on is waited for this long (errands/service.ts). */
const ERRAND_WAIT_MS = DAY;

// ===================================================================== small things

type Bot = (slug: string) => ActivityBot;

/** What they asked, as a name: no sum in it, and nothing where the words are not for a list. */
const askName = (said: string): string => (secretish(said) ? "" : named(withoutSum(said)));
/** The same for a row, which is there also where a sum, or a photo, was all they said; null: the words are not for a list. */
const titled = (...said: string[]): Pick<WorkItem, "title" | "head"> | null => {
  if (said.some(secretish)) return null;
  const title = said.map(askName).find(Boolean);
  return title ? { title } : { title: "Something you asked for", head: w("Something you asked for") };
};
const same = (a: string, b: string): boolean => a.replace(/\s+/g, " ").trim().toLowerCase() === b.replace(/\s+/g, " ").trim().toLowerCase();
/** A name from a page or a site, short, and never one with a sum in it. */
const short = (s: string | undefined, n = 40): Line => { const t = trim(s, n); return t && !sumIn(t) ? [v(t)] : []; };

/** "Hi", "thanks", "ok": nothing was asked. */
const greeting = (said: string): boolean => readByRules(said, { mode: "text", recent: [], attachments: [] }).signals.includes("chat:greeting");

/** Nothing but a question of its own: "Which city?". It is not an answer, and nothing was done. */
const asksBack = (text: string): boolean => /^[^.!?।]+\?$/.test(text.trim());

/** "I couldn't open it", "nahi khul paya", "नहीं मिला": it, or some of it, was not done. */
const CANT = /\b(?:couldn['’]?t|can['’]?t|could not|cannot|can not|wasn['’]?t able|not able|unable)\b|\bnah?in?\s+(?:\w+\s+)?(?:pa+y[aei]|sak[aei]|mil[aei])\b|नहीं\s+(?:[\p{L}\p{M}]+\s+)?(?:पा|सक|मिल)/iu;
/** Said of the whole of it: how the first words begin in English, how they end in Hindi. (`Playing "Can't Stop"` is a song, and it plays.) */
const NONE = /^(?:(?:I|We|It|X0|That|This)(?: was| am|['’]m)?\s+)?(?:still\s+|just\s+)?(?:[Cc]ould(?:n['’]?t| not)|[Cc]an(?:['’]?t|not| not)|(?:wasn['’]?t|[Nn]ot) able|[Uu]nable)\s+[a-z]|\bcould(?:n['’]?t| not) be\b|\b[Nn]ah?in?\s+(?:\w+\s+)?(?:pa+y[aei]|sak[aei]|mil[aei])\b|नहीं\s+(?:[\p{L}\p{M}]+\s+)?(?:पा|सक|मिल)/u;
/** The rest of it came right. */
const STILL = /\b(?:but|so|instead|lekin|magar)\b|लेकिन|मगर/iu;
/** What the words a run ended with say of it: that none of it was done, or not all of it; null, nothing of the kind. */
function undone(said: string): "all" | "part" | null {
  if (!CANT.test(said)) return null;
  const first = said.trim().replace(/^(?:i['’]?m\s+)?(?:sorry|unfortunately|maaf)\b[\s,.!-]*/i, "").split(/[.,;:!?।]|\s[-–—]\s/)[0]!.trim();
  return NONE.test(first.charAt(0).toUpperCase() + first.slice(1)) && !STILL.test(said) ? "all" : "part";
}

/** The blocks of a drawing, those inside its boxes too. */
const blocksOf = (list: readonly Block[]): Block[] => list.flatMap((b) => [b, ..."children" in b && b.children ? blocksOf(b.children) : []]);
/** What was made under an answer that is a thing to come back to: rows and columns, a chart, a drawing. */
function drawn(t: ChatTurn): Phrase | null {
  const kinds = new Set(blocksOf(t.show?.blocks ?? []).map((b) => b.type));
  return kinds.has("chart") ? w("Made a chart") : kinds.has("table") ? w("Made a table") : kinds.has("draw") ? w("Made a drawing") : null;
}

/** It left something that has a record, and so a row, of its own. */
const hasOwn = (t: ChatTurn): boolean => {
  const d = t.did;
  return !!(d && (d.job || d.upi || d.need || d.needs || d.routine || d.made || d.errand || d.computer)) || t.approvals.length > 0 || !!t.images?.length || t.opens.some((x) => /^upi:/i.test(x.url) || x.url.startsWith(PAGE_SCHEME));
};

// ===================================================================== a turn of Talk

interface Found { line: Line; state: WorkItem["state"]; title?: string; /** The site it would be bought on: a cart or an order there speaks for it. */ on?: string }

/** What a turn found, picked or made; null: it only answered. */
function foundIn(t: ChatTurn, i: WorkInput): Found | null {
  const d = t.did ?? {};
  const r = d.research ? i.research?.get(d.research) : undefined;
  if (r) {
    const site = { site: r.site };
    const title = r.want;
    if (r.state === "done" && r.pick) return { title, on: r.host, state: "done", line: [w("Compared on {site}", site), ...short(r.pick)] };
    if (r.state === "done" || r.state === "failed") return { title, on: r.host, state: "failed", line: [w("Nothing found on {site}", site)] };
    if (r.state === "asking") return null; // It waits for where they are, and says so where it was asked.
    return i.now - Math.max(r.at, t.at) < LOOK_MS ? { title, on: r.host, state: "working", line: [w("Looking on {site}", site)] } : { title, on: r.host, state: "failed", line: [w("Didn't finish")] };
  }
  const [pick] = d.order ? readOrderToken(d.order) : [];
  if (pick) return { on: pick.site, state: "done", line: [w("Picked for you"), ...short(pick.place)] };
  if (d.finds) return { state: "done", line: [w("Found for you")] };
  const links = t.opens.filter((x) => /^https:/i.test(x.url)).length;
  // What it is ready to do there is the link's to say: a search, a message, a booking. It has not been done.
  if (links) return { state: "done", line: [w("Ready to open"), count(links, "{n} link", "{n} links")] };
  const made = drawn(t);
  return made ? { state: "done", line: [made] } : null;
}

// ===================================================================== a job of several parts

const OVER: ReadonlySet<string> = new Set(["done", "failed", "declined", "unsure", "skipped"]);

function errandRow(e: WorkErrand, chat: string, i: WorkInput, bot: Bot): WorkItem | null {
  const title = askName(e.title);
  const all = e.steps.length, did = e.steps.filter((s) => s.state === "done").length, over = e.steps.filter((s) => OVER.has(s.state)).length;
  const base = { id: `ask:e-${e.id}`, kind: "errand" as const, ref: e.id, group: "asked" as const, bot: bot("tailzu"), chat, ...(title ? { title } : { title: "A job for X0", head: w("A job for X0") }) };
  if (e.state === "stopped") return { ...base, at: e.updatedAt, state: "stopped", line: [w("You stopped it")] };
  if (e.state === "done") {
    if (!did) return { ...base, at: e.updatedAt, state: "failed", line: [w("Couldn't do it")] };
    return { ...base, at: e.updatedAt, state: "done", ...(did < all ? { part: true as const } : {}), line: [did < all ? w("{n} of {of} parts done", { n: did, of: all }) : w("Done")] };
  }
  const parts = all > 1 ? { progress: { at: over, of: all } } : {};
  const needs = e.steps.filter((s) => s.state === "needs");
  if (needs.length) {
    const until = Math.max(...needs.map((s) => s.needsAt ?? e.updatedAt)) + ERRAND_WAIT_MS;
    if (until > i.now) return { ...base, at: e.updatedAt, until, state: "needs", line: [w("Needs something from you first")] };
  }
  // Its maker has a question, or a storyboard to be looked at (src/errands/makers.ts): told in the talk.
  if (e.steps.some((s) => s.state === "making" && s.work?.waits)) return { ...base, ...parts, at: e.updatedAt, state: "needs", line: [w("Needs something from you first")] };
  // The yes itself is the change's own row, under Needs you.
  if (e.steps.some((s) => s.state === "asking")) return i.now - e.updatedAt < ERRAND_WAIT_MS ? { ...base, ...parts, at: e.updatedAt, state: "held", line: [w("Waiting for your yes")] } : { ...base, at: e.updatedAt, state: "failed", line: [w("Didn't finish")] };
  // The rest of it is for a time they named, or for the next try: it goes on by itself then.
  if (e.nextAt > i.now && !e.steps.some((s) => s.state === "doing" || s.state === "making")) return { ...base, ...parts, at: e.updatedAt, state: "held", line: [w("Waits for its time")] };
  if (i.now - Math.max(e.updatedAt, e.nextAt) >= ERRAND_MS) return { ...base, at: e.updatedAt, state: "failed", ...(did ? { part: true as const } : {}), line: [w("Didn't finish")] };
  return { ...base, ...parts, at: e.createdAt, state: "working", line: [w("Doing it now")] };
}

// ===================================================================== an Ask run on their computer

/** A task they sent there from the phone is that task's row (activityWork.ts computerRow). */
const sentThere = (a: WorkAsk, list: readonly WorkComputer[]): boolean =>
  list.some((t) => same(t.goal, a.said) && a.at >= t.createdAt && a.at <= (t.endedAt ?? t.updatedAt) + SAME_RUN_MS);

function didRow(a: WorkAsk, bot: Bot): WorkItem | null {
  const name = titled(a.said);
  if (!name) return null;
  const said = secretish(a.result) ? "" : trim(a.result, 120);
  const not = undone(a.result);
  return {
    id: `ask:did-${a.id}`, kind: "did", ref: a.id, group: "asked", bot: bot("tailzu"), ...name, at: a.at, state: not === "all" ? "failed" : "done", ...(not === "part" ? { part: true as const } : {}),
    // Its last words are what it came to ("Sent to Mom on WhatsApp."). A bare "Done." says nothing the row does not.
    line: [said && !sumIn(said) && !/^done[.!]?$/i.test(said) ? v(said.replace(/[.।]$/, "")) : w(not === "all" ? "Couldn't do it on your computer" : "Done on your computer")],
  };
}

// ===================================================================== the plain answers of a day

interface Answers { at: number; talk: number; there: number }

function quietRow(day: string, n: Answers, bot: Bot): WorkItem {
  const all = n.talk + n.there;
  return {
    id: `ask:day-${day}`, kind: "talk", ref: day, group: "asked", bot: bot("tailzu"), at: n.at, state: "done", quiet: true, chat: "",
    title: all === 1 ? "1 question answered" : `${all} questions answered`, head: count(all, "{n} question answered", "{n} questions answered"),
    line: [...(n.talk ? [w("In Talk")] : []), ...(n.there ? [w("On your computer")] : [])],
  };
}

// ===================================================================== all of it

export function talkRows(i: WorkInput, bot: Bot): WorkItem[] {
  const turns = i.turns ?? [], carts = i.carts ?? [], orders = i.orders ?? [], asks = i.asks ?? [], computer = i.computer ?? [];
  const out: WorkItem[] = [];
  const days = new Map<string, Answers>();
  const answered = (at: number, where: "talk" | "there"): void => {
    const k = dayKey(at, i.tz), d = days.get(k) ?? { at: 0, talk: 0, there: 0 };
    d[where] += 1; d.at = Math.max(d.at, at);
    days.set(k, d);
  };
  const placedAfter = (host: string, at: number): boolean => orders.some((o) => o.site === host && o.at >= at && o.at - at <= PLACED_MS);

  // The words a turn answers are the last of theirs before it, in the same talk.
  const said = new Map<string, { text: string; fresh: boolean }>();
  const opened = new Map<string, string>();
  /** What was asked, when it was answered, and whether that left a row: a run on the computer that handed it to a bot is the same thing. */
  const heard: Array<{ said: string; at: number; row: boolean }> = [];
  for (const t of turns) {
    const talk = t.session ?? "";
    if (t.role === "me") { said.set(talk, { text: t.text, fresh: true }); continue; }
    if (t.did?.errand) opened.set(t.did.errand, talk);
    const ask = said.get(talk);
    const first = !!ask?.fresh;
    if (ask) ask.fresh = false;
    if (!ask) continue;
    const own = hasOwn(t), got = own ? null : foundIn(t, i);
    heard.push({ said: ask.text, at: t.at, row: own || !!got });
    if (own) continue;
    if (!got) {
      // Handed to their computer that moment: the task has its own row, which says where it stands, and nothing was answered here.
      const sent = computer.some((c) => Math.abs(c.createdAt - t.at) < SENT_MS);
      if (first && !sent && !t.did?.research && !greeting(ask.text) && !asksBack(t.text)) answered(t.at, "talk");
      continue;
    }
    if (got.on && (placedAfter(got.on, t.at) || carts.some((c) => c.site === got.on && c.at >= t.at && c.at - t.at <= CART_MS))) continue;
    const name = titled(...(got.title ? [got.title] : []), ask.text);
    if (!name) continue;
    out.push({ id: `ask:t-${t.id}`, kind: "found", ref: t.id, group: "asked", bot: bot(t.by?.slug ?? "tailzu"), ...name, at: t.at, state: got.state, line: got.line, chat: talk });
  }

  for (const c of carts) {
    if (placedAfter(c.site, c.at)) continue;
    const title = named(withoutSum(c.title));
    out.push({
      id: `order:cart-${c.id}`, kind: "order", ref: c.site, group: "asked", bot: bot("tailzu"), title: title || c.name, at: c.at, state: "done",
      line: [w("Cart filled"), ...(title ? [v(c.name)] : [])], open: { screenId: SCREENS.sitePortrait, params: { site: c.site } },
    });
  }

  for (const e of i.errands ?? []) { const row = errandRow(e, opened.get(e.id) ?? "", i, bot); if (row) out.push(row); }

  for (const a of asks) {
    if (sentThere(a, computer) || (a.acted && asksBack(a.result))) continue;
    if (heard.some((h) => (h.row || !a.acted) && a.at >= h.at && a.at - h.at <= HANDED_MS && same(h.said, a.said))) continue;
    if (!a.acted) { if (!greeting(a.said)) answered(a.at, "there"); continue; }
    const row = didRow(a, bot);
    if (row) out.push(row);
  }

  // The talk is read back so far and no further: the day it stops in was not read whole, and a number for it would be a wrong one.
  const cut = i.turnsCut && turns[0] ? dayKey(turns[0].at, i.tz) : "";
  for (const [day, n] of days) if (day !== cut) out.push(quietRow(day, n, bot));
  return out;
}
