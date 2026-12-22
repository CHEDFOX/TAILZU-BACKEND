/**
 * A MEETING IN THE ROOM (src/room, docs/room.md): two screens.
 *
 *   bots.room              what it is about (the person says it first), Start, and the meetings before
 *   bots.room.meeting?m=   one meeting: recording (a big Stop, how long, the level), being read (Blip at it), or read (what X0 thinks,
 *                          each person, the moments, the dynamics, agreed, open, risks, next, and the transcript)
 *
 * THE RECORDING, WITH THE APP AS IT IS. recordVoice takes ten minutes at most and sends what it took to POST /v1/transcribe-clean, with
 * the language we give it: "room:<id>" makes the server keep it for this meeting and answer at once (routes/writing/transcribe.ts). Its
 * onDone starts the next part, so one meeting is part after part with only the moment of sending between them. Stop sets `r.stop` and
 * taps the recorder: the part being taken is sent, and onDone, seeing the stop, ends the meeting (POST …/end) instead. The phone has to
 * stay on this screen while it records: leaving it ends the recording.
 */
import type { ActionSpec, Condition, Node } from "../../../../../../shared/types/sdui.js";
import {
  type BotsCtx, C, botBuddy, botMoment, card, col, emptyState, grow, listRow, meta, open, page, primaryButton, quietButton, row,
  sectionLabel, seq, text, title, when, SCREENS,
} from "../../kit.js";
import type { BotsDeps } from "../../live.js";
import { field, setState, toast } from "./parts.js";
import { botTopic } from "../../../../live/topics.js";
import type { RoomView } from "../../../../room/service.js";
import type { Gender } from "../../../../room/read.js";

const TOPIC = botTopic("room");
const R = (k: string): string => `r.${k}`;
const cond = (c: Condition, then: ActionSpec | string, otherwise?: ActionSpec | string): ActionSpec =>
  ({ kind: "condition", if: c, then, ...(otherwise ? { else: otherwise } : {}) }) as ActionSpec;
