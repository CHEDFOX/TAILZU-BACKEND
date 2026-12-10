/**
 * THE EDITOR'S PACKAGE: what a working editor, or a producer planning a shoot, is handed for a film, decided from what the film HAS.
 * Pure: it says which files there are and where they go; the route (routes/bots/cinema.ts) fetches each one from the blob store when its
 * turn comes and streams the zip (zip.ts), so the package is never built in memory.
 *
 *   at the storyboard (board, and every status after it)
 *     README.txt, shotlist.csv, board/S03.jpg (each approved still), animatic.mp4 where there is one, voice/S03.mp3
 *   once the film is cut (done, with its film)
 *     also film.mp4, subtitles.srt, takes/S03.mp4 (the chosen take of each shot, whole, as it came, ungraded), alternates/S03_alt1.mp4 (the
 *     other take of a beat that was covered), sound/room.mp3, sound/music.mp3, sound/S03_spot.mp3, and the timelines timeline.otio,
 *     timeline.xml, timeline.fcpxml and timeline.edl
 *
 * A TAKE FILMED AS ONE RUN AND CUT APART (Take.run) is already a take of its own per shot when it is chosen: service.ts stores each piece as
 * its own Take, with its own clip, its own n and its own key, so a chosen piece is handed over exactly as any other take is.
 *
 * NEVER a model's name, a prompt, the checker's numbers, a cost, a provider's job or a person's id: not in a file's name, and not in a word of
 * the text. A file is named for its shot; the package for the film's title.
 */
import type { Film } from "../types.js";
import { edlOf } from "./edl.js";
import { fcp7Of } from "./fcp7.js";
import { fcpxmlOf } from "./fcpxml.js";
import { otioOf } from "./otio.js";
import { altFile, chosenTake, FPS, MUSIC_FILE, reelOf, ROOM_FILE, shotName, takeFile, voiceFile, type Reel, type ReelOpts } from "./reel.js";
import { shotlistOf } from "./shotlist.js";

export type PackEntry = { name: string; text: string } | { name: string; key: string };
/** `at` is when the film last changed, for the date every file in the zip carries (zip.ts), so the same film is the same bytes. */
export interface Pack { name: string; entries: PackEntry[]; at: number }
export type PackOpts = ReelOpts;

/** Statuses from which a storyboard exists to hand over. */
const BOARDED: ReadonlySet<Film["status"]> = new Set(["board", "rendering", "cutting", "done"]);

