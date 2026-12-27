/**
 * THE SOUND TOOLS (ffmpeg, no model, free): on a recording or a song, and on a video's own sound, which is lifted out, worked on and laid
 * back under the picture, the picture copied untouched. Between edits a sound is FLAC, so ten edits in one go lose nothing; the version
 * the person gets is MP3 at 320k (`seal`).
 *
 *   openSound    anything with sound in it, as FLAC, 48 kHz stereo
 *   soundEdit    one edit
 *   lay          another sound on top: from when, how loud, looped to fill, dipping under the voice that is already there
 *   splice       a stretch made again, put in the original's place, the joins too short to hear
 *   lengthen     silence added at the end, for the music studio to fill
 *   underVideo   a sound put under a video's picture
 */
import { CutError } from "../ffmpeg.js";
import { readLoudness } from "../cut.js";
import { inFolder, run } from "../ffmpeg.js";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { AAC, LIMIT, make, STEREO, t3 } from "./ff.js";
import { partOf, type EditOp } from "./ops.js";
import type { Work } from "./types.js";

const FLAC = ["-c:a", "flac"] as const;
const WHY = "That edit could not be made to the sound.";
type Bytes = { bytes: Buffer; type: string };

export const openSound = (b: Bytes): Promise<Work> =>
  make([b], "audio/flac", ([p]) => ["-i", p!, "-map", "0:a:0", "-af", STEREO, ...FLAC], "There is no sound in it I can work on.");

export const seal = (w: Work): Promise<Work> => make([w], "audio/mpeg", ([p]) => ["-i", p!, "-c:a", "libmp3lame", "-b:a", "320k"], "The sound could not be saved.");

export const silence = (seconds: number): Promise<Work> =>
  make([], "audio/flac", () => ["-f", "lavfi", "-t", t3(Math.max(0.1, seconds)), "-i", "anullsrc=r=48000:cl=stereo", ...FLAC], WHY);

const chain = (w: Bytes, af: string): Promise<Work> => make([w], "audio/flac", ([p]) => ["-i", p!, "-af", `${STEREO},${af}`, ...FLAC], WHY);

const TONE: Record<string, string> = {
  bass: "bass=g=7:f=110:w=0.7", treble: "treble=g=6:f=5000", warm: "bass=g=3:f=180,treble=g=-3:f=6000", bright: "treble=g=4:f=7000,equalizer=f=3000:t=q:w=1:g=2",
  phone: "highpass=f=320,lowpass=f=3300,acompressor=threshold=0.1:ratio=4", radio: "highpass=f=180,lowpass=f=5500,acompressor=threshold=0.1:ratio=6:makeup=2", underwater: "lowpass=f=420,volume=1.5",
};
const SPACE: Record<string, (a: number) => string> = {
  echo: (a) => `aecho=0.85:0.85:380|760:${(a * 0.6).toFixed(2)}|${(a * 0.36).toFixed(2)}`,
  room: (a) => `aecho=0.9:0.85:23|37|53|71:${[0.5, 0.42, 0.33, 0.25].map((x) => (x * a).toFixed(2)).join("|")}`,
  hall: (a) => `aecho=0.85:0.8:67|113|179|251|367|499:${[0.55, 0.48, 0.4, 0.32, 0.24, 0.17].map((x) => (x * a).toFixed(2)).join("|")}`,
};

/** ffmpeg's tempo filter, in steps it does well. */
export function tempo(rate: number): string {
  const out: string[] = [];
  let r = rate;
  while (r > 2) { out.push("atempo=2"); r /= 2; }
  while (r < 0.5) { out.push("atempo=0.5"); r /= 0.5; }
  return [...out, `atempo=${r.toFixed(4)}`].join(",");
}

