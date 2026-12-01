/**
 * THE WATCH CHECK (docs/watch-check.md): in the cinema bot, a person gives a short video and sees where a viewer's attention rises and
 * falls through it, with what to change; with WATCH_ENGAGEMENT on, also how well it is likely to hold people.
 *
 *   read.ts    the curve read in plain terms, what the advice model is shown, its answer held to shape. Pure
 *   ask.ts     the two model calls: what each stretch shows (vision), and the advice (cheap)
 *   check.ts   WatchCheck: one check from the upload to the result, step by step, on the person's live topic
 *
 *   createWatchCheck(media)   the check, or null when there is no media service (MEDIA_INGEST off). `ready` is false with no worker.
 */
import { spaceTable } from "../../botsBots/spaceRows.js";
import { getConfig } from "../../config.js";
import { botTopic } from "../../live/topics.js";
import { livePublish } from "../../live/writes.js";
import type { MediaService } from "../../media/service.js";
import { watchWorkerFromConfig } from "../../media/worker.js";
import { aiAllowedFor, asPerson } from "../../privacy/aiGate.js";
import { advise, describe } from "./ask.js";
import { WatchCheck, type WatchRow } from "./check.js";

export { WatchCheck, WatchError, WATCH_TOPIC, WORDS_MAX, type WatchRow, type WatchResult, type WatchStep } from "./check.js";
export { readCurve, FALL, WEAK_OPENING, type Stretch, type CurveRead, type Advice } from "./read.js";

const CINEMA = "cinema";

export function createWatchCheck(media: MediaService | null): WatchCheck | null {
  if (!media) return null;
  const ctx = (userId: string) => ({ userId, budget: { maxPaise: 0 } as const });
  return new WatchCheck({
    table: spaceTable<WatchRow>("watch_checks"),
    video: async (ownerId, mediaId) => {
      const item = await media.store.get(ownerId, mediaId, { light: true }).catch(() => null);
      if (!item || item.kind !== "video") return null;
      const data = await media.bytesOf(item).catch(() => null);
      return data ? { data, name: item.name } : null;
    },
    worker: watchWorkerFromConfig(),
    // Run as the person: the AI gate asks about them, and the spend is theirs.
    describe: (ownerId, pictures, words) => asPerson(ownerId, () => describe(ctx(ownerId), pictures, words)),
    advise: (ownerId, user, duration) => asPerson(ownerId, () => advise(ctx(ownerId), user, duration)),
    publish: (ownerId) => livePublish(ownerId, [botTopic(CINEMA)]),
    engagementOn: () => getConfig().WATCH_ENGAGEMENT === true,
    allowed: (ownerId) => aiAllowedFor(ownerId),
  });
}
