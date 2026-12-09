/**
 * TALK BY VOICE (`bots.talk.voice`, opened from the talk key in Talk's box: talkDoor.ts bar). Hands free, with Xobe or with the
 * bot chosen on Talk's switcher (`params.in`): it listens, sends what it heard to the same door Talk sends to, shows the answer as
 * it comes, says it out loud with the phone's own voice, then listens again, until the person ends it. Every exchange is kept in
 * the same chat, so back on Talk the conversation is there (POST /v1/botsapp/talk keeps both turns; the write drops what the phone
 * kept of Talk, so it is fetched again on arrival).
 *
 * LIVE FIRST, TURNS AS THE FALLBACK. A store build that can hold a live call (kit canRealtimeCall: VoiceRealtime) for a person Talk's
 * live conversation is on for (botsBots/talkLive.ts talkRealtimeFor) opens as ONE live conversation, exactly as Nudj's call does
 * (planCall.ts `rt`): the phone talks straight to the voice service (voiceCall), both sides speak, either can talk over the other, and
 * nobody taps between turns. The voice is a natural one, chosen as the call chooses it, and every question goes through the same door
 * the turns use (the session's one tool, on the server). If the live part cannot start, or breaks, the screen carries on turn by turn
 * with no tap: the turn actions below are all still here, and they are the fallback.
 *
 * THE TURNS ARE THE CALL SCREEN'S TURNS, NOT A NEW MACHINE: planCall.ts's turn-by-turn call with a different door: voiceLive once (the
 * person's words, a pause ends the turn), callEndpoint with the answer streamed in, `speak` loud with onDone, and the mic card
 * before the system's prompt (App Review 5.1.1(iv)). Every other phone, and every person the live conversation is not on for, gets
 * exactly that screen and nothing else.
 *
 * The live part's paths name who it is with and the clock (`/v1/botsapp/talk/live/<who>/<tz>`), because the shipped phone sends only
 * `{sdp, resume}` and appends `/ready` and `/stop` to the path (routes/bots/talkLive.ts says why). Its big button is a pause: talking
 * needs no tap and talking over the bot interrupts it, so the one thing to press for is "stop listening now"; Tap to talk resumes the
 * same conversation. End, Type and More in the chat end it, tell the server (`/stop`), and go back to Talk. Leaving any other way ends
 * it too: the app ends a live call when its screen goes (ScreenHost leaveCall), and that posts `/stop` itself.
 *
 *   phase    listening · thinking · speaking · idle · ended
 *   heard    what voiceLive heard (the turn's words); `asked` keeps it on screen while the answer comes
 *   reply    the answer as it is written in (askMoment's `reply.text`, for a build that streams)
 *   turn     the door's whole answer: shell.text, and for mode "voice" spoken, shown and more (botsBots/talkSpoken.ts)
 *   said     what the screen shows of the answer (turn.shown: the marks taken off)
 *
 * The big button: listening, a tap stops listening; speaking, a tap stops the voice and listens at once; idle, a tap listens.
 * End and the keyboard key stop both and go back to Talk. Leaving any other way stops both too: the app ends a screen's voice
 * session and its speech when the screen goes (ScreenHost: leaveVoice, leaveSpeech). There is no onDisappear here on purpose: a
 * rebuild of the screen fires it, and would stop a conversation the person is still in (planCall.ts says the same of its hangup).
 *
 * Never kept on the phone (`keep: false`) and never reloaded by a live event (live/topics.ts NEVER): a kept copy drawn first and a
 * reload each mean a new Store, which would drop the turn in the middle of being heard or said.
 *
 * A build without the pieces (canTalkVoice), and the window, never see the key; one that asks for the screen anyway is sent back.
 */
