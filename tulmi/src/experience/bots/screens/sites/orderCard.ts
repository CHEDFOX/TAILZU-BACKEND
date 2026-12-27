/**
 * THE ORDER CARD: what Talk answers "order my usual" with (routes/bots/botsTalk.ts, src/sites/history, docs/site-portrait.md).
 *
 *   orderCards(ctx, token)   the first option as a card to tap, the others as a short list under it
 *   orderAction(option)      where a tap goes: the order screen, which fills the cart on the site (screens/sites/order.ts)
 *
 * ONE TAP AND NOTHING SPENT. The card says what would be ordered, from where, about what it costs and why X0 picked it —
 * and the one thing it can do is open the site with the cart filled in. The person checks the cart and pays on the site,
 * as themselves. The line under the button says so, every time, because "order" is a word people take literally.
 *
 * In the app's look: ink on paper, greys, colour only for the bot (the spark beside the reason is Talk's).
 */
import { catalogFor } from "../../../../sites/catalog.js";
import type { ActionRef, Node } from "../../../../../../shared/types/sdui.js";
import { itemWords, money } from "../../../../sites/history/portrait.js";
import { mayPlaceCod } from "../../../../sites/gate.js";
import { orderToken, readOrderToken } from "../../../../sites/history/token.js";
import { kindOf } from "../../../../sites/history/kinds.js";
import type { OrderOption, Shut } from "../../../../sites/history/types.js";
import { type BotsCtx, C, box, button, canSiteView, card, col, divider, grow, icon, listCard, listRow, meta, open, row, SCREENS, text } from "../../kit.js";
import { botLook } from "../../palette.js";

/** The site as people say it ("Swiggy", "Amazon"), from the catalog. */
const siteName = (site: string): string => catalogFor(site)?.name ?? site;

/**
 * The order screen for one option. The option travels as its own token, and is checked again when the screen opens. `pay`:
 * how they chose to pay, so the screen takes the cart through the checkout (screens/sites/order.ts).
 */
export function orderAction(o: OrderOption, pay?: "cod" | "online"): ActionRef {
  return open(SCREENS.siteOrder, { o: orderToken([o]), ...(pay ? { pay } : {}) }) as ActionRef;
}

/** "4.4 · 9,120 ratings": the site's own rating, and how many gave it. Nothing when the site showed none. */
export function ratingLine(o: Pick<OrderOption, "rating" | "ratings">): string {
  const r = typeof o.rating === "number" && Number.isFinite(o.rating) && o.rating > 0 && o.rating <= 5 ? o.rating : undefined;
  const n = typeof o.ratings === "number" && Number.isFinite(o.ratings) && o.ratings > 0 ? Math.round(o.ratings) : undefined;
  if (r === undefined && n === undefined) return "";
  return [r !== undefined ? r.toFixed(1) : "", n !== undefined ? `${n.toLocaleString("en-IN")} ${n === 1 ? "rating" : "ratings"}` : ""].filter(Boolean).join(" · ");
}

/** The page's own mark, in two or three words: "closed now", "sold out". */
const shutWords = (s: Shut): string => (s === "sold out" ? s : `${s} now`);

/** What the site asks, as "₹1,299"; nothing for a price that is not a number. */
const priceWords = (n: number | undefined): string => (typeof n === "number" && Number.isFinite(n) && n > 0 ? money(n) : "");

/**
 * HOW TO PAY, ON A CARD. A phone that draws a SiteView, a site that has a cart, and an option that is a thing to order: two
 * buttons, and one grey line saying what each does. Cash on delivery is the primary: it is the one X0 can finish for them.
 * Anything else keeps the single button and its line that it has always had.
 */
function paid(ctx: BotsCtx | undefined, o: OrderOption, single: Node, line: Node): Node[] {
  if (!ctx || ctx.client !== "phone" || !canSiteView(ctx) || !kindOf(o.site).cart || o.search) return [single, line];
  const place = mayPlaceCod(ctx.user?.id ?? "");
  const half = (b: Node): Node => col([b], { flexGrow: 1, flexBasis: 0 });
  return [
    row([
      half(button("Cash on delivery", orderAction(o, "cod"), { kind: "primary", size: "md", wide: true })),
      half(button("Pay online", orderAction(o, "online"), { kind: "secondary", size: "md", wide: true })),
    ], { gap: 10 }),
    meta(place
      ? "Cash on delivery: I place the order for you. Pay online: I take you to the payment and you pay."
      : "Cash on delivery: I get it ready and you press Place order. Pay online: I take you to the payment and you pay.", { size: 12, color: C.idle, lines: 3, align: "center" }),
  ];
}

