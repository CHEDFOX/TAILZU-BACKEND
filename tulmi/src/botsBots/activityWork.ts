/**
 * ACTIVITIES: WHAT THE WORK CAME TO (docs/activities.md; the tab is experience/bots/screens/bots/activities.ts).
 *
 *   workFrom(input)  ->  WorkItem[]     one a PIECE OF WORK, the latest first
 *
 * THE UNIT IS THE WORK, NEVER THE CONVERSATION. A row is a record a bot really left behind: a job, a change in an app, a meeting, a film, a to-do
 * ticked. Its id is that record's, so it is the same row on every read. Its title is the person's own words or the thing's own name. Its line is WHAT IT
 * CAME TO, put together here by rule from what is kept: never written by a model, so it can never say something that did not happen.
 *
 * WHAT IS NOT WORK, and so is nowhere here: words spoken on the keyboard, an app that was only looked at, a suggestion nobody took. A question that was only
 * answered is not a piece of work either; a day of them is one quiet row with their number and none of their words (activityTalk.ts, which also has what Talk found,
 * picked or made, and what Ask did on their computer). Talk and Keylessbord keep the rest, each on its own page.
 *
 * WHAT STANDS HOW
 *   needs     a bot, or somebody, has stopped and cannot go on until the person says something. Most of it runs out (a yes is good for an hour, a payment to
 *             press for a day), and then it is not asked for ever: it is `failed` ("Ran out of time") or gone
 *   working   being done now
 *   held      it stopped by itself and goes on by itself (a film past today's limit), or the person paused it
 *   done, failed, stopped    over: it came to something, it did not, or the person ended it (never drawn as a failure)
 *   IN PROGRESS IS WHAT THERE IS RECENT EVIDENCE FOR. A record that says "running" long after anything could be is a ghost (a server that restarted under it, a
 *   phone that never looked again): it is over, not working. Every kind here that can be `working` or `held` has the longest it can stand so with nothing
 *   happening, beside its own rule, and docs/activities.md lists them.
 *
 * WORDS. A line is PHRASES (experience/say.ts): our words, from a small fixed set, said in the person's language, with the names, numbers and times that go into
 * them kept apart. A name of the thing's own, or a person's own words, are left exactly as they are.
 *
 * NO MONEY. No amount is read here, kept, or passed on. A payment says who and what for, and that the person said they paid it. An app's own words for a change
 * that hold an amount are read on its page (they have to be, before a yes), and never stand on a list.
 *
 * Pure: the clock, the time zone, the looks and every record are handed in (botsBots/activityRead.ts reads them), so the rules are tested on their own.
 */
import { NOT_CHOSEN } from "../computer/tasks.js";
import { stripInvisible } from "../connectors/hygiene.js";
import { riskOf } from "../connectors/risk.js";
import { SCREENS } from "../experience/bots/ids.js";
import { phraseText, v, w, type Line, type Phrase } from "../experience/say.js";
import { stageOf, taskBot, type FeedCall, type FeedEvent, type FeedFollow, type FeedJob, type FeedOpen, type FeedTask } from "../shell/feed.js";
import { upiOf } from "../shell/parse.js";
import { talkRows, type WorkAsk, type WorkCart, type WorkErrand, type WorkResearch } from "./activityTalk.js";
import { clock, DAY, dayKey, daySaid, HOUR, MIN, startOfDay } from "./activityWhen.js";
import { count, lasted, MONEY, named, sumIn, TITLE, trim, up } from "./activityWords.js";
import type { ChatTurn } from "./chat.js";
import { needFromKey } from "./needs.js";
import type { PersonLook } from "./personLook.js";
import type { NeedsCard } from "./planNeeds.js";

export { lasted, MONEY, named, trim, up } from "./activityWords.js";

// ===================================================================== what a row is

/** A bot as a row draws it: its head, its name, its colour. */
export interface ActivityBot { slug: string; name: string; color: string }

export type WorkState = "needs" | "working" | "held" | "done" | "failed" | "stopped";

export type WorkKind =
  | "job" | "task" | "pay" | "need" | "run" | "routine" | "computer" | "site"
  | "film" | "picture" | "scene" | "subs" | "dub" | "watch" | "page" | "bot"
  | "meeting" | "note" | "room" | "rcall" | "vcall" | "mail" | "maild"
  | "ask" | "share" | "todo" | "capture" | "follow" | "call" | "order"
  // What X0 did when it was asked (activityTalk.ts).
  | "found" | "did" | "errand" | "talk"
  // Theirs to do, and it cannot wait (activityBoard.ts makes these two from the plan).
  | "due" | "late";

/** What a row is about, for the filter: a person's kinds, never a bot's name (nobody has to know which bot does what). */
export type WorkGroup = "plan" | "meet" | "mail" | "pay" | "made" | "apps" | "code" | "asked";

export interface WorkItem {
  /** "<kind>:<ref>", the record's own: stable, so a list can be compared, a row cleared, and its page opened by it. */
  id: string;
  kind: WorkKind;
  /** The record's id, as its routes take it. */
  ref: string;
  group: WorkGroup;
  bot: ActivityBot;
  /** The person's own words, or the thing's own name. Where the name is ours (`head`), the same in English. */
  title: string;
  /** A payment, made or to press: what for and to whom (`owedKey`), so the same one in the plan is not a second row. */
  owed?: string;
  /** The name is our words ("3 replies wait for you"): said in the person's language. */
  head?: Phrase;
  line: Line;
  /** When it came to that; for what is not over, when it began to wait or to run. */
  at: number;
  /** When the thing itself is ("Friday 1 pm"), where that is not when something happened. */
  when?: Phrase;
  state: WorkState;
  /** A picture of it: a full address that opens without a sign-in. */
  thumb?: string;
  /** How far along it is, when that is known. */
  progress?: { at: number; of: number };
  /** Its own page. Without one the row opens the one page every kind has (SCREENS.activityOne). */
  open?: FeedOpen;
  /** A need: until when it can be answered. */
  until?: number;
  /** A need: what exactly is asked, beyond its name, in the bot's or the app's own words. */
  ask?: string;
  /** A question's own answers, to press: every one of them, whole, because what is pressed is what is sent. */
  options?: string[];
  /** The question can also be left to the bot ("You decide"). */
  decide?: true;
  /**
   * The approval a yes is for (connectors/tasks.ts). Only where every word of the change can be read on the row: an answer is not taken for something
   * that was cut short. Without it the row leads to the page that has them all.
   */
  approval?: string;
  /** A yes stands for every change of this kind in that app from then on (connectors/tasks.ts approve): it is said beside the button. */
  once?: true;
  /** How many things a yes adds, and how many there are (a shared circular). */
  adds?: { sure: number; of: number };
  /** Which of its routes stops it (a Xode job: the agent's own stop, or the runner's). */
  agent?: true;
  /** One of Nudj's questions (planNeeds.ts): what the act door answers it on, and its own buttons. */
  act?: { item: string; key: string; buttons: NeedsCard["buttons"] };
  /** A routine whose bot was deleted: turning it on brings nothing back, it is opened to pick another. */
  gone?: true;
  /** Whose question it is, when a person asks it: their tiny bot stands where the bot's head would. */
  person?: { look: PersonLook; name: string };
  /** An ask to share a plan: they have one, so a yes can be given on the row. */
  shares?: true;
  /** The thing it is about (widgets/items.ts: "pt:<taskId>"), so a missed call and the bill it was for are one row. */
  about?: string;
  /** A change in connected apps: the one it was made in, so a day's changes there can be one row. */
  app?: string;
  /** Done, and not all of it: never folded away with what was (activityBoard.ts foldOf). */
  part?: true;
  /** The talk it was asked in, by its session; "": Talk as it stands. A tap opens it there. */
  chat?: string;
  /** Over, and not a thing that was finished: a day's plain answers, a page nobody could read any more. It is not counted, and takes no place from what was. */
  quiet?: true;
}

/** A name of its own, else ours for it. */
const nameOr = (s: unknown, ours: string): { title: string; head?: Phrase } => (named(s) ? { title: named(s) } : { title: ours, head: w(ours) });

// ===================================================================== what is handed in

/** A Xode job: the feed's, and what its agent wrote down about how it ended. */
export interface WorkJob extends FeedJob {
  waitingOn?: string | null;
  /** A helper of a team's lead: its lead is the job a person follows. Its `task` is then the lead's, and `part` what of it this one builds. */
  helper?: boolean;
  part?: string;
  /** The agent loop drives it: its stop is /stop, else /cancel. */
  agent?: boolean;
  /** When the agent wrote its report (a job's row is touched long after). */
  reportAt?: number;
  outcome?: "done" | "failed" | "budget" | "answer";
  pr?: { number: number; ready: boolean };
  /** It looked after a pull request by itself (code/prcare). */
  care?: { kind: "ci" | "review" | "conflict"; pr: number };
  /** The checks ran: did every one of them pass (one that failed before the job too is still a check that fails). */
  checks?: boolean;
  /** It was stopped because the pull request it looked after was over. */
  closed?: "merged" | "closed";
  /** What became of its own pull request since. */
  went?: "merged" | "closed";
  commits?: number;
  /** All of it was taken back again afterwards. */
  back?: boolean;
  /** What it asks, and the answers it offers. `decide`: it can also be told to choose for itself. */
  question?: { text: string; options?: string[]; decide?: boolean };
}

