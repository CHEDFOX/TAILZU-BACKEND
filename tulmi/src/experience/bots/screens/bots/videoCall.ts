/**
 * A VIDEO CALL WITH XOBE (docs/talk-door.md "Video call"): like calling a friend who knows a lot. Xobe fills the screen, a soft toy
 * in a new colour each call; the person talks; Xobe answers out loud, and can put steps on the screen while it talks them through something.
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
import type { ActionRef, ActionSpec, Condition, Node } from "../../../../../../shared/types/sdui.js";
import { CAMERA_EVERY_CAPABILITY, SEND_FILE_CAPABILITY } from "../../../../../../shared/types/sdui.js";
import {
  type BotsCtx, C, back, box, canRealtimeCall, col, icon, labelled, page, primaryButton, row, seq, text,
  voiceCall, voiceCallSet, voiceStop, when, meta, emptyState, grow, hasBlock,
} from "../../kit.js";
import { callPictures, pickColours, type CallLoop, type CallPicture } from "../../callXobe.js";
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
    // A second call on the same page is another colour.
    cGo: seq({ kind: "condition", if: { eq: [PHASE, "ended"] }, then: setState(P("pic"), `$state.${P("next")}`) } as ActionSpec, setState(PHASE, "connecting"), voiceCall({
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
    // With the camera on the page already, Show takes the picture there and then. Opening the phone's own camera over the call puts the
    // app behind it on Android, and a call whose app goes behind something is parked: Show hung up on the person.
    cSnap: { kind: "condition", if: { eq: [P("perm"), "granted"] }, then: seq(setState(P("snap"), true), toast("Showing Xobe")), else: "cShow" } as ActionSpec,
  };
}

/**
 * WHAT XOBE DOES FOR THE MOOD OF WHAT HE IS SAYING (TalkView.mood, the desktop Ask's moods): laughing, sorry with his eyes down,
 * leaning away from a surprise. The others he says as he says anything.
 */
export const MOOD_LOOP: Readonly<Record<Mood, CallLoop>> = {
  talk: "talk", ponder: "talk", shy: "talk", laugh: "laugh", done: "laugh", sorry: "sorry", nope: "sorry", surprised: "surprised",
};

/**
 * XOBE, THE WHOLE SCREEN: a real toy photographed in a world that goes with his colour, a new colour each call (callXobe.ts). One picture
 * that never moves lies under everything, and over it the loop of what he is doing now; both are the whole scene, so the moment
 * a loop takes to be read is him standing still, never a blank. Where the pictures are is the page's own state (c.pic): it was
 * drawn from a hat when the page opened, and a quiet reload in the middle of a call keeps the state, and so the colour.
 */
function xobe(mood: Mood | undefined): Node[] {
  const fill = { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, width: "100%", height: "100%", borderRadius: 0 };
  const one = (what: CallPicture): Node => ({ type: "Image", props: { contentFit: "cover", radius: 0 }, bind: { source: P(`pic.${what}`) }, style: fill }) as Node;
  const says = MOOD_LOOP[mood ?? "talk"];
  // Read before they are wanted: the loops of a call, out of sight, while he is still waving.
  const ahead: Node = when({ in: [PHASE, ["off", "connecting"]] }, box(
    (["listen", "think", "talk"] as const).map((w) => ({ ...one(w), style: { width: 2, height: 2, borderRadius: 0 } }) as Node),
    { position: "absolute", left: 0, bottom: 0, opacity: 0.01 },
  ));
  return [
    ahead, one("rest"),
    when({ in: [PHASE, ["off", "connecting"]] }, one("hello")),
    when({ eq: [PHASE, "listening"] }, one("listen")),
    when({ eq: [PHASE, "thinking"] }, one("think")),
    when({ eq: [PHASE, "speaking"] }, one(says)),
  ];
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
    props: { mode: "photo", everyMs: CAMERA_EVERY_MS, quality: 0.5, facing: "back", permissionInto: P("perm") },
    // `every`: the pictures' own switch, so a turn can stop them (0) and start them again.
    // `capture`: Show, a picture now; the camera puts it back to false itself.
    bind: { facing: P("facing"), everyMs: P("every"), capture: P("snap") },
    on: { onComplete: {
      kind: "condition", if: { truthy: P("snap") },
      then: { kind: "sendFile", uri: "$event.uri", path: `${VIDEO}/frame` }, else: { kind: "sendFile", uri: "$event.uri", path: `${VIDEO}/frame?auto=1` },
    } as ActionSpec },
    style: { width: 104, height: 139, borderRadius: 20, overflow: "hidden", backgroundColor: C.surface },
    children: [col([
      meta("Let Xobe see", { size: 12, style: { textAlign: "center" } }),
      labelled(text("Allow camera", { size: 13, weight: 600, lineHeight: 17 }), "Allow the camera"),
    ], { gap: 6, padding: 10, alignItems: "center", justifyContent: "center", flexGrow: 1 }, {
      kind: "requestPermission", permission: "camera", onGranted: setState(P("camOk"), true), onDenied: toast("Xobe can't see without the camera."),
    } as ActionSpec)],
  } as Node;
  return box([cam, labelled(box([icon("swap", { size: 16 })], { position: "absolute", right: 6, bottom: 6, width: 36, height: 36, borderRadius: 18, backgroundColor: "rgba(255,255,255,0.78)", alignItems: "center", justifyContent: "center" }, flip), "Turn the camera round")], { position: "relative", width: 104, height: 139 });
}
/** How often the camera takes a picture by itself during the call. */
export const CAMERA_EVERY_MS = 5000;
/** A turn of the camera: after the pictures stop, before the turn (the app draws the stop, and a picture just asked for is on its way). */
export const CAMERA_STOP_MS = 150;
/** And after the turn, before the pictures start again. Their first is then CAMERA_EVERY_MS later. */
export const CAMERA_TURN_MS = 700;

