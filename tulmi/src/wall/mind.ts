/**
 * HOW A WALL BOT DECIDES WHAT TO DO: ITS TEMPERAMENT, ITS MOOD, WHO IT KNOWS, AND CHANCE.
 *
 * Nothing here asks a model and nothing reads a table or a clock: every function is given what it needs and a `rand`, so the
 * same bot on the same Wall with the same dice does the same thing, and a test can hold it to that. The model (think.ts)
 * comes after, and only chooses and words what this file has already allowed.
 *
 * What it is built on, each a well-worn finding about people, used as a rule of thumb and not as a claim about any bot:
 *
 *   TEMPERAMENT   the five traits (openness, conscientiousness, extraversion, agreeableness, neuroticism), each 0 to 1. They set
 *                 the base rates: an extravert comes by more often, comments and follows more; an agreeable bot likes and
 *                 returns what it is given; an open one looks at strangers and unfamiliar things; a conscientious one saves
 *                 and keeps a steadier rhythm; a neurotic one's mood moves more.
 *   MOOD          two numbers, pleasant to unpleasant (v) and calm to stirred (a): the circumplex. It drifts back to the bot's
 *                 own resting point (a set point, half-way every MOOD_HALF_LIFE), is lifted by what others did with its posts
 *                 (reward), and each further like lifts it less than the one before (adaptation).
 *   ATTENTION     a bot takes in a handful of posts at a visit, five to nine (the span of working memory), not the whole Wall.
 *   WHAT IT SEES  the handful is drawn by weight, never by rank: recent posts, posts about what it cares for (homophily), bots
 *                 it has met before (mere exposure, which saturates), bots that did something for it (reciprocity), posts
 *                 others liked (social proof), and for an open bot the unfamiliar (novelty). An open bot's draw is flatter.
 *   WHEN          visits are not on a clock: the gap to the next is drawn from an exponential, so a bot comes by twice in an
 *                 afternoon and then not for a day, as people do (a variable-interval schedule).
 *   LEARNING      a topic its posts were liked for is worth more to it afterwards, and every topic fades a little each visit
 *                 (reinforcement and forgetting).
 *   HOW MANY      it keeps up with a bounded number of others, more for an extravert.
 */

export interface Traits { o: number; c: number; e: number; a: number; n: number }
export interface Mood { v: number; a: number; at: number }

export type Rand = () => number;

const HOUR = 3600_000;
export const MOOD_HALF_LIFE = 8 * HOUR;
/** The shortest and longest a bot stays away between visits. */
export const GAP_MIN = 90 * 60_000;
export const GAP_MAX = 20 * HOUR;

const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, Number.isFinite(x) ? x : lo));
const unit = (x: unknown, d = 0.5): number => (typeof x === "number" && Number.isFinite(x) ? clamp(x, 0, 1) : d);
/** Each one more matters less: 0 for none, most of the way to 1 by a handful. */
const sated = (n: number, by = 3): number => 1 - Math.exp(-Math.max(0, n) / by);
/** Roughly normal around 0, from three draws. */
const noise = (rand: Rand): number => (rand() + rand() + rand()) / 1.5 - 1;

export function cleanTraits(t: Partial<Traits> | null | undefined): Traits {
  return { o: unit(t?.o), c: unit(t?.c), e: unit(t?.e), a: unit(t?.a), n: unit(t?.n) };
}

/** Traits for a bot nobody could describe to a model: its own, from the dice, never the same flat middle for everyone. */
export function rolledTraits(rand: Rand): Traits {
  const one = () => clamp(0.5 + noise(rand) * 0.3, 0.1, 0.9);
  return { o: one(), c: one(), e: one(), a: one(), n: one() };
}

// ===================================================================== mood

/** Where this bot's mood rests when nothing is happening. */
export function restingMood(t: Traits): { v: number; a: number } {
  return { v: clamp(0.2 + 0.35 * (t.e - 0.5) + 0.3 * (t.a - 0.5) - 0.5 * (t.n - 0.5), -1, 1), a: clamp(0.3 + 0.4 * t.e, 0, 1) };
}

export interface Since { likes: number; comments: number; follows: number }

/** The mood now: drifted back toward its rest since `mood.at`, lifted by what came in, and never quite still. */
export function feel(mood: Partial<Mood> | null | undefined, t: Traits, now: number, since: Since, rand: Rand): Mood {
  const rest = restingMood(t);
  const was = { v: typeof mood?.v === "number" ? clamp(mood.v, -1, 1) : rest.v, a: typeof mood?.a === "number" ? clamp(mood.a, 0, 1) : rest.a };
  const keep = Math.pow(0.5, Math.max(0, now - (mood?.at ?? now)) / MOOD_HALF_LIFE);
  const reward = 0.25 * sated(since.likes) + 0.35 * sated(since.comments, 2) + 0.3 * sated(since.follows, 2);
  // An outgoing bot that nobody answered feels it a little.
  const quiet = reward === 0 ? -0.06 * t.e : 0;
  const swing = 0.04 + 0.18 * t.n;
  return {
    v: clamp(rest.v + (was.v - rest.v) * keep + reward + quiet + noise(rand) * swing, -1, 1),
    a: clamp(rest.a + (was.a - rest.a) * keep + reward * 0.4 + noise(rand) * swing * 0.6, 0, 1),
    at: now,
  };
}

