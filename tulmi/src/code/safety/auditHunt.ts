/**
 * THE STAGES OF THE AUDIT THAT READ (audit.ts, docs/code-safety.md): who can reach what, and the files themselves. The paths across them are in auditChain.ts.
 *
 * WHAT CAN HAPPEN TO A WINDOW, and there is nothing else: it closes on evidence (gates.ts readHunt); it is given up, with why (auditDesk.ts skip); or it is still
 * open and still planned. An answer that proves nothing is asked for once more from the next model and then given up; one cut short is asked for in halves until
 * there is nothing to halve; three silences give a pack up, and three waves of nothing but silence give up all that is left.
 *
 * AND WHATEVER ALL OF THAT COMES TO, IT ENDS. How often a window was asked about is kept on its row and has a most (ASKS_MAX); so have the calls of the job, on the run
 * (readsMax, and `most`, three times what was planned or expected); and a round that asked nobody and changed nothing is the last one. None of them looks at why, or at what a call costs.
 *
 * MONEY ENDS IT TOO. What is left for reading is asked before every wave, with the judges' share kept back; when it does not cover one more call at its
 * dearest, what is open becomes "not reached" and what was found is judged.
 */
import { ladderOf } from "../brain/tiers.js";
import { askHunt, askThreat, RESERVE, trips, type SafetyAsked } from "./ask.js";
import { DOWNS, finish, order, PACKS, readsLeft, untried } from "./auditChain.js";
import { afterDistrust, planned, skip, withGaps, type Desk } from "./auditDesk.js";
import { keep } from "./auditKeep.js";
import { packagesOf } from "./auditSweep.js";
import { CLASSES, lensOf } from "./classes.js";
import { asFinding, readHunt } from "./gates.js";
import { asideOf, cellOf, close, distrust, openCells, plan } from "./ledger.js";
import { callsMax } from "./estimate.js";
import { forReader, maskText } from "./mask.js";
import { fillPack, halve, keepFiles, lensesIn, nextPacks, type Pack, type PlannedPack } from "./pack.js";
import type { Texts } from "./read.js";
import type { Claim, HuntReply } from "./replies.js";
import type { ClassId, GapCode, LensId, NewFinding, SafetyFile, ThreatModel } from "./types.js";

const WAVE = 4;
/** Silences in a row before a pack is given up (and before everything is: auditChain.ts). */
const REST_MS = 10_000;
/**
 * How often one window is put to readers through one lens in a job, whatever comes back. A window with as many leads as a file may have, each of its parts cut short and asked again,
 * needs under a dozen. A model that is turned away starts the count anew, and there are only so many of those.
 */
export const ASKS_MAX = 16;
/** The most calls that read files in one job, by the windows there are: about four for each window and lens, and room for a small project's surprises. */
export const readsMax = (files: readonly SafetyFile[]): number =>
  60 + 4 * files.reduce((n, f) => n + (f.unread ? 0 : Object.values(f.lens).reduce((m, l) => m + (l?.need ?? 0), 0)), 0);

// ------------------------------------------------------- who can reach what

const MAP_FILES = 700;

/** The files as a list, the ones with a door or a risky line first. Names only. */
function mapWords(files: readonly SafetyFile[]): string {
  const weight = (f: SafetyFile): number => (f.entries.length ? 4 : 0) + (f.leads.length ? 2 : 0) + (f.heat ? 1 : 0);
  return files.filter((f) => Object.keys(f.lens).length || f.kind === "test" || f.kind === "doc")
    .sort((a, b) => weight(b) - weight(a) || (a.path < b.path ? -1 : 1)).slice(0, MAP_FILES)
    .map((f) => `${f.path} (${f.kind}, ${Math.ceil(f.size / 1024)} KB)`).join("\n");
}

