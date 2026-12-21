/**
 * THE HEAD OF TALK: XOBE, no bot to pick, and its chats (docs/talk-door.md section 4).
 *
 * XOBE IS THE ONE DOOR. There is no switcher and no card of bots: every message goes to Xobe, and Xobe routes it to the bot
 * whose workflow it is (bots/door.ts; "/" in the box still names one, "@" a person). A bot's own page still opens from
 * where it always did, and its doorway opens Xobe. So the head only says who this is: Xobe (its black head and its name, or
 * on a phone that draws the faces, its face at the top centre, which a finger turns). It is not a button: there is nowhere
 * else to go from it. At the row's right edge, on Talk only, one balloon opens the card of Xobe's chats (chatsCard); at its left
 * edge, a plus makes a bot (the make screen). Xode has no head of its own and no switch to it: it is one of the bots Xobe routes to, and its pages
 * (projects, jobs) are ordinary pages with a back arrow to Xobe.
 */
import { BOT_FACES_CAPABILITY, LAUNCH_FACE_CAPABILITY, LAUNCH_HEAD_ASSET, TURN_FACE_COMPONENT, TURN_HEAD_COMPONENT, faceAssetFor, type ActionRef, type ActionSpec, type Node } from "../../../../../../shared/types/sdui.js";
import { botFacesServed, faceBox, faceLanding } from "../../../phone/launchFace.js";
import {
  type BotsCtx, C, DESK_COLUMN, botCard, box, call, canMove, canScroll, card, col, grow, icon, labelled, meta, row, hasBlock, canGlyphMotion,
  scrollBox, seq, text, toTab, when, button, open, SCREENS,
} from "../../kit.js";
import { cardBack } from "../firstRun/parts.js";
import { movingMark, mark, TOAST_MS, type MarkName } from "../../glyphs.js";
import { agoWords } from "../bots/wallParts.js";
import { colourNameOf } from "../../palette.js";
import { avatarOf, colorOf } from "./parts.js";

export type Mode = "talk";

/** To Xobe: the Talk tab, alone on the stack. Every way to "talk to a bot" ends here now: Xobe routes the message. */
export const toTalk: ActionSpec = toTab("talk");

/**
 * THE PHONE'S HEAD, IN POINTS, in one place: the room round the row (the page's side room and the room over it, under the safe
 * area's top), the row's height (the name plate's, the tallest thing in it) and the face's box, centred on the row (centreFace).
 * The launch lands on the face drawn in that box, and it knows where the box is only from these numbers, so nothing else in
 * this head may say 12, 20, 36 or 30 for them.
 */
export const HEAD = { padX: 20, padTop: 12, row: 36, mark: 30, button: 34, gap: 10 } as const;

/**
 * A PHONE THAT SAYS LaunchFace (and is served a face look with a centre landing): the head is the bot's face at the top centre,
 * the picker's lines and the answer's line wear faces, and no name is written. A build that also says BotFaces carries every
 * colour's face itself; the builds already in people's hands carry only Xobe's red one, and are drawn the others from the server
 * (faceSource), so all of it is the server's to send and no app update is needed. The window, and a phone without LaunchFace
 * (its launch has no face to fly to), keep the name plate.
 */
export function botFacesOn(ctx: BotsCtx): boolean {
  return ctx.client === "phone" && ctx.can.has(LAUNCH_FACE_CAPABILITY) && botFacesServed();
}

/** The face pictures, by name, for a build that does not carry them (routes/app/staticFiles.ts serves tulmi/faces at /faces/). */
export const FACES_V = 1;
export const faceUrl = (file: string): string => `${process.env.PUBLIC_ORIGIN || "https://api.x0bot.com"}/faces/${file}.png?v=${FACES_V}`;

/**
 * WHERE A FACE'S PICTURE COMES FROM: Xobe's red face is in every LaunchFace build (`{ asset: "LaunchFace" }`, the one the launch
 * lands on, so it must be the bundled one); a BotFaces build carries every colour too; any other build is sent the colour's face
 * by address, from this server.
 */
export function faceSource(ctx: BotsCtx, slug: string, colour?: string): { asset: string } | { url: string } {
  const asset = botFaceAsset(ctx, slug, colour);
  if (asset === faceAssetFor(null) || ctx.can.has(BOT_FACES_CAPABILITY)) return { asset };
  return { url: faceUrl(`face-${asset.slice(asset.indexOf(".") + 1)}`) };
}

/**
 * THE PICTURE OF A BOT'S FACE for a bot's slug: Xobe's red `LaunchFace`, Xode's moss, any other bot's own colour (the live list
 * carries a hex, mapped back to the palette's name), and red again for a colour that is not a face's. `colour`: a hex the caller
 * knows better than the list (an answer keeps the colour its bot had when it gave it).
 */
export function botFaceAsset(ctx: BotsCtx, slug: string, colour?: string): string {
  if (slug === XOBE) return faceAssetFor(null);
  if (slug === "code") return faceAssetFor("moss");
  return faceAssetFor(colourNameOf(colour ?? colorOf(ctx, slug)));
}

/**
 * A BOT'S FACE AT A SIZE, in a square. The face picture is the head's square with the glasses in it, so a plain contain-fit square
 * shows all of it (the antennas and ears too) at any size, with nothing to place: faceBox is only for the head's slot, where the
 * GLASSES must land on an exact point. `label`: what is said for it (names stay in labels, never on the screen).
 */
export function botFace(ctx: BotsCtx, slug: string, size: number, o: { colour?: string; label?: string; turn?: boolean } = {}): Node {
  const image: Node = {
    type: "Image",
    props: { source: faceSource(ctx, slug, o.colour), contentFit: "contain", radius: 0, ...(o.label ? { accessibilityLabel: o.label } : {}) },
    style: { width: size, height: size, flexShrink: 0, borderRadius: 0 },
  };
  return o.turn ? turnable(ctx, image, undefined, { asset: botFaceAsset(ctx, slug, o.colour), into: `face${size}` }) : image;
}

