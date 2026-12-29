/**
 * THE EDIT DESK'S ROWS (docs/edit.md): one project per thing that is edited (a picture, a film, an upload, a song), with every version of
 * it that was ever made. An edit never writes over what it started from: it adds a version, and the project's head says which one is
 * shown. Going back is moving the head, so an edit after going back starts a new branch and loses nothing.
 */
import type { Box, EditOp, Point } from "./ops.js";

export type EditKind = "image" | "video" | "sound";
/** Where what is edited came from. A song starts here, from words, and `motion` here too: a picture brought to life. */
export type EditFrom = "picture" | "film" | "upload" | "song" | "motion";
/** What can be opened: the ones that are something already. */
export type OpenFrom = Exclude<EditFrom, "song" | "motion">;

export interface EditVersion {
  n: number;
  /** The version it was made from; 0 for the first. */
  parent: number;
  key: string;
  type: string;
  /** Length in seconds (0 for a picture) and size in pixels (0 for a sound). */
  seconds: number;
  width: number;
  height: number;
  /** What was done, in a few words for the person ("Cropped to 9:16, brighter"). */
  what: string;
  /** What the person said, when they said it rather than pressed it. */
  words: string;
  at: number;
  /** How big its file is. One made before this was written down has none. */
  bytes?: number;
  /** A song the song model made: what it needs to change it again. */
  song?: SongState;
  /** The edits that made it from its parent, and the uploads they used: what lets it be made again without another one (service.ts restack). */
  ops?: EditOp[];
  files?: string[];
  /** What it is made of. Absent: it is where a line of edits starts. */
  stack?: Stack;
  /** One of several made from the same ask, to choose from: the number of the first of them. */
  take?: number;
  /** A song's or a picture brought to life's: what was asked beside the words, so it can be asked again (cinema/recipes). */
  asked?: { seconds: number; lyrics?: string; instrumental?: boolean };
}

/**
 * The edits a version is made of, oldest first, each by the number of the version it first made; a minus is one that is switched off.
 * `base` is the version they all start from.
 */
export interface Stack { base: number; on: number[] }

/** What the person marked by hand: a part of the picture, a stretch of time, and what their words are for. */
export interface Pick {
  area?: Box;
  shape?: Point[];
  from?: number;
  to?: number;
  /** `words`: what they type is to be put on it. `retype`: it replaces the words `was` in the picture. `lyrics`: it is sung there. */
  as?: "words" | "retype" | "lyrics";
  was?: string;
}

/** A part of a song, or of any sound that changes along the way. */
export interface StudyPart { name: string; from: number; to: number }
/** What the editor shows of one version of a video or a sound (study.ts), kept in a file beside it. */
export interface Study {
  /** The sound's loudness along its length, a letter a step (0 to z). Empty: no sound. */
  peaks: string;
  parts: StudyPart[];
  /** Where a video changes from one shot to the next. */
  cuts: number[];
  /** Its frames on one picture: how many, and how many to a row. */
  strip?: { n: number; cols: number };
}
/** Words found in a picture, and where. */
export interface Found { text: string; area: Box }

/** How a song was made (songs.ts), as long as the sound still comes from it. */
export interface SongState {
  /** The file its memory is in, and how big that is. */
  key: string;
  bytes?: number;
  /** What our own tools did to it since: done again after the next change. */
  since: EditOp[];
  /** Its sections and lyrics, as the model wrote them. */
  plan: string;
  /** How long it was when the model made it. */
  seconds: number;
}

/** A provider's job that was started and not yet fetched, kept so that a server that restarts waits for it instead of paying twice. */
export interface PendingJob { on: "video" | "studio"; id: string; model: string; usd: number; way?: string }

export interface EditJob {
  /** What was said, or "" when tools were pressed. */
  words: string;
  /** Null until what was said has been read into edits. */
  ops: EditOp[] | null;
  /** The uploads given with it, in the order they are named (file 1, file 2). */
  files: string[];
  /** The next edit to do. */
  at: number;
  /** The half-finished work, after the edits already done. */
  key?: string;
  type?: string;
  inside?: SongState;
  /** Song memories put away during this go; the ones no version ends up with are thrown away. */
  kept?: string[];
  pending?: PendingJob | null;
  /** An upload being made ready, before its first version. */
  opening?: boolean;
  /** What to change as soon as it is ready. */
  next?: { words: string; files: string[]; ops?: EditOp[] };
  /** A song to be made from words, instead of a change to one. */
  song?: { style: string; lyrics?: string; instrumental: boolean; seconds: number };
  /** A picture (kept at `key`) to be filmed moving. */
  motion?: { text: string; seconds: number };
  /** What the person is told when it is done. */
  say: string;
  notes: string[];
  /** The part they marked, which what they said is about. */
  pick?: Pick;
  /** How many to make of it, to choose from, and the first one made. */
  takes?: number;
  first?: number;
  /** The same version with other edits on, instead of a new edit: the stack it should have. */
  stack?: Stack;
}

export interface EditRow {
  [k: string]: unknown;
  id: string;
  owner_id: string;
  kind: EditKind;
  name: string;
  origin_kind: EditFrom;
  origin_id: string;
  /** The file the project started from: a film cut again since is a new version when it is next opened. */
  origin_key: string;
  /** `working` while an edit is being made; what was there is shown and safe all the while. */
  state: "working" | "ready";
  /** The version shown. 0 while a song has none yet. */
  head: number;
  versions: EditVersion[];
  job: EditJob | null;
  /** What the desk last said: what it did, or what it needs to know. */
  reply: string;
  error: string;
  paise: number;
  created_ms: number;
  updated_ms: number;
}

/** What an edit works on, in memory between one edit and the next. */
export interface Work { bytes: Buffer; type: string; seconds: number; width: number; height: number; song?: SongState }