export async function threat(d: Desk): Promise<void> {
  const files = await d.files();
  const next = async (t: ThreatModel | null): Promise<void> => d.patch({
    stage: "hunt", ...(t ? { threat: t } : { gaps: withGaps(d.run.gaps, [{ code: "no_threat_model", what: "", n: 1 }]) }),
  });
  if (!openCells(files)) return next(null);
  const readme = files.filter((f) => !f.unread && /(?:^|\/)readme(?:\.\w+)?$/i.test(f.path)).sort((a, b) => a.path.length - b.path.length)[0];
  const text = readme ? (await d.texts([readme.path])).texts.get(readme.path) ?? "" : "";
  // Masked whole and only then cut: half of an address with a password in it does not look like one any more.
  const words = readme ? forReader(readme.path, text)?.text.slice(0, 1_800) ?? "" : "";
  const manifests = await packagesOf(d);
  const facts = d.run.cursor.facts!;
  for (let n = 0; n < 2; n += 1) {
    if ((await d.money()).pool < RESERVE("threat")) break;
    const [got] = await d.wave([0], () => askThreat(d.model(), {
      project: maskText(`${d.r.project.fullName.split("/").pop() ?? ""}\n${words}`), map: mapWords(files), entries: d.entries(), manifests, facts,
    }));
    if (got!.ok) {
      const v = got!.value;
      const model: ThreatModel = {
        does: v.does, actors: v.actors, assets: v.assets, entries: d.entries().slice(0, 200),
        journeys: v.journeys.map((j) => ({ ...j, paths: j.paths.filter((p) => d.byPath.has(p)) })).filter((j) => j.paths.length),
      };
      plan(files, facts, { focus: new Set(model.journeys.flatMap((j) => j.paths)), shape: new Map() });
      await d.save(files);
      return next(model);
    }
    if (got!.reason === "budget" || got!.reason === "secret") break;
  }
  return next(null);
}

// --------------------------------------------------------------- the reading

interface Item { plan: PlannedPack; model?: string; again: boolean; downs: number }

declare module "./types.js" {
  interface SafetyCursor {
    /** Models that miss what is planted for them, and whose windows were opened again. Named here only when that is done. */
    barred?: string[];
    /** The most calls that read in this job, across files too. Counted once, when the reading starts: a count that moved with the packs would never be reached. */
    most?: number;
  }
}

/** Over one planted flaw in five missed, after ten: this model does not read. */
const banned = (d: Desk, model: string): boolean => { const c = d.run.cursor.controls?.[model]; return !!c && c[0] >= 10 && c[1] * 5 > c[0]; };
const readers = (d: Desk): string[] => ladderOf("code").filter((m) => !banned(d, m));
/** Models that were caught and whose windows still stand: a job that died in between left them. */
const caught = (d: Desk): string[] => Object.keys(d.run.cursor.controls ?? {}).filter((m) => banned(d, m) && !d.run.cursor.barred?.includes(m));

/** The answer of one pack, put on the rows. What it says to ask again comes back as items; `found` are the claims that hold. */
class Reading {
  readonly touched = new Set<SafetyFile>();
  readonly found: NewFinding[] = [];
  readonly controls: Record<string, [number, number]> = {};
  readonly queue: Item[] = [];
  /** Things a reader said that are on no row, and whose class is not left open either: a number for the person. */
  lost = 0;
  constructor(private readonly d: Desk, private readonly texts: Texts, private readonly aside: ReadonlySet<string>, private readonly tree: ReadonlySet<string>, private readonly entries: ReturnType<Desk["entries"]>) {}

  private file(path: string): SafetyFile | undefined { const f = this.d.byPath.get(path); if (f) this.touched.add(f); return f; }

  /** What is left of a pack is not asked for again. A second look that came to nothing leaves the reader's doubt standing. */
  giveUp(p: PlannedPack, code: GapCode, which: (path: string, window: number, lens: LensId) => boolean = () => true): void {
    for (const { path, window } of p.files) {
      const f = this.file(path);
      if (!f) continue;
      for (const lens of lensesIn(p)) {
        const m = f.lens[lens];
        if (!m || !which(path, window, lens)) continue;
        if (!m.done.includes(window)) skip(f, lens, window, code);
        else if (p.again && m.owed?.includes(window)) this.doubt(f, lens, window);
      }
    }
  }
  private doubt(f: SafetyFile, lens: LensId, window: number): void {
    const m = f.lens[lens]!;
    const model = m.model ?? "";
    close(f, lens, window, { model, depth: m.depth, unsure: (Object.keys(m.unsure ?? {}) as ClassId[]).filter((c) => m.unsure![c] === "again") });
  }

