/**
 * A VIDEO CALL WITH XOBE (docs/talk-door.md "Video call"): like calling a friend who knows a lot. Blip fills the screen and talks with his
 * hands; the person talks; Xobe answers out loud, and can put steps on the screen while it talks them through something.
 *
 * WHAT THE APP IN PEOPLE'S HANDS CAN DO, AND NO MORE. The call is the live voice conversation Talk already holds (talkVoice.ts: VoiceRealtime,
 * the phone talking straight to the voice service), started at its own address so the server gives it the video call's two tools
 * (botsBots/talkLive.ts: look, show). The camera is the phone's own: "Show" opens it, the picture is sent (uploadFile, pick "camera") and
 * goes into the call as the person's message. When Xobe wants to see something it asks, and the Show button lights up with what it asked.
 * Pictures taken by themselves every few seconds need an app that can (a Camera that sends what it takes): not this one.
 *
 * THE SCREEN UPDATES UNDER THE CALL. A guide shown, or a wish to see, is the server's: it tells Talk's topic, this screen reloads quietly
 * (its Store is kept, so the call goes on: talkVoice.ts), and draws what the view now says. Everything the call writes is under `c`.
 */
import type { ActionSpec, Condition, Node } from "../../../../../../shared/types/sdui.js";
import { CAMERA_EVERY_CAPABILITY, SEND_FILE_CAPABILITY } from "../../../../../../shared/types/sdui.js";
import {
  type BotsCtx, C, box, botBuddy, botMoment, canRealtimeCall, card, col, icon, labelled, page, primaryButton, row, seq, text,
  voiceCall, voiceCallSet, voiceStop, when, meta, title, emptyState, grow, hasBlock,
} from "../../kit.js";
import { setState, toast } from "./parts.js";
import { sayWhyItFell } from "./talkVoice.js";
import { botTopic } from "../../../../live/topics.js";
import type { TalkView } from "../../../../botsBots/talkLive.js";
import type { Mood } from "../../../../talk/speak.js";
import type { BotsDeps } from "../../live.js";
import { vocab2 } from "../../../sdui2/build.js";

/** Where the call keeps its state, and the paths the phone writes. */
const P = (k: string): string => `c.${k}`;
const PHASE = P("phase");
const LIVE_VIEW = "/v1/botsapp/talk/live";
const VIDEO = "/v1/botsapp/talk/video";
/** A call is on (or getting there): End shows, Start does not. */
const ON: Condition = { in: [PHASE, ["connecting", "listening", "thinking", "speaking"]] };

export interface VideoCallData { view: TalkView; on: boolean }

export async function loadVideoCall(deps: Pick<BotsDeps, "api">, on: boolean): Promise<VideoCallData> {
  const view = on ? await deps.api<TalkView>("GET", LIVE_VIEW).catch((): TalkView => ({ state: "none" })) : { state: "none" as const };
  return { view, on };
}

function actions(ctx: BotsCtx): Record<string, ActionSpec> {
  const path = `${VIDEO}/${Math.round(Number.isFinite(ctx.tzOffsetMinutes) ? ctx.tzOffsetMinutes : 330)}`;
  const stopIt: ActionSpec = { kind: "callEndpoint", method: "POST", path: `${path}/stop`, body: {}, stay: true } as ActionSpec;
  const ended = setState(PHASE, "ended");
  return {
    cStart: { kind: "checkPermission", permission: "microphone", onGranted: "cGo", onDenied: "cAskMic" } as ActionSpec,
    cAskMic: {
      kind: "requestPermission", permission: "microphone", onGranted: "cGo",
      onDenied: toast("Xobe can't hear you yet. Allow the microphone to talk."),
      onBlocked: setState(P("blocked"), true),
    } as ActionSpec,
    cGo: seq(setState(PHASE, "connecting"), voiceCall({
      path, viewPath: LIVE_VIEW, statePath: P("rt"), phasePath: PHASE, saidPath: P("said"), heardPath: P("heard"), whyPath: P("why"),
      // Why it could not start or hold, in the phone's own plain words (a build that writes it); else the old line.
      onEnded: ended, onIdle: ended, onFallback: seq(ended, sayWhyItFell("c", "The video call couldn't start:")),
      onBlocked: setState(P("blocked"), true),
    })) as ActionSpec,
    cEnd: seq(setState(PHASE, "ended"), voiceCallSet("end"), stopIt, voiceStop(), { kind: "stopMedia" }) as ActionSpec,
    // The phone's own camera: the picture goes up, small, into the call.
    cShow: {
      kind: "uploadFile", pick: "camera", path: `${VIDEO}/frame`, assignTo: P("shot"), progressTo: P("up"),
      onError: toast("Couldn't send that picture. Try again."),
    } as ActionSpec,
  };
}

