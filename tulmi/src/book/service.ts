/**
 * THE BOOK SERVICE: THE ONE PLACE A BOOK IS WRITTEN, READ AND ADDED UP.
 *
 * Every way into the book (a bot's tools, Talk's quick road, the screens) comes here, so the checks are in one place: no
 * password, PIN, OTP or card number is ever kept; every text is cut to its limit; money is whole minor units, signed, and what
 * anyone owes is worked out from the entries by ledger.ts, never by a model; the same thing said twice in two minutes is kept once.
 *
 * What it says back is plain words a person can be shown and a bot can repeat. The text for a bot (find) carries the entry ids and
 * the exact money; it is only ever read by the bot of the person whose book it is, in their own turn, because they asked it to look.
 */
import { balances, resolveWho, settleAmount, totals } from "./ledger.js";
import { readQuick, type Quick } from "./quick.js";
import { bookStore } from "./store.js";
import {
  BOOK_KINDS, LIMITS, MONEY_SIGN, MONEY_WAYS, PROMISE_WAYS, THING_WAYS,
  type Balance, type Book, type BookClock, type BookEntry, type BookKind, type BookOverview, type BookQuery, type BookSaid,
  type BookStore, type ChangeArgs, type FindArgs, type KeepArgs, type NewEntry,
} from "./types.js";
import { dayOf, dayWords, money, nextDay, personKey, samePerson, secretLike, toMinor, validCurrency, validDay } from "./words.js";


const DUPLICATE_MS = 2 * 60_000;
const LAST_MS = 30 * 60_000;
const FIND_MAX = 40;
const SECRET_SAID = "That looks like a password, PIN, OTP or card number, so it is not kept. Keep those somewhere safe instead.";

const clean = (s: string | undefined | null, max: number): string => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, max) : "");
const say = (ok: boolean, text: string, ids: string[] = []): BookSaid => ({ ok, text, ids });
const noArticle = (s: string): string => s.replace(/^(?:my|your|the)\s+/i, "");
const dayArg = (d: string | undefined | null): string => (typeof d === "string" ? d.trim() : "");

// ---------------------------------------------------------------- the words for one entry

function moneyLine(name: string, way: string, minor: number, currency: string, what: string): string {
  const m = money(minor, currency);
  const f = what ? ` for ${what}` : "";
  switch (way) {
    case "lent": return `${name} owes you ${m}${f}`;
    case "borrowed": return `you owe ${name} ${m}${f}`;
    case "got_back": return `${name} paid you back ${m}${f}`;
    default: return `you paid ${name} back ${m}${f}`;
  }
}

function inPlace(place: string): string {
  return /^(?:in|on|at|under|inside|with|near|behind|beside|by|over)\b/i.test(place) ? place : `in ${place}`;
}

/** An entry as one phrase, the way it is said after "Kept: " and "Forgotten: ". */
function sayEntry(e: BookEntry, clock: BookClock): string {
  const who = e.person ?? "someone";
  switch (e.kind) {
    case "money": return moneyLine(who, e.way ?? "lent", Math.abs(e.amount ?? 0), e.currency ?? "INR", e.what);
    case "thing": return e.way === "borrowed" ? `you have ${who}'s ${noArticle(e.what)}` : `${who} has your ${noArticle(e.what)}`;
    case "date": return `${e.what}, ${dayWords(e.yearly && e.day && !e.day.startsWith("--") ? `--${e.day.slice(5)}` : e.day ?? "", clock)}${e.yearly ? ", every year" : ""}`;
    case "promise": {
      const by = e.day ? `, by ${dayWords(e.day, clock)}` : "";
      if (e.way === "theirs") return `${e.person ?? "someone"} promised you: ${e.what}${by}`;
      return `you promised${e.person ? ` ${e.person}` : ""}: ${e.what}${by}`;
    }
    case "where": return `${e.what} — ${inPlace(e.place ?? "")}`;
    case "person": return `about ${who} — ${e.what}`;
    default: return e.what;
  }
}

