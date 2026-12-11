/**
 * THE BOOK'S TOOLS: WHAT A BOT CAN DO WITH A PERSON'S BOOK.
 *
 *   book_keep     keep something they said that must come back exact
 *   book_find     look in the book before answering; money comes back already worked out
 *   book_change   mark one done, forget it, or fix it
 *
 * The descriptions are what make a bot use them well and cheaply, so they are short and say when. Whatever a model passes is
 * checked here by hand before the service sees it, and the service checks again (no secrets, the limits): a tool call is never
 * trusted. An amount may come as a number in major units or as the person's own words ("1.5k", "₹2 lakh").
 */
import type { ToolDef } from "../code/brain/types.js";
import { BOOK_KINDS, type Book, type BookClock, type BookKind, type ChangeArgs, type FindArgs, type KeepArgs } from "./types.js";
import { minorDigits, readAmount } from "./words.js";

const KIND = { type: "string", enum: [...BOOK_KINDS] };

export const BOOK_KEEP_TOOL: ToolDef = {
  name: "book_keep",
  description:
    "Keep something the person told you that must come back exact: money between them and someone (lent, borrowed, paid back), a thing lent or borrowed, a date, a promise, where something is, a line about someone in their life, or another note. "
    + "Call it when they tell you such a thing, even in passing, then say in a few words what you kept. Never a password, PIN, OTP or card number.",
  parameters: {
    type: "object", additionalProperties: false, required: ["kind"],
    properties: {
      kind: { ...KIND, description: "money, thing (lent or borrowed), date, promise, where (something is), person (a line about someone), note" },
      person: { type: "string", description: "The other person, as the user said it. money, thing, person need it." },
      what: { type: "string", description: "In their words: 'dinner', 'blue Kindle', 'Riya is allergic to peanuts', 'call the bank'. thing, date, promise, where, person, note need it." },
      amount: { type: "number", description: "money: the amount in major units (500, 12.5), a plain positive number. Leave it out when they paid back or settled everything." },
      currency: { type: "string", description: "money: ISO code, INR unless they said otherwise" },
      way: { type: "string", description: "money: lent (they owe the user more), borrowed (the user owes more), got_back (they paid the user back), paid_back (the user paid them back), settled (all square, no amount). thing: lent or borrowed. promise: mine or theirs." },
      place: { type: "string", description: "where: where it is" },
      day: { type: "string", description: "date: the day, YYYY-MM-DD, or --MM-DD for a birthday or anything yearly. money, thing, promise: a due day." },
      yearly: { type: "boolean", description: "date: comes round every year" },
    },
  },
};

export const BOOK_FIND_TOOL: ToolDef = {
  name: "book_find",
  description:
    "Look in their book before answering anything about money owed, things lent, dates, promises, where something is, or what they told you about someone. "
    + "Money comes back worked out exactly: say those amounts, never add up yourself.",
  parameters: {
    type: "object", additionalProperties: false,
    properties: {
      kind: { ...KIND, description: "Only this kind. Leave out to look at everything." },
      person: { type: "string", description: "Only entries with this person" },
      words: { type: "string", description: "Words the entry holds, e.g. 'passport'" },
      open: { type: "boolean", description: "Only what is still open (not returned, not kept)" },
    },
  },
};

export const BOOK_CHANGE_TOOL: ToolDef = {
  name: "book_change",
  description:
    "Change one entry in their book: mark it done (a thing is back, a promise is kept), forget it, or fix its words, place or day. Give the id from book_find, or last for the one just kept. Money cannot be marked done: keep a got_back or paid_back with book_keep.",
  parameters: {
    type: "object", additionalProperties: false,
    properties: {
      id: { type: "string", description: "The entry's id, as book_find showed it" },
      last: { type: "boolean", description: "The entry kept most recently, if that was in the last half hour" },
      done: { type: "boolean", description: "true: returned, kept, paid" },
      forget: { type: "boolean", description: "true: take it out of the book" },
      what: { type: "string" },
      place: { type: "string" },
      day: { type: "string", description: "YYYY-MM-DD or --MM-DD" },
    },
  },
};

