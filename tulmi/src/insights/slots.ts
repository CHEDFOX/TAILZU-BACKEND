/**
 * EVERY PLACE A MODEL IS NAMED, AS THIS SERVER IS SET UP RIGHT NOW (docs/insights.md).
 *
 * A SLOT is one such place: a brain tier, Ask's ladder, the writer, a speech engine, cinema's lists, a worker's chain. The map of
 * pipelines (pipelines.ts) names slots at its steps, and this file says which models stand behind each one:
 *
 *   resolveSlots(settings)   pure: the settings that name models in, every slot out. Nothing is asked of the network or the database.
 *   slotsNow()               the same for this process's settings, each slot marked "default" (as the code ships) or "setting" (the
 *                            server's environment changed it), by resolving twice: once as set, once as shipped, and comparing.
 *   slotsAsShipped()         the slots of a server with nothing set and every provider's key in place: what the dashboard shows until
 *                            a server has published its own map.
 *
 * WHERE THE MODELS COME FROM. The tiers from the brain's own table (code/brain/tiers.ts buildTierTable, ladderOf), the engines that
 * hear a recording from the meter's own reading of them (usage/cost.ts fileEngines), cinema's lists from its craft tables. Ask's three
 * ladders, the writer's, Nudj's and the live engine are built here the way agent/llm.ts, pipeline/writing/model.ts,
 * botsBots/planCapture.ts and routes/writing/live-engines.ts build them, because those read the config for themselves and cannot be
 * handed the shipped one: tests/insights-map.test.ts holds each to its original.
 *
 * SHIPPED_MODELS repeats config.ts's defaults for the settings read here, which is what "changed from the default" is measured
 * against. A default changed in config.ts and not here fails the same test, by name.
 *
 * The models that are written into the code with no setting (cinema's one-job models and its music, the moderation model, the live
 * call's transcriber, Recall, the watch check's two) are named here by hand, and so are the two workers' chains: their settings live
 * in their own processes, so what is shown is what they ship with ("shipped"). The test reads each of those names back out of the file
 * it came from.
 */
import { getConfig } from "../config.js";
import { buildTierTable, ladderOf, MODEL_TIERS, type ModelTier } from "../code/brain/tiers.js";
import { IMAGE_CRAFT } from "../cinema/imageModels.js";
import { CRAFT } from "../cinema/models.js";
import { fileEngines, type SttEngine } from "../usage/cost.js";
import type { ModelRef, Slot, Via } from "./types.js";

// ---------------------------------------------------------------------------------------------------------------- the ids

/** Every slot there is. A step in pipelines.ts can name only these. */
export const SLOT_IDS = [
  "tier:tiny", "tier:cheap", "tier:code", "tier:strong", "tier:review", "tier:vision", "tier:indic",
  "ask:text", "ask:picture", "ask:deep", "ask:clip",
  "writer", "portrait", "meet", "notes", "translate", "nudj:text", "nudj:picture",
  "stt:file", "stt:live", "stt:upload", "diarize", "diarize:room", "voice:guess",
  "tts:read", "tts:ask", "realtime", "realtime:words",
  "cinema:picture", "cinema:video", "cinema:lipsync", "cinema:mend", "cinema:enlarge", "cinema:music",
  "dub:hear", "dub:voice", "dub:split", "dub:lips",
  "moderation", "recall", "local:sight", "local:words",
  "worker:mail", "worker:oracle", "worker:oracle-fast", "worker:oracle-embed",
] as const;
export type SlotId = (typeof SLOT_IDS)[number];

// ---------------------------------------------------------------------------------------------------------------- the settings