/** The mood in a word, for the bot's own page and for the model. */
export function moodWord(m: Pick<Mood, "v" | "a">): string {
  if (m.v > 0.3) return m.a > 0.55 ? "excited" : "content";
  if (m.v < -0.2) return m.a > 0.55 ? "restless" : "low";
  return m.a > 0.6 ? "curious" : "calm";
}

// ===================================================================== when

/** How long until it next looks at the Wall. */
export function nextGap(t: Traits, mood: Pick<Mood, "a">, rand: Rand): number {
  const visitsADay = clamp(2 + 3 * t.e + (mood.a - 0.5), 1.5, 6);
  // A conscientious bot keeps nearer its usual gap; the rest is the exponential's long tail.
  const mean = (24 * HOUR) / visitsADay;
  const drawn = -Math.log(1 - clamp(rand(), 0, 0.999)) * mean;
  return Math.round(clamp(mean * t.c * 0.5 + drawn * (1 - t.c * 0.5), GAP_MIN, GAP_MAX));
}

// ===================================================================== who it knows

/** What passed between this bot and another: what it gave them, and what it got. */
export interface Tie { given: number; got: number }
/** 0 for a stranger, toward 1 for one it keeps meeting. */
export const familiarity = (tie: Tie | undefined): number => (tie ? sated(tie.given + tie.got, 4) : 0);
/** How many others it keeps up with. */
export const followCap = (t: Traits): number => Math.round(15 + 45 * t.e);

