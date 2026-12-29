/**
 * "DRAW A CIRCLE": DRAWN ON THEIR SCREEN, BY ASK'S OWN PEN.
 *
 * Asked to draw or write something for them to see, Ask opened Paint and tried to work it by its menus. The app has a pen of
 * its own that draws anywhere on the screen (the board surface), so that is what draws it: the marks go straight onto the
 * screen, over whatever is there, with no board and no tint ("glass"). They stay until they ask for them to go, or press the
 * small × beside them.
 *
 *   a plain shape or a few written words    made here, at once, with no model ("a big red star in the top left")
 *   anything else ("a cat on a skateboard")  written by a model as DRAW lines, sent on as they stream
 *   the drawing already there                "make it bigger", "make it blue", "add a hat", "clear it": the last drawing is
 *                                            kept here for a while, so these are about it
 *
 * NOT when they name an app to draw in ("in Paint", "in Figma"), nor when the drawing is a mark on something on their screen
 * ("draw a box around the Save button": the planner's own DRAW, which knows where things are), nor an idea to be taught
 * (lesson.ts). An app whose board surface is older than "glass" draws the same marks on its board.
 */
import { withNow } from "../clock/now.js";
import type { AgentStepRequest } from "../../../shared/types/api.js";
import type { EventSink } from "./protocol.js";
import { commandText } from "./grammar.js";
import { boardItem, type LessonDeps } from "./lesson.js";
import { parseDraw } from "./lines.js";
import { stableBlock } from "../principles/roles.js";

export type Item = Record<string, unknown>;
type Pt = [number, number];

// ---- what is a drawing -----------------------------------------------------------------------------------------------

/** An app they want it drawn in, by name: then it is that app's. */
const IN_AN_APP = /\b(?:in|on|using|with|into|inside|open)\s+(?:the\s+|my\s+|ms\s+|microsoft\s+|google\s+|apple\s+|adobe\s+)*(?:paint(?:\s*3d|\.net|brush)?|photoshop|illustrator|figma|sketch|canva|excalidraw|miro|gimp|inkscape|procreate|krita|blender|autocad|word|docs?|document|sheets?|excel|spreadsheet|powerpoint|slides?|keynote|presentation|notes?|onenote|notepad|whiteboard app|freeform|preview|tldraw|jamboard|draw\.io|snipping tool|this app|the app|editor|canvas)\b/;
/** A mark on a thing that is on their screen: the planner's, which has the list of what is there. */
const ON_A_THING = /\b(?:around|under|over|above|below|beneath|beside|next to|near|on top of|across|through|pointing (?:to|at)|points? (?:to|at)|from|towards?|at|on|to)\s+(?:the|this|that|these|those|my|our|his|her|their|it|them|here|where)\b(?!\s+(?:(?:whole|entire|computer|desktop|laptop|pc|mac)\s+)?(?:screen|display|monitor|desktop|top|bottom|left|right|middle|cent(?:er|re)|corner|side)\b)/;
/** The same with no "the", when what is drawn is a mark ("a circle around compose", "an arrow to settings", "a line under heading"): a
 *  name after it is a control's. "An arrow to the left", "a circle in the middle" and "a cat under a tree" are drawings still. */
