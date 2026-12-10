/**
 * THE TREATMENT: how a request was understood before anything was made (docs/cinema-treatment.md).
 *
 * A film crew does not start from the client's sentence. Someone first works out what the piece is FOR, who will see it and where, what
 * the client's words fix and what they leave open, which of several ways of doing it serves that purpose, what will go wrong on the day,
 * and how anyone will know it worked. That page is the treatment, and every department after it works from it: the director writes to it,
 * the art director briefs to it, the 3D planner builds to it, and the eye judges the result against it rather than only against "is the
 * anatomy right".
 *
 * One shape for all three kinds of creation (a film, a picture, a 3D scene), so the reasoning is the same whoever asks. Pure data: it
 * holds words only, never a model, a prompt, a cost or a link, so the parts of it a person is shown (tell.ts `tellPerson`) can be shown.
 */

/** The three kinds of thing this bot makes (the same strings propose.ts sends each to its door by). */
export type Kind = "film" | "picture" | "scene";

/**
 * How much thinking a request gets (understand.ts `depthFor`):
 *   none   nothing is asked; the makers work from the request as they always did
 *   light  one small call: the craft, the purpose, the idea, the checks
 *   deep   one strong call with room to reason: all of it, with the ways weighed and what will go wrong
 */
export type Depth = "none" | "light" | "deep";

export interface Hazard {
  /** What goes wrong making this, or what the tools do badly here. */
  risk: string;
  /** How the work is shaped so it does not. */
  plan: string;
}

export interface Treatment {
  v: 1;
  kind: Kind;
  depth: Exclude<Depth, "none">;
  /** The discipline it is: an id from craft.ts valid for `kind`, or "open" when it is none of them. */
  craft: string;
  /** What it is for: what should happen in the person who sees it. */
  purpose: string;
  /** Who sees it, and where. */
  viewer: string;
  /** What their words fix, kept exact. */
  must: string[];
  /** What they did not say and was decided for them, a plain sentence each. */
  assumed: string[];
  /** The one thing that, guessed wrong, wastes the work, and which way it went. Null when their words settle it. */
  unsure: string | null;
  /** The approach: one idea, concrete enough that two crews would make nearly the same thing. */
  idea: string;
  /** Why this idea over the others. */
  why: string;
  /** Approaches weighed and set aside, with the reason. */
  others: string[];
  hazards: Hazard[];
  /** What must be seen in the result for it to have worked: each checkable by looking at it. */
  accept: string[];
}

/** The most of each a treatment holds: whatever a model answers is cut to these (understand.ts `normalize`), never trusted. */
export const LIMITS = {
  line: 220,
  idea: 600,
  must: 6,
  assumed: 5,
  others: 2,
  hazards: 4,
  acceptMin: 2,
  accept: 6,
} as const;