import type { ActionRef, ActionSpec, Node } from "../../../../../../shared/types/sdui.js";
import { BOT_STAGE_COMPONENT } from "../../../../../../shared/types/sdui.js";
import {
  type BotsCtx, C, back, botKind, botStage, box, canCall, canRealtimeCall, canVoice, card, col, icon, labelled, liveWords, meta, page,
  primaryButton, row, SCREENS, secondaryButton, seq, statusMark, text, voiceCall, voiceCallSet, voiceLive, voiceStop, when,
} from "../../kit.js";
import { streamed } from "../../askMoment.js";
import { voiceBars } from "../../media.js";
import { avatarOf, colorOf } from "../shell/parts.js";
import { setState, toast } from "./parts.js";
import { whoSegment } from "../../../../botsBots/talkLiveWords.js";

/** The door Talk sends to (routes/bots/botsTalk.ts). */
const TALK_PATH = "/v1/botsapp/talk";
/** The live conversation's doors (routes/bots/talkLive.ts): the view the phone reads, and the start, with who and the clock in it. */
const LIVE_VIEW = `${TALK_PATH}/live`;
const livePath = (w: Who, tz: number): string => `${LIVE_VIEW}/${whoSegment(w.in)}/${Math.round(Number.isFinite(tz) ? tz : 330)}`;

/** A phone that listens with live words (canVoice) and answers out loud (canCall: speak loud and onDone, voiceLive duplex). */
export const canTalkVoice = (ctx: BotsCtx): boolean => ctx.client === "phone" && canVoice(ctx) && canCall(ctx);

/**
 * THE TALK KEY in Talk's box, beside the mic: a soundwave on ink, the size of the box's other keys. It opens this screen on the
 * same chat (`in`).
 */
export function voiceModeKey(size: number, inSlug: string): Node {
  return labelled(box([voiceBars([4, 8, 13, 8, 4], { color: C.paper })], {
    width: size, height: size, borderRadius: size / 2, backgroundColor: C.ink, alignItems: "center", justifyContent: "center", flexShrink: 0,
  }, { kind: "navigate", screenId: SCREENS.talkVoice, ...(inSlug ? { params: { in: inSlug } } : {}) }), "Talk by voice");
}

/** Who this is with: Xobe, or one of the person's own bots (`in`). A slug that is not one of theirs is nobody. */
interface Who { slug: string; name: string; color: string; in: string }
function whoOf(ctx: BotsCtx): Who | null {
  const slug = String(ctx.params.in ?? "").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 40);
  if (!slug || slug === "tailzu") return { slug: "tailzu", name: "Xobe", color: C.ink, in: "" };
  const b = ctx.live.bots.find((x) => x.slug === slug);
  return b ? { slug, name: b.name, color: colorOf(ctx, slug), in: slug } : null;
}

const cond = (c: Parameters<typeof when>[0], then: ActionRef, otherwise?: ActionRef): ActionSpec =>
  ({ kind: "condition", if: c, then, ...(otherwise ? { else: otherwise } : {}) });

