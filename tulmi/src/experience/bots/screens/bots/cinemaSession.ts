/**
 * A SESSION'S OWN SCREEN (bots.session, params s): one conversation with a bot and everything made in it, which never closes.
 *
 *   the head        back, what the session is about, when it began and how much is in it
 *   the talk        what the person said (in the black bubble) and what the bot answered, oldest first, with what was made drawn where
 *                   it happened: a film at whatever stage it has reached, a picture full width
 *   picked up       a dotted line across the talk wherever the session was left and come back to (sessions.ts GAP_MS), with the date in
 *                   the break - the same dotted language the thread outside is drawn in
 *   the card        what the bot thinks they want (src/cinema/propose.ts): the length and the shape already chosen from what they said,
 *                   every other length and shape a tap away, the concept in its own words, a line to change it, and Create
 *   the foot        a box to say the next thing
 *
 * The film a session made is drawn AS IT IS, so the making happens in the talk rather than somewhere else: writing the script, the
 * script to say go to, the storyboard, the shots as they are filmed, the finished film to watch. The person never leaves the
 * conversation to find out how it is going.
 *
 * Never a model, a score or a cost (src/cinema/public.ts): the screens read a film as the person sees it.
 */
import type { ActionSpec, Node } from "../../../../../../shared/types/sdui.js";
import type { MadeInSession } from "../../../../cinema/service.js";
import { editOn } from "../../../../cinema/switches.js";
import type { Kind, Proposal } from "../../../../cinema/propose.js";
import { CINEMA_SLUG, type Aspect } from "../../../../cinema/types.js";
import { botTopic } from "../../../../live/topics.js";
import {
  type BotsCtx, C, box, call, col, grow, icon, meta, notice, page, picture, primaryButton, quietButton, row, SCREENS, secondaryButton, seq, shapes, text, when,
} from "../../kit.js";
import { botLook } from "../../palette.js";
import { type BotsScreen, screen } from "../../registry.js";
import { toast } from "../firstRun/parts.js";
import { mailField } from "./mailCards.js";
import { bubble } from "./parts.js";
import { abs, CINEMA, openFilm, statusLine } from "./cinemaScreens.js";
import { frameBox, makingFrame, momentFor } from "./cinemaMaking.js";
import { loadScenes, SCENES, type ScenesData } from "./cinema3dData.js";
import { editThis } from "./cinemaEdit.js";
import { howIRead } from "./cinemaRead.js";
import { isDesk, setState } from "./parts.js";

type Deps = Parameters<NonNullable<BotsScreen["load"]>>[1];

const A = "/v1/botsapp/bots";
const said = (message: string): ActionSpec => ({ kind: "toast", message, tone: "success" } as ActionSpec);
const refresh: ActionSpec = { kind: "refresh" };
const plain = (s: string | null | undefined): string => String(s ?? "").trim();

/** A silence longer than this is drawn as a break in the talk (botsBots/sessions.ts GAP_MS). */
const GAP_MS = 6 * 3_600_000;

export interface SessionTurn { id: string; role: "me" | "bot"; text: string; at: number }
export interface SessionView {
  session: { id: string; bot: string; title: string; startedAt: number; touchedAt: number };
  turns: SessionTurn[];
  proposal?: Proposal;
  made?: MadeInSession[];
}
export type SessionData = { view?: SessionView; down?: boolean; scenes?: ScenesData };

export const openSession = (id: string): ActionSpec => ({ kind: "navigate", screenId: SCREENS.session, params: { s: id } });

export async function loadSession(ctx: BotsCtx, deps: Deps): Promise<SessionData> {
  const id = /^[A-Za-z0-9_-]{1,64}$/.test(String(ctx.params.s ?? "")) ? String(ctx.params.s) : "";
  if (!id) return { down: true };
  const view = await deps.api<SessionView>("GET", `${A}/session/${id}`).catch(() => undefined);
  if (!view) return { down: true };
  // Whether this server can build in 3D (and what is built from which picture) is only asked when there is a picture to offer it on.
  const scenes = view.made?.some((m) => m.kind === "picture") ? await loadScenes(deps).catch(() => undefined) : undefined;
  return { view, ...(scenes ? { scenes } : {}) };
}

