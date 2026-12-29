/**
 * What each plan leaves us after the shop, the tax and the use, today or at prices you are thinking of. It changes nothing.
 *
 *   ssh root@91.108.104.168 'cd ~/tulmi && docker compose exec -T backend node dist/tulmi/scripts/plan-maths.js'
 *
 * and after that name, to try some:
 *
 *   lite 20 12 1799 elite 100 60 8999     a plan's price in dollars, its month in dollars of real cost, India's web price (it can be left out)
 *   --rate 92.4                           rupees to a dollar
 */
import { fileURLToPath } from "node:url";
import { PAYWALL_CONFIG } from "../src/experience/phone/paywall.js";
import { fetchPlan, planFor, razorpayReady } from "../src/billing/razorpay.js";
import { getConfig } from "../src/config.js";
import { monthFor, whatIsLeft, type PlanPrice } from "../src/you/planMaths.js";

type Name = "lite" | "elite";

/** Rupees to a dollar in December 2026. The meter's own rate (CODE_USD_INR) cancels out there and is not a market rate. */
const RATE = 92.4;

export function readArgs(argv: readonly string[]): { rate: number; plans: Partial<Record<Name, PlanPrice>> } {
  const plans: Partial<Record<Name, PlanPrice>> = {};
  let rate = RATE;
  const num = (v: string | undefined, what: string): number => {
    const n = Number(v);
    if (!(n > 0)) throw new Error(`${what} needs a number above 0, got ${v ?? "nothing"}`);
    return n;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--rate") { rate = num(argv[++i], a); continue; }
    if (a !== "lite" && a !== "elite") throw new Error(`lite, elite or --rate, not ${a}`);
    const usd = num(argv[++i], `${a}'s price`);
    const monthUsd = num(argv[++i], `${a}'s month`);
    const inr = Number(argv[i + 1]) > 0 ? Number(argv[++i]) : undefined;
    plans[a] = { usd, monthUsd, ...(inr ? { inr } : {}) };
  }
  return { rate, plans };
}

export function lines(name: string, p: PlanPrice, rate: number, freeUsd: number): string[] {
  const usd = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(n).toFixed(2)}`;
  const india = p.inr ? `, ₹${p.inr.toLocaleString("en-IN")} in India` : "";
  return [
    `${name}: $${p.usd} a month${india}. A month holds $${p.monthUsd} of use at our cost, ${Math.floor(p.monthUsd / freeUsd)} times Free.`,
    `  ${"paid through".padEnd(31)}${"we get".padStart(10)}${"half used".padStart(12)}${"all used".padStart(12)}`,
    ...whatIsLeft(p, rate).map((l) =>
      `  ${l.way.padEnd(31)}${usd(l.gets).padStart(10)}${usd(l.half).padStart(12)}${usd(l.all).padStart(12)}${l.all < 0 ? "  a loss" : ""}`),
    `  To keep a quarter of what we get even from someone who uses it all: a month of $${monthFor(p, rate, 0.25)}.`,
  ];
}

/** Today's plan: its price in the app, its month as the server has it, and India's price as Razorpay has it. */
async function now(name: Name): Promise<PlanPrice> {
  const c = getConfig();
  const month = name === "lite" ? c.USAGE_LITE_STRETCHES_USD : c.USAGE_ELITE_STRETCHES_USD;
  const web = razorpayReady() ? planFor("IN", name) : undefined;
  const paise = web ? (await fetchPlan(web.id))?.item.amount : undefined;
  return {
    usd: Number(String(PAYWALL_CONFIG.plans.find((x) => x.id === name)?.price ?? "").replace(/[^0-9.]/g, "")),
    monthUsd: month.reduce((x, y) => x + y, 0),
    ...(paise ? { inr: paise / 100 } : {}),
  };
}

export async function main(argv: readonly string[]): Promise<number> {
  let a: ReturnType<typeof readArgs>;
  try { a = readArgs(argv); } catch (err) { console.error((err as Error).message); return 1; }
  const today = !a.plans.lite && !a.plans.elite;
  for (const name of ["lite", "elite"] as const) {
    const p = today ? await now(name) : a.plans[name];
    if (p) console.log(`${lines(name === "lite" ? "Lite" : "Elite", p, a.rate, getConfig().USAGE_FREE_MONTH_USD).join("\n")}\n`);
  }
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exitCode = await main(process.argv.slice(2));
