/**
 * THE HEAD OF TALK AND XODE: THE BOT SWITCHER, or on a phone that draws the bots' faces, the face of whom you talk to in the
 * middle, which opens the same card (docs/talk-door.md "One chat each").
 *
 * Talk opens on Xobe, every bot's one chat. The switcher (or the face) says who you are talking to — Xobe, a bot, or Xode —
 * and a tap on it opens a card of all of them. Pick a bot and Talk is that bot's own chat: the whole of it, every session, a
 * line where each began, with the same box ("/" names another bot, "@" a person). Pick Xobe and it is Xobe's again; pick
 * Xode and Xode's page takes Talk's place, as the old pill did. It used to be two pills, Xobe and Xode, and a balloons button
 * for "Your conversations"; there are no other conversations now — every bot keeps one chat throughout — so both are gone.
 *
 * Switching SWAPS, never stacks:
 *   - to a bot: Talk again, in its own place, with that bot chosen (`root` starts it afresh in the window; `replace` takes the
 *     phone's top). A tab root takes no params, so the bot rides on this one screen; the Talk tab itself is always Xobe's.
 *   - to Xobe: the Talk tab (switchTab), which every build answers with Talk alone on the stack.
 *   - to Xode: Xode as a place of its own, in Talk's place.
 * Back on any of them is therefore never a way to another, nor to Bots.
 */
import { BOT_FACES_CAPABILITY, LAUNCH_FACE_CAPABILITY, LAUNCH_HEAD_ASSET, TURN_FACE_COMPONENT, faceAssetFor, type ActionRef, type ActionSpec, type Node } from "../../../../../../shared/types/sdui.js";
import { slashBots } from "../../../../botsBots/talkWords.js";
import { botFacesServed, faceBox, faceLanding } from "../../../phone/launchFace.js";
import {
  type BotsCtx, C, DESK_COLUMN, SCREENS, botCard, box, canMove, canScroll, card, col, grow, icon, labelled, meta, row,
  hasBlock, scrollBox, seq, text, toTab, when,
} from "../../kit.js";
import { cardBack } from "../firstRun/parts.js";
import { colourNameOf } from "../../palette.js";
import { avatarOf, colorOf } from "./parts.js";

export type Mode = "talk" | "code";

/** Where the switcher's card is open: page state, on Talk and on Xode's pages alike. */
export const SWITCHING = "switchingBot";

/** To Xode, in Talk's place. */
export const toXode: ActionSpec = { kind: "navigate", screenId: SCREENS.code, root: true, replace: true };
/** To Talk on Xobe, alone on the stack. */
export const toTalk: ActionSpec = toTab("talk");
/** To Talk on one bot's own chat, in this screen's place (the switcher's card, on Talk or on Xode). */
export const talkTo = (slug: string): ActionSpec => ({ kind: "navigate", screenId: SCREENS.talk, params: { in: slug }, root: true, replace: true });
/**
 * From anywhere else (a bot's own page, on another tab): the Talk tab first, then that bot's chat in its place — so the Talk
 * tab is lit and Back is not a way out of it to the page you came from.
 */
export const openTalkTo = (slug: string): ActionRef => seq(toTalk, talkTo(slug));

/**
 * THE PHONE'S HEAD, IN POINTS, in one place: the room round the row (the page's side room and the room over it, under the safe
 * area's top), the row's height (the switcher's, the tallest thing in it) and the face's box, centred on the row (centreFace).
 * The launch lands on the face drawn in that box, and it knows where the box is only from these numbers, so nothing else in
 * this head may say 12, 20, 36 or 30 for them.
 */
export const HEAD = { padX: 20, padTop: 12, row: 36, mark: 30, button: 34, gap: 10 } as const;

/**
 * A PHONE THAT SAYS LaunchFace (and is served a face look with a centre landing): the head is the bot's face at the top centre,
 * the picker's lines and the answer's line wear faces, and no name is written. A build that also says BotFaces carries every
 * colour's face itself; the builds already in people's hands carry only Xobe's red one, and are drawn the others from the server
 * (faceSource), so all of it is the server's to send and no app update is needed. The window, and a phone without LaunchFace
 * (its launch has no face to fly to), keep the switcher.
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
  return o.turn ? turnable(ctx, image) : image;
}

/**
 * THE FACE AS A HEAD YOU CAN TURN: the same picture in the same box, which a finger turns and which swings back to rest by itself,
 * with the back of the head behind it. `onPress` goes on the face itself, not on a box round it, so the phone can tell a tap from
 * a turn. A build that draws TurnFace (shared/types/sdui.ts) turns it in real 3D; a phone that has the gesture and motion blocks
 * (every build in people's hands) is sent the turn as data (spun); anything else gets the picture, and the tap, as they were.
 */
