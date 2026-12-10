/**
 * THE TIMELINE AS FINAL CUT PRO'S OWN XML (timeline.fcpxml, FCPXML 1.9). Times are rational seconds over 2400, so a frame at 24 a second
 * is 100/2400 and none is ever rounded. The takes are the spine, each with its own sound; the voice-over, the sounds of what is seen, the
 * room and the music are connected to the shot they begin under, on lanes below it (-1 voice, -2 sounds, -3 room, -4 music). A dissolve is
 * a transition centred on the cut, the way reel.ts has it.
 */
import { AUDIO_ROLES, FPS, START, type Reel, type ReelSound } from "./reel.js";
import { esc } from "./xml.js";

const BASE = 2400;
/** Frames as rational seconds. */
const t = (frames: number): string => `${Math.round(frames * (BASE / FPS))}/${BASE}s`;
const ROLE = { voice: "dialogue", spot: "effects", tone: "effects", music: "music" } as const;

export function fcpxmlOf(reel: Reel): string {
  const assets: string[] = [];
  const ids = new Map<string, string>();
  const asset = (name: string, path: string, frames: number, video: boolean, sound = true): string => {
    const seen = ids.get(path);
    if (seen) return seen;
    const id = `r${ids.size + 3}`;
    ids.set(path, id);
    assets.push(`    <asset id="${id}" name="${esc(name)}" start="0s" duration="${t(frames)}" ${video ? `hasVideo="1" format="r1" ` : ""}${sound ? `hasAudio="1" audioSources="1" audioChannels="2" audioRate="48000"` : `hasAudio="0"`}>\n`
      + `      <media-rep kind="original-media" src="${esc(path)}"/>\n    </asset>`);
    return id;
  };
  // Each sound hangs under the shot it begins in; one that begins before the first shot hangs under the first.
  const under = (s: ReelSound): number => {
    let k = 0;
    reel.clips.forEach((c, i) => { if (c.at <= s.at) k = i; });
    return k;
  };
  const lanes = AUDIO_ROLES.map((role) => reel.sounds.filter((s) => s.role === role));
  const spine: string[] = [];
  reel.clips.forEach((c, i) => {
    if (c.dissolveIn) spine.push(`          <transition name="Cross Dissolve" offset="${t(c.at - c.dissolveIn / 2)}" duration="${t(c.dissolveIn)}">\n            <filter-video ref="r2" name="Cross Dissolve"/>\n          </transition>`);
    const id = asset(c.name, c.file, c.sourceFrames, true, c.hasAudio);
    const kids: string[] = [];
    lanes.forEach((sounds, k) => {
      for (const s of sounds) {
        if (under(s) !== i) continue;
        const sid = asset(s.name, s.file, s.sourceFrames, false);
        // A connected clip's offset is in its parent's own time, which begins at the parent's `start`.
        kids.push(`            <asset-clip ref="${sid}" lane="${-(k + 1)}" offset="${t(c.in + (s.at - c.at))}" name="${esc(s.name)}" start="0s" duration="${t(s.frames)}" audioRole="${ROLE[s.role]}"/>`);
      }
    });
    const open = `          <asset-clip ref="${id}" offset="${t(c.at)}" name="${esc(c.name)}" start="${t(c.in)}" duration="${t(c.out - c.in)}" tcFormat="NDF"${c.hasAudio ? ` audioRole="dialogue"` : ""}>`;
    spine.push(kids.length ? `${open}\n            <note>${esc(c.note)}</note>\n${kids.join("\n")}\n          </asset-clip>` : `${open}\n            <note>${esc(c.note)}</note>\n          </asset-clip>`);
  });
  const name = esc(reel.title);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE fcpxml>\n<fcpxml version="1.9">\n  <resources>\n`
    + `    <format id="r1" name="FFVideoFormat${reel.height}p${FPS}" frameDuration="100/${BASE}s" width="${reel.width}" height="${reel.height}" colorSpace="1-1-1 (Rec. 709)"/>\n`
    + `    <effect id="r2" name="Cross Dissolve" uid="FxPlug:4731E73A-8DAC-4113-9A30-AE85B1761265"/>\n`
    + `${assets.join("\n")}\n  </resources>\n  <library>\n    <event name="${name}">\n      <project name="${name}">\n`
    + `        <sequence format="r1" duration="${t(reel.frames)}" tcStart="${t(START)}" tcFormat="NDF" audioLayout="stereo" audioRate="48k">\n          <spine>\n`
    + `${spine.join("\n")}\n          </spine>\n        </sequence>\n      </project>\n    </event>\n  </library>\n</fcpxml>\n`;
}
