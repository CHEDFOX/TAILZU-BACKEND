/**
 * THE PORTRAIT'S SERVICE (docs/portrait.md): one person's, made once a day while they are about, shown to them whole, and theirs to change.
 *
 *   view(user)                what their page draws: every line, how it is known and what it rests on
 *   use(user, on)             their own switch. On: it is made at once. Off: it is neither made nor used, and stays for them to see
 *   add / edit / forget       a line of their own; one of ours put right (it is theirs from then on); one taken out (it is not made again)
 *   erase(user)               all of it gone, and the switch off
 *   restart(user)             what they told their bots was cleared: empty again, and nothing from before now is read
 *   pass(user)                the day's work: count (count.ts), then read what they said since (read.ts)
 *   touch(user)               the same, in the background, when it is due: whoever asks for the portrait calls this, so somebody who is not
 *                             here costs nothing
 *
 * TWO SWITCHES, BOTH THEIRS. The portrait's own (off until they turn it on) and "Use what you've told your bots": with either off nothing is
 * made or used. Both are read again just before anything is written.
 *
 * ONCE A DAY, ONCE. The reading is claimed in the row, so two servers never both pay for it, and one that failed is not tried again until
 * tomorrow. The counting is free and may be done again at any time.
 */
import { randomUUID } from "node:crypto";
import { usableForBots } from "../bots/shared.js";
import { dayOf } from "../calendar/words.js";
import { rankPeople } from "../context/keep.js";
import { keyOf } from "../you/spaceFile.js";
import { youStore, type YouStore } from "../you/store.js";
import { busiest, countDays, linesFromDays } from "./count.js";
import { faded, foldReading, foldTone, toneText } from "./fold.js";
import { writable, type Refused } from "./guard.js";
import { asSaid, pickFor } from "./pick.js";
import { evidenceOf, READ_MIN, type PortraitReply, type readingUser } from "./read.js";
import type { Said, Sources } from "./sources.js";
import { begin, change, claimReading, emptyRow, getRow, removeRow } from "./store.js";
import { DAY_MS, DAYS_KEPT, EVIDENCE_KEPT, PARTS, type Part, type PortraitLine, type PortraitRow, type Tone } from "./types.js";

export class PortraitError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message); }
}

export interface PortraitDeps {
  sources: Sources;
  you?: YouStore;
  now?: () => number;
  /** Their offset, minutes east of UTC (clock/clock.ts theirTz). */
  tz: (userId: string) => Promise<number>;
  /** Their page is drawn again. */
  changed?: (userId: string) => void;
  /** Whether a pass may run for them at all (an account on its way out: no). */
  here?: (userId: string) => Promise<boolean>;
  /** The day's reading (read.ts readPortrait); without it the portrait is what is counted and what they wrote. */
  read?: (userId: string, i: Parameters<typeof readingUser>[0]) => Promise<PortraitReply | null>;
  /** Whether what they said may go to an AI service now, and their plan has room for it. */
  mayRead?: (userId: string) => Promise<boolean>;
  log?: { warn: (o: object, m: string) => void };
}

export interface PortraitView {
  /** Their switch. `held`: it is on, but "Use what you've told your bots" is off, so nothing is made or used. */
  on: boolean;
  held: boolean;
  /** Being made for the first time. */
  making: boolean;
  total: number;
  countedAt: number | null;
  parts: Array<{ part: Part; lines: Array<Omit<PortraitLine, "at"> & { mine: boolean }> }>;
}

/** Lines they wrote themselves, at most. */
const MINE_MAX = 30;
const GONE_MAX = 60, HIDDEN_MAX = 40;
/** What is read for a prompt is kept this long; a change made here drops it at once. */
const CACHE_MS = 60_000;
const CACHE_MAX = 1_000;
/** A pass that failed is not tried again at the very next message; and this many run at once. */
const AGAIN_MS = 10 * 60_000;
const AT_ONCE = 4;
/** An answer waits this long for the portrait, and goes without it after: it is in memory for the next one by then. */
const WAIT_MS = 400;

