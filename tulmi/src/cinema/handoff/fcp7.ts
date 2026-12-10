/**
 * THE TIMELINE AS FINAL CUT PRO 7 XML (timeline.xml, "xmeml" version 5): the one exchange format Premiere Pro, DaVinci Resolve and the
 * old Final Cut all import. One video track and five audio tracks, in frames at 24; a clip's `start` and `end` are where it sits, `in`
 * and `out` where it is cut from its take. A dissolve is a Cross Dissolve transition centred on the cut (reel.ts says why that is the
 * same picture as ours). Paths are relative to the folder, which is what lets a program find the media once pointed at it.
 */
import { AUDIO_ROLES, FPS, START, tc, type Reel, type ReelClip, type ReelSound } from "./reel.js";
import { esc } from "./xml.js";

const RATE = `<rate><timebase>${FPS}</timebase><ntsc>FALSE</ntsc></rate>`;
const HOUR = START;

export function fcp7Of(reel: Reel): string {
  // A file is written out in full where it is first used and by its id after that, the way the program itself writes them.
  const ids = new Map<string, string>();
  const file = (path: string, frames: number, kind: "av" | "v" | "a"): string => {
    const seen = ids.get(path);
    if (seen) return `<file id="${seen}"/>`;
    const id = `file-${ids.size + 1}`;
    ids.set(path, id);
    return `<file id="${id}"><name>${esc(path.split("/").pop()!)}</name><pathurl>${esc(path)}</pathurl>${RATE}<duration>${frames}</duration>`
      + `<timecode>${RATE}<string>00:00:00:00</string><frame>0</frame><displayformat>NDF</displayformat></timecode>`
      + `<media>${kind !== "a" ? `<video><samplecharacteristics>${RATE}<width>${reel.width}</width><height>${reel.height}</height><pixelaspectratio>square</pixelaspectratio></samplecharacteristics></video>` : ""}`
      + `${kind === "v" ? "" : `<audio><samplecharacteristics><depth>16</depth><samplerate>48000</samplerate></samplecharacteristics><channelcount>2</channelcount></audio>`}</media></file>`;
  };
  let item = 0;
  const clipitem = (name: string, f: string, source: number, start: number, end: number, from: number, to: number, extra = ""): string => {
    item += 1;
    return `<clipitem id="clipitem-${item}"><name>${esc(name)}</name><duration>${source}</duration>${RATE}<start>${start}</start><end>${end}</end>`
      + `<enabled>TRUE</enabled><in>${from}</in><out>${to}</out>${f}${extra}</clipitem>`;
  };
  const transition = (c: ReelClip, kind: "video" | "audio"): string => {
    const [name, id, category] = kind === "video" ? ["Cross Dissolve", "Cross Dissolve", "Dissolve"] : ["Cross Fade (+3dB)", "KGAudioTransition", "Cross Fade"];
    return `<transitionitem><start>${c.at - c.dissolveIn / 2}</start><end>${c.at + c.dissolveIn / 2}</end><alignment>center</alignment>${RATE}`
      + `<effect><name>${name}</name><effectid>${id}</effectid><effectcategory>${category}</effectcategory><effecttype>transition</effecttype><mediatype>${kind}</mediatype></effect></transitionitem>`;
  };
  const picture = reel.clips.map((c) => {
    const note = `<comments><mastercomment1>${esc(c.note)}</mastercomment1></comments>`;
    return (c.dissolveIn ? transition(c, "video") : "")
      + clipitem(c.name, file(c.file, c.sourceFrames, c.hasAudio ? "av" : "v"), c.sourceFrames, c.at, c.at + c.out - c.in, c.in, c.out, note);
  }).join("");
  // The takes' own sound: the same files as the picture, on the first audio track.
  const takes = reel.clips.map((c) => (c.hasAudio
    ? (c.dissolveIn ? transition(c, "audio") : "")
      + clipitem(c.name, file(c.file, c.sourceFrames, "av"), c.sourceFrames, c.at, c.at + c.out - c.in, c.in, c.out, "<sourcetrack><mediatype>audio</mediatype><trackindex>1</trackindex></sourcetrack>")
    : "")).join("");
  const laid = (sounds: readonly ReelSound[]): string => [...sounds].sort((a, b) => a.at - b.at).map((s) =>
    clipitem(s.name, file(s.file, s.sourceFrames, "a"), s.sourceFrames, s.at, s.at + s.frames, 0, s.frames, "<sourcetrack><mediatype>audio</mediatype><trackindex>1</trackindex></sourcetrack>")).join("");
  const tracks = [takes, ...AUDIO_ROLES.map((role) => laid(reel.sounds.filter((s) => s.role === role)))];
  const audio = tracks.map((t) => `<track>${t}</track>`).join("");

  return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE xmeml>\n<xmeml version="5">\n`
    + `<sequence id="sequence-1"><name>${esc(reel.title)}</name><duration>${reel.frames}</duration>${RATE}`
    + `<timecode>${RATE}<string>${tc(HOUR)}</string><frame>${HOUR}</frame><displayformat>NDF</displayformat></timecode>`
    + `<media><video><format><samplecharacteristics>${RATE}<width>${reel.width}</width><height>${reel.height}</height><pixelaspectratio>square</pixelaspectratio></samplecharacteristics></format>`
    + `<track>${picture}</track></video>`
    + `<audio><numOutputChannels>2</numOutputChannels><format><samplecharacteristics><depth>16</depth><samplerate>48000</samplerate></samplecharacteristics></format>${audio}</audio>`
    + `</media></sequence>\n</xmeml>\n`;
}