/**
 * WHAT BLIP DOES FOR THE MOOD OF WHAT XOBE IS SAYING (TalkView.mood, the desktop Ask's moods): a laugh for a laugh, a facepalm for
 * sorry, leaning away for a surprise. talk is plain talking (l.mouthit).
 */
export const MOOD_MOMENT: Readonly<Record<Exclude<Mood, "talk">, string>> = {
  laugh: "react.laugh", ponder: "l.mutter", done: "celebrate", sorry: "facepalm", surprised: "react.leanaway", shy: "l.hum", nope: "shrug",
};

/**
 * BLIP IN THE CALL MOVES LIKE THE DESKTOP ASK'S (TAILZU-DESKTOP agent/guide/body.js): never just standing there. Each part of the
 * call has a long turn of its own, written for it in the looks catalog (shared/bots/looks.json, so it reaches every phone with a
 * deploy), that goes from one way of doing it to the next, so nothing loops in sight:
 *
 *   speaking    v.talk     open hands, a finger in the air then at you, walking as he talks, weighing it, landing it
 *   listening   v.listen   leaning in and nodding, a hand cupped to his ear, rocking with his hands behind him
 *   thinking    v.think    a hand at his chin and eyes up, pacing with it, and the glint of having it
 *
 * A mood on what he is saying (a laugh, a sorry) still plays its own moment instead; before and after the call he waves.
 */
export const CALL_MOMENTS = { speaking: "v.talk", listening: "v.listen", thinking: "v.think", hello: "w.wave" } as const;

/** Blip, big, doing what the call is doing. */
function blip(ctx: BotsCtx, mood?: Mood): Node {
  const one = (moment: string, life: string): Node => botBuddy({
    kind: "custom", color: C.ink, life: `call.${life}`, width: 320, height: 280, size: 170, state: "idle", ...botMoment(ctx, moment, "loop"),
  });
  return box([
    when({ eq: [PHASE, "speaking"] }, mood && mood !== "talk" ? one(MOOD_MOMENT[mood], `mood.${mood}`) : one(CALL_MOMENTS.speaking, "talk")),
    when({ eq: [PHASE, "thinking"] }, one(CALL_MOMENTS.thinking, "think")),
    when({ in: [PHASE, ["listening"]] }, one(CALL_MOMENTS.listening, "listen")),
    when({ not: { in: [PHASE, ["speaking", "thinking", "listening"]] } }, one(CALL_MOMENTS.hello, "hello")),
  ], { alignItems: "center", justifyContent: "center", minHeight: 280 });
}

/**
 * THE CAMERA, ON BY ITSELF (a build with CameraEvery and SendFile): a small view of what the phone sees, a picture every few seconds
 * sent to the call (`?auto=1`), where only the latest is kept and Xobe sees it when it looks (botsBots/talkLive.ts wantToSee). The back
 * camera first (where they are), a tap to turn it round. Without the camera allowed: a card to allow it, in its place.
 *
 * TURNING THE CAMERA ROUND STOPS THE PICTURES FIRST. On the iPhone a picture asked for while the camera is changing lens takes the
 * app down: the system raises an exception there that nothing in the app can catch (TestFlight 8.9.3 (91): a turn landed on one of
 * the five-second pictures). So the turn is a sequence, and it is all the server's, which is why every build in people's hands has
 * it with a deploy alone: the pictures stop (`every` goes to 0, which the camera reads as none), a moment later the camera turns,
 * and a moment after that the pictures start again. The app's timer starts afresh when they do, so the first picture after a turn
 * is a whole CAMERA_EVERY_MS away, long after the new lens is in. A second tap while a turn is on does nothing.
 */
