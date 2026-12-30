/**
 * ACTIVITIES, ONE PIECE OF WORK (bots.activities.item, `id`; docs/activities.md): what came of it, whole, and what can be done with it now.
 *
 * Most work has a page of its own (a job, a film, a meeting's notes) and its row goes there. These have none anywhere else in the app (botsBots/activityOne.ts):
 *
 *   a routine's answer        the answer, to copy or share, and the routine's own buttons: Run now, Pause, Change, Delete
 *   a change in an app        the exact words that were agreed to, and the way to what X0 may do in that app
 *   a task on the computer    what was said there; Cancel while it waits
 *   what Ask did there        the words it ended with
 *   a picture                 the picture: Share, Save, in 3D, Delete
 *   a page being watched      what it says now and what has happened there: Open the page, Stop watching. One nobody reads any more: what it said last, and when
 *   a video call with X0      what came of it, the pictures X0 looked at with what it said to each, the steps, all that was said: Call again, Delete (callAfter.ts)
 *   Xode's standing work      when it runs next: Run now, Pause, Delete, and the job it made last
 *
 * What came to nothing can be asked for again with one tap, in the words it was asked with. The steps it took are not here, and nor is the chat that asked for it.
 *
 * "Hide from Activities" is last and quiet: it takes the row off the list and touches nothing else.
 */
import { MEDIA_SAVE_CAPABILITY, type ActionSpec, type Node } from "../../../../../../shared/types/sdui.js";
import { oneId, type OneKind, type WorkOne } from "../../../../botsBots/activityOne.js";
import { timeSaid } from "../../../../botsBots/activityWhen.js";
import { saying, w, type Phrase } from "../../../say.js";
import { verbatim } from "../../../verbatim.js";
import { copyablePicture, copyWords, plainWords } from "../../copy.js";
import { atText, box, C, call, col, hasSpaces, icon, open, page, row, SCREENS, seq, text, toTab, when, type BotsCtx } from "../../kit.js";
import { leave, stayed } from "../../leave.js";
import { shareTo } from "../../shareAction.js";
import { sitesOn, watchPath } from "../../sites.js";
import { openMedia } from "../media.js";
import { answered, answering, asItIs, asked, emptyCard, headline, markOf, openLink, pills, pressActions, PRESSES, pressState, signOf, small, standingControls, type At, type Control } from "./activityParts.js";
import { loadScenes, SCENES } from "./cinema3dData.js";
import { videoCallBody } from "./callAfter.js";
import { answerBlocks, enc, isDesk, refresh, toast } from "./parts.js";

/** What the page is drawn from: the thing, or why there is none. A picture also says whether it can be made in 3D here, or was (`scene`). */
export interface ActivityOneData { one?: WorkOne; gone?: true; down?: true; can3d?: true; scene?: string }

type Api = { api<T>(method: "GET", path: string): Promise<T> } & Parameters<typeof loadScenes>[0];

export async function loadActivity(ctx: BotsCtx, deps: Api): Promise<ActivityOneData> {
  const id = String(ctx.params.id ?? "");
  if (!oneId(id)) return { gone: true };
  try {
    const one = await deps.api<WorkOne>("GET", `/v1/botsapp/activities/item?id=${enc(id)}&tz=${ctx.tzOffsetMinutes}`);
    if (!one.picture) return { one };
    const all = await loadScenes(deps).catch(() => undefined);
    const built = all?.scenes.find((x) => x.from === one.item.ref);
    return { one, ...(built ? { scene: built.id } : all?.render.ok ? { can3d: true as const } : {}) };
  } catch (err) { return (err as { status?: number } | null)?.status === 404 ? { gone: true } : { down: true }; }
}

/** "Today 11:54 am" with its hour in one piece, so "am" is never alone on the next line. */
const unbroken = (p: Phrase): Phrase => ("w" in p && p.f?.time ? { ...p, f: { ...p.f, time: p.f.time.replace(/ /g, "\u00a0") } } : p);

/** A frame round words that are somebody's own, or an app's. */
const quoted = (kids: Node[]): Node => col(kids, { gap: 10, padding: 16, borderRadius: 18, borderWidth: 1, borderColor: C.line });

// ===================================================================== each kind: what came of it, and its buttons

/** A routine's latest answer, and the routine itself. */
function runBody(a: At, one: WorkOne): Node[] {
  const { ctx } = a;
  const { item, text: words } = one;
  const plain = words ? plainWords(words) : "";
  return [
    ...(words ? [
      col(answerBlocks(words, item.bot.color, 15, { ctx }), { gap: 12 }),
      pills([
        { words: "Copy", onPress: copyWords(ctx, plain) },
        ...(hasSpaces(ctx) ? [{ words: "Share", onPress: shareTo({ kind: "answer", title: item.title, text: words, bot: item.bot.slug }) }] : []),
      ]),
    ] : []),
    col([
      headline([w("This routine")]),
      ...(one.when ? [small([...(one.on ? [] : [w("Paused")]), w(one.when)])] : []),
      ...answering(a, item.id, standingControls(`/v1/routines/${enc(item.ref)}`, !!one.on, PRESSES.runNow(item.ref), {
        change: open(SCREENS.routine, { id: item.ref }), question: "Delete this routine?",
      })),
      small([w("Only the latest answer is kept.")]),
    ], { gap: 10, paddingTop: 8 }),
  ];
}

