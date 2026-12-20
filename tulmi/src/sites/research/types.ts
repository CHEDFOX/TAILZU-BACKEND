/**
 * WHAT RESEARCHING AN ORDER HOLDS (docs/site-research.md; service.ts is what moves it along).
 *
 *   Candidate   one result on the site's own search page, as that page showed it
 *   Brief       what the person wants and what narrows it: the words, the budget, the taste, where they are
 *   Research    one run, kept by id: reading the site, reviewing what it offers, done, or failed
 *   ResearchView  what a screen is told of it
 *
 * Every field of a candidate is what the site's page said, checked against that page (candidates.ts). Nothing is guessed:
 * a candidate with no price has no price, and one nobody rated has no rating.
 */
import type { SiteKind } from "../history/kinds.js";
import type { OrderOption, Slot } from "../history/types.js";

export interface Candidate {
  name: string;
  by?: string;
  /** In rupees, as the page showed. */
  price?: number;
  rating?: number;
  ratings?: number;
  /** Its own page, on the site's host. */
  url?: string;
  image?: string;
  note?: string;
  /** How many minutes the page says it takes to come, as the page wrote it. */
  mins?: number;
  /** The page says it is closed now, opens later, is sold out or does not deliver here. */
  closed?: boolean;
  /** When the page says a thing to buy arrives, as it wrote it: "Get it by Tomorrow", "FREE delivery Mon, 22 Dec". */
  arrives?: string;
}

/**
 * When they are asking, on their own clock: the part of the day, the day and time in words, the hour, their date
 * ("2026-12-20") and weekday (0 Sunday), so "by Friday" and "22 Dec" are counted from their today (time.ts).
 */
export interface When { slot: Slot; said: string; hour: number; date: string; day: number }

export interface Brief {
  site: string;
  kind: SiteKind;
  /** What they asked for, as words ("phone charger"), with the narrowing and the money taken out. */
  want: string;
  near?: string;
  budget?: { max?: number; min?: number; by: "said" | "orders" };
  lean?: "value" | "premium";
  /** Up to eight lines about them: taste insights, palate, what they choose for. */
  likes: string[];
  /** Words they said that narrow it: "veg", "sugar free". */
  musts: string[];
  /** When they asked (whenOf): what suits the hour, what is open now, how soon it must come. */
  when?: When;
  /** By when they need a thing to buy, from what they said (time.ts needByFrom): days from their today, and the words. */
  by?: { days: number; said: string };
}

export type ResearchState = "reading" | "reviewing" | "done" | "failed" | "asking";

export interface Research {
  id: string;
  ownerId: string;
  site: string;
  words: string;
  tz: number;
  state: ResearchState;
  need?: "location";
  brief: Brief;
  candidates?: Candidate[];
  options?: OrderOption[];
  looked?: string;
  at: number;
  doneAt?: number;
}

/** What a screen is told. */
export interface ResearchView {
  id: string;
  site: string;
  state: ResearchState;
  need?: "location";
  want: string;
  options: OrderOption[];
  looked?: string;
  reader?: { site: string; url: string };
}
