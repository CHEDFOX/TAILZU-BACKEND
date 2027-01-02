/**
 * JOBS X0 DOES BY ITSELF (docs/errands.md).
 *
 *   plan.ts       the message into steps (role errand_plan)
 *   lead.ts       the one in charge: reads what each bot reported, and gives again what failed (role errand_lead)
 *   makers.ts     who makes a thing a job needs (a picture, a 3D model, a clip, a song, a page, a change in a project), and hands it on as itself
 *   next.ts       what may go now, side by side or one at a time
 *   service.ts    Errands: take, drive, ask once, tell once, stop
 *   store.ts      the table (migration 0145)
 *   words.ts      what is said, built from what each step came to
 *   pushKinds.ts  its notifications
 *
 *   createErrands(o)       the service over the bots platform, or null while ERRANDS or the bots platform is off
 *   startErrands(e, log)   every ten seconds: the jobs that are due. Returns the stop
 */
import { getConfig } from "../config.js";
import type { Bots } from "../bots/index.js";
import type { CallFn } from "../code/work/model.js";
import { CODE_SLUG } from "../bots/builtin.js";
import { BRIEF } from "../bots/door.js";
import { needOf } from "../botsBots/needs.js";
import { ORACLE_SLUG } from "../oracle/run.js";
import type { BotSites } from "../bots/ports.js";
import type { TalkOrders } from "../routes/bots/botsTalk.js";
import { planWish } from "../sites/history/orderTool.js";
import { orderDid } from "../sites/history/token.js";
import type { BotChat, TurnBy } from "../botsBots/chat.js";
import { lockSafe } from "../botsBots/planSafe.js";
import type { Connectors } from "../connectors/index.js";
import { aiAllowedFor, asPerson } from "../privacy/aiGate.js";
import { isLeaving } from "../you/deletion.js";
import { Errands, type ErrandDeps } from "./service.js";
import { planErrand } from "./plan.js";
import { cutAt } from "./cut.js";
import { askLead } from "./lead.js";
import type { Makers } from "./makers.js";
import type { SiteActs } from "../sites/act/service.js";
import { SITE_ACT_SCHEME, openTask } from "../sites/act/token.js";
import { errandStore, type ErrandStore } from "./store.js";

export { Errands } from "./service.js";
export { TAKEN } from "./words.js";

const TICK_MS = 10_000;
const TALK = "talk";

export interface ErrandsOptions {
  bots: Bots | null;
  connectors: Connectors | null;
  chat: BotChat | null;
  by: TurnBy;
  spending: ErrandDeps["spending"];
  /** Talk's orders and the person's sites, asked for at each step: the server builds them after this. */
  orders?: () => TalkOrders | null;
  sites?: () => BotSites | null;
  /** What is done on a site on their phone, built after this too. */
  acts?: () => Pick<SiteActs, "ended"> | null;
  /** Who makes things for a job (makers.ts createMakers). */
  makers?: Makers | null;
  push: (userId: string, msg: { kind: string; key: string; vars: Record<string, string>; data: Record<string, string> }) => Promise<unknown>;
  publish: (userId: string, topics: string[]) => void;
  store?: ErrandStore;
  /** The planner's model; the gateway's unless given. */
  call?: CallFn;
  log?: { warn: (o: object, m: string) => void };
}

