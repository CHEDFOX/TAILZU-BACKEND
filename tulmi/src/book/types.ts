/**
 * A PERSON'S BOOK: THE THINGS THEY TELL X0 TO KEEP, BY KIND, AND READ BACK EXACTLY (docs/book.md).
 *
 * Their bots already learn short lines about them (bots/memory.ts, you/space.ts). Those are for colour: a preference, a routine.
 * The book is for things that must come back EXACT and be added up: who owes whom how much, what was lent to whom, the day of a
 * birthday, where the passport is, what was promised. So every entry has a kind and the fields that kind needs, and every answer
 * about money is worked out by code from the entries, never by a model from memory.
 *
 *   money     money between them and one other person. Each entry is ONE movement, signed: + they owe the person more, - the person
 *             owes them more. "Rahul owes me 500", then "he gave 200 back", then "how much does Rahul owe me?" is +500, -200: 300.
 *   thing     a thing lent or borrowed: "Amit has my blue Kindle". Done when it is back.
 *   date      a day to remember: a birthday, an anniversary, a renewal. A yearly one has no year ("--03-14").
 *   promise   what the person promised someone, or someone promised them, maybe by a day. Done when it is kept.
 *   where     where something is: "the passport is in the blue drawer".
 *   person    a line about someone in their life: "Riya is allergic to peanuts".
 *   note      anything else worth keeping word for word that is none of these.
 *
 * PRIVATE TO THE PERSON. Only their own built-in bots, in their own chat, may read or write it (never a bot they made, never an API
 * caller, never a group); it is never put in a prompt unless their own turn asked a bot to look; it goes with their data and their
 * account. Never a password, a PIN, an OTP, a card number or anything secret: the code refuses those whatever a model asked.
 */

export const BOOK_KINDS = ["money", "thing", "date", "promise", "where", "person", "note"] as const;
export type BookKind = (typeof BOOK_KINDS)[number];

/**
 * How money moved, from the person's side.
 *   lent       they gave someone money, or paid for them: that person owes them more        (+)
 *   borrowed   someone gave them money, or paid for them: they owe that person more          (-)
 *   got_back   that person paid them back                                                    (-)
 *   paid_back  they paid that person back                                                    (+)
 *   settled    square with that person: the code writes one movement of minus the balance, per currency
 */
export const MONEY_WAYS = ["lent", "borrowed", "got_back", "paid_back", "settled"] as const;
export type MoneyWay = (typeof MONEY_WAYS)[number];
/** The sign each way puts on an amount (settled is worked out from the balance). */
export const MONEY_SIGN: Record<Exclude<MoneyWay, "settled">, 1 | -1> = { lent: 1, borrowed: -1, got_back: -1, paid_back: 1 };

/** A thing: lent to someone, or borrowed from someone. */
export const THING_WAYS = ["lent", "borrowed"] as const;
export type ThingWay = (typeof THING_WAYS)[number];
/** A promise: the person's own, or someone else's to them. */
export const PROMISE_WAYS = ["mine", "theirs"] as const;
export type PromiseWay = (typeof PROMISE_WAYS)[number];

export interface BookEntry {
  /** Short and stable: what a bot names to change or forget it. */
  id: string;
  kind: BookKind;
  /** The other person as they said it ("Rahul", "Priya di"), or null when there is none. */
  person: string | null;
  /** That person's key (words.ts personKey): how "Rahul", "rahul bhai" and "RAHUL" are one person. Null with person. */
  who: string | null;
  /** The thing in their words: "dinner at Toit", "blue Kindle", "passport", "Riya's birthday", "call the bank". */
  what: string;
  /** money only: in minor units (paise, cents), signed by MONEY_SIGN. Never a float. */
  amount: number | null;
  /** money only: ISO 4217, upper case. */
  currency: string | null;
  /** money: the MoneyWay it was kept as (never "settled": that is written as got_back or paid_back); thing: ThingWay; promise: PromiseWay. */
  way: string | null;
  /** where only: where it is. */
  place: string | null;
  /** A day: date's day; money, thing and promise's due day. "YYYY-MM-DD", or "--MM-DD" for a yearly one with no year. */
  day: string | null;
  /** date only: comes round every year. */
  yearly: boolean;
  /** Returned, kept, paid: no longer open. Money is never marked done; its balance says it. */
  done: boolean;
  /** When it was kept, ms. */
  at: number;
  /** Who kept it: the bot's slug, "you" when they wrote it on the screen, "quick" when Talk's rules kept it with no model. */
  by: string;
}

/** What is written: everything but the id (the store gives it) and the person's key (the store works it out). */
export type NewEntry = Omit<BookEntry, "id" | "who">;

