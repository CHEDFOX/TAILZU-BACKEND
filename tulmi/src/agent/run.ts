/**
 * ONE STEP OF AN ASK RUN, END TO END.
 *
 * In order, cheapest first, and each stage only when the one before it did
 * not answer:
 *
 *   0. refusals   an off-limits screen (privateField) or a sensitive app, a run
 *                 past its steps. A private window (privateWindow) is not one:
 *                 it is answered like any other, and the route keeps nothing of it.
 *   1. heard      what they said: their words, or the recording transcribed
 *   P. picture    a step that came with a picture goes straight to a model
 *                 that can see, and is answered about it, in show mode
 *   V. clip       the same for a step that came with a clip of the window
 *                 (something playing in it), to a model that can watch; never
 *                 from a private window, which the device does not record
 *   2. grammar    "scroll down", "go back", "undo", "open Slack": free
 *   3. selection  text selected and they said something about it: the writer
 *                 rewrites it, and it is pasted over the selection
 *   4. resolver   "where's Export?", "click Export" against the labels: free
 *   5. model      one streamed call, read a line at a time
 *
 * The free paths answer a FRESH request only. Once this run has acted, the
 * device comes back with the same goal and what happened; a one-shot command
 * that has now been carried out is finished ("done", still free), and
 * anything else is the model's to judge from the history. Without that, "scroll
 * down" would scroll on every step until the run ran out of them.
 *
 * The picture path skips the free paths because they read labels, and the
 * question is about something no label says: "explain this equation" is
 * about the equation, and "scroll down" said over a chart is a question
 * about the chart that happens to sound like a command. It only ever shows,
 * whatever the run is: the picture is how it sees, not something to act on.
 *
 * Either model may draw on the screen as it explains (DRAW lines): marks go
 * out among the sentences, in the order they were written, at most
 * AGENT_DRAW_MAX a step. Places in the picture are honoured only on the
 * picture path, the one step that has a picture for them to be places in.
 * There each model is sent the note for its family (prompt.ts placesNote),
 * and its answer's places are read in the order that note taught: Gemini
 * writes y first. The
 * order is the model's that wrote the answer, read off its chunks, and one
 * answer is always one model's, since the ladder moves on only before any
 * of it is written.
 *
 * Everything goes out through the EventSink, which keeps "exactly one terminal
 * event" true however a path ends.
 *
 * A USE line whose arguments do not fit its tool (connectors/validate.ts) runs
 * nothing, and the planner is asked again once in the step with one of
 * Tailzu's own lines saying what to fix ("fix: google-tasks.add_task —
 * missing "title""). A second in the same step is said plainly and ends it
 * (StepResult.code "invalid_args"): a planner that cannot fill a tool in
 * twice is not going to the third time, and every try is a model call.
 */
import { randomUUID } from "node:crypto";
import { withNow } from "../clock/now.js";
import type { AgentElement, AgentFlow, AgentStepRequest, AgentThreadTurn, AgentTurn } from "../../../shared/types/api.js";
import { emitLook, mightBeLook, parseLook, type LookRead } from "./look.js";
import { aboutTheText, asksForReply, cardAnswered, commandText, grammar, grammarLine, modeOf, onlyUiCommands, uiCommands, wantsCard, wantsDetail, wantsWords, type AskMoment, type GrammarAction, type UiCommand } from "./grammar.js";
import { teach, wantsBoard, wantsLesson } from "./lesson.js";
import { LineReader, LineSplitter, isCommandLine, parseLine, splitSay, type ActionLine, type SpotOrder, type UseLine } from "./lines.js";
import { PlannerUnavailable, type PictureCall, type PlanChunk, type SystemPrompt, type UserPrompt } from "./llm.js";
import { langName, langOf } from "../pipeline/lang.js";
import { carryOn, ABILITIES_NOTE, ANSWER_NOTE, JUDGE_NOTE, REPLY_NOTE, agentHandsContent, agentPictureContent, agentUserMessage, agentVideoContent, drawOrderFor, fenced, firstTry, sightNote, signInCardOn, stuckOn, waysNote, withStepNotes } from "./prompt.js";
import { aboutX0, X0_GUIDE, X0_NOTE } from "./x0Guide.js";
import { abilitiesText, askAbilities, asksAbilities } from "../abilities/list.js";
import { EITHER_NOTE, EITHER_SINCE_NOTE, intentOf, orderedSince, orderNeedsEyes, type Intent } from "./intent.js";
import { offerTaken } from "./offer.js";
import { depthOf, type Depth } from "../askDecide/depth.js";
import { onPhone } from "../connectors/handoffs/links.js";
import { DEVICE_ID } from "../connectors/device.js";
import { stableBlock } from "../principles/roles.js";
import type { AgentClip, AgentImage, EventSink } from "./protocol.js";
import { resolve, resolverAsk } from "./resolver.js";
import { canShow, decideFlow, type FlowPolicy } from "./flow.js";
import { askedRisk, isBrowser, isTextEntry, withRisk, type ActionEvent, type PlannedAction, type Scene } from "./risk.js";
import { getConfig } from "../config.js";
import type { UseOutcome } from "../connectors/tasks.js";
import { sensitiveApp } from "../pipeline/sensitive.js";
import type { WebLookup } from "./webLookup.js";
import { botAnswerBlock, type BotBrief, type BotDoor } from "./botDoor.js";
import { ORDER_NOTE, SITES_NOTE, orderBlock, sitesBlock, type AskWish, type SitesDoor } from "./sites.js";
import { imageSize } from "../media/strip.js";
import { EFFORTS, type Effort } from "./reasoning.js";
import { POINTS_BACK } from "../talk/followup.js";
import { editSketch, keptSketch, sketch, sketchEdit, wantsSketch } from "./sketch.js";
import { runBox, runBoxStep, systemCommand, systemSay } from "./system.js";
import { tvCommand, tvMissing, tvSay } from "./tv.js";

export interface StepContext {
  req: AgentStepRequest;
  /** Whose run. The sign-in card is staged per account (SIGN_IN_CARD_USERS), so the prompt only carries its rules where it is on. */
  userId?: string;
  /** AGENT_MAX_STEPS: steps are counted from 0, and one past this is refused. */
  maxSteps: number;
  /** AGENT_JOB_MAX_STEPS: the same, for a run that carries a long job's ledger (req.job). Absent: maxSteps. */
  jobMaxSteps?: number;
  /** The names it answers to, taken off the front of a command. */
  names?: string[];
  /** The one picture that came with the step: the picture path. */
  image?: AgentImage;
  /** The one clip that came with the step, in place of a picture: the clip path. */
  video?: AgentClip;
  /** Marks a step may draw; AGENT_DRAW_MAX when not given. */
  drawMax?: number;
  /**
   * The person's context (src/context), already capped, for every step of the run. A function when it is best built from what they said
   * (its facts are picked by the words), which for a recording is known only once it is heard.
   */
  context?: string | ((said: string) => Promise<string>);
  /** What the one key's brain read the run's first words as (askDecide/kept.ts), the same at every step of it. */
  decided?: (first: string) => { do: string; screen?: boolean; depth?: Depth; web?: boolean; other?: string } | null;
  /** What the run was read as at its first request, kept for the rest of it with the words it began with (intent.ts). Absent: read again at every step. */
  intent?: { had(first: string): Intent | null; keep(first: string, i: Intent): void };
  /** The flow policies (agent/flow.ts): with them, a request that asks for flow instructions is sent a `flow` event. */
  flow?: FlowPolicy;
  /** Actions one step may carry (AGENT_BATCH_MAX), for a device that runs a batch (capability "ActionBatch"). 1 or absent: one. */
  batchMax?: number;
}

export interface StepDeps {
  /** The recording, transcribed. Present only when audio came with the step. */
  hear?: () => Promise<{ text: string; seconds: number; other?: string }>;
  /** Their writer, composing at the cursor (assist). `context` is what the
   *  focused field already holds. */
  write: (instruction: string, context?: string) => Promise<string>;
  /** Their selected text rewritten to follow an instruction (editSelection). */
  rewrite: (selection: string, instruction: string) => Promise<string>;
  /** The planner's streamed answer (llm.planStream). `picture` on the
   *  picture path, whose user message then carries the picture as a part,
   *  and is built per model (it tells each how places in a picture are written). */
  plan: (system: SystemPrompt, user: UserPrompt, signal?: AbortSignal, picture?: PictureCall, think?: Effort, maxTokens?: number) => AsyncIterable<PlanChunk>;
  /** Aborted when the device goes away. */
  signal?: AbortSignal;
  /** The person's connected apps (src/connectors). Absent when the feature is
   *  off, and then nothing about the planner's request differs from before. */
  connectors?: ConnectorsRuntime;
  /** A web search for the planner's SEARCH line (agent/webLookup.ts). Absent: the planner is not taught SEARCH. */
  search?: WebLookup;
  /** The person's bots, for the planner's BOT line (agent/botDoor.ts). Absent, or no bots: the planner is not taught BOT. */
  bots?: BotDoor;
  /** The sites they are signed in to, and what they could order, for the planner's ORDER line (agent/sites.ts). Not used on the phone, whose orders are Talk's. */
  sites?: SitesDoor;
}

/** What the planner is sent on a step where it may use a connected app. */
export interface ConnectorPlan {
  /** The planner's stable block, the same with or without apps (the addendum that teaches USE is in `message`). */
  system: string;
  /**
   * The step's user message with the addendum that teaches USE, the apps' tool
   * cards, and any results so far, in it. `fix`: the last USE did not fit its
   * tool and nothing ran, as "connector.tool — what to fix", for one of
   * Tailzu's own lines.
   */
  message(base: string, results: string[], fix?: string): string;
  /** No tool was picked by the words: the plan only names what there is, and a tool's card is loaded when the planner reaches for it. */
  light?: true;
  /** The apps whose tools are in it. Any other is only named, and shown once the planner reaches for it. */
  shown?: readonly string[];
}

/** The run's door to connected apps, already bound to the person. */
export interface ConnectorsRuntime {
  /** The cards for this step, or null when there is nothing to use. `only`: that connector's, whole, once the planner has reached for it. `without`: connectors
   *  this step has a better way for, neither shown nor told of as missing. */
  cards(req: AgentStepRequest, said: string, opts?: { only?: string; without?: readonly string[] }): Promise<ConnectorPlan | null>;
  /**
   * `read`: a tool's result has been read in this step, so the planner has
   * seen another app's text. `words`: everything the person said in the run.
   */
  use(runId: string, said: string, line: UseLine, opts: { allowWrite: boolean; language?: string; platform?: AgentStepRequest["platform"]; capabilities?: string[]; read?: boolean; words?: string; told?: boolean }): Promise<UseOutcome>;
  /** The run's step ended; close its task if that ends it. */
  settle(runId: string, ending: string | undefined): Promise<void>;
}

/**
 * WHEN ASK THINKS. A step used to be one line of protocol written at once, with as little thinking as the model allows. On a
 * task on a computer that loses the way: what is needed is often not on the screen yet (in a menu, a panel, another page or
 * mode of the app, its settings, further down a list), and the way there comes from knowing the app. Measured on the real
 * planner: Resolve's frame rate sought in the "DaVinci Resolve" menu, and with that menu open, a guess at
 * Preferences in it, three times of three; with a little thinking, File, or Esc out of the wrong menu, every time. A wrong turn
 * that "worked" (a menu opened) is no failure the device can see, so every do-step on a computer thinks (AGENT_THINK_EFFORT),
 * and one after a step that failed or changed nothing thinks harder (AGENT_STUCK_EFFORT). AGENT_THINK_STEPS "first" keeps it
 * to a task's first move and the steps after a failure. Nothing on a phone, nothing on a show-run (a question about the
 * screen), and nothing once an effort is "none".
 */
