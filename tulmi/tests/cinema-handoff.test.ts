/**
 * THE EDITOR'S PACKAGE (src/cinema/handoff, docs/cinema.md section 6): a film as the files a working editor opens.
 *
 *   - the reel: adjacent clips, the dissolve written as a transition centred on the cut, in and out equal to the cut's own window, the
 *     sounds placed, the room and the music laid to the film's length
 *   - each timeline format on one fixed reel (OTIO, EDL, Final Cut Pro 7 XML, FCPXML); the shot list as a safe CSV; the zip written back
 *     and read, and opened by `unzip -t` where there is one
 *   - what is in the package at the storyboard and once the film is cut, and that nothing in it is a model, a prompt, a price or an id
 *   - the door: a signed link opens it, a tampered, expired or borrowed one does not, and nobody else's film is reachable
 *   - a film's view carries the link only once there is something to hand over
 *
 * Nothing here needs ffmpeg or the network. (The four timelines were also read back with OpenTimelineIO's own readers once, by hand; see
 * the report of that change: Python is not part of this suite.)
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Fastify from "fastify";
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.NODE_ENV = "test";
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
});

import { editWindow, spotAt, timeline, VO_LEAD } from "../src/cinema/cut.js";
import { spotPrint } from "../src/cinema/compile.js";
import { edlOf } from "../src/cinema/handoff/edl.js";
import { fcp7Of } from "../src/cinema/handoff/fcp7.js";
import { fcpxmlOf } from "../src/cinema/handoff/fcpxml.js";
import { otioOf } from "../src/cinema/handoff/otio.js";
import { packOf, safeName, type PackEntry } from "../src/cinema/handoff/pack.js";
import { FPS, reelOf, START, tc, type Reel } from "../src/cinema/handoff/reel.js";
import { cell, shotlistOf } from "../src/cinema/handoff/shotlist.js";
import { crc32, MAX_ENTRIES, zipStream, type ZipEntry } from "../src/cinema/handoff/zip.js";
import { packKey, signMedia, signPack, verifyPack } from "../src/cinema/media.js";
import { CinemaService, type CinemaDeps, type FilmView } from "../src/cinema/service.js";
import { MemoryCinemaStore } from "../src/cinema/store.js";
import { registerCinemaRoutes } from "../src/routes/bots/cinema.js";
import type { Film } from "../src/cinema/types.js";
import { bible, card, film, take } from "./cinema-rig.js";

const OWNER = "owner-7f3a9";
const MODEL = "kwaivgi/kling-v3.0-std";
const PROMPT = "SECRET-PROMPT a slow push-in, warm light";
const k = (name: string) => `u/${OWNER}/cinema/films/f1/${name}`;

/** A film that is cut: four shots (a cut, a dissolve, a continue, a dissolve), a voice-over, a line, one spot, a room and music. */
function doneFilm(): Film {
  const cards = [
    card(1, { seconds: 4, link: "cut", vo: "Har baarish ki ek kahani hoti hai." }),
    card(2, { seconds: 5, link: "dissolve", cover: "close" }),
    card(3, { seconds: 4, link: "continue" }),
    card(4, { seconds: 6, link: "dissolve", cast: ["ravi", "meera"], lines: [{ who: "ravi", text: "Andar aa jao, beta." }] }),
  ];
  const f = film({
    ownerId: OWNER, status: "done", updatedAt: 1_800_000_000_000,
    script: { bible: bible(), shots: cards },
    cut: { video: k("film-x.mp4"), srt: k("words-x.srt"), seconds: 18, of: "x", music: k("music-a.mp3"), tone: k("tone-a.mp3"), animatic: k("board-x.mp4") },
  });
  f.shots = cards.map((c, i) => ({
    ...f.shots[i]!, n: c.n, status: "ok" as const, take: `t${c.n}`, takeOf: "p", still: k(`still-${c.n}.jpg`),
    voice: c.vo ? k(`voice-${c.n}.mp3`) : null, voiceSeconds: c.vo ? 2.5 : 0,
    spot: c.n === 2 ? k("spot-2.mp3") : null, spotOf: c.n === 2 ? spotPrint(c, bible()) : null,
  }));
  f.takes = [
    ...cards.map((c) => take(c.n, "p", { id: `t${c.n}`, status: "done", video: k(`take-${c.n}.mp4`), len: c.seconds + 1, seconds: c.seconds + 1, dead: { head: 0.3, tail: 0.4 }, model: MODEL, prompt: PROMPT, paise: 4242, job: "job-secret-9", verdict: { scores: { identity: 9, action: 9, camera: 9, quality: 9, continuity: 9 }, issues: [], fix: null, pass: true }, startedAt: 10 })),
    // the covered beat's other angle, passed; and one that did not pass; and one that is history
    take(2, "p", { id: "alt-a", status: "done", video: k("take-2b.mp4"), model: MODEL, prompt: PROMPT, verdict: { scores: { identity: 8, action: 8, camera: 8, quality: 8, continuity: 8 }, issues: [], fix: null, pass: true }, startedAt: 20 }),
    take(2, "p", { id: "alt-b", status: "done", video: k("take-2c.mp4"), verdict: { scores: { identity: 3, action: 3, camera: 3, quality: 3, continuity: 3 }, issues: [], fix: null, pass: false }, startedAt: 30 }),
    take(2, "old", { id: "alt-c", status: "done", video: k("take-2d.mp4"), verdict: { scores: { identity: 9, action: 9, camera: 9, quality: 9, continuity: 9 }, issues: [], fix: null, pass: true }, startedAt: 40 }),
  ];
  return f;
}

const text = (e: PackEntry): string => ("text" in e ? e.text : "");