export function turnable(ctx: BotsCtx, image: Node, onPress?: ActionRef): Node {
  if (ctx.client !== "phone") return image;
  if (!ctx.can.has(TURN_FACE_COMPONENT)) return canSpin(ctx) ? spun(image, onPress) : image;
  return {
    type: TURN_FACE_COMPONENT,
    props: { ...(image.props ?? {}), back: { asset: LAUNCH_HEAD_ASSET } },
    ...(image.style ? { style: image.style } : {}),
    ...(onPress ? { on: { onPress } } : {}),
    fallback: image,
  };
}

/** A phone that can be sent the turn as data: the gesture block (a finger's drag and tap) and the motion block (what follows it). */
export const canSpin = (ctx: BotsCtx): boolean => ctx.client === "phone" && hasBlock(ctx, "gesture") && hasBlock(ctx, "motion");

/**
 * HOW THE SENT TURN FEELS. A finger's drag of `perHalf` points turns the head half round (180 degrees), so about 70 points is a
 * quarter turn; up and down it tips at most `tip` degrees, never over. Let go and it springs home to facing you: a damped spring
 * of stiffness `k` and damping ratio `damp` (mass 1), slow and smooth with one soft swing past, as the TurnFace pendulum (k 28,
 * c 7.5) does. `reach` is how far the drag runs before its rubber band (`rubber` points more at most).
 */
export const SPIN = { perHalf: 143, tip: 55, reach: 150, rubber: 40, k: 28, damp: 0.71, lean: 7 } as const;
const SPIN_INTO = "face";

const r3 = (v: number): number => Math.round(v * 1000) / 1000;
/** Keyframes of `f(angle)` against the drag (points), 15 degrees apart over the whole run: the motion block reads them linearly. */
function frames(f: (a: number) => number, toAngle: (p: number) => number): number[][] {
  const out: number[][] = [];
  const end = SPIN.reach + SPIN.rubber;
  const step = SPIN.perHalf / 12;
  out.push([-end, r3(f(toAngle(-end)))]);
  for (let i = -12; i <= 12; i++) out.push([r3(i * step), r3(f(toAngle(i * step)))]);
  out.push([end, r3(f(toAngle(end)))]);
  return out;
}
const turnOf = (p: number): number => Math.max(-Math.PI, Math.min(Math.PI, (p / SPIN.perHalf) * Math.PI));
const tipOf = (p: number): number => Math.max(-1, Math.min(1, p / SPIN.perHalf)) * (SPIN.tip * Math.PI / 180);
/** cos, kept off exactly 0: a scale of nothing is a flat matrix some phones will not draw. */
const squash = (a: number): number => { const c = Math.cos(a); return Math.abs(c) < 0.02 ? (c < 0 ? -0.02 : 0.02) : c; };

/**
 * One side of the head (front or back) as the turn moves it. Across: its width is the turn's cosine (it goes edge-on at a
 * quarter turn and, past it, is drawn mirrored, as the far side of a head is), leaning a little with the turn's sine for depth;
 * up and down the same with the tip. The front shows while facing you (|turn| under 90 degrees), the back after.
 */
function side(n: Node, front: boolean): Node {
  const x = `ui.${SPIN_INTO}.x`, y = `ui.${SPIN_INTO}.y`;
  const q = SPIN.perHalf / 2, end = SPIN.reach + SPIN.rubber;
  const on = (facing: boolean): number => (facing === front ? 1 : 0);
  return {
    ...n,
    style: { position: "absolute", left: 0, top: 0, width: "100%", height: "100%", borderRadius: 0 },
    motion: { drive: {
      scaleX: { by: x, k: frames(squash, turnOf) },
      skewY: { by: x, k: frames((a) => Math.sin(a) * -SPIN.lean, turnOf) },
      // A hard switch at the quarter turn, where both sides are edge-on: a step, not a fade.
      opacity: { by: x, k: [[-end, on(false)], [-q - 0.01, on(false)], [-q, on(true)], [q, on(true)], [q + 0.01, on(false)], [end, on(false)]] },
      scaleY: { by: y, k: frames(Math.cos, tipOf) },
      skewX: { by: y, k: frames((a) => Math.sin(a) * SPIN.lean, tipOf) },
    } },
  } as Node;
}

/**
 * THE TURN, SENT AS DATA for a phone without TurnFace: a box in the picture's place takes the finger (a tap, and a drag both ways
 * into `ui.face`), and never moves itself, so a tap is never taken for a turn and the turn never runs off the finger; inside it
 * the front (the picture as it was) and the back of the head (served by address), each turned by the drag on the phone's own UI
 * thread. Let go and the drag springs home to 0 (SPIN). The tap is a gesture of its own on the same box: the phone gives a touch
 * to the tap only while it has not moved, and to the drag once it has.
 */