const MARKS_A_THING = /\b(?:circles?|rings?|box(?:es)?|squares?|rectangles?|ovals?|arrows?|lines?|underlines?|cross(?:es)?|ticks?|check ?marks?|x)\b(?: (?:pointing|going|drawn))? (?:around|under|over|above|below|beneath|beside|next to|near|on top of|across|through|pointing (?:to|at)|from|towards?|at|to|on)\s+(?!(?:(?:the|my|this|a|an|its?|each|one|another|some|two|three|top|bottom|left|right|up|upper|lower|down|middle|cent(?:er|re)|corner|side|screen|display|monitor|desktop)\b))[\w'-]+/;
/** …and in Hinglish and Hindi, where the thing comes first: "save button ke around gola", "total pe circle". */
const KE_AROUND = /\S+ (?:ke|ki) (?:around|charo|charon|aas ?paas|neeche|niche|upar|paas|taraf|andar|side)\b|\b(?:button|total|heading|menu|icon|word|line|link|naam|name) (?:pe|par|pr|ko|ka|ki)\b/;
const KE_AROUND_HI = new RegExp("(?:के|की) (?:चारों|चारो|आसपास|आस पास|नीचे|ऊपर|पास|तरफ़?|अंदर|साइड)|(?:बटन|टोटल|हेडिंग|मेनू|आइकन|नाम|लाइन|लिंक) (?:पर|पे|को)".normalize("NFKC"), "u");
/** "Draw" that draws nothing. */
const FIGURE_OF_SPEECH = /^(?:draw|sketch)\s+(?:up|on|out|back|from|near|breath|attention|a (?:line under|blank|conclusion|comparison|parallel|distinction)|conclusions?|(?:the |my )?(?:curtains?|blinds?|money|cash)|(?:a |an |the |my |our )?(?:\w+ )?(?:contract|plan|proposal|budget|schedule|report|letter|document|strategy|outline|agenda|winners?|names?|lots?|raffle|tickets?|salary|pension|blood|cards?|number|breath)|the line)\b/;
/** An idea to be taught, not a thing to be drawn (lesson.ts). */
const AN_IDEA = /\b(?:explain\w*|how|why|works?|diagram|cycle|process|theorem|law of|structure|anatomy|circuit|flow ?chart|labell?ed|equation|formula|theory|graph|chart|system|proof|concept|mechanism|photosynthesis|mind ?map|roadmap|timeline|strategy|tables?|columns?|rows?)\b/;
/** Somewhere on the screen, said: with it, "write", "make" and "put" are the pen's too. */
const ON_SCREEN = /\b(?:on|across|over|in|at|to)\s+(?:(?:the|my|this|your)\s+)?(?:(?:whole|entire|computer|desktop|laptop|pc|mac|top|bottom|middle|cent(?:er|re)|left|right|corner|upper|lower|side|of|the|my)\s+)*(?:screen|display|monitor|desktop)\b|\bon[- ]?screen\b|\bin the air\b|\b(?:screen|display) (?:pe|par|me|mein|pr)\b/;
const DRAW_VERB = /^(?:draw|sketch|doodle|scribble)\b\s*(?:out\s+)?(?:for\s+me\s+|me\s+|us\s+)?/;
/** Words that are to be composed, looked up or put in a file, not written as they stand. */
const NOT_THE_WORDS = /^(?:to|into|in|down)\b|^(?:what|whatever|everything|all|the text|this|that|it)\b|\b(?:poem|story|joke|essay|notes?|message|e-?mail|letter|list|code|program|script|function|query|macro|formula|test|summary|paragraph|sentence|report|article|blog|page|caption|post|tweet|reply|bio|speech|song|recipe)\b/;
/** Made in an office document, a plain shape is the document's. */
const DOCUMENT_APPS = /\b(?:word|excel|powerpoint|onenote|outlook|docs?|sheets?|slides?|keynote|pages|numbers|notion|libreoffice|writer|calc|impress|blender|autocad)\b/i;
const MAKE_VERB = /^(?:make|create|paint|put|show|give|add|place)\b\s*(?:for\s+me\s+|me\s+|us\s+)?/;
const WRITE_VERB = /^(?:write|scribble|handwrite|print|put|show|display)\b\s*(?:down\s+|out\s+|for\s+me\s+|me\s+)?/;
/** Hinglish, where the verb comes last: "screen pe ek circle banao", "gola bana do". */
const BANAO = /^(?:(?:mere?|meri)\s+)?(?:(?:screen|display)\s+(?:pe|par|pr|me|mein)\s+)?(?:ek\s+|one\s+)?(.+?)\s+(?:draw\s*(?:karo|kar ?do|kijiye|kar)|bana ?(?:o|do|na|dijiye|iye))$/;
const HINGLISH: Record<string, string> = { gola: "circle", chakra: "circle", tikon: "triangle", trikon: "triangle", chaukor: "square", tara: "star", sitara: "star", dil: "heart", suraj: "sun", chand: "moon", ghar: "house", ped: "tree", phool: "flower", phul: "flower", badal: "cloud", teer: "arrow", rekha: "line" };

/** Hindi, for the plain shapes: "एक तारा बनाओ", "स्क्रीन पर लाल गोला बना दो". Every word has to be one of these: "एक लिस्ट बनाओ" is not a drawing. */
const BANAO_HI = new RegExp("^(?:(?:मेरी )?स्क्रीन (?:पर|पे) )?(?:एक )?(.+?) (?:बनाओ|बना दो|बनाइए|बना दीजिए|ड्रॉ करो|ड्रा करो)$".normalize("NFKC"), "u");
const HINDI: Record<string, string> = Object.fromEntries(Object.entries({
  "गोला": "circle", "सर्कल": "circle", "वृत्त": "circle", "तारा": "star", "सितारा": "star", "स्टार": "star", "दिल": "heart", "सूरज": "sun", "चाँद": "moon", "चांद": "moon", "घर": "house", "पेड़": "tree",
  "फूल": "flower", "बादल": "cloud", "तीर": "arrow", "रेखा": "line", "लाइन": "line", "त्रिकोण": "triangle", "त्रिभुज": "triangle", "चौकोर": "square", "वर्ग": "square",
  "बड़ा": "big", "बड़ी": "big", "छोटा": "small", "छोटी": "small", "लाल": "red", "नीला": "blue", "नीली": "blue", "हरा": "green", "हरी": "green", "पीला": "yellow", "पीली": "yellow", "काला": "black", "सफ़ेद": "white", "सफेद": "white", "एक": "a", "सा": "a", "सी": "a",
}).map(([k, v]) => [k.normalize("NFKC"), v]));

export type Sketch =
  | { kind: "draw"; what: string }
  | { kind: "write"; words: string; what: string };

const trimPlace = (s: string) => s.replace(ON_SCREEN, " ").replace(/\s+/g, " ").replace(/\s+(?:please|for me|now)$/, "").trim();
/** Where on the screen, kept from the words the place is trimmed out of. */
const placeOf = (s: string): Pt | null => {
  const top = /\b(?:top|upper)\b/.test(s), bottom = /\b(?:bottom|lower)\b/.test(s), left = /\bleft\b/.test(s), right = /\bright\b/.test(s);
  if (!top && !bottom && !left && !right) return null;
  return [left ? 210 : right ? 790 : 500, top ? 210 : bottom ? 790 : 500];
};

/** What they want drawn or written on their screen, or null when this is not that. `app`: the one in front. */
export function wantsSketch(said: string, names: string[] = [], app = ""): Sketch | null {
  const s = commandText(said, names).replace(/[’‘]/g, "'").replace(/[.!]+$/, "").replace(/^let['’]?s\s+/, "").trim();
  if (!s || s.length > 240) return null;
  const onScreen = ON_SCREEN.test(s);
  // In a drawing app, "draw a circle" is a circle in it, unless they say the screen.
  if (!onScreen && DRAWING_APPS.test(app)) return null;
  if (IN_AN_APP.test(s) || FIGURE_OF_SPEECH.test(s)) return null;
  // A mark on something they can see is the planner's to draw: it has the list of what is where.
  if (MARKS_A_THING.test(s) || KE_AROUND.test(s) || KE_AROUND_HI.test(s)) return null;
  const hindi = BANAO_HI.exec(s);
  if (hindi) {
    const words = hindi[1]!.split(" ").map((w) => (Object.hasOwn(HINDI, w) ? HINDI[w]! : ""));
    const what = words.join(" ");
    return words.every(Boolean) && shapeOf(what) ? { kind: "draw", what } : null;
  }
  const hi = BANAO.exec(s);
  if (hi) {
    const what = trimPlace(hi[1]!).split(" ").map((w) => (Object.hasOwn(HINGLISH, w) ? HINGLISH[w]! : w)).join(" ");
    return (onScreen || shapeOf(what)) && what ? { kind: "draw", what } : null;
  }
  // "Screen pe hello likho".
  const likho = /^(?:(?:mere?|meri)\s+)?(?:screen|display)\s+(?:pe|par|pr)\s+(.{1,60}?)\s+(?:likh ?(?:o|do|na|dijiye)|likhiye)$/.exec(s);
  if (likho) { const words = casedWords(said, likho[1]!); return NOT_THE_WORDS.test(likho[1]!) ? null : { kind: "write", words, what: s }; }
  const quoted = /^(?:write|scribble|handwrite|print|put|show|display)\b.*?["“]([^"”]{1,60})["”]/i.exec(said.trim().replace(/^.*?\b(?=(?:write|scribble|handwrite|print|put|show|display)\b)/i, ""));
  if (WRITE_VERB.test(s) && onScreen && !shapeOf(trimPlace(s.replace(WRITE_VERB, "")))) {
    const isWrite = /^(?:write|scribble|handwrite|print)\b/.test(s);
    if (ON_A_THING.test(s) && !quoted) return null;
    const words = quoted ? quoted[1]! : casedWords(said, trimPlace(s.replace(WRITE_VERB, "")).replace(/^(?:the )?(?:words?|text|letters?)\s+/, "").replace(/\s+in (?:big|large|huge|small|bold)(?: (?:letters|text|words))?$/, ""));
    if ((isWrite || quoted) && words && words.split(/\s+/).length <= 12 && (quoted || !NOT_THE_WORDS.test(words.toLowerCase()))) return { kind: "write", words, what: s };
    if (isWrite) return null;
  }
  const draw = DRAW_VERB.test(s) && !/^scribble\b.*\bdown\b/.test(s);
  // "Make a circle", with no screen said, in no document it could be for.
  const plainMake = !draw && !onScreen && /^(?:make|create)\b/.test(s) && !DOCUMENT_APPS.test(app) && !!shapeOf(s.replace(MAKE_VERB, ""));
  if (!draw && !plainMake && !(MAKE_VERB.test(s) && onScreen)) return null;
  // "A house with a tree next to it": "it" is the house, not a thing on the screen.
  if (ON_A_THING.test(/\b(?:with|and|having)\b/.test(s) ? s.replace(/\b(?:it|them)\b/g, " ") : s)) return null;
  const rest = s.replace(draw ? DRAW_VERB : MAKE_VERB, "");
  const what = trimPlace(rest);
  if (!what) return null;
  // "Put a reminder on my desktop", "show the time on screen", "create a folder on my desktop": only a shape we know is a drawing there.
  if (!draw && !shapeOf(what)) return null;
  if (!shapeOf(what) && (AN_IDEA.test(what) || /^(?:this|that|it|these|those|them|my)\b/.test(what))) return null;
  return { kind: "draw", what: rest.trim() };
}

/** Apps people draw in. */
export const DRAWING_APPS = /\b(?:paint|photoshop|illustrator|figma|sketch|canva|excalidraw|miro|gimp|inkscape|procreate|krita|affinity|blender|autocad|whiteboard|freeform|tldraw|coreldraw|jamboard|draw\.io)\b/i;

/** Their own capitals back, for words read in lower case. */
function casedWords(said: string, words: string): string {
  const i = said.toLowerCase().replace(/[’‘]/g, "'").indexOf(words);
  return (i >= 0 ? said.slice(i, i + words.length) : words).trim();
}

// ---- the shapes made here --------------------------------------------------------------------------------------------

const COLOURS: Record<string, string> = {
  red: "#e5484d", blue: "#3b82f6", green: "#30a46c", yellow: "#f5c518", orange: "#f76b15", purple: "#8e4ec6", violet: "#8e4ec6", pink: "#e93d82",
  black: "#111111", white: "#ffffff", grey: "#8b8d98", gray: "#8b8d98", brown: "#8d6e4a", gold: "#d4a017", golden: "#d4a017", cyan: "#00b8d9", teal: "#12a594",
  lal: "#e5484d", neela: "#3b82f6", hara: "#30a46c", peela: "#f5c518",
};
const SIZES: Record<string, number> = { tiny: 90, small: 150, little: 150, medium: 250, normal: 250, big: 350, large: 350, bigger: 350, huge: 430, giant: 430, massive: 430 };

const round = (n: number) => Math.round(n * 10) / 10;
const path = (pts: Pt[], closed = false): Item => ({ kind: "path", points: pts.map(([x, y]) => [round(x), round(y)]), ...(closed ? { closed: true } : {}) });
const ring = (n: number, r: number, a0 = -90, ry = r): Pt[] => Array.from({ length: n }, (_, i) => { const a = (a0 + 360 * i / n) * Math.PI / 180; return [r * Math.cos(a), ry * Math.sin(a)]; });
const arc = (r: number, from: number, to: number, n = 18, cx = 0, cy = 0, ry = r): Pt[] => Array.from({ length: n + 1 }, (_, i) => { const a = (from + (to - from) * i / n) * Math.PI / 180; return [cx + r * Math.cos(a), cy + ry * Math.sin(a)]; });
const loop = (cx: number, cy: number, rx: number, ry = rx): Item => ({ kind: "circle", frame: [cx - rx, cy - ry, 2 * rx, 2 * ry] });
const box = (x: number, y: number, w: number, h: number): Item => ({ kind: "box", frame: [x, y, w, h] });

/** Each shape about (0, 0), a hundred across from its middle to its edge. */
const SHAPES: Record<string, () => Item[]> = {
  circle: () => [loop(0, 0, 100)],
  oval: () => [loop(0, 0, 100, 65)],
  square: () => [box(-90, -90, 180, 180)],
  rectangle: () => [box(-120, -72, 240, 144)],
  triangle: () => [path([[0, -100], [106, 82], [-106, 82]], true)],
  "right triangle": () => [path([[-95, -90], [-95, 90], [110, 90]], true), path([[-95, 66], [-71, 66], [-71, 90]])],
  star: () => [path(Array.from({ length: 10 }, (_, i): Pt => { const a = (-90 + 36 * i) * Math.PI / 180, r = i % 2 ? 42 : 105; return [r * Math.cos(a), r * Math.sin(a)]; }), true)],
  heart: () => [path(Array.from({ length: 30 }, (_, i): Pt => { const t = Math.PI * 2 * i / 30; return [6.2 * 16 * Math.sin(t) ** 3, -6.2 * (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))]; }), true)],
  diamond: () => [path([[0, -110], [78, 0], [0, 110], [-78, 0]], true)],
  pentagon: () => [path(ring(5, 105), true)],
  hexagon: () => [path(ring(6, 105, 0), true)],
  octagon: () => [path(ring(8, 105, 22.5), true)],
  arrow: () => [{ kind: "path", points: [[-120, 0], [118, 0]] }, path([[62, -52], [120, 0], [62, 52]])],
  line: () => [path([[-130, 0], [130, 0]])],
  cross: () => [path([[-85, -85], [85, 85]]), path([[85, -85], [-85, 85]])],
  plus: () => [path([[0, -100], [0, 100]]), path([[-100, 0], [100, 0]])],
  tick: () => [path([[-95, 5], [-30, 75], [105, -85]])],
  smiley: () => [loop(0, 0, 105), loop(-37, -30, 9, 13), loop(37, -30, 9, 13), path(arc(58, 20, 160, 16, 0, 5))],
  "sad face": () => [loop(0, 0, 105), loop(-37, -30, 9, 13), loop(37, -30, 9, 13), path(arc(50, 205, 335, 16, 0, 80))],
  sun: () => [loop(0, 0, 55), ...ring(8, 1, 0).map(([x, y]) => path([[x * 76, y * 76], [x * 112, y * 112]]))],
  moon: () => [path([...arc(100, 60, 300, 16), ...arc(84, 292, 68, 13, 48, 0)], true)],
  cloud: () => [path([[-100, 45], ...arc(38, 110, 268, 6, -82, 10), ...arc(48, 190, 330, 7, -30, -28), ...arc(42, 235, 372, 6, 42, -12), ...arc(28, 290, 450, 6, 86, 18), [-80, 47]], true)],
  house: () => [box(-85, -15, 170, 120), path([[-108, -12], [0, -110], [108, -12]]), box(-20, 40, 40, 65), box(-66, 10, 34, 32), box(32, 10, 34, 32)],
  tree: () => [path([[-14, 110], [-12, 30]]), path([[14, 110], [12, 30]]), path([...arc(42, 100, 250, 6, -46, 0), ...arc(50, 205, 335, 7, 0, -52), ...arc(42, -70, 80, 6, 46, 0)], true)],
  flower: () => [...ring(6, 46, -90).map(([x, y]) => loop(x, y - 40, 24)), loop(0, -40, 20), path([[0, 6], [4, 60], [0, 115]]), path([[2, 78], [34, 52], [50, 62], [30, 80], [2, 84]])],
  spiral: () => [path(Array.from({ length: 60 }, (_, i): Pt => { const a = i * 0.36, r = 6 + i * 1.7; return [r * Math.cos(a), r * Math.sin(a)]; }))],
  wave: () => [path(Array.from({ length: 41 }, (_, i): Pt => [-130 + 6.5 * i, -38 * Math.sin(i / 40 * Math.PI * 4)]))],
  cube: () => [box(-95, -45, 140, 140), path([[-95, -45], [-45, -95], [95, -95], [45, -45]]), path([[95, -95], [95, 45], [45, 95]])],
  "stick figure": () => [loop(0, -78, 26), path([[0, -50], [0, 30]]), path([[-52, -22], [0, -34], [52, -22]]), path([[-40, 108], [0, 30], [40, 108]])],
  lightning: () => [path([[25, -110], [-55, 15], [-5, 15], [-25, 110], [58, -25], [8, -25]], true)],
  infinity: () => [path(Array.from({ length: 48 }, (_, i): Pt => { const t = Math.PI * 2 * i / 48, d = 1 + Math.sin(t) ** 2; return [125 * Math.cos(t) / d, 125 * Math.sin(t) * Math.cos(t) / d]; }), true)],
};
const SAME: Record<string, string> = {
  round: "circle", ring: "circle", ellipse: "oval", box: "square", "love heart": "heart", rhombus: "diamond", x: "cross", "x mark": "cross", "cross mark": "cross", "plus sign": "plus",
  "check mark": "tick", checkmark: "tick", "tick mark": "tick", check: "tick", "smiley face": "smiley", "happy face": "smiley", "smiling face": "smiley", smile: "smiley", "smile face": "smiley", face: "smiley", "smiley emoji": "smiley",
  "sad smiley": "sad face", home: "house", "straight line": "line", "crescent moon": "moon", "half moon": "moon", "stick man": "stick figure", stickman: "stick figure", "stick person": "stick figure", person: "stick figure",
  "lightning bolt": "lightning", "infinity sign": "infinity", "infinity symbol": "infinity", swirl: "spiral", "equilateral triangle": "triangle", "right angled triangle": "right triangle", "right-angled triangle": "right triangle", "right angle triangle": "right triangle",
};
const FILLER = new Set(["a", "an", "the", "one", "ek", "nice", "simple", "quick", "beautiful", "pretty", "cute", "perfect", "basic", "colour", "color", "coloured", "colored", "shape", "sized", "size", "outline", "of", "in", "at", "on", "side", "corner", "middle", "center", "centre", "screen", "my", "very", "really", "just", "to", "and", "with"]);

interface Shape { name: string; r: number; at: Pt; colour?: string; fill: boolean; turn: number }

/** The one plain shape these words ask for, all of them understood; null leaves it to the model. */
export function shapeOf(what: string): Shape | null {
  let s = ` ${what.toLowerCase().replace(/[^\p{L}\p{N}\s-]+/gu, " ").replace(/\s+/g, " ").trim()} `;
  let name = "", end = -1;
  for (const n of [...Object.keys(SHAPES), ...Object.keys(SAME)].sort((a, b) => b.length - a.length)) {
    const i = s.indexOf(` ${n} `);
    if (i >= 0) { name = SAME[n] ?? n; end = i; s = `${s.slice(0, i)} ${s.slice(i + n.length + 1)}`; break; }
  }
  if (!name || end < 0) return null;
  const at = placeOf(s);
  const out: Shape = { name, r: at ? 170 : 250, at: at ?? [500, 500], fill: false, turn: 0 };
  let sized = false;
  for (const w of s.split(/\s+/).filter(Boolean)) {
    if (Object.hasOwn(SIZES, w)) { out.r = Math.min(SIZES[w]!, at ? 200 : 430); sized = true; continue; }
    if (Object.hasOwn(COLOURS, w)) { out.colour = COLOURS[w]; continue; }
    if (/^(?:filled|solid|fill)$/.test(w)) { out.fill = true; continue; }
    if (/^(?:top|bottom|left|right|upper|lower|up|down|upwards?|downwards?|vertical|horizontal|diagonal|pointing)$/.test(w)) continue;
    if (FILLER.has(w)) continue;
    return null;
  }
  void sized;
  // An arrow's "left" or "up" is the way it points; a line's, how it lies.
  if (name === "arrow" || name === "line") {
    const way = /\b(?:up|upwards?|vertical)\b/.test(s) ? -90 : /\b(?:down|downwards?)\b/.test(s) ? 90 : /\bdiagonal\b/.test(s) ? -35 : name === "arrow" && /\b(?:left)\b/.test(s) && !/\b(?:corner|side|top|bottom)\b/.test(s) ? 180 : 0;
    out.turn = way;
    if (name === "arrow" && !/\b(?:corner|side|top|bottom|upper|lower)\b/.test(s)) { out.at = [500, 500]; if (!sized) out.r = 250; }
  }
  return out;
}

/** An item moved, sized and turned about a point: every place in it. */
export function placed(it: Item, f: (p: Pt) => Pt, scale: number): Item {
  const out: Item = { ...it };
  for (const k of ["at", "from", "to"]) if (Array.isArray(it[k]) && (it[k] as number[]).length === 2) out[k] = f(it[k] as Pt).map(round);
  if (Array.isArray(it.points)) out.points = (it.points as Pt[]).map((p) => f(p).map(round));
  if (Array.isArray(it.frame)) { const [x, y, w, h] = it.frame as [number, number, number, number]; const [nx, ny] = f([x, y]); out.frame = [nx, ny, w * scale, h * scale].map(round); }
  if (typeof it.size === "number") out.size = round(it.size * scale);
  return out;
}

function shapeItems(s: Shape): Item[] {
  const k = s.r / 100, a = s.turn * Math.PI / 180;
  const f = ([x, y]: Pt): Pt => [s.at[0] + k * (x * Math.cos(a) - y * Math.sin(a)), s.at[1] + k * (x * Math.sin(a) + y * Math.cos(a))];
  return SHAPES[s.name]!().map((it) => ({ ...placed(it, f, k), ...(s.colour ? { color: s.colour } : {}), ...(s.fill ? { fill: true } : {}) }));
}

/** Words written large, over as many lines as they need. */
function writtenItems(words: string, what: string): Item[] {
  const at = placeOf(what) ?? [500, 460];
  const lines: string[] = [];
  let cur = "";
  for (const w of words.split(/\s+/)) {
    if (cur && `${cur} ${w}`.length > 16) { lines.push(cur); cur = w; } else cur = cur ? `${cur} ${w}` : w;
  }
  if (cur) lines.push(cur);
  const size = /\b(?:small|tiny)\b/.test(what) ? 60 : placeOf(what) ? 90 : Math.max(80, Math.min(190, Math.floor(1500 / Math.max(6, ...lines.map((l) => l.length)))));
  const colour = Object.keys(COLOURS).find((c) => new RegExp(`\\bin ${c}\\b`).test(what));
  return lines.slice(0, 4).map((text, i) => ({ kind: "label", at: [at[0], at[1] + (i - (lines.length - 1) / 2) * size * 1.15], text: text.slice(0, 48), size, ...(colour ? { color: COLOURS[colour] } : {}) }));
}

// ---- the drawing that is there -----------------------------------------------------------------------------------------

interface Kept { items: Item[]; at: number }
const kept = new Map<string, Kept>();
const KEEP_MS = 10 * 60_000;
/** "It" is the drawing only just after it; later, the drawing has to be named. */
const IT_MS = 2 * 60_000;
const KEPT_MAX = 2000;

export function keptSketch(user: string, now = Date.now()): Kept | null {
  const k = kept.get(user);
  if (k && now - k.at < KEEP_MS) return k;
  if (k) kept.delete(user);
  return null;
}
function keep(user: string, items: Item[], now = Date.now()): void {
  kept.delete(user);
  if (items.length) kept.set(user, { items: items.slice(-60), at: now });
  while (kept.size > KEPT_MAX) kept.delete(kept.keys().next().value!);
}

export type SketchEdit =
  | { kind: "clear" }
  | { kind: "scale"; by: number }
  | { kind: "colour"; colour: string; fill: boolean }
  | { kind: "move"; by: Pt }
  | { kind: "change"; what: string };

/** Its own names, which are nothing else's: these hold for as long as it is kept. */
const ITS_NAME = "(?:the |that |this |your |my )?(?:drawings?|sketch|doodle|pen marks|writing on (?:the|my) screen)";
const NAMED = "(?:the |that |this |your |my )?(?:drawing|drawings|sketch|doodle|picture|shape|shapes|writing|board|pen|lines|marks|circle|square|triangle|star|heart|arrow|smiley|house|flower|tree)";
/** Right after a drawing "delete it" is the drawing; a while after, more likely what they have gone back to. */
const JUST_MS = 45_000;
/** What is added elsewhere, not to a drawing: "add a meeting", "add another tab". */
const NOT_ADDED = /\b(?:meeting|event|appointment|reminder|tasks?|to-?dos?|tabs?|calls?|contacts?|columns?|rows?|comments?|users?|members?|alarms?|timers?|items?|friends?|songs?|playlists?|links?|files?|folders?|pages?|slides?|sheets?|products?|cart|password|account|bookmarks?|extensions?|subtitles?|notes?|minutes?|seconds?|hours?|days?|break|chance|raise|reply|message|e-?mail|discount|filter|formula|widget|shortcut|language|keyboard|printer|vpn|payment|address|today|tomorrow|calendar|am|pm)\b|\bat \d/;
/** What they want done to the drawing already on their screen, or null. */
export function sketchEdit(said: string, last: Kept | null, names: string[] = [], now = Date.now()): SketchEdit | null {
  if (!last) return null;
  const s = commandText(said, names).replace(/[.!]+$/, "").trim();
  const age = now - last.at;
  const it = age < IT_MS ? `(?:it|that|this|them|${NAMED})` : ITS_NAME;
  const gone = age < JUST_MS ? it : age < IT_MS ? NAMED : ITS_NAME;
  const at = (re: string) => new RegExp(`^${re}$`).exec(s);
  if (at(`(?:clear|erase|remove|delete|wipe|hide|close|get rid of|rub out|take)(?: off| away)? (?:${gone})(?: (?:off|away|out|now))*(?: (?:from|off) (?:the|my) screen)?`)
    || (age < IT_MS && /^(?:clear|erase|wipe|clean)(?: (?:it|this|that|all|everything|the|my))?(?: (?:of it|screen|board))?$/.test(s))) return { kind: "clear" };
  const size = at(`(?:make |draw )?${it} (?:a (?:bit|little|lot) |much |way )?(bigger|larger|smaller|tinier|huge|tiny)`);
  if (size) return { kind: "scale", by: size[1] === "huge" ? 1.8 : size[1] === "tiny" ? 0.4 : /^(?:big|larg)/.test(size[1]!) ? 1.4 : 0.68 };
  const tint = at(`(?:make|colou?r|turn|paint|fill|change) (?:the colou?r (?:of )?)?${it} (?:to |in |with |into )*(?:the colou?r )?(\\w+)(?: colou?r)?`);
  if (tint && Object.hasOwn(COLOURS, tint[1]!)) return { kind: "colour", colour: COLOURS[tint[1]!]!, fill: /^fill\b/.test(s) };
  const move = at(`(?:move|shift|put|bring) ${it} (?:a (?:bit|little|lot) |more )?(?:to |towards |on )?(?:the )?(left|right|up|down|top|bottom)(?: side| corner)?`);
  if (move) { const d = 220; return { kind: "move", by: { left: [-d, 0], right: [d, 0], up: [0, -d], top: [0, -d], down: [0, d], bottom: [0, d] }[move[1]!] as Pt }; }
  if (now - last.at >= IT_MS) return null;
  if (IN_AN_APP.test(s) || NOT_ADDED.test(s)) return null;
  if (/^(?:now |also )?(?:draw|add|put|give (?:it|him|her|them)|write)\b.*\b(?:to it|in it|inside(?: it)?|on it|(?:next to|around|under|below|above|beside|over|on top of|behind) (?:it|that|them|the (?:drawing|circle|square|triangle|star|heart|house|tree|sun))|too|as well|also)$/.test(s)
    || /^give (?:it|him|her|them) (?:a|an|some|two)\b/.test(s) || /^add (?:a|an|some|two|three|more|another)\b/.test(s) || /^(?:draw|add) another\b/.test(s)) return { kind: "change", what: s };
  return null;
}

// ---- drawing it --------------------------------------------------------------------------------------------------------

/** A note to the board surface is held to 4 KB (the relay's), so a drawing goes in parts. */
const NOTE_MAX = 3000;
/** Room for a drawing written out as lines. */
export const SKETCH_MAX_TOKENS = 3_500;
const ITEMS_MAX = 60;

const board = (sink: EventSink, data: Record<string, unknown>) => sink.emit({ t: "ui", v: 1, act: "board", data });
function sendItems(sink: EventSink, items: Item[]): void {
  let part: Item[] = [];
  let size = 0;
  for (const it of items) {
    const n = JSON.stringify(it).length + 1;
    if (part.length && (size + n > NOTE_MAX || part.length >= 30)) { board(sink, { items: part }); part = []; size = 0; }
    part.push(it); size += n;
  }
  if (part.length) board(sink, { items: part });
}
const open = (sink: EventSink) => board(sink, { open: true, glass: true, title: "" });

/** A drawing the model writes says its own colour: "DRAW PATH … CLOSED COLOR red FILL". */
function drawLine(rest: string): Item | null {
  let s = rest.trim(), fill = false, colour: string | undefined;
  for (let i = 0; i < 3; i++) {
    const f = /\s+FILL(?:ED)?\s*$/i.exec(s);
    if (f) { fill = true; s = s.slice(0, f.index); continue; }
    const c = /\s+COLOU?R\s+(#[0-9a-f]{6}|[a-z]+)\s*$/i.exec(s);
    if (c) { const v = c[1]!.toLowerCase(); colour = v.startsWith("#") ? v : Object.hasOwn(COLOURS, v) ? COLOURS[v] : undefined; s = s.slice(0, c.index); }
  }
  const big = /^LABEL\s+BIG\b/i.test(s);
  const d = parseDraw(big ? s.replace(/^LABEL\s+BIG\b/i, "LABEL") : s);
  const it = d ? boardItem(d, big) : null;
  return it ? { ...it, ...(colour ? { color: colour } : {}), ...(fill ? { fill: true } : {}) } : null;
}

/** An item as the line that drew it, for the model that changes the drawing. */
function lineOf(it: Item): string {
  const pt = (p: unknown) => `(${(p as number[]).map(Math.round).join(",")})`;
  const end = `${it.color ? ` COLOR ${it.color}` : ""}${it.fill ? " FILL" : ""}`;
  if (it.kind === "path") return `DRAW PATH ${(it.points as Pt[]).map(pt).join(" ")}${it.closed ? " CLOSED" : ""}${end}`;
  if (it.kind === "label") return `DRAW LABEL ${pt(it.at)} "${it.text}"${end}`;
  if (it.kind === "arrow") return `DRAW ARROW ${pt(it.from)} -> ${pt(it.to)}${end}`;
  if (Array.isArray(it.frame)) return `DRAW ${String(it.kind).toUpperCase()} [${(it.frame as number[]).map(Math.round).join(",")}]${end}`;
  return "";
}

const DONE_SAYS = ["There you go.", "Done, on your screen.", "Here it is."];
const doneSay = (seed: string) => DONE_SAYS[[...seed].reduce((n, c) => (n + c.charCodeAt(0)) % 997, 0) % DONE_SAYS.length]!;

export interface SketchOut { model?: string; marks: number }

/** The drawing made and on their screen. `marks` 0: nothing could be drawn. */
export async function sketch(req: AgentStepRequest, s: Sketch, user: string, deps: LessonDeps, sink: EventSink,
  effort: "low" | "medium" | "high" = "low", before: Item[] = []): Promise<SketchOut> {
  const shape = s.kind === "draw" && !before.length ? shapeOf(s.what) : null;
  if (s.kind === "write" || shape) {
    const items = shape ? shapeItems(shape) : writtenItems((s as { words: string }).words, s.what);
    open(sink);
    sendItems(sink, items);
    keep(user, items);
    sink.emit({ t: "say", text: doneSay(s.what) });
    return { marks: items.length };
  }
  const lang = req.language && req.language !== "auto" ? `Their language: ${req.language}.` : "";
  const now = before.length ? `The drawing on the screen now:\n${before.map(lineOf).filter(Boolean).join("\n")}\nDraw only what is new, in the right place beside it; to change what is there, write CLEAR first and then the whole drawing again.` : "";
  const items: Item[] = [...before];
  let fresh: Item[] = [];
  // Added to, the drawing goes up again whole, what was there at once: it may have been closed by its × since.
  let opened = false;
  let marks = 0, said = "";
  let model: string | undefined;
  const flush = () => {
    if (!fresh.length) return;
    if (!opened) { opened = true; open(sink); sendItems(sink, items.slice(0, items.length - fresh.length).map((it) => ({ ...it, now: true }))); }
    sendItems(sink, fresh);
    fresh = [];
  };
  const line = (raw: string) => {
    const m = /^([A-Z]+)\b\s*:?\s*([\s\S]*)$/.exec(raw.trim().replace(/^[-*•]\s+/, ""));
    if (!m) return;
    if (m[1] === "CLEAR") { fresh = []; items.length = 0; if (opened) open(sink); return; }
    if (m[1] === "SAY") { said ||= m[2]!.replace(/\s+/g, " ").trim().slice(0, 160); return; }
    if (m[1] !== "DRAW" || marks >= ITEMS_MAX) return;
    const it = drawLine(m[2]!);
    if (!it) return;
    items.push(it); fresh.push(it); marks += 1;
    if (fresh.length >= 4) flush();
  };
  let buf = "";
  const ask = ["They asked you to draw on their screen.", lang, now, `Draw: ${s.what}`].filter(Boolean).join("\n");
  for await (const chunk of deps.plan(stableBlock("ask_sketch"), withNow(ask), deps.signal, undefined, effort, SKETCH_MAX_TOKENS)) {
    model = chunk.model || model;
    buf += chunk.delta;
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) { line(buf.slice(0, nl)); buf = buf.slice(nl + 1); }
  }
  line(buf);
  flush();
  if (marks) keep(user, items);
  sink.emit({ t: "say", text: marks ? said || doneSay(s.what) : "I couldn't draw that one just now. Ask me again?" });
  return { ...(model ? { model } : {}), marks };
}

/** A change to the drawing that is there: cleared, sized, coloured or moved here; anything else by the model. */
export async function editSketch(req: AgentStepRequest, e: SketchEdit, last: Kept, user: string, deps: LessonDeps, sink: EventSink,
  effort: "low" | "medium" | "high" = "low"): Promise<SketchOut> {
  if (e.kind === "clear") {
    kept.delete(user);
    board(sink, { close: true });
    sink.emit({ t: "say", text: "Cleared." });
    return { marks: 0 };
  }
  if (e.kind === "change") return sketch(req, { kind: "draw", what: e.what }, user, deps, sink, effort, last.items);
  let items = last.items;
  if (e.kind === "colour") items = items.map((it) => ({ ...it, color: e.colour, ...(e.fill ? { fill: true } : {}) }));
  else if (e.kind === "move") items = items.map((it) => placed(it, ([x, y]) => [x + e.by[0], y + e.by[1]], 1));
  else {
    const [cx, cy] = middle(items);
    items = items.map((it) => placed(it, ([x, y]) => [cx + (x - cx) * e.by, cy + (y - cy) * e.by], e.by));
  }
  open(sink);
  sendItems(sink, items.map((it) => ({ ...it, now: true })));
  keep(user, items);
  sink.emit({ t: "say", text: "Done." });
  return { marks: items.length };
}

function middle(items: Item[]): Pt {
  const xs: number[] = [], ys: number[] = [];
  const add = (p: unknown) => { if (Array.isArray(p)) { xs.push(p[0] as number); ys.push(p[1] as number); } };
  for (const it of items) {
    add(it.at); add(it.from); add(it.to);
    if (Array.isArray(it.points)) it.points.forEach(add);
    if (Array.isArray(it.frame)) { const [x, y, w, h] = it.frame as [number, number, number, number]; add([x, y]); add([x + w, y + h]); }
  }
  if (!xs.length) return [500, 500];
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
}
