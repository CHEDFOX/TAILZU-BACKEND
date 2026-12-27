/**
 * THE LAST STAGES OF THE AUDIT (audit.ts, docs/code-safety.md): another reader tries to prove each finding wrong, and then the check is written up.
 *
 * REFUTE is paid from money kept back for it. A finding nobody could judge is not dropped and not dressed up: it stays, as Likely, with no judge on it.
 * A finding may stand for a hundred places, and the reader saw one. The line that stops that one is held against each of the others, and those it does not stop become a
 * finding of their own, to be judged in their turn.
 *
 * SETTLE closes nothing. An open cell at this point is a gap that was not named, so it is named, and only then does the run become ready. What the person set
 * aside in an earlier check is set aside here too, but only while nothing it rested on has changed.
 */
import { nearOf, tiesOf } from "./card.js";
import { askRefute, RESERVE } from "./ask.js";
import { chainsLeft } from "./auditChain.js";
import { withGaps, type Desk } from "./auditDesk.js";
import { asNew } from "./auditKeep.js";
import { apart, guardHolds, judged, placesHeld, type Opinion } from "./gates.js";
import { countsOf, gapsOf, giveUp, openCells, reopen } from "./ledger.js";
import { packed, unpacked } from "./numbers.js";
import { showFiles } from "./pack.js";
import { ALSO_MAX, FINDINGS_MAX, type SafetyFile, type SafetyFinding, type SafetyRun, type Severity } from "./types.js";
import { CAPPED, coverageWords, foundWords, modelsDown, moneyOut, NO_CODE, setAsideWords } from "./words.js";

const WAVE = 4;
const DOWNS = 3;
const REST_MS = 10_000;
/** The most calls that judge in one job, for so many findings: two for each, half as many that nobody answers, and room for a few. */
export const judgesMax = (n: number): number => 40 + 3 * Math.min(n, FINDINGS_MAX);
const ORDER: Record<Severity, number> = { now: 0, soon: 1, worth: 2, know: 3 };

// ------------------------------------------------------------------ refute

const toJudge = (d: Desk, list: readonly SafetyFinding[]): SafetyFinding[] => {
  const done = new Set(unpacked(d.run.cursor.judged));
  return list.filter((f) => f.by === "model" && f.status === "open" && !done.has(f.no)).sort((a, b) => ORDER[a.severity] - ORDER[b.severity] || a.no - b.no);
};

