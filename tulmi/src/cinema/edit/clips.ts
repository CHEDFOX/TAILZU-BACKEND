/**
 * THE VIDEO TOOLS (ffmpeg, no model, free): a video's time, and putting back what a model made. The sound tools (sounds.ts) work on a
 * video's sound and the picture tools (pixels.ts) on its frames; this is what moves both together.
 *
 *   openVideo   anything a person gives, as the H.264 MP4 the desk works on; one of ours that already is one is kept bit for bit
 *   clipEdit    trim, remove, move, repeat, speed, reverse, fade, join
 *   stretch     from..to alone, for a model to work on: no sound, no bigger than the model needs
 *   patch       a stretch a model made again, brought to the video's own size, rate and length and put in its place; the sound untouched
 *   append      another video after (or before) this one, in this one's size and rate
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { CutError, inFolder, probe, probeFile } from "../ffmpeg.js";
import { pictureOf } from "../dub/sound.js";
import { extOf } from "../media.js";
import { AAC, even, ff, make, MINUTES, noBigger, STEREO, t3, taken, x264 } from "./ff.js";
import { partOf, type EditOp } from "./ops.js";
import { orderOf, tempo } from "./sounds.js";
import type { Work } from "./types.js";

/** The longest video played backwards: every frame has to be held to be turned round. */
export const MAX_REVERSE_SECONDS = 180;
const WHY = "That edit could not be made to the video.";
type Bytes = { bytes: Buffer; type: string };

export async function rateOf(v: Bytes): Promise<string> {
  return inFolder(async (dir) => {
    const p = join(dir, `v.${extOf(v.type)}`);
    await writeFile(p, v.bytes);
    const f = (await pictureOf(p)).fps;
    const [a, b] = f.split("/").map(Number);
    return a && b && a / b >= 5 && a / b <= 60.5 ? f : "30/1";
  });
}
const sounding = async (v: Bytes): Promise<boolean> => (await probe(v.bytes, extOf(v.type))).hasAudio;

/** `ours` is a film the bot cut itself: H.264 and AAC already, so it is not encoded again. */
export async function openVideo(v: Bytes, ours: boolean): Promise<Work> {
  if (ours) return make([v], "video/mp4", ([p]) => ["-i", p!, "-map", "0:v:0", "-map", "0:a?", "-c", "copy", "-movflags", "+faststart"], "That video could not be opened.");
  return make([v], "video/mp4", async ([p]) => ["-i", p!, "-map", "0:v:0", "-map", "0:a:0?", "-vf", "scale='min(2560,iw)':'min(2560,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1", ...x264((await probeFile(p!)).seconds), ...AAC], "That video could not be opened.");
}

/** The parts of a video that stay, one after the other, picture and sound together. */
async function keep(w: Work, parts: readonly (readonly [number, number])[]): Promise<Work> {
  const cut = parts.filter(([a, b]) => b - a > 0.05);
  if (!cut.length) throw new CutError("Nothing would be left of it.");
  const snd = await sounding(w);
  const n = cut.length;
  const f = [`[0:v]split=${n}${cut.map((_, i) => `[v${i}]`).join("")}`, ...(snd ? [`[0:a]${STEREO},asplit=${n}${cut.map((_, i) => `[a${i}]`).join("")}`] : [])];
  cut.forEach(([a, b], i) => {
    f.push(`[v${i}]trim=${t3(a)}:${t3(b)},setpts=PTS-STARTPTS[x${i}]`);
    if (snd) f.push(`[a${i}]atrim=${t3(a)}:${t3(b)},asetpts=PTS-STARTPTS,afade=t=in:d=0.01,afade=t=out:st=${t3(Math.max(0, b - a - 0.01))}:d=0.01[y${i}]`);
  });
  f.push(`${cut.map((_, i) => `[x${i}]${snd ? `[y${i}]` : ""}`).join("")}concat=n=${n}:v=1:a=${snd ? 1 : 0}[v]${snd ? "[a]" : ""}`);
  return make([w], "video/mp4", ([p]) => ["-i", p!, "-filter_complex", f.join(";"), "-map", "[v]", ...(snd ? ["-map", "[a]", ...AAC] : []), ...x264(cut.reduce((t, [a, b]) => t + b - a, 0))], WHY);
}

