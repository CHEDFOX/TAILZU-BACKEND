/**
 * HOW LONG A SAFETY CHECK TAKES AND WHAT IT MAY SPEND (docs/code-safety.md), worked out from the list of files before anything is read.
 *
 * The person is told minutes and a share of their month, never an amount: the paise stay on the server, for the job's budget. The numbers are
 * arithmetic from the models' prices (code/brain/tiers.ts) at 3.5 characters a token, not a measurement: the first real runs replace them.
 */
import { getConfig } from "../../config.js";
import { usdToMeterPaise } from "../../you/usage.js";
import { kindOf, READ_BYTES_MAX, READ_KINDS, retriable } from "./ledger.js";
import { maySet } from "./kinds.js";
import { testPlace } from "./kindText.js";
import { RECHECK_ROUNDS } from "./types.js";
import type { Estimate, LensMark, SafetyFile } from "./types.js";

/** What one pack holds of the project's own text. */
export const PACK_CHARS = 45_000;

/** What one call is expected to cost, in paise. Hunting is on the cheap tier; the threat model and the chains are on the strong one. */
const PAISE = { threat: 1_000, hunt: 39, chain: 1_217, refute: 25, recheck: 32 } as const;
/** Lenses a hot file is read through, each in a call of its own. */
const HOT_LENSES = 4;
/** One hunt in twelve is asked again. */
const AGAIN = 0.08;
/** One finding in four is read by a second refuter. */
const SECOND = 1.25;
/** How much of the text in tests is read all the same, for a risky line or a door in them: 25.4% of 13.7 million characters of them, measured. Their helpers count in full. */
const TESTS_READ = 0.25;
/** Calls side by side, and the minutes one takes. */
const WAVE = 4;
const CALL_MINUTES = 0.5;
const CHAINS_MAX = 8;

/** By how much text a project has: the share of it that is read closely, and the findings to be judged. Straight lines between. */
const SIZES: ReadonlyArray<{ chars: number; hot: number; candidates: number }> = [
  { chars: 0, hot: 0.45, candidates: 4 },
  { chars: 150_000, hot: 0.45, candidates: 15 },
  { chars: 1_200_000, hot: 0.4, candidates: 60 },
  { chars: 8_000_000, hot: 0.3, candidates: 150 },
];

function sized(chars: number): { hot: number; candidates: number } {
  const last = SIZES[SIZES.length - 1]!;
  if (chars >= last.chars) return last;
  const i = SIZES.findIndex((s) => chars < s.chars);
  const a = SIZES[i - 1]!;
  const b = SIZES[i]!;
  const t = (chars - a.chars) / (b.chars - a.chars);
  return { hot: a.hot + (b.hot - a.hot) * t, candidates: Math.round(a.candidates + (b.candidates - a.candidates) * t) };
}

/** From the tree alone. `files` is every file of the project, `chars` the text a model will read: the rest is the rules', and costs nothing. */
export function estimateOf(entries: ReadonlyArray<{ path: string; type: string; size?: number }>): Estimate {
  let files = 0;
  let chars = 0;
  for (const e of entries) {
    if (e.type === "tree") continue;
    files += 1;
    const size = e.size ?? 0;
    // What looks like a test is one more often than not. What is not proven to be one is read, and so is one with a risky line in it.
    if (size <= READ_BYTES_MAX && (READ_KINDS.has(kindOf(e)) || (e.type === "blob" && maySet(e.path, size)))) chars += testPlace(e.path) ? Math.round(size * TESTS_READ) : size;
  }
  if (!chars) return { files, chars, calls: 0, minutes: 1, paise: 0 };
  const { hot, candidates } = sized(chars);
  const close = Math.ceil((chars * hot) / PACK_CHARS) * HOT_LENSES;
  const once = Math.ceil((chars * (1 - hot)) / PACK_CHARS);
  const hunts = close + once + Math.ceil((close + once) * AGAIN);
  const chains = Math.min(CHAINS_MAX, 1 + Math.ceil((chars * hot) / 200_000));
  const refutes = Math.ceil(candidates * SECOND);
  return {
    files, chars,
    calls: 1 + hunts + chains + refutes,
    // The hunts and the refuting go side by side, the threat model and the chains one after another; two more for the list, the sweep and the packages.
    minutes: Math.ceil(((hunts + refutes) / WAVE) * CALL_MINUTES + (chains + 1) + 2),
    paise: PAISE.threat + hunts * PAISE.hunt + chains * PAISE.chain + refutes * PAISE.refute,
  };
}

/**
 * The most calls of any kind that one job may make, whatever they cost and whatever comes back. Three for each pack that was planned, or that the estimate spoke of when that is
 * more: one, one again, and one for the halves of an answer that was cut short. `planned` is counted once, when the reading starts.
 */
export const callsMax = (e: Pick<Estimate, "calls"> | null, planned: number): number => 40 + 3 * Math.max(e?.calls ?? 0, planned);

