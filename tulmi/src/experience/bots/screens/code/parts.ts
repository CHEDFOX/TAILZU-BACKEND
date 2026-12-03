/**
 * What several of the Code bot's screens share.
 */

import type { ActionSpec, ActionRef, Node, ScreenResponse, BuddyAct } from "../../../../../../shared/types/sdui.js";
import type { BrainLite } from "../../../../botsCode/brain.js";
import { start as momentStart, SENT_ATTACHMENTS, SENT_WORDS, failed, streamed, askMoment } from "../../askMoment.js";
import {
  botLook, labelled, box, icon, back, row, text, C, type BotsCtx, col, title, FACE, page, emptyState, seq, call, SCREENS, keptOffline,
  canBuddy, botBuddy, meta, grow, open,
  up,
} from "../../kit.js";
import { modeHead, pinnedHead } from "../shell/modeHead.js";
import { askFiles, insertCard, insertKey, INSERT_PATHS, ON_ASK } from "../../ask.js";
import { pasteAdd, uploadChip } from "../../media.js";
import { canPasteFiles } from "../../copy.js";

/**
 * THE TWO WAYS TO ANOTHER PROJECT, and they belong on a PROJECT'S OWN PAGE as much as on the overview.
 *
 * Somebody with one project never sees the overview: with exactly one, that project IS Xode's home (code.ts
 * loadHome). So both ways used to sit on screens they could not reach, and the second project could not be added
 * until there was a second project.
 *
 * TWO ACTIONS AND NOT ONE, because they are two different things and a single row cannot honestly do both. This
 * was one row reading "Add a project · or start one from scratch" that opened the picker — which lists the repos
 * on their GitHub and has no way to start anything. The window's own header has had them as two buttons all along.
 *
 *   Add a project      the picker: repos they already have. The same one the first project came through, and it
 *                      is built to be come back to — one already added shows as "added" and opens instead.
 *   From scratch       bots.code.new: they name a repo, X0 Bot MAKES it on their GitHub (POST /v1/code/repos/new,
 *                      a blink on GitHub to check it is them) and it is added — then the plan is written in it.
 *                      Nothing has to exist first, which is the answer for somebody who has no repo to bring.
 */
/**
 * OUT OF XODE, and back to a project's own page: the two places Back ever means, inside this bot.
 *
 * Every screen here used to POP — `navigateBack` with nothing said about where. So Back walked somebody out the
 * way they came in: project, job, project, task, overview, project… a trail the length of their visit, when what
 * they wanted was out. A screen that says where its Back goes turns that trail into a tree, and the way out of
 * the bot is never more than two taps from anywhere in it.
 */
/** A project's own page, which is the parent of every screen that is about one job, one PR or one set of rules. */
export const toProject = (id: string): ActionRef => open(SCREENS.code, { project: id });

export const addProjectRow = (): Node =>
  col([
    row([icon("plus", { size: 16, color: C.grey70 }), text("Add a project", { size: 14, color: C.grey70, lineHeight: 19 })],
      { gap: 8, borderWidth: 1.5, borderStyle: "dashed", borderColor: C.dashed, borderRadius: 18, paddingVertical: 14, paddingHorizontal: 16 },
      open(SCREENS.codeStart, { step: "pick" })),
    col([text("Or start one from scratch", { size: 13, weight: 500, lineHeight: 18 }), meta("A new repo, made from here", { size: 13 })],
      { gap: 1, paddingHorizontal: 16, paddingVertical: 4 }, open(SCREENS.newProject)),
  ], { gap: 6 });

// ===================================================================== what the routes answer (as much as is read)
export interface Project { id: string; fullName: string; defaultBranch: string; private: boolean; createdAt: number }
type JobState = "queued" | "running" | "waiting_for_compute" | "waiting_for_you" | "paused" | "done" | "failed" | "cancelled";
export interface Job {
  id: string; projectId: string; branch: string; task: string; state: JobState; waitingOn: string | null;
  spentPaise: number; budgetPaise: number; reason: string; createdAt: number; updatedAt: number; checkpoint?: { notes?: string };
}

