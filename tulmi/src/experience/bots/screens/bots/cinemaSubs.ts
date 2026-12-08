/**
 * THE CINEMA BOT'S SUBTITLES (src/cinema/subs, docs/subtitles.md): a recording or a video of theirs, subtitled in the language they want,
 * timed to the words, in files that go into any editor, player or platform.
 *
 *   subsEntry(ctx, data)    a card on the bot's page: Subtitle a video, or where the last one stands
 *   bots.cinema.subtitles   params: s (one job), new (the start screen)
 *     START     the language (As spoken, the common ones, More for all), names in it (optional, for spelling), Draw them into the video,
 *               Pick a video / Pick a recording
 *     WORKING   the steps ticking off
 *     RESULT    the files (the video with subtitles you can turn on, the captioned video, .srt, .vtt, the original language's), how to use
 *               them in an editor, on YouTube, in a Reel; every cue with its time (and the original under a translation); the notes
 */
import type { ActionSpec, Node, ScreenResponse } from "../../../../../../shared/types/sdui.js";
import { botTopic } from "../../../../live/topics.js";
import {
  type BotsCtx, page, row, col, text, box, card, meta, notice, primaryButton, button, listCard, listRow, icon, labelled, back,
  when, call, seq, open, chips, SCREENS, C,
} from "../../kit.js";
import { screen, type BotsScreen } from "../../registry.js";
import { canUpload, uploadChip, uploadPick } from "../../media.js";
import { toggleRow } from "../keybotParts.js";
import { toast } from "../firstRun/parts.js";
import { mailField } from "./mailCards.js";
import { isDesk, setState } from "./parts.js";

type Api = { api<T>(method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: unknown): Promise<T> };

export const SUBS = "/v1/cinema/subtitles";
const CINEMA_SLUG = "cinema";
const abs = (path: string): string => (/^(https?:\/\/|data:)/.test(path) ? path : `${process.env.PUBLIC_ORIGIN || "https://api.x0bot.com"}${path}`);

export interface SubCueView { n: number; start: number; end: number; text: string; tr: string; corrected: boolean }
export interface SubView {
  id: string; name: string; language: string; languageName: string; spoken: string; spokenName: string; translated: boolean; burn: boolean;
  state: "working" | "done" | "failed"; step: string; stepIndex: number; steps: number; error: string;
  createdMs: number; doneMs: number; paise: number; seconds: number; video: boolean; tall: boolean;
  cues: SubCueView[];
  check: { cues: number; fastestCps: number; corrected: number; translated: number } | null;
  notes: string[];
  out: { srt: string; vtt: string; original: string; originalVtt: string; video: string; burned: string } | null;
}
export interface SubsData { languages: Array<{ code: string; name: string }>; jobs: SubView[] }

export async function loadSubs(deps: Api): Promise<SubsData | undefined> {
  const raw = await deps.api<{ languages?: unknown; jobs?: unknown }>("GET", SUBS).catch(() => undefined);
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.languages)) return undefined;
  return { languages: (raw.languages as SubsData["languages"]).slice(0, 80), jobs: Array.isArray(raw.jobs) ? (raw.jobs as SubView[]).slice(0, 20) : [] };
}

/** The steps, in the words the person reads (the same order as cinema/subs/types.ts SUB_STEPS). */
const STEPS: Array<[string, string]> = [
  ["reading", "Opening it"], ["transcribing", "Writing down every word, and when it's said"], ["proofreading", "Checking what was heard"],
  ["timing", "Timing each line to the voice"], ["translating", "Translating each line to fit its time"], ["finishing", "Making the files"],
];
const STEP_WORD = new Map(STEPS);
const FIRST = ["en", "hi", "es", "fr", "ar", "pt", "de", "ja"];

const said = (message: string): ActionSpec => ({ kind: "toast", message, tone: "success" } as ActionSpec);
const openJob = (id: string): ActionSpec => open(SCREENS.cinemaSubs, { s: id });
const startNew: ActionSpec = open(SCREENS.cinemaSubs, { new: "1" });
const mmss = (t: number): string => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
const openUrl = (url: string): ActionSpec => ({ kind: "openUrl", url: abs(url), external: true } as ActionSpec);
/** A file to save, named for what it is (the media route's `as`, docs/subtitles.md). */
const saveUrl = (url: string, as: string): ActionSpec => openUrl(`${url}${url.includes("?") ? "&" : "?"}dl=1&as=${encodeURIComponent(as)}`);
const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "subtitles";