const REFUSED: Readonly<Record<Refused, string>> = {
  empty: "Write a few words first.",
  long: "Keep it to one short line, 120 characters at most.",
  private: "That can't go in your portrait. Health, religion, politics, money and passwords stay out of it.",
};
export const isPart = (v: unknown): v is Part => typeof v === "string" && (PARTS as readonly string[]).includes(v);
export const LINE_ID = /^[a-z0-9][a-z0-9._-]{2,59}$/i;

interface Held { at: number; on: boolean; row: PortraitRow | null; lines: PortraitLine[] }

export class Portraits {
  private readonly cache = new Map<string, Held>();
  /** Whose portrait is being read for the cache now, by its latest read: a change made meanwhile takes it off, and what was read is not kept. */
  private readonly reading = new Map<string, symbol>();
  private readonly running = new Map<string, Promise<void>>();
  private readonly tried = new Map<string, number>();

  constructor(protected readonly d: PortraitDeps) {}

  protected now(): number { return (this.d.now ?? Date.now)(); }
  private get you(): YouStore { return this.d.you ?? youStore(); }

  // ------------------------------------------------------------ the switches

  async switches(userId: string): Promise<{ on: boolean; held: boolean }> {
    const p = (await this.you.getSettings(userId)).privacy;
    return { on: p.portrait === true, held: p.portrait === true && p.personalise === false };
  }
  /** Whether it may be made and used now. No when that cannot be read. */
  async may(userId: string): Promise<boolean> {
    return this.switches(userId).then((s) => s.on && !s.held).catch(() => false);
  }

  private async set(userId: string, on: boolean): Promise<void> {
    const s = await this.you.getSettings(userId);
    const { portrait: _was, ...privacy } = s.privacy;
    void _was;
    await this.you.putSettings(userId, { ...s, privacy: { ...privacy, ...(on ? { portrait: true as const } : {}) } }, this.now());
    this.drop(userId);
  }

  async use(userId: string, on: unknown): Promise<PortraitView> {
    if (typeof on !== "boolean") throw new PortraitError(400, "bad_request", "on is true or false.");
    // Its row is made here and nowhere else: a pass that was already on its way when they deleted it can never make it again.
    if (on) await begin(userId, this.now());
    await this.set(userId, on);
    if (on) {
      this.tried.delete(userId);
      this.touch(userId);
    }
    return this.view(userId);
  }

  // ------------------------------------------------------------ what it says

  /** Every line there is: counted, read and written, and what other parts of X0 worked out, without what they took out. */
  protected async linesOf(userId: string, row: PortraitRow | null): Promise<PortraitLine[]> {
    if (!row) return [];
    const [names, people, outside] = await Promise.all([
      this.d.sources.names(userId).catch(() => new Map<string, string>()),
      this.d.sources.people(userId).catch(() => []),
      this.d.sources.outside(userId, this.now()).catch(() => []),
    ]);
    const hidden = new Set(row.hidden);
    const live = [...countedLines(row, names), ...peopleLine(people.filter((p) => p.lastAt > row.since), this.now()), ...outside];
    const all = [...row.lines, ...live.filter((l) => !hidden.has(l.id))];
    const seen = new Set<string>();
    return all.filter((l) => { const k = keyOf(l.text); if (seen.has(k)) return false; seen.add(k); return true; });
  }

  async view(userId: string): Promise<PortraitView> {
    const [s, row] = await Promise.all([this.switches(userId), getRow(userId)]);
    const lines = await this.linesOf(userId, row);
    return {
      ...s, total: lines.length, making: s.on && !s.held && !!row && !row.counted_day, countedAt: row?.counted_day ? row.updated_at : null,
      parts: PARTS.map((part) => ({ part, lines: lines.filter((l) => l.part === part).map(({ at: _at, ...l }) => { void _at; return { ...l, mine: l.from === "you" }; }) })).filter((p) => p.lines.length),
    };
  }