interface Agent {
  phase: string;
  waiting?: { kind: string; question?: string; for?: string; faceId?: boolean; summary?: Record<string, unknown> };
  plan?: { risk: string; steps: Array<{ n: number; do: string; files: string[] }> };
  staged?: string[];
  commits?: string[];
  pr?: { number: number; url: string; ready: boolean };
  verify?: { ran: boolean; ok: boolean; summary: string };
  report?: { outcome: string; text: string; costPaise: number };
  notes?: string[];
}
export interface JobView { job: Job; agent?: Agent }
export interface Github {
  configured?: boolean; connected: boolean;
  installations: Array<{ id: number; account: string; manageUrl: string }>;
  oauth?: { connected: boolean; login?: string };
}

export interface PrStatus { number: number; url: string; title: string; state: string; draft: boolean; mergeable: boolean | null; reviewDecision: string | null; reviewComments: number }

// ===================================================================== small pieces
export const CODE = botLook("code");
export const MOSS = CODE.color;

export const ASIDE = "#fafafa";

export const str = (v: unknown): string => (v === undefined || v === null ? "" : String(v));
export const short = (fullName: string): string => fullName.split("/").pop() ?? fullName;

export const toast = (message: string): ActionSpec => ({ kind: "toast", message });
export const REFRESH: ActionSpec = { kind: "refresh" };
export const openUrl = (url: string): ActionSpec => ({ kind: "openUrl", url, external: true });
export const plural = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;
export const cut = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
export const firstLine = (s: string): string => s.split("\n")[0]!.trim();
export const ENDED: JobState[] = ["done", "failed", "cancelled"];

