/**
 * THE MEETING BOT'S ENGINE (docs/meet.md). A person sends their bot into a call through Recall.ai: it keeps the transcript in a note, answers
 * what people ask it (out loud through the stage page, or in the meeting's chat), keeps notes as the call goes, and when the call ends the
 * note is organised (a summary, the to-dos) and the person gets a push.
 *
 *   join(user, { url })      a bot into the call now: the row first ("joining"), then Recall's bot, asked for in the background (Recall may
 *                            be asked again for minutes when no bot is free); a live bot already in that call is answered instead
 *   schedule(user, event)    a calendar meeting's bot, kept by Recall for the meeting's start ("scheduled"); once per calendar event
 *   onStatus(body)           Recall's status webhook: joining, waiting to be let in (a push), in the call (the note is made), the call over
 *                            (the note organised, a push when it is ready), failed (a push saying why, in a few words)
 *   onLive(token, body)      the live transcript, the chat, who comes and goes. Lines go to the note in batches; a line that says the bot's
 *                            name, or a chat message to it, is a question: answered one at a time, out loud when its voice is on and the
 *                            stage is open, in the chat otherwise. "Stop" and "leave" are done at once. Answers run after it returns, so
 *                            the next event is never kept waiting; it never throws
 *   leave / cancel           the bot sent away, or a scheduled one called off
 *
 * IN A SPACE (people.ts; docs/spaces.md, the admin and the line about the admin): a space's admin sees the meetings of each member who
 * agreed to the line as it is now, with no block between them (overview's people, a meeting read only), is pushed when such a member takes
 * the bot to a meeting (space_meet), and may send the bot to a member's meeting for them (join's forUser). That meeting is the member's in
 * every way (their consent, their minutes, their settings, their note, their pushes; they are told: space_meet_sent); it names the admin
 * who sent it (by), who may also send its bot away or call it off. Never a word of what was said in a push. Nothing of it while Spaces is
 * off, since there are no people then.
 *
 * Each meeting has a secret token, in its bot's two addresses (/v1/meet/live/<token>/ and /v1/meet/stage/<token>); only its hash is kept.
 * Every model call runs as the person (privacy/aiGate.ts asPerson) and goes on their meter (usage/cost.ts chargedTo). A person's meetings are
 * capped at MEET_DAILY_MINUTES over the last 24 hours. What a meeting needs while its bot is in the call is room.ts's, in memory; after a
 * restart it is rebuilt from the row and the note. Nothing said in a meeting is logged.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Note } from "../../../shared/types/api.js";
import type { AuthedUser } from "../auth/supabase.js";
import { getConfig } from "../config.js";
import { botTopic } from "../live/topics.js";
import { livePublish } from "../live/writes.js";
import { organiseNote } from "../notes/finish.js";
import { createNote, deleteNote, getNote, updateNote } from "../notes/store.js";
import { synthesize } from "../pipeline/tts.js";
import { AI_CONSENT_TEXT, aiAllowedFor, asPerson } from "../privacy/aiGate.js";
import { getProfile } from "../profile/store.js";
import { pushEngine } from "../push/index.js";
import { addCostUsd, chargedTo, chargeUsd, ttsUsd } from "../usage/cost.js";
import { quotaBody, usageRefusal } from "../usage/metering.js";
import { brain, type Brain } from "./brain.js";
import { applyEdit } from "../brief/edit.js";
import { briefOn, briefWriter, type BriefWriter } from "../brief/role.js";
import { chatParts, recall, RECALL_USD_PER_HOUR, RecallError, type BotInput, type Hearing, type RecallBot, type RecallClient } from "./recall.js";
import {
  botIdOf, chatOf, cleanText, eventOf, FLUSH_LINES, heardOf, isLate, personOf, QUEUE_MAX, Room, WAKE_WAIT_MS, wholeOf, type Ask, type Chat, type Heard,
} from "./room.js";
import { NOW_EARLY_MS } from "./calendar.js";
import { stageHub } from "./stage.js";
import { LIVE_STATUSES, meetStore, type Meeting, type MeetSettings, type MeetStatus, type MeetStore } from "./store.js";
import { DEFAULT_BOT_NAME, MEET_SLUG, type MeetingDetail, type MeetingView, type MeetNotify, type MeetOverview, type StageHub } from "./types.js";
import { addressed, commandOf, meetingOf, type MeetingLink, type Platform } from "./words.js";

/** The meeting's token as it is kept: its SHA-256, in hex. */
export const hashToken = (token: string): string => createHash("sha256").update(token).digest("hex");

/** A refusal the routes answer as it is: its status, its words for the person, its code. */
export class MeetError extends Error {
  constructor(readonly status: number, message: string, readonly code: string) {
    super(message);
    this.name = "MeetError";
  }
}

export interface MeetServiceDeps {
  store: MeetStore;
  /** Null: the meeting bot is not set up (join answers meet_off). */
  recall: RecallClient | null;
  brain: Brain;
  /** Writes the meeting's document (src/brief, docs/brief.md). Left out: the brief is not made. */
  brief?: BriefWriter;
  stage: StageHub;
  /** A spoken answer (an mp3); the server's speech by default. */
  tts?: (text: string) => Promise<{ audio: Buffer; contentType: string }>;
  /** The push (push/index.ts's engine by default). */
  notify?: MeetNotify;
  /** The person's first name, for the bot's introduction and the stage ("" when not known). */
  ownerName?: (userId: string) => Promise<string>;
  /** This server's public address, for the bot's two addresses (PUBLIC_ORIGIN by default). */
  origin?: string;
  now?: () => number;
  /** Whether the person said yes to AI services (privacy/aiGate.ts aiAllowedFor by default). */
  aiAllowed?: (userId: string) => Promise<boolean>;
  /** A finished meeting's note organised (notes/finish.ts organiseNote, as the person and on their meter, by default). */
  organise?: (userId: string, noteId: string) => Promise<Note | null>;
  /** How long heard lines wait before they are written to the note together (8 seconds). */
  flushMs?: number;
  /** How often the notes so far are written while the call goes on (3 minutes). */
  notesEveryMs?: number;
  /** How often the whole transcript of a call heard late is asked for once it is over (30 seconds), and how many times (30: a quarter of an hour). */
  wholeEveryMs?: number;
  wholeTries?: number;
}

const DAY_MS = 24 * 60 * 60_000;
/**
 * How far ahead a bot must be asked for to be booked rather than sent now. Recall keeps a bot for a meeting asked for
 * more than ten minutes ahead (calendar.ts FROM_MIN), so a nearer time would be a bot that may never come.
 */
const SCHEDULE_LEAD_MS = 10 * 60_000;
const LIST_MAX = 200;
const RECENT_MAX = 20;
/** A space's admin sees each member's latest few meetings, and at most this many in all. */
/** New lines since the last notes pass before another is worth a model call. */
const NOTES_MIN_LINES = 8;
const ENDED_MAX = 5_000;
const OVER: ReadonlySet<MeetStatus> = new Set(["ended", "done", "failed", "cancelled"]);
/** Recall's statuses of a bot on its way into a call, or in it. */
const LIVE_EVENTS: ReadonlySet<string> = new Set(["bot.joining_call", "bot.in_waiting_room", "bot.in_call_not_recording", "bot.in_call_recording"]);
/** How far along a meeting is: a status webhook never moves it back (Recall's webhooks can arrive out of order). */
const RANK: Record<MeetStatus, number> = { scheduled: 0, joining: 1, waiting: 2, in_call: 3, ended: 4, done: 4, failed: 4, cancelled: 4 };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN = /^[A-Za-z0-9_-]{16,128}$/;
const SPEAK_HOW = "Speak naturally and clearly, like a helpful colleague in a meeting.";
const SORRY = "Sorry, I couldn't answer that just now.";
const GOODBYE = "Okay, I'm leaving the call now. Bye!";
/** Who the bot works for, as its instructions say it when the person's name is not known. */
const SOMEONE = "your user";