/** A title as a file name: letters and numbers of any script kept, everything else a dash; never empty. */
export function safeName(title: string): string {
  const s = title.normalize("NFC").replace(/[^\p{L}\p{N}\p{M}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "");
  return s || "film";
}

const extOf = (key: string): string => /\.([A-Za-z0-9]{1,5})$/.exec(key)?.[1]?.toLowerCase() ?? "jpg";

export function packOf(f: Film, o: PackOpts = {}): Pack {
  const title = f.script?.bible.title || "Film";
  const name = `${safeName(title)}-package.zip`;
  if (!f.script || !BOARDED.has(f.status)) return { name, entries: [], at: f.updatedAt };
  const cards = f.script.shots;
  const cut = f.status === "done" && !!f.cut.video;
  const reel = cut ? reelOf(f, o) : null;
  const at = (n: number) => f.shots.find((s) => s.n === n);

  const files: PackEntry[] = [];
  for (const c of cards) {
    const still = at(c.n)?.still;
    if (still) files.push({ name: `board/${shotName(c.n)}.${extOf(still)}`, key: still });
  }
  if (f.cut.animatic) files.push({ name: "animatic.mp4", key: f.cut.animatic });
  for (const c of cards) {
    const voice = at(c.n)?.voice;
    if (c.vo && voice) files.push({ name: voiceFile(c.n), key: voice });
  }
  if (cut) {
    files.push({ name: "film.mp4", key: f.cut.video! });
    if (f.cut.srt) files.push({ name: "subtitles.srt", key: f.cut.srt });
    for (const c of cards) {
      const take = chosenTake(f, c.n);
      if (take) files.push({ name: takeFile(c.n), key: take.video! });
    }
    for (const c of cards) {
      const chosen = chosenTake(f, c.n);
      if (!chosen || !c.cover) continue;
      const others = f.takes
        .filter((t) => t.n === c.n && t.id !== chosen.id && t.status === "done" && t.video && t.verdict?.pass && t.of === chosen.of)
        .sort((a, b) => a.startedAt - b.startedAt);
      others.forEach((t, k) => files.push({ name: altFile(c.n, k + 1), key: t.video! }));
    }
    // The sounds are named by what the timeline uses, so a file is there exactly when a timeline points at it.
    for (const s of reel?.sounds ?? []) {
      if (s.role === "tone" && f.cut.tone && !files.some((x) => x.name === ROOM_FILE)) files.push({ name: ROOM_FILE, key: f.cut.tone });
      if (s.role === "music" && f.cut.music && !files.some((x) => x.name === MUSIC_FILE)) files.push({ name: MUSIC_FILE, key: f.cut.music });
      if (s.role === "spot") {
        const key = /^S(\d+)_spot/.exec(s.file.split("/").pop()!)?.[1];
        const spot = key ? at(Number(key))?.spot : null;
        if (spot) files.push({ name: s.file, key: spot });
      }
    }
  }

  const texts: PackEntry[] = [
    { name: "README.txt", text: readmeOf(f, reel, cut) },
    { name: "shotlist.csv", text: shotlistOf(f, reel) },
  ];
  if (reel) {
    texts.push(
      { name: "timeline.xml", text: fcp7Of(reel) },
      { name: "timeline.otio", text: otioOf(reel) },
      { name: "timeline.fcpxml", text: fcpxmlOf(reel) },
      { name: "timeline.edl", text: edlOf(reel) },
    );
  }
  return { name, entries: [...texts, ...files], at: f.updatedAt };
}

/** Plain words for the person who opens the folder: what is in it, and which file opens in which program. */
function readmeOf(f: Film, reel: Reel | null, cut: boolean): string {
  const title = f.script?.bible.title || "Film";
  const out: string[] = [`${title}`, "", cut ? "THE EDITOR'S PACKAGE" : "THE STORYBOARD PACK", ""];
  if (!cut) {
    out.push(
      "This is the film planned, before it is filmed: use it to plan a shoot, or to see what is coming.",
      "",
      "  shotlist.csv     every shot: size, angle, move, lens, seconds, who and where, what happens, the acting, the light, the lines, the voice-over and the sound. Opens in Excel, Numbers and Sheets.",
      "  board/           the storyboard: one picture for each shot, named for its number (S01, S02 ...).",
      ...(f.cut.animatic ? ["  animatic.mp4     the storyboard held to time with the voice-over over it: the film as it will run."] : []),
      "  voice/           the voice-over of each shot, as a sound file.",
      "",
      "When the film is made and cut, this package grows: every take whole, the sound on its own tracks, and a timeline your editing program opens.",
    );
    return `${out.join("\n")}\n`;
  }
  out.push(
    "Every take at full length, the sound on its own tracks, and a timeline your editing program opens, so you can recut, regrade and finish it yourself.",
    "",
    "WHAT IS HERE",
    "  film.mp4         the film as it was cut: graded, mixed and finished. Watch this first.",
    "  subtitles.srt    its words, timed to be read.",
    "  takes/           the chosen take of every shot, whole, as it came and ungraded (S01.mp4, S02.mp4 ...).",
    "  alternates/      where a beat was filmed two ways, the other take of it.",
    "  voice/           the voice-over of each shot.",
    "  sound/           the room under the film, the music, and the sounds of what is seen: each one whole, at its own level.",
    "  board/           the storyboard pictures, and animatic.mp4 where there is one.",
    "  shotlist.csv     every shot, with where it sits on the timeline.",
    "",
    "WHICH FILE OPENS IN WHICH PROGRAM",
    "  Premiere Pro                  timeline.xml",
    "  DaVinci Resolve               timeline.otio, or timeline.xml",
    "  Final Cut Pro                 timeline.fcpxml",
    "  Avid, and anything else       timeline.edl (the picture only)",
    "",
    "The EDL carries the picture only. The sound is in the OTIO and XML timelines.",
    "",
    "The program may ask, once, where the media is: point it at this folder. The timelines name every file by its path inside the folder, so",
    "keep the folders as they are.",
    "",
    `THE TIMELINE${reel ? ` (${reel.width} x ${reel.height}, ${FPS} frames a second, starting at 01:00:00:00)` : ""}`,
    "  The takes are whole, ungraded, with spare frames at each end beyond what the film uses (the handle): the timeline cuts in and out inside them,",
    "  so you can slide a cut either way. A dissolve is a transition centred on the cut, half a second long, which uses those spare frames.",
    "  Audio tracks:",
    "    A1  the takes' own sound",
    "    A2  the voice-over",
    "    A3  the sounds of what is seen",
    "    A4  the room",
    "    A5  the music",
    "  The room and the music run the whole length of the film. In the finished film they sit under the voice and the mix is levelled; on the",
    "  timeline they are laid at their own level, for you to balance.",
    ...(reel ? [] : ["", "(A take was missing when this package was made, so there is no timeline in it yet.)"]),
  );
  return `${out.join("\n")}\n`;
}
