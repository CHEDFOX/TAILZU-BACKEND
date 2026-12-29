/**
 * THE PERSON'S CLOCK. Every day, hour and date somebody sees or means is on their own clock, wherever they are, and no feature has to see
 * to it: the clock is already theirs when its code runs (docs/clock.md).
 *
 *   myTz()                 the offset of whoever this work is for, in minutes east of UTC. What a feature uses when it needs one.
 *   theirTz(userId)        somebody else's: the other people of a space, a job that goes through many people
 *   knownTz(userId)        the same, null when no app of theirs has ever said it
 *   tzOr(v)                an offset that came with something (`v`), else myTz(): the one way a `tz` is read from outside
 *   myDay()                the day it is for them, "2026-11-02"
 *   onClockOf(userId, w)   work outside a request, on its owner's clock (privacy/aiGate.ts asPerson does it for every job)
 *
 * Where it comes from: their app says its offset with what it asks (clockHook), and signing in (auth/supabase.ts resolveUser) says whose it
 * is. What an app says is kept (keepClocks: plan_prefs.tz_min), so a restart, a second server or a job at night has it too. Somebody
 * no app has spoken for yet is on HOME_TZ, and this is the only place that says what that is (scripts/check-clock.ts sees to it).
 *
 * No imports beyond Node's: the jobs Worker bundles code that comes through here.
 */
import { AsyncLocalStorage } from "node:async_hooks";

/** India's, where X0 began: a clock for somebody whose own is not known yet. */
export const HOME_TZ = 330;
const WEST = -720, EAST = 840;
const PEOPLE_MAX = 50_000;
/** Somebody who has never said it is not looked up again for this long; one whose read failed, for a moment. */
const NONE_MS = 10 * 60_000, FAILED_MS = 30_000;
/** Two devices on two clocks: the one before is not gone back to within this long, or the two would move their routines to and fro. */
const BACK_MS = 10 * 60_000;
/** The most a request waits for a kept clock to be read, once a person and server start. */
const READ_MS = 1_500;

/** An offset that can be true (whole minutes, -12 h to +14 h), from a number or its text; undefined for anything else. */
export function offsetOf(v: unknown): number | undefined {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) && n >= WEST && n <= EAST ? Math.round(n) : undefined;
}

// ------------------------------------------------------------------ everybody's

interface Said { tz: number; at: number; before?: number }
const people = new Map<string, Said>();
const none = new Map<string, number>();
/** Of those, the ones a read said have none kept (not a read that failed). */
const neverSaid = new Set<string>();
const reading = new Map<string, Promise<number | null>>();
const ears: Array<(userId: string, tz: number) => void> = [];
let kept: { save: (userId: string, tz: number) => void; load: (userId: string) => Promise<number | null> } | null = null;

/** Where the offsets are kept between restarts; null for this server's memory alone. */
export function keepClocks(k: typeof kept): void { kept = k; }
/** Who hears that somebody's clock is another one now (summer time, a trip), and once for each person after a start. */
export function onClock(fn: (userId: string, tz: number) => void): void { ears.push(fn); }

function remember(userId: string, tz: number, before?: number): void {
  none.delete(userId);
  neverSaid.delete(userId);
  people.delete(userId);
  people.set(userId, { tz, at: Date.now(), ...(before !== undefined ? { before } : {}) });
  if (people.size > PEOPLE_MAX) people.delete(people.keys().next().value!);
}

function notYet(userId: string, ms: number): void {
  if (none.size > PEOPLE_MAX) { none.clear(); neverSaid.clear(); }
  none.set(userId, Date.now() + ms);
}

/** An app of theirs has just said its offset: theirs from now on. */
export function tzSaid(userId: string, tz: number): void {
  const was = people.get(userId);
  if (was?.tz === tz) return;
  if (was?.before === tz && Date.now() - was.at < BACK_MS) return;
  remember(userId, tz, was?.tz);
  for (const hear of [kept?.save, ...ears]) { try { hear?.(userId, tz); } catch { /* theirs in memory still */ } }
}