/** A change X0 made in one of their apps, in the words they said yes to. */
function taskBody(_: At, one: WorkOne): Node[] {
  return [
    ...(one.text ? [quoted([asked(one.text)])] : []),
    ...(one.item.state === "done" ? [small([w("X0 can't undo this. Change it in the app itself.")])] : []),
    ...(one.app ? [openLink(open(SCREENS.appConnect, { id: one.app }), "What X0 may do in this app")] : []),
  ];
}

function computerBody(a: At, one: WorkOne): Node[] {
  const { item, text: words } = one;
  return [
    ...(words ? [quoted(answerBlocks(words, item.bot.color, 15, { ctx: a.ctx }))] : []),
    ...(one.computers ? answering(a, item.id, [
      ...one.computers.map((c) => ({ words: c.name, press: { method: "POST" as const, path: `/v1/computer/tasks/${enc(item.ref)}/on`, body: { computer: c.id }, said: "Sent there" } })),
      { words: "Cancel", press: { method: "POST", path: "/v1/surface/tasks/cancel", body: { id: item.ref }, said: "Cancelled", no: "It has already started on your computer" } },
    ]) : []),
    ...(item.state === "held" ? [
      small([w("Turn on your computer. X0 asks you there before it starts.")]),
      ...answering(a, item.id, [{ words: "Cancel", press: { method: "POST", path: "/v1/surface/tasks/cancel", body: { id: item.ref }, said: "Cancelled", no: "It has already started on your computer" } }]),
    ] : []),
  ];
}

/** What Ask did on their computer, in its own closing words. */
function didBody(a: At, one: WorkOne): Node[] {
  return one.text ? [quoted(answerBlocks(one.text, one.item.bot.color, 15, { ctx: a.ctx }))] : [];
}