/** The screen's named actions (planCall.ts talkActions' turns, with Talk's door). */
function voiceActions(ctx: BotsCtx, w: Who): Record<string, ActionSpec> {
  const idle = setState("phase", "idle");
  const mic = (granted: ActionRef): ActionSpec => ({ kind: "checkPermission", permission: "microphone", onGranted: granted, onDenied: setState("micCard", true) } as ActionSpec);
  const ask: ActionSpec = streamed(ctx, {
    kind: "callEndpoint", method: "POST", path: TALK_PATH,
    body: { message: "$state.asked", device: ctx.client, mode: "voice", tz: ctx.tzOffsetMinutes, ...(w.in ? { in: w.in } : {}) },
    assignTo: "turn", stay: true,
    onSuccess: "spoke",
    onError: seq(idle, cond({ truthy: "lastError.message" }, toast("$state.lastError.message", true), toast("Couldn't hear back. Tap to talk again.", true))),
  });
  return {
    // As it opens: listening at once where the microphone is allowed, else the card that says why first.
    start: mic("listen"),
    talk: mic("listen"),
    listen: seq(setState("micCard", false), setState("phase", "listening"), voiceLive({
      mode: "once", statePath: "voice", into: "heard", silenceMs: 1000, duplex: true, onHeard: "reply",
      onEnd: cond({ eq: ["phase", "listening"] }, idle),
      onBlocked: seq(idle, setState("micCard", true), setState("micBlocked", true)),
      onError: seq(idle, toast("$event", true)),
    })) as ActionSpec,
    // `primed`: the card is the one explanation and its Continue the only way here, so the phone goes straight to the system.
    askMic: {
      kind: "requestPermission", permission: "microphone", primed: true, onGranted: "listen",
      onDenied: seq(setState("micCard", false), toast(`${w.name} can't hear you yet. Allow the microphone to talk.`)),
      onBlocked: setState("micBlocked", true),
    } as ActionSpec,
    // What was heard stays on screen as what they asked; the last answer goes, and the new one is written in as it comes.
    reply: seq(setState("asked", "$state.heard"), setState("said", ""), setState("reply", null), setState("phase", "thinking"), ask) as ActionSpec,
    // The answer on screen (its marks off) and said out loud (plain speech: no marks, links or emoji; botsBots/talkSpoken.ts).
    spoke: seq(setState("said", "$state.turn.shown"), setState("phase", "speaking"),
      { kind: "speak", text: "$state.turn.spoken", loud: true, onDone: "afterSpeak" }) as ActionSpec,
    // Said, or stopped: listening again, unless a tap or End moved on meanwhile.
    afterSpeak: cond({ eq: ["phase", "speaking"] }, { kind: "checkPermission", permission: "microphone", onGranted: "listen", onDenied: idle } as ActionSpec),
    // THE BIG BUTTON. Listening: stop (the words not sent are dropped). Speaking: the voice stops and it listens now; the phase
    // moves first, so the speech's own onDone (afterSpeak) finds it already listening and does nothing. Idle: listen.
    press: cond({ eq: ["phase", "listening"] }, seq(idle, voiceStop()),
      cond({ eq: ["phase", "speaking"] }, seq(setState("phase", "listening"), { kind: "stopMedia" }, "listen"),
        cond({ eq: ["phase", "idle"] }, "talk"))),
    // END: nothing more heard or said, and back to Talk, which this screen was opened over (the same chat, the same `in`).
    end: seq(setState("phase", "ended"), voiceStop(), { kind: "stopMedia" }, back()) as ActionSpec,
  };
}

/**
 * THE LIVE CONVERSATION'S ACTIONS, over the turn ones (planCall.ts talkActions `rt`). The turn actions all stay: `rtFallback` lands in
 * them with no tap. `mode` is "rt" while the conversation is live or paused, "turns" once it has fallen back.
 */
function liveActions(ctx: BotsCtx, w: Who): Record<string, ActionSpec> {
  const turns = voiceActions(ctx, w);
  const idle = setState("phase", "idle");
  const path = livePath(w, ctx.tzOffsetMinutes);
  // The server is told the live part is over (it hangs up at once): the phone's own End sends nothing by itself.
  const stopIt: ActionSpec = { kind: "callEndpoint", method: "POST", path: `${path}/stop`, body: {}, stay: true } as ActionSpec;
  const live = (resume: boolean): ActionSpec => voiceCall({
    path, viewPath: LIVE_VIEW, ...(resume ? { resume: true } : {}),
    statePath: "rt", phasePath: "phase", saidPath: "said", heardPath: "asked",
    // After a turn that went through Talk's door, the view says whether it left something only the chat can draw.
    actedState: { more: "liveMore" },
    // The server ended it (nobody spoke for a while, the hard length, the AI permission): idle, and a tap resumes.
    onEnded: idle, onIdle: idle, onFallback: "rtFallback",
    onBlocked: seq(idle, setState("micCard", true), setState("micBlocked", true)),
  });
  const mic = (granted: ActionRef): ActionSpec => ({ kind: "checkPermission", permission: "microphone", onGranted: granted, onDenied: seq(idle, setState("micCard", true)) } as ActionSpec);
  return {
    ...turns,
    // As it opens: the live conversation where the microphone is allowed, else the card that says why first.
    start: mic("rtCall"),
    rtCall: seq(setState("micCard", false), setState("liveMore", false), live(false)) as ActionSpec,
    rtResume: seq(setState("micCard", false), setState("liveMore", false), live(true)) as ActionSpec,
    // The live part could not start, or broke: the turn loop takes over and listens at once.
    rtFallback: seq(setState("mode", "turns"), setState("liveMore", false), { kind: "checkPermission", permission: "microphone", onGranted: "listen", onDenied: seq(idle, setState("micCard", true)) } as ActionSpec) as ActionSpec,
    // Tap to talk: the turns' own listen after a fallback; the same conversation again while it is live.
    talk: { kind: "condition", if: { eq: ["mode", "turns"] }, then: turns.talk!, else: mic("rtResume") } as ActionSpec,
    askMic: { ...(turns.askMic as Record<string, unknown>), onGranted: "go" } as ActionSpec,
    go: { kind: "condition", if: { eq: ["mode", "turns"] }, then: "listen", else: "rtCall" } as ActionSpec,
    // A pause: the live part ends and the server hangs up; Tap to talk resumes it.
    pause: seq(idle, voiceCallSet("end"), stopIt) as ActionSpec,
    // THE BIG BUTTON: after a fallback, the turns' own; live, a pause; idle, Tap to talk.
    press: { kind: "condition", if: { eq: ["mode", "turns"] }, then: turns.press!,
      else: { kind: "condition", if: { in: ["phase", ["connecting", "listening", "thinking", "speaking"]] }, then: "pause", else: "talk" } } as ActionSpec,
    // END: the live part, the turns, any sound, and back to Talk.
    end: seq(setState("phase", "ended"), voiceCallSet("end"), stopIt, voiceStop(), { kind: "stopMedia" }, back()) as ActionSpec,
  };
}