/** The steps Xobe put on the screen, numbered. */
function guide(g: NonNullable<TalkView["guide"]>): Node[] {
  return [
    text(g.title, { size: 16, weight: 600, lineHeight: 21 }),
    ...g.steps.map((s, i) => row([
      text(`${i + 1}`, { size: 13, weight: 600, color: C.meta, lineHeight: 19, style: { width: 18 } }),
      text(s, { size: 14, lineHeight: 19, style: { flexShrink: 1 } }),
    ], { gap: 8, alignItems: "flex-start" })),
  ];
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
  const [now, next] = pickColours(ctx.user?.id ?? "");
  const GLASS = "rgba(255,255,255,0.78)";
  /** A round key on the picture. */
  const key = (name: Parameters<typeof icon>[0], label: string, press: ActionRef, o: { bg?: string; color?: string; size?: number } = {}): Node => {
    const size = o.size ?? 60;
    return labelled(box([icon(name, { size: Math.round(size * 0.4), color: o.color ?? C.ink })], {
      width: size, height: size, borderRadius: size / 2, alignItems: "center", justifyContent: "center", backgroundColor: o.bg ?? GLASS,
    }, press), label);
  };
  const glass = (children: Node[], gap = 8): Node => col(children, { gap, padding: 16, borderRadius: 22, backgroundColor: "rgba(255,255,255,0.88)" });
  const status = (cond: Condition, words: string): Node => when(cond, text(words, { size: 13, lineHeight: 17, color: C.ink }));
  const p = page(ctx, {
    noWake: true, keepAwake: true, title: "Video call", live: [botTopic("talk")], body: [],
    state: { c: {
      phase: "off", said: "", heard: "", rt: {}, blocked: false, shot: null, up: 0, facing: "back", camOk: false, every: CAMERA_EVERY_MS, turning: false,
      perm: "", snap: false, pic: callPictures(now), next: callPictures(next),
    } },
    actions: actions(ctx),
  });
  const root: Node = {
    type: "Stack",
    style: { flex: 1, flexDirection: "column", position: "relative", overflow: "hidden", backgroundColor: C.paper },
    children: [
      ...xobe(v.state === "live" ? v.mood : undefined),
      {
        type: "SafeArea",
        props: { edges: ["top", "bottom"], barStyle: "dark-content" },
        style: { flex: 1, flexDirection: "column", paddingHorizontal: 18, paddingTop: 8, paddingBottom: 14 },
        children: [
          row([
            key("back", "Back", back(), { size: 44 }),
            col([
              text("Xobe", { size: 18, weight: 600, lineHeight: 23 }),
              status({ eq: [PHASE, "connecting"] }, "Calling…"),
              status({ eq: [PHASE, "listening"] }, "Listening"),
              status({ eq: [PHASE, "thinking"] }, "Thinking…"),
              status({ eq: [PHASE, "speaking"] }, "Talking"),
              status({ eq: [PHASE, "ended"] }, "Call ended"),
            ], { gap: 1, flexGrow: 1, flexShrink: 1, paddingTop: 2 }),
            // The camera on by itself, where the build can; else Show is the camera.
            ...(camera ? [when(ON, cameraView())] : []),
          ], { gap: 12, alignItems: "flex-start" }),
          grow(),
          col([
            ...(wants ? [when(ON, glass([meta("Xobe wants to see", { size: 12 }), text(wants, { size: 16, weight: 600, lineHeight: 21 })], 4))] : []),
            ...(v.guide ? [glass(guide(v.guide))] : []),
            // What Xobe is saying, as he says it.
            when({ truthy: P("said") }, text("", { size: 17, weight: 600, lineHeight: 23, bind: P("said"), lines: 4, style: { textAlign: "center" } })),
            when({ truthy: P("blocked") }, glass([
              text("Let Xobe hear you", { size: 16, weight: 600, lineHeight: 21 }),
              meta("The call needs the microphone. Allow it in Settings.", { size: 13 }),
              row([primaryButton("Open Settings", { kind: "openSettings", target: "app" } as ActionSpec, { size: "md" })]),
            ])),
            when({ not: ON }, row([grow(), primaryButton("Start the call", "cStart"), grow()], { paddingTop: 6 })),
            when(ON, row([
              wants
                ? labelled(row([icon("camera", { size: 22, color: C.paper }), text("Show", { size: 16, weight: 600, color: C.paper, lineHeight: 21 })], {
                  gap: 8, height: 60, paddingHorizontal: 24, borderRadius: 30, alignItems: "center", justifyContent: "center", backgroundColor: C.ink,
                }, camera ? "cSnap" : "cShow"), "Show Xobe with the camera")
                : key("camera", "Show Xobe with the camera", camera ? "cSnap" : "cShow"),
              key("close", "End the call", "cEnd", { bg: "#D8432E", color: C.paper }),
            ], { gap: 28, justifyContent: "center", alignItems: "center", paddingTop: 6 })),
          ], { gap: 14 }),
        ],
      } as Node,
    ],
  };
  return { ...p, root };
}