function pictureBody(a: At, one: WorkOne, d: ActivityOneData): Node[] {
  const { ctx } = a;
  const { item } = one;
  const url = one.picture!;
  const desk = isDesk(ctx);
  const ext = /\.(png|jpe?g|webp)(?:$|[?#])/i.exec(url)?.[1]?.toLowerCase().replace("jpeg", "jpg") ?? "png";
  const name = `${item.title.replace(/[^\w .-]+/g, "").trim().slice(0, 60) || "Picture"}.${ext}`;
  const mime = `image/${ext === "jpg" ? "jpeg" : ext}`;
  const save = (then: "photos" | "files"): ActionSpec => ({ kind: "download", url, filename: name, then, mimeType: mime, onError: toast("Couldn't download that. Try again.", true) } as ActionSpec);
  const keep: Control[] = desk
    // The window keeps no files itself: the browser does.
    ? [{ words: "Open in browser", primary: true, to: { kind: "openUrl", url, external: true } as ActionSpec }, { words: "Copy link", to: { kind: "copyText", text: url, message: "Link copied" } }]
    // The phone's share sheet with the picture itself in it, where the build can fetch it; else its link.
    : ctx.can.has(MEDIA_SAVE_CAPABILITY) ? [{ words: "Share", primary: true, to: save("files") }, { words: "Save to Photos", to: save("photos") }]
      : [{ words: "Share", primary: true,
        // On Android a share carries its words and drops its link, so there the link is the words.
        to: { kind: "share", url, title: item.title, ...(ctx.platform === "android" ? { text: url } : {}) } as ActionSpec }];
  const build: Control[] = d.scene ? [{ words: "See it in 3D", to: open(SCREENS.cinemaScene, { s: d.scene }) }]
    : d.can3d ? [{ words: "Make it 3D", press: { method: "POST", path: SCENES, body: { picture: item.ref }, said: "Building it in 3D. A few minutes in all" } }] : [];
  return [
    box([copyablePicture(ctx, { type: "Image", props: { source: { url }, contentFit: "contain", radius: 0, accessibilityLabel: item.title }, style: { width: "100%", height: "100%" } }, url, name)], {
      // Most are square. One that is not is seen whole here, with the ground beside it, and by itself a tap away.
      ...(desk ? { width: 480, maxWidth: "100%", height: 480 } : { width: "100%", aspectRatio: 1 }), borderRadius: 18, overflow: "hidden", backgroundColor: C.surface,
    }, openMedia({ url, name, mime })),
    ...answering(a, item.id, [...keep, ...build, {
      words: "Delete", ask: { question: "Delete this picture?", yes: "Delete", press: { ...PRESSES.remove(`/v1/cinema/pictures/${enc(item.ref)}`), leave: true } },
    }]),
  ];
}

function siteBody(a: At, one: WorkOne, _: ActivityOneData, at: Phrase): Node[] {
  const { item, stages = [] } = one;
  return [
    ...(one.text ? [verbatim(text(atText(one.text), { size: 15, lineHeight: 21 }))] : []),
    ...(stages.length ? [quoted(stages.map((s) => row([
      box([icon("check", { size: 16, color: C.ink, weight: 2.2 })], { height: 20, justifyContent: "center", flexShrink: 0 }),
      verbatim(text(atText(s.name), { size: 15, lineHeight: 20, style: { flexGrow: 1, flexShrink: 1, minWidth: 0 } })),
      ...(s.when ? [verbatim(text(atText(s.when), { size: 13, lineHeight: 20, color: C.meta, style: { flexShrink: 0 } }))] : []),
    ], { gap: 10, alignItems: "flex-start" })))] : []),
    small([w("Last checked"), at]),
    ...answering(a, item.id, [
      ...(one.link ? [{ words: "Open the page", to: { kind: "openUrl", url: one.link, external: true } as ActionSpec }] : []),
      ...(item.state === "working" && sitesOn(a.ctx.user?.id) ? [{ words: "Stop watching", ask: { question: "Stop watching this page?", yes: "Stop", press: { ...PRESSES.remove(watchPath(item.ref), "Stopped"), leave: true } } }] : []),
    ]),
  ];
}

/** What Xode does over and over on a project. What came of a run is the job it made, which has its own page. */
function codeBody(a: At, one: WorkOne): Node[] {
  const { item } = one;
  const path = `/v1/code/schedules/${enc(item.ref)}`;
  return [
    ...(one.text ? [verbatim(text(atText(one.text), { size: 15, lineHeight: 21 }))] : item.when ? [small([w("Next run"), item.when])] : []),
    ...answering(a, item.id, standingControls(path, !!one.on, { method: "POST", path: `${path}/run`, body: {}, said: "Xode is on it" }, { question: "Delete this standing work?" })),
    ...(one.job ? [openLink(open(SCREENS.codeJob, { id: one.job }), "Open its latest run")] : []),
  ];
}

const BODY: Readonly<Record<OneKind, (a: At, one: WorkOne, d: ActivityOneData, at: Phrase) => Node[]>> = {
  run: runBody, task: taskBody, computer: computerBody, did: didBody, picture: pictureBody, site: siteBody, code: codeBody, vcall: videoCallBody,
};

// ===================================================================== the page

export function activityOnePage(ctx: BotsCtx, d: ActivityOneData | undefined): ReturnType<typeof page> {
  const one = d?.one;
  if (!one) return page(ctx, {
    back: true, title: "Activities", nav: "activity",
    body: [d?.gone
      ? emptyCard({ pose: "think", title: "That isn't here any more", body: "It was deleted, or it is older than what is kept.", action: { label: "Back to Activities", onPress: toTab("activity") } })
      : emptyCard({ pose: "think", title: "Couldn't open this", body: "Check your connection and try again.", action: { label: "Try again", onPress: refresh } })],
  });

  const { item } = one;
  const kind = oneId(item.id)?.kind;
  const rev = markOf(d);
  const a: At = { ctx, part: "one", rev };
  const at = unbroken(timeSaid(item.at, ctx.live.now, ctx.tzOffsetMinutes));
  const name = text(atText(item.title), { size: 20, weight: 600, lineHeight: 26 });
  const over = item.state === "done" || item.state === "failed" || item.state === "stopped";
  // A task for the computer is asked for again from the phone: the window is the computer.
  const again = one.again && !(isDesk(ctx) && item.kind === "computer") ? one.again : "";

  const body: Node[] = [
    row([
      signOf(a, item, false),
      col([
        item.head ? saying(name, [item.head]) : verbatim(name),
        saying(text("", { size: 14, lineHeight: 19, color: C.meta }), kind === "site" || kind === "code" ? item.line : [...item.line, at]),
      ], { gap: 4, flexGrow: 1, flexShrink: 1, minWidth: 0 }),
    ], { gap: 14, alignItems: "flex-start" }),
    ...(kind ? BODY[kind](a, one, d!, at) : []),
    ...(again ? [...answering(a, item.id, [{
      words: "Ask again", primary: true, press: { method: "POST", path: "/v1/botsapp/talk", body: { message: again, device: ctx.client, mode: "text", tz: ctx.tzOffsetMinutes }, said: "Asked. The answer is in Talk" },
    }]), when(answered(a, item.id), openLink(toTab("talk"), "Open Talk"))] : []),
    stayed(),
    ...(over ? [row([text("Hide from Activities", { size: 14, weight: 500, lineHeight: 19, color: C.meta })], { minHeight: 44, alignSelf: "flex-start", paddingRight: 14 },
      call("POST", "/v1/shell/activity/clear", { id: item.id }, { ok: seq(toast("Hidden"), leave(ctx)), fail: toast("Couldn't do that just now. Try again.", true), ...asItIs(ctx) }))] : []),
  ];
  return page(ctx, {
    // Never the thing's own name: every screen's title goes to the translator.
    back: true, title: "Activities", nav: "activity", state: pressState(rev), actions: pressActions(ctx), gap: 18,
    body: isDesk(ctx) ? [col(body, { gap: 20, maxWidth: 640, width: "100%" })] : body,
  });
}
