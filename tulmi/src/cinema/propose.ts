/**
 * WHAT THE BOT THINKS YOU WANT, read from the conversation (docs/cinema.md, the session's card).
 *
 * The person talks; nobody fills in a form. When enough has been said, a cheap model reads the talk and answers with a PROPOSAL - the
 * thing in a sentence or two, what KIND of thing it is, how many seconds if it is a film, and what shape - and the session's screen draws
 * it as a card with those already chosen. The person nudges a chip or says what to change; `Create` makes it.
 *
 * Four rules keep it honest:
 *
 *   NOT YET      it says so rather than guessing. One line ("something for my stall") is not a film; the bot asks instead, and no card
 *                is drawn. `ready` false is a normal answer, not a failure.
 *   THEIR WORDS  the length and the shape come from what the person said where they said it ("under half a minute" -> 24s, "for reels"
 *                -> 9:16), and only from the kind of film otherwise. Never a house default dressed up as a choice.
 *   THE RIGHT DEPARTMENT  one picture is a picture, not a five-second film; a thing to turn round and look at is 3D (a picture of the idea
 *                first, then built in Blender: docs/cinema-3d.md §2a); anything that moves through time, has sound or tells something is a
 *                film. When their words fit two, the cheaper one is proposed and the card says the other is a tap away. A kind the model
 *                does not name, or names wrongly, is a film: exactly what every answer meant before kinds existed.
 *   IN RANGE     whatever comes back is clamped here, not trusted: 5 to 180 seconds, a shape we actually make (types.ts ASPECTS), a
 *                concept of a few hundred characters. A model that answers nonsense proposes nothing.
 *
 * Only the words are read. Nothing is made, nothing is charged, and no model that costs real money is asked until `Create`.
 */
import { plain } from "./compile.js";
import type { Think } from "./plan.js";
import { ASPECTS, type Aspect } from "./types.js";

/** The seconds a film may be. The card offers a ladder; anything in between can be asked for in words. */
export const SECONDS_MIN = 5;
export const SECONDS_MAX = 180;
/** The lengths the card offers, with whatever was proposed slotted into its place among them. */
export const LADDER: readonly number[] = [10, 15, 20, 30, 45, 60, 90, 120];
const CONCEPT_MAX = 400;

/** Which department makes it: a film or clip, one picture, or a 3D creation (a picture of the idea first, then built in Blender). */
export type Kind = "film" | "picture" | "scene";

export interface Proposal {
  kind: Kind;
  /** The film, the picture or the object in a sentence or two, as the card shows it. */
  concept: string;
  /** A film's length. A picture or a 3D creation has none: it holds SECONDS_MIN so the type stays a number, and the card never shows it. */
  seconds: number;
  aspect: Aspect;
  /** Why these seconds and this shape, in a few words, when the person said something that decided it. */
  because: string;
}

/** A number of seconds we will actually film. */
export const clampSeconds = (n: unknown): number | null => {
  const v = Math.round(Number(n));
  return Number.isFinite(v) && v > 0 ? Math.max(SECONDS_MIN, Math.min(SECONDS_MAX, v)) : null;
};

/** The model's answer into a proposal, or null when it is not ready or not usable. Nothing here trusts the model. */
export function readProposal(raw: unknown): Proposal | null {
  let r: Record<string, unknown> = {};
  if (raw && typeof raw === "object") r = raw as Record<string, unknown>;
  else if (typeof raw === "string") {
    try {
      const m = /\{[\s\S]*\}/.exec(raw);
      if (m) r = JSON.parse(m[0]) as Record<string, unknown>;
    } catch {
      return null;
    }
  }
  if (r.ready !== true) return null;
  const concept = plain(typeof r.concept === "string" ? r.concept.trim() : "").slice(0, CONCEPT_MAX);
  if (concept.length < 12) return null;
  const kind: Kind = r.kind === "picture" || r.kind === "scene" ? r.kind : "film";
  // Only a film has a length, so only a film is refused for lacking one.
  const seconds = kind === "film" ? clampSeconds(r.seconds) : SECONDS_MIN;
  if (seconds === null) return null;
  const fallback: Aspect = kind === "film" ? "9:16" : "1:1";
  const aspect = typeof r.aspect === "string" && (ASPECTS as readonly string[]).includes(r.aspect) ? (r.aspect as Aspect) : fallback;
  const because = plain(typeof r.because === "string" ? r.because.trim() : "").slice(0, 120);
  return { kind, concept, seconds, aspect, because };
}

/** The lengths the card shows: the ladder, with what was proposed in its place among them. */
export const lengthsFor = (seconds: number): number[] =>
  [...new Set([...LADDER, seconds])].filter((n) => n >= SECONDS_MIN && n <= SECONDS_MAX).sort((a, b) => a - b);

/** Reads the talk so far. `turns` are oldest first, as the session screen shows them. */
export async function propose(think: Think, turns: readonly { role: "me" | "bot"; text: string }[]): Promise<{ proposal: Proposal | null; usd: number }> {
  // Nothing worth reading yet: no model is asked at all, so an opening hello costs nothing.
  const said = turns.filter((t) => t.role === "me").map((t) => t.text).join(" ").trim();
  if (said.length < 12) return { proposal: null, usd: 0 };
  const user = turns.slice(-12).map((t) => `${t.role === "me" ? "THEM" : "BOT"}: ${t.text.slice(0, 600)}`).join("\n");
  const r = await think({ purpose: "cinema.propose", tier: "cheap", role: "cinema_propose", user, maxTokens: 500, capPaise: 40 }).catch(() => null);
  return { proposal: r ? readProposal(r.json ?? r.text) : null, usd: r?.usd ?? 0 };
}
