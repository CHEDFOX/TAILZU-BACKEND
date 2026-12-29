/**
 * TALKING ABOUT CODE: THE CODE BOT'S ANSWERS TO "HOW DOES LOGIN WORK", "WHERE IS X HANDLED", "WHY IS THIS SLOW", "WHAT BREAKS IF I CHANGE Y". The story is
 * in docs/code-chat.md.
 *
 *   question.ts   what kind of question it is, and whether it is a deep one (the strong tier), read for nothing
 *   cite.ts       every path:line in an answer is checked against what was seen; the rest is taken out
 *   flow.ts       a flow drawn from the import graph (Mermaid), by code
 *   answer.ts     the brain first, a few reads only when it must; one call of the front_code_answer role
 *   threads.ts    the conversation's rolling summary and what the last answer found (migration 0034)
 *   handoff.ts    "ok, change it": a job that starts with the place the conversation found
 *
 * The front door's `codeAnswer` road calls CodeChat.answer (front/handlers.ts); nothing else in the front door depends on how it answers. Everything it
 * needs comes in through the constructor, so the tests run it over a fixture brain, a fake GitHub and a scripted model.
 */
import { sharedFacts } from "../../bots/shared.js";
import { getConfig } from "../../config.js";
import { Tools } from "../agent/tools.js";
import { initialState } from "../agent/types.js";
import type { BrainHandle } from "../project/index.js";
import type { CodeProject } from "../store.js";
import { MemoryWorklogStore } from "../work/worklogStore.js";
import { WorkLog } from "../work/worklog.js";
import type { LookTools } from "./look.js";
import type { FrontModel } from "../../front/model.js";
import type { Length } from "../../front/types.js";
import type { GatewayDeps } from "../brain/gateway.js";
import type { ModelTier } from "../brain/tiers.js";
import type { LiveFiles } from "../live/ports.js";
import type { ProjectBrain } from "../project/index.js";
import { ownProject, workspace, type ProjectDeps } from "../projects.js";
import type { CallFn } from "../work/model.js";
import type { Located } from "../work/locate.js";
import { completeMessage } from "../../front/complete.js";
import { answerCode, type ChatAnswer } from "./answer.js";
import { converse, type Conversed, type StartedJob } from "./converse.js";
import { makeWebTools } from "../webTools.js";
import { RESEARCH_PAISE } from "../../front/path.js";
import type { ResearchDepth } from "../../front/types.js";
import { handoffOf, taskFor, type Handoff } from "./handoff.js";
import { newThread, THREAD_ID, threadStore, withJob, type ChatThread, type ThreadStore } from "./threads.js";
import { drawFor, showOn } from "../../show/design.js";
import { Seen } from "../../show/links.js";
import type { CodeCopies } from "../project/copies.js";

export * from "./answer.js";
export * from "./cite.js";
export * from "./flow.js";
export * from "./handoff.js";
export * from "./question.js";
export * from "./threads.js";

export interface CodeChatDeps {
  projects: ProjectDeps;
  brain: Pick<ProjectBrain, "open">;
  call?: CallFn;
  gateway?: GatewayDeps;
  threads?: ThreadStore;
  /** The job's copy of the code, when the person has a job open on the project (grep and read with no GitHub call). Absent: GitHub reads. */
  rooms?: (userId: string, projectId: string) => Promise<Pick<LiveFiles, "read" | "grep"> | null>;
  /**
   * The project's code as the last build read it (project/copies.ts): the chat's grep searches all of it, and reads come from it. Without it
   * (or before a build has kept one) grep goes to GitHub a file at a time and stops at 60, and says so.
   */
  copies?: Pick<CodeCopies, "files">;
  /** No copy yet: make one in the background (ProjectBrain.keepCopy), for the next message. */
  fillCopy?: (userId: string, project: CodeProject) => void;
  now?: () => number;
  log?: { warn(o: object, msg: string): void };
  /** The few things the person told their bots that matter to a question (bots/shared.ts sharedFacts when not given). */
  personal?: (userId: string, about: string) => Promise<string[]>;
  /** Where a job stands, in a few lines (its state, report, checks, pull request): for a job started from the thread. */
  job?: (userId: string, jobId: string) => Promise<string | null>;
  /** Look before answering (look.ts): CODE_CHAT_LOOK when not given. */
  look?: boolean;
  /** The web tools (code/webTools.ts makeWebTools) the one loop searches and reads pages with; tests give their own. */
  web?: typeof makeWebTools;
}

/** The share of a message's money its web calls may take. */
const WEB_SHARE = 0.3;

