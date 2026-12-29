/**
 * TALK'S VOICE MODE AS ONE LIVE CONVERSATION (talkLiveWords.ts has its words and numbers; the routes are routes/bots/talkLive.ts; it is
 * held on Talk itself, experience/bots/screens/bots/talkVoice.ts; docs/talk-door.md section 6e).
 *
 * The same shape as Nudj's live call (planCallLive.ts), on the same link to OpenAI (realtime/openaiCalls.ts): the phone's audio goes
 * straight to OpenAI over WebRTC, our server does the SDP exchange with its own key and holds a second, side connection on the same
 * conversation, and everything that matters happens on that side connection:
 *
 *   start(user, auth, o)    the SDP exchange and the sideband. Nothing reaches OpenAI before the route's checks have all passed
 *   ready(user)             the phone is connected: a hello of a few words, then the model takes the turns itself
 *   park(userId)            the app went to the background, the screen went, or the person paused: the live part ends, and a tap resumes
 *   stopFor(userId)         they took their AI permission back: it ends at once, with no goodbye
 *   view(userId, auth)      what the phone's `viewPath` reads: whether the live part is over or broke
 *   told(userId, ...)       a message typed in the chat meanwhile, and its answer: the voice is told them, and says nothing
 *
 * THE BRAIN IS TALK'S DOOR. The realtime model is only the voice: for anything about the person's things, their bots, the web, facts
 * it is not sure of, or anything to be done, it calls its one tool, `ask`, and that goes through POST /v1/botsapp/talk with mode
 * "voice" (and `in` when a bot was chosen) exactly as the turn-by-turn screen sends it. So every bot, tool, permission, budget and
 * safety rule of Talk applies unchanged, and the door keeps the pair of turns on the thread itself. What the model answered by itself
 * (a hello, thanks, small talk) is kept here, as an ordinary pair of turns, so the chat shows the whole conversation and nothing twice.
 * Either way Talk hears of it on its live topic and reloads quietly, so the thread on the phone keeps up while the conversation goes on.
 *
 * WHO PAYS: THE PERSON'S PLAN. Each response is priced exactly as the call prices it, and the whole goes on their usage meter when the
 * live part ends (`close`). One that has begun is never cut short for it; a new one does not begin once the month is used up (the
 * route asks). It is also on the `[talk] live` log line and the person's token log under Talk. What an `ask` costs is the door's,
 * metered by the door as any message to Talk is. The limits are technical: one reply's length, an ask
 * loop, the idle end and a hard length against a stuck session. The AI permission is the one thing that stops it outright.
 *
 * Logs hold counts only: never a key, an SDP, the person's words or the bot's.
 */
import { voiceFor } from "../experience/ttsVoices.js";
import type { AuthedUser } from "../auth/supabase.js";
import { callKeep, type CallBeat, type CallHeard, type CallView } from "./callKeep.js";
import type { BotChat, ChatTurn, TurnBy } from "./chat.js";
import { getConfig } from "../config.js";
import { chargeUsd } from "../usage/cost.js";
import { getPersonality } from "../personality/store.js";
import { getPrefs, readSpeed } from "../keybot/prefs.js";
import { getProfile } from "../profile/store.js";
import { aiAllowedFor } from "../privacy/aiGate.js";
import { attachSideband, createCall, hangup, type RtLink } from "../realtime/openaiCalls.js";
import { realtimeVoice, SAFE_REALTIME_VOICE } from "../realtime/voices.js";
import { recordTokens } from "../usage/tokens.js";
import { botLook } from "../experience/bots/palette.js";
import { livePublish } from "../live/writes.js";
import { moodOfSaid, type Mood } from "../talk/speak.js";
import { botTopic } from "../live/topics.js";
import { lockedMatches, pricesOf, sttUsdOfSeconds, turnsEchoed, usdOfUsage, keywordsOf, type Locked, type RealtimeUsage } from "./planCallLiveWords.js";
import {
  ASK_MS, ASKS_IN_A_ROW, CONV_KEEP_MS, RECENT_EXCHANGES, STILL_MS, TALK_GOODBYE_LEAD_SEC, TALK_LIVE_MAX, TALK_READY_MS, askOutput, goodbyeDirective,
  helloDirective, wakeAckDirective, localTimeOf, requestOf, resumeDirective, stillDirective, talkInstructions, talkLockedOf, talkSessionConfig,
  talkTurnsOff, talkTurnsOn, typedItems, guideOf, lookOf, type AskResult, type Exchange, type Guide, type TalkGoodbye,
} from "./talkLiveWords.js";

type Log = { info(o: object, m: string): void; warn(o: object, m: string): void };
const QUIET: Log = { info: () => undefined, warn: () => undefined };

/** The thread Xobe's turns are kept under (routes/bots/botsTalk.ts TALK_SLUG). */
const TALK_SLUG = "talk";
/** A goodbye's audio is given this long to play before the hangup. */
const HANGUP_MAX_MS = 8_000;
/** A reply the model gave before the person's words came back from the transcription waits this long for them. */
const PAIR_WAIT_MS = 4_000;
/** A server that is closing waits this long for its video calls to be kept. */
const KEEP_WAIT_MS = 5_000;
/** How long the last ending is remembered for the phone's read of the view. */
const VIEW_KEEP_MS = 10 * 60_000;

/** Whether this person may have it at all (the screen and the route both ask): talkLiveSwitch.ts. */
export { talkRealtimeFor } from "./talkLiveSwitch.js";

/** Why the live part ended, as the log and the phone's view say it. */
export type TalkWhy = "parked" | "idle" | "max_len" | "consent" | "tampered" | "dropped" | "failed";

/**
 * What the phone's `viewPath` reads (GET /v1/botsapp/talk/live): `state`, after the media closed by itself ("ended" means the server
 * ended it and the conversation is paused; anything else means it broke and the turn loop takes over). Nothing else: what an ask left
 * to see is in the thread, right under the strip, by the time the voice says it.
 */
/** The most pictures one video call takes in: each is a few hundred tokens of the model's attention, and its cost. */
export const FRAMES_MAX = 40;
/** A view the camera took by itself counts as "now" for this long. */
export const SEEN_FRESH_MS = 15_000;

export interface TalkView {
  state: "live" | "ended" | "stopped" | "dropped" | "none";
  /** The video call (docs/talk-door.md "Video call"): it is one, what the bot asked to see (the Show button lit), the guide on screen. */
  video?: boolean;
  wants?: string;
  guide?: Guide;
  /** The mood of what the bot is saying now (talk/speak.ts moodOfSaid), which Blip acts out on the video call; absent, plain talk. */
  mood?: Mood;
  /** The video call is over and is kept (callKeep.ts): its id, for the way to its page on Activities. */
  kept?: string;
  /**
   * THE LAST TRY TO START A LIVE CALL, the last two minutes: `ok` the server started it (so a call that still fell back could not
   * connect from the phone), else `why`, the server's own refusal. No `tried` at all: the phone never reached the server.
   */
  tried?: { ok: boolean; why?: string; at: number };
}