describe("the reel", () => {
  const f = doneFilm();
  const reel = reelOf(f, { lengths: { [k("music-a.mp3")]: 7, [k("tone-a.mp3")]: 10, [k("spot-2.mp3")]: 3 } })!;

  it("is clips that touch, ending where the last one ends", () => {
    expect(reel.clips).toHaveLength(4);
    reel.clips.forEach((c, i) => {
      const next = reel.clips[i + 1];
      if (next) expect(c.at + (c.out - c.in)).toBe(next.at);
      expect(c.out).toBeGreaterThan(c.in);
      expect(c.out).toBeLessThanOrEqual(c.sourceFrames);
      expect(Number.isInteger(c.in) && Number.isInteger(c.out) && Number.isInteger(c.at)).toBe(true);
    });
    const last = reel.clips.at(-1)!;
    expect(reel.frames).toBe(last.at + (last.out - last.in));
    expect(reel.clips.map((c) => c.name)).toEqual(["S01", "S02", "S03", "S04"]);
    expect(reel.clips[1]!.file).toBe("takes/S02.mp4");
    expect(reel.clips[0]!.note).toBe("the rain arrives - wide, static, 35mm");
  });

  it("writes a dissolve as a transition centred on the cut: the same picture as the overlap the cut makes", () => {
    const cards = f.script!.shots;
    // What the cut sees: the window of each take, then where each shot starts (cut.ts timeline).
    const seen = cards.map((c, i) => {
      const w = editWindow({
        seconds: c.seconds + 1, head: 0.3, tail: 0.4, want: c.seconds, holdIn: c.link === "continue", holdOut: cards[i + 1]?.link === "continue",
        spoken: c.lines.length > 0, floor: c.vo ? 2.5 + 0.5 : 2,
      });
      return { from: w.from, seconds: Math.round((w.to - w.from) * 1000) / 1000, link: c.link };
    });
    const { starts, total } = timeline(seen);
    // A dissolve into S02 and into S04: half a second, 12 frames, an even number; the cut and the continue are none.
    expect(reel.clips.map((c) => c.dissolveIn)).toEqual([0, 12, 0, 12]);
    reel.clips.forEach((c, i) => {
      // the transition begins where the cut's real overlap begins, and the clip is in the take half a transition later
      expect(c.at - c.dissolveIn / 2).toBe(Math.round(starts[i]! * FPS));
      expect(c.in - c.dissolveIn / 2).toBe(Math.round(seen[i]!.from * FPS));
      // out: the take's real out, less half the next dissolve
      const realOut = Math.round(seen[i]!.from * FPS) + Math.round(seen[i]!.seconds * FPS);
      expect(c.out + (reel.clips[i + 1]?.dissolveIn ?? 0) / 2).toBe(realOut);
    });
    // the film is as long as the cut's own timeline
    expect(Math.abs(reel.frames - total * FPS)).toBeLessThanOrEqual(1);
  });

  it("uses a clip's in and out only inside its take, and a shot that is continued keeps its tail", () => {
    // S03 is continued by nothing but continues S02: it keeps its head (in 0); S02 is continued by S03 so it keeps its tail.
    expect(reel.clips[2]!.in).toBe(0);
    expect(reel.clips[1]!.out).toBe(reel.clips[1]!.sourceFrames);
  });

  it("places the voice-over, the spot, the room and the music", () => {
    const voice = reel.sounds.filter((s) => s.role === "voice");
    expect(voice).toHaveLength(1);
    // at the cut's own place for it: the shot's start and the VO lead
    expect(voice[0]).toMatchObject({ file: "voice/S01.mp3", at: Math.round(VO_LEAD * FPS), frames: 60 });
    const spots = reel.sounds.filter((s) => s.role === "spot");
    expect(spots).toHaveLength(1);
    expect(spots[0]).toMatchObject({ file: "sound/S02_spot.mp3", at: Math.round(spotAt(f.script!.shots.map((c) => c.seconds), 1) * FPS), frames: 72, sourceFrames: 72 });
    // the room (10 s = 240 frames) and the music (7 s = 168) end to end from frame 0, the last copy trimmed, to the film's length
    for (const [role, source] of [["tone", 240], ["music", 168]] as const) {
      const mine = reel.sounds.filter((s) => s.role === role);
      let at = 0;
      for (const s of mine) {
        expect(s.at).toBe(at);
        expect(s.sourceFrames).toBe(source);
        expect(s.frames).toBe(Math.min(source, reel.frames - at));
        at += s.frames;
      }
      expect(at).toBe(reel.frames);
    }
    expect(reel.sounds.filter((s) => s.role === "music").map((s) => s.frames)).toEqual([168, 168, reel.frames - 336]);
  });

  it("is a reel only for a film whose every shot has its take", () => {
    const g = doneFilm();
    g.shots[1]!.take = null;
    expect(reelOf(g)).toBeNull();
    expect(reelOf(film())).toBeNull();
  });

  it("writes timecode at 24 frames, non-drop", () => {
    expect(tc(0)).toBe("00:00:00:00");
    expect(tc(23)).toBe("00:00:00:23");
    expect(tc(24)).toBe("00:00:01:00");
    expect(tc(START)).toBe("01:00:00:00");
    expect(tc(START + 24 * 61 + 5)).toBe("01:01:01:05");
  });
});