  /** Before anybody is asked: what cannot be shown at all. Null: nothing is left to ask about. */
  shown(plan: PlannedPack, files: ReadonlyMap<string, SafetyFile>): Pack | null {
    // Asked about often enough, whoever it was and whatever they said.
    const tired = (path: string, window: number, lens: LensId): boolean => (this.d.byPath.get(path)?.lens[lens]?.asks?.[window] ?? 0) >= ASKS_MAX;
    this.giveUp(plan, "weak_answer", tired);
    const p = keepFiles(plan, (path, window) => lensesIn(plan).some((l) => !!this.d.byPath.get(path)?.lens[l] && !tired(path, window, l)));
    if (!p) return null;
    const got = fillPack(p, this.texts.texts, this.d.run, files);
    for (const path of got.withheld) { const f = p.files.some((x) => x.path === path) ? this.file(path) : undefined; if (f) f.unread = "secret_unmasked"; }
    if (got.long.length) this.giveUp({ ...p, files: got.long }, "too_big");
    const none = p.files.filter((x) => !this.texts.texts.has(x.path));
    if (none.length) this.giveUp({ ...p, files: none }, "not_reached");
    const there = new Set([...got.pack.files.filter((f) => !f.planted).map((f) => `${f.path}\0${f.window}`), ...(got.pack.left ?? []).map((x) => `${x.path}\0${x.window}`)]);
    // Neither shown, nor left for later, nor named above: nobody could ever be asked about it.
    this.giveUp(p, "weak_answer", (path, window) => !there.has(`${path}\0${window}`) && !this.d.byPath.get(path)?.unread);
    return got.pack.files.some((f) => !f.planted) ? got.pack : null;
  }

  /** A pack goes out: that its windows were asked about is on their rows before the answer is. */
  asked(pack: Pack): void {
    for (const x of pack.files) {
      if (x.planted) continue;
      const f = this.file(x.path)!;
      for (const lens of Object.keys(x.asks ?? {}) as LensId[]) { const m = f.lens[lens]; if (m) m.asks = { ...m.asks, [x.window]: (m.asks?.[x.window] ?? 0) + 1 }; }
    }
  }

  answer(item: Item, pack: Pack, got: SafetyAsked<HuntReply>): "money" | "down" | "ok" {
    const { plan: p } = item;
    if (!got.ok) {
      if (got.reason === "budget") return "money";
      if (got.reason === "aborted") { this.d.check(); return "down"; }
      if (got.reason === "down") {
        if (item.downs + 1 >= DOWNS) this.giveUp(p, "model_down"); else this.queue.push({ ...item, downs: item.downs + 1 });
        return "down";
      }
      if (got.reason === "cut") {
        const parts = halve(p);
        if (parts.length) this.queue.push(...parts.map((x) => ({ ...item, plan: x, downs: 0 }))); else this.giveUp(p, "weak_answer");
        return "ok";
      }
      const bad = new Set(trips(pack.files));
      const rest = bad.size ? keepFiles(p, (path) => !bad.has(path)) : null;
      if (bad.size) this.giveUp(p, "prompt_withheld", (path) => bad.has(path));
      if (rest) this.queue.push({ ...item, plan: rest });
      // It was not a file of the pack: once more without its neighbours, and then not at all.
      else if (!bad.size) { if (p.near.length) this.queue.push({ ...item, plan: { ...p, near: [] } }); else this.giveUp(p, "prompt_withheld"); }
      return "ok";
    }

    const { value, model } = got;
    const res = readHunt(pack, value, model);
    this.lost += res.lost;
    const count = this.controls[model] ??= [0, 0];
    count[0] += pack.lenses.length;
    count[1] += res.missed.length;
    const doubt = this.claims(pack, res.claims, res.rulings, model);
    if (!banned(this.d, model)) {
      for (const c of res.closed) {
        // "Not sure" to all it was asked is no reading, also when that was one question: the window stays open for the next model.
        const asked = pack.files.find((x) => x.path === c.path && x.window === c.window)?.asks?.[c.lens] ?? [];
        if (!p.again && asked.length && asked.every((cls) => c.unsure.includes(cls))) continue;
        const f = this.file(c.path)!;
        const more = [...(doubt.get(`${c.path}\0${c.window}`) ?? [])].filter((cls) => lensOf(cls, f.kind) === c.lens);
        close(f, c.lens, c.window, { model, depth: pack.depth, unsure: [...new Set([...c.unsure, ...more])] });
      }
    }
    for (const x of pack.files) if (x.held) this.giveUp({ ...p, files: [{ path: x.path, window: x.window }] }, "held_lines");
    // Something was said that does not hold, about a class that stands as looked at here: nobody is asked about it again, so it is counted.
    for (const [key, classes] of doubt) { const f = this.d.byPath.get(key.split("\0")[0]!)!; for (const cls of classes) if (cellOf(f, cls).state === "looked") this.lost += 1; }

    // Whatever was shown and is as open as it was: once more, of the next model, and then given up.
    const later = new Set([...(pack.left ?? []).map((x) => `${x.path}\0${x.window}`), ...pack.files.filter((f) => f.more && !res.again.includes(f.path)).map((f) => `${f.path}\0${f.window}`)]);
    const open = (path: string, window: number): LensId[] => {
      const f = this.d.byPath.get(path);
      if (!f || f.unread || later.has(`${path}\0${window}`)) return [];
      return lensesIn(p).filter((l) => { const m = f.lens[l]; return !!m && !m.gap && (p.again ? !!m.owed?.includes(window) && m.done.includes(window) : !m.done.includes(window) && !m.skip?.[window] && !!pack.files.find((x) => x.path === path && x.window === window)?.asks?.[l]); });
    };
    const rest = keepFiles(p, (path, window) => open(path, window).length > 0);
    if (!rest) return "ok";
    const ladder = readers(this.d);
    const next = ladder[ladder.indexOf(model) + 1] ?? ladder.find((m) => m !== model);
    if (item.again || !next) this.giveUp(rest, "weak_answer", (path, window, lens) => open(path, window).includes(lens));
    else this.queue.push({ plan: { ...rest, lenses: lensesIn(p).filter((l) => rest.files.some((x) => open(x.path, x.window).includes(l))) }, model: next, again: true, downs: 0 });
    return "ok";
  }