function cameraView(): Node {
  const turn: ActionSpec = { kind: "condition", if: { eq: [P("facing"), "front"] }, then: setState(P("facing"), "back"), else: setState(P("facing"), "front") } as ActionSpec;
  const wait = (ms: number): ActionSpec => ({ kind: "delay", ms }) as ActionSpec;
  const flip: ActionSpec = {
    kind: "condition", if: { falsy: P("turning") },
    then: { kind: "sequence", actions: [
      setState(P("turning"), true), setState(P("every"), 0), wait(CAMERA_STOP_MS),
      turn, wait(CAMERA_TURN_MS),
      setState(P("every"), CAMERA_EVERY_MS), setState(P("turning"), false),
    ] },
  } as ActionSpec;
  const cam: Node = {
    type: "Camera",
    props: { mode: "photo", everyMs: CAMERA_EVERY_MS, quality: 0.5, facing: "back" },
    // `every`: the pictures' own switch, so a turn can stop them (0) and start them again.
    bind: { facing: P("facing"), everyMs: P("every") },
    on: { onComplete: { kind: "sendFile", uri: "$event.uri", path: `${VIDEO}/frame?auto=1` } as ActionSpec },
    style: { width: 132, height: 176, borderRadius: 18, overflow: "hidden", backgroundColor: C.surface },
    children: [col([
      meta("Let Xobe see", { size: 12, style: { textAlign: "center" } }),
      labelled(text("Allow camera", { size: 13, weight: 600, lineHeight: 17 }), "Allow the camera"),
    ], { gap: 6, padding: 10, alignItems: "center", justifyContent: "center", flexGrow: 1 }, {
      kind: "requestPermission", permission: "camera", onGranted: setState(P("camOk"), true), onDenied: toast("Xobe can't see without the camera."),
    } as ActionSpec)],
  } as Node;
  return row([cam, labelled(box([icon("swap", { size: 18 })], { width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: C.line, alignItems: "center", justifyContent: "center" }, flip), "Turn the camera round")], { gap: 10, alignItems: "flex-end", justifyContent: "center" });
}
/** How often the camera takes a picture by itself during the call. */
export const CAMERA_EVERY_MS = 5000;
/** A turn of the camera: after the pictures stop, before the turn (the app draws the stop, and a picture just asked for is on its way). */
export const CAMERA_STOP_MS = 150;
/** And after the turn, before the pictures start again. Their first is then CAMERA_EVERY_MS later. */
export const CAMERA_TURN_MS = 700;

/** The steps Xobe put on the screen, numbered. */
function guide(view: TalkView): Node[] {
  const g = view.guide;
  if (!g) return [];
  return [card([
    text(g.title, { size: 16, weight: 600, lineHeight: 21 }),
    ...g.steps.map((s, i) => row([
      text(`${i + 1}`, { size: 13, weight: 600, color: C.meta, lineHeight: 19, style: { width: 18 } }),
      text(s, { size: 14, lineHeight: 19, style: { flexShrink: 1 } }),
    ], { gap: 8, alignItems: "flex-start" })),
  ], { gap: 8 })];
}

const autoCamera = (ctx: BotsCtx): boolean => ctx.can.has(CAMERA_EVERY_CAPABILITY) && ctx.can.has(SEND_FILE_CAPABILITY);