export interface ChatRequest {
  userId: string;
  projectId: string;
  /** The person's own words. */
  question: string;
  /** The conversation this belongs to; none: asked on its own, nothing is kept. */
  threadId?: string;
  /** The earlier question this one follows, when the front door's rules saw that (a short follow-up): looked up together with it. */
  context?: string;
  /**
   * What the person's words ask of the last answer, written out by the front door ("??" after an answer: explain it again, simpler). The model
   * is asked `context` and this; the chat shows the person's own words, and the thread keeps `context` as the question.
   */
  ask?: string;
  /** The language the person wrote in, as the front door read it. */
  language?: "en" | "hinglish" | "hi" | "other";
  tier: ModelTier;
  length: Length;
  /** The decision plans a diagram. */
  diagram: boolean;
  maxPaise: number;
  /** The default branch is read. */
  signal?: AbortSignal;
  /** The answer's words as they are written, word that they are void, and what it is doing (answer.ts ChatInput). */
  onText?: (piece: string) => void;
  onReset?: () => void;
  onStep?: (stage: string) => void;
}

const UNREAD = "X0 Bot hasn't read this project yet. Start its brain first, then ask again.";

export class CodeChat {
  private readonly threads: ThreadStore;
  private readonly now: () => number;

  private readonly lookOn: boolean;

  constructor(private readonly d: CodeChatDeps) {
    this.threads = d.threads ?? threadStore();
    this.now = d.now ?? Date.now;
    this.lookOn = d.look ?? getConfig().CODE_CHAT_LOOK;
  }

  private model(userId: string, signal?: AbortSignal): FrontModel {
    return { ...(this.d.call ? { call: this.d.call } : {}), ...(this.d.gateway ? { gateway: this.d.gateway } : {}), userId, ...(signal ? { signal } : {}) };
  }

  /** The thread this turn belongs to: the one kept, or a new one with the id the app made. Null when there is no id. */
  private async threadFor(r: Pick<ChatRequest, "userId" | "projectId" | "threadId">): Promise<ChatThread | null> {
    if (!r.threadId) return null;
    const kept = await this.threads.get(r.userId, r.projectId, r.threadId).catch(() => null);
    return kept ?? newThread(r.userId, r.projectId, r.threadId, this.now());
  }

  async answer(r: ChatRequest): Promise<ChatAnswer> {
    const project = await ownProject(this.d.projects, r.userId, r.projectId);
    const brain = await this.d.brain.open(r.userId, project.id);
    const status = await brain.status();
    const thread = await this.threadFor(r);
    if (status.status === "none") {
      return {
        text: UNREAD, paise: 0, notes: ["The project has not been read."], road: "overview", reads: [], greps: [], cites: [],
        located: { targets: [], related: [], tests: [], confidence: 0, used: { expanded: false, picked: false, paise: 0 } }, thread, next: [],
      };
    }
    let ws: Awaited<ReturnType<typeof workspace>> | null = null;
    const read = async (path: string): Promise<string | null> => {
      try { ws ??= await workspace(this.d.projects, r.userId, project.id, project.defaultBranch); return (await ws.read(path)).text; } catch { return null; }
    };
    const copy = await this.copyOf(r.userId, project);
    const files = (await this.d.rooms?.(r.userId, project.id).catch(() => null)) ?? copy;
    const model = this.model(r.userId, r.signal);
    // A reaction ("??", "why?") is about the last question as it was; any other follow-up is made complete before it is looked up with
    // (front/complete.ts): "and the logout?" is searched as "where is the logout checked?".
    const lastQuestion = r.context ?? thread?.lastQuestion;
    // What the person told their bots about themselves (bots/shared.ts), read while the message is made complete.
    const [meant, about] = await Promise.all([
      r.ask && r.context ? null : completeMessage(model, {
        message: r.question, ...(lastQuestion ? { lastQuestion } : {}), ...(thread?.history.at(-1)?.a ? { lastAnswer: thread.history.at(-1)!.a } : {}),
        ...(r.context ? { followUp: true } : {}),
      }),
      (this.d.personal ?? sharedFacts)(r.userId, r.question).catch(() => [] as string[]),
    ]);
    // The latest job started from this thread, where it stands: "what did you change?" is about it.
    const lastJob = thread?.jobs?.at(-1);
    const job = lastJob && this.d.job ? await this.d.job(r.userId, lastJob.id).catch(() => null) : null;
    const out = await answerCode({
      userId: r.userId, projectId: project.id, question: r.ask && r.context ? `${r.context}\n\n${r.ask}` : r.question,
      ...(r.ask && r.context ? { shown: r.question, kept: r.context } : {}), ...(meant?.via === "model" ? { meant: meant.text } : {}),
      search: r.ask && r.context ? r.context : meant?.text ?? r.question, tier: r.tier, length: r.length,
      maxPaise: Math.max(1, r.maxPaise - (meant?.paise ?? 0)), thread, diagram: r.diagram, now: this.now(), ...(about.length ? { about } : {}), ...(job ? { job } : {}), ...(r.language ? { language: r.language } : {}),
      ...(r.onText ? { onText: r.onText } : {}), ...(r.onReset ? { onReset: r.onReset } : {}), ...(r.onStep ? { onStep: r.onStep } : {}),
    }, { brain, read, files, look: this.lookOn ? this.lookTools(r.userId, project, brain, meant?.text ?? r.question, copy, r.signal) : null }, model);
    if (meant?.paise) out.paise += meant.paise;
    if (out.thread) await this.threads.put(out.thread).catch((err) => this.d.log?.warn({ error: (err as Error)?.name }, "code chat: a thread was not kept"));
    return out;
  }

