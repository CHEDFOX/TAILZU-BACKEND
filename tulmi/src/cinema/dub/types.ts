/**
 * A DUB, AS IT IS KEPT (docs/dubbing.md). One person's audio or video, made to speak another language in the voices of the people in it,
 * with their mouths moving to the new words where they are seen speaking.
 *
 * The row is the whole job: what was asked (the upload, the language, whether to lip-sync), where it has got to (`step`), and the plan the
 * crew builds as it goes (the voices, the lines, the shots, every take). Each step writes its part of the plan and saves the row before the
 * next starts, so a server that restarts mid-dub carries on from the step it was on rather than starting again or giving up.
 */

/** The crew's steps, in order. A step that has nothing to do for this dub (an audio file has no shots to spot) passes straight through. */
export const DUB_STEPS = ["reading", "separating", "transcribing", "listening", "spotting", "adapting", "casting", "recording", "mixing", "syncing", "finishing"] as const;
export type DubStep = (typeof DUB_STEPS)[number];

/** One word of the original, when it was said, and by whom (the recogniser's speaker label, as text). */
export interface Word { text: string; start: number; end: number; speaker: string }

/** What a take of one line came to. */
export interface Take {
  /** Media key of the recording, trimmed of its silence and fitted to its slot. */
  key: string;
  /** Its length once fitted, in seconds. */
  seconds: number;
  /** How much it was sped up (1 = as recorded; at most MAX_TEMPO). */
  tempo: number;
  /** Where it is placed in the dub, in seconds from the start. */
  at: number;
  /** Times it was recorded (a rewrite or a failed hearing records it again). */
  tries: number;
  /** What the dubbing director heard it say, when it was checked, and whether that passed. */
  heard?: string;
  ok?: boolean;
  /** The level it is put back at, dB, so it sits exactly where the original line sat (set when the voice track is laid down). */
  gain?: number;
  /** The stretches of the original voice it was cloned from (the line itself, and the same person's lines around it), and the speaking
   *  speed asked of the voice model, when it was asked to speak faster rather than be sped up afterwards. */
  ref?: { from: number; to: number }[];
  speed?: number;
}

/** How a line was said, as the dubbing director heard it in the original (cinema/dub/ask.ts listen). */
export interface Feel {
  /** One or two words: "angry", "tender", "amused". */
  emotion: string;
  /** 1 (barely) to 5 (as strong as it gets). */
  intensity: number;
  /** How it is delivered, in a few words for the voice actor: "whispering, slow, a catch in the voice". */
  delivery: string;
  /** A sound made in the line besides words: "laughs", "sighs", "sobs", or "". */
  sound: string;
}

/** One line of the dubbing script: a stretch of one person speaking. */
export interface Line {
  n: number;
  speaker: string;
  start: number;
  end: number;
  /** What was said, in the original language. */
  text: string;
  /** Whether the speaker's mouth is seen while it is said (video only): an "ON" line is adapted and fitted for the lips, an "OFF" line freely. */
  on: boolean;
  /** The shot it falls in (video only), by its number. */
  shot?: number;
  /** The adapted line, in the language of the dub. */
  dub?: string;
  /** How it is performed, for the voice actor: a few English words ("tired, half-laughing"). */
  direction?: string;
  /** How it was said in the original, heard (video and audio alike). */
  feel?: Feel;
  take?: Take;
}

/** One person in it, as the casting director keeps them. */
export interface Speaker {
  id: string;
  /** A name for the person to read: "Voice 1", or a name the script gave them. */
  label: string;
  /** How long they speak in the original, in seconds. */
  seconds: number;
  /** The clip of their own voice the actor's voice is cloned from, and what it says. */
  sample?: { key: string; text: string; seconds: number };
  /** The colour of their recorded voice given to their cloned takes (signal.ts eqMatch, per third-octave band, dB). */
  eq?: number[];
}

/** Where a lip-synced shot has got to. */
export type SyncState = "waiting" | "running" | "done" | "kept" | "failed";

/** One shot of a video: from one cut to the next. */
export interface Shot {
  n: number;
  start: number;
  end: number;
  /** A person is seen speaking in it, close enough for their mouth to read (the spotter's call). */
  on: boolean;
  sync?: {
    state: SyncState;
    model?: string;
    job?: string;
    key?: string;
    /** How alike the synced shot is to the original, 0 to 1 (ffmpeg's SSIM): what tells a re-sync from a new picture. */
    likeness?: number;
    /** The frame offset that lines the synced shot up with the original, and the mouth box (fractions of the frame) that is the only
     *  part of it put back into the clip (signal.ts readSync). */
    offset?: number;
    box?: { x: number; y: number; w: number; h: number };
    /** The mean difference outside the box, in grey levels: what showed the model kept the footage. */
    outside?: number;
    /** The stretch of the clip that was sent and is replaced (its mouth only). */
    span?: { from: number; to: number };
    usd?: number;
    /** Why the original was kept, in words for the person. */
    why?: string;
    startedMs?: number;
  };
}

