/**
 * THE MAP THE SERVER PUBLISHES OF ITSELF: THE PIPELINES, WITH THE MODELS BEHIND EVERY STEP RIGHT NOW (docs/insights.md).
 *
 *   buildManifest(now?)                    this server: the hand-kept map (pipelines.ts) with each slot turned into the models this
 *                                          process is set up to use (slots.ts), and the few numbers the dashboard needs to read the
 *                                          rest of the database: rupees to a dollar, how a purpose is filed under a part of the app, the
 *                                          prices the meter estimates at, the plans' months, and whether the call log is kept.
 *   buildManifest(now, { shipped: true })  the same for a server with nothing set: what the dashboard shows until a server has
 *                                          published its own (scripts/insights-map.ts writes it out).
 *
 * PURE AND AT ONCE. Nothing is asked of the network or the database, so it can be built at start and again whenever asked. The one
 * file read is the server's own package.json, once, for its version.
 *
 * A slot is in the map only when a step names it, and in the order slots.ts lists them. A step can name only slots that exist: its
 * list is typed by them (pipelines.ts MapStep).
 *
 * SHIPPED_MONEY repeats config.ts's defaults for the numbers read here, the way slots.ts does for the models;
 * tests/insights-map.test.ts holds both to the config.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { getConfig } from "../config.js";
import { FALLBACK_PRICES, sttPrices } from "../usage/cost.js";
import { PARTS } from "../usage/tokens.js";
import { planOf, type PlanConfig } from "../you/usage.js";
import { AREAS } from "./pipelines.js";
import { slotsAsShipped, slotsNow } from "./slots.js";
import type { Area, Manifest } from "./types.js";

/** The settings behind the map's numbers. */
export interface MoneySettings {
  CODE_USD_INR: number;
  USAGE_FREE_MONTH_USD: number;
  USAGE_LITE_STRETCHES_USD: number[];
  USAGE_ELITE_STRETCHES_USD: number[];
  USAGE_STT_USD_PER_MINUTE: string;
  USAGE_TTS_USD_PER_1M_CHARS: number;
  FREE_FOR_ALL: boolean;
  INSIGHTS: boolean;
}

/** As the code ships (config.ts's defaults). */
export const SHIPPED_MONEY: Readonly<MoneySettings> = {
  CODE_USD_INR: 88,
  USAGE_FREE_MONTH_USD: 3,
  USAGE_LITE_STRETCHES_USD: [4, 8, 6, 10, 7],
  USAGE_ELITE_STRETCHES_USD: [50, 70, 80, 100, 150],
  USAGE_STT_USD_PER_MINUTE: "",
  USAGE_TTS_USD_PER_1M_CHARS: 15,
  FREE_FOR_ALL: true,
  INSIGHTS: true,
};

/** The same as this process has them. */
export function moneySettings(): MoneySettings {
  const c = getConfig();
  return {
    CODE_USD_INR: c.CODE_USD_INR,
    USAGE_FREE_MONTH_USD: c.USAGE_FREE_MONTH_USD,
    USAGE_LITE_STRETCHES_USD: [...c.USAGE_LITE_STRETCHES_USD],
    USAGE_ELITE_STRETCHES_USD: [...c.USAGE_ELITE_STRETCHES_USD],
    USAGE_STT_USD_PER_MINUTE: String(c.USAGE_STT_USD_PER_MINUTE ?? "").trim(),
    USAGE_TTS_USD_PER_1M_CHARS: c.USAGE_TTS_USD_PER_1M_CHARS,
    FREE_FOR_ALL: c.FREE_FOR_ALL,
    INSIGHTS: c.INSIGHTS,
  };
}

/**
 * A plan's month in US dollars, as the meter allows it (you/usage.ts planOf): free's one allowance, and Lite's and Elite's as the sum
 * of their amounts. planOf answers in the meter's paise, so each is turned back at the same rate.
 */
function plansOf(m: MoneySettings): Manifest["plans"] {
  const c: PlanConfig = {
    USAGE_FREE_MONTH_USD: m.USAGE_FREE_MONTH_USD, USAGE_LITE_STRETCHES_USD: m.USAGE_LITE_STRETCHES_USD, USAGE_ELITE_STRETCHES_USD: m.USAGE_ELITE_STRETCHES_USD,
    PLAN_ELITE_PRODUCTS: "elite", USAGE_CARRY_OVER: false, FREE_FOR_ALL: false, CODE_USD_INR: m.CODE_USD_INR,
  };
  const usd = (paise: number): number => Math.round(paise / m.CODE_USD_INR) / 100;
  return {
    freeForAll: m.FREE_FOR_ALL,
    freeMonthUsd: usd(planOf(null, c).monthPaise),
    liteMonthUsd: usd(planOf({ entitlement: "", active: true }, c).monthPaise),
    eliteMonthUsd: usd(planOf({ entitlement: "", active: true, product: "elite" }, c).monthPaise),
  };
}

let version: string | null = null;

/** The server's version: its own package.json, found by walking up from this file (the source tree and the built one sit at different depths). */
function serverVersion(): string {
  if (version !== null) return version;
  let found = "0.0.0";
  try {
    let dir = dirname(fileURLToPath(import.meta.url));
    for (let up = 0; up < 6; up += 1) {
      const file = join(dir, "package.json");
      if (existsSync(file)) {
        const pkg = JSON.parse(readFileSync(file, "utf8")) as { name?: unknown; version?: unknown };
        if (pkg.name === "tulmi-backend" && typeof pkg.version === "string" && pkg.version.trim()) { found = pkg.version.trim(); break; }
      }
      dir = dirname(dir);
    }
  } catch { /* no file to read here: the version is not known */ }
  version = found;
  return found;
}

/** The hand-kept map as plain data of its own: nobody who changes a manifest changes the map. */
function areas(): Area[] {
  return AREAS.map((a) => ({
    ...a,
    pipelines: a.pipelines.map((p) => ({ ...p, steps: p.steps.map((s) => ({ ...s, slots: [...s.slots], purposes: [...s.purposes] })) })),
  }));
}

export function buildManifest(now: number = Date.now(), o: { shipped?: boolean } = {}): Manifest {
  const money = o.shipped ? SHIPPED_MONEY : moneySettings();
  const map = areas();
  const named = new Set(map.flatMap((a) => a.pipelines.flatMap((p) => p.steps.flatMap((s) => s.slots))));
  const slots = (o.shipped ? slotsAsShipped(now) : slotsNow(now))
    .filter((s) => named.has(s.id))
    .map((s) => ({ ...s, models: s.models.filter((m) => m.id) }));
  return {
    v: 1,
    app: "x0",
    name: "X0 Bot",
    version: serverVersion(),
    atMs: now,
    usdInr: money.CODE_USD_INR,
    areas: map,
    slots,
    parts: PARTS.map(([re, key, label]) => ({ pattern: re.source, key: `f:${key}`, label })),
    prices: {
      sttUsdPerMinute: { ...sttPrices(money.USAGE_STT_USD_PER_MINUTE) },
      ttsUsdPerMChars: money.USAGE_TTS_USD_PER_1M_CHARS,
      unlisted: { usdPerMIn: FALLBACK_PRICES.usdPerMIn, usdPerMOut: FALLBACK_PRICES.usdPerMOut },
    },
    plans: plansOf(money),
    callLog: money.INSIGHTS,
  };
}