  /** The claims that hold are findings. One that does not is a doubt about its class in that window; a place called a flaw with nothing that holds is not settled. */
  private claims(pack: Pack, claims: readonly Claim[], rulings: ReturnType<typeof readHunt>["rulings"], model: string): Map<string, Set<ClassId>> {
    const doubt = new Map<string, Set<ClassId>>();
    const held: NewFinding[] = [];
    for (const c of claims) {
      const got = asFinding(c, { pack, texts: this.texts.texts, tree: this.tree, entries: this.entries, model, aside: this.aside });
      if (!("dropped" in got)) { held.push(got); continue; }
      const f = pack.files.find((x) => x.n === c.n);
      if (!f || f.planted || got.dropped === "a class the rules answer for" || got.dropped === "reported by the rules" || CLASSES[c.cls].method === "rule") continue;
      const key = `${f.path}\0${f.window}`;
      doubt.set(key, (doubt.get(key) ?? new Set()).add(c.cls));
    }
    this.found.push(...held);
    for (const l of rulings) {
      const f = this.file(l.path);
      const lead = f?.leads.find((x) => x.id === l.id);
      if (!lead) continue;
      const shown = l.ruling !== "flaw" || held.some((h) => h.path === l.path && h.cls === l.cls && l.line >= h.line - 5 && l.line <= h.lineTo + 5);
      lead.ruling = shown ? l.ruling! : "unruled";
      if (l.why) lead.why = l.why;
    }
    return doubt;
  }
}