export function videoCallPage(ctx: BotsCtx, data: VideoCallData | undefined): ReturnType<typeof page> {
  // The camera is the `media` block's (vocabulary 2): the screen says it needs it, and only a phone that has every block the screen
  // then needs gets it. Any other gets the call as before, with Show.
  if (autoCamera(ctx)) {
    const withCamera = vocab2(callPage(ctx, data, true));
    if ((withCamera.needs ?? []).every((b) => hasBlock(ctx, b))) return withCamera;
  }
  return callPage(ctx, data, false);
}

function callPage(ctx: BotsCtx, data: VideoCallData | undefined, camera: boolean): ReturnType<typeof page> {
  const d: VideoCallData = data ?? { view: { state: "none" }, on: false };
  if (!canRealtimeCall(ctx)) {
    return page(ctx, { noWake: true, title: "Video call", back: true, body: [emptyState({ pose: "think", title: "Video calls need a newer app", body: "Update X0 Bot to call Xobe." })] });
  }
  if (!d.on) {
    return page(ctx, { noWake: true, title: "Video call", back: true, body: [emptyState({ pose: "think", title: "Video calls aren't on for you yet", body: "They're coming soon." })] });
  }
  const v = d.view;
  const wants = v.state === "live" && v.video && v.wants ? v.wants : "";
  const showKey = labelled(row([icon("camera", { size: 20, color: wants ? C.paper : C.ink }), text(wants ? "Show" : "Show Xobe", { size: 15, weight: 600, color: wants ? C.paper : C.ink, lineHeight: 20 })], {
    gap: 8, height: 52, paddingHorizontal: 20, borderRadius: 26, alignItems: "center", justifyContent: "center",
    backgroundColor: wants ? C.ink : C.paper, borderWidth: 1, borderColor: wants ? C.ink : C.line,
  }, "cShow"), "Show Xobe with the camera");
  const endKey = labelled(row([text("End", { size: 15, weight: 600, color: C.paper, lineHeight: 20 })], {
    height: 52, paddingHorizontal: 26, borderRadius: 26, alignItems: "center", justifyContent: "center", backgroundColor: "#D8432E",
  }, "cEnd"), "End the call");
  return page(ctx, { noWake: true,
    title: "Video call", back: true, live: [botTopic("talk")],
    state: { c: { phase: "off", said: "", heard: "", rt: {}, blocked: false, shot: null, up: 0, facing: "back", camOk: false, every: CAMERA_EVERY_MS, turning: false } },
    actions: actions(ctx),
    body: [
      title("Video call with Xobe", { size: 22 }),
      blip(ctx, v.state === "live" ? v.mood : undefined),
      // The camera on by itself, where the build can; else Show is the camera.
      ...(camera ? [when(ON, cameraView())] : []),
      // What Xobe is saying, as it says it; what was heard, under it.
      when({ truthy: P("said") }, text("", { size: 16, lineHeight: 22, bind: P("said"), lines: 4, style: { textAlign: "center" } })),
      when({ eq: [PHASE, "connecting"] }, meta("Calling…", { size: 13, style: { textAlign: "center" } })),
      ...(wants ? [when(ON, card([
        meta("Xobe wants to see", { size: 12 }),
        text(wants, { size: 16, weight: 600, lineHeight: 21 }),
      ], { gap: 4 }))] : []),
      ...guide(v),
      when({ truthy: P("blocked") }, card([
        text("Let Xobe hear you", { size: 16, weight: 600, lineHeight: 21 }),
        meta("The call needs the microphone. Allow it in Settings.", { size: 13 }),
        row([primaryButton("Open Settings", { kind: "openSettings", target: "app" } as ActionSpec, { size: "md" })]),
      ], { gap: 8 })),
    ],
    footer: [
      when({ not: ON }, row([grow(), primaryButton("Start the call", "cStart"), grow()])),
      when(ON, col([
        row([showKey, endKey], { gap: 12, justifyContent: "center" }),
        meta(camera ? "Xobe sees through your camera when it needs to; Show sends a picture now." : "Show opens your camera; the picture goes to Xobe.", { size: 12, style: { textAlign: "center" } }),
      ], { gap: 8 })),
    ],
    gap: 16,
  });
}