/** The settings that name a model or choose between engines, and which providers' keys are in place (never the keys themselves). */
export interface ModelSettings {
  CODE_MODEL_TIERS: string;
  CODE_INDIC_MODEL: string;
  AGENT_MODEL: string;
  AGENT_FALLBACK_MODELS: string;
  AGENT_VISION_MODEL: string;
  AGENT_VISION_FALLBACK_MODELS: string;
  AGENT_VISION_DEEP_MODEL: string;
  AGENT_VIDEO_MODEL: string;
  AGENT_VIDEO_FALLBACK_MODELS: string;
  CLEANUP_MODEL: string;
  WRITER_FALLBACK_MODELS: string;
  PORTRAIT_MODEL: string;
  MEET_MODEL: string;
  NOTES_MODEL: string;
  STT_PROVIDER: "openai" | "groq" | "sarvam" | "auto";
  STT_AUTO_INCLUDE_DEEPGRAM: boolean;
  GROQ_STT_MODEL: string;
  OPENAI_STT_MODEL: string;
  OPENAI_STT_VIA_OPENROUTER: boolean;
  SARVAM_STT_MODEL: string;
  DEEPGRAM_STT_MODEL: string;
  STT_LIVE_PROVIDER: "deepgram" | "sarvam" | "openai" | "openrouter";
  STT_LIVE_DUAL: boolean;
  OPENAI_LIVE_STT_MODEL: string;
  OPENROUTER_LIVE_STT_MODEL: string;
  NOTES_DIARIZE_OPENROUTER_MODEL: string;
  NOTES_DIARIZE_MODEL: string;
  NOTES_DIARIZE_OPENAI_MODEL: string;
  ROOM_VOICE_MODEL: string;
  TTS_VIA_OPENROUTER: boolean;
  OPENROUTER_TTS_MODEL: string;
  OPENAI_TTS_MODEL: string;
  ASK_VOICE_MODEL: string;
  OPENAI_REALTIME_MODEL: string;
  DUB_STT_MODELS: string;
  DUB_VOICE_MODELS: string;
  DUB_SEPARATE_MODELS: string;
  DUB_LIPSYNC_MODELS: string;
  keys: { groq: boolean; sarvam: boolean; deepgram: boolean; openai: boolean };
}

/** As the code ships: config.ts's defaults (and pipeline/writing/model.ts's, for the writer's fallbacks), with every provider's key in place. */
export const SHIPPED_MODELS: Readonly<ModelSettings> = {
  CODE_MODEL_TIERS: "",
  CODE_INDIC_MODEL: "",
  AGENT_MODEL: "openai/gpt-6-luna",
  AGENT_FALLBACK_MODELS: "anthropic/claude-haiku-5.5",
  AGENT_VISION_MODEL: "google/gemini-3.1-flash-lite",
  AGENT_VISION_FALLBACK_MODELS: "anthropic/claude-haiku-5.5",
  AGENT_VISION_DEEP_MODEL: "google/gemini-3.1-flash-lite",
  AGENT_VIDEO_MODEL: "google/gemini-3.8-flash",
  AGENT_VIDEO_FALLBACK_MODELS: "google/gemini-3.1-flash-lite",
  CLEANUP_MODEL: "openai/gpt-5.4-mini",
  WRITER_FALLBACK_MODELS: "openai/gpt-5.4-mini,anthropic/claude-haiku-5.5,google/gemini-3.8-flash",
  PORTRAIT_MODEL: "",
  MEET_MODEL: "anthropic/claude-haiku-5.5",
  NOTES_MODEL: "",
  STT_PROVIDER: "groq",
  STT_AUTO_INCLUDE_DEEPGRAM: false,
  GROQ_STT_MODEL: "whisper-large-v3-turbo",
  OPENAI_STT_MODEL: "gpt-4o-mini-transcribe",
  OPENAI_STT_VIA_OPENROUTER: true,
  SARVAM_STT_MODEL: "saaras:v3",
  DEEPGRAM_STT_MODEL: "nova-2",
  STT_LIVE_PROVIDER: "deepgram",
  STT_LIVE_DUAL: true,
  OPENAI_LIVE_STT_MODEL: "gpt-4o-mini-transcribe",
  OPENROUTER_LIVE_STT_MODEL: "openai/gpt-4o-mini-transcribe",
  NOTES_DIARIZE_OPENROUTER_MODEL: "elevenlabs/scribe-v2",
  NOTES_DIARIZE_MODEL: "nova-3",
  NOTES_DIARIZE_OPENAI_MODEL: "gpt-4o-transcribe-diarize",
  ROOM_VOICE_MODEL: "gpt-audio-mini",
  TTS_VIA_OPENROUTER: true,
  OPENROUTER_TTS_MODEL: "elevenlabs/eleven-multilingual-v2",
  OPENAI_TTS_MODEL: "gpt-realtime-2.1-mini",
  ASK_VOICE_MODEL: "elevenlabs/eleven-v4-turbo",
  OPENAI_REALTIME_MODEL: "gpt-realtime-2.1-mini",
  DUB_STT_MODELS: "elevenlabs/scribe-v2,microsoft/mai-transcribe-2.5,fish-audio/transcribe-1-pro",
  DUB_VOICE_MODELS: "fish-audio/s2.1-pro,fish-audio/s2-pro",
  DUB_SEPARATE_MODELS: "bytedance-seed/seed-audio-1-5",
  DUB_LIPSYNC_MODELS: "heygen/heygen-avatar-6,heygen/heygen-avatar-6-turbo",
  keys: { groq: true, sarvam: true, deepgram: true, openai: true },
};