/** What one `ask` sends through Talk's door: the person's sign-in, their words, the bot chosen and their clock. */
export interface DoorAsk { auth: string; message: string; in: string; tz: number }
/** What the door answered: its status and its body (for mode "voice": spoken, shown, more). */
export interface DoorAnswer { status: number; body: Record<string, unknown> }
export type Door = (a: DoorAsk) => Promise<DoorAnswer>;

/** What the model is told of the person, and the voice they chose. */
export interface PersonRead { name: string; language: string; ttsVoice?: string; speed?: number }

/** One live conversation on this process. */
interface Live {
  user: AuthedUser;
  /** The person's sign-in, refreshed from every request of theirs, so an `ask` late in the conversation still goes as them. */
  auth: string;
  /** The bot chosen on Talk's switcher, or null for Xobe. */
  bot: { slug: string; name: string } | null;
  tz: number;
  callId: string;
  link: RtLink;
  locked: Locked;
  /** A video call: the look and show tools, a picture the person shows taken in, and what is on their screen. */
  video: boolean;
  wants: string;
  guide: Guide | null;
  frames: number;
  /** The camera's latest view, taken by itself every few seconds (a build with CameraEvery): kept, not sent, until the model looks. */
  seen: { jpeg: Buffer; at: number } | null;
  /**
   * What is kept of a video call once it is over (callKeep.ts): what was said, the steps shown, and the pictures the model really looked at. Empty on
   * Talk's own voice, which the chat keeps by itself. `saidAt`: when each stretch of speech whose words are still to come back began.
   */
  beats: CallBeat[];
  pics: CallHeard["pics"];
  saidAt: number[];
  speakingAt: number | null;
  /** What the person said with the wake phrase ("hey Xo, what's on today?" → "what's on today?"), answered once the call is up. */
  wakeSaid: string;
  /** The mood of the reply being said (video call: Blip acts it out). */
  mood: Mood;
  resume: boolean;
  startedAt: number;
  readyMs: number | null;
  firstAudioMs: number | null;
  /** The live seconds this conversation had used before this part, and how many it may still run. */
  usedSec: number;
  maxSec: number;
  /** What this live part has cost so far, in US dollars: on the person's usage meter when it ends. */
  cost: number;
  responses: number;
  asks: number;
  failedAsks: number;
  /** `ask` calls in a row with nobody speaking: a model stuck in a loop must not keep asking. */
  inARow: number;
  /** Asks still out: the idle end waits for them. */
  asking: number;
  opened: boolean;
  answerAfterOpening: boolean;
  activeResponse: boolean;
  queued: Array<() => void>;
  ending: boolean;
  goodbyeWhy: TalkWhy | null;
  speechStartMs: number | null;
  speechSec: number;
  lastText: string;
  updatesAsked: number;
  unasked: number;
  turnsSent: Array<Record<string, unknown>>;
  timers: Set<ReturnType<typeof setTimeout>>;
  idleTimer: ReturnType<typeof setTimeout> | null;
  // ---- the transcript: what is kept in the chat, each exchange once
  /** Stretches of the person's speech whose words have not come back from the transcription yet. */
  awaiting: number;
  /** The person's words, heard and not yet kept with an answer. */
  pendingSaid: string;
  /** Words still to come back that belong to an exchange the door is keeping (it went through `ask`): dropped, never kept twice. */
  dropSaid: number;
  /** The model's own answer, waiting for the person's words to be kept with. */
  pendingBot: string;
  pairTimer: ReturnType<typeof setTimeout> | null;
  kept: number;
}

export interface TalkLiveDeps {
  chat?: () => BotChat | null;
  door?: Door | null;
  consent?: (userId: string) => Promise<boolean>;
  person?: (user: AuthedUser) => Promise<PersonRead>;
  now?: () => number;
  /** Talk's live topics, told when a pair is kept here (live/writes.ts livePublish). Tests listen; nothing else sets it. */
  publish?: (userId: string, topics: string[]) => void;
  /** Keeps a video call that is over; its id, or null when there was nothing to keep. */
  keepCall?: (userId: string, call: CallHeard) => Promise<string | null>;
  /** The last video call kept of theirs, or null. */
  lastCall?: (userId: string) => Promise<Pick<CallView, "updatedAt" | "beats"> | null>;
  /** The idle end, in ms (TALK_RT_IDLE_SEC). Tests shorten it; nothing else sets it. */
  idleMs?: number;
  askMs?: number;
  stillMs?: number;
  log?: Log;
}

/** What `start` answers: the SDP for the phone, or the route's own refusal. */
export type TalkStart = { sdp: string; maxSec: number } | { status: number; code: string; message: string };

/** The person's name, language and voice, read the way the rest of the app reads them. Any failure is simply less to say. */
async function readPerson(user: AuthedUser): Promise<PersonRead> {
  const [profile, personality, prefs] = await Promise.all([
    getProfile(user).catch(() => null),
    getPersonality(user).catch(() => null),
    getPrefs(user).catch(() => null),
  ]);
  // The account's own name, else the one Google or Apple gave at sign-in; never a guess from an email (botsFirstRun.ts greetingName).
  const via = String(user.provider ?? "").toLowerCase();
  const full = profile?.fullName?.trim() || (via === "google" || via === "apple" ? String(user.providerName ?? "").trim() : "");
  const name = full.split(/\s+/)[0] ?? "";
  const hint = personality?.languages?.[0];
  const language = (typeof hint === "string" ? hint : "") || (profile?.language && profile.language !== "auto" ? profile.language : "");
  // Whose voice: the one they chose, else the opposite of theirs, else the soft woman's voice (ttsVoices.ts voiceFor).
  return { name, language, ttsVoice: voiceFor(personality?.ttsVoice, profile?.gender), ...(prefs ? { speed: readSpeed(prefs) } : {}) };
}

/** Who said it, on Xobe's thread: X0's own look, as the door gives it when X0 answers (routes/bots/botsShell.ts). */
const XOBE_BY: TurnBy = { slug: "tailzu", name: "X0", color: botLook("tailzu").color };

export class TalkLive {
  private chat: () => BotChat | null;
  private door: Door | null;
  private readonly consent: (userId: string) => Promise<boolean>;
  private readonly person: (user: AuthedUser) => Promise<PersonRead>;
  private readonly now: () => number;
  private readonly publish: (userId: string, topics: string[]) => void;
  private readonly keepCall: (userId: string, call: CallHeard) => Promise<string | null>;
  private readonly lastCall: NonNullable<TalkLiveDeps["lastCall"]>;
  private readonly idleMsSet: number | undefined;
  private readonly askMs: number;
  private readonly stillMs: number;
  private log: Log;
  /** One live conversation per person, by their id. */
  private readonly live = new Map<string, Live>();
  /** People whose start is between its first check and its session: claimed with no await before it, so two at once cannot both go. */
  private readonly starting = new Set<string>();
  /**
   * People who parked while their start was still in flight (a pause, or the screen going, before the phone had the answer): the
   * session is hung up the moment it exists, instead of waiting out the ready timer with nobody there.
   */
  private readonly parkAsked = new Set<string>();
  /** Each person's conversation: the live seconds used so far, for a resume, when it last did anything, and the video call kept of it so far. */
  private readonly convs = new Map<string, { usedSec: number; at: number; call?: Promise<string | null> }>();
  /** How each person's last live part ended, for the phone's read after the media closed. */
  private readonly views = new Map<string, { view: TalkView; at: number }>();

