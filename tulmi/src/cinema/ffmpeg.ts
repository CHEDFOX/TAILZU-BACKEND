/**
 * FFMPEG FOR THE CINEMA BOT, run on the server (its image has ffmpeg; pipeline/tts.ts uses it the same way). Four jobs:
 *
 *   probe(bytes)          what a clip or a sound is: its container, length, size, whether it has sound
 *   frames(bytes, n)      n frames spread across a take for the eye (qc.ts), and its very last frame (the next shot's first, when it continues)
 *   seconds(bytes)        how long a voice-over runs
 *   cut(plan, files)      the whole film (cut.ts cutArgs), to MP4: the mix listened to, then cut, then the finished file listened to again
 *                         and its sound encoded once more, lower, while it still peaks too high (AAC adds peaks no filter saw)
 *
 * The clips come from the video providers, not from people, but they are still read carefully: only real media containers (checked with
 * ffprobe first), `-protocol_whitelist file` so a container cannot make ffmpeg open another address, `-nostdin`, a time limit, and every
 * file in a folder of the job's own that is removed afterwards.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { availableParallelism, constants, setPriority, tmpdir } from "node:os";
import { join } from "node:path";
import { assOf, cutArgs, frameOf, holdWindow, PEAK_CEILING, readLoudness, readPeak, srtOf, type CutPlan, type CutShot, type Levels } from "./cut.js";

const FORMATS_OK = new Set(["mov", "mp4", "m4a", "3gp", "3g2", "mj2", "matroska", "webm", "mp3", "wav", "ogg", "aac", "flac", "image2", "png_pipe", "jpeg_pipe", "webp_pipe"]);
export const COMMON = ["-nostdin", "-hide_banner", "-loglevel", "error", "-protocol_whitelist", "file"];

export class CutError extends Error {
  readonly status = 502;
  readonly code = "cut_failed";
  constructor(message: string) {
    super(message);
    this.name = "CutError";
  }
}

/** ffmpeg takes `-protocol_whitelist` for the next input only, so every input after the first is given it too. */
const held = (args: string[]): string[] => {
  let first = true;
  return args.flatMap((a) => {
    if (a !== "-i") return [a];
    if (first) { first = false; if (args.includes("-protocol_whitelist")) return [a]; }
    return ["-protocol_whitelist", "file", a];
  });
};

type Ran = { code: number; stdout: Buffer; stderr: string };

function start(cmd: string, args: string[], timeoutMs: number, low = false): Promise<Ran> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    if (low && child.pid) { try { setPriority(child.pid, constants.priority.PRIORITY_LOW); } catch { /* it has already ended */ } }
    const out: Buffer[] = [];
    let err = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.stdout.on("data", (d: Buffer) => out.push(d));
    child.stderr.on("data", (d: Buffer) => { if (err.length < 8000) err += d.toString("utf8"); });
    child.on("error", (e) => { clearTimeout(timer); reject(new CutError(e.message.includes("ENOENT") ? `${cmd} is not installed on this server.` : `${cmd} could not start.`)); });
    child.on("close", (code) => { clearTimeout(timer); resolve({ code: code ?? -1, stdout: Buffer.concat(out), stderr: err }); });
  });
}

/**
 * QUIET WORK (the edit desk, edit/service.ts). What people edit is free and can take minutes, on the machine that also answers everybody's
 * dictation. So inside `quietly` every ffmpeg waits its turn, runs at the lowest priority and is given only some of the cores. There are five
 * lanes for the whole server, one run at a time in each, and what a run does says which is its own (`laneOf`): one picture, which somebody
 * is often waiting for, never waits for a film. A turn is one process and starts nothing that needs another, so no work can wait for itself;
 * it is over when the process is, however it ends. ffprobe does not wait. Films, dubs, subtitles and notes are not quiet and run as they
 * come.
 */
const quiet = new AsyncLocalStorage<Worked>();
/** How long ffmpeg has run for somebody, waiting left out. */
export interface Worked { ms: number }
export const quietly = <T>(worked: Worked, work: () => Promise<T>): Promise<T> => quiet.run(worked, work);

