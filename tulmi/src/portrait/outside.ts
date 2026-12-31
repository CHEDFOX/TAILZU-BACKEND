/**
 * WHAT OTHER PARTS OF X0 ALREADY WORKED OUT ABOUT THEM, AS LINES (docs/portrait.md §2): their usual food order, what they like in a trip, and
 * the language they are learning. Read live each time and kept nowhere here, so what they clear there is gone here.
 *
 * Food alone, of everything they buy: an order from a chemist, a shop or a bank says things this portrait never says. No price, no spending,
 * no reason that is about somebody else.
 */
import { sensitive } from "../bots/shared.js";
import { saidAs, type TasteLine } from "../discover/taste.js";
import type { Learner } from "../lingo/types.js";
import { itemWords, SLOT_WORDS } from "../sites/history/portrait.js";
import { kindOf } from "../sites/history/kinds.js";
import type { SitePortrait } from "../sites/history/types.js";
import { DAY_MS, LINE_MAX, type From, type PortraitLine } from "./types.js";

export type FoodSite = Pick<SitePortrait, "site" | "name" | "orders" | "usual" | "readAt">;
export interface OutsideReads {
  food: (userId: string) => Promise<readonly FoodSite[]>;
  trips: (userId: string) => Promise<readonly TasteLine[]>;
  courses: (userId: string) => Promise<readonly Pick<Learner, "target" | "goalMin" | "streakDays" | "why" | "updatedMs">[]>;
}

/** Fewer times than this and it is an order, not a usual. */
const USUAL_MIN = 3;
/** A course they have not opened for a month is one they were doing. */
const COURSE_FRESH_MS = 30 * DAY_MS;
/** Why they learn, when it is about them alone. Never "someone" or "family". */
const FOR: Readonly<Record<string, string>> = { trip: "for a trip", living: "for where they live", work: "for work", study: "for their studies" };

const languageOf = (code: string): string | null => { try { const n = new Intl.DisplayNames(["en"], { type: "language" }).of(code); return n && n !== code ? n : null; } catch { return null; } };

export async function outsideLines(userId: string, now: number, r: OutsideReads): Promise<PortraitLine[]> {
  const [food, trips, courses] = await Promise.all([r.food(userId).catch(() => []), r.trips(userId).catch(() => []), r.courses(userId).catch(() => [])]);
  const out: PortraitLine[] = [];
  const put = (id: string, part: PortraitLine["part"], from: From, raw: string, n: number, at: number, past = false) => {
    const text = raw.replace(/\s+/g, " ").trim();
    if (text.length <= LINE_MAX && !sensitive(text)) out.push({ id, part, text, mark: "seen", from, at: [], n, first: at, last: at, ...(past ? { past: true as const } : {}) });
  };

  const usual = food.filter((s) => kindOf(s.site).kind === "food" && s.usual && s.usual.count >= USUAL_MIN).sort((a, b) => b.orders - a.orders)[0];
  if (usual?.usual) put("food.usual", "interacting", "sites", `Usual order is ${itemWords(usual.usual.items)} from ${usual.usual.place}${usual.usual.slot ? `, for ${SLOT_WORDS[usual.usual.slot]}` : ""}`, usual.usual.count, usual.readAt ?? now);

  // Being looked after is about money, so it is left out.
  const likes = trips.filter((t) => t.tag !== "luxury" && t.sure >= 0.3).slice(0, 3).map((t) => saidAs(t.tag));
  if (likes.length) put("travel.likes", "drivers", "travel", `On a trip, goes for ${likes.length > 1 ? `${likes.slice(0, -1).join(", ")} and ${likes[likes.length - 1]!}` : likes[0]!}`, likes.length, now);

  const course = [...courses].sort((a, b) => b.updatedMs - a.updatedMs)[0], language = course ? languageOf(course.target) : null;
  if (course && language) {
    const why = course.why ? FOR[course.why] : undefined, left = now - course.updatedMs >= COURSE_FRESH_MS;
    if (left) put("lingo.course", "doing", "lingo", `Was learning ${language}${why ? ` ${why}` : ""}`, 1, course.updatedMs, true);
    else put("lingo.course", "doing", "lingo", `Learning ${language}${why ? ` ${why}` : ""}${course.goalMin ? `, ${course.goalMin} minutes a day` : ""}${course.streakDays >= 3 ? `, ${course.streakDays} days in a row` : ""}`, Math.max(1, course.streakDays), course.updatedMs);
  }
  return out;
}
