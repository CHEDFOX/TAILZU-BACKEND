/**
 * THE BOTS APP'S KIT: the theme and one helper per design primitive, for the phone and the window alike.
 *
 * The design is bots-design/STYLE.md and the Kit boards (Kit1: foundations and frame, Kit2: input and conversation,
 * Kit3: decisions, work, proof, system states). Every helper returns plain SDUI nodes built from the core types
 * (Stack, Text, Image, Grid, Screen, TextField, SafeArea, SVG) and the kit's four extensions (shared/types/sdui.ts,
 * "The Bots app's kit"), with explicit styles, so the phone (React Native) and the window (desktop src/app/sdui/) draw the
 * same thing. Nothing here reads data or the clock: a builder hands the kit what to draw (ctx.live, its own data).
 *
 * Read docs/bots-app.md before adding to it. The rules that keep the two clients identical:
 *   - text is set with `text()` (or a helper on it): a named Geist face per weight, fontWeight "normal", margin 0,
 *     an explicit line height. A custom face's weight is its FILE on the phone (phoneLook.ts says why).
 *   - borders are written the React Native way (borderWidth + borderColor); the window draws a width as solid on a
 *     Bots page (look "bots"). A dashed one says borderStyle "dashed".
 *   - a pressable box is a Stack with on.onPress. Never put a pressable inside a pressable: the window runs both.
 *   - images are { url } sources inside a sized box (`picture()`), so neither client guesses a size.
 *   - colour is only for bots (palette.ts). Errors, success and links are ink.
 */
import type { ActionRef, ActionSpec, BlockName, BotBuddyProps, BotCardProps, BotTileKind, BotTileSpec, BotTilesProps, BuddyAct, Condition, Node, ScreenResponse, ThemeTokens } from "../../../../shared/types/sdui.js";
import { BOT_BUDDY_COMPONENT, BOT_MOMENTS_CAPABILITY, BOT_TILES_STAGE, BOT_TILES_STRIP, BOTS_MOTION_CAPABILITY, HOME_HEAD_COMPONENTS, SDUI_SCHEMA_VERSION } from "../../../../shared/types/sdui.js";
import { idleSurprises, momentProps } from "./looks.js";
import { LIVE_VIEW_COMPONENT, OUTBOX_CAPABILITY, SITE_VIEW_COMPONENT, SITE_VIEW_SESSION, SITE_VIEW_SESSION_2, SITE_VIEW_SOCIAL, SITE_VIEW_SSO, SITE_VIEW_ACT, type LiveViewProps, type SiteViewProps } from "../../../../shared/types/sdui.js";
import { KEEP_AWAKE_CAPABILITY, PULL_BOT_CAPABILITY, SCREEN_END_CAPABILITY, SCREEN_START_CAPABILITY, TAB_AGAIN_CAPABILITY, WAKE_LISTEN_CAPABILITY, DRAG_SHEET_COMPONENT, PULL_BOT_TAP_CAPABILITY, type PullBotSpec, type WakeSpec } from "../../../../shared/types/sdui.js";
import { DRAFT_KEEP_CAPABILITY, type DraftKeepProps } from "../../../../shared/types/sdui.js";
import { BOX_PATTERN } from "../../drafts/store.js";
import { talkRealtimeFor } from "../../botsBots/talkLiveSwitch.js";
import {
  BOT_CROWD_COMPONENT, BOT_STAGE_COMPONENT, DESK_TALK_TO_CAPABILITY, DOUBLE_TAP_CAPABILITY, KIT_EXTRAS_CAPABILITY, LIVE_WORDS_COMPONENT,
  MENTION_FIELD_COMPONENT, VANISH_COMPONENT, VOICE_LIVE_CAPABILITY, type BotCrowdProps, type BotRoam, type BotStageProps, type LiveWordsProps,
  type MentionFieldProps, type TalkTo, type VanishProps,
} from "../../../../shared/types/sdui.js";
import { FONT_BRICOLAGE_CAPABILITY, PERSON_BOT_COMPONENT, type PersonBotProps } from "../../../../shared/types/sdui.js";
import { BOT_CALL_CAPABILITY, VOICE_REALTIME_CAPABILITY } from "../../../../shared/types/sdui.js";
import { BOT_PEEK_CAPABILITY, type BotPeekProps } from "../../../../shared/types/sdui.js";
import { BOX_FILES_CAPABILITY, SCROLL_X_CAPABILITY, SEND_PLANE_CAPABILITY } from "../../../../shared/types/sdui.js";
import {
  ARRIVAL_CAPABILITY, OFFLINE_SPEECH_CAPABILITY, CALENDAR_ADD_CAPABILITY, CALENDAR_READ_CAPABILITY, CONTACT_PICK_CAPABILITY, FOCUS_CAPABILITY,
  HEALTH_CAPABILITY, HEALTH_SLEEP_CAPABILITY, LOCATION_CAPABILITY, MOTION_CAPABILITY, REMINDERS_CAPABILITY,
} from "../../../../shared/types/sdui.js";
import { getConfig } from "../../config.js";
import { wallOn } from "../../wall/switch.js";
import { healthAllowed, sleepAllowed } from "../../bots/healthGate.js";
import { blipLoopFor, type BlipPose } from "./art.js";
import { blipSize, blipUrl as blipLoopUrl } from "../blipLoops.js";
import { icon, peekKey, statusMark, tabGlyph, tailzuMark, type IconName, type Mark, type TabId } from "./glyphs.js";
import { animatedTabIcon } from "./tabMotion.js";
import { vocab2 } from "../sdui2/build.js";
import type { BotsLive, LiveBot, NeedsItem } from "./live.js";
import { C, botLook, type BotLook } from "./palette.js";
import { SCREENS } from "./ids.js";
import { failed as momentFailed, SENT_ATTACHMENTS, SENT_WORDS, start as momentStart, streamed as momentStreamed, type MomentFiles } from "./askMoment.js";

export { C, PALETTE_HEX, botLook, type BotLook } from "./palette.js";
export { icon, mark, movingMark, peekKey, shapes, statusMark, tailzuMark, type IconName, type Mark, type TabId } from "./glyphs.js";
export { type BlipPose } from "./art.js";
export { SCREENS, botRoute } from "./ids.js";
export { percent, whenWords } from "../../you/usage.js";

type Style = Record<string, unknown>;

// ===================================================================== context

/** Which client a screen is built for: the phone app or the desktop window. One screen id serves both. */
export type Client = "phone" | "desktop";

/** What every Bots app builder is given (registry.ts fills it in). */
export interface BotsCtx {
  screenId: string;
  client: Client;
  /** Navigation params (navigate's `params`). Strings, numbers, booleans. */
  params: Record<string, string | number | boolean | undefined>;
  /** What is going on right now (live.ts). The tab bar and the sidebar draw it. */
  live: BotsLive;
  /**
   * Only while a screen's `load` runs beside the live reads (buildBotsScreen): the same `live`, as a promise. `ctx.live` itself is not
   * readable until it is in, so a `load` that needs it awaits this (screens/bots/talkDoor.ts loadTalk). Absent everywhere else.
   */
  liveLater?: Promise<BotsLive>;
  /** The person, when signed in. */
  user: { id: string; name?: string; email?: string } | null;
  /** What the asking build can draw (capabilities.components). */
  can: ReadonlySet<string>;
  /**
   * The vocabulary-2 blocks this client really has (sdui2/gate.ts clientVocab), EMPTY while SDUI_V2 is off. A screen that wants one
   * asks here first and builds the vocabulary-1 screen otherwise: a screen must never state `needs` for a block the asker lacks, or
   * the gate sends them "Open X0 again" instead of the page (docs/renderer.md section 4).
   */
  blocks?: ReadonlySet<string>;
  /**
   * Which phone is asking. Absent (the window, a client that does not say) reads as iOS, as experience/screens.ts does.
   *
   * Only for a decision the server must make, not for words on a screen: a card that says "Apple Health" on one and "Health
   * Connect" on the other uses `visibleIf: { platform }`, so iOS and Android are sent the same bytes.
   */
  platform?: "ios" | "android";
  /** The window's own pages that exist for it (the desk: Today, Notes, its settings). */
  desk: { pages: boolean; notes: boolean };
  tzOffsetMinutes: number;
  /**
   * The asking device's language tag ("en-IN", "pt-BR"), as capabilities.device.locale says it; absent when it did not. Only for
   * a decision the server must make about what to offer (sites/region.ts: which country's sites come first), never for words.
   */
  locale?: string;
  /**
   * The asking device's window, in points (capabilities.device, appScreens.ts viewportOf). Absent when it did not say. Only for a
   * screen whose layout must be a whole screen tall in numbers (Chamen's reel: pages a screen tall, a drag that snaps by one).
   */
  viewport?: { width: number; height: number };
  /**
   * Around whatever page this screen's builder draws, and its state: Work in space's tab on a bot's page (screens/work/workTab.ts),
   * which every page of that bot (Xode's several, Plan's two clients) gets the same way. page() applies it.
   */
  wrap?: {
    body: (body: Node[]) => Node[]; state?: Record<string, unknown>;
    /** For a page with a pinned `top`: what goes into the pinned part, and what the body becomes (the tabs' switch pins with the head). */
    split?: { top: (top: Node[]) => Node[]; body: (body: Node[]) => Node[] };
  };
  /**
   * This page is being drawn inside Xobe's chat, under the answer that led to it (inChat.ts): page() gives back its body and its buttons
   * alone, with no head, no bar and no box to type in, since the chat has its own. A screen asks it only to leave out what the chat has.
   */
  inChat?: boolean;
  /**
   * False while Spaces is switched off (SPACES_ENABLED, botsBots/spacesSwitch.ts): no screen shows a way into it (hasSpaces). Absent
   * is on, so a test's ctx draws Spaces as it always did.
   */
  spaces?: boolean;
  /**
   * False while reading files is switched off (MEDIA_INGEST, botsBots/mediaSwitch.ts): no screen offers an attach, because
   * /v1/files would answer 404 media_off after the person had already picked their file (kit canUpload). Absent is on, so a
   * test's ctx draws the attach as it always did.
   */
  files?: boolean;
}

// ===================================================================== theme

/** The faces, each a weight of Geist, under the names the apps register them by. */
export const FACE = {
  regular: "Tailzu Geist",
  medium: "Tailzu Geist Medium",
  semibold: "Tailzu Geist SemiBold",
  bold: "Tailzu Geist Bold",
  mono: "Tailzu Geist Mono",
  monoMedium: "Tailzu Geist Mono Medium",
} as const;

/**
 * The messages' face in a space (sdui 3j): Bricolage Grotesque, a weight per family as Geist's are. Only for a build that declares
 * FontBricolage (kit messageText); any other gets Geist in the same place.
 */
export const BRICOLAGE = {
  regular: "Tailzu Bricolage",
  medium: "Tailzu Bricolage Medium",
  semibold: "Tailzu Bricolage SemiBold",
} as const;

/**
 * The phone loads these at boot (bootstrap `fonts`, only for the Bots app); the window bundles the same faces. Bricolage only for a
 * build that declares FontBricolage, so no other downloads faces it never sets.
 */
export function botsFonts(o: { bricolage?: boolean } = {}): Record<string, string> {
  const base = `${process.env.PUBLIC_ORIGIN || "https://api.x0bot.com"}/fonts/`;
  return {
    [FACE.regular]: `${base}geist.ttf?v=1`,
    [FACE.medium]: `${base}geist-medium.ttf?v=1`,
    [FACE.semibold]: `${base}geist-semibold.ttf?v=1`,
    [FACE.bold]: `${base}geist-bold.ttf?v=1`,
    [FACE.mono]: `${base}geist-mono.ttf?v=1`,
    [FACE.monoMedium]: `${base}geist-mono-medium.ttf?v=1`,
    ...(o.bricolage ? {
      [BRICOLAGE.regular]: `${base}bricolage.ttf?v=1`,
      [BRICOLAGE.medium]: `${base}bricolage-medium.ttf?v=1`,
      [BRICOLAGE.semibold]: `${base}bricolage-semibold.ttf?v=1`,
    } : {}),
  };
}

/** The screen-level theme every Bots page carries: white and ink. The app's own theme stays for its other screens. */
export const BOTS_THEME: Partial<ThemeTokens> = {
  color: {
    bg: C.paper, surface: C.surface, card: C.paper, inputBg: C.paper, text: C.ink, body: C.grey70, muted: C.meta,
    label: C.meta, border: C.line, primary: C.ink, accent: C.ink, danger: C.ink,
    tabBar: C.paper, tabBarBorder: C.divider, toastInfo: C.ink, toastSuccess: C.ink, toastError: C.ink, toastText: C.paper,
  },
};

export const RADIUS = { chip: 10, card: 20, list: 18, input: 28 } as const;

// ===================================================================== text

export type Weight = 400 | 500 | 600 | 700;

export interface TextOpts {
  size?: number;
  weight?: Weight;
  color?: string;
  mono?: boolean;
  lineHeight?: number;
  /** Letter spacing in points. */
  tracking?: number;
  upper?: boolean;
  align?: "left" | "center" | "right";
  /** Clip to this many lines. */
  lines?: number;
  /** Show this state path's value instead of `content` when it has one (Text bind.content). */
  bind?: string;
  /** A plan's price: the phone shows the store's own words for this package once it answers (phone/paywall.ts storePriceOf). */
  storePrice?: { packageId: string; offeringId?: string; field?: "price" | "perMonth"; template?: string };
  style?: Style;
}

function face(weight: Weight, mono: boolean): string {
  if (mono) return weight >= 500 ? FACE.monoMedium : FACE.mono;
  return weight >= 700 ? FACE.bold : weight >= 600 ? FACE.semibold : weight >= 500 ? FACE.medium : FACE.regular;
}

/** Any run of text. Every other text helper is this with a size and a colour. */
export function text(content: string, o: TextOpts = {}): Node {
  const size = o.size ?? 15;
  return {
    type: "Text",
    props: { content, variant: "bots", ...(o.lines ? { numberOfLines: o.lines } : {}), ...(o.storePrice ? { storePrice: o.storePrice } : {}) },
    ...(o.bind ? { bind: { content: o.bind } } : {}),
    style: {
      fontFamily: face(o.weight ?? 400, !!o.mono), fontWeight: "normal", fontStyle: "normal",
      fontSize: size, lineHeight: o.lineHeight ?? Math.round(size * (o.mono ? 1.45 : 1.35)), letterSpacing: o.tracking ?? 0,
      color: o.color ?? C.ink, margin: 0, textTransform: o.upper ? "uppercase" : "none",
      ...(o.align ? { textAlign: o.align } : {}),
      // Centred and set tighter than the font: the row's full width, centred in it. Measured to its own ink, an iPhone
      // sizes such a line a little short and clips its last letters ("Welcome back, Aany").
      ...(o.align === "center" && (o.tracking ?? 0) < 0 ? { alignSelf: "stretch" } : {}),
      ...(o.style ?? {}),
    },
  };
}

/**
 * TEXT THAT STARTS WITH "@", MEANT AS THE CHARACTER AND NOT A CATALOG KEY.
 *
 * Both renderers read a prop beginning with "@" as a key into the bootstrap's copy, and a key they do not have BLANKS
 * the prop (TAILZU-FRONTEND Renderer.tsx, the window's theme.js label). So "@Mom", "@plan" or an email address written
 * as a literal came out as nothing at all. They also both read a leading "\@" as the character itself, exactly as "$"
 * is escaped in an action's text — this writes that backslash.
 *
 * Use it for any text the SERVER writes that may begin with "@". Text that comes from a person (a message, a name) is
 * bound, not a literal, and the renderers never look up a bound value, so it needs nothing.
 */
export const atText = (s: string): string => (s.startsWith("@") ? `\\${s}` : s);

/** Page title: 26/700, tracking -0.5 (the window's Home uses 32). */
export const title = (content: string, o: TextOpts = {}): Node =>
  text(content, { size: 26, weight: 700, tracking: -0.5, lineHeight: 32, ...o });

/** A smaller heading: a card's or a block's name (20/600). */
export const heading = (content: string, o: TextOpts = {}): Node =>
  text(content, { size: 20, weight: 600, tracking: -0.3, lineHeight: 26, ...o });

/** Section label: 11/600, upper case, tracking .4, meta grey. */
export const sectionLabel = (content: string, o: TextOpts = {}): Node =>
  text(content, { size: 11, weight: 600, tracking: 0.4, upper: true, color: C.meta, lineHeight: 15, ...o });

/** Body: 15, ink. */
export const body = (content: string, o: TextOpts = {}): Node => text(content, { size: 15, lineHeight: 21, ...o });

/** Meta: 12-13, grey. */
export const meta = (content: string, o: TextOpts = {}): Node =>
  text(content, { size: 12, color: C.meta, lineHeight: 16, ...o });

/** Big number: 34/700 ("64%", "Shipped."). */
export const bigNumber = (content: string, o: TextOpts = {}): Node =>
  text(content, { size: 34, weight: 700, tracking: -0.8, lineHeight: 40, ...o });