/**
 * A REAL PICTURE, the width of its card: the site's own photo of the dish or product, or a free photo of something new.
 * Every address has already been checked against the site's image servers and Commons (sites/history/pictures.ts).
 * Cover, so a tall bottle and a wide plate both fill the frame; the surface grey shows while it loads.
 */
export function photo(url: string, height: number, o: { radius?: number; credit?: string } = {}): Node[] {
  return [
    box([{ type: "Image", props: { source: { url }, contentFit: "cover", radius: 0, accessibilityLabel: "" }, style: { width: "100%", height: "100%" } } as Node], {
      width: "100%", height, borderRadius: o.radius ?? 14, overflow: "hidden", backgroundColor: C.surface,
    }),
    ...(o.credit ? [meta(`Photo: ${o.credit}`, { size: 10.5, color: C.idle, lines: 1 })] : []),
  ];
}

/** A small square picture, or the kind's own mark on grey when there is no picture: never a stranger's picture. */
export function thumb(url: string | undefined, site: string, size = 52): Node {
  if (url) {
    return box([{ type: "Image", props: { source: { url }, contentFit: "cover", radius: 0, accessibilityLabel: "" }, style: { width: "100%", height: "100%" } } as Node], {
      width: size, height: size, borderRadius: Math.round(size * 0.24), overflow: "hidden", flexShrink: 0, backgroundColor: C.surface,
    });
  }
  return box([icon(kindOf(site).icon, { size: Math.round(size * 0.42), color: C.meta })], {
    width: size, height: size, borderRadius: Math.round(size * 0.24), flexShrink: 0, backgroundColor: C.surface, alignItems: "center", justifyContent: "center",
  });
}

/** "1×" in a small grey tile beside each dish: the quantity reads before the name, as on a bill. */
function itemRow(name: string, qty: number): Node {
  return row([
    box([text(`${qty}×`, { size: 12, weight: 600, lineHeight: 16, align: "center" })], {
      minWidth: 30, paddingVertical: 3, paddingHorizontal: 6, borderRadius: 7, backgroundColor: C.surface, alignItems: "center",
    }),
    text(name, { size: 15, lineHeight: 20, lines: 2, style: { flexShrink: 1 } }),
  ], { gap: 10, alignItems: "center" });
}

/** Why X0 picked it, with Talk's spark beside it: the one place colour is allowed, on the bot's own mark. */
export function whyLine(why: string): Node {
  return row([
    icon("spark", { size: 14, color: botLook("talk").color }),
    meta(why, { size: 13, lines: 2, style: { flexShrink: 1 } }),
  ], { gap: 6, alignItems: "center" });
}

/** The first option, whole. */
export function orderCard(o: OrderOption, o2: { primary?: boolean; ctx?: BotsCtx } = {}): Node {
  const name = siteName(o.site);
  if (o.search) {
    return card([
      row([icon("search", { size: 18 }), text(name, { size: 12, weight: 600, color: C.meta, lineHeight: 16 })], { gap: 8, alignItems: "center" }),
      // Nothing named yet (plan.ts planFromLogins): the site itself, to open and look around.
      text(o.place === name ? `Open ${name}` : `Find “${o.place}”`, { size: 19, weight: 600, lineHeight: 24, lines: 2 }),
      // No why here: for a search it is the very line Talk says over the card (plan.ts planLine), and saying it twice is noise.
      button(o.place === name ? `Open ${name}` : `Search ${name}`, orderAction(o), { kind: o2.primary === false ? "secondary" : "primary", size: "md", icon: "search" }),
    ], { gap: 12 });
  }
  return card([
    // The dish or product itself, as the site shows it: the first thing seen, before any word.
    ...(o.image ? photo(o.image, 168) : []),
    row([
      box([icon(kindOf(o.site).icon, { size: 18 })], { width: 32, height: 32, borderRadius: 16, backgroundColor: C.surface, alignItems: "center", justifyContent: "center" }),
      col([
        text(name.toUpperCase(), { size: 11, weight: 600, color: C.meta, tracking: 0.4, lineHeight: 14 }),
        text(o.place, { size: 18, weight: 600, lineHeight: 23, lines: 1 }),
      ], { gap: 1, flexShrink: 1, minWidth: 0 }),
      grow(),
      ...(o.total ? [text(`about ${money(o.total)}`, { size: 14, weight: 600, lineHeight: 19, lines: 1, style: { flexShrink: 0 } })] : []),
    ], { gap: 10, alignItems: "center" }),
    col(o.items.slice(0, 5).map((i) => itemRow(i.name, i.qty)), { gap: 8 }),
    ...(o.items.length > 5 ? [meta(`and ${o.items.length - 5} more`, { size: 12 })] : []),
    whyLine(o.why),
    divider(),
    ...paid(o2.ctx, o, button(kindOf(o.site).verb === "buy" ? "Buy this" : "Order this", orderAction(o), { kind: "primary", size: "md", icon: "bag", wide: true }),
      meta(`I fill the cart on ${name} while you watch. You check it and pay there.`, { size: 12, color: C.idle, lines: 2, align: "center" })),
  ], { gap: 14 });
}