/** A small reel by hand, so each format's exact words can be read against it. */
const REEL: Reel = {
  title: 'Chai & Rain <"one">', width: 1920, height: 1080, frames: 216,
  clips: [
    { n: 1, name: "S01", file: "takes/S01.mp4", sourceFrames: 120, in: 12, out: 102, at: 0, dissolveIn: 0, hasAudio: true, note: "the rain & the roof - wide, static, 35mm" },
    { n: 2, name: "S02", file: "takes/S02.mp4", sourceFrames: 144, in: 18, out: 144, at: 90, dissolveIn: 12, hasAudio: true, note: "tea - close, static, 50mm" },
  ],
  sounds: [
    { role: "voice", name: "S01 voice", file: "voice/S01.mp3", at: 4, frames: 60, sourceFrames: 60 },
    { role: "spot", name: "S02 spot", file: "sound/S02_spot.mp3", at: 104, frames: 72, sourceFrames: 72 },
    { role: "tone", name: "Room", file: "sound/room.mp3", at: 0, frames: 216, sourceFrames: 240 },
    { role: "music", name: "Music", file: "sound/music.mp3", at: 0, frames: 168, sourceFrames: 168 },
    { role: "music", name: "Music (again)", file: "sound/music.mp3", at: 168, frames: 48, sourceFrames: 168 },
  ],
};

