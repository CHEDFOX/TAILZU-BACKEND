/**
 * AN ORDER, FILLED IN ON THE SITE WHILE THEY WATCH (src/sites/history, docs/site-portrait.md). Opened from the order card in
 * Talk or from a portrait (params: o, one option's token, checked again here).
 *
 * On a phone that draws a SiteView: what is being ordered, in a card at the top, and under it the site's own page, signed in
 * as them, where the step (src/sites/history/phone.ts orderStep) opens the restaurant, presses "Add" by each dish once and
 * then "View cart". They check the cart and press pay themselves. Back stops it at any moment.
 *
 * A phone that can work a site a step at a time (canSiteAct) does it that way instead (screens/sites/act.ts): the page is looked at
 * before each step, so a dish called something else or a drawer in the way is dealt with rather than waited on. The one order that
 * keeps the fixed script is cash on delivery that X0 itself may place, where each word on the page is checked before the last press.
 *
 * Anywhere else (the window, an older phone): the same card, and a button that opens the site at the restaurant, so the
 * list is in front of them while they add it.
 *
 * The page is the site's, so it is held to the site: the option's address must be https on that site, the site must be one
 * this server allows, and the SiteView may go nowhere else.
 */
import { catalogFor } from "../../../../sites/catalog.js";
import { createHash } from "node:crypto";
import type { ActionRef, Node, ScreenResponse } from "../../../../../../shared/types/sdui.js";
import { codMaxRupees, mayPlaceCod, siteAllowed } from "../../../../sites/gate.js";
import { capFor, checkoutShape } from "../../../../sites/history/checkout.js";
import { ORDER_SHAPE, orderStep } from "../../../../sites/history/phone.js";
import { itemWords, money } from "../../../../sites/history/portrait.js";
import { readOrderToken } from "../../../../sites/history/token.js";
import { SITES_API } from "../../sites.js";
import { kindOf } from "../../../../sites/history/kinds.js";
import type { OrderOption } from "../../../../sites/history/types.js";
import { READ_PAGE } from "../../../../sites/phone.js";
import { type BotsCtx, C, RADIUS, back, box, button, call, canSiteAct, canSiteView, open, up, card, col, divider, emptyState, grow, icon, meta, page, row, SCREENS, seq, siteView, text, when } from "../../kit.js";
import { screen, type BotsScreen } from "../../registry.js";
import { refresh, setState, toast } from "../bots/parts.js";
import { oops } from "../keybotParts.js";
import { loadDossier } from "./dossier.js";
import { actPanel, actState } from "./act.js";
import { sealTask } from "../../../../sites/act/token.js";
import { whyLine } from "./orderCard.js";

/** The site as people say it ("Swiggy", "Amazon"), from the catalog. */
const siteName = (site: string): string => catalogFor(site)?.name ?? site;

/**
 * The order's id: what was pressed is kept under it on the phone, so opening the same order twice in a day never adds the
 * dishes twice. A new day is a new order.
 */
export function orderId(token: string, now = Date.now()): string {
  // clock: a key for what was done once, not a day anybody is told
  return createHash("sha256").update(`${token}|${new Date(now).toISOString().slice(0, 10)}`).digest("hex").slice(0, 16);
}

/** The card above the page: what goes in the cart, and the promise about paying. */
function summary(o: OrderOption, watching: boolean, words?: string): Node {
  const name = siteName(o.site);
  return card([
    row([
      box([icon(o.search ? "search" : "bag", { size: 18 })], { width: 32, height: 32, borderRadius: 16, backgroundColor: C.surface, alignItems: "center", justifyContent: "center" }),
      col([
        text(o.search ? `Searching ${name}` : watching ? `Filling your cart on ${name}` : `Your order on ${name}`, { size: 11, weight: 600, color: C.meta, tracking: 0.4, lineHeight: 14 }),
        text(o.search ? `“${o.place}”` : o.place, { size: 17, weight: 600, lineHeight: 22, lines: 1 }),
        ...(o.items.length ? [meta(itemWords(o.items), { size: 13, lines: 2 })] : []),
      ], { gap: 2, flexShrink: 1, minWidth: 0 }),
      grow(),
      ...(o.total ? [text(`≈ ${money(o.total)}`, { size: 15, weight: 700, lineHeight: 20, lines: 1, style: { flexShrink: 0 } })] : []),
    ], { gap: 10, alignItems: "center" }),
    whyLine(words ?? (o.search ? "Pick what you like. I don't add anything I haven't seen you order." : watching
      ? `I'll open ${o.place}, add ${o.items.length === 1 ? "it" : `these ${o.items.length}`} and show you the cart. You pay.`
      : `Add ${o.items.length === 1 ? "it" : "these"} on ${name} and pay there.`)),
  ], { padding: 14, gap: 10 });
}

