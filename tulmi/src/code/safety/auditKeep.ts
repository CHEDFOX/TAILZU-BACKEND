/**
 * WHERE A FOUND THING BECOMES A ROW (audit.ts, docs/code-safety.md): what is new, what is there already, and what there is no room for.
 *
 * A finding is found more than once: by a rule and by a reader, through two lenses, in the lines two windows share, by a job that takes up another's work.
 * Rows are never taken away, so each new one is held against those there are first, and joins the row it is the same as (gates.ts merge says what is the same).
 *
 * What the person set aside stays as they left it, and what a second reader set aside opens again only when it comes back worse than it was. Both were a judgement of one thing: another one
 * that only stands on the same lines was never looked at by them, and gets a row of its own.
 */
import type { Desk } from "./auditDesk.js";
import { merge } from "./gates.js";
import { packed, unpacked } from "./numbers.js";
import { ALSO_MAX, CLASS_ROWS_MAX, FINDINGS_MAX, RULE_FINDINGS_MAX, type NewFinding, type SafetyFinding, type Severity } from "./types.js";

/** Places at the end of the list kept for what is urgent. */
const KEPT_FOR_URGENT = 60;
const ORDER: Record<Severity, number> = { now: 0, soon: 1, worth: 2, know: 3 };
const urgent = (f: Pick<NewFinding, "severity">): boolean => ORDER[f.severity] <= 1;

/** A row as if it had just been found. */
export function asNew(f: SafetyFinding): NewFinding {
  const { runId: _r, no: _n, status: _s, why: _w, closure: _c, part: _p, ...rest } = f;
  return rest;
}
const same = (a: NewFinding, b: NewFinding): boolean =>
  a.severity === b.severity && a.confidence === b.confidence && a.line === b.line && (a.also ?? []).length === (b.also ?? []).length && a.trail.length === b.trail.length;

/** Writes what is new or has become worse. `rows`: where each thing that was found is kept now, in the order given; null: there was no room. `dropped`: for the cursor. */
export async function keep(d: Desk, found: readonly NewFinding[]): Promise<{ rows: Array<SafetyFinding | null>; dropped: number }> {
  let dropped = d.run.cursor.dropped ?? 0;
  if (!found.length) return { rows: [], dropped };
  const have = await d.store.findings(d.run.id);
  const by = new Map<string, SafetyFinding>(have.map((f) => [f.fp, f]));
  const puts = new Map<string, NewFinding>();
  const reopened: number[] = [];
  const where: string[] = [];

  const count = (test: (f: NewFinding | SafetyFinding) => boolean): number => have.filter(test).length + [...puts.values()].filter((f) => !by.has(f.fp) && test(f)).length;
  const place = (f: NewFinding): string => {
    // The row it is: by its name, or because the two would be one in any list.
    const rows: NewFinding[] = [...have.filter((h) => h.path === f.path).map((h) => puts.get(h.fp) ?? asNew(h)), ...[...puts.values()].filter((p) => !by.has(p.fp) && p.path === f.path)];
    const judged = (x: NewFinding): boolean => { const s = by.get(x.fp)?.status; return s === "refuted" || s === "dismissed"; };
    const home = rows.find((x) => x.fp === f.fp) ?? rows.find((x) => !judged(x) && merge([x, f]).list.length === 1);
    if (home) {
      const row = by.get(home.fp);
      if (row?.status === "dismissed" || (row && row.status !== "open" && ORDER[f.severity] >= ORDER[row.severity])) {
        // Further places that came with it were judged by nobody.
        dropped += (f.also ?? []).filter((p) => !row.also.includes(p) && p !== `${row.path}:${row.line}`).length;
        return home.fp;
      }
      const both = merge([home, { ...f, fp: home.fp }]);
      const one = both.list[0]!;
      dropped += both.cut;
      const joined: NewFinding = { ...one, fp: home.fp, ...(row?.judge ? { judge: row.judge } : {}) };
      if (row && row.status === "refuted") { reopened.push(row.no); delete joined.judge; puts.set(home.fp, joined); }
      else if (!same(home, joined)) puts.set(home.fp, joined);
      return home.fp;
    }
    const own = count((x) => x.cls === f.cls);
    if (own >= CLASS_ROWS_MAX && f.cls === "dep.known") {
      // The place of a package does not say which it is (a lockfile may be one line long), so it cannot stand on another's row: it is counted.
      if (!urgent(f)) { dropped += 1 + (f.also?.length ?? 0); return ""; }
    } else if (own >= CLASS_ROWS_MAX) {
      // The rest of a class's places stand on its last row.
      const last = [...puts.values()].filter((x) => x.cls === f.cls).at(-1) ?? have.filter((x) => x.cls === f.cls && x.status === "open").map(asNew).at(-1);
      if (!urgent(f)) {
        const places = [`${f.path}:${f.line}`, ...(f.also ?? [])];
        if (!last) { dropped += places.length; return ""; }
        const all = [...new Set([...(last.also ?? []), ...places])];
        dropped += Math.max(0, all.length - ALSO_MAX);
        if (all.length > (last.also ?? []).length) puts.set(last.fp, { ...last, also: all.slice(0, ALSO_MAX) });
        return last.fp;
      }
    }
    const total = count(() => true);
    const full = f.by === "rule" ? count((x) => x.by === "rule") >= RULE_FINDINGS_MAX : false;
    if (full || total >= FINDINGS_MAX || (!urgent(f) && total >= FINDINGS_MAX - KEPT_FOR_URGENT)) { dropped += 1 + (f.also?.length ?? 0); return ""; }
    puts.set(f.fp, f);
    return f.fp;
  };
  // The worst first, so that what has to go for want of room is the least.
  for (const i of found.map((_, i) => i).sort((a, b) => ORDER[found[a]!.severity] - ORDER[found[b]!.severity] || a - b)) where[i] = place(found[i]!);

  if (puts.size) {
    d.check();
    await d.r.renew();
    for (const row of await d.store.putFindings(d.run.id, [...puts.values()].sort((a, b) => ORDER[a.severity] - ORDER[b.severity]))) by.set(row.fp, row);
    for (const no of reopened) { const row = await d.store.patchFinding(d.run.id, no, { status: "open", why: "" }, { if: ["refuted"] }); if (row) by.set(row.fp, row); }
    if (reopened.length) await d.patch(d.cursor({ judged: packed(unpacked(d.run.cursor.judged).filter((n) => !reopened.includes(n))) }));
  }
  return { rows: where.map((fp) => (fp ? by.get(fp) ?? null : null)), dropped };
}

declare module "./types.js" {
  interface SafetyCursor {
    /** Findings a second reader has looked at, by number (numbers.ts). */
    judged?: string;
  }
}
