/**
 * THE TIMELINE AS A CMX3600 EDL (timeline.edl): the oldest exchange there is, which Avid and nearly every other program reads. It is a
 * PICTURE list, as a cuts-and-dissolves EDL is by convention: the sound is in the OTIO and XML timelines and, as plain files, in the folders. Record time starts at 01:00:00:00, the usual hour.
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
  const line = (n: number, c: ReelClip, trans: "C" | "D", dur: number, src: [number, number], rec: [number, number]): string[] => [
    `${String(n).padStart(3, "0")}  ${reelName(c).padEnd(8)} ${"V".padEnd(5)} ${trans.padEnd(4)} ${trans === "D" ? String(dur).padStart(3, "0") : "   "} ${tc(src[0])} ${tc(src[1])} ${tc(HOUR + rec[0])} ${tc(HOUR + rec[1])}`,
    `* FROM CLIP NAME: ${c.file.split("/").pop()}`,
  ];
  // Where a clip's picture is on the record side, and so in its take: the clip is in the take at `in` where it sits at `at`.
  const srcAt = (c: ReelClip, rec: number): number => c.in + (rec - c.at);
  // One pass, the picture: a cuts-and-dissolves EDL is by convention a picture list, and its event numbers are unique and ascending.
  reel.clips.forEach((c, i) => {
    const next = reel.clips[i + 1];
    const from = c.at - c.dissolveIn / 2;
    // It ends where the next one's dissolve begins, or at the cut.
    const to = next ? next.at - next.dissolveIn / 2 : c.at + (c.out - c.in);
    if (c.dissolveIn) {
      const before = reel.clips[i - 1]!;
      // The clip going out, held at the place the transition starts.
      out.push(...line(i + 1, before, "C", 0, [srcAt(before, from), srcAt(before, from)], [from, from]));
      out.push(...line(i + 1, c, "D", c.dissolveIn, [srcAt(c, from), srcAt(c, to)], [from, to]));
    } else {
      out.push(...line(i + 1, c, "C", 0, [srcAt(c, from), srcAt(c, to)], [from, to]));
    }
    // A comment line, said once, at the top of the list. (Before the first event the reference reader of this format refuses any line it
    // does not know; after it, it is an event's comment, which every reader passes over.)
    if (i === 0) out.push("* THE EDL CARRIES THE PICTURE ONLY. THE SOUND IS IN THE OTIO AND XML TIMELINES.");
  });
  return `${out.join("\n").trimEnd()}\n`;
}