  constructor(d: TalkLiveDeps = {}) {
    this.chat = d.chat ?? (() => null);
    this.door = d.door ?? null;
    this.consent = d.consent ?? aiAllowedFor;
    this.person = d.person ?? readPerson;
    this.now = d.now ?? (() => Date.now());
    this.publish = d.publish ?? livePublish;
    this.keepCall = d.keepCall ?? (async (userId, call) => (await callKeep().keep(userId, call))?.id ?? null);
    this.lastCall = d.lastCall ?? (async (userId) => (await callKeep().list(userId, 1))[0] ?? null);
    this.idleMsSet = d.idleMs;
    this.askMs = d.askMs ?? ASK_MS;
    this.stillMs = d.stillMs ?? STILL_MS;
    this.log = d.log ?? QUIET;
  }

  /** The routes hand over the chat, the door (Talk's own route, as the person) and the server's logger. */
  wire(o: { chat?: () => BotChat | null; door?: Door; log?: Log }): void {
    if (o.chat) this.chat = o.chat;
    if (o.door) this.door = o.door;
    if (o.log) this.log = o.log;
  }

  private get idleMs(): number { return this.idleMsSet ?? getConfig().TALK_RT_IDLE_SEC * 1000; }

  /** How many live conversations this process holds (capacity, never a limit on a person). */
  count(): number { return this.live.size + this.starting.size; }
  /** Whether this person already has one, or is starting one. */
  busy(userId: string): boolean { return this.live.has(userId) || this.starting.has(userId); }
  /** The live seconds this person's conversation has used, for a resume (0 for a conversation this process does not know). */
  usedFor(userId: string): number {
    this.forget();
    return this.convs.get(userId)?.usedSec ?? 0;
  }
  /** The process's capacity. */
  static readonly MAX = TALK_LIVE_MAX;

  private mine(l: Live): boolean { return this.live.get(l.user.id) === l; }

  private forget(): void {
    const now = this.now();
    for (const [k, v] of this.convs) if (now - v.at > CONV_KEEP_MS && !this.live.has(k)) this.convs.delete(k);
    for (const [k, v] of this.views) if (now - v.at > VIEW_KEEP_MS) this.views.delete(k);
  }

  // ------------------------------------------------------------------ starting

  /**
   * The SDP exchange and the sideband. The route has asked every check already, none of which looks at money. On any failure the
   * session is hung up at OpenAI if it got that far, and the phone, told no, carries on turn by turn by itself.
   */
  async start(user: AuthedUser, auth: string, o: { sdp: string; resume?: boolean; bot: { slug: string; name: string } | null; tz: number; video?: boolean }): Promise<TalkStart> {
    // Claimed before the first await: two requests that arrive together cannot both reach OpenAI and leave a session nobody can end.
    if (this.busy(user.id)) return { status: 409, code: "rt_live", message: "A live conversation is already on." };
    this.starting.add(user.id);
    this.parkAsked.delete(user.id);
    try {
      return await this.startClaimed(user, auth, o);
    } finally {
      this.starting.delete(user.id);
      this.parkAsked.delete(user.id);
    }
  }

  /**
   * What was last said on a video call they had a little while ago, so one who calls straight back is not met as a stranger. It is the
   * call as it is kept (callKeep.ts), so one they deleted is not remembered here either.
   */
  private async lastSaid(userId: string): Promise<Exchange[]> {
    const c = await this.lastCall(userId).catch(() => null);
    return c && this.now() - c.updatedAt < CONV_KEEP_MS ? saidOn(c.beats) : [];
  }

  private async startClaimed(user: AuthedUser, auth: string, o: { sdp: string; resume?: boolean; bot: { slug: string; name: string } | null; tz: number; video?: boolean }): Promise<TalkStart> {
    const cfg = getConfig();
    this.forget();
    // A fresh conversation starts its length again; a resume carries on with what it has used.
    const conv = o.resume === true ? this.convs.get(user.id) : undefined;
    const usedSec = conv?.usedSec ?? 0;
    const maxSec = Math.max(0, cfg.TALK_RT_MAX_SEC - usedSec);
    const thread = o.bot?.slug ?? TALK_SLUG;
    const [person, recent] = await Promise.all([
      this.person(user).catch((): PersonRead => ({ name: "", language: "" })),
      // Talk's voice carries on from the chat; the video call, from a call they have just had (talkLiveWords.ts talkInstructions).
      o.video ? this.lastSaid(user.id)
        : (this.chat()?.recent(user.id, thread, RECENT_EXCHANGES * 3) ?? Promise.resolve([] as ChatTurn[])).then(exchangesOf).catch((): Exchange[] => []),
    ]);
    // On the video call it is X0, the name on that screen, whatever Talk is called.
    const name = o.bot?.name ?? (o.video ? "X0" : "Xobe");
    const i = {
      model: cfg.OPENAI_REALTIME_MODEL, effort: cfg.OPENAI_REALTIME_EFFORT,
      instructions: talkInstructions({
        name, isXobe: !o.bot, recent, video: o.video === true,
        person: { name: person.name, language: person.language, localTime: localTimeOf(this.now(), o.tz) },
      }),
      video: o.video === true,
      voice: realtimeVoice(person.ttsVoice), speed: person.speed ?? 1,
      // What the transcription listens for: the bot's name and the person's.
      keywords: keywordsOf([name, person.name, "X0", ...(o.video ? ["Xobe"] : [])]),
    };
    const t0 = this.now();
    let callId = "";
    try {
      const made = await createCall({ sdp: o.sdp, session: talkSessionConfig(i), userId: user.id }).catch(async (err: unknown) => {
        // REFUSED AS ASKED (400): once more at once with the voice every call used before the person's own (realtime/voices.ts),
        // so one setting the voice service will not take never costs them the whole call. Logged, with its words.
        const e = err as { status?: number; said?: string; message?: string };
        if (e?.status !== 400 || i.voice === SAFE_REALTIME_VOICE) throw err;
        this.log.warn({ voice: i.voice, said: e.said ?? e.message }, "[talk] live refused: trying again with the safe voice");
        i.voice = SAFE_REALTIME_VOICE;
        return createCall({ sdp: o.sdp, session: talkSessionConfig(i), userId: user.id });
      });
      callId = made.callId;
      const link = await attachSideband(callId);
      const l: Live = {
        user, auth, bot: o.bot, tz: o.tz, callId, link, locked: talkLockedOf(i), resume: o.resume === true,
        video: o.video === true, wants: "", guide: null, frames: 0, seen: null, beats: [], pics: [], saidAt: [], speakingAt: null, wakeSaid: this.takeWake(user.id), mood: "talk",
        startedAt: this.now(), readyMs: null, firstAudioMs: null, usedSec, maxSec, cost: 0, responses: 0, asks: 0, failedAsks: 0,
        inARow: 0, asking: 0, opened: false, answerAfterOpening: false, activeResponse: false, queued: [], ending: false,
        goodbyeWhy: null, speechStartMs: null, speechSec: 0, lastText: "", updatesAsked: 0, unasked: 0,
        // The session was created with automatic replies off: that is the turn taking it echoes back first.
        turnsSent: [talkTurnsOff()], timers: new Set(), idleTimer: null,
        awaiting: 0, pendingSaid: "", dropSaid: 0, pendingBot: "", pairTimer: null, kept: 0,
      };
      this.live.set(user.id, l);
      this.convs.set(user.id, { usedSec, at: this.now(), ...(conv?.call ? { call: conv.call } : {}) });
      this.views.set(user.id, { view: { state: "live", ...(o.video ? { video: true } : {}) }, at: this.now() });
      link.onEvent((e) => { void this.onEvent(l, e).catch(() => undefined); });
      link.onClosed(() => { if (!l.ending) void this.close(l, "dropped", "dropped").catch(() => undefined); });
      // The phone must connect and say ready; if it does not, nobody is there, and the session is hung up.
      this.after(l, TALK_READY_MS, () => { if (!l.readyMs) void this.close(l, "dropped", "dropped").catch(() => undefined); });
      this.log.info({ model: cfg.OPENAI_REALTIME_MODEL, ms: { live: this.now() - t0 }, resume: l.resume, bot: !!o.bot }, "[talk] live start");
      if (this.parkAsked.has(user.id)) await this.close(l, "stopped", "parked");
      return { sdp: made.answerSdp, maxSec };
    } catch (err) {
      if (callId) await hangup(callId).catch(() => false);
      this.log.warn({ err: (err as Error)?.message }, "[talk] live failed");
      // The voice service's own reason, when it gave one, so the person (and whoever they tell) can see what to fix.
      const said = (err as { said?: string } | null)?.said;
      return { status: 502, code: "rt_failed", message: said ? `Couldn't start the live conversation (the voice service said: ${said})` : "Couldn't start the live conversation." };
    }
  }