/**
 * THE FACE AS A HEAD YOU CAN TURN: the same picture in the same box, which a finger turns and which swings back to rest by itself,
 * with the back of the head behind it. `onPress` goes on the face itself, not on a box round it, so the phone can tell a tap from
 * a turn. A build that draws TurnFace (shared/types/sdui.ts) turns it in 3D itself; a phone that has the gesture and motion blocks
 * (every build in people's hands) is sent the head rendered in 3D from every angle and the drag that picks one (spun), `turn`
 * naming whose head (its face asset) and the drag's own value (two faces on one screen turn apart); anything else gets the
 * picture, and the tap, as they were.
 */
export function turnable(ctx: BotsCtx, image: Node, onPress?: ActionRef, turn?: { asset: string; into: string }): Node {
  if (ctx.client !== "phone") return image;
  // THE FACE AS ONE COMPONENT, for a build that has it: on any page, with or without the blocks, so a page too big for them (a long
  // chat) never takes the turn away (docs/talk-door.md 6n).
  if (turn && ctx.can.has(TURN_HEAD_COMPONENT)) return turnHead(image, turn.asset, onPress);
  if (!ctx.can.has(TURN_FACE_COMPONENT)) return canSpin(ctx) && turn ? spun(image, { ...turn, ...(onPress ? { onPress } : {}) }) : image;
  return {
    type: TURN_FACE_COMPONENT,
    props: { ...(image.props ?? {}), back: { asset: LAUNCH_HEAD_ASSET } },
    ...(image.style ? { style: image.style } : {}),
    ...(onPress ? { on: { onPress } } : {}),
    fallback: image,
  };
}

/** TurnHead (shared/types/sdui.ts): the face at rest as its child, in the picture's own place; the sheet and how the turn feels as props. */
function turnHead(image: Node, asset: string, onPress?: ActionRef): Node {
  const st = (image.style ?? {}) as Record<string, unknown>;
  const F = Number(st.width) || 44, H = Number(st.height) || F;
  const { accessibilityLabel, ...pic } = (image.props ?? {}) as Record<string, unknown>;
  const { cols, yaws, yawStep, pitches, pitchStep } = TURN_SHEET;
  return {
    type: TURN_HEAD_COMPONENT,
    props: {
      sheet: turnSheetUrl(asset), cols, yaws, yawStep, pitches, pitchStep, ...SPIN,
      ...(typeof accessibilityLabel === "string" ? { accessibilityLabel } : {}),
    },
    style: st,
    children: [{ ...image, props: pic, style: { position: "absolute", left: 0, top: 0, width: F, height: H, borderRadius: 0 } }],
    ...(onPress ? { on: { onPress } } : {}),
    fallback: image,
  } as Node;
}

/** A phone that can be sent the turn as data: the gesture block (a finger's drag and tap) and the motion block (what follows it). */
export const canSpin = (ctx: BotsCtx): boolean => ctx.client === "phone" && hasBlock(ctx, "gesture") && hasBlock(ctx, "motion");

/**
 * THE HEAD IN 3D, AS THE SERVER SENDS IT. The bot's head was built in 3D from the art's own outline (its round body, ear pads,
 * two antennas and the visor laid on its face) and rendered (scripts/head3d: Blender, Cycles) from every angle a finger can turn
 * it to: all the way round in `yawStep` degrees, and tipped up and down to ±45 in `pitchStep`, with the light staying where it is
 * as the head turns under it. One picture per colour holds every angle (tulmi/faces/turn/<colour>.webp, served at /faces/turn/):
 * `cols` angles across and, for the two halves of the turn, `pitches` rows each, so it fits a phone's largest picture. The phone
 * shows one angle at a time through a window the face's size, the drag sliding the picture so the angle under the finger is
 * in it: a step from one to the next (the motion block's `step` keys), drawn on the phone's own UI thread.
 *
 * How it feels: `perHalf` points of drag turn it half round (180 degrees), `pitchPerQuarter` tip it 90 (it stops at 45). Let go
 * and the drag springs home to 0, facing you: a damped spring of stiffness `k` and damping ratio `damp` (mass 1), slow and smooth
 * with one soft swing past, as TurnFace's pendulum (k 28, c 7.5). `reach` is how far the drag runs before its rubber band.
 */
export const SPIN = { perHalf: 143, pitchPerQuarter: 143, reach: 150, rubber: 30, k: 28, damp: 0.71 } as const;
export const TURN_SHEET = { yaws: 36, yawStep: 10, pitches: 7, pitchStep: 15, cols: 18, v: 3 } as const;

/** The sheet of a face's head: its colour's ("LaunchFace" is Xobe's red, "LaunchFace.moss" moss). */
export const turnSheetUrl = (asset: string): string =>
  `${process.env.PUBLIC_ORIGIN || "https://api.x0bot.com"}/faces/turn/${asset.includes(".") ? asset.slice(asset.indexOf(".") + 1) : "red"}.webp?v=${TURN_SHEET.v}`;

const r3 = (v: number): number => Math.round(v * 1000) / 1000;
const END = SPIN.reach + SPIN.rubber + 20;     // past anything the drag reaches, rubber band and all
/** The drag (points) where the turn crosses `deg` degrees across. */
const yawAt = (deg: number): number => (deg / 180) * SPIN.perHalf;
/** And up and down. */
const pitchAt = (deg: number): number => (deg / 90) * SPIN.pitchPerQuarter;
/** The yaw angle's index at a drag, 0..yaws-1 (0 facing you; turning to the screen's right counts up). */
const yawIndex = (x: number): number => {
  const j = Math.round((x / SPIN.perHalf) * 180 / TURN_SHEET.yawStep);
  return ((j % TURN_SHEET.yaws) + TURN_SHEET.yaws) % TURN_SHEET.yaws;
};