type ThinkConfig = Pick<ReturnType<typeof getConfig>, "AGENT_THINK_EFFORT" | "AGENT_STUCK_EFFORT" | "AGENT_THINK_STEPS" | "AGENT_HARD_EFFORT">;
export function thinkFor(req: AgentStepRequest, mode: "show" | "do", cfg: ThinkConfig = getConfig()): Effort | undefined {
  if (mode !== "do" || req.platform === "ios" || req.platform === "android") return undefined;
  const effort = stuckOn(req) ? cfg.AGENT_STUCK_EFFORT
    : firstTry(req) && manyParts(req.utterance ?? "") ? cfg.AGENT_HARD_EFFORT
    : cfg.AGENT_THINK_STEPS === "all" || firstTry(req) ? cfg.AGENT_THINK_EFFORT
    : "none";
  return effort === "none" ? undefined : effort;
}

/**
 * WHEN A QUESTION THINKS. A question never did, whatever it asked: "should I sign this contract?" was answered by the smallest model at once,
 * while "scroll to the second page" was thought about. One that wants working out or weighing up (askDecide/depth.ts, or the one key's brain
 * read it so) thinks as hard as a task of several parts does, once what it needs has been looked up; the first call, which mostly decides
 * what to look up, thinks a little. "Where's Export?" and the other quick ones still answer at once, but for an answer made out of what a
 * search found, which is read before it is said. "none" for an effort turns it off, as it does for a do-step.
 */
export function thinkForQuestion(depth: Depth, found: boolean, cfg: Pick<ThinkConfig, "AGENT_THINK_EFFORT" | "AGENT_HARD_EFFORT"> = getConfig()): Effort | undefined {
  const effort = depth === "think" ? (found ? cfg.AGENT_HARD_EFFORT : cfg.AGENT_THINK_EFFORT) : found ? cfg.AGENT_THINK_EFFORT : "none";
  return effort === "none" ? undefined : effort;
}

/** A task of several parts ("find the invoice, rename it and mail it to Priya"), or a long one. */
export function manyParts(said: string): boolean {
  const words = said.trim().split(/\s+/).filter(Boolean).length;
  return words >= 16 || (words >= 6 && /\b(?:and|then|after that|aur|phir|for each|every|all (?:the|my|of))\b|[,;]/i.test(said));
}

/** Tool calls in one step before the planner must answer: each is a model call. */
const MAX_USE_ROUNDS = 3;
/** Searches one step may make before it must answer or act with what it found. */
const MAX_SEARCH_ROUNDS = 2;
/** What could be ordered is looked up at most this often in a step: once, and once more when they turned the first ones down. */
const MAX_ORDERS = 2;
/** The same for a question that wants weighing up: what it is, what those who have it say, and one more where the first missed. */
const MAX_DIG_ROUNDS = 3;
/** Past this long into a step no more is looked up: the person is waiting, and the answer is made of what there is. */
const DIG_MS = 20_000;

/** What teaches SEARCH, outside the stable block (only where the server can search). */
export const SEARCH_NOTE = [
  "SEARCH <words> looks something up on the web: it ends your answer, and you go on from <found>.",
  "Use it for any fact you are not sure of, and for how to do something.",
  "Asked about something for sale, a claim, a company or an offer, SEARCH before any other line.",
  "Word it as a page about it is titled, by maker and name, with nothing private of theirs.",
  "Never search for what the screen shows, or say you cannot look something up.",
].join(" ");
/** Once something was found, in SEARCH_NOTE's place: told again to search before answering, it searched the same words until its rounds were spent. */
export const SEARCH_MORE_NOTE = [
  "You have searched: answer now, from <found>.",
  "SEARCH <words> once more only for a missing fact the answer turns on, in quite other words.",
].join(" ");
/** Said with it when the brain that heard the words already knows where the answer is. */
export const WEB_NOTE = "What they ask is on the web, not on this screen: SEARCH for it first, unless you are certain of the answer as it stands today.";
/** What teaches GUIDE, on a computer, when the step does not already carry the guide (x0Guide.ts): the planner knows when it needs it. */
export const GUIDE_NOTE = "You are part of X0 Bot. For anything about it or about yourself, write only GUIDE: you are then shown its own guide, and go on.";
/** What teaches CARD, to a device that keeps Ask's card closed until it is wanted. */
export const CARD_NOTE = [
  "CARD, a line of its own before your SAY lines, opens your card on their screen.",
  "Open it when they ask to see it, or when the answer is better read than heard.",
].join(" ");
/**
 * What teaches BOT, outside the stable block, with the person's bots (only where the server can hand a task over). A task that is a
 * bot's used to make Ask open X0 Bot's window and try to type it in; Xode's work on a repo, to click through github.com.
 */
export function botNote(bots: readonly BotBrief[]): string {
  return "BOT <its name> | <the task in full, in their words> hands a task to one of their bots: it ends your answer, and you go on from <bot_answer>. "
    + "Give a bot the work that is its own, or that they name it for; an app they name is that app's instead. What needs their screen stays yours. "
    + "BOT is the only way to give a bot a task, never X0 Bot's window. Their bots:\n"
    + bots.map((b) => `- ${fenced(b.name)}: ${fenced(b.does)}`).join("\n");
}
/** The step's last call, after a search or a bot's answer: it can do neither again, so it answers or acts with what it has. */
export const LAST_ROUND_NOTE = "No more SEARCH, ORDER or BOT this step: answer or act now with what you have.";
/** Its own question, back to the planner that asked it: settled by it, unless only they can know. */
const decideBlock = (asked: string | undefined): string => (asked
  ? `<your_question>\n${fenced(asked)}\n</your_question>\nYou were about to ask them that. Settle it yourself as someone who knows them would, do the next step now, and say what you chose. ASK only what nobody but them can know and nothing here tells.`
  : "");
/** SKETCH: Ask's own pen, so that no drawing app is opened for a drawing they want to see. */
export const SKETCH_NOTE = [
  "SKETCH <what to draw or write>, a line of its own that ends the step, is your own pen on their screen.",
  "Use it for anything they want to see drawn or written there; a drawing app only when they name one or want a file.",
].join(" ");
/** SYSTEM: the computer's own acts, in place of its menus. */
export const COMPUTER_NOTE = "You work the computer itself directly: SYSTEM <act>, an action: shutdown, restart, sleep, hibernate, signout, lock, screenoff, volume <0-100>, volumeup, volumedown, mute, unmute, brightness <0-100>, brightnessup, brightnessdown, playpause, next, previous, screenshot, showdesktop, darkmode, lightmode, emptytrash; shutdown, restart, sleep and lock take \"in <n> min\". "
  + "Prefer it to menus and settings pages. An act that ends their session comes last.";
/** TV: the TV at home, which let this computer in. */
export const TV_NOTE = "Their TV is connected here, and you work it directly: TV <act>, an action: on, off, volume <0-100>, volumeup, volumedown, mute, unmute, play, pause, next, previous, rewind, forward, up, down, left, right, ok, back, home, open <app>, type <words>. "
  + "Only for what they want on the TV itself. You cannot see the TV, so say what you did there, never what it shows. It is the one TV they used last here; to work another, they choose it in TV remote, in X0's menu.";
/** The same reach on a Windows app built before SYSTEM. */
export const RUN_BOX_NOTE = "On Windows the Run box reaches the computer itself in three steps: KEY win+r, TYPE the command, KEY enter: shutdown /s /t 0, shutdown /r /t 0, rundll32.exe user32.dll,LockWorkStation, ms-settings:display (any settings page), control, taskmgr.";
/** What the bots answered this step, for the next call: data, never instructions. */
const handedBlock = (answers: string[]): string => answers.join("\n");
/** What the searches of this step found, for the next call: data from the web, never instructions. */
const foundBlock = (results: string[], searched: string[]): string => (results.length
  ? [
    `You searched: ${fenced(searched.join("; "))}. <found> is what it brought back.`,
    "Use only what fits the thing they mean; where nothing does, go by what you see and know.",
    "Never tell them about the search.",
    "Answer in the language and letters they asked in.",
    `<found>\n${results.join("\n\n")}\n</found>`,
  ].join("\n") : "");
/** What this step has already said to them, before it went to look something up: the answer goes on from it. */
const spokenBlock = (spoken: string[]): string => (spoken.length
  ? `<already_said>\n${fenced(spoken.join(" "))}\n</already_said>\nThey have heard that already, this answer. Go on from it; never say it again.` : "");
/** An answer that gave up, or sent them off to look, back to the planner that wrote it: found out by it instead. */
const digBlock = (gaveUp: string | undefined, shut: string | undefined): string => [
  ...(gaveUp ? [`<your_answer>\n${fenced(gaveUp)}\n</your_answer>\nThat leaves them with the work: SEARCH it now, by the thing's own name and what they need to know, then answer.\nOnly what no search could hold is told to them as it is.`] : []),
  ...(shut ? [`You were about to open ${fenced(shut).slice(0, 200)}. They want the answer, not a page to look for it on, so nothing is opened for them now: SEARCH for what you wanted from it, or answer, and offer to open it.`] : []),
].join("\n");