export function spun(image: Node, onPress?: ActionRef): Node {
  const st = (image.style ?? {}) as Record<string, unknown>;
  const { accessibilityLabel, ...pic } = (image.props ?? {}) as Record<string, unknown>;
  const front = side({ ...image, props: pic }, true);
  const back = side({ type: "Image", props: { source: { url: faceUrl("head") }, contentFit: pic.contentFit ?? "contain", radius: 0 } }, false);
  return {
    type: "Stack",
    props: { ...(typeof accessibilityLabel === "string" ? { accessibilityLabel } : {}), ...(onPress ? { accessibilityRole: "button" } : {}) },
    style: { ...st, overflow: "visible" },
    gestures: [
      ...(onPress ? [{ kind: "tap", do: onPress }] : []),
      { kind: "drag", into: SPIN_INTO, axis: "both", min: -SPIN.reach, max: SPIN.reach, snap: [0], rubber: SPIN.rubber, projectMs: 0, springK: SPIN.k, springDamp: SPIN.damp },
    ],
    children: [back, front],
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

/**
 * Who the head says you are talking to: Xode, the bot chosen, or Xobe. `dots`: the switcher, even for a build that draws the
 * face, where the head is not pinned at the top (Xode's setup stage draws it lower, so the face would not be where the launch lands).
 */
export interface HeadOn { mode: Mode; bot?: { slug: string; name: string } | null | undefined; dots?: boolean }

/** Xobe's own Blip: the black head ("tailzu", art.ts BOT_INK), the one under every answer Xobe gives itself. */
const XOBE = "tailzu";

/**
 * THE SWITCHER: who you are talking to, its Blip, and a chevron. Xobe wears its own black head, a bot and Xode theirs, so
 * the one you are on is a face as well as a name.
 */
function switcher(ctx: BotsCtx, on: HeadOn): Node {
  const slug = on.mode === "code" ? "code" : on.bot?.slug ?? XOBE;
  const name = on.mode === "code" ? "Xode" : on.bot?.name ?? "Xobe";
  return labelled(row([
    avatarOf(ctx, slug, 24),
    text(name, { size: 16, weight: 600, lineHeight: 20, lines: 1, style: { flexShrink: 1 } }),
    icon("down", { size: 16, color: C.meta }),
  ], {
    gap: 7, alignItems: "center", minHeight: HEAD.row, paddingLeft: 6, paddingRight: 10, borderRadius: 18,
    borderWidth: 1, borderColor: C.line, backgroundColor: C.paper, marginLeft: 8, flexShrink: 1, minWidth: 0,
  }, { kind: "setState", path: SWITCHING, value: true }), `Talking to ${name}. Switch to another bot`);
}

/** The card's way out, and what every choice does first. */
const shut: ActionSpec = { kind: "setState", path: SWITCHING, value: false };

/** One line of the card: the face, the name, what it is for, and a tick on the one you are on. */
function choice(face: Node, name: string, line: string, here: boolean, go: ActionRef): Node {
  return labelled(row([
    face,
    col([
      text(name, { size: 15, weight: 600, lineHeight: 20, lines: 1 }),
      ...(line ? [meta(line, { size: 12, lines: 1 })] : []),
    ], { gap: 1, flexGrow: 1, flexShrink: 1, minWidth: 0 }),
    ...(here ? [icon("check", { size: 18, color: C.ink })] : []),
  ], { gap: 12, alignItems: "center", minHeight: 52, paddingVertical: 6 }, here ? shut : seq(shut, go)), here ? `${name}, where you are` : `Talk to ${name}`);
}

/**
 * THE CARD OF EVERY BOT, each with its Blip: Xobe first (the default, every bot in one chat), then each of the person's own, then Xode. Over the
 * screen where the build draws an overlay card (motion), with its way out at the top (firstRun/parts.ts cardBack); under the
 * head in a plain card elsewhere, so every build can switch.
 */
function switchCard(ctx: BotsCtx, on: HeadOn): Node[] {
  const xobe = on.mode === "talk" && !on.bot;
  // A BotFaces phone: each line wears that bot's face (its colour's glasses) where the others have the Blip.
  const face = (slug: string): Node => (botFacesOn(ctx) ? botFace(ctx, slug, 32) : avatarOf(ctx, slug, 32));
  const lines: Node[] = [
    choice(face(XOBE), "Xobe", "Every bot, one chat", xobe, toTalk),
    ...slashBots(ctx.live.bots).map((b) => choice(face(b.slug), b.name, b.purpose, on.mode === "talk" && on.bot?.slug === b.slug, talkTo(b.slug))),
    choice(face("code"), "Xode", "Your code: projects and jobs", on.mode === "code", toXode),
  ];
  const desk = ctx.client === "desktop";
  // A person with many bots: the list scrolls in its own box where the build can, so the card never runs off the screen.
  const list = lines.length > 7 && canScroll(ctx) ? scrollBox(lines, { maxHeight: desk ? 460 : 400, gap: 2 }) : col(lines, { gap: 2 });
  if (canMove(ctx)) {
    return [when({ truthy: SWITCHING }, botCard([cardBack(shut, "Close"), col([
      text("Talk to", { size: 22, weight: 700, tracking: -0.4, lineHeight: 28 }),
      list,
    ], { gap: 10, paddingHorizontal: 18, paddingTop: 10, paddingBottom: 16 })], {
      kind: "custom", color: C.ink, stageHeight: 72, overlay: true, width: desk ? 380 : 340, label: "Talk to a bot", onLeave: shut,
    }))];
  }
  return [when({ truthy: SWITCHING }, card([
    row([text("Talk to", { size: 17, weight: 600, lineHeight: 22 }), grow(), labelled(row([icon("close", { size: 18, color: C.meta })], { minHeight: 36, minWidth: 36, alignItems: "center", justifyContent: "center" }, shut), "Close")], { alignItems: "center" }),
    list,
  ], { gap: 2 }))];
}


/**
 * THE FACE AT THE TOP CENTRE, for a phone that draws the faces (botFacesOn): the face of who you are talking to, which opens the
 * bot picker.
 *
 * Where the middle comes from: the row is [grow, face slot, grow], padded HEAD.padX at both sides (pinnedHead), so the two grows
 * share what is left equally and the slot is exactly in the middle of the screen. The picture is laid in the slot so the
 * GLASSES' middle is at the look's landing: the slot's middle plus `land.x` (0, from the screen's middle), and `land.y` under the
 * safe area's top, with faceBox for the art's geometry. (A build without BotFaces reads its landing from the left: the server
 * sends it the middle of its own screen, launchFace.ts faceLookFor.)
 * Xobe wears the red face (`LaunchFace`, the one the launch lands on, as Talk opens on Xobe), a bot its colour's, Xode's pages moss.
 */
function centreFace(ctx: BotsCtx, on: HeadOn): Node | null {
  const at = faceLanding(true);
  if (!at) return null;
  const slug = on.mode === "code" ? "code" : on.bot?.slug ?? XOBE;
  const name = on.mode === "code" ? "Xode" : on.bot?.name ?? "Xobe";
  const b = faceBox(at.land, at.rig), slotY = HEAD.padTop + (HEAD.row - HEAD.mark) / 2;
  const pt = (v: number): number => Math.round(v * 100) / 100;
  const picture: Node = {
    type: "Image",
    props: { source: faceSource(ctx, slug), contentFit: "contain", radius: 0 },
    style: { position: "absolute", left: pt(HEAD.mark / 2 + at.land.x + b.left), top: pt(at.land.y - slotY + b.top), width: pt(b.w), height: pt(b.h), borderRadius: 0 },
  };
  const label = `Talking to ${name}. Switch bot`, pick: ActionSpec = { kind: "setState", path: SWITCHING, value: true };
  // A face that turns takes the tap itself (it tells a tap from a turn); the box round it then only holds its place.
  if (ctx.can.has(TURN_FACE_COMPONENT) || canSpin(ctx)) {
    const face = turnable(ctx, labelled(picture, label), pick);
    return box([face], { width: HEAD.mark, height: HEAD.mark, flexShrink: 0, overflow: "visible" });
  }
  return labelled(box([picture], { width: HEAD.mark, height: HEAD.mark, flexShrink: 0, overflow: "visible" }, pick), label);
}

/**
 * THE HEAD both pages open with. On a phone that draws the bots' faces (BotFaces), the face of whom you are talking to, alone,
 * in the middle of the row: the launch lands on it, and a tap on it opens the picker; no name is written, the face says who it is.
 * Everywhere else (an older build, the window, Xode's setup and the welcome that keep `dots`), the switcher alone. Nothing else is
 * in the row: search and the profile left it, and the way to your people and spaces is in Activities' header.
 */
export function modeHead(ctx: BotsCtx, on: Mode | HeadOn): Node {
  const o: HeadOn = typeof on === "string" ? { mode: on } : on;
  const desk = ctx.client === "desktop";
  const centred = !o.dots && botFacesOn(ctx) ? centreFace(ctx, o) : null;
  // The row is padded alike on both sides (pinnedHead), so two equal grows put the slot's middle at the screen's middle.
  const head = centred
    ? row([grow(), centred, grow()], { gap: HEAD.gap, alignItems: "center", paddingBottom: 10 })
    : row([switcher(ctx, o)], { gap: 10, alignItems: "center", paddingBottom: desk ? 8 : 10 });
  return col([head, ...switchCard(ctx, o)], { gap: 8 });
}