export interface WorkRoutine {
  id: string; bot: { slug: string } | string | null; task: string; when: string; status: string; pausedWhy?: string;
  next: { at?: number; words: string } | null;
  last?: { at: number; status: string } | null;
}

export interface WorkComputer {
  id: string; goal: string; state: "which" | "waiting" | "starting" | "running" | "done" | "needs" | "failed" | "cancelled";
  /** Why it ended as it did ("deadline", "confirm: …"): the app's own word, never drawn. */
  why?: string;
  /** Which of theirs it is for, while they have several ("Office PC", "your Mac"). */
  computerName?: string;
  createdAt: number; endedAt: number | null; updatedAt: number;
}

/** `ended`: over by itself, because nobody could read its page any more or its time had run out (sites/life.ts). */
export interface WorkSite { id: string; site: string; label: string; state: "open" | "done" | "stopped" | "lost" | "ended"; line?: string; readAt?: number }

export interface WorkFilm {
  id: string; title: string; status: string; hold: "budget" | "shot" | null; shots: number; done: number; seconds: number; poster?: string; createdAt: number; updatedAt: number;
}
export interface WorkPicture { id: string; words: string; kind: string; url: string; createdAt: number }
export interface WorkScene { id: string; creation: string; ask: string; status: "working" | "done" | "failed"; createdAt: number; updatedAt: number }
/** Subtitles, a dub, a watch check: a video of theirs, worked on. `language` is its name ("Hindi"). */
export interface WorkVideo { id: string; name: string; state: "working" | "done" | "failed"; language?: string; createdAt: number; doneAt: number }

export interface WorkPage { id: string; type: string; title: string; createdAt: number }
export interface WorkMade { slug: string; name: string; createdAt: number }

export interface WorkMeeting {
  id: string; title: string; status: string; startedAt: number | null; endedAt: number | null; at: number; joinAt?: number | null; noteId: string | null;
  /** Why it ended early, in our words (meet/service.ts whyFailed). */
  error?: string;
}
export interface WorkNote {
  id: string; status: string; title: string; startedAt: number; endedAt: number | null; seconds: number; todos?: number; decisions?: number;
  /** How many words were heard. */
  words?: number;
  /** When it was last written. */
  updatedAt?: number;
}
/** A meeting in the room (src/room): what it was about, and what was agreed. */
export interface WorkRoom { id: string; about: string; state: string; seconds: number; at: number; headline?: string; agreed?: number; open?: number; updatedAt?: number }
/** A video call with X0 (callKeep.ts). `guide`: the first steps it put on the screen, by their name. */
export interface WorkVideoCall { id: string; state: "writing" | "ready"; seconds: number; at: number; pics: number; thumb?: string; headline?: string; guide?: string }
/** A call of their own (src/rooms). `minutes`: its last one, where the same link is used every morning. `noteId`: the bot sat in, and wrote it up. */
export interface WorkRoomCall { id: string; title: string; status: string; minutes: number; lastAt: number; business: string | null; noteId?: string }

export interface WorkMail {
  /** Replies waiting on them, the newest first. */
  waiting: Array<{ id: number; business: string; title: string; from?: string; drafted: boolean; at: number }>;
  /** The last 24 hours, as the mail service counts them. */
  answered: number;
  business?: string;
}

export interface WorkTodo { id: string; title: string; kind: string; doneAt: number; payee?: string; who?: string }
/** An order placed through X0's own checkout: where, and what. Never one only read off the site's page. */
export interface WorkOrder { id: string; site: string; name: string; title: string; at: number }
/** Somebody they share a space with asks to be put on their plan (billing/planShare.ts). `can`: they have a plan of their own to say yes with. */
export interface WorkShare { id: string; name: string; look: PersonLook; about?: string; at: number; can: boolean }
/** `about`: what is in it, in a few words ("The numbers by Thu"). */
export interface WorkCapture { id: string; label: string; n: number; sure: number; until: number; at: number; about?: string }
/** Xode's standing work on a project (code/schedule) that stopped by itself. */
export interface WorkStanding { id: string; task: string; status: string; pausedWhy?: string; lastAt?: number | null; project?: string }
export interface WorkAdded { id: string; label: string; n: number; at: number }

export interface WorkInput {
  now: number;
  /** The person's offset from UTC, in minutes (IST is 330). */
  tz: number;
  look: (slug: string) => { name: string; color: string };
  /** project id -> its name ("Salon booking app"). */
  projects?: Readonly<Record<string, string>>;
  /** The names of the apps that only open something for the person to finish: nothing is known to have been done there. */
  openers?: ReadonlySet<string>;
  /** A connected app's name, by its id ("gmail": "Gmail"). */
  appName?: (id: string) => string | undefined;
  jobs?: readonly WorkJob[];
  tasks?: readonly FeedTask[];
  events?: readonly FeedEvent[];
  /** Talk's latest turns, oldest first: a payment to press, a thing missing, and the words of a change that was agreed to. */
  turns?: readonly ChatTurn[];
  /** There were more of them than were read: the first one's day is not whole. */
  turnsCut?: boolean;
  /** What Talk looked into on a site, by its run (a turn's `did.research`). */
  research?: ReadonlyMap<string, WorkResearch>;
  carts?: readonly WorkCart[];
  errands?: readonly WorkErrand[];
  /** Ask on their computer: what it did and what it answered. */
  asks?: readonly WorkAsk[];
  /** The turns of their other chats, each with the bot whose chat it is: the words of a change, and a payment to press, asked for there. */
  elsewhere?: ReadonlyArray<{ bot: string; turns: readonly ChatTurn[] }>;
  routines?: readonly WorkRoutine[];
  computer?: readonly WorkComputer[];
  sites?: readonly WorkSite[];
  films?: readonly WorkFilm[];
  pictures?: readonly WorkPicture[];
  scenes?: readonly WorkScene[];
  subs?: readonly WorkVideo[];
  dubs?: readonly WorkVideo[];
  watches?: readonly WorkVideo[];
  pages?: readonly WorkPage[];
  made?: readonly WorkMade[];
  meetings?: readonly WorkMeeting[];
  notes?: readonly WorkNote[];
  rooms?: readonly WorkRoom[];
  calls?: readonly WorkRoomCall[];
  videoCalls?: readonly WorkVideoCall[];
  mail?: WorkMail | null;
  orders?: readonly WorkOrder[];
  todos?: readonly WorkTodo[];
  captures?: readonly WorkCapture[];
  standing?: readonly WorkStanding[];
  added?: readonly WorkAdded[];
  /** Nudj's open questions (planEase.ts asks): a family ask, a followed item, a wait to chase. */
  cards?: readonly NeedsCard[];
  shares?: readonly WorkShare[];
  follows?: readonly FeedFollow[];
  missed?: readonly FeedCall[];
}

const page = (screenId: string, params?: Record<string, string>): FeedOpen => ({ screenId, ...(params ? { params } : {}) });

/** What every rule reads beside its own record. */
interface Ctx extends WorkInput {
  bot: (slug: string) => ActivityBot;
  /** An app change's exact words, by its task (kept on the Talk turn that asked for the yes; the task itself forgets them once answered). */
  asked: ReadonlyMap<string, string>;
}

type Row = WorkItem | null;

// ===================================================================== Xode: a job

const JOB_RUNS: ReadonlySet<FeedJob["state"]> = new Set(["queued", "running", "waiting_for_compute"]);
/** Every step a job takes, and every look at one that is out, is written on it (code/jobs/router.ts): a day without a word, and nobody is on it. */
const JOB_MS = DAY;
/** The five stages (shell/feed.ts STAGES), as they are said while they happen. */
const STAGE_NOW = ["Reading the code", "Making a plan", "Writing it", "Checking it", "Sending it in"] as const;
const JOB_ASKS: Readonly<Record<string, string>> = {
  answer: "Has a question for you", approval: "Wants your yes", commit: "Wants your yes to keep the changes", paid: "Wants your yes to use a paid computer",
  budget: "Reached its limit",
};
/** What it did, not what came of it: the checks run again only after it has ended. */
const CARE_DONE = { ci: "Pushed a fix for the checks", review: "Did what the review asked", conflict: "Cleared the conflict" } as const;

function jobCame(j: WorkJob): Line {
  const checks: Line = j.checks === undefined ? [] : [w(j.checks ? "checks pass" : "some checks fail")];
  if (j.care) return [w(j.commits ? CARE_DONE[j.care.kind] : "Nothing to change")];
  if (j.outcome === "answer") return [w("Answered"), w("no code changed")];
  if (j.back) return [w("Taken back")];
  if (j.pr && j.went) return [w(j.went === "merged" ? "Merged" : "Closed, not merged"), v(`#${j.pr.number}`)];
  // Its number last: checks that fail are what a cut line may not hide.
  if (j.pr) return [w(j.pr.ready ? "Pull request ready" : "Draft pull request"), ...checks, v(`#${j.pr.number}`)];
  if (j.commits) return [w("Committed"), ...checks];
  return [w("Finished")];
}

