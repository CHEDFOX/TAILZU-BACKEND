/**
 * STEPS A MADE BOT GOT READY ON A SITE (bots/blueprint/siteAct.ts), DONE FOR THE PERSON, UNSEEN (bots/blueprint/actRun.ts).
 *
 *   actCard(ctx, a, run, o)   the steps as a card: ticked off as they are done, with the unseen stretch that does them
 *   loadActs(ctx, deps, ts)   the runs of the newest answers that carry steps, started as they are read (no tap)
 *   actOf(ctx, url)           the sealed steps an answer's link carries, opened for their owner, or null
 *
 * Since 16 Dec 2026 nothing waits for a tap: in the chat (Talk, a bot's own chat) the steps start as soon as the answer is
 * shown, and the card ticks them off while the site works unseen. Anywhere that does not load them the answer's button opens
 * the steps screen (`bots.site.act`), which starts them as it opens. The person is asked only when the site wants them to
 * sign in again; a stretch that fails is tried again, and past that the card says kindly that it could not be done. Paying is
 * never a step: the seal refuses one, and the runner refuses to press one.
 */
import type { ActionRef, Node, ScreenResponse } from "../../../../../../shared/types/sdui.js";
import { back, box, button, C, call, canSiteView, card, col, emptyState, icon, meta, page, row, SCREENS, sitePage, siteView, text, type BotsCtx } from "../../kit.js";
import { READ_PAGE } from "../../../../sites/phone.js";
import { catalogFor, siteName } from "../../../../sites/catalog.js";
import { refresh } from "../bots/parts.js";
import { screen, type BotsScreen } from "../../registry.js";
import type { BotsDeps } from "../../live.js";
import { openSiteAct, SITE_ACT_SCHEME, siteActStep, stepWords, type SiteAct } from "../../../../bots/blueprint/siteAct.js";
import { actRead, actStart, type ActRun } from "../../../../bots/blueprint/actRun.js";
import { ORDER_SHAPE } from "../../../../sites/history/phone.js";
import { SITES_API } from "../../sites.js";
import { canWork } from "./order.js";

const ACT_API = `${SITES_API}/act/run`;
const actPath = (id: string, what: string): string => `${ACT_API}/${encodeURIComponent(id)}/${what}`;

/** The sealed steps an answer's link carries (`x0-act:<token>`), opened for their owner and within their hour; else null. */
export function actOf(ctx: BotsCtx, url: string): { a: SiteAct; token: string } | null {
  if (!url.startsWith(SITE_ACT_SCHEME) || !ctx.user?.id) return null;
  const token = url.slice(SITE_ACT_SCHEME.length);
  const a = openSiteAct(token, ctx.user.id);
  return a ? { a, token } : null;
}

/** The runs of these steps, keyed by the steps' id: started on this server as they are read, where the phone can do them. */
export type ActRunsShown = Record<string, ActRun>;

/** Start (or read) the run of one answer's steps. Undefined: these steps cannot run here, or have run out. */
async function loadAct(deps: Pick<BotsDeps, "api">, token: string): Promise<ActRun | undefined> {
  const r = await deps.api<{ run?: ActRun }>("POST", ACT_API, { t: token }).catch(() => undefined);
  return r?.run && typeof r.run.id === "string" && typeof r.run.state === "string" ? r.run : undefined;
}

/**
 * THE RUNS OF THE NEWEST TWO ANSWERS THAT CARRY STEPS, started as they are read: the bot's answer is the go-ahead. Only on a
 * phone that can do them unseen; anywhere else nothing is started, and the answer keeps its button.
 */
export async function loadActs(ctx: BotsCtx, deps: Pick<BotsDeps, "api">, turns: ReadonlyArray<{ role: string; opens?: Array<{ url: string }> }>): Promise<ActRunsShown> {
  if (!canWork(ctx)) return {};
  const found = turns.filter((t) => t.role === "bot").flatMap((t) => (t.opens ?? []).map((o) => actOf(ctx, o.url)).filter((x): x is NonNullable<typeof x> => !!x)).slice(-2);
  const runs = await Promise.all(found.map((f) => loadAct(deps, f.token)));
  const out: ActRunsShown = {};
  found.forEach((f, i) => { const r = runs[i]; if (r) out[f.a.id] = r; });
  return out;
}

