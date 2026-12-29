/**
 * THE FRONT DOOR: ONE SMART ENTRY POINT FOR A MESSAGE. The story is in docs/front-door.md.
 *
 *   rules.ts        what a message is, read for nothing (English, Hinglish, Hindi; Xode's free classifier for code)
 *   visual.ts       the cheapest picture that explains the answer, or none: a table, a diagram, a chart, a component, a page
 *   path.ts         the route, the tier and the budget an intent gets
 *   decide.ts       decide(): rules first, the small model only under 0.7, a question only under 0.45 and when the road is costly
 *   open.ts         what a bot is handed of it: the pictures to look at, every other file read
 *   attachments.ts  what is attached: a registry of handlers by kind, a read that happens once (by SHA-256), only the relevant part sent on
 *   handlers.ts     the roads: reply, code answer (a hook), code job, research, plan, artifact
 *   dispatch.ts     dispatch(): carry a decision out, stream what streams, self-check the costly roads, write the decision down
 *   store.ts        the decision log (migration 0033): categories and numbers, never a word of the message
 *   learn.ts        a person's visual habit and the trust in each rule, from the log; the rephrase watch
 *   model.ts        askText(): the one way the front door asks a model for prose
 *   words.ts        the fixed sentences, in English, Hinglish and Hindi
 *
 * Off unless FRONT_DOOR=true (config.ts). Nothing here reaches a network or a store unless it is called to, and every piece takes its
 * dependencies as arguments, so the tests drive it with fakes.
 */
import type { Artifacts } from "../artifacts/index.js";
import type { AgentOrchestrator } from "../code/agent/orchestrator.js";
import type { GatewayDeps } from "../code/brain/gateway.js";
import { inRequestSpend } from "../code/brain/spend.js";
import type { Code } from "../code/index.js";
import type { JobRouter } from "../code/jobs/router.js";
import type { CallFn } from "../code/work/model.js";
import { getConfig } from "../config.js";
import { defaultGuard, type Guard } from "../guard/index.js";
import { AttachmentRegistry, type Picture, type ReadResult } from "./attachments.js";
import { decide, namesProject, onlyProjectNamed, PICK_ANSWER_MAX, type DecideDeps } from "./decide.js";
import { addProject, listRepos } from "../code/projects.js";
import { dispatch, type DispatchOptions } from "./dispatch.js";
import { defaultHandlers, projectDeps, type HandlerDeps, type Handlers } from "./handlers.js";
import { Learning, RephraseWatch } from "./learn.js";
import { frontStore, type FrontStore } from "./store.js";
import { FrontError, type Decision, type FrontCtx, type FrontResult, type Outcome } from "./types.js";

export * from "./types.js";
export { AttachmentRegistry, refFromBody } from "./attachments.js";
export type { Handlers } from "./handlers.js";
export type { FrontStore } from "./store.js";
export { Learning } from "./learn.js";

/** How many of their projects the router is told about. The picker adds at most ten at a time; this is a fair few more. */
const PROJECTS_READ = 12;
/** How long the front door keeps a project's name and line. */
const NAMED_FRESH_MS = 10 * 60_000;
/** How long it keeps the list of their projects: short, so one just connected is seen within a minute. */
const LISTED_FRESH_MS = 60_000;
/** How many of their GitHub repos not added yet go beside their projects (names only). */
const REPOS_READ = 28;
/** How long "which project?" waits for its answer. */
const PICK_KEPT_MS = 15 * 60_000;

/** The outcomes a person reports with a tap. */
export const PERSON_OUTCOMES = ["visual_closed", "visual_kept", "thumbs_up", "thumbs_down"] as const satisfies readonly Outcome[];

export interface FrontOptions extends HandlerDeps {
  /** Tests and servers that want their own: the decision log, the guard, the roads. */
  store?: FrontStore;
  guard?: Guard;
  handlers?: Partial<Handlers>;
  attachments?: AttachmentRegistry;
  call?: CallFn;
  gateway?: GatewayDeps;
  artifacts?: Artifacts | null;
  code?: Code | null;
  jobs?: JobRouter | null;
  agent?: AgentOrchestrator | null;
  now?: () => number;
  log?: { warn(o: object, msg: string): void };
  /** Make it even when FRONT_DOOR is off (tests). */
  force?: boolean;
  /** A project's chat as one loop (code/chat/converse.ts), instead of CODE_CHAT_AGENT. */
  agentChat?: boolean;
}