/** Backwards, a second at a time (each second turned round, the seconds then put in the other order), so a long video fits in memory. */
async function backwards(w: Work): Promise<Work> {
  if (w.seconds > MAX_REVERSE_SECONDS) throw new CutError(`I can play up to ${MAX_REVERSE_SECONDS / 60} minutes backwards; trim it first.`);
  const snd = await sounding(w);
  return inFolder(async (dir) => {
    const src = join(dir, "in.mp4");
    await writeFile(src, w.bytes);
    const seg = join(dir, "s%04d.mkv");
    // Cut on key frames put there once a second, without loss that would show.
    await ff(["-i", src, "-map", "0:v:0", "-c:v", "libx264", "-preset", "veryfast", "-crf", "12", "-pix_fmt", "yuv420p", "-force_key_frames", "expr:gte(t,n_forced)", "-f", "segment", "-segment_time", "1", "-reset_timestamps", "1", "-y", seg], WHY);
    const list: string[] = [];
    for (let i = 0; ; i++) {
      const p = join(dir, `s${String(i).padStart(4, "0")}.mkv`);
      if (!(await probeFile(p).catch(() => null))) break;
      const r = join(dir, `r${i}.mkv`);
      await ff(["-i", p, "-vf", "reverse,setpts=PTS-STARTPTS", "-c:v", "libx264", "-preset", "veryfast", "-crf", "12", "-y", r], WHY, MINUTES);
      list.unshift(`file '${r}'`);
    }
    const txt = join(dir, "list.txt"), out = join(dir, "out.mp4");
    await writeFile(txt, list.join("\n"));
    await ff(["-f", "concat", "-safe", "0", "-i", txt, ...(snd ? ["-i", src, "-map", "0:v:0", "-map", "1:a:0", "-af", `${STEREO},areverse`, ...AAC] : []), ...x264(w.seconds), ...noBigger("video/mp4"), "-y", out], WHY);
    return { ...w, bytes: await taken(out, "video/mp4"), seconds: (await probeFile(out)).seconds };
  });
}

/** Another video put after or before this one, fitted into this one's frame (bars where its shape is different). */
export async function append(w: Work, other: Bytes, before = false): Promise<Work> {
  const [rate, s0, s1, p1] = await Promise.all([rateOf(w), sounding(w), sounding(other), probe(other.bytes, extOf(other.type))]);
  const W = even(w.width), H = even(w.height);
  const fit = (i: number): string => `[${i}:v:0]scale=${W}:${H}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${rate},format=yuv420p,setpts=PTS-STARTPTS[v${i}]`;
  const heard = s0 || s1;
  const snd = (i: number, has: boolean, secs: number): string => (has ? `[${i}:a:0]${STEREO},apad=whole_dur=${t3(secs)},atrim=0:${t3(secs)}[a${i}]` : `anullsrc=r=48000:cl=stereo,atrim=0:${t3(secs)}[a${i}]`);
  const order = before ? [1, 0] : [0, 1];
  const g = [fit(0), fit(1), ...(heard ? [snd(0, s0, w.seconds), snd(1, s1, p1.seconds)] : []), `${order.map((i) => `[v${i}]${heard ? `[a${i}]` : ""}`).join("")}concat=n=2:v=1:a=${heard ? 1 : 0}[v]${heard ? "[a]" : ""}`].join(";");
  return make([w, other], "video/mp4", ([a, b]) => ["-i", a!, "-i", b!, "-filter_complex", g, "-map", "[v]", ...(heard ? ["-map", "[a]", ...AAC] : []), ...x264(w.seconds + p1.seconds)], "The two videos could not be joined.");
}