/** The same settings as this process has them. The writer's fallbacks are read where pipeline/writing/model.ts reads them: the environment. */
export function modelSettings(): ModelSettings {
  const c = getConfig();
  const s = (v: string | undefined): string => String(v ?? "").trim();
  return {
    CODE_MODEL_TIERS: s(c.CODE_MODEL_TIERS),
    CODE_INDIC_MODEL: s(c.CODE_INDIC_MODEL),
    AGENT_MODEL: s(c.AGENT_MODEL),
    AGENT_FALLBACK_MODELS: s(c.AGENT_FALLBACK_MODELS),
    AGENT_VISION_MODEL: s(c.AGENT_VISION_MODEL),
    AGENT_VISION_FALLBACK_MODELS: s(c.AGENT_VISION_FALLBACK_MODELS),
    AGENT_VISION_DEEP_MODEL: s(c.AGENT_VISION_DEEP_MODEL),
    AGENT_VIDEO_MODEL: s(c.AGENT_VIDEO_MODEL),
    AGENT_VIDEO_FALLBACK_MODELS: s(c.AGENT_VIDEO_FALLBACK_MODELS),
    CLEANUP_MODEL: s(c.CLEANUP_MODEL),
    WRITER_FALLBACK_MODELS: s(process.env.WRITER_FALLBACK_MODELS ?? SHIPPED_MODELS.WRITER_FALLBACK_MODELS),
    PORTRAIT_MODEL: s(c.PORTRAIT_MODEL),
    MEET_MODEL: s(c.MEET_MODEL),
    NOTES_MODEL: s(c.NOTES_MODEL),
    STT_PROVIDER: c.STT_PROVIDER,
    STT_AUTO_INCLUDE_DEEPGRAM: c.STT_AUTO_INCLUDE_DEEPGRAM,
    GROQ_STT_MODEL: s(c.GROQ_STT_MODEL),
    OPENAI_STT_MODEL: s(c.OPENAI_STT_MODEL),
    OPENAI_STT_VIA_OPENROUTER: c.OPENAI_STT_VIA_OPENROUTER !== false,
    SARVAM_STT_MODEL: s(c.SARVAM_STT_MODEL),
    DEEPGRAM_STT_MODEL: s(c.DEEPGRAM_STT_MODEL),
    STT_LIVE_PROVIDER: c.STT_LIVE_PROVIDER,
    STT_LIVE_DUAL: c.STT_LIVE_DUAL,
    OPENAI_LIVE_STT_MODEL: s(c.OPENAI_LIVE_STT_MODEL),
    OPENROUTER_LIVE_STT_MODEL: s(c.OPENROUTER_LIVE_STT_MODEL),
    NOTES_DIARIZE_OPENROUTER_MODEL: s(c.NOTES_DIARIZE_OPENROUTER_MODEL),
    NOTES_DIARIZE_MODEL: s(c.NOTES_DIARIZE_MODEL),
    NOTES_DIARIZE_OPENAI_MODEL: s(c.NOTES_DIARIZE_OPENAI_MODEL),
    ROOM_VOICE_MODEL: s(c.ROOM_VOICE_MODEL),
    TTS_VIA_OPENROUTER: c.TTS_VIA_OPENROUTER !== false,
    OPENROUTER_TTS_MODEL: s(c.OPENROUTER_TTS_MODEL),
    OPENAI_TTS_MODEL: s(c.OPENAI_TTS_MODEL),
    ASK_VOICE_MODEL: s(c.ASK_VOICE_MODEL),
    OPENAI_REALTIME_MODEL: s(c.OPENAI_REALTIME_MODEL),
    DUB_STT_MODELS: s(c.DUB_STT_MODELS),
    DUB_VOICE_MODELS: s(c.DUB_VOICE_MODELS),
    DUB_SEPARATE_MODELS: s(c.DUB_SEPARATE_MODELS),
    DUB_LIPSYNC_MODELS: s(c.DUB_LIPSYNC_MODELS),
    keys: { groq: !!c.GROQ_API_KEY, sarvam: !!c.SARVAM_API_KEY, deepgram: !!c.DEEPGRAM_API_KEY, openai: !!c.OPENAI_API_KEY },
  };
}