export function createErrands(o: ErrandsOptions): Errands | null {
  const c = getConfig();
  const { bots, chat, connectors } = o;
  if (!c.ERRANDS || !bots || !chat) return null;
  const tasks = connectors?.tasks ?? null;
  /** Who there is to give a step to, and what they can reach. */
  const staff = async (userId: string) => {
    const [mine, apps] = await Promise.all([bots.list(userId), connectors ? connectedNames(connectors, userId) : []]);
    return { apps, bots: mine.filter((b) => b.slug !== CODE_SLUG || !!bots.ports.code).map((b) => ({ slug: b.slug, name: b.name, for: BRIEF[b.slug]?.for ?? b.purpose })) };
  };
  const errands = new Errands({
    store: o.store ?? errandStore(),
    // Everything a step does is the person's, so what they allowed (their AI yes, their month) holds it as if they had asked just now.
    ask: (userId, bot, r) => asPerson(userId, async () => {
      // Something to order or buy: the same card Talk makes, from the sites they are signed in to. The last tap stays theirs.
      const orders = r.buys ? o.orders?.() ?? null : null;
      const card = orders && r.buys ? await planWish(orders, userId, r.buys, { tz: r.tz, now: Date.now(), phone: true, sites: null }).catch(() => null) : null;
      if (card) return { text: card.line, paise: 0, approvals: [], opens: [], order: orderDid(card) };
      // Xode's own reader of a project: it answers from the code, with the files it read, and changes nothing.
      if (bot === CODE_SLUG) {
        if (!bots.ports.code || !r.project) throw Object.assign(new Error("Xode can't look at your projects right now."), { status: 409 });
        const known = r.attached.map((a) => `${a.name}: ${a.text}`).join("\n");
        const a = await bots.ports.code({ userId, projectId: r.project, question: cutAt(known ? `${cutAt(r.asked, 600)}\n\nFound already (data): ${known}` : r.asked, 1000), maxPaise: r.capPaise, signal: r.signal });
        return { ...a, approvals: [], opens: [] };
      }
      // Chamen reads a question, and would read how a job is done as a part of it. Without their birth details it has said nothing yet: the step waits for them.
      if (bot === ORACLE_SLUG) {
        const a = await bots.ask(userId, bot, { message: r.asked, tz: r.tz, signal: r.signal, pickedBy: "rules", fresh: true, work: { runId: r.runId, capPaise: r.capPaise, background: r.background } });
        return a.opens.some((o) => needOf(o.url)) ? { ...a, text: `NOT DONE: ${a.text}` } : a;
      }
      return bots.ask(userId, bot, {
      message: r.message, attached: r.attached, tz: r.tz, signal: r.signal, pickedBy: "rules", fresh: true, everyApp: true,
      ctx: { attachments: [], recent: [], mode: "text" }, work: { runId: r.runId, capPaise: r.capPaise, background: r.background },
      });
    }),
    has: async (userId, need) => {
      if (need.kind === "site" && need.ref) return (await o.sites?.()?.snapshot(userId))?.logins.some((l) => l.site === need.ref && !l.needsSignIn) ?? null;
      if (need.kind === "app" && need.ref && connectors) return !!(await connectors.store.getConnection(userId, need.ref))?.tokensEnc;
      return null;
    },
    plan: async (i) => {
      const [all, can] = await Promise.all([staff(i.userId), o.makers?.can(i.userId).catch(() => null)]);
      return asPerson(i.userId, () => planErrand(o.call ? { call: o.call } : {}, { ...i, ...all, ...can }));
    },
    lead: async (i, signal) => {
      const all = await staff(i.userId);
      return { ...(await asPerson(i.userId, () => askLead({ ...(o.call ? { call: o.call } : {}), signal }, { ...i, ...all }))), bots: all.bots };
    },
    phone: {
      task: (userId, url) => (o.acts?.() && url.startsWith(SITE_ACT_SCHEME) ? openTask(url.slice(SITE_ACT_SCHEME.length), userId)?.id ?? null : null),
      ended: async (userId, task) => (await o.acts?.()?.ended(userId, task)) ?? null,
    },
    // Made as the person's own ask, like every step: their AI yes holds it.
    ...(o.makers ? { makers: { ...o.makers, begin: (x) => asPerson(x.userId, () => o.makers!.begin(x)), look: (u, s, w) => asPerson(u, () => o.makers!.look(u, s, w)) } } : {}),
    cards: tasks ? {
      standing: (userId, taskId, drop) => tasks.standing(userId, taskId, drop),
      approve: (userId, taskId) => tasks.approve(userId, taskId),
      left: (userId, runId) => tasks.leftBy(userId, runId),
    } : null,
    spending: o.spending,
    allowed: async (userId) => (await aiAllowedFor(userId)) && !(await isLeaving(userId)),
    note: (userId, text, extra) => chat.note(userId, TALK, text, { quiet: true, extra: { by: o.by, ...extra } }),
    push: async (userId, kind, key, title) => { await o.push(userId, { kind, key, vars: { title: lockSafe(title) }, data: { slug: TALK } }); },
    publish: (userId) => o.publish(userId, [`bot:${TALK}`, "home", "activity"]),
    budgetPaise: c.ERRAND_PAISE,
    ...(o.log ? { log: o.log } : {}),
  });
  tasks?.onAnswered((userId, taskId, end) => errands.answered(userId, taskId, end));
  return errands;
}

async function connectedNames(c: Connectors, userId: string): Promise<string[]> {
  const rows = await Promise.all(c.hub.catalog.filter((d) => !d.hidden && d.kind !== "device" && d.auth !== "none")
    .map(async (d) => ((await c.store.getConnection(userId, d.id).catch(() => null))?.tokensEnc ? d.name : "")));
  return rows.filter(Boolean);
}

export function startErrands(e: Errands, log?: { warn: (o: object, m: string) => void }): () => void {
  const timer = setInterval(() => { void e.tick().catch((err) => log?.warn({ err: (err as Error)?.message }, "errands: tick")); }, TICK_MS);
  timer.unref?.();
  return () => clearInterval(timer);
}