export function subsLine(s: SubView): string {
  if (s.state === "working") return `${STEP_WORD.get(s.step) ?? "Subtitling"}…`;
  if (s.state === "failed") return s.error || "Those subtitles didn't finish.";
  return `${s.languageName ? `In ${s.languageName}` : "Subtitled"}${s.translated && s.spokenName ? ` (from ${s.spokenName})` : ""}${s.check ? ` · ${s.check.cues} lines` : ""}`;
}

// ===================================================================== on the bot's page

export function subsEntry(ctx: BotsCtx, d: SubsData | undefined): Node | null {
  if (!d || !canUpload(ctx)) return null;
  const last = d.jobs[0];
  return card([
    text("Subtitle a video", { size: 17, weight: 600, lineHeight: 22 }),
    meta(last ? `${last.name || "Your last one"}: ${subsLine(last)}`
      : "In any language, timed to every word. Files for any editor, and a captioned video for Reels and Shorts.", { size: 13, lineHeight: 18, lines: 2 }),
    row([primaryButton(last ? "Subtitle another" : "Subtitle a video", startNew, { size: "md" }),
      ...(last ? [button(last.state === "working" ? "See how it's going" : "See the last one", openJob(last.id), { kind: "secondary", size: "md" })] : [])], { gap: 8 }),
  ], { gap: 12 });
}

// ===================================================================== the screens

function head(ctx: BotsCtx, title: string): Node {
  return isDesk(ctx)
    ? text(title, { size: 22, weight: 600, lineHeight: 28 })
    : row([
      labelled(box([icon("back", { size: 24 })], { width: 44, height: 44, marginLeft: -10, alignItems: "center", justifyContent: "center" }, back()), "Back"),
      text(title, { size: 19, weight: 600, lineHeight: 24 }),
    ], { gap: 6, alignItems: "center" });
}

function startScreen(ctx: BotsCtx, d: SubsData, desk: boolean): Node[] {
  if (!canUpload(ctx)) return [notice("This version of the app can't send videos. Update it to subtitle one.", { mark: "close" })];
  const busy = d.jobs.filter((x) => x.state === "working").length >= 2;
  const go = call("POST", SUBS, { media: "$state.sent.file.id", language: "$state.cs_lang", burn: "$state.cs_burn", terms: "$state.cs_terms" }, {
    ok: seq({ kind: "clearState", path: "sent" }, said("Subtitling it now."), { kind: "navigate", screenId: SCREENS.cinemaSubs, params: {}, replace: true } as ActionSpec),
    fail: seq({ kind: "clearState", path: "sent" }, toast("$event")),
  });
  const pick = (kind: "video" | "file"): ActionSpec => (busy ? toast("Two at a time: wait for one to finish.") : uploadPick(kind, "cs_file", go));
  const known = new Set(d.languages.map((l) => l.code));
  const first = [{ label: "As spoken", value: "same" }, ...FIRST.filter((c) => known.has(c)).map((c) => ({ label: d.languages.find((l) => l.code === c)!.name, value: c }))];
  const rest = d.languages.filter((l) => !FIRST.includes(l.code)).map((l) => ({ label: l.name, value: l.code }));
  return [card([
    text("Subtitles timed to every word, in any language.", { size: desk ? 20 : 18, weight: 600, lineHeight: desk ? 26 : 24 }),
    meta("A video up to 30 minutes, or a recording up to an hour. You get .srt and .vtt files for any editor or platform, and for a video, the video with subtitles you can turn on and one with them drawn in.", { size: 13, lineHeight: 18, lines: 4 }),
    text("Subtitles in", { size: 13, weight: 600, lineHeight: 18 }),
    chips(first, "cs_lang"),
    when({ falsy: "cs_more" }, row([button("More languages", setState("cs_more", true), { kind: "secondary", size: "md" })])),
    when({ truthy: "cs_more" }, chips(rest, "cs_lang")),
    text("Names in it (optional)", { size: 13, weight: 600, lineHeight: 18 }),
    box([mailField("cs_terms", "People, places, brands: Riya, Koramangala, Tulmi", desk, { label: "names in it", capitalize: true })],
      { borderBottomWidth: 1, borderColor: C.dashed }),
    toggleRow("Draw them into the video too", "cs_burn", seq(), "For Reels, Shorts and WhatsApp, where subtitle tracks aren't shown. A vertical video's sit higher, clear of the buttons."),
    uploadChip("cs_file", { wide: true }),
    row([
      primaryButton(busy ? "Two going already…" : "Pick a video", pick("video"), { size: "md" }),
      button("Pick a recording", pick("file"), { kind: "secondary", size: "md" }),
    ], { gap: 8, flexWrap: "wrap" }),
    meta("It is read on our server and never posted anywhere.", { size: 12, lines: 2 }),
  ], { gap: 12, padding: desk ? 22 : 18 })];
}