/**
 * WHICH STEPS GET THE SCREEN'S UNSEEN PAGES: those still running, newest answer first, as many as there is room for. A
 * thread is drawn oldest first, so this is worked out before it is drawn.
 */
export function actReaders(ctx: BotsCtx, turns: ReadonlyArray<{ role: string; opens?: Array<{ url: string }> }>, acts: ActRunsShown | undefined, room: { left: number }): Set<string> {
  const out = new Set<string>();
  if (!acts) return out;
  for (const t of [...turns].reverse()) {
    if (t.role !== "bot") continue;
    for (const o of t.opens ?? []) {
      const act = actOf(ctx, o.url);
      if (act && acts[act.a.id]?.state === "running" && room.left > 0) { out.add(act.a.id); room.left--; }
    }
  }
  return out;
}

function stepRow(words: string, done: boolean, now: boolean): Node {
  const mark = done
    ? box([icon("check", { size: 14, color: C.paper })], { width: 22, height: 22, borderRadius: 11, backgroundColor: C.ink, alignItems: "center", justifyContent: "center" })
    : box([], { width: 22, height: 22, borderRadius: 11, borderWidth: now ? 2 : 1, borderColor: now ? C.ink : C.line });
  const said = words.charAt(0).toUpperCase() + words.slice(1);
  return row([mark, text(said, { size: 14, lineHeight: 20, lines: 2, style: { flexShrink: 1 }, ...(done || now ? {} : { color: C.meta }), ...(now ? { weight: 600 } : {}) })], { gap: 12, alignItems: "center" });
}

/** The unseen stretch: the steps' runner on the site, from the step it is on, where it was; its report goes to the server. */
function stretchNode(ctx: BotsCtx, a: SiteAct, r: ActRun, next: ActionRef): Node {
  return siteView({
    mode: "read", url: r.url, site: a.site, name: siteName(a.site), hosts: [a.site],
    scripts: { shape: ORDER_SHAPE, findLogin: "({ clicked: null })", read: actRead(a, r.n) },
  }, {
    ctx,
    onResult: { kind: "callEndpoint", method: "POST", path: actPath(r.id, "stretch"), body: "$event", onSuccess: next, onError: next } as ActionRef,
    onError: call("POST", actPath(r.id, "failed"), undefined, { ok: next, fail: next }),
  });
}

/** When it could not be done, said kindly: what did and did not happen, never how it went wrong. */
function troubleWords(r: ActRun, name: string): string {
  const done = r.n > 0 ? ` ${r.n} of the ${r.total} steps ${r.n === 1 ? "is" : "are"} done.` : " Nothing was changed.";
  return `We're having a little trouble with ${name} right now, so I couldn't finish this.${done} Please try again in a bit.`;
}

/**
 * THE STEPS AS A CARD. Running: each step ticked as it is done, "I'm doing this for you", Stop, and (when this screen has room
 * for an unseen page) the stretch that does them. Done: said so. Signed out: sign in, then carry on. Could not: said kindly.
 */