/** The stage's width, and how far right of the middle it sits so that he stands in the middle (planCall.ts him()). */
const STAGE_W = 240;
const STAGE_NUDGE = 115;

/** The bot, large in the upper middle: on his stage, listening and thinking with the conversation; his face where there is no stage. */
function face(ctx: BotsCtx, w: Who): Node {
  if (!ctx.can.has(BOT_STAGE_COMPONENT)) return row([avatarOf(ctx, w.slug, 112)], { justifyContent: "center", paddingVertical: 16 });
  const stage = botStage({
    life: `talk.voice.${w.slug}`, kind: botKind(w.slug), color: w.color, size: 92, height: 150, toys: false,
    thinkWhen: { eq: ["phase", "thinking"] }, listenWhen: { eq: ["phase", "listening"] }, label: w.name,
  }, []);
  return row([box([], { width: STAGE_NUDGE, flexShrink: 0 }), box([stage], { width: STAGE_W, flexShrink: 0 })], { justifyContent: "center" });
}

/** The short line of state under the name: a dot in the bot's colour (breathing while it is busy), then the words. */
function status(w: Who, rt = false): Node {
  const line = (s: string, live: boolean): Node => row([
    live ? statusMark("working", { color: w.color, size: 8 }) : box([], { width: 8, height: 8, borderRadius: 4, backgroundColor: C.outline }),
    meta(s, { size: 14, lineHeight: 19 }),
  ], { gap: 8, alignItems: "center", justifyContent: "center" });
  return col([
    ...(rt ? [when({ eq: ["phase", "connecting"] }, line("Connecting", true))] : []),
    when({ eq: ["phase", "listening"] }, line("Listening", true)),
    when({ eq: ["phase", "thinking"] }, line("Thinking", true)),
    when({ eq: ["phase", "speaking"] }, line("Speaking", true)),
    when({ eq: ["phase", "idle"] }, line("Tap to talk", false)),
  ]);
}

/**
 * THE WORDS, centred: while it listens, theirs as they are heard; then what they asked, small and grey, over the answer as it
 * is written in and after. An answer that left something only the chat can draw says so in one quiet line, which opens the chat.
 */