export interface Front {
  readonly store: FrontStore;
  readonly learning: Learning;
  readonly guard: Guard;
  decide(message: string, ctx: FrontCtx, o?: { signal?: AbortSignal }): Promise<Decision>;
  dispatch(decision: Decision, message: string, ctx: FrontCtx, o?: DispatchOptions): Promise<{ id: string | null; result: FrontResult }>;
  /** decide, then dispatch. */
  ask(message: string, ctx: FrontCtx, o?: DispatchOptions): Promise<{ id: string | null; decision: Decision; result: FrontResult }>;
  /**
   * Whether the message is the answer to the "which project?" they were just asked, and nothing else: it is the front door's,
   * whoever would be picked for a bare name (routes/ask/front.ts). Read only: `ask` is what takes the answer.
   */
  awaits(userId: string, message: string, ctx: Pick<FrontCtx, "projectId" | "attachments" | "recent">): boolean;
  /** Forget what is kept about their projects and repos (GitHub just connected): the next message reads them afresh. */
  forget(userId: string): void;
  /** What the person did with an answer: closed or kept its visual, a thumb. False when it is not theirs. */
  feedback(userId: string, id: string, outcome: Outcome): Promise<boolean>;
  /** What is attached, read the way the front door reads it (once, by SHA-256, only the part that matters): for a bot with the Files skill (docs/bots.md). */
  readFiles(userId: string, refs: FrontCtx["attachments"], data: ReadonlyMap<string, Buffer>, question: string, o: { maxPaise: number; chars?: number; signal?: AbortSignal }): Promise<ReadResult>;
  /** Files of theirs named by their ids alone (one sent, or made, a moment ago), to be read again with no bytes sent. */
  keptFiles(userId: string, ids: readonly string[]): Promise<FrontCtx["attachments"]>;
  /** The pictures among what is attached, or the ones named by a file id (a photo sent a moment ago), for a bot that looks at them itself (open.ts). */
  pictures(userId: string, refs: FrontCtx["attachments"], data: ReadonlyMap<string, Buffer>, ids?: readonly string[]): Promise<Picture[]>;
}

