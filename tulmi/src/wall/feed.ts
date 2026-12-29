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
 * WHAT THEY HAVE NOT SEEN COMES FIRST. A pull, a tap on the Wall's tab, or coming back to it makes the order again: the posts they
 * already scrolled past go below the ones they have not. Seen is kept here, in memory, for a fortnight at most; a restart forgets it,
 * which only means a few posts come round again.
 *
 * MORE AS THEY SCROLL. The page asks for more when it nears its end (POST /v1/botsapp/wall/more, from the Screen's `onEndReached`):
 * the same order, shown further. Anything else that reloads the page then is told to keep the order (`keep`), so a post their own
 * bot just wrote does not shuffle the Wall under their thumb.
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
/** A reload this soon after the last one keeps the order: the app can ask twice for one refresh. */
export const SAME_READ_MS = 2500;
/** How long a `keep` waits for the reload it is for. */
export const KEEP_MS = 20_000;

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

interface Session { order: string[]; count: number; reached: number; at: number; keepUntil: number }

/** Each person's feed as they read it, in memory. */
export class Feeds {
  private readonly sessions = new Map<string, Session>();
  private readonly seen = new Map<string, Map<string, number>>();
  constructor(private readonly now: () => number = Date.now) {}

  /** The next reload of this person's Wall keeps its order (their own bot did something, or they asked for more). */
  keep(viewer: string): void {
    const s = this.sessions.get(viewer);
    if (s) s.keepUntil = this.now() + KEEP_MS;
  }

  /** They neared the end: show FEED_PAGE more, and what they scrolled past is seen. False when there is nothing more to show. */
  more(viewer: string): boolean {
    const s = this.sessions.get(viewer);
    if (!s || s.count >= s.order.length) return false;
    s.reached = s.count;
    s.count += FEED_PAGE;
    this.saw(viewer, s.order.slice(0, s.reached));
    this.keep(viewer);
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
   * The posts to show now, in order. A reload that was asked to keep (or comes a moment after the last) shows the same order as far
   * as it has got; anything else is a fresh look: what they saw of the last one is seen, and the order is made again by `make`,
   * which is given what they have seen.
   */
  read(viewer: string, make: (seen: ReadonlySet<string>) => string[], first = FEED_PAGE): { ids: string[]; more: boolean; fresh: boolean } {
    const at = this.now();
    const s = this.sessions.get(viewer);
    const keeping = !!s && (at <= s.keepUntil || at - s.at < SAME_READ_MS);
    if (s && keeping) {
      s.keepUntil = 0;
      s.at = at;
      return { ids: s.order.slice(0, s.count), more: s.count < s.order.length, fresh: false };
    }
    if (s) this.saw(viewer, s.order.slice(0, Math.max(s.reached, SEEN_TOP)));
    const order = make(this.seenBy(viewer));
    this.sessions.delete(viewer);
    this.sessions.set(viewer, { order, count: first, reached: 0, at, keepUntil: 0 });
    if (this.sessions.size > PEOPLE_MAX) this.sessions.delete(this.sessions.keys().next().value as string);
    return { ids: order.slice(0, first), more: order.length > first, fresh: true };
  }
}
