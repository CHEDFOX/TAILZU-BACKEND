/**
 * WHERE A PERSON IS, AS THEIR DEVICE LAST SAID IT: its language tag, from the screen it last asked for, and their clock (clock/clock.ts).
 * A bot's run and a job done by itself carry neither, and need the country to offer the right sites (offer.ts). The tag is held in this
 * process's memory only, never written down; a person it does not know is placed by their clock alone (region.ts).
 */
import { heardTz } from "../clock/clock.js";
import { countryOf } from "./region.js";

export interface Where { locale?: string; tz?: number }

const MOST = 5_000;
const last = new Map<string, string>();

export function noteWhere(userId: string | undefined, w: { locale?: string }): void {
  if (!userId || !w.locale) return;
  last.delete(userId);
  last.set(userId, w.locale);
  if (last.size > MOST) last.delete(last.keys().next().value!);
}

export function whereOf(userId: string): Where {
  const locale = last.get(userId), tz = heardTz(userId);
  return { ...(locale ? { locale } : {}), ...(tz !== undefined ? { tz } : {}) };
}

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