/**
 * A track that holds a value for each angle and steps at the boundaries between them: `value(i)` for the angle index i of a
 * drag, over the whole of the drag's run. `boundaryOf(k)` is the drag at the k-th boundary; the steps are `step` keys, which hold
 * until the drag reaches them (the motion block's own).
 */
function steps(value: (x: number) => number, boundaries: number[]): Array<[number, number] | [number, number, "step"]> {
  const out: Array<[number, number] | [number, number, "step"]> = [[-END, r3(value(-END))]];
  for (const t of boundaries) out.push([r3(t), r3(value(t + 0.001)), "step"]);
  return out;
}
/**
 * What a track reads at `v`, as the phone's motion block reads it (app motionCore `sampleKeys`): the first value before the first
 * key, the last after the last, and between two keys the arriving key's ease.
 */
export function sampleKeys(keys: ReadonlyArray<readonly [number, number, string?]>, v: number, loop = false): number {
  if (!keys.length) return 0;
  const first = keys[0]![0], last = keys[keys.length - 1]![0];
  let at = v;
  if (loop && last > first) { const span = last - first; at = first + ((((at - first) % span) + span) % span); }
  if (at <= first) return keys[0]![1];
  if (at >= last) return keys[keys.length - 1]![1];
  let i = 1;
  while (i < keys.length && keys[i]![0] < at) i++;
  const [t0, v0] = keys[i - 1]!, [t1, v1, ease] = keys[i]!;
  const w = t1 === t0 ? 1 : (at - t0) / (t1 - t0);
  const e = ease === "step" ? (w >= 1 ? 1 : 0) : ease === "inout" ? w * w * (3 - 2 * w) : ease === "in" ? w * w : ease === "out" ? 1 - (1 - w) * (1 - w) : w;
  return v0 + (v1 - v0) * e;
}

/** How far round a driven track's keys go: past both ends of the drag (±END), so the two halves never meet. */
export const DRIVE_SPAN = 1000;
/**
 * A track driven by the drag, as the phone takes one. The phone reads a drive's keys from 0 up only (a key below 0 is refused and
 * the node's whole motion with it, which leaves every layer of the head drawn at once and nothing following the finger), and the
 * drag runs both ways from 0. So the track is sent looped round `DRIVE_SPAN`: from 0 up the keys are where they were, and below 0
 * each is at DRIVE_SPAN less as much, where a looped track's reading of a value under 0 lands. Exactly the same track to the eye.
 */
export function along(by: string, keys: ReadonlyArray<readonly [number, number, string?]>): { by: string; k: Key[]; loop: true } {
  const at0 = r3(sampleKeys(keys, 0));
  const up = keys.filter(([t]) => t > 0).map((k) => [...k] as Key);
  const down = keys.filter(([t]) => t < 0).map(([t, v, e]) => (e ? [r3(DRIVE_SPAN + t), v, e] : [r3(DRIVE_SPAN + t), v]) as Key);
  // past the last key each way it holds, as it did
  if (!up.length || up[up.length - 1]![0] < END) up.push([END, r3(sampleKeys(keys, END))]);
  if (!down.length || down[0]![0] > DRIVE_SPAN - END) down.unshift([DRIVE_SPAN - END, r3(sampleKeys(keys, -END))]);
  // the last stretch below 0 arrives at 0 as the original did: with the ease of the first key from 0 up
  const into0 = keys.find(([t]) => t >= 0)?.[2];
  const k: Key[] = [[0, at0], ...up, ...down, (into0 ? [DRIVE_SPAN, at0, into0] : [DRIVE_SPAN, at0]) as Key];
  return { by, k, loop: true };
}
/** Where a layer that only the motion shows waits: this far off to the left, which its drive takes back (PARKED). */
const PARK = 10000;
/** The drive that brings a parked layer back, whatever the drag (one key holds for ever). */
const unpark = (by: string): { by: string; k: Key[] } => ({ by, k: [[0, PARK]] });

/** The drag at every boundary between two yaw angles within the run, in order. */
const YAW_EDGES = (() => {
  const out: number[] = [];
  for (let k = -40; k <= 40; k++) { const x = yawAt((k + 0.5) * TURN_SHEET.yawStep); if (x > -END && x < END) out.push(x); }
  return out;
})();
const PITCH_EDGES = [-2.5, -1.5, -0.5, 0.5, 1.5, 2.5].map((k) => pitchAt(k * TURN_SHEET.pitchStep));
/** The pitch row at a drag, 0..pitches-1 (3 level; up the screen tips the face up). */
const pitchRow = (y: number): number => {
  const half = (TURN_SHEET.pitches - 1) / 2;
  return Math.max(0, Math.min(TURN_SHEET.pitches - 1, Math.round(((y / SPIN.pitchPerQuarter) * 90) / TURN_SHEET.pitchStep) + half));
};
const AT_REST_X = yawAt(TURN_SHEET.yawStep / 2), AT_REST_Y = pitchAt(TURN_SHEET.pitchStep / 2);

/**
 * THE TURN, SENT AS DATA for a phone without TurnFace. A box in the picture's place takes the finger, and never moves itself: a tap
 * (the picker, when there is one) and a drag both ways into `ui.<into>`, which springs home when let go (SPIN). Inside it:
 *   - the art itself while the drag is at rest (|turn| under half an angle each way): the very picture the launch lands on and
 *     the app holds hidden until it has, so nothing else may show there then;
 *   - the rendered angle everywhere else, through two windows onto the same sheet: one for any angle off the front (the drag across
 *     picks the column and the half, the drag up and down the row), one for the front tipped up or down.
 * Each window shows only where the others do not, so exactly one picture is ever there.
 */