  /**
   * The phone is connected: a hello of a few words, so the person knows it is listening. Idempotent: a second `ready` sends nothing,
   * so a retry never makes two hellos. The turns go on after the hello, and anything said during it is answered then.
   */
  async ready(user: AuthedUser, auth?: string): Promise<{ ok: true }> {
    const l = this.live.get(user.id);
    if (!l) return { ok: true };
    if (auth) l.auth = auth;
    if (l.readyMs) return { ok: true };
    l.readyMs = this.now();
    // Woken with a question: a word to say it heard, then the question answered (onResponseDone's opening).
    this.say(l, l.wakeSaid ? wakeAckDirective() : l.resume ? resumeDirective() : helloDirective(l.video), { kind: "opening", maxTokens: 120 });
    this.armHard(l);
    return { ok: true };
  }

  // ------------------------------------------------------------------ woken by voice (docs/talk-door.md "Hey Xo")

  private readonly wakes = new Map<string, { said: string; at: number; claimed?: boolean }>();
  private readonly tries = new Map<string, { ok: boolean; why?: string; at: number }>();
  /** How a try to start a live call went (routes/bots/talkLive.ts start), for the screen to say why one fell back. */
  noteTry(userId: string, ok: boolean, why?: string): void {
    this.tries.delete(userId);
    this.tries.set(userId, { ok, ...(why ? { why: String(why).slice(0, 200) } : {}), at: this.now() });
    if (this.tries.size > 5000) this.tries.delete(this.tries.keys().next().value!);
  }
  private triedOf(userId: string): TalkView["tried"] | undefined {
    const t = this.tries.get(userId);
    return t && this.now() - t.at < 120_000 ? t : undefined;
  }
  /**
   * "Hey Xo" was heard on another screen, and the phone went to Talk: true once for that wake, so Talk starts the conversation as it
   * opens (screens/bots/talkDoor.ts), and not again on its next reload.
   */
  claimWake(userId: string): boolean {
    const w = this.wakes.get(userId);
    if (!w || w.claimed || this.now() - w.at >= 60_000) return false;
    w.claimed = true;
    return true;
  }
  /** The phone heard the wake phrase (POST /v1/botsapp/talk/wake): what came with it waits a minute for the call it starts. */
  woken(userId: string, said: string): void {
    this.wakes.set(userId, { said: String(said ?? "").slice(0, 500), at: this.now() });
    if (this.wakes.size > 5000) this.wakes.delete(this.wakes.keys().next().value!);
  }
  private takeWake(userId: string): string {
    const w = this.wakes.get(userId);
    this.wakes.delete(userId);
    return w && this.now() - w.at < 60_000 ? w.said : "";
  }

  /** What the phone reads at `viewPath`. Its sign-in is taken as the freshest for the asks still to come. */
  view(userId: string, auth?: string): TalkView {
    this.forget();
    const l = this.live.get(userId);
    if (l && auth) l.auth = auth;
    const tried = this.triedOf(userId);
    if (l) return { state: "live", ...(tried ? { tried } : {}), ...(l.video ? { video: true, ...(l.wants ? { wants: l.wants } : {}), ...(l.guide ? { guide: l.guide } : {}), ...(l.mood !== "talk" ? { mood: l.mood } : {}) } : {}) };
    const v = this.views.get(userId)?.view ?? { state: "none" as const };
    return tried ? { ...v, tried } : v;
  }

  /**
   * A MESSAGE TYPED IN THE CHAT WHILE THE CONVERSATION IS LIVE, and the answer Talk gave it (routes/bots/botsTalk.ts, for every answer
   * that did not come from this conversation's own `ask`). The voice is told both, as what was said in the conversation, so "what did
   * it say?" or "do that one" makes sense to it; it is not asked to say anything, and nothing is kept here (the door kept the pair).
   * Only the conversation on the same thread is told. True when it was.
   */
  told(userId: string, thread: string, said: string, answer: string): boolean {
    const l = this.live.get(userId);
    if (!l || l.ending || (l.bot?.slug ?? "") !== thread) return false;
    const items = typedItems(said, answer);
    for (const item of items) l.link.send({ type: "conversation.item.create", item });
    return items.length > 0;
  }

  // ------------------------------------------------------------------ the sideband

