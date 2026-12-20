/**
 * WHAT X0 HAS READY FOR SOMEONE ON A SITE, AND WHAT IT DID FOR THEM THERE (src/sites/history, docs/site-portrait.md §4).
 *
 *   bots.site.forYou (params: site)   one site's page: Ready for you, Done for you, and a way to forget it all
 *   siteCard(p)                       one site in a card, for Your space: a section per site
 *   historyReaders(ctx, readers)      the unseen reads of an orders page that is due, drawn by whichever of those is open
 *
 * WHAT IS FOR THEM, NOT HOW IT WAS LEARNED. Everything X0 works out about a person — their taste, their habits, their
 * moments, what they come back to — is used, and none of it is shown: it is how the suggestions are made, and showing
 * the workings reads as being watched. What the page shows is the result of the work:
 *
 *   READY FOR YOU   what X0 would get them now, each a tap from a filled cart: their usual, what is about to run out, and
 *                   something new it found for them, with what somebody who had it said. The same planner Talk answers
 *                   with (plan.ts readyFor), so the page and the chat never disagree.
 *   DONE FOR YOU    what X0 actually did: carts it filled, new places it found, orders it watched until they arrived.
 *
 * The same page for every site: what differs between Swiggy and Amazon is in history/kinds.ts (the words, the icon).
 * In the app's look: ink on paper; the lead suggestion is the one dark card because it is the one thing to tap.
 */
import { SITE_VIEW_WAIT } from "../../../../../../shared/types/sdui.js";
import type { ActionRef, Node, ScreenResponse } from "../../../../../../shared/types/sdui.js";
import type { TraceReader } from "../../../../sites/dossier/types.js";
import { siteName } from "../../../../sites/catalog.js";
import { kindOf } from "../../../../sites/history/kinds.js";
import { historyRead } from "../../../../sites/history/phone.js";
import { itemWords, money } from "../../../../sites/history/portrait.js";
import type { DidView, OrderOption, SitePortrait } from "../../../../sites/history/types.js";
import { FIND_LOGIN, PAGE_SHAPE } from "../../../../sites/phone.js";
import {
  type BotsCtx, C, back, button, call, canSiteView, card, col, divider, emptyState, grow, icon, meta, open, page,
  row, SCREENS, sectionLabel, seq, siteView, text, timeline, title,
} from "../../kit.js";
import { screen, type BotsScreen } from "../../registry.js";
import { oops } from "../keybotParts.js";
import { refresh, toast } from "../bots/parts.js";
import { forgetHistoryPath, historyReadPath, loadPortrait, type PortraitView, type Reader } from "./data.js";
import { loadDossier, onCard, traceReaders, UNSEEN_MOST, type DossierSite } from "./dossier.js";
import { freshCard, orderAction, othersCard, photo, thumb } from "./orderCard.js";


/** What the lead card says it is, from why it was picked. */
function leadLabel(o: OrderOption): string {
  if (o.why.startsWith("Your usual")) return "YOUR USUAL";
  if (o.why === "About time for more") return "ABOUT TIME FOR MORE";
  if (o.why.endsWith("around this time last year")) return "THIS TIME OF YEAR";
  if (o.why.startsWith("Same as")) return "AGAIN?";
  return "PICKED FOR YOU";
}

/**
 * THE LEAD: the one dark card, the thing X0 would get them right now, one tap from a filled cart. Its photo runs edge to
 * edge across the top when there is one: the dish or the product, as the site shows it.
 */
function leadCard(o: OrderOption): Node {
  const paper = C.paper, soft = "#b8b8b8";
  const k = kindOf(o.site);
  const words = col([
    row([
      icon("spark", { size: 14, color: paper }),
      text(leadLabel(o), { size: 11, weight: 600, color: soft, tracking: 0.6, lineHeight: 14 }),
      grow(),
      ...(o.total ? [text(`about ${money(o.total)}`, { size: 14, weight: 600, color: paper, lineHeight: 20 })] : []),
    ], { gap: 6, alignItems: "center" }),
    text(k.kind === "food" ? o.place : itemWords(o.items), { size: 22, weight: 700, color: paper, lineHeight: 27, tracking: -0.3, lines: 2 }),
    text(k.kind === "food" ? itemWords(o.items) : o.place, { size: 15, color: paper, lineHeight: 20, lines: 3 }),
    ...(leadLabel(o) === "PICKED FOR YOU" ? [meta(o.why, { size: 13, color: soft, lines: 2 })] : []),
    row([text(k.verb === "buy" ? "Buy it now" : "Order it now", { size: 15, weight: 600, color: C.ink, lineHeight: 20 }), icon("chevron", { size: 16, color: C.ink })], {
      height: 46, borderRadius: 23, paddingHorizontal: 20, gap: 6, justifyContent: "center", alignItems: "center",
      alignSelf: "flex-start", backgroundColor: paper,
    }, orderAction(o)),
  ], { gap: 12, padding: 18 });
  return {
    type: "Stack",
    style: { flexDirection: "column", borderRadius: 20, overflow: "hidden", backgroundColor: C.ink },
    children: [...(o.image ? photo(o.image, 200, { radius: 0 }) : []), words],
  } as Node;
}

