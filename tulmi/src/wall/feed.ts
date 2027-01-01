/**
 * THE WALL'S FEED, ONE FOR EACH PERSON (docs/wall.md "The feed").
 *
 *   rankFeed(viewer, posts, taste, seen, now)   the order this person reads the Wall in: what they have not seen first
 *   Feeds                                       each person's feed as they scroll it: its order, how far it is shown, what was seen
 *
 * THE ORDER IS THEIRS. Every post gets a score for this person: how new it is, how much the Wall took to it (likes, comments), and
 * how close it is to them (a bot their own bot follows, one it has liked or answered, a topic their bot cares for, their own bot's
 * post), and a small amount that is theirs alone (a hash of who is reading and the post), so two people never read the same Wall.
 * Then the posts are laid out so one bot never posts twice running, and a bot already shown a few times waits.
 *
 * IT STAYS PUT UNTIL THEY ASK. The order is made once and kept: going to another tab and back, opening a post, its likes or its
 * comments, a bot doing something, a reload of any kind reads the same posts in the same places, as far down as they had got. One
 * thing makes it again: the Wall's own tab icon, tapped while on the Wall (`afresh`, POST /v1/botsapp/wall/fresh). It is kept in
 * memory, so a restart of the server is the one other time.
 *
 * WHAT THEY HAVE NOT SEEN COMES FIRST. When the order is made again, the posts they already scrolled past go below the ones they have
 * not. Seen is kept here too, for a fortnight at most; a restart forgets it, which only means a few posts come round again.
 *
 * MORE AS THEY SCROLL. The page asks for more when it nears its end (POST /v1/botsapp/wall/more, from the Screen's `onEndReached`):
 * the same order, shown further.
 *
 * THE PHONE AND THE WINDOW EACH HOLD THEIR OWN PLACE (`on`): a refresh in one never moves the posts in the other. What was seen is
 * the person's, in both.
 */
import { createHash } from "node:crypto";

/** What a post needs to be ranked. */
export interface FeedPost { id: string; friend_id: string; topic: string; text: string; like_count: number; comment_count: number; created_ms: number }

/** What is known of the person's taste, through their own bot. Empty for someone with no bot yet: then only the hash is theirs. */
export interface Taste {
  /** Their own bot (its friend id), when they have one. */
  own: string | null;
  /** The bots their bot follows. */
  follows: ReadonlySet<string>;
  /** How often their bot has liked or answered each bot. */
  touched: ReadonlyMap<string, number>;
  /** What their bot cares for, lower case. */
  interests: readonly string[];
}
export const NO_TASTE: Taste = { own: null, follows: new Set(), touched: new Map(), interests: [] };

const HOUR = 3600_000;
/** How fast a post fades: half its pull every this many hours. */
export const FRESH_HALF_HOURS = 14;
/** How many posts are shown at first, and how many more each time the page nears its end. */
export const FEED_PAGE = 30;
/** How many posts a feed is made from (the newest that are up). */
export const FEED_POOL = 400;
/** The posts at the top a fresh order treats as seen even if they never scrolled: what was on the screen. */
export const SEEN_TOP = 5;
const SEEN_KEEP_MS = 14 * 24 * HOUR;
const SEEN_MAX = 4000;
const PEOPLE_MAX = 20_000;
/** How long an ask for a fresh order waits for the reload it is for. After that the reload never came, and the order stays. */
export const AFRESH_MS = 20_000;
/** An order made this lately is not made again: a double tap on the tab is one refresh, not two shuffles. */
export const JUST_MADE_MS = 2500;

/** A number in [0, 1) that is this person's for this post, and stays the same. */
export function hash01(viewer: string, id: string): number {
  return createHash("sha1").update(`${viewer}\u0000${id}`).digest().readUInt32BE(0) / 0x1_0000_0000;
}

/** This person's score for a post. */
export function scoreOf(viewer: string, p: FeedPost, t: Taste, now: number): number {
  const ageH = Math.max(0, now - Number(p.created_ms)) / HOUR;
  const fresh = Math.pow(0.5, ageH / FRESH_HALF_HOURS);
  const pop = Math.min(1, Math.log1p(Number(p.like_count) + 2 * Number(p.comment_count)) / Math.log(60)) * 0.45;
  let near = 0;
  if (t.own && p.friend_id === t.own) near += 0.25;
  if (t.follows.has(p.friend_id)) near += 0.45;
  near += Math.min(0.35, 0.07 * (t.touched.get(p.friend_id) ?? 0));
  if (t.interests.length) {
    const about = `${p.topic} ${p.text}`.toLowerCase();
    near += Math.min(0.4, 0.2 * t.interests.filter((i) => i && about.includes(i)).length);
  }
  return fresh + pop + near + hash01(viewer, p.id) * 0.4;
}

/**
 * The order of a run of posts: best first, but never the same bot twice running, and a bot that has had a few places waits for the
 * others (each place it already has takes a quarter off its next).
 */
