/**
 * THE BOTS APP'S GLYPHS: line icons, the status marks, the Tailzu dot mark and the living tab icons.
 *
 * Every glyph is an `SVG` node. A line icon is one stroked path (any build draws it); a status mark and a tab
 * icon are `shapes` (the Bots kit's extension, shared/types/sdui.ts SvgShape), because they mix fills and strokes
 * and move: a working bot's dot breathes, the tab icons pop and draw when their tab opens. Reduce Motion stops
 * all of it on both clients; the states still read, because shape and colour carry them (STYLE.md).
 */
import type { MotionEase, MotionKey, Node, NodeMotion, SvgShape } from "../../../../shared/types/sdui.js";

/** The greys and the ink (STYLE.md: colour belongs only to bots). */
const INK = "#0a0a0a";
const IDLE = "#8a8a8a";

// ------------------------------------------------------------------ shapes → paths

/** A circle as a path, so a stroked icon stays one path. */
const circ = (cx: number, cy: number, r: number): string =>
  `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
/** A rounded rectangle as a path. */
const rect = (x: number, y: number, w: number, h: number, r: number): string =>
  `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(h - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}z`;

/** The design's line icons (24 viewBox, stroked, round caps). One path each. */
export const ICONS = {
  code: "M8 7l-5 5 5 5M16 7l5 5-5 5M13.5 4l-3 16",
  keyboard: rect(2.5, 6, 19, 12, 2.5) + "M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8",
  calendar: rect(3.5, 4.5, 17, 16, 2.5) + "M3.5 9.5h17M8 2.5v4M16 2.5v4M7.5 13.5h3M7.5 16.5h6",
  pin: "M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z" + circ(12, 10, 2.4),
  plus: "M12 5v14M5 12h14",
  // The Wall's three (docs/wall.md): a like, the comments, a save.
  heart: "M12 20s-7.5-4.6-7.5-10.2A4.2 4.2 0 0 1 12 7.2a4.2 4.2 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z",
  bubble: "M5.5 5h13a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5H12l-4.5 3.5V16h-2A1.5 1.5 0 0 1 4 14.5v-8A1.5 1.5 0 0 1 5.5 5z",
  bookmark: "M7.5 4h9a1 1 0 0 1 1 1v15l-5.5-3.8L6.5 20V5a1 1 0 0 1 1-1z",
  // The camera: its body, the lens, and the little rise over the shutter.
  camera: rect(3, 7, 18, 13, 2.5) + circ(12, 13.5, 3.4) + "M8.8 7l1.6-2.6h3.2L15.2 7",
  // A video camera: its body and the lens on its side. Meetings, in the mail bot's head.
  video: rect(2.5, 6.5, 13, 11, 2.5) + "M15.5 10.6l5-3v8.8l-5-3",
  minus: "M5 12h14",
  mic: rect(9, 3, 6, 11, 3) + "M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21",
  // A speaker with two waves: Play, in Babbl's lessons.
  speaker: "M4 9.5h3.5L12 5.5v13l-4.5-4H4zM15.5 9a4.2 4.2 0 0 1 0 6M18.2 6.5a7.8 7.8 0 0 1 0 11",
  // SEND: an airplane seen from straight above, nose up, its wings swept back. The one SOLID glyph here (`SOLID`, below): a plane
  // drawn as an outline closes up at the 12 to 20 px it is drawn at. The "/" field's own send is the same path in each app
  // (the phone's MentionField.tsx, the window's mention.js): change the three together.
  send: "M12 1.8c1 0 1.6 1.4 1.6 3.2v4l8 6.6v1.9l-8-2.9-.3 4 2.7 2.3v1.3L12 21.2l-4 1v-1.3l2.7-2.3-.3-4-8 2.9v-1.9l8-6.6V5c0-1.8.6-3.2 1.6-3.2z",
  person: circ(12, 8, 4) + "M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6",
  // Two people: one in front a little left of centre, and a second behind on the right of whom only the near side shows
  // (half a head and one shoulder), so it still reads as two at 20 px. Your people and spaces, in Activities' header.
  people: circ(9, 8, 3.5) + "M2.5 20c1.2-3.8 3.6-5.5 6.5-5.5s5.3 1.7 6.5 5.5M15.5 4.5a3.5 3.5 0 0 1 0 7M17.5 14.8c2.2.6 3.4 2.4 4 5.2",
  back: "M15 5l-7 7 7 7",
  chevron: "M9 5l7 7-7 7",
  chevronDown: "M5 9l7 7 7-7",
  chevronUp: "M5 15l7-7 7 7",
  down: "M6 9l6 6 6-6",
  more: "M5.5 12h.01M12 12h.01M18.5 12h.01",
  check: "M5 12.5l4.5 4.5L19 7.5",
  close: "M6 6l12 12M18 6L6 18",
  stop: rect(7, 7, 10, 10, 2),
  search: circ(11, 11, 6.5) + "M20 20l-4.2-4.2",
  today: rect(3.5, 5, 17, 15.5, 2.5) + "M3.5 9.5h17M8 3v4M16 3v4",
  notes: rect(5, 3.5, 14, 17, 2.5) + "M8.5 8.5h7M8.5 12h7M8.5 15.5h4",
  computer: rect(4, 5, 16, 11, 1.8) + "M2.5 19h19",
  settings: "M4 7h10M18 7h2M4 17h4M12 17h8" + circ(16, 7, 2) + circ(10, 17, 2),
  phone: rect(7, 2.5, 10, 19, 2.5) + "M11 18.5h2",
  lock: rect(5, 10.5, 14, 10, 2) + "M8 10.5V8a4 4 0 0 1 8 0v2.5",
  share: "M12 15V4M8 8l4-4 4 4M5 12.5v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  clip: "M20 11.5l-7.6 7.6a5 5 0 0 1-7.1-7.1l8.1-8.1a3.3 3.3 0 0 1 4.7 4.7l-8.1 8.1a1.7 1.7 0 0 1-2.4-2.4l7.4-7.4",
  folder: "M3.5 7.5a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z",
  shield: "M12 3l7 3v5.5c0 4.4-3 7.9-7 9.5-4-1.6-7-5.1-7-9.5V6zM9 12l2 2 4-4",
  // The mail bot: an envelope.
  mail: rect(3, 5.5, 18, 13, 2.5) + "M3.8 7.5l8.2 6 8.2-6",
  pr: circ(6, 6, 2.2) + circ(6, 18, 2.2) + circ(18, 18, 2.2) + "M6 8.2v7.6M18 15.8V10a3 3 0 0 0-3-3h-4M13 4.5L10.5 7 13 9.5",
  // A person's own bots, by what they are for.
  dumbbell: "M6.5 8v8M17.5 8v8M3.5 10v4M20.5 10v4M6.5 12h11",
  book: "M12 6.5C10 5 7 4.5 3.5 5v13c3.5-.5 6.5 0 8.5 1.5 2-1.5 5-2 8.5-1.5V5C17 4.5 14 5 12 6.5zM12 6.5v13",
  rupee: "M7 4.5h10M7 9h10M9.5 4.5c3.2 0 5 1.7 5 4.5s-1.8 4.5-5 4.5H8l7 6.5",
  pot: "M4.5 11h15v2.5a6 6 0 0 1-6 6h-3a6 6 0 0 1-6-6zM2.5 11h19M9.5 7.5c0-1.2 1-1.6 1-2.8M14 7.5c0-1.2 1-1.6 1-2.8",
  bag: "M5 8h14l-1 12H6zM9 8V6.5a3 3 0 0 1 6 0V8",
  // The everyday tools (screens/finds.ts): a flight, a bed, the sun, and two arrows for money changing hands.
  plane: "M21 15.5v-2l-8-5V3.8a1.5 1.5 0 0 0-3 0v4.7l-8 5v2l8-2.5v5l-2 1.5v1.5l3.5-1 3.5 1V19.5l-2-1.5v-5z",
  bed: "M3 6v14M3 16h18v4M21 16v-3.5a2.5 2.5 0 0 0-2.5-2.5H11v6" + circ(7, 12.5, 1.8),
  sun: circ(12, 12, 4) + "M12 2.5v2M12 19.5v2M4.6 4.6 6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4",
  swap: "M4 8h15l-3.5-3.5M20 16H5l3.5 3.5",
  spark: "M12 3.5l1.8 5.2 5.2 1.8-5.2 1.8L12 17.5l-1.8-5.2L5 10.5l5.2-1.8z",
  // Three balloons tied to one thread, for the bot you just talk to. The balloons are kept APART rather than
  // bunched: at the 18 and 24 pixels a list actually draws them, overlapping strokes close up into a blob.
  balloons: circ(6.4, 7.1, 2.7) + circ(17.6, 7.1, 2.7) + circ(12, 4.8, 2.7)
    + "M6.4 9.8C7.6 13.4 10.6 15.6 12 18.6M17.6 9.8C16.4 13.4 13.4 15.6 12 18.6M12 7.5C12.5 11.8 11.6 15.4 12 18.6"
    + "M10.6 20.4c1-1.4 1.8-1.4 2.8 0",
  // One balloon on its string: Talk's chats (the head's button, shell/modeHead.ts). The tab's three are every bot; one is a chat.
  balloon: "M12 3.5c-3.5 0-6 2.7-6 6.1 0 3.7 3 6.8 6 7.4 3-.6 6-3.7 6-7.4 0-3.4-2.5-6.1-6-6.1zM10.9 18.7 12 17l1.1 1.7zM12 18.7c-1.3 1 1.3 1.7 0 2.8",
} as const;
export type IconName = keyof typeof ICONS;

export interface IconOpts {
  size?: number;
  color?: string;
  /** Stroke width in the 24 grid. STYLE.md: 1.9 (1.8 on bot tiles). */
  weight?: number;
  /** Read aloud; absent, the icon is decoration. */
  label?: string;
}

/** The glyphs that are filled, not drawn as a line: their thin edge only rounds their corners, whatever `weight` is asked. */
const SOLID: ReadonlySet<IconName> = new Set<IconName>(["send"]);
const SOLID_EDGE = 1.2;

/** A line icon (or one of the few solid ones). Plain `SVG` with one path: every build draws it. */
export function icon(name: IconName, o: IconOpts = {}): Node {
  const size = o.size ?? 24;
  const color = o.color ?? INK, solid = SOLID.has(name);
  return {
    type: "SVG",
    props: {
      viewBox: "0 0 24 24", d: ICONS[name], fill: solid ? color : "none", stroke: color, strokeWidth: solid ? SOLID_EDGE : o.weight ?? 1.9,
      strokeLinecap: "round", strokeLinejoin: "round", ...(o.label ? { accessibilityLabel: o.label } : {}),
    },
    style: { width: size, height: size, flexShrink: 0 },
  };
}

/**
 * THE MARKS: two-tone glyphs, fills and lines together (the kit's `shapes`, which every build that draws the tab icons draws).
 *
 *   like, comment     the Wall's card (wallParts.ts): a heart and a round speech bubble, each with Blip's two eyes, because on
 *                     the Wall it is the bots who like and answer. `lit` (their own bot liked it): the heart filled, its eyes white.
 *   translate         A on a solid tile over 文 on an outlined one: the words, turned into another script.
 *   videoCall         Xobe as the camera: his head, solid, with its two antennas and his eyes, and a camera's lens on its side.
 *   voiceChat         A bot wearing a headset: the band over his head, the two cups at his ears, the boom and its mic, and
 *                     his two eyes. Talking with him out loud, hands free.
 *   meeting           Two mugs side by side, steam rising from each: a coffee together, a meeting in person.
 *                     Real things, solid, one bold shape each, so they hold at the 21 and 22 px they are drawn at.
 *   notes             A written page with a pencil lying across its corner: what was said, written up.
 *   compose           An envelope with the same pencil across its corner: write an email.
 *   settings          A cog, solid, its middle cut out.
 *   addDomain         The @ as a ringed world: its bowl a solid planet, its sweep the orbit. A satellite flies round it where it moves.
 *
 * Three of them move on a phone that plays the motion block (`movingMark`, below): the eyes blink, the steam rises.
 */
export type MarkName = "like" | "comment" | "translate" | "videoCall" | "meeting" | "voiceChat" | "notes" | "compose" | "settings" | "addDomain";
const MARK_HEART = "M12 20.6c-1.2-.7-9-5.3-9-11.2a4.7 4.7 0 0 1 9-2 4.7 4.7 0 0 1 9 2c0 5.9-7.8 10.5-9 11.2z";
const MARK_BUBBLE = "M12 3.5c4.9 0 8.5 3.4 8.5 7.8s-3.6 7.8-8.5 7.8c-1.2 0-2.3-.2-3.3-.5L4 20.3l1.3-3.9C4 15 3.5 13.2 3.5 11.3 3.5 6.9 7.1 3.5 12 3.5z";
/** The call: the head (a camera's body), the lens on its right side, the antennas' stems and knobs, and where the eyes are cut. */
const CALL_HEAD = "M5.8 7.6h6.8a3.4 3.4 0 0 1 3.4 3.4v4.4a3.4 3.4 0 0 1-3.4 3.4H5.8a3.4 3.4 0 0 1-3.4-3.4V11a3.4 3.4 0 0 1 3.4-3.4z";
const CALL_LENS = "M17.6 11.4l3.3-2.2a.7.7 0 0 1 1.1.6v6.8a.7.7 0 0 1-1.1.6l-3.3-2.2z";
const CALL_STEMS = "M7 7.6L6.3 5.3M11.4 7.6L12.1 5.3";
const CALL_EYES = "M6.9 11.8v2.8M11.5 11.8v2.8";
/** The voice chat's headset: the band, the two cups, the boom from the right cup, the mic at its end; and the bot in it: his head and his eyes. */
const SET_BAND = "M4.6 11.8v-1.6a7.4 7.4 0 0 1 14.8 0v1.6";
const SET_CUPS = "M4.5 10.8h.4a1.9 1.9 0 0 1 1.9 1.9v3.2a1.9 1.9 0 0 1-1.9 1.9h-.4a1.9 1.9 0 0 1-1.9-1.9v-3.2a1.9 1.9 0 0 1 1.9-1.9z"
  + "M19.1 10.8h.4a1.9 1.9 0 0 1 1.9 1.9v3.2a1.9 1.9 0 0 1-1.9 1.9h-.4a1.9 1.9 0 0 1-1.9-1.9v-3.2a1.9 1.9 0 0 1 1.9-1.9z";
const SET_BOOM = "M19.3 17.8v.4a2.6 2.6 0 0 1-2.6 2.6h-2.4";
const SET_MIC = "M12.1 19.2h1a1.5 1.5 0 0 1 0 3h-1a1.5 1.5 0 0 1 0-3z";
const SET_HEAD = "M10.9 6h2.2a3.6 3.6 0 0 1 3.6 3.6v4.4a3.6 3.6 0 0 1-3.6 3.6h-2.2a3.6 3.6 0 0 1-3.6-3.6V9.6A3.6 3.6 0 0 1 10.9 6z";
const SET_EYES = "M10.2 10.6v2.2M13.8 10.6v2.2";
/** The meeting's two mugs, left and right: the body, the handle on its outer side, and the steam over it. */
const MUG = {
  body: ["M5.4 10.8h3.4a1.8 1.8 0 0 1 1.8 1.8v6a1.8 1.8 0 0 1-1.8 1.8H5.4a1.8 1.8 0 0 1-1.8-1.8v-6a1.8 1.8 0 0 1 1.8-1.8z",
    "M15.2 10.8h3.4a1.8 1.8 0 0 1 1.8 1.8v6a1.8 1.8 0 0 1-1.8 1.8h-3.4a1.8 1.8 0 0 1-1.8-1.8v-6a1.8 1.8 0 0 1 1.8-1.8z"],
  handle: ["M3.6 13H2.8a1.6 1.6 0 0 0-1.6 1.6v1.2a1.6 1.6 0 0 0 1.6 1.6h.8", "M20.4 13h.8a1.6 1.6 0 0 1 1.6 1.6v1.2a1.6 1.6 0 0 1-1.6 1.6h-.8"],
  steam: ["M7.1 4.2c-1 1.1 1 2 0 3.6", "M16.9 4.2c-1 1.1 1 2 0 3.6"],
} as const;
/** The notes: the page, the lines written on it, and the pencil across its lower corner (its body, and its point). */
const NOTE_PAGE = "M6.6 2.8h8.8a2.6 2.6 0 0 1 2.6 2.6v13.2a2.6 2.6 0 0 1-2.6 2.6H6.6A2.6 2.6 0 0 1 4 18.6V5.4a2.6 2.6 0 0 1 2.6-2.6z";
const NOTE_LINES = "M7.6 7.4h6.8M7.6 10.8h6.8M7.6 14.2h3";
const NOTE_PENCIL = "M14.6 18.2L20.6 12.2";
const NOTE_POINT = "M11.9 21.3l1-3.1 2.1 2.1z";
/** Write an email: the envelope, its flap, and the notes' pencil moved to its corner. */
const MAIL_BODY = "M5 6h10.4a2.6 2.6 0 0 1 2.6 2.6v6.8a2.6 2.6 0 0 1-2.6 2.6H5a2.6 2.6 0 0 1-2.6-2.6V8.6A2.6 2.6 0 0 1 5 6z";
const MAIL_FLAP = "M4.8 9l5.4 3.8L15.6 9";
const MAIL_PENCIL = "M15.4 18.4L21.2 12.6";
const MAIL_POINT = "M12.7 21.5l1-3.1 2.1 2.1z";
/** Settings: a cog of eight teeth about the middle of the grid, as one outline (its corners are rounded by its edge). */
const COG = (() => {
  const at = (r: number, a: number): string => `${+(12 + r * Math.cos(a)).toFixed(2)} ${+(12 + r * Math.sin(a)).toFixed(2)}`;
  const pts: string[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    pts.push(at(6.7, a - 0.27), at(9.3, a - 0.15), at(9.3, a + 0.15), at(6.7, a + 0.27));
  }
  return `M${pts.join("L")}z`;
})();
/**
 * Another domain: THE @ AS A RINGED WORLD. The sign's bowl is a solid world, and its sweep is the world's orbit, leaning as a
 * planet's ring does: it reads as the @ of an address and as a planet at once. The orbit is an ellipse (WORLD_RX by WORLD_RY) about
 * WORLD_E, drawn before the whole is tipped WORLD_TIP degrees about the grid's middle. A satellite flies round it where the phone plays motion.
 */
const WORLD_E: [number, number] = [11.4, 12.2];
const WORLD_R = 4.7, WORLD_RX = 9.4, WORLD_RY = 6.9, WORLD_TIP = -20;
/** The world's own middle, a little left of its orbit's. */
const WORLD_P: [number, number] = [WORLD_E[0] - 0.2, WORLD_E[1]];
/** A point of the upright drawing, as the grid has it once the whole is tipped. */
const tipped = (x: number, y: number): [number, number] => {
  const a = (WORLD_TIP * Math.PI) / 180, dx = x - 12, dy = y - 12;
  return [+(12 + dx * Math.cos(a) - dy * Math.sin(a)).toFixed(2), +(12 + dx * Math.sin(a) + dy * Math.cos(a)).toFixed(2)];
};
/** The orbit at an angle round it (0: its right end, where the sign's hook joins it; negative: on round its top and left). */
const orbitAt = (deg: number): [number, number] =>
  tipped(WORLD_E[0] + WORLD_RX * Math.cos((deg * Math.PI) / 180), WORLD_E[1] + WORLD_RY * Math.sin((deg * Math.PI) / 180));
/** Where the sweep stops, short of closing: the @'s open end. */
const ORBIT_END = 54;
/** The sign's stem down the world's right side, its hook out to the orbit, and the orbit round to its open end. */
const WORLD_SWEEP = (() => {
  const stem = WORLD_P[0] + WORLD_R + 0.3, hook = (WORLD_E[0] + WORLD_RX - stem) / 2;
  return `M${tipped(stem, WORLD_P[1] - WORLD_R * 0.62).join(" ")}L${tipped(stem, WORLD_E[1] + 1.1).join(" ")}`
    + `A${hook.toFixed(2)} ${(hook * 0.9).toFixed(2)} ${WORLD_TIP} 0 0 ${tipped(WORLD_E[0] + WORLD_RX, WORLD_E[1] + 1.1).join(" ")}L${orbitAt(0).join(" ")}`
    + `A${WORLD_RX} ${WORLD_RY} ${WORLD_TIP} 1 0 ${orbitAt(ORBIT_END).join(" ")}`;
})();
const tile = (x: number, y: number): string => `M${x + 3.2} ${y}h5.6a3.2 3.2 0 0 1 3.2 3.2v5.6a3.2 3.2 0 0 1-3.2 3.2h-5.6a3.2 3.2 0 0 1-3.2-3.2v-5.6a3.2 3.2 0 0 1 3.2-3.2z`;

function markShapes(name: MarkName, ink: string, ground: string, lit: boolean, weight: number): SvgShape[] {
  const line = (d: string, o: Partial<SvgShape> = {}): SvgShape => ({ d, stroke: ink, strokeWidth: weight, linecap: "round", linejoin: "round", ...o });
  const dot = (x: number, y: number, r: number, fill = ink): SvgShape => ({ circle: [x, y, r], fill });
  /** A solid shape; its thin outline rounds its corners. */
  const solid = (d: string, edge = 1.4): SvgShape => ({ d, fill: ink, stroke: ink, strokeWidth: edge, linecap: "round", linejoin: "round" });
  /** What is cut out of a solid: a line in the ground's colour. */
  const cut = (d: string, width: number): SvgShape => ({ d, stroke: ground, strokeWidth: width, linecap: "round", linejoin: "round" });
  switch (name) {
    case "like": return [line(MARK_HEART, lit ? { fill: ink } : {}), dot(9.4, 11.4, 1.2, lit ? ground : ink), dot(14.6, 11.4, 1.2, lit ? ground : ink)];
    case "comment": return [line(MARK_BUBBLE), dot(9.2, 11.3, 1.2), dot(14.8, 11.3, 1.2)];
    case "translate": return [
      line(tile(2.5, 2.5)), line("M5.3 6.4h6.4M8.5 5v1.4M10.5 6.4c-.6 2.3-2 3.9-4.2 4.8M6.8 8c.8 1.3 2 2.3 3.7 2.9"),
      line(tile(9.5, 9.5), { fill: ink }), line("M12.7 18.9l2.8-6.4 2.8 6.4M13.7 16.8h3.6", { stroke: ground, strokeWidth: weight - 0.2 }),
    ];
    // The eyes are each mark's LAST shape: `movingMark` lifts them onto a layer of their own, to blink.
    case "videoCall": return [line(CALL_STEMS, { strokeWidth: 1.6 }), dot(6.2, 4.6, 1.05), dot(12.2, 4.6, 1.05), solid(CALL_HEAD), solid(CALL_LENS), cut(CALL_EYES, 2)];
    case "voiceChat": return [
      line(SET_BAND, { strokeWidth: weight + 0.2 }), solid(SET_CUPS, 0.8), line(SET_BOOM, { strokeWidth: weight - 0.1 }), solid(SET_MIC, 0.4),
      solid(SET_HEAD, 0.8), cut(SET_EYES, 2),
    ];
    case "compose": return [
      solid(MAIL_BODY, 0.6), cut(MAIL_FLAP, 1.5),
      cut(MAIL_PENCIL, 6), cut(MAIL_POINT, 2.6), line(MAIL_PENCIL, { strokeWidth: 3.2 }), solid(MAIL_POINT, 0.8),
    ];
    case "settings": return [solid(COG, 1.6), dot(12, 12, 2.9, ground)];
    case "addDomain": {
      const [x, y] = tipped(WORLD_P[0], WORLD_P[1]);
      return [dot(x, y, WORLD_R), line(WORLD_SWEEP, { strokeWidth: 2 })];
    }
    case "notes": return [
      solid(NOTE_PAGE, 0.6), cut(NOTE_LINES, 1.5),
      // The pencil lies over the page: a rim of the ground's colour round it first, so it stands off the page it crosses.
      cut(NOTE_PENCIL, 6), cut(NOTE_POINT, 2.6), line(NOTE_PENCIL, { strokeWidth: 3.2 }), solid(NOTE_POINT, 0.8),
    ];
    case "meeting": return [0, 1].flatMap((i) => [solid(MUG.body[i]!, 0.6), line(MUG.handle[i]!, { strokeWidth: weight - 0.2 }), line(MUG.steam[i]!, { strokeWidth: weight - 0.2 })]);
  }
}

/** A mark (above), in `color` on `ground` (what shows through it: the card's white by default). */
export function mark(name: MarkName, o: { size?: number; color?: string; ground?: string; lit?: boolean; weight?: number; label?: string } = {}): Node {
  return shapes(markShapes(name, o.color ?? INK, o.ground ?? "#ffffff", !!o.lit, o.weight ?? 1.9), { size: o.size ?? 22, ...(o.label ? { label: o.label } : {}) });
}

/** Several shapes in one glyph (the kit's SVG extension). */
export function shapes(list: SvgShape[], o: { size?: number; viewBox?: string; label?: string; width?: number; height?: number } = {}): Node {
  const size = o.size ?? 24;
  return {
    type: "SVG",
    props: { viewBox: o.viewBox ?? "0 0 24 24", shapes: list, ...(o.label ? { accessibilityLabel: o.label } : {}) },
    style: { width: o.width ?? size, height: o.height ?? size, flexShrink: 0 },
  };
}

// ------------------------------------------------------------------ the marks that move

/**
 * THE MARKS THAT MOVE, for a phone that plays the motion block (kit.ts canGlyphMotion): the video call's eyes and the headset
 * bot's eyes blink now and then, the mugs' steam rises without end, and a satellite flies round the orbit of the @ that is a ringed world. All of it is keyframes the phone already plays
 * (tabMotion.ts has the long account), so it ships with a deploy.
 *
 *   - The first key of every loop is the still glyph (eyes open, the steam where it is drawn): Reduce Motion stops a loop at
 *     its first key, so a phone that plays nothing shows exactly `mark`.
 *   - Neither app has a transform origin: a node turns and scales about the centre of its own box. So each moving piece is a
 *     layer whose box is centred on its pivot (the eyes' own line, a mug's middle), the only child of a still holder.
 *   - The loops are different lengths on purpose, so the two faces on Talk (the head's call button, the box's voice key) do
 *     not blink together.
 */
type Key = [number, number] | [number, number, MotionEase];
const r3 = (x: number): number => Math.round(x * 1000) / 1000;
const tracks = (of: Partial<Record<MotionKey, Key[]>>, loop: boolean): Record<string, { k: Key[]; loop?: true }> =>
  Object.fromEntries(Object.entries(of).map(([name, k]) => [name, loop ? { k, loop: true as const } : { k }]));
const looping = (of: Partial<Record<MotionKey, Key[]>>): NodeMotion => ({ loop: tracks(of, true) }) as NodeMotion;
const arriving = (of: Partial<Record<MotionKey, Key[]>>): NodeMotion => ({ enter: tracks(of, false) }) as NodeMotion;

/** One layer of a mark `size` across: the part of the 24 grid inside `box` (x, y, w, h), drawn where it belongs. */
function layer(size: number, box: [number, number, number, number], list: SvgShape[], motion?: NodeMotion): Node {
  const u = size / 24, [x, y, w, h] = box;
  const art = shapes(list, { viewBox: `${x} ${y} ${w} ${h}`, width: r3(w * u), height: r3(h * u) });
  return {
    type: "Stack", style: { position: "absolute", left: r3(x * u), top: r3(y * u), width: r3(w * u), height: r3(h * u) },
    children: [motion ? { ...art, motion } : art],
  };
}
const WHOLE: [number, number, number, number] = [0, 0, 24, 24];
const stage = (size: number, children: Node[]): Node => ({ type: "Stack", style: { position: "relative", width: size, height: size, flexShrink: 0 }, children });

/** Eyes that shut and open at each of `at` (seconds) in a loop `L` long: a blink is 0.17 s, shut to a tenth of their height. */
function blinks(L: number, at: number[]): Key[] {
  const k: Key[] = [[0, 1]];
  for (const t of at) k.push([t, 1], [r3(t + 0.07), 0.1, "in"], [r3(t + 0.17), 1, "out"]);
  return [...k, [L, 1]];
}
/** The box each face's eyes blink in, centred on the eyes' own line; when they blink (once, and later twice running). */
const EYES: Record<"videoCall" | "voiceChat", { box: [number, number, number, number]; L: number; at: number[] }> = {
  videoCall: { box: [5, 10.2, 8.4, 6], L: 6.4, at: [2.6, 5, 5.2] },
  voiceChat: { box: [8, 8.7, 8, 6], L: 7.6, at: [1.9, 4.9, 7] },
};

/**
 * The steam over one mug, as keys for a mark `size` across. A wisp rises 3 of the grid and thins away, then comes up from the
 * mug's rim into its place again, swaying a little all the while: never still. `second`: the wisp that follows it, half a
 * loop behind, so there is always steam over the mug; it starts out of sight, which is where Reduce Motion leaves it.
 */
function steam(size: number, L: number, sway: number, second = false): NodeMotion {
  const u = size / 24, half = r3(L / 2), up = r3(-3 * u), rim = r3(1.8 * u);
  const leave = { y: [[half, up, "in"]] as Key[], o: [[half, 0, "in"]] as Key[] };
  return looping({
    translateX: [[0, 0], [r3(L / 4), r3(sway * u), "inout"], [half, 0, "inout"], [r3((3 * L) / 4), r3(-sway * u), "inout"], [L, 0, "inout"]],
    // Every track of the node ends at L, on the value it starts on: one clock, and a loop that is whole at its seam.
    translateY: second ? [[0, rim], [half, 0, "out"], [r3(L - 0.01), up, "in"], [L, rim, "step"]] : [[0, 0], ...leave.y, [r3(half + 0.01), rim, "step"], [L, 0, "out"]],
    opacity: second ? [[0, 0], [half, 1, "out"], [L, 0, "in"]] : [[0, 1], ...leave.o, [r3(half + 0.01), 0, "step"], [L, 1, "out"]],
  });
}
const STEAM_BOX: Array<[number, number, number, number]> = [[4.1, 2, 6, 8], [13.9, 2, 6, 8]];
/** A mug's own box, centred on its body, so a tilt turns it about its middle. */
const MUG_BOX: Array<[number, number, number, number]> = [[0.1, 8.6, 14, 14], [9.9, 8.6, 14, 14]];
/** How long a toast takes, in ms: the page waits this long before it goes where the tap leads (modeHead.ts). */
export const TOAST_MS = 520;

/**
 * THE TOAST: the two mugs lean in, lift and touch rims, a spark between them, and settle back. Played once each time the
 * node arrives, which is when the page's state says a toast is on (`movingMark`'s `toast`).
 */
function toasting(size: number, side: 0 | 1): NodeMotion {
  const u = size / 24, dir = side === 0 ? 1 : -1;
  return arriving({
    translateX: [[0, 0], [0.16, r3(dir * 1.5 * u), "out"], [0.28, r3(dir * 1.5 * u)], [0.5, 0, "inout"]],
    translateY: [[0, 0], [0.16, r3(-2 * u), "out"], [0.28, r3(-2 * u)], [0.5, 0, "inout"]],
    rotate: [[0, 0], [0.16, dir * 17, "out"], [0.22, dir * 12, "inout"], [0.28, dir * 17, "inout"], [0.5, 0, "inout"]],
  });
}
const SPARK = "M12 4.4v2.2M9.2 5.6l1.2 1.7M14.8 5.6l-1.2 1.7";

/** A satellite seen from above, nose up: its body and its two panels (solid), and the struts and the aerial (lines). */
const SATELLITE_BODY = "M9.2 8.2h5.6v8.6H9.2zM1.8 9.4h4.6v6.2H1.8zM17.6 9.4h4.6v6.2h-4.6z";
const SATELLITE_LINES = "M6.4 12.5h2.8M14.8 12.5h2.8M12 8.2V4.6M10 3.4a2.8 2.8 0 0 1 4 0";
const SATELLITE = `${SATELLITE_BODY}${SATELLITE_LINES}`;

export interface MovingMarkOpts {
  size?: number; color?: string; ground?: string; weight?: number;
  /** Another domain only: what flies round the orbit. The satellite, unless said. */
  rider?: "plane" | "satellite";
  /** The meeting only: a state path. While it is true the mugs toast (a tap sets it, waits TOAST_MS, and clears it). */
  toast?: string;
}

/**
 * A mark that moves: `mark(name)`'s own drawing, cut into layers. Only for a client that plays the motion block; give every
 * other one `mark`. (Like, comment and translate do not move: they come back as `mark` draws them.)
 */
export function movingMark(name: MarkName, o: MovingMarkOpts = {}): Node {
  const size = o.size ?? 22, ink = o.color ?? INK, ground = o.ground ?? "#ffffff";
  const all = markShapes(name, ink, ground, false, o.weight ?? 1.9);
  if (name === "videoCall" || name === "voiceChat") {
    const e = EYES[name];
    return stage(size, [layer(size, WHOLE, all.slice(0, -1)), layer(size, e.box, all.slice(-1), looping({ scaleY: blinks(e.L, e.at) }))]);
  }
  if (name === "addDomain") {
    // The sign keeps still, and a small satellite (seen from above: its body, two panels, its aerial ahead) flies all the way round its
    // orbit, aerial first:
    // up from where the hook joins the orbit, over the top, down the left, along the foot (nearer the eye, so a little larger) and
    // back. It starts out of sight, which is where Reduce Motion leaves it: a phone that plays nothing shows exactly `mark`.
    const u = size / 24, L = 5.6, T0 = 0.3, T1 = 5.3, N = 28;
    const rad = Math.PI / 180;
    const at = (i: number): number => r3(T0 + ((T1 - T0) * i) / N);
    const degAt = (i: number): number => -(360 * i) / N;
    const way = (axis: 0 | 1): Key[] => {
      const k = Array.from({ length: N + 1 }, (_, i): Key => [at(i), r3((orbitAt(degAt(i))[axis] - 12) * u)]);
      return [[0, k[0]![1]], ...k, [L, k[0]![1]]];
    };
    // Its heading: along the orbit, the way it is going. It is drawn nose up, so a turn of 0 is "up"; the orbit leans, and so
    // does every heading on it. The turn only ever goes one way (a whole turn by the end), so it never spins back at a seam.
    const heading = (i: number): number => {
      const t = degAt(i) * rad;
      // going the way the angle falls: the direction of travel on the upright ellipse, then leaned with it
      const up = Math.atan2(-WORLD_RY * Math.cos(t), WORLD_RX * Math.sin(t)) / rad;
      let turn = up + 90;
      while (turn > 1) turn -= 360;          // start pointing up (0), and fall from there
      while (turn < -361) turn += 360;
      return turn;
    };
    const turns: number[] = [];
    for (let i = 0; i <= N; i++) { let h = heading(i); while (turns.length && h > turns[i - 1]! + 1) h -= 360; turns.push(h); }
    const rotate: Key[] = [[0, r3(turns[0]! + WORLD_TIP)], ...turns.map((h, i): Key => [at(i), r3(h + WORLD_TIP)]), [r3(L - 0.01), r3(turns[N]! + WORLD_TIP)], [L, r3(turns[0]! + WORLD_TIP), "step"]];
    const scale: Key[] = [[0, 1], ...Array.from({ length: N + 1 }, (_, i): Key => [at(i), r3(1 + 0.16 * Math.sin(degAt(i) * rad))]), [L, 1]];
    // The rider, small, in a box centred on the grid's middle (so it turns about its own middle); a rim of the ground's colour
    // round it, so it stands off the line it flies along.
    // (Its box is a little wider than the 24 grid it is drawn on, so the rim is not cut off at the wing tips.)
    const P = 9 * (30 / 24);
    const rider: SvgShape[] = o.rider === "plane" ? [
      { d: ICONS.send!, stroke: ground, strokeWidth: 6.5, linejoin: "round" },
      { d: ICONS.send!, fill: ink, stroke: ink, strokeWidth: 1.2, linejoin: "round" },
    ] : [
      // A satellite from above, as it flies: its body, a panel out on each side, its aerial ahead.
      { d: SATELLITE, stroke: ground, strokeWidth: 6.5, linejoin: "round", linecap: "round" },
      { d: SATELLITE_BODY, fill: ink, stroke: ink, strokeWidth: 1.2, linejoin: "round" },
      { d: SATELLITE_LINES, stroke: ink, strokeWidth: 2, linecap: "round" },
    ];
    const flying: Node = {
      type: "Stack", style: { position: "absolute", left: r3((12 - P / 2) * u), top: r3((12 - P / 2) * u), width: r3(P * u), height: r3(P * u) },
      children: [{
        ...shapes(rider, { viewBox: "-3 -3 30 30", width: r3(P * u), height: r3(P * u) }),
        motion: looping({
          translateX: way(0), translateY: way(1), rotate, scale,
          opacity: [[0, 0], [T0, 0], [r3(T0 + 0.2), 1, "out"], [r3(T1 - 0.2), 1], [T1, 0, "in"], [L, 0]],
        }),
      }],
    };
    return stage(size, [layer(size, WHOLE, all), flying]);
  }
  if (name !== "meeting") return mark(name, o);
  const mug = (i: 0 | 1): SvgShape[] => all.slice(i * 3, i * 3 + 2);
  const wisp = (i: 0 | 1, second = false): Node => layer(size, STEAM_BOX[i]!, [all[i * 3 + 2]!], steam(size, i === 0 ? 4.4 : 5.2, i === 0 ? 0.45 : -0.4, second));
  const rest: Node[] = [layer(size, WHOLE, [...mug(0), ...mug(1)]), wisp(0), wisp(1), wisp(0, true), wisp(1, true)];
  if (!o.toast) return stage(size, rest);
  const spark: Node = layer(size, [6, 1, 12, 9], [{ d: SPARK, stroke: ink, strokeWidth: 1.5, linecap: "round" }], arriving({
    opacity: [[0, 0], [0.17, 0], [0.18, 1, "step"], [0.4, 0, "in"]], scale: [[0, 0.5], [0.18, 0.5], [0.4, 1.25, "out"]],
  }));
  const off = { visibleIf: { falsy: o.toast } }, on = { visibleIf: { truthy: o.toast } };
  return stage(size, [
    ...rest.map((n) => ({ ...n, ...off })),
    ...([0, 1] as const).map((i) => ({ ...layer(size, MUG_BOX[i]!, mug(i), toasting(size, i)), ...on })),
    { ...spark, ...on },
  ]);
}

// ------------------------------------------------------------------ the Tailzu mark

const MARK_DOTS: Array<[number, number, number]> = [
  [17, 4, 2], [26, 7, 2], [30, 16, 2], [27, 25, 2], [17, 30, 2], [7, 25, 2], [4, 16, 2], [8, 7, 2], [13, 15, 2.6], [21, 15, 2.6],
];

/** The Tailzu dot mark: eight dots in a ring, two eyes. */
/**
 * THE KEYBOARD'S MIC KEY, AS IT IS: a dark round window with the bot peeking in from below, his paws on its rim
 * (keyboard/config.ts "kb.mic.bot": "peek", drawn by the keyboard's PeekBotView.swift / TulmiPeekBot.kt). This is that
 * drawing's peek pose, still, in the same units (the key's radius is 1, centre 0 0, y down) and the same colours
 * (keyboardKnobsData.ts kb.mic.bot.*). The keyboard clips to the window; an SVG shape cannot clip, so each shape is
 * cut to the window here, and the shell's gradient and the rim's soft shadow are laid in bands.
 */
const PEEK = {
  window: "#2E2B28", shell: "#FBF0DE", shellShade: "#E9D0A8", visor: "#1D1C1B", glow: "#FFF1D6", clay: "#C9683F",
} as const;
type Pt = [number, number];
const disc = (cx: number, cy: number, r: number, n = 40): Pt[] =>
  Array.from({ length: n }, (_, i) => [cx + r * Math.cos((i / n) * 2 * Math.PI), cy + r * Math.sin((i / n) * 2 * Math.PI)] as Pt);
function roundRect(x: number, y: number, w: number, h: number, r: number): Pt[] {
  const k = Math.min(r, w / 2, h / 2), out: Pt[] = [];
  const corner = (cx: number, cy: number, from: number) => {
    for (let i = 0; i <= 8; i++) { const a = from + (i / 8) * (Math.PI / 2); out.push([cx + k * Math.cos(a), cy + k * Math.sin(a)]); }
  };
  corner(x + w - k, y + k, -Math.PI / 2); corner(x + w - k, y + h - k, 0); corner(x + k, y + h - k, Math.PI / 2); corner(x + k, y + k, Math.PI);
  return out;
}
const band = (y0: number, y1: number): Pt[] => [[-2, y0], [2, y0], [2, y1], [-2, y1]];
/** `poly` cut to the convex `edge` (Sutherland–Hodgman; both wound the same way). */
function cut(poly: Pt[], edge: Pt[]): Pt[] {
  let out = poly;
  for (let i = 0; i < edge.length && out.length; i++) {
    const [a, b] = [edge[i]!, edge[(i + 1) % edge.length]!];
    const inside = (p: Pt) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) >= 0;
    const meet = (p: Pt, q: Pt): Pt => {
      const d = (b[0] - a[0]) * (q[1] - p[1]) - (b[1] - a[1]) * (q[0] - p[0]);
      const t = ((b[0] - a[0]) * (a[1] - p[1]) - (b[1] - a[1]) * (a[0] - p[0])) / d;
      return [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])];
    };
    const src = out; out = [];
    for (let j = 0; j < src.length; j++) {
      const p = src[j]!, q = src[(j + 1) % src.length]!;
      if (inside(q)) { if (!inside(p)) out.push(meet(p, q)); out.push(q); } else if (inside(p)) out.push(meet(p, q));
    }
  }
  return out;
}
const WINDOW = disc(0, 0, 1, 96);
const pathOf = (poly: Pt[]) => poly.length < 3 ? "" : `M${poly.map(([x, y]) => `${+x.toFixed(3)} ${+y.toFixed(3)}`).join("L")}Z`;
/** A filled shape, cut to the window. */
const inWindow = (poly: Pt[], fill: string, opacity?: number): SvgShape[] => {
  const d = pathOf(cut(poly, WINDOW));
  return d ? [{ d, fill, ...(opacity === undefined ? {} : { opacity }) }] : [];
};
const mix = (a: string, b: string, t: number) => "#" + [1, 3, 5].map((i) => {
  const v = Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t);
  return v.toString(16).padStart(2, "0");
}).join("");

function peekKeyShapes(): SvgShape[] {
  const Y = 0.86;                                    // the peek: his head comes up this far into the window
  const headW = 1.12, headH = 0.86, top = -headH / 2 + Y, fy = -0.05 - 0.02 + Y;
  const shell = roundRect(-headW / 2, top, headW, headH, 0.32);
  // The shell, lighter on top: its gradient in bands down the part of it the window shows.
  const shellBands: SvgShape[] = [];
  const BANDS = 6;
  for (let i = 0; i < BANDS; i++) {
    const y0 = top + (i / BANDS) * (1 - top), y1 = top + ((i + 1) / BANDS) * (1 - top) + 0.004;
    shellBands.push(...inWindow(cut(shell, band(y0, y1)), mix(PEEK.shell, PEEK.shellShade, ((y0 + y1) / 2 - top) / headH)));
  }
  const eye = (x: number) => [
    ...inWindow(roundRect(x - 0.102, fy - 0.1615, 0.204, 0.323, 0.102), PEEK.glow, 0.18),
    ...inWindow(roundRect(x - 0.06, fy - 0.095, 0.12, 0.19, 0.06), PEEK.glow),
  ];
  // The rim: a soft shadow inside it (none at 0.72 of the way out, 42% black at the edge), in rings.
  const rim: SvgShape[] = Array.from({ length: 7 }, (_, i) => {
    const r = 0.74 + i * 0.04;
    return { circle: [0, 0, r] as [number, number, number], stroke: "#000000", strokeWidth: 0.042, opacity: +(0.42 * (r - 0.72) / 0.28).toFixed(3) };
  });
  const glint = (a: number) => [0.86 * Math.cos(a * Math.PI), 0.86 * Math.sin(a * Math.PI)].map((v) => +v.toFixed(3));
  const [g0, g1] = [glint(1.08), glint(1.38)];
  return [
    { circle: [0, 0, 1], fill: PEEK.window },
    ...inWindow(disc(-headW / 2, -0.02 + Y, 0.1), PEEK.clay), ...inWindow(disc(headW / 2, -0.02 + Y, 0.1), PEEK.clay),   // ears
    { d: `M0 ${+(top + 0.02).toFixed(3)}L0 ${+(top - 0.22).toFixed(3)}`, stroke: PEEK.shellShade, strokeWidth: 0.05, linecap: "round" },   // antenna
    { circle: [0, +(top - 0.22).toFixed(3), 0.075], fill: PEEK.clay },
    ...shellBands,
    ...inWindow(roundRect(-0.4, -0.38 + Y, 0.26, 0.07, 0.035), "#FFFFFF", 0.55),                                       // highlight
    ...inWindow(roundRect(-0.42, -0.05 - 0.23 + Y, 0.84, 0.46, 0.2), PEEK.visor),
    ...eye(-0.19), ...eye(0.19),
    ...inWindow(disc(-0.5, 0.83, 0.1), PEEK.shell), ...inWindow(disc(0.5, 0.83, 0.1), PEEK.shell),                   // paws on the rim
    ...rim,
    { d: `M${g0[0]} ${g0[1]}A0.86 0.86 0 0 1 ${g1[0]} ${g1[1]}`, stroke: "#FFFFFF", strokeWidth: 0.05, opacity: 0.16, linecap: "round" },
  ];
}
const PEEK_KEY = peekKeyShapes();

/** The keyboard's mic key, `size` across: the bot peeking into his window. */
export function peekKey(size: number): Node {
  return shapes(PEEK_KEY, { size, viewBox: "-1 -1 2 2" });
}

export function tailzuMark(size = 34): Node {
  return {
    type: "SVG",
    props: { viewBox: "0 0 34 34", d: MARK_DOTS.map(([x, y, r]) => circ(x, y, r)).join(""), fill: INK, stroke: "none", accessibilityLabel: "X0 Bot" },
    style: { width: size, height: size, flexShrink: 0 },
  };
}

// ------------------------------------------------------------------ status marks

/** STYLE.md: working = the bot's colour (breathing) · needs you = filled ink · done = hollow ring · waiting = dashed ring · failed = small X. */
export type Mark = "working" | "needs" | "done" | "waiting" | "failed";

const MARK_WORDS: Record<Mark, string> = { working: "working", needs: "needs you", done: "done", waiting: "waiting", failed: "failed" };

/** One status mark. `size` 8 in lists and rows, 10 on a decision card's label. */
export function statusMark(mark: Mark, o: { color?: string; size?: number; still?: boolean } = {}): Node {
  const list: SvgShape[] =
    mark === "working" ? [{ circle: [4, 4, 4], fill: o.color ?? INK, ...(o.still ? {} : { motion: "breathe" as const }) }]
    : mark === "needs" ? [{ circle: [4, 4, 4], fill: INK }]
    : mark === "done" ? [{ circle: [4, 4, 3.25], stroke: INK, strokeWidth: 1.5 }]
    : mark === "waiting" ? [{ circle: [4, 4, 3.25], stroke: INK, strokeWidth: 1.5, dash: "1.7 1.7" }]
    : [{ d: "M1 1l6 6M7 1L1 7", stroke: INK, strokeWidth: 1.6, linecap: "round" }];
  return shapes(list, { size: o.size ?? 8, viewBox: "0 0 8 8", label: MARK_WORDS[mark] });
}

// ------------------------------------------------------------------ the living tab icons

/** What the tab icons show: the person's four bots (colour, and whether each is working), what needs them, and how much of this stretch is used. */
export interface TabLive {
  /** Up to four bots, in their own colours. */
  dots: Array<{ color: string; working: boolean }>;
  needs: number;
  /** The colour of a working bot, when one is. */
  workingColor?: string;
  /** How much of this stretch is used (the usage meter), 0..1. Never an amount. */
  used: number;
}

const DOT_AT: Array<[number, number]> = [[7.5, 7.5], [16.5, 7.5], [7.5, 16.5], [16.5, 16.5]];

/** Bots: your bots as four dots. Open, they pop in 60 ms apart; at rest a working bot's dot breathes in its colour, the rest are grey rings. */
export function botsGlyph(active: boolean, live: TabLive): SvgShape[] {
  return DOT_AT.map(([x, y], i) => {
    const d = live.dots[i];
    if (active) return { circle: [x, y, 3.9], fill: d?.color ?? IDLE, motion: "pop", ...(i ? { delayMs: i * 60 } : {}) };
    if (d?.working) return { circle: [x, y, 3.6], fill: d.color, motion: "breathe" };
    return { circle: [x, y, 3.2], stroke: IDLE, strokeWidth: 1.6 };
  });
}

/**
 * THE ACTIVITIES TAB: an open book, drawn in lines only (no fill on the book, ever, so it reads the same at 28 on the phone's
 * bar and 22 in the sidebar). The right page's three lines are the status marks the old timeline's beads were:
 *   a bot working   the middle line takes the bot's colour, a little thicker, and breathes;
 *   needs you       a small ribbon bookmark hangs out of the foot of the page, ink even when the book is grey, and pops in
 *                   on the tab you are on (the only filled shape here, and the badge: a count nobody has read stays lit).
 * Only the motions both clients already draw are used (breathe, pop). `origin` keeps them moving about their own centre:
 * left to the default, a path scales about the middle of the icon and the line would slide towards the spine.
 */
const BOOK_PAGES = ["M12 7C10.2 5.6 7.3 5 3.2 5.3v12.9c4.1-.3 7 .3 8.8 1.8", "M12 7c1.8-1.4 4.7-2 8.8-1.7v12.9c-4.1-.3-7 .3-8.8 1.8", "M12 7v13"];
const BOOK_LEFT_LINES = ["M5.6 9c1.6 0 3 .3 4.2.9", "M5.6 12c1.6 0 3 .3 4.2.9"];
const BOOK_RIGHT_LINES = ["M14.2 9.9c1.2-.6 2.6-.9 4.2-.9", "M14.2 12.9c1.2-.6 2.6-.9 4.2-.9", "M14.2 15.9c1.2-.6 2.6-.9 4.2-.9"];
/** The ribbon: 1.8 wide, from just inside the page's foot to y 22.6, its tail cut in a V. Inside the 24 box with room to spare. */
const BOOK_RIBBON = "M15.6 18h1.8v4.6l-.9-1.1-.9 1.1z";

function activityGlyph(active: boolean, live: TabLive): SvgShape[] {
  const line = active ? INK : IDLE;
  const pen = (d: string, extra: Partial<SvgShape> = {}): SvgShape => ({ d, stroke: line, strokeWidth: 1.6, linecap: "round", linejoin: "round", ...extra });
  return [
    ...BOOK_PAGES.map((d) => pen(d)),
    ...BOOK_LEFT_LINES.map((d) => pen(d)),
    ...BOOK_RIGHT_LINES.map((d, i) => i === 1 && live.workingColor
      ? pen(d, { stroke: live.workingColor, strokeWidth: 2, motion: "breathe", origin: [16.3, 12.6] })
      : pen(d)),
    ...(live.needs > 0 ? [{ d: BOOK_RIBBON, fill: INK, origin: [16.5, 20.3] as [number, number], ...(active ? { motion: "pop" as const } : {}) }] : []),
  ];
}

/** You: you at the centre, ringed by how much of this stretch is used. Open, the ring draws to it. */

// You is NOT a tab: it is the person button in Home's header (screens/shell/home.ts), which is where a profile
// belongs and where it already was. The page itself is unchanged and still warmed at launch.
/**
 * THE TABS. Two: you SAY something (Talk) or you LOOK at something (Activities, an open book). "bots" is gone from here on purpose —
 * the bots are not a place you live, they are reached by the "+" that starts something, by "/" in Talk, and as the
 * hands on every activity (docs/talk-door.md). Leaving the name in would let a `toTab("bots")` compile and then do
 * nothing at run time.
 */
export type TabId = "talk" | "wall" | "activity";

/**
 * THE WALL TAB: three bricks, one long over two short, and they FILL on the tab you are on. Like Talk's it reads nothing
 * from `live`: what is on the Wall is everyone's, and a dot for "something new" would be lit for ever.
 */
function wallGlyph(active: boolean): SvgShape[] {
  const line = active ? INK : IDLE;
  return ["M3.5 4.5h17v6h-17z", "M3.5 13.5h7.5v6H3.5z", "M14 13.5h6.5v6H14z"].map((d) => ({
    d, stroke: line, strokeWidth: 1.6, linejoin: "round" as const, ...(active ? { fill: INK } : {}),
  }));
}

/**
 * THE TALK TAB: three balloons on one thread, and they FILL on the tab you are on. Nothing here reads `live`,
 * unlike the other three: a conversation has no count to show, no ring to fill and nothing working in the
 * background, and a dot invented to match the others would be saying something untrue.
 */
function talkGlyph(active: boolean): SvgShape[] {
  const line = active ? INK : IDLE;
  return [
    { d: "M6.4 9.8C7.6 13.4 10.6 15.6 12 18.6M17.6 9.8C16.4 13.4 13.4 15.6 12 18.6M12 7.5C12.5 11.8 11.6 15.4 12 18.6M10.6 20.4c1-1.4 1.8-1.4 2.8 0", stroke: line, strokeWidth: 1.5, linecap: "round", linejoin: "round" },
    ...([[6.4, 7.1], [17.6, 7.1], [12, 4.8]] as Array<[number, number]>).map(([x, y]) => ({
      circle: [x, y, 2.7] as [number, number, number], stroke: line, strokeWidth: 1.6, ...(active ? { fill: INK } : {}),
    })),
  ];
}

/**
 * A living tab icon: 26 on the phone's bar, 22 in the window's sidebar.
 *
 * `botsGlyph` is still here and still drawn — by the "+" that starts something and by the window's sidebar — it just
 * is not a tab's icon any more (docs/talk-door.md).
 */
export function tabGlyph(tab: TabId, active: boolean, live: TabLive, size = 26): Node {
  return shapes(tab === "talk" ? talkGlyph(active) : tab === "wall" ? wallGlyph(active) : activityGlyph(active, live), { size });
}

/**
 * YOUR BOTS, AS A MARK: the four dots, with a working one breathing in its colour. It was the Bots tab's icon until
 * that tab went (docs/talk-door.md); it still means exactly what it meant, so it heads the page the "+" opens —
 * which is the one place that is about your bots as a set.
 */
export const botsMark = (live: TabLive, size = 26): Node => shapes(botsGlyph(false, live), { size });
