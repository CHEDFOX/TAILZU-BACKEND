/**
 * THE HEAD OF TALK AND XODE: the mark, THE BOT SWITCHER, and the person's quiet buttons on the right (docs/talk-door.md
 * "One chat each").
 *
 * Talk opens on Xobe, every bot's one chat. The switcher beside the mark says who you are talking to — Xobe, a bot, or Xode —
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
import { BOT_FACES_CAPABILITY, LAUNCH_FACE_ASSET, LAUNCH_FACE_CAPABILITY, LAUNCH_HEAD_ASSET, TURN_FACE_COMPONENT, faceAssetFor, type ActionRef, type ActionSpec, type Node } from "../../../../../../shared/types/sdui.js";
import { slashBots } from "../../../../botsBots/talkWords.js";
import { botFacesServed, faceBox, faceLanding } from "../../../phone/launchFace.js";
import {
  type BotsCtx, C, DESK_COLUMN, SCREENS, appMark, botCard, box, canMove, canScroll, card, col, grow, hasSpaces, icon, labelled, meta, open, roundButton, row,
  scrollBox, seq, text, toTab, when,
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
 * area's top), the row's height (the switcher's, the tallest thing in it) and the box the mark has at the row's left, centred
 * on the row. The launch lands on the face drawn in that box (faceMark), and it knows where the box is only from these numbers,
 * so nothing else in this head may say 12, 20, 36 or 30 for them.
 */
export const HEAD = { padX: 20, padTop: 12, row: 36, mark: 30, button: 34, gap: 10 } as const;

/**
 * A BUILD THAT SAYS BOTH LaunchFace AND BotFaces (and is served a face look with a centre landing): the head is the new one. Any
 * other build, and the window, keeps the head, the picker's faces and the answer's line exactly as they were.
 */
export function botFacesOn(ctx: BotsCtx): boolean {
  return ctx.client === "phone" && ctx.can.has(LAUNCH_FACE_CAPABILITY) && ctx.can.has(BOT_FACES_CAPABILITY) && botFacesServed();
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
    props: { source: { asset: botFaceAsset(ctx, slug, o.colour) }, contentFit: "contain", radius: 0, ...(o.label ? { accessibilityLabel: o.label } : {}) },
    style: { width: size, height: size, flexShrink: 0, borderRadius: 0 },
  };
  return o.turn ? turnable(ctx, image) : image;
}

/**
 * THE FACE AS A HEAD YOU CAN TURN, for a build that draws TurnFace (shared/types/sdui.ts): the same picture in the same box, which
 * a finger turns and which swings back to rest by itself, with the back of the head behind it. `onPress` goes on the face itself,
 * not on a box round it, so the phone can tell a tap from a turn. Any other build gets the picture as it was.
 */
