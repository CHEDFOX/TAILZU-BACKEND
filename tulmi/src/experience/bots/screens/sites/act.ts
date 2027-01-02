/**
 * X0 DOING A THING ON A SITE WHILE THEY WATCH (src/sites/act, docs/site-act.md). Opened by one tap from a bot's answer (params: t, the
 * sealed task; r, which try this is), and it starts by itself: the tap was the yes to begin.
 *
 *   actPanel(ctx, o)   what is wanted, what X0 is doing, what it needs from them, and the site's own page under it. The order screen
 *                      (screens/sites/order.ts) draws it too
 *   siteActScreens     bots.site.act
 *
 * What the panel says is the server's `view` (sites/act/service.ts ActView), handed over by the SiteView after each step. An app that
 * cannot do it yet (SITE_VIEW_ACT) is told how to get it; the window says it runs on the phone.
 */
import type { ActionRef, Node, ScreenResponse } from "../../../../../../shared/types/sdui.js";
import { EDGE_TO_EDGE, RADIUS, back, button, C, canSiteAct, canSiteSocial, canSiteSso, card, col, emptyState, meta, open, page, row, SCREENS, seq, siteView, text, up, when, call, type BotsCtx } from "../../kit.js";
import { sendField, setState, toast } from "../bots/parts.js";
import { screen, type BotsScreen } from "../../registry.js";
import { SITES_API } from "../../sites.js";
import { catalogFor } from "../../../../sites/catalog.js";
import { signInHosts } from "../../../../sites/handoffs.js";
import { homeOf } from "../../../../sites/ordersPage.js";
import { siteAllowed } from "../../../../sites/gate.js";
import { openTask, type SiteTask } from "../../../../sites/act/token.js";
import { LOOK } from "../../../../sites/act/page.js";
import { SiteActs, type ActView } from "../../../../sites/act/service.js";

const START: ActView = { line: "Opening the site", did: "", wants: "", question: "", over: "", next: "" };
/** The state the panel reads. Goes in the page's `state`. */
export const actState = (): Record<string, unknown> => ({ act: { ...START }, act_reply: "" });

export const siteName = (site: string): string => catalogFor(site)?.name ?? site;

