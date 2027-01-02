/**
 * Does what we make still come out right, with the REAL models? Run it and see (docs/making-check.md).
 *
 * On the server, from its repo folder:
 *
 *   ./deploy/making-check.sh                       what there is to check, and about what each costs
 *   ./deploy/making-check.sh picture subtitles     those
 *   ./deploy/making-check.sh all
 *   ./deploy/making-check.sh dub ~/clip.mp4        on a clip of yours, in place of the one it makes
 *
 * which runs, in the container (tsx is not installed there; the script is compiled with the server):
 *
 *   docker compose exec backend node dist/tulmi/scripts/making-check.js picture subtitles
 *
 * It uses the same services the app does, with this server's keys. Nothing is kept: no database is opened, nobody is charged or told, and the files
 * are held in memory and written to /tmp/making-check to be looked at. Only a dub with --lips uses R2, because the lip-sync model fetches the clip
 * from a link; its files are deleted when it is done.
 *
 * Each check measures what code can (it was made, it is as long as it should be, the words said are in it) and says what a person must look at.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { inspect } from "node:util";
import { MemoryBlobStore } from "../src/media/blob.js";
import type { MediaService } from "../src/media/service.js";
import { buildCinemaService } from "../src/cinema/index.js";
import { createDubService, dubModels } from "../src/cinema/dub/index.js";
import { transcribe } from "../src/cinema/dub/audio.js";
import { readTranscript } from "../src/cinema/dub/script.js";
import { soundOf, track } from "../src/cinema/dub/sound.js";
import { COMMON, inFolder, probe, run, seconds } from "../src/cinema/ffmpeg.js";
import { createRecipes } from "../src/cinema/recipes/index.js";
import { renderHere } from "../src/cinema/scene/blender.js";
import { make } from "../src/cinema/scene/make.js";
import { stageLine } from "../src/cinema/scene/plan.js";
import { cinemaStore } from "../src/cinema/store.js";
import { createSubtitleService } from "../src/cinema/subs/index.js";
import { getConfig } from "../src/config.js";
import { organise } from "../src/notes/organise.js";
import { synthesize } from "../src/pipeline/tts.js";
import { setCostSink } from "../src/usage/cost.js";

export const CHECKS = {
  picture: { cost: "$0.20", what: "a poster is made, kept as a recipe, and made again for another festival" },
  film: { cost: "$1 to $3", what: "a 10 second vertical film, from one sentence" },
  scene: { cost: "$0.05", what: "a mug on a table, built in 3D from one sentence" },
  subtitles: { cost: "$0.05", what: "two people speaking Hinglish, subtitled in English" },
  dub: { cost: "$0.30", what: "the same two, speaking English in their own voices (--lips moves the mouths too, for a clip where a face is seen)" },
  meeting: { cost: "$0.05", what: "the same two, heard the way a meeting's bot hears them, and the notes written" },
} as const;
export type CheckName = keyof typeof CHECKS;

/** One thing to hear for: any of these ways of writing it counts, because a recogniser may write Hindi in either script. */
type Heard = readonly string[];
/** Who says what in the clip, in the order they speak. */
export const TALK: readonly { who: "woman" | "man"; text: string }[] = [
  { who: "woman", text: "रोहन, दिवाली वाला poster Friday तक ready हो जाएगा?" },
  { who: "man", text: "हाँ, लेकिन budget बढ़ाना पड़ेगा. दो लाख में photoshoot नहीं होगा." },
  { who: "woman", text: "ठीक है, मैं आज finance team से बात करती हूँ." },
  { who: "man", text: "और logo बड़ा रखना, पिछली बार बहुत छोटा लग रहा था." },
];
export const SAID: readonly Heard[] = [
  ["rohan", "रोहन"], ["diwali", "deepavali", "दिवाली", "दीवाली"], ["poster", "पोस्टर"], ["friday", "फ्राइडे", "फ्राईडे", "फ्राइड", "शुक्रवार"],
  ["budget", "बजट"], ["lakh", "lac", "लाख", "200,000", "200000", "2,00,000"], ["finance", "फाइनेंस", "फ़ाइनेंस", "फाइनैंस", "फायनेंस"], ["logo", "लोगो"],
];
const ENOUGH = 6;

