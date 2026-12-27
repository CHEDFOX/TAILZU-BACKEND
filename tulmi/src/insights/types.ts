/**
 * THE SHAPES OF WHAT THE SERVER TELLS THE TEAM ABOUT ITSELF (docs/insights.md).
 *
 * Two things leave this process for the team's dashboard (Xooteq Mail, "App insights"), both through the database and neither with a
 * word anybody said:
 *
 *   THE MAP     every pipeline as a short row of steps, and the models behind each step as the server is configured right now
 *               (insights/pipelines.ts is the hand-kept map; insights/manifest.ts fills in the models; table insight_manifest)
 *   THE CALLS   how every call to a model ended, counted by day, door, purpose, model and outcome (insights/calls.ts; table
 *               insight_calls). No person, no text, no error message: a count, tokens, dollars and milliseconds.
 *
 * The dashboard keeps a copy of these shapes (xooteq-mail dashboard/server/insights/types.ts). Change both together, and only by adding.
 */

/** Who serves a model: OpenRouter for nearly everything, a provider called directly for speech, a model run on our own machine. */
export type Via = "openrouter" | "openai" | "groq" | "deepgram" | "sarvam" | "recall" | "local";

/** What a step does. "rules" is a step no model takes part in, kept so a pipeline reads whole. */
export type StepKind =
  | "rules" | "text" | "vision" | "speech_in" | "speech_out" | "realtime" | "image" | "video" | "audio" | "moderation" | "embedding";

export interface ModelRef {
  /** The id the provider knows it by ("anthropic/claude-haiku-5.5", "whisper-large-v3-turbo"). */
  id: string;
  via: Via;
}

/** A place a model is named: a brain tier, a setting, a speech engine, a worker's chain. */
export interface Slot {
  /** "tier:cheap", "set:CLEANUP_MODEL", "ask:text", "stt:file", "worker:mail". */
  id: string;
  /** In plain words: "Cheap tier", "The writer". */
  label: string;
  /** ladder: tried in order, the first that answers wins. pool: one is picked. together: all of them hear the same thing. */
  how: "ladder" | "pool" | "together";
  models: ModelRef[];
  /** The prices the meter estimates at when the provider does not report its charge, US dollars a million tokens. */
  usdPerMIn?: number;
  usdPerMOut?: number;
  /** default: as the code ships. setting: a setting on the server changed it. shipped: a worker's own default (its settings are not ours to read). */
  from: "default" | "setting" | "shipped";
  /** The setting(s) that name it. */
  setting?: string;
}

export interface Step {
  /** Stable within its pipeline. */
  id: string;
  /** Two or three words: "Hear the words". */
  name: string;
  /** One plain sentence: what goes in and what comes out. */
  what: string;
  kind: StepKind;
  /** The slot(s) a call here can go to. More than one: which is picked depends on how hard the ask is. Empty for "rules". */
  slots: string[];
  /** The purposes its calls carry, as the token log and the call log record them. A trailing ".*" covers every purpose under it. */
  purposes: string[];
  /** A step that only some asks reach. */
  optional?: boolean;
  /** When an optional step runs, in a few words. */
  when?: string;
}

export interface Pipeline {
  id: string;
  name: string;
  what: string;
  steps: Step[];
}

export interface Area {
  id: string;
  name: string;
  what: string;
  pipelines: Pipeline[];
}

export interface Manifest {
  v: 1;
  /** Which app this is the map of. */
  app: "x0";
  name: string;
  /** The server's version (package.json). */
  version: string;
  /** When this process wrote it, epoch milliseconds: the dashboard reads it as "the server was up then". */
  atMs: number;
  /** Rupees to a dollar as the meter counts (CODE_USD_INR): what turns the paise in you_spend back into dollars. */
  usdInr: number;
  areas: Area[];
  slots: Slot[];
  /** How a purpose is filed under a part of the app (usage/tokens.ts PARTS): a pattern for the lowercased purpose, the task key, its name. */
  parts: { pattern: string; key: string; label: string }[];
  prices: {
    /** A minute heard, per speech engine. */
    sttUsdPerMinute: Record<string, number>;
    /** A million characters read aloud. */
    ttsUsdPerMChars: number;
    /** What a call outside the tiers is estimated at when its charge is not reported. */
    unlisted: { usdPerMIn: number; usdPerMOut: number };
  };
  plans: { freeForAll: boolean; freeMonthUsd: number; liteMonthUsd: number; eliteMonthUsd: number };
  /** Whether this server keeps the call log (insight_calls). */
  callLog: boolean;
}

// ---------------------------------------------------------------------------------------------------------------- the calls

/** Which way a call went to a model. */
export type Door =
  /** code/brain/gateway.ts callModel: Xode, the bots, Talk, the front door, cinema's planning and the rest. */
  | "brain"
  /** agent/llm.ts planStream: Ask on the desktop and the phone. */
  | "ask"
  /** pipeline/writing/model.ts complete: Keylessbord's writing, the meeting brain, the brief. */
  | "writer"
  /** Any other text or picture read through OpenRouter (Nudj's capture, notes, the app's own translations). */
  | "reader"
  /** Speech heard and read aloud. */
  | "speech"
  /** Pictures, video and music made (cinema). */
  | "media";

/**
 * How one try at one model ended.
 *
 *   ok        it answered
 *   failed    the provider refused or broke (status says how: 429, 500, 400 …)
 *   timeout   it did not answer in time
 *   empty     it answered with nothing
 *   gone      the provider says the model is not there any more (retired, renamed, nobody serves it)
 *   invalid   it answered, and not in the shape asked for, twice
 *   stopped   the person stopped it
 *   skipped   it was not asked at all: its breaker was open
 */
export type Outcome = "ok" | "failed" | "timeout" | "empty" | "gone" | "invalid" | "stopped" | "skipped";

/** One try at one model, as a door reports it. Nothing here names a person or carries a word. */
export interface CallNote {
  door: Door;
  /** What the call was for ("talk.reply", "keybot"). */
  purpose: string;
  /** The model asked. */
  model: string;
  outcome: Outcome;
  /** The provider's HTTP status when it refused. */
  status?: number;
  /** True when this model was not the first choice for the call: another was tried before it. */
  fallback?: boolean;
  tokensIn?: number;
  tokensOut?: number;
  /** What it cost, US dollars. */
  usd?: number;
  /** How long it took. */
  ms?: number;
}

/** A day's count for one door, purpose, model, outcome and status: a row of insight_calls. */
export interface CallDay {
  /** The UTC day, "2026-12-27". */
  day: string;
  door: Door;
  purpose: string;
  model: string;
  outcome: Outcome;
  status: number;
  calls: number;
  fallbacks: number;
  tokens_in: number;
  tokens_out: number;
  usd: number;
  ms_total: number;
  /** When the latest of them ended, epoch milliseconds. */
  last_ms: number;
}