export function spun(image: Node, o: { asset: string; into: string; onPress?: ActionRef }): Node {
  const st = (image.style ?? {}) as Record<string, unknown>;
  const { accessibilityLabel, ...pic } = (image.props ?? {}) as Record<string, unknown>;
  const F = Number(st.width) || 44, H = Number(st.height) || F;
  const x = `ui.${o.into}.x`, y = `ui.${o.into}.y`;
  const rows = TURN_SHEET.pitches * Math.ceil(TURN_SHEET.yaws / TURN_SHEET.cols);
  const sheet = { url: turnSheetUrl(o.asset) };
  const whole = { position: "absolute", left: 0, top: 0, width: TURN_SHEET.cols * F, height: rows * H, borderRadius: 0 };
  // PARKED: a layer only the motion shows sits off to the left and its drive brings it back, so a phone that plays none of it (motion
  // off, safe mode, or past the app's count of moving things) draws the art alone, never every angle at once.
  const parked = { position: "absolute", left: -PARK, top: 0, width: F, height: H, overflow: "hidden" };
  const offFront = (v: number): number => (Math.abs(v) >= AT_REST_X ? 1 : 0);
  const atFront = (v: number): number => (Math.abs(v) < AT_REST_X ? 1 : 0);
  const level = (v: number): number => (Math.abs(v) < AT_REST_Y ? 1 : 0);
  const tipped = (v: number): number => (Math.abs(v) >= AT_REST_Y ? 1 : 0);
  const anyAngle: Node = {
    type: "Stack", style: parked, motion: { drive: { opacity: along(x, steps(offFront, [-AT_REST_X, AT_REST_X])), translateX: unpark(x) } },
    children: [{
      type: "Stack", style: { ...whole },
      // which half of the turn: its rows are below the first half's
      motion: { drive: { translateY: along(x, steps((v) => -Math.floor(yawIndex(v) / TURN_SHEET.cols) * TURN_SHEET.pitches * H, YAW_EDGES)) } },
      children: [{
        type: "Image", props: { source: sheet, contentFit: "fill", radius: 0 }, style: { ...whole },
        motion: { drive: {
          translateX: along(x, steps((v) => -(yawIndex(v) % TURN_SHEET.cols) * F, YAW_EDGES)),
          translateY: along(y, steps((v) => -pitchRow(v) * H, PITCH_EDGES)),
        } },
      } as Node],
    } as Node],
  } as Node;
  const frontTipped: Node = {
    type: "Stack", style: parked, motion: { drive: { opacity: along(x, steps(atFront, [-AT_REST_X, AT_REST_X])), translateX: unpark(x) } },
    children: [{
      type: "Image", props: { source: sheet, contentFit: "fill", radius: 0 }, style: { ...whole },
      motion: { drive: {
        translateY: along(y, steps((v) => -pitchRow(v) * H, PITCH_EDGES)),
        opacity: along(y, steps(tipped, [-AT_REST_Y, AT_REST_Y])),
      } },
    } as Node],
  } as Node;
  const rest: Node = {
    type: "Stack", style: { position: "absolute", left: 0, top: 0, width: F, height: H },
    motion: { drive: { opacity: along(y, steps(level, [-AT_REST_Y, AT_REST_Y])) } },
    children: [{
      ...image, props: pic,
      style: { position: "absolute", left: 0, top: 0, width: F, height: H, borderRadius: 0 },
      motion: { drive: { opacity: along(x, steps(atFront, [-AT_REST_X, AT_REST_X])) } },
    } as Node],
  } as Node;
  // The box that takes the finger is in the flow and sized, inside a row that holds it: the phone hangs a gesture on a wrapper with no
  // size of its own, which an absolutely placed box would leave at no height (Android then never starts the drag), and a row
  // stretches it to the box's height.
  return {
    type: "Stack",
    style: { ...st, flexDirection: "row", alignItems: "stretch", overflow: "visible" },
    children: [{
    type: "Stack",
    props: { ...(typeof accessibilityLabel === "string" ? { accessibilityLabel } : {}), ...(o.onPress ? { accessibilityRole: "button" } : {}) },
    style: { width: F, height: H, overflow: "visible" },
    gestures: [
      ...(o.onPress ? [{ kind: "tap", do: o.onPress }] : []),
      { kind: "drag", into: o.into, axis: "both", min: -SPIN.reach, max: SPIN.reach, snap: [0], rubber: SPIN.rubber, projectMs: 0, springK: SPIN.k, springDamp: SPIN.damp },
    ],
    children: [anyAngle, frontTipped, rest, livelyAntennas(F, H, x, y)],
    } as Node],
  } as Node;
}

/**
 * THE ANTENNAS ARE ALIVE. Each is a little spring rooted where it meets the head: its stiffness (`hz`, how fast it swings) and
 * damping ratio (`zeta`, how long it rings). Every move it makes is that spring's own answer, worked out here and sent as the
 * turning points of its swing, which the phone eases between on its UI thread. They live at every angle the head turns to:
 *   - each antenna was rendered alone in 3D from every angle, the head hiding what it hides (scripts/head3d, `antL`/`antR`), one
 *     sheet for all colours (faces/turn/antenna-l|r.webp), shown through a window the same drag picks the angle of. That window
 *     sits in a square centred on the antenna's foot as it is at that angle (`footAt`), so turning the square bends it there;
 *   - `cut` (faces/turn/cut.webp): the page's white over where the head's own picture has its antennas, outside the head, at every
 *     angle, so the moving ones never leave a copy behind. The face is on the page's white wherever it turns (talkDoor,
 *     centreFace);
 *   - the finger: turning the head is a push. The phone gives the server's motion only where the finger is, not how fast it
 *     goes, so the swing is laid along the turn as the spring answers a turn taken at `pace` points a second: the antennas trail
 *     the way it turns, swing past and ring down as it goes on (drive, by the drag across; tipping it up and down splays them
 *     apart and back). Let go and the head springs home through the same swing the other way;
 *   - at `live` seconds, once the launch has landed: a push, and they ring down (enter); now and then a small push of their own
 *     (`idle`: when, and how far it swings), round and round (loop), each on its own `period` so the two never fall into step,
 *     timed to have rung down at `live`. Until `live` all of it is hidden and the head's own antennas are all there is, held
 *     still, as the launch hands over to the face.
 */
