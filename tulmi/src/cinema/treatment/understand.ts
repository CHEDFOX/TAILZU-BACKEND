/**
 * UNDERSTANDING A REQUEST BEFORE MAKING IT: one model call that writes the treatment (types.ts), and how much thinking a request gets.
 *
 *   depthFor    pure: none, light or deep, from what kind of job it is. A sketch is not held up by a meeting; a premium film is not
 *               started without one.
 *   understand  the call. Light is the cheap tier with the list of crafts; deep is the strong tier, with room to reason, every craft's
 *               page for that kind (craft.ts) and what its makers do badly, so the idea it settles on is one they can make well.
 *   normalize   whatever comes back is read field by field and cut to LIMITS; a craft that is not one of this kind's is "open"; checks
 *               the model left out are filled from the craft's own. An answer with no purpose or no idea is no treatment.
 *
 * IT CAN ONLY IMPROVE A CREATION, NEVER STOP ONE. No answer, a refused call, a budget that will not hold it, nonsense: `understand`
 * returns null, and every maker works from the request exactly as it did before treatments existed (tell.ts answers "" for null).
 *
 * The call itself belongs to whoever asks: films and pictures think through `Think` (plan.ts), the 3D engine through `askJson`
 * (code/work/model.ts), each with its own budget and ledger. So this takes a small `AskFn` and never sees money.
 */
import { craftIndex, craftOf, craftPage, craftsFor, OPEN, TOOLS } from "./craft.js";
import { LIMITS, type Depth, type Hazard, type Kind, type Treatment } from "./types.js";

/**
 * WHO THINKS. The craft is not the model's to know: it is written down (craft.ts), and every page goes with a deep call. What a model
 * adds is applying it to this request, which a reasoning model at a small model's price does well. So the strong model is kept for
 * where what it decides steers expensive work (a film longer than a clip, a premium job: minutes of video, the dearest pictures), and
 * everything else is thought through by the `code` tier's reasoning models (code/brain/tiers.ts), at a twentieth of the price. Both
 * reason: a light read thinks briefly, a deep one hard. No read is made by a model that does not think at all.
 */
export type Thinker = "strong" | "flash";

/** One call, made by the engine that asks. Answers the model's JSON (or its text, to be parsed here), or null when there was none. */
export type AskFn = (o: { tier: "strong" | "code"; reasoning: "low" | "medium" | "high"; role: "cinema_treatment"; purpose: string; user: string; maxTokens: number }) => Promise<unknown | null>;

/**
 * Room to answer. A strong model reasons before it writes (a director's run spent 4,137 tokens before its first word), and a treatment
 * itself is under a thousand, so deep is given 6,000. The room is also the price: the gateway refuses a call whose worst case (every one
 * of these tokens written) passes its cap, so each engine's cap for a deep call is set from this number, at the strong tier's price.
 */
export const TOKENS = { light: 2_000, deep: 6_000, strong: 8_000 } as const;

/** What one call is: the tier, how hard it thinks, and its room. Pure, so the engines can work out its worst case before they ask. */
export function callFor(depth: Exclude<Depth, "none">, thinker: Thinker): { tier: "strong" | "code"; reasoning: "low" | "medium" | "high"; maxTokens: number } {
  if (thinker === "strong") return { tier: "strong", reasoning: depth === "deep" ? "high" : "low", maxTokens: depth === "deep" ? TOKENS.strong : TOKENS.light };
  return { tier: "code", reasoning: depth === "deep" ? "high" : "low", maxTokens: depth === "deep" ? TOKENS.deep : TOKENS.light };
}

export interface Signals {
  kind: Kind;
  /** A film's or a picture's quality tier; a scene has none. */
  tier?: "draft" | "standard" | "premium";
  /** A film's lane (producer.ts). */
  lane?: "clip" | "short" | "film";
  /** How much the person said, in characters. */
  chars: number;
  /** How many things of their own came with it: photos, a picture of the idea, their models, their cast. */
  refs?: number;
  /** CINEMA_TREATMENT: off, auto (the rules below), or deep for everything. */
  mode?: "off" | "auto" | "deep";
}

/** A request this long, or one that came with the person's own material, is someone who knows what they want: it is read properly. */
const SAID_A_LOT = 280;

/** Who thinks for this request: the strong model where what it decides steers expensive work, a reasoning model at a small price elsewhere. */
export function thinkerFor(s: Pick<Signals, "kind" | "tier" | "lane">): Thinker {
  if (s.tier === "premium") return "strong";
  return s.kind === "film" && s.lane !== undefined && s.lane !== "clip" ? "strong" : "flash";
}

export function depthFor(s: Signals): Depth {
  if (s.mode === "off") return "none";
  if (s.mode === "deep") return "deep";
  if (s.tier === "draft") return "none";
  if (s.tier === "premium") return "deep";
  if (s.kind === "film") return s.lane === "clip" ? "light" : "deep";
  return s.chars >= SAID_A_LOT || (s.refs ?? 0) > 0 ? "deep" : "light";
}

export interface UnderstandAsk {
  kind: Kind;
  depth: Exclude<Depth, "none">;
  /** Their words. */
  request: string;
  /** What is already settled about the job, a plain line each: "About 20 seconds", "Frame 9:16", "One moment, not a story". */
  given?: string[];
  /** What came with it, in words: "a photo of their product", "a picture of the idea: a brass lamp on a desk". Never a link. */
  refs?: string[];
  /** Names of the person's own cast, places or library things that may be used. */
  own?: string[];
  /** Who thinks (thinkerFor); a reasoning model at a small price when not said. */
  thinker?: Thinker;
}

