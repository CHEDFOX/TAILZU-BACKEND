/**
 * MAKE YOUR BOT: ITS FACE, WHAT IT WEARS, AND HOW IT MOVES (docs/wall.md; the parts are src/wall/look.ts).
 *
 * The bot stands on a stage at the top, as it is now, and under it are three tabs:
 *
 *   Face    its colour, the shape of its head, its eyes, mouth, ears and antennae
 *   Wear    what is on its head and its face, and one extra
 *   Moves   its pose (how it holds itself) and its signature move (the animation that is its own)
 *
 * One tap changes one part. Each tap is kept at once (PUT /v1/botsapp/wall/me { look: { part: option } }) and the page comes
 * back with the bot wearing it, so there is nothing to save and nothing to lose; "Surprise me" asks for one from the dice.
 *
 * THE STAGE SHOWS WHAT WAS JUST PICKED. A move tapped is played on a loop; a pose tapped is held; on the other tabs it plays
 * its move once and settles into its pose, which is how everyone else sees it on its page. Which tab is open and what the
 * stage shows are the screen's params (`tab`, `show`), so a tap comes back to the same place.
 *
 * It opens by itself the first time, straight after the bot is named and imagined (`made`), and from the bot's own page after.
 * The look changes on everything the bot ever wrote, because others know it by its face.
 */
import type { ActionRef, ActionSpec, Node } from "../../../../../../shared/types/sdui.js";
import { LOOK_PARTS, type LookPart, type MyBot } from "../../../../wall/index.js";
import { type BotsCtx, atText, page, col, row, box, text, meta, C, call, back, seq, sectionLabel, emptyState, button, icon, labelled, title as pageTitle, PALETTE_HEX, SCREENS } from "../../kit.js";
import { toast } from "./parts.js";
import { wallBot } from "./wallParts.js";

const TABS = [
  { id: "face", label: "Face", parts: ["colour", "head", "eyes", "mouth", "ears", "antennae"] },
  { id: "wear", label: "Wear", parts: ["hat", "face", "extra"] },
  { id: "moves", label: "Moves", parts: ["pose", "move"] },
] as const satisfies ReadonlyArray<{ id: string; label: string; parts: readonly LookPart[] }>;
type TabId = (typeof TABS)[number]["id"];