function words(): Node {
  const big = { size: 19, lineHeight: 27, align: "center" as const };
  const asked = when({ truthy: "asked" }, text("", { size: 14, lineHeight: 20, color: C.meta, align: "center", bind: "asked", lines: 3 }));
  return col([
    when({ eq: ["phase", "listening"] }, col([liveWords({ size: 20, lineHeight: 28 })], { alignItems: "center", minHeight: 28 })),
    when({ eq: ["phase", "thinking"] }, col([
      asked,
      when({ truthy: "reply.text" }, text("", { ...big, bind: "reply.text" })),
      when({ falsy: "reply.text" }, row([statusMark("working", { color: C.ink }), meta("Thinking", { size: 13, lineHeight: 18 })], { gap: 8, justifyContent: "center", alignItems: "center" })),
    ], { gap: 12, alignItems: "stretch" })),
    when({ in: ["phase", ["speaking", "idle"]] }, col([
      asked,
      when({ truthy: "said" }, text("", { ...big, bind: "said" })),
      when({ truthy: "turn.more" }, labelled(row([meta("More in the chat", { size: 13, lineHeight: 18 }), icon("chevron", { size: 14, color: C.meta })], {
        gap: 4, alignItems: "center", justifyContent: "center", minHeight: 32,
      }, "end"), "More in the chat. Open it")),
    ], { gap: 12, alignItems: "stretch" })),
  ], { gap: 8, alignItems: "stretch", minHeight: 56, paddingHorizontal: 4 });
}

/**
 * THE WORDS OF THE LIVE CONVERSATION: what the person last said (small, grey) over what the bot is saying as it is said, and after.
 * The phone writes both off the conversation's own events (`asked` and `said`). Nothing while it connects: the line above says so.
 */
function liveTalkWords(): Node {
  const big = { size: 19, lineHeight: 27, align: "center" as const };
  return col([
    when({ not: { eq: ["phase", "connecting"] } }, col([
      when({ truthy: "asked" }, text("", { size: 14, lineHeight: 20, color: C.meta, align: "center", bind: "asked", lines: 3 })),
      when({ truthy: "said" }, text("", { ...big, bind: "said" })),
      when({ truthy: "liveMore" }, labelled(row([meta("More in the chat", { size: 13, lineHeight: 18 }), icon("chevron", { size: 14, color: C.meta })], {
        gap: 4, alignItems: "center", justifyContent: "center", minHeight: 32,
      }, "end"), "More in the chat. Open it")),
    ], { gap: 12, alignItems: "stretch" })),
  ], { gap: 8, alignItems: "stretch", minHeight: 56, paddingHorizontal: 4 });
}

/** One round key of the big button: an ink disc in a ring, or a light one while it thinks. */
function disc(inner: Node, onPress: ActionRef | undefined, label: string, o: { ring?: boolean; light?: boolean } = {}): Node {
  return labelled(box([
    box([inner], { width: 76, height: 76, borderRadius: 38, backgroundColor: o.light ? C.surface : C.ink, alignItems: "center", justifyContent: "center" }),
  ], { width: 96, height: 96, borderRadius: 48, alignItems: "center", justifyContent: "center", backgroundColor: o.ring ? C.surface : "transparent" }, onPress), label);
}

/**
 * The big button while the conversation is live: a pause (two bars), because talking needs no tap and talking over the bot interrupts
 * it; idle, the mic to talk again.
 */
function bigButtonLive(): Node {
  const bar = box([], { width: 7, height: 24, borderRadius: 2, backgroundColor: C.paper });
  return box([
    when({ in: ["phase", ["connecting", "listening", "thinking", "speaking"]] }, disc(row([bar, bar], { gap: 7 }), "press", "Pause. Tap to stop talking", { ring: true })),
    when({ in: ["phase", ["idle", "ended"]] }, disc(icon("mic", { size: 30, color: C.paper }), "press", "Tap to talk")),
  ], { width: 96, height: 96, alignItems: "center", justifyContent: "center", flexShrink: 0 });
}

