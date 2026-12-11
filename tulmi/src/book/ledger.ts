/**
 * THE LEDGER: WHO OWES WHOM, WORKED OUT BY CODE FROM THE ENTRIES.
 *
 * A money entry is one movement with a sign (types.ts): + they owe the person more, - the person owes them more. What anyone owes
 * is the sum of those, per person and per currency, in whole minor units. Nothing here is ever estimated, and no model adds
 * anything up: the bots are handed these numbers and told to say them as they are.
 */
import type { Balance, BookEntry } from "./types.js";
import { samePerson } from "./words.js";

const money = (e: BookEntry): boolean => e.kind === "money" && e.who !== null && e.amount !== null && e.currency !== null;

/**
 * One line per person per currency. A person who is square (owed 0) is left out: they owe nothing and are owed nothing.
 * Biggest first, by the size of what is owed either way.
 */
export function balances(entries: readonly BookEntry[]): Balance[] {
  const by = new Map<string, Balance & { seen: number }>();
  for (const e of entries) {
    if (!money(e)) continue;
    const k = `${e.who}\u0000${e.currency}`;
    const b = by.get(k);
    if (!b) {
      by.set(k, { person: e.person ?? e.who!, who: e.who!, currency: e.currency!, owed: e.amount!, last: e.at, count: 1, seen: e.at });
      continue;
    }
    b.owed += e.amount!;
    b.count++;
    if (e.at >= b.seen) { b.seen = e.at; b.last = e.at; b.person = e.person ?? b.person; }
  }
  return [...by.values()]
    .filter((b) => b.owed !== 0)
    .map(({ seen: _seen, ...b }) => b)
    .sort((a, b) => Math.abs(b.owed) - Math.abs(a.owed) || b.last - a.last);
}

/** Per currency, what is owed to them and what they owe (both >= 0). */
export function totals(list: readonly Balance[]): Array<{ currency: string; toYou: number; youOwe: number }> {
  const by = new Map<string, { currency: string; toYou: number; youOwe: number }>();
  for (const b of list) {
    const t = by.get(b.currency) ?? { currency: b.currency, toYou: 0, youOwe: 0 };
    if (b.owed > 0) t.toYou += b.owed;
    else t.youOwe += -b.owed;
    by.set(b.currency, t);
  }
  return [...by.values()].sort((a, b) => a.currency.localeCompare(b.currency));
}

/**
 * Which stored key a name means among the money entries: the same key if there is one; else the one other key that is the same
 * person ("rahul" for "rahul sharma"); else the key as given (a new person; also when two others both fit, which is a guess not worth making).
 */
export function resolveWho(entries: readonly BookEntry[], who: string): string {
  const keys = new Set<string>();
  for (const e of entries) if (e.kind === "money" && e.who) keys.add(e.who);
  if (keys.has(who)) return who;
  const near = [...keys].filter((k) => samePerson(who, k));
  return near.length === 1 ? near[0]! : who;
}

/**
 * What a "settled" movement must be, per currency: the movement that brings the balance with this person to zero, signed as
 * entries are (so minus the balance). Currencies already at zero are left out. With `currency`, only that one.
 */
export function settleAmount(entries: readonly BookEntry[], who: string, currency?: string): Array<{ currency: string; minor: number }> {
  const sums = new Map<string, number>();
  for (const e of entries) {
    if (!money(e) || e.who !== who) continue;
    if (currency && e.currency !== currency) continue;
    sums.set(e.currency!, (sums.get(e.currency!) ?? 0) + e.amount!);
  }
  return [...sums.entries()].filter(([, v]) => v !== 0).map(([c, v]) => ({ currency: c, minor: -v })).sort((a, b) => a.currency.localeCompare(b.currency));
}