export function turnable(ctx: BotsCtx, image: Node, onPress?: ActionRef): Node {
  if (ctx.client !== "phone" || !ctx.can.has(TURN_FACE_COMPONENT)) return image;
  return {
    type: TURN_FACE_COMPONENT,
    props: { ...(image.props ?? {}), back: { asset: LAUNCH_HEAD_ASSET } },
    ...(image.style ? { style: image.style } : {}),
    ...(onPress ? { on: { onPress } } : {}),
    fallback: image,
  };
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
 * Who the head says you are talking to: Xode, the bot chosen, or Xobe. `dots`: keep the dotted mark even for a build that
 * has the face: where the head is not pinned at the top (Xode's setup stage draws it lower, so the face would not be where the
 * launch lands), and Xobe's welcome, which fades the whole head in later (a launch that flew to the face would land on nothing).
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
 * THE BOT'S FACE where the dotted mark was, for a build that says LaunchFace (the launch ends on it, phone/launchFace.ts); null
 * for every other build, for the window, and while the server has no face look or no art geometry: the head then draws the
 * dotted mark as it always did.
 *
 * It does what the dotted mark did (kit appMark): a tap opens the person's people and spaces, and with Spaces off it opens
 * nothing. Its box is the one the mark had (HEAD.mark, at the row's left, centred on the row) so nothing else in the row moves;
 * the picture is bigger than the box (the head's antennas and ears) and is laid in it so the GLASSES' middle is at the look's
 * `land`, in points from the screen's left and the safe area's top, and the glass is `land.width` wide: exactly where the launch lands them.
 * The picture is the build's own (`asset`, there on first paint), and the app holds it back (opacity 0) while the launch is
 * still flying to it, then shows it under the launch's identical face (app/src/sdui/components/Image.tsx).
 *
 * THE LIGHT THEME ONLY, on purpose: the Bots app's pages are white whatever the phone's setting (BOTS_THEME, `paper`), so the
 * head is always black on white. Were a page ever dark, the face's own rim light is what would keep it from vanishing.
 */
export function faceMark(ctx: BotsCtx): Node | null {
  if (ctx.client !== "phone" || !ctx.can.has(LAUNCH_FACE_CAPABILITY)) return null;
  const at = faceLanding();
  if (!at) return null;
  const b = faceBox(at.land, at.rig), slotY = HEAD.padTop + (HEAD.row - HEAD.mark) / 2;
  const pt = (v: number): number => Math.round(v * 100) / 100;
  const open2 = hasSpaces(ctx) ? open(SCREENS.spaces) : undefined;
  const label = open2 ? "Your people and spaces" : "X0 Bot";
  const picture: Node = {
    type: "Image",
    props: { source: { asset: LAUNCH_FACE_ASSET }, contentFit: "contain", radius: 0, accessibilityLabel: label },
    style: { position: "absolute", left: pt(at.land.x - HEAD.padX + b.left), top: pt(at.land.y - slotY + b.top), width: pt(b.w), height: pt(b.h), borderRadius: 0 },
  };
  const slot = box([picture], { width: HEAD.mark, height: HEAD.mark, flexShrink: 0, overflow: "visible" }, open2);
  return open2 ? labelled(slot, label) : slot;
}

/** Fixed room of a width, in a row. */
const spacerOf = (w: number): Node => ({ type: "Stack", style: { width: w, height: 1, flexShrink: 0 } });

/**
 * THE FACE AT THE TOP CENTRE, for a BotFaces phone (botFacesOn): the face of who you are talking to, which opens the bot picker.
 *
 * Where the middle comes from: the row is [spacer, grow, face slot, grow, search, you] with the same gap between each, padded
 * HEAD.padX at both sides. The two grows share what is left equally, so the slot is exactly in the middle of the row (and so of
 * the screen, the padding being the same both sides) when what is left of it, spacer and gap, is as wide as what is right of it,
 * the two buttons and the gap between them; the spacer is that: 2 * button + gap, from the same constants the buttons use. The
 * picture is laid in the slot so the GLASSES' middle is at the look's landing: the slot's middle plus `land.x` (0, from the
 * screen's middle), and `land.y` under the safe area's top, with faceBox for the art's geometry as faceMark does.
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
    props: { source: { asset: botFaceAsset(ctx, slug) }, contentFit: "contain", radius: 0 },
    style: { position: "absolute", left: pt(HEAD.mark / 2 + at.land.x + b.left), top: pt(at.land.y - slotY + b.top), width: pt(b.w), height: pt(b.h), borderRadius: 0 },
  };
  const label = `Talking to ${name}. Switch bot`, pick: ActionSpec = { kind: "setState", path: SWITCHING, value: true };
  // A face that turns takes the tap itself (TurnFace tells a tap from a turn); the box round it then only holds its place.
  if (ctx.can.has(TURN_FACE_COMPONENT)) {
    const face = turnable(ctx, labelled(picture, label), pick);
    return box([face], { width: HEAD.mark, height: HEAD.mark, flexShrink: 0, overflow: "visible" });
  }
  return labelled(box([picture], { width: HEAD.mark, height: HEAD.mark, flexShrink: 0, overflow: "visible" }, pick), label);
}

/**
 * THE HEAD both pages open with: the mark (the way to your people and spaces), the switcher, and on the right search and you —
 * so the switcher stands in exactly the same place on either side. `on`: who it says you are talking to (Talk: Xobe or the
 * bot chosen; Xode's pages: Xode).
 */
export function modeHead(ctx: BotsCtx, on: Mode | HeadOn): Node {
  const o: HeadOn = typeof on === "string" ? { mode: on } : on;
  const desk = ctx.client === "desktop";
  const working = ctx.live.bots.filter((b) => b.working).map((b) => b.color);
  const quiet = (glyph: "search" | "person", onPress: ActionRef, label: string) => roundButton(glyph, onPress, { size: desk ? 36 : HEAD.button, light: true, label });
  const centred = !o.dots && botFacesOn(ctx) ? centreFace(ctx, o) : null;
  const head = centred
    // The face in the middle, the person's two buttons at the right, and a spacer as wide as them at the left so the middle is the screen's.
    ? row([spacerOf(HEAD.button * 2 + HEAD.gap), grow(), centred, grow(), quiet("search", open(SCREENS.search), "Search everything"), quiet("person", open(SCREENS.you), "Profile and settings")],
      { gap: HEAD.gap, alignItems: "center", paddingBottom: 10 })
    : row([
      (o.dots ? null : faceMark(ctx)) ?? appMark(ctx, desk ? 34 : HEAD.mark, working),
      switcher(ctx, o),
      grow(),
      quiet("search", open(SCREENS.search), "Search everything"),
      quiet("person", open(SCREENS.you), "Profile and settings"),
    ], { gap: 10, alignItems: "center", paddingBottom: desk ? 8 : 10 });
  return col([head, ...switchCard(ctx, o)], { gap: 8 });
}