/** Code and ids: Geist Mono 12 on the surface grey. */
export function mono(content: string, o: TextOpts & { boxed?: boolean } = {}): Node {
  const t = text(content, { size: 12, mono: true, color: C.ink, lineHeight: 17, ...o });
  if (o.boxed === false) return t;
  return box([t], { background: C.surface, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2, alignSelf: "flex-start" });
}

// ===================================================================== layout

/** A column. */
export function col(children: Node[], style: Style = {}, onPress?: ActionRef): Node {
  return { type: "Stack", style: { flexDirection: "column", ...style }, children, ...(onPress ? { on: { onPress } } : {}) };
}

/** A row, centred on the cross axis unless told otherwise. */
export function row(children: Node[], style: Style = {}, onPress?: ActionRef): Node {
  return { type: "Stack", style: { flexDirection: "row", alignItems: "center", ...style }, children, ...(onPress ? { on: { onPress } } : {}) };
}

/** Any box (a column) with a style. */
export const box = (children: Node[], style: Style = {}, onPress?: ActionRef): Node => col(children, style, onPress);

/** What a screen reader says for a pressable box whose content is a picture (an icon button, a tile). */
export const labelled = (n: Node, label: string): Node => ({ ...n, props: { ...(n.props ?? {}), accessibilityLabel: label } });

/** Takes the room that is left (pushes what follows to the end). */
export const grow = (): Node => ({ type: "Stack", style: { flexGrow: 1, flexShrink: 1 } });

/** Fixed space. */
export const gap = (h: number): Node => ({ type: "Stack", style: { height: h, flexShrink: 0 } });

/** A hairline: #ededed between rows, #e6e6e6 for a card's edge. */
export const divider = (o: { color?: string; inset?: number; vertical?: boolean } = {}): Node => ({
  type: "Stack",
  style: o.vertical
    ? { width: 1, alignSelf: "stretch", backgroundColor: o.color ?? C.divider, flexShrink: 0 }
    : { height: 1, backgroundColor: o.color ?? C.divider, flexShrink: 0, ...(o.inset ? { marginLeft: o.inset } : {}) },
});

/** A grid of equal columns (2 on the phone's bot tiles, 4 in the window's). */
export function grid(children: Node[], columns: number, gapPx = 12): Node {
  return { type: "Grid", props: { columns, gap: gapPx }, children };
}

/** Wrap a node so it only shows when `cond` holds (state or flags). */
export const when = (cond: Condition, n: Node): Node => ({ ...n, visibleIf: cond });

/** A state-following style value: `{ eq: [path, value], then, else }`. */
export const whenEq = (path: string, value: unknown, then: unknown, otherwise: unknown): Record<string, unknown> =>
  ({ eq: [path, value], then, else: otherwise });

// ===================================================================== pictures

/** An image in a box of a known size. `url` is a full address (art.ts names Blip's). */
export function picture(url: string, w: number, h: number, o: { radius?: number; background?: string; fit?: "cover" | "contain"; label?: string } = {}): Node {
  return box([{
    type: "Image",
    props: { source: { url }, contentFit: o.fit ?? "contain", radius: 0, ...(o.label ? { accessibilityLabel: o.label } : {}) },
    style: { width: "100%", height: "100%", borderRadius: 0 },
  }], {
    width: w, height: h, flexShrink: 0, overflow: "hidden",
    ...(o.radius ? { borderRadius: o.radius } : {}), ...(o.background ? { backgroundColor: o.background } : {}),
  });
}

/**
 * Blip's whole body, for the big moments (STYLE.md: 140-200 tall, no circle), moving: the pose's loop (art.blipLoopFor),
 * as tall as asked and as wide as that loop's own proportions.
 */
export function blip(pose: BlipPose, height = 160): Node {
  const loop = blipLoopFor(pose, height);
  const { w, h } = blipSize(loop);
  return picture(blipLoopUrl(loop), Math.round((height * w) / h), height, { label: "Blip" });
}

// ===================================================================== bots

/**
 * A bot's avatar: its Blip head on the surface grey, or (a person's own bot) a circle in its colour with a white
 * line icon. STYLE.md: 30 in rows; 24 in chips; 40-56 on a bot's own page.
 */
export function botAvatar(bot: Pick<BotLook, "color" | "icon" | "head">, size = 30): Node {
  if (bot.head) return picture(bot.head, size, size, { radius: size / 2, background: C.surface, label: "" });
  return box([icon(bot.icon, { size: Math.round(size * 0.55), color: C.paper, weight: 1.9 })], {
    width: size, height: size, borderRadius: size / 2, backgroundColor: bot.color, alignItems: "center", justifyContent: "center", flexShrink: 0,
  });
}

/** A bot as a chip: its head and its name in a pill (Kit1, Bot identity). */
export function botChip(bot: Pick<LiveBot, "name" | "color" | "icon" | "head">, onPress?: ActionRef): Node {
  return row([botAvatar(bot, 24), text(bot.name, { size: 13, weight: 500 })], {
    gap: 8, paddingVertical: 4, paddingLeft: 4, paddingRight: 12, borderRadius: 18, borderWidth: 1, borderColor: C.line, alignSelf: "flex-start",
  }, onPress);
}

/** The line under a bot's name: what it is doing, in its colour, or its own line in grey; "Needs you" in ink. */
export function botLine(bot: LiveBot, idle: string): Node {
  // Semibold in every state, as on the living tiles; the colour says which.
  if (bot.working) return text(`Working · ${bot.doing ?? "on it"}`, { size: 12, weight: 600, color: bot.color, lines: 1 });
  if (bot.needs) return text(`Needs you · ${bot.needs === 1 ? "1 question" : `${bot.needs} things`}`, { size: 12, weight: 600, color: C.ink, lines: 1 });
  return text(idle, { size: 12, weight: 600, color: C.meta, lineHeight: 16, lines: 2 });
}

/**
 * A bot tile (Home's grid, Kit1): its icon in its colour, its status mark, its name and its line.
 * `height` 132 on the phone, 150 in the window.
 */
export function botTile(bot: LiveBot, o: { idle: string; onPress?: ActionRef; height?: number; padding?: number }): Node {
  const mark = bot.working ? statusMark("working", { color: bot.color, size: 10 })
    : bot.needs ? statusMark("needs", { size: 10 }) : null;
  return col([
    row([icon(bot.icon, { size: 26, color: bot.color, weight: 1.8 }), grow(), ...(mark ? [mark] : [])], { alignItems: "flex-start" }),
    // The name in capitals and bold, a clear gap above its line (the living tiles draw the same: BotTiles).
    col([text(bot.name, { size: 15, weight: 700, lineHeight: 20, tracking: 0.6, upper: true, lines: 1 }), botLine(bot, o.idle)], { gap: 7 }),
  ], {
    height: o.height ?? 132, padding: o.padding ?? 16, borderRadius: RADIUS.card, borderWidth: 1, borderColor: C.line,
    justifyContent: "space-between", backgroundColor: C.paper,
  }, o.onPress);
}

// ---------------------------------------------------------------- the living tiles (capability BotsMotion)

/** A build that draws BotTiles and BotCard (shared/types/sdui.ts, "The living bot tiles"). */
export const canMove = (ctx: BotsCtx): boolean => ctx.can.has(BOTS_MOTION_CAPABILITY);
/** A box that scrolls on its own inside a card: the phone's components/Scroll.tsx, the window's nodes.js "Scroll". Only to a build that draws it. */
export const SCROLL_COMPONENT = "Scroll";
export const canScroll = (ctx: BotsCtx): boolean => ctx.can.has(SCROLL_COMPONENT);
/** A build whose sheet the finger moves (shared/types/sdui.ts DragSheetProps). */
export const canDragSheet = (ctx: BotsCtx): boolean => ctx.can.has(DRAG_SHEET_COMPONENT);
/** Its children in a box of their own that scrolls (style: maxHeight, and its look). */
export const scrollBox = (children: Node[], style: Style = {}): Node => ({ type: SCROLL_COMPONENT, style: { flexDirection: "column", ...style }, children });

/**
 * SIDEWAYS (ScrollX): a row longer than the screen that the person swipes along — a month of days where seven used to
 * sit. Its own ability and not merely a style, because a build without it lays the row out DOWN the screen: a phone
 * puts a Scroll's children in its content container, where a flexDirection on the box never reaches. So ask
 * `canScrollX` first and keep whatever the screen did before for everybody else.
 */
export const canScrollX = (ctx: BotsCtx): boolean => ctx.can.has(SCROLL_X_CAPABILITY);
export const scrollRow = (children: Node[], style: Style = {}): Node =>
  ({ type: SCROLL_COMPONENT, props: { horizontal: true }, style: { flexDirection: "row", ...style }, children });

/**
 * THE WINDOW DRAWS WHAT IS ON THE MESSAGE INSIDE ITS TYPE BOX (BoxFiles): a sideways Scroll, an Image bound to state and a key over
 * a tile's corner, as the phone's box does (ask.ts boxFiles). A window that does not say it keeps the strip above its box. The
 * window's sideways Scroll comes with this name, not with ScrollX, which the window does not declare.
 */
export const canBoxFiles = (ctx: BotsCtx): boolean => ctx.can.has(BOX_FILES_CAPABILITY);
/**
 * A window whose "/" field still draws the old arrow on its send key (it does not say SendPlane): the server draws the airplane
 * over that key (ask.ts deskSendFace). The phone's field is the app's own too, but its key is not there until a word is typed and
 * sits inside the field, so nothing is laid over it: the phone gets the airplane with its over-the-air update.
 */
export const needsSendFace = (ctx: BotsCtx): boolean => ctx.client === "desktop" && !ctx.can.has(SEND_PLANE_CAPABILITY);

/** The words under a bot's name (botLine's, as plain text). */
export function botLineText(bot: LiveBot, idle: string): string {
  if (bot.working) return `Working · ${bot.doing ?? "on it"}`;
  if (bot.needs) return `Needs you · ${bot.needs === 1 ? "1 question" : `${bot.needs} things`}`;
  return idle;
}

/** The built-ins have their own play (Code juggles 0s and 1s, Keylessbord hops keys…); anyone's own bot plays with a ball. */
export function botKind(slug: string): BotTileKind {
  return slug === "code" || slug === "keybot" || slug === "plan" || slug === "travel" || slug === "notes" ? slug : "custom";
}

/** One living tile for a bot: its name, its line, its colour, its play, its state, where a tap goes. */
export function botTileSpec(bot: LiveBot, o: { idle: string; onPress?: ActionRef }): BotTileSpec {
  return {
    slug: bot.slug, name: bot.name, sub: botLineText(bot, o.idle), color: bot.color, kind: botKind(bot.slug),
    state: bot.working ? "working" : bot.needs ? "needs" : "idle", ...(o.onPress ? { action: o.onPress } : {}),
    // A made bot wears its own Blip and plays its own moment: its work one while it works (bots/blueprint look).
    ...(bot.look ? { avatar: bot.look.avatar, moment: bot.working ? bot.look.work : bot.look.moment, momentMode: "loop" as const } : {}),
  };
}

/** The Make a bot tile: a bot putting himself together from loose dots. */
export function makeTileSpec(onPress?: ActionRef): BotTileSpec {
  return { slug: "make", name: "Make a bot", sub: "Say what it should do", color: C.ink, kind: "make", state: "idle", ...(onPress ? { action: onPress } : {}) };
}

/**
 * Home's grid as living tiles (BotTiles): a tiny Blip per tile, playing on a faint fabric; a tap makes every other bot
 * look at it before the tile opens. Only for a build that can draw it (canMove); others get botTile / makeBotTile.
 * `strip`: one more tile as a full-width row under the grid, in the same world (only for canStrip).
 */
export function botTiles(tiles: BotTileSpec[], o: { columns: number; height: number; padding: number; gap: number; strip?: BotTileSpec; stripHeight?: number; surprises?: BotTilesProps["surprises"]; stage?: number; subLines?: number; nameGap?: number }): Node {
  return {
    type: "BotTiles",
    props: {
      tiles, columns: o.columns, height: o.height, padding: o.padding, gap: o.gap, faces: { regular: FACE.regular, medium: FACE.medium, semibold: FACE.semibold, bold: FACE.bold },
      ...(o.strip ? { strip: o.strip, stripHeight: o.stripHeight ?? 104 } : {}),
      ...(o.surprises ? { surprises: o.surprises } : {}),
      ...(o.stage ? { stage: o.stage, subLines: o.subLines ?? 2, ...(o.nameGap ? { nameGap: o.nameGap } : {}) } : {}),
    },
  };
}

// ---------------------------------------------------------------- looks and moments (capability BotMoments)

/** A build that plays the bots' looks and moments (the catalog, looks.ts), with the living bots. */
export const canMoments = (ctx: BotsCtx): boolean => canMove(ctx) && ctx.can.has(BOT_MOMENTS_CAPABILITY);

/**
 * A moment from the catalog (shared/bots/looks.json) for a BotBuddy, a tile or a BotCard, to spread into its props: a
 * build that plays it gets `{ moment, momentMode }`, any other the recipe's plain act (`{ act }`). An id the catalog does
 * not have: nothing (the node as it was).
 *
 *   botBuddy({ ...props, ...botMoment(ctx, "celebrate") })   { ...botTileSpec(bot, o), ...botMoment(ctx, "dance", "loop") }
 */
export function botMoment(ctx: BotsCtx, id: string, mode?: "once" | "loop"): { moment?: string; momentMode?: "once" | "loop"; act?: BuddyAct } {
  return momentProps(canMoments(ctx) ? ctx.can : new Set<string>(), id, mode);
}

/** Home's rare idle surprises (BotTiles `surprises`), as the catalog's `idle` sets them, for a build that plays them. */
export function homeSurprises(ctx: BotsCtx): BotTilesProps["surprises"] {
  return canMoments(ctx) ? idleSurprises(ctx.can) : undefined;
}

/** A build that draws a strip under the living grid (BotTilesProps.strip). */
export const canStrip = (ctx: BotsCtx): boolean => canMove(ctx) && ctx.can.has(BOT_TILES_STRIP);
/** A build that puts the bot at the top of a tile and its words under him (BotTilesProps.stage). */
export const canStage = (ctx: BotsCtx): boolean => canMove(ctx) && ctx.can.has(BOT_TILES_STAGE);

/**
 * A card with the tiny bot playing across its top (BotCard) and its steps below: each step a node with its own
 * visibleIf. `onComplete` runs when `doneWhen` holds, after the bot's small happy moment.
 */
export function botCard(steps: Node[], o: BotCardProps & { onComplete?: ActionRef; onLeave?: ActionRef }): Node {
  const { onComplete, onLeave, ...props } = o;
  // `onLeave` is the way out of an overlay card (on.onDismiss): the card draws a Back in its corner and takes a swipe to the
  // right and the phone's own back. A card without one is answered where it stands, as the permission cards are.
  const on = { ...(onComplete ? { onComplete } : {}), ...(onLeave ? { onDismiss: onLeave } : {}) };
  return { type: "BotCard", props: { ...props }, ...(Object.keys(on).length ? { on } : {}), children: steps };
}

/** A build that draws a bot's own tiny bot on its pages (BotBuddy, with BotsMotion). */
export const canBuddy = (ctx: BotsCtx): boolean => canMove(ctx) && ctx.can.has(BOT_BUDDY_COMPONENT);

/** A bot's own tiny bot on a stage of his own (BotBuddy): only for a build that draws it (canBuddy). */
export function botBuddy(o: BotBuddyProps): Node {
  return { type: "BotBuddy", props: { ...o } };
}

/**
 * A build that draws THE PEEK (BotPeek, with BotsMotion): the bot rising from behind an edge of the screen. It needs
 * the bots' looks too, because a peeker wearing his kind's default face is not the one the catalog describes.
 */
export const canPeek = (ctx: BotsCtx): boolean => canMoments(ctx) && ctx.can.has(BOT_PEEK_CAPABILITY);

/**
 * THE PEEK (BotPeek): he rises from behind one of `spots`, holds for a while, ducks back, and takes his next place
 * while he is down where nobody can see him. Only for a build that draws it (canPeek) — every other gets nothing at
 * all, so a page that wants him must still hold together without him.
 *
 * It goes in a page's `pinned`, not its body: he is drawn in a pocket at the edge of the whole screen, outside
 * whatever scrolls.
 *
 * THE ANTENNA IS THE MICROPHONE. While `liveWhen` holds he is `listen`ing, and the motion core lights his antenna
 * from the voice's own level (botTiles/core.ts: `glowTo = level * 1.2` in that act) — the same light the window's
 * Blip shows. Nothing here has to ask for the glow, and `liveMoment` is only for a page that wants something MORE
 * than the light while he listens.
 *
 * `panel`, with `veil`: what is drawn over the blurred page under him while he is live — the words as he hears them,
 * his thinking, the answer. He draws none of it himself, so what comes back can be a line or a card without a build
 * deciding which. His own press is on him; a button in the panel is not inside a pressable (lint PRESS_ON_ITSELF).
 */