type EngineMsg = Parameters<NonNullable<ReturnType<typeof pushEngine>>["notify"]>[1];
/** The server's push engine, when it runs (push/index.ts). A missed push is not a lost meeting: it is on the meeting's page. */
const defaultNotify: MeetNotify = async (userId, msg) => { await pushEngine()?.notify(userId, msg as unknown as EngineMsg); };

/** The server's speech, as an mp3, on the meter of whoever's work is running (the answer's chargedTo). */
async function speakMp3(text: string): Promise<{ audio: Buffer; contentType: string }> {
  const out = await synthesize({ text, format: "mp3", instructions: SPEAK_HOW });
  // What the read really cost when the voice service said so (the realtime path), else what its characters cost on a speech model.
  addCostUsd(out.usd ?? ttsUsd(text.length + SPEAK_HOW.length));
  return out;
}

const said = (err: unknown): string => (err instanceof Error ? err.message : "error").slice(0, 200);
const countWords = (t: string): number => (t.trim() ? t.trim().split(/\s+/).length : 0);
/** When a meeting happens or happened: its start, else when it is booked for, else when it was made. */
const whenOf = (m: Meeting): number => m.startedAt ?? m.joinAt ?? m.createdAt;
/** Someone a space's admin may send the bot for (people.ts membersOf). */
type Member = { userId: string; name: string; spaceId: string };

/** One meeting as the person sees it: never the bot's id or the meeting's token. */
function viewOf(m: Meeting): MeetingView {
  return {
    id: m.id, title: m.title, platform: m.platform, url: m.url, status: m.status, voice: m.voice, source: m.source, joinAt: m.joinAt,
    startedAt: m.startedAt, endedAt: m.endedAt, createdAt: m.createdAt, noteId: m.noteId, participants: [...m.participants], error: m.error, liveNotes: m.liveNotes,
    ...(m.brief ? { brief: m.brief } : {}),
  };
}

/** What the bot writes in the chat as it joins: who it is, and how to ask it or send it away. */
function introLine(botName: string, owner: string, late = false): string {
  const forWhom = owner ? `, taking notes for ${owner}` : ", taking notes for this call";
  // It hears minutes behind: its name said out loud would be answered long after.
  if (late) return `Hi, I'm ${botName}${forWhom}. Write "${botName}" and your question here to ask me something. Write "${botName}, leave" to send me away.`.slice(0, 500);
  return `Hi, I'm ${botName}${forWhom}. Say "${botName}" or message me here to ask me something. Say "${botName}, leave" to send me away.`.slice(0, 500);
}

/** Why a bot could not join or stay, in a few words for a person, from Recall's sub_code. */
function whyFailed(subCode: string): string {
  const s = subCode.toLowerCase();
  if (s.includes("waiting_room") || s.includes("timeout_exceeded_waiting")) return "Nobody let it in.";
  if (s.includes("not_found") || s.includes("invalid")) return "The meeting link didn't work.";
  if (s.includes("denied") || s.includes("kicked") || s.includes("removed")) return "It was removed from the call.";
  return "It couldn't join the meeting.";
}

/** What Recall said when it would not take a bot, already in words for a person; anything else, plainly. */
const failText = (err: unknown): string => (err instanceof RecallError ? err.message : "It couldn't join the meeting.");

/** Recall's refusals as the routes answer them. */
async function viaRecall<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    if (err instanceof RecallError) throw new MeetError(err.status, err.message, err.code);
    throw err;
  }
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const str = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" && Number.isFinite(v) ? String(v) : "");

export class MeetService {
  private readonly store: MeetStore;
  private readonly recall: RecallClient | null;
  private readonly brain: Brain;
  private readonly brief: BriefWriter | null;
  private readonly stage: StageHub;
  private readonly tts: (text: string) => Promise<{ audio: Buffer; contentType: string }>;
  private readonly notify: MeetNotify;
  private readonly ownerName: (userId: string) => Promise<string>;
  private readonly origin: string;
  private readonly now: () => number;
  private readonly aiAllowed: (userId: string) => Promise<boolean>;
  private readonly organise: (userId: string, noteId: string) => Promise<Note | null>;
  private readonly flushMs: number;
  private readonly notesEveryMs: number;
  private readonly wholeEveryMs: number;
  private readonly wholeTries: number;

  /** The meetings with a bot in the call, by id; each token's hash to its meeting; rooms being rebuilt after a restart. */
  private readonly rooms = new Map<string, Room>();
  private readonly byHash = new Map<string, string>();
  private readonly building = new Map<string, Promise<Room>>();
  /** Meetings the person sent their bot away from (its room, when it is made, answers nothing more). */
  private readonly leavingIds = new Set<string>();
  /** Meetings being finished or failed now, so a second webhook waits for the first; and the ones this process has closed. */
  private readonly ending = new Map<string, Promise<void>>();
  private readonly ended = new Set<string>();
  /** Work still going on after its caller had its answer: a bot asked for, an answer, a note written, a write-up. */
  private readonly busy = new Set<Promise<void>>();

  constructor(d: MeetServiceDeps) {
    this.store = d.store;
    this.recall = d.recall;
    this.brain = d.brain;
    this.brief = d.brief ?? null;
    this.stage = d.stage;
    this.tts = d.tts ?? speakMp3;
    this.notify = d.notify ?? defaultNotify;
    this.ownerName = d.ownerName ?? (async () => "");
    this.origin = (d.origin ?? (process.env.PUBLIC_ORIGIN || "https://api.x0bot.com")).replace(/\/+$/, "");
    this.now = d.now ?? Date.now;
    this.aiAllowed = d.aiAllowed ?? aiAllowedFor;
    this.organise = d.organise
      ?? ((userId, noteId) => asPerson(userId, () => chargedTo(userId, "meet", () => organiseNote({ id: userId }, noteId))));
    this.flushMs = d.flushMs ?? 8_000;
    this.notesEveryMs = d.notesEveryMs ?? 180_000;
    this.wholeEveryMs = d.wholeEveryMs ?? 30_000;
    this.wholeTries = d.wholeTries ?? 30;
  }

  // ------------------------------------------------------------------ the person's

  async overview(userId: string, o: { calendar?: boolean } = {}): Promise<MeetOverview> {
    const [settings, all] = await Promise.all([this.store.settings(userId), this.store.list(userId, LIST_MAX)]);
    // A space's maker used to see every member's meetings here, and to send the bot into one for them. It does not any more
    // (docs/social.md §4): this is the person's own meetings, and nobody else's.
    const own = async (list: Meeting[]): Promise<MeetingView[]> => Promise.all(list.map((m) => this.viewFor(userId, m)));
    return {
      settings,
      botName: settings.botName || DEFAULT_BOT_NAME,
      hears: this.hearing(settings).hears,
      anyIsLate: !getConfig().MEET_DEEPGRAM,
      live: await own(all.filter((m) => LIVE_STATUSES.has(m.status))),
      upcoming: await own(all.filter((m) => m.status === "scheduled").sort((a, b) => (a.joinAt ?? a.createdAt) - (b.joinAt ?? b.createdAt))),
      // Over: done, ended, failed. A cancelled one was never held (a calendar event moved, or the person called it off).
      recent: await own(all.filter((m) => m.status === "done" || m.status === "ended" || m.status === "failed")
        .sort((a, b) => whenOf(b) - whenOf(a)).slice(0, RECENT_MAX)),
      minutesToday: Math.round(this.minutesIn(all)),
      minutesCap: getConfig().MEET_DAILY_MINUTES,
      calendar: o.calendar ?? false,
      // Both always empty now, so a build that still draws these sections draws nothing in them (docs/social.md §4).
      people: [],
      sendFor: [],
    };
  }