  /** For "Download my data": as it is kept, and as it reads. Undefined when there is none. */
  async exported(userId: string): Promise<Record<string, unknown> | undefined> {
    const row = await getRow(userId);
    if (!row) return undefined;
    return { lines: (await this.linesOf(userId, row)).map((l) => ({ part: l.part, text: l.text, mark: l.mark, from: l.from, first: l.first, last: l.last })), days: row.days, tone: row.tone };
  }

  // ------------------------------------------------------------ theirs to change

  private written(raw: unknown): string {
    const t = writable(raw);
    if (!t.ok) throw new PortraitError(400, t.why === "private" ? "private" : "bad_request", REFUSED[t.why]);
    return t.text;
  }
  private async kept(userId: string, fn: (r: PortraitRow) => PortraitRow | null): Promise<PortraitRow> {
    const r = await change(userId, this.now(), fn);
    this.drop(userId);
    if (!r) throw new PortraitError(404, "not_found", "Your portrait isn't on yet.");
    return r;
  }

  async add(userId: string, part: unknown, raw: unknown): Promise<PortraitLine> {
    if (!isPart(part)) throw new PortraitError(400, "bad_request", "There's no such part.");
    const text = this.written(raw), now = this.now(), id = newId();
    const line: PortraitLine = { id, part, text, mark: "said", from: "you", at: [now], n: 1, first: now, last: now };
    await this.kept(userId, (r) => {
      if (r.lines.filter((l) => l.from === "you").length >= MINE_MAX) throw new PortraitError(400, "full", `${MINE_MAX} lines of your own is the most. Take one out first.`);
      return { ...r, lines: [...r.lines.filter((l) => keyOf(l.text) !== keyOf(text)), line] };
    });
    return line;
  }

  async edit(userId: string, id: string, raw: unknown): Promise<PortraitLine> {
    const text = this.written(raw), now = this.now();
    const row = await getRow(userId), old = (await this.linesOf(userId, row)).find((l) => l.id === id);
    if (!row || !old) throw new PortraitError(404, "not_found", "That line isn't there any more.");
    // Theirs from now on: no count and no reading changes it again. A counted one keeps its name out of sight, so it does not come back beside it.
    const line: PortraitLine = { ...old, id: row.lines.some((l) => l.id === id) ? id : newId(), text, mark: "said", from: "you", last: now };
    await this.kept(userId, (r) => ({ ...r, lines: [...r.lines.filter((l) => l.id !== id), line], hidden: line.id === id ? r.hidden : hide(r.hidden, id) }));
    return line;
  }

  async forget(userId: string, id: string): Promise<void> {
    const row = await getRow(userId), old = (await this.linesOf(userId, row)).find((l) => l.id === id);
    if (!row || !old) throw new PortraitError(404, "not_found", "That line isn't there any more.");
    const stored = row.lines.some((l) => l.id === id);
    await this.kept(userId, (r) => ({
      ...r, lines: r.lines.filter((l) => l.id !== id),
      ...(stored ? { gone: [...r.gone, { part: old.part, at: old.at.slice(-EVIDENCE_KEPT) }].slice(-GONE_MAX) } : { hidden: hide(r.hidden, id) }),
    }));
  }

  async erase(userId: string): Promise<void> {
    await this.set(userId, false);
    await removeRow(userId);
    this.drop(userId);
    this.d.changed?.(userId);
  }

  async restart(userId: string): Promise<void> {
    const now = this.now(), { on } = await this.switches(userId).catch(() => ({ on: false }));
    if (on) {
      await begin(userId, now, now);
      await change(userId, now, () => emptyRow(userId, now, now));
    } else await removeRow(userId);
    this.drop(userId);
  }

  // ------------------------------------------------------------ the day's work

  /** The pass, by itself, when it is due. Never waited for, never throws. */
  touch(userId: string): void {
    void this.due(userId).then((yes) => (yes ? this.pass(userId) : undefined)).catch((err) => {
      this.d.log?.warn({ err: (err as Error)?.message?.slice(0, 160) }, "portrait: pass");
    });
  }