export const ANTENNA = {
  live: 4.5,
  pace: 120,
  L: { x: 0.3342, y: 0.334, r: 0.2281, hz: 1.8, zeta: 0.09, wake: 6, turn: 8, tip: 5, period: 4.5, idle: [[0.35, 2.2], [2.4, -1.1]] },
  R: { x: 0.6673, y: 0.3336, r: 0.2987, hz: 1.25, zeta: 0.07, wake: -8, turn: 10, tip: 6, period: 9, idle: [[0.2, -2.8], [4.7, 1.6]] },
} as const;
type Spring = { hz: number; zeta: number };
type Key = [number, number] | [number, number, "inout" | "step"];

/** The middle the head turns about, on the face's square (scripts/head3d: the art's (1000.5, 1109) on its square). */
const PIVOT = { x: 0.50002, y: 0.64287 } as const;
/**
 * Where an antenna's foot is on the face's square with the head turned `yaw` and tipped `pitch` degrees: across exactly (it
 * moves only with the turn), up and down as the tip moves it at the front (the turn's share in that is a few points at most,
 * and only bends the antenna about a point that much off its foot).
 */
export function footAt(a: { x: number; y: number }, yaw: number, pitch: number): { x: number; y: number } {
  const r = Math.PI / 180;
  return { x: PIVOT.x + (a.x - PIVOT.x) * Math.cos(yaw * r), y: PIVOT.y + (a.y - PIVOT.y) * Math.cos(pitch * r) };
}

/**
 * A spring's swing after pushes ([second, degrees it would swing to]), from `from` to `to` seconds, as the times and angles it
 * turns round at (mass 1, stepped at 1/600 s); `wrap` repeats the pushes every (to - from) seconds and keeps the swing it settles
 * into, so the last key meets the first.
 */
export function ring(sp: Spring, pushes: ReadonlyArray<readonly [number, number]>, from: number, to: number, wrap = false): Key[] {
  const w = 2 * Math.PI * sp.hz, c = 2 * sp.zeta * w, dt = 1 / 600, n = Math.round((to - from) / dt);
  const kick = new Map<number, number>();
  for (const [t, deg] of pushes) kick.set(Math.round((t - from) / dt), (kick.get(Math.round((t - from) / dt)) ?? 0) + deg * w);
  let th = 0, v = 0, rest = 0;
  const keys: Key[] = [];
  const laps = wrap ? 3 : 1;
  for (let lap = 0; lap < laps; lap++) {
    if (lap === laps - 1) rest = th;
    for (let i = 0; i < n; i++) {
      const was = v;
      v += kick.get(i) ?? 0;
      v += (-w * w * th - c * v) * dt;
      th += v * dt;
      if (lap === laps - 1 && i > 0 && was !== 0 && Math.sign(v) !== Math.sign(was) && Math.abs(th) > 0.08) keys.push([r3(from + i * dt), r3(th), "inout"]);
    }
  }
  const at = wrap ? r3(rest) : 0;
  return [[from, at], ...keys, [to, at, "inout"]];
}

/**
 * The swing laid along a drag: the spring pushed at rest and timed by the turn going at `pace` points a second, so `deg` is how
 * far it swings first (trailing: against the drag's sign) and each point of drag is 1/pace of a second of its ringing. Both
 * ways from rest, mirrored; past `reach` it holds.
 */
export function swingAlong(sp: Spring, deg: number, reach: number): Key[] {
  const one = ring(sp, [[0, -deg]], 0, reach / ANTENNA.pace).slice(1, -1).map(([t, v]) => [r3(t * ANTENNA.pace), v] as const);
  const last = one.length ? one[one.length - 1]![1] : 0;
  return [
    [-reach, -last], ...one.slice().reverse().map(([p, v]): Key => [-p, -v, "inout"]),
    [0, 0, "inout"],
    ...one.map(([p, v]): Key => [p, v, "inout"]), [reach, last, "inout"],
  ];
}