/** Which of the words said are in a text. */
export function wordsIn(text: string, said: readonly Heard[] = SAID): string[] {
  const t = text.normalize("NFC").toLowerCase();
  return said.filter((ways) => ways.some((w) => t.includes(w.normalize("NFC")))).map((ways) => ways[0]!);
}
/** Whether a text is in English letters, but for a name or two. */
export function inEnglish(text: string): boolean {
  const letters = text.match(/\p{L}/gu) ?? [];
  return letters.length > 0 && letters.filter((c) => /[a-z]/i.test(c)).length / letters.length > 0.95;
}

/** `ok`: made, and measured as it should be. `look`: what a person should then see for themselves. */
export interface Result { ok: boolean; lines: string[]; look?: string }
export interface Clip { bytes: Buffer; ext: string; seconds: number; video: boolean; ours: boolean }

/** What the checks use. Real below; made up in the test. */
export interface Kit {
  picture(words: string): Promise<{ id: string; bytes: Buffer; type: string; note: string | null }>;
  recipe(pictureId: string): Promise<{ id: string; name: string; blanks: { key: string; ask: string; was: string }[]; words: string }>;
  again(recipeId: string, o: { values: Record<string, string>; say: string }): Promise<{ bytes: Buffer; type: string; note: string | null }>;
  film(o: { idea: string; length: number; aspect: string }, on: (where: string) => void): Promise<{ video: Buffer | null; why: string; seconds: number; width: number; height: number; sound: boolean }>;
  /** Built in 3D: the finished picture and the model to take away, or why there is none. */
  scene(ask: string, on: (where: string) => void): Promise<{ picture: Buffer | null; glb: Buffer | null; why: string; rounds: number }>;
  clip(): Promise<Clip>;
  subtitles(c: Clip, on: (where: string) => void): Promise<{ srt: string; video: Buffer | null; error: string; notes: string[] }>;
  dub(c: Clip, on: (where: string) => void): Promise<{ file: Buffer | null; ext: string; seconds: number; heard: string; error: string; notes: string[] }>;
  /** As a meeting's bot hears it; null without a Deepgram key here. */
  meetingHears(c: Clip): Promise<{ who: string; at: number; text: string }[] | null>;
  notes(lines: readonly { who: string; at: number; text: string }[]): Promise<{ title: string; summary: string; highlights: string[] } | null>;
  save(name: string, bytes: Buffer | string): Promise<string>;
}

const ext = (type: string): string => (type.includes("png") ? "png" : type.includes("webp") ? "webp" : "jpg");
const share = (found: readonly string[]): string => `${found.length} of ${SAID.length} words said are in it${found.length < SAID.length ? ` (missing: ${SAID.map((w) => w[0]!).filter((w) => !found.includes(w)).join(", ")})` : ""}.`;

