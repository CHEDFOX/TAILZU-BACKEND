/**
 * START SOMETHING: THE BOTS, AS A LAUNCHER (`bots.start`, opened by the "+" on Activities).
 *
 * Once nobody has to pick a bot to get an answer — you say what you need in Talk and the door routes it — a list of
 * bots has exactly one job left: showing someone what this app can do, at the moment they are looking to begin. That
 * is a PICKER, not a home, and it changes what the list should be:
 *
 *   ORDERED BY KIND, NOT BY STATE. A resident list you see every day should lead with what needs you; a list you open
 *   to EXPLORE should name the kinds, because you are browsing rather than returning. This is the one place in the app
 *   where a taxonomy earns its keep.
 *
 *   EVERY GROUP SAYS WHAT IT IS FOR. "Making — describe it, and they build it" answers the week-one question that a
 *   grid of ten heads never did. This is where someone learns what they have.
 *
 *   ONE BOT A ROW, ALIVE. Each is Home's living tile (BotTiles): the bot playing on its fabric, looking round when another
 *   is tapped, now and then a gesture of his own; then its name, and a short line on what it can do — taller than Home's
 *   rows, because here the line is the point. A build that cannot draw the living tiles gets the same rows, still.
 *
 * KEYLESSBORD IS A TILE LIKE THE REST, in a group of its own ("Wherever you type"). It was once a plain line at the foot,
 * because a keyboard is used by typing in other apps rather than started here; but a card that looked unlike every
 * other read as an afterthought. Its line says what it is and where it works ("in any app"), so the tile promises
 * nothing it does not do, and a tap opens its pages (voices, words, haptics, history) as before.
 */
import { filmsOn } from "../../../../cinema/films.js";
import { type BotTileSpec, type Node } from "../../../../../../shared/types/sdui.js";
import {
  type BotsCtx, type LiveBot, page, col, row, meta, text, C, open, SCREENS, sectionLabel,
  grid, title as pageTitle, botRoute, canMove, canStage, botTiles, botTileSpec, makeTileSpec, botTile, makeBotTile, homeSurprises,
} from "../../kit.js";
import { oracleTileLook } from "./oraclePage.js";
import { mailTileLook } from "./mailPage.js";
import { cinemaTileLook } from "./cinemaPage.js";
import { botsMark } from "../../glyphs.js";
import { idleLine } from "../shell/parts.js";

/**
 * HOW THE BOTS ARE GROUPED. Every built-in belongs to exactly one group; `tests/bots-start.test.ts` holds that, so a
 * built-in added later cannot quietly go missing from the only place people browse.
 */
export const BOT_GROUPS: ReadonlyArray<{ id: string; title: string; line: string; slugs: readonly string[] }> = [
  { id: "day", title: "Your day", line: "What's on, and what's ahead", slugs: ["plan", "oracle"] },
  { id: "said", title: "Said and written", line: "Your mail, your meetings, and what was agreed", slugs: ["mail"] },
  { id: "making", title: "Making", line: "Describe it, and they build it", slugs: ["code", "cinema"] },
  { id: "world", title: "Out in the world", line: "Where you are going, and how you'll speak there", slugs: ["travel", "lingo"] },
  { id: "keys", title: "Wherever you type", line: "Your own voice, in every app you write in", slugs: ["keybot"] },
];

/**
 * Built-ins that are deliberately not tiles here. `talk` is the tab you came from; `meet` is part of Sribbu (the mail
 * bot's tile: screens/bots/sribbu.ts).
 */
export const NOT_TILED: readonly string[] = ["talk", "meet"];

/** Every slug a group claims, for the check that nothing is lost. */
export const GROUPED_SLUGS: readonly string[] = BOT_GROUPS.flatMap((g) => g.slugs);

/**
 * WHAT EACH IS, AND WHAT IT DOES, IN THE FEWEST WORDS: first what the bot actually is ("A note-taker that joins your
 * calls"), then what it does for you, in plain words anyone reads at a glance. Three lines of a tile at most. The built-ins' own words for this page (their
 * `purpose` is written for the door that routes to them, and runs longer); a bot someone made says its purpose, cut to fit.
 */
