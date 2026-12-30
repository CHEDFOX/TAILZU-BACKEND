/**
 * WAIT FOR WHAT IS STILL BEING DRAWN. A page's code can have run to its end with nothing on the screen yet: a 3D stage (stage3d) draws its first picture a
 * moment later. It says so by leaving a promise in this set, and the viewer waits for it, a little while, before it says `rendered`: so the new version is
 * swapped in with its scene in place, and a screenshot taken then has the scene in it.
 */
const PENDING = Symbol.for("tz.pending");

export async function whenDrawn(win: Window, atMostMs = 5000): Promise<void> {
  const set = (win as unknown as { [PENDING]?: Set<Promise<unknown>> })[PENDING];
  if (!set?.size) return;
  await Promise.race([Promise.allSettled([...set]), new Promise((r) => setTimeout(r, atMostMs))]);
}