const KIND_WORDS: Record<Kind, string> = { picture: "a picture (one still image)", film: "a film", scene: "a 3D scene (built in Blender and rendered)" };
const clean = (s: unknown, max: number): string => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, max) : "");
const list = (v: unknown, n: number, max: number = LIMITS.line): string[] => (Array.isArray(v) ? v.map((x) => clean(x, max)).filter(Boolean).slice(0, n) : []);
const fenced = (s: string) => s.replace(/<<<|>>>/g, "");

/** What the model is shown. The role (principles/roles.ts cinema_treatment) is the stable part; this is everything that changes. */
export function askText(a: UnderstandAsk): string {
  const deep = a.depth === "deep";
  // Cleaned before they are counted, so a list of blanks says nothing rather than "Already settled: ."
  const given = (a.given ?? []).map((g) => clean(g, 200)).filter(Boolean);
  const refs = (a.refs ?? []).map((g) => clean(fenced(g), 400)).filter(Boolean).slice(0, 8);
  const own = (a.own ?? []).map((g) => clean(g, 60)).filter(Boolean).slice(0, 30);
  // THE SAME FIRST, THE REQUEST LAST. What is the same for every request of a kind and depth (how it is made, the crafts, how to answer)
  // comes first and the request after it, so a provider that keeps a prompt's start (OpenAI, DeepSeek, Gemini, Z.AI do it by
  // themselves) charges a repeat of all of it at a fraction; and the request is the last thing read, nearest the answer.
  return [
    `How ${KIND_WORDS[a.kind]} is made here, and so what the idea must suit: ${TOOLS[a.kind]}`,
    "",
    deep ? "The crafts, each with the decisions its professionals make:" : "The crafts (id: how to know it):",
    deep ? craftsFor(a.kind).map(craftPage).join("\n") : craftIndex(a.kind),
    `open: ${OPEN}`,
    "",
    deep
      ? "Take the time to reason: weigh at least two different approaches before you settle."
      : "Answer briefly: the craft, the purpose, the idea and two to four checks matter most. \"others\" is [], \"hazards\" at most one.",
    "",
    `They want ${KIND_WORDS[a.kind]}.`,
    `Request: <<<${fenced(a.request).slice(0, 4000)}>>>`,
    given.length ? `Already settled: ${given.join("; ")}.` : "",
    refs.length ? `What came with it: ${refs.join("; ")}.` : "",
    own.length ? `Things of their own that can be used by name: ${own.join(", ")}.` : "",
  ].filter((x, i, all) => x !== "" || (i > 0 && all[i - 1] !== "")).join("\n");
}

/** A model's answer, as a string or already parsed, into the object it holds; null when there is none in it. */
function objectOf(raw: unknown): Record<string, unknown> | null {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw as Record<string, unknown>;
  if (typeof raw !== "string") return null;
  const from = raw.indexOf("{");
  const to = raw.lastIndexOf("}");
  if (from < 0 || to <= from) return null;
  try {
    const v: unknown = JSON.parse(raw.slice(from, to + 1));
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function normalize(raw: unknown, kind: Kind, depth: Exclude<Depth, "none">): Treatment | null {
  const r = objectOf(raw);
  if (!r) return null;
  const purpose = clean(r.purpose, LIMITS.line);
  const idea = clean(r.idea, LIMITS.idea);
  if (!purpose || !idea) return null;
  const craft = craftOf(kind, clean(r.craft, 40));
  const accept = list(r.accept, LIMITS.accept);
  // The checks are what the eye judges by, so a treatment is never left without them: the craft's own stand in for what was not written.
  for (const s of craft?.shows ?? []) {
    if (accept.length >= LIMITS.acceptMin + 1) break;
    if (!accept.includes(s)) accept.push(s);
  }
  const hazards: Hazard[] = (Array.isArray(r.hazards) ? r.hazards : [])
    .map((h): Hazard => {
      const o = (h && typeof h === "object" ? h : {}) as Record<string, unknown>;
      return { risk: clean(o.risk, LIMITS.line), plan: clean(o.plan, LIMITS.line) };
    })
    .filter((h) => h.risk && h.plan)
    .slice(0, LIMITS.hazards);
  return {
    v: 1,
    kind,
    depth,
    craft: craft?.id ?? "open",
    purpose,
    viewer: clean(r.viewer, LIMITS.line),
    must: list(r.must, LIMITS.must),
    assumed: list(r.assumed, LIMITS.assumed),
    unsure: clean(r.unsure, LIMITS.line) || null,
    idea,
    why: clean(r.why, LIMITS.line + 80),
    others: list(r.others, LIMITS.others),
    hazards,
    accept,
  };
}

/** A treatment read back from where it was kept (a row's JSON): the same reading a model's answer gets, so a stored one is never trusted either. */
export function treatmentFrom(stored: unknown): Treatment | null {
  const r = objectOf(stored);
  if (!r) return null;
  const kind = r.kind === "film" || r.kind === "picture" || r.kind === "scene" ? r.kind : null;
  if (!kind) return null;
  return normalize(r, kind, r.depth === "deep" ? "deep" : "light");
}

/** Understand the request. Null when nothing usable came back; the caller then makes it as it always did. */
export async function understand(ask: AskFn, a: UnderstandAsk): Promise<Treatment | null> {
  const call = callFor(a.depth, a.thinker ?? "flash");
  const raw = await ask({ ...call, role: "cinema_treatment", purpose: `cinema.treatment.${a.kind}`, user: askText(a) }).catch(() => null);
  return raw == null ? null : normalize(raw, a.kind, a.depth);
}
