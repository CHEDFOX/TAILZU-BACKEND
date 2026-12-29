/**
 * TALK, WHOLE, FOR A TEST: the real Talk route, the shell's door, the front door and the bots over a scripted model, with the real order
 * planner and the real research runs over a person's sites and orders held in the test. A phone's thread is drawn from the same routes.
 *
 * Nothing here reaches a network, a model or a database. A test that uses it mocks auth/supabase.js so "Bearer <id>" is that person.
 */
import Fastify from "fastify";
import { brain, rig as botsRig, type Answer, type Sent, ALICE } from "./bots-rig.js";
import { fakeHandlers, noModel } from "./front-rig.js";
import { registerTalkRoutes } from "../src/routes/bots/botsTalk.js";
import { registerBotsShellRoutes } from "../src/routes/bots/botsShell.js";
import { registerSiteResearchRoutes } from "../src/routes/bots/botsSiteResearch.js";
import { registerFrontRoutes, FRONT_BODY_LIMIT } from "../src/routes/ask/front.js";
import { botsAreaParts } from "../src/botsBots/index.js";
import { resetAreaTablesForTests } from "../src/botsBots/rows.js";
import { createFront } from "../src/front/index.js";
import { MemoryFrontStore } from "../src/front/store.js";
import { AttachmentRegistry } from "../src/front/attachments.js";
import { Guard } from "../src/guard/index.js";
import { MemoryEventStore } from "../src/shell/events.js";
import { MemorySentAskStore } from "../src/shell/sentAsks.js";
import { SiteResearch } from "../src/sites/research/service.js";
import { ResearchStore } from "../src/sites/research/store.js";
import { catalogFor } from "../src/sites/catalog.js";
import type { OrderAsk } from "../src/sites/history/ask.js";
import { planLine, planOrder, starterPicks, wantsNew } from "../src/sites/history/plan.js";
import type { OrderPlanner } from "../src/sites/history/orderTool.js";
import type { SiteHistory } from "../src/sites/history/plan.js";
import type { BotPorts, BotSites } from "../src/bots/ports.js";
import { Routines } from "../src/routines/service.js";
import { MemoryRoutineStore } from "../src/routines/store.js";
import { buildBotsScreen } from "../src/experience/bots/index.js";
import { fakeDeps, IST } from "./support/fixtures.js";
import { SCREENS } from "../src/experience/bots/ids.js";

export const NONE = { code: null, jobs: null, connectors: null, media: null, artifacts: null };
const RL = { rateLimit: { max: 10_000, timeWindow: 60_000 } };

export interface TalkWorld {
  /** The person's clock: when this is happening, as epoch ms. */
  at: number;
  /** The sites they are signed in to on their phone, each with the area it delivers to when that is known. */
  sites?: Array<{ site: string; near?: string; again?: boolean }>;
  /** What they ordered on them. */
  orders?: SiteHistory[];
  /** What the one model that reads a search page answers with (sites/research/candidates.ts). */
  onPage?: unknown;
  ports?: Partial<BotPorts>;
  artifacts?: BotPorts["artifacts"];
  /** Routines on, as the server wires them: the shell's door offers the card, the bots draft it, and nothing is kept until it is saved. */
  routines?: true;
  /** False: the front door is not switched on. */
  front?: boolean;
}

