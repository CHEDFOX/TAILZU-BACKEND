/**
 * THE TIMELINE AS OPENTIMELINEIO (timeline.otio): DaVinci Resolve opens it, and so do most of the newer tools. Written in the oldest, widest
 * read schema versions (Timeline.1, Stack.1, Track.1, Clip.1, Gap.1, Transition.1) so that an old reader is not turned away. Pure: a Reel in,
 * JSON out; reel.ts has already done the sums.
 */
import { AUDIO_ROLES, FPS, START, type Reel, type ReelClip, type ReelSound } from "./reel.js";

const rt = (value: number) => ({ OTIO_SCHEMA: "RationalTime.1", rate: FPS, value });
const range = (start: number, duration: number) => ({ OTIO_SCHEMA: "TimeRange.1", duration: rt(duration), start_time: rt(start) });
const gap = (duration: number) => ({ OTIO_SCHEMA: "Gap.1", name: "", source_range: range(0, duration), effects: [], markers: [], metadata: {} });
const media = (file: string, frames: number) => ({
  OTIO_SCHEMA: "ExternalReference.1", name: "", available_range: range(0, frames), target_url: file, metadata: {},
});
const dissolve = (frames: number) => ({
  OTIO_SCHEMA: "Transition.1", name: "Dissolve", transition_type: "SMPTE_Dissolve", in_offset: rt(frames / 2), out_offset: rt(frames / 2), metadata: {},
});
const clip = (name: string, file: string, source: number, from: number, frames: number, metadata: Record<string, unknown> = {}) => ({
  OTIO_SCHEMA: "Clip.1", name, source_range: range(from, frames), media_reference: media(file, source), effects: [], markers: [], metadata,
});
const track = (name: string, kind: "Video" | "Audio", children: unknown[]) => ({
  OTIO_SCHEMA: "Track.1", name, kind, source_range: null, children, effects: [], markers: [], metadata: {},
});

/** The shots, side by side, a transition between two where the cut dissolves. `meta` is the picture's own: what the editor is told of a shot. */
function shots(clips: readonly ReelClip[], meta: boolean): unknown[] {
  const out: unknown[] = [];
  for (const c of clips) {
    // The takes' own sound track: a take with none is a gap as long as its clip.
    if (!meta && !c.hasAudio) { out.push(gap(c.out - c.in)); continue; }
    if (c.dissolveIn) out.push(dissolve(c.dissolveIn));
    out.push(clip(c.name, c.file, c.sourceFrames, c.in, c.out - c.in, meta ? { tailzu: { shot: c.n, note: c.note } } : {}));
  }
  return out;
}

/** Sounds on one track, a gap wherever there is silence. */
function laid(sounds: readonly ReelSound[]): unknown[] {
  const out: unknown[] = [];
  let end = 0;
  for (const s of [...sounds].sort((a, b) => a.at - b.at)) {
    if (s.at > end) out.push(gap(s.at - end));
    out.push(clip(s.name, s.file, s.sourceFrames, 0, s.frames));
    end = s.at + s.frames;
  }
  return out;
}

const NAMES = { voice: "A2 Voice", spot: "A3 Sounds", tone: "A4 Room", music: "A5 Music" } as const;

export function otioOf(reel: Reel): string {
  const tracks = [
    track("V1", "Video", shots(reel.clips, true)),
    track("A1 Takes", "Audio", shots(reel.clips, false)),
    ...AUDIO_ROLES.map((role) => track(NAMES[role], "Audio", laid(reel.sounds.filter((s) => s.role === role)))),
  ];
  return `${JSON.stringify({
    OTIO_SCHEMA: "Timeline.1", name: reel.title, global_start_time: rt(START), metadata: { tailzu: { fps: FPS, width: reel.width, height: reel.height } },
    tracks: { OTIO_SCHEMA: "Stack.1", name: "tracks", children: tracks, source_range: null, effects: [], markers: [], metadata: {} },
  }, null, 2)}\n`;
}