/** The parts of a sound that stay, one after the other, each join faded over a hundredth of a second so it does not click. */
export async function keep(w: Bytes, parts: readonly (readonly [number, number])[]): Promise<Work> {
  const cut = parts.filter(([a, b]) => b - a > 0.02);
  if (!cut.length) throw new CutError("Nothing would be left of it.");
  const f = cut.map(([a, b], i) => `[s${i}]atrim=${t3(a)}:${t3(b)},asetpts=PTS-STARTPTS,afade=t=in:d=0.01,afade=t=out:st=${t3(Math.max(0, b - a - 0.01))}:d=0.01[p${i}]`);
  return make([w], "audio/flac", ([p]) => ["-i", p!, "-filter_complex",
    `[0:a]${STEREO},asplit=${cut.length}${cut.map((_, i) => `[s${i}]`).join("")};${f.join(";")};${cut.map((_, i) => `[p${i}]`).join("")}concat=n=${cut.length}:v=0:a=1[a]`, "-map", "[a]", ...FLAC], WHY);
}

/** The stretches of a file in the order they are heard once a part of it is moved, or said twice. */
export function orderOf(op: EditOp, seconds: number): [number, number][] {
  const x = op.from ?? 0, y = Math.min(op.to ?? seconds, seconds), end = seconds;
  if (op.do === "repeat") return [[0, y], [x, end]];
  const t = Math.min(op.amount ?? 0, end);
  return t <= x ? [[0, t], [x, y], [t, x], [y, end]] : [[0, x], [y, t], [x, y], [t, end]];
}

async function evened(w: Bytes): Promise<Work> {
  const target = "loudnorm=I=-14:TP=-1.5:LRA=11";
  const heard = await inFolder(async (dir) => {
    const p = join(dir, "in.flac");
    await writeFile(p, w.bytes);
    return run("ffmpeg", ["-nostdin", "-hide_banner", "-protocol_whitelist", "file", "-i", p, "-af", `${target}:print_format=json`, "-f", "null", "-"], 300_000);
  });
  const l = heard.code === 0 ? readLoudness(heard.stderr) : null;
  if (!l) throw new CutError("There is nothing loud enough in it to even out.");
  return chain(w, `${target}:linear=true:measured_I=${l.input_i}:measured_TP=${l.input_tp}:measured_LRA=${l.input_lra}:measured_thresh=${l.input_thresh}:offset=${l.target_offset},aresample=48000`);
}

/** One edit of a sound. Its length is right in what comes back. */
export async function soundEdit(op: EditOp, w: Work, file?: Bytes | null): Promise<Work> {
  const from = op.from ?? 0, to = op.to ?? w.seconds;
  const part = ["speed", "reverse", "clean", "tone", "space", "pitch"].includes(op.do) ? partOf(op, w.seconds) : null;
  if (part) {
    const { from: _from, to: _to, ...whole } = op;
    // What keeps its length is laid in where it was; what does not goes between what was before and after it.
    if (op.do !== "speed" && op.do !== "reverse") return splice(w, await soundEdit(whole, w), part.from, part.to);
    let out = await soundEdit(whole, await keep(w, [[part.from, part.to]]));
    if (part.from > 0.05) out = await joined(await keep(w, [[0, part.from]]), out);
    return part.to < w.seconds - 0.05 ? joined(out, await keep(w, [[part.to, w.seconds]])) : out;
  }
  switch (op.do) {
    case "trim": return keep(w, [[from, to]]);
    case "remove": return keep(w, [[0, from], [to, w.seconds]]);
    case "move": case "repeat": return keep(w, orderOf(op, w.seconds));
    case "speed": return chain(w, tempo(op.amount!));
    case "reverse": return chain(w, "areverse");
    case "fade": {
      const d = Math.min(op.amount ?? 1.5, w.seconds / 2);
      const a = op.pick !== "out" ? [`afade=t=in:d=${t3(d)}`] : [];
      const b = op.pick !== "in" ? [`afade=t=out:st=${t3(w.seconds - d)}:d=${t3(d)}`] : [];
      return chain(w, [...a, ...b].join(","));
    }
    case "volume": {
      const part = op.from !== undefined || op.to !== undefined ? `:enable='between(t,${t3(from)},${t3(to)})'` : "";
      return chain(w, `volume=${op.amount}${part}${op.amount! > 1 ? `,${LIMIT}` : ""}`);
    }
    case "loud": return evened(w);
    case "clean": return chain(w, "highpass=f=60,afftdn=nr=14:nf=-32:tn=1");
    case "tone": return chain(w, `${TONE[op.pick!]!},${LIMIT}`);
    case "space": return chain(w, `${SPACE[op.pick!]!(op.amount ?? 0.5)},${LIMIT}`);
    case "pitch": return chain(w, `rubberband=pitch=${(2 ** (op.amount! / 12)).toFixed(5)}:pitchq=quality,${LIMIT}`);
    case "join": {
      if (!file) throw new CutError("Attach the sound to join first.");
      const [a, b] = op.pick === "before" ? [file, w] : [w, file];
      return joined(a, b);
    }
    default: throw new CutError(WHY);
  }
}

