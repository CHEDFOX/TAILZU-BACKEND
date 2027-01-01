/**
 * THE CARDS A BOT LEAVES IN A CHAT FOR ITS OWN FLOW (bots/cards.ts): what they say, and the screen each opens.
 *
 *   botCards(ctx, opens, here?) -> Node[]
 *
 * Drawn wherever a turn's links are (parts.ts turnActions): Xobe's thread, a bot's own chat, on both clients. The card says what it
 * is and one thing to press; the flow itself (a lesson, its marking, its end) is one flow however it was reached. In Xobe's thread it
 * opens under the card instead of on a page (inChat.ts): `here` says so, with how a thing to make is drawn and begun there.
 */
import type { Node } from "../../../../../../shared/types/sdui.js";
import type { ActionSpec } from "../../../../../../shared/types/sdui.js";
import { cardOf, type BotCard, type GoCard, type MakeCard } from "../../../../bots/cards.js";
import {
  type BotsCtx, botRoute, C, call, card, col, icon, meta, open, primaryButton, quietButton, row, SCREENS, secondaryButton, seq, text, when,
} from "../../kit.js";
import { said } from "../../said.js";
import { verbatim } from "../../../verbatim.js";
import { toast } from "../firstRun/parts.js";
import { teachIn } from "./teachIn.js";
import { canSpeak, playPill } from "./hear.js";

const ACT = "/v1/widgets/act";
const setState = (path: string, value: unknown): ActionSpec => ({ kind: "setState", path, value }) as ActionSpec;
const CARDS_MOST = 4;

/** In Xobe's thread: what stands for a thing to make there (makeCard.ts startCard; nothing, once it was begun). */
export interface CardsHere { make?: (c: MakeCard) => Node[] }

export function botCards(ctx: BotsCtx, opens: ReadonlyArray<{ url: string }>, here: CardsHere = {}): Node[] {
  return opens.map((o) => cardOf(o.url)).filter((c): c is BotCard => !!c).slice(0, CARDS_MOST)
    .flatMap((c) => (c.k === "make" && here.make ? here.make(c) : [one(ctx, c.k === "go" && here.make ? { ...c, title: askedHere(c) } : c)]));
}

/** A card for a bot's page says, in the thread, what pressing it does there: the page's own question is asked (inChat.ts askedFor). */
function askedHere(c: GoCard): string {
  switch (c.to) {
    case "plan": return "Show my week";
    case "mail": return "Show what's new in my mail";
    case "meetings": return "Show my meetings";
    case "cinema": return "Show what I've made";
    case "bot": return c.title.replace(/^Open /, "Ask ");
    default: return c.title;
  }
}

/** The screen each way opens. */
function wayTo(c: GoCard): ActionSpec {
  const ref = c.ref ?? "";
  switch (c.to) {
    case "plan": return open(SCREENS.plan);
    case "capture": return open(SCREENS.planCapture, { id: ref });
    case "worklink": return open(SCREENS.planLink);
    case "trip": return open(SCREENS.travel);
    case "mail": return open(SCREENS.bot, { slug: "mail", part: "inbox" });
    case "meetings": return open(SCREENS.bot, { slug: "mail", part: "meetings" });
    case "meeting": return open(SCREENS.meetMeeting, { m: ref });
    case "cinema": return open(SCREENS.bot, { slug: "cinema" });
    case "subs": return open(SCREENS.cinemaSubs, { new: "1" });
    case "dub": return open(SCREENS.cinemaDub, { new: "1" });
    case "watch": return open(SCREENS.cinemaWatch);
    case "bot": return botRoute(ref);
    case "reel": return open(SCREENS.oracleReel, { item: ref });
  }
}

const heading = (s: string): Node => text(s, { size: 17, weight: 700, tracking: -0.2, lineHeight: 22 });