  private async onEvent(l: Live, e: Record<string, unknown>): Promise<void> {
    const t = String(e.type ?? "");
    switch (t) {
      case "session.created":
      case "session.updated": {
        // Anything we did not ask for (other instructions, other tools, tracing on, our turn taking replaced) is tampering.
        const session = (e.session ?? {}) as Record<string, unknown>;
        let why = lockedMatches(session, l.locked) ? "" : "locked";
        if (t === "session.updated") {
          if (l.updatesAsked > 0) l.updatesAsked -= 1;
          else { l.unasked += 1; this.log.warn({}, "[talk] unasked session.updated"); }
          const k = turnsEchoed(session, l.turnsSent);
          if (k === -1) why = why || "turns";
          else if (k !== null && k > 0) l.turnsSent.splice(0, k);
        }
        if (why) {
          this.log.warn({ why }, "[talk] tampered");
          await this.close(l, "ended", "tampered");
        }
        return;
      }
      case "input_audio_buffer.speech_started": {
        l.inARow = 0;
        this.idleOff(l);
        l.speechStartMs = Number(e.audio_start_ms) || 0;
        l.speakingAt = this.now();
        return;
      }
      case "input_audio_buffer.speech_stopped": {
        if (l.speechStartMs !== null) l.speechSec = Math.max(0, (Number(e.audio_end_ms) || 0) - l.speechStartMs) / 1000;
        this.idleOn(l);
        return;
      }
      case "input_audio_buffer.committed": {
        l.awaiting += 1;
        if (l.video) l.saidAt.push(l.speakingAt ?? this.now());
        l.speakingAt = null;
        // The sideband is a socket the fetch guard does not see: the permission is asked again on every turn.
        if (!(await this.consent(l.user.id).catch(() => true))) {
          l.link.send({ type: "response.cancel" });
          await this.close(l, "ended", "consent");
          return;
        }
        if (!l.opened) l.answerAfterOpening = true;
        return;
      }
      case "conversation.item.input_audio_transcription.completed": {
        const seconds = Number((e.usage as { seconds?: unknown } | null)?.seconds);
        const sec = Number.isFinite(seconds) ? seconds : l.speechSec;
        l.speechSec = 0;
        this.addCost(l, sttUsdOfSeconds(sec));
        this.heard(l, String(e.transcript ?? ""));
        return;
      }
      case "conversation.item.input_audio_transcription.failed": {
        this.heard(l, "");
        return;
      }
      case "output_audio_buffer.started": {
        if (l.firstAudioMs === null) l.firstAudioMs = this.now() - l.startedAt;
        return;
      }
      case "response.created": {
        // One response at a time: one the service started by itself (the person spoke) holds ours back too.
        l.activeResponse = true;
        this.feel(l, "talk");
        return;
      }
      case "response.output_audio_transcript.done": {
        l.lastText = String(e.transcript ?? "");
        this.feel(l, moodOfSaid(l.lastText));
        return;
      }
      case "response.done": return this.onResponseDone(l, e);
      case "error": {
        this.log.warn({ code: String((e.error as { code?: unknown } | null)?.code ?? "error") }, "[talk] live error");
        return;
      }
      default: return;
    }
  }

  private async onResponseDone(l: Live, e: Record<string, unknown>): Promise<void> {
    const r = (e.response && typeof e.response === "object" ? e.response : {}) as Record<string, unknown>;
    // Everything this response IS, read before anything is awaited: the next one's events are already on their way.
    l.activeResponse = false;
    l.responses += 1;
    const kind = String((r.metadata as { kind?: unknown } | null)?.kind ?? "");
    const output = Array.isArray(r.output) ? (r.output as Array<Record<string, unknown>>) : [];
    const funcs = output.filter((x) => String(x.type ?? "") === "function_call");
    const text = l.lastText.trim();
    l.lastText = "";
    const usage = (r.usage ?? null) as RealtimeUsage | null;
    this.price(l, usage);

    // What it said, for the page of the call afterwards: its answers, not its hello, its "one moment" or its goodbye.
    if (!funcs.length && kind !== "opening" && kind !== "goodbye" && kind !== "still") this.beat(l, { who: "x0", text });

    if (funcs.length) {
      // The person's words that led to this went to the door inside the request, and the door keeps the exchange: they are never
      // kept here as well. Those still on their way back from the transcription are dropped as they arrive.
      if (l.pendingSaid) l.pendingSaid = "";
      else if (l.awaiting > 0) l.dropSaid = l.awaiting;
      this.idleOff(l);
      void this.runAsks(l, funcs).catch(() => undefined);
      return this.drain(l);
    }

    if (kind === "opening") {
      l.opened = true;
      // From here the model takes the turns itself and a person talking over it cuts it off.
      this.turns(l, talkTurnsOn());
      // Woken with a question: it goes in as their words (and is kept with the answer, as what they said), and is answered.
      if (l.wakeSaid) {
        const said = l.wakeSaid;
        l.wakeSaid = "";
        l.pendingSaid = said;
        this.beat(l, { who: "me", text: said });
        l.link.send({ type: "conversation.item.create", item: { type: "message", role: "user", content: [{ type: "input_text", text: said }] } });
        l.answerAfterOpening = false;
        this.say(l, "", { kind: "reply" });
      } else if (l.answerAfterOpening) { l.answerAfterOpening = false; this.say(l, "", { kind: "reply" }); }
    } else if (kind === "goodbye") {
      return this.afterGoodbye(l, l.goodbyeWhy ?? "idle", usage);
    } else if (kind !== "still" && kind !== "answer" && text) {
      // An answer the model gave by itself (a hello back, thanks, small talk, saying its last answer again): kept as a pair. An
      // "answer" is the door's own words said again, and the door already kept them; "still" is only "this is taking a while".
      await this.keepOwn(l, text);
    }

    if (!this.mine(l) || l.ending) return;
    if (!(await this.consent(l.user.id).catch(() => true))) return this.close(l, "ended", "consent");
    // The hard length: technical safety against a stuck session, never a money cap.
    if (this.elapsed(l) >= l.maxSec - TALK_GOODBYE_LEAD_SEC) return this.goodbye(l, "max_len");
    this.idleOn(l, audioSecOf(usage));
    return this.drain(l);
  }

  // ------------------------------------------------------------------ the one tool

  private async runAsks(l: Live, funcs: Array<Record<string, unknown>>): Promise<void> {
    for (const f of funcs) {
      const callId = String(f.call_id ?? f.id ?? "");
      l.inARow += 1;
      const fname = String(f.name ?? "");
      // The video call's two: nothing to ask anyone, only the person's screen to change (it reloads quietly; the call goes on).
      if (l.video && (fname === "look" || fname === "show")) {
        const said = fname === "look" ? this.wantToSee(l, lookOf(f.arguments)) : this.showGuide(l, guideOf(f.arguments));
        if (callId) l.link.send({ type: "conversation.item.create", item: { type: "function_call_output", call_id: callId, output: said } });
        continue;
      }
      let out: AskResult;
      if (fname !== "ask") out = { ok: false, why: "failed" };
      else if (l.inARow > ASKS_IN_A_ROW) out = { ok: false, why: "limit" };
      else out = await this.ask(l, requestOf(f.arguments));
      if (!this.mine(l) || l.ending) return;
      if (callId) l.link.send({ type: "conversation.item.create", item: { type: "function_call_output", call_id: callId, output: askOutput(out, l.video) } });
    }
    // The answer, said in the model's own words. Metadata "answer": the door kept it, so it is not kept again.
    this.say(l, "", { kind: "answer" });
  }

  // ------------------------------------------------------------------ the video call