  private async due(userId: string): Promise<boolean> {
    if (this.running.has(userId) || this.running.size >= AT_ONCE || this.now() - (this.tried.get(userId) ?? -Infinity) < AGAIN_MS) return false;
    if (!(await this.may(userId))) return false;
    const row = await getRow(userId), today = dayOf(this.now(), await this.d.tz(userId));
    return !!row && (row.counted_day !== today || row.read_day !== today);
  }

  /** One at a time for a person: asked for again while it runs, it is the same one. */
  pass(userId: string): Promise<void> {
    const now = this.running.get(userId) ?? this.make(userId);
    this.running.set(userId, now);
    return now;
  }

  private async make(userId: string): Promise<void> {
    this.tried.set(userId, this.now());
    if (this.tried.size > 5_000) this.tried.delete(this.tried.keys().next().value!);
    try {
      if (!(await this.may(userId)) || (this.d.here && !(await this.d.here(userId)))) return;
      const now = this.now(), tz = await this.d.tz(userId), today = dayOf(now, tz);
      const row = await getRow(userId);
      if (!row) return;
      const from = Math.max(row.since, now - DAYS_KEPT * DAY_MS);
      // A record that could not be read leaves the last count as it stands: a hole is never taken for a quiet month.
      const [work, said, meter] = await Promise.all([this.d.sources.work(userId, { now, tz }), this.d.sources.said(userId, from), this.d.sources.meter(userId, from)]);
      // Only as far back as every message was read, or the days before would look quieter than they were.
      const since = said.cut && said.list.length ? Math.max(from, said.list[said.list.length - 1]!.at) : from;
      const days = countDays({ work, turns: said.list, meter, now, tz, since });
      await this.writes(userId, now, (r) => (r.since > row.since ? null : { ...r, days, lines: faded(r.lines, now), counted_day: today }));
      await this.reads(userId, { said: said.list, work, now, tz, today });
      this.d.changed?.(userId);
    } finally {
      this.running.delete(userId);
      this.drop(userId);
    }
  }

  /** A write of ours, not theirs: only while both switches are still on. */
  protected async writes(userId: string, now: number, fn: (r: PortraitRow) => PortraitRow | null): Promise<PortraitRow | null> {
    return (await this.may(userId)) ? change(userId, now, fn) : null;
  }

  /** What they said and made since the last reading, read once and folded in (read.ts, fold.ts). Too little, and it waits for tomorrow. */
  private async reads(userId: string, i: { said: readonly Said[]; work: Awaited<ReturnType<Sources["work"]>>; now: number; tz: number; today: string }): Promise<void> {
    if (!this.d.read || !(await claimReading(userId, i.now, i.today))) return;
    const row = await getRow(userId);
    if (!row) return;
    const names = await this.d.sources.names(userId).catch(() => new Map<string, string>());
    const evidence = evidenceOf({ said: i.said, work: i.work, after: Math.max(row.read_at, row.since), now: i.now, tz: i.tz, nameOf: (s) => names.get(s) ?? null });
    if (evidence.filter((e) => e.said).length < READ_MIN || !(await this.d.mayRead?.(userId) ?? true)) return;
    const read = row.lines.filter((l) => l.from !== "you"), standing = [...row.lines.filter((l) => l.from === "you"), ...countedLines(row, names)];
    const reply = await this.d.read(userId, { read, standing, evidence });
    if (!reply) return;
    const upTo = Math.max(...evidence.map((e) => e.at), ...i.said.map((s) => s.at));
    await this.writes(userId, i.now, (r) => (r.since > row.since ? null : {
      ...r, read_at: Math.max(r.read_at, upTo), tone: foldTone(r.tone, reply.tone),
      lines: foldReading({ lines: r.lines, gone: r.gone, shown: read.map((l) => l.id), evidence, counted: standing.map((l) => l.text), now: i.now, tz: i.tz, newId }, reply),
    }));
  }

  // ------------------------------------------------------------ for the answers