/**
 * SOMEWHERE NEW, FOR THEM: a place X0 found on the web for their taste (src/sites/history/taste/discover.ts). It says why it
 * is for them — which of their likings it answers — and what somebody who ate there said, in their own words, with where
 * they said it. That quote is the reason to trust a place they have never heard of, so it is never left off.
 */
export function freshCard(o: OrderOption, o2: { primary?: boolean; ctx?: BotsCtx } = {}): Node {
  const name = siteName(o.site);
  const food = kindOf(o.site).kind === "food";
  const spark = botLook("talk").color;
  return card([
    ...(o.image ? photo(o.image, 176, o.credit ? { credit: o.credit } : {}) : []),
    row([
      box([icon("spark", { size: 16, color: C.paper })], { width: 32, height: 32, borderRadius: 16, backgroundColor: spark, alignItems: "center", justifyContent: "center" }),
      col([
        text("NEW FOR YOU", { size: 11, weight: 600, color: spark, tracking: 0.6, lineHeight: 14 }),
        // A restaurant is the thing to try, and its dish is what to have there; a product is the thing, and its brand is a footnote.
        text(food ? o.place : itemWords(o.items), { size: 18, weight: 600, lineHeight: 23, lines: 2 }),
        ...(food ? [] : [meta(o.place, { size: 13 })]),
      ], { gap: 1, flexShrink: 1, minWidth: 0 }),
    ], { gap: 10, alignItems: "center" }),
    ...(food ? [col(o.items.slice(0, 3).map((i) => itemRow(i.name, i.qty)), { gap: 8 })] : []),
    text(o.why, { size: 14, color: C.grey70, lineHeight: 20, lines: 4 }),
    ...(o.said ? [row([
      box([], { width: 3, borderRadius: 2, backgroundColor: C.line, alignSelf: "stretch" }),
      col([
        text(`“${o.said}”`, { size: 14, lineHeight: 20, lines: 4, style: { fontStyle: "italic" } }),
        ...(o.host ? [meta(`someone who ${kindOf(o.site).kind === "food" ? "ate there" : "bought it"}, on ${o.host}`, { size: 12 })] : []),
      ], { gap: 4, flexShrink: 1 }),
    ], { gap: 10 })] : []),
    ...paid(o2.ctx, o, button("Try this", orderAction(o), { kind: o2.primary === false ? "secondary" : "primary", size: "md", icon: "spark", wide: true }),
      meta(`I open it on ${name} and add it. You check the cart and pay.`, { size: 12, color: C.idle, lines: 2, align: "center" })),
  ], { gap: 12 });
}

/** The other ideas, as rows: one line each, a tap opens the same order screen. */
export function othersCard(options: readonly OrderOption[], title = "Or"): Node {
  return listCard(options.map((o) => {
    // What the site asked and how it was rated says more of an alternative than why it came up.
    const facts = [o.closed ? shutWords(o.closed) : "", priceWords(o.price), ratingLine(o)].filter(Boolean).join(" · ");
    return listRow({
      left: thumb(o.image, o.site, 52),
      label: o.search ? (o.place === siteName(o.site) ? `Open ${o.place}` : `Search ${siteName(o.site)} for “${o.place}”`) : kindOf(o.site).kind === "food" ? o.place : itemWords(o.items),
      sub: o.search ? o.why : facts || (kindOf(o.site).kind === "food" ? `${itemWords(o.items)} · ${o.why}` : o.why),
      ...(o.total && !facts ? { value: money(o.total) } : {}),
      onPress: orderAction(o),
    });
  }), { title });
}