/** Their offset as their apps last said it, read from where it is kept when this server has not heard it; null when it was never said. */
export async function knownTz(userId: string): Promise<number | null> {
  const known = people.get(userId);
  if (known) return known.tz;
  if (!kept || (none.get(userId) ?? 0) > Date.now()) return null;
  let read = reading.get(userId);
  if (!read) {
    read = kept.load(userId).then((tz) => {
      // Said while it was being read: that one is newer.
      const said = people.get(userId);
      if (said) return said.tz;
      const own = offsetOf(tz);
      if (own !== undefined) { remember(userId, own); return own; }
      notYet(userId, NONE_MS);
      neverSaid.add(userId);
      return null;
    }).catch(() => { notYet(userId, FAILED_MS); return null; }).finally(() => { reading.delete(userId); });
    reading.set(userId, read);
  }
  return read;
}
/** The same, for an answer somebody is waiting for: null when it is not read within READ_MS. */
export async function knownTzSoon(userId: string): Promise<number | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([knownTz(userId), new Promise<null>((r) => { timer = setTimeout(r, READ_MS, null); })]);
  } finally { clearTimeout(timer); }
}
/** The same without waiting: undefined when this server has not heard it since it started. */
export const heardTz = (userId: string): number | undefined => people.get(userId)?.tz;
/** Somebody's offset, whoever is asking. */
export async function theirTz(userId: string): Promise<number> { return (await knownTz(userId)) ?? HOME_TZ; }

// ------------------------------------------------------------------ whose this is

/** `said`: the offset this request came with (`passed`: the one it was made in did). `device`: the same, as a device's own word. */
interface Mine { said?: number; passed?: boolean; device?: number; userId?: string }
const mine = new AsyncLocalStorage<Mine>();

/** The offset of whoever this work is for. */
export function myTz(): number {
  const m = mine.getStore();
  return m?.said ?? (m?.userId ? people.get(m.userId)?.tz : undefined) ?? HOME_TZ;
}
/** Whether myTz() is something an app of theirs said, and not the one everybody starts with. */
export function clockSure(): boolean {
  const m = mine.getStore();
  return m?.said !== undefined || (!!m?.userId && people.has(m.userId));
}
/** An offset that came with something: a request's own field, a kept row's. Theirs when there is none, or it can't be true. */
export const tzOr = (v: unknown): number => offsetOf(v) ?? myTz();

/** The day it is for them, "2026-11-02"; `ms`: the day that moment falls on. */
export const myDay = (ms = Date.now()): string => new Date(ms + myTz() * 60_000).toISOString().slice(0, 10);

const field = (from: unknown, name: string): unknown => (from && typeof from === "object" ? (from as Record<string, unknown>)[name] : undefined);

/**
 * Fastify's preHandler, in the way of the AI permission's (privacy/aiGate.ts): the handler, and all it awaits, is on the clock the request
 * came with. `tzOffsetMinutes` is a device's own word, and is kept as theirs; `tz` is what a screen of ours had when it was drawn, and
 * counts for this request alone. A screen's reads of our own routes, made in its request, are on its clock.
 */
export function clockHook(req: { query?: unknown; body?: unknown; params?: unknown }, _reply: unknown, done: () => void): void {
  const device = offsetOf(field(req.body, "tzOffsetMinutes")) ?? offsetOf(field(req.query, "tzOffsetMinutes"));
  const own = device ?? offsetOf(field(req.body, "tz")) ?? offsetOf(field(req.query, "tz")) ?? offsetOf(field(req.params, "tz"));
  const outer = mine.getStore();
  mine.run({
    ...(outer?.userId ? { userId: outer.userId } : {}),
    ...(own !== undefined ? { said: own } : outer?.said !== undefined ? { said: outer.said, passed: true } : {}),
    ...(device !== undefined ? { device } : {}),
  }, done);
}

/** The device's own word in a request the hook could not read (a form: its fields come after): this request's clock, and theirs. */
export function deviceSaid(v: unknown): void {
  const tz = offsetOf(v), m = mine.getStore();
  if (tz === undefined || !m) return;
  m.said = tz;
  if (m.userId) tzSaid(m.userId, tz); else m.device = tz;
}

/** This request is `userId`'s (auth/supabase.ts resolveUser): what their device said is theirs, and what it did not say is looked up. */
export async function clockSignedIn(userId: string): Promise<void> {
  const m = mine.getStore();
  if (!m) return;
  // Asked for somebody else from inside this one: not on this one's clock.
  if (m.passed && m.userId !== userId) { delete m.said; delete m.passed; }
  m.userId = userId;
  if (m.device !== undefined) { const tz = m.device; delete m.device; tzSaid(userId, tz); }
  if (people.has(userId)) return;
  const said = m.passed ? undefined : m.said;
  if (said !== undefined) {
    // Nobody has ever heard their clock: a screen's is better than none, until a device says its own.
    void knownTz(userId).then((tz) => { if (tz === null && neverSaid.has(userId)) tzSaid(userId, said); });
    return;
  }
  await knownTzSoon(userId);
}

/** `work` on `userId`'s clock, whoever's request or none this is. */
export async function onClockOf<T>(userId: string, work: () => T | Promise<T>): Promise<T> {
  if (mine.getStore()?.userId === userId) return work();
  await knownTz(userId);
  return mine.run({ userId }, work);
}
