/**
 * THE PERSON'S CONTEXT (docs/context.md): what X0 knows of someone when they ask, so the one key's brain and Ask do not start blank.
 *
 *   build.ts   contextFor: the one builder; the sections in a fixed order, a hard cap, data only
 *   more.ts    more of them, for Ask: how they write, their day, their plan and apps
 *   keep.ts    what is learned from what they did: asks, the people they message, what came of a run; forgetting
 *   store.ts   the table (migration 0065), in memory or Supabase
 *
 *   createPersonContext(deps)   the service the routes use, or null when CONTEXT is false
 *
 * Read by POST /v1/ask/decide (into the decide prompt) and POST /v1/agent at a run's first step (into the planner's message); kept from
 * what /v1/ask/decide decided and how /v1/agent runs ended; shown and forgotten at /v1/context (routes/ask/context.ts).
 */
import { theirTz } from "../clock/clock.js";
import type { AskDecision, DecideInput } from "../askDecide/index.js";
import type { AuthedUser } from "../auth/supabase.js";
import { getConfig } from "../config.js";
import { getPersonality } from "../personality/store.js";
import { getProfile } from "../profile/store.js";
import { portraits } from "../portrait/index.js";
import { routineStore, type RoutineStore } from "../routines/index.js";
import { clean, contextFor, routineWork, type BuiltContext, type OpenWork } from "./build.js";
import type { UsageNow } from "../you/usage.js";
import { moreOfThem } from "./more.js";
import { forgetAll, forgetPerson, forgetTurns, keepAsk, keepResult, type KeepDeps } from "./keep.js";
import { contextStore, emptyKept, type ContextStore, type Kept } from "./store.js";
import type { AskDo } from "../askDecide/index.js";

export { type BuiltContext, type OpenWork } from "./build.js";
export { forgetAll, secretish, type KeepDeps } from "./keep.js";
export { type ContextStore, type Kept } from "./store.js";

/** What open work is read from, narrowed to what is read. */
export interface PersonContextDeps {
  jobs?: { listJobs(userId: string, limit?: number): Promise<ReadonlyArray<{ state: string; task: string; waitingOn: string | null }>> } | null;
  connectors?: { tasks: { list(userId: string, limit?: number): Promise<ReadonlyArray<{ state: string; title: string; approval: unknown }>> } } | null;
  routines?: RoutineStore;
  store?: ContextStore;
  on?: KeepDeps["on"];
  /** Their plan and how much of it is used, for a caller that asks for all of them. */
  usage?: (userId: string, tz?: number) => Promise<UsageNow>;
  /** The names of the apps they connected. */
  apps?: (userId: string) => Promise<string[]>;
  /** Their portrait's few lines for an ask; the server's own when not given. */
  portrait?: (userId: string, about: string) => Promise<string[]>;
  now?: () => number;
}

const OPEN_READ = 20;
const safe = <T>(p: Promise<T>, empty: T): Promise<T> => p.catch(() => empty);

export class PersonContext {
  constructor(private readonly d: PersonContextDeps = {}) {}

  private keep(): KeepDeps {
    return { ...(this.d.store ? { store: this.d.store } : {}), ...(this.d.on ? { on: this.d.on } : {}), ...(this.d.now ? { now: this.d.now } : {}) };
  }

  /** Open work and lately done, read live: routines, Xode's questions, connected apps' calls waiting for a yes. */
  async openWork(userId: string, now: number, tz: number): Promise<OpenWork> {
    const [routines, jobs, tasks] = await Promise.all([
      safe((this.d.routines ?? routineStore()).list(userId), []),
      this.d.jobs ? safe(this.d.jobs.listJobs(userId, OPEN_READ), []) : Promise.resolve([]),
      this.d.connectors ? safe(this.d.connectors.tasks.list(userId, OPEN_READ), []) : Promise.resolve([]),
    ]);
    const r = routineWork(routines, now, tz);
    const waiting = [
      ...jobs.filter((j) => j.state === "waiting_for_you").map((j) => `Xode waits for their ${j.waitingOn === "approval" ? "yes" : "answer"}: ${clean(j.task, 80)}`),
      ...tasks.filter((t) => t.state === "waiting" && t.approval).map((t) => `A connected app's action waits for their yes: ${clean(t.title, 80)}`),
    ];
    return { open: [...waiting, ...r.open], results: r.results };
  }

  /** The context for this person now. Never throws. */
  async for(user: AuthedUser, { all, how, ...o }: { tz?: number; about?: string; now?: number; max?: number; /** More of them too: how they write, their day, their plan and apps (more.ts). */ all?: boolean; /** How they work, from their portrait: for a caller that answers them. `all` has it too. */ how?: boolean } = {}): Promise<BuiltContext> {
    const now = o.now ?? (this.d.now ?? Date.now)();
    const tz = o.tz ?? await theirTz(user.id);
    const portrait = this.d.portrait ?? portraits()?.reader;
    return contextFor(user.id, { ...o, now }, {
      ...(this.d.store ? { store: this.d.store } : {}),
      ...(this.d.on ? { on: this.d.on } : {}),
      profile: () => getProfile(user),
      open: () => this.openWork(user.id, now, tz),
      ...((all || how) && portrait ? { how: (about) => portrait(user.id, about) } : {}),
      ...(all ? { more: () => moreOfThem(user.id, { now, ...(o.tz !== undefined ? { tz: o.tz } : {}) }, {
        personality: () => getPersonality(user),
        ...(this.d.usage ? { usage: () => this.d.usage!(user.id, o.tz) } : {}),
        ...(this.d.apps ? { apps: () => this.d.apps!(user.id) } : {}),
      }) } : {}),
    });
  }

  /** What is kept, as the app shows it. */
  async kept(userId: string): Promise<Kept> {
    return (await (this.d.store ?? contextStore()).get(userId)) ?? emptyKept();
  }

  keepAsk(userId: string, input: DecideInput, decision: AskDecision): Promise<boolean> {
    return keepAsk(userId, { input, decision }, this.keep());
  }

  keepResult(userId: string, run: { said: string; result: string; app?: string; private?: boolean; orNew?: AskDo }): Promise<boolean> {
    return keepResult(userId, run, this.keep());
  }

  forgetAll(userId: string): Promise<void> { return forgetAll(userId, this.keep()); }
  forgetPerson(userId: string, name: string): Promise<boolean> { return forgetPerson(userId, name, this.keep()); }
  forgetTurns(userId: string): Promise<void> { return forgetTurns(userId, this.keep()); }
}

/** The service, or null when CONTEXT is false. */
export function createPersonContext(d: PersonContextDeps = {}): PersonContext | null {
  return getConfig().CONTEXT ? new PersonContext(d) : null;
}
