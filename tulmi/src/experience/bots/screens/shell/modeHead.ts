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
import type { ActionRef, ActionSpec, Node } from "../../../../../../shared/types/sdui.js";
import { slashBots } from "../../../../botsBots/talkWords.js";
import {
  type BotsCtx, C, DESK_COLUMN, SCREENS, appMark, botCard, canMove, canScroll, card, col, grow, icon, labelled, meta, open, roundButton, row,
  scrollBox, seq, text, toTab, when,
} from "../../kit.js";
import { cardBack } from "../firstRun/parts.js";
import { avatarOf } from "./parts.js";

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
 * THE HEAD STAYS PUT. Given as the page's `pinned` (kit.ts page), so it sits over the scroll on both clients — on the phone
 * above its Screen, in the window above its column — and the thread or the list moves under it. In the body it scrolled away
 * with the first swipe, switch and all. The page's own side room, so it lines up with what is under it.
 */
export function pinnedHead(ctx: BotsCtx, head: Node): Node {
  return ctx.client === "desktop"
    ? col([col([head], { width: "100%", maxWidth: DESK_COLUMN })], { paddingTop: 28, paddingHorizontal: 48, flexShrink: 0, backgroundColor: C.paper })
    : col([head], { paddingTop: 12, paddingHorizontal: 20, flexShrink: 0, backgroundColor: C.paper });
}

/** Who the head says you are talking to: Xode, the bot chosen, or Xobe. */
export interface HeadOn { mode: Mode; bot?: { slug: string; name: string } | null | undefined }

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
    gap: 7, alignItems: "center", minHeight: 36, paddingLeft: 6, paddingRight: 10, borderRadius: 18,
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
  const lines: Node[] = [
    choice(avatarOf(ctx, XOBE, 32), "Xobe", "Every bot, one chat", xobe, toTalk),
    ...slashBots(ctx.live.bots).map((b) => choice(avatarOf(ctx, b.slug, 32), b.name, b.purpose, on.mode === "talk" && on.bot?.slug === b.slug, talkTo(b.slug))),
    choice(avatarOf(ctx, "code", 32), "Xode", "Your code: projects and jobs", on.mode === "code", toXode),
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
 * THE HEAD both pages open with: the mark (the way to your people and spaces), the switcher, and on the right search and you —
 * so the switcher stands in exactly the same place on either side. `on`: who it says you are talking to (Talk: Xobe or the
 * bot chosen; Xode's pages: Xode).
 */
export function modeHead(ctx: BotsCtx, on: Mode | HeadOn): Node {
  const o: HeadOn = typeof on === "string" ? { mode: on } : on;
  const desk = ctx.client === "desktop";
  const working = ctx.live.bots.filter((b) => b.working).map((b) => b.color);
  const quiet = (glyph: "search" | "person", onPress: ActionRef, label: string) => roundButton(glyph, onPress, { size: desk ? 36 : 34, light: true, label });
  const head = row([
    appMark(ctx, desk ? 34 : 30, working),
    switcher(ctx, o),
    grow(),
    quiet("search", open(SCREENS.search), "Search everything"),
    quiet("person", open(SCREENS.you), "Profile and settings"),
  ], { gap: 10, alignItems: "center", paddingBottom: desk ? 8 : 10 });
  return col([head, ...switchCard(ctx, o)], { gap: 8 });
}