  /** One thing that happened on a video call, for its page afterwards. `when`: it began before now (words come back after they were said). */
  private beat(l: Live, b: { who: "me" | "x0"; text: string } | { pic: number } | { guide: Guide }, when?: number): void {
    if (!l.video || ("text" in b && !b.text)) return;
    l.beats.push({ at: Math.max(0, ((when ?? this.now()) - (l.readyMs ?? l.startedAt)) / 1000), ...b });
  }

  /** A picture the model was really given: one that is worth keeping. */
  private picked(l: Live, p: { jpeg: Buffer; shown: boolean; asked: string }): void {
    if (!l.video) return;
    l.pics.push({ jpeg: p.jpeg, shown: p.shown, at: Math.max(0, (this.now() - (l.readyMs ?? l.startedAt)) / 1000), ...(p.asked.trim() ? { asked: p.asked } : {}) });
    this.beat(l, { pic: l.pics.length - 1 });
  }

  /**
   * THE CALL IS OVER: what it was goes to Activities (callKeep.ts), in the background: the hang-up waits for none of it, and none of it can break the
   * hang-up. Carried on after a pause it is still the one call, so each part waits for the one before it to be kept. The call's screen is told once it is.
   */
  private leaveKept(l: Live, seconds: number): void {
    const conv = this.convs.get(l.user.id);
    if (!l.video || !conv) return;
    const { beats, pics } = l;
    const before = conv.call ?? Promise.resolve(null);
    const kept = before.then((id) => this.keepCall(l.user.id, { ...(id ? { id } : {}), startedAt: l.readyMs ?? l.startedAt, seconds, beats, pics }).then((now) => now ?? id))
      .catch((err: unknown) => { this.log.warn({ err: (err as Error)?.name }, "[talk] a video call could not be kept"); return null; });
    l.beats = []; l.pics = [];
    conv.call = kept;
    void kept.then((id) => {
      const v = this.views.get(l.user.id);
      if (!id || !v || v.view.state === "live") return;
      this.views.set(l.user.id, { ...v, view: { ...v.view, kept: id } });
      this.toldScreen(l);
    });
  }

  /**
   * The model asked to see something. The camera's own view from the last few seconds, when there is one (it takes a picture every
   * few seconds by itself): in it goes now. Else the Show button lights up with its words. What the model is told back.
   */
  private wantToSee(l: Live, what: string): string {
    if (l.seen && this.now() - l.seen.at < SEEN_FRESH_MS && l.frames < FRAMES_MAX) {
      l.frames += 1;
      const jpeg = l.seen.jpeg;
      l.seen = null;
      this.picked(l, { jpeg, shown: false, asked: what });
      l.link.send({ type: "conversation.item.create", item: { type: "message", role: "user", content: [
        { type: "input_text", text: "(What my camera sees right now.)" },
        { type: "input_image", image_url: `data:image/jpeg;base64,${jpeg.toString("base64")}` },
      ] } });
      return "Their camera's view from a moment ago is in the conversation now, as their message. Say what you see that matters, briefly, then help.";
    }
    l.wants = what || "Show me";
    this.toldScreen(l);
    return "The Show button on their screen is lit with your words. Ask them, in a few words, to show you with their camera. The picture will come in as their next message.";
  }

  /** A guide on the person's screen, in place of the last one. */
  private showGuide(l: Live, g: Guide | null): string {
    if (!g) return "Nothing was shown: give a title and a few short steps.";
    l.guide = g;
    this.beat(l, { guide: g });
    this.toldScreen(l);
    return "It is on their screen now. Say the gist out loud, briefly.";
  }

  /**
   * THE MOOD OF WHAT IS BEING SAID, for Blip on the video call: the reply's words are written before its voice has played, so Blip
   * laughs, says sorry or lights up while it is still being said. The screen is told only when the mood changes, and only on a video
   * call (Talk's own screen does not show it, and is not reloaded for it).
   */
  private feel(l: Live, mood: Mood): void {
    if (l.mood === mood) return;
    l.mood = mood;
    if (l.video && !l.ending) this.toldScreen(l);
  }

  /** The screen changed under the call: Talk's topic, which the call screen listens to, so it reloads quietly and the call goes on. */
  private toldScreen(l: Live): void {
    try { this.publish(l.user.id, [botTopic(TALK_SLUG)]); } catch { /* a hint lost */ }
  }

  /**
   * A picture the person showed (POST .../frame): into the conversation as their message, and answered. A JPEG at most 1024 wide,
   * already made small by the route. Only on a video call that is on; the Show button goes out once a picture is in.
   */
  frame(userId: string, jpeg: Buffer, o: { auto?: boolean } = {}): { ok: true } | { status: number; code: string; message: string } {
    const l = this.live.get(userId);
    if (!l || l.ending || !l.video) return { status: 409, code: "no_call", message: "There's no video call on." };
    // Taken by itself: kept, and only the latest, until the model looks (wantToSee). Nothing is said about it.
    if (o.auto) { l.seen = { jpeg, at: this.now() }; return { ok: true }; }
    if (l.frames >= FRAMES_MAX) return { status: 429, code: "too_many", message: "That's a lot of pictures for one call." };
    l.frames += 1;
    this.picked(l, { jpeg, shown: true, asked: l.wants });
    l.wants = "";
    l.link.send({ type: "conversation.item.create", item: { type: "message", role: "user", content: [
      { type: "input_text", text: "(This is what my camera sees now.)" },
      { type: "input_image", image_url: `data:image/jpeg;base64,${jpeg.toString("base64")}` },
    ] } });
    this.idleOff(l);
    this.say(l, "", { kind: "reply" });
    this.toldScreen(l);
    return { ok: true };
  }

  /**
   * One `ask`, through Talk's own door, as the person, with mode "voice". Past `stillMs` the model says it is taking a while (a
   * response of its own, with no tool), and past `askMs` it is told the ask failed. The door's own work goes on regardless and keeps
   * its answer in the chat when it comes.
   */
  private async ask(l: Live, request: string): Promise<AskResult> {
    if (!request) return { ok: false, why: "empty" };
    const door = this.door;
    if (!door) return { ok: false, why: "failed" };
    l.asks += 1;
    l.asking += 1;
    const still = setTimeout(() => {
      if (this.mine(l) && !l.ending && !l.activeResponse && l.queued.length === 0) this.say(l, stillDirective(), { kind: "still", maxTokens: 60 });
    }, this.stillMs);
    still.unref?.();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const slow = new Promise<AskResult>((res) => { timer = setTimeout(() => res({ ok: false, why: "slow" }), this.askMs); timer.unref?.(); });
    const asked = (async (): Promise<AskResult> => {
      try {
        const a = await door({ auth: l.auth, message: request, in: l.bot?.slug ?? "", tz: l.tz });
        if (a.status >= 200 && a.status < 300) {
          const spoken = typeof a.body.spoken === "string" ? a.body.spoken.trim() : "";
          if (!spoken) return { ok: false, why: "failed" };
          return { ok: true, spoken, more: a.body.more === true };
        }
        // A refusal written for a person (no AI permission, today's allowance used up) is said as it is; anything else is a failure.
        const msg = typeof a.body.message === "string" ? a.body.message : "";
        return a.status < 500 && msg ? { ok: false, why: "refused", message: msg } : { ok: false, why: "failed" };
      } catch { return { ok: false, why: "failed" }; }
    })();
    try {
      const r = await Promise.race([asked, slow]);
      if (!r.ok) l.failedAsks += 1;
      return r;
    } finally {
      clearTimeout(still);
      if (timer) clearTimeout(timer);
      l.asking = Math.max(0, l.asking - 1);
    }
  }