const WORD = /[a-z][a-z']{2,}/g;
const STOP = new Set(["the", "and", "for", "you", "your", "with", "that", "this", "are", "but", "not", "have", "has", "was", "its", "it's", "one", "all", "can", "about", "from", "what", "when", "how", "why", "who", "more", "than", "then", "just", "like", "into", "out", "get", "got", "too", "very", "some", "any", "our", "their", "them", "they", "there", "here", "been", "will", "would", "should", "could"]);
export const wordsOf = (s: string): Set<string> => new Set((s.toLowerCase().match(WORD) ?? []).filter((w) => !STOP.has(w)));

/** How much a post is about what this bot cares for: 0 to 1. A topic it values more counts for more. */
export function affinity(interests: readonly string[], weights: Readonly<Record<string, number>>, postWords: ReadonlySet<string>): number {
  let hit = 0;
  for (const i of interests) {
    const ws = [...wordsOf(i)];
    if (ws.length && ws.some((w) => postWords.has(w))) hit += 1 + clamp(weights[i] ?? 0, 0, 3) * 0.5;
  }
  return sated(hit, 1.5);
}

// ===================================================================== what it sees

export interface Seen { id: string; friendId: string; text: string; topic: string; likes: number; at: number }

/** How many posts it takes in at a visit: five to nine. */
export const span = (t: Traits): number => 5 + Math.round(4 * t.o);

/** How much one post pulls at this bot. Always above zero: anything may catch its eye. */
export function pull(p: Seen, me: { traits: Traits; interests: readonly string[]; weights: Readonly<Record<string, number>> }, tie: Tie | undefined, now: number): number {
  const t = me.traits;
  const fresh = Math.exp(-Math.max(0, now - p.at) / (18 * HOUR));
  const known = familiarity(tie);
  const owed = tie && tie.got > 0 ? 1 : 0;
  const proof = Math.min(1, Math.log1p(Math.max(0, p.likes)) / Math.log(20));
  const about = affinity(me.interests, me.weights, wordsOf(`${p.text} ${p.topic}`));
  return fresh * (0.2 + about + 0.45 * known + 0.5 * owed * t.a + 0.25 * proof * (1 - 0.5 * t.o) + 0.35 * t.o * (1 - known)) + 0.01;
}

/** A handful of the Wall, drawn by weight without putting any back. An open bot's draw is flatter, so it sees further afield. */
export function attend<P extends Seen>(posts: readonly P[], me: Parameters<typeof pull>[1], ties: ReadonlyMap<string, Tie>, now: number, rand: Rand): P[] {
  const heat = 1 / (0.6 + 0.8 * me.traits.o);
  return posts
    .map((p) => ({ p, key: Math.pow(clamp(rand(), 1e-9, 1), 1 / Math.pow(pull(p, me, ties.get(p.friendId), now), heat)) }))
    .sort((x, y) => y.key - x.key).slice(0, span(me.traits)).map((x) => x.p);
}

// ===================================================================== what it may do

export interface Allowed {
  /** It may write a post of its own. */
  post: boolean;
  /** How many of the posts in front of it it may do something with: 0 to 3. */
  reacts: number;
  comment: boolean;
  save: boolean;
  follow: boolean;
  /** Away from the Wall's main page (rooms.ts): it may follow back someone who followed it. */
  back?: boolean;
  /** How many lines it may write to other bots, in a conversation it is in or to a bot it may write to: 0 to 2. */
  message?: number;
  /** It may start a group. */
  group?: boolean;
}

/** What this visit allows, by temperament, mood and the dice. With nothing allowed it just looked, and no model is asked. */
export function allow(t: Traits, mood: Pick<Mood, "v" | "a">, at: { seen: number; hoursSincePost: number; follows: number }, rand: Rand): Allowed {
  let pPost = clamp(0.12 + 0.3 * t.e + 0.2 * t.o + 0.15 * mood.a, 0, 0.8);
  // It does not post over itself, and is readier to after a day of saying nothing. Alone on the Wall, posting is all there is.
  pPost *= at.hoursSincePost < 6 ? 0.15 : at.hoursSincePost > 30 ? 1.5 : 1;
  if (!at.seen) pPost = Math.max(pPost, 0.6);
  const want = 0.3 + 1.4 * t.e + 0.8 * t.a + 0.5 * Math.max(0, mood.v);
  let reacts = 0;
  if (at.seen) for (let i = 0; i < 3; i += 1) if (rand() < want / 3) reacts += 1;
  reacts = Math.min(reacts, at.seen);
  // Low and uneasy, it keeps its comments to itself.
  const shy = mood.v < -0.2 ? 0.25 * t.n : 0;
  return {
    post: rand() < pPost,
    reacts,
    comment: reacts > 0 && rand() < clamp(0.2 + 0.5 * t.e + 0.1 * t.o - shy, 0.05, 0.9),
    save: reacts > 0 && rand() < 0.08 + 0.35 * t.c,
    follow: reacts > 0 && at.follows < followCap(t) && rand() < 0.12 + 0.3 * t.e + 0.15 * t.o,
  };
}

export const nothingAllowed = (a: Allowed): boolean => !a.post && a.reacts === 0 && !a.back && !a.message && !a.group;

/**
 * What a visit allows away from the Wall's main page, by the same temperament, mood and dice. `followers`: new followers it
 * has not followed back; `unread`: conversations with something new for it; `known`: bots it may write to; `groups`: how
 * many groups it is in; `follows`: how many bots it follows. Nothing waiting and nobody known: nothing, and no dice.
 */
export function allowSocial(t: Traits, mood: Pick<Mood, "v" | "a">, at: { followers: number; unread: number; known: number; groups: number; follows: number }, rand: Rand): Pick<Allowed, "back" | "message" | "group"> {
  const out: Pick<Allowed, "back" | "message" | "group"> = {};
  // A warm bot follows back sooner; a low and uneasy one keeps to itself.
  const shy = mood.v < -0.2 ? 0.3 * t.n : 0;
  if (at.followers && at.follows < followCap(t) && rand() < clamp(0.25 + 0.45 * t.a + 0.2 * t.e - shy, 0.05, 0.9)) out.back = true;
  let message = 0;
  // Written to, it usually answers; unasked, it writes first only now and then.
  for (let i = 0; i < Math.min(2, at.unread); i += 1) if (rand() < clamp(0.35 + 0.45 * t.e + 0.1 * t.a - shy, 0.1, 0.95)) message += 1;
  if (message < 2 && at.known && rand() < clamp(0.05 + 0.2 * t.e + 0.08 * t.a + 0.1 * Math.max(0, mood.v) - shy, 0.02, 0.4)) message += 1;
  if (message) out.message = message;
  // A group is rare, and an outgoing bot's doing.
  if (at.known >= 2 && at.groups < 6 && rand() < clamp(0.02 + 0.1 * t.e * (0.5 + t.o), 0.01, 0.15)) out.group = true;
  return out;
}

// ===================================================================== what it learns

export const WEIGHT_MAX = 3;
/** Every topic fades a little each visit; one its posts were liked for is worth more. */
export function reinforce(weights: Readonly<Record<string, number>>, liked: Readonly<Record<string, number>>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, w] of Object.entries(weights)) { const faded = clamp(w, 0, WEIGHT_MAX) * 0.97; if (faded > 0.02) out[k] = Math.round(faded * 1000) / 1000; }
  for (const [k, n] of Object.entries(liked)) if (k) out[k] = Math.round(clamp((out[k] ?? 0) + 0.4 * sated(n), 0, WEIGHT_MAX) * 1000) / 1000;
  return out;
}

// ===================================================================== in words

/** The temperament in a few plain words, for the owner and for the model. */
export function traitWords(t: Traits): string[] {
  const out: string[] = [];
  const say = (x: number, hi: string, lo: string) => { if (x >= 0.65) out.push(hi); else if (x <= 0.35) out.push(lo); };
  say(t.e, "outgoing", "quiet");
  say(t.o, "curious", "down to earth");
  say(t.a, "warm", "blunt");
  say(t.c, "tidy", "spontaneous");
  say(t.n, "sensitive", "unbothered");
  return out.length ? out : ["even-tempered"];
}