/** `answer(sent, n)` is what the model says to each call (tests/bots-rig.ts brain). */
export async function talkRig(answer: (s: Sent, n: number) => Answer, w: TalkWorld) {
  resetAreaTablesForTests();
  const clock = { t: w.at };
  const mine = w.sites ?? [];
  const logins = mine.map((s) => ({ site: s.site, onPhone: true, ...(s.again ? { needsSignIn: true } : {}) }));
  const near = async (_u: string, site: string) => mine.find((s) => s.site === site)?.near;
  const sites: BotSites = {
    logins: async () => logins,
    snapshot: async () => ({ logins, watches: [] }),
    watch: async (_u, url, label) => ({ id: "w1", site: new URL(url).hostname, label }),
    about: async () => mine.map((s) => ({
      site: s.site, name: catalogFor(s.site)?.name ?? s.site, category: "food", canSearch: !!catalogFor(s.site)?.search, canOrder: true, ...(s.near ? { deliversTo: s.near } : {}),
    })),
  };
  const r = await botsRig(answer, {
    ports: { ...(mine.length ? { sites: () => sites } : {}), ...(w.ports ?? {}) } as Partial<BotPorts>, ...(w.artifacts !== undefined ? { artifacts: w.artifacts } : {}),
  });
  r.now.t = w.at;
  const histories = async () => w.orders ?? [];
  const page = brain(() => ({ json: w.onPage ?? { candidates: [] } }));
  const research = new SiteResearch({
    store: new ResearchStore(null), reviewMs: 60, now: () => clock.t, histories, taste: async () => undefined, near, saveNear: async () => undefined,
    logins: async () => logins, candidates: { call: page.call },
  });
  /** Every order the planner was given: the words kept of it, and beside them the order as it was understood. */
  const planned: string[] = [], asks: Array<OrderAsk & { best: boolean; phone: boolean }> = [];
  // As server.ts wires it: a thing they named and never ordered (or want at its best) is looked into on the phone; else their own orders;
  // else first picks for the hour.
  const orders: OrderPlanner = {
    plan: async (userId, words, tz, o) => {
      const { ask } = o;
      planned.push(words);
      asks.push({ ...ask, best: o.best === true, phone: o.phone === true });
      const signed = logins.filter((l) => !l.needsSignIn);
      const had = await histories();
      const ordered = had.some((h) => h.orders.some((x) => !x.cancelled));
      if (o.phone && ask.want.length && !ask.usual && !ask.last && (!ordered || wantsNew(had, ask) || o.best)) {
        const row = await research.start(userId, ask, words, tz);
        if (row) {
          const name = catalogFor(row.site)?.name ?? row.site;
          return { options: [], research: row.id, ...(row.state === "asking" ? { asking: true as const } : {}), line: row.state === "asking" ? `Which area should it come to? Tell me your area and city, and I'll find the best ${row.brief.want} near you.` : `Finding the best ${row.brief.want} on ${name} for you.` };
        }
      }
      if (!ordered) {
        const opened = starterPicks(signed.map((l) => l.site), ask, clock.t, tz);
        return opened.length ? { options: opened, line: planLine(opened) } : null;
      }
      const options = planOrder(had, ask, clock.t, tz, []);
      return options.length ? { options, line: planLine(options) } : null;
    },
    shown: async (userId, id) => { const v = await research.get(userId, id).catch(() => null); return v?.state === "done" ? { want: v.want, options: v.options } : null; },
    answer: async (userId, id, said) => {
      const v = await research.answer(userId, id, said).catch(() => null);
      return v ? { line: `Got it. Finding the best ${v.want}.`, research: v.id } : null;
    },
  };

  const routines = w.routines ? new Routines({ store: new MemoryRoutineStore(), bots: r.bots, now: () => clock.t }) : null;
  if (routines) r.bots.useRoutines(routines);
  const guard = new Guard();
  const handlers = fakeHandlers();
  const front = w.front === false ? null : createFront({ force: true, handlers: handlers.handlers, store: new MemoryFrontStore(), guard, call: noModel().call, attachments: new AttachmentRegistry() });
  const app = Fastify({ bodyLimit: FRONT_BODY_LIMIT });
  const door = registerFrontRoutes(app, { rateLimit: RL, front, guard, bots: r.bots });
  app.post("/v1/ask", async (req, reply) => door.ask(req, reply, { id: String(req.headers["authorization"]).replace("Bearer ", "") } as never));
  registerBotsShellRoutes(app, { rateLimit: RL, ...NONE, bots: r.bots, ...(routines ? { routines } : {}) } as never, { events: new MemoryEventStore(), sentAsks: new MemorySentAskStore() });
  registerSiteResearchRoutes(app, { rateLimit: RL } as never, { research });
  // Each read of the clock is a moment later, so two turns are never in the same millisecond.
  const parts = botsAreaParts({ bots: r.bots, connectors: null, now: () => (clock.t += 1000) });
  registerTalkRoutes(app, { rateLimit: RL, ...NONE, bots: r.bots } as never, {
    chat: parts.chat, sessions: parts.sessions, threads: { contacts: async () => ({ people: [] }) } as never, ...(mine.length ? { orders: () => orders } : {}),
    // The one that makes videos and songs is the bots' tool and the route's both, as the server hands it to them.
    ...(w.ports?.makes ? { makes: w.ports.makes as never } : {}),
  });
  await app.ready();

  const headers = { authorization: `Bearer ${ALICE}` };
  const call = async (method: string, url: string, payload?: unknown) => app.inject({ method: method as "GET", url, headers, ...(payload === undefined ? {} : { payload: payload as object }) });
  type Kept = { role: string; text: string; by?: { slug: string }; did?: Record<string, string>; opens: Array<{ label: string; url: string }> };
  return {
    r, app, clock, planned, asks, handlers, research, orders, routines, chat: parts.chat!,
    /** One message from the phone (or whatever `body` says), and the turns kept for it. */
    say: async (message: string, body: Record<string, unknown> = {}): Promise<{ status: number; turns: Kept[]; bot: Kept }> => {
      const x = await call("POST", "/v1/botsapp/talk", { message, tz: IST, device: "phone", ...body });
      const turns = ((x.json() as { turns?: Kept[] }).turns ?? []);
      return { status: x.statusCode, turns, bot: turns.find((t) => t.role === "bot")! };
    },
    turns: async (): Promise<Kept[]> => (await call("GET", "/v1/botsapp/talk?limit=40")).json().turns,
    call,
    /** The thread as a phone draws it, from the same routes. */
    screen: async (): Promise<string> => JSON.stringify((await buildBotsScreen({
      screenId: SCREENS.talk, client: "phone", params: {}, tzOffsetMinutes: IST, user: { id: ALICE, name: "Aanya" }, can: { has: () => true } as unknown as Set<string>, desk: { pages: false, notes: true },
    }, {
      ...fakeDeps({ now: clock.t }),
      api: async <T>(method: string, path: string, body?: unknown): Promise<T> => {
        const x = await call(method, path, body);
        if (x.statusCode >= 300) throw Object.assign(new Error(`${method} ${path} ${x.statusCode}`), { status: x.statusCode });
        return x.json() as T;
      },
    })).root),
  };
}

export { ALICE, IST };