  // ------------------------------------------------------------------ the transcript

  /** The person's words came back from the transcription (or failed to): kept with the answer they belong to, never twice. */
  private heard(l: Live, transcript: string): void {
    l.awaiting = Math.max(0, l.awaiting - 1);
    const said = transcript.replace(/\s+/g, " ").trim();
    // Kept of a video call whichever way it was answered; `dropSaid` is only the chat's, which has them from the door already.
    const began = l.saidAt.shift();
    this.beat(l, { who: "me", text: said }, began);
    if (l.dropSaid > 0) { l.dropSaid -= 1; return; }
    if (said) l.pendingSaid = l.pendingSaid ? `${l.pendingSaid} ${said}` : said;
    // A reply the model gave before these words came back is kept with them now.
    if (l.pendingBot && (l.awaiting === 0 || said)) {
      const text = l.pendingBot;
      l.pendingBot = "";
      if (l.pairTimer) { clearTimeout(l.pairTimer); l.pairTimer = null; }
      void this.keepPair(l, text);
    }
  }

  /** An answer of the model's own, kept with the words it answered (which may still be on their way from the transcription). */
  private async keepOwn(l: Live, text: string): Promise<void> {
    if (l.pendingSaid || l.awaiting === 0) return this.keepPair(l, text);
    l.pendingBot = l.pendingBot ? `${l.pendingBot} ${text}` : text;
    if (l.pairTimer) clearTimeout(l.pairTimer);
    l.pairTimer = setTimeout(() => {
      l.pairTimer = null;
      const t = l.pendingBot;
      l.pendingBot = "";
      if (t) void this.keepPair(l, t);
    }, PAIR_WAIT_MS);
    l.pairTimer.unref?.();
  }

  /**
   * One exchange into the thread the conversation is on: the person's words and the model's, as the chat keeps a typed message and
   * its answer (Xobe's turns carry X0 as who answered, as the door's do). With no words of theirs to pair with, the model's alone.
   */
  private async keepPair(l: Live, text: string): Promise<void> {
    const chat = this.chat();
    const said = l.pendingSaid;
    l.pendingSaid = "";
    if (!chat || !text.trim()) return;
    const thread = l.bot?.slug ?? TALK_SLUG;
    try {
      if (said) {
        const by: TurnBy = l.bot ? { slug: l.bot.slug, name: l.bot.name, color: botLook(l.bot.slug).color } : XOBE_BY;
        await chat.keepDoor(l.user.id, thread, { said, text, by });
      } else {
        await chat.noteTurn(l.user.id, thread, "bot", text);
      }
      l.kept += 1;
      // Talk on the phone hears of it and reloads quietly, under the conversation (and a chosen bot's own page, where it is open).
      try { this.publish(l.user.id, [botTopic(TALK_SLUG), ...(l.bot ? [botTopic(l.bot.slug)] : [])]); } catch { /* a hint lost */ }
    } catch { /* a turn not kept is a gap in the chat, never a broken conversation */ }
  }

  /** Whatever was waiting to be kept, kept now: the conversation is ending. */
  private async flush(l: Live): Promise<void> {
    if (l.pairTimer) { clearTimeout(l.pairTimer); l.pairTimer = null; }
    const t = l.pendingBot;
    l.pendingBot = "";
    if (t) await this.keepPair(l, t);
  }

  // ------------------------------------------------------------------ speaking

  /**
   * A response we ask for. Hellos, goodbyes and "still working" go in as a `system` item and a plain `response.create`: response-level
   * instructions or tools would REPLACE the session's for that response. One response at a time, so ours waits for the active one.
   */
  private say(l: Live, directive: string, o: { kind: "opening" | "goodbye" | "reply" | "answer" | "still"; maxTokens?: number }): void {
    const go = () => {
      if (!this.mine(l)) return;
      if (l.activeResponse) { l.queued.push(go); return; }
      l.activeResponse = true;
      if (directive) {
        l.link.send({ type: "conversation.item.create", item: { type: "message", role: "system", content: [{ type: "input_text", text: directive }] } });
      }
      const res: Record<string, unknown> = { metadata: { kind: o.kind } };
      if (o.kind === "opening" || o.kind === "goodbye" || o.kind === "still") { res.tool_choice = "none"; res.max_output_tokens = o.maxTokens ?? 150; }
      l.link.send({ type: "response.create", response: res });
    };
    go();
  }

  private drain(l: Live): void {
    const next = l.queued.shift();
    if (next) next();
  }

  /** One short goodbye, then the live part ends. Neither kind is about money. */
  private goodbye(l: Live, kind: TalkGoodbye): void {
    if (l.ending) return;
    l.ending = true;
    l.goodbyeWhy = kind;
    this.idleOff(l);
    // Nothing of the model's own may start alongside the goodbye.
    this.turns(l, { ...talkTurnsOn(), create_response: false, interrupt_response: false });
    l.activeResponse = false;
    l.queued.length = 0;
    this.say(l, goodbyeDirective(kind, l.video), { kind: "goodbye", maxTokens: 150 });
  }

  /** The goodbye has been said: let its audio play, then hang up. */
  private async afterGoodbye(l: Live, why: TalkWhy, usage: RealtimeUsage | null): Promise<void> {
    const wait = Math.min(HANGUP_MAX_MS, audioSecOf(usage) * 1000 + 700);
    await new Promise<void>((res) => { const t = setTimeout(res, wait); t.unref?.(); });
    await this.close(l, "ended", why);
  }

  // ------------------------------------------------------------------ ending

  /**
   * The live part ends: hang up, close, remember how it ended for the phone's read, write the record. `ended` means the server ended
   * it (the screen goes idle, a tap resumes), `stopped` that the phone parked it, `dropped` that it broke (the turn loop takes over).
   */
  private async close(l: Live, state: TalkView["state"], why: TalkWhy): Promise<void> {
    if (!this.mine(l)) return;
    l.ending = true;
    this.live.delete(l.user.id);
    for (const t of l.timers) clearTimeout(t);
    l.timers.clear();
    this.idleOff(l);
    // A backstop for a hangup that does not close the media: nothing more is generated or billed.
    this.turns(l, { ...talkTurnsOn(), create_response: false, interrupt_response: false });
    l.link.send({ type: "response.cancel" });
    await hangup(l.callId).catch(() => false);
    l.link.close();
    const sec = this.elapsed(l);
    const call = this.convs.get(l.user.id)?.call;
    this.convs.set(l.user.id, { usedSec: l.usedSec + sec, at: this.now(), ...(call ? { call } : {}) });
    this.views.set(l.user.id, { view: { state }, at: this.now() });
    await this.flush(l);
    this.leaveKept(l, sec);
    chargeUsd(l.user.id, l.cost, l.bot?.slug ?? "tailzu");
    // Counts only: never a key, an SDP or a word.
    const paise = Math.ceil(l.cost * getConfig().CODE_USD_INR * 100);
    this.log.info({
      model: getConfig().OPENAI_REALTIME_MODEL, sec, responses: l.responses, asks: l.asks, failedAsks: l.failedAsks, kept: l.kept,
      usd: Number(l.cost.toFixed(6)), paise, why, state, unasked: l.unasked, bot: !!l.bot,
      ms: { ready: l.readyMs === null ? null : l.readyMs - l.startedAt, firstAudio: l.firstAudioMs },
    }, "[talk] live");
  }

