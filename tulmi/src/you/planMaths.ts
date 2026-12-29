/**
 * WHAT A PLAN LEAVES US: its price, less what the shop, the bank and the tax take, less what a month of use costs. Nothing here is shown to
 * anybody or decides anything: it is for choosing prices (docs/pricing.md, scripts/plan-maths.ts).
 *
 * The month is the plan's allowance in US dollars of real cost (config.ts USAGE_*), so "all used" is the most a person can cost us.
 */

/** OpenRouter's fee on the credit we buy: a dollar of use costs this many dollars. */
export const CREDIT = 1.055;
/** India's GST, inside a rupee price. */
const GST = 0.18;

export interface Way {
  name: string;
  /** The share the shop or the bank keeps of what the person pays. */
  fee: number;
  india?: true;
}

const FULL_CUT = "App Store, 30%";

/** The ways a plan is paid for, and what each one takes (December 2026; docs/pricing.md has where each number is from). */
export const WAYS: readonly Way[] = [
  { name: "App Store or Google Play, 15%", fee: 0.15 },
  { name: FULL_CUT, fee: 0.3 },
  { name: "Our web page, abroad", fee: 0.03 * (1 + GST) },
  { name: "Our web page, India", fee: 0.02 * (1 + GST), india: true },
];

export interface PlanPrice {
  usd: number;
  /** India's price on the web, tax included; absent, that way is left out. */
  inr?: number;
  monthUsd: number;
}

export interface Left {
  way: string;
  /** What reaches us, in dollars. */
  gets: number;
  /** What is left when the whole month is used, and when half is. */
  all: number;
  half: number;
}

const cents = (n: number): number => Math.round(n * 100) / 100;

export function whatIsLeft(p: PlanPrice, rupeesPerDollar: number): Left[] {
  return WAYS.filter((w) => !w.india || p.inr).map((w) => {
    const gets = w.india ? (p.inr! / (1 + GST) - p.inr! * w.fee) / rupeesPerDollar : p.usd * (1 - w.fee);
    const cost = p.monthUsd * CREDIT;
    return { way: w.name, gets: cents(gets), all: cents(gets - cost), half: cents(gets - cost / 2) };
  });
}

/** The largest month (in whole dollars of real cost) that keeps `share` of what reaches us from even the way that pays least. The 30% cut is left out: it ends when the App Store's Small Business Program is joined. */
export function monthFor(p: Omit<PlanPrice, "monthUsd">, rupeesPerDollar: number, share: number): number {
  const least = Math.min(...whatIsLeft({ ...p, monthUsd: 0 }, rupeesPerDollar).filter((l) => l.way !== FULL_CUT).map((l) => l.gets));
  return Math.max(0, Math.floor((least * (1 - share)) / CREDIT));
}
