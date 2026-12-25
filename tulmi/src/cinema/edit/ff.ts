/** ffmpeg for the edit desk: files in a folder of the job's own, one command, the result read back (../ffmpeg.ts has the rules). */
import { readFile, writeFile } from "node:fs/promises";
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
    await ff([...(await args(paths, dir)), "-y", to], why, timeoutMs);
    return { bytes: await readFile(to), type: out, ...(await sizeOf(to, out)) };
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
export const X264 = ["-c:v", "libx264", "-preset", "fast", "-crf", "16", "-pix_fmt", "yuv420p", "-movflags", "+faststart"] as const;
export const AAC = ["-c:a", "aac", "-b:a", "256k"] as const;
export const STEREO = "aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo";
/** Holds the peaks under full scale after anything that can raise them. */
export const LIMIT = "alimiter=limit=0.97:level=disabled:attack=3:release=60";
export const t3 = (n: number): string => n.toFixed(3);
