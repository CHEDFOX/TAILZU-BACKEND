/**
 * THE PATHS ACROSS FILES, AND HOW THE READING ENDS (audit.ts, docs/code-safety.md).
 *
 * A reading across files is a handful of files in one view, from a door to a risky line. It is remembered by the files it was of and not by its place in a list: what the
 * list is made from may change when a check goes on, and then the third of them is another one.
 *
 * A PATH COUNTS AS READ only when every file of it stood in one view whole, the reader proved that it had each of them to its end, and nothing it said was lost. All others
 * are a number the person is told, those too whose last file nobody may be shown.
 *
 * IT ENDS: each reading is tried once a job, silences are counted on the run and not here, and so are the calls.
 */
import { createHash } from "node:crypto";
import { askChain, RESERVE } from "./ask.js";
import { planned, withGaps, type Desk } from "./auditDesk.js";
import { keep } from "./auditKeep.js";
import { asFinding, readChain } from "./gates.js";
import { asideOf, giveUp, pathsIn } from "./ledger.js";
import { CHAINS_MAX, chainPacks, fillPack, nextPacks, threatWords } from "./pack.js";
import type { GapCode, NewFinding, SafetyFile, SafetyRun, WholeMark } from "./types.js";

/** Packs planned from one fetch of their texts. */
export const PACKS = 40;
/** Silences in a row before a pack, and waves of them before everything, is given up. */
export const DOWNS = 3;
const REST_MS = 10_000;
/** What a call is expected to cost, in paise, for choosing what to spend on (estimate.ts has the same numbers). */
const COSTS = { hunt: 39, chain: 1_217 } as const;

declare module "./types.js" {
  interface SafetyCursor {
    /** The paths across files are left as they are: no money or no answer for them. Else the hunt would send us back to them for ever. */
    chainsOff?: boolean;
    /** The readings across files that were tried, by a short hash of each of their files: their paths would be more than a cursor holds. "whole": read. "part": some of it can never be seen whole. "weak": no answer that proves anything, and it may be asked again when the check goes on. */
    chained?: Array<{ files: string[]; how: "whole" | "part" | "weak" }>;
  }
}

/**
 * Which kind of pack to spend on next, given what is left. Hot files, then warm ones. Cold files before the chains when there is money for both; when there is not, the chains,
 * which look at what a stranger can reach. "stop": not one more call can be paid for.
 */
export function order(o: { hot: number; warm: number; cold: number; chains: number; poolPaise: number }): "hot" | "warm" | "cold" | "chain" | "stop" {
  const hunt = o.poolPaise >= RESERVE("hunt");
  if (o.hot > 0) return hunt ? "hot" : "stop";
  if (o.warm > 0) return hunt ? "warm" : "stop";
  const chain = o.chains > 0 && o.poolPaise >= RESERVE("chain");
  if (o.cold > 0 && hunt) return chain && o.poolPaise < o.cold * COSTS.hunt + o.chains * COSTS.chain ? "chain" : "cold";
  return chain ? "chain" : "stop";
}

// ------------------------------------------------------------ what there is

type Chain = ReturnType<typeof chainPacks>[number];
const idOf = (path: string): string => createHash("sha256").update(path).digest("hex").slice(0, 8);
const idsOf = (paths: readonly string[]): string[] => [...new Set(paths.map(idOf))].sort();

/** The readings across files that nobody tried in this job. */
export function untried(d: Desk, files: readonly SafetyFile[]): Chain[] {
  const tried = new Set((d.run.cursor.chained ?? []).map((c) => c.files.join()));
  return chainPacks(files, d.run.threat).filter((c) => !tried.has(idsOf(c.paths).join()));
}
/** Whether going on could bring more of them: some were never tried, or nothing came back. */
export const chainsLeft = (d: Desk, files: readonly SafetyFile[]): boolean =>
  (d.run.cursor.chained ?? []).some((c) => c.how === "weak") || untried(d, files).length > 0;
/** When a check goes on: what only a poor answer left behind is tried again. */
export const againChained = (c: SafetyRun["cursor"]): NonNullable<SafetyRun["cursor"]["chained"]> => (c.chained ?? []).filter((x) => x.how !== "weak");

/** How many calls that read, files or across files, this job may still make (estimate.ts callsMax). */
export const readsLeft = (d: Desk): number => (d.run.cursor.most ?? Infinity) - d.calls().read - d.calls().chain;

/** How the paths stand. `of` counts those that end in, or run through, a file nobody may be shown. */
function mark(d: Desk, files: readonly SafetyFile[]): { n: number; of: number; cut: boolean } {
  const { paths, cut } = pathsIn(files, { unread: true });
  const whole = (d.run.cursor.chained ?? []).filter((c) => c.how === "whole").map((c) => new Set(c.files));
  const n = whole.length ? paths.filter((p) => whole.some((w) => [p.door, ...p.via, p.sink].every((x) => w.has(idOf(x))))).length : 0;
  return { n, of: paths.length, cut };
}

