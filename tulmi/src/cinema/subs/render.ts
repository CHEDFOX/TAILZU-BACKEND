/**
 * THE SUBTITLES PUT WITH THE VIDEO: ffmpeg on the server, the same way the dubbing studio and the cinema cut (../ffmpeg.ts: a folder of
 * the job's own, only local files, `-nostdin`, a time limit).
 *
 *   picture(bytes, ext)          the picture's shape as it is shown (a phone video's rotation applied) and its frame rate
 *   withTracks(video, ext, t)    the video with the subtitles as tracks a player turns on and off: the picture and the sound COPIED,
 *                                bit for bit, nothing re-encoded. MP4 (mov_text, what phones, QuickTime and editors read); when the
 *                                picture or sound cannot go in an MP4, Matroska (SubRip tracks) instead
 *   burnIn(video, ext, ass)      the subtitles drawn into the picture (libass, from cues.ts assOf), for where a track is never shown:
 *                                the picture re-encoded at high quality (x264 CRF 17) at its own size, frame rate, timing and colour, the
 *                                sound copied
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { COMMON, CutError, inFolder, probeFile, run } from "../ffmpeg.js";
import { ISO3, pictureOf } from "../dub/sound.js";

const safeExt = (ext: string): string => ext.replace(/[^a-z0-9]/gi, "").slice(0, 5).toLowerCase() || "mp4";

async function ff(args: string[], timeoutMs: number, why: string): Promise<void> {
  const r = await run("ffmpeg", [...COMMON, ...args], timeoutMs);
  if (r.code !== 0) throw new CutError(why);
}

/** The picture as it is shown: its width and height after any rotation, and its frame rate. */
export async function picture(bytes: Buffer, ext: string): Promise<{ width: number; height: number; fps: number }> {
  return inFolder(async (dir) => {
    const p = join(dir, `in.${safeExt(ext)}`);
    await writeFile(p, bytes);
    const pic = await pictureOf(p);
    const [a, b] = pic.fps.split("/").map(Number);
    const fps = a && b ? a / b : 0;
    return { width: pic.width, height: pic.height, fps: fps > 0 && fps < 240 ? fps : 0 };
  });
}

export interface Track { srt: string; language: string; title: string }

/** The video with each subtitle file as a track of its own, the first on by default. Picture and sound are copied, not re-encoded. */
export async function withTracks(video: Buffer, ext: string, tracks: readonly Track[]): Promise<{ bytes: Buffer; ext: "mp4" | "mkv" }> {
  return inFolder(async (dir) => {
    const v = join(dir, `in.${safeExt(ext)}`);
    await writeFile(v, video);
    const args = ["-i", v];
    for (const [i, t] of tracks.entries()) {
      const p = join(dir, `t${i}.srt`);
      await writeFile(p, t.srt);
      args.push("-sub_charenc", "UTF-8", "-i", p);
    }
    const maps = ["-map", "0:v:0", "-map", "0:a?"];
    const meta: string[] = [];
    for (const [i, t] of tracks.entries()) {
      maps.push("-map", `${i + 1}:s:0`);
      meta.push(`-metadata:s:s:${i}`, `language=${ISO3[t.language] ?? "und"}`, `-metadata:s:s:${i}`, `title=${t.title.replace(/[^\p{L}\p{N} ()-]/gu, "").slice(0, 40)}`,
        `-disposition:s:${i}`, i === 0 ? "default" : "0");
    }
    const seconds = (await probeFile(v)).seconds;
    const length = seconds > 0 ? ["-t", seconds.toFixed(3)] : [];
    const mp4 = join(dir, "subtitled.mp4");
    try {
      await ff([...args, ...maps, "-c:v", "copy", "-c:a", "copy", "-c:s", "mov_text", ...meta, "-map_metadata", "0", ...length, "-movflags", "+faststart", "-y", mp4],
        10 * 60_000, "The subtitles could not be added to the video.");
      return { bytes: await readFile(mp4), ext: "mp4" as const };
    } catch {
      const mkv = join(dir, "subtitled.mkv");
      await ff([...args, ...maps, "-c:v", "copy", "-c:a", "copy", "-c:s", "srt", ...meta, "-map_metadata", "0", ...length, "-y", mkv],
        10 * 60_000, "The subtitles could not be added to the video.");
      return { bytes: await readFile(mkv), ext: "mkv" as const };
    }
  });
}

/** The subtitles drawn into the picture: same size, frame rate, timing and colour; high quality; the sound copied (AAC when it can't be). */
export async function burnIn(video: Buffer, ext: string, ass: string): Promise<Buffer> {
  return inFolder(async (dir) => {
    const v = join(dir, `in.${safeExt(ext)}`);
    const a = join(dir, "subs.ass");
    await writeFile(v, video);
    await writeFile(a, ass);
    const pic = await pictureOf(v);
    const seconds = (await probeFile(v)).seconds;
    const pix = pic.pixFmt === "yuvj420p" ? "yuvj420p" : "yuv420p";
    const out = join(dir, "burned.mp4");
    const base = ["-i", v, "-map", "0:v:0", "-map", "0:a?", "-vf", `ass=${a}`, "-c:v", "libx264", "-preset", "medium", "-crf", "17", "-pix_fmt", pix,
      "-fps_mode", "passthrough", ...pic.colour, "-map_metadata", "0", ...(seconds > 0 ? ["-t", seconds.toFixed(3)] : []), "-movflags", "+faststart"];
    const limit = 2 * 60_000 + Math.ceil(seconds * 4) * 1000;
    try {
      await ff([...base, "-c:a", "copy", "-y", out], limit, "The subtitles could not be drawn into the video.");
    } catch {
      await ff([...base, "-c:a", "aac", "-b:a", "256k", "-y", out], limit, "The subtitles could not be drawn into the video.");
    }
    return readFile(out);
  });
}