  /**
   * Joins in flight, by person and call. The check for a bot already there and the row that records a new one are a few awaits apart, so
   * two presses at once (a double tap, two devices) would both find nothing and send two bots: a second waits for the first instead.
   */
  private readonly joining = new Map<string, Promise<MeetingView>>();

  async join(userId: string, input: { url: string; title?: string; voice?: boolean; forUser?: string; joinAt?: number; botName?: string; hears?: "en" | "any" }): Promise<MeetingView> {
    if (!this.recall) throw new MeetError(503, "The meeting bot isn't set up on this server.", "meet_off");
    const link = meetingOf(input?.url);
    if (!link) throw new MeetError(400, "That isn't a meeting link (Google Meet, Zoom, Teams or Webex).", "bad_link");
    const key = `${userId}\u0000${link.url}`;
    const inFlight = this.joining.get(key);
    if (inFlight) return inFlight;
    const out = this.joinOnce(userId, link, input).finally(() => this.joining.delete(key));
    this.joining.set(key, out);
    return out;
  }

  private async joinOnce(userId: string, link: MeetingLink, input: { title?: string; voice?: boolean; forUser?: string; joinAt?: number; botName?: string; hears?: "en" | "any" }): Promise<MeetingView> {
    // `forUser` sent the bot into a member's meeting for them: the admin's power alone, and gone (docs/social.md §4). A build
    // that still sends it is told, rather than quietly sending the bot into the sender's own call.
    if (typeof input.forUser === "string" && input.forUser && input.forUser !== userId) {
      throw new MeetError(403, "You can send the bot only into your own meetings.", "not_your_person");
    }
    if (!(await this.aiAllowed(userId))) throw new MeetError(403, AI_CONSENT_TEXT, "ai_consent_needed");
    // The name it will show in the call, when the join card carried one: kept as the person's, so the next one has it too.
    if (typeof input.botName === "string") await this.renameBot(userId, input.botName);
    await this.keepHears(userId, input.hears);
    const at = this.scheduledFor(input.joinAt);
    const all = await this.store.list(userId, LIST_MAX);
    // One bot a call: pasting the link again answers the bot already there, or the one already waiting for that time. Asked for now, a bot
    // booked for this call within the next few minutes (auto-join books a calendar meeting's) IS the bot for it: a second would sit beside
    // it. One booked for much later is no reason to refuse sending one now.
    const soon = (m: Meeting) => at !== null || (m.joinAt ?? Infinity) - this.now() <= NOW_EARLY_MS;
    const there = all.find((m) => m.url === link.url && (LIVE_STATUSES.has(m.status) || (m.status === "scheduled" && soon(m))));
    if (there) return this.viewFor(userId, there);
    const over = await usageRefusal(userId);
    if (over) { const q = quotaBody(over); throw new MeetError(429, q.message, q.code); }
    if (this.minutesIn(all) >= getConfig().MEET_DAILY_MINUTES) {
      throw new MeetError(429, "Today's meeting time is used up. It comes back over the next day.", "meet_cap");
    }
    const { meeting, bot } = await this.prepare(userId, { link, title: input.title, voice: input.voice, source: "link", ...(at === null ? {} : { joinAt: at }) });
    await this.store.add(meeting);
    this.publish(userId);
    // Recall may answer 507 (no bot free) and be asked again for minutes: the person has the meeting at once, "joining".
    this.track(this.send(meeting, bot));
    return viewOf(meeting);
  }

  async schedule(userId: string, ev: { key: string; title: string; startMs: number; url: string; platform: Platform }): Promise<MeetingView | null> {
    if (!this.recall) return null;
    const link = meetingOf(ev.url);
    if (!link || !ev.key || !Number.isFinite(ev.startMs)) return null;
    if (await this.store.byEvent(userId, ev.key)) return null;
    if (!(await this.aiAllowed(userId))) return null;
    if (this.minutesIn(await this.store.list(userId, LIST_MAX)) >= getConfig().MEET_DAILY_MINUTES) return null;
    if (await usageRefusal(userId)) return null;
    const { meeting, bot } = await this.prepare(userId, { link, title: ev.title, source: "calendar", eventKey: ev.key, joinAt: ev.startMs });
    try {
      await this.store.add(meeting);
    } catch (err) {
      // The same event, scheduled a moment ago by another pass.
      if (/already scheduled/i.test(said(err))) return null;
      throw err;
    }
    let row: Meeting = meeting;
    try {
      // A bot asked for more than ten minutes ahead is kept for the meeting: Recall answers at once.
      const made = await this.recall.createBot(bot);
      row = (await this.store.update(meeting.id, { botId: made.id })) ?? { ...meeting, botId: made.id };
    } catch (err) {
      row = (await this.store.update(meeting.id, { status: "failed", error: failText(err), endedAt: this.now() }).catch(() => null)) ?? row;
    }
    this.publish(userId);
    return viewOf(row);
  }

  /** Their own meeting, and nobody else's. */
  async meeting(viewer: string, id: string): Promise<MeetingDetail | null> {
    const m = UUID.test(id) ? await this.store.get(id) : null;
    if (!m) return null;
    if (m.userId === viewer) return { meeting: await this.viewFor(viewer, m), asks: await this.store.asks(id) };
    // Nobody else's meeting, whoever made whichever space (docs/social.md §4).
    return null;
  }

  /**
   * The bot leaves the call: the owner's say, or the admin's who sent it (while the owner is still theirs to look after). Its status stays
   * as it is until Recall says the call ended (bot.call_ended).
   */
  async leave(viewer: string, id: string): Promise<MeetingView> {
    const got = await this.stoppable(viewer, id);
    if (!got) throw new MeetError(404, "No such meeting.", "not_found");
    const { m } = got;
    if (!LIVE_STATUSES.has(m.status)) return this.viewFor(viewer, m);
    if (!m.botId) {
      // Recall has not answered yet (no bot was free, and it is being asked again): the meeting is called off now, its bot when it comes.
      const row = (await this.store.update(m.id, { status: "cancelled", endedAt: this.now() })) ?? m;
      this.close(m.id);
      this.publish(m.userId, m.byId);
      return this.viewFor(viewer, row);
    }
    this.markLeaving(m.id);
    const botId = m.botId;
    if (this.recall) await viaRecall(() => this.recall!.leaveCall(botId));
    this.publish(m.userId, m.byId);
    return this.viewFor(viewer, m);
  }

  /** Answers out loud (when the stage is open too), or in the chat, from now on. The owner's alone. */
  async setVoice(userId: string, id: string, on: boolean): Promise<MeetingView> {
    const m = await this.own(userId, id);
    const voice = !!on;
    const row = (await this.store.update(m.id, { voice })) ?? { ...m, voice };
    const room = this.rooms.get(m.id);
    if (room) room.voice = voice;
    this.publish(m.userId, m.byId);
    return this.viewFor(userId, row);
  }

  /**
   * A scheduled meeting's bot called off; a live one sent away. The owner's say, or the admin's who sent it. False when it is neither's,
   * or is already over.
   */
  async cancel(viewer: string, id: string): Promise<boolean> {
    const got = await this.stoppable(viewer, id);
    if (!got) return false;
    const { m } = got;
    if (m.status === "scheduled") {
      const botId = m.botId;
      if (botId) await viaRecall(() => this.callOff(botId));
      await this.store.update(m.id, { status: "cancelled" });
      this.close(m.id);
      this.publish(m.userId, m.byId);
      return true;
    }
    if (LIVE_STATUSES.has(m.status)) {
      await this.leave(viewer, id);
      return true;
    }
    return false;
  }

  async saveSettings(userId: string, patch: Partial<MeetSettings>): Promise<MeetSettings> {
    const cur = await this.store.settings(userId);
    const p = patch ?? {};
    const next: MeetSettings = {
      autoJoin: typeof p.autoJoin === "boolean" ? p.autoJoin : cur.autoJoin,
      voice: typeof p.voice === "boolean" ? p.voice : cur.voice,
      botName: typeof p.botName === "string" ? cleanText(p.botName, 40) : cur.botName,
      ...(p.hears ?? cur.hears ? { hears: p.hears ?? cur.hears } : {}),
    };
    const saved = await this.store.saveSettings(userId, next);
    this.publish(userId);
    return saved;
  }