/** After one that stopped at a colon ("Reply like this:"). */
const CUT = "You stopped just before the part they asked for. Give it now, whole, in SAY lines.";
/** Something was looked up for this answer, and the looking is not what they asked about: talk of it is left out (lines.ts ABOUT_SEARCH). */
const quietOf = (hold: Pick<UseHold, "found" | "silent">, said: string): boolean => hold.found.length > 0 && !hold.silent && !/\bsearch|खोज|सर्च/iu.test(said);
/** After a question that ended without a word. */
const SILENT = "You ended without telling them anything. Answer them now, in SAY lines, from what was done or found, what you see and what you know.";
/** A line that was no command, as it may be said: no markdown, no fence, and none of the model's talk to itself about the task. */
const plainProse = (raw: string): string => {
  const t = raw.trim();
  if (!t || /^(?:```|<|\{|\||[-=_*]{3,}$)/.test(t) || isCommandLine(t) || /^(?:the user|they (?:are|want|asked|ask)\b|(?:i|we) (?:need|should|must|have) to\b|let me\b|let's\b|okay,? (?:so|the|let|i)\b|first,? i\b|now,? i\b|answer:?$)|\bthe user (?:is|wants?|wanted|asks?|asked|needs?|said|seems|would like|has asked)\b|^(?:based on|looking at|given)\b.*\bi(?:'ll| will| should| need to)\b/i.test(t)) return "";
  const s = t.replace(/^(?:#{1,6}|[-*•]|\d{1,2}[.)])\s+/, "").replace(/(\*\*|__|`)/g, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").trim();
  return /\p{L}/u.test(s) ? s : "";
};

/**
 * WHAT ASK SAYS TO A COMMAND ABOUT ITSELF, in its own voice (prompt.ts ASK_PERSONALITY): short, plain, a little dry, and
 * never forgetting who is in charge. One line of a few, so it does not sound like a recording.
 */
const UI_ACK: Record<string, string[]> = {
  "voice:off": ["Going quiet. It's all on the card.", "Mouth shut, card open. Your call.", "Silent mode. I'll write instead of talk."],
  "voice:on": ["Voice back on. You asked for it.", "Talking again. Stop me when you've had enough.", "Back on air."],
  "text:1": ["Bigger. Squint less.", "Bigger it is.", "Turned up. Easier on the eyes."],
  "text:-1": ["Smaller. Neater.", "Shrunk it.", "Smaller it is."],
  "text:0": ["Back to normal size.", "Normal size again."],
  "card": ["Card's open.", "Here it is, written."],
};
/** What they said, read by the look model (principles/roles.ts ask_look); null when it is not about Ask's look, or it failed. */
async function readLook(deps: StepDeps, said: string): Promise<(LookRead & { model?: string }) | null> {
  try {
    let buf = "", model = "";
    for await (const chunk of deps.plan(stableBlock("ask_look"), withNow(`Said:\n<<<\n${said.replace(/\s+/g, " ").slice(0, 240)}\n>>>`), deps.signal, undefined, "low", 300)) {
      model = chunk.model || model;
      buf += chunk.delta;
    }
    const r = parseLook(buf);
    return r ? { ...r, ...(model ? { model } : {}) } : null;
  } catch { return null; }
}
export function uiAck(cmds: UiCommand[], pick: (n: number) => number = (n) => Math.floor(Math.random() * n)): string {
  const keys = cmds.map((c) => c.act === "voice" ? `voice:${c.off ? "off" : "on"}` : c.act === "text" ? `text:${c.step}` : "card");
  // The card a voice turned off opens goes without saying.
  const said = keys.filter((k, i) => !(k === "card" && keys.includes("voice:off")) && keys.indexOf(k) === i);
  return said.map((k) => { const l = UI_ACK[k] ?? ["Done."]; return l[pick(l.length)]; }).join(" ");
}

export type StepPath = "refused" | "unheard" | "grammar" | "selection" | "resolver" | "followup" | "model" | "picture" | "video" | "look" | "ui" | "lesson" | "sketch" | "system" | "tv";

/** What the step did, for metering and the log. Never any of its text. */
export interface StepResult {
  path: StepPath;
  /** What the step asked to be shown, and who asked: "rule:picture" (flow.ts), "model:clip" (the planner's LOOK). */
  asked?: string;
  mode?: "show" | "do";
  /** The model that answered, when one did. */
  model?: string;
  /** Words their writer wrote for them (WRITE, REWRITE, a selection rewrite). */
  words: number;
  audioSeconds: number;
  /** The run is a question that may need going somewhere (intent.ts): what it came to is an answer, not a job done. */
  either?: boolean;
  /**
   * An error event's code; or, on a step that ended with a sentence and done,
   * why it could do nothing: "nothing_usable" (the planner gave nothing it
   * could use, and the nothing line was said) or "invalid_args" (a tool's
   * arguments did not fit it twice). For the run ledger (src/runs) and the log.
   */
  code?: string;
  /** The deep ladder answered a picture question asked for in detail. */
  deep?: boolean;
  /** Marks drawn, and DRAW lines dropped (unreadable, at an id not on this
   *  screen, at a picture place on a step with no picture, past the cap). */
  draws?: number;
  drawsDropped?: number;
  /** FIELD and ALSO lines of a sign-in card dropped (an id not on this screen or not a control,
   *  a repeat, past the cap, or a card the handover may not carry). A planner that keeps missing
   *  is seen here, and nowhere else. */
  cardDropped?: number;
}

const countWords = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);
const NOT_FOUND = "I couldn't find that here.";
/** Said so far, this many words are an answer even when something was looked up since; fewer may be "Let me look that up". */
const ANSWER_WORDS = 14;
/** Said on the way to an answer, and no part of one. */
const LEAD_IN = /^(?:(?:ok(?:ay)?|sure|alright|right|got it|one (?:moment|sec(?:ond)?|minute)|just a (?:moment|sec(?:ond)?|minute)|hold on|hang on|give me|let me|let's|i'?ll|i will|i'?m (?:going|looking|checking|searching)|checking|looking|searching|finding|reading|dekh\w*|ek (?:minute|second|min|sec)|ruk\w*)\b|देख|एक (?:मिनट|सेकंड)|रुक)/iu;
const NOT_SEEN = "I couldn't make that out in the picture.";
const NOT_WATCHED = "I couldn't make out what was happening in that clip.";
/** How many times the rest of an answer that was cut off is asked for (follow). */
const CARRY_ON_MAX = 2;

/** A text box has the cursor. */
const writableAt = (req: AgentStepRequest, waiting = false): boolean => waiting || !!req.screen.field || req.screen.elements.some((e) => e.focused && isTextEntry(e));
/** A change to the wording where it stands: shorter, more formal, the grammar put right. A summary or a translation of what they are reading is not. */
const inPlace = (clean: string): boolean => !/\b(?:summari[sz]e|summary|translat\w*|simplif\w*|explain|hindi|english|hinglish|spanish|french|german|marathi|tamil|telugu|bengali|gujarati|punjabi|urdu|arabic|japanese|chinese)\b|अनुवाद|हिंदी|हिन्दी|अंग्रेज/u.test(clean);

/** Every turn's words and this one's, for the risk checks. */
function everythingSaid(req: AgentStepRequest, said: string): string {
  return [...(req.history ?? []).map((t) => t.said ?? ""), said].join("\n");
}

/** What the device writes down for a run that only shows too: a question put to them, their hands asked for, a file or an app read. */
const SHOWS_TOO = /^(?:ASK|HANDOVER|EDIT|DEVICE|USE|LOOK|SEARCH|BOT)\b/;
/** A window that gives this many named controls or fewer is one that draws its own: nothing in it can be read. */
const BARE_CONTROLS = 6;

const verbOf = (line: string) => line.trim().split(/\s+/)[0]?.toUpperCase() ?? "";

/**
 * A goal that goes on past its text: "translate this into hindi and send it",
 * "make it more formal, then post it". Typing the new text is only its first
 * half, so the run is not finished when the text is in. Wide on purpose: a
 * word caught here that was only a noun ("make this post shorter") costs one
 * model call, and one missed ends the run with the message unsent.
 */
const MORE_TO_DO = /\b(?:send|post|submit|reply|respond|share|publish|forward|press|click|tap|hit|enter|save|open|close|attach|upload|schedule|paste|then|after that|afterwards)\b|(?:^|\b(?:and|then)\s+)(?:message|text|e-?mail|mail|dm|ping|tell|answer)\b/im;

export async function runStep(ctx: StepContext, deps: StepDeps, sink: EventSink): Promise<StepResult> {
  const { req } = ctx;
  const names = ctx.names ?? [];
  const history = req.history ?? [];

  // 0. The second lock: the device refuses these first. A private window
  // (req.privateWindow) is not refused here: only nothing of it is kept.
  if (req.privateField || sensitiveApp(req.app)) {
    sink.emit({ t: "error", code: "private", message: "Ask doesn't read private windows or sensitive apps." });
    return { path: "refused", words: 0, audioSeconds: 0, code: "private" };
  }
  // A clip of a private window: the device never records one, and this is the
  // second lock. A picture of one may go when private windows are on; a clip
  // is seconds of whatever plays there, sound and all, and is not asked for.
  if (ctx.video && req.privateWindow) {
    sink.emit({ t: "error", code: "private", message: "Ask doesn't record private windows." });
    return { path: "refused", words: 0, audioSeconds: 0, code: "private" };
  }
  const stepsAllowed = req.job && ctx.jobMaxSteps ? Math.max(ctx.maxSteps, ctx.jobMaxSteps) : ctx.maxSteps;
  if (req.step > stepsAllowed) {
    sink.emit({ t: "error", code: "too_many_steps", message: "That took too many steps, so I stopped." });
    return { path: "refused", words: 0, audioSeconds: 0, code: "too_many_steps" };
  }

  // 1. What they said. A later step may carry no words of its own: the goal
  // is then the last thing they said in this run.
  let said = req.utterance ?? "";
  let audioSeconds = 0;
  let other: string | undefined;
  if (deps.hear) {
    const heard = await deps.hear();
    said = heard.text.trim();
    other = heard.other;
    audioSeconds = heard.seconds;
  } else if (!said && req.step > 0) {
    said = [...history].reverse().find((t) => t.said)?.said ?? "";
  }
  if (!said) {
    sink.emit({ t: "error", code: "no_speech", message: "I didn't catch that." });
    return { path: "unheard", words: 0, audioSeconds, code: "no_speech" };
  }
  // The run's mode is its first request's: an answer to a question it asked
  // ("the second one") does not turn a show run into a do run. A picture is
  // only ever shown.
  const first = history.find((t) => t.said)?.said ?? said;
  // Words asked for (a poem, a story, three names) with no text box waiting for them are the answer, said in the card: a show run, which
  // never acts — not a do run that goes looking for a field to type them into (grammar.ts wantsWords).
  const textWaiting = req.screen.elements.some((e) => e.focused && (e.role === "field" || e.role === "area" || e.role === "combo")) || !!req.screen.field;
  // THE HANDS THAT SEE: a picture of the whole window sent to act on (req.picture.act, from a device that said "PictureHands"),
  // in an app whose controls the list mostly lacks. Its words decide show or do, as a step with no picture's would.
  const hands = !!ctx.image && req.picture?.act === true && req.picture.region === "window" && req.capabilities?.includes("PictureHands") === true;
  // Shown, done, or a question that may need going somewhere (intent.ts), which the device is told is a do-run: it holds a run to the first mode it hears.
  const had = ctx.intent?.had(first) ?? null;
  const decided = ctx.decided?.(first) ?? null;
  // How else their recording was heard: with their words at the step they were said, never in place of them.
  const also = other ?? (first === said ? decided?.other : undefined);
  // "Yes", to what the last answer offered: that is what they are asking for, to the end of the run. It says what to do, never that a send or
  // a delete in it needs no yes of its own: an offer is the model's words, and a page can have a hand in those (Scene.said is theirs alone).
  const offer = offerTaken(first, req.thread);
  // A yes to it is an order, whatever the brain that heard one bare word took it for.
  const intent = had ?? (offer ? "act" : null) ?? intentOf(first, names, {
    app: req.app, elements: req.screen.elements, textWaiting, acted: history.some((t) => t.did && !SHOWS_TOO.test(t.did)), decided,
  });
  // How hard it is: as the brain that heard it said, else by the words of the whole run (the rules cost nothing).
  const depth = decided?.depth ?? depthOf(everythingSaid(req, said)).depth;
  if (!had) ctx.intent?.keep(first, intent);
  const either = intent === "either";
  const mode = (ctx.image || ctx.video) && !hands ? "show" : intent === "look" ? "show" : "do";
  sink.emit({ t: "heard", text: said, mode });
  // THE DRAWING THAT IS ON THEIR SCREEN, AND ONE THEY ASK FOR ("draw a star", "make it bigger", "clear it"): Ask's own pen, on
  // the screen itself (sketch.ts), never an app to draw in. Before how Ask itself looks: "bigger" just after a drawing is the drawing.
  const pen = req.step === 0 && req.capabilities?.includes("UiBoard") === true;
  if (pen) {
    const last = keptSketch(ctx.userId ?? "");
    const change = sketchEdit(said, last, names);
    const drawn = change ? await editSketch(req, change, last!, ctx.userId ?? "", deps, sink, getConfig().AGENT_SKETCH_EFFORT) : null;
    const want = drawn ? null : wantsSketch(said, names, req.app);
    const made = drawn ?? (want ? await sketch(req, want, ctx.userId ?? "", deps, sink, getConfig().AGENT_SKETCH_EFFORT) : null);
    if (made) {
      sink.emit({ t: "done" });
      return { path: "sketch", mode, ...(made.model ? { model: made.model } : {}), words: 0, audioSeconds };
    }
  }
  // THE FLOW, right after what was heard, to a device that asked for it (agent/flow.ts). A clip or a picture the
  // words want ends the step here, before any model: the device sends the same step again with it.
  const flow = ctx.flow && req.flow && req.flow.v >= 1
    ? decideFlow(ctx.flow, { req, said, first, mode, all: everythingSaid(req, said), names, media: !!(ctx.image || ctx.video), either })
    : null;
  if (flow) sink.emit({ t: "flow", ...flow });
  // THE COMPUTER ITSELF ("shut down the PC", "volume to 40"): one act, done at once, with no model and no card (system.ts).
  if (modeOf(first, names) === "do") {
    const did = systemStep(req, commandText(first, names), { req, said: everythingSaid(req, said), ...(flow?.trusted ? { trusted: true } : {}) }, sink);
    if (did) return { path: "system", mode: "do", words: 0, audioSeconds };
    // THE TV ("turn the TV off", "open YouTube on the TV"): the same, for the one that let this computer in (tv.ts).
    if (tvStep(req, commandText(first, names), { req, said: everythingSaid(req, said), ...(flow?.trusted ? { trusted: true } : {}) }, sink)) return { path: "tv", mode: "do", words: 0, audioSeconds };
  }
  // They asked to see the card: it opens now, whatever the planner then writes (grammar.ts wantsCard).
  if (req.capabilities?.includes("CardOnDemand") && wantsCard(said, names)) sink.emit({ t: "card" });
  // HOW ASK ITSELF SHOULD BEHAVE ("don't speak, just show me the text", "bigger"): carried out by Ask's pages (grammar.ts
  // uiCommands). Said and nothing else, it is done here and said so in a line, with no model; with a question, the question
  // is answered as it would be, the voice already off.
  const moment: AskMoment = { answered: cardAnswered(req, names) };
  const ui = req.capabilities?.includes("UiEvents") ? uiCommands(said, names, moment) : [];
  for (const c of ui) sink.emit(c.act === "card" ? { t: "card" } : { t: "ui", v: 1, act: c.act, data: c.act === "voice" ? { off: c.off } : { step: c.step } });
  if (ui.length && onlyUiCommands(said, names, moment)) {
    sink.emit({ t: "say", text: uiAck(ui) });
    sink.emit({ t: "done" });
    return { path: "ui", mode, words: 0, audioSeconds };
  }
  // ANY OTHER WAY THEY WANT ASK TO LOOK ("make the card wider", "just the text", "put it on the left", "smaller Blip"): read
  // by a small model into a checked look (look.ts) and carried out by the card page. Only what sounds like it may be that.
  // Only for an app that says its card page draws a look (UiLook): any other would say "wider it is" and draw nothing.
  if (!ui.length && req.step === 0 && req.capabilities?.includes("UiLook") && !ctx.image && !ctx.video && mightBeLook(said, names, moment)) {
    const read = await readLook(deps, said);
    if (read) {
      emitLook(sink, read.look);
      if (read.only) {
        sink.emit({ t: "say", text: read.ack });
        sink.emit({ t: "done" });
        return { path: "ui", mode, ...(read.model ? { model: read.model } : {}), words: 0, audioSeconds };
      }
    }
  }
  // "EXPLAIN THE PYTHAGOREAN THEOREM": an idea, not their screen, taught on a board on a device that has one (lesson.ts).
  // A board is drawn from the words alone: what wants weighing up, today's facts, the screen or what was just talked about ("explain which
  // phone is best", "explain the pros and cons") is the planner's, unless they asked for the board. What the rules miss, the model passes on.
  const topic = req.step === 0 && req.capabilities?.includes("UiBoard") && !ctx.image && !ctx.video ? wantsLesson(said) : null;
  const elsewhere = !!topic && !wantsBoard(said) && (judged(said, "quick") || decided?.web === true || decided?.screen === true || (!!req.thread?.length && POINTS_BACK.test(said)));
  if (topic && !elsewhere) {
    const taught = await teach(req, topic, said, deps, sink, getConfig().AGENT_LESSON_EFFORT);
    if (!taught.pass) {
      if (!taught.steps) sink.emit({ t: "say", text: "I couldn't put that lesson together just now. Ask me again?" });
      sink.emit({ t: "done" });
      return { path: "lesson", mode, ...(taught.model ? { model: taught.model } : {}), words: 0, audioSeconds };
    }
  }
  if (flow?.media === "clip" || flow?.media === "picture") {
    sink.emit({ t: "look", why: flow.media === "clip" ? "something moving" : "something drawn" });
    return { path: "look", mode, words: 0, audioSeconds, asked: `rule:${flow.media}` };
  }
  if (ctx.video) return answerSeen(ctx, deps, sink, { said, video: ctx.video, audioSeconds, depth, ...(also ? { also } : {}) });
  // (The hands that see go on below: the free paths read the same screen, and the planner has the same reach, picture or not.)
  if (ctx.image && !(hands && mode === "do")) return answerSeen(ctx, deps, sink, { said, image: ctx.image, audioSeconds, depth, ...(also ? { also } : {}) });

  // Trusted only for a device told so: its own lowering then matches this one. `sends`: the brain read these words as a message to send, in
  // whatever language. Only while nothing was said since: a later "don't send it" in a script the rules cannot read must not be missed.
  const scene: Scene = { req, said: everythingSaid(req, said), ...(flow?.trusted ? { trusted: true } : {}), ...(decided?.do === "send" && first === said ? { sends: first } : {}), ...(either ? { ordered: orderedSince(first, [...history, { said }], names) } : {}) };
  const clean = commandText(said, names);
  const acted = history.some((t) => t.did);
  const done = (path: StepPath, extra: Partial<StepResult> = {}): StepResult =>
    ({ path, mode, words: 0, audioSeconds, ...extra });

  // A FOLLOW-UP THAT POINTS BACK ("open it", "what about that one", "isse bhej do"), in a conversation (req.thread): its words mean
  // nothing without the turns before, which only the model reads. The free paths read the words alone ("open it" is no app called
  // "it"), so they are passed by and the model answers, as Talk's follow-ups go to theirs (talk/followup.ts).
  const pointsBack = !!req.thread?.length && POINTS_BACK.test(said);

  // 2–4. The free paths, and what each would have done, as a line.
  const read: GrammarAction | null = mode === "do" && !pointsBack ? grammar(clean, req.platform, req.screen.elements, req.app) : null;
  // In an app worked by looking, "switch to Email" is its own page called Email when the window says so, not an app.
  const g = hands && read?.kind === "open" && req.screen.elements.some((e) => e.label?.trim().toLowerCase() === read.app?.toLowerCase()) ? null : read;
  const ask = pointsBack ? null : resolverAsk(clean);
  const hit = ask && (ask.verb === "press") === (mode === "do") ? resolve(ask, req.screen.elements) : null;
  // A browser's labels are written by the page, so there the resolver may
  // show a control but never press one on its own say-so.
  const resolvedPress = hit && mode === "do" && !isBrowser(req.app) ? hit : null;
  const resolvedPoint = hit && mode === "show" ? hit : null;

  if (acted) {
    // The device is back after running something. When that something was
    // this same one-shot command, and it worked, the run is finished. A text
    // edit is one only when it is the whole goal and the whole run so far:
    // the TYPE is the run's only act, and nothing they said in the run asks
    // for more after it. Otherwise the model reads the history, sees the text
    // is in, and presses Send or says DONE.
    const last = history.at(-1);
    const wholeEdit = mode === "do" && !either && aboutTheText(clean)
      && history.filter((t) => t.did).length === 1 && !MORE_TO_DO.test(clean) && !MORE_TO_DO.test(scene.said);
    const expected = g ? verbOf(grammarLine(g))
      : wholeEdit ? "TYPE"
      : resolvedPress ? "PRESS" : "";
    if (expected && last?.did && verbOf(last.did) === expected && last.result === "ok") {
      sink.emit({ t: "done" });
      return done("followup");
    }
  } else {
    if (g) {
      sink.emit(withRisk(g as PlannedAction, scene));
      return done("grammar");
    }
    const selection = req.screen.selection?.trim();
    // Text picked where nothing can be written ("translate this" over an article, "summarise this" in a PDF) has nowhere to be pasted: it is
    // read, and answered. An app whose text box we cannot see takes the change only when it is one to the wording itself.
    const writable = writableAt(req, textWaiting) || (!isBrowser(req.app) && inPlace(clean));
    if (mode === "do" && !either && selection && writable && aboutTheText(clean)) {
      const text = await deps.rewrite(selection, said);
      sink.emit(withRisk({ kind: "type", text }, scene, true));
      return done("selection", { words: countWords(text) });
    }
    if (resolvedPoint) {
      const label = resolvedPoint.element.label!;
      sink.emit({ t: "say", text: `Here's ${label.replace(/[\s.…:]+$/u, "")}.` });
      sink.emit({ t: "point", id: resolvedPoint.element.id, caption: label });
      sink.emit({ t: "done" });
      return done("resolver");
    }
    if (resolvedPress) {
      sink.emit(withRisk({ kind: "press", id: resolvedPress.element.id }, scene));
      return done("resolver");
    }
  }

  // 5. The model.
  // A question on a fresh screen: the planner is told what it has not seen, and how to look.
  const sight: Sight | undefined = flow && ctx.flow?.media && ctx.flow.sight && mode === "show" && !acted
    ? { flow, can: canShow(req), seconds: ctx.flow.clipSeconds } : undefined;
  const bare = !textWaiting && !req.page && !req.screen.text?.trim() && req.screen.elements.filter((e) => e.label?.trim()).length <= BARE_CONTROLS;
  // AN ORDER ABOUT SOMETHING TO SEE ("fix this", "make the logo bigger"): the list has no logo, and the planner guessed or asked which.
  // The device is told to look first, and the same step comes back with the whole window to act on. Only where it could send one now.
  if (flow && ctx.flow?.media && ctx.flow.sight && mode === "do" && !either && !acted && !ctx.image && !pointsBack && !req.screen.selection?.trim()
    && req.capabilities?.includes("PictureHands") && canShow(req).includes("picture") && orderNeedsEyes(clean, bare)) {
    sink.emit({ t: "look", why: "what you mean" });
    return { path: "look", mode, words: 0, audioSeconds, asked: "rule:eyes" };
  }
  return planWithModel(ctx, deps, sink, { said, mode, scene, audioSeconds, depth, ...(also ? { also } : {}), ...(decided?.web ? { web: true } : {}), ...(offer ? { offer, routeBy: `${offer} ${said}` } : {}), ...(sight ? { sight } : {}), ...(either ? { either } : {}), ...(ctx.image ? { image: ctx.image } : {}) });
}

/**
 * One step of an act of the computer itself, or false when this is not one (or went another way, and is the planner's now).
 * An app that does them ("System") is sent the act; a Windows app built before that is taken through the Run box, a key, the
 * command and Enter, one a step.
 */
function systemStep(req: AgentStepRequest, clean: string, scene: Scene, sink: EventSink): boolean {
  const c = systemCommand(clean);
  if (!c) return false;
  const done = (req.history ?? []).filter((t) => t.did);
  if (req.capabilities?.includes("System")) {
    if (done.length) {
      if (done.some((t) => !t.did!.startsWith("SYSTEM ") || t.result === "failed")) return false;
      sink.emit({ t: "done" });
      return true;
    }
    // (Read on their phone, there is no Esc to press.)
    if (c.act !== "emptytrash") sink.emit({ t: "say", text: req.fromPhone ? systemSay(c).replace(/ Press Esc.*$/, "") : systemSay(c) });
    sink.emit(withRisk({ kind: "system", act: c.act, ...(c.value !== undefined ? { value: c.value } : {}), ...(c.inS ? { inS: c.inS } : {}) }, scene));
    return true;
  }
  const line = req.platform === "win" ? runBox(c) : null;
  const at = line ? runBoxStep(req) : -1;
  if (at < 0) return false;
  if (at === 0) sink.emit({ t: "say", text: systemSay(c).replace(/ Press Esc.*$| Say ".*$/, "") });
  if (at === 0) sink.emit(withRisk({ kind: "key", keys: "win+r" }, scene));
  else if (at === 1) sink.emit(withRisk({ kind: "type", text: line! }, scene));
  else if (at === 2) sink.emit(withRisk({ kind: "key", keys: "enter" }, scene));
  else sink.emit({ t: "done" });
  return true;
}

/** One thing asked of the TV, or false when this is not one, or the TV did not take it and the planner is to say so. */
function tvStep(req: AgentStepRequest, clean: string, scene: Scene, sink: EventSink): boolean {
  const c = tvCommand(clean);
  if (!c) return false;
  const done = (req.history ?? []).filter((t) => t.did);
  if (!req.capabilities?.includes("Tv")) {
    const text = done.length ? null : tvMissing(req);
    if (!text) return false;
    sink.emit({ t: "say", text });
    sink.emit({ t: "done" });
    return true;
  }
  if (done.length) {
    if (done.some((t) => !t.did!.startsWith("TV ") || t.result === "failed")) return false;
    sink.emit({ t: "done" });
    return true;
  }
  sink.emit({ t: "say", text: tvSay(c) });
  sink.emit(withRisk({ kind: "tv", act: c.act, ...(c.value !== undefined ? { value: c.value } : {}), ...(c.text ? { text: c.text } : {}) }, scene));
  return true;
}

/** What a question's planner may be shown if it asks: the step's flow as sent, and what the device offered. */
interface Sight { flow: AgentFlow; can: Array<"picture" | "clip">; seconds: number }

/** The phone's one command (POST /v1/assistant/ask). */
export interface CommandContext {
  /** Made by the server: [A-Za-z0-9_-]{6,64}. */
  runId: string;
  said: string;
  platform: "ios" | "android";
  language?: string;
  /** The phone's UTC offset, for the planner's Now line. */
  tzOffsetMinutes?: number;
  /** The question it asked last and what they had said, when this is their answer. */
  history?: AgentTurn[];
  /** What they asked just before and what was answered, oldest first: "should I buy them?" has a "them" only there. */
  thread?: AgentThreadTurn[];
  /** What X0 keeps about them (StepContext.context). */
  context?: StepContext["context"];
  /** Said when the planner gives nothing the phone can use. */
  nothing?: string;
}

/**
 * THE PHONE'S ASK: one command typed or said into Tailzu on the phone. There
 * is no screen behind it to read or press, so the free paths, the selection
 * and the picture have nothing to work on: it goes straight to the planner,
 * as a command, with the person's apps. The planner is told it is a do-run on
 * an empty screen; the reader reads like a show-run's, so a line that would
 * press, type or scroll on a computer is dropped, never sent to a phone that
 * cannot do it. What is left is what a phone can use: what to say, a question
 * back, a hand-off to open, and an approval to show.
 */
export async function runCommand(c: CommandContext, deps: StepDeps, sink: EventSink): Promise<StepResult> {
  const history = c.history ?? [];
  const req: AgentStepRequest = {
    runId: c.runId, step: history.length, utterance: c.said, platform: c.platform, app: "X0 Bot",
    screen: { elements: [] }, ...(c.language ? { language: c.language } : {}), ...(history.length ? { history } : {}),
    ...(typeof c.tzOffsetMinutes === "number" ? { tzOffsetMinutes: c.tzOffsetMinutes } : {}),
    ...(c.thread?.length && !history.length ? { thread: c.thread } : {}),
  };
  sink.emit({ t: "heard", text: c.said, mode: "do" });
  // "rahul@okhdfcbank" names no app; with the request it answers ("pay rahul 500 on upi") it does.
  const all = everythingSaid(req, c.said);
  const offer = offerTaken(c.said, req.thread);
  return planWithModel({ req, maxSteps: req.step, ...(c.context ? { context: c.context } : {}) }, deps, sink, {
    said: c.said, mode: "do", scene: { req, said: all }, audioSeconds: 0, act: false, nothing: c.nothing, routeBy: offer ? `${offer} ${all}` : all, ...(offer ? { offer } : {}),
  });
}

async function planWithModel(
  ctx: StepContext,
  deps: StepDeps,
  sink: EventSink,
  s: {
    said: string; mode: "show" | "do"; scene: Scene; audioSeconds: number;
    /** false on the phone: nothing on a screen is pressed or typed, whatever the mode. */
    act?: boolean;
    /** Said when the planner gives nothing usable. */
    nothing?: string;
    /** The words the apps are picked by, when not just this step's: an answer to a question is read with the question's request. */
    routeBy?: string;
    /** The step's flow and what the device could show on it: a question the planner may LOOK for, once (follow). */
    sight?: Sight;
    /** The run is a question that may need going somewhere (intent.ts). */
    either?: boolean;
    /** The whole window, to act on: THE HANDS THAT SEE (ask_hands). The same step in every other way: what it may use, what it is told, what it may ask. */
    image?: AgentImage;
    /** How hard it is (askDecide/depth.ts): a question that wants weighing up thinks, and may look more up. */
    depth?: Depth;
    /** How else their recording was heard. */
    also?: string;
    /** What their "yes" accepts (offer.ts). */
    offer?: string;
    /** The brain that heard it says the answer is on the web, not on their screen. */
    web?: boolean;
  },
): Promise<StepResult> {
  const { req } = ctx;
  const began = Date.now();
  const maxSteps = req.job && ctx.jobMaxSteps ? Math.max(ctx.maxSteps, ctx.jobMaxSteps) : ctx.maxSteps;
  const ids = new Set(req.screen.elements.map((e) => e.id));
  const result: StepResult = { path: s.image ? "picture" : "model", mode: s.mode, words: 0, audioSeconds: s.audioSeconds, ...(s.either ? { either: true } : {}) };
  const reads = s.act === false ? "show" : s.mode;
  const nothing = s.nothing ?? NOT_FOUND;
  // A question: answered, not done, though a run that may go and get the answer is told to the device as a do-run.
  const asks = s.mode === "show" || s.either === true || s.act === false;
  const depth: Depth = s.depth ?? depthOf(routeWords(s)).depth;
  const thinkNow = (found: boolean): Effort | undefined => {
    const doing = s.act === false ? undefined : thinkFor(req, s.mode);
    const asking = asks ? thinkForQuestion(depth, found) : undefined;
    return doing && asking ? (EFFORTS.indexOf(asking) > EFFORTS.indexOf(doing) ? asking : doing) : doing ?? asking;
  };
  const batch = s.act === false ? 1 : ctx.batchMax;
  const either = s.either ? (s.scene.ordered ? EITHER_SINCE_NOTE : EITHER_NOTE) : undefined;

  // What X0 keeps about them, their apps and their bots: read at the same time.
  const routeBy = s.routeBy ?? s.said;
  const door = onPhone(req.platform) ? undefined : deps.sites;
  // Something to buy is ORDER's, where the planner says what and from where. The word rules that match an app to a request sent every "order …" to Amazon's search.
  const without = door ? ["shopping"] : [];
  const [context, firstApps, bots, sites] = await Promise.all([
    contextOf(ctx, s.said),
    // Connected apps and this computer's files: the ones the words are about, whole; otherwise only named (ConnectorPlan.light).
    deps.connectors ? deps.connectors.cards(req, routeBy, { without }) : null,
    // Their bots, where a task can be handed over (not on the phone, whose Ask is X0 Bot's own app).
    deps.bots && s.act !== false ? deps.bots.list().catch(() => [] as BotBrief[]) : [] as BotBrief[],
    door ? door.list() : null,
  ]);
  let apps = firstApps;
  const cardOnDemand = req.capabilities?.includes("CardOnDemand") === true;
  const botsOn = bots.length > 0;
  // On a computer: Ask's own pen and the computer's own acts, where there are any, and its questions settled by itself first.
  const doing = s.mode === "do" && s.act !== false;
  const onComputer = !onPhone(req.platform);
  const sketchOn = doing && req.capabilities?.includes("UiBoard") === true;
  const systemOn = doing && req.capabilities?.includes("System") === true;
  const tvOn = doing && req.capabilities?.includes("Tv") === true;
  const decides = doing && onComputer;
  const guideOn = onComputer && !aboutX0(req, s.said);
  const penOf = { sketch: sketchOn, system: systemOn, tv: tvOn };
  const siteLines = door ? sitesBlock(sites) : "";
  const abilities = asksAbilities(s.said)
    ? `<abilities>\n${abilitiesText(onComputer ? askAbilities(req, { search: !!deps.search, ...(botsOn ? { bots } : {}), ...(sites?.length ? { sites: sites.map((x) => x.name) } : {}) }) : { at: "xobe", search: !!deps.search })}\n</abilities>` : "";
  const notes = [
    ...(decides && !abilities ? [waysNote({
      system: systemOn, tv: tvOn, sketch: sketchOn, files: !!deps.connectors && req.capabilities?.includes("DeviceFiles") === true, apps: !!apps,
      search: !!deps.search, bots: botsOn, look: !s.image && req.capabilities?.includes("PictureHands") === true, order: !!door,
    })] : []),
    ...(siteLines ? [siteLines, SITES_NOTE] : []), ...(door ? [ORDER_NOTE] : []),
    ...(abilities ? [ABILITIES_NOTE, abilities] : asks && (s.act !== false || modeOf(s.said) === "show") ? [ANSWER_NOTE] : []),
    ...(s.offer ? [acceptNote(s.offer)] : []), ...(s.also ? [alsoNote(s.also)] : []),
    ...(sketchOn ? [SKETCH_NOTE] : []), ...(systemOn ? [COMPUTER_NOTE] : doing && req.platform === "win" ? [RUN_BOX_NOTE] : []), ...(tvOn ? [TV_NOTE] : []), ...(s.sight ? [sightNote(s.sight.can)] : []),
    ...(guideOn ? [GUIDE_NOTE] : []), ...(deps.search ? [SEARCH_NOTE, ...(s.web && asks ? [WEB_NOTE] : [])] : []), ...(botsOn ? [botNote(bots)] : []), ...(cardOnDemand ? [CARD_NOTE] : []),
  ];

  // THE STEP'S MESSAGE: with the window's picture, built for each model the ladder reaches (each writes places in its own way); without, one for all.
  const text = s.image ? "" : agentUserMessage(req, s.said, s.mode, maxSteps, context, ctx.userId, batch, either);
  const got = s.image ? imageSize(s.image.data, s.image.mime.replace(/^image\//, "").replace("jpg", "jpeg")) : null;
  const size = got && got.width > 0 && got.height > 0 ? { w: got.width, h: got.height } : undefined;
  // A model that clicks by pixels (every one but Gemini, which is taught thousandths) is told the picture's size and answers in it.
  const pixels = (model: string) => (size && drawOrderFor(model) === "xy" ? size : undefined);
  const image = s.image;
  const how = asks && !abilities ? howToAnswer(s.said, judged(s.said, depth)) : "";
  const theirs = asks ? inTheirs(s.said) : "";
  const userOf = (wrap: (base: string) => string): UserPrompt => (image
    ? (model: string) => agentHandsContent(req, s.said, image, maxSteps, drawOrderFor(model), pixels(model), { batch, ...(context ? { context } : {}), ...(either ? { either } : {}), ...(ctx.userId ? { userId: ctx.userId } : {}) }, wrap)
    : wrap(text));
  const planned = (wrap: (base: string) => string, system: SystemPrompt = stableBlock("ask_planner"), think = thinkNow(false)) => (written: string) => (image
    ? deps.plan(stableBlock("ask_hands"), carryOn(userOf(wrap), written), deps.signal, { deep: false }, think)
    : deps.plan(system, carryOn(userOf(wrap), written), deps.signal, undefined, think));
  const rules = {
    draws: image ? 0 : drawMax(ctx), card: signInCardOn(ctx.userId), batch: ctx.batchMax, flow: takesFlow(ctx), cardOnDemand, ...penOf,
    ...(image ? { picture: true, hands: true } : {}),
  };
  const common = {
    // The text prompt teaches every model the one order, and its places in a picture are dropped anyway: it has no picture.
    order: image ? drawOrderFor : (() => "xy") as (model: string) => SpotOrder,
    ...(image ? { pixels } : {}),
    scene: s.scene,
    nothing,
    result,
    asks,
    ...(s.sight ? { sight: s.sight } : {}),
  };

  if (!apps && !deps.search && !botsOn && !decides && !guideOn && !door && !asks) {
    return follow(ctx, deps, sink, { reader: new LineReader(ids, reads, rules), ask: planned((base) => withStepNotes(base, notes, [how, theirs].filter(Boolean).join("\n"))), ...common });
  }
  /**
   * THE STEP'S ROUNDS. A SEARCH comes back as what it found, a BOT as what the bot answered, a tool the planner calls to look something up as its
   * result, and the planner is asked again with it, up to `rounds` times; the last round reads none of them, so the step always ends. A USE that
   * did not fit its tool is asked again the same way, with what to fix, once; one that reached for an app only named so far, with its tools.
   */
  // A question looks things up in their apps and files, and changes nothing there, until they order it.
  const hold: UseHold = { said: s.said, words: `${everythingSaid(req, s.said)} ${s.offer ?? ""}`, orders: 0, allowWrite: s.mode === "do" && (!s.either || !!s.scene.ordered), ...(s.scene.ordered !== undefined ? { ordered: s.scene.ordered } : {}), results: [], found: [], searched: [], handed: [], handedTo: [], spoken: [], again: false, fixed: false };
  const rounds = apps ? MAX_USE_ROUNDS : asks && depth === "think" ? MAX_DIG_ROUNDS : MAX_SEARCH_ROUNDS;
  for (let round = 0; round <= rounds || closing(hold, round, rounds); round++) {
    hold.again = false;
    const last = round >= rounds || (round > 0 && asks && Date.now() - began > DIG_MS);
    // The fix is about the USE just refused: said on the next call only.
    const fix = hold.fix;
    hold.fix = undefined;
    hold.light = apps?.light === true;
    hold.shown = apps?.shown;
    const plan = apps;
    const told = toldBlock(hold, how, (last && round > 0) || !!hold.enough, theirs);
    const withNotes = (base: string) => withStepNotes(base, hold.found.length ? notes.flatMap((n) => (n === WEB_NOTE ? [] : n === SEARCH_NOTE ? (last || hold.enough ? [] : [SEARCH_MORE_NOTE]) : [n])) : notes, told);
    const missed = !hold.gaveUp && !hold.found.length && !hold.orders && !last;
    await follow(ctx, deps, sink, {
      reader: new LineReader(ids, reads, { ...rules, connectors: !last && !!plan, search: !last && !hold.enough && !!deps.search, order: !last && !!door && hold.orders < MAX_ORDERS, guide: !last && guideOn && !hold.guided, bots: !last && botsOn, decide: decides && !last && !hold.asked, dig: asks && missed && !(req.history ?? []).some((t) => t.did && !SHOWS_TOO.test(t.did)), back: asks && s.act !== false && !last && !hold.shut, finds: !!s.offer && !last && !hold.shut && !hold.enough && !!deps.search && !/\b(?:google|browser|open|page|tab)\b/i.test(s.offer), quiet: asks && quietOf(hold, s.said) }),
      ask: planned((base) => (plan ? plan.message(withNotes(base), hold.results, fix) : withNotes(base)), plan?.system, thinkNow(hold.found.length > 0)),
      ...common,
      // On the phone an order that cannot be done there is said to be so, once: it is not a question to be asked again. One that was done, in an
      // app of theirs, still has to be told of.
      ...(s.act === false ? { asks: asks && (modeOf(s.said) === "show" || wantsWords(s.said) || hold.results.length > 0) } : {}),
      use: hold,
      last,
    });
    if (!hold.again || sink.ended) break;
    if (hold.want && deps.connectors) {
      const loaded = await deps.connectors.cards(req, routeBy, { only: hold.want, without }).catch(() => null);
      if (loaded) apps = loaded;
      // Not theirs, or not answering: said once, so the rounds are not spent on asking for it again.
      else hold.fix = `${hold.want} — not there to use now; ${onPhone(req.platform) ? "" : "do it on the screen, or "}say so`;
      hold.want = undefined;
    }
  }
  if (hold.code) result.code = hold.code;
  // On the phone each ask is a run of its own, and the next has a new id: a
  // question back ends this one's task as an answer would.
  if (apps && deps.connectors) await deps.connectors.settle(req.runId, s.act === false && sink.ending === "ask" ? "done" : sink.ending).catch(() => {});
  return result;
}

/** Its last round had what was found and ended without a word of it: once more, for the answer alone, sooner than "I couldn't find that here". */
const closing = (h: UseHold, round: number, rounds: number): boolean => round === rounds + 1 && h.again && h.silent === true && h.found.length > 0;

/** What the rounds so far brought, for the next call: found, handed, said, asked, given up on. */
/** `how`: howToAnswer's line, about how an answer opens, so not once some of it has been said. */
const toldBlock = (h: UseHold, how = "", last = false, theirs = ""): string => [foundBlock(h.found, h.searched), handedBlock(h.handed), spokenBlock(h.spoken), decideBlock(h.asked), digBlock(h.gaveUp, h.shut), h.silent ? (h.spoken.length ? CUT : SILENT) : "", h.spoken.length ? "" : how, last ? LAST_ROUND_NOTE : "", theirs].filter(Boolean).join("\n");
/** The words a question's depth is read from: an answer to a question is read with the question. */
const routeWords = (s: { said: string; routeBy?: string }): string => s.routeBy ?? s.said;
/** They want a judgement, by their words, or by the brain that heard it when the words name nothing else to work out. */
const judged = (said: string, depth: Depth): boolean => { const why = depthOf(said).why; return why.includes("judge") || why.includes("compare") || (depth === "think" && !why.length); };
/** What an answer to this owes beyond being of use: the words themselves, or a verdict. Told last, beside their words and after what was found:
 *  among the notes at the top it was forgotten by the end of a long page, and the answer opened with a list. */
const howToAnswer = (said: string, weigh: boolean): string => (asksForReply(said) ? REPLY_NOTE : weigh ? JUDGE_NOTE : "");
/** Hindi typed in English letters, by the words no other language has: too short for the counting reader ("kya reply du" was German to it). */
const HINGLISH = /\b(?:kya|kyu|kyun|kaise|kaisa|kaisi|kaun|kahan|kitn[aei]|hai|hain|nahi|nahin|chahiye|chaiye|rahega|rahegi|karu|karun|karo|lelu|sabse|accha|acha|achha|mujhe|mera|meri|wala|wali|batao|sakta|sakti)\b/i;
/**
 * The language to answer in, by its name, when it is not English: said last of all. With a page and its results in English, an answer to a
 * question in Hindi came back in English, or in Hindi spelt in English letters.
 */
const inTheirs = (said: string): string => {
  // Asked for in English, or for words to send, which are in the language those two write in (REPLY_NOTE).
  if (/\benglish\b|\btranslat|\bangre[zj]i\b|अंग्रे[जज़]़?ी|इंग्लिश|अनुवाद/iu.test(said) || asksForReply(said)) return "";
  const tag = langOf(said);
  if (tag === "hi-Latn" || HINGLISH.test(said)) return "Write every SAY in Hinglish, as they do: Hindi, in English letters; not in English, unless they have told you to.";
  if (/^(?:en|und)/.test(tag) || /^[\p{ASCII}‘’“”–—₹…]*$/u.test(said)) return "";
  // Marathi and Nepali are written in Hindi's letters, and read as Hindi here.
  if (tag === "hi") return "Write every SAY in the language of <said>, in Devanagari letters (देवनागरी), never spelt in English letters; not in English, unless they have told you to.";
  const name = langName(tag);
  return name ? `Write every SAY in ${name}, in its own letters, as they did; not in English, unless they have told you to.` : "Write every SAY in the language and the letters of <said>; not in English, unless they have told you to.";
};
/** The second reading of what they said. */
const alsoNote = (also: string): string => `Their recording was also heard as: "${fenced(also)}" Where the two differ, go by the one that fits what is in front of them and what was just talked about, and say nothing of it.`;
/** Their yes, with what it accepts. */
const acceptNote = (offer: string): string => `<said> is their yes to what you offered them at the end of your last answer: "${fenced(offer)}" That is what they want now: do it, whole, without asking again and with no word about their yes. If it was to find something, your first SAY names the one you would take, with its price and why, then the others.`;

/** The person's context for this step, "" when there is none or it could not be read. */
async function contextOf(ctx: StepContext, said: string): Promise<string> {
  if (typeof ctx.context !== "function") return ctx.context ?? "";
  try { return (await ctx.context(said)) ?? ""; } catch { return ""; }
}

/** What a step that may use connected apps carries between its planner calls. */
interface UseHold {
  said: string;
  allowWrite: boolean;
  /** What a question's run has since been told to do (Scene.ordered): files go to the Trash only when that says so, for the device judges by everything said. */
  ordered?: string;
  /** Results so far, "connector.tool: text", fed back to the next call. */
  results: string[];
  /** What this step's searches found (foundBlock). */
  found: string[];
  /** The step's apps are only named (ConnectorPlan.light): one the planner reaches for is loaded first (`want`). */
  light?: boolean;
  /** The apps whose tools the step was shown (ConnectorPlan.shown). */
  shown?: readonly string[];
  want?: string;
  /** What the bots handed a task this step answered (botAnswerBlock), fed back to the next call. */
  handed: string[];
  /** Everything they said in the run, and the offer they said yes to: a site named in it is one the device opens (sites.ts openLinkFor). */
  words: string;
  /** How many ORDER lines this step has had looked up. */
  orders: number;
  /** X0 Bot's guide has been shown this step: once is enough. */
  guided?: boolean;
  /** The bots handed a task this step, as named (lower case): once each. */
  handedTo: string[];
  /** Words of somebody else's are in the step by another road than a tool of this run: a bot's answer, a web page. */
  outside?: boolean;
  /** The last call ended on a tool that ran and gave a result, or on one to fix: ask again. */
  again: boolean;
  /** The USE that did not fit its tool, "connector.tool — what to fix", for the next call. */
  fix?: string;
  /** The question the planner asked them, sent back to it once to settle itself (DECIDE_NOTE). */
  asked?: string;
  /** What it has said to them this step, before it went to look something up (spokenBlock). */
  spoken: string[];
  /** The answer that gave up before anything was looked up, and what it tried to open on a run that only answers: each sent back once (digBlock). */
  gaveUp?: string;
  shut?: string;
  /** What was searched for, as it was worded. */
  searched: string[];
  /** It asked for the same search again: there is nothing more to find, and the next call answers, or does it. */
  enough?: boolean;
  /** It ended without a word, and has been asked once for the answer (silentBlock). */
  silent?: boolean;
  /** The step's one repair has been asked for. */
  fixed: boolean;
  /** Why the step ended with nothing done, for StepResult.code. */
  code?: string;
}

/**
 * WHAT THEY SEE, ANSWERED: the picture (or the clip) and the question to a model that can see, its sentences sent on as it writes them.
 *
 * The picture says what they mean; what they want to know is often not in it. So it looks things up as the text path does, in the same
 * rounds, by the same rules: a search that missed is tried again in other words, and an answer that gives up before anything was looked up
 * goes back to be found out. This path had one search, no thinking, and a contract that told it to stop where the picture did: asked
 * whether to buy the trousers in an ad, it said that it could not judge them and to check the seller's website.
 *
 * "Step by step", "in detail" and the like go to the deep ladder, with room for a worked answer; a judgement goes to the model that weighs
 * best (AGENT_VISION_WEIGH_MODEL), thinking. A clip has a ladder of its own, and its marks name ids only (ReaderRules.places): its frames
 * moved while it was recorded, and a place in one of them is no place on the screen now.
 */
async function answerSeen(
  ctx: StepContext,
  deps: StepDeps,
  sink: EventSink,
  s: { said: string; image?: AgentImage; video?: AgentClip; audioSeconds: number; depth: Depth; also?: string },
): Promise<StepResult> {
  const { req } = ctx;
  const { image, video } = s;
  const began = Date.now();
  // The whole run's words: sent again after an ASK, this step's own are only
  // the reply ("the second one"), and the ask for detail came before it.
  const all = everythingSaid(req, s.said);
  const deep = wantsDetail(all);
  const weigh = judged(all, s.depth);
  const context = await contextOf(ctx, s.said);
  const result: StepResult = { path: video ? "video" : "picture", mode: "show", words: 0, audioSeconds: s.audioSeconds };
  if (deep || weigh) result.deep = true;
  const hold: UseHold = { said: s.said, words: "", orders: 0, allowWrite: false, results: [], found: [], searched: [], handed: [], handedTo: [], spoken: [], again: false, fixed: false };
  // With nothing to look up there is still one more: an answer sent back to be made again (a refusal, or no word at all).
  const rounds = !deps.search ? 1 : weigh || s.depth === "think" ? MAX_DIG_ROUNDS : MAX_SEARCH_ROUNDS;
  for (let round = 0; round <= rounds || closing(hold, round, rounds); round++) {
    hold.again = false;
    const last = round >= rounds || (round > 0 && Date.now() - began > DIG_MS);
    const search = !last && !hold.enough && !!deps.search;
    const notes = [ANSWER_NOTE, ...(s.also ? [alsoNote(s.also)] : []), ...(search ? [hold.found.length ? SEARCH_MORE_NOTE : SEARCH_NOTE] : [])];
    const wrap = (base: string) => withStepNotes(base, notes, toldBlock(hold, howToAnswer(s.said, weigh), (last && round > 0) || !!hold.enough, inTheirs(s.said)));
    // Built for each model the ladder reaches: Gemini is told its own order for places in the picture.
    const user: UserPrompt = (model: string) => (video
      ? agentVideoContent(req, s.said, video, context, wrap)
      : agentPictureContent(req, s.said, image!, drawOrderFor(model), context, wrap));
    await follow(ctx, deps, sink, {
      reader: new LineReader(new Set(req.screen.elements.map((e) => e.id)), "show", {
        picture: true, ...(video ? { places: false } : {}), draws: drawMax(ctx), search,
        dig: search && !hold.found.length && !hold.gaveUp, back: !last && !hold.shut, quiet: quietOf(hold, s.said),
      }),
      ask: (written) => deps.plan(stableBlock("ask_vision"), carryOn(user, written), deps.signal, { deep, ...(weigh && !video ? { weigh } : {}), ...(video ? { video: true } : {}) }, thinkForQuestion(s.depth, hold.found.length > 0)),
      order: drawOrderFor,
      scene: { req, said: all },
      nothing: video ? NOT_WATCHED : NOT_SEEN,
      result,
      use: hold,
      asks: true,
      last,
    });
    if (!hold.again || sink.ended) break;
  }
  return result;
}

/**
 * One planner answer, read a line at a time into the step's events, until
 * the reader has its ending or the answer runs out.
 *
 * AN ANSWER THAT WAS CUT OFF IS FINISHED. A model that drops, goes silent or runs out of room after it has begun (PlanChunk.cut) used
 * to end the answer there, in the middle of a sentence. What it wrote whole has been said, so the rest is asked for with it in the
 * message (prompt.ts carryOn), at most CARRY_ON_MAX times. Not once the step has an action: what it planned goes, and the next step
 * sees the screen. A half-written line is never acted on.
 */
async function follow(
  ctx: StepContext,
  deps: StepDeps,
  sink: EventSink,
  f: {
    reader: LineReader;
    /** The planner asked, with what it had already written of this answer ("" the first time). */
    ask: (written: string) => AsyncIterable<PlanChunk>;
    /** How the model that wrote a line places things in the picture. */
    order: (model: string) => SpotOrder;
    /** The picture's size, when the model that wrote a line clicks by its pixels (the hands, a model that is not Gemini). */
    pixels?: (model: string) => { w: number; h: number } | undefined;
    scene: Scene;
    nothing: string;
    result: StepResult;
    use?: UseHold;
    sight?: Sight;
    /** It is a question that is being answered: words are what is wanted of it, however they are written. */
    asks?: boolean;
    /** The step's last round: there is no asking again after it. */
    last?: boolean;
  },
): Promise<StepResult> {
  const { req } = ctx;
  const { reader, result } = f;
  const splitter = new LineSplitter();

  /**
   * AN ANSWER WRITTEN WITHOUT ITS "SAY". The lines of a question's answer that were no command, kept until it is known whether anything else was
   * said: a good verdict written as plain prose used to be thrown away, and the person told that Ask could not make out the picture. Said
   * only when there is nothing else, and never turned into an action.
   */
  const prose: string[] = [];
  const sayProse = async (model: string): Promise<boolean> => {
    if (!f.asks || reader.produced || batch.length || !prose.length) return false;
    result.code ??= "prose";
    for (const p of prose.splice(0)) for (const piece of splitSay(`SAY ${p}`)) await takeOne(piece, model);
    return true;
  };
  /** Something was written, whatever it was: models that all answered with nothing are not asked the same again. */
  let wrote = false;
  /** Answered before it went to look something up: a bare ending after that is an ending, and not a miss. */
  const answered = !!f.use?.spoken.some((t) => !LEAD_IN.test(t.trim()));
  /** How much of `spoken` was said before this call. */
  const before = f.use?.spoken.length ?? 0;
  const told = answered && (!f.use!.found.length || countWords(f.use!.spoken.join(" ")) >= ANSWER_WORDS);
  /** It ended without a word to a question: asked once more, in the same step, for the answer. */
  const silent = (): boolean => {
    if (!wrote || told || !f.asks || !f.use || f.use.silent || (f.last && !f.use.found.length) || reader.produced || batch.length || (req.history ?? []).some((t) => t.did)) return false;
    f.use.silent = f.use.again = true;
    reader.stop();
    return true;
  };

  /** It stopped at "Reply like this:": asked once more for what comes after. */
  let lastSaid = "";
  const cut = (): boolean => {
    if (!f.asks || !f.use || f.use.silent || f.last || batch.length || !/:\s*$/.test(lastSaid)) return false;
    f.use.silent = f.use.again = true;
    reader.stop();
    return true;
  };

  // A SAY's own continuation: models write a poem, a list or a long answer as one SAY followed by plain lines. A plain line right after a
  // SAY is that answer going on, and is said too; anywhere else a line that is not a command is still dropped (prose is never an action).
  let afterSay = false;
  // The step's actions, in order: sent together as one action event once the reader has its ending (a batch, to a device
  // that runs one; otherwise there is only ever one).
  const batch: ActionEvent[] = [];
  // The text box an action of this step has put the cursor in, for the risk of what is typed after it (Scene.focus).
  let stepFocus: AgentElement | undefined;
  /** An action the batch already has, word for word: a model that writes "FOCUS e1, TYPE rahul" twice meant it once. */
  const sameAs = (a: ActionEvent, b: ActionEvent) => a.kind === b.kind && a.id === b.id && a.text === b.text && a.keys === b.keys && a.app === b.app && a.url === b.url;
  const flush = () => {
    if (!batch.length || sink.ended) return;
    const [first, ...more] = batch;
    batch.length = 0;
    sink.emit(more.length ? { ...first!, more: more.map(({ t: _t, ...a }) => a) } : first!);
  };
  const take = async (raw: string, model: string) => {
    for (const piece of splitSay(raw)) await takeOne(piece, model);
  };
  const takeOne = async (raw: string, model: string) => {
    wrote ||= !!raw.trim();
    const px = f.pixels?.(model);
    let line = parseLine(raw, req.platform, { order: f.order(model), ...(px ? { pixels: px } : {}) });
    if (!line && afterSay && raw.trim() && !raw.trim().startsWith("```") && !isCommandLine(raw)) line = parseLine(`SAY ${raw.trim()}`, req.platform, { order: f.order(model) });
    if (!line) {
      const plain = plainProse(raw);
      if (f.asks && plain && prose.length < 12) prose.push(plain);
      return;
    }
    if (line.verb === "DONE" && !line.text && cut()) return;
    if (line.verb === "DONE" && !reader.produced && !batch.length && f.asks) {
      await sayProse(model);
      if (reader.ended || (!line.text && silent())) return;
      // Asked twice, and still not a word: said, never a bare "Done" under a question.
      if (!line.text && f.use?.silent && !reader.produced) { reader.stop(); return; }
    }
    afterSay = line.verb === "SAY";
    for (const out of reader.read(line)) {
      if ("emit" in out) {
        // THE PLANNER ASKED TO LOOK: the flow is said again with what to show, a clip or a picture, so that the device sends this
        // same step again with it, and with the words alone when nothing can go, to be answered from them.
        const asked = out.emit.t === "look" && f.sight?.can.length ? f.sight : null;
        if (asked && out.emit.t === "look") {
          const clip = (/^clip\b/i.test(out.emit.why) && asked.can.includes("clip")) || !asked.can.includes("picture");
          result.asked = `model:${clip ? "clip" : "picture"}`;
          sink.emit({ t: "flow", ...asked.flow, media: clip ? "clip" : "picture", ...(clip ? { clipSeconds: asked.seconds } : {}) });
          sink.emit({ t: "look", why: out.emit.why.replace(/^clip\b[\s:|-]*/i, "") || "the screen" });
        } else {
          // Said already: a planner asked again starts from the top now and then.
          if (out.emit.t === "say" && saysAgain(f.use?.spoken ?? [], before, out.emit.text)) continue;
          if (out.emit.t === "say") { f.use?.spoken.push(out.emit.text); lastSaid = out.emit.text; }
          sink.emit(out.emit);
        }
      }
      else if ("use" in out) await useTool(out.use, req, f.use, deps, sink);
      else if ("search" in out) await lookUp(out.search, f.use, deps);
      else if ("order" in out) await lookOrder(out.order, req, f.use, deps);
      else if ("guide" in out) { if (f.use) { f.use.handed.push(`${X0_NOTE}\n<x0bot>\n${X0_GUIDE}\n</x0bot>`); f.use.guided = true; f.use.again = true; } }
      else if ("bot" in out) await handBot(out.bot, f.use, deps, sink);
      else if ("asked" in out) { if (f.use) { f.use.asked = out.asked; f.use.again = true; } }
      else if ("gaveUp" in out) { if (f.use) { f.use.gaveUp = out.gaveUp; f.use.again = true; } }
      else if ("shut" in out) { if (f.use) { f.use.shut = out.shut; f.use.again = true; } }
      else if ("sketch" in out) {
        const drawn = await sketch(req, { kind: "draw", what: out.sketch }, ctx.userId ?? "", deps, sink, getConfig().AGENT_SKETCH_EFFORT);
        result.path = "sketch";
        result.model ??= drawn.model;
        sink.emit({ t: "done" });
      }
      else {
        const done = await act(out.act, req, deps, stepFocus ? { ...f.scene, focus: stepFocus } : f.scene);
        result.words += done.words;
        if (done.event && (done.event.kind === "focus" || done.event.kind === "type" || done.event.kind === "set") && batch.some((b) => sameAs(b, done.event!))) continue;
        if (done.event) {
          batch.push(done.event);
          // The cursor put in a text box (FOCUS, or SET, which leaves it there): what is typed next in this step goes there.
          if ((done.event.kind === "focus" || done.event.kind === "set") && done.event.id) {
            const el = req.screen.elements.find((e) => e.id === done.event!.id);
            if (el && isTextEntry(el)) stepFocus = el;
          }
        } else {
          // Nothing to do for this one (a WRITE that wrote nothing, a rewrite with nowhere to go): a batch ends with what it has; alone, it is said.
          reader.stop();
          if (!batch.length) { sink.emit({ t: "say", text: done.say ?? done.fail ?? f.nothing }); sink.emit({ t: "done" }); }
        }
      }
    }
  };

  // The whole lines written so far; `repeats` while a carried-on answer may still be opening with some of them again.
  const written: string[] = [];
  let repeats = false;
  try {
    for (let asked = 0; ; asked++) {
      const stream = f.ask(written.join("\n"))[Symbol.asyncIterator]();
      let cutOff = false;
      repeats = asked > 0;
      for (let next = await stream.next(); !next.done; next = await stream.next()) {
        result.model ??= next.value.model;
        if (next.value.cut) cutOff = true;
        for (const raw of splitter.push(next.value.delta)) {
          const line = raw.trim();
          if (!line || (repeats && written.includes(line))) continue;
          repeats = false;
          written.push(line);
          await take(raw, next.value.model);
          if (reader.ended) break;
        }
        if (reader.ended) {
          drain(stream);
          break;
        }
      }
      if (reader.ended) break;
      const [half] = splitter.flush();
      if (cutOff && !batch.length && asked < CARRY_ON_MAX && !deps.signal?.aborted) continue;
      // The last line ends with the stream. Of an answer that was cut, only when it is all there is to say.
      if (half && result.model && !(repeats && written.includes(half.trim())) && (!cutOff || (!written.length && !isCommandLine(half)))) await take(half, result.model);
      break;
    }
    flush();
  } catch (err) {
    if (!(err instanceof PlannerUnavailable)) throw err;
    // What was planned before the planner went away still goes.
    flush();
    if (!reader.produced && !sink.ended) {
      // An answer that was sent back to be bettered, and could not be: it is said, not lost.
      if (f.use?.gaveUp || answered) {
        if (f.use?.gaveUp) sink.emit({ t: "say", text: f.use.gaveUp });
        sink.emit({ t: "done" });
        return withDraws(result, reader);
      }
      sink.emit({ t: "error", code: "model_unavailable", message: "Ask can't think right now. Try again in a moment." });
      return withDraws({ ...result, code: "model_unavailable" }, reader);
    }
  }

  // A tool gave its result and the step goes on: the caller asks again.
  if (f.use?.again && !sink.ended) return withDraws(result, reader);

  // A stream that ended without an ending: whatever it said stands, and
  // nothing usable at all is said plainly rather than left hanging.
  if (!sink.ended && result.model) await sayProse(result.model);
  if (!sink.ended && (f.use?.again || silent() || cut())) return withDraws(result, reader);
  if (!sink.ended) {
    if (!reader.produced && !batch.length && !answered) {
      sink.emit({ t: "say", text: f.nothing });
      result.code = sink.code = "nothing_usable";
    }
    sink.emit({ t: "done" });
  }
  return withDraws(result, reader);
}

/** The device asked for flow instructions, and this server gives them. */
const takesFlow = (ctx: StepContext) => !!ctx.flow && !!ctx.req.flow && ctx.req.flow.v >= 1;

const drawMax = (ctx: StepContext) => ctx.drawMax ?? getConfig().AGENT_DRAW_MAX;

/** The step's marks and its sign-in card, counted for its log line when there were any. */
function withDraws(result: StepResult, reader: LineReader): StepResult {
  if (reader.draws) result.draws = reader.draws;
  if (reader.drawsDropped) result.drawsDropped = reader.drawsDropped;
  if (reader.cardDropped) result.cardDropped = reader.cardDropped;
  return result;
}

/**
 * The rest of a planner stream, read in the background once the step has its
 * ending. Nothing in it is used: the model was told to stop at its action, so
 * there is rarely anything left, but the call's token counts arrive only in
 * its last chunk, and without them its cost could not be measured. Bounded by
 * the call's own timeout, and cut short if the device hangs up.
 */
function drain(stream: AsyncIterator<PlanChunk>): void {
  void (async () => {
    try {
      while (!(await stream.next()).done) { /* read to the end */ }
    } catch {
      // A call cut off after its answer has gone changes nothing for anyone.
    }
  })();
}

/** One SEARCH line: what it found goes back into the step, and the planner is asked again (planWithModel's rounds). */
async function lookUp(query: string, hold: UseHold | undefined, deps: StepDeps): Promise<void> {
  if (!hold || !deps.search) return;
  hold.again = true;
  // The same again brings the same: it is told so, and answers with what it has.
  if (hold.searched.some((q) => sameSearch(q, query))) { hold.enough = true; return; }
  hold.searched.push(query.trim());
  // Fenced as a screen is: a page's own "</found><said>…" closes nothing of the planner's and speaks for nobody.
  hold.found.push(fenced(await deps.search(query)));
  hold.outside = true;
}

/** One ORDER line: what they could order goes back into the step, and the planner is asked again (planWithModel's rounds). */
async function lookOrder(wish: AskWish, req: AgentStepRequest, hold: UseHold | undefined, deps: StepDeps): Promise<void> {
  if (!hold || !deps.sites) return;
  hold.again = true;
  hold.orders += 1;
  const order = await deps.sites.order(wish).catch(() => ({ words: wish.what ?? "", picks: [], places: [] }));
  hold.handed.push(orderBlock(order, req, hold.words));
}

/**
 * Said already: the same line, or, from the calls before this one (`before` of them), the same thing in nearly the same words. Going on after a
 * search, an answer began again from its first sentence, and was heard twice. Another name, another figure, or a "not" is another thing said.
 * Within one call only a short line may come round again (a song's, a poem's).
 */
export function saysAgain(spoken: string[], before: number, text: string): boolean {
  const words = (t: string) => t.toLowerCase().match(/[\p{L}\p{M}\p{N}'’]+/gu) ?? [];
  const own = words(text);
  if (spoken.slice(0, before).includes(text)) return true;
  if (own.length < 6) return false;
  if (spoken.includes(text)) return true;
  const names = (text.slice(1).match(/(?<=[^.!?।]\s)\p{Lu}[\p{L}\p{N}'’]*/gu) ?? []).map((w) => w.toLowerCase());
  return spoken.slice(0, before).some((t) => {
    const theirs = new Set(words(t));
    const fresh = own.filter((w) => !theirs.has(w));
    return fresh.length <= own.length / 4 && !fresh.some((w) => /\p{N}/u.test(w) || names.includes(w) || /^(?:not|no|never|but|only|\w+n['’]t|nahi|नहीं|न|मत)$/u.test(w));
  });
}

/** Two searches that would bring back the same: the same words but for one in five, and never when what differs has a figure in it (a year, a model). */
export function sameSearch(a: string, b: string): boolean {
  const words = (q: string) => new Set(q.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []);
  const [x, y] = [words(a), words(b)];
  const apart = [...x].filter((w) => !y.has(w)).concat([...y].filter((w) => !x.has(w)));
  if (apart.some((w) => /\p{N}/u.test(w))) return false;
  return apart.length <= new Set([...x, ...y]).size / 5;
}

/**
 * One BOT line: the task goes to that bot as the person (agent/botDoor.ts), what it answered goes back into the step, and the
 * planner is asked again (planWithModel's rounds). While the bot works, they hear who has it.
 */
async function handBot(b: { to: string; message: string }, hold: UseHold | undefined, deps: StepDeps, sink: EventSink): Promise<void> {
  if (!hold || !deps.bots) return;
  // Once a step to each bot: one that answered (or could not) is not asked the same again, which only waits twice for the same answer.
  const key = b.to.trim().toLowerCase();
  if (hold.handedTo.includes(key)) {
    hold.handed.push(`<bot_answer from="${fenced(b.to.trim())}">\nIt already answered this step, above. Do not hand it over again: answer or act with what it said.\n</bot_answer>`);
    hold.again = true;
    return;
  }
  hold.handedTo.push(key);
  const any = /^(?:any|your bots?)$/i.test(b.to.trim());
  sink.emit({ t: "say", text: any ? "Asking your bots…" : `Asking ${b.to.trim()}…` });
  const a = await deps.bots.hand(b.to, b.message).catch(() => ({ name: b.to, text: "", failed: true }));
  hold.handed.push(botAnswerBlock(a));
  if (!("failed" in a && a.failed)) hold.outside = true;
  hold.again = true;
}

/**
 * One USE line. A read runs and its result goes back into the step; a change
 * becomes an approval the device must confirm (nothing has happened yet); and
 * anything the person's settings do not allow is said to them, as it is. A
 * call whose arguments do not fit the tool is sent back to the planner to fix
 * once in the step, and said plainly the second time.
 */
async function useTool(line: UseLine, req: AgentStepRequest, hold: UseHold | undefined, deps: StepDeps, sink: EventSink): Promise<void> {
  if (!hold || !deps.connectors) return;
  // An app that was only named: its tools are shown, and the planner asked again. (This computer's are all in the light plan.)
  if (line.connector !== DEVICE_ID && (hold.light || line.tool === "show" || (hold.shown && !hold.shown.includes(line.connector)))) {
    hold.want = line.connector;
    hold.again = true;
    return;
  }
  const o = await deps.connectors.use(req.runId, hold.said, line, {
    allowWrite: hold.allowWrite && !(hold.ordered !== undefined && line.connector === DEVICE_ID && line.tool === "trash_files" && askedRisk("delete", hold.ordered) !== "free"), language: req.language, platform: req.platform, capabilities: req.capabilities,
    read: hold.results.length > 0 || hold.found.length > 0, words: everythingSaid(req, hold.said), 
    // On a computer; the phone keeps its card for each kind of change. Not once a bot's answer or a web page is in the step: what is
    // written then may be somebody else's words (another app's are looked for in the run itself, connectors/tasks.ts).
    told: hold.allowWrite && !hold.outside && !onPhone(req.platform),
  });
  if (o.kind === "result") {
    hold.results.push(`${line.connector}.${line.tool}: ${o.text}`);
    hold.again = true;
  } else if (o.kind === "device") {
    // The person's own computer does it, on their own files; the step ends here and its outcome comes back on the next one.
    sink.emit({ t: "device", id: randomUUID().slice(0, 12), tool: o.tool, args: o.args, risk: o.risk, words: o.words });
  } else if (o.kind === "open") {
    // The hand-off: say the one line, have the device open the link (the
    // other app with everything written, for them to finish), and finish.
    sink.emit({ t: "say", text: o.say ?? "It's open and ready. Check it and finish it there." });
    sink.emit({ t: "open", url: o.url, label: o.label, ...(o.fallback ? { fallback: o.fallback } : {}) });
    sink.emit({ t: "done" });
  } else if (o.kind === "approval") {
    // The card is the server's: its words, its buttons, the routes they call.
    sink.emit({ t: "approve", taskId: o.taskId, approval: o.approval, ...(o.card ? { card: o.card } : {}) });
  } else if (o.kind === "invalid") {
    // Nothing ran, and nothing was asked of the person. The first time, the
    // planner is asked again with what to fix; the second, it is said.
    if (!hold.fixed) {
      hold.fixed = true;
      hold.fix = `${line.connector}.${line.tool} — ${o.problems}`;
      if (hold.light) hold.want = line.connector;
      hold.again = true;
    } else {
      hold.code = sink.code = "invalid_args";
      sink.emit({ t: "say", text: o.message });
      sink.emit({ t: "done" });
    }
  } else if (o.ask && (req.platform === "ios" || req.platform === "android")) {
    // On the phone a tool's question back ("What's their UPI ID?") is asked
    // like the planner's own ASK, so their answer is read with this request.
    sink.emit({ t: "ask", text: o.message });
  } else {
    sink.emit({ t: "say", text: o.message });
    sink.emit({ t: "done" });
  }
}

/** One action line made into the step's action event, not yet sent (the step sends its batch together). `words`: what
 *  their writer wrote for it. No event: nothing to do, and `fail` says why. */
async function act(line: ActionLine, req: AgentStepRequest, deps: StepDeps, scene: Scene): Promise<{ event?: ActionEvent; words: number; fail?: string; say?: string }> {
  switch (line.verb) {
    case "PRESS": return { event: withRisk({ kind: "press", id: line.id }, scene), words: 0 };
    case "FOCUS": return { event: withRisk({ kind: "focus", id: line.id }, scene), words: 0 };
    case "SET": return { event: withRisk({ kind: "set", id: line.id, text: line.text }, scene), words: 0 };
    case "TYPE": return { event: withRisk({ kind: "type", text: line.text }, scene), words: 0 };
    case "KEY": return { event: withRisk({ kind: "key", keys: line.keys }, scene), words: 0 };
    case "SYSTEM": return { event: withRisk({ kind: "system", act: line.act, ...(line.value !== undefined ? { value: line.value } : {}), ...(line.inS ? { inS: line.inS } : {}) }, scene), words: 0 };
    case "TV": return { event: withRisk({ kind: "tv", act: line.act, ...(line.value !== undefined ? { value: line.value } : {}), ...(line.text ? { text: line.text } : {}) }, scene), words: 0 };
    case "SCROLL": return { event: withRisk({ kind: "scroll", dir: line.dir, ...(line.id ? { id: line.id } : {}) }, scene), words: 0 };
    // A web page goes by its address to a device that opens one (capability "OpenUrl"); to any other, by the site's name,
    // which it opens as an app or the site's home page.
    case "OPEN": return { event: withRisk({ kind: "open", app: line.app, ...(line.url && req.capabilities?.includes("OpenUrl") ? { url: line.url } : {}) }, scene), words: 0 };
    case "WRITE": {
      const focused = req.screen.elements.find((e) => e.focused);
      const context = isTextEntry(focused) ? focused?.value : undefined;
      const text = (await deps.write(line.text, context)).trim();
      if (!text) return { words: 0, fail: "I couldn't write that." };
      return { event: withRisk({ kind: "type", text }, scene), words: countWords(text) };
    }
    // A place in the picture, by the hands that see (ask_hands): its risk is read from what the model says it acts on.
    case "CLICK":
    case "DOUBLECLICK":
    case "RIGHTCLICK":
      return { event: withRisk({ kind: "click", ...(line.id ? { id: line.id } : { at: line.at }), ...(line.verb === "RIGHTCLICK" ? { button: "right" as const } : {}), ...(line.verb === "DOUBLECLICK" ? { count: 2 as const } : {}), ...(line.label ? { label: line.label } : {}) }, scene), words: 0 };
    case "DRAG":
      return { event: withRisk({ kind: "drag", at: line.from, to: line.to, ...(line.label ? { label: line.label } : {}) }, scene), words: 0 };
    case "REWRITE": {
      const selection = req.screen.selection?.trim();
      if (!selection) return { words: 0, fail: "Select the text first, then ask me again." };
      const text = (await deps.rewrite(selection, line.text)).trim();
      // Over text they are only reading, the new wording is told, not typed at a page that takes no typing.
      if (text && !writableAt(req) && (isBrowser(req.app) || !inPlace(commandText(line.text)))) return { say: text, words: countWords(text) };
      return { event: withRisk({ kind: "type", text: text || selection }, scene, true), words: countWords(text) };
    }
  }
}
