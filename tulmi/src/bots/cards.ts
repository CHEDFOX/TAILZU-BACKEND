/**
 * A CARD A BOT LEAVES UNDER ITS WORDS, FOR WORK THAT HAS A SCREEN OF ITS OWN (docs/talk-door.md section 3).
 *
 *   cardLink(card, label) -> { label, url }   what goes in the answer's `opens`
 *   cardOf(url)           -> BotCard | null   read back when the turn is drawn
 *
 * A bot's flow lives on its own screens: a lesson, a set, a picker. In Xobe the bot answers in the thread, so the answer has to
 * hold the way into that flow, and enough of it to be worth reading. Everything already carries `opens` (the envelope, the door,
 * Talk's kept turn, a bot's own chat), so a card is a link there whose address is the card itself: nothing new rides beside the
 * answer, and every chat that draws a link draws the card (screens/bots/botCards.ts).
 *
 * What a card says is what was true when it was given; what it opens is always the live screen.
 *
 * Read as data: a kind not on the list, or a field that is not what it should be, is no card.
 */
export const CARD_SCHEME = "x0-card:";

/** Babbl: the course they are on, and the way into its next lesson. */
export interface LessonCard {
  k: "lesson"; target: string; name: string;
  /** Where they are on the path, and what the unit lets them do. */
  at?: number; of?: number; goal?: string;
  due: number; words: number;
  /** What it is taught in, to go on in or change; `to`: the one they just asked for instead. */
  from?: string; fromName?: string; to?: Tongue;
}
/** A language by its tag and its own name. */
export interface Tongue { tag: string; name: string }
/** Babbl: a language not started yet. Asks what to teach it in (`in`, likeliest first) unless they said (`from`), then what it is for. */
export interface LearnCard { k: "learn"; target: string; name: string; from?: string; fromName?: string; in?: Tongue[] }
/** Babbl: no language named and none started. Opens the picker. */
export interface PickCard { k: "pick" }
/** Babbl: how something is said. `kept`: it is in their words and comes back in practice. */
export interface SaidCard { k: "said"; target: string; name: string; say: string; means: string; note?: string; kept: boolean }

/** Where a "go" card opens: a bot's own page or one thing on it, by name. The screen each is lives with the drawing (screens/bots/botCards.ts). */
export const WAYS = ["plan", "capture", "worklink", "trip", "mail", "meetings", "meeting", "cinema", "subs", "dub", "watch", "bot", "reel"] as const;
export type Way = (typeof WAYS)[number];
/** Any bot: the way to its page, or to the one thing the answer was about (`ref`). */
export interface GoCard { k: "go"; to: Way; title: string; line?: string; ref?: string }
/** Nudj: one press on what its box did (`undo`), or is ready to do (`ask`), through the act door (POST /v1/widgets/act). */
export interface ActCard { k: "act"; item: string; action: "undo" | "ask"; label: string }
/** Kutt: what it understood they want made, ready to start (cinema/propose.ts). A picture is never one: that is made in the answer. */
export interface MakeCard { k: "make"; kind: "film" | "scene"; concept: string; seconds: number; aspect: string }

export type BotCard = LessonCard | LearnCard | PickCard | SaidCard | GoCard | ActCard | MakeCard;

const REF = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/;
const ITEM = /^[a-z]{2,10}:[A-Za-z0-9._:@-]{1,240}$/;
/** The ways that open one thing: without its id there is nothing to open. */
const NEEDS_REF: ReadonlySet<Way> = new Set<Way>(["capture", "meeting", "bot", "reel"]);
const TAG = /^[A-Za-z]{2,8}(-[A-Za-z0-9]{2,8})*$/;
const words = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const count = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(99_999, Math.round(v))) : 0);

/** The longest link a turn keeps (botsBots/chat.ts): a card past it would be dropped whole. */
const LINK_MAX = 2000;
const linkOf = (card: BotCard): string => `${CARD_SCHEME}${Buffer.from(JSON.stringify(card)).toString("base64url")}`;

export function cardLink(card: BotCard, label: string): { label: string; url: string } {
  let url = linkOf(card);
  // A script outside ASCII takes three bytes a letter: the note goes before the words do.
  if (url.length > LINK_MAX && card.k === "said") { const { note: _note, ...rest } = card; url = linkOf(rest); }
  return { label: label.slice(0, 60), url };
}

