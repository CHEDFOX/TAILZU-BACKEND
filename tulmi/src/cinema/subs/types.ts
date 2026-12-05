/**
 * A SUBTITLE JOB, AS IT IS KEPT (docs/subtitles.md). One person's recording or video, and subtitles for it in the language they want,
 * timed to the words, in files that go straight into an editor, a player or a platform.
 *
 * The row is the whole job: what was asked, where it has got to (`step`), and the plan as it is built (the cues, their translation, the
 * files). Each step saves the row before the next starts, so a server that restarts carries on from the step it was on.
 */
import type { Cue } from "./cues.js";

/** The steps, in order. A step with nothing to do (no translation when it is wanted in the language spoken) passes straight through. */
export const SUB_STEPS = ["reading", "transcribing", "proofreading", "timing", "translating", "finishing"] as const;
export type SubStep = (typeof SUB_STEPS)[number];

/** One subtitle as kept: the cue in the language spoken, and its translation when one was asked for. */
export interface SubCue extends Cue {
  /** The cue in the language asked for (absent when that is the language spoken). */
  tr?: string;
  /** The proofreader corrected the recogniser here (what it heard is `heard`). */
  heard?: string;
}

export interface SubPlan {
  source: { seconds: number; video: boolean; width: number; height: number; fps: number; ext: string; language?: string };
  /** Names, places and words the person said are in it, given to the recogniser and the proofreader so they are spelt right. */
  terms: string[];
  /** The working copy of the sound the recogniser hears (mono 16 kHz). */
  ears?: string;
  cues: SubCue[];
  /** What the person gets. `srt`/`vtt` in the language asked; `original` the language spoken, when it was translated; `video` the
   *  video with the subtitles as tracks they can turn on and off (the picture and sound copied, untouched); `burned` the subtitles drawn
   *  into the picture, for where a track is not shown (Reels, Shorts, WhatsApp). */
  out?: { srt: string; vtt: string; original?: string; originalVtt?: string; video?: string; burned?: string };
  /** What the checks found, for the person's page: how many cues, the fastest read, how many the proofreader corrected. */
  check?: { cues: number; fastestCps: number; corrected: number; translated: number };
  usd: Record<string, number>;
  notes: string[];
}

export type SubState = "working" | "done" | "failed";

export interface SubRow {
  [k: string]: unknown;
  id: string;
  owner_id: string;
  /** The upload it was made from (media store id, the owner's). */
  media_id: string;
  name: string;
  /** The language of the subtitles (a code from LANGUAGES), or "" for the language spoken. */
  language: string;
  /** The language spoken, when the person said (a hint for the recogniser), or "" to have it heard. */
  spoken: string;
  /** Video: also give the subtitles drawn into the picture. */
  burn: boolean;
  state: SubState;
  step: string;
  plan: SubPlan | null;
  error: string;
  paise: number;
  created_ms: number;
  done_ms: number;
}

export const SUBS_TOPIC = "cinema.subs";
