/**
 * THE DUBBING STUDIO'S EDIT SUITE: ffmpeg on the server, the same way the cinema cuts films (../ffmpeg.ts: a folder of the job's own, only
 * local files, `-nostdin`, a time limit). The person's upload is read by ffprobe before anything else touches it.
 *
 *   source(bytes, ext)        what the upload is (probe), refused when it is not a sound or a video we read
 *   soundOf(bytes, ext)       its sound, once, as the studio's working copy (MP3 44.1 kHz stereo)
 *   forEars(mp3)              the same, small (mono 16 kHz), for the recogniser
 *   spans(mp3, spans)         stretches of a sound joined end to end: a person's casting sample, a shot's dubbed voice
 *   tidy(mp3, tempo)          a take with its silence trimmed at both ends, sped up or slowed by `tempo` without changing its pitch
 *   track(placed, seconds)    every take at its place, as one voice track the length of the original
 *   mixDown(o)                the voice track over the original's music and effects (or over the original pulled down under each line),
 *                             brought to -16 LUFS, peaks under -1.5 dBTP: the level a phone plays at
 *   cuts(video)               where the picture cuts, for the shots
 *   stills(video, times)      a frame at each time, for the spotter
 *   clipOf(video, from, to)   a stretch of picture, for the lip-sync model
 *   likeness(a, b)            how alike two clips look (SSIM, small and at 10 frames a second): a re-synced mouth scores high, a new
 *                             picture low
 *   splice(video, parts)      the picture with the lip-synced stretches put in, each fitted to the frame and to its exact length
 *   mux(video, audio, srt)    the finished file: the picture untouched where it can be, the new sound, the subtitles as a track
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { COMMON, CutError, inFolder, probeFile, run, type Probe } from "../ffmpeg.js";
import { carveExpr } from "./script.js";

const AUDIO_ONLY = new Set(["mp3", "wav", "ogg", "aac", "flac", "m4a"]);
const MIX_BATCH = 40;

export async function source(bytes: Buffer, ext: string): Promise<Probe> {
  return inFolder(async (dir) => {
    const p = join(dir, `in.${ext.replace(/[^a-z0-9]/gi, "").slice(0, 5) || "bin"}`);
    await writeFile(p, bytes);
    return probeFile(p);
  });
}

async function ff(args: string[], timeoutMs: number, why: string): Promise<string> {
  const r = await run("ffmpeg", [...COMMON, ...args], timeoutMs);
  if (r.code !== 0) throw new CutError(why);
  return r.stderr;
}

/** The upload's sound as the studio's working copy. */
export async function soundOf(bytes: Buffer, ext: string): Promise<Buffer> {
  return inFolder(async (dir) => {
    const src = join(dir, `in.${ext}`);
    const out = join(dir, "mix.mp3");
    await writeFile(src, bytes);
    await ff(["-i", src, "-vn", "-ac", "2", "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "192k", "-y", out], 5 * 60_000, "The sound could not be read.");
    return readFile(out);
  });
}

/** Small, for the recogniser: mono, 16 kHz. */
export async function forEars(mp3: Buffer): Promise<Buffer> {
  return inFolder(async (dir) => {
    const src = join(dir, "in.mp3");
    const out = join(dir, "ears.mp3");
    await writeFile(src, mp3);
    await ff(["-i", src, "-ac", "1", "-ar", "16000", "-c:a", "libmp3lame", "-b:a", "48k", "-y", out], 3 * 60_000, "The sound could not be prepared.");
    return readFile(out);
  });
}

/** Stretches of a sound, joined with a short silence between them. */
export async function spans(mp3: Buffer, list: readonly { from: number; to: number }[], o: { gap?: number } = {}): Promise<Buffer> {
  if (list.length === 0) throw new CutError("Nothing to cut.");
  return inFolder(async (dir) => {
    const src = join(dir, "in.mp3");
    const out = join(dir, "spans.mp3");
    await writeFile(src, mp3);
    const gap = o.gap ?? 0.12;
    const parts = list.map((s, i) => `[0:a]atrim=${s.from.toFixed(3)}:${s.to.toFixed(3)},asetpts=PTS-STARTPTS,apad=pad_dur=${gap}[p${i}]`);
    const filter = `${parts.join(";")};${list.map((_, i) => `[p${i}]`).join("")}concat=n=${list.length}:v=0:a=1[out]`;
    await ff(["-i", src, "-filter_complex", filter, "-map", "[out]", "-ac", "1", "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "160k", "-y", out], 2 * 60_000, "The sound could not be cut.");
    return readFile(out);
  });
}

/** `atempo` takes 0.5 to 2 in one go. */
const tempoChain = (t: number): string => {
  const f: string[] = [];
  let x = t;
  while (x > 2) { f.push("atempo=2"); x /= 2; }
  while (x < 0.5) { f.push("atempo=0.5"); x /= 0.5; }
  if (Math.abs(x - 1) > 0.001) f.push(`atempo=${x.toFixed(4)}`);
  return f.join(",");
};

/** A take trimmed of its silence at both ends, at `tempo`. Its length comes back with it. */
export async function tidy(mp3: Buffer, tempo = 1): Promise<{ bytes: Buffer; seconds: number }> {
  return inFolder(async (dir) => {
    const src = join(dir, "in.mp3");
    const out = join(dir, "take.mp3");
    await writeFile(src, mp3);
    const trim = "silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.02,areverse,silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.04,areverse";
    const t = tempoChain(tempo);
    await ff(["-i", src, "-af", t ? `${trim},${t}` : trim, "-ac", "1", "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "160k", "-y", out], 60_000, "A take could not be fitted.");
    const seconds = (await probeFile(out)).seconds;
    return { bytes: await readFile(out), seconds };
  });
}

/** Takes laid at their places as one track of `seconds`. Mixed in batches, so a long dub never opens hundreds of inputs at once. */
export async function track(placed: readonly { bytes: Buffer; at: number }[], seconds: number): Promise<Buffer> {
  return inFolder(async (dir) => {
    const total = Math.max(0.5, seconds);
    const layer = async (items: readonly { path: string; at: number }[], name: string): Promise<string> => {
      const out = join(dir, `${name}.wav`);
      const args: string[] = ["-f", "lavfi", "-t", total.toFixed(3), "-i", "anullsrc=r=44100:cl=mono"];
      for (const it of items) args.push("-i", it.path);
      const delayed = items.map((it, i) => `[${i + 1}:a]aresample=44100,aformat=channel_layouts=mono,adelay=${Math.round(it.at * 1000)}:all=1[d${i}]`);
      const inputs = ["[0:a]", ...items.map((_, i) => `[d${i}]`)].join("");
      const filter = `${delayed.length ? `${delayed.join(";")};` : ""}${inputs}amix=inputs=${items.length + 1}:normalize=0:dropout_transition=0:duration=first[out]`;
      await ff([...args, "-filter_complex", filter, "-map", "[out]", "-c:a", "pcm_s16le", "-y", out], 5 * 60_000, "The voices could not be laid down.");
      return out;
    };
    const files: { path: string; at: number }[] = [];
    for (const [i, p] of placed.entries()) {
      const path = join(dir, `t${i}.mp3`);
      await writeFile(path, p.bytes);
      files.push({ path, at: p.at });
    }
    let layers: { path: string; at: number }[] = [];
    for (let i = 0; i < files.length || (i === 0 && layers.length === 0); i += MIX_BATCH) {
      layers.push({ path: await layer(files.slice(i, i + MIX_BATCH), `l${i}`), at: 0 });
      if (files.length === 0) break;
    }
    while (layers.length > 1) {
      const next: { path: string; at: number }[] = [];
      for (let i = 0; i < layers.length; i += MIX_BATCH) next.push({ path: await layer(layers.slice(i, i + MIX_BATCH), `m${next.length}-${layers.length}`), at: 0 });
      layers = next;
    }
    const out = join(dir, "voice.mp3");
    await ff(["-i", layers[0]!.path, "-c:a", "libmp3lame", "-b:a", "192k", "-y", out], 2 * 60_000, "The voices could not be laid down.");
    return readFile(out);
  });
}

/**
 * The finished sound. With stems: the voice track over the bed (every non-speech track). Without: over the original, pulled down under
 * each dubbed line (script.ts carveExpr) and with the band voices live in thinned there, so the old voices sit well under the new ones.
 */
export async function mixDown(o: { voice: Buffer; bed?: readonly Buffer[]; original?: Buffer; lines?: readonly { from: number; to: number }[]; seconds: number }): Promise<Buffer> {
  return inFolder(async (dir) => {
    const v = join(dir, "voice.mp3");
    await writeFile(v, o.voice);
    const args = ["-i", v];
    const under: string[] = [];
    if (o.bed?.length) {
      for (const [i, b] of o.bed.entries()) {
        const p = join(dir, `bed${i}.mp3`);
        await writeFile(p, b);
        args.push("-i", p);
        under.push(`[${i + 1}:a]aresample=44100,aformat=channel_layouts=stereo[b${i}]`);
      }
    } else if (o.original) {
      const p = join(dir, "orig.mp3");
      await writeFile(p, o.original);
      args.push("-i", p);
      const expr = carveExpr(o.lines ?? []);
      under.push(`[1:a]aresample=44100,aformat=channel_layouts=stereo,volume='${expr}':eval=frame[b0]`);
    }
    const n = under.length;
    const bedMix = n > 1 ? `${under.map((_, i) => `[b${i}]`).join("")}amix=inputs=${n}:normalize=0:duration=longest[bed];` : n === 1 ? "[b0]anull[bed];" : "";
    const voice = "[0:a]aresample=44100,aformat=channel_layouts=stereo,highpass=f=70[vo];";
    const both = n ? "[vo][bed]amix=inputs=2:normalize=0:duration=longest:weights=1 0.9[m];" : "[vo]anull[m];";
    const filter = `${under.join(";")}${n ? ";" : ""}${bedMix}${voice}${both}[m]atrim=0:${Math.max(0.5, o.seconds).toFixed(3)},loudnorm=I=-16:TP=-1.5:LRA=11,aresample=44100[out]`;
    const out = join(dir, "dub.mp3");
    await ff([...args, "-filter_complex", filter, "-map", "[out]", "-c:a", "libmp3lame", "-b:a", "192k", "-y", out], 5 * 60_000, "The dub could not be mixed.");
    return readFile(out);
  });
}

/** Where the picture cuts, in seconds (ffmpeg's scene score over `threshold`). */
export async function cuts(video: Buffer, threshold = 0.32): Promise<number[]> {
  return inFolder(async (dir) => {
    const src = join(dir, "in.mp4");
    await writeFile(src, video);
    const r = await run("ffmpeg", ["-hide_banner", "-nostats", "-nostdin", "-protocol_whitelist", "file", "-i", src, "-map", "0:v:0", "-vf", `scale=320:-2,select='gt(scene,${threshold})',showinfo`, "-f", "null", "-"], 5 * 60_000);
    if (r.code !== 0) return [];
    return readCuts(r.stderr);
  });
}

/** The cut times out of showinfo's log (pure). */
export function readCuts(log: string): number[] {
  const out: number[] = [];
  for (const m of log.matchAll(/pts_time:\s*([0-9.]+)/g)) {
    const t = Number(m[1]);
    if (Number.isFinite(t)) out.push(Math.round(t * 1000) / 1000);
  }
  return out;
}

/** A frame at each time, 512 wide, as JPEG. */
export async function stills(video: Buffer, times: readonly number[]): Promise<Buffer[]> {
  return inFolder(async (dir) => {
    const src = join(dir, "in.mp4");
    await writeFile(src, video);
    const out: Buffer[] = [];
    for (const [i, t] of times.entries()) {
      const p = join(dir, `s${i}.jpg`);
      const r = await run("ffmpeg", [...COMMON, "-ss", Math.max(0, t).toFixed(3), "-i", src, "-frames:v", "1", "-vf", "scale='min(512,iw)':-2", "-q:v", "4", "-y", p], 60_000);
      out.push(r.code === 0 ? await readFile(p).catch(() => Buffer.alloc(0)) : Buffer.alloc(0));
    }
    return out;
  });
}

/** A stretch of the picture, without sound, for the lip-sync model. */
export async function clipOf(video: Buffer, from: number, to: number): Promise<Buffer> {
  return inFolder(async (dir) => {
    const src = join(dir, "in.mp4");
    const out = join(dir, "clip.mp4");
    await writeFile(src, video);
    await ff(["-ss", from.toFixed(3), "-t", Math.max(0.5, to - from).toFixed(3), "-i", src, "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "16", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-y", out], 3 * 60_000, "The shot could not be cut out.");
    return readFile(out);
  });
}

/** How alike two clips look, 0 to 1, or null when they cannot be compared. */
export async function likeness(a: Buffer, b: Buffer): Promise<number | null> {
  return inFolder(async (dir) => {
    const pa = join(dir, "a.mp4");
    const pb = join(dir, "b.mp4");
    await writeFile(pa, a);
    await writeFile(pb, b);
    const r = await run("ffmpeg", ["-hide_banner", "-nostats", "-nostdin", "-protocol_whitelist", "file", "-i", pa, "-i", pb, "-filter_complex",
      "[0:v]scale=320:180,setsar=1,fps=10,format=gray[a];[1:v]scale=320:180,setsar=1,fps=10,format=gray[b];[a][b]ssim=shortest=1", "-f", "null", "-"], 3 * 60_000);
    if (r.code !== 0) return null;
    return readSsim(r.stderr);
  }).catch(() => null);
}

/** SSIM's "All:" figure out of its log (pure). */
export function readSsim(log: string): number | null {
  const m = /All:\s*([0-9.]+)/.exec(log);
  const v = m ? Number(m[1]) : NaN;
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : null;
}

/**
 * The picture with stretches replaced: each part fitted to the original frame (scaled to cover and cropped to it), to its frame rate, and
 * to its exact length (cut, or its last frame held), so nothing after it moves. Picture only; the sound is put on by `mux`.
 */
export async function splice(video: Buffer, parts: readonly { from: number; to: number; bytes: Buffer }[], o: { width: number; height: number; seconds: number }): Promise<Buffer> {
  return inFolder(async (dir) => {
    const src = join(dir, "in.mp4");
    await writeFile(src, video);
    const sorted = [...parts].sort((a, b) => a.from - b.from);
    const args = ["-i", src];
    for (const [i, p] of sorted.entries()) {
      const f = join(dir, `p${i}.mp4`);
      await writeFile(f, p.bytes);
      args.push("-i", f);
    }
    const W = o.width - (o.width % 2);
    const H = o.height - (o.height % 2);
    const norm = `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1,fps=30,format=yuv420p`;
    const pieces: string[] = [];
    const labels: string[] = [];
    let at = 0;
    let k = 0;
    const orig = (a: number, b: number) => {
      if (b - a < 0.02) return;
      pieces.push(`[0:v]trim=${a.toFixed(3)}:${b.toFixed(3)},setpts=PTS-STARTPTS,${norm}[o${k}]`);
      labels.push(`[o${k}]`);
      k += 1;
    };
    for (const [i, p] of sorted.entries()) {
      orig(at, p.from);
      const d = Math.max(0.1, p.to - p.from);
      pieces.push(`[${i + 1}:v]setpts=PTS-STARTPTS,${norm},tpad=stop_mode=clone:stop_duration=${d.toFixed(3)},trim=0:${d.toFixed(3)},setpts=PTS-STARTPTS[s${i}]`);
      labels.push(`[s${i}]`);
      at = p.to;
    }
    orig(at, o.seconds);
    const filter = `${pieces.join(";")};${labels.join("")}concat=n=${labels.length}:v=1:a=0[v]`;
    const out = join(dir, "spliced.mp4");
    await ff([...args, "-filter_complex", filter, "-map", "[v]", "-c:v", "libx264", "-preset", "medium", "-crf", "17", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-y", out], 15 * 60_000, "The synced shots could not be put in.");
    return readFile(out);
  });
}

/** ISO 639-2 for the tracks' language tags. */
const ISO3: Record<string, string> = { en: "eng", hi: "hin", hinglish: "hin", bn: "ben", ta: "tam", te: "tel", mr: "mar", gu: "guj", kn: "kan", ml: "mal", pa: "pan", ur: "urd", es: "spa", fr: "fra", de: "deu", it: "ita", pt: "por", ru: "rus", ar: "ara", ja: "jpn", ko: "kor", zh: "zho", tr: "tur", id: "ind", vi: "vie", th: "tha", nl: "nld", pl: "pol" };

/** The finished file: the picture (copied when `copy`, as it is when no shot was re-synced), the dub's sound, the subtitles as a track. */
export async function mux(video: Buffer, audio: Buffer, o: { srt?: string | null; language: string; copy: boolean }): Promise<Buffer> {
  return inFolder(async (dir) => {
    const v = join(dir, "in.mp4");
    const a = join(dir, "dub.mp3");
    await writeFile(v, video);
    await writeFile(a, audio);
    const args = ["-i", v, "-i", a];
    const srt = o.srt?.trim() ? join(dir, "dub.srt") : null;
    if (srt) { await writeFile(srt, o.srt!); args.push("-i", srt); }
    const lang = ISO3[o.language] ?? "und";
    const out = join(dir, "dubbed.mp4");
    // As long as the picture, exactly: not -shortest, which the subtitle track (it ends at the last cue) would cut the video to.
    const seconds = (await probeFile(v)).seconds;
    await ff([...args, "-map", "0:v:0", "-map", "1:a:0", ...(srt ? ["-map", "2:s:0", "-c:s", "mov_text", `-metadata:s:s:0`, `language=${lang}`] : []),
      ...(o.copy ? ["-c:v", "copy"] : ["-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p"]),
      "-c:a", "aac", "-b:a", "192k", `-metadata:s:a:0`, `language=${lang}`, ...(seconds > 0 ? ["-t", seconds.toFixed(3)] : []), "-movflags", "+faststart", "-y", out], 10 * 60_000, "The dubbed video could not be put together.");
    return readFile(out);
  });
}

export const isAudioExt = (ext: string): boolean => AUDIO_ONLY.has(ext.toLowerCase());
