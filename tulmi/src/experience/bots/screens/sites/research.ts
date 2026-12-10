/**
 * RESEARCHING WHAT THEY NAMED TO ORDER, IN TALK'S THREAD (src/sites/research, docs/site-portrait.md): the loads, what came
 * back held to the shape the cards draw, and the cards themselves.
 *
 *   loadResearchTurn(deps, ctx, id, words)   the run, or the cards the thread drew before research existed when it cannot be had
 *   cleanResearch(raw)                       what came back, capped and typed; a wrong shape is dropped
 *   researchNodes(ctx, shown)                what goes under the words: the best pick, or the reading, or nothing
 *   researchReader(ctx, shown)               the one unseen read a run is waiting on, when this phone can make it
 *
 * THE STEPS, WITH NO TIMER. The unseen SiteView reads the site's own search results; what it read is posted, then the review
 * is asked for, then the thread is read again. A failure at either step reads the thread again too, so a run never strands:
 * its state is on the server, and the thread shows where it is.
 *
 * Everything in a run was written by a site or by people who bought something, so it is cleaned as any payload is: the
 * options go through the same checks as Talk's order card (token.ts), every address is https on the site.
 */
import { SITE_VIEW_WAIT } from "../../../../../../shared/types/sdui.js";
import type { ActionRef, Node } from "../../../../../../shared/types/sdui.js";
import { catalogFor } from "../../../../sites/catalog.js";
import { readOrderToken } from "../../../../sites/history/token.js";
import type { OrderOption } from "../../../../sites/history/types.js";
import { searchRead } from "../../../../sites/research/phone.js";
import type { ResearchState, ResearchView } from "../../../../sites/research/types.js";
import { FIND_LOGIN, PAGE_SHAPE } from "../../../../sites/phone.js";
import { type BotsCtx, C, button, call, canSiteView, card, col, icon, meta, row, siteView, text } from "../../kit.js";
import type { BotsDeps } from "../../live.js";
import { refresh } from "../bots/parts.js";
import { SITES_API, sitesOn } from "../../sites.js";
import { onSiteUrl } from "./dossier.js";
import { orderCardsOf } from "./orderCard.js";

export const researchPath = (id: string): string => `${SITES_API}/research/${encodeURIComponent(id)}`;
export const researchReadPath = (id: string): string => `${researchPath(id)}/read`;
export const researchReviewPath = (id: string): string => `${researchPath(id)}/review`;
export const PLAN_PATH = `${SITES_API}/order/plan`;

const STATES: readonly ResearchState[] = ["reading", "reviewing", "done", "failed", "asking"];
const str = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? v as Record<string, unknown> : {});

/** A run as the cards draw it, or undefined when what came back is not one. */
export function cleanResearch(raw: unknown): ResearchView | undefined {
  const r = rec(raw);
  const id = typeof r.id === "string" ? r.id : "", site = str(r.site, 120).toLowerCase();
  const state = STATES.find((s) => s === r.state);
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id) || !site || !state) return undefined;
  const reader = rec(r.reader);
  const readerSite = str(reader.site, 120).toLowerCase(), readerUrl = onSiteUrl(reader.url, readerSite);
  const looked = str(r.looked, 80);
  return {
    id, site, state, want: str(r.want, 80),
    ...(r.need === "location" ? { need: "location" as const } : {}),
    // The same checks as Talk's order card: a site this server allows, an address on it, every field capped.
    options: Array.isArray(r.options) && r.options.length ? readOrderToken(JSON.stringify({ v: 1, options: r.options.slice(0, 6) }), 6, 24_000) : [],
    ...(looked ? { looked } : {}),
    ...(readerSite && readerUrl && (readerSite === site || readerSite.endsWith(`.${site}`) || site.endsWith(`.${readerSite}`)) ? { reader: { site: readerSite, url: readerUrl } } : {}),
  };
}

/** What the thread draws for one turn that has a run: the run, and the cards of the plan when it cannot be drawn as a run. */
export interface ResearchShown { view?: ResearchView; plan?: OrderOption[] }

const cannotRead = (ctx: BotsCtx): boolean => !canSiteView(ctx) || ctx.client !== "phone";

/** The run is one this phone can carry on reading, and has an unseen read to make. */
export const researchReader = (ctx: BotsCtx, s: ResearchShown | undefined): ResearchView["reader"] | undefined =>
  s?.view && s.view.state === "reading" && !cannotRead(ctx) ? s.view.reader : undefined;

