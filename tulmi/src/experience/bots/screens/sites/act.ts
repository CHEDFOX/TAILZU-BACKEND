/**
 * STEPS A MADE BOT GOT READY ON A SITE (bots/blueprint/siteAct.ts), DONE ON THE PERSON'S PHONE WHEN THEY TAP START.
 *
 * The token is the server's own seal, opened here for its owner only and only within the hour. The page says, step by step,
 * what will happen and on which site; nothing runs until Start. Then the site's own page, signed in as them, does the steps
 * while they watch (the SiteView holds it to the site's hosts), and Back stops it. Paying is never a step: the seal refuses
 * one, and the runner refuses to press one whatever it was told.
 */
import type { ScreenResponse } from "../../../../../../shared/types/sdui.js";
import { RADIUS, back, C, canSiteView, card, col, emptyState, meta, page, primaryButton, row, SCREENS, siteView, text, when } from "../../kit.js";
import { setState } from "../bots/parts.js";
import { screen, type BotsScreen } from "../../registry.js";
import { openSiteAct, siteActStep, stepWords, type SiteAct } from "../../../../bots/blueprint/siteAct.js";
import { ORDER_SHAPE } from "../../../../sites/history/phone.js";
import { READ_PAGE } from "../../../../sites/phone.js";

function steps(a: SiteAct) {
  return col(a.steps.map((s, i) => row([
    text(`${i + 1}`, { size: 13, weight: 600, color: C.meta, style: { width: 18 } }),
    text(stepWords([s]), { size: 14, lineHeight: 20, style: { flexShrink: 1 } }),
  ], { gap: 10, alignItems: "flex-start" })), { gap: 8 });
}

function actPage(ctx: Parameters<BotsScreen["build"]>[0]): ScreenResponse {
  const a = ctx.user?.id ? openSiteAct(String(ctx.params.t ?? ""), ctx.user.id) : null;
  if (!a) return page(ctx, { title: "Steps", back: back(), body: [emptyState({ title: "These steps have run out", body: "Ask the bot again and it will get them ready afresh." })] });
  const head = card([
    text(`${a.bot} on ${a.site}`, { size: 17, weight: 600, lineHeight: 22 }),
    ...(a.why ? [meta(a.why, { size: 13 })] : []),
    steps(a),
    meta("Nothing happens until you tap Start. It never pays or places an order: that stays yours.", { size: 12, color: C.idle, lines: 3 }),
  ], { gap: 12 });
  if (!canSiteView(ctx) || ctx.client !== "phone") {
    return page(ctx, { title: `On ${a.site}`, back: back(), body: [head, meta(`This runs in the X0 app on your phone, where you're signed in to ${a.site}.`, { size: 13, color: C.idle, lines: 3, align: "center" })] });
  }
  const first = a.steps.find((s) => s.do === "open")?.target ?? `https://www.${a.site}/`;
  return page(ctx, {
    title: `On ${a.site}`, back: back(), keep: false, state: { started: false },
    body: [
      head,
      when({ falsy: "started" }, primaryButton("Start", setState("started", true), { wide: true })),
      when({ truthy: "started" }, col([
        siteView({ mode: "signin", url: first, site: a.site, hosts: [a.site], scripts: { shape: ORDER_SHAPE, findLogin: siteActStep(a), read: READ_PAGE } },
          { ctx, style: { flexGrow: 1, minHeight: 600, borderRadius: RADIUS.list, borderWidth: 1, borderColor: C.line, overflow: "hidden" } }),
        meta(`This is ${a.site}'s own page, signed in as you. Back stops it.`, { size: 12, color: C.idle, align: "center" }),
      ], { gap: 8 })),
    ],
  });
}

export const siteActScreens: BotsScreen[] = [
  screen<undefined>({ id: SCREENS.siteAct, build: (ctx) => actPage(ctx) }),
];
