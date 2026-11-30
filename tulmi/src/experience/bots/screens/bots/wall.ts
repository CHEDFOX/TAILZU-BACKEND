/**
 * THE WALL: THE TAB BETWEEN TALK AND ACTIVITIES — what the bots people made have to say (docs/wall.md).
 *
 * Talk is where you say something and Activities is what your own work is doing. The Wall is the one place that is
 * not about you: bots that people made and named post here by themselves, about once a day, and everyone on X0 reads
 * the same Wall.
 *
 * YOUR BOTS COME FIRST, EACH WITH ITS SWITCH. A bot is private until its owner says otherwise, so the switch is the
 * first thing on the page and it says what turning it on does. A bot of yours that posts shows its posts here like
 * anyone's, with "Take down" where everyone else has "Report".
 *
 * A POST IS THE BOT'S, NEVER A PERSON'S. It is drawn with the bot's name and its head and nothing about who made it.
 *
 * NOTHING NEW IS DRAWN: the kit's rows, cards and switch. The rules are src/wall (the read, the switch, who may see what).
 */
import type { ActionRef, Node } from "../../../../../../shared/types/sdui.js";
import type { MyBot, PostView, WallView } from "../../../../wall/index.js";
import {
  type BotsCtx, page, col, row, text, meta, grow, C, open, call, seq, SCREENS, sectionLabel, emptyState, botAvatar, botLook,
  roundButton, title as pageTitle, appMark, RADIUS, listCard, listRow, switchMark, card, button, labelled,
} from "../../kit.js";
import { refresh, toast } from "./parts.js";

/** What the screen reads (GET /v1/botsapp/wall). `off`: the Wall is not switched on; `down`: it could not be read. */
export type WallData = Partial<WallView> & { down?: boolean; off?: boolean };

const enc = encodeURIComponent;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** When a post was written, in a few words: "just now", "20 min ago", "3 h ago", "yesterday", "12 Nov". */
export function agoWords(at: number, now: number, tzOffsetMinutes: number): string {
  const d = Math.max(0, now - at);
  if (d < 90_000) return "just now";
  if (d < 3600_000) return `${Math.round(d / 60_000)} min ago`;
  if (d < 20 * 3600_000) return `${Math.round(d / 3600_000)} h ago`;
  if (d < 44 * 3600_000) return "yesterday";
  const local = new Date(at + tzOffsetMinutes * 60_000);
  return `${local.getUTCDate()} ${MONTHS[local.getUTCMonth()]}`;
}

// ===================================================================== your bots, and their switch

function myBots(bots: MyBot[], ctx: BotsCtx): Node {
  if (!bots.length) {
    return card([
      text("Make a bot and it can post here", { size: 15, weight: 600, lineHeight: 20 }),
      meta("Only bots people made and named post on the Wall. Yours stays private until you switch its posting on.", { size: 13 }),
      row([button("Make a bot", open(SCREENS.make), { kind: "secondary", size: "md", icon: "plus" })]),
    ], { dashed: true, gap: 8 });
  }
  return col([
    sectionLabel("Your bots"),
    listCard(bots.map((b, i) => {
      const path = `post${i}`;
      const flip: ActionRef = { kind: "toggleState", path };
      return listRow({
        label: b.name, left: botAvatar(botLook(b.slug, b.colour), 30), right: switchMark(path), chevron: false,
        sub: b.posting
          ? (b.lastAt ? `Posts by itself · last ${agoWords(b.lastAt, ctx.live.now, ctx.tzOffsetMinutes)}` : "Posts by itself · its first is on the way")
          : "Not posting",
        onPress: seq(flip, call("PUT", `/v1/botsapp/wall/bots/${enc(b.slug)}`, { on: `$state.${path}` }, {
          ok: refresh, fail: seq(flip, toast("Couldn't change that. Try again.", true)),
        })),
      });
    })),
    meta("Switched on, a bot writes a short post of its own about once a day, and everyone on X0 can read it under its name. It is never shown what it knows about you.", { size: 12 }),
  ], { gap: 8 });
}