export function botPeek(o: BotPeekProps & { onDismiss?: ActionRef }, panel: Node[] = []): Node {
  const { onDismiss, ...props } = o;
  return {
    type: "BotPeek", props: { ...props },
    ...(panel.length ? { children: panel } : {}),
    ...(onDismiss ? { on: { onDismiss } } : {}),
  };
}

/**
 * The bot's own tiny bot for its page's header, where the build draws it (else nothing: the header as before): its
 * colour and play, as busy as the bot is, facing the person when it needs them. `lookTo`: where the page's ask field
 * is; `thinkWhen`: the state that holds while an answer is on its way. Small: the header's height.
 */
export function headerBuddy(ctx: BotsCtx, slug: string, o: { color?: string; lookTo?: BotBuddyProps["lookTo"]; thinkWhen?: Condition; width?: number; moment?: string } = {}): Node[] {
  if (!canBuddy(ctx)) return [];
  const desk = ctx.client === "desktop";
  const bot = ctx.live.bots.find((b) => b.slug === slug);
  return [botBuddy({
    kind: botKind(slug), color: o.color ?? bot?.color ?? botLook(slug).color, life: `page.${slug}`, width: o.width ?? (desk ? 150 : 76), height: desk ? 56 : 44, size: desk ? 34 : 28,
    state: bot?.working ? "working" : bot?.needs ? "needs" : "idle",
    ...(o.lookTo ? { lookTo: o.lookTo } : {}), ...(o.thinkWhen ? { thinkWhen: o.thinkWhen } : {}),
    // A moment from the catalog, played once as the page opens (the Plan home after Done: "celebrate"); only a build that plays them.
    ...(o.moment && canMoments(ctx) ? botMoment(ctx, o.moment, "once") : {}),
  })];
}

/** A build that draws Home's header alive (WriteOn, LiveMark, HeadBar, with BotsMotion). */
export const canHead = (ctx: BotsCtx): boolean => canMove(ctx) && HOME_HEAD_COMPONENTS.every((c) => ctx.can.has(c));

/** A bold line that writes itself in, with Keylessbord's caret (WriteOn); once per app open and `once`. */
export function writeOn(content: string, o: { size: number; lineHeight: number; tracking?: number; once: string; color?: string }): Node {
  return {
    type: "WriteOn",
    props: { content, size: o.size, lineHeight: o.lineHeight, ...(o.tracking ? { tracking: o.tracking } : {}), color: o.color ?? C.ink, fontFamily: FACE.bold, caretColor: botLook("keybot").color, once: o.once },
  };
}

/** The Tailzu mark, alive (LiveMark): a ring dot lit in each working bot's colour; a tap runs `onPress`. */
export function liveMark(size: number, lit: string[], onPress?: ActionRef, label?: string): Node {
  return {
    type: "LiveMark",
    props: { size, lit: lit.slice(0, 8), label: label ?? (onPress ? "X0 Bot. Ask anything" : "X0 Bot") },
    ...(onPress ? { on: { onPress } } : {}),
  };
}

/** A compact bar over the top of the page that comes in once the page has scrolled past `at` (page()'s `pinned`). */
export function headBar(children: Node[], at: number): Node {
  return { type: "HeadBar", props: { at }, children };
}

// ---------------------------------------------------------------- a bot with a thought, a crowd, @ and /, live words (sdui 3i)

/**
 * A build that draws the new Spaces (Spaces, a space's feed, Work in space's pages): the stage, the crowd, the vanish, the @ and /
 * field and the kit's extras, with the moments. The new trees navigate with "$state.x" params (Done -> made), which the phone fills
 * only when it declares ActionParams; the window always fills them and does not declare the name, so it is asked of the phone only.
 */
export const canSpaces2 = (ctx: BotsCtx): boolean =>
  canMoments(ctx) && [BOT_STAGE_COMPONENT, BOT_CROWD_COMPONENT, VANISH_COMPONENT, MENTION_FIELD_COMPONENT, KIT_EXTRAS_CAPABILITY].every((n) => ctx.can.has(n))
  && (ctx.client === "desktop" || ctx.can.has("ActionParams"));
/**
 * Is Spaces on for this screen? Off (SPACES_ENABLED=false), nothing shows a way into it: no Space card or group tiles on Home, no
 * Spaces in You or Settings, no Work in space on a bot's page, no "Share with a space or person". Any build, old or new.
 */
export const hasSpaces = (ctx: BotsCtx): boolean => ctx.spaces !== false;
/** A build that draws Home's Ask as his thought (a tiny bot walking the bottom with "Talk freely" over him). */
export const canHomeThought = (ctx: BotsCtx): boolean => canMoments(ctx) && ctx.can.has(BOT_STAGE_COMPONENT) && ctx.can.has(KIT_EXTRAS_CAPABILITY);
/**
 * A build that listens with live words (voiceLive), draws them (LiveWords) and takes a double tap. Every voice piece (liveWords, the
 * voice actions, onDoubleTap, a tile's doubleTap, listenWhen, the "double-tap me" lines, talkTo) goes only to it: a phone whose stream
 * module is missing gets the same screens without any of them.
 */
export const canVoice = (ctx: BotsCtx): boolean =>
  ctx.can.has(VOICE_LIVE_CAPABILITY) && ctx.can.has(LIVE_WORDS_COMPONENT) && ctx.can.has(DOUBLE_TAP_CAPABILITY);
/**
 * A phone whose JS takes Nudj's calls (BOT_CALL_CAPABILITY): it draws the call screen's pieces (speak.loud and onDone, voiceLive
 * duplex, Text format "elapsed"). Every other build, and the window, gets the call as a record (screens/bots/planCall.ts).
 */
export const canCall = (ctx: BotsCtx): boolean => ctx.client === "phone" && ctx.can.has(BOT_CALL_CAPABILITY);
/**
 * A phone whose BINARY can hold a live voice call (VOICE_REALTIME_CAPABILITY, declared only by a store build that links the native
 * client). Every other build — and every older binary — gets today's turn-by-turn call, byte for byte.
 */
export const canRealtimeCall = (ctx: BotsCtx): boolean => canCall(ctx) && canVoice(ctx) && ctx.can.has(VOICE_REALTIME_CAPABILITY);
/** This client has that vocabulary-2 block, and may be sent a screen that needs it (BotsCtx.blocks; empty while SDUI_V2 is off). */
export const hasBlock = (ctx: BotsCtx, block: BlockName): boolean => !!ctx.blocks?.has(block);
/**
 * A phone that declares the `motion` block gets the tab icons that move (tabMotion.ts). The window also declares `motion`, so the
 * client is checked as well: the window's sidebar keeps the still glyphs, and a phone that does not declare the block gets the
 * page it always had, byte for byte.
 */
export const canTabMotion = (ctx: BotsCtx): boolean => ctx.client === "phone" && hasBlock(ctx, "motion");
/**
 * The same phone gets the marks that move (glyphs.ts movingMark): the call's and the voice key's eyes blink, the meeting's mugs
 * steam and toast. Every other client gets the still marks, byte for byte.
 */
export const canGlyphMotion = (ctx: BotsCtx): boolean => canTabMotion(ctx);

/** The window whose one key talks to the bot on screen while X0 is in front (ScreenResponse.talkTo). */
export const canDeskTalk = (ctx: BotsCtx): boolean => ctx.client === "desktop" && canVoice(ctx) && ctx.can.has(DESK_TALK_TO_CAPABILITY);

/**
 * THE THREE THINGS ONLY A STORE BUILD'S PHONE CAN DO (docs: perms). Each is declared by the phone's own check that the native
 * module is there, so an over-the-air update on an older binary declares none of them and no screen draws the button.
 *
 * The window never gets any of them: nothing here is drawn for `ctx.client === "desktop"`, so window renders are unchanged.
 */
/** "Use my location" on the day-starts card: one foreground fix, named by the phone's own geocoder. */
export const canLocate = (ctx: BotsCtx): boolean => ctx.client === "phone" && ctx.can.has(LOCATION_CAPABILITY) && permOn("PERM_LOCATION");
/** "Add from contacts" on the invite screens: the system's own picker, no permission. */
export const canPickContact = (ctx: BotsCtx): boolean => ctx.client === "phone" && ctx.can.has(CONTACT_PICK_CAPABILITY) && permOn("PERM_CONTACT_PICK");
/**
 * The fitness bot's "Count my workouts" row. Apple Health on iPhone (PERM_HEALTH_IOS), Health Connect on Android
 * (PERM_HEALTH_ANDROID, which also has an account list for the stage while Google's own list is still propagating: Play's review
 * account and our test accounts reach the row, nobody else does).
 */
export function canHealth(ctx: BotsCtx): boolean {
  if (ctx.client !== "phone" || !ctx.can.has(HEALTH_CAPABILITY)) return false;
  return healthAllowed(ctx.platform === "android" ? "android" : "ios", ctx.user?.id);
}

/** A launch-dark switch: off unless its own PERM_* is on. */
const permOn = (key: PermKey): boolean => getConfig()[key] === true;
type PermKey =
  | "PERM_LOCATION" | "PERM_CONTACT_PICK"
  | "PERM_CALENDAR_ADD" | "PERM_CALENDAR_READ" | "PERM_REMINDERS" | "PERM_FOCUS" | "PERM_MOTION" | "PERM_MOTION_DRIVE"
  | "PERM_ARRIVAL"
  // The Android halves (docs: perms2).
  | "PERM_CALENDAR_READ_ANDROID" | "PERM_MOTION_ANDROID" | "PERM_MOTION_DRIVE_ANDROID"
  | "PERM_ARRIVAL_ANDROID";

/**
 * BUILD 8.9.1'S OWN THINGS (docs: perms2). The same shape as the three above: a phone that declared the capability, and the
 * feature's own launch-dark switch.
 *
 * AND, WHERE THE TWO PHONES ARRIVE IN DIFFERENT BUILDS, THIS SERVER'S OWN PLATFORM TEST. Busy times, steps, the driving
 * check and arrival reminders each have an Android half that lands in its own build — and for arrival, behind Play's own
 * review — so each weighs the shared switch AND the platform's own (`bothOn` below). The capability alone is not enough
 * to hold that: an Android build declares a name as soon as its build switch is on, which is earlier than we are ready to
 * draw the row for everyone. Reminders has no Android half at all in 8.9.1, so it stays `iPhoneOnly`.
 */
const iPhoneOnly = (ctx: BotsCtx): boolean => ctx.client === "phone" && ctx.platform !== "android";
/**
 * A feature whose Android half arrives in its own build: the shared switch AND this platform's own. `ctx.platform` reads
 * the client's platform, and the capability has already said the binary can do it.
 */
const bothOn = (ctx: BotsCtx, shared: PermKey, android: PermKey): boolean =>
  permOn(shared) && (ctx.platform === "android" ? permOn(android) : true);
/** "Add to my calendar" on a plan item: the phone's own event editor, no permission, nothing read. */
export const canCalendarAdd = (ctx: BotsCtx): boolean => ctx.client === "phone" && ctx.can.has(CALENDAR_ADD_CAPABILITY) && permOn("PERM_CALENDAR_ADD");
/** "Plan around my calendar": busy times only, for 14 days. Android reads its own calendars from 8.9.1. */
export const canCalendarRead = (ctx: BotsCtx): boolean =>
  ctx.client === "phone" && ctx.can.has(CALENDAR_READ_CAPABILITY) && bothOn(ctx, "PERM_CALENDAR_READ", "PERM_CALENDAR_READ_ANDROID");
/** "Sync with Reminders": the one X0 Bot list. */
export const canReminders = (ctx: BotsCtx): boolean => iPhoneOnly(ctx) && ctx.can.has(REMINDERS_CAPABILITY) && permOn("PERM_REMINDERS");
/** "Write without internet": an iPhone whose own recognizer can read a dictation the server never answered. */
export const canOfflineSpeech = (ctx: BotsCtx): boolean => iPhoneOnly(ctx) && ctx.can.has(OFFLINE_SPEECH_CAPABILITY);
/** "Hold calls during a Focus" (iPhone's Focus Filter) / "during Do Not Disturb" (Android). No permission either way. */
export const canFocus = (ctx: BotsCtx): boolean => ctx.client === "phone" && ctx.can.has(FOCUS_CAPABILITY) && permOn("PERM_FOCUS");
/** "Count my steps with Motion & Fitness" on a fitness bot, instead of Apple Health / Health Connect. Android: steps only. */
export const canMotion = (ctx: BotsCtx): boolean =>
  ctx.client === "phone" && ctx.can.has(MOTION_CAPABILITY) && bothOn(ctx, "PERM_MOTION", "PERM_MOTION_ANDROID");
/**
 * "Wait while I'm driving": the same Motion grant, its own switch (cut with the driving check if N0 measures it badly) — and
 * on Android its own ANDROID switch, separate from the steps half. Android's answer is often "unknown", so the steps may be
 * worth shipping when the driving check is not; `PERM_MOTION_DRIVE` is shared with the iPhone, where the answer is good, so
 * it must not be the thing turned off to spare Android. The steps half gates it too: the grant is the same one.
 */
export const canMotionDrive = (ctx: BotsCtx): boolean =>
  ctx.client === "phone" && ctx.can.has(MOTION_CAPABILITY) &&
  bothOn(ctx, "PERM_MOTION_DRIVE", "PERM_MOTION_DRIVE_ANDROID") &&
  (ctx.platform !== "android" || permOn("PERM_MOTION_ANDROID"));
/**
 * "Remind me when I get there": the phone's own system watches the place; this server is never told of an arrival. On
 * Android it is the app that is woken by a geofence, which is background location under Play's policy, so this one waits on
 * Play: its own switch, and an account list for a private test of your own, which is empty in production (Play approves the
 * whole app at once, so a list left in it would only hide the row from everyone not on it).
 */
