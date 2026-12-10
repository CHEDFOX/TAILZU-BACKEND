/**
 * THE FILM AS AN EDITOR'S TIMELINE, neutral of any file format. Pure.
 *
 * A film made here ends as one MP4, which a working editor cannot use: they need every take whole, the sound on tracks of its own, and a
 * timeline their program opens. This is that timeline, in WHOLE FRAMES at 24 a second (the cut's own rate), so that no format ever
 * rounds a second differently from another. otio.ts, edl.ts, fcp7.ts and fcpxml.ts only write it down; none of them does any sums.
 *
 * BUILT FROM WHAT THE CUT USES, so the package is the film: the same window of each take (cut.ts shotWindow, held inside the clip as the
 * cutter holds it), the same starts and dissolves (cut.ts timeline), the same place for the voice-over and for each sound.
 *
 * HOW A DISSOLVE IS WRITTEN FOR AN EDITING PROGRAM. In our cut shot B starts DISSOLVE seconds before shot A ends and the two overlap.
 * An editing program wants clips that touch, and a transition centred on the cut. They are the same picture when the cut is put in the
 * MIDDLE of the overlap: A's out comes in by half the dissolve, B's in goes out by half, and a transition of the whole length sits on the
 * cut, using A's frames up to A's real out and B's from B's real in. So `in`, `out` and `at` here describe clips that never overlap, and
 * `dissolveIn` is the whole transition in frames, an even number. Every clip's end is the next one's start, and the reel ends where its
 * last clip does.
 *
 * Tracks, in the order the formats write them: A1 the takes' own sound, A2 the voice-over, A3 the sounds of what is seen, A4 the room,
 * A5 the music. The room and the music are laid end to end from frame 0 to the film's length, the last copy trimmed (the film loops them).
 */
import { frameOf, holdWindow, shotWindow, SPOT_SECONDS, spotAt, timeline, toneSeconds, VO_LEAD } from "../cut.js";
import { spotPrint } from "../compile.js";
import { shotOf } from "../flow.js";
import type { Film, ShotCard, Take } from "../types.js";

export const FPS = 24;
/** Where every timeline starts on its clock: 01:00:00:00, the usual hour, so nothing begins before zero. */
export const START = FPS * 3600;

/** The audio tracks after A1 (the takes' own sound), in order: A2 voice, A3 spots, A4 room, A5 music. */
export const AUDIO_ROLES = ["voice", "spot", "tone", "music"] as const;

export interface ReelClip {
  /** The shot's number. */
  n: number;
  /** "S03": two digits at least. */
  name: string;
  /** Its path inside the package, e.g. "takes/S03.mp4". */
  file: string;
  /** The whole take, in frames. */
  sourceFrames: number;
  /** The editor's in and out inside the take, in frames, out exclusive. */
  in: number;
  out: number;
  /** Where it starts on the timeline, in frames. */
  at: number;
  /** Frames of dissolve from the clip before, centred on the cut; 0 is a cut. Always even. */
  dissolveIn: number;
  hasAudio: boolean;
  /** The shot in a line for the editor: its beat, then size, move and lens. */
  note: string;
}

export interface ReelSound {
  role: "voice" | "spot" | "tone" | "music";
  name: string;
  file: string;
  /** Where it starts on the timeline, and how many frames of it are used, from its own first frame. */
  at: number;
  frames: number;
  /** The whole sound, in frames. */
  sourceFrames: number;
}

export interface Reel {
  title: string;
  width: number;
  height: number;
  /** Where the last clip ends. */
  frames: number;
  clips: ReelClip[];
  sounds: ReelSound[];
}

/** Where each kind of file lives inside the package, one place, so the timelines and the package cannot disagree. */
export const shotName = (n: number): string => `S${String(n).padStart(2, "0")}`;
export const takeFile = (n: number): string => `takes/${shotName(n)}.mp4`;
export const altFile = (n: number, k: number): string => `alternates/${shotName(n)}_alt${k}.mp4`;
export const voiceFile = (n: number): string => `voice/${shotName(n)}.mp3`;
export const spotFile = (n: number): string => `sound/${shotName(n)}_spot.mp3`;
export const ROOM_FILE = "sound/room.mp3";
export const MUSIC_FILE = "sound/music.mp3";