function livelyAntennas(F: number, H: number, x: string, y: string): Node {
  const s = Math.min(F, H), ox = (F - s) / 2, oy = (H - s) / 2, at = (v: number): number => Math.round(v * 100) / 100;
  const rows = TURN_SHEET.pitches * Math.ceil(TURN_SHEET.yaws / TURN_SHEET.cols);
  const whole = { position: "absolute", left: 0, top: 0, width: TURN_SHEET.cols * F, height: rows * H, borderRadius: 0 };
  const yawOf = (v: number): number => yawIndex(v) * TURN_SHEET.yawStep;
  const pitchOf = (v: number): number => (pitchRow(v) - (TURN_SHEET.pitches - 1) / 2) * TURN_SHEET.pitchStep;
  // A face-sized window onto one of the shared sheets, the drag picking the angle as the head's does.
  const sheetIn = (file: string, style: Record<string, unknown>, motion?: Record<string, unknown>): Node => ({
    type: "Stack", style: { ...style, width: F, height: H, overflow: "hidden" }, ...(motion ? { motion } : {}),
    children: [{
      type: "Stack", style: { ...whole },
      motion: { drive: { translateY: along(x, steps((v) => -Math.floor(yawIndex(v) / TURN_SHEET.cols) * TURN_SHEET.pitches * H, YAW_EDGES)) } },
      children: [{
        type: "Image", props: { source: { url: turnSheetUrl(`.${file}`) }, contentFit: "fill", radius: 0 }, style: { ...whole },
        motion: { drive: {
          translateX: along(x, steps((v) => -(yawIndex(v) % TURN_SHEET.cols) * F, YAW_EDGES)),
          translateY: along(y, steps((v) => -pitchRow(v) * H, PITCH_EDGES)),
        } },
      } as Node],
    } as Node],
  } as Node);
  const antenna = (side: "L" | "R"): Node => {
    const a = ANTENNA[side], size = at(2 * a.r * s), left = at(ox + (a.x - a.r) * s), top = at(oy + (a.y - a.r) * s);
    // the foot, as the turn and the tip move it: the square follows it, and the window inside goes back by as much
    const across = (v: number): number => at((footAt(a, yawOf(v), 0).x - a.x) * s);
    const down = (v: number): number => at((footAt(a, 0, pitchOf(v)).y - a.y) * s);
    // The two that turn are in the flow and sized: the phone turns a moving node about the middle of a wrapper with no size of its own,
    // which for an absolutely placed box is its top edge; in the flow the wrapper is the box, and its middle the foot.
    const fill = { width: size, height: size };
    return {
      type: "Stack", style: { position: "absolute", left, top, width: size, height: size },
      motion: { drive: { translateX: along(x, steps(across, YAW_EDGES)), translateY: along(y, steps(down, PITCH_EDGES)) } },
      children: [{
        type: "Stack", style: fill,
        motion: {
          enter: { rotate: { k: [[0, 0], ...ring(a, [[ANTENNA.live, a.wake]], ANTENNA.live, ANTENNA.live + 6)] } },
          loop: { rotate: { k: ring(a, a.idle, 0, a.period, true), loop: true } },
          drive: { rotate: along(x, swingAlong(a, a.turn, SPIN.reach + SPIN.rubber)) },
        },
        children: [{
          type: "Stack", style: fill,
          // tipped down they splay apart first, tipped up they close
          motion: { drive: { rotate: along(y, swingAlong(a, side === "L" ? a.tip : -a.tip, SPIN.reach + SPIN.rubber)) } },
          children: [sheetIn(`antenna-${side.toLowerCase()}`, { position: "absolute", left: -left, top: -top }, {
            drive: { translateX: along(x, steps((v) => -across(v), YAW_EDGES)), translateY: along(y, steps((v) => -down(v), PITCH_EDGES)) },
          })],
        } as Node],
      } as Node],
    } as Node;
  };
  return {
    type: "Stack",
    style: { position: "absolute", left: -PARK, top: 0, width: F, height: H },
    motion: { enter: { opacity: { k: [[0, 0], [ANTENNA.live, 1, "step"]] } }, drive: { translateX: unpark(x) } },
    children: [sheetIn("cut", { position: "absolute", left: 0, top: 0 }), antenna("L"), antenna("R")],
  } as Node;
}

/**
 * THE HEAD STAYS PUT. Given as the page's `pinned` (kit.ts page), so it sits over the scroll on both clients — on the phone
 * above its Screen, in the window above its column — and the thread or the list moves under it. In the body it scrolled away
 * with the first swipe, switch and all. The page's own side room, so it lines up with what is under it.
 */
export function pinnedHead(ctx: BotsCtx, head: Node): Node {
  return ctx.client === "desktop"
    ? col([col([head], { width: "100%", maxWidth: DESK_COLUMN })], { paddingTop: 28, paddingHorizontal: 48, flexShrink: 0, backgroundColor: C.paper })
    : col([head], { paddingTop: HEAD.padTop, paddingHorizontal: HEAD.padX, flexShrink: 0, backgroundColor: C.paper });
}

/** One of Talk's chats (botsBots/sessions.ts Session), as Talk's GET sends them for the head's card. */
export interface TalkSession { id: string; title: string; startedAt: number; touchedAt: number }

/**
 * Talk's head. `dots`: the name plate, even for a build that draws the face (where the face would not be where the launch lands).
 * `sessions`: Talk's chats, newest first, and the one Talk is showing: the head then has its balloon button and the card.
 */
export interface HeadOn {
  mode: Mode; dots?: boolean; sessions?: { list: TalkSession[]; current: string | null };
  /** Talk's other two doors, where they are on for this person and this phone: a video call, and a meeting in the room. */
  video?: boolean;
  room?: boolean;
}

/** Where the card of chats is open: page state. */
export const SESSIONS_OPEN = "talkChatsOpen";
/** The most chats the card lists (the store keeps more; search finds them). */
export const SESSIONS_SHOWN = 30;
const openChats: ActionSpec = { kind: "setState", path: SESSIONS_OPEN, value: true };
const shutChats: ActionSpec = { kind: "setState", path: SESSIONS_OPEN, value: false };
/** The session routes (routes/bots/botsBots.ts): carry one on, or start one. Talk reads the current one, so a refresh shows it. */
const SESSION_HERE = (id: string): string => `/v1/botsapp/bots/session/${encodeURIComponent(id)}/here`;
const SESSIONS_NEW = "/v1/botsapp/bots/sessions/talk";
const reload: ActionSpec = { kind: "refresh" };
const failed: ActionSpec = { kind: "toast", message: "That didn't go through. Try again.", tone: "error" };

/**
 * THE BALLOON: one balloon on its string, at the head's right edge, which opens the card of chats. Only on Talk (Xobe's tab):
 * modeHead draws it only when it is given the chats, and only Talk gives them.
 */