function one(ctx: BotsCtx, c: BotCard): Node {
  switch (c.k) {
    case "lesson":
      return card([
        heading(c.name),
        ...(c.goal ? [text(`Unit ${c.at} of ${c.of}: ${c.goal}`, { size: 14, color: C.grey70, lineHeight: 19 })] : []),
        meta([c.due ? `${c.due} due` : "a new lesson", ...(c.words ? [`${c.words} word${c.words === 1 ? "" : "s"}`] : [])].join(" · "), { size: 13 }),
        // Going on in what it is taught in, or another: the card asks, since the lesson itself never does (lingoPage.ts picker).
        ...(c.to ? [primaryButton(`Change to ${c.to.name}`, teachIn(c.target, c.to))] : []),
        (c.to ? secondaryButton : primaryButton)(c.fromName ? `${c.words ? "Continue" : "Start"} in ${c.fromName}` : c.words ? "Continue" : "Start learning", open(SCREENS.lingoSet, { target: c.target })),
        ...(c.fromName && !c.to ? [secondaryButton(`Change from ${c.fromName}`, open(SCREENS.lingoAdd, { pick: "from", target: c.target, name: c.name }))] : []),
      ], { gap: 8 });
    case "learn": {
      const start = (tag: string, name: string): ActionSpec => open(SCREENS.lingoWhy, { target: c.target, name: c.name, from: tag, fromName: name });
      const other = open(SCREENS.lingoAdd, { pick: "from", target: c.target, name: c.name });
      return card([
        heading(c.name),
        meta(c.fromName ? "A set at a time, and it picks up where you stop." : "What should it be taught in? Every meaning is written in it.", { size: 13 }),
        ...(c.from && c.fromName ? [primaryButton(`Start in ${c.fromName}`, start(c.from, c.fromName))] : (c.in ?? []).map((t) => secondaryButton(t.name, start(t.tag, t.name)))),
        quietButton("Another language", other),
      ], { gap: 8 });
    }
    case "pick":
      return card([
        heading("Which language?"),
        meta("You can learn more than one at a time.", { size: 13 }),
        primaryButton("Pick a language", open(SCREENS.lingoAdd)),
      ], { gap: 8 });
    case "go":
      return row([
        col([text(c.title, { size: 15, weight: 600, lineHeight: 20 }), ...(c.line ? [meta(c.line, { size: 13, lineHeight: 18 })] : [])], { gap: 2, flexGrow: 1, flexShrink: 1 }),
        icon("chevron", { size: 18, color: C.meta }),
      ], { gap: 10, alignItems: "center", minHeight: 48, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1, borderColor: C.line, backgroundColor: C.paper }, wayTo(c));
    case "act": {
      // Pressed once: the button gives way to what it did. The act door refuses a second press by itself.
      const gone = `acted_${c.item.replace(/[^A-Za-z0-9]/g, "_")}`;
      return col([
        when({ falsy: gone }, row([(c.action === "ask" ? primaryButton : secondaryButton)(c.label, call("POST", ACT, { item: c.item, action: c.action, key: `card:${c.action}:${c.item}`.slice(0, 120) }, {
          ok: setState(gone, true), fail: toast(c.action === "ask" ? "Couldn't ask that. Try again." : "Couldn't undo that."), stay: true,
        }), { size: "md" })])),
        when({ truthy: gone }, meta(c.action === "ask" ? "Asked." : "Undone.", { size: 13 })),
      ]);
    }
    case "make": {
      const film = c.kind === "film";
      const start: ActionSpec = film
        ? call("POST", "/v1/cinema/films", { idea: c.concept, length: c.seconds, aspect: c.aspect }, {
          assignTo: "card_film", ok: seq(said("Writing your script. It takes about a minute."), open(SCREENS.cinemaFilm, { f: "$state.card_film.film.id" })), fail: toast("Couldn't start the film. Try again."), stay: true,
        })
        : call("POST", "/v1/cinema/pictures", { words: c.concept, aspect: c.aspect, for3d: true }, {
          ok: seq(said("Here's your idea. Build it in 3D when it looks right."), open(SCREENS.bot, { slug: "cinema" })), fail: toast("Couldn't make that picture. Try again."), stay: true,
        });
      return card([
        meta(film ? `A film · ${c.seconds}s · ${c.aspect}` : "In 3D, from a picture of it first", { size: 13 }),
        verbatim(text(c.concept, { size: 15, lineHeight: 21 })),
        primaryButton(film ? "Start the film" : "Start with its picture", start),
        meta(film ? "To change it, just say so here." : "You see the picture before anything is built.", { size: 12 }),
      ], { gap: 10 });
    }
    case "said":
      return card([
        meta(`In ${c.name}`, { size: 13 }),
        col([
          verbatim(text(c.say, { size: 24, weight: 700, lineHeight: 31, tracking: -0.4 })),
          verbatim(text(c.means, { size: 15, color: C.grey70, lineHeight: 20 })),
        ], { gap: 2 }),
        ...(c.note ? [text(c.note, { size: 13, color: C.grey70, lineHeight: 18 })] : []),
        ...(canSpeak(ctx) ? [playPill(c.say, c.target)] : []),
        c.kept
          ? row([icon("check", { size: 14, color: C.meta }), meta("Added to your words. It'll come back in your practice.", { size: 12, style: { flexShrink: 1 } })], { gap: 6, alignItems: "center" })
          : secondaryButton(`Learn ${c.name}`, open(SCREENS.lingoWhy, { target: c.target, name: c.name })),
      ], { gap: 10 });
  }
}
