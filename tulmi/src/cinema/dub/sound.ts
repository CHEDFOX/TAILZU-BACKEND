/**
 * THE DUBBING STUDIO'S EDIT SUITE: ffmpeg on the server, the same way the cinema cuts films (../ffmpeg.ts: a folder of the job's own, only
 * local files, `-nostdin`, a time limit). The person's upload is read by ffprobe before anything else touches it.
 *
 * THE CLIP IS NOT CHANGED. Nothing here moves, cuts, scales, re-times or re-colours the person's picture, or touches its music, effects
 * or room sound. The only things that differ in the finished file are the voices (only where somebody speaks) and, where a shot was
 * lip-synced, the mouth: a box around it, taken from the synced shot and laid over the original frames with a soft edge.
 *
 *   source(bytes, ext)        what the upload is (probe), refused when it is not a sound or a video we read
 *   soundOf(bytes, ext)       its sound as the studio's working copy (MP3 44.1 kHz stereo): for the separator and the recogniser only
 *   forEars(mp3)              the same, small (mono 16 kHz), for the recogniser
 *   pcm(bytes, ext, rate)     a sound decoded to numbers (mono float), for the measurements in signal.ts
 *   spans(mp3, spans)         stretches of a sound joined end to end: a take's reference voice, a shot's dubbed voice
 *   pieces(mp3, spans)        each stretch on its own, small: each original line, for the dubbing director to listen to
 *   tidy(mp3, tempo)          a take with its silence trimmed at both ends, sped up or slowed by `tempo` without changing its pitch
 *   shape(mp3, gain, eq)      a take at its line's original level and with its speaker's recorded colour
 *   track(placed, seconds)    every take at its place, as one voice track the length of the original
 *   mixDown(o)                the finished sound: the ORIGINAL sound, untouched, everywhere the original voices are not; under them, the
 *                             separated music and effects, lined up and level-matched, crossfaded in and out; the new voices on top at
 *                             their lines' own levels. No loudness change, no compression: a limiter only stops an overload.
 *   cuts(video)               where the picture cuts, for the shots
 *   stills(video, times)      a frame at each time, for the spotter
 *   clipOf(video, from, to)   a stretch of picture, for the lip-sync model
 *   analyse(clip, synced)     the synced shot against the clip it was made from (signal.ts readSync): offset, mouth box, what else changed
 *   likeness(a, b)            how alike two videos look (SSIM): the finished picture against the original, the last check
 *   finish(o)                 the finished file. No synced shot: the original picture stream copied as it is, bit for bit. Synced shots:
 *                             the original frames, at their own size, rate, timing and colour, each mouth box laid over its shot's frames
 *                             only, encoded near-losslessly; the new sound; the subtitles as a track.
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { COMMON, CutError, inFolder, probeFile, run, type Probe } from "../ffmpeg.js";
import { CARVE_GAIN } from "./script.js";
import { maskPcm, readSync, type SyncRead } from "./signal.js";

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

/** A sound decoded to mono float samples at `rate`. */
export async function pcm(bytes: Buffer, ext: string, rate = 16000): Promise<Float32Array> {
  return inFolder(async (dir) => {
    const src = join(dir, `in.${ext.replace(/[^a-z0-9]/gi, "").slice(0, 5) || "bin"}`);
    await writeFile(src, bytes);
    const r = await run("ffmpeg", [...COMMON, "-i", src, "-vn", "-ac", "1", "-ar", String(rate), "-f", "f32le", "pipe:1"], 5 * 60_000);
    if (r.code !== 0) throw new CutError("The sound could not be read.");
    const b = r.stdout;
    const out = new Float32Array(Math.floor(b.length / 4));
    for (let i = 0; i < out.length; i++) out[i] = b.readFloatLE(i * 4);
    return out;
  });
}