export const START_LINES: Readonly<Record<string, string>> = {
  plan: "A planner that won't let you quit. Give it a goal; it maps the steps, books the time and chases you to the end.",
  oracle: "A divine being that sees the other side of cause and effect. Ask about love, work or timing; it shows you why.",
  mail: "A scribe for your working life. It answers your inbox, sits in your calls and remembers every word agreed.",
  code: "A developer on call. Say what's broken; it reads your code, fixes it and sends you the change to approve.",
  cinema: "A film studio in your pocket. Describe a video or a poster; it writes, shoots, edits and hands it over done.",
  travel: "A travel planner that does the legwork. Say where and when; it builds the route, the stays and the timings.",
  keybot: "A keyboard that writes like you. Say a rough thought in any app; it types the message you meant to send.",
  lingo: "A language tutor you talk to. It teaches by conversation and brings each word back just before you'd forget it.",
};
const LINE_MAX = 116;

/**
 * KUTT WHILE FILMS ARE OFF (CINEMA_FILMS, cinema/films.ts): a picture of the idea, then the picture built in 3D. The film line above
 * comes back with films; the card never promises what the page cannot make.
 */
export const CINEMA_3D_LINE = "A 3D studio in your pocket. Describe an idea; you see it as a picture, then it's built in 3D from every side.";