/** The big round button at the foot: the mic to talk, a stop while it listens, a working mark while it thinks. */
function bigButton(): Node {
  const stop = box([], { width: 22, height: 22, borderRadius: 5, backgroundColor: C.paper });
  return box([
    when({ eq: ["phase", "listening"] }, disc(stop, "press", "Listening. Tap to stop", { ring: true })),
    when({ eq: ["phase", "thinking"] }, disc(statusMark("working", { color: C.ink, size: 12 }), undefined, "Thinking", { light: true })),
    when({ eq: ["phase", "speaking"] }, disc(icon("mic", { size: 30, color: C.paper }), "press", "Speaking. Tap to talk now")),
    when({ in: ["phase", ["idle", "ended"]] }, disc(icon("mic", { size: 30, color: C.paper }), "press", "Tap to talk")),
  ], { width: 96, height: 96, alignItems: "center", justifyContent: "center", flexShrink: 0 });
}

/** A smaller key beside the big one, with its word under it. */
function sideKey(glyph: "keyboard" | "close", label: string, word: string): Node {
  return col([
    labelled(box([icon(glyph, { size: 22 })], {
      width: 56, height: 56, borderRadius: 28, borderWidth: 1, borderColor: C.line, backgroundColor: C.paper, alignItems: "center", justifyContent: "center",
    }, "end"), label),
    meta(word, { size: 12, lineHeight: 16 }),
  ], { gap: 6, alignItems: "center", width: 72 });
}

/**
 * The talking screen. A build that cannot hold it, or a bot that is not theirs: back to Talk. `o.live`: Talk's live conversation is on
 * for this person (the screen's load asks talkRealtimeFor); with a phone that can hold one (canRealtimeCall) the screen opens live.
 * Otherwise it is the turn loop, exactly as it was before the live conversation existed.
 */
export function talkVoicePage(ctx: BotsCtx, o: { live?: boolean } = {}) {
  const w = whoOf(ctx);
  if (!w || !canTalkVoice(ctx)) {
    return page(ctx, {
      back: true, title: "Talk", keep: false,
      body: [{
        ...col([meta("Talking by voice isn't on this app yet. Update it to talk hands free.", { size: 14, align: "center" })], { paddingTop: 40, alignItems: "center" }),
        on: { onAppear: back() },
      }],
      footer: [secondaryButton("Back to Talk", back(), { wide: true })],
    });
  }
  const rt = o.live === true && canRealtimeCall(ctx);
  // Live: its own words until it falls back, then the turns' words; the same for the big button.
  const byMode = (live: Node, turns: Node): Node[] => [when({ eq: ["mode", "turns"] }, turns), when({ not: { eq: ["mode", "turns"] } }, live)];
  const body: Node[] = [
    col([status(w, rt), text(w.name, { size: 30, weight: 600, lineHeight: 36, align: "center" })], { gap: 6, alignItems: "stretch", paddingTop: 20 }),
    face(ctx, w),
    ...(rt ? byMode(liveTalkWords(), words()) : [words()]),
    when({ truthy: "micCard" }, card([
      text(`Let ${w.name} hear you`, { size: 16, weight: 600, lineHeight: 21 }),
      meta(`${w.name} uses the microphone to hear you. Next, your phone asks you.`, { size: 13, lineHeight: 18 }),
      when({ falsy: "micBlocked" }, row([primaryButton("Continue", "askMic", { size: "md" })])),
      when({ truthy: "micBlocked" }, row([primaryButton("Open Settings", { kind: "openSettings", target: "app" } as ActionSpec, { size: "md" })])),
    ], { gap: 10 })),
  ];
  return page(ctx, {
    title: `Talking with ${w.name}`, gap: 18, keep: false,
    state: {
      phase: rt ? "connecting" : "idle", heard: "", asked: "", said: "", voice: "", reply: null, turn: null, micCard: false, micBlocked: false,
      ...(rt ? { mode: "rt", rt: { spoke: false }, liveMore: false } : {}),
    },
    actions: rt ? liveActions(ctx, w) : voiceActions(ctx, w),
    body: [{ ...col(body, { gap: 18 }), on: { onAppear: "start" } }],
    footer: [row([sideKey("keyboard", "Type instead", "Type"), ...(rt ? byMode(bigButtonLive(), bigButton()) : [bigButton()]), sideKey("close", "End", "End")], {
      justifyContent: "space-between", alignItems: "center", paddingHorizontal: 8,
    })],
  });
}