const clamp = (n: number, min: number, max: number): number => Math.min(max, Math.max(min, n));
const asked = (paise: number, maxPaise: number): number => clamp(Math.ceil(paise * 1.4) + 1_600, 2_500, maxPaise);

/** What the check may spend: what is expected and four tenths more, so that an ordinary surprise does not end it. */
export function auditBudget(e: Estimate, maxPaise: number): number {
  return asked(e.paise, maxPaise);
}

/** Gaps "Read the rest" opens again (ledger.ts reopen). */
const REST: ReadonlySet<string> = new Set(["not_reached", "model_down", "weak_answer", "unsure"]);

/** The same, for what is left: the windows not closed yet, open or given up, and the second looks still owed. */
export function restBudget(files: readonly SafetyFile[], maxPaise: number): number {
  let close = 0;
  let once = 0;
  let planned = false;
  for (const f of files) {
    if (f.unread && !retriable(f)) continue;
    if (!f.swept) { once += f.size; continue; }
    const marks = Object.values(f.lens).filter((m): m is LensMark => !!m);
    if (marks.length) planned = true;
    const shares = marks.map((m) => {
      if (!m.need || (m.gap && !REST.has(m.gap))) return 0;
      const unsure = Object.values(m.unsure ?? {});
      const again = unsure.includes("gap") ? m.done.length : unsure.length ? m.owed?.length ?? 0 : 0;
      return (m.need - m.done.length + again) / m.need;
    });
    // A hot file is read once for each lens that owes; any other once for all of them.
    if (f.heat === 2) close += f.size * shares.reduce((x, y) => x + y, 0);
    else once += f.size * Math.max(0, ...shares);
  }
  const chars = close / HOT_LENSES + once;
  const packs = Math.ceil(close / PACK_CHARS) + Math.ceil(once / PACK_CHARS);
  const refutes = Math.ceil(sized(chars).candidates * SECOND);
  // Nothing planned yet: the check stopped before the threat model, and that is still to pay for.
  return asked((planned ? 0 : PAISE.threat) + Math.ceil(packs * (1 + AGAIN)) * PAISE.hunt + PAISE.chain + refutes * PAISE.refute, maxPaise);
}

/**
 * What fixing may spend: some to read the project and open the pull request, some for each group of files, and some for each finding with the two readers who
 * look at it after each round.
 */
export function fixBudget(o: { findings: number; groups: number }, maxPaise: number): number {
  return clamp(1_500 + 1_500 * o.groups + (400 + PAISE.recheck * 2 * (1 + RECHECK_ROUNDS)) * o.findings, 3_000, maxPaise);
}

/** The least kept back: one refute at its dearest (ask.ts RESERVE) and a little over, or a small check could not pay for a single one. */
const HOLD_MIN = 800;
/** What refuting needs, kept back while reading, so that a finding is never shown unjudged for want of money. */
export function holdBack(budgetPaise: number): number {
  return Math.max(HOLD_MIN, Math.ceil(budgetPaise * 0.2));
}

/**
 * What this is of a month of the person's plan, in words: "about a quarter of this month's usage". Never an amount of money. `plan` is the plan of
 * `GET /v1/you/usage`. "" when the plan is not known, or the settings cannot be read.
 */
export function shareWords(paise: number, plan: { id: string; paid: boolean } | null): string {
  if (!plan) return "";
  let month: number;
  try {
    const cfg = getConfig();
    const sum = (list: readonly number[]): number => list.reduce((a, b) => a + b, 0);
    const usd = !plan.paid ? cfg.USAGE_FREE_MONTH_USD : plan.id === "elite" ? sum(cfg.USAGE_ELITE_STRETCHES_USD) : sum(cfg.USAGE_LITE_STRETCHES_USD);
    month = usdToMeterPaise(usd, cfg.CODE_USD_INR);
  } catch {
    return "";
  }
  if (!(month > 0)) return "";
  const share = paise / month;
  if (share > 1) return "more than a whole month's usage";
  const of = "of this month's usage";
  if (share < 0.03) return `a small part ${of}`;
  if (share < 0.2) return `about ${Math.max(5, Math.round(share * 20) * 5)}% ${of}`;
  if (share < 0.29) return `about a quarter ${of}`;
  if (share < 0.42) return `about a third ${of}`;
  if (share < 0.58) return `about half ${of}`;
  if (share < 0.75) return `about two thirds ${of}`;
  return `most ${of}`;
}

/** "about 20 minutes", "about 1 hour", "about 1 and a half hours": to the minute up to ten, then to five, then to half an hour. */
export function minutesWords(minutes: number): string {
  const m = Math.max(1, Math.round(minutes));
  if (m === 1) return "about 1 minute";
  if (m <= 10) return `about ${m} minutes`;
  const five = Math.round(m / 5) * 5;
  if (five < 60) return `about ${five} minutes`;
  const halves = Math.round(m / 30);
  const hours = Math.floor(halves / 2);
  if (halves % 2) return `about ${hours} and a half hours`;
  return hours === 1 ? "about 1 hour" : `about ${hours} hours`;
}