  /** What is kept for an answer: the lines bots may use, and nothing when either switch is off. */
  protected async held(userId: string): Promise<Held> {
    const hit = this.cache.get(userId), now = this.now();
    if (hit && now - hit.at < CACHE_MS) return hit;
    const mine = Symbol(userId);
    this.reading.set(userId, mine);
    try {
      const h = await this.fresh(userId, now);
      if (this.reading.get(userId) === mine) {
        this.cache.delete(userId);
        this.cache.set(userId, h);
        if (this.cache.size > CACHE_MAX) this.cache.delete(this.cache.keys().next().value!);
      }
      if (h.on) this.touch(userId);
      return h;
    } finally { if (this.reading.get(userId) === mine) this.reading.delete(userId); }
  }

  private async fresh(userId: string, at: number): Promise<Held> {
    const on = await this.may(userId);
    const row = on ? await getRow(userId) : null;
    // A section of their space they switched off for bots is off here too (you/spaceFile.ts).
    const lines = on ? await usableForBots(userId, await this.linesOf(userId, row)) : [];
    return { at, on, row, lines };
  }

  /** The few lines that matter for what they just asked, as a model reads them (pick.ts). Empty when it is off, slow or cannot be read: an answer never waits for it. */
  async forAnswer(userId: string, about: string, wait = WAIT_MS): Promise<string[]> {
    return within(this.held(userId).then((h) => (h.on ? pickFor(h.lines, about).map(asSaid) : [])), [], wait);
  }

  readonly reader = (userId: string, about: string): Promise<string[]> => this.forAnswer(userId, about);

  /** The two hours of a working day they get the most done in, when there is one (count.ts busiest). Null too when they took that line out. */
  async bestHours(userId: string, wait = WAIT_MS): Promise<{ from: number; to: number } | null> {
    return within(this.held(userId).then((h) => (h.on && h.row && !h.row.hidden.includes("energy.peak") ? busiest(h.row.days, { width: 2, from: 10, to: 18 }) : null)), null, wait);
  }

  /** How direct and how formal they are, for a draft written in their name (voice.ts). Null when it is off, unknown or taken out. */
  async tone(userId: string, wait = WAIT_MS): Promise<Tone | null> {
    return within(this.held(userId).then((h) => (h.on && h.row && !h.row.hidden.includes(TONE_LINE) ? h.row.tone : null)), null, wait);
  }

  drop(userId: string): void { this.cache.delete(userId); this.reading.delete(userId); }
}

async function within<T>(p: Promise<T>, empty: T, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([p.catch(() => empty), new Promise<T>((res) => { timer = setTimeout(() => res(empty), ms); timer.unref?.(); })]);
  } finally { if (timer) clearTimeout(timer); }
}
const newId = (): string => `l${randomUUID().slice(0, 12)}`;
const TONE_LINE = "saying.tone";
/** What code worked out from the row itself: the numbers, and the tone as a line. */
function countedLines(row: PortraitRow, names: ReadonlyMap<string, string>): PortraitLine[] {
  const tone = toneText(row.tone);
  return [
    ...linesFromDays(row.days, { nameOf: (s) => names.get(s) ?? null }),
    ...(tone ? [{ id: TONE_LINE, part: "saying" as const, text: tone, mark: "guess" as const, from: "chats" as const, at: [], n: 0, first: row.read_at, last: row.read_at }] : []),
  ];
}
const hide = (hidden: readonly string[], id: string): string[] => [...new Set([...hidden, id])].slice(-HIDDEN_MAX);

/** Who they ask X0 to message the most: names they gave, and the app when it is always the same one. */
function peopleLine(people: ReadonlyArray<{ name: string; via?: string; count: number; lastAt: number }>, now: number): PortraitLine[] {
  const top = rankPeople([...people], now).filter((p) => p.count >= 3).slice(0, 2);
  if (!top.length) return [];
  const via = top.every((p) => p.via && p.via === top[0]!.via) ? `, on ${top[0]!.via}` : "";
  return [{
    id: "interacting.people", part: "interacting", text: `Messages ${top.map((p) => p.name).join(" and ")} the most${via}`.slice(0, 120), mark: "seen", from: "people",
    at: [], n: top.reduce((a, p) => a + p.count, 0), first: Math.min(...top.map((p) => p.lastAt)), last: Math.max(...top.map((p) => p.lastAt)),
  }];
}