  /** The stage page's meeting, by its token: null when there is none, or it is over. */
  async stageFor(token: string): Promise<{ meetingId: string; botName: string; owner: string } | null> {
    if (typeof token !== "string" || !TOKEN.test(token)) return null;
    const m = await this.store.byTokenHash(hashToken(token));
    if (!m || OVER.has(m.status)) return null;
    const room = this.rooms.get(m.id);
    if (room) return { meetingId: m.id, botName: room.botName, owner: room.owner };
    const settings = await this.store.settings(m.userId);
    return { meetingId: m.id, botName: settings.botName || DEFAULT_BOT_NAME, owner: await this.owner(m.userId) };
  }

  /** Every bot of theirs called off or sent away, before the account goes. Best effort: it never throws. */
  async forAccountDelete(userId: string): Promise<void> {
    let all: Meeting[];
    try { all = await this.store.list(userId, LIST_MAX); } catch { return; }
    for (const m of all) {
      if (m.status !== "scheduled" && !LIVE_STATUSES.has(m.status)) continue;
      try {
        if (m.botId && this.recall) {
          if (m.status === "scheduled") await this.callOff(m.botId);
          else await this.recall.leaveCall(m.botId);
        }
      } catch (err) {
        console.warn(`[meet] account delete: a bot could not be called off: ${said(err)}`);
      }
      this.close(m.id);
    }
  }

  /** Resolves when the work started in the background so far has finished: for tests, and a clean shutdown. */
  async idle(): Promise<void> {
    while (this.busy.size) await Promise.all([...this.busy]);
  }

  // ------------------------------------------------------------------ Recall's status webhook

  /** Recall's status webhook. A failure to read or write the row is thrown, so Recall sends it again. */
  async onStatus(body: unknown): Promise<void> {
    const event = eventOf(body);
    const d = obj(obj(body).data);
    const bot = obj(d.bot);
    const botId = str(bot.id);
    const ref = str(obj(bot.metadata).meeting);
    let found = botId ? await this.store.byBot(botId) : null;
    if (!found && UUID.test(ref)) {
      // Its id not kept yet (Recall's answer to the Create Bot request is still on its way): the meeting it was made for.
      const byRef = await this.store.get(ref);
      if (byRef && (!byRef.botId || !botId || byRef.botId === botId)) found = byRef;
    }
    if (!found) return;
    const m: Meeting = botId && !found.botId ? ((await this.store.update(found.id, { botId })) ?? { ...found, botId }) : found;
    const subCode = str(obj(d.data).sub_code);
    // A bot on its way into a meeting that was called off (it came as the person left): it is called off too.
    if (m.status === "cancelled" && botId && LIVE_EVENTS.has(event)) {
      await this.callOff(botId).catch((err) => console.warn(`[meet] a bot could not be called off: ${said(err)}`));
      return;
    }
    switch (event) {
      case "bot.joining_call":
        await this.move(m, "joining");
        return;
      case "bot.in_waiting_room":
        if (await this.move(m, "waiting")) {
          await this.push(m.userId, {
            kind: "meet_waiting", key: `${m.id}:waiting`, vars: { title: m.title || "Your meeting", name: await this.botNameOf(m) }, data: { m: m.id },
          });
        }
        return;
      case "bot.in_call_not_recording":
      case "bot.in_call_recording":
        await this.inCall(m);
        return;
      case "bot.call_ended":
      case "bot.done":
        await this.once(m.id, () => this.finish(m.id, subCode, isLate(body)));
        return;
      case "bot.fatal":
        await this.once(m.id, () => this.fail(m.id, subCode, isLate(body)));
        return;
      default:
        return;
    }
  }

  /** Forward only, and never once it is over. True when it moved. */
  private async move(m: Meeting, status: MeetStatus): Promise<boolean> {
    if (OVER.has(m.status) || m.status === status || RANK[status] < RANK[m.status]) return false;
    await this.store.update(m.id, { status });
    this.publish(m.userId, m.byId);
    return true;
  }

  private async inCall(m: Meeting): Promise<void> {
    if (OVER.has(m.status)) return;
    let row = m;
    if (m.status !== "in_call" || m.startedAt === null) {
      row = (await this.store.update(m.id, { status: "in_call", startedAt: m.startedAt ?? this.now() })) ?? { ...m, status: "in_call" };
      this.publish(m.userId, m.byId);
    }
    const room = await this.roomFor(row);
    if (room.closed) return;
    room.startedAt = row.startedAt ?? room.startedAt;
    this.stage.state(room.id, "Listening");
    // The note is there from the start, so its page shows the transcript as it grows.
    await this.ensureNote(room);
  }

  /** One finish (or fail) at a time per meeting: a second webhook waits for the first, then finds the meeting over. */
  private once(id: string, work: () => Promise<void>): Promise<void> {
    const running = this.ending.get(id);
    if (running) return running;
    const job = work().finally(() => { if (this.ending.get(id) === job) this.ending.delete(id); });
    this.ending.set(id, job);
    return job;
  }

  /** The call is over: the last lines written, "ended", and the note organised after the webhook has its answer. Once. */
  private async finish(id: string, subCode: string, late = false): Promise<void> {
    const m = await this.store.get(id);
    if (!m || OVER.has(m.status)) return;
    // Over before it was ever in the call, and nobody sent it away: it could not join. A waiting room nobody opened ends this way
    // (Recall's call_ended, timeout_exceeded_waiting_room), and the person is told so, as for a fatal error.
    const heard = (this.rooms.get(m.id)?.heard ?? 0) > 0;
    const sentAway = this.leavingIds.has(m.id) || /leave_call/i.test(subCode);
    if (m.startedAt === null && m.noteId === null && !heard && !sentAway) return this.fail(id, subCode);
    const room = this.close(m.id);
    if (room) await this.settle(room);
    // The document's last pass, with everything that was said and the meeting over: the overview made whole, the decisions and
    // the to-dos complete, the half-written taken out. It is awaited, so the row below is written after it (docs/brief.md).
    // A call heard late has its last minutes still to come: its last pass is in writeUp, after them.
    if (room && !late) await this.briefLast(room);
    const came = room?.cameNames() ?? [];
    const row = (await this.store.update(m.id, { status: "ended", endedAt: this.now(), ...(came.length ? { participants: came } : {}) }))
      ?? { ...m, status: "ended" as const, endedAt: this.now() };
    this.chargeTime(row);
    this.publish(m.userId, m.byId);
    this.track(this.writeUp({ ...row, noteId: row.noteId ?? room?.noteId ?? null }, "done", late ? { room } : undefined));
  }

  /** It could not join, or was put out: "failed" with why, a push saying so, and whatever was heard still organised. Once. */
  private async fail(id: string, subCode: string, late = false): Promise<void> {
    const m = await this.store.get(id);
    if (!m || OVER.has(m.status)) return;
    const why = whyFailed(subCode);
    const room = this.close(m.id);
    if (room) await this.settle(room);
    const came = room?.cameNames() ?? [];
    const row = (await this.store.update(m.id, { status: "failed", error: why, endedAt: this.now(), ...(came.length ? { participants: came } : {}) }))
      ?? { ...m, status: "failed" as const, error: why };
    this.chargeTime({ ...row, endedAt: row.endedAt ?? this.now() });
    this.publish(m.userId, m.byId);
    await this.push(m.userId, {
      kind: "meet_failed", key: `${m.id}:failed`, vars: { title: m.title || "Your meeting", name: room?.botName ?? await this.botNameOf(m), why }, data: { m: m.id },
    });
    const noteId = row.noteId ?? room?.noteId ?? null;
    if (noteId) this.track(this.writeUp({ ...row, noteId }, null, late ? { room } : undefined));
  }