function chatsButton(): Node {
  return headButton("balloon", openChats, "Your chats");
}

/**
 * MAKE A BOT: a plus at the head's left edge, opposite the balloon, which opens the make screen (one sentence is enough).
 * Only on Talk, beside the chats: Xobe is where a bot is asked for, so making one is a tap from where you are.
 */
function makeButton(): Node {
  return headButton("plus", open(SCREENS.make), "Make a bot");
}

/** Where the meeting's toast is on: page state (glyphs.ts movingMark `toast`). */
const ROOM_TOAST = "roomToast";
/**
 * A tap on the mugs: they toast, and then the page goes where the tap leads. The wait is the toast's own length; a second tap
 * while it is on does nothing, so the screen is not opened twice.
 */
const afterToast = (then: ActionRef): ActionSpec => ({
  kind: "condition", if: { falsy: ROOM_TOAST },
  then: seq({ kind: "setState", path: ROOM_TOAST, value: true }, { kind: "delay", ms: TOAST_MS } as ActionSpec, { kind: "setState", path: ROOM_TOAST, value: false }, then as ActionSpec),
});

/**
 * One round button of the head: the balloon's size and edge, so the two sides match. `alive`: a phone that plays the motion
 * block, whose call button blinks and whose mugs steam, and toast before the tap is followed (kit.ts canGlyphMotion).
 */
function headButton(name: Parameters<typeof icon>[0] | Extract<MarkName, "videoCall" | "meeting">, onPress: ActionRef, label: string, alive = false): Node {
  // The video call and the meeting are two-tone marks (glyphs.ts `mark`): Xobe as the camera, and two mugs.
  const isMark = name === "videoCall" || name === "meeting";
  const glyph = !isMark ? icon(name, { size: 20, color: C.ink })
    : alive ? movingMark(name, { size: 22, color: C.ink, ...(name === "meeting" ? { toast: ROOM_TOAST } : {}) })
      : mark(name, { size: 22, color: C.ink });
  return labelled(box([glyph], {
    width: HEAD.button, height: HEAD.button, borderRadius: HEAD.button / 2, alignItems: "center", justifyContent: "center",
    borderWidth: 1, borderColor: C.line, backgroundColor: C.paper, flexShrink: 0,
  }, alive && name === "meeting" ? afterToast(onPress) : onPress), label);
}

/** One chat in the card: its name (from its first words), when it was last going, and a tick on the one Talk is showing. */
function chatLine(ctx: BotsCtx, s: TalkSession, here: boolean): Node {
  const name = s.title.trim() || "New chat";
  const go: ActionSpec = call("POST", SESSION_HERE(s.id), {}, { ok: reload, fail: failed });
  return labelled(row([
    col([
      text(name, { size: 15, weight: here ? 600 : 500, lineHeight: 20, lines: 1 }),
      meta(agoWords(s.touchedAt, ctx.live.now, ctx.tzOffsetMinutes), { size: 12, lines: 1 }),
    ], { gap: 1, flexGrow: 1, flexShrink: 1, minWidth: 0 }),
    ...(here ? [icon("check", { size: 18, color: C.ink })] : []),
  ], { gap: 12, alignItems: "center", minHeight: 52, paddingVertical: 6 }, here ? shutChats : seq(shutChats, go)), here ? `${name}, open now` : `Open ${name}`);
}

/**
 * THE CARD OF CHATS: every chat with Xobe, newest first, the one on screen ticked, and Start new. A chat tapped becomes the
 * current one (session/:id/here) and Talk, which shows the current one, refreshes onto it; Start new opens a session, which is
 * then the current one, so Talk refreshes empty and what is said next goes there. Over the screen where the build draws an
 * overlay card, with its way out at the top; under the head in a plain card elsewhere, so every build has it.
 */
function chatsCard(ctx: BotsCtx, on: NonNullable<HeadOn["sessions"]>): Node[] {
  const desk = ctx.client === "desktop";
  // A chat nothing has been said in yet has no name (sessions.ts names it from the first words): it is not listed, and while
  // Talk is on one, Start new is that one, so a second tap never makes a pile of empty chats.
  const fresh = on.list.some((s) => s.id === on.current && !s.title.trim());
  const startNew = button("Start new", fresh ? shutChats : seq(shutChats, call("POST", SESSIONS_NEW, {}, { ok: reload, fail: failed })), { icon: "plus", size: "md", wide: true });
  const shown = on.list.filter((s) => s.title.trim()).slice(0, SESSIONS_SHOWN);
  const lines = shown.length
    ? shown.map((s) => chatLine(ctx, s, s.id === on.current))
    : [meta("Nothing said yet. What you say starts your first chat.", { size: 13 })];
  const list = lines.length > 6 && canScroll(ctx) ? scrollBox(lines, { maxHeight: desk ? 420 : 360, gap: 2 }) : col(lines, { gap: 2 });
  if (canMove(ctx)) {
    return [when({ truthy: SESSIONS_OPEN }, botCard([cardBack(shutChats, "Close"), col([
      text("Your chats", { size: 22, weight: 700, tracking: -0.4, lineHeight: 28 }),
      list,
      startNew,
    ], { gap: 12, paddingHorizontal: 18, paddingTop: 10, paddingBottom: 16 })], {
      kind: "custom", color: C.ink, stageHeight: 72, overlay: true, width: desk ? 380 : 340, label: "Your chats", onLeave: shutChats,
    }))];
  }
  return [when({ truthy: SESSIONS_OPEN }, card([
    row([text("Your chats", { size: 17, weight: 600, lineHeight: 22 }), grow(), labelled(row([icon("close", { size: 18, color: C.meta })], { minHeight: 36, minWidth: 36, alignItems: "center", justifyContent: "center" }, shutChats), "Close")], { alignItems: "center" }),
    list,
    startNew,
  ], { gap: 8 }))];
}