/** The same run with its unseen read taken off: another run holds the screen's place for it. */
export function withoutReader(s: ResearchShown): ResearchShown {
  const v = s.view;
  if (!v) return s;
  return { ...s, view: { id: v.id, site: v.site, state: v.state, want: v.want, options: v.options, ...(v.need ? { need: v.need } : {}), ...(v.looked ? { looked: v.looked } : {}) } };
}

/** The plan Talk drew the same words with before research existed (POST /order/plan). */
async function planFor(deps: Pick<BotsDeps, "api">, ctx: BotsCtx, words: string): Promise<OrderOption[]> {
  if (!words) return [];
  const r = await deps.api<{ options?: OrderOption[] }>("POST", PLAN_PATH, { words, tz: ctx.tzOffsetMinutes }).catch(() => undefined);
  return Array.isArray(r?.options) ? readOrderToken(JSON.stringify({ v: 1, options: r!.options!.slice(0, 3) }), 3, 12_000) : [];
}

/**
 * ONE TURN'S RUN. Failed, not found, a client that cannot read a site, or done with nothing to show: the cards the same words
 * had before research. Asking: nothing (the words asked the question). Reading and reviewing: the run itself.
 */
export async function loadResearchTurn(deps: Pick<BotsDeps, "api">, ctx: BotsCtx, id: string, words: string): Promise<ResearchShown> {
  if (!sitesOn(ctx.user?.id)) return {};
  const view = await deps.api<unknown>("GET", researchPath(id)).then((raw) => cleanResearch(rec(raw).research)).catch(() => undefined);
  const live = view && (view.state === "reading" || view.state === "reviewing");
  const drawsRun = view && (view.state === "asking" || (view.state === "done" && view.options.length) || (live && !cannotRead(ctx)));
  if (drawsRun) return { view };
  return { ...(view ? { view } : {}), plan: await planFor(deps, ctx, words) };
}

/** The unseen read of the site's search page; its result is posted, the review asked for, and the thread read again. */
function readerNode(ctx: BotsCtx, id: string, r: NonNullable<ResearchView["reader"]>): Node {
  const wait = ctx.can.has(SITE_VIEW_WAIT);
  const review = call("POST", researchReviewPath(id), undefined, { ok: refresh, fail: refresh });
  return siteView({
    mode: "read", url: r.url, site: r.site, hosts: [r.site],
    scripts: { shape: PAGE_SHAPE, findLogin: FIND_LOGIN, read: searchRead(r.site, { wait }) },
  }, { ctx, onResult: { kind: "callEndpoint", method: "POST", path: researchReadPath(id), body: "$event", onSuccess: review, onError: refresh } as ActionRef });
}

function progress(site: string, want: string, line: string, more: Node[]): Node {
  return card([
    row([icon("search", { size: 18 }), text(catalogFor(site)?.name ?? site, { size: 12, weight: 600, lineHeight: 16, color: C.meta })], { gap: 8, alignItems: "center" }),
    text(want ? `Finding the best ${want}` : "Finding the best pick", { size: 19, weight: 600, lineHeight: 24, lines: 2 }),
    meta(line, { size: 13, lines: 3 }),
    ...more,
  ], { gap: 10 });
}

/** What goes under the words for one turn's run. */
export function researchNodes(ctx: BotsCtx, s: ResearchShown | undefined): Node[] {
  if (!s) return [];
  if (s.plan) return orderCardsOf(ctx, s.plan);
  const v = s.view;
  if (!v || v.state === "asking" || v.state === "failed") return [];
  if (v.state === "done") return orderCardsOf(ctx, v.options);
  const name = catalogFor(v.site)?.name ?? v.site;
  const reader = researchReader(ctx, s);
  if (v.state === "reading" && reader) {
    return [progress(v.site, v.want, `Looking at what ${name} has, then at what people who bought it say.`, [readerNode(ctx, v.id, reader)])];
  }
  const show = col([button("Show my picks", call("POST", researchReviewPath(v.id), undefined, { ok: refresh, fail: refresh }), { kind: "secondary", size: "md" })], { gap: 6 });
  return [progress(v.site, v.want, v.state === "reviewing" ? "Reading what buyers say about the top picks." : `Looking at what ${name} has.`, [show])];
}