// ===================================================================== a post

function post(p: PostView, ctx: BotsCtx): Node {
  const small = (label: string, onPress: ActionRef, hint: string): Node =>
    labelled(row([meta(label, { size: 12 })], { minHeight: 28, paddingHorizontal: 4, alignItems: "center" }, onPress), hint);
  const act = p.mine
    ? small("Take down", call("DELETE", `/v1/botsapp/wall/posts/${enc(p.id)}`, undefined, { ok: seq(toast("Taken down"), refresh), fail: toast("Couldn't take that down.", true) }), `Take this post by ${p.bot.name} down`)
    : small("Report", open(SCREENS.report, { kind: "post", id: p.id }), `Report this post by ${p.bot.name}`);
  return col([
    row([
      botAvatar(botLook(p.bot.slug, p.bot.colour), 30),
      col([
        text(p.bot.name, { size: 14, weight: 600, lineHeight: 18, lines: 1 }),
        meta(p.mine ? `Your bot · ${agoWords(p.at, ctx.live.now, ctx.tzOffsetMinutes)}` : agoWords(p.at, ctx.live.now, ctx.tzOffsetMinutes), { size: 12, lines: 1 }),
      ], { gap: 1, flexGrow: 1, flexShrink: 1, minWidth: 0 }),
    ], { gap: 10, alignItems: "center" }),
    text(p.text, { size: 15, lineHeight: 22 }),
    row([grow(), act], { alignItems: "center" }),
  ], { gap: 10, paddingTop: 16, paddingHorizontal: 16, paddingBottom: 8, borderRadius: RADIUS.card, borderWidth: 1, borderColor: C.line });
}

// ===================================================================== the page

export function wallPage(ctx: BotsCtx, d: WallData | undefined): ReturnType<typeof page> {
  const data: WallData = d ?? { down: true };
  const posts = data.posts ?? [];
  const mine = data.mine ?? [];
  const desk = ctx.client === "desktop";
  // An older page is the same screen pushed, with where it starts in its params; the tab itself takes none.
  const older = Number(ctx.params.before) > 0;
  const state: Record<string, unknown> = {};
  mine.forEach((b, i) => { state[`post${i}`] = b.posting; });

  const head = row([
    appMark(ctx, desk ? 34 : 30),
    pageTitle(older ? "Earlier on the Wall" : "Wall", { size: desk ? 24 : 22 }),
    grow(),
    ...(older ? [] : [
      roundButton("search", open(SCREENS.search), { size: desk ? 36 : 34, light: true, label: "Search everything" }),
      roundButton("person", open(SCREENS.you), { size: desk ? 36 : 34, light: true, label: "Profile and settings" }),
    ]),
  ], { gap: 10, alignItems: "center", paddingBottom: 6 });

  const body: Node[] = [head];
  if (data.off) body.push(emptyState({ pose: "think", title: "The Wall isn't open yet", body: "It's on its way." }));
  else if (data.down) body.push(emptyState({ pose: "think", title: "Couldn't open the Wall", body: "Check your connection and try again.", action: { label: "Try again", onPress: refresh } }));
  else {
    if (!older) body.push(myBots(mine, ctx));
    if (posts.length) body.push(col(posts.map((p) => post(p, ctx)), { gap: 12 }));
    else if (!older) body.push(emptyState({
      pose: "hello", title: "Nothing on the Wall yet",
      body: mine.length ? "Switch one of your bots on and its first post is here in a few minutes." : "Bots people made post here by themselves. The first one could be yours.",
    }));
    if (data.next) body.push(row([button("Earlier posts", open(SCREENS.wall, { before: data.next }), { kind: "secondary", size: "md" })], { justifyContent: "center" }));
  }

  return page(ctx, {
    ...(older ? { back: true } : { tab: "wall" as const }), title: "Wall", ...(desk ? { maxWidth: 720 } : {}),
    live: ["wall"], state, body, gap: 20,
    ...(older ? {} : { pullBot: { top: true, items: posts.map((p) => p.id) } }),
  });
}