function workingScreen(s: SubView): Node[] {
  const steps = STEPS.filter(([k]) => k !== "translating" || s.translated || !s.spoken);
  const at = steps.findIndex(([k]) => k === s.step);
  return [card([
    text(s.name || "Your subtitles", { size: 16, weight: 600, lineHeight: 21, lines: 1 }),
    meta(`${s.languageName ? `In ${s.languageName}` : "As spoken"}${s.seconds ? ` · ${mmss(s.seconds)}` : ""}`, { size: 12, lines: 1 }),
    col(steps.map(([, words], i) => row([
      i < at ? icon("check", { size: 16 }) : box([box([], { width: 8, height: 8, borderRadius: 4, ...(i === at ? { backgroundColor: C.ink } : { borderWidth: 1.5, borderColor: C.dashed }) })], { width: 16, alignItems: "center" }),
      text(words, { size: 14, lineHeight: 20, color: i <= at ? C.ink : C.meta }),
    ], { gap: 10, alignItems: "center" })), { gap: 8 }),
    meta("A minute or two for a short clip. You can leave; it carries on, and you'll get a notification.", { size: 12, lines: 2 }),
  ], { gap: 14 })];
}

/** Where the files go: the three ways people use subtitles in their films and clips. */
function howTo(s: SubView): Node {
  const rows = [
    listRow({ label: "In your editor", sub: "Import the .srt into Premiere Pro, DaVinci Resolve, Final Cut or CapCut: it lands on the timeline as captions, timed, that you can restyle." }),
    listRow({ label: "On YouTube, Vimeo or Facebook", sub: "Upload the .srt (or .vtt) as the video's subtitles. Viewers turn them on, and they're searchable." }),
    ...(s.video ? [
      listRow({ label: "To play or send as it is", sub: "The video with subtitles has them as a track: VLC, QuickTime and phones show a CC button. The picture and sound are untouched." }),
      listRow({ label: "In Reels, Shorts, TikTok, WhatsApp", sub: "Post the captioned video: those apps don't show subtitle tracks, so the words are drawn into the picture." }),
    ] : []),
  ];
  return listCard(rows, { title: "Using them" });
}