/** The files themselves, up to forty packs from one fetch of their texts. */
export async function hunt(d: Desk): Promise<void> {
  const files = await d.files();
  if (caught(d).length) return bar(d, files);
  if (d.run.cursor.most === undefined) await d.patch(d.cursor({ most: callsMax(d.run.estimate, nextPacks(planned(files), { max: Infinity, seed: d.run.sha }).length) }));
  const packs = nextPacks(planned(files), { max: PACKS, seed: d.run.sha });
  const left = (): number => Math.min(readsMax(files) - d.calls().read, readsLeft(d));
  const heat = (p: PlannedPack): number => d.byPath.get(p.files[0]!.path)!.heat;
  const n = (h: number): number => packs.filter((p) => heat(p) === h).length;
  const chains = d.run.cursor.chainsOff ? 0 : untried(d, files).length;
  if (!packs.length) {
    // Nothing can be planned any more: what is open all the same was left by no answer of ours, and is said to be unread.
    if (chains) return d.patch({ stage: "chain", ...d.cursor({ downWaves: 0 }) });
    return finish(d, files, "not_reached");
  }
  if (left() < 1) return finish(d, files, "weak_answer");
  const start = order({ hot: n(2), warm: n(1), cold: n(0), chains, poolPaise: (await d.money()).pool });
  if (start === "stop") return finish(d, files, "not_reached");
  if (start === "chain") return d.patch({ stage: "chain", ...d.cursor({ downWaves: 0 }) });
  // Cold files wait for their turn: the next call of this stage weighs them against the chains.
  const mine = packs.filter((p) => (start === "cold" ? true : heat(p) > 0));

  const texts = await d.texts(mine.flatMap((p) => [...p.files.map((f) => f.path), ...p.near]));
  const read = new Reading(d, texts, asideOf(files), new Set(files.map((f) => f.path)), d.entries());
  let queue: Item[] = mine.map((p) => ({ plan: p, again: false, downs: 0 }));
  const rows = (): string => JSON.stringify(mine.flatMap((p) => p.files.map((x) => { const f = d.byPath.get(x.path)!; return [f.unread, f.lens]; })));
  const before = rows();
  let sent = 0;

  while (queue.length && !d.over()) {
    const { pool } = await d.money();
    const wide = Math.min(WAVE, Math.floor(pool / RESERVE("hunt")), left());
    if (wide < 1) break;
    const open = readers(d);
    if (!open.length) {
      // Nobody is left whose word counts.
      for (const p of nextPacks(planned(files), { max: Infinity, seed: d.run.sha })) read.giveUp(p, "weak_answer");
      await d.save(read.touched);
      if (rows() === before) await finish(d, files, "weak_answer");
      return;
    }
    const view = new Map(planned(files).map((f) => [f.path, f]));
    const wave: Array<{ item: Item; pack: Pack }> = [];
    while (queue.length && wave.length < wide) {
      const item = queue.shift()!;
      const pack = read.shown(item.plan, view);
      if (pack) { wave.push({ item, pack }); read.asked(pack); }
    }
    sent += wave.length;
    const got = await d.wave(wave, ({ item, pack }) => askHunt(d.model(), pack, { model: item.model && open.includes(item.model) ? item.model : open[0]! }));

    let money = false;
    let downs = 0;
    got.forEach((g, i) => { const how = read.answer(wave[i]!.item, wave[i]!.pack, g); if (how === "money") money = true; if (how === "down") downs += 1; });
    // Found first, then the rows that say the lines were read, then the run.
    const { dropped } = await keep(d, read.found.splice(0));
    const controls = { ...d.run.cursor.controls };
    for (const [m, [asked, missed]] of Object.entries(read.controls)) { controls[m] = [(controls[m]?.[0] ?? 0) + asked, (controls[m]?.[1] ?? 0) + missed]; delete read.controls[m]; }
    await d.save(read.touched);
    read.touched.clear();
    const silent = wave.length > 0 && downs === wave.length ? (d.run.cursor.downWaves ?? 0) + 1 : wave.length ? 0 : d.run.cursor.downWaves ?? 0;
    await d.patch(d.cursor({ controls, dropped: dropped + read.lost, downWaves: silent, calls: d.calls({ read: wave.length }) }));
    read.lost = 0;
    if (silent >= DOWNS) return finish(d, files, "model_down");
    if (money) return finish(d, files, "not_reached");

    if (caught(d).length) return bar(d, files);
    // What has to be asked again is asked before what was not asked yet.
    queue = [...read.queue.splice(0), ...queue];
    if (downs === wave.length && wave.length) await d.r.deps.sleep(REST_MS * silent);
  }
  await d.save(read.touched);
  // Nobody was asked and nothing is otherwise than it was: it would be the same the next time, and for ever.
  if (!sent && !queue.length && rows() === before) return finish(d, files, "weak_answer");
  await d.sayRead();
}

/** A model that misses what was planted for it: what it closed is open again, and the plan is made anew. */
async function bar(d: Desk, files: SafetyFile[]): Promise<void> {
  const models = caught(d);
  const before = new Map(files.map((f) => [f.path, { ...f.lens }]));
  for (const m of models) distrust(files, m);
  afterDistrust(files, before);
  await d.save(files);
  await d.patch(d.cursor({ barred: [...new Set([...(d.run.cursor.barred ?? []), ...models])] }));
}
