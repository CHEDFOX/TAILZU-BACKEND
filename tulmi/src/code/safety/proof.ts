/**
 * WHAT CODE SEES FOR ITSELF OF A FIX (docs/code-safety.md, "Closed takes proof"). closure.ts has the readers' word that a finding is closed; this says whether the code shows it.
 *
 * A PROOF IS A WHOLE CHANGE KNOWN TO BE RIGHT, never the absence of one known to be wrong. There are three, each in a file of its own:
 *
 *   it is one of the few edits the books have for it   textbook.ts
 *   it is gone, and nothing is in its place            gone.ts
 *   the setting has the opposite word                  settings.ts, which closure.ts asks before any reader
 *
 * The first two are held against what edit.ts gives: the function before and after, when nothing else in it is different. Everything else, and every right fix nobody wrote down here, is
 * "I could not prove it": a right fix that is left open costs the person a look, and a wrong one that is called closed costs them the project. Pure.
 */
import { editOf, type Sides } from "./edit.js";
import { goneNow } from "./gone.js";
import { locate, type Pointer } from "./guard.js";
import { textbook } from "./textbook.js";
import type { SafetyFinding } from "./types.js";

export { sidesOf } from "./edit.js";

/** A place of a finding, as it was and as it is. */
export interface Spot { path: string; was: string | null; is: string | null; wasLine: number; line: number; /** Its very line is there yet. */ same: boolean; /** Its place before the fix is known. Where it is not, nothing is proved. */ sure: boolean }

/** Whether code knows the change for a right one at all, before anybody was asked to point at it. */
export const provable = (f: Pick<SafetyFinding, "cls">, s: Spot, x: Sides): boolean => s.was !== null && s.sure && x.changed.size > 0 && ((e) => goneNow(f.cls, x, s.path, s.wasLine, e) || !!(e && textbook(f.cls, x, e)))(editOf(x, s.path, s.wasLine));

/** `guard`: the line the reader points at. A check that was put in has to be the one it means. */
export function proven(f: Pick<SafetyFinding, "cls">, s: Spot, x: Sides, guard: Pointer | undefined): boolean {
  if (s.was === null || !s.sure || !x.changed.size) return false;
  const e = editOf(x, s.path, s.wasLine);
  if (goneNow(f.cls, x, s.path, s.wasLine, e)) return true;
  const right = e && textbook(f.cls, x, e);
  if (!right?.at) return !!right;
  const at = guard?.path === s.path ? locate((x.texts.get(s.path) ?? "").split("\n"), guard.line, guard.quote) : null;
  return !!at && at.line >= right.at.from && at.line <= right.at.to && !!x.changed.get(s.path)?.has(at.line);
}
