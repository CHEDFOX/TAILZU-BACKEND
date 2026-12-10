/**
 * THE TIMELINE AS A CMX3600 EDL (timeline.edl): the oldest exchange there is, which Avid and nearly every other program reads. It holds the
 * picture and the takes' own sound (A1) only: an EDL has no tracks beyond what a tape had, so the voice, sounds, room and music are in the
 * other three timelines and, as plain files, in the folders. Record time starts at 01:00:00:00, the usual hour.
 *
 * A dissolve is the standard two-line event: the clip going out, a cut, at the point the transition starts (a zero-length line), then the
 * clip coming in with `D` and its length. Our reel puts the cut in the middle of the dissolve (reel.ts), so the transition starts half of
 * it before the cut, and the clip going out ends there. Every clip's source time follows from where it sits on the timeline.
 */
import { START, tc, type Reel, type ReelClip } from "./reel.js";

const HOUR = START;
const reelName = (c: ReelClip): string => c.name.replace(/[^A-Za-z0-9]/g, "").slice(0, 8) || "AX";

export function edlOf(reel: Reel): string {
  const out = [`TITLE: ${reel.title.replace(/\s+/g, " ").trim()}`, "FCM: NON-DROP FRAME", ""];
  const line = (n: number, c: ReelClip, track: "V" | "AA", trans: "C" | "D", dur: number, src: [number, number], rec: [number, number]): string[] => [
    `${String(n).padStart(3, "0")}  ${reelName(c).padEnd(8)} ${track.padEnd(5)} ${trans.padEnd(4)} ${trans === "D" ? String(dur).padStart(3, "0") : "   "} ${tc(src[0])} ${tc(src[1])} ${tc(HOUR + rec[0])} ${tc(HOUR + rec[1])}`,
    `* FROM CLIP NAME: ${c.file.split("/").pop()}`,
  ];
  // Where a clip's picture is on the record side, and so in its take: the clip is in the take at `in` where it sits at `at`.
  const srcAt = (c: ReelClip, rec: number): number => c.in + (rec - c.at);
  // The picture first, then the takes' own sound, a track at a time the way editing programs write them. (Interleaved, event by event,
  // the reference reader of this format trips on a dissolve's second line; a pass per track is what Premiere writes as well.)
  for (const track of ["V", "AA"] as const) {
    reel.clips.forEach((c, i) => {
      if (track === "AA" && !c.hasAudio) return;
      const next = reel.clips[i + 1];
      const from = c.at - c.dissolveIn / 2;
      // It ends where the next one's dissolve begins, or at the cut.
      const to = next ? next.at - next.dissolveIn / 2 : c.at + (c.out - c.in);
      if (c.dissolveIn) {
        const before = reel.clips[i - 1]!;
        // The clip going out, held at the place the transition starts.
        out.push(...line(i + 1, before, track, "C", 0, [srcAt(before, from), srcAt(before, from)], [from, from]));
        out.push(...line(i + 1, c, track, "D", c.dissolveIn, [srcAt(c, from), srcAt(c, to)], [from, to]));
      } else {
        out.push(...line(i + 1, c, track, "C", 0, [srcAt(c, from), srcAt(c, to)], [from, to]));
      }
    });
    out.push("");
  }
  return `${out.join("\n").trimEnd()}\n`;
}
