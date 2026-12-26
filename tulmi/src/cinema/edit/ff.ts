/** ffmpeg for the edit desk: files in a folder of the job's own, one command, the result read back (../ffmpeg.ts has the rules). */
import { readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { COMMON, CutError, inFolder, probeFile, run } from "../ffmpeg.js";
import { pictureOf } from "../dub/sound.js";
import { extOf } from "../media.js";
import type { Work } from "./types.js";

export const MINUTES = 60_000;

export async function ff(args: string[], why: string, timeoutMs = 15 * MINUTES): Promise<string> {
  const r = await run("ffmpeg", [...COMMON, ...args], timeoutMs);
  if (r.code !== 0) throw new CutError(why);
  return r.stderr;
}

export type FileType = "image/png" | "video/mp4" | "audio/flac" | "audio/mpeg";

/** The biggest file the desk keeps: the file store has a minute to take it. */
export const MAX_FILE = 300 * 1024 * 1024;
export const MAX_SOUND_SECONDS = 30 * 60;
/**
 * A sound between two edits is only held here, so the longest one always has room, and a minute more: it is 48 kHz stereo in 24 bits
 * (sounds.ts), and FLAC never makes that bigger.
 */
const MAX_FLAC = (MAX_SOUND_SECONDS + 60) * 48_000 * 2 * 3;
const mostOf = (type: FileType): number => (type === "audio/flac" ? MAX_FLAC : MAX_FILE);
/** Before an output: ffmpeg stops just past the most we take, instead of filling the disk with what `taken` will refuse. */
export const noBigger = (type: FileType): string[] => ["-fs", String(mostOf(type))];

/** What was made, read back unless it is too big. */
export async function taken(path: string, type: FileType): Promise<Buffer> {
  if ((await stat(path)).size > mostOf(type)) {
    throw new CutError(type === "audio/flac" ? `That comes to more than the ${MAX_SOUND_SECONDS / 60} minutes of sound I can edit. Make it shorter first.`
      : `That comes to more than ${MAX_FILE / 1024 / 1024} MB, which is more than I can hold. Make it shorter first.`);
  }
  return readFile(path);
}

/**
 * One command: each input written to its own file, `args` given their paths and the folder (for a filter's side file), the output read
 * back and measured.
 */
export async function make(inputs: readonly { bytes: Buffer; type: string }[], out: FileType, args: (paths: string[], dir: string) => Promise<string[]> | string[], why: string, timeoutMs?: number): Promise<Work> {
  return inFolder(async (dir) => {
    const paths: string[] = [];
    for (const [i, x] of inputs.entries()) {
      const p = join(dir, `in${i}.${extOf(x.type)}`);
      await writeFile(p, x.bytes);
      paths.push(p);
    }
    const to = join(dir, `out.${extOf(out)}`);
    await ff([...(await args(paths, dir)), ...noBigger(out), "-y", to], why, timeoutMs);
    return { bytes: await taken(to, out), type: out, ...(await sizeOf(to, out)) };
  });
}

async function sizeOf(path: string, type: string): Promise<Pick<Work, "seconds" | "width" | "height">> {
  const p = await probeFile(path);
  if (type.startsWith("image/")) return { seconds: 0, width: p.width, height: p.height };
  if (type.startsWith("audio/")) return { seconds: p.seconds, width: 0, height: 0 };
  const pic = await pictureOf(path);
  return { seconds: p.seconds, width: pic.width, height: pic.height };
}

/** The length and size of some bytes. */
export const measure = (bytes: Buffer, type: string): Promise<Pick<Work, "seconds" | "width" | "height">> =>
  inFolder(async (dir) => {
    const p = join(dir, `m.${extOf(type)}`);
    await writeFile(p, bytes);
    return sizeOf(p, type);
  });

/** Even sizes: H.264 has no odd ones. */
export const even = (n: number): number => Math.max(2, Math.round(n / 2) * 2);
/** H.264 at a quality nobody sees, and no faster than what fits a video this long into MAX_FILE with its sound, or than any phone plays (level 4.1). */
export const x264 = (seconds: number): string[] => {
  const kbit = Math.round(Math.min(50_000, Math.max(1000, (MAX_FILE * 8 * 0.93) / 1000 / Math.max(1, seconds) - 256)));
  return ["-c:v", "libx264", "-preset", "fast", "-crf", "16", "-maxrate", `${kbit}k`, "-bufsize", `${Math.min(60_000, kbit * 2)}k`, "-pix_fmt", "yuv420p", "-movflags", "+faststart"];
};
export const AAC = ["-c:a", "aac", "-b:a", "256k"] as const;
export const STEREO = "aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo";
/** Holds the peaks under full scale after anything that can raise them. */
export const LIMIT = "alimiter=limit=0.97:level=disabled:attack=3:release=60";
export const t3 = (n: number): string => n.toFixed(3);