export const isCard = (url: unknown): boolean => typeof url === "string" && url.startsWith(CARD_SCHEME);

export function cardOf(url: unknown): BotCard | null {
  if (typeof url !== "string" || !url.startsWith(CARD_SCHEME) || url.length > LINK_MAX) return null;
  let o: Record<string, unknown>;
  try {
    const v: unknown = JSON.parse(Buffer.from(url.slice(CARD_SCHEME.length), "base64url").toString("utf8"));
    if (!v || typeof v !== "object" || Array.isArray(v)) return null;
    o = v as Record<string, unknown>;
  } catch { return null; }
  if (o.k === "pick") return { k: "pick" };
  if (o.k === "go") {
    const title = words(o.title, 80), line = words(o.line, 160), ref = typeof o.ref === "string" && REF.test(o.ref) ? o.ref : "";
    const to = WAYS.find((w) => w === o.to);
    if (!to || !title || (NEEDS_REF.has(to) && !ref)) return null;
    return { k: "go", to, title, ...(line ? { line } : {}), ...(ref ? { ref } : {}) };
  }
  if (o.k === "act") {
    const label = words(o.label, 24), item = typeof o.item === "string" && ITEM.test(o.item) ? o.item : "";
    return item && label && (o.action === "undo" || o.action === "ask") ? { k: "act", item, action: o.action, label } : null;
  }
  if (o.k === "make") {
    const concept = words(o.concept, 400), seconds = count(o.seconds), aspect = typeof o.aspect === "string" && /^\d{1,2}:\d{1,2}$/.test(o.aspect) ? o.aspect : "";
    return concept && aspect && (o.kind === "film" || o.kind === "scene") ? { k: "make", kind: o.kind, concept, seconds, aspect } : null;
  }
  const target = words(o.target, 16), name = words(o.name, 60);
  if (!TAG.test(target) || !name) return null;
  const from = words(o.from, 16), fromName = words(o.fromName, 60);
  const taught = TAG.test(from) && fromName ? { from, fromName } : {};
  const tongue = (v: unknown): Tongue | null => {
    const t = (v && typeof v === "object" ? v : {}) as Record<string, unknown>, tag = words(t.tag, 16), n = words(t.name, 60);
    return TAG.test(tag) && n ? { tag, name: n } : null;
  };
  if (o.k === "lesson") {
    const to = tongue(o.to);
    const goal = words(o.goal, 160), at = count(o.at), of = count(o.of);
    return { k: "lesson", target, name, due: count(o.due), words: count(o.words), ...(goal && at && of ? { at, of, goal } : {}), ...taught, ...(to ? { to } : {}) };
  }
  if (o.k === "learn") {
    const of = (Array.isArray(o.in) ? o.in : []).map(tongue).filter((t): t is Tongue => !!t).slice(0, 3);
    return { k: "learn", target, name, ...taught, ...(of.length ? { in: of } : {}) };
  }
  if (o.k === "said") {
    const say = words(o.say, 200), means = words(o.means, 200), note = words(o.note, 200);
    return say && means ? { k: "said", target, name, say, means, kept: o.kept === true, ...(note ? { note } : {}) } : null;
  }
  return null;
}

/** An answer's links with this card on them, in place of any other of its kind: one card of a kind an answer. */
export function withCard(opens: ReadonlyArray<{ label: string; url: string }>, link: { label: string; url: string }): Array<{ label: string; url: string }> {
  const kind = kindOf(link.url);
  return [link, ...opens.filter((o) => !isCard(o.url) || kindOf(o.url) !== kind)];
}

/** One card of a kind; a "go" card is of a kind with those to the same place. */
function kindOf(url: string): string {
  const c = cardOf(url);
  return c?.k === "go" ? `go:${c.to}:${c.ref ?? ""}` : c?.k ?? "";
}

/** The way to a bot's page, or to one thing on it. */
export const goLink = (to: Way, title: string, o: { line?: string; ref?: string } = {}): { label: string; url: string } =>
  cardLink({ k: "go", to, title, ...(o.line ? { line: o.line } : {}), ...(o.ref ? { ref: o.ref } : {}) }, title);