export const RUN: Record<CheckName, (k: Kit, say: (line: string) => void) => Promise<Result>> = {
  async picture(k) {
    const one = await k.picture("a Diwali poster for my sweet shop Mithaas, 30% off, till Sunday, warm golden light, a plate of laddoos");
    const a = await k.save(`1-poster.${ext(one.type)}`, one.bytes);
    const r = await k.recipe(one.id);
    const lines = [`Made: ${a}`, `Kept as “${r.name}”, with ${r.blanks.length ? r.blanks.map((b) => `${b.ask}: ${b.was}`).join("; ") : "no blanks"}.`];
    const festival = r.blanks.find((b) => /diwali/i.test(b.was));
    const two = await k.again(r.id, { values: festival ? { [festival.key]: festival.was.replace(/diwali/i, "Holi") } : {}, say: festival ? "" : "for Holi, not Diwali" });
    lines.push(`Again, for Holi: ${await k.save(`2-poster-again.${ext(two.type)}`, two.bytes)}`);
    for (const n of [one.note, two.note]) if (n) lines.push(`Said about it: ${n}`);
    if (!r.blanks.length) lines.push("No blanks were read from the ask: the model that reads them did not answer, or found nothing that changes.");
    return { ok: r.blanks.length > 0, lines, look: "Open both. The second must have the first one's look, say Holi and 30% off, and not say Diwali anywhere." };
  },

  async film(k, say) {
    const f = await k.film({ idea: "An old man pours chai from high up at his stall in the monsoon rain, steam rising, and hands the glass to a schoolgirl who smiles", length: 10, aspect: "9:16" }, say);
    if (!f.video) return { ok: false, lines: [`No film: ${f.why}`] };
    const lines = [`Made: ${await k.save("3-film.mp4", f.video)}`, `${f.seconds.toFixed(1)} seconds, ${f.width}×${f.height}, ${f.sound ? "with sound" : "NO SOUND"}.`];
    const good = Math.abs(f.seconds - 10) <= 3 && f.height > f.width && f.sound;
    if (!good) lines.push("It should be about 10 seconds, taller than wide, with sound.");
    return { ok: good, lines, look: "Watch it with sound: the same man in every shot, the pour, the rain heard, the hand-over." };
  },

  async scene(k, say) {
    const s = await k.scene("A terracotta mug of chai on a wooden table by a window, morning light, steam left out", say);
    if (!s.picture) return { ok: false, lines: [`Nothing was built: ${s.why}`] };
    const lines = [`Made: ${await k.save("7-scene.png", s.picture)}`, `${s.rounds} round${s.rounds === 1 ? "" : "s"} of building and looking.`];
    if (s.glb) lines.push(`The model: ${await k.save("7-scene.glb", s.glb)}`);
    else lines.push("No model to take away came with it.");
    return { ok: !!s.glb, lines, look: "Open the picture: a mug with a handle, standing on the table, lit from one side." };
  },

  async subtitles(k, say) {
    const c = await k.clip();
    const s = await k.subtitles(c, say);
    if (!s.srt) return { ok: false, lines: [`No subtitles: ${s.error || "nothing came back"}`] };
    const lines = [`Made: ${await k.save("4-subtitles.srt", s.srt)}`];
    if (s.video) lines.push(`Drawn in: ${await k.save("4-subtitled.mp4", s.video)}`);
    lines.push(...s.notes);
    const words = s.srt.replace(/^\d+$|^.*-->.*$/gm, "");
    if (!c.ours) return { ok: inEnglish(words), lines, look: "Watch your clip with them: every line there, on time, and saying what was said." };
    const found = wordsIn(words), english = inEnglish(words);
    lines.push(share(found), english ? "In English." : "NOT in English.");
    return { ok: found.length >= ENOUGH && english, lines, look: "Watch it once: each line comes up as it is said, and two lakh is still two lakh." };
  },

  async dub(k, say) {
    const c = await k.clip();
    const d = await k.dub(c, say);
    if (!d.file) return { ok: false, lines: [`No dub: ${d.error || "nothing came back"}`] };
    const lines = [`Before: ${await k.save(`5-before.${c.ext}`, c.bytes)}`, `Dubbed: ${await k.save(`5-dubbed.${d.ext}`, d.file)}`, `It says: ${d.heard || "(nothing was heard in it)"}`, ...d.notes];
    const long = Math.abs(d.seconds - c.seconds) <= 0.5, english = inEnglish(d.heard);
    if (!long) lines.push(`It is ${d.seconds.toFixed(1)} seconds long and the clip is ${c.seconds.toFixed(1)}.`);
    if (!english) lines.push("What is heard in it is NOT English.");
    const found = wordsIn(d.heard);
    if (c.ours) lines.push(share(found));
    return { ok: long && english && (!c.ours || found.length >= ENOUGH), lines, look: "Play both, one after the other: the same two voices, the same feeling, now in English." };
  },

  async meeting(k) {
    const c = await k.clip();
    const heard = await k.meetingHears(c);
    const lines: string[] = [];
    let good = true;
    if (heard) {
      const text = heard.map((l) => l.text).join(" "), found = wordsIn(text);
      lines.push(`Heard: ${text || "(nothing)"}`);
      if (c.ours) { lines.push(share(found)); good = found.length >= ENOUGH; } else good = !!text;
    } else lines.push("How it hears was not checked: there is no DEEPGRAM_API_KEY here. The notes below are from the words as they were written.");
    const n = await k.notes(heard?.length ? heard : TALK.map((l, i) => ({ who: l.who === "woman" ? "Speaker 1" : "Speaker 2", at: i * 5, text: l.text })));
    if (!n) return { ok: false, lines: [...lines, "No notes came back."] };
    lines.push(`Notes: ${n.title}`, `  ${n.summary}`, ...n.highlights.map((h) => `  • ${h}`));
    await k.save("6-meeting-notes.txt", lines.join("\n"));
    return { ok: good, lines, look: "Read the notes: the budget, Friday and who talks to finance should be there. Then try one real call (docs/making-check.md)." };
  },
};