export function actPanel(ctx: BotsCtx, o: { token: string; task: SiteTask; title?: string; again: ActionRef; tryNo: number; onComplete?: ActionRef; /** The page does not scroll: the site takes all the room under the card, edge to edge (PageOpts.fills). */ fill?: boolean }): Node[] {
  const { task, token } = o;
  const name = siteName(task.site);
  const say = (body: Record<string, unknown>, line: string): ActionRef => seq(
    setState("act.wants", ""), setState("act.line", line),
    call("POST", `${SITES_API}/act/answer`, { t: token, ...body }, { assignTo: "said", stay: true, ok: setState("act", "$state.said.view"), fail: toast("That didn't go through. Try once more.", true) }),
  );
  const question = text("", { bind: "act.question", size: 15, weight: 500, lineHeight: 21 });
  const wants = (w: ActView["wants"], kids: Node[]): Node => when({ all: [{ eq: ["act.wants", w] }, { falsy: "act.over" }] }, col([question, ...kids], { gap: 10 }));
  const ownPage = meta(`This is ${name}'s own page, signed in as you. Paying is always yours.`, { size: 12, color: C.idle, lines: 2, ...(o.fill ? {} : { align: "center" }) });
  return [
    card([
      text(`X0 on ${name}`, { size: 11, weight: 600, color: C.meta, tracking: 0.4, lineHeight: 14 }),
      text(o.title ?? task.task, { size: 16, weight: 600, lineHeight: 21, lines: 3 }),
      ...(task.next?.length ? [meta(`Then ${task.next.map((n) => siteName(n.site)).join(", then ")}`, { size: 13, color: C.meta, lines: 1 })] : []),
      when({ truthy: "act.did" }, text("", { bind: "act.did", size: 13, color: C.meta, lineHeight: 19 })),
      text("", { bind: "act.line", size: 14, lineHeight: 20 }),
      wants("yes", [row([button("Yes, do it", say({ yes: true }, "Doing it"), { size: "md" }), button("No", say({ yes: false }, "Leaving it"), { kind: "secondary", size: "md" })], { gap: 8 })]),
      wants("words", [sendField("act_reply", "act_reply", "Type your answer", seq(say({ words: "$state.act_reply" }, "Got it"), setState("act_reply", "")))]),
      wants("theirs", [button("Done, carry on", say({ go: true }, "Carrying on"), { kind: "secondary", size: "md" })]),
      when({ all: [{ falsy: "act.wants" }, { falsy: "act.over" }] }, row([button("Stop", say({ stop: true }, "Stopping"), { kind: "quiet", size: "md" })])),
      ...(o.fill ? [ownPage] : []),
      when({ eq: ["act.over", "stopped"] }, row([button("Try again", seq(say({ again: true }, "Starting again"), o.again), { kind: "secondary", size: "md" })])),
    ], { gap: 10 }),
    {
      ...siteView({
        mode: "act", url: SiteActs.startOf(task, homeOf(task.site)), site: task.site,
        hosts: signInHosts(task.site, { social: canSiteSocial(ctx), company: canSiteSso(ctx) }),
        scripts: { shape: "({})", findLogin: "({clicked:null})", read: LOOK },
        act: { at: `${SITES_API}/act/step`, body: { t: token, r: o.tryNo } },
      }, {
        ctx, ...(task.account ? { account: task.account } : {}), onResult: setState("act", "$event"),
        onError: setState("act", { ...START, line: "I lost the connection to the site. Try again in a moment.", over: "stopped" }),
        ...(o.onComplete ? { onComplete: o.onComplete } : {}),
        style: o.fill ? { ...EDGE_TO_EDGE, borderTopWidth: 1, borderColor: C.line } : { flexGrow: 1, minHeight: 600, borderRadius: RADIUS.list, borderWidth: 1, borderColor: C.line, overflow: "hidden" },
      }),
      id: `act-${task.id}-${o.tryNo}`,
    },
    ...(o.fill ? [] : [ownPage]),
  ];
}

function actPage(ctx: BotsCtx): ScreenResponse {
  const token = String(ctx.params.t ?? "");
  const task = ctx.user?.id ? openTask(token, ctx.user.id) : null;
  if (!task || !siteAllowed(task.site)) return page(ctx, { title: "On a site", back: back(), body: [emptyState({ title: "This has run out", body: "Ask again and I'll get it ready afresh." })] });
  const name = siteName(task.site);
  if (!canSiteAct(ctx)) {
    return page(ctx, { title: `On ${name}`, back: back(), body: [emptyState({
      title: ctx.client === "phone" ? "One update first" : "This runs on your phone",
      body: ctx.client === "phone" ? "Close the app fully and open it again to get the update, then tap this once more." : `Open Xobe on your phone, where you're signed in to ${name}, and tap the same button there.`,
    })] });
  }
  const tryNo = Math.max(0, Math.min(99, Number(ctx.params.r) || 0));
  return page(ctx, {
    title: `On ${name}`, back: back(), keep: false, state: actState(), backTitle: `On ${name}`, fills: true, gap: 10,
    body: actPanel(ctx, {
      token, task, tryNo, fill: true, again: up(open(SCREENS.siteAct, { t: token, r: tryNo + 1 })),
      // Done here, and there is more to do on another site: on to it, in this one's place.
      ...(task.next?.length ? { onComplete: up(open(SCREENS.siteAct, { t: "$state.act.next" })) } : {}),
    }),
  });
}

export const siteActScreens: BotsScreen[] = [
  screen<undefined>({ id: SCREENS.siteAct, build: (ctx) => actPage(ctx) }),
];