export function actCard(ctx: BotsCtx, a: SiteAct, r: ActRun, o: { reader: boolean; next?: ActionRef; token?: string }): Node {
  const name = siteName(a.site);
  const next = o.next ?? refresh;
  const list = col(a.steps.map((s, i) => stepRow(stepWords([s]), i < r.n || r.state === "done", r.state === "running" && i === r.n)), { gap: 10 });
  const head = [
    row([icon("spark", { size: 16, color: C.meta }), text(`${a.bot} on ${name}`, { size: 12, weight: 600, color: C.meta, lineHeight: 16 })], { gap: 8, alignItems: "center" }),
    ...(a.why ? [text(a.why.charAt(0).toUpperCase() + a.why.slice(1), { size: 17, weight: 600, lineHeight: 22, lines: 2 })] : []),
  ];
  const stop = call("POST", actPath(r.id, "stop"), undefined, { ok: next, fail: next });
  if (r.state === "done") {
    return card([...head, row([box([icon("check", { size: 16, color: C.paper })], { width: 28, height: 28, borderRadius: 14, backgroundColor: C.ink, alignItems: "center", justifyContent: "center" }),
      text(`Done on ${name}`, { size: 15, weight: 600, lineHeight: 20 })], { gap: 10, alignItems: "center" }), list], { gap: 12 });
  }
  if (r.state === "stuck") {
    return card([...head, text("Sorry about this", { size: 15, weight: 600, lineHeight: 20 }), meta(troubleWords(r, name), { size: 13, lines: 4 })], { gap: 10 });
  }
  if (r.state === "stopped") {
    return card([...head, meta(r.n ? `Stopped. ${r.n} of the ${r.total} steps were done.` : "Stopped. Nothing was changed.", { size: 13, lines: 2 })], { gap: 10 });
  }
  if (r.state === "signin") {
    const signIn = catalogFor(a.site)?.signIn ?? r.start;
    return card([...head, list, meta(`${name} asked you to sign in again. Sign in, then I'll carry on.`, { size: 13, lines: 3 }),
      row([
        button(`Sign in to ${name}`, { kind: "navigate", screenId: SCREENS.sitePanel, params: { url: signIn } } as ActionRef, { kind: "primary", size: "md" }),
        button("Carry on", call("POST", actPath(r.id, "again"), undefined, { ok: next, fail: next }), { kind: "secondary", size: "md" }),
      ], { gap: 8, flexWrap: "wrap" })], { gap: 12 });
  }
  // Running. Without room for an unseen page here, the steps screen does them (it has its own).
  const carry = o.reader
    ? [stretchNode(ctx, a, r, next)]
    : o.token ? [button("Watch it here", { kind: "navigate", screenId: SCREENS.siteAct, params: { t: o.token } } as ActionRef, { kind: "secondary", size: "md" })] : [];
  return card([...head, list, meta(`I'm doing this on ${name} for you. You don't need to do anything.`, { size: 13, color: C.idle, lines: 2 }),
    button("Stop", stop, { kind: "quiet", size: "md" }), ...carry], { gap: 12 });
}

/** What the steps screen loads: the run, started as it opens; or that these steps cannot run here. */
interface ActData { run?: ActRun; gone?: boolean }

function actPage(ctx: BotsCtx, d: ActData | undefined): ScreenResponse {
  const token = String(ctx.params.t ?? "");
  const a = ctx.user?.id ? openSiteAct(token, ctx.user.id) : null;
  if (!a || d?.gone) return page(ctx, { title: "Steps", back: back(), body: [emptyState({ title: "These steps have run out", body: "Ask the bot again and it will get them ready afresh." })] });
  const name = siteName(a.site);
  // A phone that holds a site but cannot be told "not yet": the steps on the site's own page, the whole screen, at once.
  if (!canWork(ctx) && canSiteView(ctx) && ctx.client === "phone") {
    return sitePage(ctx, {
      title: `On ${name}`, back: back(), keep: false,
      fill: [siteView({ mode: "signin", url: actStart(a), site: a.site, name, hosts: [a.site], scripts: { shape: ORDER_SHAPE, findLogin: siteActStep(a), read: READ_PAGE } }, { ctx })],
      foot: [meta(`I'm doing this on ${name} for you. Back stops it.`, { size: 12, color: C.idle, align: "center" })],
    });
  }
  if (!canWork(ctx) || !d?.run) {
    return page(ctx, { title: `On ${name}`, back: back(), body: [
      card([text(`${a.bot} on ${name}`, { size: 17, weight: 600, lineHeight: 22 }), ...(a.why ? [meta(a.why, { size: 13 })] : []),
        col(a.steps.map((s) => stepRow(stepWords([s]), false, false)), { gap: 10 })], { gap: 12 }),
      meta(`This runs in the X0 app on your phone, where you're signed in to ${name}.`, { size: 13, color: C.idle, lines: 3, align: "center" }),
    ] });
  }
  return page(ctx, { title: `On ${name}`, back: back(), keep: false, body: [actCard(ctx, a, d.run, { reader: true })] });
}

export const siteActScreens: BotsScreen[] = [
  screen<ActData>({
    id: SCREENS.siteAct,
    // Opening it is the go-ahead: the steps start as it loads, on a phone that can do them unseen.
    load: async (ctx, deps) => {
      if (!canWork(ctx)) return {};
      const run = await loadAct(deps, String(ctx.params.t ?? ""));
      return run ? { run } : { gone: true };
    },
    build: (ctx, d) => actPage(ctx, d),
  }),
];