/** Runs them in order. One that breaks is said, and the next still runs. Answers how many were not right. */
export async function runChecks(names: readonly CheckName[], k: Kit, print: (line: string) => void, spent: () => number = () => 0): Promise<number> {
  const done: [CheckName, Result][] = [];
  for (const name of names) {
    print(`\n${name}: ${CHECKS[name].what}`);
    const at = Date.now(), was = spent();
    let last = "";
    const r = await RUN[name](k, (where) => { if (where !== last) { last = where; print(`  … ${where}`); } })
      .catch((err: unknown): Result => ({ ok: false, lines: [`It stopped: ${(err as Error)?.message || String(err)}`] }));
    for (const l of r.lines) print(`  ${l}`);
    print(`  ${r.ok ? "GOOD" : "NOT RIGHT"}, ${Math.round((Date.now() - at) / 1000)} s${spent() > was ? `, about $${(spent() - was).toFixed(2)}` : ""}`);
    done.push([name, r]);
  }
  const see = done.filter(([, r]) => r.look && r.ok);
  if (see.length) print(`\nNow look for yourself:\n${see.map(([n, r]) => `  ${n}: ${r.look}`).join("\n")}`);
  const bad = done.filter(([, r]) => !r.ok).length;
  print(bad ? `\n${bad} of ${done.length} not right.` : `\nAll ${done.length} came out as they should.`);
  return bad;
}

/** What was typed: the checks, a clip of theirs, and whether the mouths move too. Null when it is not understood, and the list is shown. */
export function readArgs(argv: readonly string[]): { names: CheckName[]; file: string | null; lips: boolean } | null {
  const names: CheckName[] = [];
  let file: string | null = null, lips = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--lips") lips = true;
    else if (a === "--file" && argv[i + 1]) file = argv[++i]!;
    else if (a === "all") names.push(...(Object.keys(CHECKS) as CheckName[]));
    else if (a in CHECKS) names.push(a as CheckName);
    else return null;
  }
  return names.length ? { names: [...new Set(names)], file, lips } : null;
}

// ------------------------------------------------------------------------------------------------------------------ with the real services

