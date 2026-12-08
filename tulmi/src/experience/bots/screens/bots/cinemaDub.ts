/**
 * THE CINEMA BOT'S DUBBING (src/cinema/dub, docs/dubbing.md): a video or a recording of theirs, back in another language, in the voices of
 * the people in it, the mouths re-synced where they are seen speaking.
 *
 *   dubEntry(ctx, data)     a card on the bot's page: Dub a video, or where the last dub stands
 *   bots.cinema.dub         params: d (one dub), new (the start screen)
 *     START     the language (chips, the common ones first, More for all), Re-sync the lips (video only), Pick a video / Pick a recording
 *     WORKING   the crew's steps ticking off: reading, separating, transcribing, spotting, adapting, casting, recording, mixing, syncing
 *     RESULT    the finished file (Open the video / the audio, the subtitles), the voices it found, every line in both languages, the notes
 *               (what it could not do, in words: a shot it left as it was, a line it could not fit)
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
import { isDesk, setState } from "./parts.js";

type Api = { api<T>(method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: unknown): Promise<T> };

export const DUBS = "/v1/cinema/dubs";
const CINEMA_SLUG = "cinema";
const abs = (path: string): string => (/^(https?:\/\/|data:)/.test(path) ? path : `${process.env.PUBLIC_ORIGIN || "https://api.x0bot.com"}${path}`);

export interface DubLineView { n: number; who: string; start: number; end: number; text: string; dub: string; on: boolean; ok: boolean | null; recorded: boolean }
export interface DubView {
  id: string; name: string; language: string; languageName: string; lipSync: boolean;
  state: "working" | "done" | "failed"; step: string; stepIndex: number; steps: number; error: string;
  createdMs: number; doneMs: number; paise: number; seconds: number; video: boolean; from: string;
  voices: Array<{ label: string; seconds: number; cloned: boolean }>;
  lines: DubLineView[];
  shots: { total: number; on: number; synced: number };
  notes: string[];
  out: { audio: string | null; video: string | null; srt: string | null } | null;
}
export interface DubData { languages: Array<{ code: string; name: string }>; dubs: DubView[] }

export async function loadDubs(deps: Api): Promise<DubData | undefined> {
  const raw = await deps.api<{ languages?: unknown; dubs?: unknown }>("GET", DUBS).catch(() => undefined);
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.languages)) return undefined;
  return { languages: (raw.languages as DubData["languages"]).slice(0, 80), dubs: Array.isArray(raw.dubs) ? (raw.dubs as DubView[]).slice(0, 20) : [] };
}

/** The crew's steps, in the words the person reads (the same order as cinema/dub/types.ts DUB_STEPS). */
const STEPS: Array<[string, string]> = [
  ["reading", "Opening it"], ["separating", "Lifting the voices off the music and sound"], ["transcribing", "Writing down who says what, and when"],
  ["listening", "Listening to how each line was said"],
  ["spotting", "Seeing who is on screen speaking"], ["adapting", "Translating each line to fit its time"], ["casting", "Learning each voice"],
  ["recording", "Recording the lines in their voices"], ["mixing", "Mixing the voices back over the sound"], ["syncing", "Re-syncing the lips"],
  ["finishing", "Putting it together"],
];
const STEP_WORD = new Map(STEPS);
/** The languages most people ask for first; the rest under More. */
const FIRST = ["en", "hi", "es", "fr", "de", "pt", "ja", "ar"];

const said = (message: string): ActionSpec => ({ kind: "toast", message, tone: "success" } as ActionSpec);
const openDub = (id: string): ActionSpec => open(SCREENS.cinemaDub, { d: id });
const startNew: ActionSpec = open(SCREENS.cinemaDub, { new: "1" });
const mmss = (t: number): string => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
const openUrl = (url: string): ActionSpec => ({ kind: "openUrl", url: abs(url), external: true } as ActionSpec);

/** One line for a dub, in a list. */
export function dubLine(d: DubView): string {
  if (d.state === "working") return `${STEP_WORD.get(d.step) ?? "Dubbing"}…`;
  if (d.state === "failed") return d.error || "That dub didn't finish.";
  return `In ${d.languageName}${d.lipSync && d.shots.synced ? ` · lips synced in ${d.shots.synced} shot${d.shots.synced === 1 ? "" : "s"}` : ""}`;
}

// ===================================================================== on the bot's page