export async function refute(d: Desk): Promise<void> {
  const files = await d.files();
  const ties = tiesOf(files);
  const todo = toJudge(d, await d.store.findings(d.run.id));
  const nearFor = (f: SafetyFinding): string[] => nearOf(ties, [...new Set([f.path, ...f.trail.map((t) => t.path)])]);
  if (!todo.length) return d.patch({ stage: "settle" });
  const most = judgesMax(todo.length + unpacked(d.run.cursor.judged).length);
  const batch = todo.slice(0, WAVE * 10);
  const { texts } = await d.texts(batch.flatMap((f) => [f.path, ...f.trail.map((t) => t.path), ...f.also.map((p) => p.replace(/:\d+$/, "")), ...nearFor(f)]));

  /** One finding before one reader, and before a second where one alone may not set it aside. Null: nobody answered. */
  const judge = async (f: SafetyFinding): Promise<{ f: SafetyFinding; said: Opinion[]; how: "ok" | "down" | "money"; calls: number }> => {
    const near = nearFor(f);
    const at = new Map<string, number[]>([[f.path, [f.line]]]);
    for (const t of f.trail) at.set(t.path, [...(at.get(t.path) ?? []), t.line]);
    for (const p of near) if (!at.has(p)) at.set(p, d.byPath.get(p)?.entries.map((e) => e.line) ?? []);
    const shown = showFiles([...at].map(([path, lines]) => ({ path, lines })), texts);
    const said: Opinion[] = [];
    // The place itself could not be shown: a reader would be judging words, not code.
    if (!shown.files.some((x) => x.path === f.path)) return { f, said, how: "ok", calls: 0 };
    for (;;) {
      const got = await askRefute(d.model(), { finding: f, files: shown.files, writers: [f.finder ?? "", ...said.map((o) => o.model)].filter(Boolean) });
      if (!got.ok) return { f, said, how: said.length ? "ok" : got.reason === "budget" ? "money" : got.reason === "secret" || got.reason === "cut" ? "ok" : "down", calls: said.length + 1 };
      const { verdict, guard, why } = got.value;
      const holds = guard ? guardHolds(guard, { finding: f, texts, near: new Set(near) }) : "none";
      const places = guard && holds === "holds" ? { places: placesHeld(guard, { also: f.also, texts, near: new Set(near) }) } : {};
      said.push({ model: got.model, verdict, ...(guard ? { guard: { path: guard.path, line: guard.line } } : {}), holds, why, ...places });
      if (said.length > 1 || !judged(f, said).second) return { f, said, how: "ok", calls: said.length };
    }
  };

  let queue = batch;
  while (queue.length && !d.over()) {
    const wide = Math.min(WAVE, Math.floor((await d.money()).left / RESERVE("refute")));
    if (wide < 1 || d.calls().judge >= most) return d.patch({ stage: "settle" });
    const wave = queue.slice(0, wide);
    const got = await d.wave(wave, judge);
    for (const { f, said, how } of got) {
      if (how !== "ok" || !said.length) continue;
      const j = judged(f, said);
      // The rules saw it too: a reader's doubt does not make that less sure.
      const confidence = f.confidence === "confirmed" ? "confirmed" as const : j.confidence;
      const judge = j.judge ? { judge: j.judge } : {};
      const aside = j.state === "refuted" && (!j.left.length || await onTheirOwn(d, f, j.left, texts));
      const left = new Set(j.left);
      d.check();
      await d.r.renew();
      await d.store.patchFinding(d.run.id, f.no, j.state === "refuted" && !aside
        ? { status: "open", confidence, why: NOT_ALL, ...judge }
        : { status: j.state, confidence, why: j.why, ...judge, ...(aside && left.size ? { also: f.also.filter((p) => !left.has(p)) } : {}) }, { if: ["open"] });
    }
    const looked = got.filter((g) => g.how === "ok").map((g) => g.f.no);
    const silent = looked.length || got.some((g) => g.how === "money") ? 0 : (d.run.cursor.downWaves ?? 0) + 1;
    await d.patch(d.cursor({ judged: packed([...unpacked(d.run.cursor.judged), ...looked]), downWaves: silent, calls: d.calls({ judge: got.reduce((n, g) => n + g.calls, 0) }) }));
    if (got.some((g) => g.how === "money") || silent >= DOWNS) return d.patch({ stage: "settle" });
    if (silent) await d.r.deps.sleep(REST_MS * silent);
    // The ones nobody answered about go to the back, so that they do not hold up the rest.
    queue = [...queue.slice(wave.length), ...wave.filter((f) => !looked.includes(f.no))];
  }
}

/** The places that nothing was shown to stop get a row of their own, written before the one they stood on is set aside. False: they cannot, and that one has to stay. */
async function onTheirOwn(d: Desk, f: SafetyFinding, left: readonly string[], texts: ReadonlyMap<string, string>): Promise<boolean> {
  const rows = await d.store.findings(d.run.id);
  // One with a row of its own that was set aside was looked at by itself.
  const settled = new Set(rows.filter((r) => r.no !== f.no && r.cls === f.cls && (r.status === "refuted" || r.status === "dismissed")).map((r) => `${r.path}:${r.line}`));
  const places = left.filter((p) => !settled.has(p));
  if (!places.length) return true;
  for (let i = 0; i < places.length; i += 1) {
    const row = apart(f, [...places.slice(i), ...places.slice(0, i)], texts);
    // The same words in the same file go by the same name: such a place can only stand on another's row.
    if (!row || row.fp === f.fp) continue;
    const had = rows.find((r) => r.fp === row.fp);
    if (had ? had.status !== "open" : rows.length >= FINDINGS_MAX) continue;
    const at = `${row.path}:${row.line}`;
    const also = [...new Set([...(had?.also ?? []), ...(row.also ?? [])])].filter((p) => p !== at);
    if (also.length > ALSO_MAX) continue;
    d.check();
    await d.r.renew();
    await d.store.putFindings(d.run.id, [{ ...(had ? asNew(had) : row), also }]);
    return true;
  }
  return false;
}

// ------------------------------------------------------------------ settle

