/**
 * WHO IS ON THE VIDEO CALL, AND WHAT IS BEHIND THEM (docs/wall3d.md "Xobe on the call"). Two pictures, one over the other, so any bot goes
 * with any backdrop (wall/backdrops.ts) that suits its colour:
 *
 *   THE BOT       a soft toy on nothing, a loop for each thing it does. Xobe, in one of eight colours (tulmi/faces/call, made ahead by
 *                 scripts/call3d.ts); and once in a while, for a person who has made a Wall bot, that bot (wall/portrait.ts callPortraitOf,
 *                 made by the server when it has a moment). It is still Xobe talking: only who is seen changes.
 *   THE BACKDROP  a room, shipped (tulmi/faces/backdrops).
 *
 *   CALL_COLOURS          Xobe's colours: his skin, his knobs, his jumper and its two bands
 *   CALL_LOOPS            what a bot does on a call, one loop each
 *   pickCall(user, own)   this call and the next one on the same page: bot and backdrop at random, neither the one just seen
 *   callPictures(colour)  the address of each of Xobe's pictures
 */
import { apart, BACKDROP_NAMES, BACKDROPS, backdropUrl, callPortraitOf, cleanLook, colourHex, suits, type BackdropName } from "../../wall/index.js";

export interface CallColour { skin: string; knob: string; shirt: string; dots: string }
export const CALL_COLOURS = {
  coral: { skin: "#f5543d", knob: "#ffd070", shirt: "#f1dfc3", dots: "#ee5c45" },
  tangerine: { skin: "#ff7c14", knob: "#fff0b8", shirt: "#f3e6cf", dots: "#f0741c" },
  sunny: { skin: "#ffbc14", knob: "#ff7350", shirt: "#33466e", dots: "#f3b32a" },
  mint: { skin: "#22c58e", knob: "#ffd766", shirt: "#f3e6cf", dots: "#24a57c" },
  sky: { skin: "#2a70ff", knob: "#ffe27a", shirt: "#f3e6cf", dots: "#3f86f0" },
  grape: { skin: "#8450f5", knob: "#ffd766", shirt: "#f3e6cf", dots: "#8a5ae6" },
  rose: { skin: "#ff5f9b", knob: "#fff0a0", shirt: "#f3e6cf", dots: "#ee5f92" },
  snow: { skin: "#f4eee9", knob: "#ff7d5c", shirt: "#2c7a80", dots: "#f0dfc0" },
} as const satisfies Record<string, CallColour>;
export type CallColourName = keyof typeof CALL_COLOURS;
export const CALL_COLOUR_NAMES = Object.keys(CALL_COLOURS) as CallColourName[];

export const CALL_LOOPS = ["hello", "listen", "think", "talk", "laugh", "sorry", "surprised"] as const;
export type CallLoop = (typeof CALL_LOOPS)[number];
/** The still one: how it stands when nothing is going on. */
export type CallPicture = CallLoop | "rest";

/** Part of every address, which is kept for good: put it up when the pictures are made again. */
const CALL_V = 3;
const base = (): string => process.env.PUBLIC_ORIGIN || "https://api.x0bot.com";
export const callPictureName = (colour: CallColourName, what: CallPicture): string => `${colour}-${what}.webp`;
export const callPictures = (colour: CallColourName): Record<CallPicture, string> => (
  Object.fromEntries(["rest", ...CALL_LOOPS].map((w) => [w, `${base()}/faces/call/${callPictureName(colour, w as CallPicture)}?v=${CALL_V}`])) as Record<CallPicture, string>);

/** One call: whose pictures (a colour of Xobe's, or "own": the person's Wall bot), what stands at the top of the call, the backdrop's name and picture, and each loop's. */
export type CallLook = Record<CallPicture, string> & { who: CallColourName | "own"; name: string; room: BackdropName; back: string };
export interface OwnBot { handle: string; look: unknown }

/** How rarely a person's own Wall bot is the one on the call, once its pictures are there. */
export const OWN_CHANCE = 1 / 8;
const SEEN_MAX = 5_000;
const seen = new Map<string, Pick<CallLook, "who" | "room">>();

const from = <T>(list: readonly T[], random: () => number): T => list[Math.min(list.length - 1, Math.floor(random() * list.length))]!;

function draw(not: Pick<CallLook, "who" | "room"> | undefined, own: { skin: string; handle: string; pics: Record<CallPicture, string> } | null, random: () => number): CallLook {
  const mine = own && not?.who !== "own" && random() < OWN_CHANCE ? own : null;
  const colour = from(CALL_COLOUR_NAMES.filter((n) => n !== not?.who), random);
  const skin = mine?.skin ?? CALL_COLOURS[colour].skin;
  const rooms = suits(skin).filter((r) => r !== not?.room);
  // Every colour has rooms that suit it (tests); a new one that had none still gets a room, the one furthest from it.
  const room = rooms.length ? from(rooms, random) : [...BACKDROP_NAMES].sort((a, b) => apart(skin, BACKDROPS[b].ground) - apart(skin, BACKDROPS[a].ground))[0]!;
  return { ...(mine?.pics ?? callPictures(colour)), who: mine ? "own" : colour, name: mine ? `Xobe as @${mine.handle}` : "Xobe", room, back: backdropUrl(room, "tall") };
}

/**
 * Two calls for a screen that has just been opened: the one to show, and one for a second call made on the same screen.
 * `own`: the person's Wall bot, if they have made one. Its pictures for a call are asked for here, and are used when they are there.
 */
export function pickCall(userId: string, own?: OwnBot, random: () => number = Math.random): [CallLook, CallLook] {
  const pics = own ? callPortraitOf(own.look, userId || undefined) as Record<CallPicture, string> | null : null;
  const mine = own && pics ? { skin: colourHex(cleanLook(own.look)), handle: own.handle, pics } : null;
  const now = draw(seen.get(userId), mine, random);
  seen.delete(userId);
  seen.set(userId, { who: now.who, room: now.room });
  if (seen.size > SEEN_MAX) seen.delete(seen.keys().next().value!);
  return [now, draw(now, mine, random)];
}