function resultScreen(s: SubView, desk: boolean): Node[] {
  const out: Node[] = [];
  const o = s.out;
  const base = slug(s.name.replace(/\.[a-z0-9]{2,4}$/i, ""));
  const lang = s.language || "subs";
  out.push(card([
    meta(s.name || "Your subtitles", { size: 12, lines: 1 }),
    text(s.languageName ? `In ${s.languageName}` : "Subtitled", { size: desk ? 28 : 24, weight: 600, lineHeight: desk ? 34 : 30 }),
    meta([
      s.check ? `${s.check.cues} lines` : "",
      s.translated && s.spokenName ? `translated from ${s.spokenName}` : s.spokenName ? `as spoken, in ${s.spokenName}` : "",
      s.check?.corrected ? `${s.check.corrected} misheard word${s.check.corrected === 1 ? "" : "s"} put right` : "",
    ].filter(Boolean).join(" · "), { size: 13, lineHeight: 18, lines: 2 }),
    row([
      ...(o?.video ? [primaryButton("Open the video", openUrl(o.video), { size: "md" })] : []),
      ...(o?.burned ? [button("Captioned video", saveUrl(o.burned, `${base}-captioned-${lang}`), { kind: o.video ? "secondary" : "primary", size: "md" })] : []),
      ...(o?.srt ? [button("Subtitles (.srt)", saveUrl(o.srt, `${base}-${lang}`), { kind: o.video || o.burned ? "secondary" : "primary", size: "md" })] : []),
      ...(o?.vtt ? [button(".vtt", saveUrl(o.vtt, `${base}-${lang}`), { kind: "secondary", size: "md" })] : []),
      ...(o?.original ? [button(`${s.spokenName || "Original"} (.srt)`, saveUrl(o.original, `${base}-${s.spoken || "original"}`), { kind: "secondary", size: "md" })] : []),
    ], { gap: 8, flexWrap: "wrap" }),
  ], { gap: 8, padding: desk ? 22 : 18 }));

  out.push(howTo(s));
  if (s.notes.length) out.push(listCard(s.notes.slice(0, 8).map((n) => listRow({ label: n })), { title: "Worth knowing" }));

  if (s.cues.length) {
    const rows = (cues: SubCueView[]) => cues.map((c) => listRow({
      label: (s.translated && c.tr ? c.tr : c.text).replace(/\n/g, " "),
      sub: `${mmss(c.start)}–${mmss(c.end)}${s.translated ? ` — ${c.text.replace(/\n/g, " ")}` : ""}`,
    }));
    out.push(col([
      listCard(rows(s.cues.slice(0, 8)), { title: "The subtitles" }),
      ...(s.cues.length > 8 ? [
        when({ falsy: "cs_all" }, row([button(`See all ${s.cues.length}`, setState("cs_all", true), { kind: "secondary", size: "md" })])),
        when({ truthy: "cs_all" }, listCard(rows(s.cues.slice(8, 600)), {})),
      ] : []),
    ], { gap: 8 }));
  }
  out.push(row([
    primaryButton("Subtitle another", startNew, { size: "md" }),
    button("Delete these", call("DELETE", `${SUBS}/${s.id}`, undefined, {
      ok: seq(said("Deleted."), { kind: "navigate", screenId: SCREENS.cinemaSubs, params: {}, replace: true } as ActionSpec), fail: toast("$event"),
    }), { kind: "secondary", size: "md" }),
  ], { gap: 8, flexWrap: "wrap" }));
  out.push(meta("Every time comes from the words as they were spoken. Read them through before you post: names and slang are the likeliest to need a fix.", { size: 12, lineHeight: 16, lines: 3 }));
  return out;
}

export function subsPage(ctx: BotsCtx, d: SubsData | undefined, id: string, fresh = false): ScreenResponse {
  const desk = isDesk(ctx);
  const body: Node[] = [head(ctx, "Subtitle a video")];
  if (!d) {
    body.push(notice("Subtitles aren't available just now. Pull to try again.", { mark: "close" }));
  } else {
    const shown = fresh ? undefined : (id ? d.jobs.find((x) => x.id === id) : undefined) ?? (d.jobs[0]?.state === "working" ? d.jobs[0] : undefined) ?? (id ? undefined : d.jobs[0]);
    if (!shown) body.push(...startScreen(ctx, d, desk));
    else if (shown.state === "working") body.push(...workingScreen(shown));
    else if (shown.state === "failed") body.push(notice(shown.error || "Those subtitles didn't finish. Try again.", { mark: "close" }), row([primaryButton("Subtitle a video", startNew, { size: "md" })]));
    else body.push(...resultScreen(shown, desk));
    const others = d.jobs.filter((x) => x.id !== shown?.id);
    if (others.length) {
      body.push(listCard(others.slice(0, 12).map((x) => listRow({ label: x.name || "Subtitles", sub: subsLine(x), strong: x.state === "working", chevron: true, onPress: openJob(x.id) })), { title: "Earlier subtitles" }));
    }
  }
  return page(ctx, {
    back: desk, title: "Subtitle a video", nav: CINEMA_SLUG, ...(desk ? { maxWidth: 720 } : {}),
    body, gap: 18, live: [botTopic(CINEMA_SLUG)], state: { cs_lang: "same", cs_burn: true, cs_more: false, cs_all: false, cs_terms: "" },
  });
}

export const cinemaSubsScreens: BotsScreen[] = [
  screen<{ subs?: SubsData }>({
    id: SCREENS.cinemaSubs,
    load: async (_ctx, deps) => ({ subs: await loadSubs(deps) }),
    build: (ctx, x) => subsPage(ctx, x?.subs, /^[A-Za-z0-9-]{1,64}$/.test(String(ctx.params.s ?? "")) ? String(ctx.params.s) : "", String(ctx.params.new ?? "") === "1"),
  }),
];
