/**
 * BACKDROPS (docs/wall3d.md "Backdrops"): what a bot stands in front of, each a picture of its own, so any bot goes with any of them:
 * Xobe on a video call (experience/bots/callXobe.ts), a Wall bot on its page (experience/bots/screens/bots/wallParts.ts).
 *
 *   BACKDROPS                  every one: the scene it is (shared/bots/wall3d/backdrops.py), its colours, and `ground`, the one colour that
 *                              stands for it (what is seen round a bot's head, taken from its picture): behind a small face, behind the picture until it is there, and what suits() goes by
 *   suits(hex)                 the ones a bot of this colour is seen in front of: any whose ground is far enough from it
 *   backdropOf(look)           a Wall bot's own: one that suits its colour, always the same for the same look
 *   backdropUrl(name, shape)   its picture: "tall" for a call, "square", with a floor, for the Wall
 *
 * ADDING ONE: a line here, then `npx tsx scripts/backdrops.ts <name>`, and it is in every draw. A new kind of room is a function in
 * backdrops.py first. Never take a name out while a page drawn with it may still be open: its picture is asked for by name.
 */
import { createHash } from "node:crypto";
import { cleanLook, LOOK_KEYS, toyHex } from "./look.js";

export interface Backdrop { scene: "arch" | "curtain" | "halo" | "shelf" | "garden" | "window"; colours: readonly string[]; ground: string }
export const BACKDROPS = {
  "arch-sand": { scene: "arch", colours: ["#dcc3ab", "#c3a184"], ground: "#c5a183" },
  "arch-mist": { scene: "arch", colours: ["#a0bac5", "#869fab"], ground: "#89999a" },
  "arch-clay": { scene: "arch", colours: ["#cb9179", "#b37d66"], ground: "#b3745a" },
  "arch-sage": { scene: "arch", colours: ["#aec4b2", "#90a892"], ground: "#96a289" },
  "arch-lilac": { scene: "arch", colours: ["#c4bfdc", "#9f96b8"], ground: "#ac9eb0" },
  "arch-blush": { scene: "arch", colours: ["#dcbcc3", "#c09aa2"], ground: "#c59b98" },
  "curtain-linen": { scene: "curtain", colours: ["#eadcc4", "#c4a67f"], ground: "#d1ba9c" },
  "curtain-rose": { scene: "curtain", colours: ["#dfb3a7", "#b88a78"], ground: "#c69383" },
  "halo-sunset": { scene: "halo", colours: ["#cfc3ba", "#a8978b", "#ffe2a8", "#ffa06a", "#f0706e"], ground: "#e49578" },
  "halo-violet": { scene: "halo", colours: ["#c6c2d6", "#9c97b4", "#ffd9e4", "#e2a0dc", "#9a86e8"], ground: "#c098ce" },
  "shelf-oak": { scene: "shelf", colours: ["#8b9a8e", "#a98660", "#b98a5c"], ground: "#7c6854" },
  "shelf-blue": { scene: "shelf", colours: ["#6d8596", "#a58a6c", "#c7a57c"], ground: "#7a6858" },
  "garden-cream": { scene: "garden", colours: ["#e8dcc6", "#c9ae8a", "#4f7350", "#7f9a5c"], ground: "#ada081" },
  "window-evening": { scene: "window", colours: ["#d9c1ae", "#ab8566", "#8ea3c6", "#ffcfa3", "#a58ea8", "#6d6888"], ground: "#dac5b8" },
  "window-morning": { scene: "window", colours: ["#d5dcd6", "#b59e80", "#9cc3dc", "#fbeed6", "#9db6bd", "#64828a"], ground: "#d9d6cb" },
} as const satisfies Record<string, Backdrop>;
export type BackdropName = keyof typeof BACKDROPS;
export const BACKDROP_NAMES = Object.keys(BACKDROPS) as BackdropName[];
export type BackdropShape = "tall" | "square";

/** Part of every address, which is kept for good: put it up when the pictures are made again. */
const BACKDROP_V = 1;
export const backdropFile = (name: BackdropName, shape: BackdropShape): string => `${name}-${shape}.webp`;
export const backdropUrl = (name: BackdropName, shape: BackdropShape): string =>
  `${process.env.PUBLIC_ORIGIN || "https://api.x0bot.com"}/faces/backdrops/${backdropFile(name, shape)}?v=${BACKDROP_V}`;

/** A colour as the eye tells it from another (Oklab). */
function seen(hex: string): [number, number, number] {
  const [r, g, b] = [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }) as [number, number, number];
  const l = Math.cbrt(0.4122 * r + 0.5363 * g + 0.0815 * b), m = Math.cbrt(0.2119 * r + 0.6807 * g + 0.1074 * b), s = Math.cbrt(0.0883 * r + 0.2817 * g + 0.63 * b);
  return [0.2105 * l + 0.7936 * m - 0.0041 * s, 1.978 * l - 2.4286 * m + 0.4506 * s, 0.0259 * l + 0.7828 * m - 0.8087 * s];
}
export function apart(a: string, b: string): number {
  const x = seen(a), y = seen(b);
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}
/** Closer than this, a bot is hard to tell from what is behind it. */
export const APART_MIN = 0.17;
export const suits = (hex: string): BackdropName[] => BACKDROP_NAMES.filter((n) => apart(hex, BACKDROPS[n].ground) >= APART_MIN);
export function backdropOf(look: unknown): BackdropName {
  const l = cleanLook(look), from = suits(toyHex(l));
  const n = createHash("sha256").update(`room|${LOOK_KEYS.map((k) => l[k]).join("|")}`).digest().readUInt32BE(0);
  return (from.length ? from : BACKDROP_NAMES)[n % (from.length || BACKDROP_NAMES.length)]!;
}
export const groundOf = (look: unknown): string => BACKDROPS[backdropOf(look)].ground;