  /**
   * The phone's `live/stop`: the app went to the background, the screen went (the app's leaveCall), or the person paused or ended it.
   * The live part ends now and is hung up; "Tap to talk" resumes the same conversation. Nothing happens for a person with none.
   */
  async park(userId: string, auth?: string): Promise<void> {
    const l = this.live.get(userId);
    if (!l) { if (this.starting.has(userId)) this.parkAsked.add(userId); return; }
    if (auth) l.auth = auth;
    await this.close(l, "stopped", "parked");
  }

  /** THE PERSON TOOK THEIR AI PERMISSION BACK (planCallSeam.ts onAiConsentOff): it ends at once, with no goodbye. */
  async stopFor(userId: string): Promise<void> {
    const l = this.live.get(userId);
    if (!l) return;
    l.link.send({ type: "response.cancel" });
    await this.close(l, "ended", "consent");
  }

  /** Every live conversation of this process, hung up (the server is closing). */
  async closeAll(): Promise<void> {
    await Promise.all([...this.live.values()].map((l) => this.close(l, "dropped", "dropped").catch(() => undefined)));
    // A video call that was on is kept before the server goes.
    const kept = Promise.all([...this.convs.values()].map((c) => c.call));
    await Promise.race([kept, new Promise((ok) => { setTimeout(ok, KEEP_WAIT_MS).unref?.(); })]);
  }

  // ------------------------------------------------------------------ small things

  private elapsed(l: Live): number {
    return Math.max(0, Math.round((this.now() - (l.readyMs ?? l.startedAt)) / 1000));
  }

  /** The hard length: at the lead the bot says goodbye, and at the length it is hung up whatever happens. */
  private armHard(l: Live): void {
    const lead = Math.max(1, l.maxSec - TALK_GOODBYE_LEAD_SEC) * 1000;
    this.after(l, lead, () => { if (!l.ending) this.goodbye(l, "max_len"); });
    this.after(l, Math.max(2, l.maxSec) * 1000, () => { void this.close(l, "ended", "max_len").catch(() => undefined); });
  }

  /**
   * THE IDLE END. Armed when the person stops speaking and when a reply is done (plus the time its audio takes to play), cleared when
   * they speak. When it runs out with nothing going on, the bot says a short goodbye. An ask still out, or a reply still being made,
   * puts it off: the person is waiting, not gone.
   */
  private idleOn(l: Live, extraSec = 0): void {
    if (!l.readyMs || l.ending) return;
    this.idleOff(l);
    const t = setTimeout(() => {
      l.idleTimer = null;
      if (!this.mine(l) || l.ending) return;
      if (l.asking > 0 || l.activeResponse) { this.idleOn(l); return; }
      this.goodbye(l, "idle");
    }, this.idleMs + Math.max(0, extraSec) * 1000);
    t.unref?.();
    l.idleTimer = t;
  }

  private idleOff(l: Live): void {
    if (l.idleTimer) { clearTimeout(l.idleTimer); l.idleTimer = null; }
  }

  /** The only place turn taking is changed: it keeps what was sent, so the echo can be told from a client's own update. */
  private turns(l: Live, turn_detection: Record<string, unknown>): void {
    l.updatesAsked += 1;
    l.turnsSent.push({ ...turn_detection });
    l.link.send({ type: "session.update", session: { type: "realtime", audio: { input: { turn_detection } } } });
  }

  private after(l: Live, ms: number, fn: () => void): void {
    const t = setTimeout(() => { l.timers.delete(t); fn(); }, ms);
    t.unref?.();
    l.timers.add(t);
  }

  /**
   * What one response cost, priced exactly as Nudj's call prices it (planCallLiveWords usdOfUsage, the same price table), and put on
   * the person's token log under Talk. A RECORD, NEVER A CAP.
   */
  private price(l: Live, usage: RealtimeUsage | null): void {
    const cfg = getConfig();
    const priced = usdOfUsage(usage, cfg.OPENAI_REALTIME_MODEL, pricesOf(cfg.OPENAI_REALTIME_PRICES));
    if (priced.odd) this.log.warn({}, "[talk] usage_shape");
    this.addCost(l, priced.usd);
    if (usage) {
      const cached = usage.cached_tokens_details ?? usage.input_token_details?.cached_tokens_details ?? {};
      recordTokens({
        userId: l.user.id, purpose: "talk.live", model: cfg.OPENAI_REALTIME_MODEL,
        tokensIn: Number(usage.input_tokens) || 0, tokensOut: Number(usage.output_tokens) || 0,
        cached: (Number(cached.audio_tokens) || 0) + (Number(cached.text_tokens) || 0),
      });
    }
  }

  private addCost(l: Live, usd: number): void {
    if (usd > 0) l.cost += usd;
  }
}

/** How long a response's audio plays, from its usage: one output audio token is 50 ms. */
function audioSecOf(usage: RealtimeUsage | null): number {
  const audio = Number(usage?.output_token_details?.audio_tokens);
  return Number.isFinite(audio) && audio > 0 ? audio / 20 : 0;
}

/** The thread's turns as exchanges, oldest first: what they said and what was answered. */
function exchangesOf(turns: readonly ChatTurn[]): Exchange[] {
  const out: Exchange[] = [];
  turns.forEach((t, i) => {
    if (t.role !== "me" || !t.text.trim()) return;
    const next = turns[i + 1];
    out.push({ said: t.text, ...(next?.role === "bot" && next.text.trim() ? { answer: next.text } : {}) });
  });
  return out;
}

/** The last few exchanges of a video call as it is kept (in the order things were said): each thing they said, with what was answered. */
function saidOn(beats: readonly CallBeat[]): Exchange[] {
  const out: Exchange[] = [];
  for (const b of beats) {
    if (!("text" in b)) continue;
    const on = out[out.length - 1];
    if (b.who === "me") out.push({ said: b.text });
    else if (on) on.answer = on.answer ? `${on.answer} ${b.text}` : b.text;
  }
  return out.slice(-RECENT_EXCHANGES);
}

let shared: TalkLive | null = null;
/** The server's. */
export function talkLive(): TalkLive { return (shared ??= new TalkLive()); }
/** Tests: one of their own (null: a fresh one next time). */
export function setTalkLive(t: TalkLive | null): void { shared = t; }