export const BOOK_TOOLS: ToolDef[] = [BOOK_KEEP_TOOL, BOOK_FIND_TOOL, BOOK_CHANGE_TOOL];

type Out = { content: string; ok: boolean };
const fail = (content: string): Out => ({ content, ok: false });
const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const bool = (v: unknown): boolean | undefined => (typeof v === "boolean" ? v : undefined);
const isKind = (v: unknown): v is BookKind => typeof v === "string" && (BOOK_KINDS as readonly string[]).includes(v);

/** Run one of the book's tools for a person. The text goes back to the model; it is never more than the service said. */
export async function runBookTool(book: Book, userId: string, name: string, args: Record<string, unknown>, o: BookClock & { by: string }): Promise<Out> {
  const a = args && typeof args === "object" ? args : {};
  try {
    if (name === "book_keep") {
      if (!isKind(a["kind"])) return fail(`kind must be one of: ${BOOK_KINDS.join(", ")}.`);
      const k: KeepArgs = { kind: a["kind"] };
      const person = str(a["person"]); if (person) k.person = person;
      const what = str(a["what"]); if (what) k.what = what;
      const place = str(a["place"]); if (place) k.place = place;
      const way = str(a["way"]); if (way) k.way = way;
      const day = str(a["day"]); if (day) k.day = day;
      const yearly = bool(a["yearly"]); if (yearly !== undefined) k.yearly = yearly;
      const currency = str(a["currency"]); if (currency) k.currency = currency.toUpperCase();
      const raw = a["amount"];
      if (raw !== undefined && raw !== null && raw !== "") {
        if (typeof raw === "number") {
          if (!Number.isFinite(raw) || raw <= 0) return fail("amount must be a number greater than zero.");
          k.amount = raw;
        } else if (typeof raw === "string") {
          const read = readAmount(raw);
          if (!read) return fail(`I could not read "${raw.slice(0, 40)}" as an amount. Use a plain number like 500 or 12.5.`);
          k.amount = read.minor / 10 ** minorDigits(read.currency);
          if (!k.currency) k.currency = read.currency;
        } else return fail("amount must be a number.");
      }
      const said = await book.keep(userId, k, o);
      return { content: said.text, ok: said.ok };
    }
    if (name === "book_find") {
      const f: FindArgs = {};
      if (a["kind"] !== undefined) { if (!isKind(a["kind"])) return fail(`kind must be one of: ${BOOK_KINDS.join(", ")}.`); f.kind = a["kind"]; }
      const person = str(a["person"]); if (person) f.person = person;
      const words = str(a["words"]); if (words) f.words = words;
      const open = bool(a["open"]); if (open !== undefined) f.open = open;
      const said = await book.find(userId, f, o);
      return { content: said.text, ok: said.ok };
    }
    if (name === "book_change") {
      const c: ChangeArgs = {};
      const id = str(a["id"]); if (id) c.id = id;
      const last = bool(a["last"]); if (last !== undefined) c.last = last;
      const done = bool(a["done"]); if (done !== undefined) c.done = done;
      const forget = bool(a["forget"]); if (forget !== undefined) c.forget = forget;
      if (a["what"] !== undefined) { const w = str(a["what"]); if (!w) return fail("what cannot be empty."); c.what = w; }
      if (a["place"] !== undefined) { const p = str(a["place"]); if (!p) return fail("place cannot be empty."); c.place = p; }
      const day = str(a["day"]); if (day) c.day = day;
      if (!c.id && !c.last) return fail("Give the entry's id, or last for the one just kept.");
      const said = await book.change(userId, c, o);
      return { content: said.text, ok: said.ok };
    }
  } catch {
    return fail("The book could not be reached just now. Say so, and try again in a moment.");
  }
  return fail(`There is no tool called ${name}.`);
}