function balanceSentence(name: string, owed: number, currency: string): string {
  if (owed > 0) return `In all, ${name} owes you ${money(owed, currency)}.`;
  if (owed < 0) return `In all, you owe ${name} ${money(owed, currency)}.`;
  return `You and ${name} are square now.`;
}

const sumFor = (entries: readonly BookEntry[], who: string, currency: string): number =>
  entries.reduce((n, e) => (e.kind === "money" && e.who === who && e.currency === currency ? n + (e.amount ?? 0) : n), 0);

// ---------------------------------------------------------------- finding people

const firstWord = (key: string): string => key.split(" ")[0] ?? "";

function close(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length >= 3 && b.length >= 3 && a.slice(0, 3) === b.slice(0, 3)) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

/** The names in the book that are near this one, for "no Rahul, but there is a Rohul". */
function similarNames(entries: readonly BookEntry[], key: string): string[] {
  const seen = new Map<string, string>();
  for (const e of entries) if (e.who && e.person && close(firstWord(key), firstWord(e.who))) seen.set(e.who, e.person);
  return [...seen.values()].slice(0, 5);
}

/** Of the money entries, the stored key that best answers a name: the same, else the most recently used one that is the same person. */
function bestWho(entries: readonly BookEntry[], key: string): string | null {
  let best: BookEntry | null = null;
  for (const e of entries) {
    if (e.kind !== "money" || !e.who || !samePerson(key, e.who)) continue;
    if (e.who === key) return key;
    if (!best || e.at > best.at) best = e;
  }
  return best?.who ?? null;
}