describe("the timelines, each on one fixed reel", () => {
  it("OTIO is the old schemas, walked: tracks, clips with their ranges, a transition with half either side", () => {
    type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    const t = JSON.parse(otioOf(REEL)) as J;
    expect(t.OTIO_SCHEMA).toBe("Timeline.1");
    expect(t.tracks.OTIO_SCHEMA).toBe("Stack.1");
    const tracks = t.tracks.children as J[];
    expect(tracks.map((x) => [x.OTIO_SCHEMA, x.kind, x.name])).toEqual([
      ["Track.1", "Video", "V1"], ["Track.1", "Audio", "A1 Takes"], ["Track.1", "Audio", "A2 Voice"], ["Track.1", "Audio", "A3 Sounds"],
      ["Track.1", "Audio", "A4 Room"], ["Track.1", "Audio", "A5 Music"],
    ]);
    const v = tracks[0]!.children as J[];
    expect(v.map((x) => x.OTIO_SCHEMA)).toEqual(["Clip.1", "Transition.1", "Clip.1"]);
    expect(v[0]!.source_range).toEqual({ OTIO_SCHEMA: "TimeRange.1", start_time: { OTIO_SCHEMA: "RationalTime.1", rate: 24, value: 12 }, duration: { OTIO_SCHEMA: "RationalTime.1", rate: 24, value: 90 } });
    expect(v[0]!.media_reference).toMatchObject({ OTIO_SCHEMA: "ExternalReference.1", target_url: "takes/S01.mp4" });
    expect(v[0]!.media_reference.available_range.duration.value).toBe(120);
    expect(v[0]!.metadata).toEqual({ tailzu: { shot: 1, note: "the rain & the roof - wide, static, 35mm" } });
    expect(v[1]).toMatchObject({ transition_type: "SMPTE_Dissolve", in_offset: { value: 6, rate: 24 }, out_offset: { value: 6, rate: 24 } });
    expect(v[2]!.source_range.start_time.value).toBe(18);
    expect(v[2]!.source_range.duration.value).toBe(126);
    // every track is as long as the film, give or take what the sound does not fill
    const length = (c: J[]) => c.filter((x) => x.OTIO_SCHEMA !== "Transition.1").reduce((n, x) => n + x.source_range.duration.value, 0);
    expect(length(v)).toBe(216);
    expect(length(tracks[1]!.children)).toBe(216);
    const voice = tracks[2]!.children as J[];
    expect(voice.map((x) => x.OTIO_SCHEMA)).toEqual(["Gap.1", "Clip.1"]);
    expect(voice[0]!.source_range.duration.value).toBe(4);
    expect(length(tracks[4]!.children)).toBe(216);
    expect(length(tracks[5]!.children)).toBe(216);
  });

  it("EDL is CMX3600, picture only: unique ascending events, the dissolve as two lines, record time from 01:00:00:00, a clip name after each", () => {
    expect(edlOf(REEL)).toBe([
      'TITLE: Chai & Rain <"one">',
      "FCM: NON-DROP FRAME",
      "",
      "001  S01      V     C        00:00:00:12 00:00:04:00 01:00:00:00 01:00:03:12",
      "* FROM CLIP NAME: S01.mp4",
      "* THE EDL CARRIES THE PICTURE ONLY. THE SOUND IS IN THE OTIO AND XML TIMELINES.",
      "002  S01      V     C        00:00:04:00 00:00:04:00 01:00:03:12 01:00:03:12",
      "* FROM CLIP NAME: S01.mp4",
      "002  S02      V     D    012 00:00:00:12 00:00:06:00 01:00:03:12 01:00:09:00",
      "* FROM CLIP NAME: S02.mp4",
      "",
    ].join("\n"));
    // reel names are eight characters at most
    const long = edlOf({ ...REEL, clips: REEL.clips.map((c) => ({ ...c, name: "S0123456789" })) });
    expect(long).toContain("S0123456 ");
    expect(long).not.toContain("S01234567 ");
  });

  it("Final Cut Pro 7 XML: a sequence, one picture track, five sound tracks, a centred cross dissolve, relative paths, everything escaped", () => {
    const x = fcp7Of(REEL);
    expect(x.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(x).toContain('<xmeml version="5">');
    expect(x).toContain("<timebase>24</timebase><ntsc>FALSE</ntsc>");
    expect(x).toContain("<name>Chai &amp; Rain &lt;&quot;one&quot;&gt;</name>");
    expect(x).not.toContain("Chai & Rain");
    expect(x.match(/<video>[\s\S]*?<\/video>/)![0]).toContain("<width>1920</width>");
    const video = /<video><format>[\s\S]*?<\/format><track>([\s\S]*?)<\/track><\/video>/.exec(x)![1]!;
    const items = [...video.matchAll(/<clipitem [\s\S]*?<\/clipitem>/g)].map((m) => m[0]);
    expect(items).toHaveLength(2);
    expect(items[0]).toContain("<start>0</start><end>90</end>");
    expect(items[0]).toContain("<in>12</in><out>102</out>");
    expect(items[0]).toContain("<pathurl>takes/S01.mp4</pathurl>");
    expect(items[1]).toContain("<start>90</start><end>216</end>");
    expect(items[1]).toContain("<in>18</in><out>144</out>");
    const trans = /<transitionitem>[\s\S]*?<\/transitionitem>/.exec(video)![0];
    expect(trans).toContain("<start>84</start><end>96</end>");
    expect(trans).toContain("<alignment>center</alignment>");
    expect(trans).toContain("<name>Cross Dissolve</name>");
    expect(x).toContain("the rain &amp; the roof");
    // five audio tracks
    const audio = /<audio><numOutputChannels>[\s\S]*<\/audio>/.exec(x)![0];
    expect(audio.match(/<track>/g)).toHaveLength(5);
    expect(audio).toContain("<pathurl>sound/music.mp3</pathurl>");
    expect(audio).toContain("<start>168</start><end>216</end>");
    // a file is written once in full and by its id after that
    expect(x.match(/<pathurl>takes\/S01\.mp4<\/pathurl>/g)).toHaveLength(1);
  });

  it("FCPXML 1.9: a 100/2400 frame, assets with relative media, a spine of asset-clips, a centred transition, sound on negative lanes", () => {
    const x = fcpxmlOf(REEL);
    expect(x).toContain('<fcpxml version="1.9">');
    expect(x).toContain('frameDuration="100/2400s"');
    expect(x).toContain('<media-rep kind="original-media" src="takes/S01.mp4"/>');
    expect(x).toContain('name="S02" start="0s" duration="14400/2400s"');
    expect(x).toContain('<sequence format="r1" duration="21600/2400s" tcStart="8640000/2400s"');
    expect(x).toContain('offset="9000/2400s" name="S02" start="1800/2400s" duration="12600/2400s"');
    expect(x).toContain('<transition name="Cross Dissolve" offset="8400/2400s" duration="1200/2400s">');
    // the voice hangs under S01 on lane -1, 4 frames in; the spot under S02 on -2, at its place in S02's own time (in 18 + 14)
    expect(x).toMatch(/lane="-1" offset="1600\/2400s" name="S01 voice" start="0s" duration="6000\/2400s"/);
    expect(x).toMatch(/lane="-2" offset="3200\/2400s" name="S02 spot"/);
    expect(x).toContain('lane="-3"');
    expect(x).toContain('lane="-4"');
    expect(x).toContain("Chai &amp; Rain &lt;&quot;one&quot;&gt;");
    // the transition sits between the two clips on the spine
    const spine = x.slice(x.indexOf("<spine>"));
    expect(spine.indexOf('name="S01" start=')).toBeLessThan(spine.indexOf("<transition"));
    expect(spine.indexOf("<transition")).toBeLessThan(spine.indexOf('name="S02" start='));
  });
});

describe("a take with no sound track", () => {
  /** The fixed reel with the first clip silent and a third clip after the dissolve, so a later record time is at stake. */
  const silent: Reel = {
    ...REEL, frames: 306,
    clips: [
      { ...REEL.clips[0]!, hasAudio: false },
      REEL.clips[1]!,
      { n: 3, name: "S03", file: "takes/S03.mp4", sourceFrames: 100, in: 0, out: 90, at: 216, dissolveIn: 0, hasAudio: true, note: "x - wide, static, 35mm" },
    ],
  };

  it("is read from the take, or from what the pack found out, and is true when nobody knows", () => {
    const f = doneFilm();
    f.takes.find((t) => t.id === "t1")!.sound = false;
    f.takes.find((t) => t.id === "t2")!.sound = true;
    expect(reelOf(f)!.clips.map((c) => c.hasAudio)).toEqual([false, true, true, true]);
    const g = doneFilm();
    expect(reelOf(g, { sound: { t3: false } })!.clips.map((c) => c.hasAudio)).toEqual([true, true, false, true]);
    // the take's own word beats a probe
    g.takes.find((t) => t.id === "t3")!.sound = true;
    expect(reelOf(g, { sound: { t3: false } })!.clips[2]!.hasAudio).toBe(true);
  });

  it("is left off A1 by OTIO, as a gap, and every later clip stays where it was", () => {
    type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    const t = JSON.parse(otioOf(silent)) as J;
    const a1 = t.tracks.children[1].children as J[];
    expect(a1.map((x) => x.OTIO_SCHEMA)).toEqual(["Gap.1", "Transition.1", "Clip.1", "Clip.1"]);
    expect(a1[0].source_range.duration.value).toBe(90);
    expect(a1.filter((x) => x.OTIO_SCHEMA !== "Transition.1").reduce((n, x) => n + x.source_range.duration.value, 0)).toBe(306);
    expect(a1[2].name).toBe("S02");
  });

  it("is left off the sound track by FCP7 XML: no audio clipitem, no audio in its file", () => {
    const x = fcp7Of(silent);
    const audio = /<audio><numOutputChannels>[\s\S]*<\/audio>/.exec(x)![0];
    const first = audio.split("</track>")[0]!;
    expect(first).not.toContain("<name>S01</name>");
    expect(first).toContain("<name>S02</name>");
    expect(first).toContain("<start>216</start><end>306</end>");
    const file = /<file id="file-1">[\s\S]*?<\/file>/.exec(x)![0];
    expect(file).toContain("takes/S01.mp4");
    expect(file).not.toContain("<audio>");
    expect(x).not.toContain("<trackindex>1</trackindex></sourcetrack></clipitem><clipitem id=\"clipitem-3\"><name>S01");
  });

  it("is hasAudio=0 in FCPXML, with no audio attributes, and later clips keep their offsets", () => {
    const x = fcpxmlOf(silent);
    const asset = /<asset id="[^"]+" name="S01"[^>]*>/.exec(x)![0];
    expect(asset).toContain('hasAudio="0"');
    expect(asset).not.toContain("audioSources");
    expect(asset).not.toContain("audioRate");
    expect(x).toContain('name="S01" start="1200/2400s" duration="9000/2400s" tcFormat="NDF">');
    expect(x).toContain('offset="21600/2400s" name="S03"');
    expect(/name="S02"[^>]*>/.exec(x.slice(x.indexOf("<spine>")))![0]).toContain('audioRole="dialogue"');
  });

  it("leaves the EDL's picture alone", () => {
    expect(edlOf(silent)).toContain("003  S03      V     C        00:00:00:00 00:00:03:18 01:00:09:00 01:00:12:18");
  });
});