const clock = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** The day a meeting was, in the person's own time, as it is read: "22 Dec". */
const dayWords = (at: number, tz: number): string => { const d = new Date(at + tz * 60_000); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`; };
/** How long it ran, in words: a bare "14:25" beside a date reads as a time of day. */
const lengthWords = (s: number): string => (s < 60 ? "under a minute" : s < 3600 ? `${Math.round(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`);
const genderWord = (g: Gender): string => (g === "male" ? "male voice" : g === "female" ? "female voice" : "voice unclear");

// ===================================================================== bots.room: what it is about, and Start

export interface RoomListData { meetings: RoomView[]; down?: boolean }

export async function loadRoomList(_ctx: BotsCtx, deps: Pick<BotsDeps, "api">): Promise<RoomListData> {
  return deps.api<{ meetings: RoomView[] }>("GET", "/v1/room").then((r) => ({ meetings: r.meetings ?? [] })).catch(() => ({ meetings: [], down: true }));
}

export function roomListPage(ctx: BotsCtx, data: RoomListData | undefined): ReturnType<typeof page> {
  const d = data ?? { meetings: [] };
  const start: ActionSpec = cond({ falsy: "situation" }, toast("Tell me what it's about first."), {
    kind: "callEndpoint", method: "POST", path: "/v1/room/start", body: { situation: "$state.situation" }, assignTo: "started",
    onSuccess: { kind: "navigate", screenId: SCREENS.roomMeeting, params: { m: "$state.started.meeting.id" } },
    onError: toast("Couldn't start it just now. Try again."),
  } as ActionSpec);
  return page(ctx, { noWake: true,
    title: "Meeting in the room", back: true, live: [TOPIC],
    state: { situation: "", started: null },
    body: [
      title("Meeting in the room", { size: 22 }),
      meta("Tell me what it's about, then I'll listen. When it ends I'll tell you who said what, what was really going on, and what I'd do now.", { size: 14, lineHeight: 20 }),
      card([
        text("What's this meeting?", { size: 15, weight: 600, lineHeight: 20 }),
        field("room-situation", "situation", "Who's there, what it's about, what you want from it…", { multiline: true, size: 15 }),
        meta("Let everyone in the room know you're recording.", { size: 12 }),
        row([primaryButton("Start recording", start)]),
      ], { gap: 10 }),
      ...(d.meetings.length ? [sectionLabel("Before"), card(d.meetings.map((m) => listRow({
        label: m.reading?.headline || m.situation || "A meeting",
        sub: `${dayWords(m.at, ctx.tzOffsetMinutes)} · ${m.state === "read" ? lengthWords(m.seconds) : m.state === "reading" ? "being read" : m.state === "recording" ? "recording" : "couldn't be read"}`,
        onPress: open(SCREENS.roomMeeting, { m: m.id }),
      })), { padding: 0, gap: 0 })] : []),
    ],
    gap: 16,
  });
}

// ===================================================================== bots.room.meeting: recording, reading, read

export interface RoomMeetingData { meeting: RoomView | null }

export async function loadRoomMeeting(ctx: BotsCtx, deps: Pick<BotsDeps, "api">): Promise<RoomMeetingData> {
  const id = String(ctx.params.m ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { meeting: null };
  return deps.api<{ meeting: RoomView }>("GET", `/v1/room/${id}`).then((r) => ({ meeting: r.meeting })).catch(() => ({ meeting: null }));
}

/**
 * Blip's stage on the meeting screens. A stage much wider than him puts him left of the middle (he stands at its left third, his
 * state dot at its right), so the screen looked lopsided over text that is centred; this one is as wide as he needs.
 */
const STAGE = { width: 200, height: 220, size: 150 } as const;

function recordActions(id: string): Record<string, ActionSpec> {
  const rec: ActionSpec = {
    kind: "recordVoice", assignTo: R("last"), statePath: R("phase"), levelTo: R("level"), language: `room:${id}`, maxSeconds: 600,
    onDone: "rNext", onError: "rErr", onBlocked: setState(R("blocked"), true),
  } as ActionSpec;
  return {
    rRec: rec,
    rStart: seq(setState(R("stop"), false), setState(R("on"), true), "rRec") as ActionSpec,
    // A part is in: the next one, unless Stop was tapped, then the meeting ends.
    rNext: cond({ truthy: R("stop") }, "rEnd", seq({ kind: "incrementState", path: R("parts") } as ActionSpec, "rRec") as ActionSpec),
    // The microphone failed: try again, twice; then end with what there is.
    rErr: seq({ kind: "incrementState", path: R("errs") } as ActionSpec, cond({ gte: [R("errs"), 3] },
      seq(toast("The microphone stopped. I'll go through what I have."), "rEnd") as ActionSpec,
      cond({ truthy: R("stop") }, "rEnd", "rRec"))) as ActionSpec,
    // Stop: the part being taken goes, and onDone ends the meeting.
    rStop: seq(setState(R("stop"), true), rec) as ActionSpec,
    rEnd: { kind: "callEndpoint", method: "POST", path: `/v1/room/${id}/end`, body: {}, onSuccess: { kind: "refresh" }, onError: toast("Couldn't finish it just now. Try again.") } as ActionSpec,
  };
}

function recording(m: RoomView): Node[] {
  const listening: Condition = { eq: [R("phase"), "listening"] };
  return [
    // The title says what is true: nothing is recorded until Start is tapped.
    when({ falsy: R("on") }, title("Ready when you are", { size: 22 })),
    when({ truthy: R("on") }, title("Recording", { size: 22 })),
    ...(m.situation ? [meta(m.situation, { size: 14, lineHeight: 20 })] : []),
    col([
      botBuddy({ kind: "custom", color: C.ink, life: "room.listen", width: STAGE.width, height: STAGE.height, size: STAGE.size, state: "idle", act: "settle" }),
    ], { alignItems: "center" }),
    when({ falsy: R("on") }, col([
      meta("Put the phone where it can hear everyone, and keep X0 open on this screen until you stop.", { size: 13, style: { textAlign: "center" } }),
      row([grow(), primaryButton("Start", "rStart"), grow()]),
    ], { gap: 12 })),
    when({ truthy: R("on") }, col([
      when(listening, text("Listening…", { size: 16, weight: 600, lineHeight: 21, style: { textAlign: "center" } })),
      when({ eq: [R("phase"), "busy"] }, meta("Saving this part…", { size: 13, style: { textAlign: "center" } })),
      meta("Keep X0 open on this screen; it won't lock while it records. I'll go through it when you stop.", { size: 12, style: { textAlign: "center" } }),
      when({ falsy: R("stop") }, row([grow(), primaryButton("Stop and read it", "rStop"), grow()])),
      when({ truthy: R("stop") }, meta("Finishing…", { size: 13, style: { textAlign: "center" } })),
    ], { gap: 10 })),
    when({ truthy: R("blocked") }, card([
      text("Let X0 hear the room", { size: 16, weight: 600, lineHeight: 21 }),
      meta("Recording needs the microphone. Allow it in Settings.", { size: 13 }),
      row([primaryButton("Open Settings", { kind: "openSettings", target: "app" } as ActionSpec, { size: "md" })]),
    ], { gap: 8 })),
  ];
}

function readingNow(ctx: BotsCtx): Node[] {
  return [
    title("Going through it", { size: 22 }),
    col([botBuddy({ kind: "custom", color: C.ink, life: "room.read", width: STAGE.width, height: STAGE.height, size: STAGE.size, state: "idle", ...botMoment(ctx, "t.prepare", "loop") })], { alignItems: "center" }),
    meta("Working out who said what, and what was really going on. It takes a minute or two; I'll send you a notification.", { size: 14, lineHeight: 20, style: { textAlign: "center" } }),
  ];
}

function bullets(label: string, items: readonly string[]): Node[] {
  if (!items.length) return [];
  return [sectionLabel(label), card(items.map((x) => row([text("·", { size: 15, color: C.meta, lineHeight: 21 }), text(x, { size: 15, lineHeight: 21, style: { flexShrink: 1 } })], { gap: 8, alignItems: "flex-start" })), { gap: 8 })];
}

function readDone(m: RoomView): Node[] {
  const r = m.reading;
  const name = new Map(m.speakers.map((s) => [s.id, s.label]));
  const turns = m.turns.slice(0, 400);
  if (!r) return [title("Your meeting", { size: 22 }), meta("I heard it, but couldn't make up my mind about it. The transcript is below.", { size: 14 }), ...transcript(m, name, turns)];
  return [
    title(r.headline || "Your meeting", { size: 22 }),
    meta(`${lengthWords(m.seconds)} · ${m.speakers.length} ${m.speakers.length === 1 ? "voice" : "voices"}`, { size: 13 }),
    card(r.take.split(/\n+/).filter(Boolean).map((p) => text(p, { size: 15, lineHeight: 22 })), { gap: 10 }),
    sectionLabel("Who was there"),
    card(m.speakers.map((s) => {
      const p = r.people.find((x) => x.speaker === s.id || x.speaker === s.label);
      return col([
        row([text(s.label, { size: 15, weight: 600, lineHeight: 20 }), grow(), meta(`${genderWord(s.gender)} · spoke ${clock(s.seconds)}`, { size: 12 })], { alignItems: "center" }),
        ...(p ? [meta(p.seems, { size: 13 }), text(p.stance, { size: 14, lineHeight: 20 })] : []),
      ], { gap: 4 });
    }), { gap: 14 }),
    ...(r.moments.length ? [sectionLabel("Moments that mattered"), card(r.moments.map((x) => col([
      row([text(x.at, { size: 12, weight: 600, color: C.meta, lineHeight: 17 }), text(x.what, { size: 14, weight: 600, lineHeight: 19, style: { flexShrink: 1 } })], { gap: 8, alignItems: "flex-start" }),
      meta(x.why, { size: 13 }),
    ], { gap: 2 })), { gap: 12 })] : []),
    ...(r.dynamics ? [sectionLabel("Under the words"), card([text(r.dynamics, { size: 15, lineHeight: 22 })])] : []),
    ...bullets("Agreed", r.agreed),
    ...bullets("Still open", r.open),
    ...bullets("Watch out for", r.risks),
    ...bullets("What I'd do next", r.next),
    ...transcript(m, name, turns),
  ];
}

function transcript(m: RoomView, name: Map<string, string>, turns: RoomView["turns"]): Node[] {
  if (!turns.length) return [];
  const first = turns.slice(0, 12);
  const rest = turns.slice(12);
  const line = (t: RoomView["turns"][number]): Node => col([
    meta(`${clock(t.at)} · ${name.get(t.speaker) ?? t.speaker}`, { size: 12 }),
    text(t.text, { size: 14, lineHeight: 20 }),
  ], { gap: 2 });
  return [
    sectionLabel("Who said what"),
    card([
      ...first.map(line),
      ...(rest.length ? [
        when({ falsy: "allTurns" }, quietButton(`Show all ${turns.length}`, setState("allTurns", true))),
        when({ truthy: "allTurns" }, col(rest.map(line), { gap: 12 })),
      ] : []),
    ], { gap: 12 }),
    ...(m.turns.length > turns.length ? [meta("The rest of a long meeting is left out here.", { size: 12 })] : []),
  ];
}

export function roomMeetingPage(ctx: BotsCtx, data: RoomMeetingData | undefined): ReturnType<typeof page> {
  const m = data?.meeting ?? null;
  if (!m) return page(ctx, { noWake: true, title: "Meeting", back: true, body: [emptyState({ pose: "think", title: "Couldn't find that meeting", body: "It may have been deleted." })] });
  const remove: ActionSpec = { kind: "callEndpoint", method: "DELETE", path: `/v1/room/${m.id}`, onSuccess: { kind: "navigateBack" }, onError: toast("Couldn't delete it just now.") } as ActionSpec;
  const body = m.state === "recording" ? recording(m)
    : m.state === "reading" ? readingNow(ctx)
      : m.state === "read" ? readDone(m)
        : [title("Couldn't go through it", { size: 22 }), meta(m.reason || "Something went wrong.", { size: 14 })];
  return page(ctx, { noWake: true,
    title: "Meeting", back: true, live: [TOPIC],
    state: { r: { phase: "idle", level: 0, last: "", stop: false, on: false, parts: 0, errs: 0, blocked: false }, allTurns: false },
    ...(m.state === "recording" ? { actions: recordActions(m.id), keepAwake: true } : {}),
    body: [...body, ...(m.state === "recording" ? [] : [row([quietButton("Delete this meeting", remove)])])],
    gap: 16,
  });
}