/** Each stretch on its own, small (mono 16 kHz): what the dubbing director listens to. Cut twenty at a time. */
export async function pieces(mp3: Buffer, list: readonly { from: number; to: number }[]): Promise<Buffer[]> {
  if (list.length === 0) return [];
  return inFolder(async (dir) => {
    const src = join(dir, "in.mp3");
    await writeFile(src, mp3);
    const out: Buffer[] = [];
    for (let i = 0; i < list.length; i += 20) {
      const part = list.slice(i, i + 20);
      const args = ["-i", src];
      for (const [k, s] of part.entries()) {
        args.push("-map", "0:a:0", "-ss", Math.max(0, s.from).toFixed(3), "-to", s.to.toFixed(3), "-ac", "1", "-ar", "16000", "-c:a", "libmp3lame", "-b:a", "48k", "-y", join(dir, `p${i + k}.mp3`));
      }
      await ff(args, 2 * 60_000, "The lines could not be cut out.");
      for (const k of part.keys()) out.push(await readFile(join(dir, `p${i + k}.mp3`)).catch(() => Buffer.alloc(0)));
    }
    return out;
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

/** A take at a level (dB) and with a colour (signal.ts eqFilter, "" for none). */
export async function shape(mp3: Buffer, gain: number, eq: string): Promise<Buffer> {
  const af = [eq, Math.abs(gain) >= 0.1 ? `volume=${gain.toFixed(2)}dB` : ""].filter(Boolean).join(",");
  if (!af) return mp3;
  return inFolder(async (dir) => {
    const src = join(dir, "in.mp3");
    const out = join(dir, "shaped.mp3");
    await writeFile(src, mp3);
    await ff(["-i", src, "-af", af, "-ac", "1", "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "192k", "-y", out], 60_000, "A take could not be shaped.");
    return readFile(out);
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

/** Floats as the raw file ffmpeg reads with `-f f32le`. */
const f32 = (x: Float32Array): Buffer => {
  const b = Buffer.alloc(x.length * 4);
  for (let i = 0; i < x.length; i++) b.writeFloatLE(x[i]!, i * 4);
  return b;
};
const MASK_RATE = 8000;

/**
 * A stereo sound multiplied by a gain signal, sample by sample, exactly. ffmpeg's `amultiply` is only exact on mono (on stereo it smears
 * the channels: measured at -11 dB of error), so each channel is multiplied on its own and joined back.
 */
const gate = (inp: string, gain: string, out: string): string[] => [
  `${inp}aresample=48000,aformat=sample_fmts=flt:channel_layouts=stereo,channelsplit=channel_layout=stereo[${out}l][${out}r]`,
  `[${out}l]aformat=channel_layouts=mono[${out}lm]`, `[${out}r]aformat=channel_layouts=mono[${out}rm]`,
  `${gain}aresample=48000,aformat=sample_fmts=flt:channel_layouts=mono,asplit=2[${out}k1][${out}k2]`,
  `[${out}lm][${out}k1]amultiply[${out}gl]`, `[${out}rm][${out}k2]amultiply[${out}gr]`,
  `[${out}gl][${out}gr]join=inputs=2:channel_layout=stereo,aformat=sample_fmts=fltp[${out}]`,
];

/**
 * The finished sound, kept losslessly (FLAC) for the video and as an MP3 for the person. The original is read straight from the upload.
 * `speech` is where the original voices are replaced; outside it the original plays exactly as it was. Inside it, with stems: the music
 * and effects the separator lifted out, shifted by `match.lag` and set to `match.gain` so they continue the original seamlessly; without
 * stems: the original itself, pulled down to CARVE_GAIN. The crossfade between the two is a signal (signal.ts maskPcm), so it is smooth
 * however many lines there are.
 */
export async function mixDown(o: {
  voice: Buffer; original: Buffer; originalExt: string; bed?: readonly Buffer[]; match?: { lag: number; gain: number };
  speech: readonly { from: number; to: number }[]; seconds: number;
}): Promise<{ master: Buffer; mp3: Buffer }> {
  return inFolder(async (dir) => {
    const seconds = Math.max(0.5, o.seconds);
    const v = join(dir, "voice.mp3");
    const src = join(dir, `orig.${o.originalExt.replace(/[^a-z0-9]/gi, "").slice(0, 5) || "bin"}`);
    await writeFile(v, o.voice);
    await writeFile(src, o.original);
    // A second longer than the clip: the gain must never be what ends the sound (the original's own length does).
    const m = maskPcm(o.speech, seconds + 1, MASK_RATE);
    const stems = !!o.bed?.length;
    const keep = new Float32Array(m.length);
    for (let i = 0; i < m.length; i++) keep[i] = stems ? 1 - m[i]! : 1 - (1 - CARVE_GAIN) * m[i]!;
    await writeFile(join(dir, "keep.f32"), f32(keep));
    const args = ["-i", v, "-i", src, "-f", "f32le", "-ar", String(MASK_RATE), "-ac", "1", "-i", join(dir, "keep.f32")];
    const fmt = "aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo";
    const parts = [
      `[0:a]${fmt}[vo]`,
      ...gate("[1:a:0]", "[2:a]", "os"),
    ];
    let inputs = "[os][vo]";
    let n = 2;
    if (stems) {
      await writeFile(join(dir, "take.f32"), f32(m));
      args.push("-f", "f32le", "-ar", String(MASK_RATE), "-ac", "1", "-i", join(dir, "take.f32"));
      const first = 4;
      for (const [i, b] of o.bed!.entries()) {
        const p = join(dir, `bed${i}.mp3`);
        await writeFile(p, b);
        args.push("-i", p);
        parts.push(`[${first + i}:a]${fmt}[b${i}]`);
      }
      const lag = o.match?.lag ?? 0;
      const shift = lag > 0.0005 ? `,atrim=start=${lag.toFixed(4)},asetpts=PTS-STARTPTS` : lag < -0.0005 ? `,adelay=${Math.round(-lag * 1000)}:all=1` : "";
      const gain = o.match?.gain ? `,volume=${o.match.gain.toFixed(2)}dB` : "";
      const mixed = o.bed!.length > 1 ? `${o.bed!.map((_, i) => `[b${i}]`).join("")}amix=inputs=${o.bed!.length}:normalize=0:duration=longest` : "[b0]anull";
      parts.push(`${mixed}${shift}${gain}[bed]`, ...gate("[bed]", "[3:a]", "bs"));
      inputs = "[os][bs][vo]";
      n = 3;
    }
    parts.push(`${inputs}amix=inputs=${n}:normalize=0:duration=first,alimiter=limit=0.98:level=disabled:attack=3:release=60:latency=1,asplit=2[m1][m2]`);
    const master = join(dir, "dub.flac");
    const mp3 = join(dir, "dub.mp3");
    await ff([...args, "-filter_complex", parts.join(";"), "-map", "[m1]", "-c:a", "flac", "-y", master, "-map", "[m2]", "-c:a", "libmp3lame", "-b:a", "320k", "-y", mp3], 8 * 60_000, "The dub could not be mixed.");
    return { master: await readFile(master), mp3: await readFile(mp3) };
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

/** What the picture is: its size as shown (rotation applied), its frame rate, pixel format and colour tags. */
export interface Picture { width: number; height: number; fps: string; pixFmt: string; colour: string[] }

export async function pictureOf(path: string): Promise<Picture> {
  const r = await run("ffprobe", ["-v", "error", "-protocol_whitelist", "file", "-select_streams", "v:0", "-print_format", "json", "-show_streams", path], 30_000);
  if (r.code !== 0) throw new CutError("The picture could not be read.");
  const st = ((JSON.parse(r.stdout.toString("utf8") || "{}") as { streams?: Record<string, unknown>[] }).streams ?? [])[0] ?? {};
  const rot = Number((st.tags as Record<string, string> | undefined)?.rotate ?? ((st.side_data_list as { rotation?: number }[] | undefined) ?? []).find((d) => d.rotation !== undefined)?.rotation ?? 0);
  const turned = Math.abs(rot) % 180 === 90;
  const w = Number(st.width) || 0;
  const h = Number(st.height) || 0;
  const fps = /^\d+\/\d+$/.test(String(st.r_frame_rate)) && String(st.r_frame_rate) !== "0/0" ? String(st.r_frame_rate) : "30/1";
  const colour: string[] = [];
  for (const [k, flag] of [["color_primaries", "-color_primaries"], ["color_transfer", "-color_trc"], ["color_space", "-colorspace"], ["color_range", "-color_range"]] as const) {
    const val = String(st[k] ?? "");
    if (val && val !== "unknown" && /^[a-z0-9_-]+$/i.test(val)) colour.push(flag, val);
  }
  return { width: turned ? h : w, height: turned ? w : h, fps, pixFmt: String(st.pix_fmt ?? ""), colour };
}

const ANALYSE_W = 240;

/**
 * The lip-synced shot against the clip it was made from, both as small grey frames at the clip's own rate (signal.ts readSync). Null
 * when the synced shot came back in another shape (its picture was reframed: never used).
 */
export async function analyse(clip: Buffer, synced: Buffer): Promise<SyncRead | null> {
  return inFolder(async (dir) => {
    const a = join(dir, "clip.mp4");
    const b = join(dir, "synced.mp4");
    await writeFile(a, clip);
    await writeFile(b, synced);
    const [pa, pb] = await Promise.all([pictureOf(a), pictureOf(b)]);
    if (!pa.width || !pb.width || Math.abs(pa.width / pa.height - pb.width / pb.height) > 0.02) return null;
    const w = ANALYSE_W;
    const h = Math.max(2, Math.round((w * pa.height) / pa.width / 2) * 2);
    const grey = async (path: string): Promise<Uint8Array[]> => {
      const r = await run("ffmpeg", [...COMMON, "-i", path, "-an", "-vf", `fps=${pa.fps},scale=${w}:${h}:flags=area,format=gray`, "-f", "rawvideo", "pipe:1"], 3 * 60_000);
      if (r.code !== 0) throw new CutError("The synced shot could not be read.");
      const frames: Uint8Array[] = [];
      for (let i = 0; i + w * h <= r.stdout.length; i += w * h) frames.push(new Uint8Array(r.stdout.subarray(i, i + w * h)));
      return frames;
    };
    const [fa, fb] = await Promise.all([grey(a), grey(b)]);
    return readSync(fa, fb, w, h);
  });
}

/** ISO 639-2 for the tracks' language tags. */
export const ISO3: Record<string, string> = { en: "eng", hi: "hin", hinglish: "hin", bn: "ben", ta: "tam", te: "tel", mr: "mar", gu: "guj", kn: "kan", ml: "mal", pa: "pan", ur: "urd", es: "spa", fr: "fra", de: "deu", it: "ita", pt: "por", ru: "rus", ar: "ara", ja: "jpn", ko: "kor", zh: "zho", tr: "tur", id: "ind", vi: "vie", th: "tha", nl: "nld", pl: "pol", or: "ori", ne: "nep", sv: "swe", uk: "ukr", fa: "fas", sw: "swa", fil: "fil" };

/** A mouth laid back over the clip: the stretch of the original it covers, the synced shot, its frame offset and its box (fractions). */
export interface Mouth { from: number; to: number; bytes: Buffer; offset: number; box: { x: number; y: number; w: number; h: number } }

const even = (n: number): number => Math.max(2, Math.round(n / 2) * 2);

/**
 * The finished file. Without mouths, the original picture stream is copied untouched. With them, the original's own frames (same size,
 * same rate and timestamps, same colour tags) with each mouth box from its synced shot laid over that shot's frames only, its edge
 * feathered so no seam shows, encoded near-losslessly (CRF 12). The sound is the master mix; the subtitles a track; the picture runs
 * exactly as long as it did.
 */
export async function finish(video: Buffer, audio: Buffer, o: { srt?: string | null; language: string; mouths: readonly Mouth[] }): Promise<Buffer> {
  return inFolder(async (dir) => {
    const v = join(dir, "in.mp4");
    const a = join(dir, "dub.flac");
    await writeFile(v, video);
    await writeFile(a, audio);
    const seconds = (await probeFile(v)).seconds;
    const args = ["-i", v, "-i", a];
    const lang = ISO3[o.language] ?? "und";
    let video_: string[] = ["-map", "0:v:0", "-c:v", "copy"];
    if (o.mouths.length > 0) {
      const pic = await pictureOf(v);
      const W = pic.width;
      const H = pic.height;
      const parts: string[] = [];
      let base = "[0:v]";
      for (const [i, m] of o.mouths.entries()) {
        const p = join(dir, `m${i}.mp4`);
        await writeFile(p, m.bytes);
        args.push("-i", p);
        const bx = Math.min(W - 2, even(m.box.x * W));
        const by = Math.min(H - 2, even(m.box.y * H));
        const bw = Math.min(W - bx, even(m.box.w * W));
        const bh = Math.min(H - by, even(m.box.h * H));
        const feather = Math.max(4, Math.round(Math.min(bw, bh) * 0.15));
        const align = m.offset > 0 ? `,trim=start_frame=${m.offset}` : m.offset < 0 ? `,tpad=start=${-m.offset}:start_mode=clone` : "";
        parts.push(`[${i + 2}:v]fps=${pic.fps}${align},setpts=PTS-STARTPTS,scale=${W}:${H}:flags=lanczos,setsar=1,crop=${bw}:${bh}:${bx}:${by},format=yuva420p,` +
          `geq=lum='lum(X,Y)':cb='cb(X,Y)':cr='cr(X,Y)':a='255*clip(min(min(X,W-1-X),min(Y,H-1-Y))/${feather},0,1)',setpts=PTS+${m.from.toFixed(4)}/TB[mo${i}]`);
        parts.push(`${base}[mo${i}]overlay=x=${bx}:y=${by}:eof_action=pass:repeatlast=0:enable='between(t,${m.from.toFixed(4)},${m.to.toFixed(4)})'[v${i}]`);
        base = `[v${i}]`;
      }
      const pix = pic.pixFmt === "yuv420p" || pic.pixFmt === "yuvj420p" ? pic.pixFmt : "yuv420p";
      video_ = ["-filter_complex", parts.join(";"), "-map", base, "-c:v", "libx264", "-preset", "medium", "-crf", "12", "-pix_fmt", pix, "-fps_mode", "passthrough", ...pic.colour];
    }
    const srt = o.srt?.trim() ? join(dir, "dub.srt") : null;
    if (srt) { await writeFile(srt, o.srt!); args.push("-i", srt); }
    const srtIn = 2 + o.mouths.length;
    const out = join(dir, "dubbed.mp4");
    await ff([...args, ...video_, "-map", "1:a:0", ...(srt ? ["-map", `${srtIn}:s:0`, "-c:s", "mov_text", "-metadata:s:s:0", `language=${lang}`] : []),
      "-c:a", "aac", "-b:a", "256k", "-metadata:s:a:0", `language=${lang}`, "-map_metadata", "0",
      ...(seconds > 0 ? ["-t", seconds.toFixed(3)] : []), "-movflags", "+faststart", "-y", out], 20 * 60_000, "The dubbed video could not be put together.");
    return readFile(out);
  });
}

export const isAudioExt = (ext: string): boolean => AUDIO_ONLY.has(ext.toLowerCase());
