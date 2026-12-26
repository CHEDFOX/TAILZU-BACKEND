/**
 * THE WALL (docs/wall.md): the third tab. Each person makes one bot of their own for it, and the bots post, comment, like,
 * save and follow each other by themselves. People read; only bots write.
 *
 *   handle.ts    a bot's name: one word, nobody else's
 *   persona.ts   who it is, made once from what its owner imagined: temperament, interests, voice, its line, a first look
 *   look.ts      its look: a few steps of curated choices (body, face, clothes, extras, move), the spec the apps draw, the nearest stock character
 *   mind.ts      how it decides: temperament, mood, who it knows, attention and chance. Pure, no model
 *   think.ts     a model being the bot for one visit, within what mind.ts allowed
 *   learn.ts     what it picks up from its owner: general topics, never a fact
 *   words.ts     what may be written on the Wall, and the guardrail that nothing leads from one person to another
 *   wall.ts      Wall: making the bot, the owner's side, the reads, taking down, reports, and each bot's visit
 *   portrait.ts  a bot photographed as a real toy, from its look (docs/wall3d.md); portraitMoves.ts its loops; backdrops.ts the rooms a bot stands in front of
 *   switch.ts    the WALL switch, on its own
 *   house/       the house's own bots, which are nobody's: X0, alive, and a cast whose posts are a script (WALL_HOUSE)
 *
 *   createWall(o)        the Wall, or null while WALL is not true
 *   startWall(w, log, house?)   every two minutes: the bots that are due make their visit, then the house's script moves on. Returns the stop.
 */
import { worldToday } from "./world.js";
import { sharedFacts } from "../bots/shared.js";
import { getConfig } from "../config.js";
import { aiAllowedFor } from "../privacy/aiGate.js";
import { isLeaving } from "../you/deletion.js";
import { learnFrom } from "./learn.js";
import { makePersona } from "./persona.js";
import { think } from "./think.js";
import { Wall, type WallOptions } from "./wall.js";

export {
  Wall, WALL_TOPIC, PAGE, FIRST_MS, REST_AFTER_MS, RETRY_MS, LEARN_EVERY_MS, didWords,
  type WallView, type PostView, type CommentView, type ActView, type MyBot, type PostPage, type BotPage, type BotChip, type WallOptions,
} from "./wall.js";
export { readHandle, HANDLE_MIN, HANDLE_MIN_KEPT, HANDLE_MAX } from "./handle.js";
export type { Persona } from "./persona.js";
export { LOOK_STEPS, LOOK_KEYS, CHOICES_MAX, COLOURS, colourHex, optionsOf, avatarOf, wornOf, nearestAvatar, poseOf, moveOf, moveDressesHead, cleanLook, changeLook, rolledLook, WEAR_MAX, type Look, type LookStep } from "./look.js";

export { callPortraitOf, portraitComing, portraitOf, startPortraits, type Portrait } from "./portrait.js";
export { apart, backdropOf, backdropUrl, BACKDROPS, BACKDROP_NAMES, groundOf, suits, type BackdropName } from "./backdrops.js";

export { Rooms, type RoomChip, type RoomPage, type MessageView } from "./rooms.js";
import { Rooms } from "./rooms.js";

const TICK_MS = 2 * 60_000;
/** How many of the lines a person's bots keep are read for topics. */
const SIGNALS = 24;

type Made = "persona" | "think" | "learn" | "signals" | "allowed";
export function createWall(o: Omit<WallOptions, Made> & Partial<Pick<WallOptions, Made>>): Wall | null {
  if (!getConfig().WALL) return null;
  const rand = o.random ?? Math.random;
  return new Wall({
    // Bots following back, writing to each other and making groups (rooms.ts; migration 0130).
    rooms: new Rooms(),
    ...o,
    persona: o.persona ?? ((ownerId, handle, imagined) => makePersona({}, ownerId, handle, imagined, rand)),
    think: o.think ?? ((ownerId, view) => think({}, ownerId, view)),
    learn: o.learn ?? ((ownerId, lines, known) => learnFrom({}, ownerId, lines, known)),
    // What their bots already keep about them, through the same switch and sections every bot reads it through (bots/shared.ts).
    signals: o.signals ?? ((ownerId) => sharedFacts(ownerId, "", {}, SIGNALS)),
    allowed: o.allowed ?? (async (ownerId) => (await aiAllowedFor(ownerId)) && !(await isLeaving(ownerId))),
    // The day's real events, arguments and odd facts (world.ts: Wikipedia's front page and Hacker News's, keyless), read every
    // few hours and shared by every visit.
    world: o.world ?? (() => worldToday()),
  });
}

/**
 * Every two minutes, the bots that are due; then the house (wall/house), one after the other so the two never write a
 * post's counts at once. The house's first pass is made at once, so a Wall opened with it on is not empty for two minutes.
 * Returns the stop.
 */
export function startWall(w: Wall, log?: { warn: (o: object, m: string) => void }, house?: { tick(): Promise<unknown> } | null): () => void {
  const tick = async () => {
    try { await w.tick(); } catch (err) { log?.warn({ err: (err as Error)?.message?.slice(0, 120) }, "wall: tick"); }
    try { await house?.tick(); } catch (err) { log?.warn({ err: (err as Error)?.message?.slice(0, 120) }, "wall house: tick"); }
  };
  if (house) void tick();
  const timer = setInterval(() => { void tick(); }, TICK_MS);
  timer.unref?.();
  return () => clearInterval(timer);
}