  /** A closed room's last lines written, and its list of people saved. */
  private async settle(room: Room): Promise<void> {
    await this.flush(room);
    await room.peopleChain?.catch(() => undefined);
  }

  /**
   * The note of a meeting that is over: organised when it has a transcript (a push when it is ready), deleted when nothing was said.
   * `then` is the meeting's status after ("done"), or null to leave it as it is (a failed meeting stays failed).
   */
  private async writeUp(over: Meeting, then: "done" | null, late?: { room?: Room }): Promise<void> {
    const user: AuthedUser = { id: over.userId };
    let m = over;
    try {
      if (late) m = await this.whole(over, late.room);
      const note = m.noteId ? await getNote(user, m.noteId) : null;
      if (!note || !note.transcript.some((s) => s.text.trim())) {
        // Nobody said anything: no note to keep, no push.
        if (note) await deleteNote(user, note.id);
        if (then || note) await this.store.update(m.id, { ...(then ? { status: then } : {}), ...(note ? { noteId: null } : {}) });
        return;
      }
      const started = m.startedAt ?? Date.parse(note.startedAt);
      const ended = m.endedAt ?? this.now();
      await updateNote(user, note.id, (n) => ({
        ...n,
        status: "organising",
        endedAt: new Date(ended).toISOString(),
        durationSeconds: Number.isFinite(started) ? Math.max(0, Math.round((ended - started) / 1000)) : n.durationSeconds,
      }));
      let organised: Note | null = null;
      try {
        organised = await this.organise(m.userId, note.id);
      } catch (err) {
        console.warn(`[meet] a meeting's note could not be organised: ${said(err)}`);
        await updateNote(user, note.id, (n) => ({ ...n, status: "failed" })).catch(() => null);
      }
      if (then) await this.store.update(m.id, { status: then });
      if (organised?.status === "ready") {
        await this.push(m.userId, {
          kind: "meet_ready", key: `${m.id}:ready`, vars: { title: organised.title || m.title || "Your meeting" }, data: { id: note.id },
        });
      }
    } catch (err) {
      console.warn(`[meet] a meeting's write-up failed: ${said(err)}`);
      if (then) await this.store.update(m.id, { status: then }).catch(() => null);
    } finally {
      this.publish(m.userId, m.byId);
    }
  }

  /**
   * A call heard late (recall.ts Hearing): its last lines had not come when it ended, so everything that was said is fetched, waited for a
   * quarter of an hour at the most, and takes the place of what the note has. Not to be had: the note keeps the lines that did come.
   */
  private async whole(m: Meeting, room: Room | undefined): Promise<Meeting> {
    if (!m.botId || !this.recall || room?.noteGone) return m;
    let said_: unknown[] | null = null;
    for (let i = 0; i < this.wholeTries && !said_; i++) {
      if (i) await new Promise((r) => setTimeout(r, this.wholeEveryMs).unref?.());
      said_ = await this.recall.transcript(m.botId).catch((err): null => { console.warn(`[meet] a whole transcript could not be read: ${said(err)}`); return null; });
    }
    const segs = wholeOf(said_ ?? [], room?.botName ?? await this.botNameOf(m));
    if (!segs.length) return m;
    const user: AuthedUser = { id: m.userId };
    let noteId = m.noteId;
    if (!noteId) {
      // Too short a call for a line to have come while it went on.
      const note = await createNote(user, new Date(m.startedAt ?? this.now()));
      if (m.title) await updateNote(user, note.id, (n) => ({ ...n, title: m.title }));
      noteId = note.id;
      await this.store.update(m.id, { noteId });
    }
    const words = segs.reduce((n, s) => n + countWords(s.text), 0);
    // Never less than it had: a transcript cut short must not erase what was heard.
    await updateNote(user, noteId, (n) => (words >= n.words * 0.5 ? { ...n, transcript: segs, words } : n));
    if (room) {
      room.lines.length = 0;
      room.resume(segs);
      await this.briefLast(room);
    }
    return { ...m, noteId };
  }

  /** At start: calls that were over in the last hour and whose notes the last process never finished (it was restarted meanwhile). */
  async resumeEnded(): Promise<void> {
    const left = await this.store.unwritten(this.now() - 60 * 60_000);
    for (const m of left) {
      const bot = m.botId && this.recall ? await this.recall.getBot(m.botId).catch((): null => null) : null;
      this.track(this.once(m.id, () => this.writeUp(m, "done", bot?.metadata?.hears === "late" ? {} : undefined)));
    }
  }

  // ------------------------------------------------------------------ Recall's live events

  /** The live transcript, the chat, who joins and leaves, for the meeting with this token. Never throws. */
  async onLive(token: string, body: unknown): Promise<void> {
    try {
      if (typeof token !== "string" || !TOKEN.test(token)) return;
      const room = await this.roomByToken(token);
      if (!room || room.closed) return;
      const botId = botIdOf(body);
      if (botId && !room.botId) {
        room.botId = botId;
        this.track(this.store.update(room.id, { botId }));
      }
      if (isLate(body)) room.late = true;
      switch (eventOf(body)) {
        case "transcript.data":
          this.onHeard(room, heardOf(body));
          return;
        case "participant_events.chat_message":
          this.onChat(room, chatOf(body));
          return;
        case "participant_events.join": {
          const p = personOf(body);
          if (p && p.name !== room.botName && room.arrive(p)) this.savePeople(room);
          return;
        }
        case "participant_events.leave": {
          const p = personOf(body);
          if (p && room.depart(p)) this.savePeople(room);
          return;
        }
        default:
          return;
      }
    } catch (err) {
      console.warn(`[meet] a live event failed: ${said(err)}`);
    }
  }

  private onHeard(room: Room, h: Heard | null): void {
    // Nothing said, or the bot's own voice.
    if (!h || h.who.name === room.botName) return;
    room.hear({ who: h.who.name, text: h.text, at: h.at });
    room.keep({ at: h.at, text: h.text, speaker: h.who.name });
    if (room.arrive(h.who)) this.savePeople(room);
    this.flushSoon(room);
    if (room.late) return;

    const to = addressed(h.text, room.wake);
    const who = h.who.id || h.who.name;
    const now = this.now();
    // Their name said alone a moment ago: this line of theirs is the question.
    const follows = !to.named && room.waitingFor !== null && room.waitingFor.who === who && now <= room.waitingFor.until;
    // Someone talking over the bot, not plainly to it: it stops.
    if (!to.called && !follows && h.words >= 4 && this.stage.speaking(room.id)) this.stage.stop(room.id);
    if (to.named) {
      room.waitingFor = null;
      const command = commandOf(to.rest);
      if (command) return this.command(room, command);
      if (!to.asked) {
        room.waitingFor = { who, until: now + WAKE_WAIT_MS };
        return;
      }
      return this.ask(room, { who: h.who.name, asked: to.asked, how: "voice", at: h.at, named: true, quiet: !to.called });
    }
    if (follows) {
      room.waitingFor = null;
      const command = commandOf(h.text);
      if (command) return this.command(room, command);
      this.ask(room, { who: h.who.name, asked: h.text, how: "voice", at: h.at });
    }
  }

  /** A chat message is a question when it was written to the bot alone, or names it. It never goes in the note. */
  private onChat(room: Room, c: Chat | null): void {
    if (!c || c.who.name === room.botName) return;
    if (room.arrive(c.who)) this.savePeople(room);
    const to = addressed(c.text, room.wake);
    if (!c.toBot && !to.named) return;
    const command = commandOf(to.rest);
    if (command) return this.command(room, command);
    // Written to it alone, it is a question whatever it says; to everyone, its name may only be mentioned.
    this.ask(room, {
      who: c.who.name, asked: to.named ? to.asked : c.text, how: "chat", at: c.at || room.lastAt(),
      ...(c.toBot ? {} : { named: true, quiet: !to.called }),
    });
  }