const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "today", "yesterday", "9 Nov" - how the break in the talk says when it was picked up. */
function whenWord(at: number, now: number): string {
  const d = new Date(at);
  const days = Math.floor((now - at) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 7) return DAY[d.getUTCDay()] ?? "";
  return `${d.getUTCDate()} ${MON[d.getUTCMonth()]}`;
}

/** Longer than any column is wide. */
const DOTS_W = 2400;

/** The dotted line across the talk where the session was left and come back to. */
function pickedUp(label: string): Node {
  // EDGE TO EDGE: a long run of dots, clipped to each side's room. At a fixed 120 the dots stopped short of the label on a wide
  // column and the line read as two stray dashes. The left run is held at its right end, so both sides meet the label evenly.
  const dots = (): Node => shapes([{ d: `M1 1 H ${DOTS_W}`, stroke: "#c0adbd", strokeWidth: 2, dash: "1 7", linecap: "round" }], { viewBox: `0 0 ${DOTS_W} 2`, width: DOTS_W, height: 2 });
  const side = (end: "flex-start" | "flex-end"): Node => row([dots()], { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, overflow: "hidden", justifyContent: end, alignItems: "center", height: 2 });
  return row([
    side("flex-end"),
    meta(`picked up again · ${label}`, { size: 11, lines: 1, style: { flexShrink: 0 } }),
    side("flex-start"),
  ], { gap: 10, alignItems: "center", marginVertical: 8 });
}

/**
 * A film in the talk, as it is right now. The same card from the first second to the last: it says what is happening, shows the still
 * once there is one, and carries the one thing to do when the film waits for the person.
 */
function filmInTalk(ctx: BotsCtx, m: Extract<MadeInSession, { kind: "film" }>, desk: boolean, color: string): Node {
  const F = `${CINEMA}/films/${m.id}`;
  const line = m.status === "board" && m.animatic
    ? "Watch the storyboard, then say go"
    : statusLine({ status: m.status, hold: m.hold, shots: m.shots, done: m.done });
  const act = m.status === "script"
    ? primaryButton("Make the storyboard", call("POST", `${F}/approve-script`, {}, { ok: seq(said("Drawing your storyboard."), refresh), fail: toast("Couldn't start just now. Try again.") }), { size: "md" })
    : m.status === "board"
      ? primaryButton("Film it", call("POST", `${F}/approve-board`, {}, { ok: seq(said("Filming."), refresh), fail: toast("Couldn't start just now. Try again.") }), { size: "md" })
      : m.status === "done" && m.film
        ? primaryButton("Watch", { kind: "openUrl", url: abs(m.film), external: true } as ActionSpec, { size: "md" })
        : null;
  // The film's own shape, but never so tall that it swallows the talk around it. Until it is finished the frame is his
  // room, and he is in it doing the work the film is at (cinemaMaking.ts); finished, it is the film.
  const { w, h } = frameBox(m.aspect, desk ? 320 : 358, 260);
  const done = m.status === "done" && !!m.poster;
  const frame = done
    ? picture(abs(m.poster!), w, h, { radius: 14, fit: "cover", background: C.surface, label: plain(m.title) })
    : makingFrame(ctx, { color, life: `film.${m.id}`, moment: momentFor(m), w, h });
  const save = done && m.film
    ? [secondaryButton("Save it", { kind: "download", url: abs(m.film), filename: `${plain(m.title).replace(/[^\w -]+/g, "").trim() || "film"}.mp4` } as ActionSpec, { size: "md" })]
    : [];
  // The animatic, while the storyboard waits on them: the whole film, at its real length, in the frames he drew, with the
  // words over it. It is what "say go" should mean - you have seen it - and it cost nothing to make.
  const watchBoard = m.status === "board" && m.animatic
    ? [secondaryButton(m.animaticSeconds ? `Watch it: ${Math.round(m.animaticSeconds)}s` : "Watch it", { kind: "openUrl", url: abs(m.animatic), external: true } as ActionSpec, { size: "md" })]
    : [];
  return col([
    frame,
    row([col([
      text(plain(m.title) || "Your film", { size: 15.5, weight: 600, lineHeight: 20, lines: 1 }),
      meta(line, { size: 12.5, lineHeight: 17 }),
    ], { gap: 2, flexShrink: 1 }), grow()], { gap: 8, alignItems: "center" }),
    row([...(act ? [act] : []), ...watchBoard, secondaryButton("Open it", openFilm(m.id), { size: "md" }), ...save], { gap: 8, flexWrap: "wrap" }),
  ], { gap: 10, marginVertical: 4 });
}