/** How they chose to pay, when the choice means something here: a phone that draws a site, and a thing to put in a cart. */
function payOf(ctx: BotsCtx, o: OrderOption): Pay | undefined {
  const pay = ctx.params.pay === "cod" || ctx.params.pay === "online" ? ctx.params.pay : undefined;
  return pay && ctx.client === "phone" && canSiteView(ctx) && kindOf(o.site).cart && !o.search && o.items.length ? pay : undefined;
}

/** What the order screen loads when a payment was chosen: where the site delivers and where its cart is. */
export interface OrderData { deliversTo?: string; cartUrl?: string }

type Pay = "cod" | "online";

/** What the order is called when it is noted as placed: the dish's place, or the thing bought. */
const titleOf = (o: OrderOption): string => (kindOf(o.site).kind === "food" ? o.place : itemWords(o.items)).slice(0, 120);

/** How many items the cart filler is given for this option: a product site adds only the first (history/phone.ts). */
function givenItems(o: OrderOption): string[] {
  const kind = kindOf(o.site);
  if (o.search || !kind.cart) return [];
  const names = o.items.map((i) => i.name);
  return kind.cart === "product" ? names.slice(0, 1) : names;
}

/** What the order is at a glance, for the confirm card: the items, one to a line, each with its count. */
function itemLines(o: OrderOption): Node[] {
  return o.items.slice(0, 5).map((i) => text(i.qty > 1 ? `${i.qty} × ${i.name}` : i.name, { size: 15, lineHeight: 20, lines: 2 }));
}

/**
 * THE CONFIRM CARD for cash on delivery: what is ordered, how it is paid, where it goes, the most it may come to, and one
 * button. "Place this order" only when this person may have an order placed for them and there is a cap to hold it to;
 * otherwise "Get it ready", which takes the order as far as the last button and leaves that to them.
 */
function confirm(o: OrderOption, d: OrderData | undefined, o2: { name: string; cap: number | undefined; place: boolean }): Node {
  return card([
    text("BEFORE I START", { size: 11, weight: 600, color: C.meta, tracking: 0.4, lineHeight: 14 }),
    ...(o.items.length ? [col(itemLines(o), { gap: 4 })] : [text(o.place, { size: 15, lineHeight: 20 })]),
    divider(),
    row([icon("bag", { size: 16, color: C.meta }), text("Cash on delivery", { size: 14, weight: 600, lineHeight: 19 })], { gap: 8, alignItems: "center" }),
    meta(d?.deliversTo ? `Delivers to ${d.deliversTo}` : `To the address chosen on ${o2.name}`, { size: 13, lines: 2 }),
    ...(o2.cap !== undefined ? [meta(`Only if the total is ${money(o2.cap)} or less`, { size: 13, lines: 2 })] : []),
    button(o2.place ? "Place this order" : "Get it ready", setState("started", true), { kind: "primary", size: "lg", wide: true }),
    ...(o2.place ? [] : [meta("I'll choose cash on delivery and stop. You press Place order.", { size: 12, color: C.idle, lines: 2, align: "center" })]),
  ], { gap: 10 });
}

/** The order is over: noted in the site's "Done for you", and the screen says so and goes back. */
function placed(o: OrderOption, id: string, pay: Pay, name: string): ActionRef {
  const line = kindOf(o.site).kind === "food" ? itemWords(o.items) : name;
  return call("POST", `${SITES_API}/placed`, {
    site: o.site, ref: id, title: titleOf(o), line: line.slice(0, 160), ...(o.image ? { image: o.image } : {}), pay,
  }, {
    ok: seq(toast(`Order placed on ${name}`), { kind: "navigateBack" }, refresh),
    fail: oops(`Couldn't note that order here. It's still on ${name}.`),
  });
}