/** Xobe's own Blip: the black head ("tailzu", art.ts BOT_INK), the one under every answer Xobe gives itself. */
const XOBE = "tailzu";

const XOBE_WHO = { slug: XOBE, name: "Xobe" } as const;

/** THE NAME PLATE: Xobe's Blip and its name. Not a button: Xobe is the one door, so there is nothing to switch to. */
function nameplate(ctx: BotsCtx): Node {
  const who = XOBE_WHO;
  return labelled(row([
    avatarOf(ctx, who.slug, 24),
    text(who.name, { size: 16, weight: 600, lineHeight: 20, lines: 1, style: { flexShrink: 1 } }),
  ], {
    gap: 7, alignItems: "center", minHeight: HEAD.row, paddingLeft: 6, paddingRight: 12, borderRadius: 18,
    borderWidth: 1, borderColor: C.line, backgroundColor: C.paper, marginLeft: 8, flexShrink: 1, minWidth: 0,
  }), who.name);
}

/**
 * THE FACE AT THE TOP CENTRE, for a phone that draws the faces (botFacesOn): Xobe's face. A finger turns it; a tap does nothing,
 * as there is no one else to pick.
 *
 * Where the middle comes from: the row is [grow, face slot, grow], padded HEAD.padX at both sides (pinnedHead), so the two grows
 * share what is left equally and the slot is exactly in the middle of the screen. The picture is laid in the slot so the
 * GLASSES' middle is at the look's landing: the slot's middle plus `land.x` (0, from the screen's middle), and `land.y` under the
 * safe area's top, with faceBox for the art's geometry. (A build without BotFaces reads its landing from the left: the server
 * sends it the middle of its own screen, launchFace.ts faceLookFor.)
 * Xobe wears the red face (`LaunchFace`, the one the launch lands on, as Talk opens on Xobe).
 */
function centreFace(ctx: BotsCtx): Node | null {
  const at = faceLanding(true);
  if (!at) return null;
  const { slug, name } = XOBE_WHO;
  const b = faceBox(at.land, at.rig), slotY = HEAD.padTop + (HEAD.row - HEAD.mark) / 2;
  const pt = (v: number): number => Math.round(v * 100) / 100;
  const picture: Node = {
    type: "Image",
    props: { source: faceSource(ctx, slug), contentFit: "contain", radius: 0 },
    style: { position: "absolute", left: pt(HEAD.mark / 2 + at.land.x + b.left), top: pt(at.land.y - slotY + b.top), width: pt(b.w), height: pt(b.h), borderRadius: 0 },
  };
  // A face that turns takes the finger itself; the box round it only holds its place.
  if (ctx.can.has(TURN_HEAD_COMPONENT) || ctx.can.has(TURN_FACE_COMPONENT) || canSpin(ctx)) {
    const face = turnable(ctx, labelled(picture, name), undefined, { asset: botFaceAsset(ctx, slug), into: "faceHead" });
    return box([face], { width: HEAD.mark, height: HEAD.mark, flexShrink: 0, overflow: "visible" });
  }
  return labelled(box([picture], { width: HEAD.mark, height: HEAD.mark, flexShrink: 0, overflow: "visible" }), name);
}

/**
 * THE HEAD Talk opens with. On a phone that draws the bots' faces (BotFaces), the face of whom you are talking to, alone,
 * in the middle of the row: the launch lands on it; no name is written, the face says who it is. Everywhere else (an older
 * build, the window, and a head that keeps `dots`), the name plate alone. Nothing else is
 * in the row: search and the profile left it, and the way to your people and spaces is in Activities' header.
 */
export function modeHead(ctx: BotsCtx, on: Mode | HeadOn): Node {
  const o: HeadOn = typeof on === "string" ? { mode: on } : on;
  const desk = ctx.client === "desktop";
  const centred = !o.dots && botFacesOn(ctx) ? centreFace(ctx) : null;
  // The balloon, at the right edge, on Talk only; with the face in the middle, a space as wide on the left keeps it there.
  const chats = o.sessions ? chatsButton() : null;
  // Make a bot, at the left edge on Talk: the same size as the balloon, so the face stays in the middle between them.
  const make = chats ? makeButton() : null;
  // A video call (beside Make a bot) and a meeting in the room (beside the chats), each where it is on: the two sides stay as wide as
  // each other, so the face stays at the middle (an empty space stands in for one that is not there).
  const alive = canGlyphMotion(ctx);
  const video = chats && o.video ? headButton("videoCall", open(SCREENS.videoCall), "Video call with Xobe", alive) : null;
  const inRoom = chats && o.room ? headButton("meeting", open(SCREENS.room), "Meeting in the room", alive) : null;
  const space = (): Node => box([], { width: HEAD.button, height: HEAD.button, flexShrink: 0 });
  const left = [...(make ? [make] : []), ...(video ? [video] : inRoom ? [space()] : [])];
  const right = [...(inRoom ? [inRoom] : video ? [space()] : []), ...(chats ? [chats] : [])];
  // The row is padded alike on both sides (pinnedHead), so two equal grows put the slot's middle at the screen's middle.
  const head = centred
    ? row([...left, grow(), centred, grow(), ...right], { gap: HEAD.gap, alignItems: "center", paddingBottom: 10 })
    : row([nameplate(ctx), ...(chats ? [grow(), make!, ...(video ? [video] : []), ...(inRoom ? [inRoom] : []), chats] : [])], { gap: 10, alignItems: "center", paddingBottom: desk ? 8 : 10 });
  return col([head, ...(o.sessions ? chatsCard(ctx, o.sessions) : [])], { gap: 8 });
}