  /**
   * The one loop of a project's chat (converse.ts): the project card in front of it, the code read with tools, a job started or a question asked
   * by the model's own tool call. No router decides before it. The thread keeps the turn, the job, what was read.
   */
  async converse(r: ChatRequest & { startJob?: (task: string) => Promise<StartedJob>; change?: boolean; research?: ResearchDepth; talk?: boolean }): Promise<Conversed> {
    const project = await ownProject(this.d.projects, r.userId, r.projectId);
    const brain = await this.d.brain.open(r.userId, project.id);
    const thread = await this.threadFor(r);
    if ((await brain.status()).status === "none") return { text: UNREAD, paise: 0, next: [], notes: ["The project has not been read."], cites: [], reads: [], seen: [], steps: 0, thread };
    const lastJob = thread?.jobs?.at(-1);
    const job = lastJob && this.d.job ? await this.d.job(r.userId, lastJob.id).catch(() => null) : null;
    // The branch as it is, for show_file; the web for what the project cannot say (a provider's options, a version), with a share of the money.
    let ws: Awaited<ReturnType<typeof workspace>> | null = null;
    const read = async (path: string): Promise<string | null> => {
      try { ws ??= await workspace(this.d.projects, r.userId, project.id, project.defaultBranch); return (await ws.read(path)).text; } catch { return null; }
    };
    const web = (this.d.web ?? makeWebTools)({
      // A question for the web has its research's money; any other message a share, for a look-up or two.
      userId: r.userId, budget: { maxPaise: Math.max(1, r.research ? Math.min(r.maxPaise, RESEARCH_PAISE[r.research] + Math.floor(r.maxPaise * WEB_SHARE)) : Math.floor(r.maxPaise * WEB_SHARE)) },
      ...(this.d.call ? { call: this.d.call as never } : {}),
      ...(this.d.gateway ? { gateway: this.d.gateway } : {}), ...(r.signal ? { signal: r.signal } : {}),
    });
    // A look-up, a page, or research: several sources read and every claim cited (quick, standard or deep), what a question about the world needs.
    const webDefs = web.tools.filter((t) => t.name === "web_search" || t.name === "read_page" || t.name === "research");
    const out = await converse({
      userId: r.userId, project: { id: project.id, fullName: project.fullName }, message: r.question, ...(r.ask ? { meant: r.ask } : {}), thread, job,
      ...(r.language ? { language: r.language } : {}), length: r.length, ...(r.change ? { change: true } : {}), ...(r.research ? { research: r.research } : {}), ...(r.talk ? { talk: true } : {}),
      tier: r.tier, maxPaise: r.maxPaise, now: this.now(),
      ...(r.onText ? { onText: r.onText } : {}), ...(r.onReset ? { onReset: r.onReset } : {}), ...(r.onStep ? { onStep: r.onStep } : {}),
    }, {
      brain, look: this.lookTools(r.userId, project, brain, r.question, await this.copyOf(r.userId, project), r.signal), read, ...(r.startJob ? { startJob: r.startJob } : {}),
      ...(webDefs.length ? { web: { defs: webDefs, run: async (name: string, args: Record<string, unknown>) => String((await web.run({ id: `w${Date.now()}`, name, arguments: JSON.stringify(args) })).message.content ?? "") } } : {}),
    }, this.model(r.userId, r.signal));
    /**
     * AFTER THE WORDS, WHAT TO DRAW UNDER THEM (src/show, docs/show.md). The same step a bot's chat runs (bots/run.ts step 7) and the same
     * blocks, the open `part` included, so Xode can answer with a copiable command, a table of files, a severity instead of only words.
     * It runs after the answer is whole, so it adds no wait before the words: it comes with the chat's next read.
     *
     * Its `Seen` is EMPTY on purpose. A link or a picture must be an address this turn read, and what this turn read are file paths, not
     * addresses — so the checker drops every one and a drawing here can never build an address out of nothing.
     *
     * It never costs an answer: off (BOT_SHOW), no money left, a model that is down, or a drawing that does not hold up, and the turn is
     * the words it already was.
     */
    if (out.thread && out.text && showOn(r.userId)) {
      try {
        const shown = await drawFor({
          ...(this.d.call ? { call: this.d.call } : {}), ...(this.d.gateway ? { gateway: this.d.gateway } : {}),
          userId: r.userId, leftPaise: Math.max(0, r.maxPaise - out.paise), ...(r.signal ? { signal: r.signal } : {}),
          solid: { leftPaise: Math.max(0, r.maxPaise - out.paise) },
        }, { asked: r.question, answer: out.text, seen: new Seen() });
        const turn = out.thread.history.at(-1);
        if (shown && turn) turn.s = shown;
      } catch (err) {
        this.d.log?.warn({ error: (err as Error)?.name }, "code chat: the drawing was not made");
      }
    }
    if (out.thread) await this.threads.put(out.thread).catch((err) => this.d.log?.warn({ error: (err as Error)?.name }, "code chat: a thread was not kept"));
    return out;
  }