const NOT_ALL = "Something stops one of these places, but not all of them.";

const CHANGED = "You set this aside in an earlier check. Things around it have changed since.";
const LIVE_KEY = "You set this aside in an earlier check. It looks like a key that works, so it stays on the list.";

/** What the person set aside before stays aside while nothing it rested on has changed. */
async function carryOver(d: Desk, files: ReadonlyMap<string, SafetyFile>): Promise<void> {
  const old = new Map<string, SafetyFinding>();
  for (const f of await d.store.dismissed(d.run.projectId)) if (f.runId !== d.run.id && !old.has(f.fp)) old.set(f.fp, f);
  if (!old.size) return;
  const now = await d.store.findings(d.run.id);
  const here = new Set(now.map((f) => f.fp));
  for (const f of now) {
    if (f.status !== "open" || f.why.startsWith(CHANGED) || f.why.startsWith(LIVE_KEY)) continue;
    const was = old.get(f.fp);
    let why: string | null = null;
    if (was) {
      const secret = f.cls.startsWith("secret.");
      const live = secret && f.gain === "everything";
      const as = (path: string, blob: string | undefined): boolean => !blob || files.get(path)?.blobSha === blob;
      // A key by its whole file; anything else by its own lines, which are in its name, and by every file on its trail.
      const still = !live && (secret ? f.blobSha === was.blobSha : f.spanHash === was.spanHash && was.trail.every((t) => as(t.path, t.path === was.path ? undefined : t.blob)))
        && f.also.every((p) => was.also.includes(p));
      if (still) { await write(d, f, { status: "dismissed", why: was.why }); continue; }
      why = live ? LIVE_KEY : CHANGED;
    // Another package in the same lockfile is another thing: its row is known by its name alone, above.
    } else if (f.cls !== "dep.known" && [...old.values()].some((o) => !here.has(o.fp) && o.cls === f.cls && o.path === f.path)) why = CHANGED;
    if (why) await write(d, f, { why: f.why ? `${why} ${f.why}` : why });
  }
}
async function write(d: Desk, f: SafetyFinding, p: Partial<SafetyFinding>): Promise<void> {
  d.check();
  await d.r.renew();
  await d.store.patchFinding(d.run.id, f.no, p, { if: ["open"] });
}

export async function settle(d: Desk): Promise<void> {
  const files = await d.files();
  if (openCells(files) > 0) {
    // No stage may leave one. If one did, it is said, not passed over; the check is written up on the next call.
    giveUp(files, "not_reached");
    await d.save(files);
    if (openCells(files) > 0) throw new Error("the ledger of a safety check still has open places after everything was given up");
    return;
  }
  await carryOver(d, d.byPath);
  const findings = await d.store.findings(d.run.id);
  const dropped = (d.run.cursor.dropped ?? 0) + (d.run.cursor.over ?? 0);
  const stages = withGaps(d.run.gaps.filter((g) => g.code !== "findings_cap"), dropped ? [{ code: "findings_cap", what: "", n: dropped }] : []);
  await d.patch({
    status: "ready", version: d.run.version + 1,
    counts: countsOf(d.run, files, findings), gaps: gapsOf({ ...d.run, gaps: stages }, files),
    partial: chainsLeft(d, files) || reopen(structuredClone(files)) > 0, ...d.cursor({ calls: undefined }),
  });
}

// ------------------------------------------------------------------ report

/** What the job itself says at its end: numbers and what was not read. What was found is on the check's own page, and in no job's row. */
export function reportWords(run: SafetyRun, findings: readonly SafetyFinding[]): string {
  const c = run.counts;
  if (!c || !c.files) return NO_CODE;
  const count = (code: string): number => run.gaps.filter((g) => g.code === code).reduce((n, g) => n + g.n, 0);
  const open = findings.filter((f) => f.status === "open" || f.status === "still_open").length;
  const aside = findings.filter((f) => (f.status === "refuted" || f.status === "dismissed") && ORDER[f.severity] <= 1).length;
  return [
    foundWords(open), aside ? setAsideWords(aside) : "", count("findings_cap") ? CAPPED : "",
    count("not_reached") ? moneyOut(c.read, c.files) : "", count("model_down") ? modelsDown(count("model_down")) : "", coverageWords(c),
  ].filter(Boolean).join("\n\n");
}