// ---------------------------------------------------------------------------------------------------------------- named in the code

/** Cinema's one-job video models, best first (cinema/models.ts JOBS, by `prefer`). */
export const CINEMA_JOBS = {
  lipsync: ["heygen/avatar-iv", "heygen/heygen-avatar-6", "heygen/heygen-avatar-6-turbo"],
  mend: ["black-forest-labs/flux-video-edit", "runway/aleph-2"],
  enlarge: ["black-forest-labs/flux-video-upscale"],
} as const;
/** Cinema's music and sound: the clip model for thirty seconds or less and every sound, the pro model for longer music (cinema/openrouter.ts). */
export const CINEMA_MUSIC = ["google/lyria-3-clip-preview", "google/lyria-3-pro-preview"] as const;
/** What a failed realtime read is read on once, until OpenAI removes it on 6 January 2027 (pipeline/tts.ts TTS_FALLBACK_MODEL, TTS_FALLBACK_UNTIL_MS). */
export const READ_ALOUD_FALLBACK = { model: "gpt-4o-mini-tts", untilMs: Date.UTC(2027, 0, 6) } as const;
/** The words of a live call, as OpenAI writes them down beside the voice (botsBots/planCallLiveWords.ts STT_MODEL). */
export const LIVE_CALL_WORDS = "gpt-transcribe";
/** The model a post in a space is checked by (botsBots/filter.ts). */
export const MODERATION_MODEL = "omni-moderation-latest";
/** What the meeting bot hears with: Recall's own live transcript (meet/recall.ts). */
export const RECALL_TRANSCRIPT = "recallai_streaming";
/** The watch check's two models, run on our own machine by the media worker (media-worker/fetch_watch_models.py). */
export const WATCH_MODELS = { sight: "Xenova/clip-vit-base-patch32", words: "Xenova/all-MiniLM-L6-v2" } as const;
/** Sribbu's chain as its worker ships (mail-worker/server/config.ts MAIL_MODELS). "@low" is how hard it thinks, not part of the name. */
export const MAIL_CHAIN = "anthropic/claude-sonnet-5.5@low,google/gemini-3.8-flash@low";
/** Chamen's chains as its worker ships under the profile it runs with, "bot" (oracle-worker/app/core/config.py PROFILES). "openai:" is OpenAI asked directly. */
export const ORACLE_CHAINS = {
  chat: "anthropic/claude-sonnet-5.5@low,google/gemini-3.8-flash@low,openai:gpt-6.1-sol@low",
  fast: "anthropic/claude-haiku-5.5,openai:gpt-6-luna,google/gemini-3.1-flash-lite",
  embed: "text-embedding-3-small",
} as const;

// ---------------------------------------------------------------------------------------------------------------- the ladders

/** A comma list or a list of names as a ladder: trimmed, nothing empty, nothing twice. */
function ladder(...parts: Array<string | readonly string[]>): string[] {
  const all = parts.flatMap((p) => (typeof p === "string" ? p.split(",") : [...p])).map((m) => m.trim()).filter(Boolean);
  return all.filter((m, i) => all.indexOf(m) === i);
}

const through = (via: Via) => (id: string): ModelRef => ({ id, via });
const openrouter = through("openrouter");

