/**
 * WHO A QUESTION TO CHAMEN IS ABOUT, AND WHOSE BIRTH DETAILS IT GIVES: ONE SHORT CALL BEFORE THE READING.
 *
 *   readWho(model, i)      the tiny model reads it: "is this a good year for Bitcoin?" names nobody to add, "what about his career?" is about the one
 *                          the last question was for, and "my daughter was born on 13 July 2019" gives her details and not the asker's
 *   pendingOf / asPending  new birth details waiting for the person's yes, kept where the last route is until their next message
 *
 * Null when no model could say: the names are then found by words (people.ts namedIn), and details that differ from the saved ones still wait for a yes. What
 * the model says is held to what is there: a listed person by their number, a name only if it is in what was said.
 */
import { z } from "zod";
import { askJson, cut, fence, forModel, oneLine, type ModelCtx } from "../code/work/model.js";
import { hasPlace, isComplete, type Sky, type SkyDraft } from "./birth.js";
import type { OtherPerson } from "./store.js";

export const WhoOut = z.object({
  person: z.number().int().nullish(),
  name: z.string().nullish(),
  birth: z.enum(["none", "own", "other"]),
  theirs: z.boolean().nullish(),
  yes: z.boolean().nullish(),
});

export interface Who {
  person?: OtherPerson;
  /** Someone they ask to be read for who is not one of their people. */
  name?: string;
  birth: "none" | "own" | "other";
  /** The question is about the one those details belong to, not the asker. */
  theirs: boolean;
  yes: boolean;
  paise: number;
}

/** What one reading of the question may cost, in paise, as the gateway reckons it before the call. It comes to about 5. */
const WHO_PAISE = 40;

export async function readWho(model: Omit<ModelCtx, "budget">, i: {
  message: string; others: readonly OtherPerson[]; own?: string; last?: { said: string; answer: string }; pending?: string;
}): Promise<Who | null> {
  const r = await askJson({ ...model, budget: { maxPaise: WHO_PAISE } }, {
    tier: "tiny", purpose: "oracle.who", role: "oracle_who", schema: WhoOut, maxTokens: 120, timeoutMs: 5_000,
    user: [
      `<asker>${fence(oneLine(i.own ?? "", 60)) || "(no name)"}</asker>`,
      `<people>\n${i.others.map((o, n) => `${n + 1}. ${fence(oneLine(o.name, 60))}`).join("\n") || "(nobody added)"}\n</people>`,
      ...(i.last ? [`<before>\n${fence(forModel(cut(i.last.said, 300)))}\nChamen: ${fence(forModel(cut(i.last.answer, 200)))}\n</before>`] : []),
      ...(i.pending ? [`<pending>\n${i.pending}\n</pending>`] : []),
      `<message>\n${fence(forModel(cut(i.message, 1500)))}\n</message>`,
    ].join("\n"),
  });
  if (!r.ok) return null;
  const v = r.value;
  const person = v.person ? i.others[v.person - 1] : undefined;
  const name = person ? "" : oneLine(v.name ?? "", 40);
  const seen = `${i.message}\n${i.last?.said ?? ""}`.toLowerCase();
  const isOwn = !!name && !!i.own && name.toLowerCase() === i.own.trim().toLowerCase();
  return {
    ...(person ? { person } : {}), ...(name && !isOwn && seen.includes(name.toLowerCase()) ? { name } : {}),
    birth: v.birth, theirs: v.theirs === true, yes: v.yes === true, paise: r.paise,
  };
}

// ------------------------------------------------------------ details waiting for a yes

/** New details, and the message they came in, which is read once they are kept. */
export interface Pending { sky: Sky; message: string; at: number }
/** After this the question is too old to say yes to. */
const PENDING_MS = 30 * 60_000;

export const asPending = (sky: Sky, message: string, at: number): { pendingSky: Pending } => ({ pendingSky: { sky, message: message.slice(0, 2000), at } });

export function pendingOf(route: unknown, now: number): Pending | null {
  const p = (route as { pendingSky?: Pending } | null)?.pendingSky;
  return p && isComplete(p.sky) && typeof p.message === "string" && now - p.at < PENDING_MS ? p : null;
}

/** The route the last question took, which new details waiting for a yes are not. */
export const routeOf = (route: unknown): unknown => ((route as { pendingSky?: unknown } | null)?.pendingSky ? null : route ?? null);

/** Nothing in the details given goes against the saved ones (which may not be whole yet): there is nothing to replace. */
export const agrees = (saved: SkyDraft, given: SkyDraft): boolean =>
  saved.year === given.year && saved.month === given.month && saved.day === given.day
  && (!saved.timeKnown || !given.timeKnown || (saved.hour === given.hour && saved.minute === given.minute))
  && (!hasPlace(saved) || !hasPlace(given) || (Math.abs(saved.lat - given.lat) < 0.2 && Math.abs(saved.lng - given.lng) < 0.2));