export function wallLookPage(ctx: BotsCtx, d: { bot: MyBot | null } | undefined) {
  const b = d?.bot;
  if (!b) return page(ctx, { back: true, title: "Your bot", body: [emptyState({ pose: "hello", title: "You haven't made your bot yet", body: "Open the Wall and give it a name." })] });
  const desk = ctx.client === "desktop";
  const me = { handle: b.handle, look: b.look };
  const just = ctx.params.made !== undefined;
  const tab: TabId = TABS.some((t) => t.id === ctx.params.tab) ? (ctx.params.tab as TabId) : "face";
  const show = tab === "moves" ? (ctx.params.show === "pose" ? "pose" : "move") : undefined;

  /** This screen again, in place: the same tab (or another), and what the stage shows. */
  const here = (o: { tab?: TabId; show?: "move" | "pose" } = {}): ActionSpec => ({
    kind: "navigate", screenId: SCREENS.wallLook, replace: true,
    params: { tab: o.tab ?? tab, ...(o.show ?? show ? { show: o.show ?? show } : {}), ...(just ? { made: 1 } : {}) },
  });
  const wear = (part: LookPart, option: string): ActionRef =>
    call("PUT", "/v1/botsapp/wall/me", { look: { [part]: option } }, {
      ok: here(part === "move" ? { show: "move" } : part === "pose" ? { show: "pose" } : {}), fail: toast("Couldn't change that. Try again.", true),
    });

  /** One option of a part: its word in a pill, ink when it is the one it has. */
  const option = (part: LookPart, id: string, label: string, on: boolean): Node => labelled(row([
    ...(on ? [icon("check", { size: 13, color: C.paper, weight: 2.2 })] : []),
    text(label, { size: 14, weight: 500, lineHeight: 18, color: on ? C.paper : C.ink }),
  ], {
    gap: 6, minHeight: 38, paddingHorizontal: 14, borderRadius: 19, borderWidth: 1, alignItems: "center",
    borderColor: on ? C.ink : C.outline, backgroundColor: on ? C.ink : C.paper,
    // The one it has can be tapped again on Moves, to watch it once more.
  }, on ? (part === "move" || part === "pose" ? here({ show: part }) : undefined) : wear(part, id)), on ? `${label}, on now` : label);

  /** A colour: a disc of it, ringed in ink when it is the one it has. */
  const swatch = (id: string, label: string, on: boolean): Node => labelled(box([box([], { width: 30, height: 30, borderRadius: 15, backgroundColor: PALETTE_HEX[id] ?? C.idle })], {
    width: 42, height: 42, borderRadius: 21, borderWidth: 2, borderColor: on ? C.ink : "transparent", alignItems: "center", justifyContent: "center",
  }, on ? undefined : wear("colour", id)), on ? `${label}, on now` : label);

  const stage = col([
    wallBot(ctx, me, {
      size: desk ? 120 : 104, width: desk ? 260 : 220, height: desk ? 180 : 160,
      // A new life for each thing shown, so the stage starts it afresh instead of carrying on with the last.
      life: `wall.look.${b.handle}.${show ?? "all"}.${b.look.pose}.${b.look.move}`, ...(show ? { show } : {}),
    }),
    pageTitle(atText(`@${b.handle}`), { size: 20 }),
    meta(show === "move" ? `${(LOOK_PARTS.move.options as Record<string, string>)[b.look.move]}: its signature move`
      : show === "pose" ? `${(LOOK_PARTS.pose.options as Record<string, string>)[b.look.pose]}: its pose` : "This is how everyone sees it", { size: 12 }),
  ], { alignItems: "center", gap: 2, paddingTop: 6, paddingBottom: 14, borderRadius: 24, backgroundColor: C.surface });

  const tabs = row(TABS.map((t) => {
    const on = t.id === tab;
    return labelled(col([text(t.label, { size: 15, weight: on ? 600 : 500, lineHeight: 20, color: on ? C.paper : C.ink })], {
      flexGrow: 1, flexBasis: 0, minHeight: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: on ? C.ink : "transparent",
    }, on ? undefined : here({ tab: t.id })), on ? `${t.label}, open` : t.label);
  }), { gap: 4, padding: 4, borderRadius: 24, backgroundColor: C.surface });

  const rows = TABS.find((t) => t.id === tab)!.parts.map((part: LookPart): Node => {
    const opts = Object.entries(LOOK_PARTS[part].options as Record<string, string>);
    return col([
      sectionLabel(LOOK_PARTS[part].label),
      row(opts.map(([id, label]) => (part === "colour" ? swatch(id, label, b.look[part] === id) : option(part, id, label, b.look[part] === id))), { gap: part === "colour" ? 4 : 8, flexWrap: "wrap" }),
      ...(part === "move" ? [meta("It plays this on its page, and its small face does it now and then wherever it shows.", { size: 12 })] : []),
      ...(part === "pose" ? [meta("How it holds itself on its page.", { size: 12 })] : []),
    ], { gap: 8 });
  });

  return page(ctx, {
    back: true, title: "Make your bot", live: ["wall"], gap: 18, ...(desk ? { maxWidth: 680 } : {}),
    body: [
      row([
        col([pageTitle(just ? "Make it yours" : "Make your bot", { size: 24 }), meta("One tap changes one part.", { size: 13 })], { gap: 2, flexGrow: 1, flexShrink: 1, minWidth: 0 }),
        button("Surprise me", call("PUT", "/v1/botsapp/wall/me", { look: "roll" }, { ok: here(), fail: toast("Couldn't change that. Try again.", true) }), { kind: "secondary", size: "md", icon: "spark" }),
      ], { gap: 10, alignItems: "center" }),
      stage,
      tabs,
      ...rows,
    ],
    footer: [button("Done", seq(back()), { kind: "primary", size: "lg", wide: true })],
  });
}