/** A worker's chain as models: "vendor/model@effort" is OpenRouter's, "openai:model@effort" is OpenAI's own. */
function chain(list: string): ModelRef[] {
  return ladder(list).map((m) => {
    const name = m.replace(/@[a-z]+$/i, "");
    return name.startsWith("openai:") ? { id: name.slice("openai:".length), via: "openai" as const } : openrouter(name);
  });
}

/** OpenAI's recogniser as its endpoint names it: with OpenRouter's "openai/" in front when it goes that way (pipeline/stt/openai.ts sttModelName). */
function openAiRecogniser(s: ModelSettings): ModelRef {
  const bare = s.OPENAI_STT_MODEL.replace(/^openai\//, "");
  if (!s.OPENAI_STT_VIA_OPENROUTER) return { id: bare, via: "openai" };
  return openrouter(s.OPENAI_STT_MODEL.includes("/") ? s.OPENAI_STT_MODEL : `openai/${bare}`);
}

/** The model an engine hears a recording with. */
function recordedBy(engine: SttEngine, s: ModelSettings): ModelRef {
  if (engine === "groq") return { id: s.GROQ_STT_MODEL, via: "groq" };
  if (engine === "sarvam") return { id: s.SARVAM_STT_MODEL, via: "sarvam" };
  if (engine === "deepgram") return { id: s.DEEPGRAM_STT_MODEL, via: "deepgram" };
  return openAiRecogniser(s);
}

const same = (a: ModelRef, b: ModelRef): boolean => a.id === b.id && a.via === b.via;
const key = (set: boolean): string | undefined => (set ? "set" : undefined);

/**
 * The engines that hear one recorded clip, as the meter reads them (fileEngines). "auto" with Sarvam runs every leg at once, so they
 * hear TOGETHER. One engine alone is a ladder: when it fails, the clip goes to OpenAI's recogniser (pipeline/stt.ts).
 */
function fileHearing(s: ModelSettings): Pick<Slot, "how" | "models"> {
  const engines = fileEngines({
    STT_PROVIDER: s.STT_PROVIDER, STT_AUTO_INCLUDE_DEEPGRAM: s.STT_AUTO_INCLUDE_DEEPGRAM,
    GROQ_API_KEY: key(s.keys.groq), SARVAM_API_KEY: key(s.keys.sarvam), DEEPGRAM_API_KEY: key(s.keys.deepgram),
  });
  const models = engines.map((e) => recordedBy(e, s));
  if (models.length > 1) return { how: "together", models };
  const spare = openAiRecogniser(s);
  return { how: "ladder", models: models.some((m) => same(m, spare)) ? models : [...models, spare] };
}

type LiveName = ModelSettings["STT_LIVE_PROVIDER"];

/** Which engine hears live speech (routes/writing/live-engines.ts liveProvider). */
export function liveEngineOf(s: ModelSettings): LiveName {
  if (s.STT_LIVE_PROVIDER === "openrouter") return "openrouter";
  if (s.STT_LIVE_PROVIDER === "sarvam" && s.keys.sarvam) return "sarvam";
  if (s.STT_LIVE_PROVIDER === "openai") return s.OPENAI_STT_VIA_OPENROUTER ? "openrouter" : s.keys.openai ? "openai" : "deepgram";
  return "deepgram";
}

function liveModel(name: LiveName, s: ModelSettings): ModelRef {
  if (name === "sarvam") return { id: s.SARVAM_STT_MODEL, via: "sarvam" };
  if (name === "openai") return { id: s.OPENAI_LIVE_STT_MODEL, via: "openai" };
  if (name === "openrouter") return openrouter(s.OPENROUTER_LIVE_STT_MODEL);
  return { id: s.DEEPGRAM_STT_MODEL || "nova-2", via: "deepgram" };
}

/** The live engine, and the second one that listens silently beside it when STT_LIVE_DUAL is on and it has a key (openShadowEngine). */
function liveHearing(s: ModelSettings): Pick<Slot, "how" | "models"> {
  const first = liveEngineOf(s);
  const other: LiveName = first === "sarvam" ? "deepgram" : "sarvam";
  const beside = s.STT_LIVE_DUAL && (other === "sarvam" ? s.keys.sarvam : s.keys.deepgram);
  return beside ? { how: "together", models: [liveModel(first, s), liveModel(other, s)] } : { how: "ladder", models: [liveModel(first, s)] };
}

/** What reads aloud: OpenRouter's voice by default, and with TTS_VIA_OPENROUTER off OpenAI's, with its one fallback while that model still exists. */
function readAloud(s: ModelSettings, now: number): ModelRef[] {
  if (s.TTS_VIA_OPENROUTER) return [openrouter(s.OPENROUTER_TTS_MODEL)];
  const own: ModelRef = { id: s.OPENAI_TTS_MODEL, via: "openai" };
  const falls = s.OPENAI_TTS_MODEL.toLowerCase().startsWith("gpt-realtime") && now < READ_ALOUD_FALLBACK.untilMs;
  return falls ? [own, { id: READ_ALOUD_FALLBACK.model, via: "openai" }] : [own];
}

const TIER_LABEL: Record<ModelTier, string> = {
  tiny: "Tiny tier", cheap: "Cheap tier", code: "Code tier", strong: "Strong tier", review: "Review tier", vision: "Vision tier", indic: "Indian languages tier",
};

// ---------------------------------------------------------------------------------------------------------------- resolving

type Resolved = Omit<Slot, "from"> & { id: SlotId };

/** Every slot for these settings, in SLOT_IDS' order. `now` only decides whether the read-aloud fallback still exists. */
export function resolveSlots(s: ModelSettings, now: number = Date.now()): Resolved[] {
  const table = buildTierTable({ tiers: s.CODE_MODEL_TIERS, indic: s.CODE_INDIC_MODEL });
  const tiers: Resolved[] = MODEL_TIERS.map((tier) => ({
    id: `tier:${tier}` as SlotId,
    label: TIER_LABEL[tier],
    how: tier === "review" ? "pool" as const : "ladder" as const,
    models: ladderOf(tier, { table }).map(openrouter),
    usdPerMIn: table[tier].usdPerMIn,
    usdPerMOut: table[tier].usdPerMOut,
    setting: tier === "indic" ? "CODE_INDIC_MODEL, CODE_MODEL_TIERS" : "CODE_MODEL_TIERS",
  }));
  const one = (id: SlotId, label: string, how: Slot["how"], models: ModelRef[], setting?: string): Resolved => ({ id, label, how, models, ...(setting ? { setting } : {}) });
  const up = (id: SlotId, label: string, models: string[], setting?: string): Resolved => one(id, label, "ladder", models.map(openrouter), setting);
  const picture = [s.AGENT_VISION_MODEL, s.AGENT_VISION_FALLBACK_MODELS, s.CLEANUP_MODEL];
  const diarizers: ModelRef[] = [openrouter(s.NOTES_DIARIZE_OPENROUTER_MODEL), { id: s.NOTES_DIARIZE_MODEL, via: "deepgram" }, { id: s.NOTES_DIARIZE_OPENAI_MODEL, via: "openai" }];
  const file = fileHearing(s);
  const live = liveHearing(s);
  const slots: Resolved[] = [
    ...tiers,
    // Ask's three ladders (agent/llm.ts modelLadder, visionLadder, videoLadder).
    up("ask:text", "Ask's planner", ladder(s.AGENT_MODEL, s.AGENT_FALLBACK_MODELS, s.CLEANUP_MODEL), "AGENT_MODEL, AGENT_FALLBACK_MODELS, CLEANUP_MODEL"),
    up("ask:picture", "Ask's eyes", ladder(...picture), "AGENT_VISION_MODEL, AGENT_VISION_FALLBACK_MODELS, CLEANUP_MODEL"),
    up("ask:deep", "Ask's eyes, looking closely", ladder(s.AGENT_VISION_DEEP_MODEL, ...picture), "AGENT_VISION_DEEP_MODEL, AGENT_VISION_MODEL, AGENT_VISION_FALLBACK_MODELS, CLEANUP_MODEL"),
    up("ask:clip", "Ask's eyes for a clip", ladder(s.AGENT_VIDEO_MODEL, s.AGENT_VIDEO_FALLBACK_MODELS), "AGENT_VIDEO_MODEL, AGENT_VIDEO_FALLBACK_MODELS"),
    // The writer's door (pipeline/writing/model.ts ladderFor): the model asked for, then the fallbacks.
    up("writer", "The writer", ladder(s.CLEANUP_MODEL, s.WRITER_FALLBACK_MODELS), "CLEANUP_MODEL, WRITER_FALLBACK_MODELS"),
    up("portrait", "The style portrait", ladder(s.PORTRAIT_MODEL || s.CLEANUP_MODEL, s.WRITER_FALLBACK_MODELS), "PORTRAIT_MODEL, CLEANUP_MODEL, WRITER_FALLBACK_MODELS"),
    up("meet", "The meeting brain", ladder(s.MEET_MODEL, s.WRITER_FALLBACK_MODELS), "MEET_MODEL, WRITER_FALLBACK_MODELS"),
    // One model each, asked directly: no fallback stands behind them.
    up("notes", "The note organiser", ladder(s.NOTES_MODEL || s.CLEANUP_MODEL), "NOTES_MODEL, CLEANUP_MODEL"),
    up("translate", "The app's translator", ladder(s.CLEANUP_MODEL), "CLEANUP_MODEL"),
    // Nudj's readers (botsBots/planCapture.ts serverReaders).
    up("nudj:text", "Nudj's reader", ladder(s.CLEANUP_MODEL, s.AGENT_FALLBACK_MODELS), "CLEANUP_MODEL, AGENT_FALLBACK_MODELS"),
    up("nudj:picture", "Nudj's reader for photos", ladder(s.AGENT_VISION_MODEL, s.AGENT_VISION_FALLBACK_MODELS), "AGENT_VISION_MODEL, AGENT_VISION_FALLBACK_MODELS"),
    // Speech heard.
    one("stt:file", "Hearing a recording", file.how, file.models, "STT_PROVIDER, STT_AUTO_INCLUDE_DEEPGRAM, GROQ_STT_MODEL, OPENAI_STT_MODEL, OPENAI_STT_VIA_OPENROUTER, SARVAM_STT_MODEL, DEEPGRAM_STT_MODEL, and which of GROQ_API_KEY, SARVAM_API_KEY, DEEPGRAM_API_KEY are set"),
    one("stt:live", "Hearing live", live.how, live.models, "STT_LIVE_PROVIDER, STT_LIVE_DUAL, DEEPGRAM_STT_MODEL, SARVAM_STT_MODEL, OPENAI_LIVE_STT_MODEL, OPENROUTER_LIVE_STT_MODEL, and which of SARVAM_API_KEY, DEEPGRAM_API_KEY, OPENAI_API_KEY are set"),
    one("stt:upload", "Hearing an uploaded file", "ladder", [{ id: s.DEEPGRAM_STT_MODEL, via: "deepgram" }], "DEEPGRAM_STT_MODEL"),
    one("diarize", "Who said what", "ladder", diarizers, "NOTES_DIARIZE_OPENROUTER_MODEL, NOTES_DIARIZE_MODEL, NOTES_DIARIZE_OPENAI_MODEL"),
    one("diarize:room", "Who said what, in the room", "ladder", [diarizers[2]!, diarizers[0]!, diarizers[1]!], "NOTES_DIARIZE_OPENAI_MODEL, NOTES_DIARIZE_OPENROUTER_MODEL, NOTES_DIARIZE_MODEL"),
    one("voice:guess", "How a voice sounds", "ladder", [{ id: s.ROOM_VOICE_MODEL, via: "openai" }], "ROOM_VOICE_MODEL"),
    // Speech made.
    one("tts:read", "Reading aloud", "ladder", readAloud(s, now), "TTS_VIA_OPENROUTER, OPENROUTER_TTS_MODEL, OPENAI_TTS_MODEL"),
    // Ask's own voice is OpenRouter's to make; with TTS_VIA_OPENROUTER off the same reader as everything else speaks for it (pipeline/tts.ts synthesize).
    one("tts:ask", "Ask's voice", "ladder", s.TTS_VIA_OPENROUTER ? [openrouter(s.ASK_VOICE_MODEL)] : readAloud(s, now), "ASK_VOICE_MODEL, TTS_VIA_OPENROUTER, OPENAI_TTS_MODEL"),
    one("realtime", "The live voice", "ladder", [{ id: s.OPENAI_REALTIME_MODEL, via: "openai" }], "OPENAI_REALTIME_MODEL"),
    one("realtime:words", "Words of a live call", "ladder", [{ id: LIVE_CALL_WORDS, via: "openai" }]),
    // Cinema: the lists as shipped. Which of them a film uses is decided against OpenRouter's live lists when it is made.
    one("cinema:picture", "Picture models", "pool", Object.keys(IMAGE_CRAFT).map(openrouter)),
    one("cinema:video", "Video models", "pool", Object.keys(CRAFT).map(openrouter)),
    up("cinema:lipsync", "Lip-sync models", [...CINEMA_JOBS.lipsync]),
    up("cinema:mend", "Video mending models", [...CINEMA_JOBS.mend]),
    up("cinema:enlarge", "Video enlarging model", [...CINEMA_JOBS.enlarge]),
    one("cinema:music", "Music and sound models", "pool", CINEMA_MUSIC.map(openrouter)),
    up("dub:hear", "Dubbing's ears", ladder(s.DUB_STT_MODELS), "DUB_STT_MODELS"),
    up("dub:voice", "Dubbing's voices", ladder(s.DUB_VOICE_MODELS), "DUB_VOICE_MODELS"),
    up("dub:split", "Splitting a soundtrack", ladder(s.DUB_SEPARATE_MODELS), "DUB_SEPARATE_MODELS"),
    up("dub:lips", "Dubbing's lip-sync", ladder(s.DUB_LIPSYNC_MODELS), "DUB_LIPSYNC_MODELS"),
    // Asked directly, or run by us.
    one("moderation", "The safety check", "ladder", [{ id: MODERATION_MODEL, via: "openai" }]),
    one("recall", "The meeting bot's ears", "ladder", [{ id: RECALL_TRANSCRIPT, via: "recall" }]),
    one("local:sight", "Our own picture reader", "ladder", [{ id: WATCH_MODELS.sight, via: "local" }]),
    one("local:words", "Our own sentence reader", "ladder", [{ id: WATCH_MODELS.words, via: "local" }]),
    // The two workers, as they ship.
    one("worker:mail", "Sribbu's writers", "ladder", chain(MAIL_CHAIN), "MAIL_MODELS"),
    one("worker:oracle", "Chamen's readers", "ladder", chain(ORACLE_CHAINS.chat), "LLM_CHAIN_CHAT, LLM_CHAIN_DEEP"),
    one("worker:oracle-fast", "Chamen's quick helpers", "ladder", chain(ORACLE_CHAINS.fast), "LLM_CHAIN_FAST"),
    one("worker:oracle-embed", "Chamen's index", "ladder", [{ id: ORACLE_CHAINS.embed, via: "openai" }], "ORACLE_EMBED_MODEL"),
  ];
  return slots;
}

const signature = (r: Resolved): string => JSON.stringify([r.how, r.models, r.usdPerMIn ?? null, r.usdPerMOut ?? null]);
const isWorker = (id: SlotId): boolean => id.startsWith("worker:");

/** A server with nothing set: every slot as the code ships it. */
export function slotsAsShipped(now: number = Date.now()): Slot[] {
  return resolveSlots(SHIPPED_MODELS, now).map((r) => ({ ...r, from: isWorker(r.id) ? "shipped" as const : "default" as const }));
}

/**
 * This server's slots. One is from a "setting" when its models, their order, how they are used or its prices are not what ships. For
 * speech that includes a key that is not there: live speech ships with a second engine listening, and a server with no key for it has one.
 */
export function slotsNow(now: number = Date.now()): Slot[] {
  const shipped = new Map(resolveSlots(SHIPPED_MODELS, now).map((r) => [r.id, signature(r)]));
  return resolveSlots(modelSettings(), now).map((r) => ({
    ...r, from: isWorker(r.id) ? "shipped" as const : shipped.get(r.id) === signature(r) ? "default" as const : "setting" as const,
  }));
}
