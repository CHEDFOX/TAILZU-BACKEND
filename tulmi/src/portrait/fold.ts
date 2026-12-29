/**
 * A READING, FOLDED INTO THE PORTRAIT BY CODE (docs/portrait.md §3). The model proposes; this decides. Pure.
 *
 *   no evidence, no line    every new line names what it rests on. "said" needs their own words; a guess needs three things on two days
 *   nothing twice           one that says what a line there already says makes that one surer instead
 *   theirs stands           nothing here changes, repeats or drops a line the person wrote
 *   gone stays gone         a line made mostly of what one they deleted was made of, or that says what it said, is not made again
 *   nothing is thrown away  what has not shown for a long while is told as true of them before (isPast), beside what is true now
 *   older never overturns   reading back through their history adds to the portrait; only what is new can say a line is wrong
 */
import { createHmac } from "node:crypto";
import { dayOf } from "../calendar/words.js";
import { keyOf } from "../you/spaceFile.js";
import { sayable } from "./guard.js";
import type { Evidence, PortraitReply } from "./read.js";
import { DAY_MS, EVIDENCE_KEPT, PART_MAX, PARTS, type Gone, type PortraitLine, type Tone } from "./types.js";

const GUESS_NEEDS = 3, GUESS_DAYS = 2;
/** How long a line stands with nothing new to show it: what they said, half a year; a guess, six weeks and as long again as it was shown for, half a year at most. */
const STANDS = 180 * DAY_MS, GUESS_STANDS = 45 * DAY_MS;
/** The most one reading may add, and take away: no single day rewrites a person. */
const NEW_MAX = 8, WRONG_MAX = 4;
const LOOKS_SAME = 0.75;

/** What it says, by its own words, their endings off. */
export function wordsOf(text: string): Set<string> {
  return new Set((text.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []).map((w) => w.replace(/(?:ing|ed|es|s)$/, "")));
}
export function sameSaid(a: string, b: string): boolean {
  if (keyOf(a) === keyOf(b)) return true;
  const x = wordsOf(a), y = wordsOf(b), small = Math.min(x.size, y.size);
  return small >= 3 && [...x].filter((w) => y.has(w)).length / small >= LOOKS_SAME;
}

/** Whether a line is about before, and not now. One they wrote stands until they change it; one counted or read live is of now by how it is made. */
export const isPast = (l: PortraitLine, now: number): boolean =>
  l.from === "chats" && l.n > 0 && now - l.last >= (l.mark === "said" ? STANDS : Math.min(STANDS, GUESS_STANDS + (l.last - l.first)));

/** A line's words as codes: enough to know it when it is said again, and nothing to read. `key` is this person's own, made from the server's (service.ts). */
export const codes = (text: string, key: string): string[] =>
  [...wordsOf(text)].map((w) => createHmac("sha256", key).update(w).digest("hex").slice(0, 10)).sort();
const wasGone = (text: string, gone: readonly Gone[], key: string): boolean => {
  const mine = codes(text, key);
  return gone.some((g) => {
    const small = Math.min(mine.length, g.w?.length ?? 0);
    if (!small) return false;
    const same = mine.filter((c) => g.w!.includes(c)).length;
    return small >= 3 ? same / small >= LOOKS_SAME : same === mine.length && same === g.w!.length;
  });
};

const surer = (l: PortraitLine, at: readonly number[]): PortraitLine => {
  const fresh = at.filter((t) => !l.at.includes(t));
  if (!fresh.length) return l;
  return { ...l, at: [...l.at, ...fresh].sort((a, b) => a - b).slice(-EVIDENCE_KEPT), n: l.n + fresh.length, first: Math.min(l.first, ...fresh), last: Math.max(l.last, ...fresh) };
};

export interface FoldInput {
  lines: readonly PortraitLine[];
  gone: readonly Gone[];
  /** The read lines as they were numbered for the model, by id. */
  shown: readonly string[];
  evidence: readonly Evidence[];
  /** Lines counted by code or read live from elsewhere: never said twice. */
  counted: readonly string[];
  now: number;
  tz: number;
  /** What a deleted line's words are known again by (codes). */
  key: string;
  /** The evidence is from before what was already read. */
  older?: boolean;
  newId: () => string;
}