/** So many at a time, the rest in the order they came. A place comes back when its work ends, however it ends. */
export class Turns {
  private going = 0;
  private readonly waiting: (() => void)[] = [];
  constructor(private readonly most: number) {}
  async take<T>(work: () => Promise<T>): Promise<T> {
    if (this.going < this.most) this.going += 1;
    else await new Promise<void>((go) => this.waiting.push(go));
    try {
      return await work();
    } finally {
      const next = this.waiting.shift();
      if (next) next(); else this.going -= 1;
    }
  }
}
class Lane extends Turns {
  readonly threads: string;
  constructor(share: number) { super(1); this.threads = String(Math.max(1, Math.floor(availableParallelism() * share))); }
}
const encodes = new Lane(1 / 2);
/** All work on a sound, and encodes of a second or so (SHORT_MS). */
const reads = new Lane(1 / 4);
/** Where a video's shots change: every frame of it looked at, minutes for a long one. */
const shots = new Lane(1 / 4);
/** One picture: a frame, a sheet of them, a still. */
const pictures = new Lane(1 / 4);
/** A file copied into another container, nothing in it made again: the disk's work, over in a second or two. */
const copies = new Lane(1 / 4);
/** An encode given no longer than this, of a second or so of video, goes with the reads. */
const SHORT_MS = 60_000;
const laneOf = (args: readonly string[], timeoutMs: number): Lane => {
  if (args.includes("libx264")) return timeoutMs > SHORT_MS ? encodes : reads;
  if (args.includes("-frames:v")) return pictures;
  if (args.at(-2) === "null" && args.includes("-an")) return shots;
  return args[args.indexOf("-c") + 1] === "copy" ? copies : reads;
};
/** The time limits are for a run with every core. */
const QUIET_SLOWER = 2;

/** `args` (the output last, as every caller has it) held to so many threads: reading, filters and writing each have their own. */
const threaded = (args: string[], n: string): string[] =>
  ["-filter_threads", n, "-filter_complex_threads", n, ...args.slice(0, -1).flatMap((a) => (a === "-i" ? ["-threads", n, a] : [a])), "-threads", n, args.at(-1)!];

export function run(cmd: string, args: string[], timeoutMs: number): Promise<Ran> {
  if (cmd !== "ffmpeg") return start(cmd, args, timeoutMs);
  const worked = quiet.getStore();
  if (!worked) return start(cmd, held(args), timeoutMs);
  const lane = laneOf(args, timeoutMs);
  return lane.take(async () => {
    const from = Date.now();
    try {
      return await start(cmd, threaded(held(args), lane.threads), timeoutMs * QUIET_SLOWER, true);
    } finally {
      worked.ms += Date.now() - from;
    }
  });
}