/** "09:40" in the person's own day. */
export function clock(at: number, tz: number): string {
  const d = new Date(at + tz * 60_000);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

/** "today", "yesterday", "3 days ago", "last month". */
export function ago(at: number, now: number, tz: number): string {
  const day = (t: number) => Math.floor((t + tz * 60_000) / 86_400_000);
  const d = day(now) - day(at);
  if (d <= 0) return "today";
  if (d === 1) return "yesterday";
  if (d < 7) return `${d} days ago`;
  if (d < 14) return "last week";
  if (d < 31) return `${Math.floor(d / 7)} weeks ago`;
  if (d < 62) return "last month";
  return d < 365 ? `${Math.floor(d / 30)} months ago` : "last year";
}

/** The back chevron, 44 x 44, pulled 10 to the left (STYLE.md). */
export const backButton = (to?: ActionRef): Node =>
  labelled(box([icon("back", { size: 24 })], { width: 44, height: 44, marginLeft: -10, alignItems: "center", justifyContent: "center", flexShrink: 0 }, to ? up(to) : back()), "Back");

/** A line of words and code names: "salon-booking · plan · nothing changed yet". */
export function subLine(parts: Array<string | { code: string }>, size = 12): Node {
  return row(parts.map((p) => (typeof p === "string"
    ? text(p, { size, color: C.meta, lineHeight: size + 4 })
    : text(p.code, { size: size - 0.5, mono: true, color: C.meta, lineHeight: size + 4 }))), { gap: 4, flexWrap: "wrap" });
}

/** A screen's head: back, the title and a line under it, and whatever goes on the right. */
export function head(ctx: BotsCtx, o: { title: string; sub?: Node; right?: Node[]; to?: ActionRef | false; size?: number; lines?: number }): Node {
  const desk = ctx.client === "desktop";
  const size = o.size ?? (desk ? 26 : 24);
  return row([
    ...(o.to === false ? [] : [backButton(o.to)]),
    col([title(o.title, { size, lineHeight: Math.round(size * 1.25), lines: o.lines ?? 2 }), ...(o.sub ? [o.sub] : [])], { gap: 2, flexGrow: 1, flexShrink: 1, minWidth: 0 }),
    ...(o.right ?? []),
  ], { gap: desk ? 12 : 8, alignItems: "center" });
}

/** A grey tag: "18 of 18 tests pass", "3 files". */
export const tag = (s: string, o: { mono?: boolean; white?: boolean; weight?: 400 | 500 | 600 } = {}): Node =>
  box([text(s, { size: 12, mono: o.mono, weight: o.weight, lineHeight: 16 })], {
    backgroundColor: o.white ? C.paper : C.surface, borderRadius: o.mono ? 8 : 12, paddingVertical: o.mono ? 4 : 5, paddingHorizontal: o.mono ? 8 : 10, alignSelf: "flex-start", flexShrink: 0,
  });

/** A numbered circle: a step of a list ("plain"), done (ink ring), now (filled), still to come (grey ring). */
export function numberDot(n: number | string, kind: "plain" | "done" | "now" | "todo", size = 22): Node {
  const s = { width: size, height: size, borderRadius: size / 2, alignItems: "center", justifyContent: "center", flexShrink: 0 } as Record<string, unknown>;
  if (kind === "plain") Object.assign(s, { backgroundColor: C.surface });
  if (kind === "done") Object.assign(s, { borderWidth: 1.5, borderColor: C.ink });
  if (kind === "now") Object.assign(s, { backgroundColor: C.ink });
  if (kind === "todo") Object.assign(s, { borderWidth: 1.5, borderColor: C.outline });
  return box([text(String(n), { size: kind === "plain" ? 12 : 11, weight: kind === "plain" ? 600 : 700, color: kind === "now" ? C.paper : kind === "todo" ? C.meta : C.ink, lineHeight: 14 })], s);
}

/** A text field drawn by the kit's rules (no box of its own: the caller draws the edge). */
export function field(path: string, placeholder: string, o: { onSubmit?: ActionRef; onPasteFiles?: ActionRef; multiline?: boolean; size?: number; minHeight?: number; label?: string } = {}): Node {
  const size = o.size ?? 16;
  return {
    type: "TextField", id: path, bind: { value: path },
    props: {
      placeholder, placeholderColor: C.idle, background: "transparent", borderWidth: 0, radius: 0, paddingHorizontal: 0, paddingVertical: 0,
      minHeight: o.minHeight ?? 44, color: C.ink, ...(o.multiline ? { multiline: true } : { returnKeyType: o.onSubmit ? "send" : "done" }),
      accessibilityLabel: o.label ?? placeholder,
    },
    // onPasteFiles: a picture pasted into it goes on the ask (copy.ts; PasteFiles).
    ...((o.onSubmit && !o.multiline) || o.onPasteFiles ? { on: {
      ...(o.onSubmit && !o.multiline ? { onSubmit: o.onSubmit } : {}), ...(o.onPasteFiles ? { onPasteFiles: o.onPasteFiles } : {}),
    } } : {}),
    style: {
      flexGrow: 1, flexShrink: 1, minWidth: 0, minHeight: o.minHeight ?? 44, paddingHorizontal: 0, paddingVertical: 0,
      fontFamily: FACE.regular, fontSize: size, lineHeight: Math.round(size * 1.4), color: C.ink, borderWidth: 0, backgroundColor: "transparent", outlineStyle: "none",
      ...(o.multiline ? { textAlignVertical: "top" } : {}),
    },
  };
}

/** A boxed text field (an outline, radius 22). */
export const boxedField = (path: string, placeholder: string, o: Parameters<typeof field>[2] = {}): Node =>
  row([field(path, placeholder, o)], { borderWidth: 1, borderColor: C.line, borderRadius: o.multiline ? 18 : 22, paddingHorizontal: 16, paddingVertical: o.multiline ? 10 : 0, alignItems: o.multiline ? "flex-start" : "center" });

/** A round ink button with an icon (send). */
export const roundInk = (name: "send" | "mic" | "clip", onPress: ActionRef, label: string, size = 48, light = false): Node =>
  labelled(box([icon(name, { size: 20, color: light ? C.ink : C.paper })], {
    width: size, height: size, borderRadius: size / 2, alignItems: "center", justifyContent: "center", flexShrink: 0,
    backgroundColor: light ? C.paper : C.ink, ...(light ? { borderWidth: 1, borderColor: C.outline } : {}),
  }, onPress), label);

/** The window's right-hand panel (the boards' aside, #fafafa): appended to deskPage's row, full height. */
export function withAside(resp: ScreenResponse, aside: Node[], width = 380): ScreenResponse {
  const root = resp.root!;
  root.children = [...(root.children ?? []), col(aside, {
    width, flexShrink: 0, height: "100%", borderLeftWidth: 1, borderLeftColor: C.divider, backgroundColor: ASIDE,
    paddingTop: 30, paddingHorizontal: 24, paddingBottom: 26, gap: 18, overflowY: "auto",
  })];
  return resp;
}

/**
 * The failure page: what could not be read, and the way back. `home`: it IS Xode's home (the list could not be read), which has
 * the Talk/Xode switch over it and no back arrow, like the home it stands in for (shell/modeHead.ts).
 */
export function unreachable(ctx: BotsCtx, what: string, o: { nav?: string; home?: boolean } = {}): ScreenResponse {
  return page(ctx, {
    ...(o.home ? { back: false, pinned: [pinnedHead(ctx, modeHead(ctx, "code"))] } : { back: true }), nav: o.nav ?? "code", title: "Xode",
    body: [emptyState({ pose: "think", title: `I couldn't open ${what}`, body: "It may have been removed, or X0 Bot can't reach GitHub right now.", action: { label: "Try again", onPress: REFRESH } })],
  });
}

// ===================================================================== actions

/** Start a task plan-first in a project (POST /v1/bots/code/start), then open its plan. `task` may be "$state.<path>". */
export function startTask(projectId: string, task: string, statePath?: string): ActionRef {
  // The words go up as the person's bubble and the box clears at once (askMoment.ts); the call sends them from there.
  const go = seq(
    ...momentStart({ message: task, busy: "starting", ...(statePath ? { from: statePath } : {}) }),
    call("POST", "/v1/bots/code/start", { projectId, task: SENT_WORDS }, {
      assignTo: "started",
      ok: seq({ kind: "setState", path: "starting", value: false },
        { kind: "navigate", screenId: SCREENS.codePlan, params: { id: "$state.started.job.id" } }),
      fail: failed({ busy: "starting", ...(statePath ? { from: statePath } : {}), then: toast("Couldn't start that. Try again.") }),
    }),
  );
  return statePath ? { kind: "condition", if: { falsy: statePath }, then: toast("Say what you want done first"), else: go } : go;
}

/**
 * Ask Xode (POST /v1/shell/ask, bot "code": the front door, with the answer written down for Activity as Ask's are) and
 * open the answer: a question, "what changed this week?", "explain this change". Offline (a build with an outbox), an ask about no one
 * project is kept there and goes once the connection is back (kit keptOffline).
 */
export function codeAsk(ctx: BotsCtx, message: string, o: { projectId?: string; statePath?: string; attachments?: boolean } = {}): ActionRef {
  // The files go up with the bubble and off the box the moment it is sent (askMoment.ts); a failed send puts them back.
  const files = o.attachments ? { attach: INSERT_PATHS.attach, shots: INSERT_PATHS.shots } : undefined;
  const asked: ActionSpec = {
    kind: "sequence", actions: [
      ...momentStart({ message, busy: "asking", ...(o.statePath ? { from: o.statePath } : {}), ...(files ? { files } : {}) }),
      streamed(ctx, {
        kind: "callEndpoint", method: "POST", path: "/v1/shell/ask",
        body: {
          message: SENT_WORDS, device: ctx.client, mode: "text", bot: "code", ...(o.projectId ? { projectId: o.projectId } : {}),
          // The files put on the box with the insert key (ask.ts): the door reads them before Xode answers.
          ...(files ? { attachments: SENT_ATTACHMENTS } : {}),
        },
        assignTo: "asked",
        onSuccess: seq(
          { kind: "setState", path: "asking", value: false },
          // IT MAY HAVE STARTED A JOB. Asking Xode from outside a project used to be the only thing this box
          // could do, because the roads that work need a project and nobody had named one. The front door picks
          // it from the words now (front/decide.ts), so "fix the cart rounding" comes back with a job on a branch
          // rather than an answer about it — and the person belongs on that job, not on the answer page.
          {
            kind: "condition", if: { truthy: "asked.shell.job" },
            then: { kind: "navigate", screenId: SCREENS.codeJob, params: { id: "$state.asked.shell.job" } },
            else: { kind: "navigate", screenId: SCREENS.ask, params: { message: SENT_WORDS, answer: "$state.asked.result.text", id: "$state.asked.id" } },
          },
        ),
        onError: failed({ busy: "asking", ...(o.statePath ? { from: o.statePath } : {}), ...(files ? { files } : {}), then: toast("Couldn't reach Xode. Try again.") }),
      }),
    ],
  };
  const send: ActionSpec = o.projectId ? asked : keptOffline(ctx.client, { message, bot: "code", who: "Xode", ...(o.statePath ? { clear: o.statePath } : {}) }, asked);
  return o.statePath ? { kind: "condition", if: { falsy: o.statePath }, then: toast("Type what you need first"), else: send } : send;
}

/**
 * "Tell Xode what to do…": the insert key, the field and its send button; in a project it starts a plan, elsewhere it asks
 * the bot. The key is the ask bar's own (ask.ts insertKey / insertCard): a photo, a screenshot, a file or the clipboard.
 *
 * A FILE GOES BY THE ASK DOOR. Starting a plan (POST /v1/bots/code/start) takes words only, so while a file is on the box
 * the send asks Xode about the project with the file (POST /v1/shell/ask, which reads it first and may start the job
 * itself, front/decide.ts). With nothing attached it is the plan, as it always was.
 */
export function taskBar(ctx: BotsCtx, o: { projectId?: string; placeholder?: string }): Node {
  const plain = o.projectId ? startTask(o.projectId, "$state.task", "task") : codeAsk(ctx, "$state.task", { statePath: "task" });
  const desk = ctx.client === "desktop";
  const key = insertKey(ctx, "task");
  const withFiles = codeAsk(ctx, "$state.task", { statePath: "task", attachments: true, ...(o.projectId ? { projectId: o.projectId } : {}) });
  const send: ActionRef = key.length ? { kind: "condition", if: ON_ASK, then: withFiles, else: plain } : plain;
  const bar = row([
    field("task", o.placeholder ?? "Tell Xode what to do…", {
      onSubmit: send, size: desk ? 15 : 16, label: "Tell Xode what to do",
      // A picture pasted into the box goes on the ask, as an inserted one does (copy.ts).
      ...(key.length && canPasteFiles(ctx) ? { onPasteFiles: pasteAdd({ list: INSERT_PATHS.attach, shots: INSERT_PATHS.shots, max: INSERT_PATHS.most }) } : {}),
    }),
    roundInk("send", send, "Send", desk ? 46 : 48),
  ], { gap: 10, borderWidth: 1, borderColor: C.line, borderRadius: desk ? 30 : 28, paddingVertical: 6, paddingRight: 6, paddingLeft: desk ? 20 : 18, flexGrow: 1, flexShrink: 1, minWidth: 0 });
  return col([
    askMoment(ctx, { slug: "code", color: MOSS, kind: "code", busy: o.projectId ? "starting" : "asking", line: o.projectId ? "Making a plan…" : "Asking Xode…", files: key.length > 0 }),
    ...(key.length ? [uploadChip(INSERT_PATHS.attach, { wide: true }), askFiles({ desk })] : []),
    key.length ? row([...key, bar], { gap: 10, alignItems: "flex-end" }) : bar,
    ...insertCard(ctx, "task"),
  ], { gap: 8 });
}

/** Merge a pull request the person is looking at (POST /v1/bots/code/merge), then the quiet "Shipped" moment. */
export function mergeAction(projectId: string, branch: string, jobId?: string): ActionRef {
  return seq(
    { kind: "setState", path: "merging", value: true },
    call("POST", "/v1/bots/code/merge", { projectId, branch, ...(jobId ? { jobId } : {}) }, {
      ok: seq({ kind: "setState", path: "merging", value: false }, toast("Merged."),
        jobId ? { kind: "navigate", screenId: SCREENS.done, params: { id: jobId }, replace: true } : REFRESH),
      fail: seq({ kind: "setState", path: "merging", value: false }, toast("Couldn't merge that. Open it on GitHub to see why.")),
    }),
  );
}

// ===================================================================== getting started: meet, pick, read
const STEP_NAMES = ["Meet Xode", "Pick projects", "Read your project"];

/** The window's "1 Meet Xode — 2 Pick projects — 3 Read your project". */
function enterSteps(current: number): Node {
  const parts: Node[] = [];
  STEP_NAMES.forEach((n, i) => {
    if (i) parts.push(box([], { width: 22, height: 1, backgroundColor: C.outline }));
    const k = i + 1;
    parts.push(row([
      k < current ? box([icon("check", { size: 13, weight: 2.2 })], { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: C.ink, alignItems: "center", justifyContent: "center" })
        : numberDot(k, k === current ? "now" : "todo"),
      text(n, { size: 13, weight: k === current ? 600 : 400, color: k === current ? C.ink : k < current ? C.grey70 : C.meta, lineHeight: 17 }),
    ], { gap: 7 }));
  });
  return row(parts, { gap: 10 });
}

/**
 * Xode's own tiny bot across the getting-started steps (meet, pick, read, home), where the build draws him: one
 * life, one stage, in the same place on every step (under the back chevron on the phone, under the steps line in the
 * window), so he carries on from step to step instead of starting again. What he does follows the step: meet waves
 * and juggles his 0s and 1s, pick looks over the list below, read takes in dots and lines, home settles.
 */
export function setupBuddy(ctx: BotsCtx, act: BuddyAct): Node | null {
  if (!canBuddy(ctx)) return null;
  const desk = ctx.client === "desktop";
  return botBuddy({ kind: "code", color: MOSS, life: "code.setup", state: "idle", act, height: desk ? 120 : 128, ...(desk ? { width: 300 } : {}), size: desk ? 48 : 52, label: "Xode" });
}

/** The phone's top of a getting-started step with his stage: the back chevron, then him (the same place on every step). */
export const setupTop = (top: Node, stage: Node): Node => col([top, stage], { gap: 14 });

/** While a plan is being made or Xode is asked (taskBar's `starting` / `asking`): his tiny bot thinks. */
export const CODE_BUSY = { any: [{ truthy: "starting" }, { truthy: "asking" }] };

/**
 * The window's top line on the getting-started pages: back (the step before), "Xode", the steps. `null`: no back — the last step
 * is Xode's own home, and Xode's home has no way back out (the Talk/Xode switch is how you leave it: shell/modeHead.ts).
 */
export const enterTop = (to: ActionRef | null, current: number): Node =>
  row([...(to ? [backButton(to)] : []), meta("Xode", { size: 13 }), grow(), enterSteps(current)], { gap: 6 });

export interface MeetData { gh?: Github; installUrl?: string; off?: boolean }

/** A tick box that follows a state path (not pressable itself: its row is). */
export function tickBox(path: string, size = 22): Node {
  const on = { truthy: path };
  return box([{ ...icon("check", { size: size - 6, color: C.paper, weight: 2.4 }), visibleIf: on }], {
    width: size, height: size, borderRadius: 6, borderWidth: 1.5, alignItems: "center", justifyContent: "center", flexShrink: 0,
    borderColor: { ...on, then: C.ink, else: C.outline }, backgroundColor: { ...on, then: C.ink, else: C.paper },
  });
}

// ===================================================================== the projects overview (Enter4 / DEnter4)
export interface OverviewData { projects: Project[]; jobs: Job[]; brains: Record<string, BrainLite | undefined> }