export const joined = (a: Bytes, b: Bytes): Promise<Work> => make([a, b], "audio/flac", ([x, y]) => ["-i", x!, "-i", y!, "-filter_complex",
  `[0:a:0]${STEREO}[a];[1:a:0]${STEREO}[b];[a][b]acrossfade=d=0.03[o]`, "-map", "[o]", ...FLAC], WHY);

export interface Laid { from: number; to?: number; volume: number; loop?: boolean; duck?: boolean }

/** A sound laid over another, which keeps its own length. */
export async function lay(base: Work, over: Bytes, o: Laid): Promise<Work> {
  const room = Math.max(0.1, (o.to ?? base.seconds) - o.from);
  const over0 = `[1:a:0]${STEREO},atrim=0:${t3(room)},asetpts=PTS-STARTPTS${o.loop ? `,afade=t=in:d=${t3(Math.min(0.4, room / 4))},afade=t=out:st=${t3(Math.max(0, room - Math.min(1.5, room / 3)))}:d=${t3(Math.min(1.5, room / 3))}` : ""},volume=${o.volume},adelay=${Math.round(o.from * 1000)}:all=1`;
  const g = o.duck
    ? `[0:a]${STEREO},asplit[b0][key];${over0}[m];[m][key]sidechaincompress=threshold=0.03:ratio=6:attack=40:release=500[l];[b0][l]amix=inputs=2:normalize=0:duration=first,${LIMIT}[o]`
    : `[0:a]${STEREO}[b0];${over0}[l];[b0][l]amix=inputs=2:normalize=0:duration=first,${LIMIT}[o]`;
  return make([base, over], "audio/flac", ([a, b]) => ["-i", a!, ...(o.loop ? ["-stream_loop", "-1"] : []), "-i", b!, "-filter_complex", g, "-map", "[o]", "-t", t3(base.seconds), ...FLAC], WHY);
}

/** `made` is the whole sound with only from..to made again: only that stretch is taken from it, so the rest is the original's own. */
export async function splice(original: Work, made: Bytes, from: number, to: number): Promise<Work> {
  const soft = Math.min(0.08, (to - from) / 4);
  const up = from > 0.01 ? `min(1,max(0,(t-${t3(from)})/${t3(soft)}))` : "1";
  const down = to < original.seconds - 0.01 ? `min(1,max(0,(${t3(to)}-t)/${t3(soft)}))` : "1";
  const gain = `(${up})*(${down})`;
  return make([original, made], "audio/flac", ([a, b]) => ["-i", a!, "-i", b!, "-filter_complex",
    `[0:a]${STEREO},volume='1-${gain}':eval=frame[x];[1:a:0]${STEREO},apad,volume='${gain}':eval=frame[y];[x][y]amix=inputs=2:normalize=0:duration=first,${LIMIT}[o]`, "-map", "[o]", ...FLAC], WHY);
}

export const lengthen = (w: Bytes, to: number): Promise<Work> => make([w], "audio/flac", ([p]) => ["-i", p!, "-af", `${STEREO},apad=whole_dur=${t3(to)}`, "-t", t3(to), ...FLAC], WHY);

/** A sound under a video's picture: the picture copied, the sound cut or padded to its length. Null takes the sound away. */
export async function underVideo(video: Work, sound: Bytes | null): Promise<Work> {
  if (!sound) return make([video], "video/mp4", ([v]) => ["-i", v!, "-map", "0:v:0", "-c:v", "copy", "-an", "-movflags", "+faststart"], WHY);
  return make([video, sound], "video/mp4", ([v, a]) => ["-i", v!, "-i", a!, "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-af", `apad=whole_dur=${t3(video.seconds)}`, "-t", t3(video.seconds), ...AAC, "-movflags", "+faststart"], WHY);
}