/** A question is asked on its row whole, line by line as it was put, or on its own page: never cut short here. (What GitHub said about a push it refused is long.) */
const QUESTION_MAX = 900;

function jobRow(j: WorkJob, c: Ctx): Row {
  // A helper's job is its lead's: the lead is the one a person follows, and it says how the parts went. But what a helper asks the person stands on the helper's
  // own job and nowhere else (docs/code-team.md), so that is a row. Its money is its lead's business.
  if (j.helper && (j.state !== "waiting_for_you" || j.waitingOn === "budget")) return null;
  // A job Xode gave itself (looking after a pull request) has our own instructions as its task: it is named by its pull request.
  const name = j.care ? `PR #${j.care.pr}` : named(j.task);
  const base = {
    id: `job:${j.id}`, kind: "job" as const, ref: j.id, group: "code" as const, bot: c.bot("code"),
    title: name || "A change to the code", ...(name ? {} : { head: w("A change to the code") }), ...(j.agent ? { agent: true as const } : {}),
  };
  const project = j.helper ? j.part : j.projectId ? c.projects?.[j.projectId] : undefined;
  const where: Line = project ? [v(trim(project, 30))] : [];
  // Where a line is long already, only somebody with several projects needs to be told which.
  const which: Line = Object.keys(c.projects ?? {}).length > 1 ? where : [];
  if (JOB_RUNS.has(j.state) && c.now - j.updatedAt >= JOB_MS) {
    const over = { ...base, at: j.updatedAt, open: page(SCREENS.codeJob, { id: j.id }) };
    // It can wait for a computer to be turned on, or for the month to turn over, and goes on by itself when one is there: it is waiting, and nothing is being done.
    return j.state === "waiting_for_compute" ? { ...over, state: "held", line: [w("Waiting for a computer"), ...where] } : { ...over, state: "failed", line: [w("Didn't finish"), ...where] };
  }
  if (JOB_RUNS.has(j.state)) {
    const s = stageOf(j.phase);
    return {
      ...base, at: j.createdAt, state: "working", progress: { at: s.at + 1, of: s.of }, open: page(SCREENS.codeJob, { id: j.id }),
      line: [w(j.state === "waiting_for_compute" ? "Waiting for a computer" : STAGE_NOW[s.at]!), ...where],
    };
  }
  if (j.state === "waiting_for_you") {
    const q = j.waitingOn === "answer" ? j.question : undefined;
    const words = q?.text.trim() ?? "";
    const options = (q?.options ?? []).map((o) => o.trim()).filter(Boolean);
    return {
      ...base, at: j.updatedAt, state: "needs", open: page(SCREENS.codeJob, { id: j.id }), line: [w(JOB_ASKS[j.waitingOn ?? ""] ?? "Waiting for you"), ...where],
      ...(words && words.length <= QUESTION_MAX ? { ask: words, ...(options.length ? { options } : {}), ...(q?.decide ? { decide: true as const } : {}) } : {}),
    };
  }
  if (j.state === "paused") return { ...base, at: j.updatedAt, state: "held", line: [w("Paused"), ...where], open: page(SCREENS.codeJob, { id: j.id }) };
  const at = j.reportAt ?? j.updatedAt;
  if (j.state === "done") return { ...base, at, state: "done", line: [...jobCame(j), ...which], open: page(SCREENS.done, { id: j.id }) };
  // Nobody stopped it: the pull request it was looking after was merged, or closed, meanwhile.
  if (j.closed) return { ...base, at, state: j.closed === "merged" ? "done" : "stopped", line: [w(j.closed === "merged" ? "The pull request was merged" : "The pull request was closed"), ...which] };
  return {
    ...base, at, state: j.state === "cancelled" ? "stopped" : "failed", line: [w(j.state === "cancelled" ? "You stopped it" : "Couldn't finish"), ...where],
    open: page(SCREENS.failed, { id: j.id }),
  };
}

// ===================================================================== a connected app: a change made, or waiting for a yes

/** A yes is good for this long (connectors/tasks.ts APPROVAL_TTL_MS): after it the app is not touched, whatever is pressed. A job's card says its own time. */
export const YES_MS = HOUR;
export const yesUntil = (t: { updatedAt: number; approval?: { until?: number } | null }): number => t.approval?.until ?? t.updatedAt + YES_MS;
/** When a yes is wanted by; one that is good into another day says which. */
export const wantsBy = (until: number, now: number, tz: number): Line => [
  w("Wants your yes by {time}", { time: clock(until, tz) }), ...(dayKey(until, tz) === dayKey(now, tz) ? [] : [daySaid(dayKey(until, tz), now, tz)]),
];
/** The step a request that nobody answered ends on (connectors/tasks.ts EXPIRED_STEP). */
const EXPIRED = "That request expired before you answered";
/**
 * Nobody answered in its hour. A list says so itself (connectors/tasks.ts list); the task read by its id, and one listed in the last seconds of the hour, still
 * say "waiting", so the hour is read here too.
 */
export const ranOut = (t: { state: string; steps: FeedTask["steps"]; updatedAt: number; approval?: { until?: number } | null }, now: number): boolean =>
  (t.state === "waiting" ? now > yesUntil(t) : t.state === "cancelled" && t.steps.at(-1)?.text === EXPIRED);
/** The longest words a yes is taken for on a row: about four lines on a phone. More is read on its own page. */
const HERE_MAX = 240;

export interface AppCall { app: string; tool: string; ok: boolean; yes: boolean; at: number }
const CALL = /^([^:]{1,60}): (.{1,140}?)( \(you approved\)| failed)?$/;
const WAITS = /^Waiting for you: (.+) in (.+)$/;
/** The app a waiting change is for, by the name it goes by there (the approval knows only its id, which for an app added by link is a few letters). */
export const waitsIn = (steps: FeedTask["steps"]): string | null => steps.map((x) => WAITS.exec(x.text)).filter((m) => !!m).at(-1)?.[2] ?? null;
/** A yes stands for every change of this kind in that app from then on. An app added by link asks every time, and so does a delete or a payment (connectors/tasks.ts approve). */
export const onceOnly = (a: { risk?: string; connector: string }): boolean => (a.risk === "write" || a.risk === "send") && !a.connector.startsWith("c_");

/** What a task really did in the person's apps, from its steps ("Google Calendar: create event (you approved)"). */
export function appCalls(steps: FeedTask["steps"]): AppCall[] {
  const out: AppCall[] = [];
  for (const s of steps) {
    if (WAITS.test(s.text)) continue;
    const m = CALL.exec(s.text);
    if (m) out.push({ app: m[1]!, tool: m[2]!, ok: m[3] !== " failed", yes: m[3] === " (you approved)", at: s.at });
  }
  return out;
}

/** A looking word anywhere in a tool's name ("notion search"), and the words that say it changes something. */
const LOOKS = /\b(?:classes|due|announcements|get|list|search|find|read|fetch|view|show|query|lookup|describe|check|count|browse|retrieve|whoami|weather|directions|nearby|recommendations?|availability)\b/i;
const CHANGES = /\b(?:create|add|update|edit|change|set|move|insert|append|patch|put|write|make|book|schedule|upload|assign|close|open|merge|mark|complete|invite|rename|copy|duplicate|save|cancel|accept|decline|respond|import|start|stop|run|comment|draft|label|tag|submit)\b/i;

/** Did this call change something? A look never makes a row: nothing came of it but the answer, and that is in Talk. */
export function changed(c: Pick<AppCall, "tool" | "yes">): boolean {
  if (c.yes) return true;
  const risk = riskOf({ name: c.tool });
  if (risk === "read") return false;
  return risk !== "write" || CHANGES.test(c.tool) || !LOOKS.test(c.tool);
}