describe("the shot list", () => {
  const f = doneFilm();
  const reel = reelOf(f)!;

  it("is RFC 4180 with CRLF and a byte-order mark first", () => {
    const csv = shotlistOf(f, reel);
    expect(csv.startsWith("﻿")).toBe(true);
    const rows = csv.slice(1).split("\r\n");
    expect(rows.at(-1)).toBe("");
    expect(rows[0]).toBe("Shot,Size,Angle,Move,Lens (mm),Seconds,Place,Cast,What happens,Acting,Camera,Light,Lines,Voice-over,Sound,Joins as,File,In,Out,On the timeline");
    // a cell with a comma is quoted (the cast), and Hindi is kept as it is
    // card 4 has two people in frame: the cast is one cell, quoted for its comma
    expect(csv).toContain('"Ravi, Meera"');
    expect(csv).toContain("Har baarish ki ek kahani hoti hai.");
    expect(csv).toContain("takes/S01.mp4,00:00:00:12,00:00:04:06,01:00:00:00");
    // the lines carry their speaker and sit in a cell of their own
    expect(csv).toContain("Ravi: Andar aa jao, beta.");
  });

  it("quotes commas, quotes and new lines; keeps Hindi; guards a spreadsheet's formulas", () => {
    expect(cell("plain")).toBe("plain");
    expect(cell("a,b")).toBe('"a,b"');
    expect(cell('say "hi"')).toBe('"say ""hi"""');
    expect(cell("one\ntwo")).toBe('"one\ntwo"');
    expect(cell("one\r\ntwo")).toBe('"one\r\ntwo"');
    expect(cell("चाय, गरम")).toBe('"चाय, गरम"');
    expect(cell("=HYPERLINK(\"http://x\")")).toBe(`"'=HYPERLINK(""http://x"")"`);
    expect(cell("+1")).toBe("'+1");
    expect(cell("-2")).toBe("'-2");
    expect(cell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(cell(35)).toBe("35");
    // and through the whole list
    const g = doneFilm();
    g.script!.shots[1]!.action = "=cmd|' /C calc'!A0";
    expect(shotlistOf(g, null)).toContain(",'=cmd|' /C calc'!A0,");
  });

  it("leaves the file and the three timecodes empty before the film is filmed", () => {
    const csv = shotlistOf(film({ status: "board" }), null);
    const first = csv.split("\r\n")[1]!;
    expect(first.endsWith(",cut,,,,")).toBe(true);
  });
});

/** The zip read back: the central directory, and every entry's bytes against its own checksum. */
function readZip(buf: Buffer): { name: string; bytes: Buffer; crc: number; flags: number; method: number }[] {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  expect(end).toBeGreaterThan(-1);
  const count = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16);
  const out = [];
  for (let i = 0; i < count; i++) {
    expect(buf.readUInt32LE(p)).toBe(0x02014b50);
    const flags = buf.readUInt16LE(p + 8), method = buf.readUInt16LE(p + 10), crc = buf.readUInt32LE(p + 16);
    const size = buf.readUInt32LE(p + 24), nlen = buf.readUInt16LE(p + 28), elen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nlen);
    expect(buf.readUInt32LE(off)).toBe(0x04034b50);
    const lnlen = buf.readUInt16LE(off + 26), lelen = buf.readUInt16LE(off + 28);
    expect(buf.readUInt32LE(off + 14)).toBe(crc);
    expect(buf.readUInt32LE(off + 22)).toBe(size);
    const start = off + 30 + lnlen + lelen;
    out.push({ name, bytes: buf.subarray(start, start + size), crc, flags, method });
    p += 46 + nlen + elen + clen;
  }
  return out;
}

