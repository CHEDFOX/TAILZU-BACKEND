/**
 * WHAT CODE SEES FOR ITSELF OF A FIX (docs/code-safety.md, "Closed takes proof"). closure.ts has a reader's word that a finding is closed; this says whether the code shows it.
 *
 * A PROOF IS A SHAPE KNOWN TO BE RIGHT, never the absence of one known to be wrong. There are five, each in a file of its own:
 *
 *   a check in front of it   the line the reader points at is on the way (guard.ts), is new, and refuses for the right reason (stops.ts, hung.ts)
 *   the statement itself     is written one of the ways the books say (right.ts), or asks for the caller's own (owned.ts)
 *   nothing from outside     every value in it is ours (owned.ts)
 *   it is gone               and nothing new could be it under another name (gone.ts)
 *   the setting              has the opposite word now, or a value known to be right (gone.ts)
 *
 * They read JavaScript, TypeScript, Python, PHP and Go; settings and plain taking-out in any file. Everything else, and every shape nobody thought of, is "I could not prove it":
 * a right fix that is left open costs the person a look, and a wrong one that is called closed costs them the project.
 *
 * Pure.
 */
import { guardHolds, locate, type Pointer } from "./guard.js";
import { fieldGone, goneNow, settingNow, type Change } from "./gone.js";
import { decorated, hungNow } from "./hung.js";
import { oursNow, ownedNow } from "./owned.js";
import { rightNow } from "./right.js";
import { setsWho } from "./names.js";
import { codeOf, type Code } from "./shape.js";
import { askedAtDoor, readThenHeld, stopHolds, type Side } from "./stops.js";
import { ruleStillFires } from "./sweep/index.js";
import type { SafetyFinding } from "./types.js";

/** A place of a finding, as it was and as it is. */
export interface Spot { path: string; was: string | null; is: string | null; wasLine: number; line: number; /** Its very line is there yet. */ same: boolean; /** Its place before the fix is known. Where it is not, nothing is proved. */ sure: boolean; /** What stands in its place now is known. Where it is not, it can only be gone. */ placed: boolean }

/** The two sides of a change, read once for every place of a finding. */
export interface Sides extends Change { now: ReadonlyMap<string, Code>; old: ReadonlyMap<string, Code> }
export function sidesOf(x: Change): Sides {
  const read = (texts: ReadonlyMap<string, string>, had?: ReadonlyMap<string, Code>): Map<string, Code> => {
    const out = new Map<string, Code>();
    for (const [path, text] of texts) {
      const same = had && x.texts.get(path) === text ? had.get(path) : undefined;
      const c = same ?? codeOf(path, text);
      if (c) out.set(path, c);
    }
    return out;
  };
  const now = read(x.texts);
  return { ...x, now, old: read(x.was, now) };
}

export function proven(f: Pick<SafetyFinding, "cls" | "rule" | "by">, s: Spot, x: Sides, guard: Pointer | undefined, way: { trail: SafetyFinding["trail"]; near: ReadonlySet<string> }): boolean {
  if (s.was === null || !s.sure || !x.changed.size) return false;
  const was: Side = { codes: x.old, path: s.path, line: s.wasLine };
  if (s.is === null) return goneNow(f.cls, was, x, x.now, false);
  const out = (): boolean => goneNow(f.cls, was, x, x.now, s.same);
  if (!s.placed) return out();
  const now: Side = { codes: x.now, path: s.path, line: s.line };
  const lines = x.changed.get(s.path) ?? new Set<number>();

  // Who is signed in is asked by a check, and never told by the fix.
  if (f.cls.startsWith("auth.") && [...x.changed].some(([path, own]) => { const c = x.now.get(path); return c !== undefined && setsWho(c, own); })) return false;

  if (guard) {
    const text = x.texts.get(guard.path);
    const at = text === undefined ? null : locate(text.split("\n"), guard.line, guard.quote);
    if (at && x.changed.get(guard.path)?.has(at.line)) {
      const pointed = { path: guard.path, line: at.line };
      if (readThenHeld(f.cls, now, was, pointed) || askedAtDoor(f.cls, now, was, pointed) || decorated(f.cls, now, x.old, pointed)) return true;
      if (f.cls === "auth.object" && ownedNow(now, was, lines, pointed)) return true;
      if ((stopHolds(f.cls, now, was, pointed) || hungNow(f.cls, now, x.old, pointed))
        && guardHolds(guard, { finding: { path: s.path, line: s.line, trail: way.trail }, texts: x.texts, near: way.near, changed: x.changed }) === "holds") return true;
    }
  }
  if (lines.size && !s.same && rightNow(f.cls, now, was, lines)) return true;
  if (lines.size && f.cls === "logic.trust" && oursNow(now, was)) return true;
  if (!s.same && settingNow(f, was, now, x, (rule, path, t) => ruleStillFires(rule, path, t).fires)) return true;
  return out() || (!s.same && fieldGone(f.cls, was, now, x));
}