/** Frames as HH:MM:SS:FF, non-drop, at 24. */
export function tc(frames: number): string {
  const f = Math.max(0, Math.round(frames));
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(Math.floor(f / (FPS * 3600)))}:${p(Math.floor(f / (FPS * 60)) % 60)}:${p(Math.floor(f / FPS) % 60)}:${p(f % FPS)}`;
}

export interface ReelOpts {
  /** How long a sound really is, in seconds, by media key, where it has been measured. Without it a sound is as long as it was asked to be. */
  lengths?: Record<string, number>;
  /** Whether a take has a sound track, by take id, for a take that was filmed before that was kept (`Take.sound`). Absent: it is taken to have one. */
  sound?: Record<string, boolean>;
}

/** The take a shot is cut from: the one the film chose, with a clip. */
export const chosenTake = (f: Film, n: number): Take | undefined => {
  const t = f.takes.find((x) => x.id === shotOf(f, n)?.take);
  return t?.video ? t : undefined;
};

const frames = (seconds: number): number => Math.max(0, Math.round(seconds * FPS));
const evenRound = (n: number): number => 2 * Math.round(n / 2);
const note = (c: ShotCard): string => `${c.beat.replace(/\s+/g, " ").trim()} - ${c.size}, ${c.move}, ${c.lens}mm`;

/**
 * The reel of a film that has been cut, or null when it has not (a shot without its take): there is nothing whole to hand over yet.
 */
export function reelOf(f: Film, o: ReelOpts = {}): Reel | null {
  const script = f.script;
  if (!script || !script.shots.length) return null;
  const cards = script.shots;
  // What the cut sees of each shot: its window held inside the clip, and so how long it runs.
  const seen = cards.map((card, i) => {
    const st = shotOf(f, card.n);
    const take = chosenTake(f, card.n);
    if (!st || !take) return null;
    const probed = take.len ?? take.seconds;
    const use = shotWindow({ card, next: cards[i + 1], take, voiced: !!(card.vo && st.voice), voiceSeconds: st.voiceSeconds });
    const w = holdWindow(use, probed);
    return { card, st, take, probed, from: w.from, seconds: Math.round((w.to - w.from) * 1000) / 1000 };
  });
  if (seen.some((x) => !x)) return null;
  const shots = seen as NonNullable<(typeof seen)[number]>[];
  const { starts } = timeline(shots.map((s) => ({ seconds: s.seconds, link: s.card.link })));

  // Frames, whole. A clip is never longer than its take lets it be.
  const src = shots.map((s) => frames(s.probed));
  const real = shots.map((s, i) => {
    const from = Math.min(frames(s.from), Math.max(0, src[i]! - 1));
    return { from, len: Math.max(1, Math.min(frames(s.seconds), src[i]! - from)) };
  });
  // The dissolve into each clip, in frames: the overlap the cut made, even, and never more than half of either clip it joins.
  const dis = shots.map((s, i) => {
    if (i === 0 || s.card.link !== "dissolve") return 0;
    const overlap = (starts[i - 1]! + shots[i - 1]!.seconds) - starts[i]!;
    return Math.min(evenRound(overlap * FPS), 2 * Math.floor(Math.min(real[i]!.len, real[i - 1]!.len) / 4));
  });

  let at = 0;
  const clips: ReelClip[] = shots.map((s, i) => {
    const head = dis[i]! / 2;
    const tail = (dis[i + 1] ?? 0) / 2;
    const clip: ReelClip = {
      n: s.card.n, name: shotName(s.card.n), file: takeFile(s.card.n), sourceFrames: src[i]!,
      in: real[i]!.from + head, out: real[i]!.from + real[i]!.len - tail, at, dissolveIn: dis[i]!,
      hasAudio: typeof s.take.sound === "boolean" ? s.take.sound : (o.sound?.[s.take.id] ?? true), note: note(s.card),
    };
    at += clip.out - clip.in;
    return clip;
  });
  const total = at;

  const sounds: ReelSound[] = [];
  const long = (key: string | null | undefined, asked: number): number => frames(key && o.lengths?.[key] ? o.lengths[key]! : asked);
  shots.forEach((s, i) => {
    if (s.card.vo && s.st.voice) {
      const n = frames(s.st.voiceSeconds);
      sounds.push({ role: "voice", name: `${shotName(s.card.n)} voice`, file: voiceFile(s.card.n), at: frames(starts[i]! + VO_LEAD), frames: n, sourceFrames: long(s.st.voice, s.st.voiceSeconds) });
    }
  });
  const cardSeconds = cards.map((c) => c.seconds);
  shots.forEach((s, i) => {
    // Only a sound made for the card as it is now: a shot that changed has a stale one, and the cut would not use it.
    if (s.st.spot && s.st.spotOf && s.st.spotOf === spotPrint(s.card, script.bible)) {
      const n = long(s.st.spot, SPOT_SECONDS);
      sounds.push({ role: "spot", name: `${shotName(s.card.n)} spot`, file: spotFile(s.card.n), at: frames(spotAt(cardSeconds, i)), frames: n, sourceFrames: n });
    }
  });
  const filmSeconds = cards.reduce((n, c) => n + c.seconds, 0);
  const bed = (role: "tone" | "music", name: string, file: string, source: number): void => {
    if (source <= 0) return;
    for (let t = 0; t < total; t += source) sounds.push({ role, name: t ? `${name} (again)` : name, file, at: t, frames: Math.min(source, total - t), sourceFrames: source });
  };
  if (f.cut.tone) bed("tone", "Room", ROOM_FILE, long(f.cut.tone, toneSeconds(filmSeconds)));
  if (f.cut.music) bed("music", "Music", MUSIC_FILE, long(f.cut.music, filmSeconds));

  // One track holds one thing at a time: a sound that would run into the next of its kind ends where that starts, and none runs past the film.
  const laid: ReelSound[] = [];
  for (const role of AUDIO_ROLES) {
    const mine = sounds.filter((x) => x.role === role).sort((a, b) => a.at - b.at);
    mine.forEach((x, k) => {
      const room = Math.min(x.frames, (mine[k + 1]?.at ?? total) - x.at, total - x.at);
      if (room > 0) laid.push({ ...x, frames: room });
    });
  }

  const { w, h } = frameOf(f.aspect, f.tier === "draft" ? 720 : 1080);
  return { title: script.bible.title || "Film", width: w, height: h, frames: total, clips, sounds: laid };
}