/** A film's shapes include one a picture is not made in (5:4): a picture or a 3D idea gets its neighbour. */
const shapeFor = (kind: Kind, a: Aspect): Aspect => (kind !== "film" && a === "5:4" ? "4:5" : a);

/** "Make it 3D" on a picture in the talk, only where this server can render, and "See it in 3D" once it is built (the same two things the 3D page offers). */
function build3d(pictureId: string, scenes: ScenesData | undefined): Node[] {
  if (scenes?.render.ok !== true) return [];
  const built = scenes.scenes.find((x) => x.from === pictureId);
  if (built) return [row([secondaryButton("See it in 3D", { kind: "navigate", screenId: SCREENS.cinemaScene, params: { s: built.id } } as ActionSpec, { size: "md" })])];
  return [row([secondaryButton("Make it 3D", call("POST", SCENES, { picture: pictureId }, {
    ok: seq(said("Building it in 3D. It shows here as it goes, a few minutes in all."), refresh),
    fail: toast("Couldn't start that. If something is already building, wait for it to finish."),
  }), { size: "md", icon: "spark" })])];
}

/**
 * THE CARD: what it understood, in a sentence, and Create. The length and the shape it chose are a line under it, not a form; to change
 * either, or anything else, they say so in the box below and the card is proposed again. A film is only filmed once the storyboard is
 * agreed, a picture is made now, and a 3D idea starts as its picture. Nothing is made, or charged, before Create.
 */
function proposalCard(given: Proposal, session: string): Node {
  // A proposal from before kinds existed is a film.
  const kind: Kind = given.kind ?? "film";
  const make = kind === "film"
    ? call("POST", `${CINEMA}/films`, { idea: given.concept, length: given.seconds, aspect: given.aspect, session }, { ok: seq(said("On it."), refresh), fail: toast("Couldn't start the film. Try again.") })
    : seq(setState("sp_busy", true), call("POST", `${CINEMA}/pictures`, { words: given.concept, aspect: shapeFor(kind, given.aspect), session, ...(kind === "scene" ? { for3d: true } : {}) }, {
      ok: seq(setState("sp_busy", false), refresh), fail: seq(setState("sp_busy", false), toast("Couldn't make that picture. Try again.")),
    })) as ActionSpec;
  return col([
    text(plain(given.concept), { size: 15, lineHeight: 21 }),
    meta([kind === "film" ? `${given.seconds} seconds` : kind === "scene" ? "In 3D" : "Picture", shapeFor(kind, given.aspect)].join(" · "), { size: 12.5 }),
    when({ falsy: "sp_busy" }, primaryButton("Create", make, { size: "lg", wide: true })),
    when({ truthy: "sp_busy" }, meta("Making it…", { size: 13, align: "center" })),
  ], { gap: 12, padding: 16, borderRadius: 20, borderWidth: 1, borderColor: C.line, backgroundColor: C.paper });
}