const dayCount = (n: number): string => (n === 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days`);

// ---------------------------------------------------------------- the service

export function bookService(store?: BookStore): Book {
  const db = (): BookStore => store ?? bookStore();
  const allMoney = (u: string): Promise<BookEntry[]> => db().list(u, { kind: "money", limit: LIMITS.entries });

  async function keepEntry(userId: string, a: KeepArgs, o: BookClock & { by: string }, minorIn?: number): Promise<BookSaid> {
    if (!a || !(BOOK_KINDS as readonly string[]).includes(a.kind)) return say(false, "Say what kind of thing it is: money, thing, date, promise, where, person or note.");
    const kind: BookKind = a.kind;
    let person = clean(a.person, LIMITS.person);
    const what = clean(a.what, LIMITS.what);
    const place = clean(a.place, LIMITS.place);
    const dayRaw = dayArg(a.day);
    if ([person, what, place, dayRaw, a.way ?? ""].some((t) => secretLike(t))) return say(false, SECRET_SAID);
    if (dayRaw && !validDay(dayRaw)) return say(false, "I could not read that day. Give it as YYYY-MM-DD, or --MM-DD when it comes round every year.");
    const day = dayRaw || null;
    if (person && !personKey(person)) return say(false, "I could not read that name.");
    const by = clean(o.by, 40) || "you";
    const base = { person: person || null, amount: null, currency: null, way: null, place: null, day, yearly: false, done: false, at: o.now, by } as const;

    // ---- money
    if (kind === "money") {
      if (!person) return say(false, "Who is the money with? Give their name.");
      const way = a.way ?? "";
      if (!(MONEY_WAYS as readonly string[]).includes(way)) return say(false, "Say how the money moved: lent, borrowed, got_back, paid_back, or settled.");
      const currency = (a.currency ?? "INR").toUpperCase();
      if (!validCurrency(currency)) return say(false, "I do not know that currency. Use a code like INR, USD or EUR.");
      const entries = await allMoney(userId);
      const who0 = personKey(person);
      const who = resolveWho(entries, who0);
      // One name for one person: "Rahul bhai" after "Rahul" is still shown as "Rahul" (the newest name it was kept under).
      person = entries.find((e) => e.who === who)?.person ?? person;
      const note = what;
      let minor = minorIn;
      if (minor === undefined && a.amount !== undefined) {
        if (typeof a.amount !== "number" || !Number.isFinite(a.amount) || a.amount <= 0) return say(false, "The amount must be more than zero.");
        if (a.amount > LIMITS.amountMajor) return say(false, "That amount is too big to be right. Check the zeros.");
        minor = toMinor(a.amount, currency);
        if (minor <= 0) return say(false, "The amount must be more than zero.");
      }
      const moves: Array<{ way: string; minor: number; currency: string }> = [];
      if (way === "settled" || ((way === "got_back" || way === "paid_back") && minor === undefined)) {
        if (way === "settled" && minor !== undefined) return say(false, "To settle up, leave the amount out: it is worked out. Or keep got_back or paid_back with the amount.");
        const owes = settleAmount(entries, who, a.currency ? currency : undefined);
        if (!owes.length) {
          const had = entries.some((e) => e.who === who);
          return say(had, had ? `You and ${person} are already square. Nothing to keep.` : `Nothing with ${person} in your book yet, so there is nothing to settle.`);
        }
        for (const s of owes) {
          // They owed (balance > 0): the settling movement is minus, "got_back". The person owed: plus, "paid_back".
          const m = way === "got_back" && s.minor > 0 ? null : way === "paid_back" && s.minor < 0 ? null : { way: s.minor < 0 ? "got_back" : "paid_back", minor: Math.abs(s.minor), currency: s.currency };
          if (m) moves.push(m);
        }
        if (!moves.length) {
          return say(true, way === "got_back" ? `${person} does not owe you anything, so there is nothing to take back. Nothing kept.` : `You do not owe ${person} anything, so there is nothing to pay back. Nothing kept.`);
        }
      } else {
        if (minor === undefined) return say(false, "How much? Give the amount.");
        moves.push({ way, minor, currency });
      }
      // The same thing said twice is kept once.
      const recent = entries.filter((e) => e.who === who && e.at >= o.now - DUPLICATE_MS);
      const texts: string[] = [];
      const ids: string[] = [];
      for (const mv of moves) {
        const signed = MONEY_SIGN[mv.way as keyof typeof MONEY_SIGN] * mv.minor;
        const dup = recent.find((e) => e.way === mv.way && e.amount === signed && e.currency === mv.currency && e.what === note && !e.place && e.day === day);
        if (dup) return say(true, "Already kept.", [dup.id]);
        const before = sumFor(entries, who, mv.currency);
        const row: NewEntry = { ...base, kind, person, what: note, amount: signed, currency: mv.currency, way: mv.way };
        const kept = await db().add(userId, row);
        ids.push(kept.id);
        const after = before + signed;
        let text = `Kept: ${moneyLine(person, mv.way, mv.minor, mv.currency, note)}.`;
        if ((mv.way === "got_back" && before > 0 && after < 0) || (mv.way === "paid_back" && before < 0 && after > 0)) {
          text += ` That is more than ${person} ${before > 0 ? "owed" : "was owed"}, so it has turned around.`;
        }
        text += ` ${balanceSentence(person, after, mv.currency)}`;
        texts.push(text);
      }
      return say(true, texts.join(" "), ids);
    }

    // ---- everything else
    let way: string | null = null;
    let yearly = false;
    if (kind === "thing") {
      if (!person || !what) return say(false, "A thing needs who has it (or lent it) and what it is.");
      if (!(THING_WAYS as readonly string[]).includes(a.way ?? "")) return say(false, "Say whether you lent it (lent) or borrowed it (borrowed).");
      way = a.way!;
    } else if (kind === "date") {
      if (!what || !day) return say(false, "A date needs what it is and the day.");
      yearly = a.yearly === true || day.startsWith("--");
    } else if (kind === "promise") {
      if (!what) return say(false, "A promise needs what was promised.");
      if (!(PROMISE_WAYS as readonly string[]).includes(a.way ?? "")) return say(false, "Say whose promise it is: mine (you promised) or theirs (they promised you).");
      way = a.way!;
    } else if (kind === "where") {
      if (!what || !place) return say(false, "Say what it is and where it is.");
    } else if (kind === "person") {
      if (!person || !what) return say(false, "Say who it is about and what to keep.");
    } else if (!what) return say(false, "Say what to keep.");

    const row: NewEntry = { ...base, kind, what, way, yearly, place: kind === "where" ? place : null, day: kind === "where" ? null : day };
    const who = row.person ? personKey(row.person) || null : null;
    const recent = await db().list(userId, { kind, ...(who ? { who } : {}), limit: 50 });
    const dup = recent.find((e) => e.at >= o.now - DUPLICATE_MS && e.who === who && e.way === row.way && e.what === row.what && e.place === row.place && e.day === row.day && e.amount === null);
    if (dup) return say(true, "Already kept.", [dup.id]);
    const kept = await db().add(userId, row);
    return say(true, `Kept: ${sayEntry(kept, o)}.`, [kept.id]);
  }

  async function findText(userId: string, a: FindArgs, o: BookClock): Promise<BookSaid> {
    const key = a.person ? personKey(a.person) : "";
    const q: BookQuery = { limit: LIMITS.entries, ...(a.kind ? { kind: a.kind } : {}), ...(key ? { who: key } : {}), ...(a.words ? { words: a.words } : {}), ...(a.open ? { open: true } : {}) };
    const found = await db().list(userId, q);
    const out: string[] = [];

    if (!found.length && key) {
      const everyone = await db().list(userId, { limit: LIMITS.entries });
      const near = similarNames(everyone, key);
      return say(true, `Nothing in their book about ${a.person}.${near.length ? ` Names in it that are close: ${near.join(", ")}.` : ""}`);
    }

    const wantMoney = !a.kind || a.kind === "money";
    if (wantMoney) {
      let moneyEntries = await allMoney(userId);
      if (key) moneyEntries = moneyEntries.filter((e) => e.who && samePerson(key, e.who));
      else if (a.words) {
        const whos = new Set(found.filter((e) => e.kind === "money" && e.who).map((e) => e.who));
        moneyEntries = moneyEntries.filter((e) => e.who && whos.has(e.who));
      }
      if (moneyEntries.length) {
        const bals = balances(moneyEntries);
        out.push("Money, worked out from the entries (exact; say these amounts as they are):");
        if (!bals.length) out.push("Everything is square: nobody owes anything.");
        for (const b of bals) out.push(b.owed > 0 ? `${b.person} owes them ${money(b.owed, b.currency)}` : `They owe ${b.person} ${money(b.owed, b.currency)}`);
        for (const t of totals(bals)) out.push(`Total in ${t.currency}: ${money(t.toYou, t.currency)} owed to them, ${money(t.youOwe, t.currency)} they owe.`);
      }
    }

    if (found.length) {
      out.push("Entries, newest first:");
      for (const e of found.slice(0, FIND_MAX)) {
        const parts: string[] = [e.kind];
        if (e.person) parts.push(e.person);
        if (e.what) parts.push(e.what);
        if (e.amount !== null && e.currency) parts.push(`${money(e.amount, e.currency)}${e.way ? ` (${e.way})` : ""}`);
        else if (e.way) parts.push(`(${e.way})`);
        if (e.place) parts.push(`in ${e.place}`);
        if (e.day) parts.push(`${dayWords(e.day, o)}${e.yearly ? ", every year" : ""}`);
        if (e.done) parts.push("done");
        out.push(`[${e.id}] ${parts.join(" · ")}`);
      }
      if (found.length > FIND_MAX) out.push(`(${found.length - FIND_MAX} older ones not shown; ask for something narrower.)`);
    }

    if (a.kind === "date") {
      const soon = found
        .filter((e) => e.day && !e.done)
        .map((e) => ({ e, n: nextDay(e.day!, o, e.yearly)?.inDays ?? null }))
        .filter((x): x is { e: BookEntry; n: number } => x.n !== null && x.n <= 30)
        .sort((x, y) => x.n - y.n)
        .slice(0, 5);
      if (soon.length) out.push(`Coming up: ${soon.map((x) => `${x.e.what} (${dayCount(x.n)})`).join("; ")}.`);
    }

    return say(true, out.length ? out.join("\n") : "Nothing in their book about that.", found.slice(0, FIND_MAX).map((e) => e.id));
  }

  async function changeText(userId: string, a: ChangeArgs, o: BookClock): Promise<BookSaid> {
    let e: BookEntry | null = null;
    if (a.id) e = await db().get(userId, clean(a.id, 16));
    else if (a.last) {
      const [latest] = await db().list(userId, { limit: 1 });
      if (latest && latest.at >= o.now - LAST_MS) e = latest;
      else return say(false, "Nothing was kept in the last half hour, so there is no last one to change. Give the entry's id.");
    } else return say(false, "Which entry? Give its id from the book, or say the last one.");
    if (!e) return say(false, "There is no such entry in their book.");

    const tail = async (): Promise<string> => {
      if (e!.kind !== "money" || !e!.who || !e!.currency) return "";
      const rest = await allMoney(userId);
      return ` ${balanceSentence(e!.person ?? e!.who, sumFor(rest, e!.who, e!.currency), e!.currency)}`;
    };

    if (a.forget) {
      const said = sayEntry(e, o);
      await db().forget(userId, e.id);
      return say(true, `Forgotten: ${said}.${await tail()}`, [e.id]);
    }
    const patch: { done?: boolean; what?: string; place?: string; day?: string } = {};
    if (a.done !== undefined) {
      if (e.kind === "money") return say(false, "Money cannot be marked done: its balance says it. Keep a got_back or paid_back, or settle up, instead.");
      patch.done = a.done;
    }
    if (a.what !== undefined) {
      const w = clean(a.what, LIMITS.what);
      if (!w) return say(false, "The new words are empty.");
      if (secretLike(w)) return say(false, SECRET_SAID);
      patch.what = w;
    }
    if (a.place !== undefined) {
      const p = clean(a.place, LIMITS.place);
      if (secretLike(p)) return say(false, SECRET_SAID);
      patch.place = p;
    }
    if (a.day !== undefined) {
      const d = dayArg(a.day);
      if (!validDay(d)) return say(false, "I could not read that day. Give it as YYYY-MM-DD, or --MM-DD when it comes round every year.");
      patch.day = d;
    }
    if (!Object.keys(patch).length) return say(false, "Nothing to change: say what to forget, mark done, or fix.");
    const kept = await db().change(userId, e.id, patch);
    if (!kept) return say(false, "There is no such entry in their book.");
    if (patch.done !== undefined && Object.keys(patch).length === 1) {
      const head = !patch.done ? "Open again" : e.kind === "thing" ? "Marked as back" : e.kind === "promise" ? "Marked as kept" : "Marked as done";
      return say(true, `${head}: ${sayEntry(kept, o)}.`, [kept.id]);
    }
    return say(true, `Changed: ${sayEntry(kept, o)}.`, [kept.id]);
  }

  // ---------------------------------------------------------------- the quick road

  const owedLine = (list: Balance[], sign: 1 | -1): string[] => {
    const lines: string[] = [];
    for (const t of totals(list)) {
      const mine = list.filter((b) => b.currency === t.currency && Math.sign(b.owed) === sign);
      if (!mine.length) continue;
      const sum = sign > 0 ? t.toYou : t.youOwe;
      lines.push(`${sign > 0 ? "Owed to you" : "You owe"}: ${money(sum, t.currency)} — ${mine.map((b) => `${b.person} ${money(b.owed, b.currency)}`).join(", ")}.`);
    }
    return lines;
  };

  async function askWith(userId: string, person: string, o: BookClock): Promise<BookSaid> {
    const entries = await allMoney(userId);
    const who = bestWho(entries, personKey(person));
    if (!who) return say(true, `Nothing with ${person} in your book yet.`);
    const mine = entries.filter((e) => e.who === who);
    const name = mine.reduce((a, e) => (e.at >= a.at ? e : a)).person ?? person;
    const cur = [...new Set(mine.map((e) => e.currency!))].sort();
    const parts: string[] = [];
    for (const c of cur) {
      const rows = mine.filter((e) => e.currency === c);
      const owed = rows.reduce((n, e) => n + (e.amount ?? 0), 0);
      if (owed === 0) { parts.push(`You and ${name} are square.`); continue; }
      const moves = rows.sort((x, y) => y.at - x.at).slice(0, 5).map((e) => {
        const f = e.what ? ` for ${e.what}` : "";
        const when = `(${dayWords(dayOf(e.at, o.tz), o)})`;
        return Math.sign(e.amount ?? 0) === Math.sign(owed) ? `${money(e.amount!, c)}${f} ${when}` : `less ${money(e.amount!, c)} back${f} ${when}`;
      });
      parts.push(`${owed > 0 ? `${name} owes you` : `You owe ${name}`} ${money(owed, c)} — ${moves.join(", ")}.`);
    }
    const uniqueSquare = parts.length > 1 ? parts.filter((p, i) => parts.indexOf(p) === i) : parts;
    return say(true, uniqueSquare.join(" "));
  }

  async function runQuick(userId: string, q: Quick, o: BookClock): Promise<BookSaid> {
    if (q.t === "keep") {
      const a: KeepArgs = { kind: "money", person: q.person, way: q.way, ...(q.what ? { what: q.what } : {}), ...(q.amount ? { currency: q.amount.currency } : {}) };
      return keepEntry(userId, a, { ...o, by: "quick" }, q.amount?.minor);
    }
    if (q.ask === "with") return askWith(userId, q.person ?? "", o);
    const bals = balances(await allMoney(userId));
    const to = owedLine(bals, 1);
    const owe = owedLine(bals, -1);
    if (q.ask === "owed_to_me") return say(true, to.length ? to.join(" ") : "Nobody owes you anything in your book.");
    if (q.ask === "i_owe") return say(true, owe.length ? owe.join(" ") : "You do not owe anyone anything in your book.");
    const all = [...(to.length ? to : ["Nobody owes you anything in your book."]), ...(owe.length ? owe : ["You do not owe anyone anything in your book."])];
    return say(true, all.join(" "));
  }

  return {
    keep: (userId, a, o) => keepEntry(userId, a, o),
    find: findText,
    change: changeText,
    async quick(userId, said, o) {
      const q = readQuick(said);
      if (!q) return null;
      try {
        return await runQuick(userId, q, o);
      } catch {
        return null;
      }
    },
    async overview(userId, o): Promise<BookOverview> {
      const all = await db().list(userId, { limit: LIMITS.entries });
      const counts = Object.fromEntries(BOOK_KINDS.map((k) => [k, 0])) as Record<BookKind, number>;
      for (const e of all) if (e.kind !== "money") counts[e.kind]++;
      const bals = balances(all);
      counts.money = new Set(bals.map((b) => b.who)).size;
      const soon = all
        .filter((e) => e.kind === "date" && e.day && !e.done)
        .map((entry) => ({ entry, inDays: nextDay(entry.day!, o, entry.yearly)?.inDays ?? -1 }))
        .filter((x) => x.inDays >= 0 && x.inDays <= 30)
        .sort((x, y) => x.inDays - y.inDays);
      return {
        total: all.length,
        counts,
        money: totals(bals),
        soon,
        open: { things: all.filter((e) => e.kind === "thing" && !e.done).length, promises: all.filter((e) => e.kind === "promise" && !e.done).length },
      };
    },
    entries: (userId, q) => db().list(userId, q),
    async balances(userId) {
      return balances(await allMoney(userId));
    },
    forgetAll: (userId) => db().forgetAll(userId),
  };
}