export async function inFolder<T>(work: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), "cinema-"));
  try {
    return await work(dir);
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export interface Probe { format: string; seconds: number; width: number; height: number; hasAudio: boolean }

export async function probeFile(path: string): Promise<Probe> {
  const r = await run("ffprobe", ["-v", "error", "-protocol_whitelist", "file", "-print_format", "json", "-show_format", "-show_streams", path], 30_000);
  if (r.code !== 0) throw new CutError("That clip could not be read.");
  let info: { format?: { format_name?: string; duration?: string }; streams?: { codec_type?: string; width?: number; height?: number; duration?: string }[] };
  try {
    info = JSON.parse(r.stdout.toString("utf8") || "{}");
  } catch {
    throw new CutError("That clip could not be read.");
  }
  const names = String(info.format?.format_name ?? "").split(",");
  if (!names.some((n) => FORMATS_OK.has(n))) throw new CutError("That is not a clip we read.");
  const video = info.streams?.find((s) => s.codec_type === "video");
  const seconds = Number(info.format?.duration ?? video?.duration ?? 0) || 0;
  return { format: names[0] ?? "", seconds, width: video?.width ?? 0, height: video?.height ?? 0, hasAudio: !!info.streams?.some((s) => s.codec_type === "audio") };
}

export async function probe(bytes: Buffer, ext = "mp4"): Promise<Probe> {
  return inFolder(async (dir) => {
    const p = join(dir, `in.${ext}`);
    await writeFile(p, bytes);
    return probeFile(p);
  });
}

/** How long a sound runs, in seconds. */
export async function seconds(bytes: Buffer, ext = "mp3"): Promise<number> {
  return (await probe(bytes, ext)).seconds;
}

/** How wide one frame is on the contact sheet, and how many across. */
const SHEET_TILE = 512;
const SHEET_COLS = 3;

/** A second a frame, each with its own mark in the top left corner, white on black. */
const marksAss = (marks: readonly string[]): string => [
  "[Script Info]", "ScriptType: v4.00+", "PlayResX: 512", "PlayResY: 288", "", "[V4+ Styles]",
  "Format: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, BackColour, Bold, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV",
  "Style: M,Sans,30,&H00FFFFFF,&H00000000,&H00000000,-1,3,5,0,7,8,8,8", "", "[Events]", "Format: Layer, Start, End, Style, Text",
  ...marks.map((m, i) => `Dialogue: 0,0:00:${String(i).padStart(2, "0")}.00,0:00:${String(i + 1).padStart(2, "0")}.00,M,${m.replace(/[{}\\\n]/g, "")}`), "",
].join("\n");

/**
 * Several frames as one picture, in time order, left to right and top to bottom. The checker is shown this instead of a frame at a time:
 * one picture instead of five, and it can see the whole movement at once, which is what catches a shot that morphs or runs backwards.
 * Null when the frames cannot be tiled, and then the caller sends them as they are. With `marks`, each frame has its own written in its
 * corner, so what is seen in it can be named by its time.
 */
export async function contactSheet(shots: readonly Buffer[], marks?: readonly string[]): Promise<Buffer | null> {
  if (shots.length < 2) return null;
  return inFolder(async (dir) => {
    for (const [i, b] of shots.entries()) await writeFile(join(dir, `f${String(i).padStart(2, "0")}.jpg`), b);
    const cols = Math.min(SHEET_COLS, shots.length);
    const rows = Math.ceil(shots.length / cols);
    const out = join(dir, "sheet.jpg");
    const tiled = (mark: string): Promise<{ code: number }> => run("ffmpeg", [...COMMON, "-framerate", "1", "-i", join(dir, "f%02d.jpg"),
      "-vf", `scale=${SHEET_TILE}:-2,${mark}tile=${cols}x${rows}:margin=6:padding=4:color=#14161a`, "-frames:v", "1", "-q:v", "4", "-y", out], 60_000);
    if (marks?.length) await writeFile(join(dir, "marks.ass"), marksAss(marks));
    // Where words can't be drawn, the frames are still worth seeing.
    if (!(marks?.length && (await tiled(`ass=${join(dir, "marks.ass")},`)).code === 0) && (await tiled("")).code !== 0) return null;
    return readFile(out).catch(() => null);
  });
}

/**
 * WHAT A TAKE'S PICTURE MEASURES: average luma and the two chroma axes, from a handful of frames spread through the clip. It is what the
 * grade matches shots to each other by (cut.ts gradeOf). Two frames a second is plenty - we want the clip's mood, not its every frame -
 * and a clip that cannot be read comes back null, which leaves that shot ungraded rather than guessed at.
 */
export async function levels(bytes: Buffer): Promise<Levels | null> {
  return inFolder(async (dir) => {
    const src = join(dir, "take.mp4");
    await writeFile(src, bytes);
    const r = await run("ffmpeg", [...COMMON.filter((x) => x !== "error"), "-loglevel", "info", "-i", src,
      "-vf", "fps=2,signalstats,metadata=print:file=-", "-f", "null", "-"], 90_000).catch(() => null);
    if (!r || r.code !== 0) return null;
    return readLevels(r.stdout.toString("utf8") + r.stderr);
  });
}

/** The averages out of ffmpeg's `metadata=print`: the mean of every frame it printed. */
export function readLevels(text: string): Levels | null {
  const mean = (key: string): number | null => {
    const v: number[] = [];
    for (const m of text.matchAll(new RegExp(`lavfi\\.signalstats\\.${key}AVG=([0-9.]+)`, "g"))) {
      const n = Number(m[1]);
      if (Number.isFinite(n)) v.push(n);
    }
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  };
  const y = mean("Y"), u = mean("U"), v = mean("V");
  return y === null || u === null || v === null ? null : { y, u, v };
}

/**
 * A STILL TURNED INTO A LENGTH OF FILM, for the animatic: the storyboard frame held for as long as the shot is meant to run, with a slow
 * drift across it so it breathes rather than sits there. The drift alternates direction shot to shot, which is what stops a run of held
 * frames feeling like a slideshow. No sound: the cut lays the voice-over over the top, as it does for a real take.
 *
 * The frame is covered rather than fitted - the still is already the shot's shape - and a twelfth is left over at each side for the drift
 * to use. Only ffmpeg runs, so an animatic costs nothing.
 */
export async function stillClip(bytes: Buffer, o: { seconds: number; width: number; height: number; drift?: -1 | 0 | 1 }): Promise<Buffer> {
  const d = Math.max(0.4, Math.min(20, o.seconds));
  const dir1 = o.drift ?? 1;
  return inFolder(async (dir) => {
    const src = join(dir, "still.jpg");
    const out = join(dir, "clip.mp4");
    await writeFile(src, bytes);
    // Cover the frame at 1.08, then crop back to it, sliding across what is spare.
    const big = `scale=${Math.round(o.width * 1.08)}:${Math.round(o.height * 1.08)}:force_original_aspect_ratio=increase`;
    const at = dir1 === 0 ? "(iw-ow)/2" : dir1 > 0 ? `(iw-ow)*(0.12+0.76*t/${d.toFixed(3)})` : `(iw-ow)*(0.88-0.76*t/${d.toFixed(3)})`;
    const vf = `${big},crop=${o.width}:${o.height}:'${at}':'(ih-oh)/2',setsar=1,fps=24,format=yuv420p`;
    const r = await run("ffmpeg", [...COMMON, "-loop", "1", "-t", d.toFixed(3), "-i", src,
      "-vf", vf, "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-an", "-y", out], 90_000);
    if (r.code !== 0) throw new CutError(`a storyboard frame could not be held: ${r.stderr.slice(-300)}`);
    return readFile(out);
  });
}

/**
 * One take cut apart at the beats (route.ts runFrom): a clip for each stretch, re-encoded so each piece starts on a keyframe of its own
 * (copying would leave the first frames of a piece referring to frames it no longer has). `starts` is where each piece begins, in seconds,
 * the first always 0. Each piece's last frame comes back too, as a take's does, so the shot after a run still has a frame to start on.
 */
export async function slice(bytes: Buffer, starts: readonly number[]): Promise<{ video: Buffer; last: Buffer; seconds: number }[]> {
  if (starts.length < 2) return [];
  return inFolder(async (dir) => {
    const src = join(dir, "run.mp4");
    await writeFile(src, bytes);
    const info = await probeFile(src);
    const out: { video: Buffer; last: Buffer; seconds: number }[] = [];
    for (const [i, from] of starts.entries()) {
      const to = starts[i + 1] ?? Math.max(info.seconds, from + 0.5);
      const piece = join(dir, `p${i}.mp4`);
      const args = [...COMMON, "-ss", from.toFixed(3), "-t", Math.max(0.3, to - from).toFixed(3), "-i", src,
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p", ...(info.hasAudio ? ["-c:a", "aac", "-b:a", "160k"] : ["-an"]),
        "-movflags", "+faststart", "-y", piece];
      const r = await run("ffmpeg", args, 5 * 60_000);
      if (r.code !== 0) throw new CutError("The take could not be cut apart.");
      const got = await readFile(piece);
      const lastOut = join(dir, `p${i}-last.png`);
      const l = await run("ffmpeg", [...COMMON, "-sseof", "-0.3", "-i", piece, "-update", "1", "-frames:v", "100", "-y", lastOut], 60_000);
      if (l.code !== 0) throw new CutError("The take could not be cut apart.");
      out.push({ video: got, last: await readFile(lastOut), seconds: (await probeFile(piece)).seconds });
    }
    return out;
  });
}

/** `n` frames spread across a take (JPEG, 768 wide at most) and its last frame (PNG, full size). */
export async function frames(bytes: Buffer, n: number): Promise<{ frames: Buffer[]; last: Buffer; seconds: number; sound: boolean }> {
  return inFolder(async (dir) => {
    const src = join(dir, "take.mp4");
    await writeFile(src, bytes);
    const info = await probeFile(src);
    const d = Math.max(0.5, info.seconds);
    const shots: Buffer[] = [];
    for (let i = 0; i < n; i++) {
      const at = ((i + 0.5) * d) / n;
      const out = join(dir, `f${i}.jpg`);
      const r = await run("ffmpeg", [...COMMON, "-ss", at.toFixed(3), "-i", src, "-frames:v", "1", "-vf", "scale='min(768,iw)':-2", "-q:v", "4", "-y", out], 60_000);
      if (r.code === 0) shots.push(await readFile(out).catch(() => Buffer.alloc(0)));
    }
    const lastOut = join(dir, "last.png");
    const r = await run("ffmpeg", [...COMMON, "-sseof", "-0.3", "-i", src, "-update", "1", "-frames:v", "100", "-y", lastOut], 60_000);
    if (r.code !== 0) throw new CutError("The take's last frame could not be read.");
    return { frames: shots.filter((b) => b.length > 0), last: await readFile(lastOut), seconds: info.seconds, sound: info.hasAudio };
  });
}

/** The longest video the desk opens (edit/service.ts) runs for this long, and one slow thread reads a big picture about as fast as it plays. */
const CUTS_MS = 10 * 60_000;
/** Where a clip's picture changes from one shot to the next, in seconds. One that cannot be read has none. */
export async function sceneCuts(bytes: Buffer): Promise<number[]> {
  return inFolder(async (dir) => {
    const src = join(dir, "take.mp4");
    await writeFile(src, bytes);
    // A cut between two dark shots scores low (0.15 to 0.3); what moves inside one shot stays under a tenth or so.
    const r = await run("ffmpeg", [...COMMON, "-i", src, "-an", "-vf", "scale=320:-2,select='gt(scene,0.15)',metadata=print:file=-", "-f", "null", "-"], CUTS_MS).catch(() => null);
    if (!r || r.code !== 0) return [];
    const at = [...r.stdout.toString("utf8").matchAll(/\bpts_time:\s*(\d+(?:\.\d+)?)/g)].map((m) => Number(m[1]));
    return at.filter((t, i) => t > 0.2 && (i === 0 || t - at[i - 1]! > 0.2));
  });
}

/** Whether a clip has a sound track. */
export async function hasSound(bytes: Buffer): Promise<boolean> {
  return (await probe(bytes)).hasAudio;
}

/**
 * HOW LONG A TAKE STANDS STILL AT EACH END: the frozen stretch at its head (a model sitting on the still before anything moves) and at its
 * tail, in seconds, for the editor's in and out (cut.ts editWindow). ffmpeg's freezedetect at a threshold a held shot of a still life
 * still passes (grain and light flicker are movement), for a quarter of a second or more. Zero where it does not stand still; null when
 * the take cannot be read, and then the take is used whole.
 */
export async function deadEnds(bytes: Buffer): Promise<{ head: number; tail: number } | null> {
  return inFolder(async (dir) => {
    const src = join(dir, "take.mp4");
    await writeFile(src, bytes);
    const info = await probeFile(src);
    const r = await run("ffmpeg", ["-hide_banner", "-nostats", "-i", src, "-map", "0:v:0", "-vf", "freezedetect=n=-55dB:d=0.25", "-f", "null", "-"], 120_000);
    if (r.code !== 0) return null;
    return freezeEnds(r.stderr, info.seconds);
  }).catch(() => null);
}

/** The frozen head and tail from freezedetect's log (pure). A freeze that never ends runs to the end of the take. */
export function freezeEnds(log: string, seconds: number): { head: number; tail: number } {
  const spans: { start: number; end: number }[] = [];
  let open: number | null = null;
  for (const m of log.matchAll(/freeze_(start|end):\s*([0-9.]+)/g)) {
    const t = Number.parseFloat(m[2]!);
    if (!Number.isFinite(t)) continue;
    if (m[1] === "start") open = t;
    else if (open !== null) { spans.push({ start: open, end: t }); open = null; }
  }
  if (open !== null) spans.push({ start: open, end: seconds });
  const head = spans.find((x) => x.start <= 0.05)?.end ?? 0;
  const last = spans.at(-1);
  const tail = last && last.end >= seconds - 0.05 && last.start > 0.05 ? seconds - last.start : 0;
  const r2 = (n: number) => Math.round(Math.max(0, n) * 100) / 100;
  return { head: r2(Math.min(head, seconds)), tail: r2(tail) };
}

export interface CutInput {
  shots: (Omit<CutShot, "video" | "seconds" | "hasAudio" | "vo" | "from"> & {
    video: Buffer;
    /** The editor's window on the take, in seconds (cut.ts editWindow). Absent: the whole take. */
    use?: { from: number; to: number } | null;
    vo: { audio: Buffer; text: string; seconds: number; words?: { word: string; start: number; end: number }[] } | null;
  })[];
  music: Buffer | null;
  /** The room the film is in, under the whole of it. */
  tone?: Buffer | null;
  /** The sounds of what is seen: each one and where in the film it happens, in seconds. */
  spots?: { audio: Buffer; at: number }[];
  aspect: CutPlan["aspect"];
  height: CutPlan["height"];
  /** How a take that is not this shape is fitted (cut.ts CutPlan.fit). The film pads; another shape of it crops. */
  fit?: CutPlan["fit"];
  /** Draw the words into the picture as well as leaving them as a subtitle track. */
  captions?: boolean;
  /** The language the words are in, so we can see whether there is a font that draws them at all. */
  language?: string;
}

/** Whether fontconfig has a font that covers a language, asked once: libass draws boxes rather than letters when it has none. */
const fontSeen = new Map<string, boolean>();

export async function hasFontFor(language: string): Promise<boolean> {
  const lang = (/^[a-z]{2,3}/i.exec(language.trim()) ?? ["und"])[0]!.toLowerCase();
  const seen = fontSeen.get(lang);
  if (seen !== undefined) return seen;
  const r = await run("fc-list", [`:lang=${lang}`, "family"], 15_000).catch(() => null);
  const ok = !!r && r.code === 0 && r.stdout.toString("utf8").trim().length > 0;
  fontSeen.set(lang, ok);
  return ok;
}

/** Cuts the film. Returns the MP4 and the subtitles (or null when nothing is said), and says whether captions were drawn in. */
export async function cut(input: CutInput): Promise<{ video: Buffer; srt: string | null; seconds: number; blanks?: number[]; captions?: boolean }> {
  return inFolder(async (dir) => {
    const shots: CutShot[] = [];
    for (let i = 0; i < input.shots.length; i++) {
      const s = input.shots[i]!;
      const video = join(dir, `s${i}.mp4`);
      await writeFile(video, s.video);
      const info = await probeFile(video);
      let vo: CutShot["vo"] = null;
      if (s.vo) {
        const file = join(dir, `vo${i}.mp3`);
        await writeFile(file, s.vo.audio);
        vo = { file, text: s.vo.text, seconds: s.vo.seconds, ...(s.vo.words?.length ? { words: s.vo.words } : {}) };
      }
      // The editor's window, held inside what the take really is: a window past its end is the take to its end.
      const { from, to } = holdWindow(s.use, info.seconds);
      shots.push({ video, seconds: Math.round((to - from) * 1000) / 1000, ...(from > 0 ? { from } : {}), hasAudio: info.hasAudio, link: s.link, vo, lines: s.lines, ...(s.bias ? { bias: s.bias } : {}), ...(s.levels ? { levels: s.levels } : {}) });
    }
    let music: string | null = null;
    if (input.music) {
      music = join(dir, "music.mp3");
      await writeFile(music, input.music);
      await probeFile(music);
    }
    let tone: string | null = null;
    if (input.tone) {
      tone = join(dir, "tone.mp3");
      await writeFile(tone, input.tone);
      await probeFile(tone).catch(() => { tone = null; });
    }
    const spots: { file: string; at: number }[] = [];
    for (const [i, sp] of (input.spots ?? []).entries()) {
      const file = join(dir, `sfx${i}.mp3`);
      await writeFile(file, sp.audio);
      const ok = await probeFile(file).then(() => true).catch(() => false);
      if (ok) spots.push({ file, at: sp.at });
    }
    const srt = srtOf(shots);
    const srtFile = srt ? join(dir, "words.srt") : null;
    if (srtFile && srt) await writeFile(srtFile, srt, "utf8");
    // Captions in the picture, where there is a font that can draw them. Without one libass draws boxes, so we leave them off and say so.
    let burn: string | null = null;
    if (input.captions && (await hasFontFor(input.language ?? "en"))) {
      const { w, h } = frameOf(input.aspect, input.height);
      const ass = assOf(shots, w, h);
      if (ass) {
        burn = join(dir, "caps.ass");
        await writeFile(burn, ass, "utf8");
      }
    }
    const out = join(dir, "film.mp4");
    const plan: CutPlan = { shots, music, tone, ...(spots.length ? { spots } : {}), aspect: input.aspect, height: input.height, out, srt: srtFile, ...(input.fit ? { fit: input.fit } : {}), burn };

    // 1. Listen to the mix, so the normalising is exact rather than half a unit out. A measure that fails is not fatal: the cut goes
    //    ahead with a single pass, which is what it did before.
    const heard = await run("ffmpeg", [...COMMON.filter((x) => x !== "error"), "-loglevel", "info", ...cutArgs(plan, { measureOnly: true })], 5 * 60_000);
    const measured = heard.code === 0 ? readLoudness(heard.stderr) : null;

    // 2. The film.
    const r = await run("ffmpeg", [...COMMON, ...cutArgs(plan, measured ? { measured } : {})], 15 * 60_000);
    if (r.code !== 0) throw new CutError("The film could not be cut.");

    // 3. AAC adds peaks that no filter saw before encoding. Listen to the finished file; while it is still too loud, encode the sound
    //    again (the picture copied, which is quick) with the limiter lower by as much as it was over.
    let limit = -1.6;
    for (let round = 0; round < 3; round++) {
      const peak = readPeak((await run("ffmpeg", [...COMMON, "-i", out, "-map", "0:a", "-af", "ebur128=peak=true", "-f", "null", "-"], 3 * 60_000)).stderr);
      if (peak === null || peak <= PEAK_CEILING) break;
      limit -= peak + 1.3;
      const lower = join(dir, `film-${round}.mp4`);
      const again = await run("ffmpeg", [...COMMON, "-i", out, "-map", "0", "-c", "copy", "-c:a", "aac", "-b:a", "160k",
        "-af", `aresample=192000,alimiter=limit=${limit.toFixed(2)}dB:attack=10:release=200:level=disabled:latency=1,aresample=48000`,
        "-movflags", "+faststart", "-y", lower], 5 * 60_000);
      if (again.code !== 0) break;
      await rename(lower, out);
    }

    // 4. A blank stretch in the middle of the film: a take that came back black, or a dissolve that went through nothing. The checker
    //    looks at each take on its own and cannot see this by construction. The opening and closing fades are expected.
    const black = await run("ffmpeg", [...COMMON.filter((x) => x !== "error"), "-loglevel", "info", "-i", out, "-vf", "blackdetect=d=0.25:pix_th=0.10", "-f", "null", "-"], 3 * 60_000);
    const info = await probeFile(out);
    const blanks = blackSpans(black.stderr, info.seconds);

    const video = await readFile(out);
    return { video, srt, seconds: info.seconds, ...(blanks.length ? { blanks } : {}), ...(input.captions ? { captions: !!burn } : {}) };
  });
}

/**
 * Where the finished film goes blank, in seconds, leaving out the fades it is supposed to have at either end. ffmpeg prints a line a
 * span: "black_start:3.5 black_end:4.2 black_duration:0.7".
 */
export function blackSpans(stderr: string, total: number, fadeIn = 0.6, fadeOut = 0.9): number[] {
  const out: number[] = [];
  for (const m of stderr.matchAll(/black_start:([\d.]+)\s+black_end:([\d.]+)/g)) {
    const from = Number(m[1]);
    const to = Number(m[2]);
    if (!Number.isFinite(from) || !Number.isFinite(to)) continue;
    if (to <= fadeIn || from >= total - fadeOut) continue;   // the fades at either end
    out.push(Math.round(from * 100) / 100);
  }
  return out;
}