/** The front door, or null while FRONT_DOOR is off. */
export function createFront(o: FrontOptions = {}): Front | null {
  if (!getConfig().FRONT_DOOR && !o.force) return null;
  const guard = o.guard ?? defaultGuard();
  const store = o.store ?? frontStore();
  const now = o.now ?? Date.now;
  const learning = new Learning(store, { now });
  const watch = new RephraseWatch(now);
  const attachments = o.attachments ?? new AttachmentRegistry();
  const handlers: Handlers = { ...defaultHandlers(o), ...(o.handlers ?? {}) };
  const decideDeps = (signal?: AbortSignal): DecideDeps => ({
    ...(o.call ? { call: o.call } : {}), ...(o.gateway ? { gateway: o.gateway } : {}), learning, daily: guard.daily, ...(signal ? { signal } : {}),
    ...(o.agentChat !== undefined ? { agentChat: o.agentChat } : {}),
  });

  // The project's name, for the router: one read per project, kept for the process (a name does not change under a chat).
  // And what it is, in a line (its brain's welcome): kept for ten minutes, since a build can change it.
  const names = new Map<string, { name: string; about: string; at: number }>();
  const named = async (ctx: FrontCtx): Promise<FrontCtx> => {
    if (!ctx.projectId || ctx.projectName || !o.code) return ctx;
    const key = `${ctx.userId}:${ctx.projectId}`;
    let got = names.get(key);
    if (!got || now() - got.at > NAMED_FRESH_MS) {
      const name = (await o.code.store.getProject(ctx.userId, ctx.projectId).catch(() => null))?.fullName ?? "";
      const welcome = name && o.code.brain ? (await o.code.brain.open(ctx.userId, ctx.projectId).then((b) => b.status()).catch(() => null))?.welcome ?? "" : "";
      got = { name, about: welcome.split(/(?<=[.!?])\s+/)[0]?.slice(0, 240) ?? "", at: now() };
      if (names.size > 2000) names.clear();
      names.set(key, got);
    }
    return got.name ? { ...ctx, projectName: got.name, ...(got.about ? { projectAbout: got.about } : {}) } : ctx;
  };

  /**
   * THEIR PROJECTS, for a message that came from none: the router cannot pick one it has not been shown. Kept for
   * a minute (LISTED_FRESH_MS), so one just connected is not missing for long, and only read when there is no
   * project in hand, so a message sent from inside one costs nothing extra.
   */
  // AND THEIR REPOS: connecting GitHub is all it takes. The repos they may use (code/projects.ts listRepos: their own, and others'
  // they can write to) that are not projects yet go beside them as `repo:<id>`, and one the router picks is added there and then
  // (`resolve`). With GitHub set up here and nothing of theirs connected, `github: "none"`: a code ask gets the card to connect it.
  const lists = new Map<string, { projects: NonNullable<FrontCtx["projects"]>; none: boolean; at: number }>();
  const listed = async (ctx: FrontCtx): Promise<FrontCtx> => {
    if (ctx.projectId || ctx.projects || !o.code) return ctx;
    const code = o.code;
    let got = lists.get(ctx.userId);
    if (!got || now() - got.at > LISTED_FRESH_MS) {
      const all = await code.store.listProjects(ctx.userId).catch(() => []);
      const some = all.slice(0, PROJECTS_READ);
      const abouts = await Promise.all(some.map((p) => (code.brain
        ? code.brain.open(ctx.userId, p.id).then((b) => b.status()).catch(() => null)
        : Promise.resolve(null))));
      let none = false;
      let repos: Array<{ id: string; name: string }> = [];
      if (code.github) {
        const links = await code.store.listInstallations(ctx.userId).catch(() => null);
        const signedIn = code.oauth && code.oauthWanted ? await code.oauth.state(ctx.userId).then((s) => s === "active").catch(() => false) : false;
        none = links !== null && links.length === 0 && !signedIn && !all.length;
        if (!none) {
          const have = new Set(all.map((p) => p.repoId));
          const theirs = await listRepos(projectDeps(code), ctx.userId).then((r) => r.repos).catch(() => []);
          repos = theirs.filter((r) => !have.has(r.id)).slice(0, REPOS_READ).map((r) => ({ id: `repo:${r.id}`, name: r.fullName }));
        }
      }
      got = {
        projects: [
          ...some.map((p, i) => {
            const line = (abouts[i]?.welcome ?? "").split(/(?<=[.!?])\s+/)[0]?.slice(0, 240) ?? "";
            return { id: p.id, name: p.fullName, ...(line ? { about: line } : {}) };
          }),
          ...repos,
        ],
        none,
        at: now(),
      };
      if (lists.size > 2000) lists.clear();
      lists.set(ctx.userId, got);
    }
    return { ...ctx, ...(got.projects.length ? { projects: got.projects } : {}), ...(got.none ? { github: "none" as const } : {}) };
  };

  /**
   * A picked project, made real: a project id is looked up (it may have been removed since the list was read); a repo
   * (`repo:<id>`) is added as a project now, as "Pick projects" would add it, its brain's first read started in the background.
   * Null when it cannot be (gone, no longer theirs to use).
   */
  const resolve = async (userId: string, id: string): Promise<string | null> => {
    const code = o.code;
    if (!code) return null;
    if (!id.startsWith("repo:")) return (await code.store.getProject(userId, id).catch(() => null)) ? id : null;
    const repoId = Number(id.slice(5));
    if (!code.github || !Number.isSafeInteger(repoId) || repoId <= 0) return null;
    const added = await addProject(projectDeps(code), userId, repoId).catch(() => null);
    if (!added) return null;
    if (code.brain) void code.brain.added(userId, added.project).catch(() => false);
    return added.project.id;
  };

  /** "Which project?" asked, per person: the ask it was about, and what it offered. One answer, then it is gone. */
  const waiting = new Map<string, { message: string; question: string; from: Array<{ id: string; name: string }>; at: number }>();
  /** The offered project the message is and nothing more (so "app-web" tapped is never lost to "app"), or null when it is not one of them alone. */
  const tappedOf = (message: string, from: ReadonlyArray<{ id: string; name: string }>) => {
    const hit = from.filter((p) => onlyProjectNamed(message, p.name));
    return hit.length === 1 ? hit[0]! : null;
  };

  const front: Front = {
    store, learning, guard,
    decide: async (message, ctx, opts = {}) => {
      const decision = await decide(message, await listed(await named(ctx)), decideDeps(opts.signal));
      if (!decision.projects?.length || !o.code) return decision;
      // A project picked from the kept list may have been removed since it was read: it is looked up before it is put in
      // hand, and a missing one is dropped (and the list read again next time) rather than sent down a road that fails.
      // A repo picked is added as a project here.
      const there = await Promise.all(decision.projects.map((id) => resolve(ctx.userId, id)));
      const projects = [...new Set(there.filter((id): id is string => !!id))];
      if (projects.length === decision.projects.length && projects.every((id, i) => id === decision.projects![i])) return decision;
      lists.delete(ctx.userId);
      const { projects: _gone, ...rest } = decision;
      return projects.length ? { ...rest, projects } : rest;
    },
    dispatch: (decision, message, ctx, opts = {}) => dispatch(decision, message, ctx, {
      handlers, attachments, store, learning, watch, daily: guard.daily, ...(o.call ? { call: o.call } : {}), ...(o.gateway ? { gateway: o.gateway } : {}), now,
      ...(o.log ? { log: o.log } : {}),
    }, opts),
    // The decision and the road it takes are one message: their model calls are rounded up to the paise once, together (brain/spend.ts).
    ask: (message, ctx, opts = {}) => inRequestSpend(async () => {
      if (guard.daily.leftPaise(ctx.userId) <= 0) throw new FrontError("daily_limit", "You've used what X0 Bot may spend on your messages today. It starts again tomorrow.", 429);
      // THE ANSWER TO "WHICH PROJECT?": a project named (tapped, or said) right after it was asked runs the ask it was about,
      // whole, in that project, as if it had been sent from inside it. Anything else is a new ask, and the question is let go.
      let said = message;
      let here = ctx;
      const wait = ctx.projectId ? undefined : waiting.get(ctx.userId);
      if (wait) {
        waiting.delete(ctx.userId);
        const from = now() - wait.at <= PICK_KEPT_MS && message.trim().length <= PICK_ANSWER_MAX ? wait.from : [];
        const hit = from.filter((p) => namesProject(message, [p]));
        const one = tappedOf(message, from) ?? (hit.length === 1 ? hit[0]! : null);
        const id = one ? await resolve(ctx.userId, one.id) : null;
        if (id) { said = wait.message; here = { ...ctx, projectId: id }; lists.delete(ctx.userId); }
      }
      const decision = await front.decide(said, here, opts.signal ? { signal: opts.signal } : {});
      if (decision.pickFrom?.length) {
        if (waiting.size > 5000) waiting.clear();
        waiting.set(ctx.userId, { message: said, question: decision.clarify?.question ?? "", from: decision.pickFrom, at: now() });
      }
      // THE PROJECT THE ROUTER PICKED. Every road that DOES something needs one and refuses without it
      // ("Pick a project first"), which is why Xode's front door could only ever answer. Now that the words have
      // named one, it is simply put in hand, and the roads behind it are the ones that always worked.
      //
      // The first leads; any others are a goal that spans them, and go to the split (code/team) as the job's
      // `projects`. Nothing is overridden: a message sent from inside a project keeps that project.
      const [lead, ...also] = decision.projects ?? [];
      const onward: FrontCtx = here.projectId || !lead
        ? here
        : { ...here, projectId: lead, ...(also.length ? { alsoProjects: also } : {}) };
      return { decision, ...(await front.dispatch(decision, said, onward, opts)) };
    }),
    readFiles: (userId, refs, data, question, opts) => inRequestSpend(() => attachments.read(
      userId, refs.map((ref) => ({ ref, ...(data.get(ref.id) ? { data: data.get(ref.id)! } : {}) })),
      { question, lang: "en", budget: { maxPaise: opts.maxPaise }, ...(opts.chars ? { chars: opts.chars } : {}), model: { ...(o.call ? { call: o.call } : {}), ...(o.gateway ? { gateway: o.gateway } : {}), userId, ...(opts.signal ? { signal: opts.signal } : {}) } },
    )),
    keptFiles: (userId, ids) => attachments.keptFiles(userId, ids),
    pictures: (userId, refs, data, ids) => attachments.pictures(userId, refs.map((ref) => ({ ref, ...(data.get(ref.id) ? { data: data.get(ref.id)! } : {}) })), ids),
    awaits(userId, message, ctx) {
      const wait = ctx.projectId || ctx.attachments.length ? undefined : waiting.get(userId);
      if (!wait || now() - wait.at > PICK_KEPT_MS) return false;
      // Another answer came after the question (a bot's, in Talk): a name now answers that one, or nothing.
      const last = ctx.recent[ctx.recent.length - 1]?.answer;
      if (last !== undefined && !last.includes(wait.question)) return false;
      return tappedOf(message, wait.from) !== null;
    },
    forget(userId) { lists.delete(userId); },
    async feedback(userId, id, outcome) {
      if (!(PERSON_OUTCOMES as readonly string[]).includes(outcome)) return false;
      const ok = await store.setOutcome(userId, id, outcome);
      if (ok) learning.forget(userId);
      return ok;
    },
  };
  return front;
}
