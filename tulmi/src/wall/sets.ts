/**
 * THE LITTLE WORLDS THE WALL'S BOTS STAND IN (docs/wall3d.md): each a miniature set photographed once (shared/bots/wall3d/set.py),
 * shipped as tulmi/faces/wall/set-<name>.webp, and which of them flatters each colour a bot can be: never its own, so the bot is what is seen.
 */
import { cleanLook } from "./look.js";
import { shippedUrl } from "./portrait.js";

/** Raised when a set is photographed again. */
const SET_V = 1;
/** `colours`: sky, low sky, sun, far hill, near hill. `ground`: the plain colour behind a face, and behind the set until it is there. */
export const SETS = {
  peach: { colours: ["#bfe6f2", "#ffd9c2", "#fff3d6", "#ffb08f", "#ff9a7c"], ground: "#ffd3bd" },
  blue: { colours: ["#7fd0fb", "#d8f1ff", "#fff6cf", "#7cc8f2", "#5db4ea"], ground: "#c3e6fb" },
  pink: { colours: ["#ff9fbd", "#ffdcd2", "#fff4e0", "#ff9fb7", "#fb86a6"], ground: "#ffd0db" },
  butter: { colours: ["#ffd58a", "#fff0c4", "#fffbec", "#ffc684", "#fbb069"], ground: "#ffe6ae" },
  lilac: { colours: ["#cdb8ff", "#ffd9e6", "#fff6dd", "#c9aff8", "#b698f3"], ground: "#e3d6ff" },
  mint: { colours: ["#8edfd0", "#e3f8dc", "#fffce3", "#8fdcc3", "#6ecdb0"], ground: "#c6efe1" },
  coral: { colours: ["#ff9272", "#ffcf9e", "#fff0cb", "#f98a78", "#ef7468"], ground: "#ffc9ae" },
} as const satisfies Record<string, { colours: readonly string[]; ground: string }>;
export type SetName = keyof typeof SETS;

const ON: Record<string, SetName> = {
  moss: "pink", clay: "blue", ochre: "lilac", sea: "butter", pine: "peach", plum: "butter", sand: "mint", stone: "coral",
  coral: "blue", rose: "mint", teal: "pink", navy: "peach", lilac: "butter", mint: "lilac", olive: "coral", night: "pink",
};
export const setOf = (look: unknown): SetName => ON[cleanLook(look).colour] ?? "butter";
export const setUrl = (name: SetName): string => `${shippedUrl(`set-${name}.webp`)}?v=${SET_V}`;
export const groundOf = (look: unknown): string => SETS[setOf(look)].ground;