/** A bit-at-a-time checksum, written differently from the one under test. */
const slowCrc = (b: Uint8Array): number => {
  let c = 0xffffffff;
  for (const x of b) { c ^= x; for (let i = 0; i < 8; i++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; }
  return (c ^ 0xffffffff) >>> 0;
};

async function* of(entries: ZipEntry[]): AsyncGenerator<ZipEntry> { for (const e of entries) yield e; }
async function bytesOf(entries: ZipEntry[], at?: Date): Promise<Buffer> {
  const parts: Buffer[] = [];
  for await (const c of zipStream(of(entries), at ? { at } : {})) parts.push(c);
  return Buffer.concat(parts);
}

describe("the zip", () => {
  const entries: ZipEntry[] = [
    { name: "README.txt", bytes: Buffer.from("hello\n") },
    { name: "takes/S01.mp4", bytes: Buffer.alloc(100_000, 7) },
    { name: "चाय/शॉट.txt", bytes: Buffer.from("नमस्ते") },
    { name: "empty.txt", bytes: Buffer.alloc(0) },
  ];

  it("checksums as CRC-32 does", () => {
    expect(crc32(Buffer.from("123456789"))).toBe(0xcbf43926);
    expect(crc32(Buffer.alloc(0))).toBe(0);
    expect(crc32(entries[1]!.bytes)).toBe(slowCrc(entries[1]!.bytes));
  });

  it("is stored, with UTF-8 names, sizes and checksums that read back", async () => {
    const zip = await bytesOf(entries, new Date("2026-12-10T10:20:30Z"));
    const read = readZip(zip);
    expect(read.map((e) => e.name)).toEqual(entries.map((e) => e.name));
    read.forEach((e, i) => {
      expect(e.method).toBe(0);
      expect(e.flags & 0x0800).toBe(0x0800);
      expect(Buffer.compare(e.bytes, entries[i]!.bytes)).toBe(0);
      expect(e.crc).toBe(slowCrc(entries[i]!.bytes));
    });
    // the DOS clock: 2026-12-10 10:20:30
    const date = zip.readUInt16LE(12), time = zip.readUInt16LE(10);
    expect([(date >> 9) + 1980, (date >> 5) & 15, date & 31, time >> 11, (time >> 5) & 63, (time & 31) * 2]).toEqual([2026, 12, 10, 10, 20, 30]);
  });

  it("is the same bytes for the same package and the same moment", async () => {
    const at = new Date("2026-01-02T03:04:06Z");
    expect(Buffer.compare(await bytesOf(entries, at), await bytesOf(entries, at))).toBe(0);
    expect(Buffer.compare(await bytesOf(entries), await bytesOf(entries))).toBe(0);
  });

  it("holds one entry at a time: an entry is not asked for until the one before it has been sent", async () => {
    const log: string[] = [];
    async function* lazy(): AsyncGenerator<ZipEntry> {
      for (const n of ["a", "b", "c"]) { log.push(`make ${n}`); yield { name: n, bytes: Buffer.from(n) }; }
    }
    for await (const chunk of zipStream(lazy())) log.push(`send ${chunk.length}`);
    expect(log.slice(0, 5)).toEqual(["make a", "send 31", "send 1", "make b", "send 31"]);
  });

  it("opens in unzip, where there is one", async () => {
    const probe = spawnSync("unzip", ["-v"]);
    if (probe.error || probe.status !== 0) return;
    const dir = mkdtempSync(join(tmpdir(), "pack-"));
    const file = join(dir, "p.zip");
    writeFileSync(file, await bytesOf(entries));
    const r = spawnSync("unzip", ["-t", file], { encoding: "utf8" });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("No errors detected");
    expect(r.stdout).toContain("takes/S01.mp4");
  });

  it("refuses, in words, what zip without zip64 cannot hold", async () => {
    async function* many(): AsyncGenerator<ZipEntry> { for (let i = 0; i <= MAX_ENTRIES; i++) yield { name: `f${i}`, bytes: Buffer.alloc(0) }; }
    await expect((async () => { for await (const _ of zipStream(many())) void _; })()).rejects.toThrow(/too many files/);
    await expect(bytesOf([{ name: "a", bytes: Buffer.from("x") }, { name: "a", bytes: Buffer.from("y") }])).rejects.toThrow(/same name/);
  });
});

describe("what is in the package", () => {
  it("names a package for its title, safely", () => {
    expect(safeName("Chai in the Rain")).toBe("Chai-in-the-Rain");
    expect(safeName('a/b\\c:*?"<>|d')).toBe("a-b-c-d");
    expect(safeName("../../etc/passwd")).toBe("etc-passwd");
    expect(safeName("चाय की बारिश")).toBe("चाय-की-बारिश");
    expect(safeName("   ")).toBe("film");
    expect(packOf(doneFilm()).name).toBe("Chai-in-the-Rain-package.zip");
  });

  it("has nothing to hand over before the storyboard exists", () => {
    for (const status of ["writing", "script", "boarding", "failed", "stopped"] as const) expect(packOf({ ...doneFilm(), status }).entries).toEqual([]);
  });

  it("at the storyboard: the shot list, the pictures, the animatic, the voice-over and a README", () => {
    const f = doneFilm();
    f.status = "board";
    f.cut = { video: null, srt: null, seconds: 0, of: null, animatic: k("board-x.mp4") };
    const names = packOf(f).entries.map((e) => e.name).sort();
    expect(names).toEqual(["README.txt", "animatic.mp4", "board/S01.jpg", "board/S02.jpg", "board/S03.jpg", "board/S04.jpg", "shotlist.csv", "voice/S01.mp3"]);
    const csv = text(packOf(f).entries.find((e) => e.name === "shotlist.csv")!);
    // nothing is filmed yet that a timeline could name
    expect(csv.split("\r\n")[1]!.endsWith(",cut,,,,")).toBe(true);
    const readme = text(packOf(f).entries.find((e) => e.name === "README.txt")!);
    expect(readme).toContain("THE STORYBOARD PACK");
    expect(readme).not.toContain("timeline.otio");
  });

  it("once the film is cut: the film, the takes whole, the alternates, the sound, and the four timelines", () => {
    const f = doneFilm();
    const p = packOf(f);
    const names = p.entries.map((e) => e.name).sort();
    expect(names).toEqual([
      "README.txt", "alternates/S02_alt1.mp4", "animatic.mp4", "board/S01.jpg", "board/S02.jpg", "board/S03.jpg", "board/S04.jpg", "film.mp4",
      "shotlist.csv", "sound/S02_spot.mp3", "sound/music.mp3", "sound/room.mp3", "subtitles.srt", "takes/S01.mp4", "takes/S02.mp4", "takes/S03.mp4",
      "takes/S04.mp4", "timeline.edl", "timeline.fcpxml", "timeline.otio", "timeline.xml", "voice/S01.mp3",
    ]);
    const key = (n: string) => (p.entries.find((e) => e.name === n) as { key: string }).key;
    // the chosen take of each shot, whole; the alternate is the other PASSED take of the same card, never the failed one or the history
    expect(key("takes/S02.mp4")).toBe(k("take-2.mp4"));
    expect(key("alternates/S02_alt1.mp4")).toBe(k("take-2b.mp4"));
    expect(key("sound/room.mp3")).toBe(k("tone-a.mp3"));
    expect(key("sound/music.mp3")).toBe(k("music-a.mp3"));
    expect(key("sound/S02_spot.mp3")).toBe(k("spot-2.mp3"));
    expect(key("board/S03.jpg")).toBe(k("still-3.jpg"));
    // every file a timeline points at is in the package
    const reel = reelOf(f)!;
    for (const file of [...reel.clips.map((c) => c.file), ...reel.sounds.map((s) => s.file)]) expect(names).toContain(file);
    // the timelines are the reel's
    expect(text(p.entries.find((e) => e.name === "timeline.edl")!)).toBe(edlOf(reel));
    expect(text(p.entries.find((e) => e.name === "timeline.otio")!)).toBe(otioOf(reel));
    const events = [...edlOf(reel).matchAll(/^(\d{3}) .* (V|AA) /gm)];
    expect(events.every((m) => m[2] === "V")).toBe(true);
    const numbers = [...new Set(events.map((m) => Number(m[1])))];
    expect(numbers).toEqual([1, 2, 3, 4]);
    const readme = text(p.entries.find((e) => e.name === "README.txt")!);
    for (const word of ["Premiere Pro", "timeline.xml", "DaVinci Resolve", "timeline.otio", "Final Cut Pro", "timeline.fcpxml", "Avid", "timeline.edl", "24 frames", "ungraded", "A1", "A5", "point it at this folder", "The EDL carries the picture only. The sound is in the OTIO and XML timelines."]) expect(readme).toContain(word);
  });

  it("hands over a take that was filmed as one run and cut apart like any other: each piece is a take of its own", () => {
    const f = doneFilm();
    // service.ts stores each piece as its own Take, with its own clip and its own shot number; the first carries the run's cuts
    f.takes.find((t) => t.id === "t1")!.run = [1, 2];
    f.takes.find((t) => t.id === "t1")!.cuts = [0, 4];
    f.takes.find((t) => t.id === "t2")!.run = [1, 2];
    const p = packOf(f);
    expect(p.entries.filter((e) => e.name.startsWith("takes/")).map((e) => e.name)).toEqual(["takes/S01.mp4", "takes/S02.mp4", "takes/S03.mp4", "takes/S04.mp4"]);
    expect(new Set(p.entries.map((e) => ("key" in e ? e.key : e.name))).size).toBe(p.entries.length);
  });

  it("has no model, no prompt, no price, no provider's job and no person's id: not in a name, not in a word", () => {
    for (const f of [doneFilm(), { ...doneFilm(), status: "board" as const, cut: { video: null, srt: null, seconds: 0, of: null } }]) {
      const p = packOf(f);
      const all = [p.name, ...p.entries.map((e) => e.name), ...p.entries.map(text)].join("\n");
      for (const secret of [MODEL, "kling", "kwaivgi", "paise", "PAISE", "SECRET-PROMPT", "job-secret", "4242", OWNER, "u/"]) expect(all).not.toContain(secret);
      // media keys are for the route to fetch: they are never written into a file
      for (const e of p.entries) if ("key" in e) expect(e.name).not.toContain(OWNER);
    }
  });
});

describe("a film's view", () => {
  const svc = async (f: Film) => {
    const store = new MemoryCinemaStore();
    await store.createFilm(f);
    // The sounds are measured where the film can be (a byte is a tenth of a second here); everything else is left to the route.
    const sounds: Record<string, number> = { [k("music-a.mp3")]: 70, [k("tone-a.mp3")]: 100, [k("spot-2.mp3")]: 30 };
    return new CinemaService({
      store, blobs: { put: async () => undefined, get: async (key: string) => (sounds[key] ? Buffer.alloc(sounds[key]!) : null), delete: async () => undefined },
      media: { seconds: async (b: Buffer) => b.length / 10 },
    } as unknown as CinemaDeps);
  };

  it("carries the package link only once there is something to hand over, and the link is the owner's own", async () => {
    const early = await (await svc(film({ ownerId: OWNER, status: "script" }))).film(OWNER, "f1");
    expect(early.pack).toBeUndefined();
    const done = await (await svc(doneFilm())).film(OWNER, "f1");
    expect(done.pack).toMatch(new RegExp(`^/v1/cinema/pack/${packKey(OWNER, "f1")}\\?exp=\\d+&sig=`));
    // the film as a person sees it: still never a model, a prompt or a cost
    expect(JSON.stringify((done as FilmView).film)).not.toMatch(/kling|SECRET-PROMPT|paise/i);
  });

  it("is a film's owner's alone", async () => {
    const s = await svc(doneFilm());
    await expect(s.pack("somebody-else", "f1")).rejects.toMatchObject({ status: 404 });
    expect((await s.pack(OWNER, "f1")).entries.length).toBeGreaterThan(5);
  });

  it("measures the sounds it hands over, so a timeline says how long each really is", async () => {
    const p = await (await svc(doneFilm())).pack(OWNER, "f1");
    const otio = JSON.parse(text(p.entries.find((e) => e.name === "timeline.otio")!)) as { tracks: { children: { name: string; children: { media_reference?: { available_range: { duration: { value: number } } } }[] }[] } };
    const first = (name: string) => otio.tracks.children.find((t) => t.name === name)!.children.find((c) => c.media_reference)!.media_reference!.available_range.duration.value;
    expect([first("A5 Music"), first("A4 Room"), first("A3 Sounds")]).toEqual([168, 240, 72]);
  });
});

describe("the door", () => {
  const f = doneFilm();
  const calls: string[] = [];
  const blobs = new Map<string, Buffer>();
  for (const e of packOf(f).entries) if ("key" in e && e.name !== "takes/S03.mp4") blobs.set(e.key, Buffer.from(`bytes of ${e.name}`));
  const service = {
    pack: async (u: string, id: string) => {
      calls.push(`pack:${u}:${id}`);
      if (u !== OWNER) throw Object.assign(new Error("There is no such film."), { status: 404, code: "not_found" });
      return packOf(f);
    },
    file: async (key: string) => { calls.push(`file:${key}`); return blobs.get(key) ?? null; },
  } as unknown as CinemaService;

  async function app(o: { bots?: unknown; service?: CinemaService | null } = {}) {
    const a = Fastify();
    registerCinemaRoutes(a, { rateLimit: {}, bots: o.bots === undefined ? {} : o.bots, service: o.service === undefined ? service : o.service });
    await a.ready();
    return a;
  }

  it("streams the zip to a signed link: the files in order, a missing blob left out, named for the film", async () => {
    const a = await app();
    calls.length = 0;
    const r = await a.inject({ method: "GET", url: signPack(OWNER, "f1") });
    expect(r.statusCode).toBe(200);
    expect(r.headers["content-type"]).toBe("application/zip");
    expect(String(r.headers["content-disposition"])).toContain('attachment; filename="Chai-in-the-Rain-package.zip"');
    expect(String(r.headers["content-disposition"])).toContain("filename*=UTF-8''Chai-in-the-Rain-package.zip");
    const read = readZip(r.rawPayload);
    const names = read.map((e) => e.name);
    expect(names[0]).toBe("README.txt");
    expect(names).toContain("takes/S01.mp4");
    expect(names).not.toContain("takes/S03.mp4");
    expect(names).toContain("timeline.otio");
    expect(read.find((e) => e.name === "takes/S01.mp4")!.bytes.toString()).toBe("bytes of takes/S01.mp4");
    read.forEach((e) => expect(e.crc).toBe(slowCrc(e.bytes)));
    // the film was loaded as its owner, from the key in the link
    expect(calls[0]).toBe(`pack:${OWNER}:f1`);
  });

  it("refuses a tampered link, an expired one, and a file's link", async () => {
    const a = await app();
    const good = signPack(OWNER, "f1");
    // Its signature's first character changed, always to another one: "x" over an "x" was the same link (1 run in 64).
    expect((await a.inject({ method: "GET", url: good.replace(/sig=(.)/, (_m, c: string) => `sig=${c === "x" ? "y" : "x"}`) })).statusCode).toBe(403);
    expect((await a.inject({ method: "GET", url: good.replace("exp=", "exp=1") })).statusCode).toBe(403);
    expect((await a.inject({ method: "GET", url: signPack(OWNER, "f1", { now: Date.now() - 3 * 86_400_000 }) })).statusCode).toBe(403);
    expect((await a.inject({ method: "GET", url: "/v1/cinema/pack/u/x/cinema/films/f1/package.zip" })).statusCode).toBe(403);
    // a file's signature never opens a package
    const asFile = signMedia(packKey(OWNER, "f1")).replace("/v1/cinema/media/", "/v1/cinema/pack/");
    expect((await a.inject({ method: "GET", url: asFile })).statusCode).toBe(403);
    // and a package's signature never opens a file
    const asPack = signPack(OWNER, "f1").replace("/v1/cinema/pack/", "/v1/cinema/media/");
    expect((await a.inject({ method: "GET", url: asPack })).statusCode).toBe(403);
    expect(verifyPack(packKey(OWNER, "f1"), "9999999999999", "nope")).toBe(false);
  });

  it("does not reach another person's film: the link names its owner and a changed name breaks the signature", async () => {
    const a = await app();
    const mine = signPack(OWNER, "f1");
    const theirs = mine.replace(OWNER, "someone-else");
    expect((await a.inject({ method: "GET", url: theirs })).statusCode).toBe(403);
    // a link properly signed for their film is theirs alone: asked as them, there is no such film
    calls.length = 0;
    const r = await a.inject({ method: "GET", url: signPack("someone-else", "f1") });
    expect(r.statusCode).toBe(404);
    expect(r.json().code).toBe("not_found");
    expect(calls).toEqual(["pack:someone-else:f1"]);
  });

  it("answers like every other door when the bot is off", async () => {
    for (const o of [{ bots: null }, { service: null }]) {
      const a = await app(o);
      const r = await a.inject({ method: "GET", url: signPack(OWNER, "f1") });
      expect(r.statusCode).toBe(404);
      expect(r.json().code).toBe("cinema_off");
    }
  });

  it("says so when there is nothing to hand over yet", async () => {
    const empty = { pack: async () => ({ name: "x-package.zip", entries: [], at: 0 }), file: async () => null } as unknown as CinemaService;
    const a = await app({ service: empty });
    const r = await a.inject({ method: "GET", url: signPack(OWNER, "f1") });
    expect(r.statusCode).toBe(404);
  });
});