export function foldReading(i: FoldInput, reply: PortraitReply): PortraitLine[] {
  const real = (from: readonly number[]): Evidence[] => [...new Set(from)].map((n) => i.evidence[n - 1]).filter((e): e is Evidence => !!e);
  const wrong = new Set(i.older ? [] : [...new Set(reply.wrong)].slice(0, WRONG_MAX).map((n) => i.shown[n - 1]).filter((id): id is string => !!id));
  const lines = i.lines.filter((l) => l.from === "you" || !wrong.has(l.id));

  const firm = (id: string | undefined, es: readonly Evidence[]) => {
    const at = lines.findIndex((l) => l.id === id && l.from !== "you");
    if (at >= 0 && es.length) lines[at] = surer(lines[at]!, es.map((e) => e.at));
  };
  for (const a of reply.again) firm(i.shown[a.line - 1], real(a.from));

  let added = 0;
  for (const raw of reply.lines) {
    if (added >= NEW_MAX) break;
    const text = sayable(raw.text), es = real(raw.from).sort((a, b) => a.at - b.at);
    if (!text || !es.length) continue;
    // Said by them, only when it rests on words of theirs; else it is a guess, and held to a guess's proof.
    const mark = raw.mark === "said" && es.some((e) => e.said) ? "said" : "guess";
    if (mark === "guess" && (es.length < GUESS_NEEDS || new Set(es.map((e) => dayOf(e.at, i.tz))).size < GUESS_DAYS)) continue;
    const twin = lines.find((l) => sameSaid(l.text, text));
    if (twin) { firm(twin.id, es); continue; }
    if (i.counted.some((c) => sameSaid(c, text))) continue;
    const at = es.map((e) => e.at);
    if (i.gone.some((g) => g.part === raw.part && at.filter((t) => g.at.includes(t)).length * 2 >= Math.min(at.length, g.at.length || Infinity))) continue;
    if (wasGone(text, i.gone, i.key)) continue;
    lines.push({ id: i.newId(), part: raw.part, text, mark, from: "chats", at: at.slice(-EVIDENCE_KEPT), n: at.length, first: at[0]!, last: at[at.length - 1]! });
    added += 1;
  }
  return best(lines, i.now);
}

/** Each part's surest, theirs always, of now and of before apart: what they said before a guess, then what has been shown most and last. */
function best(lines: readonly PortraitLine[], now: number): PortraitLine[] {
  const keep = new Set<string>();
  for (const part of PARTS) for (const past of [false, true]) {
    lines.filter((l) => l.part === part && l.from !== "you" && isPast(l, now) === past)
      .sort((a, b) => Number(b.mark === "said") - Number(a.mark === "said") || b.n - a.n || b.last - a.last).slice(0, PART_MAX).forEach((l) => keep.add(l.id));
  }
  return lines.filter((l) => l.from === "you" || keep.has(l.id));
}

/** The tone as it stands after a reading: what it could not tell this time is as it was. */
export function foldTone(was: Tone | null, read: PortraitReply["tone"] | Tone): Tone | null {
  const t: Tone = {
    ...(was ?? {}), ...(read?.length ? { length: read.length } : {}), ...(read?.manner ? { manner: read.manner } : {}), ...(read?.register ? { register: read.register } : {}),
  };
  return Object.keys(t).length ? t : null;
}

const TONE_WORDS = { short: "short", long: "in full", direct: "direct", gentle: "gentle", casual: "casual", formal: "formal" } as const;
/** The tone as a line on their page, so it is theirs to see and take out like any other. */
export function toneText(t: Tone | null): string | null {
  const w = [t?.length, t?.manner, t?.register].filter((x): x is NonNullable<typeof x> => !!x).map((x) => TONE_WORDS[x]);
  return w.length ? `Likes answers ${w.length > 1 ? `${w.slice(0, -1).join(", ")} and ${w[w.length - 1]!}` : w[0]!}` : null;
}