/** An app's own sentence ("Add "Dinner in Bandra — for Riya" …") has a quote mark before that, and stays a sentence. What the app was going to be sent, where the server put the words together (connectors/tasks.ts previewOf): `Send message in Gmail — to: "a@b.in"; body: "Hi"`. */
const FIELDS = /^([^"]{1,64}?) in [^"]{1,60}? — (.+)$/s;
/** One field: its name, then words in quotes with no quote mark among them (or a few of those), or a bare number or word; then the next one, or the end. */
const FIELD = /([^:;"]{1,40}): ("[^"]*"(?:, "[^"]*")*|[^";]*)(?:; |$)/sy;
/** The fields that belong in its name: who it goes to, else what it is called. */
const TO = /^(?:to|recipients?|(?:to|recipient) (?:e-?mail|address|number)(?:es|s)?|email|channel|chat|phone|number)$/i;
const CALLED = /^(?:title|subject|name|summary|event|task|user|assignee)$/i;

/** The fields one by one, or null when they cannot be told apart for certain (a quote mark or a `; key: ` inside somebody's message). */
function fieldsOf(s: string): Array<{ key: string; value: string }> | null {
  const out: Array<{ key: string; value: string }> = [];
  let at = 0;
  while (at < s.length) {
    FIELD.lastIndex = at;
    const m = FIELD.exec(s);
    if (!m) return null;
    out.push({ key: m[1]!, value: m[2]!.replace(/"([^"]*)"/g, "$1").trim() });
    at = FIELD.lastIndex;
  }
  return out;
}

/**
 * An app's words for a change, as a row's name and the rest of it: "Send message: a@b.in", then its fields one to a line. A sentence is its own name.
 * `plain`: it could be read apart. Words that could not are left as they came, all in one: a guess at where a field ends would show somebody a
 * change that is not the one they say yes to.
 */
export function changeWords(words: string): { name: string; rest: string; plain: boolean } {
  const m = FIELDS.exec(words);
  if (!m) return { name: words, rest: words.length > TITLE ? words : "", plain: true };
  const fields = fieldsOf(m[2]!);
  if (!fields?.length) return { name: m[1]!, rest: m[2]!, plain: false };
  const told = [TO, CALLED].map((k) => fields.find((x) => k.test(x.key) && x.value)).find((x) => !!x);
  // A long one is cut in a name, so it is also read whole below it.
  const said = told && told.value.length <= 60 ? fields.filter((x) => x !== told) : fields;
  return { name: told ? `${m[1]}: ${told.value}` : m[1]!, plain: true, rest: said.map((x) => `${up(x.key)}: ${x.value}`).join("\n") };
}

/** A field that holds an amount, by its name: apps send "amount: 5000" with nothing beside the number to say it is money. */
const SUM = /[—;] (?:[a-z ]* )?(?:amounts?|totals?|prices?|costs?|fees?|currency|balance|paise|salary|budget|unit amount)(?: [a-z ]*)?: /i;

/** Are these the whole words of it, plain and short enough to read on a row, and with no money in them? Then a yes can be given there. */
export function readHere(words: string): boolean {
  if (!words || words.length > HERE_MAX || words.includes("…") || MONEY.test(words) || SUM.test(words)) return false;
  // Letters that show nothing, or turn a name round, cannot be read by anybody. (Joiners belong to Indian scripts and to emoji.)
  const seen = words.replace(/[\u200c\u200d\ufe0e\ufe0f]/g, "");
  if (stripInvisible(seen) !== seen) return false;
  const { name, plain } = changeWords(words);
  return plain && !named(name).endsWith("…");
}

/** The names our own bots go by (bots/builtin.ts), and X0 itself. */
const OUR_NAMES: ReadonlySet<string> = new Set(["x0", "xobe", "talk", "xode", "keylessbord", "nudj", "nomaz", "chamen", "sribbu", "mailo", "babbl", "kutt", "assistant task"]);
/** What the person asked for, from a task's title. Older tasks have the name of the bot that did it there ("Workout buddy bot", "Nudj"): that is nobody's words. */
export const saidIn = (title: string): string => {
  const t = title.trim();
  return OUR_NAMES.has(t.toLowerCase()) || /^\S+(?: \S+){0,4} bot$/i.test(t) ? "" : t;
};

/** The apps it was done in, where the row's name does not say so already ("Add "Staff meeting" to Google Calendar: Friday 10:00"). */
const appsIn = (apps: readonly string[], name: string): Line => {
  const names = [...new Set(apps)].filter((x) => !name.toLowerCase().includes(x.toLowerCase()));
  return names.length ? [v(trim(names.slice(0, 2).join(", "), 40))] : [];
};

function taskRow(t: FeedTask, c: Ctx): Row {
  const waited = t.steps.map((s) => WAITS.exec(s.text)).filter((m) => !!m).at(-1);
  const calls = appCalls(t.steps).filter((x) => changed(x) && (x.yes || !c.openers?.has(x.app)));
  // Refused by the app, and not put right by another try at the same thing.
  const lost = calls.some((x, n) => !x.ok && !calls.slice(n + 1).some((y) => y.ok && y.app === x.app && y.tool === x.tool));
  // What waits is the task's own: a turn that asked for several changes was shown the ones before it too, and the yes under this row is for this one only.
  const words = ((t.state === "waiting" ? t.approval?.preview : "") || c.asked.get(t.id) || t.approval?.preview || "").trim();
  const change = words ? changeWords(words) : null;
  // Named by the change itself where its words are kept ("Put “Staff meeting” on Wed 23 Dec at 10 am"), else by what the person asked for. Words with an
  // amount in them are not put on a list: the app and what was done there stand for them.
  const last = calls.at(-1);
  const said = saidIn(t.title) || (last ? up(last.tool) : t.title);
  const name = !change ? said : !MONEY.test(change.name) ? change.name : waited ? `${waited[2]}: ${waited[1]}` : said;
  const base = { id: `task:${t.id}`, kind: "task" as const, ref: t.id, group: "apps" as const, bot: c.bot(taskBot(t)), title: named(name) };
  const app: Line = appsIn(waited ? [waited[2]!] : calls.map((x) => x.app), base.title);
  // The one app it was in, for its logo; a change across several has none.
  const names = new Set([...(waited ? [waited[2]!] : []), ...calls.map((x) => x.app)]);
  const inApp = names.size === 1 ? { app: [...names][0]! } : {};
  const did = calls.filter((x) => x.ok);
  // One ask, several changes, and the last one got a no, ran out or was refused: what was made before it stands, and is what this row is about. Said as "You
  // said no" it would be asked for again, and made twice.
  const half: Row = !did.length ? null : { ...base, title: named(said), at: t.updatedAt, state: "done", part: true, line: [w("Done in part"), v(up(did.at(-1)!.tool)), ...appsIn([did.at(-1)!.app], "")], ...inApp };

  if (t.state === "waiting") {
    if (!t.approval) return null;
    const until = yesUntil(t);
    if (ranOut(t, c.now)) return half ?? { ...base, at: until, state: "failed", line: [w("Ran out of time"), ...app] };
    const here = t.approval.risk !== "pay" && readHere(words);
    return {
      ...base, at: t.updatedAt, state: "needs", until, line: [...wantsBy(until, c.now, c.tz), ...app], open: page(SCREENS.approve, { task: t.id }),
      ...(here ? { approval: t.approval.id, ...(change?.rest ? { ask: change.rest } : {}) } : {}),
      ...(here && onceOnly(t.approval) ? { once: true as const } : {}), ...(waited ? { app: waited[2]! } : {}),
    };
  }
  if (t.state === "running") {
    // Still being answered: a row only once something has been changed, and "running" an hour on is a server that restarted under it.
    if (!did.length) return null;
    return c.now - t.updatedAt < HOUR ? { ...base, at: t.createdAt, state: "working", line: [w("Doing it now"), ...app] }
      : { ...base, at: did.at(-1)!.at, state: "done", line: [w("Done"), ...app] };
  }
  if (t.state === "cancelled") {
    return half ?? (ranOut(t, c.now) ? { ...base, at: t.updatedAt, state: "failed", line: [w("Ran out of time"), ...app] }
      : { ...base, at: t.updatedAt, state: "stopped", line: [w(t.steps.at(-1)?.text === "Stopped" ? "You stopped it" : "You said no"), ...app], ...inApp });
  }
  // The change was made and only the answer about it failed: "didn't go through" would have them do it twice.
  const made = did.length > 0 && did.length === calls.length && (!waited || did.some((x) => x.yes));
  if (t.state === "failed" && !made) return half ?? (waited || calls.length ? { ...base, at: t.updatedAt, state: "failed", line: [w("Didn't go through"), ...app], ...inApp } : null);
  if (lost && !made) return half ?? { ...base, at: t.updatedAt, state: "failed", line: [w("Didn't go through"), ...app], ...inApp };
  if (!did.length) return null;
  const only = new Set(did.map((x) => x.app));
  return { ...base, at: t.updatedAt, state: "done", line: [w(did.some((x) => x.yes) ? "Done, you said yes" : "Done"), ...app], ...(only.size === 1 ? { app: [...only][0]! } : {}) };
}

// ===================================================================== a payment, and something that is missing (both from Talk's turns)

/** A payment to press, and a thing an ask was missing, are asked for this long: nothing says whether the first was paid somewhere else. */
export const ASK_MS = DAY;

/** A bill they said they paid no longer ago than this before its day is that bill: a week's bill is not answered by last week's. */
export const PAID_MS = 3 * DAY;

/** One payment by its name and its payee, however either was typed. */
export const owedKey = (what: string, payee: string | undefined): string => (payee?.trim() ? `${named(what)}|${named(payee)}`.toLowerCase() : "");

/** Who it was to, where that is not already its name. */
const payeeOf = (payee: string, title: string): Line => (payee && payee.toLowerCase() !== title.toLowerCase() ? [v(payee)] : []);

function paidRow(e: FeedEvent, c: Ctx): Row {
  if (e.kind !== "paid") return null;
  const payee = trim(e.payee, 40);
  const title = named(e.title) || up(payee);
  // "You paid" is their word for it: X0 never sees a payment go through.
  return { id: `pay:${e.id}`, kind: "pay", ref: e.id, group: "pay", bot: c.bot(e.bot), title, at: e.at, state: "done", line: [w("You paid"), ...payeeOf(payee, title)], owed: owedKey(title, e.payee), open: page(SCREENS.approve, { receipt: e.id }) };
}

/** What an ask was missing, in a word (needs.ts). */
function missing(kind: string, app: string | undefined): Phrase {
  if (kind === "github") return w("Connect {app} to carry on", { app: "GitHub" });
  if (kind === "app") return app ? w("Connect {app} to carry on", { app }) : w("Connect the app to carry on");
  if (kind === "site") return app ? w("Connect {app} to carry on", { app }) : w("Connect the site to carry on");
  return w(kind === "birth" ? "Needs your birth details" : kind === "birth_person" ? "Needs their birth details" : kind === "mail_setup" ? "Needs a mail address" : "Something is missing");
}

/** The payment a turn filled in: Talk keeps its link by itself, a bot's own chat among what the turn opens. */
const payOf = (t: ChatTurn): ReturnType<typeof upiOf> => { const link = t.did?.upi ?? t.opens.find((x) => /^upi:/i.test(x.url))?.url; return link ? upiOf(link) : null; };

function turnRows(c: Ctx): WorkItem[] {
  const out: WorkItem[] = [];
  // One receipt answers one payment: the one it was for (screens/shell/approvePay.ts names it so), and what is owed to the same person for something else still waits.
  const paid = (c.events ?? []).filter((e) => e.kind === "paid");
  const receipt = (at: number, name: string, note: string): boolean => {
    const i = paid.findIndex((e) => e.at >= at && e.payee === name && named(e.title) === named(note || `Payment to ${name}`));
    if (i >= 0) paid.splice(i, 1);
    return i >= 0;
  };
  const chats = [{ bot: "", turns: c.turns ?? [] }, ...(c.elsewhere ?? [])];
  for (const { bot, turns } of chats) turns.forEach((t, n) => {
    if (t.role !== "bot" || c.now - t.at >= ASK_MS) return;
    const slug = t.by?.slug ?? (bot || "tailzu");
    // The last thing they said before it: Talk picks an ask up again by itself (talkResume.ts), and then its own turn stands between.
    const said = turns.slice(0, n).filter((x) => x.role === "me").at(-1)?.text ?? "";
    const upi = payOf(t);
    // Put right in the next message ("sorry, 540"), the newer link is the payment.
    const again = !!upi && turns.slice(n + 1).some((x) => { const u = payOf(x); return !!u && u.name === upi.name && named(u.note) === named(upi.note); });
    if (upi && !again && !receipt(t.at, upi.name, upi.note)) {
      const title = named(upi.note) || named(upi.name);
      out.push({
        id: `upi:${t.id}`, kind: "pay", ref: t.id, group: "pay", bot: c.bot(slug), title, at: t.at, until: t.at + ASK_MS, state: "needs",
        line: [w("Waiting for you to pay"), ...payeeOf(trim(upi.name, 40), title)], owed: owedKey(title, upi.name), open: page(SCREENS.approve, { upi: upi.link, bot: slug }),
      });
    }
    // Only while it is the newest thing said: once they have gone on, Talk will not pick the ask up by itself any more (talkResume.ts).
    // What a job X0 does by itself lacks is said on its own turn in Talk: whether it still lacks it is the job's to know, not the turn's.
    const need = !bot && n === turns.length - 1 ? needFromKey(t.did?.need) : null;
    if (need) {
      out.push({
        id: `need:${t.id}`, kind: "need", ref: [need.kind, need.ref].filter(Boolean).join(":"), group: "apps", bot: c.bot(slug), title: named(said) || named(t.text), at: t.at,
        until: t.at + ASK_MS, state: "needs", line: [missing(need.kind, need.ref && (need.kind === "app" || need.kind === "site") ? c.appName?.(need.ref) : undefined)],
      });
    }
  });
  return out;
}

// ===================================================================== a routine: what it brought, and one that stopped

const slugOf = (b: WorkRoutine["bot"]): string => (typeof b === "string" ? b : b?.slug) || "tailzu";
/** A routine that paused itself is asked about for a week, then it is only in the list of what repeats. */
const PAUSED_MS = 7 * DAY;

function routineRows(r: WorkRoutine, c: Ctx): WorkItem[] {
  const bot = c.bot(slugOf(r.bot));
  const title = named(r.task);
  const last = r.last && r.last.at ? r.last : null;
  // A run that stopped for a yes in an app is that yes's own row, not an answer.
  // And one row a run, not one a routine: clearing Monday's answer says nothing about next Monday's.
  const run: WorkItem[] = !last || last.status === "needs" ? [] : [{
    id: `run:${r.id}:${last.at}`, kind: "run", ref: r.id, group: "plan", bot, title, at: last.at,
    ...(last.status === "failed" ? { state: "failed" as const, line: [w("Didn't finish")] } : { state: "done" as const, line: [w("Answer ready")] }),
  }];
  if (r.status !== "on" && r.pausedWhy && last && c.now - last.at < PAUSED_MS) {
    // Run by hand since, and it worked: that is an answer, and what is left to ask is whether to turn it on again.
    const works = last.status === "done";
    const gone = /was deleted/.test(r.pausedWhy);
    const n = /after (\d+) runs/.exec(r.pausedWhy)?.[1];
    return [...(works ? run : []), {
      id: `routine:${r.id}`, kind: "routine", ref: r.id, group: "plan", bot, title, at: last.at, state: "needs", open: page(SCREENS.routine, { id: r.id }),
      line: [gone ? w("Its bot is gone. Pick another") : works ? w("Works again, but it's still paused") : n ? w("Paused, it didn't work {n} times in a row", { n }) : w("Paused, it didn't work")],
      ...(gone ? { gone: true as const } : {}),
    }];
  }
  return run;
}

/** Xode's standing work, stopped by itself: asked about for a week, as a routine is. Its own page says what stopped it. */
const standingRow = (s: WorkStanding, c: Ctx): Row => (s.status === "on" || !s.pausedWhy || !s.lastAt || c.now - s.lastAt >= PAUSED_MS ? null : {
  id: `code:${s.id}`, kind: "routine", ref: s.id, group: "code", bot: c.bot("code"), title: named(s.task), at: s.lastAt, state: "needs",
  line: [w("Stopped, it couldn't start"), ...(s.project ? [v(trim(s.project, 30))] : [])], open: page(SCREENS.activityOne, { id: `code:${s.id}` }),
});

// ===================================================================== a task on their own computer, and a page being watched

function computerRow(t: WorkComputer, c: Ctx): Row {
  const base = { id: `computer:${t.id}`, kind: "computer" as const, ref: t.id, group: "apps" as const, bot: c.bot("tailzu"), title: named(t.goal) };
  const ended = t.endedAt ?? t.updatedAt;
  // Which of theirs, when there is more than one to mean.
  const says = (words: string): Line => [w(words), ...(t.computerName ? [v(trim(t.computerName, 40))] : [])];
  switch (t.state) {
    case "which": return { ...base, at: t.createdAt, state: "needs", line: [w("Which computer should do it?")] };
    // A week, and it is over in the store too (computer/tasks.ts overOf).
    case "waiting": return { ...base, at: t.createdAt, state: "held", line: says("Waiting for your computer") };
    case "starting": case "running":
      return c.now - t.updatedAt < 3 * HOUR ? { ...base, at: t.createdAt, state: "working", line: says("Working on your computer") }
        : { ...base, at: t.updatedAt, state: "failed", line: says("Didn't finish on your computer") };
    case "done": return { ...base, at: ended, state: "done", line: says("Done on your computer") };
    // It stopped, and it has ended: nothing here can answer it. Either nobody gave the yes it wanted there, or its time was up.
    case "needs": return { ...base, at: ended, state: "failed", line: says(/^(?:deadline|timeout)/.test(t.why ?? "") ? "Ran out of time on your computer" : "Your computer needed a yes") };
    case "failed": return { ...base, at: ended, state: "failed", line: says(t.why === "expired" ? "Never started on your computer" : t.why === "lost" ? "Didn't finish on your computer" : "Couldn't do it on your computer") };
    // Let go before any computer had it: it was asked again, or never answered. Nothing happened.
    case "cancelled": return t.why === NOT_CHOSEN ? null : { ...base, at: ended, state: "stopped", line: says("You stopped it") };
  }
}

/** A page X0 reads for them now and then. It is being watched only while it is read: what nobody read for too long has ended, in the store as well (sites/life.ts). */
function siteRow(s: WorkSite, c: Ctx): Row {
  // Never read: there is nothing to say of it, neither that it is watched nor that it was.
  if (!s.readAt || s.state === "stopped") return null;
  const said = trim(s.line, 60);
  const base = { id: `site:${s.id}`, kind: "site" as const, ref: s.id, group: "apps" as const, bot: c.bot("tailzu"), title: named(s.label) || s.site, at: s.readAt };
  if (s.state === "lost") return { ...base, state: "failed", line: [w("Can't read it any more"), v(s.site)] };
  // At the time it was read last: that is when the checking stopped, and what the page said then is no news now (its own page still has it).
  if (s.state === "ended") return { ...base, state: "done", quiet: true, line: [w("Stopped checking"), v(s.site)] };
  const where: Line = [said && !sumIn(said) ? v(said) : w(s.state === "done" ? "Finished" : "Being watched"), v(s.site)];
  return { ...base, state: s.state === "done" ? "done" : "working", line: where };
}

/** Bought through X0's own checkout. What was paid is on the site's page and nowhere here. */
function orderRow(o: WorkOrder, c: Ctx): Row {
  const title = named(o.title);
  return {
    id: `order:${o.id}`, kind: "order", ref: o.site, group: "pay", bot: c.bot("tailzu"), title: title && !MONEY.test(title) ? title : o.name, at: o.at, state: "done",
    line: [w("Order placed"), ...(title && !MONEY.test(title) ? [v(o.name)] : [])], open: page(SCREENS.sitePortrait, { site: o.site }),
  };
}

// ===================================================================== made for them: films, pictures, 3D, a video worked on, pages, bots

/** The director writes in one go: a script still "being written" after this was lost with the server that wrote it. */
const WRITING_MS = 10 * MIN;
/** Nothing on a film moves for this long: it will not. */
const FILM_MS = DAY;
/** Past today's limit it goes on tomorrow. Not the day after either, and "tomorrow" is not what is happening to it. */
const LIMIT_MS = 2 * DAY;

/** "0:30", "1:05": how long it plays. */
export const playing = (seconds: number): string => {
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

function filmRow(f: WorkFilm, c: Ctx): Row {
  const base = {
    id: `film:${f.id}`, kind: "film" as const, ref: f.id, group: "made" as const, bot: c.bot("cinema"), title: named(f.title), open: page(SCREENS.cinemaFilm, { f: f.id }),
    ...(f.poster ? { thumb: f.poster } : {}),
  };
  const quiet = c.now - f.updatedAt;
  if (f.status === "done") return { ...base, at: f.updatedAt, state: "done", line: [w("Film ready"), ...(f.seconds >= 1 ? [v(playing(f.seconds))] : [])] };
  if (f.status === "failed") return { ...base, at: f.updatedAt, state: "failed", line: [w("Couldn't be made")] };
  if (f.status === "stopped") return { ...base, at: f.updatedAt, state: "stopped", line: [w("You stopped it")] };
  if (f.hold === "shot") return { ...base, at: f.updatedAt, state: "needs", line: [w("A shot needs a look")] };
  if (f.hold === "budget") return quiet < LIMIT_MS ? { ...base, at: f.updatedAt, state: "held", line: [w("Goes on tomorrow")] } : { ...base, at: f.updatedAt, state: "failed", line: [w("Didn't finish")] };
  if (f.status === "script") return { ...base, at: f.updatedAt, state: "needs", line: [w("Script ready"), w("read it and say go")] };
  if (f.status === "board") return { ...base, at: f.updatedAt, state: "needs", line: [w("Storyboard ready"), w("look it over and say go")] };
  if (quiet > (f.status === "writing" ? WRITING_MS : FILM_MS)) return { ...base, at: f.updatedAt, state: "failed", line: [w("Didn't finish")] };
  const doing = f.status === "writing" ? "Writing the script" : f.status === "boarding" ? "Drawing the storyboard" : f.status === "cutting" ? "Cutting it" : "Filming";
  return {
    ...base, at: f.createdAt, state: "working", line: [w(doing)],
    ...(f.status === "rendering" && f.shots ? { progress: { at: Math.min(f.done, f.shots), of: f.shots } } : {}),
  };
}

const PICTURE: Readonly<Record<string, string>> = {
  portrait: "Made a portrait", product: "Made a product photo", poster: "Made a poster", illustration: "Made an illustration", logo: "Made a logo", edit: "Changed a picture",
};

const pictureRow = (p: WorkPicture, c: Ctx): Row => ({
  id: `picture:${p.id}`, kind: "picture", ref: p.id, group: "made", bot: c.bot("cinema"), title: named(p.words), at: p.createdAt, state: "done",
  line: [w(PICTURE[p.kind] ?? "Made a picture")], thumb: p.url,
});

/** A 3D thing is one row however many versions it had: the newest. */
function sceneRows(list: readonly WorkScene[], c: Ctx): WorkItem[] {
  const newest = new Map<string, WorkScene>(), built = new Map<string, WorkScene>();
  for (const s of list) {
    const key = s.creation || s.id;
    if (!newest.has(key) || newest.get(key)!.createdAt < s.createdAt) newest.set(key, s);
    if (s.status === "done" && (!built.has(key) || built.get(key)!.createdAt < s.createdAt)) built.set(key, s);
  }
  return [...newest.values()].map((s): WorkItem => {
    // It is asked for with every change so far under it (screens/bots/cinema3d.ts): it is still the thing they asked for first.
    const row = (x: WorkScene) => ({ id: `scene:${x.id}`, kind: "scene" as const, ref: x.id, group: "made" as const, bot: c.bot("cinema"), title: named(x.ask.split(/\n\s*Change: /)[0]), open: page(SCREENS.cinemaScene, { s: x.id }) });
    const base = row(s), kept = built.get(s.creation || s.id);
    if (s.status === "done") return { ...base, at: s.updatedAt, state: "done", line: [w("Built in 3D")] };
    if (s.status === "failed" || c.now - s.updatedAt > HOUR) return kept ? { ...row(kept), at: s.updatedAt, state: "failed", line: [w("The last change didn't finish")] } : { ...base, at: s.updatedAt, state: "failed", line: [w("Couldn't finish building it")] };
    return { ...base, at: s.createdAt, state: "working", line: [w("Building it in 3D")] };
  });
}

/** A video of theirs worked on longer than this was lost with the server that worked on it. */
const VIDEO_MS = DAY;
const VIDEO = {
  subs: { doing: "Writing the subtitles", done: "Subtitles ready", screen: SCREENS.cinemaSubs, key: "s" },
  dub: { doing: "Dubbing it", done: "Dubbed", screen: SCREENS.cinemaDub, key: "d" },
  watch: { doing: "Watching it", done: "Watched, with what to change", screen: SCREENS.cinemaWatch, key: "c" },
} as const;

function videoRow(kind: keyof typeof VIDEO, x: WorkVideo, c: Ctx): Row {
  const say = VIDEO[kind];
  const base = {
    id: `${kind}:${x.id}`, kind, ref: x.id, group: "made" as const, bot: c.bot("cinema"), open: page(say.screen, { [say.key]: x.id }), ...nameOr(x.name, "Your video"),
  };
  const language: Line = x.language ? [w(x.language)] : [];
  if (x.state === "done") return { ...base, at: x.doneAt || x.createdAt, state: "done", line: [w(say.done), ...language] };
  if (x.state === "failed" || c.now - x.createdAt > VIDEO_MS) return { ...base, at: x.doneAt || x.createdAt, state: "failed", line: [w("Didn't finish")] };
  return { ...base, at: x.createdAt, state: "working", line: [w(say.doing), ...language] };
}

const PAGE: Readonly<Record<string, string>> = { markdown: "Made a document", mermaid: "Made a diagram", svg: "Made a drawing" };

/** By the day it was made: sharing its link or mending a word in it is not making it. */
function pageRow(p: WorkPage, c: Ctx): Row {
  // An older chart is named by our own words to the model (front/handlers.ts).
  const title = named(p.title.replace(/^A chart \(use recharts\) of the numbers in this: /, "")) || "Page";
  const line = [w(PAGE[p.type] ?? (p.type === "react" && /\bchart\b/i.test(title) ? "Made a chart" : "Made a page"))];
  return { id: `page:${p.id}`, kind: "page", ref: p.id, group: "made", bot: c.bot("code"), title, at: p.createdAt, state: "done", line, open: page(SCREENS.design, { id: p.id }) };
}

const madeRow = (b: WorkMade, c: Ctx): Row => ({
  id: `bot:${b.slug}`, kind: "bot", ref: b.slug, group: "made", bot: c.bot(b.slug), title: named(b.name), at: b.createdAt, state: "done", line: [w("New bot")], open: page(SCREENS.bot, { slug: b.slug }),
});

// ===================================================================== meetings: a call the bot was in, a recording, a room, a call of their own

/** Writing the notes of a call takes minutes. An hour on, the server that wrote them is gone. */
const NOTES_MS = HOUR;
/** Nobody waits outside a call this long. */
const DOOR_MS = 30 * MIN;
/** A planned call the bot has not been let into, or heard of, this long after its time will not be joined any more. */
export const CALL_LATE_MS = 30 * MIN;
/** No call lasts this long: the word that it ended was lost. */
const CALL_MS = 12 * HOUR;
const RECORDING_MS = 4 * HOUR;
const LEFT_MS = 6 * HOUR;

/** "4 to-dos · 2 decisions · 42 min": what was found, and nothing about what was not looked for. */
function found(n: Pick<WorkNote, "todos" | "decisions"> | undefined, ms: number): Line {
  const got: Line = [...(n?.todos ? [count(n.todos, "{n} to-do", "{n} to-dos")] : []), ...(n?.decisions ? [count(n.decisions, "{n} decision", "{n} decisions")] : [])];
  return [...(got.length ? got : [w("Notes ready")]), ...lasted(ms)];
}

/** Notes that are not there: being written, or they never came. */
const written = <T extends object>(n: WorkNote, ended: number, base: T, c: Ctx) => (n.status === "organising" && c.now - Math.max(ended, n.updatedAt ?? 0) < NOTES_MS
  ? { ...base, at: ended, state: "working" as const, line: [w("Writing the notes")] } : { ...base, at: ended, state: "failed" as const, line: [w("The notes didn't finish")] });

function meetingRow(m: WorkMeeting, note: WorkNote | undefined, c: Ctx): Row {
  const base = { id: `meeting:${m.id}`, kind: "meeting" as const, ref: m.id, group: "meet" as const, bot: c.bot("mail"), open: page(SCREENS.meetMeeting, { m: m.id }), ...nameOr(m.title, "A meeting") };
  const ended = m.endedAt ?? m.startedAt ?? m.at;
  const ran = m.startedAt && m.endedAt ? m.endedAt - m.startedAt : (note?.seconds ?? 0) * 1000;
  switch (m.status) {
    case "scheduled": return m.joinAt != null && c.now - m.joinAt > CALL_LATE_MS ? { ...base, at: m.joinAt, state: "failed", line: [w("X0 didn't get into the call")] } : null;
    case "joining": return c.now - m.at < DOOR_MS ? { ...base, at: m.at, state: "working", line: [w("Joining the call")] } : null;
    case "waiting":
      return c.now - m.at < DOOR_MS ? { ...base, at: m.at, state: "needs", until: m.at + DOOR_MS, line: [w("X0 is at the door. Let it in from the call")] }
        : { ...base, at: m.at + DOOR_MS, state: "failed", line: [w("Nobody let it in")] };
    // Since when, not for how long: a number of minutes is wrong a minute later.
    case "in_call": { const since = m.startedAt ?? m.at; return c.now - since > CALL_MS ? { ...base, at: since, state: "failed", line: [w("The notes didn't finish")] } : { ...base, at: since, state: "working", line: [w("In the call since {time}", { time: clock(since, c.tz) })] }; }
    case "ended":
      return c.now - ended < NOTES_MS ? { ...base, at: ended, state: "working", line: [w("Writing the notes")] }
        : { ...base, at: ended, state: "failed", line: [w("The notes didn't finish")] };
    case "done":
      if (note && note.status !== "ready") return written(note, ended, base, c);
      return { ...base, at: ended, state: "done", line: m.noteId ? found(note, ran) : [w("Nobody spoke")] };
    // Put out of a call it had heard: what was said until then is written up all the same.
    case "failed": return note?.status === "ready" ? { ...base, at: ended, state: "done", line: found(note, ran) } : { ...base, at: ended, state: "failed", line: [w(m.error?.replace(/\.$/, "") || "Couldn't join the call")] };
    // Set for later (Coming up has it), or called off: a call that was never held.
    default: return null;
  }
}

function noteRow(n: WorkNote, c: Ctx): Row {
  const base = { id: `note:${n.id}`, kind: "note" as const, ref: n.id, group: "meet" as const, bot: c.bot("tailzu"), open: page(SCREENS.note, { id: n.id }), ...nameOr(n.title, "A recording") };
  // Left behind, it is finished days later, when somebody opens Notes: it is from when it was heard.
  const heard = n.startedAt + n.seconds * 1000;
  const ended = n.endedAt && !(n.seconds && n.endedAt - heard > LEFT_MS) ? n.endedAt : heard;
  if (n.status === "recording") return c.now - n.startedAt < RECORDING_MS ? { ...base, at: n.startedAt, state: "working", line: [w("Listening")] } : null;
  if (n.status !== "ready") return written(n, ended, base, c);
  if (n.words === 0) return { ...base, at: ended, state: "done", line: [w("Nothing was heard"), ...lasted(n.seconds * 1000)] };
  return { ...base, at: ended, state: "done", line: found(n, n.seconds * 1000) };
}

function roomRow(r: WorkRoom, c: Ctx): Row {
  const base = { id: `room:${r.id}`, kind: "room" as const, ref: r.id, group: "meet" as const, bot: c.bot("tailzu"), open: page(SCREENS.roomMeeting, { m: r.id }), ...nameOr(trim(r.about, TITLE) || r.headline, "A meeting") };
  // How long it was is only known once it is read back.
  const ended = r.seconds ? r.at + r.seconds * 1000 : r.updatedAt ?? r.at;
  if (r.state === "recording") return c.now - r.at < RECORDING_MS && r.seconds >= 0 ? { ...base, at: r.at, state: "working", line: [w("Listening")] } : null;
  if (r.state === "reading" && c.now - ended < NOTES_MS) return { ...base, at: ended, state: "working", line: [w("Reading it back")] };
  if (r.state !== "read") return { ...base, at: ended, state: "failed", line: [w("Couldn't read it back")] };
  const got: Line = [...(r.agreed ? [w("{n} agreed", { n: r.agreed })] : []), ...(r.open ? [w("{n} still open", { n: r.open })] : [])];
  return { ...base, at: ended, state: "done", line: [...(got.length ? got : [w("Read back")]), ...lasted(r.seconds * 1000)] };
}

/** It goes by what it was about, as a meeting in the room does; a name with an amount in it is not one for a list. */
function videoCallRow(r: WorkVideoCall, c: Ctx): Row {
  const name = [r.headline, r.guide].find((x) => x?.trim() && !MONEY.test(x));
  const base = {
    id: `vcall:${r.id}`, kind: "vcall" as const, ref: r.id, group: "meet" as const, bot: c.bot("tailzu"), at: r.at + r.seconds * 1000, ...nameOr(name, "Video call with X0"), ...(r.thumb ? { thumb: r.thumb } : {}),
  };
  if (r.state === "writing") return { ...base, state: "working", line: [w("Writing it up")] };
  return { ...base, state: "done", line: [...(name ? [w("Video call")] : []), ...(r.pics ? [count(r.pics, "{n} picture", "{n} pictures")] : []), ...(lasted(r.seconds * 1000).length ? lasted(r.seconds * 1000) : [w("Under a minute")])] };
}

function callRow(r: WorkRoomCall, note: WorkNote | undefined, c: Ctx): Row {
  if (r.status !== "live" && r.minutes < 1) return null;
  const base = {
    id: `rcall:${r.id}`, kind: "rcall" as const, ref: r.id, group: "meet" as const, bot: c.bot("mail"), at: r.lastAt, ...nameOr(r.title, "A call"),
    ...(r.business ? { open: page(SCREENS.mailCall, { b: r.business, r: r.id }) } : {}),
  };
  // Nobody talks for this long: everybody left, and the word of it was lost.
  if (r.status === "live") return Math.max(r.minutes * MIN, c.now - r.lastAt) < CALL_MS ? { ...base, state: "working", line: [w("On now")] } : r.minutes ? { ...base, state: "done", line: [w("Call")] } : null;
  if (note?.status === "ready" && note.words !== 0) return { ...base, open: page(SCREENS.note, { id: note.id }), state: "done", line: found(note, r.minutes * MIN) };
  return { ...base, state: "done", line: [w("Call"), ...lasted(r.minutes * MIN)] };
}

// ===================================================================== mail: the replies that wait, and what was answered

/** The mail service names this many and no more: a number would be a wrong one. */
const MAIL_MOST = 50;

function mailRows(m: WorkMail, c: Ctx): WorkItem[] {
  const bot = c.bot("mail");
  const out: WorkItem[] = [];
  const box = (business?: string): FeedOpen => page(SCREENS.bot, { slug: "mail", ...(business ? { b: business } : {}) });
  // What only they can answer stands by itself, however many drafts wait beside it: a draft can wait, a customer who wants their money back cannot.
  const theirs = m.waiting.filter((r) => !r.drafted).slice(0, 3);
  const rest = m.waiting.filter((r) => !theirs.includes(r));
  for (const r of rest.length === 1 ? m.waiting : theirs) {
    out.push({
      id: `mail:${r.business}:${r.id}`, kind: "mail", ref: String(r.id), group: "mail", bot, title: named(r.title) || named(r.from), at: r.at, state: "needs",
      line: [w(r.drafted ? "A draft waits for you" : "Needs you to answer"), ...(r.from ? [v(trim(r.from, 40))] : [])], open: page(SCREENS.mailReply, { b: r.business, run: String(r.id) }),
    });
  }
  if (rest.length > 1) {
    const n = rest.length;
    // What they are about is the line: a count alone says nothing about whether it can wait.
    const about = rest.slice(0, 4).map((r) => trim(r.title || r.from, 60)).filter(Boolean).join(", ");
    out.push({
      id: "mail:waiting", kind: "mail", ref: "waiting", group: "mail", bot, ...(m.waiting.length < MAIL_MOST ? { title: `${n} replies wait for you`, head: w("{n} replies wait for you", { n }) } : { title: "Many replies wait for you", head: w("Many replies wait for you") }),
      at: Math.max(...rest.map((r) => r.at)),
      state: "needs", line: about ? [v(about)] : [], open: box(rest[0]!.business),
    });
  }
  // One row for all it answered, and only the last day's: that is what the mail service counts. Named by today, so hiding it is for today.
  if (m.answered > 0) {
    out.push({
      id: `maild:${dayKey(c.now, c.tz)}`, kind: "maild", ref: "day", group: "mail", bot, title: "Mail", head: w("Mail"), at: startOfDay(c.now, c.tz), state: "done", line: [count(m.answered, "{n} email answered for you since yesterday", "{n} emails answered for you since yesterday")],
      open: box(m.business),
    });
  }
  return out;
}

// ===================================================================== the plan: what was ticked, brought in, handed over, missed

/** Ticked: a bill is paid, a wait is sorted, the rest is done. */
function todoRow(t: WorkTodo, c: Ctx): Row {
  const title = named(t.title);
  return {
    id: `todo:${t.id}`, kind: "todo", ref: t.id, group: t.kind === "due" ? "pay" : "plan", bot: c.bot("plan"), title, at: t.doneAt, state: "done",
    line: t.kind === "due" ? [w("You paid"), ...payeeOf(trim(t.payee, 40), title)] : t.kind === "wait" ? [w("Sorted"), ...payeeOf(trim(t.who, 40), title)] : [w("Done")],
    open: page(SCREENS.planItem, { kind: "task", id: t.id }),
  };
}

const captureRow = (x: WorkCapture, c: Ctx): Row => (x.until <= c.now ? null : {
  id: `capture:${x.id}`, kind: "capture", ref: x.id, group: "plan", bot: c.bot("plan"), title: named(x.label), at: x.at, until: x.until, state: "needs",
  line: [count(x.n, "{n} thing, not added yet", "{n} things, not added yet"), ...(x.about && !MONEY.test(x.about) ? [v(trim(x.about, 60))] : [])], adds: { sure: x.sure, of: x.n }, open: page(SCREENS.planCapture, { id: x.id }),
});

const addedRow = (x: WorkAdded, c: Ctx): Row => (x.n < 1 ? null : {
  id: `capture:${x.id}`, kind: "capture", ref: x.id, group: "plan", bot: c.bot("plan"), title: named(x.label), at: x.at, state: "done",
  line: [count(x.n, "{n} thing added to your plan", "{n} things added to your plan")], open: page(SCREENS.planCapture, { id: x.id }),
});

/** Which follow a card is about ("pf:<follow>:<n>"). */
const followOf = (x: NeedsCard): string | undefined => /^pf:([0-9a-f-]{36}):\d+$/.exec(x.item)?.[1];

/** A question of Nudj's own: said as a row by the card itself (planNeeds.ts CardRow), its buttons, and until when it matters. */
function cardRow(x: NeedsCard, c: Ctx): Row {
  if (x.until <= c.now || !x.buttons.length) return null;
  const r = x.row;
  const follow = followOf(x);
  const about = r?.about ?? (/^pt:/.test(x.item) ? x.item : undefined);
  return {
    id: `ask:${x.key}`, kind: "ask", ref: x.item, group: "plan", bot: c.bot("plan"), at: 0, until: x.until, state: "needs",
    ...(r?.head ? { title: phraseText(r.head), head: r.head } : { title: named(r?.title || x.question) }),
    line: r ? r.line : x.reason ? [v(trim(x.reason, TITLE))] : [], ...(r?.when ? { when: r.when } : {}), ...(x.message ? { ask: x.message } : {}), ...(x.person ? { person: x.person } : {}),
    act: { item: x.item, key: x.key, buttons: x.buttons.slice(0, 2) }, ...(about ? { about } : {}),
    ...(follow ? { open: page(SCREENS.planFollow, { follow }) } : /^pt:/.test(x.item) ? { open: page(SCREENS.planItem, { kind: "task", id: x.item.slice(3) }) } : {}),
  };
}

/** Somebody asks to be put on their plan. It waits until it is answered: nothing ends it but an answer, or the one who asked taking it back. */
function shareRow(x: WorkShare, c: Ctx): Row {
  const who = trim(x.name, 30);
  const about = trim(x.about, 60);
  return {
    id: `share:${x.id}`, kind: "share", ref: x.id, group: "plan", bot: c.bot("tailzu"), title: `${who} is asking for your plan`, head: w("{who} is asking for your plan", { who }), at: x.at,
    state: "needs", line: [about ? w("For {about}", { about }) : w(x.can ? "They'd use the same month as you" : "You don't have a plan yet")], person: { look: x.look, name: who }, ...(x.can ? { shares: true as const } : {}),
  };
}

/** What came of an item someone else was to do. What is asked of this person about it is Nudj's card (cardRow), never this. */
function followRow(f: FeedFollow, c: Ctx): Row {
  const who = trim(f.who, 30);
  const base = {
    id: `follow:${f.follow}:${f.what}`, kind: "follow" as const, ref: f.follow, group: "plan" as const, bot: c.bot("plan"), title: named(f.title), at: f.at,
    open: page(SCREENS.planFollow, { follow: f.follow }), ...(f.item ? { about: f.item } : {}),
  };
  if (f.what === "done_by") return { ...base, state: "done", line: [w("{who} said done", { who })] };
  return { ...base, state: "failed", line: [f.what === "missed" ? w("Nobody said done") : w("{who} can't do it", { who })] };
}

const missedRow = (x: FeedCall, c: Ctx): Row => ({
  id: `call:${x.id}`, kind: "call", ref: x.id, group: "plan", bot: c.bot("plan"), title: named(x.line), at: x.at, state: "failed", line: [w("Missed call from X0")],
  open: page(SCREENS.planCall, { call: x.id, state: "missed" }), ...(x.item ? { about: x.item } : {}),
});

// ===================================================================== all of it

const rowsOf = <T>(list: readonly T[] | undefined, rule: (x: T, c: Ctx) => Row | WorkItem[], c: Ctx): WorkItem[] =>
  (list ?? []).flatMap((x) => { const r = rule(x, c); return Array.isArray(r) ? r : r ? [r] : []; });

/**
 * EVERY PIECE OF WORK, ONE ROW EACH, THE LATEST FIRST. What speaks for something else takes its place here: a meeting for its notes, someone's
 * "done" for the to-do it ticked, an open question for the news that led to it. What needs the plan beside it is joined in activityBoard.ts.
 */
export function workFrom(input: WorkInput): WorkItem[] {
  const asked = new Map<string, string>();
  for (const t of [...(input.turns ?? []), ...(input.elsewhere ?? []).flatMap((x) => x.turns)]) for (const a of t.approvals ?? []) if (a.taskId && a.preview) asked.set(a.taskId, a.preview);
  const c: Ctx = { ...input, asked, bot: (slug) => ({ slug, ...input.look(slug) }) };

  const notes = new Map((input.notes ?? []).map((n) => [n.id, n]));
  const spoken = new Set([...(input.meetings ?? []), ...(input.calls ?? [])].map((m) => m.noteId).filter((id): id is string => !!id));
  const open = new Set((input.cards ?? []).map(followOf));
  const follows = rowsOf((input.follows ?? []).filter((f) => !open.has(f.follow)), followRow, c);
  const theirs = new Set(follows.filter((x) => x.state === "done").map((x) => x.about));

  // A bill they paid from Talk is ticked by that (billPaid.ts): the payment is its row, and speaks for it.
  const payments = rowsOf(input.events, paidRow, c);
  const paidBy = (t: WorkTodo): WorkItem | undefined => (t.kind === "due" ? payments.find((x) => !!x.owed && !x.about && x.owed === owedKey(t.title, t.payee) && Math.abs(x.at - t.doneAt) < PAID_MS) : undefined);
  const todos = (input.todos ?? []).filter((t) => { const x = paidBy(t); if (x) x.about = `pt:${t.id}`; return !x && !theirs.has(`pt:${t.id}`); });

  const all: WorkItem[] = [
    ...rowsOf(input.jobs, jobRow, c), ...rowsOf(input.tasks, taskRow, c), ...payments, ...turnRows(c), ...rowsOf(input.routines, routineRows, c),
    ...rowsOf(input.computer, computerRow, c), ...rowsOf(input.sites, siteRow, c), ...rowsOf(input.orders, orderRow, c),
    ...rowsOf(input.films, filmRow, c), ...rowsOf(input.pictures, pictureRow, c), ...sceneRows(input.scenes ?? [], c),
    ...rowsOf(input.subs, (x) => videoRow("subs", x, c), c), ...rowsOf(input.dubs, (x) => videoRow("dub", x, c), c), ...rowsOf(input.watches, (x) => videoRow("watch", x, c), c),
    ...rowsOf(input.pages, pageRow, c), ...rowsOf(input.made, madeRow, c),
    ...rowsOf(input.meetings, (m) => meetingRow(m, m.noteId ? notes.get(m.noteId) : undefined, c), c), ...rowsOf((input.notes ?? []).filter((n) => !spoken.has(n.id)), noteRow, c),
    ...rowsOf(input.rooms, roomRow, c), ...rowsOf(input.videoCalls, videoCallRow, c), ...rowsOf(input.calls, (r) => callRow(r, r.noteId ? notes.get(r.noteId) : undefined, c), c), ...(input.mail ? mailRows(input.mail, c) : []),
    ...rowsOf(todos, todoRow, c), ...rowsOf(input.captures, captureRow, c), ...rowsOf(input.added, addedRow, c), ...rowsOf(input.standing, standingRow, c),
    ...rowsOf(input.cards, cardRow, c), ...rowsOf(input.shares, shareRow, c), ...follows, ...rowsOf(input.missed, missedRow, c), ...talkRows(input, c.bot),
  ];
  const one = new Map<string, WorkItem>();
  for (const x of all) if (x.title && !one.has(x.id)) one.set(x.id, x);
  return [...one.values()].sort((a, b) => b.at - a.at || a.id.localeCompare(b.id));
}