export function dubEntry(ctx: BotsCtx, d: DubData | undefined): Node | null {
  if (!d || !canUpload(ctx)) return null;
  const last = d.dubs[0];
  return card([
    text("Dub a video", { size: 17, weight: 600, lineHeight: 22 }),
    meta(last ? `${last.name || "Your last dub"}: ${dubLine(last)}`
      : "Into any language, in the voices of the people in it, with their lips re-synced.", { size: 13, lineHeight: 18, lines: 2 }),
    row([primaryButton(last ? "Dub another" : "Dub a video", startNew, { size: "md" }),
      ...(last ? [button(last.state === "working" ? "See how it's going" : "See the last one", openDub(last.id), { kind: "secondary", size: "md" })] : [])], { gap: 8 }),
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

function startScreen(ctx: BotsCtx, d: DubData, desk: boolean): Node[] {
  if (!canUpload(ctx)) return [notice("This version of the app can't send videos. Update it to dub one.", { mark: "close" })];
  const busy = d.dubs.some((x) => x.state === "working");
  const go = call("POST", DUBS, { media: "$state.sent.file.id", language: "$state.cd_lang", lipSync: "$state.cd_lips" }, {
    ok: seq({ kind: "clearState", path: "sent" }, said("Dubbing it now."), { kind: "navigate", screenId: SCREENS.cinemaDub, params: {}, replace: true } as ActionSpec),
    fail: seq({ kind: "clearState", path: "sent" }, toast("$event")),
  });
  const pick = (kind: "video" | "file"): ActionSpec => (busy
    ? toast("One dub at a time: the last one is still going.")
    : { kind: "condition", if: { truthy: "cd_lang" }, then: uploadPick(kind, "cd_file", go), else: toast("Pick the language first.") } as ActionSpec);
  const known = new Set(d.languages.map((l) => l.code));
  const first = FIRST.filter((c) => known.has(c)).map((c) => ({ label: d.languages.find((l) => l.code === c)!.name, value: c }));
  const rest = d.languages.filter((l) => !FIRST.includes(l.code)).map((l) => ({ label: l.name, value: l.code }));
  return [card([
    text("Hear it in another language, in the same voices.", { size: desk ? 20 : 18, weight: 600, lineHeight: desk ? 26 : 24 }),
    meta("A video up to 5 minutes, or a recording up to 10. Each person keeps their own voice; the music and sound stay as they were.", { size: 13, lineHeight: 18, lines: 3 }),
    text("Into", { size: 13, weight: 600, lineHeight: 18 }),
    chips(first, "cd_lang"),
    when({ falsy: "cd_more" }, row([button("More languages", setState("cd_more", true), { kind: "secondary", size: "md" })])),
    when({ truthy: "cd_more" }, chips(rest, "cd_lang")),
    toggleRow("Re-sync the lips", "cd_lips", seq(), "For a video: where someone is seen speaking, their mouth is matched to the new words."),
    uploadChip("cd_file", { wide: true }),
    row([
      primaryButton(busy ? "Dubbing one already…" : "Pick a video", pick("video"), { size: "md" }),
      button("Pick a recording", pick("file"), { kind: "secondary", size: "md" }),
    ], { gap: 8, flexWrap: "wrap" }),
    meta("It is read on our server and never posted anywhere. Dubbing costs more than a picture; lip-sync most of all.", { size: 12, lines: 2 }),
  ], { gap: 12, padding: desk ? 22 : 18 })];
}

function workingScreen(d: DubView): Node[] {
  const steps = STEPS.filter(([s]) => (s === "spotting" || s === "syncing" ? d.video && (s === "spotting" || d.lipSync) : true));
  const at = steps.findIndex(([s]) => s === d.step);
  return [card([
    text(d.name || "Your dub", { size: 16, weight: 600, lineHeight: 21, lines: 1 }),
    meta(`Into ${d.languageName}${d.seconds ? ` · ${mmss(d.seconds)}` : ""}${d.voices.length ? ` · ${d.voices.length} voice${d.voices.length === 1 ? "" : "s"}` : ""}`, { size: 12, lines: 1 }),
    col(steps.map(([, words], i) => row([
      i < at ? icon("check", { size: 16 }) : box([box([], { width: 8, height: 8, borderRadius: 4, ...(i === at ? { backgroundColor: C.ink } : { borderWidth: 1.5, borderColor: C.dashed }) })], { width: 16, alignItems: "center" }),
      text(words, { size: 14, lineHeight: 20, color: i <= at ? C.ink : C.meta }),
    ], { gap: 10, alignItems: "center" })), { gap: 8 }),
    meta(d.lipSync && d.video ? "A few minutes, longer with lip-sync. You can leave; it carries on, and you'll get a notification." : "A few minutes. You can leave; it carries on.", { size: 12, lines: 2 }),
  ], { gap: 14 })];
}

function resultScreen(d: DubView, desk: boolean): Node[] {
  const out: Node[] = [];
  const o = d.out;
  out.push(card([
    meta(d.name || "Your dub", { size: 12, lines: 1 }),
    text(`In ${d.languageName}`, { size: desk ? 28 : 24, weight: 600, lineHeight: desk ? 34 : 30 }),
    meta([
      d.voices.length ? `${d.voices.length} voice${d.voices.length === 1 ? "" : "s"}, each kept` : "",
      d.video && d.lipSync ? (d.shots.synced ? `lips re-synced in ${d.shots.synced} of ${d.shots.on} speaking shot${d.shots.on === 1 ? "" : "s"}` : "lips left as they were") : "",
    ].filter(Boolean).join(" · "), { size: 13, lineHeight: 18, lines: 2 }),
    row([
      ...(o?.video ? [primaryButton("Open the video", openUrl(o.video), { size: "md" })] : o?.audio ? [primaryButton("Open the audio", openUrl(o.audio), { size: "md" })] : []),
      ...(o?.video && o.audio ? [button("The audio", openUrl(o.audio), { kind: "secondary", size: "md" })] : []),
      ...(o?.srt ? [button("Subtitles", openUrl(o.srt), { kind: "secondary", size: "md" })] : []),
    ], { gap: 8, flexWrap: "wrap" }),
  ], { gap: 8, padding: desk ? 22 : 18 }));

  if (d.notes.length) out.push(listCard(d.notes.slice(0, 8).map((n) => listRow({ label: n })), { title: "Worth knowing" }));

  if (d.lines.length) {
    const rows = (lines: DubLineView[]) => lines.map((l) => listRow({
      label: l.dub || l.text, sub: `${mmss(l.start)} · ${l.who}${l.on ? " · on screen" : ""} — ${l.text}`,
    }));
    out.push(col([
      listCard(rows(d.lines.slice(0, 6)), { title: "The lines" }),
      ...(d.lines.length > 6 ? [
        when({ falsy: "cd_all" }, row([button(`See all ${d.lines.length}`, setState("cd_all", true), { kind: "secondary", size: "md" })])),
        when({ truthy: "cd_all" }, listCard(rows(d.lines.slice(6, 400)), {})),
      ] : []),
    ], { gap: 8 }));
  }
  out.push(row([
    primaryButton("Dub another", startNew, { size: "md" }),
    button("Delete this dub", call("DELETE", `${DUBS}/${d.id}`, undefined, {
      ok: seq(said("Deleted."), { kind: "navigate", screenId: SCREENS.cinemaDub, params: {}, replace: true } as ActionSpec), fail: toast("$event"),
    }), { kind: "secondary", size: "md" }),
  ], { gap: 8, flexWrap: "wrap" }));
  out.push(meta("The voices are made from each person's own lines in the video. Check the dub before you post it.", { size: 12, lineHeight: 16, lines: 3 }));
  return out;
}

export function dubPage(ctx: BotsCtx, d: DubData | undefined, id: string, fresh = false): ScreenResponse {
  const desk = isDesk(ctx);
  const body: Node[] = [head(ctx, "Dub a video")];
  if (!d) {
    body.push(notice("Dubbing isn't available just now. Pull to try again.", { mark: "close" }));
  } else {
    const shown = fresh ? undefined : (id ? d.dubs.find((x) => x.id === id) : undefined) ?? (d.dubs[0]?.state === "working" ? d.dubs[0] : undefined) ?? (id ? undefined : d.dubs[0]);
    if (!shown) body.push(...startScreen(ctx, d, desk));
    else if (shown.state === "working") body.push(...workingScreen(shown));
    else if (shown.state === "failed") body.push(notice(shown.error || "That dub didn't finish. Try again.", { mark: "close" }), row([primaryButton("Dub a video", startNew, { size: "md" })]));
    else body.push(...resultScreen(shown, desk));
    const others = d.dubs.filter((x) => x.id !== shown?.id);
    if (others.length) {
      body.push(listCard(others.slice(0, 12).map((x) => listRow({ label: x.name || "A dub", sub: dubLine(x), strong: x.state === "working", chevron: true, onPress: openDub(x.id) })), { title: "Earlier dubs" }));
    }
  }
  return page(ctx, {
    back: desk, title: "Dub a video", nav: CINEMA_SLUG, ...(desk ? { maxWidth: 720 } : {}),
    body, gap: 18, live: [botTopic(CINEMA_SLUG)], state: { cd_lang: "", cd_lips: true, cd_more: false, cd_all: false },
  });
}

export const cinemaDubScreens: BotsScreen[] = [
  screen<{ dubs?: DubData }>({
    id: SCREENS.cinemaDub,
    load: async (_ctx, deps) => ({ dubs: await loadDubs(deps) }),
    build: (ctx, x) => dubPage(ctx, x?.dubs, /^[A-Za-z0-9-]{1,64}$/.test(String(ctx.params.d ?? "")) ? String(ctx.params.d) : "", String(ctx.params.new ?? "") === "1"),
  }),
];