/**
 * THE ORDER, THROUGH THE CHECKOUT (src/sites/history/checkout.ts). Cash on delivery asks first, then the cart is filled and the
 * checkout taken as far as it may go; paying online goes at once and stops on the payment page, for them to pay. Either way
 * the site's own page is what is drawn, and Back stops it.
 */
function checkoutPage(ctx: BotsCtx, o: OrderOption, token: string, pay: Pay, d: OrderData | undefined): ScreenResponse {
  const name = siteName(o.site);
  const kind = kindOf(o.site);
  const id = orderId(token);
  const names = givenItems(o);
  const cap = capFor(o.price ?? o.total, codMaxRupees());
  const may = mayPlaceCod(ctx.user?.id ?? "") && cap !== undefined;
  const step = orderStep({ id, place: o.place, items: names, mode: kind.cart ?? "menu" });
  const shape = checkoutShape({ id, pay, items: names.length, ...(pay === "cod" && cap !== undefined ? { cap } : {}), place: pay === "cod" && may });
  const live = siteView({
    mode: "signin", url: o.url, site: o.site, hosts: [o.site],
    scripts: { shape, findLogin: step, read: READ_PAGE },
  }, { ctx, onComplete: placed(o, id, pay, name), style: { flexGrow: 1, minHeight: 600, borderRadius: RADIUS.list, borderWidth: 1, borderColor: C.line, overflow: "hidden" } });
  const browser: ActionRef = { kind: "openUrl", url: d?.cartUrl ?? `https://${o.site}/`, external: true } as ActionRef;
  const running = col([
    live,
    meta(pay === "cod" ? `This is ${name}'s own page, signed in as you. ${may ? "I place it only when the total is within what you confirmed." : "I stop before Place order."}` : `This is ${name}'s own page, signed in as you. I take you to the payment and you pay.`, { size: 12, color: C.idle, lines: 3, align: "center" }),
    ...(pay === "online" ? [button(`Open ${name} in your browser`, browser, { kind: "secondary", size: "md", icon: "link", wide: true })] : []),
  ], { gap: 10 });
  return page(ctx, {
    title: o.place, keep: false, back: back(), state: { started: pay === "online" },
    body: [
      summary(o, true, pay === "cod"
        ? `I'll fill the cart on ${name}, choose cash on delivery and ${may ? "place the order" : "stop before Place order"}.`
        : `I'll fill the cart on ${name} and take you to the payment. You pay.`),
      ...(pay === "cod" ? [when({ falsy: "started" }, confirm(o, d, { name, cap, place: may })), when({ truthy: "started" }, running)] : [running]),
    ],
  });
}

/** The order as a task for X0 to do on the site, a step at a time. */
export function orderTask(o: OrderOption, pay?: Pay): string {
  const items = o.items.map((i) => `${i.qty} × ${i.name}`).join("; ");
  const cart = kindOf(o.site).cart === "product" ? `Add this to the cart: ${items}.` : `At "${o.place}", put exactly this in the cart: ${items}.`;
  const then = pay === "cod" ? "Then go through the checkout with the address already chosen, choose cash on delivery, and stop at the button that places the order."
    : pay === "online" ? "Then go through the checkout with the address already chosen, up to the payment." : "Then open the cart and stop there.";
  return `${cart} What is in the cart already is not added twice. If one of them is not available, ask before taking anything in its place. ${then}`;
}

/** Filled in a step at a time, or null when this order or this phone goes the other way. */
function steppedPage(ctx: BotsCtx, o: OrderOption, token: string, pay: Pay | undefined): ScreenResponse | null {
  if (!canSiteAct(ctx) || o.search || !kindOf(o.site).cart || !o.items.length || !ctx.user?.id) return null;
  if (pay === "cod" && mayPlaceCod(ctx.user.id) && capFor(o.price ?? o.total, codMaxRupees()) !== undefined) return null;
  const name = siteName(o.site), id = orderId(token);
  const sealed = sealTask({ userId: ctx.user.id, site: o.site, task: orderTask(o, pay), url: o.url, id: `order-${id}${pay ? `-${pay}` : ""}` });
  if (!sealed.ok) return null;
  const tryNo = Math.max(0, Math.min(99, Number(ctx.params.r) || 0));
  return page(ctx, {
    title: o.place, keep: false, back: back(), state: actState(),
    body: [
      summary(o, true, pay === "cod" ? `I'll fill the cart on ${name} and choose cash on delivery. You press Place order.` : pay === "online" ? `I'll fill the cart on ${name} and take you to the payment. You pay.` : undefined),
      ...actPanel(ctx, {
        token: sealed.token, task: sealed.task, tryNo, title: itemWords(o.items),
        again: up(open(SCREENS.siteOrder, { o: token, ...(pay ? { pay } : {}), r: tryNo + 1 })),
        ...(pay ? { onComplete: placed(o, id, pay, name) } : {}),
      }),
    ],
  });
}

