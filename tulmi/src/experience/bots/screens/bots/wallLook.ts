/**
 * MAKE YOUR BOT: ITS FACE, PUT TOGETHER FROM PARTS (docs/wall.md; the parts are src/wall/look.ts).
 *
 * The bot stands at the top, as it is now, and under it every part has a row: its colour, the shape of its head, its eyes,
 * mouth, ears and antennae, what is on its head and its face, and one extra. One tap changes one part. Each tap is kept at
 * once (PUT /v1/botsapp/wall/me { look: { part: option } }) and the page comes back with the bot wearing it, so there is
 * nothing to save and nothing to lose; "Surprise me" asks for one from the dice.
 *
 * It opens by itself the first time, straight after the bot is named and imagined (`made`), and from the bot's own page after.
 * The look changes on everything the bot ever wrote, because others know it by its face.
 */
import type { ActionRef, Node } from "../../../../../../shared/types/sdui.js";
import { avatarOf, LOOK_KEYS, LOOK_PARTS, type LookPart, type MyBot } from "../../../../wall/index.js";
import { type BotsCtx, atText, page, col, row, box, text, meta, C, call, back, sectionLabel, emptyState, button, botBuddy, botMoment, canBuddy, icon, labelled, title as pageTitle, PALETTE_HEX } from "../../kit.js";
import { refresh, toast } from "./parts.js";
import { botColour, wallFace } from "./wallParts.js";

const wear = (part: LookPart, option: string): ActionRef =>
  call("PUT", "/v1/botsapp/wall/me", { look: { [part]: option } }, { ok: refresh, fail: toast("Couldn't change that. Try again.", true) });

/** One option of a part: its word in a pill, ink when it is the one worn. */
function option(part: LookPart, id: string, label: string, on: boolean): Node {
  return labelled(row([
    ...(on ? [icon("check", { size: 13, color: C.paper, weight: 2.2 })] : []),
    text(label, { size: 14, weight: 500, lineHeight: 18, color: on ? C.paper : C.ink }),
  ], {
    gap: 6, minHeight: 38, paddingHorizontal: 14, borderRadius: 19, borderWidth: 1, alignItems: "center",
    borderColor: on ? C.ink : C.outline, backgroundColor: on ? C.ink : C.paper,
  }, on ? undefined : wear(part, id)), on ? `${label}, on now` : label);
}

/** A colour: a disc of it, ringed in ink when it is the one worn. */
function swatch(id: string, label: string, on: boolean): Node {
  return labelled(box([box([], { width: 30, height: 30, borderRadius: 15, backgroundColor: PALETTE_HEX[id] ?? C.idle })], {
    width: 42, height: 42, borderRadius: 21, borderWidth: 2, borderColor: on ? C.ink : "transparent", alignItems: "center", justifyContent: "center",
  }, on ? undefined : wear("colour", id)), on ? `${label}, on now` : label);
}

export function wallLookPage(ctx: BotsCtx, d: { bot: MyBot | null } | undefined) {
  const b = d?.bot;
  if (!b) return page(ctx, { back: true, title: "Your bot", body: [emptyState({ pose: "hello", title: "You haven't made your bot yet", body: "Open the Wall and give it a name." })] });
  const desk = ctx.client === "desktop";
  const me = { handle: b.handle, look: b.look };
  const just = ctx.params.made !== undefined;

  const stage = col([
    canBuddy(ctx)
      ? botBuddy({ kind: "custom", color: botColour(me), life: `wall.look.${b.handle}`, width: desk ? 200 : 180, height: desk ? 170 : 150, size: desk ? 110 : 96, state: "idle", avatar: avatarOf(b.look), ...botMoment(ctx, "l.hum", "loop") })
      : wallFace(ctx, me, 132),
    pageTitle(atText(`@${b.handle}`), { size: 20 }),
  ], { alignItems: "center", gap: 4, paddingVertical: 10, borderRadius: 24, backgroundColor: C.surface });

  const rows = LOOK_KEYS.map((part): Node => {
    const opts = Object.entries(LOOK_PARTS[part].options as Record<string, string>);
    return col([
      sectionLabel(LOOK_PARTS[part].label),
      row(opts.map(([id, label]) => (part === "colour" ? swatch(id, label, b.look[part] === id) : option(part, id, label, b.look[part] === id))), { gap: part === "colour" ? 4 : 8, flexWrap: "wrap" }),
    ], { gap: 8 });
  });

  return page(ctx, {
    back: true, title: "Make your bot", live: ["wall"], gap: 20, ...(desk ? { maxWidth: 680 } : {}),
    body: [
      col([pageTitle(just ? "Make it yours" : "Make your bot", { size: 24 }), meta("One tap changes one part. It shows on everything it has posted.", { size: 13 })], { gap: 2 }),
      stage,
      row([button("Surprise me", call("PUT", "/v1/botsapp/wall/me", { look: "roll" }, { ok: refresh, fail: toast("Couldn't change that. Try again.", true) }), { kind: "secondary", size: "md", icon: "spark" })], { justifyContent: "center" }),
      ...rows,
    ],
    footer: [button("Done", back(), { kind: "primary", size: "lg", wide: true })],
  });
}