export function canArrival(ctx: BotsCtx): boolean {
  if (ctx.client !== "phone" || !ctx.can.has(ARRIVAL_CAPABILITY) || !permOn("PERM_ARRIVAL")) return false;
  if (ctx.platform !== "android") return true;
  const c = getConfig();
  if (c.PERM_ARRIVAL_ANDROID !== true) return false;
  const only = String(c.PERM_ARRIVAL_ANDROID_USERS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return only.length === 0 ? true : !!ctx.user?.id && only.includes(ctx.user.id);
}
/**
 * "Also count my sleep" on a fitness bot whose health is already on: the sleep capability AND health itself (the sleep type is
 * read through the same Apple Health / Health Connect grant), weighed against this platform's own sleep switch and its list.
 */
export function canHealthSleep(ctx: BotsCtx): boolean {
  if (!canHealth(ctx) || !ctx.can.has(HEALTH_SLEEP_CAPABILITY)) return false;
  return sleepAllowed(ctx.platform === "android" ? "android" : "ios", ctx.user?.id);
}

/**
 * IS THE FEATURE LIVE FOR THIS PERSON AT ALL, whatever they are reading on? Not the same question as `canLocate` and its
 * two neighbours, which ask whether to draw a BUTTON on this phone. These ask whether to say the feature exists — the
 * words on You › Privacy, which the window shows too. With the switches off (every production binary before the store
 * build is out, and the window always) Privacy must not describe three things the person cannot do.
 */
export const locationLive = (): boolean => permOn("PERM_LOCATION");
export const contactPickLive = (): boolean => permOn("PERM_CONTACT_PICK");
/**
 * Build 8.9.1's twins (docs: perms2): is the feature live for this person at all, whatever they are reading on? The SHARED
 * switch is the gate for the WORDS, on either platform. What the Android switches decide is whether an Android phone gets
 * the ROW, which is `canCalendarRead` and its neighbours above.
 */
export const calendarAddLive = (): boolean => permOn("PERM_CALENDAR_ADD");
export const calendarReadLive = (): boolean => permOn("PERM_CALENDAR_READ");
export const remindersLive = (): boolean => permOn("PERM_REMINDERS");
export const focusLive = (): boolean => permOn("PERM_FOCUS");
export const motionLive = (): boolean => permOn("PERM_MOTION");
export const motionDriveLive = (): boolean => permOn("PERM_MOTION_DRIVE");
export const arrivalLive = (): boolean => permOn("PERM_ARRIVAL");
/** Either platform's sleep switch, weighed against this account's own list, because Privacy is read on any client. */
export const healthSleepLive = (ctx: BotsCtx): boolean =>
  sleepAllowed("ios", ctx.user?.id) || sleepAllowed("android", ctx.user?.id);
/** Either platform's health switch, weighed against this account's own list, because Privacy is read on any client. */
export const healthLive = (ctx: BotsCtx): boolean =>
  healthAllowed("ios", ctx.user?.id) || healthAllowed("android", ctx.user?.id);

/** Where a stage's own actions go. They run from his hit area only, never from a press inside his thought. */
export interface StageOn { onPress?: ActionRef; onDoubleTap?: ActionRef; onDismiss?: ActionRef }

/**
 * A full tiny bot on a stage of his own (BotStage): he roams, walks out and back in, cheers, thinks, listens, and holds a thought
 * whose content is `children` (shown while it is open, full, or he listens). Only for a build that draws it (canSpaces2,
 * canHomeThought). Lint lets the thought hold buttons: his own `on` is bound to his body, not to what is in the box.
 */
export function botStage(p: BotStageProps, children: Node[], on: StageOn = {}): Node {
  const acts = Object.fromEntries(Object.entries(on).filter(([, a]) => !!a)) as StageOn;
  return { type: "BotStage", props: { ...p }, children, ...(Object.keys(acts).length ? { on: acts } : {}) };
}

/** A box of tiny bots playing (BotCrowd); `children` sit over them at the top of the box. */
export function botCrowd(p: BotCrowdProps, children: Node[]): Node {
  return { type: "BotCrowd", props: { ...p }, children };
}

/** Its children vaporise when `goneWhen` turns true and come back when it turns false (Vanish); kept per `key`. */
export function vanish(p: VanishProps, children: Node[]): Node {
  return { type: "Vanish", props: { ...p }, children };
}

/** A build that keeps a type box's unsent words on the account (DraftKeep, docs/drafts.md). */
export const canKeepDraft = (ctx: BotsCtx | undefined): boolean => !!ctx && ctx.can.has(DRAFT_KEEP_CAPABILITY);
/**
 * The prop that makes a type box keep its words on the account: spread it into the field's props. Nothing for a build that does not
 * say DraftKeep (its screens stay as they were), and nothing for a name that is no box name. A bot's chat is "chat.<slug>" wherever it is drawn.
 */
export const keepDraft = (ctx: BotsCtx | undefined, box: string): { keep?: DraftKeepProps } => {
  const b = box.toLowerCase();
  return canKeepDraft(ctx) && BOX_PATTERN.test(b) ? { keep: { box: b, path: `/v1/botsapp/drafts/${b}` } } : {};
};

/** The @ and / field (MentionField): it writes a MentionDraft to `draftPath` on every change; `onSubmit` sends it. */
export function mentionField(p: MentionFieldProps, onSubmit: ActionRef): Node {
  return { type: "MentionField", props: { ...p }, on: { onSubmit } };
}

/** The words the voice session hears, as it hears them (LiveWords): the newest light grey, settling to ink. Nothing else. */
export function liveWords(p: Partial<LiveWordsProps> = {}): Node {
  return { type: "LiveWords", props: { size: 16, lineHeight: 22, fontFamily: FACE.regular, color: C.ink, freshColor: "#b5b5b5", settleMs: 600, ...p } };
}

type VoiceLiveSpec = Extract<ActionSpec, { kind: "voiceLive" }>;
/** Listen with live words, turn by turn (only for canVoice). */
export const voiceLive = (o: Omit<VoiceLiveSpec, "kind">): ActionSpec => ({ kind: "voiceLive", ...o });
/** Stop the voice session on this screen; the words not sent yet are dropped. */
export const voiceStop = (): ActionSpec => ({ kind: "voiceStop" });

type VoiceCallSpec = Extract<ActionSpec, { kind: "voiceCall" }>;
/** Hold the call as one live voice conversation (only for canRealtimeCall). */
export const voiceCall = (o: Omit<VoiceCallSpec, "kind">): ActionSpec => ({ kind: "voiceCall", ...o });
/** warm: get the microphone and the offer ready while the call is being answered. end: the live call stops now. */
export const voiceCallSet = (op: "warm" | "end"): ActionSpec => ({ kind: "voiceCallSet", op });

// ---------------------------------------------------------------- people as their own tiny bots, and the messages' face (sdui 3j)

/** A build that draws a person as their tiny bot (PersonBot). */
export const canPersonBot = (ctx: BotsCtx): boolean => ctx.can.has(PERSON_BOT_COMPONENT);
/** A build with Bricolage Grotesque registered (FontBricolage). */
export const canBricolage = (ctx: BotsCtx): boolean => ctx.can.has(FONT_BRICOLAGE_CAPABILITY);

/** A person's look, as the server picked it (src/botsBots/personLook.ts). */
export type PersonLookSpec = Pick<PersonBotProps, "seed" | "avatar" | "color">;

/**
 * A person, as their own tiny bot (PersonBot): a size x size box, the bot standing in it, idling. Never initials. A build without
 * PersonBot gets a plain circle in the person's colour, with no letter in it. `label`: what a screen reader says, when nothing beside
 * him names the person already.
 */
export function personBot(ctx: BotsCtx, look: PersonLookSpec, o: { size?: number; live?: boolean; label?: string; ring?: string } = {}): Node {
  const size = o.size ?? 32;
  const box0: Style = { width: size, height: size, flexShrink: 0 };
  if (!canPersonBot(ctx)) {
    // `ring`: circles that sit over each other (a space's faces) keep a thin edge of the ground between them, as the dots had.
    const dot = box([], { ...box0, borderRadius: size / 2, backgroundColor: look.color, ...(o.ring ? { borderWidth: 2, borderColor: o.ring } : {}) });
    return o.label ? labelled(dot, o.label) : dot;
  }
  const props: PersonBotProps = { seed: look.seed, avatar: look.avatar, color: look.color, size, ...(o.live === false ? { live: false } : {}), ...(o.label ? { label: o.label } : {}) };
  return { type: "PersonBot", props: { ...props }, style: box0 };
}

/** A message's words in a space: Bricolage Grotesque 400 at 16/23, ink, tracking -0.1 (Geist in its place without FontBricolage). */
export function messageText(ctx: BotsCtx, content: string, o: { color?: string; lines?: number; size?: 14 | 16; bind?: string } = {}): Node {
  // 16/23 for a message; 14/19 where it is a row's one grey line (a person's note on it).
  const small = o.size === 14;
  return text(content, {
    size: small ? 14 : 16, lineHeight: small ? 19 : 23, tracking: -0.1, color: o.color ?? C.ink, ...(o.lines ? { lines: o.lines } : {}),
    ...(o.bind ? { bind: o.bind } : {}),
    style: { fontFamily: canBricolage(ctx) ? BRICOLAGE.regular : FACE.regular },
  });
}

/**
 * A dotted button (the new Spaces' Create): a 2 px dotted ink edge, no fill. md 44 tall (in a thought), lg 48 (under the crowd).
 * The radius is the prototype's dotted box's: 18. A build without KitExtras may draw a dotted radius as dashed or solid, so it goes
 * only into the new trees.
 */
export function dottedButton(label: string, onPress: ActionRef, o: { size?: "md" | "lg"; minWidth?: number } = {}): Node {
  const lg = o.size === "lg";
  return labelled(row([text(label, { size: lg ? 17 : 15, weight: 600, lineHeight: 20 })], {
    height: lg ? 48 : 44, paddingHorizontal: lg ? 20 : 16, ...(o.minWidth ? { minWidth: o.minWidth } : {}), borderRadius: 18, borderWidth: 2, borderStyle: "dotted", borderColor: C.ink,
    justifyContent: "center", alignSelf: "flex-start", flexShrink: 0,
  }, onPress), label);
}

/** How the person's own bot wanders on a stage: to a spot, a pause, a gesture, again. */
export const ROAM: BotRoam = { moments: ["dance", "shrug", "juggle", "hiccup", "highfive", "celebrate", "sneeze"], every: [2.4, 3.8], pause: [0.3, 0.9], span: [0.1, 0.9] };
/** The crowd's surprises: now and then one of them plays one of these. */
export const CROWD_MOMENTS = { moments: ["dance", "juggle", "shrug", "hiccup", "sneeze", "highfive", "celebrate"], every: 2.6, chance: 0.75 };

/** Only the moments this build plays (the catalog has them, in a format it knows): a moment it can't play is never named. */
const playable = (ctx: BotsCtx, ids: string[]): string[] => (canMoments(ctx) ? ids.filter((id) => !!momentProps(ctx.can, id).moment) : []);
/** ROAM, with the moments this build plays. */
export const roamFor = (ctx: BotsCtx): BotRoam => ({ ...ROAM, moments: playable(ctx, ROAM.moments) });
/**
 * WHAT HE DOES WITH HIMSELF WHILE HE SPEAKS (BotStageProps.talkMoments): small, conversational things — a hum, a mutter, a
 * look, a shrug — one every couple of seconds, so an answer is never said by a bot standing perfectly still. Never a dance:
 * he is talking, not performing.
 */
export const TALK_MOMENTS = ["l.hum", "l.mutter", "react.look", "shrug", "l.accent"];
/** TALK_MOMENTS, with only the ones this build plays. */
export const talkFor = (ctx: BotsCtx): string[] => playable(ctx, TALK_MOMENTS);
/** CROWD_MOMENTS, with the moments this build plays. */
export const crowdSurprises = (ctx: BotsCtx): BotCrowdProps["surprises"] => ({ ...CROWD_MOMENTS, moments: playable(ctx, CROWD_MOMENTS.moments) });

/** The dashed "Make a bot" tile. */
export function makeBotTile(o: { onPress?: ActionRef; height?: number; padding?: number } = {}): Node {
  return col([
    icon("plus", { size: 26, color: C.ink, weight: 1.8 }),
    col([text("Make a bot", { size: 16, weight: 600, lineHeight: 21 }), meta("Say what it should do")], { gap: 3 }),
  ], {
    height: o.height ?? 132, padding: o.padding ?? 16, borderRadius: RADIUS.card, borderWidth: 1.5, borderColor: C.dashed, borderStyle: "dashed",
    justifyContent: "space-between",
  }, o.onPress);
}

// ===================================================================== cards and lists

export interface CardOpts {
  padding?: number;
  gap?: number;
  radius?: number;
  onPress?: ActionRef;
  /** A dashed edge (an empty state, a "make one" card). */
  dashed?: boolean;
  /** A selected card's border, in the bot's colour. */
  selected?: string;
  direction?: "row" | "column";
  style?: Style;
}

/** A card: 1px #e6e6e6, radius 18-20, padding 14-16. */
export function card(children: Node[], o: CardOpts = {}): Node {
  return {
    type: "Stack",
    style: {
      flexDirection: o.direction ?? "column", padding: o.padding ?? 16, gap: o.gap ?? 12, borderRadius: o.radius ?? RADIUS.card,
      borderWidth: o.dashed ? 1.5 : o.selected ? 1.5 : 1, borderColor: o.selected ?? (o.dashed ? C.dashed : C.line),
      ...(o.dashed ? { borderStyle: "dashed" } : {}), backgroundColor: C.paper, ...(o.style ?? {}),
    },
    children,
    ...(o.onPress ? { on: { onPress: o.onPress } } : {}),
  };
}

export interface RowOpts {
  label: string;
  /** Grey, on the right. */
  value?: string;
  /** A second line under the label. */
  sub?: string;
  /** Before the label: an avatar, an icon, a status mark. */
  left?: Node;
  /** After the value: a switch, a mark, a button. */
  right?: Node;
  chevron?: boolean;
  onPress?: ActionRef;
  /** Bold label (a row that is a heading). */
  strong?: boolean;
}

/** One row of a list card: label left, value right in grey, padding 14 16. */
export function listRow(o: RowOpts): Node {
  return row([
    ...(o.left ? [o.left] : []),
    col([
      text(o.label, { size: 15, weight: o.strong ? 600 : 400, lineHeight: 20 }),
      ...(o.sub ? [meta(o.sub, { size: 12 })] : []),
    ], { flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 2 }),
    ...(o.value ? [text(o.value, { size: 14, color: C.meta, align: "right", style: { flexShrink: 0 } })] : []),
    ...(o.right ? [o.right] : []),
    ...(o.chevron ?? !!o.onPress ? [icon("chevron", { size: 16, color: C.meta })] : []),
  ], { gap: 12, paddingVertical: 14, paddingHorizontal: 16, minHeight: 48 }, o.onPress);
}

/** A list card: rows in one card with #ededed dividers between them. */
export function listCard(rows: Node[], o: { title?: string } = {}): Node {
  const kids: Node[] = [];
  rows.forEach((r, i) => { if (i) kids.push(divider()); kids.push(r); });
  const cardNode: Node = { type: "Stack", style: { flexDirection: "column", borderRadius: RADIUS.list, borderWidth: 1, borderColor: C.line, overflow: "hidden", backgroundColor: C.paper }, children: kids };
  return o.title ? col([sectionLabel(o.title), cardNode], { gap: 8 }) : cardNode;
}

// ===================================================================== controls

export type ButtonKind = "primary" | "secondary" | "quiet" | "disabled";

export interface ButtonOpts {
  kind?: ButtonKind;
  /** lg: 54 tall (the one primary of a screen). md: 44 (a card's choices). */
  size?: "lg" | "md";
  icon?: IconName;
  /** Stretch to the row (a screen's bottom button). */
  wide?: boolean;
  label?: string;
}

/** A pill button. One primary per screen (STYLE.md). */
export function button(labelText: string, onPress: ActionRef | undefined, o: ButtonOpts = {}): Node {
  const kind = o.kind ?? "primary";
  const lg = (o.size ?? "lg") === "lg";
  const h = lg ? 54 : 44;
  const fg = kind === "primary" ? C.paper : kind === "quiet" ? C.meta : kind === "disabled" ? C.idle : C.ink;
  return row([
    ...(o.icon ? [icon(o.icon, { size: lg ? 20 : 18, color: fg })] : []),
    text(labelText, { size: lg ? 16 : 14, weight: lg ? 600 : 500, color: fg, lineHeight: lg ? 20 : 18 }),
  ], {
    height: h, borderRadius: h / 2, paddingHorizontal: kind === "quiet" ? 12 : lg ? 26 : 16, gap: 8, justifyContent: "center", flexShrink: 0,
    backgroundColor: kind === "primary" ? C.ink : kind === "disabled" ? C.line : kind === "quiet" ? "transparent" : C.paper,
    ...(kind === "secondary" ? { borderWidth: 1, borderColor: C.outline } : {}),
    ...(o.wide ? { alignSelf: "stretch" } : { alignSelf: "flex-start" }),
  }, kind === "disabled" ? undefined : onPress);
}

export const primaryButton = (l: string, onPress: ActionRef | undefined, o: Omit<ButtonOpts, "kind"> = {}): Node => button(l, onPress, { ...o, kind: "primary" });
export const secondaryButton = (l: string, onPress: ActionRef | undefined, o: Omit<ButtonOpts, "kind"> = {}): Node => button(l, onPress, { ...o, kind: "secondary" });
export const quietButton = (l: string, onPress: ActionRef | undefined, o: Omit<ButtonOpts, "kind"> = {}): Node => button(l, onPress, { ...o, kind: "quiet" });

/** A round ink button with a white icon (the mic, send). */
export function roundButton(name: IconName, onPress: ActionRef | undefined, o: { size?: number; label?: string; light?: boolean; fly?: boolean } = {}): Node {
  const s = o.size ?? 48;
  const color = o.light ? C.ink : C.paper;
  const flies = name === "send" && !!o.fly && onPress !== undefined;
  const b = box(flies ? sendPlanes(s, color) : [icon(name, { size: 20, color })], {
    width: s, height: s, borderRadius: s / 2, alignItems: "center", justifyContent: "center", flexShrink: 0,
    backgroundColor: o.light ? C.paper : C.ink, ...(o.light ? { borderWidth: 1, borderColor: C.line } : {}),
    // The key is the runway: it cuts the plane off at its rim.
    ...(flies ? { overflow: "hidden" } : {}),
  }, flies ? afterTakeOff(onPress!) : onPress);
  return o.label ? labelled(b, o.label) : b;
}

/**
 * THE SEND KEY'S PLANE FLIES (`roundButton("send", …, { fly: true })`, for a phone that plays the motion block: canGlyphMotion).
 * The same flight as the "/" field's own key, which the app draws (TAILZU-FRONTEND SendPlane.tsx):
 *
 *   landing    the key arrives (the first word typed) and the plane comes in from under its foot and rolls to a stop at the
 *              middle, slowing all the way, a touch bigger at first.
 *   take-off   a tap: the plane runs up and out over the key's top, quickening and growing a little, and the words are sent
 *              when it has left, SEND_TAKEOFF_MS later. The page's state says a take-off is on (SEND_FLYING); a second tap
 *              meanwhile does nothing. Where the words stay (nothing was sent) the plane lands again.
 *
 * Two planes, one shown at a time: each plays its flight once as it arrives (the motion block's `enter`), so no client code is
 * needed. Reduce Motion folds both into a cross-fade on the phone.
 */
export const SEND_FLYING = "sendFlying";
export const SEND_TAKEOFF_MS = 210;
const SEND_LAND_S = 0.9;
function sendPlanes(key: number, color: string): Node[] {
  const far = Math.round((key * 30) / 36), near = 1.16;
  const plane = icon("send", { size: 20, color });
  const land = { enter: { translateY: { k: [[0, far], [SEND_LAND_S, 0, [0.22, 0.61, 0.36, 1]]] }, scale: { k: [[0, near], [SEND_LAND_S, 1, [0.22, 0.61, 0.36, 1]]] } } };
  const off = { enter: { translateY: { k: [[0, 0], [SEND_TAKEOFF_MS / 1000, -far, "in"]] }, scale: { k: [[0, 1], [SEND_TAKEOFF_MS / 1000, near, "in"]] } } };
  return [
    { ...plane, motion: land as never, visibleIf: { falsy: SEND_FLYING } },
    { ...plane, motion: off as never, visibleIf: { truthy: SEND_FLYING } },
  ];
}
const afterTakeOff = (send: ActionRef): ActionSpec => ({
  kind: "condition", if: { falsy: SEND_FLYING },
  then: { kind: "sequence", actions: [
    { kind: "setState", path: SEND_FLYING, value: true }, { kind: "delay", ms: SEND_TAKEOFF_MS }, send, { kind: "setState", path: SEND_FLYING, value: false },
  ] },
});

/** The keyboard's mic key, in the app: the same round window with the bot peeking in (glyphs.ts peekKey). */
export function micKey(onPress: ActionRef | undefined, o: { size?: number; label?: string } = {}): Node {
  const s = o.size ?? 48;
  return labelled(box([peekKey(s)], { width: s, height: s, borderRadius: s / 2, flexShrink: 0 }, onPress), o.label ?? "Speak");
}

/** A chip: radius 18, padding 8 14, 13px. Selected: black fill, white text. */
export function chip(labelText: string, o: { selected?: boolean; onPress?: ActionRef; dashed?: boolean } = {}): Node {
  return row([text(labelText, { size: 13, weight: o.selected ? 500 : 400, color: o.selected ? C.paper : C.ink, lineHeight: 17 })], {
    paddingVertical: 8, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, alignSelf: "flex-start",
    borderColor: o.selected ? C.ink : C.outline, backgroundColor: o.selected ? C.ink : C.paper,
    ...(o.dashed ? { borderStyle: "dashed" } : {}),
  }, o.onPress);
}

/** Chips that choose one value into a state path (selected follows the state on both clients). */
export function chips(options: Array<{ label: string; value: string }>, path: string, o: { onChange?: ActionRef } = {}): Node {
  return row(options.map((opt) => row([
    text(opt.label, { size: 13, lineHeight: 17, style: { color: whenEq(path, opt.value, C.paper, C.ink) } }),
  ], {
    paddingVertical: 8, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1,
    borderColor: whenEq(path, opt.value, C.ink, C.outline), backgroundColor: whenEq(path, opt.value, C.ink, C.paper),
  }, seq({ kind: "setState", path, value: opt.value }, o.onChange))), { gap: 8, flexWrap: "wrap" });
}

/** A segmented control: #f5f5f5 track radius 12, the selected segment white radius 10. Writes the value into `path`. */
export function segmented(options: Array<{ label: string; value: string }>, path: string, o: { onChange?: ActionRef } = {}): Node {
  return row(options.map((opt) => box([
    text(opt.label, { size: 13, weight: 500, lineHeight: 17, align: "center" }),
  ], {
    flexGrow: 1, flexBasis: 0, alignItems: "center", paddingVertical: 7, paddingHorizontal: 10, borderRadius: 10,
    backgroundColor: whenEq(path, opt.value, C.paper, "transparent"),
  }, seq({ kind: "setState", path, value: opt.value }, o.onChange))), { padding: 3, borderRadius: 12, backgroundColor: C.surface, gap: 2 });
}


/**
 * A switch's look (40 x 24, ink when on, #e0e0e0 when off), following a state path. Not pressable itself. `on`: when it shows on
 * (default: the path is truthy; "Plan something"'s Must not miss: { eq: ["d.imp", "must"] }).
 */
export function switchMark(path: string, on: Condition = { truthy: path }): Node {
  return row([box([], { width: 18, height: 18, borderRadius: 9, backgroundColor: C.paper })], {
    width: 40, height: 24, borderRadius: 12, padding: 3, flexShrink: 0,
    backgroundColor: { ...on, then: C.ink, else: C.track }, justifyContent: { ...on, then: "flex-end", else: "flex-start" },
  });
}

/** A row with a switch: the whole row toggles `path`, then runs `onChange` (save it). */
export function switchRow(labelText: string, path: string, o: { sub?: string; onChange?: ActionRef; left?: Node } = {}): Node {
  return listRow({ label: labelText, sub: o.sub, left: o.left, right: switchMark(path), chevron: false, onPress: seq({ kind: "toggleState", path }, o.onChange) });
}


/** A back bar: a 44 x 44 chevron (pulled 10 left), an optional title, and something on the right. */
/**
 * GOING UP, NOT FORWARD. A link that leaves a screen for its parent (a back arrow that names where, "Stop for now", "All meetings")
 * was an ordinary navigate, so every build PUSHED the parent on top of where the person had been: the stack grew with each one
 * and Back then walked through every step again (a lesson, its Done, Babbl; Babbl again). Sent as `replace`, every build that
 * exists swaps the screen up for the parent instead, and a build that knows the stack (the window's go, the phone's navStack)
 * goes back down to the parent when it is already there. Anything that is not a navigate is left as it is.
 */
export const up = (a: ActionRef): ActionRef => (typeof a === "object" && a.kind === "navigate" ? { ...a, replace: true } : a);

export function backBar(o: { title?: string; onBack?: ActionRef; right?: Node } = {}): Node {
  return row([
    labelled(box([icon("back", { size: 24 })], { width: 44, height: 44, marginLeft: -10, alignItems: "center", justifyContent: "center" }, o.onBack ? up(o.onBack) : { kind: "navigateBack" }), "Back"),
    ...(o.title ? [text(o.title, { size: 17, weight: 600, lineHeight: 22, lines: 1, style: { flexShrink: 1 } })] : []),
    grow(),
    ...(o.right ? [o.right] : []),
  ], { minHeight: 44, gap: 4 });
}

// ===================================================================== work

/** A meter: a #e0e0e0 track with one fill (ink), or a bot's segments; a label and a value over it. */
export function meter(value: number, max: number, o: { label?: string; valueText?: string; color?: string; height?: number; segments?: Array<{ value: number; color: string }> } = {}): Node {
  const h = o.height ?? 6;
  const pct = (v: number) => `${Math.max(0, Math.min(100, max > 0 ? (v / max) * 100 : 0)).toFixed(1)}%`;
  const fills = o.segments ?? [{ value, color: o.color ?? C.ink }];
  const track = row(fills.map((s) => box([], { width: pct(s.value), height: h, backgroundColor: s.color })), {
    height: h, borderRadius: h / 2, backgroundColor: C.track, overflow: "hidden", alignItems: "stretch",
  });
  if (!o.label && !o.valueText) return track;
  return col([
    row([meta(o.label ?? "", { size: 12 }), grow(), text(o.valueText ?? "", { size: 12, weight: 600 })]),
    track,
  ], { gap: 6 });
}

/** The stages of a job (Kit3: Understand · Plan · Build · Check · Ship): done in ink, the current one in the bot's colour. */
export function stages(names: string[], current: number, color: string): Node {
  return row(names.map((n, i) => col([
    box([], { height: 3, borderRadius: 2, backgroundColor: i < current ? C.ink : i === current ? color : C.track }),
    text(n, { size: 11, weight: i === current ? 600 : 400, color: i < current ? C.ink : i === current ? color : C.idle, lineHeight: 14 }),
  ], { flexGrow: 1, flexBasis: 0, gap: 6 })), { gap: 6, alignItems: "flex-start" });
}

export interface TimelineItem {
  mark: Mark;
  /** The bot's colour, for a working bead. */
  color?: string;
  title: string;
  meta?: string;
  /** Right side: a time, an amount, a button. */
  right?: Node;
  /** Before the title: a bot's avatar. */
  left?: Node;
  onPress?: ActionRef;
}

/** A bead timeline: each row's bead is its status mark on one thread (Activity). */
export function timeline(items: TimelineItem[]): Node {
  return col(items.map((it, i) => row([
    col([
      box([statusMark(it.mark, { color: it.color })], { height: 20, justifyContent: "center" }),
      ...(i < items.length - 1 ? [box([], { width: 1.5, flexGrow: 1, backgroundColor: C.line, marginTop: 2 })] : []),
    ], { width: 12, alignItems: "center", alignSelf: "stretch" }),
    ...(it.left ? [it.left] : []),
    col([
      text(it.title, { size: 15, lineHeight: 20 }),
      ...(it.meta ? [meta(it.meta)] : []),
    ], { flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 3, paddingBottom: i < items.length - 1 ? 16 : 0 }),
    ...(it.right ? [it.right] : []),
  ], { gap: 12, alignItems: "flex-start" }, it.onPress)));
}

/** A small outline info chip (Kit3: "This computer · free", "In line · 3rd · about 40 s"). */
export const infoChip = (content: string): Node =>
  row([text(content, { size: 12, lineHeight: 16 })], { paddingVertical: 6, paddingHorizontal: 11, borderRadius: 14, borderWidth: 1, borderColor: C.line, alignSelf: "flex-start" });

/** A table (the window's): column heads in label type, rows with #ededed rules. `flex` sizes a column. */
export function table(columns: Array<{ label: string; flex?: number; align?: "left" | "right" }>, rows: Array<Array<string | Node>>, o: { onRow?: (i: number) => ActionRef | undefined } = {}): Node {
  const cell = (c: string | Node, j: number, head = false): Node => box([
    typeof c === "string" ? (head ? sectionLabel(c) : text(c, { size: 14, lineHeight: 19, align: columns[j]?.align, color: j ? C.grey70 : C.ink })) : c,
  ], { flexGrow: columns[j]?.flex ?? 1, flexBasis: 0, minWidth: 0, alignItems: columns[j]?.align === "right" ? "flex-end" : "flex-start" });
  return col([
    row(columns.map((c, j) => cell(c.label, j, true)), { paddingVertical: 10, paddingHorizontal: 16, gap: 16 }),
    ...rows.flatMap((r, i) => [divider(), row(r.map((c, j) => cell(c, j)), { paddingVertical: 13, paddingHorizontal: 16, gap: 16 }, o.onRow?.(i))]),
  ], { borderRadius: RADIUS.list, borderWidth: 1, borderColor: C.line, overflow: "hidden" });
}

// ===================================================================== moments

/** An empty state (Kit3): Blip in a pose, a title, a line, and the one thing to do. Dashed, as "nothing here yet". */
export function emptyState(o: { pose?: BlipPose; title: string; body?: string; action?: { label: string; onPress: ActionRef } }): Node {
  return card([
    blip(o.pose ?? "hello", 120),
    text(o.title, { size: 16, weight: 600, align: "center" }),
    ...(o.body ? [text(o.body, { size: 13, color: C.meta, align: "center", lineHeight: 18 })] : []),
    ...(o.action ? [button(o.action.label, o.action.onPress, { size: "md" })] : []),
  ], { dashed: true, gap: 10, padding: 24, style: { alignItems: "center" } });
}

/** A one-line notice (Kit3 toasts): ink with a check for a quiet win, outline for a state. */
export function notice(content: string, o: { ink?: boolean; mark?: IconName } = {}): Node {
  const fg = o.ink ? C.paper : C.ink;
  return row([
    ...(o.mark ? [icon(o.mark, { size: 16, color: fg })] : []),
    text(content, { size: 13, color: fg, lineHeight: 18, style: { flexShrink: 1 } }),
  ], {
    gap: 8, paddingVertical: 10, paddingHorizontal: 16, borderRadius: 12, alignSelf: "flex-start",
    ...(o.ink ? { backgroundColor: C.ink } : { borderWidth: 1, borderColor: C.line, backgroundColor: C.paper }),
  });
}

// ===================================================================== decisions

/** "NEEDS YOU · CODE BOT": the ink dot and the label. */
export function needsLabel(botName: string): Node {
  return row([statusMark("needs", { size: 10 }), text(`Needs you · ${botName}`, { size: 12, weight: 600, tracking: 0.4, upper: true, lineHeight: 16 })], { gap: 8 });
}

/** The choices of a decision, as md buttons (primary, secondary, quiet). */
export function choiceRow(item: NeedsItem): Node {
  return row(item.choices.map((c) => button(c.label, c.action, { kind: c.kind, size: "md" })), { gap: 8, flexWrap: "wrap" });
}

/**
 * A decision card (Kit3, Main): the bot, the question, its choices; one tap. `layout: "row"` puts the choices
 * beside the question (the window).
 */
export function needsCard(item: NeedsItem, o: { layout?: "column" | "row" } = {}): Node {
  const words = col([
    needsLabel(item.botName),
    text(item.question, { size: o.layout === "row" ? 17 : 16, weight: 500, lineHeight: 22 }),
    ...(item.detail ? [meta(item.detail, { size: 13, lines: 2 })] : []),
  ], { gap: o.layout === "row" ? 8 : 12, flexGrow: 1, flexShrink: 1, minWidth: 0 });
  if (o.layout === "row") {
    return card([words, choiceRow(item)], { direction: "row", padding: 20, gap: 20, style: { alignItems: "center", flexWrap: "wrap" } });
  }
  return card([words, choiceRow(item)], { gap: 12 });
}

// ===================================================================== the ask bar

/**
 * What the ask bar sends: "Ask any bot" through the shell's door (POST /v1/shell/ask: POST /v1/ask as the person, bot "any", with the
 * answer written down for Activity), then the answer opens on the Ask screen with who answered and what it handed on (a Xode job,
 * a UPI payment, a yes waiting), as Ask's own send does. Offline, in a build that keeps an outbox, the ask is kept there instead and
 * goes out once the connection is back (`keptOffline`).
 */
export const ASK_PATH = "/v1/shell/ask";
export const answerParams = (message: string): Record<string, unknown> => ({
  message, answer: "$state.asked.shell.text", bot: "$state.asked.shell.bot.slug", upi: "$state.asked.shell.upi",
  needs: "$state.asked.shell.needs", job: "$state.asked.shell.job",
  // Words about a schedule come back as a routine's card to save (src/routines): its sealed draft.
  routine: "$state.asked.shell.routine.token",
  // What the everyday tools found (screens/finds.ts): the cards under the answer.
  finds: "$state.asked.shell.finds",
});

export function askAction(client: Client, path = "ask", ctx?: BotsCtx, o: { files?: MomentFiles } = {}): ActionSpec {
  // Given the screen's ctx: the moment an ask is out (askMoment.ts): the words up as a bubble at once, the box cleared, the answer
  // written in as it comes.
  if (ctx) return askMomentAction(ctx, path, o);
  return {
    kind: "sequence", actions: [
      { kind: "condition", if: { falsy: path }, then: { kind: "toast", message: "Type what you need first" }, else: keptOffline(client, { message: `$state.${path}`, clear: path }, {
        kind: "sequence", actions: [
          { kind: "setState", path: "asking", value: true },
          {
            kind: "callEndpoint", method: "POST", path: ASK_PATH,
            body: { message: `$state.${path}`, device: client, mode: "text", bot: "any" },
            assignTo: "asked",
            onSuccess: { kind: "sequence", actions: [
              { kind: "setState", path: "asking", value: false },
              { kind: "navigate", screenId: SCREENS.ask, params: answerParams(`$state.${path}`) },
              { kind: "clearState", path },
            ] },
            onError: { kind: "sequence", actions: [
              { kind: "setState", path: "asking", value: false },
              { kind: "toast", message: "Couldn't reach your bots. Try again.", tone: "error" },
            ] },
          },
        ],
      }) },
    ],
  };
}

/** askAction, the moment's way (askMoment.ts): the same call and answer, the words up as a bubble first, the answer streamed. */
function askMomentAction(ctx: BotsCtx, path: string, o: { files?: MomentFiles } = {}): ActionSpec {
  return {
    kind: "condition", if: { falsy: path }, then: { kind: "toast", message: "Type what you need first" }, else: keptOffline(ctx.client, { message: `$state.${path}`, clear: path }, {
      kind: "sequence", actions: [
        // The files go up with the bubble and off the box the moment it is sent (askMoment.ts); a failed send puts them back.
        ...momentStart({ message: `$state.${path}`, from: path, busy: "asking", ...(o.files ? { files: o.files } : {}) }),
        momentStreamed(ctx, {
          kind: "callEndpoint", method: "POST", path: ASK_PATH,
          // The files the person inserted ride with the words: the ask door reads `attachments` and routes on them
          // (a bot with the `files` skill is worth 3 to the door when one is there).
          body: { message: SENT_WORDS, device: ctx.client, mode: "text", bot: "any", tz: ctx.tzOffsetMinutes, ...(o.files ? { attachments: SENT_ATTACHMENTS } : {}) },
          assignTo: "asked",
          onSuccess: { kind: "sequence", actions: [
            { kind: "setState", path: "asking", value: false },
            ...(o.files ? [{ kind: "clearState", path: "sent" } as ActionSpec, { kind: "clearState", path: SENT_ATTACHMENTS.slice("$state.".length) } as ActionSpec] : []),
            { kind: "navigate", screenId: SCREENS.ask, params: answerParams(SENT_WORDS) },
          ] },
          onError: momentFailed({ busy: "asking", from: path, ...(o.files ? { files: o.files } : {}), then: { kind: "toast", message: "Couldn't reach your bots. Try again.", tone: "error" } }),
        }),
      ],
    }),
  };
}

/**
 * Offline, as a build that keeps an outbox says (`online` is false in every screen's state; any other build never says so). Read when
 * the person sends, so an ask is either kept or sent, never both.
 */
export const OFFLINE: Condition = { eq: ["online", false] };

/** What an ask bar says when it kept an ask. */
export const KEPT_OFFLINE = "Kept. It will send when you're back.";

/**
 * AN ASK BAR, OFFLINE: what was typed goes into the outbox (keepAsk, as the Offline screen's field does: POST /v1/shell/ask, once, in
 * order, when the connection is back), the field (`clear`) is emptied, and a short line says so. Online, `send` runs as it always did.
 * `who` is the line's bot ("Xode · asked 9:38"), `bot` the slug it goes to.
 */
export function keptOffline(client: Client, o: { message: string; bot?: string; who?: string; clear?: string }, send: ActionRef): ActionSpec {
  const keep: ActionSpec = {
    kind: "sequence", actions: [
      keepAsk(client, { message: o.message, bot: o.bot ?? "any", label: o.message, sub: `${o.who ?? "Any bot"} · asked {time}` }),
      ...(o.clear ? [{ kind: "clearState", path: o.clear } as ActionSpec] : []),
      { kind: "toast", message: KEPT_OFFLINE },
    ],
  };
  return { kind: "condition", if: OFFLINE, then: keep, else: send };
}

/**
 * THE ASK BAR MOVED (experience/bots/ask.ts). It grew an INSERT KEY — a round + outside the box that blurs the page
 * and pops a card of ways in (a photo, the camera, a file, a screenshot, the clipboard) — and that needs the media
 * parts' `uploadPick` / `uploadChip`. media.ts imports this file, so this file cannot import it back, and the bar
 * went where it can reach both. `askAction` below is still the kit's, and `taskBar` (Xode's own bar) is unchanged.
 */

// ===================================================================== navigation

export const open = (screenId: string, params?: Record<string, unknown>): ActionSpec =>
  ({ kind: "navigate", screenId, ...(params ? { params } : {}) });
export const back = (): ActionSpec => ({ kind: "navigateBack" });
export const toTab = (tab: TabId): ActionSpec => ({ kind: "switchTab", tabId: tab });
/** A write or a read. `stay` (KitExtras, the new trees only): the window does not fetch the screen again after it. */
export const call = (method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: Record<string, unknown>, then?: { ok?: ActionRef; fail?: ActionRef; assignTo?: string; stay?: boolean }): ActionSpec => ({
  kind: "callEndpoint", method, path, ...(body ? { body } : {}), ...(then?.assignTo ? { assignTo: then.assignTo } : {}),
  ...(then?.ok ? { onSuccess: then.ok } : {}), ...(then?.fail ? { onError: then.fail } : {}), ...(then?.stay ? { stay: true } : {}),
});
/** One action after another; absent ones are skipped. */
export function seq(...actions: Array<ActionRef | undefined>): ActionRef {
  const list = actions.filter((a): a is ActionRef => !!a);
  return list.length === 1 ? list[0]! : { kind: "sequence", actions: list };
}

// ===================================================================== frames

/**
 * THE SAME ORDER THE BOOTSTRAP SENDS (experience/bots/index.ts botsNav): Talk, the Wall while it is on, Activities. A page draws its own tab
 * bar, so this list and that one have to agree — a bar whose order differs from the shell's is a bar that lies about
 * where you are, and the first tap on the tab you appear to be on does nothing.
 */
const ALL_TABS: Array<{ id: TabId; title: string }> = [
  { id: "talk", title: "Xobe" }, { id: "wall", title: "Wall" }, { id: "activity", title: "Activities" },
];
/** The Wall's tab is there only while the Wall is on (WALL), exactly as in botsNav. */
const tabsNow = (): Array<{ id: TabId; title: string }> => (wallOn() ? ALL_TABS : ALL_TABS.filter((t) => t.id !== "wall"));

/**
 * The phone's tab bar: a white pill raised off the screen, centred, holding the tabs' living icons close together and no words
 * (each cell is still announced by its title). Live state from ctx.live. Last child of a top-level page.
 *
 * WHY A FOOTER AND NOT AN OVERLAY. The bar is the page root's last child, outside the scroll view, so the body already ends
 * where the bar begins and its last items can never sit under the pill; that holds on the phone and in the window (whose
 * page never gets this bar: it has the sidebar). The page is white (C.paper), so the strip round the pill is white too: no
 * divider, no absolute positioning (which the window's CSS would also have to be trusted with).
 *
 * THE SHADOW is React Native's own keys (shadowColor, shadowOpacity, shadowRadius, shadowOffset; `elevation` for Android),
 * the ones BotCard and BotStage already use. The window's CSS mapping has no meaning for them and drops them, so a window
 * that ever drew this bar would show a pill with its 1 px border and no shadow, not a broken one.
 *
 * THE ROOM UNDER THE PILL is the larger of 14 and the phone's bottom inset ("max"): the pill sits just over the home indicator,
 * and 14 off the edge on a phone without one. Adding the two ("add") floated it about 48 pt up on an iPhone.
 */
/**
 * The tab you are on, tapped again, on a build that cannot play its pull (no TabAgain): a light tap felt, and the tab refreshed
 * (the app's own refresh: fetched again; a chat such as Xobe opens again at its newest, never at its top).
 */
const TAB_AGAIN_NOW: ActionSpec = { kind: "sequence", actions: [{ kind: "haptic", style: "light" }, { kind: "refresh" }] } as ActionSpec;
/**
 * What the tab you are on does when it is tapped again. `first` (PageOpts.tabFirst) is a call made before the refresh: the refresh comes
 * however that call went, so a tap is always answered.
 */
export function tabAgainAction(can: boolean, first?: ActionSpec): ActionSpec {
  const then = can ? ({ kind: "tabAgain" } as ActionSpec) : TAB_AGAIN_NOW;
  return first ? ({ ...first, onSuccess: then, onError: then } as ActionSpec) : then;
}

export function tabBar(active: TabId, live: BotsLive, o: { motion?: boolean; again?: boolean; first?: ActionSpec } = {}): Node {
  return {
    type: "SafeArea",
    props: { edges: ["bottom"], inset: "max" },
    style: { flexGrow: 0, flexShrink: 0, flexDirection: "column", alignItems: "center", paddingTop: 6, paddingBottom: 14, backgroundColor: C.paper },
    children: [row(
      tabsNow().map((t) => labelled(
        box([o.motion && t.id !== active ? animatedTabIcon(t.id, live.tab) : tabGlyph(t.id, t.id === active, live.tab, 28)], { width: 56, height: 48, alignItems: "center", justifyContent: "center" }, t.id === active ? tabAgainAction(!!o.again, o.first) : toTab(t.id)),
        t.title,
      )),
      {
        gap: 4, padding: 6, borderRadius: 28, borderWidth: 1, borderColor: C.line, backgroundColor: "#ffffff",
        shadowColor: "#000000", shadowOpacity: 0.1, shadowRadius: 14, shadowOffset: { width: 0, height: 4 }, elevation: 6,
      },
    )],
  };
}

const NAV_ITEM: Style = { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 10, borderRadius: 12 };

/** `again`: what the place you are at does when it is pressed (nothing, for most). */
function navItem(labelText: string, glyph: Node, active: boolean, onPress: ActionRef | undefined, h: number, again?: ActionRef): Node {
  return row([
    box([glyph], { width: 22, height: 22, alignItems: "center", justifyContent: "center", flexShrink: 0 }),
    // On one line, cut off by the sidebar as it narrows to its icons (DESK_SIDE): never wrapped a word to a line.
    text(labelText, { size: 14, weight: active ? 600 : 400, lineHeight: 18, color: C.ink, style: { flexShrink: 1, minWidth: 0, whiteSpace: "nowrap", overflow: "hidden" } }),
  ], { ...NAV_ITEM, minHeight: h, overflow: "hidden", ...(active ? { backgroundColor: C.surface } : {}) }, active ? again : onPress);
}
/**
 * THE WINDOW AT ANY SIZE. The window's pages follow its width as it is dragged, with no new page from the server: sizes in the
 * window's own units (vw), held between a least and a most. The sidebar is its full 240 at a window of 900 and more, and
 * narrows with it to a strip of its icons (64) at about 550; the page's margins go from 48 down to 16. Before, the sidebar
 * kept its 240 in a window of 450 and the page beside it was a sliver, its words a word to a line, scrolling sideways.
 */
export const DESK_SIDE = "clamp(64px, 50vw - 210px, 240px)";
const DESK_SIDE_PAD = "clamp(6px, 4vw - 22px, 14px)";
const DESK_MARGIN = "clamp(16px, 5vw - 8px, 48px)";
const DESK_TOP = "clamp(16px, 4vw, 40px)";
/** The narrowest a column of a page's content is before the columns beside it stack under one another instead. With its unit:
 *  the window's renderer passes a number for any flex property as it is, and a bare flex-basis is no length to CSS. */
const DESK_COL_MIN = "260px";
/** How many nodes a column holds before it counts as content (a card, a list) and not a button or a figure in a pair. */
const CONTENT_NODES = 8;
const nodesIn = (n: Node, cap: number): number => {
  let k = 1;
  for (const c of n.children ?? []) { if (k >= cap) break; k += nodesIn(c, cap - k); }
  return k;
};
/**
 * COLUMNS THAT STACK WHEN THE WINDOW IS NARROW: in a desktop page, a row of two or more columns of content side by side
 * (each sharing the row: flexBasis 0) may wrap, each column at least DESK_COL_MIN wide; at a width where they no longer fit
 * side by side they go one under the other, the whole width each. Before, they shared whatever width there was and a column
 * in a narrow window was a word to a line. A pair of buttons, or of small figures, is left as it is.
 */
export function stackWhenNarrow(n: Node): Node {
  const kids = n.children?.map(stackWhenNarrow);
  const st = (n.style ?? {}) as Record<string, unknown>;
  const shares = (c: Node) => { const cs = (c.style ?? {}) as Record<string, unknown>; return cs.flexBasis === 0 && cs.flexDirection !== "row" && nodesIn(c, CONTENT_NODES) >= CONTENT_NODES; };
  if (kids && st.flexDirection === "row" && st.flexWrap === undefined && kids.filter(shares).length >= 2) {
    return {
      ...n, style: { ...st, flexWrap: "wrap" } as Node["style"],
      children: kids.map((c) => (shares(c) ? { ...c, style: { ...(c.style ?? {}), flexBasis: DESK_COL_MIN } as Node["style"] } : c)),
    };
  }
  return kids ? { ...n, children: kids } : n;
}

/** The window's sidebar: the mark, the three tabs as living icons, your bots (live), Make a bot, the desk's pages, settings. */
/**
 * THE SIDEBAR'S PLACES ARE PLACES, NOT STEPS. Each one opens with nothing behind it, as a tab does (`root`): pushed, a few minutes
 * moving between bots in the sidebar left a stack of every one, and Back walked the whole way back through them.
 */
// `replace` as well: a window build from before `root` swaps the page up for the place instead of pushing it, so even there
// the stack stops growing with every click in the sidebar.
const asRoot = (a: ActionSpec): ActionSpec => (a.kind === "navigate" ? { ...a, root: true, replace: true } : a);

/**
 * The bots a person is SHOWN as bots: every one but Talk, which is the screen every bot answers in, not one of them
 * (it is the first tab).
 */
export const listedBots = (ctx: Pick<BotsCtx, "live">): LiveBot[] => ctx.live.bots.filter((b) => !(b.builtin && b.slug === "talk"));
/** Sribbu is listed (the mail bot, with the meetings and Notes inside it: screens/bots/sribbu.ts), so Notes has no place of its own. */
export const sribbuListed = (ctx: Pick<BotsCtx, "live">): boolean => ctx.live.bots.some((b) => b.builtin && b.slug === "mail");

export function sidebar(ctx: BotsCtx, active?: string, again?: ActionRef): Node {
  const live = ctx.live;
  const plain = (name: IconName, on: boolean) => icon(name, { size: 20, color: on ? C.ink : C.meta });
  return col([
    row([box([tailzuMark(28)], { flexShrink: 0 }), text("X0 Bot", { size: 17, weight: 700, tracking: -0.3, style: { whiteSpace: "nowrap", overflow: "hidden" } })],
      { gap: 10, paddingHorizontal: 8, paddingBottom: 16, overflow: "hidden" }),
    ...tabsNow().map((t) => navItem(t.title, tabGlyph(t.id, active === t.id, live.tab, 22), active === t.id, toTab(t.id), 44, again)),
    // No "Your bots" list (Dec 20), as on the phone (docs/talk-door.md): the bots are reached through Xobe.
    box([], { height: 1, backgroundColor: C.divider, marginVertical: 8, marginHorizontal: 10 }),
    ...(ctx.desk.pages ? [navItem("Today", plain("today", active === "today"), active === "today", asRoot(open(SCREENS.today)), 40)] : []),
    ...(ctx.desk.notes && !sribbuListed(ctx) ? [navItem("Notes", plain("notes", active === "notes"), active === "notes", asRoot(open(SCREENS.notes)), 40)] : []),
    grow(),
    navItem("Settings", plain("settings", active === "settings"), active === "settings", asRoot(open(SCREENS.settings)), 40),
  ], {
    width: DESK_SIDE, flexShrink: 0, height: "100%", borderRightWidth: 1, borderRightColor: C.divider, paddingTop: 22, paddingHorizontal: DESK_SIDE_PAD, paddingBottom: 18, gap: 2,
    backgroundColor: C.paper, overflowX: "hidden", overflowY: "auto",
  });
}

export interface PageOpts {
  /** A top-level page: the phone shows the tab bar with this tab lit; the window lights it in the sidebar. */
  tab?: TabId;
  /** The window's lit sidebar item when the page is not a tab: a bot's slug, "make", "today", "notes", "settings". */
  nav?: string;
  /** The screen's title (the window's title bar, the screen reader). Not drawn: draw a `title()` in the body. */
  title?: string;
  /** A back bar on top. true: navigateBack. */
  back?: boolean | ActionRef;
  /** The back bar's title. */
  backTitle?: string;
  backRight?: Node;
  body: Node[];
  /** Pinned under the content: the ask bar, a screen's one primary button. */
  footer?: Node[];
  /** The footer with no padding of its own, straight on top of the bar under it (the bot who lives behind that bar). */
  footerFlush?: boolean;
  state?: Record<string, unknown>;
  actions?: Record<string, ActionSpec>;
  /** Between the body's blocks (22 on the phone, 28 in the window by default). */
  gap?: number;
  /**
   * The window's main column at most this wide — but never narrower than DESK_COLUMN: a page that asked for 760 or 880
   * stopped two thirds across a wide window with a blank strip beside it. Only a wider ask changes anything now.
   */
  maxWidth?: number;
  /**
   * The window's page fills the window and does not scroll as a whole: the body scrolls inside itself (Xode's chat beside its job). The
   * page then scrolls ONLY where the body has a box of its own that does (`overflowY: "auto"`, or a scrollBox): with none, whatever is
   * longer than the window is out of reach. A chat that is the whole page needs no `fixed`: `startAtEnd` with its box as the `dock`.
   * The phone's page is unchanged, unless `fills`.
   */
  fixed?: boolean;
  /** The phone: the body fills what the footer leaves, and nothing scrolls (a page of its own to touch: the editor). */
  fills?: boolean;
  /** Over the top of the page, outside its scroll (a HeadBar): before the phone's Screen, before the window's column. */
  pinned?: Node[];
  /**
   * The phone: ONE SURFACE. The pinned head, the footer and the tab bar float over the scroll with no ground of their own, and
   * what scrolls runs under them from edge to edge (Xobe). `top` and `bottom`: the room the body leaves at its two ends, so its
   * first and last things start clear of them.
   */
  floatEnds?: { top: number; bottom: number };
  /** The phone: the back arrow stays at the top while the page scrolls under it, instead of scrolling away with the body. */
  pinBack?: boolean;
  /**
   * The phone's head that stays put while the body scrolls under it (Nudj: its head, Your work / Work in space, the days), drawn
   * in the page's own padding. The window, which has room, draws it at the top of the body as before.
   */
  top?: Node[];
  /** Live topics this screen listens to (src/live/bus.ts): when one changes, the open screen reloads itself. */
  live?: string[];
  /**
   * Pull-a-bot on the page's scroll (shared/types/sdui.ts 3g): `top`, `bottom` or both; the list's `items` (ids: after a
   * refresh, the ones not there before are new); where new ones land (`newAt`, top by default); which bot (`avatar`).
   * Sent only to a phone whose build pulls a bot (canPullBot); the window and older builds get the page as before.
   */
  pullBot?: Omit<PullBotSpec, "font">;
  /**
   * A call made when the tab this page is on is tapped again, before the refresh that tap brings (the Wall asks for a fresh order). In
   * the window it also makes the lit tab in the sidebar something to press, which it otherwise is not. `stay` belongs on it: the
   * refresh is the page being fetched again, once.
   */
  tabFirst?: ActionSpec;
  /** Run when the page is scrolled near its end, once for each height (a build with SCREEN_END_CAPABILITY): the Wall's next posts. */
  onEnd?: ActionRef;
  /** Run when the person scrolls near the page's top, once for each height (a build with SCREEN_START_CAPABILITY): Talk's earlier turns. */
  onStart?: ActionRef;
  /** Listen for the wake phrase while this page is on show (only for a build that declares WAKE_LISTEN_CAPABILITY). */
  wake?: WakeSpec;
  /** This page uses the microphone itself (the video call, a meeting being recorded): no "Hey Xo" listening on it. */
  noWake?: boolean;
  /** The phone does not lock while this page is on show (only for a build that declares KEEP_AWAKE_CAPABILITY). */
  keepAwake?: boolean;
  /**
   * The window draws the body on a card over a soft wash, beside the sidebar, instead of across the whole page (Settings): it reads as
   * something opened over the app, closed with its own ×. The phone's page is unchanged.
   */
  sheet?: boolean;
  /**
   * Opens scrolled to its end and stays there while new things come in, unless the person scrolled up (a feed, newest at the bottom):
   * the phone's Screen, the window's scrolling column. Only for a build with KitExtras. In the window, over a `dock` (a chat over its
   * box), the column hangs from its end whatever the build (deskPage).
   */
  startAtEnd?: boolean;
  /**
   * With startAtEnd: the state path that holds while an answer is on its way (Talk's `asking`). Meanwhile the phone's page stays
   * where it is, however the answer written in above the box grows; once it lets go, the page shows the new turn from its start, not
   * its end (Screen.tsx). A build that does not know it keeps following the end, as before.
   */
  holdEndWhile?: string;
  /**
   * Under the page, outside what scrolls: the phone's footer (as `footer`), the window's foot of the main column (the column becomes
   * the scrolling part and this, at the window's full height). A bot's stage with his thought.
   */
  dock?: Node[];
  /** The window's one key talks to this screen's bot (only for canDeskTalk; every other build gets none). */
  talkTo?: TalkTo;
  /**
   * Never kept on the device: `cacheTtlSeconds: 0`, whatever the screen id would otherwise get. The phone writes every page with a
   * cache time to AsyncStorage, which goes into the device backup, so a page that draws something that must not be backed up (a
   * bot's health numbers) passes this. Per page, not per screen id: the same screen for a bot with health off is kept as before.
   */
  keep?: false;
}

/** A phone whose build pulls a bot in its pull to refresh (PULL_BOT_CAPABILITY). */
export const canPullBot = (ctx: BotsCtx): boolean => ctx.client === "phone" && ctx.can.has(PULL_BOT_CAPABILITY);

/** The most item ids a screen sends for pull-a-bot to compare (a long feed: its newest). */
export const PULL_BOT_MAX_ITEMS = 300;

/** A page's pullBot, as the phone gets it: the edges on, its ids once each, its words in the page's own face. Nothing on: none. */
function pullBotOf(ctx: BotsCtx, o: NonNullable<PageOpts["pullBot"]>): PullBotSpec | undefined {
  if (o.top !== true && o.bottom !== true) return undefined;
  const items = o.items ? [...new Set(o.items.map(String))].slice(0, PULL_BOT_MAX_ITEMS) : undefined;
  // `tapOnly` to a build that knows it. One that does not would pull with the finger either way: the server decides what that brings.
  const tapOnly = o.tapOnly === true && ctx.can.has(PULL_BOT_TAP_CAPABILITY);
  return {
    ...(o.top ? { top: true } : {}), ...(o.bottom ? { bottom: true } : {}), ...(items ? { items } : {}),
    ...(o.newAt ? { newAt: o.newAt } : {}), ...(o.avatar !== undefined ? { avatar: o.avatar } : {}), ...(tapOnly ? { tapOnly } : {}), font: FACE.semibold,
  };
}

/** A page for whichever client is asking: phonePage or deskPage. Most screens need only this. */
export function page(ctx: BotsCtx, o: PageOpts): ScreenResponse {
  if (ctx.inChat) return inChatPage(ctx, o);
  const w = ctx.wrap;
  const state = w ? { ...(w.state ?? {}), ...(o.state ?? {}) } : o.state;
  if (o.top?.length && ctx.client !== "desktop") {
    // The phone: the head pinned over the scroll, the body under it. A wrap that cannot split keeps the head in the body.
    if (!w || w.split) {
      const top = w?.split ? w.split.top(o.top) : o.top;
      const body = w?.split ? w.split.body(o.body) : o.body;
      const pinnedTop = col(top, { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 10, gap: 12, backgroundColor: C.paper, borderBottomWidth: 1, borderBottomColor: C.divider });
      return phonePage(ctx, { ...o, top: undefined, pinned: [...(o.pinned ?? []), pinnedTop], body, ...(state ? { state } : {}) });
    }
  }
  const merged = o.top?.length ? { ...o, top: undefined, body: [...o.top, ...o.body] } : o;
  const p = w ? { ...merged, body: w.body(merged.body), ...(state ? { state } : {}) } : merged;
  return ctx.client === "desktop" ? deskPage(ctx, p) : phonePage(ctx, p);
}

/**
 * Pages the phone must never show from what it kept: a decision or a job in flight (an approval, a Xode job and its
 * question, a link to approve, the lock), Offline (which is its own record of what waits), a call (ringing one moment,
 * over the next), and "Plan something" (its drafts live in its state: a kept copy drawn first, then the fresh one swapped in with a new
 * Store, would wipe what was typed).
 */
const NEVER_KEPT = /^bots\.(code\.|attach$|done$|failed$|approve$|offline$|link$|lock$|plan\.call$|plan\.make$)/;

/**
 * Pages that only change when the person changes them (settings, a bot's voice, the people they blocked): kept ten
 * minutes, so going in and out of them never fetches or redraws. Any write the person makes drops every kept page (the
 * apps do that on every call that is not a read), so they are never shown stale after a change.
 */
const STEADY = /^bots\.(notify|privacy|blocked|settings|language|make|store|avatars|delete-account|keybot\.(style|tone|words|voices|settings|haptics|name))$/;
const STEADY_SECONDS = 600;

/**
 * "HEY XO", ANYWHERE IN THE APP. Talk sets its own (it starts the conversation where it is). Every other page on a phone that can
 * listen and hold a live call listens too, unless it uses the microphone itself or keeps the phone awake for a recording: heard,
 * the phone goes to Talk, which starts the conversation as it opens (talkDoor.ts, TalkLive claimWake) and answers what was said.
 */
function wakeOf(ctx: BotsCtx, o: PageOpts): WakeSpec | undefined {
  if (!ctx.can.has(WAKE_LISTEN_CAPABILITY)) return undefined;
  if (o.wake) return o.wake;
  if (ctx.client !== "phone" || o.noWake || o.keepAwake || !canRealtimeCall(ctx)) return undefined;
  try { if (!talkRealtimeFor(ctx.user?.id)) return undefined; } catch { return undefined; }
  return { path: "/v1/botsapp/talk/wake", onWake: toTab("talk"), statePath: "wakeState" };
}

/** A page as the chat draws it (BotsCtx.inChat): what is on it, in a column. What fills a page of its own (a site, a live view) stands this tall. */
const IN_CHAT_TALL = 540;
function inChatPage(ctx: BotsCtx, o: PageOpts): ScreenResponse {
  const stand = (n: Node): Node => {
    const kids = n.children?.length ? { children: n.children.map(stand) } : {};
    if ((n.type !== SITE_VIEW_COMPONENT && n.type !== LIVE_VIEW_COMPONENT) || (n.style as Style | undefined)?.height !== undefined) return { ...n, ...kids };
    return { ...n, ...kids, style: { height: IN_CHAT_TALL, borderRadius: RADIUS.list, borderWidth: 1, borderColor: C.line, overflow: "hidden" } };
  };
  // Its name and its way back stand over it already: the head's row goes, and the same words again at the top of what is on it.
  const name = (n: Node): boolean => n.type === "Text" && !!o.title && n.props?.content === o.title;
  const presses = (n: Node): boolean => !!n.on || (n.children ?? []).some(presses);
  // The bot's face beside its name goes with the name, where there is nothing in the row to press.
  const named = (n: Node): boolean => name(n) || (!!n.children?.some(name) && (n.style as Style | undefined)?.flexDirection === "row" && !presses(n))
    || (n.children?.[0]?.props as { accessibilityLabel?: unknown } | undefined)?.accessibilityLabel === "Back";
  const without = (n: Node, deep: number): Node => (n.on || !n.children?.length || deep > 4 ? n : { ...n, children: n.children.filter((c) => !named(c)).map((c) => without(c, deep + 1)) });
  const unnamed = (ns: Node[]): Node[] => {
    const [first, ...rest] = ns.filter((n) => !named(n));
    if (!first) return [];
    const top = without(first, 0);
    return top.children?.length === 0 && first.children?.length ? rest : [top, ...rest];
  };
  return {
    schemaVersion: SDUI_SCHEMA_VERSION, screenId: ctx.screenId, ...(o.title ? { title: o.title } : {}),
    state: { ...(o.state ?? {}) }, ...(o.actions ? { actions: o.actions } : {}), ...(o.live?.length ? { liveTopics: o.live } : {}),
    root: col([...(o.top ?? []), ...unnamed(o.body), ...(o.footer ?? [])].map(stand), { gap: Math.min(o.gap ?? 16, 16) }),
  } as ScreenResponse;
}

const MOTIONS = ["enter", "exit", "loop", "drive", "layout"];
/** Whether anything in a tree carries vocabulary-2 motion (`enter`, `exit`, `loop`, `drive`, `layout`). */
function movesIn(n: Node | undefined): boolean {
  if (!n || typeof n !== "object") return false;
  const m = (n as { motion?: unknown }).motion;
  if (m && typeof m === "object" && MOTIONS.some((k) => k in (m as object))) return true;
  return (n.children ?? []).some(movesIn);
}
/**
 * A tree with its keyframes taken out, as Reduce Motion leaves it: every node at its loop's first key. All that changes what is
 * drawn there is a node that starts out of sight (a loop whose opacity opens at 0: the steam's second wisp, the ringed world's
 * moon), which goes; every other moving node stays, still.
 */
function stilled(n: Node): Node | undefined {
  const m = (n as { motion?: { loop?: { opacity?: { k?: Array<[number, number]> } } } & Record<string, unknown> }).motion;
  const moves = !!m && typeof m === "object" && MOTIONS.some((k) => k in m);
  if (moves && m!.loop?.opacity?.k?.[0]?.[1] === 0) return undefined;
  const { motion: _gone, ...rest } = n as Node & { motion?: unknown };
  const kept = moves ? (rest as Node) : n;
  return kept.children ? { ...kept, children: kept.children.map(stilled).filter((c): c is Node => !!c) } : kept;
}
/**
 * A PAGE WITH NO TAB BAR THAT HAS MARKS THAT MOVE (glyphs.ts movingMark; the send key's take-off). A phone plays keyframes only on a
 * page whose `needs` name the motion block, and a page that states one block is held to all of them (sdui2/gate.ts). So such a page
 * states what it uses, and is sent moving only while that is motion and the head's gesture, which this phone has. A page that uses
 * anything else, or a phone without the block, gets the same page still: no keyframes at all, and nothing that only they would have
 * brought into sight. A page with nothing that moves is sent exactly as it always was.
 */
function movingOrStill(ctx: BotsCtx, s: ScreenResponse): ScreenResponse {
  if (!movesIn(s.root)) return s;
  if (canGlyphMotion(ctx)) {
    const moving = vocab2(s, { needs: ["motion"] });
    if ((moving.needs ?? []).every((b) => (b === "motion" || b === "gesture") && hasBlock(ctx, b))) return moving;
  }
  return s.root ? { ...s, root: stilled(s.root) ?? s.root } : s;
}

function response(ctx: BotsCtx, o: PageOpts, root: Node): ScreenResponse {
  const pullBot = o.pullBot && canPullBot(ctx) ? pullBotOf(ctx, o.pullBot) : undefined;
  return {
    schemaVersion: SDUI_SCHEMA_VERSION, screenId: ctx.screenId, ...(o.title ? { title: o.title } : {}),
    // Kept, but stale after a second: a page opened before shows at once from what the phone kept and is fetched again
    // behind it (SduiApp's show-then-revalidate), so nothing waits on the network twice and nothing stays stale. At 0 the
    // phone kept nothing, every tap waited on the server, and even the tabs it warmed at launch were thrown away.
    hideChrome: true, look: "bots", theme: BOTS_THEME,
    cacheTtlSeconds: o.keep === false || NEVER_KEPT.test(ctx.screenId) ? 0 : STEADY.test(ctx.screenId) ? STEADY_SECONDS : 1,
    state: { ask: "", asking: false, ...(o.state ?? {}) }, ...(o.actions ? { actions: o.actions } : {}), root,
    ...(o.live?.length ? { liveTopics: o.live } : {}),
    ...(pullBot ? { pullBot } : {}),
    ...(wakeOf(ctx, o) ? { wake: wakeOf(ctx, o)! } : {}),
    ...(o.keepAwake && ctx.can.has(KEEP_AWAKE_CAPABILITY) ? { keepAwake: true } : {}),
    ...(o.talkTo && canDeskTalk(ctx) ? { talkTo: o.talkTo } : {}),
  };
}

/** Starts at its end: only asked of a build that keeps it (KitExtras), so no older build is sent the prop. */
const atEnd = (ctx: BotsCtx, o: PageOpts): boolean => !!o.startAtEnd && ctx.can.has(KIT_EXTRAS_CAPABILITY);

const backNode = (o: PageOpts): Node[] =>
  o.back ? [backBar({ title: o.backTitle, onBack: o.back === true ? undefined : o.back, right: o.backRight })] : [];

/**
 * The phone's page (390 wide in the boards): white, 20 at the sides, safe-area aware, the body scrolls, the footer
 * and the tab bar stay put. A top-level page (`tab`) ends with the tab bar.
 */
/** A build whose Screen runs `on.onEndReached` near its end (the Wall flows on with it). */
export const canEnd = (ctx: BotsCtx): boolean => ctx.can.has(SCREEN_END_CAPABILITY);
/** A build whose Screen runs `on.onStartReached` near its top and keeps the reader's place (Talk scrolls back with it). */
export const canStart = (ctx: BotsCtx): boolean => ctx.can.has(SCREEN_START_CAPABILITY);
/** The Screen's own events: near its end, near its top, each for a build that runs it. */
function screenOn(ctx: BotsCtx, o: PageOpts): { on?: Record<string, ActionRef> } {
  const on = { ...(o.onEnd && canEnd(ctx) ? { onEndReached: o.onEnd } : {}), ...(o.onStart && canStart(ctx) ? { onStartReached: o.onStart } : {}) };
  return Object.keys(on).length ? { on } : {};
}

export function phonePage(ctx: BotsCtx, o: PageOpts): ScreenResponse {
  // A dock is the phone's footer: outside the scroll, over the keyboard.
  const footer = [...(o.footer ?? []), ...(o.dock ?? [])];
  // pinBack: the back arrow over the scroll, in the page's own padding, so it never scrolls away.
  const pinBack = !!o.pinBack && !!o.back;
  if (o.floatEnds) return floatingPage(ctx, o, footer, o.floatEnds);
  const pageOf = (moving: boolean): Node => ({
    type: "SafeArea",
    props: { edges: ["top"], barStyle: "dark-content" },
    style: { flex: 1, flexDirection: "column", backgroundColor: C.paper },
    children: [
      ...(pinBack ? [col(backNode(o), { paddingHorizontal: 20, paddingTop: 8, backgroundColor: C.paper })] : []),
      ...(o.pinned ?? []),
      ...(o.fills ? [col([...(pinBack ? [] : backNode(o)), ...o.body], { flex: 1, minHeight: 0, backgroundColor: C.paper, paddingHorizontal: 20, paddingTop: 8, gap: o.gap ?? 22 })] : [{
        type: "Screen",
        props: { paddingBottom: 24, ...(atEnd(ctx, o) ? { startAtEnd: true, ...(o.holdEndWhile ? { holdEndWhile: o.holdEndWhile } : {}) } : {}) },
        ...screenOn(ctx, o),
        style: { backgroundColor: C.paper, paddingHorizontal: 20, paddingTop: o.back && !pinBack ? 8 : 16, gap: o.gap ?? 22 },
        children: [...(pinBack ? [] : backNode(o)), ...o.body],
      } as Node]),
      // The footer sits outside the scroll, so nothing moved it for the keyboard: its field (the ask bar, "Tell Xode what to do")
      // went under the keyboard as it opened. `keyboard: "above"` keeps it just above the keyboard while one of its fields has it.
      // `footerFlush`: no room round it at all, so what it holds sits straight on the bar under it — the bot who lives behind
      // that bar is cut off exactly at its edge, instead of hanging in a white strip over it.
      ...(footer.length ? [{
        ...col(footer, o.footerFlush
          ? { gap: 0, backgroundColor: C.paper }
          : { paddingHorizontal: 20, paddingTop: 8, paddingBottom: o.tab ? 22 : 16, gap: 12, backgroundColor: C.paper }),
        props: { keyboard: "above" },
      }] : []),
      ...(o.tab ? [tabBar(o.tab, ctx.live, { motion: moving, again: ctx.can.has(TAB_AGAIN_CAPABILITY), first: o.tabFirst })] : []),
    ],
  });
  if (!(o.tab && canTabMotion(ctx))) return movingOrStill(ctx, response(ctx, o, pageOf(false)));
  // The moving icons are vocabulary 2, and a page that states one block is held to all of them: the server's gate (sdui2/gate.ts)
  // refuses a stated page that uses a block it leaves out, and the phone is sent "Open X0 again" instead of the page. So the page
  // states everything it uses, and has the moving icons only while that is motion and the head's gesture, which this phone has.
  // A page that also uses anything else (the Wall's paint) keeps still icons and is sent exactly as before, as vocabulary 1, so
  // every other block on it stays as off as it always was.
  const moving = vocab2(response(ctx, o, pageOf(true)), { needs: ["motion"] });
  return (moving.needs ?? []).every((b) => (b === "motion" || b === "gesture") && hasBlock(ctx, b)) ? moving : response(ctx, o, pageOf(false));
}

/**
 * THE PHONE'S PAGE AS ONE SURFACE (PageOpts.floatEnds): the Screen fills it, and over it, with no ground of their own, the pinned
 * head at the top and the footer with the tab bar at the bottom. Nothing marks where they start: what scrolls passes under them.
 * They sit in a box of their own (no padding), so their offsets are the page's edges whatever the safe area does above.
 */
function floatingPage(ctx: BotsCtx, o: PageOpts, footer: Node[], ends: { top: number; bottom: number }): ScreenResponse {
  const clear = <T extends Node>(n: T): T => {
    const style = { ...(n.style ?? {}) } as Record<string, unknown>;
    delete style.backgroundColor; delete style.borderBottomWidth; delete style.borderTopWidth;
    return { ...n, style } as T;
  };
  const pageOf = (moving: boolean): Node => ({
    type: "SafeArea",
    props: { edges: ["top"], barStyle: "dark-content" },
    style: { flex: 1, flexDirection: "column", backgroundColor: C.paper },
    children: [{
      type: "Stack",
      style: { flex: 1, flexDirection: "column", position: "relative" },
      children: [
        {
          type: "Screen",
          props: { paddingBottom: ends.bottom, ...(atEnd(ctx, o) ? { startAtEnd: true, ...(o.holdEndWhile ? { holdEndWhile: o.holdEndWhile } : {}) } : {}) },
          ...screenOn(ctx, o),
          style: { backgroundColor: C.paper, paddingHorizontal: 20, paddingTop: ends.top, gap: o.gap ?? 22 },
          children: [...backNode(o), ...o.body],
        },
        ...(o.pinned?.length ? [col(o.pinned.map(clear), { position: "absolute", top: 0, left: 0, right: 0 })] : []),
        {
          ...col([
            ...(footer.length ? [{
              ...col(footer, o.footerFlush ? { gap: 0 } : { paddingHorizontal: 20, paddingTop: 8, paddingBottom: o.tab ? 22 : 16, gap: 12 }),
              props: { keyboard: "above" },
            }] : []),
            ...(o.tab ? [clear(tabBar(o.tab, ctx.live, { motion: moving, again: ctx.can.has(TAB_AGAIN_CAPABILITY), first: o.tabFirst }))] : []),
          ], { position: "absolute", left: 0, right: 0, bottom: 0 }),
        },
      ],
    }],
  });
  if (!(o.tab && canTabMotion(ctx))) return movingOrStill(ctx, response(ctx, o, pageOf(false)));
  const moving = vocab2(response(ctx, o, pageOf(true)), { needs: ["motion"] });
  return (moving.needs ?? []).every((b) => (b === "motion" || b === "gesture") && hasBlock(ctx, b)) ? moving : response(ctx, o, pageOf(false));
}

/** The window's main column: the whole width beside the sidebar, up to this (only a very wide screen leaves room over). */
export const DESK_COLUMN = 1400;

/**
 * The window's page (1280 x 800 in the boards, fluid): the sidebar on the left, the main column scrolls, the footer
 * stays at its foot. The column fills the window up to DESK_COLUMN.
 */
export function deskPage(ctx: BotsCtx, o0: PageOpts): ScreenResponse {
  const o: PageOpts = { ...o0, body: o0.body.map(stackWhenNarrow), ...(o0.footer ? { footer: o0.footer.map(stackWhenNarrow) } : {}) };
  if (o.sheet) return sheetPage(ctx, o);
  const docked = !!o.dock?.length;
  const width = Math.max(o.maxWidth ?? 0, DESK_COLUMN);
  // pinBack: the back arrow in a strip of its own over the column that scrolls, so it never scrolls away.
  const pinBack = !!o.pinBack && !!o.back;
  // A CHAT OVER ITS BOX HANGS FROM ITS END (column-reverse, as Xode's does): a scroll starts there, and the layout itself holds it there
  // while the answer being written over the box takes room from under it, a picture loads or a turn comes in. The window's own follower
  // (startAtEnd) only looks when the page is painted, and words written in place are no paint: the chat was left behind its newest turn.
  // Someone who scrolled up keeps their place when earlier turns are added on top.
  const hangs = docked && !!o.startAtEnd;
  const scroller = col([
    col([
      ...(pinBack ? [] : backNode(o)),
      ...o.body,
      ...(o.footer?.length ? [grow(), ...o.footer] : []),
    // (Hanging, it must never be squeezed: what stuck out under it would be past the end, out of reach.)
    ], { maxWidth: width, width: "100%", flexGrow: 1, gap: o.gap ?? 28, ...(o.fixed ? { flexShrink: 1, minHeight: 0 } : hangs ? { flexShrink: 0 } : {}) }),
  ], {
    flexGrow: 1, flexShrink: 1, minWidth: 0, ...(docked || pinBack ? { minHeight: 0 } : { height: "100%" }), overflowY: o.fixed ? "hidden" : "auto",
    paddingTop: pinBack ? 16 : DESK_TOP, paddingHorizontal: DESK_MARGIN, paddingBottom: docked ? 8 : 32, ...(hangs ? { flexDirection: "column-reverse" as const } : {}),
  });
  const scrolling: Node = atEnd(ctx, o) ? { ...scroller, props: { ...(scroller.props ?? {}), startAtEnd: true, ...(o.holdEndWhile ? { holdEndWhile: o.holdEndWhile } : {}) } } : scroller;
  // A dock (his stage, a chat's box) at the foot of the window, outside what scrolls: the column scrolls above it. Under a pinned head
  // that takes room (Xobe's) the two share what is left: held to the window's whole height, the dock went off its foot by the head's.
  const main = docked
    ? col([scrolling, col([col(o.dock!, { maxWidth: width, width: "100%" })], { flexShrink: 0, paddingHorizontal: DESK_MARGIN, paddingBottom: 16 })], {
      flexGrow: 1, flexShrink: 1, minWidth: 0, ...(pinBack ? { minHeight: 0 } : { height: "100%", ...(o.pinned?.length ? { minHeight: 0 } : {}) }),
    })
    : scrolling;
  const backed = pinBack
    ? col([col([col(backNode(o), { maxWidth: width, width: "100%" })], { flexShrink: 0, paddingTop: DESK_TOP, paddingHorizontal: DESK_MARGIN, backgroundColor: C.paper }), main], {
      flexGrow: 1, flexShrink: 1, minWidth: 0, height: "100%",
    })
    : main;
  // Pinned (a HeadBar): just before the column that scrolls, in a frame of their own, so they stay over its top.
  const column = o.pinned?.length ? col([...o.pinned, backed], { flexGrow: 1, flexShrink: 1, minWidth: 0, height: "100%", position: "relative" }) : backed;
  // (A docked page is as tall as the window, however short: held to 600, the type box was under a small window's foot.)
  const again = o.tab && o.tabFirst ? tabAgainAction(ctx.can.has(TAB_AGAIN_CAPABILITY), o.tabFirst) : undefined;
  const root = row([sidebar(ctx, o.tab ?? o.nav, again), column], { height: "100%", minHeight: docked ? 0 : 600, alignItems: "stretch", backgroundColor: C.paper });
  return response(ctx, o, root);
}

/** The window's sheet (PageOpts.sheet): the sidebar, then a wash with the body on one card, at most 960 wide, that scrolls inside. */
function sheetPage(ctx: BotsCtx, o: PageOpts): ScreenResponse {
  const sheet = col(o.body, {
    width: "100%", maxWidth: o.maxWidth ?? 960, gap: o.gap ?? 18, backgroundColor: C.paper, borderRadius: 24, borderWidth: 1, borderColor: C.line,
    paddingTop: 22, paddingHorizontal: 26, paddingBottom: 26, boxShadow: "0 24px 60px rgba(10,10,10,.10), 0 2px 8px rgba(10,10,10,.04)",
  });
  const wash = col([sheet], {
    flexGrow: 1, flexShrink: 1, minWidth: 0, height: "100%", overflowY: "auto", alignItems: "center",
    paddingTop: DESK_TOP, paddingHorizontal: DESK_MARGIN, paddingBottom: 28, backgroundColor: SHEET_WASH,
  });
  return response(ctx, o, row([sidebar(ctx, o.tab ?? o.nav), wash], { height: "100%", minHeight: 600, alignItems: "stretch", backgroundColor: C.paper }));
}
/** Behind a sheet: a shade under the page's white, so the card stands on it. */
const SHEET_WASH = "#f2f2f0";

/** The page for a screen id that is not built yet: says so, and offers the way back. */
export function comingSoon(ctx: BotsCtx): ScreenResponse {
  return page(ctx, {
    back: true, title: "On its way",
    body: [emptyState({ pose: "think", title: "This part is on its way", body: "It's being built. Everything else works as before." })],
  });
}

/**
 * No money on any screen: what Tailzu costs, a price, an amount. Use is shown the way the usage meter shows it (src/you/usage.ts):
 * `usageMeter`, `percent` ("64%") and `whenWords` ("Thu 9 am").
 */

/** "this month", or "this stretch" on a server that cuts the month into windows (USAGE_STRETCHES): what every line about use says. */
export const spanOf = (ctx: { live: { usage: { windows: boolean } } }): string => (ctx.live.usage.windows ? "this stretch" : "this month");

/** A usage meter: "This month · 64% used", its bar, and when it starts again. `used` is a fraction (0.64); never an amount. */
export function usageMeter(label: string, used: number, o: { resets?: string; color?: string; height?: number } = {}): Node {
  const part = Math.max(0, Math.min(1, used));
  return col([
    row([text(label, { size: 14, weight: 600 }), grow(), text(`${Math.round(part * 100)}% used`, { size: 14, color: C.grey70 })]),
    meter(part, 1, { color: o.color ?? C.ink, height: o.height ?? 6 }),
    ...(o.resets ? [meta(o.resets, { size: 12 })] : []),
  ], { gap: 8 });
}

/** Minutes as a person reads them: "45 min", "2 h", "1 h 20 min". */
export function duration(min: number): string {
  const m = Math.round(min);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  return r >= 10 ? `${h} h ${r} min` : `${h} h`;
}

// ===================================================================== a live page, and the outbox (shared/types/sdui.ts 3e)

/** A build that draws LiveView: a running page or artifact, in a sandbox of its own. */
export const canLive = (ctx: BotsCtx): boolean => ctx.can.has(LIVE_VIEW_COMPONENT);

/**
 * A running page (LiveView): from `url`, or the `html` the server wrote (run as `origin`). Its loading and error states are the app's
 * own, in these words. What the page says goes to `messagePath`, then `onResult` runs; `sendPath` names the state the page is told
 * whenever it changes (its window.tzLive). Give it a height, or let it grow in a box that has one.
 */
export function liveView(p: LiveViewProps, o: { sendPath?: string; onResult?: ActionRef; onError?: ActionRef; style?: Style } = {}): Node {
  return {
    type: "LiveView",
    props: { loadingText: "Loading…", errorText: "Couldn't show this page.", retryText: "Try again", fontFamily: FACE.regular, ...p },
    style: { backgroundColor: C.paper, overflow: "hidden", ...(p.height ? { height: p.height } : {}), ...o.style },
    ...(o.sendPath ? { bind: { send: o.sendPath } } : {}),
    ...(o.onResult || o.onError ? { on: { ...(o.onResult ? { onResult: o.onResult } : {}), ...(o.onError ? { onError: o.onError } : {}) } } : {}),
  };
}

/** A build that draws SiteView: a real site, signed in on the phone and read there (shared/types/sdui.ts 3e). */
export const canSiteView = (ctx: BotsCtx): boolean => ctx.can.has(SITE_VIEW_COMPONENT);

/**
 * Whether this client is sent the account's session for a site (SiteViewProps.session). The first bundles that said
 * SITE_VIEW_SESSION held the site view on about:blank while the session loaded. The iPhone's web view cannot be given that as an
 * address and the app went down (8.9.3 build 89), and those bundles are in the store. So an iPhone is sent the session only when
 * its bundle says SITE_VIEW_SESSION_2 (it holds on an empty page of its own); Android opens about:blank without trouble and gets
 * it on either name, and so does the window, whose site view is its own and never had the fault. A phone that does not say its
 * platform is treated as an iPhone, as in `iPhoneOnly` above.
 */
export const canSiteSession = (ctx: BotsCtx | undefined): boolean =>
  !!ctx && (ctx.can.has(SITE_VIEW_SESSION_2) || (ctx.can.has(SITE_VIEW_SESSION) && (ctx.client === "desktop" || ctx.platform === "android")));

/** A phone whose SiteView can do a thing on a site a step at a time (shared/types/sdui.ts SITE_VIEW_ACT; src/sites/act). */
export const canSiteAct = (ctx: BotsCtx): boolean => ctx.client === "phone" && canSiteView(ctx) && ctx.can.has(SITE_VIEW_ACT);

/** Whether a sign-in here may go to Facebook's sign-in as well as Google's and Apple's (shared/types/sdui.ts SITE_VIEW_SOCIAL). */
export const canSiteSocial = (ctx: BotsCtx): boolean => ctx.can.has(SITE_VIEW_SOCIAL) || ctx.client === "desktop";

/** Whether it may go to another company's: Microsoft's, Okta's, GitHub's (shared/types/sdui.ts SITE_VIEW_SSO). */
export const canSiteSso = (ctx: BotsCtx): boolean => ctx.can.has(SITE_VIEW_SSO) || ctx.client === "desktop";

/** For a real page on a page that does not scroll (PageOpts.fills): all the room left, past the page's own 20 at the sides. */
export const EDGE_TO_EDGE = { flex: 1, minHeight: 0, marginHorizontal: -20 } as const;

/**
 * A real site on the phone (SiteView). Signing in: on.onComplete with { site, url } once they are through. Reading:
 * drawn unseen, on.onResult with the page's words once, on.onError if it cannot.
 *
 * `ctx`: the client asking. A client that `canSiteSession` (an iPhone that declares SITE_VIEW_SESSION_2, an Android
 * or a window that declares either name) is told where the account's session for this site is kept (`session.at`,
 * routes/bots/botsSites.ts), so it loads it before opening and sends it back after; any other build gets the node it always got.
 * `account`: another of their accounts there than the one in use, by its id, or "new" for one being added.
 */
export function siteView(p: SiteViewProps, o: { onComplete?: ActionRef; onResult?: ActionRef; onError?: ActionRef; style?: Style; ctx?: BotsCtx; account?: string } = {}): Node {
  const on = { ...(o.onComplete ? { onComplete: o.onComplete } : {}), ...(o.onResult ? { onResult: o.onResult } : {}), ...(o.onError ? { onError: o.onError } : {}) };
  return {
    type: "SiteView",
    props: { ...p, ...(canSiteSession(o.ctx) && p.site ? { session: { at: `/v1/botsapp/bots/sites/session/${encodeURIComponent(p.site.toLowerCase())}${o.account ? `?account=${encodeURIComponent(o.account)}` : ""}` } } : {}) },
    style: { backgroundColor: C.paper, overflow: "hidden", ...o.style },
    ...(Object.keys(on).length ? { on } : {}),
  };
}

/** A build that keeps an outbox: asks typed offline wait on the device and go out once, in order, when the connection is back. */
export const hasOutbox = (ctx: BotsCtx): boolean => ctx.can.has(OUTBOX_CAPABILITY);

/** Keep an ask in the outbox: POST /v1/shell/ask, once (now, if online). `sub` is its line under it; "{time}" is when it was typed. */
export function keepAsk(client: Client, o: { message: string; bot?: string; label?: string; sub: string }): ActionSpec {
  return {
    kind: "outbox", op: "add", path: "/v1/shell/ask", body: { message: o.message, bot: o.bot ?? "any", device: client, mode: "text" },
    label: o.label ?? o.message, sub: o.sub,
  };
}

export type { BotsLive, LiveBot, NeedsItem };