export interface BookQuery {
  kind?: BookKind;
  /** A person's key (words.ts personKey); matched as words.ts samePerson does. */
  who?: string;
  /** Words the entry's what, person or place holds (any of them, case ignored). */
  words?: string;
  /** Only the open ones (not done). Money is never filtered by this. */
  open?: boolean;
  /** Newest first, at most this many (default 200, at most ENTRIES_MAX). */
  limit?: number;
}

export interface BookStore {
  add(userId: string, entry: NewEntry): Promise<BookEntry>;
  /** Newest first. */
  list(userId: string, q?: BookQuery): Promise<BookEntry[]>;
  get(userId: string, id: string): Promise<BookEntry | null>;
  /** Only these fields change; null when there is no such entry of theirs. */
  change(userId: string, id: string, patch: Partial<Pick<BookEntry, "done" | "what" | "place" | "day" | "person">>): Promise<BookEntry | null>;
  forget(userId: string, id: string): Promise<boolean>;
  forgetAll(userId: string): Promise<number>;
}

/** One person's money with them, in one currency. owed > 0: they owe the person; < 0: the person owes them. Minor units. */
export interface Balance { person: string; who: string; currency: string; owed: number; last: number; count: number }

export const LIMITS = {
  /** Entries a person may keep; past it the oldest done ones go first, then the oldest of all. */
  entries: 5_000,
  what: 200,
  person: 60,
  place: 160,
  /** The most one amount may be, in major units: a typo of a few zeros is caught here, not added up for years. */
  amountMajor: 100_000_000,
} as const;

/** The tables a person owns, for deleting their data and their account (routes/account/account.ts). */
export const BOOK_USER_TABLES = ["book_entries"] as const;

/** Where an answer is said: the person's offset from UTC in minutes (India's, 330, when not known), and the time now. */
export interface BookClock { now: number; tz?: number }

/** What book_keep is called with (tools.ts BOOK_KEEP_TOOL), already checked. */
export interface KeepArgs {
  kind: BookKind;
  person?: string;
  what?: string;
  /** money: in major units as said ("500", "1.5k", "2 lakh" are read by words.ts readAmount before this). */
  amount?: number;
  currency?: string;
  way?: string;
  place?: string;
  day?: string;
  yearly?: boolean;
}

export interface FindArgs { kind?: BookKind; person?: string; words?: string; open?: boolean }

export interface ChangeArgs {
  /** The entry's id, as book_find showed it; or `last` for the one kept most recently. */
  id?: string;
  last?: boolean;
  done?: boolean;
  forget?: boolean;
  what?: string;
  place?: string;
  day?: string;
}

/** The answer to one tool call or one quick-road message: the words to say (or for the bot to read), and what it touched. */
export interface BookSaid { ok: boolean; text: string; ids: string[] }

/**
 * THE BOOK, AS EVERYTHING ELSE USES IT (book/service.ts bookService). The bots' tools, Talk's quick road and the screens go through
 * this, never the store: the checks (no secrets, the limits, a person's key, settling) are in one place.
 */
export interface Book {
  keep(userId: string, a: KeepArgs, o: BookClock & { by: string }): Promise<BookSaid>;
  /** For a bot: every entry that fits as a line with its id, and for money the balances worked out to the paisa. */
  find(userId: string, a: FindArgs, o: BookClock): Promise<BookSaid>;
  change(userId: string, a: ChangeArgs, o: BookClock): Promise<BookSaid>;
  /**
   * TALK'S QUICK ROAD: a whole message that is ONE plain money statement or ONE plain money question, read by rules (quick.ts),
   * kept or answered with no model. Null for anything else, and for anything the rules are not sure of: then the bot answers.
   */
  quick(userId: string, said: string, o: BookClock): Promise<BookSaid | null>;
  /** For the screens. */
  overview(userId: string, o: BookClock): Promise<BookOverview>;
  entries(userId: string, q: BookQuery): Promise<BookEntry[]>;
  balances(userId: string): Promise<Balance[]>;
  forgetAll(userId: string): Promise<number>;
}

export interface BookOverview {
  total: number;
  /** How many of each kind (money counts the people it is with). */
  counts: Record<BookKind, number>;
  /** Per currency: owed to them, and what they owe, both >= 0, minor units. */
  money: Array<{ currency: string; toYou: number; youOwe: number }>;
  /** Dates in the next 30 days, soonest first: the entry and how many days away (0 is today). */
  soon: Array<{ entry: BookEntry; inDays: number }>;
  /** Open things lent or borrowed, and open promises. */
  open: { things: number; promises: number };
}