/** Reading is over. What is open is a gap, by name, before anything else is done with the run. */
export async function finish(d: Desk, files: SafetyFile[], code: Extract<GapCode, "not_reached" | "model_down" | "weak_answer">): Promise<void> {
  giveUp(files, code);
  // How often each window was asked about was of use to the reading only.
  for (const f of files) for (const m of Object.values(f.lens)) if (m) delete m.asks;
  await d.save(files);
  const { n, of, cut } = mark(d, files);
  const across: WholeMark = n < of ? { state: "gap", why: "chain_skipped", n, of } : cut ? { state: "gap", why: "chain_cap", n, of } : { state: "looked", n, of };
  const gaps = d.run.gaps.filter((g) => g.code !== "chain_cap");
  await d.patch({
    stage: "refute", ...d.cursor({ downWaves: 0 }), whole: { ...d.run.whole, "chain.cross": across },
    gaps: cut ? withGaps(gaps, [{ code: "chain_cap", what: "", n: 1 }]) : gaps,
  });
  await d.sayRead();
}

// ---------------------------------------------------------------- the stage

/** One reading after another. */
export async function chain(d: Desk): Promise<void> {
  const files = await d.files();
  const todo = untried(d, files);
  const texts = todo.length ? await d.texts(todo.flatMap((c) => [...c.paths, ...c.pack.near])) : { texts: new Map<string, string>() };
  const aside = asideOf(files);
  const tree = new Set(files.map((f) => f.path));
  const cold = (): number => nextPacks(planned(files), { max: PACKS, seed: d.run.sha }).length;
  const { threat } = d.run;
  const left = (): number => Math.min(CHAINS_MAX * DOWNS - d.calls().chain, readsLeft(d));
  while (todo.length && !d.over() && left() > 0) {
    if (order({ hot: 0, warm: 0, cold: 0, chains: todo.length, poolPaise: (await d.money()).pool }) !== "chain") break;
    const c = todo[0]!;
    const { pack } = fillPack(c.pack, texts.texts, d.run, d.byPath);
    // Not all of it is there, or not all of a file is in the view: that will be the same the next time.
    const entire = pack.files.length === c.paths.length && pack.files.every((f) => f.windows === 1 && !f.held);
    let how: "whole" | "part" | "weak" = entire ? "weak" : "part";
    let found: NewFinding[] = [];
    let lost = 0;
    let sent = 0;
    if (pack.files.length >= 2) {
      const known = (await d.store.findings(d.run.id)).filter((f) => c.paths.includes(f.path));
      const journey = threat?.journeys.find((j) => j.name === c.journey) ?? { name: "From a door to a risky line", why: "What comes in here ends up there.", paths: c.paths };
      const [got] = await d.wave([0], () => askChain(d.model(), { journey: { ...journey, paths: c.paths }, threat: threatWords(threat, c.paths), pack, known }));
      sent = 1;
      if (got!.ok) {
        const { model, value } = got!;
        const read = readChain(pack, value);
        const own = read.claims.map((x) => asFinding(x, { pack, texts: texts.texts, tree, entries: d.entries(), model, aside }));
        found = own.filter((x): x is NewFinding => !("dropped" in x));
        lost = read.lost;
        // Something was said that does not hold as it stands: there was something, and nobody knows what.
        const all = found.length === own.length;
        if (entire && read.read && all) how = "whole";
        // A reading that no path of the count stands on leaves no gap behind, so what it lost is counted.
        if (!all && !c.covers) lost += own.length - found.length;
      } else if (got!.reason === "budget") break;
      else if (got!.reason === "down" || got!.reason === "aborted") {
        const silent = (d.run.cursor.downWaves ?? 0) + 1;
        await d.patch(d.cursor({ downWaves: silent, calls: d.calls({ chain: 1 }) }));
        if (silent >= DOWNS) break;
        await d.r.deps.sleep(REST_MS * silent);
        continue;
      }
    }
    const { dropped } = await keep(d, found);
    todo.shift();
    const chained = [...(d.run.cursor.chained ?? []), { files: idsOf(c.paths), how }];
    await d.patch(d.cursor({ chained, dropped: dropped + lost, downWaves: 0, calls: d.calls({ chain: sent }) }));
    await d.say(`Followed ${chained.length} of ${chained.length + todo.length} paths across files`);
  }
  if (todo.length && d.over() && (d.run.cursor.downWaves ?? 0) < DOWNS && left() > 0) return;
  // Either all were read, or no more can be. The cold files that waited for them are next, and the hunt ends itself when there is no money for those either.
  if (cold() > 0) return d.patch({ stage: "hunt", ...d.cursor({ chainsOff: true, downWaves: 0 }) });
  return finish(d, files, "not_reached");
}