export function startLine(b: LiveBot, ctx: BotsCtx): string {
  const own = b.builtin ? (b.slug === "cinema" && !filmsOn() ? CINEMA_3D_LINE : START_LINES[b.slug]) : undefined;
  if (own) return own;
  const p = (b.purpose || "").replace(/\s+/g, " ").trim();
  if (!p) return idleLine(b, ctx.client);
  if (p.length <= LINE_MAX) return p;
  const cut = p.slice(0, LINE_MAX);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), 40)).replace(/[,;:\s]+$/, "")}…`;
}

/** How tall a row is: Home's rows are 104; these carry the name and what the bot can do, with room round them. */
export const START_TILE_HEIGHT = 184;

/**
 * A build that can (BotTilesStage): the bot keeps the top of the card as on Home, and the card grows DOWN for his name
 * and what he can do, which start under him and is never cut: the height is the least it takes, and it grows for a longer line. The stage is the bot's full size (core.ts: his
 * size tops out with a floor of about 80 px); the rest is the words and the padding under them.
 */
export const START_STAGE = 114;
export const START_SUB_LINES = 3;
/**
 * THE NAME ON TOP, THE CARD ENDS JUST BELOW WHAT THE BOT DOES, DONE FROM HERE: no build draws a tile's name above its bot, so
 * the server does it with what every build that draws stages already has.
 *
 *   The tile's own name is a blank line (a no-break space: an empty one is no line on the window and may be one on a phone,
 *   a no-break space is one line on both), and its gap to the line is the least a build takes (1), so the words start where
 *   they always did and the bot still stands on them.
 *   The real name is a Text laid over the top of the card (startCard), in the tile's own face and size, that a tap goes
 *   through (pointerEvents none: React Native's style key, and the window's CSS), so the whole card still opens the bot.
 *   The stage is the name's room over the bot's: START_PAD + START_NAME_LINE over START_STAGE, less the bot's headroom the
 *   name now fills.
 *
 * A card is at least `height` and grows for its words, so `height` is the least a card with ONE line takes; a longer line grows
 * its own card. Each card is its own BotTiles (one tile), so the name over it never depends on how tall the card above wrapped.
 */
export const START_PAD = 22;
/** The tile's name line (BotTiles: 15 px on a 20 px line, both builds). */
export const START_NAME_LINE = 20;
/** The bot's headroom on the old stage that the name over him now takes (START_STAGE kept about 30 px over his head). */
const START_HEADROOM = 24;
export const START_TOP_STAGE = START_PAD + START_NAME_LINE + START_STAGE - START_HEADROOM;
/** The blank name line's gap to the description: the least a build takes (BotTiles reads 0 as its default, 7). */
export const START_BLANK_GAP = 1;
export const START_FIT_HEIGHT = START_TOP_STAGE + START_NAME_LINE + START_BLANK_GAP + 16 + START_PAD;
/** The blank name the tile draws under the bot (see above). */
export const BLANK_NAME = "\u00a0";

/** One bot as a living tile: its name and what it can do (always as a description here, never a status). */
function tileSpec(b: LiveBot, ctx: BotsCtx): BotTileSpec {
  return {
    ...botTileSpec({ ...b, working: false, needs: 0 }, { idle: startLine(b, ctx), onPress: botRoute(b.slug) }),
    state: "idle",
    // Chamen wears its character, the mail bot the postie, the cinema bot the director, as on Home.
    ...(b.builtin && b.slug === "oracle" ? oracleTileLook(ctx) : b.builtin && b.slug === "mail" ? mailTileLook(ctx) : b.builtin && b.slug === "cinema" ? cinemaTileLook(ctx) : {}),
  };
}

/**
 * One card on a stage, its name over the top (see START_TOP_STAGE): the tile with a blank name, and the name laid over it,
 * letting a tap through to the tile.
 */
function startCard(ctx: BotsCtx, t: BotTileSpec): Node {
  const surprises = homeSurprises(ctx);
  const tile = botTiles([{ ...t, name: BLANK_NAME, label: t.label || `${t.name}. ${t.sub}` }], {
    columns: 1, height: START_FIT_HEIGHT, padding: START_PAD, gap: 14, stage: START_TOP_STAGE, subLines: START_SUB_LINES, nameGap: START_BLANK_GAP,
    ...(surprises ? { surprises } : {}),
  });
  const name = text(t.name, {
    weight: 700, size: 15, lineHeight: START_NAME_LINE, tracking: 0.6, upper: true, lines: 1, color: C.ink,
    // One past the pad: the tile's border (1 px) is inside its box, and its words start inside that.
    style: { position: "absolute", top: START_PAD + 1, left: START_PAD + 1, right: START_PAD + 1, pointerEvents: "none" },
  });
  return col([tile, name], { position: "relative" });
}

/** A group's bots, one a row: alive where the build draws it, else the same rows still. `make` adds Make a bot after them. */
export function groupRow(ctx: BotsCtx, bots: LiveBot[], o: { make?: boolean } = {}): Node {
  const height = START_TILE_HEIGHT, padding = 22, gap = 14;
  const make = o.make ? [{ ...makeTileSpec(open(SCREENS.make)), sub: "One sentence is enough" }] : [];
  if (canStage(ctx)) {
    const cards = [...bots.map((b) => tileSpec(b, ctx)), ...make].map((t) => startCard(ctx, t));
    return cards.length === 1 ? cards[0]! : col(cards, { gap });
  }
  if (canMove(ctx)) {
    const surprises = homeSurprises(ctx);
    return botTiles([...bots.map((b) => tileSpec(b, ctx)), ...make], { columns: 1, height, padding, gap, ...(surprises ? { surprises } : {}) });
  }
  return grid([
    ...bots.map((b) => botTile({ ...b, working: false, needs: 0 }, { idle: startLine(b, ctx), onPress: botRoute(b.slug), height, padding })),
    ...(o.make ? [makeBotTile({ onPress: open(SCREENS.make), height, padding })] : []),
  ], 1, gap);
}

/** A group and its line, with its bots under it. Nothing for a group whose bots this person does not have. */
function groupBlock(ctx: BotsCtx, g: (typeof BOT_GROUPS)[number], have: Map<string, LiveBot>): Node[] {
  const bots = g.slugs.map((s) => have.get(s)).filter((b): b is LiveBot => !!b);
  if (!bots.length) return [];
  return [col([
    col([sectionLabel(g.title), meta(g.line, { size: 12, lineHeight: 16 })], { gap: 2 }),
    groupRow(ctx, bots),
  ], { gap: 10 })];
}

export function botsStartPage(ctx: BotsCtx): ReturnType<typeof page> {
  const have = new Map(ctx.live.bots.map((b) => [b.slug, b]));
  // Theirs: anything they made, plus any built-in no group claims — so a built-in added later is still reachable here
  // even before someone puts it in a group (the test says to put it in one).
  const mine = ctx.live.bots.filter((b) => !GROUPED_SLUGS.includes(b.slug) && !NOT_TILED.includes(b.slug));
  return page(ctx, {
    // The back arrow stays at the top while the bots scroll under it.
    back: true, pinBack: true, title: "Start something", nav: "bots",
    body: [
      // The mark is the one the Bots tab used to wear: four dots, a working bot's breathing in its colour. It still
      // means "your bots", which is what this page is.
      row([botsMark(ctx.live.tab, 30), pageTitle("Start something")], { gap: 12, alignItems: "center" }),
      // MAKE A BOT FIRST: the one thing on this page anybody can start from nothing.
      groupRow(ctx, [], { make: true }),
      ...BOT_GROUPS.flatMap((g) => groupBlock(ctx, g, have)),
      // The ones they made, only when there are some (Make a bot is at the top). No "Done" at the foot: it pressed nothing, and Back
      // is where leaving is.
      ...(mine.length ? [col([
        col([sectionLabel("Yours"), meta("The ones you made", { size: 12, lineHeight: 16 })], { gap: 2 }),
        groupRow(ctx, mine),
      ], { gap: 10 })] : []),
    ],
    gap: 22,
  });
}