/**
 * THE BEST PICK, researched (src/sites/research): the photo, "BEST PICK", the name, what the site asks and how it rated it, why
 * it won, what a buyer said with where they said it, the drawback buyers mention, and what was looked at. Then how to pay.
 */
export function bestCard(o: OrderOption, o2: { ctx?: BotsCtx } = {}): Node {
  const name = siteName(o.site);
  const food = kindOf(o.site).kind === "food";
  const spark = botLook("talk").color;
  const asked = priceWords(o.price ?? o.total), rated = ratingLine(o);
  return card([
    ...(o.image ? photo(o.image, 176, o.credit ? { credit: o.credit } : {}) : []),
    row([
      box([icon("spark", { size: 16, color: C.paper })], { width: 32, height: 32, borderRadius: 16, backgroundColor: spark, alignItems: "center", justifyContent: "center" }),
      col([
        text(o.closed ? shutWords(o.closed).toUpperCase() : "BEST PICK", { size: 11, weight: 600, color: spark, tracking: 0.6, lineHeight: 14 }),
        text(food ? o.place : itemWords(o.items), { size: 18, weight: 600, lineHeight: 23, lines: 2 }),
        ...(food ? [meta(itemWords(o.items), { size: 13, lines: 2 })] : [meta(o.place, { size: 13 })]),
      ], { gap: 1, flexShrink: 1, minWidth: 0 }),
    ], { gap: 10, alignItems: "center" }),
    ...(asked || rated ? [col([
      ...(asked ? [text(asked, { size: 20, weight: 700, lineHeight: 25 })] : []),
      ...(rated ? [meta(rated, { size: 13 })] : []),
    ], { gap: 2 })] : []),
    // The site's own word that it can't be had this minute, in a line of its own: every other result was the same (rank.ts).
    ...(o.closed ? [text(`${name} shows it as ${o.closed} right now.`, { size: 14, weight: 600, lineHeight: 20 })] : []),
    text(o.why, { size: 14, color: C.grey70, lineHeight: 20, lines: 4 }),
    ...(o.said ? [row([
      box([], { width: 3, borderRadius: 2, backgroundColor: C.line, alignSelf: "stretch" }),
      col([
        text(`“${o.said}”`, { size: 14, lineHeight: 20, lines: 4, style: { fontStyle: "italic" } }),
        ...(o.host ? [meta(`someone who ${food ? "ate there" : "bought it"}, on ${o.host}`, { size: 12 })] : []),
      ], { gap: 4, flexShrink: 1 }),
    ], { gap: 10 })] : []),
    ...(o.caveat ? [text(`Worth knowing: “${o.caveat}”`, { size: 13, color: C.grey70, lineHeight: 18, lines: 3 })] : []),
    ...(o.looked ? [meta(o.looked, { size: 12, color: C.idle, lines: 2 })] : []),
    ...paid(o2.ctx, o, button(food ? "Order this" : "Buy this", orderAction(o), { kind: "primary", size: "md", icon: "bag", wide: true }),
      meta(`I fill the cart on ${name} while you watch. You check it and pay there.`, { size: 12, color: C.idle, lines: 2, align: "center" })),
  ], { gap: 12 });
}

/** Under Talk's words: the order card, and the others. Nothing when the turn's token does not read back. */
export function orderCards(ctx: BotsCtx, token: string | undefined): Node[] {
  return orderCardsOf(ctx, token ? readOrderToken(token) : []);
}

/** The same cards, from the options themselves (a plan read when the screen loads: talkDoor.ts orderWait). */
export function orderCardsOf(ctx: BotsCtx, options: readonly OrderOption[]): Node[] {
  if (!options.length) return [];
  const [first, ...rest] = options;
  // Something new gets its own card wherever it is in the list: a place they have never heard of needs its reason and its
  // reviewer's words to be worth a tap, and a list row has room for neither.
  const lead = first!.best ? bestCard(first!, { ctx }) : first!.fresh ? freshCard(first!, { ctx }) : orderCard(first!, { ctx });
  const newOne = rest.find((o) => o.fresh);
  const others = rest.filter((o) => !o.fresh);
  return [lead, ...(newOne ? [freshCard(newOne, { primary: false })] : []), ...(others.length ? [othersCard(others, first!.best ? "Also worth a look" : "Or")] : [])];
}