/** Whose the check's things are: nobody's. */
const ME = "00000000-0000-4000-8000-00000000c4ec";
const VOICE = { woman: "sage", man: "onyx" } as const;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The two of them talking, as a small plain video: said by our own voices, a breath between them. */
async function talkClip(spend: (usd: number) => void): Promise<Clip> {
  const placed: { bytes: Buffer; at: number }[] = [];
  let at = 0.6;
  for (const l of TALK) {
    const v = await synthesize({ text: l.text, voice: VOICE[l.who], format: "mp3" });
    spend(v.usd ?? 0);
    placed.push({ bytes: v.audio, at });
    at += await seconds(v.audio) + 0.7;
  }
  const long = Math.ceil(at + 0.5), sound = await track(placed, long);
  const bytes = await inFolder(async (dir) => {
    const mp3 = join(dir, "talk.mp3"), out = join(dir, "talk.mp4");
    await writeFile(mp3, sound);
    const r = await run("ffmpeg", [...COMMON, "-f", "lavfi", "-i", `color=c=0x24303a:s=720x1280:r=25:d=${long}`, "-i", mp3, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", "-y", out], 120_000);
    if (r.code !== 0) throw new Error("The clip of them talking could not be put together (ffmpeg).");
    return readFile(out);
  });
  return { bytes, ext: "mp4", seconds: (await probe(bytes)).seconds, video: true, ours: true };
}

async function theirClip(path: string): Promise<Clip> {
  const bytes = await readFile(path), e = extname(path).slice(1).toLowerCase() || "mp4";
  const p = await probe(bytes, e);
  return { bytes, ext: e, seconds: p.seconds, video: p.width > 0, ours: false };
}

/** Deepgram as Recall runs it for a call in any language (meet/recall.ts PROVIDER.any). */
async function meetingHears(c: Clip): Promise<{ who: string; at: number; text: string }[] | null> {
  const key = getConfig().DEEPGRAM_API_KEY;
  if (!key) return null;
  const res = await fetch("https://api.deepgram.com/v1/listen?model=nova-3&language=multi&smart_format=true&diarize=true&utterances=true", {
    method: "POST", headers: { Authorization: `Token ${key}`, "Content-Type": "audio/mpeg" }, body: new Uint8Array(await soundOf(c.bytes, c.ext)), signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok) throw new Error(`Deepgram answered ${res.status}.`);
  const j = (await res.json()) as { results?: { utterances?: { speaker?: number; start?: number; transcript?: string }[] } };
  return (j.results?.utterances ?? []).map((u) => ({ who: `Speaker ${(u.speaker ?? 0) + 1}`, at: u.start ?? 0, text: (u.transcript ?? "").trim() })).filter((u) => u.text);
}

/** `forget` deletes what a check put in R2. */
export function realKit(o: { dir: string; file: string | null; lips: boolean; spend: (usd: number) => void; /** How often a thing being made is looked at (the test looks sooner). */ everyMs?: number }): { kit: Kit; forget: () => Promise<void> } {
  // A person's files by id, as the media service answers: the clip is the only one there is.
  const files = new Map<string, { id: string; kind: "video" | "audio"; name: string; format: string; mime: string; bytes: Buffer }>();
  const media = { store: { get: async (_o: string, id: string) => files.get(id) ?? null }, bytesOf: async (i: { bytes: Buffer }) => i.bytes } as unknown as MediaService;
  const cinema = buildCinemaService(o.lips ? {} : { blobs: new MemoryBlobStore() });
  const recipes = createRecipes(media, cinema, null)!, subs = createSubtitleService(media, cinema)!, dubs = createDubService(media, cinema)!;
  const every = o.everyMs ?? 3_000;
  const give = (c: Clip): string => { files.set("clip", { id: "clip", kind: c.video ? "video" : "audio", name: "clip", format: c.ext, mime: "", bytes: c.bytes }); return "clip"; };
  const pictureOf = async (id: string) => { const p = await cinema.pictureFile(ME, id); if (!p) throw new Error("The picture was made but its file is not there."); return { bytes: p.bytes, type: p.mime }; };
  /** Asked again until it is over, saying each step once. */
  const until = async <R extends { state: string; step: string }>(get: () => Promise<R | null>, on: (where: string) => void, minutes: number): Promise<R> => {
    for (const end = Date.now() + minutes * 60_000; Date.now() < end; await wait(every)) {
      const r = await get();
      if (r && r.state !== "working") return r;
      if (r?.step) on(r.step);
    }
    throw new Error(`Not done after ${minutes} minutes.`);
  };
  let clip: Promise<Clip> | null = null;
  const kit: Kit = {
    async picture(words) {
      const p = await cinema.picture(ME, { words });
      return { id: p.id, note: p.mayNotShow ?? null, ...(await pictureOf(p.id)) };
    },
    async recipe(id) {
      const r = await recipes.save(ME, "picture", id);
      return { id: r.id, name: r.name, blanks: r.blanks, words: r.words };
    },
    async again(id, a) {
      const m = await recipes.make(ME, id, { ...a, wait: true });
      if (!m.image) throw new Error("The recipe was made but gave no picture.");
      return { note: m.image.note ?? null, ...(await pictureOf(m.image.id)) };
    },
    async film(a, on) {
      const { film } = await cinema.create(ME, a);
      for (const end = Date.now() + 30 * 60_000; Date.now() < end; await wait(every)) {
        await cinema.tick();
        const f = (await cinemaStore().getFilm(ME, film.id))!;
        on(f.status);
        // A longer film asks for a yes twice; here the check was the yes.
        if (f.status === "script") await cinema.approveScript(ME, f.id).catch(() => undefined);
        if (f.status === "board") await cinema.approveBoard(ME, f.id).catch(() => undefined);
        const none = (why: string) => ({ video: null, why, seconds: 0, width: 0, height: 0, sound: false });
        if (f.status === "failed" || f.status === "stopped") return none(f.error || "it failed without saying why");
        if (f.hold) return none(f.hold === "budget" ? "it reached the most a film may cost (CINEMA_FILM_MAX_PAISE, CINEMA_DAILY_PAISE)" : `a shot could not be got right: ${f.notes.join(" ")}`);
        if (f.status === "done") {
          const video = f.cut.video ? await cinema.file(f.cut.video) : null;
          if (!video) return none("it was cut but its file is not there");
          const p = await probe(video);
          return { video, why: "", seconds: p.seconds, width: p.width, height: p.height, sound: p.hasAudio };
        }
      }
      throw new Error("Not done after 30 minutes.");
    },
    async scene(ask, on) {
      const c = getConfig(), here = renderHere({ bin: c.CINEMA_BLENDER, workDir: c.CINEMA_WORK }), none = (why: string) => ({ picture: null, glb: null, why, rounds: 0 });
      if (!(await here.ready()).ok) return none("there is no Blender on this machine (WITH_BLENDER, CINEMA_BLENDER)");
      const kept = new MemoryBlobStore();
      const m = await make({ userId: ME, budget: { maxPaise: c.CINEMA_CAP_PAISE } }, {
        ask, creation: "making-check", capPaise: c.CINEMA_CAP_PAISE, views: 0, render: here.render, store: kept, understand: { mode: c.CINEMA_TREATMENT }, onStage: (s) => on(stageLine(s)),
      });
      const at = m.rounds[m.rounds.length - 1]?.renderError;
      if (!m.ok || !m.kept.final) return { ...none(`it stopped at "${m.why}"${at ? ` (${at})` : ""}, ${m.paise} paise spent`), rounds: m.rounds.length };
      return { picture: await kept.get(m.kept.final.key), glb: m.kept.glb ? await kept.get(m.kept.glb.key) : null, why: "", rounds: m.rounds.length };
    },
    clip: () => (clip ??= o.file ? theirClip(o.file) : talkClip(o.spend)),
    async subtitles(c, on) {
      const r = await subs.start(ME, { media: give(c), language: "en", burn: c.video, ...(c.ours ? { terms: ["Rohan"] } : {}) });
      const d = await until(() => subs.get(ME, r.id), on, 15);
      const out = d.plan?.out, text = async (key: string | undefined) => (key ? (await cinema.file(key))?.toString("utf8") ?? "" : "");
      return { srt: await text(out?.srt), video: out?.burned ? await cinema.file(out.burned) : null, error: d.error, notes: d.plan?.notes ?? [] };
    },
    async dub(c, on) {
      const r = await dubs.start(ME, { media: give(c), language: "en", lipSync: o.lips && c.video });
      const d = await until(() => dubs.get(ME, r.id), on, 30);
      const key = d.plan?.out?.video ?? d.plan?.out?.audio, file = key ? await cinema.file(key) : null, e = key ? extname(key).slice(1) : "mp4";
      if (!file) return { file: null, ext: e, seconds: 0, heard: "", error: d.error, notes: [] };
      const heard = readTranscript((await transcribe(dubModels().stt[0]!, { audio: await soundOf(file, e), format: "mp3", diarize: false })).raw);
      return { file, ext: e, seconds: (await probe(file, e)).seconds, heard: heard.text || heard.words.map((w) => w.text).join(" "), error: "", notes: d.plan?.notes ?? [] };
    },
    meetingHears,
    async notes(lines) {
      const n = await organise({ startedAt: new Date().toISOString(), transcript: lines.map((l) => ({ at: l.at, text: l.text, speaker: l.who })) } as Parameters<typeof organise>[0]);
      return n ? { title: n.title, summary: n.summary, highlights: n.highlights.map((h) => (typeof h === "string" ? h : h.text)) } : null;
    },
    async save(name, bytes) { const p = join(o.dir, name); await writeFile(p, bytes); return p; },
  };
  return { kit, forget: async () => { for (const s of [recipes, subs, dubs, cinema]) await s.forAccountDelete(ME).catch(() => undefined); } };
}

/** No database: without the key that writes, everything a service keeps stays in this process. The config still wants a sign-in set up, and with
 *  no plan to read there is none to check. */
export function noDatabase(env: NodeJS.ProcessEnv): void {
  delete env.SUPABASE_SERVICE_KEY;
  env.SUPABASE_URL ||= "https://none.invalid";
  env.SUPABASE_ANON_KEY ||= "none";
  env.FREE_FOR_ALL = "true";
}

function list(): void {
  console.log("Give the ones to check, or all:\n");
  for (const [name, c] of Object.entries(CHECKS)) console.log(`  ${name.padEnd(10)} about ${c.cost.padEnd(9)} ${c.what}`);
  console.log("\nsubtitles, dub and meeting take a clip of yours with --file.");
}

async function main(): Promise<number> {
  const a = readArgs(process.argv.slice(2));
  if (!a) { list(); return process.argv.length > 2 ? 1 : 0; }
  noDatabase(process.env);
  const cfg = getConfig();
  if (!cfg.OPENROUTER_API_KEY) { console.log("There is no OPENROUTER_API_KEY here: nothing can be made."); return 1; }
  const dir = join("/tmp", "making-check");
  await mkdir(dir, { recursive: true });
  const print = (l: string): void => { process.stdout.write(`${l}\n`); };
  // What the engine says of itself goes to a file: the answer is what is printed.
  const engine: string[] = [];
  for (const k of ["log", "info", "warn", "error"] as const) console[k] = (...x: unknown[]) => { engine.push(x.map((v) => (typeof v === "string" ? v : inspect(v, { breakLength: Infinity }))).join(" ")); };
  let usd = 0;
  setCostSink((_who, x) => { usd += x; });
  const { kit, forget } = realKit({ dir, file: a.file, lips: a.lips, spend: (x) => { usd += x; } });
  try {
    if (a.file) print(`Using ${basename(a.file)} for the clip.`);
    const bad = await runChecks(a.names, kit, print, () => usd);
    if (bad) print("engine-log.txt, beside what was made, has what the engine said on the way.");
    return bad ? 2 : 0;
  } finally {
    await forget();
    await writeFile(join(dir, "engine-log.txt"), engine.join("\n")).catch(() => undefined);
  }
}

// Asked for by its own name, not when the test reads it.
if (/making-check\.[jt]s$/.test(process.argv[1] ?? "")) void main().then((code) => process.exit(code), (err: unknown) => { console.error(err); process.exit(1); });
