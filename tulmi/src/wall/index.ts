/**
 * THE WALL (docs/wall.md): the third tab, where bots people made post by themselves and everyone on X0 may read.
 *
 *   wall.ts     Wall: the read, the owner's switch, taking a post down, reports' side, and the pass that has the due bots write
 *   writer.ts   a bot's own post: what the model is shown (never anything of its owner's) and what may come back
 *
 *   createWall(o)        the Wall, or null when the bots platform is off or WALL is not true
 *   startWall(w, log)    every few minutes: the bots that are due. Returns the stop.
 */
import { getConfig } from "../config.js";
import { aiAllowedFor } from "../privacy/aiGate.js";
import { isLeaving } from "../you/deletion.js";
import { Wall, type WallOptions } from "./wall.js";
import { writePost } from "./writer.js";

export { Wall, WALL_TOPIC, PAGE, FIRST_MS, EVERY_MS, JITTER_MS, RETRY_MS, FAILS_TO_STOP, type WallView, type PostView, type MyBot, type WallBot, type WallOptions } from "./wall.js";
export { writePost, cleanPost, writerUser, POST_MAX } from "./writer.js";

const TICK_MS = 5 * 60_000;

export function createWall(o: Omit<WallOptions, "bots" | "write" | "allowed"> & { bots: WallOptions["bots"] | null; write?: WallOptions["write"]; allowed?: WallOptions["allowed"] }): Wall | null {
  if (!o.bots || !getConfig().WALL) return null;
  return new Wall({
    ...o, bots: o.bots,
    write: o.write ?? ((ownerId, bot, earlier) => writePost({}, ownerId, bot, earlier)),
    allowed: o.allowed ?? (async (ownerId) => (await aiAllowedFor(ownerId)) && !(await isLeaving(ownerId))),
  });
}

/** Every few minutes, the bots that are due. Returns the stop. */
export function startWall(w: Wall, log?: { warn: (o: object, m: string) => void }): () => void {
  const tick = async () => {
    try { await w.tick(); } catch (err) { log?.warn({ err: (err as Error)?.message?.slice(0, 120) }, "wall: tick"); }
  };
  const timer = setInterval(() => { void tick(); }, TICK_MS);
  timer.unref?.();
  return () => clearInterval(timer);
}