  /**
   * "Ok, change it": what a job made from this conversation is handed, or null when the conversation found no place in the code (then the job
   * looks for it as any job does). `task` is the job's request; `located` is where to start, and the agent does not locate again.
   */
  /**
   * The agent's tools for one answer, read-only (look.ts takes only project_map, search_code, grep, read_file, list_dir, glob and suggest_files): the
   * branch through GitHub (the workspace's own ten-minute reads), the brain for the map and the index. Nothing here can write, run or go to the web.
   */
  /** The project's kept code (copies.ts), or null, and then one is made for the next message. Never in the way of an answer. */
  private async copyOf(userId: string, project: CodeProject): Promise<LiveFiles | null> {
    if (!this.d.copies) return null;
    const files = (await this.d.copies.files(project.id).catch(() => null)) ?? null;
    if (!files) this.d.fillCopy?.(userId, project);
    return files;
  }

  private lookTools(userId: string, project: CodeProject, brain: BrainHandle, task: string, files: LiveFiles | null, signal?: AbortSignal): LookTools {
    let ws: Awaited<ReturnType<typeof workspace>> | null = null;
    const open = async () => (ws ??= await workspace(this.d.projects, userId, project.id, project.defaultBranch));
    const tools = new Tools({
      userId, projectId: project.id, state: initialState(task, this.now()), ws: { read: async (p) => (await open()).read(p), tree: async () => (await open()).tree() },
      brain, log: new WorkLog(`chat:${project.id}`, { store: new MemoryWorklogStore() }),
      runStep: async () => { throw new Error("A chat runs nothing."); },
      web: { run: async () => ({ ok: false, message: { content: "This chat does not use the web." } }) } as never,
      closedSource: project.private, now: this.now, ...(signal ? { signal } : {}), ...(files ? { files } : {}),
    });
    return { defs: tools.defs(), exec: (c) => tools.exec(c) };
  }

  /** A job was started from this thread: it is kept on it, so the next questions in the thread know what it did. */
  async noteJob(userId: string, projectId: string, threadId: string, o: { id: string; branch: string; said: string }): Promise<void> {
    if (!THREAD_ID.test(threadId)) return;
    const now = this.now();
    const t = (await this.threads.get(userId, projectId, threadId).catch(() => null)) ?? newThread(userId, projectId, threadId, now);
    await this.threads.put(withJob(t, { ...o, now })).catch(() => undefined);
  }

  async handoff(userId: string, projectId: string, threadId: string, message: string): Promise<{ task: string; located: Located; handoff: Handoff } | null> {
    const thread = await this.threads.get(userId, projectId, threadId).catch(() => null);
    const h = handoffOf(thread);
    return h ? { task: taskFor(h, message), located: h.located, handoff: h } : null;
  }

  /**
   * "Make that change" after the one loop laid out a change (converse.ts): the job's task is what was asked and the plan the chat wrote, the
   * files and lines it named in it. Null when the chat has no answer to hand over.
   */
  async planned(userId: string, projectId: string, threadId: string, message: string): Promise<string | null> {
    const thread = await this.threads.get(userId, projectId, threadId).catch(() => null);
    const last = thread?.history.at(-1);
    if (!last?.a) return null;
    return [
      `The person asked: ${last.q}`,
      `The chat looked into the code and laid out this change (its files and lines are where to start):\n${last.a.slice(0, 12_000)}`,
      `What they say now: ${message.trim()}`,
    ].join("\n\n");
  }
}