  /** "Stop": quiet at once, and what was waiting is dropped. "Leave": a goodbye in the chat, and out of the call. */
  private command(room: Room, command: "stop" | "leave"): void {
    if (command === "stop") {
      room.queue.length = 0;
      this.stage.stop(room.id);
      return;
    }
    this.track(this.leaveAsked(room, GOODBYE));
  }

  private async leaveAsked(room: Room, goodbye: string): Promise<void> {
    if (room.leaving || room.closed) return;
    this.markLeaving(room.id);
    await this.chat(room, goodbye).catch((err) => console.warn(`[meet] a goodbye could not be sent: ${said(err)}`));
    if (room.botId && this.recall) await this.recall.leaveCall(room.botId).catch((err) => console.warn(`[meet] a bot could not leave: ${said(err)}`));
  }

  /** Told to leave: it stops talking and answers nothing more. Its status stays until Recall says the call ended. */
  private markLeaving(id: string): void {
    this.leavingIds.add(id);
    const room = this.rooms.get(id);
    if (!room) return;
    room.leaving = true;
    room.queue.length = 0;
    room.waitingFor = null;
    this.stage.stop(id);
  }

  // ------------------------------------------------------------------ answering

  /** One answer at a time per meeting; two more may wait, and the rest are dropped: a line that may only be about it first. */
  private ask(room: Room, q: Ask): void {
    if (room.closed || room.leaving) return;
    if (room.answering) {
      const quiet = q.quiet || room.queue.length < QUEUE_MAX ? -1 : room.queue.findIndex((w) => w.quiet);
      if (quiet >= 0) room.queue.splice(quiet, 1);
      if (room.queue.length < QUEUE_MAX) room.queue.push(q);
      return;
    }
    room.answering = true;
    this.track(this.answerAll(room, q));
  }

  private async answerAll(room: Room, first: Ask): Promise<void> {
    try {
      for (let q: Ask | undefined = first; q; q = room.closed || room.leaving ? undefined : room.queue.shift()) await this.answer(room, q);
    } finally {
      room.answering = false;
      if (room.closed || room.leaving) room.queue.length = 0;
    }
  }

  private async answer(room: Room, q: Ask): Promise<void> {
    if (!q.quiet) this.stage.state(room.id, "Thinking…");
    try {
      await asPerson(room.userId, () => chargedTo(room.userId, "meet", async () => {
        const a = await this.brain.answer({
          who: q.who, asked: q.asked, how: q.how, named: q.named, botName: room.botName, owner: room.owner || SOMEONE, title: room.title,
          participants: room.names(), lines: room.lines.slice(),
        });
        if (room.closed || a.intent === "none") return;
        if (a.intent === "leave") return this.leaveAsked(room, a.reply || GOODBYE);
        if (a.intent === "stop") {
          this.stage.stop(room.id);
          return;
        }
        const reply = a.reply.trim();
        if (!reply) return;
        this.keepAnswer(room, q, reply);
        // Out loud when its voice is on and the stage is open; in the chat otherwise, or when the voice could not be made or played.
        if (q.how === "voice" && room.voice && this.stage.connected(room.id) && (await this.speak(room, reply))) return;
        await this.chat(room, reply);
      }));
    } catch (err) {
      console.warn(`[meet] an answer failed: ${said(err)}`);
      if (!room.closed && !q.quiet) await this.chat(room, SORRY).catch(() => undefined);
    } finally {
      if (!room.closed && !q.quiet) this.stage.state(room.id, "Listening");
    }
  }

  /** The answer said through the stage. False when it could not be (no voice, or the page went away), so the chat has it instead. */
  private async speak(room: Room, reply: string): Promise<boolean> {
    try {
      const clip = await this.tts(reply);
      if (room.closed) return true;
      return (await this.stage.play(room.id, { text: reply, audio: clip.audio, contentType: clip.contentType })) !== "no_stage";
    } catch (err) {
      console.warn(`[meet] a spoken answer failed: ${said(err)}`);
      return false;
    }
  }

  /** The bot's answer is part of the meeting: in the transcript under its name, and among what was asked of it. */
  private keepAnswer(room: Room, q: Ask, reply: string): void {
    const at = q.at || room.lastAt();
    room.hear({ who: room.botName, text: reply, at });
    room.keep({ at, text: reply, speaker: room.botName });
    this.flushSoon(room);
    this.track(this.store.addAsk(room.id, { askedBy: q.who, question: q.asked, answer: reply, how: q.how, at: this.now() }));
  }

  /** Written in the meeting's chat, in parts when it is long. Nothing when the bot is not known yet. */
  private async chat(room: Room, message: string): Promise<void> {
    if (!this.recall || !room.botId) return;
    for (const part of chatParts(message)) await this.recall.sendChat(room.botId, part);
  }

  // ------------------------------------------------------------------ the note and the notes so far

  /** Written with the timer, or at once when a batch is full. */
  private flushSoon(room: Room): void {
    if (room.closed) return;
    if (room.buffer.length >= FLUSH_LINES) {
      this.track(this.flush(room));
      return;
    }
    if (room.flushTimer) return;
    room.flushTimer = setTimeout(() => {
      room.flushTimer = null;
      this.track(this.flush(room));
    }, this.flushMs);
    room.flushTimer.unref?.();
  }

  /** The lines waiting, appended to the note: one write after another, so they land in the order they were said. */
  private flush(room: Room): Promise<void> {
    if (room.flushTimer) {
      clearTimeout(room.flushTimer);
      room.flushTimer = null;
    }
    const run = room.flushChain.then(() => this.write(room));
    room.flushChain = run.catch(() => undefined);
    return run;
  }

  private async write(room: Room): Promise<void> {
    if (!room.buffer.length) return;
    const segs = room.buffer.splice(0);
    if (room.noteGone) return;
    try {
      const noteId = await this.ensureNote(room);
      if (!noteId) throw new Error("the meeting has no note");
      const words = segs.reduce((n, s) => n + countWords(s.text), 0);
      const last = segs.reduce((n, s) => Math.max(n, s.at), 0);
      const saved = await updateNote({ id: room.userId }, noteId, (n) => ({
        ...n, transcript: [...n.transcript, ...segs], words: n.words + words, durationSeconds: Math.max(n.durationSeconds, Math.round(last)),
      }));
      // The person deleted the note while the call went on: nothing more is written to it.
      if (!saved) room.noteGone = true;
    } catch (err) {
      console.warn(`[meet] a meeting's lines could not be written: ${said(err)}`);
      room.putBack(segs);
    }
  }

  /** The meeting's note, made once (in the call, or at the first line that needs it), titled with the meeting's title. */
  private ensureNote(room: Room): Promise<string | null> {
    if (room.noteId) return Promise.resolve(room.noteId);
    if (room.noteGone) return Promise.resolve(null);
    if (!room.noteMaking) {
      room.noteMaking = this.makeNote(room)
        .catch((err): null => { console.warn(`[meet] a meeting's note could not be made: ${said(err)}`); return null; })
        .finally(() => { room.noteMaking = null; });
    }
    return room.noteMaking;
  }

  private async makeNote(room: Room): Promise<string> {
    const user: AuthedUser = { id: room.userId };
    const note = await createNote(user, new Date(room.startedAt ?? this.now()));
    if (room.title) await updateNote(user, note.id, (n) => ({ ...n, title: room.title }));
    room.noteId = note.id;
    await this.store.update(room.id, { noteId: note.id });
    this.publish(room.userId, room.byId);
    return note.id;
  }

  /** Every notesEveryMs while the call goes on, when enough was said since the last pass. */
  private notesTick(room: Room): void {
    if (room.closed || room.notesRunning || room.heard - room.notesAt < NOTES_MIN_LINES) return;
    room.notesRunning = true;
    this.track(this.notesPass(room).finally(() => { room.notesRunning = false; }));
  }