export async function clipEdit(op: EditOp, w: Work, file?: Bytes | null): Promise<Work> {
  const from = op.from ?? 0, to = op.to ?? w.seconds;
  const part = op.do === "speed" || op.do === "reverse" ? partOf(op, w.seconds) : null;
  if (part) {
    // Only a stretch of it: that stretch changed, between what was before and after it.
    const { from: _from, to: _to, ...whole } = op;
    let out = await clipEdit(whole, await keep(w, [[part.from, part.to]]));
    if (part.from > 0.05) out = await append(await keep(w, [[0, part.from]]), out);
    return part.to < w.seconds - 0.05 ? append(out, await keep(w, [[part.to, w.seconds]])) : out;
  }
  switch (op.do) {
    case "trim": return keep(w, [[from, to]]);
    case "remove": return keep(w, [[0, from], [to, w.seconds]]);
    case "move": case "repeat": return keep(w, orderOf(op, w.seconds));
    case "speed": {
      const [rate, snd] = await Promise.all([rateOf(w), sounding(w)]);
      return make([w], "video/mp4", ([p]) => ["-i", p!, "-filter_complex", `[0:v]setpts=PTS/${op.amount},fps=${rate}[v]${snd ? `;[0:a]${STEREO},${tempo(op.amount!)}[a]` : ""}`, "-map", "[v]", ...(snd ? ["-map", "[a]", ...AAC] : []), ...x264(w.seconds / op.amount!)], WHY);
    }
    case "reverse": return backwards(w);
    case "fade": {
      const d = Math.min(op.amount ?? 1.5, w.seconds / 2);
      const snd = await sounding(w);
      const v: string[] = [], a: string[] = [];
      if (op.pick !== "out") { v.push(`fade=t=in:d=${t3(d)}`); a.push(`afade=t=in:d=${t3(d)}`); }
      if (op.pick !== "in") { v.push(`fade=t=out:st=${t3(w.seconds - d)}:d=${t3(d)}`); a.push(`afade=t=out:st=${t3(w.seconds - d)}:d=${t3(d)}`); }
      return make([w], "video/mp4", ([p]) => ["-i", p!, "-map", "0:v:0", "-vf", v.join(","), ...(snd ? ["-map", "0:a:0", "-af", a.join(","), ...AAC] : []), ...x264(w.seconds)], WHY);
    }
    case "join": {
      if (!file) throw new CutError("Attach the video to join first.");
      return append(w, file, op.pick === "before");
    }
    default: throw new CutError(WHY);
  }
}

/** The stretch a model works on: the picture only, at most 1280 on its longer edge. */
export const stretch = (w: Work, from: number, to: number): Promise<Work> =>
  make([w], "video/mp4", ([p]) => ["-ss", t3(from), "-i", p!, "-t", t3(to - from), "-map", "0:v:0", "-an", "-vf", "scale='min(1280,iw)':'min(1280,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1", "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p", "-movflags", "+faststart"], WHY);

/** The stretch from..to replaced by what a model made of it. Its length is brought to the stretch's exactly, so the sound stays in step. */
export async function patch(w: Work, made: Bytes, from: number, to: number): Promise<Work> {
  const got = await probe(made.bytes, extOf(made.type));
  const want = to - from;
  if (!(got.seconds > 0.2)) throw new CutError("The changed part came back empty.");
  const rate = await rateOf(w);
  const W = even(w.width), H = even(w.height);
  // A little longer or shorter is played a touch faster or slower; much longer is cut, much shorter holds its last frame.
  const k = want / got.seconds;
  const pace = k > 0.8 && k < 1.25 ? k : 1;
  const parts: string[] = [];
  const names: string[] = [];
  const same = `setsar=1,fps=${rate},format=yuv420p`;
  const head = from > 0.04, tail = to < w.seconds - 0.04;
  const split = Number(head) + Number(tail);
  if (split) parts.push(`[0:v]split=${split}${head ? "[h]" : ""}${tail ? "[t]" : ""}`);
  if (head) { parts.push(`[h]trim=0:${t3(from)},setpts=PTS-STARTPTS,${same}[a]`); names.push("[a]"); }
  parts.push(`[1:v:0]scale=${W}:${H}:force_original_aspect_ratio=increase:flags=lanczos,crop=${W}:${H},setpts=(PTS-STARTPTS)*${pace.toFixed(5)},${same},tpad=stop_mode=clone:stop_duration=${t3(want)},trim=0:${t3(want)},setpts=PTS-STARTPTS[b]`);
  names.push("[b]");
  if (tail) { parts.push(`[t]trim=start=${t3(to)},setpts=PTS-STARTPTS,${same}[c]`); names.push("[c]"); }
  parts.push(`${names.join("")}concat=n=${names.length}:v=1:a=0[v]`);
  return make([w, made], "video/mp4", ([a, b]) => ["-i", a!, "-i", b!, "-filter_complex", parts.join(";"), "-map", "[v]", "-map", "0:a?", "-c:a", "copy", "-t", t3(w.seconds), ...x264(w.seconds)], "The changed part could not be put back.");
}