export function sessionPage(ctx: BotsCtx, d: SessionData) {
  const desk = isDesk(ctx);
  const v = d.view;
  if (!v) {
    return page(ctx, {
      back: true, title: "Session",
      body: [notice("This conversation couldn't be read.", { mark: "close" })],
      gap: 18,
    });
  }
  const s = v.session;
  const now = Date.now();
  const look = botLook(CINEMA_SLUG, ctx.live.bots.find((b) => b.slug === CINEMA_SLUG)?.color);
  const made = [...(v.made ?? [])];
  const body: Node[] = [
    col([
      text(plain(s.title) || "New session", { size: desk ? 22 : 20, weight: 700, lineHeight: 26 }),
      meta(`${whenWord(s.startedAt, now)} · ${v.turns.length} messages${made.length ? ` · ${made.length} made` : ""}`, { size: 12 }),
    ], { gap: 3 }),
  ];

  // The talk, with what was made drawn where it happened, and a dotted line across every silence.
  let last = 0;
  const drawMade = (until: number) => {
    while (made.length && made[0]!.at <= until) {
      const m = made.shift()!;
      body.push(m.kind === "film" ? filmInTalk(ctx, m, desk, look.color) : col([
        picture(abs(m.url), desk ? 320 : 358, desk ? 320 : 358, { radius: 14, fit: "cover", background: C.surface, label: plain(m.title) }),
        meta(plain(m.title), { size: 12 }),
        ...howIRead(m.id, m),
        ...(editOn() ? [row([quietButton("Edit it", editThis("picture", m.id), { size: "md" })])] : []),
        ...build3d(m.id, d.scenes),
      ], { gap: 6, marginVertical: 4 }));
    }
  };
  for (const t of v.turns) {
    if (last && t.at - last > GAP_MS) body.push(pickedUp(whenWord(t.at, now)));
    drawMade(t.at);
    // Your own words in the black bubble every other chat draws them in, on the phone and in the window (parts.ts bubble).
    body.push(t.role === "me"
      ? bubble(ctx, plain(t.text), true)
      : text(plain(t.text), { size: 14, color: C.grey70, lineHeight: 20 }));
    last = t.at;
  }
  drawMade(Number.MAX_SAFE_INTEGER);

  if (v.proposal) body.push(proposalCard(v.proposal, s.id));

  const say = {
    kind: "condition", if: { truthy: "ss_say" },
    then: call("POST", `${A}/chat/${s.bot}`, { message: "$state.ss_say", session: s.id }, {
      ok: seq(setState("ss_say", ""), refresh),
      fail: toast("Couldn't send that. Try again."),
    }),
    else: toast("Say something first."),
  } as ActionSpec;

  return page(ctx, {
    back: true, backTitle: "Back", title: plain(s.title) || "Session", nav: s.bot,
    ...(desk ? { maxWidth: 720 } : {}),
    body,
    footer: [row([
      box([mailField("ss_say", "Say something…", desk, { label: "your message", onSubmit: say })], { flexGrow: 1, flexShrink: 1 }),
      roundSend(say),
    ], { gap: 10, alignItems: "center" })],
    gap: 14,
    live: [botTopic(s.bot)],
    state: { ss_say: "", sp_busy: false },
  });
}

const roundSend = (onPress: ActionSpec): Node =>
  box([icon("send", { size: 20, color: C.paper })], { width: 48, height: 48, borderRadius: 24, backgroundColor: C.ink, alignItems: "center", justifyContent: "center", flexShrink: 0 }, onPress);

export const sessionScreens: BotsScreen[] = [
  screen<SessionData>({
    id: SCREENS.session,
    load: (ctx, deps: Deps) => loadSession(ctx, deps),
    build: (ctx, d) => sessionPage(ctx, d ?? {}),
  }),
];