  /**
   * THE BRIEF, A PASS AT A TIME (src/brief, docs/brief.md). Beside the notes, and on the same tick: the model is shown the
   * meeting so far and the document as it stands, and answers with the parts to write. What it writes is kept on the room
   * and on the meeting's row, and the one line it may have for the people in the call goes to the chat.
   *
   * It never holds up the call or the notes: a pass that fails is a warning and the document stays as it was.
   */
  private briefTick(room: Room, live = true): void {
    if (!this.brief || room.briefRunning) return;
    if (live && (room.closed || room.heard - room.briefAt < NOTES_MIN_LINES)) return;
    if (!live && !room.lines.length) return;
    room.briefRunning = true;
    this.track(this.briefPass(room, live).finally(() => { room.briefRunning = false; }));
  }

  /** The last pass, once the meeting is over and the lines are all in. Waited for, and never longer than a pass takes. */
  private async briefLast(room: Room): Promise<void> {
    if (!this.brief || !room.lines.length) return;
    if (room.briefRunning) await new Promise((r) => setTimeout(r, 50));
    room.briefRunning = true;
    try { await this.briefPass(room, false); } finally { room.briefRunning = false; }
  }

  private async briefPass(room: Room, live: boolean): Promise<void> {
    if (!this.brief) return;
    const upto = room.heard;
    try {
      const edit = await asPerson(room.userId, () => chargedTo(room.userId, "meet", () => this.brief!.write({
        botName: room.botName, owner: room.owner, title: room.title, people: room.names(),
        lines: room.lines.slice(), brief: room.brief, live,
      })));
      room.briefAt = upto;
      if (!edit) return;
      const next = applyEdit(room.brief, edit, this.now());
      if (!next.changed) return;
      room.brief = next.brief;
      await this.store.update(room.id, { brief: next.brief });
      this.publish(room.userId, room.byId);
      // The one line it had for the people in the call, if it had one and the call is still on.
      if (next.say && live && !room.closed) await this.chat(room, next.say).catch(() => undefined);
    } catch (err) {
      console.warn(`[meet] the brief could not be written: ${said(err)}`);
    }
  }

  private async notesPass(room: Room): Promise<void> {
    const upto = room.heard;
    try {
      const notes = await asPerson(room.userId, () => chargedTo(room.userId, "meet", () => this.brain.liveNotes(room.lines.slice(), room.title)));
      if (!notes || room.closed) return;
      room.notesAt = upto;
      await this.store.update(room.id, { liveNotes: { points: notes.points, actions: notes.actions, at: this.now() } });
      this.publish(room.userId, room.byId);
    } catch (err) {
      console.warn(`[meet] the notes so far could not be written: ${said(err)}`);
    }
  }

  /** Who is in the call, saved on the row: one write at a time, the last one with the list as it is then. */
  private savePeople(room: Room): void {
    room.peopleDirty = true;
    if (room.peopleChain || room.closed) return;
    room.peopleChain = this.writePeople(room);
    this.track(room.peopleChain);
  }

  private async writePeople(room: Room): Promise<void> {
    try {
      while (room.peopleDirty && !room.closed) {
        room.peopleDirty = false;
        await this.store.update(room.id, { participants: room.names() });
        this.publish(room.userId, room.byId);
      }
    } catch (err) {
      console.warn(`[meet] who is in a call could not be saved: ${said(err)}`);
    } finally {
      // In the same step the loop ends in, so a change that comes after is never left to a loop that has already finished.
      room.peopleChain = null;
    }
  }

  // ------------------------------------------------------------------ rooms

  private async roomByToken(token: string): Promise<Room | null> {
    const hash = hashToken(token);
    const id = this.byHash.get(hash);
    const known = id ? this.rooms.get(id) : undefined;
    if (known) return known;
    const m = await this.store.byTokenHash(hash);
    if (!m || OVER.has(m.status)) return null;
    return this.roomFor(m);
  }

  /** The meeting's room, made once (two events at the same moment get the same one). */
  private roomFor(m: Meeting): Promise<Room> {
    const have = this.rooms.get(m.id);
    if (have) return Promise.resolve(have);
    let made = this.building.get(m.id);
    if (!made) {
      made = this.build(m).finally(() => { this.building.delete(m.id); });
      this.building.set(m.id, made);
    }
    return made;
  }

  /** A room from the meeting's row: after a restart, its transcript so far from the note. */
  private async build(m: Meeting): Promise<Room> {
    const settings = await this.store.settings(m.userId).catch(() => null);
    const room = new Room(m, settings?.botName || DEFAULT_BOT_NAME, await this.owner(m.userId));
    if (m.noteId) {
      let note: Note | null | undefined;
      try { note = await getNote({ id: m.userId }, m.noteId); } catch { note = undefined; }
      if (note) room.resume(note.transcript);
      else if (note === null) room.noteGone = true;
    }
    // Over while it was being made: a closed room, which hears nothing.
    if (this.ended.has(m.id)) {
      room.closed = true;
      return room;
    }
    if (this.leavingIds.has(m.id)) room.leaving = true;
    this.rooms.set(m.id, room);
    this.byHash.set(m.tokenHash, m.id);
    room.notesTimer = setInterval(() => { this.notesTick(room); this.briefTick(room); }, this.notesEveryMs);
    room.notesTimer.unref?.();
    return room;
  }

  /** The meeting is over here: its room closed and forgotten (and handed back, for its last lines), its stage told. */
  private close(id: string): Room | undefined {
    this.ended.add(id);
    if (this.ended.size > ENDED_MAX) this.ended.delete(this.ended.values().next().value as string);
    this.leavingIds.delete(id);
    const room = this.rooms.get(id);
    if (room) {
      room.closed = true;
      room.queue.length = 0;
      room.waitingFor = null;
      if (room.flushTimer) clearTimeout(room.flushTimer);
      room.flushTimer = null;
      if (room.notesTimer) clearInterval(room.notesTimer);
      room.notesTimer = null;
      this.rooms.delete(id);
      this.byHash.delete(room.tokenHash);
    }
    try { this.stage.close(id); } catch { /* the stage's own trouble */ }
    return room;
  }

  // ------------------------------------------------------------------ the rest

  /**
   * The row of a meeting to ask about, and Recall's bot for it: the owner's settings (its voice, its name), and the owner's first name in
   * its introduction. One a space's admin sends for a member names the admin and the space.
   */
  /**
   * The time a bot is asked to join at, or null for now. Recall only holds a bot asked for more than ten minutes ahead
   * (calendar.ts FROM_MIN), so a time nearer than that is joined at once rather than booked and missed.
   */
  private scheduledFor(at: number | undefined): number | null {
    return typeof at === "number" && Number.isFinite(at) && at > this.now() + SCHEDULE_LEAD_MS ? at : null;
  }

  /** Keeps the name the bot shows in calls, when the join card carried a different one. */
  private async renameBot(userId: string, name: string): Promise<void> {
    const want = cleanText(name, 40);
    const cur = await this.store.settings(userId);
    if (want && want !== cur.botName) await this.store.saveSettings(userId, { ...cur, botName: want });
  }