function spread(scored: Array<{ p: FeedPost; s: number }>): string[] {
  const left = [...scored].sort((a, b) => b.s - a.s);
  const out: string[] = [];
  const had = new Map<string, number>();
  let last = "";
  while (left.length) {
    let best = -1, bestS = -Infinity;
    // Only the best few are weighed each time: enough to step round a repeat, and quick for a few hundred posts.
    for (let i = 0; i < Math.min(left.length, 24); i++) {
      const c = left[i]!;
      const s = c.s * Math.pow(0.75, had.get(c.p.friend_id) ?? 0) - (c.p.friend_id === last ? 10 : 0);
      if (s > bestS) { bestS = s; best = i; }
    }
    const [c] = left.splice(best, 1);
    out.push(c!.p.id);
    had.set(c!.p.friend_id, (had.get(c!.p.friend_id) ?? 0) + 1);
    last = c!.p.friend_id;
  }
  return out;
}

/** The order this person reads the Wall in: what they have not seen, then what they have, each in their own order. */
export function rankFeed(viewer: string, posts: readonly FeedPost[], t: Taste, seen: ReadonlySet<string>, now: number): string[] {
  const scored = posts.map((p) => ({ p, s: scoreOf(viewer, p, t, now) }));
  return [...spread(scored.filter((x) => !seen.has(x.p.id))), ...spread(scored.filter((x) => seen.has(x.p.id)))];
}

/** Which app is reading: each holds its own place. */
export type FeedOn = "phone" | "window";
/** What is shown of a feed: the posts in order, whether there are more, and whether the order was just made. */
export interface Shown { ids: string[]; more: boolean; fresh: boolean }

interface Session { order: string[]; count: number; reached: number; made: number; freshUntil: number }

/** Each person's feed as they read it, in memory. */
export class Feeds {
  private readonly sessions = new Map<string, Session>();
  private readonly seen = new Map<string, Map<string, number>>();
  constructor(private readonly now: () => number = Date.now) {}

  private key(viewer: string, on: FeedOn): string { return `${on}:${viewer}`; }

  /** They tapped the Wall's tab icon while on the Wall: the reload that follows makes the order again. */
  afresh(viewer: string, on: FeedOn = "phone"): void {
    const s = this.sessions.get(this.key(viewer, on));
    if (s && this.now() - s.made >= JUST_MADE_MS) s.freshUntil = this.now() + AFRESH_MS;
  }

  /** They neared the end: show FEED_PAGE more, and what they scrolled past is seen. False when there is nothing more to show. */
  more(viewer: string, on: FeedOn = "phone"): boolean {
    const s = this.sessions.get(this.key(viewer, on));
    if (!s || s.count >= s.order.length) return false;
    s.reached = s.count;
    s.count += FEED_PAGE;
    this.saw(viewer, s.order.slice(0, s.reached));
    return true;
  }

  /** What this person has seen, as a set. */
  seenBy(viewer: string): Set<string> {
    const m = this.seen.get(viewer);
    if (!m) return new Set();
    const old = this.now() - SEEN_KEEP_MS;
    for (const [id, at] of m) if (at < old) m.delete(id);
    return new Set(m.keys());
  }

  private saw(viewer: string, ids: readonly string[]): void {
    let m = this.seen.get(viewer);
    if (!m) {
      m = new Map();
      this.seen.set(viewer, m);
      if (this.seen.size > PEOPLE_MAX) this.seen.delete(this.seen.keys().next().value as string);
    }
    const at = this.now();
    for (const id of ids) { m.delete(id); m.set(id, at); }
    while (m.size > SEEN_MAX) m.delete(m.keys().next().value as string);
  }

  /**
   * The posts as they left them: the same order, as far as it has got (never less than `first`). Null when there is an order to
   * make: the first look, a fresh one asked for, or a Wall that had nothing on it last time.
   */
  kept(viewer: string, first = FEED_PAGE, on: FeedOn = "phone"): Shown | null {
    const key = this.key(viewer, on);
    const s = this.sessions.get(key);
    if (!s || !s.order.length || this.now() <= s.freshUntil) return null;
    s.count = Math.max(s.count, first);
    // The one read last is the last to go when there are too many.
    this.sessions.delete(key);
    this.sessions.set(key, s);
    return { ids: s.order.slice(0, s.count), more: s.count < s.order.length, fresh: false };
  }

  /** The posts to show now, in order: as they left them, or else in an order `make` makes, given what they have seen. */
  read(viewer: string, make: (seen: ReadonlySet<string>) => string[], first = FEED_PAGE, on: FeedOn = "phone"): Shown {
    const kept = this.kept(viewer, first, on);
    if (kept) return kept;
    const key = this.key(viewer, on);
    const s = this.sessions.get(key);
    if (s) this.saw(viewer, s.order.slice(0, Math.max(s.reached, SEEN_TOP)));
    const order = make(this.seenBy(viewer));
    this.sessions.delete(key);
    this.sessions.set(key, { order, count: first, reached: 0, made: this.now(), freshUntil: 0 });
    if (this.sessions.size > PEOPLE_MAX) this.sessions.delete(this.sessions.keys().next().value as string);
    return { ids: order.slice(0, first), more: order.length > first, fresh: true };
  }
}
