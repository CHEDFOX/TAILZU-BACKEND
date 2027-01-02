/**
 * HOW FAR A BUILD HAS GOT, kept after every part of it that cost something: what the picture was read into, the plan, each prop as it is
 * finished, each round of the layout, and that the building is over and only the real render is left.
 *
 * A build is a dozen model calls and as many renders. Without this a server that restarted, or a model that did not answer at the ninth call,
 * cost the eight before it: the row was failed and the next try began with an empty page. Now it goes on from the last part that was finished
 * (service.ts: a build whose server went away is taken up again by itself; one that failed goes on when it is tried again).
 *
 *   Progress               what is kept, as one JSON beside the creation's other files
 *   readProgress(bytes)    read back through the checkers, or null: a damaged file costs the head start and nothing else
 */
import { checkScene } from "./check.js";
import { normalizePlan, type Plan } from "./plan.js";
import type { Dropped, Prop } from "./props.js";
import type { Scene } from "./types.js";
import type { Verdict } from "./eye.js";

export interface Progress {
  v: 1;
  /** What the picture of the idea was read into. */
  brief: string | null;
  /** Null: no plan was to be had, and it runs as a simple one. */
  plan: Plan | null;
  props: Prop[];
  dropped: Dropped[];
  /** The newest layout that rendered, the round it came from, and what the eye said of it. */
  layout: Scene | null;
  round: number;
  verdict: Verdict | null;
  missed: string[];
  /** The rounds are over: only the real render is left. */
  built: boolean;
  /** Times the real render came to nothing. Twice, and the layout gets a round more, told what the renderer said. */
  finals: number;
  renderError?: string;
  /** What its models have cost so far. */
  paise: number;
}

export const NO_PROGRESS: Progress = { v: 1, brief: null, plan: null, props: [], dropped: [], layout: null, round: 0, verdict: null, missed: [], built: false, finals: 0, paise: 0 };

/** Dropped for want of money, time or an answer, which the next go has again; any other reason stands. */
export const PASSING = /money|time ran out|no model answered/;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const count = (v: unknown, most: number): number => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(most, v)) : 0);

/** A list of props as they were kept, or null when one of them is not what it should be. */
export function propsFrom(v: unknown): Prop[] | null {
  if (!Array.isArray(v)) return null;
  const ok = (q: unknown): q is Prop => isObj(q) && typeof q.name === "string" && isObj(q.object) && isObj(q.materials) && Array.isArray(q.size);
  return v.every(ok) ? v : null;
}
export const droppedFrom = (v: unknown): Dropped[] => (Array.isArray(v) ? v : []).filter((d): d is Dropped => isObj(d) && typeof d.name === "string" && typeof d.why === "string");

export function readProgress(bytes: Buffer | null | undefined): Progress | null {
  if (!bytes?.length) return null;
  try {
    const p = JSON.parse(bytes.toString("utf8")) as unknown;
    if (!isObj(p) || p.v !== 1) return null;
    const props = propsFrom(p.props);
    if (!props) return null;
    const layout = isObj(p.layout) ? checkScene(p.layout, { props: props.map((x) => x.name) }).scene : null;
    const verdict = isObj(p.verdict) && typeof p.verdict.ok === "boolean" && Array.isArray(p.verdict.issues) ? p.verdict as unknown as Verdict : null;
    return {
      v: 1, brief: typeof p.brief === "string" ? p.brief : null, plan: isObj(p.plan) ? normalizePlan(p.plan) : null, props, dropped: droppedFrom(p.dropped),
      layout, round: layout ? count(p.round, 9) : 0, verdict, missed: (Array.isArray(p.missed) ? p.missed : []).filter((m): m is string => typeof m === "string").slice(0, 12),
      built: !!layout && p.built === true, finals: count(p.finals, 9), ...(typeof p.renderError === "string" ? { renderError: p.renderError } : {}), paise: count(p.paise, 1e9),
    };
  } catch { return null; }
}