  private async prepare(userId: string, o: {
    link: MeetingLink; title?: string; voice?: boolean; source: "link" | "calendar"; eventKey?: string; joinAt?: number;
    byId?: string; spaceId?: string; owner?: string;
  }): Promise<{ meeting: Meeting; bot: BotInput }> {
    const cfg = getConfig();
    const settings = await this.store.settings(userId);
    const botName = settings.botName || DEFAULT_BOT_NAME;
    const owner = o.owner ?? (await this.owner(userId));
    const hears = this.hearing(settings).how;
    // Heard minutes behind, nobody can talk with it: it writes, and is no camera.
    const voice = hears !== "late" && (typeof o.voice === "boolean" ? o.voice : settings.voice);
    // The meeting's key: in its bot's addresses, kept here only as a hash.
    const token = randomBytes(24).toString("base64url");
    const now = this.now();
    const meeting: Meeting = {
      id: randomUUID(), userId, botId: null, tokenHash: hashToken(token), url: o.link.url, platform: o.link.platform,
      title: cleanText(o.title, 200), status: o.joinAt !== undefined && o.joinAt > now + SCHEDULE_LEAD_MS ? "scheduled" : "joining", voice, source: o.source,
      eventKey: o.eventKey ?? null, joinAt: o.joinAt ?? null, startedAt: null, endedAt: null, noteId: null, liveNotes: null, brief: null,
      participants: [], error: null, createdAt: now, updatedAt: now, spaceId: o.spaceId ?? null, byId: o.byId ?? null,
    };
    const bot: BotInput = {
      meetingUrl: o.link.url,
      botName,
      ...(o.joinAt !== undefined ? { joinAt: new Date(o.joinAt).toISOString() } : {}),
      metadata: { meeting: meeting.id, ...(hears === "late" ? { hears } : {}) },
      // Recall wants the trailing slash: without it the address is redirected, and a redirected webhook is lost.
      liveUrl: `${this.origin}/v1/meet/live/${token}/`,
      ...(voice ? { stageUrl: `${this.origin}/v1/meet/stage/${token}` } : {}),
      variant: cfg.MEET_SPEAKING_VARIANT,
      intro: introLine(botName, owner, hears === "late"),
      hears,
    };
    return { meeting, bot };
  }

  /** What it listens for in their calls: their choice, else the server's; and how that is heard here (recall.ts Hearing). */
  private hearing(s: MeetSettings): { hears: "en" | "any"; how: Hearing } {
    const cfg = getConfig();
    const hears = s.hears ?? (cfg.MEET_DEEPGRAM || cfg.MEET_LANGUAGE.toLowerCase() !== "en" ? "any" : "en");
    return { hears, how: hears === "en" ? "english" : cfg.MEET_DEEPGRAM ? "any" : "late" };
  }

  /** Keeps what the join card said is spoken in their calls. */
  private async keepHears(userId: string, hears: "en" | "any" | undefined): Promise<void> {
    if (!hears) return;
    const cur = await this.store.settings(userId);
    if (cur.hears !== hears) await this.store.saveSettings(userId, { ...cur, hears });
  }

  /** Recall's bot for a meeting just added, in the background: its id kept; called off if the person left meanwhile; or "failed", with why. */
  private async send(m: Meeting, input: BotInput): Promise<void> {
    let made: RecallBot;
    try {
      made = await this.recall!.createBot(input);
    } catch (err) {
      const cur = await this.store.get(m.id).catch(() => null);
      if (cur && cur.status === "joining" && !cur.botId) {
        await this.store.update(m.id, { status: "failed", error: failText(err), endedAt: this.now() }).catch(() => null);
      }
      this.publish(m.userId, m.byId);
      return;
    }
    const row = await this.store.update(m.id, { botId: made.id });
    if (row?.status === "cancelled") await this.callOff(made.id).catch((err) => console.warn(`[meet] a bot could not be called off: ${said(err)}`));
    this.publish(m.userId, m.byId);
  }

  /** A bot not yet sent is deleted; one Recall has already sent (405) is asked to leave instead. */
  private async callOff(botId: string): Promise<void> {
    if (!this.recall) return;
    if (!(await this.recall.deleteBot(botId))) await this.recall.leaveCall(botId);
  }

  private async own(userId: string, id: string): Promise<Meeting> {
    const m = UUID.test(id) ? await this.store.get(id) : null;
    if (!m || m.userId !== userId) throw new MeetError(404, "No such meeting.", "not_found");
    return m;
  }

  /** A meeting the viewer may send its bot away from or call off: theirs alone (docs/social.md §4). */
  private async stoppable(viewer: string, id: string): Promise<{ m: Meeting; owner?: Member } | null> {
    const m = UUID.test(id) ? await this.store.get(id) : null;
    if (!m) return null;
    return m.userId === viewer ? { m } : null;
  }

  // ------------------------------------------------------------------ in a space

  /**
   * A meeting as the viewer sees it. Only ever their own now, so there is no owner to name; `by` is kept for a meeting a space's
   * admin sent the bot into before this (docs/social.md §4), so the person it belongs to can still see who did.
   */
  private async viewFor(viewer: string, m: Meeting): Promise<MeetingView> {
    const v = viewOf(m);
    if (m.byId && m.byId !== viewer) {
      v.by = (await this.owner(m.byId)) || "your space's admin";
    }
    return v;
  }

  /** The person's first name, or "" (never an error). */
  private async owner(userId: string): Promise<string> {
    try { return cleanText(await this.ownerName(userId), 40); } catch { return ""; }
  }

  private async botNameOf(m: Meeting): Promise<string> {
    const room = this.rooms.get(m.id);
    if (room) return room.botName;
    const settings = await this.store.settings(m.userId).catch(() => null);
    return settings?.botName || DEFAULT_BOT_NAME;
  }

  /** The time the bot was in the call, as Recall bills it, on the plan of the person whose meeting it was. */
  private chargeTime(m: Meeting): void {
    if (m.startedAt === null) return;
    const hours = Math.max(0, (m.endedAt ?? this.now()) - m.startedAt) / 3_600_000;
    const four = m.voice && getConfig().MEET_SPEAKING_VARIANT === "web_4_core";
    const bot = four ? RECALL_USD_PER_HOUR.fourCore : RECALL_USD_PER_HOUR.bot;
    this.track(this.store.settings(m.userId).then((s) => this.hearing(s).how === "any", () => false).then((deepgram) => {
      chargeUsd(m.userId, hours * (bot + (deepgram ? RECALL_USD_PER_HOUR.deepgram : RECALL_USD_PER_HOUR.transcription)), "meet");
    }));
  }

  /** Minutes of the person's meetings that started in the last 24 hours (one still going counts up to now). */
  private minutesIn(all: readonly Meeting[]): number {
    const now = this.now();
    let ms = 0;
    for (const m of all) {
      if (m.startedAt === null || m.startedAt < now - DAY_MS || m.startedAt > now) continue;
      ms += Math.max(0, (m.endedAt ?? now) - m.startedAt);
    }
    return ms / 60_000;
  }

  private async push(userId: string, msg: Parameters<MeetNotify>[1]): Promise<void> {
    try { await this.notify(userId, msg); } catch { /* a missed push is not a lost meeting: it is on the meeting's page */ }
  }

  /** The meeting bot's pages hear of a change: the owner's, and the space admin's who sent the bot, when one did. */
  private publish(userId: string, also?: string | null): void {
    livePublish(userId, [botTopic(MEET_SLUG)]);
    if (also && also !== userId) livePublish(also, [botTopic(MEET_SLUG)]);
  }

  /** Work that goes on after its caller has its answer: never an unhandled rejection, and idle() waits for it. */
  private track(work: Promise<unknown>): void {
    const job: Promise<void> = work
      .then(() => undefined, (err: unknown) => { console.warn(`[meet] background work failed: ${said(err)}`); })
      .finally(() => { this.busy.delete(job); });
    this.busy.add(job);
  }
}

/** The person's first name, from their profile ("" when there is none). */
async function firstNameOf(userId: string): Promise<string> {
  const p = await getProfile({ id: userId });
  return (p.fullName ?? "").trim().split(/\s+/)[0] ?? "";
}

let shared: MeetService | null = null;

/** The server's shared instance when recall() is set (store meetStore(), brain(), stageHub() from ./stage.js), else null. */
export function meetService(): MeetService | null {
  if (shared) return shared;
  const client = recall();
  if (!client) return null;
  shared = new MeetService({
    store: meetStore(), recall: client, brain: brain(), brief: briefOn() ? briefWriter() : undefined, stage: stageHub(), ownerName: firstNameOf,
  });
  return shared;
}