/** READY FOR YOU: the lead, then what is new (each with its reviewer's words), then the rest as quiet rows. */
function ready(ctx: BotsCtx, p: SitePortrait): Node[] {
  const all = p.ready ?? [];
  if (!all.length) return [];
  const [first, ...rest] = all;
  return [
    sectionLabel("Ready for you"),
    first!.fresh ? freshCard(first!, { ctx }) : leadCard(first!),
    ...rest.filter((o) => o.fresh).slice(0, 2).map((o) => freshCard(o, { primary: false })),
    ...(rest.some((o) => !o.fresh) ? [othersCard(rest.filter((o) => !o.fresh), "Also ready")] : []),
  ];
}

/** "today", "yesterday", "3 days ago", "21 Nov". */
function when(at: number, now: number): string {
  if (!at) return "";
  const days = Math.floor(now / 86_400_000) - Math.floor(at / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  return new Date(at).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
}

/** DONE FOR YOU: what X0 actually did here, newest first. */
function done(dids: readonly DidView[] | undefined, now: number, site: string): Node[] {
  if (!dids?.length) return [];
  return [
    sectionLabel("Done for you"),
    card([timeline(dids.slice(0, 6).map((d) => ({
      mark: "done" as const, title: d.title,
      ...(d.image ? { left: thumb(d.image, site, 40) } : {}),
      meta: [d.line, when(d.at, now)].filter(Boolean).join(" · "),
    })))]),
  ];
}

/**
 * The orders pages this screen would read: a site whose orders page is not known yet is opened at its home and hops to its
 * own orders link, and only a build that can wait can do that (the hop is a "not yet" while the next page loads).
 */
export function drawable(ctx: BotsCtx, readers: readonly Reader[], limit: number): Reader[] {
  if (!canSiteView(ctx)) return [];
  const wait = ctx.can.has(SITE_VIEW_WAIT);
  return readers.filter((r) => !r.hop || wait).slice(0, Math.max(0, limit));
}

/**
 * THE UNSEEN READS: one SiteView for each orders page this phone should read now. What it read goes to the server, which
 * keeps the orders; the screen is read again once it has. Only on a phone that draws one; at most two at once.
 */
export function historyReaders(ctx: BotsCtx, readers: readonly Reader[], o: { quiet?: boolean; limit?: number } = {}): Node[] {
  const wait = ctx.can.has(SITE_VIEW_WAIT);
  return drawable(ctx, readers, o.limit ?? UNSEEN_MOST).map((r) => siteView({
    mode: "read", url: r.url, site: r.site, hosts: [r.site],
    // A build that can wait is read once the orders have drawn (sites/history/phone.ts historyRead).
    scripts: { shape: PAGE_SHAPE, findLogin: FIND_LOGIN, read: historyRead(r.site, { wait, ...(r.hop ? { hop: true } : {}) }) },
  // `quiet`: the screen is not read again when it lands (Xobe's thread, where a reload could take what is being typed).
  }, { ctx, onResult: { kind: "callEndpoint", method: "POST", path: historyReadPath(r.site), body: "$event", ...(o.quiet ? {} : { onSuccess: refresh }) } as ActionRef }));
}

/**
 * ALL THE UNSEEN READS A SCREEN DRAWS: the orders pages first, then the pages of what is known of a site. Never more than two
 * on one screen in all (`used`: how many the screen has drawn already, such as a research read in Talk's thread).
 */
export function unseenReaders(ctx: BotsCtx, r: { history?: readonly Reader[]; trace?: readonly TraceReader[]; used?: number }, o: { quiet?: boolean } = {}): Node[] {
  const room = UNSEEN_MOST - (r.used ?? 0);
  const history = historyReaders(ctx, r.history ?? [], { ...o, limit: room });
  return [...history, ...traceReaders(ctx, r.trace ?? [], { ...o, room: room - history.length })];
}

/** One site in a card: what is ready there, and the last thing done. A tap opens that site's page. */
export function siteCard(p: SitePortrait): Node {
  const k = kindOf(p.site);
  const lead = p.ready?.[0];
  const news = (p.ready ?? []).filter((o) => o.fresh).length;
  const line = lead
    ? `${lead.fresh ? "New for you: " : leadLabel(lead) === "ABOUT TIME FOR MORE" ? "About time for more " : "Ready: "}${k.kind === "food" ? `${itemWords(lead.items)} from ${lead.place}` : itemWords(lead.items)}`
    : "Getting your picks ready";
  return card([
    row([
      // What is ready there, as a picture: the lead's own photo, or the kind's mark.
      thumb(lead?.image, p.site, 48),
      col([
        text(p.name, { size: 16, weight: 600, lineHeight: 21 }),
        meta(line, { size: 12, lines: 1 }),
      ], { gap: 1, flexShrink: 1, minWidth: 0 }),
      grow(),
      icon("chevron", { size: 16, color: C.meta }),
    ], { gap: 10, alignItems: "center" }),
    ...(news > 1 || (news === 1 && !lead?.fresh) ? [meta(`${news === 1 ? "Something new" : `${news} new picks`} waiting`, { size: 12, color: C.grey70 })] : []),
    ...(p.did?.[0] ? [row([icon("check", { size: 13, color: C.meta }), meta(p.did[0].title, { size: 12, lines: 1, style: { flexShrink: 1 } })], { gap: 6, alignItems: "center" })] : []),
  ], { gap: 10, onPress: open(SCREENS.sitePortrait, { site: p.site }) as ActionRef });
}

/**
 * WHAT THEY HAVE BEEN DOING HERE, OVER TIME (portrait.ts activityOf): what has changed lately, in a sentence or two, then
 * each period, newest first, with how many, what it came to, what it mostly was, when, and against the month before.
 */
function activityCard(p: SitePortrait): Node[] {
  const a = p.activity;
  if (!a?.periods.length) return [];
  const rows = a.periods.map((x) => col([
    row([
      text(x.label, { size: 15, weight: 600, lineHeight: 20 }),
      grow(),
      meta(`${x.orders} ${x.orders === 1 ? "order" : "orders"}${x.spend ? ` · ${money(x.spend)}` : ""}`, { size: 13 }),
    ], { gap: 8, alignItems: "center" }),
    ...(x.mostly.length || x.when ? [meta([x.mostly.length ? `Mostly ${x.mostly.join(", ")}` : "", x.when ?? ""].filter(Boolean).join(" · "), { size: 13, lines: 2 })] : []),
    ...(x.change ? [meta(x.change.charAt(0).toUpperCase() + x.change.slice(1), { size: 12, color: C.idle })] : []),
  ], { gap: 3 }));
  return [card([
    text(`Your activity on ${p.name}`, { size: 17, weight: 600, lineHeight: 22 }),
    ...a.lately.map((l) => row([icon("spark", { size: 14, color: C.meta }), text(l, { size: 14, lineHeight: 19, lines: 3, style: { flexShrink: 1 } })], { gap: 8, alignItems: "flex-start" })),
    ...rows.flatMap((r, i) => (i ? [divider(), r] : [r])),
  ], { gap: 12 })];
}

/** What this page loads: the portrait of their orders, and what is known of the site. */
export interface SitePage extends PortraitView { dossier?: DossierSite | undefined }

function forYouPage(ctx: BotsCtx, d: SitePage | undefined): ScreenResponse {
  const p = d?.portrait;
  // Not quiet: each landing reads the page again, and the next pages due are read, until nothing is due.
  const readers = unseenReaders(ctx, { history: d?.reader ? [d.reader] : [], trace: d?.dossier?.readers ?? [] });
  const known = onCard(d?.dossier?.dossier, (d?.dossier?.readers.length ?? 0) > 0);
  if (!p) {
    const site = String(ctx.params.site ?? "");
    if (!known.length) return page(ctx, { title: "For you", body: [emptyState({ title: "Nothing to show", body: "This isn't switched on here." })], back: back() });
    const name = d?.dossier?.dossier?.name ?? siteName(site);
    return page(ctx, { title: name, body: [title(name), ...known, ...readers], back: back() });
  }
  const name = siteName(p.site);
  const body = [...ready(ctx, p), ...done(p.did, Date.now(), p.site), ...activityCard(p)];
  if (!body.length) {
    return page(ctx, {
      title: name,
      body: [
        title(name),
        emptyState({ pose: "think", title: "Getting your picks ready", body: `What I have for you on ${name} shows up here, ready to tap.` }),
        ...known,
        ...readers,
      ],
      back: back(),
    });
  }
  const forget = call("DELETE", forgetHistoryPath(p.site), undefined, {
    ok: seq(toast(`Forgotten everything from ${name}`), { kind: "navigateBack" }, refresh),
    fail: oops("Couldn't forget that just now. Try again."),
  });
  return page(ctx, {
    title: name,
    body: [
      col([title(name), meta("Ready when you are.", { size: 13 })], { gap: 4 }),
      ...body,
      ...known,
      col([
        meta(`Made from your ${name} orders, on your phone. Never your password, card or address.`, { size: 12, color: C.idle, lines: 2 }),
        button("Forget all of it", forget, { kind: "quiet", size: "md" }),
      ], { gap: 6 }),
      ...readers,
    ],
    back: back(),
  });
}

export const forYouScreens: BotsScreen[] = [
  screen<SitePage | undefined>({
    id: SCREENS.sitePortrait,
    load: async (ctx, deps) => {
      const site = String(ctx.params.site ?? "");
      const [portrait, dossier] = await Promise.all([loadPortrait(deps, ctx.user?.id, site, ctx.tzOffsetMinutes), loadDossier(deps, ctx.user?.id, site)]);
      return portrait || dossier ? { ...(portrait ?? {}), ...(dossier ? { dossier } : {}) } : undefined;
    },
    build: (ctx, d) => forYouPage(ctx, d),
  }),
];