function orderPage(ctx: BotsCtx, d?: OrderData): ScreenResponse {
  const token = String(ctx.params.o ?? "");
  const o = readOrderToken(token)[0];
  if (!o || !siteAllowed(o.site)) {
    return page(ctx, { title: "Order", body: [emptyState({ title: "Couldn't open that order", body: "Ask Xobe again and I'll make a fresh one." })], back: back() });
  }
  const name = siteName(o.site);
  if (!canSiteView(ctx) || (ctx.params.pay && ctx.client !== "phone")) {
    // The window, or a phone that cannot hold a site: the list, and the site opened at the restaurant beside it.
    const go: ActionRef = { kind: "openUrl", url: o.url, external: true } as ActionRef;
    return page(ctx, {
      title: o.place,
      body: [
        summary(o, false),
        button(`Open ${name}`, go, { kind: "primary", size: "lg", icon: "link", wide: true }),
        meta(ctx.client === "desktop"
          ? `Filling the cart for you works in the X0 app on your phone, where you're signed in to ${name}.`
          : `Filling the cart for you needs a newer version of the app. Until then, this opens ${name} at the right place.`, { size: 12, color: C.idle, lines: 3, align: "center" }),
      ],
      back: back(),
    });
  }
  const kind = kindOf(o.site);
  const pay = payOf(ctx, o);
  const stepped = steppedPage(ctx, o, token, pay);
  if (stepped) return stepped;
  if (pay) return checkoutPage(ctx, o, token, pay, d);
  const step = orderStep({ id: orderId(token), place: o.place, items: o.search || !kind.cart ? [] : o.items.map((i) => i.name), mode: kind.cart ?? "menu" });
  return page(ctx, {
    title: o.place,
    // The page holds nothing secret, but it is one order for one moment: it is not kept to be drawn again from a cache.
    keep: false,
    body: [
      summary(o, !o.search),
      siteView({
        mode: "signin", url: o.url, site: o.site, hosts: [o.site],
        scripts: { shape: ORDER_SHAPE, findLogin: step, read: READ_PAGE },
      }, { ctx, style: { flexGrow: 1, minHeight: 600, borderRadius: RADIUS.list, borderWidth: 1, borderColor: C.line, overflow: "hidden" } }),
      meta(`This is ${name}'s own page, signed in as you. I never press pay.`, { size: 12, color: C.idle, lines: 2, align: "center" }),
    ],
    back: back(),
  });
}

export const orderScreens: BotsScreen[] = [
  screen<OrderData | undefined>({
    id: SCREENS.siteOrder,
    // Filling the cart is something done for them: noted for that site's "Done for you", once per order (its id is per day).
    load: async (ctx, deps) => {
      const token = String(ctx.params.o ?? "");
      const o = readOrderToken(token)[0];
      if (!o || o.search || !o.items.length || !canSiteView(ctx) || !kindOf(o.site).cart) return undefined;
      await deps.api("POST", `${SITES_API}/did`, {
        site: o.site, ref: orderId(token), title: `Filled your cart ${kindOf(o.site).kind === "food" ? "at" : "with"} ${kindOf(o.site).kind === "food" ? o.place : itemWords(o.items)}`,
        line: kindOf(o.site).kind === "food" ? itemWords(o.items) : siteName(o.site),
        ...(o.image ? { image: o.image } : {}),
      }).catch(() => undefined);
      if (!payOf(ctx, o)) return undefined;
      // Where it delivers, and where the site's own cart is: from what is known of the site (screens/sites/dossier.ts).
      const view = (await loadDossier(deps, ctx.user?.id, o.site))?.dossier;
      const cartUrl = view?.places?.find((p) => p.kind === "cart")?.url;
      return view ? { ...(view.deliversTo ? { deliversTo: view.deliversTo } : {}), ...(cartUrl ? { cartUrl } : {}) } : undefined;
    },
    build: (ctx, d) => orderPage(ctx, d),
  }),
];
