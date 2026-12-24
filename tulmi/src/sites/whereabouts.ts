/**
 * WHERE A PERSON IS, AS THEIR DEVICE LAST SAID IT: its language tag and its clock, from the screen it last asked for. A bot's run and a job
 * done by itself carry neither, and need the country to offer the right sites (offer.ts). Held in this process's memory only, never written
 * down; a person it does not know is placed by their clock alone (region.ts).
 */
import { countryOf } from "./region.js";

export interface Where { locale?: string; tz?: number }

const MOST = 5_000;
const last = new Map<string, Where>();

export function noteWhere(userId: string | undefined, w: Where): void {
  if (!userId || (!w.locale && w.tz === undefined)) return;
  const next = { ...last.get(userId), ...(w.locale ? { locale: w.locale } : {}), ...(w.tz !== undefined ? { tz: w.tz } : {}) };
  last.delete(userId);
  last.set(userId, next);
  if (last.size > MOST) last.delete(last.keys().next().value!);
}

export const whereOf = (userId: string): Where => last.get(userId) ?? {};

/** "IN" as "India", in English; undefined for a code the runtime cannot name. */
export function countryName(cc: string): string | undefined {
  try {
    const n = new Intl.DisplayNames(["en"], { type: "region" }).of(cc);
    return n && n !== cc ? n : undefined;
  } catch {
    return undefined;
  }
}

/** Their country ("IN"), or undefined when nothing says. `tz`: the clock of this very ask, over the one last seen. */
export function countryFor(userId: string, tz?: number): string | undefined {
  const w = whereOf(userId);
  const at = tz ?? w.tz;
  return countryOf({ ...(w.locale ? { locale: w.locale } : {}), ...(at !== undefined ? { tzOffsetMinutes: at } : {}) });
}