export interface DubPlan {
  source: { seconds: number; video: boolean; width: number; height: number; hasAudio: boolean; ext: string; language?: string };
  /** The original's sound, read once: the whole mix, and when it could be split, the voices alone and everything else (the M&E bed). */
  stems?: {
    mix: string; voice?: string; bed?: string[]; mode: "stems" | "carve";
    /** How the separated bed lines up with the original where nobody speaks: its lag (seconds, positive when late), the level that
     *  matches it to the original (dB), and how alike they are there (correlation): a bed unlike its original is not used. */
    match?: { lag: number; gain: number; corr: number };
  };
  /** Sounds the recogniser heard that are not words (a laugh, a sigh), kept from the original as they were. */
  events?: { text: string; start: number; end: number }[];
  /** Where the original voices are replaced: the lines, and any longer stretch of voice the recogniser did not write down. Everywhere
   *  else the original sound plays untouched. */
  speech?: { from: number; to: number }[];
  speakers: Speaker[];
  lines: Line[];
  shots: Shot[];
  /** What the person gets. */
  out?: { video?: string; audio: string; srt?: string; voice?: string; master?: string };
  /** The dubbed voices alone, laid at their places (what the mix and the lip-sync are made from). */
  voiceTrack?: string;
  /** Lines already sent back to the adapter to be shortened, so a line is tightened once at most. */
  tightened?: number[];
  /** Lines already recorded again because they were heard wrong, so a line is retaken once at most. */
  retaken?: number[];
  /** What each part cost, in dollars, for the person's page and the caps. */
  usd: Record<string, number>;
  /** Plain sentences for the person about what was done differently ("Two shots kept their original picture: ..."). */
  notes: string[];
}

export type DubState = "working" | "done" | "failed";

export interface DubRow {
  [k: string]: unknown;
  id: string;
  owner_id: string;
  /** The upload it was made from (media store id, the owner's). */
  media_id: string;
  name: string;
  /** The language of the dub (a code from LANGUAGES). */
  language: string;
  lip_sync: boolean;
  state: DubState;
  step: string;
  plan: DubPlan | null;
  error: string;
  paise: number;
  created_ms: number;
  done_ms: number;
}

/**
 * The languages a dub can be made in: the code, its name, and how many characters a second it is spoken at a natural pace (what a line's
 * length is budgeted from: the adapter writes to it, and the editor fits what comes back). The rates are what conversational speech in
 * each language runs at, in its own script; they only need to be close, because the editor measures every take anyway.
 */
export const LANGUAGES: Readonly<Record<string, { name: string; cps: number }>> = {
  en: { name: "English", cps: 14 },
  hi: { name: "Hindi", cps: 13 },
  hinglish: { name: "Hinglish", cps: 14 },
  bn: { name: "Bengali", cps: 13 },
  ta: { name: "Tamil", cps: 14 },
  te: { name: "Telugu", cps: 13 },
  mr: { name: "Marathi", cps: 13 },
  gu: { name: "Gujarati", cps: 13 },
  kn: { name: "Kannada", cps: 14 },
  ml: { name: "Malayalam", cps: 14 },
  pa: { name: "Punjabi", cps: 13 },
  ur: { name: "Urdu", cps: 13 },
  or: { name: "Odia", cps: 13 },
  ne: { name: "Nepali", cps: 13 },
  es: { name: "Spanish", cps: 15 },
  fr: { name: "French", cps: 15 },
  de: { name: "German", cps: 14 },
  it: { name: "Italian", cps: 15 },
  pt: { name: "Portuguese", cps: 15 },
  ru: { name: "Russian", cps: 14 },
  ar: { name: "Arabic", cps: 12 },
  tr: { name: "Turkish", cps: 14 },
  id: { name: "Indonesian", cps: 15 },
  vi: { name: "Vietnamese", cps: 13 },
  th: { name: "Thai", cps: 12 },
  ja: { name: "Japanese", cps: 8 },
  ko: { name: "Korean", cps: 8 },
  zh: { name: "Chinese", cps: 5 },
  nl: { name: "Dutch", cps: 14 },
  pl: { name: "Polish", cps: 14 },
  sv: { name: "Swedish", cps: 14 },
  uk: { name: "Ukrainian", cps: 14 },
  fa: { name: "Persian", cps: 12 },
  sw: { name: "Swahili", cps: 14 },
  fil: { name: "Filipino", cps: 15 },
};

/** A language as the person said it ("tamil", "Tamil", "ta", "தமிழ்" is not read) to its code, or null when we do not dub into it. */
export function languageOf(said: unknown): string | null {
  const s = String(said ?? "").trim().toLowerCase();
  if (!s) return null;
  if (LANGUAGES[s]) return s;
  for (const [code, l] of Object.entries(LANGUAGES)) if (l.name.toLowerCase() === s) return code;
  const alias: Record<string, string> = { mandarin: "zh", tagalog: "fil", farsi: "fa", bangla: "bn", oriya: "or", english_us: "en", castilian: "es" };
  return alias[s.replace(/\s+/g, "_")] ?? null;
}

/** The recogniser's name for a language ("hindi", "hi", "hin") to ours, or "" when it says nothing we know. */
export function languageCode(said: unknown): string {
  const s = String(said ?? "").trim().toLowerCase();
  if (!s) return "";
  const code = languageOf(s);
  if (code) return code;
  const two = s.slice(0, 2);
  const three: Record<string, string> = { hin: "hi", eng: "en", spa: "es", fra: "fr", deu: "de", tam: "ta", tel: "te", ben: "bn", mar: "mr", guj: "gu", kan: "kn", mal: "ml", pan: "pa", urd: "ur", por: "pt", rus: "ru", ara: "ar", jpn: "ja", kor: "ko", zho: "zh", cmn: "zh" };
  return three[s.slice(0, 3)] ?? (LANGUAGES[two] ? two : "");
}

export const DUB_TOPIC = "cinema.dub";
