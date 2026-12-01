/**
 * THE WATCH CHECK (docs/watch-check.md): in the cinema bot, a person gives a short video and sees where a viewer's attention rises and
 * falls through it, with what to change; with WATCH_ENGAGEMENT on, also how well it is likely to hold people.
 *
 *   read.ts    the curve read in plain terms, what the advice model is shown, its answer held to shape. Pure
 *   ask.ts     the two model calls: what each stretch shows (vision), and the advice (cheap)
 *   check.ts   WatchCheck: one check from the upload to the result, step by step, on the person's live topic
 *   learn.ts   WatchLearner: how checked videos did, asked of their creators, retraining the engagement model by itself
 *
 *   createWatchCheck(media)   the check and its learner, or null when there is no media service (MEDIA_INGEST off). `ready` is false with no worker.
 *   startWatchLearning(l)     once a day (and a few minutes after start), the learner's tick. Returns the stop.
 */
import { supabase } from "../../auth/supabase.js";
import { spaceTable } from "../../botsBots/spaceRows.js";
import { getConfig } from "../../config.js";
import { botTopic } from "../../live/topics.js";
import { livePublish } from "../../live/writes.js";
import type { MediaService } from "../../media/service.js";
import type { CinemaService } from "../service.js";
import { watchKey } from "../media.js";
import { watchWorkerFromConfig } from "../../media/worker.js";
import { aiAllowedFor, asPerson } from "../../privacy/aiGate.js";
import { advise, describe } from "./ask.js";
import { WatchCheck, type WatchRow } from "./check.js";
import { answeredFrom, LEARN_EVERY_MS, WatchLearner, type Answered, type HeadRow } from "./learn.js";

export { WatchCheck, WatchError, WATCH_TOPIC, WORDS_MAX, type WatchRow, type WatchResult, type WatchStep } from "./check.js";
export { readCurve, FALL, WEAK_OPENING, type Stretch, type CurveRead, type Advice } from "./read.js";
export { asksOutcome } from "./check.js";
export { WatchLearner, MIN_CHECKS, type Outcome } from "./learn.js";

const CINEMA = "cinema";

/** Answered checks, only the three columns the learner needs, straight from the table (the rows carry big results). */
async function answered(limit: number): Promise<Answered[]> {
  const sb = supabase();
  if (!sb) return answeredFrom(spaceTable<WatchRow>("watch_checks"), limit);
  const { data, error } = await sb.from("watch_checks").select("owner_id, features, outcome").eq("state", "done")
    .not("outcome", "is", null).not("features", "is", null).order("created_ms", { ascending: false }).limit(limit);
  if (error) throw new Error(`watch_checks read: ${error.message}`);
  return (data ?? []).flatMap((r: { owner_id: string; features: string | null; outcome: { watched?: unknown } | null }) =>
    typeof r.features === "string" && typeof r.outcome?.watched === "number" ? [{ owner_id: r.owner_id, features: r.features, watched: r.outcome.watched }] : []);
}

let shared: WatchCheck | null = null;
/** The check this server made, for the account's delete (routes/account/account.ts); null when there is none. */
export const watchCheck = (): WatchCheck | null => shared;

export function createWatchCheck(media: MediaService | null, cinema: CinemaService | null = null): { check: WatchCheck; learner: WatchLearner } | null {
  if (!media) return null;
  const ctx = (userId: string) => ({ userId, budget: { maxPaise: 0 } as const });
  const worker = watchWorkerFromConfig();
  const learner = new WatchLearner({
    answered, heads: spaceTable<HeadRow>("watch_heads"),
    train: worker ? (f, y) => worker.trainEngagement(f, y) : null,
    allowed: (ownerId) => aiAllowedFor(ownerId),
  });
  const check = new WatchCheck({
    table: spaceTable<WatchRow>("watch_checks"),
    video: async (ownerId, mediaId) => {
      const item = await media.store.get(ownerId, mediaId, { light: true }).catch(() => null);
      if (!item || item.kind !== "video") return null;
      const data = await media.bytesOf(item).catch(() => null);
      return data ? { data, name: item.name } : null;
    },
    worker,
    // Run as the person: the AI gate asks about them, and the spend is theirs.
    describe: (ownerId, pictures, words) => asPerson(ownerId, () => describe(ctx(ownerId), pictures, words)),
    advise: (ownerId, user, duration) => asPerson(ownerId, () => advise(ctx(ownerId), user, duration)),
    publish: (ownerId) => livePublish(ownerId, [botTopic(CINEMA)]),
    engagementOn: () => getConfig().WATCH_ENGAGEMENT === true,
    allowed: (ownerId) => aiAllowedFor(ownerId),
    appScore: (features) => learner.score(features),
    // The filmstrip's small pictures, with the cinema bot's other files: served by its signed links, gone with its account.
    ...(cinema ? { files: { put: (k: string, d: Buffer, t: string) => cinema.keepFile(k, d, t), delete: (k: string) => cinema.dropFile(k), key: watchKey } } : {}),
  });
  shared = check;
  return { check, learner };
}

/** The learner's tick once a day, the first a few minutes after start. Returns the stop. */
export function startWatchLearning(l: WatchLearner, log?: { info: (o: object, m: string) => void; warn: (o: object, m: string) => void }): () => void {
  const tick = async () => {
    try { const r = await l.tick(); log?.info({ r }, "watch: learning"); } catch (err) { log?.warn({ err: (err as Error)?.message?.slice(0, 120) }, "watch: learning failed"); }
  };
  const first = setTimeout(() => { void tick(); }, 5 * 60_000);
  const timer = setInterval(() => { void tick(); }, LEARN_EVERY_MS);
  first.unref?.(); timer.unref?.();
  return () => { clearTimeout(first); clearInterval(timer); };
}
