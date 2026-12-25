/**
 * XOBE AS HE IS SEEN ON THE VIDEO CALL (docs/wall3d.md "Xobe on the call"): a soft toy photographed ahead of time, in eight colours, each in
 * front of a world that goes with it. Every picture is the whole scene, a loop for each thing he does; they are shipped with the server
 * (tulmi/faces/call, made by scripts/call3d.ts), so a phone needs nothing but its Image block.
 *
 *   CALL_COLOURS          the colours: his skin, his knobs, his shirt, its dots, and the five colours of the world behind him
 *   CALL_LOOPS            what he does, one loop each
 *   pickColours(user)     this call's colour and the next one's: at random, and never the one just seen
 *   callPictures(colour)  the address of each of its pictures
 */
export interface CallColour { skin: string; knob: string; shirt: string; dots: string; set: [string, string, string, string, string]; }
export const CALL_COLOURS = {
  coral: { skin: "#f5543d", knob: "#ffd070", shirt: "#fff3e2", dots: "#ee5c45", set: ["#bfe6f2", "#ffd9c2", "#fff3d6", "#ffb08f", "#ff9a7c"] },
  tangerine: { skin: "#ff7c14", knob: "#fff0b8", shirt: "#fffaf0", dots: "#ff8a2b", set: ["#7fd0fb", "#d8f1ff", "#fff6cf", "#7cc8f2", "#5db4ea"] },
  sunny: { skin: "#ffbc14", knob: "#ff7350", shirt: "#ffffff", dots: "#ffb21a", set: ["#ff9fbd", "#ffdcd2", "#fff4e0", "#ff9fb7", "#fb86a6"] },
  mint: { skin: "#22c58e", knob: "#ffd766", shirt: "#f6fff6", dots: "#2fbd90", set: ["#ffd58a", "#fff0c4", "#fffbec", "#ffc684", "#fbb069"] },
  sky: { skin: "#2a70ff", knob: "#ffe27a", shirt: "#fffdf5", dots: "#4a9ff8", set: ["#cdb8ff", "#ffd9e6", "#fff6dd", "#c9aff8", "#b698f3"] },
  grape: { skin: "#8450f5", knob: "#ffd766", shirt: "#fff8ff", dots: "#9465ee", set: ["#ff9ecb", "#ffe3bd", "#fff8d8", "#ffb1cf", "#fb98be"] },
  rose: { skin: "#ff5f9b", knob: "#fff0a0", shirt: "#fffafc", dots: "#ff76a8", set: ["#8edfd0", "#e3f8dc", "#fffce3", "#8fdcc3", "#6ecdb0"] },
  snow: { skin: "#f4eee9", knob: "#ff7d5c", shirt: "#ff8a6b", dots: "#fff3ea", set: ["#ff9272", "#ffcf9e", "#fff0cb", "#f98a78", "#ef7468"] },
} as const satisfies Record<string, CallColour>;
export type CallColourName = keyof typeof CALL_COLOURS;
export const CALL_COLOUR_NAMES = Object.keys(CALL_COLOURS) as CallColourName[];

export const CALL_LOOPS = ["hello", "listen", "think", "talk", "laugh", "sorry", "surprised"] as const;
export type CallLoop = (typeof CALL_LOOPS)[number];
/** The still one, under them all: what is seen for the moment a loop takes to be read. */
export type CallPicture = CallLoop | "rest";

/** Part of every address, which is kept for good: put it up when the pictures are made again. */
const CALL_V = 1;
const base = (): string => process.env.PUBLIC_ORIGIN || "https://api.x0bot.com";
export const callPictureName = (colour: CallColourName, what: CallPicture): string => `${colour}-${what}.webp`;
export const callPictures = (colour: CallColourName): Record<CallPicture, string> & { colour: CallColourName } => ({
  colour,
  ...(Object.fromEntries(["rest", ...CALL_LOOPS].map((w) => [w, `${base()}/faces/call/${callPictureName(colour, w as CallPicture)}?v=${CALL_V}`])) as Record<CallPicture, string>),
});

const SEEN_MAX = 5_000;
const seen = new Map<string, CallColourName>();
/** Two colours for a screen that has just been opened: the one to show, and the one for a second call made on the same screen. */
export function pickColours(userId: string, random: () => number = Math.random): [CallColourName, CallColourName] {
  const other = (not: CallColourName | undefined): CallColourName => {
    const from = CALL_COLOUR_NAMES.filter((n) => n !== not);
    return from[Math.min(from.length - 1, Math.floor(random() * from.length))]!;
  };
  const now = other(seen.get(userId));
  seen.delete(userId);
  seen.set(userId, now);
  if (seen.size > SEEN_MAX) seen.delete(seen.keys().next().value!);
  return [now, other(now)];
}
