/**
 * Centralised, validated configuration. Everything secret comes from env vars
 * (see ../../.env.example). Nothing is hardcoded.
 *
 * We load .env from the tulmi/ folder first, then fall back to the repo root,
 * so either location works.
 */
import { config as loadEnv } from "dotenv";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { existsSync } from "node:fs";
import { z } from "zod";
import { StretchesUsd } from "./you/usage.js";

/**
 * Whether this is the Cloudflare jobs Worker (jobs/), not the VPS. On a Worker
 * there is no .env beside the source and no file system worth asking, and
 * `import.meta.url` may not be a file address, so none of the loading below is
 * done: the settings come from the Worker's own env (vars and secrets), which
 * jobs/src/env.ts copies into process.env before anything reads them.
 */
export function isWorkerRuntime(): boolean {
  const nav = (globalThis as { navigator?: { userAgent?: string } }).navigator;
  return nav?.userAgent === "Cloudflare-Workers" || process.env.RUNTIME === "worker";
}

/** Where the .env files would be, or null when this module's own address is not a file (a bundle on a Worker). */
function envPaths(): { backendEnv: string; rootEnv: string } | null {
  try {
    const here = dirname(fileURLToPath(import.meta.url));
    return { backendEnv: resolve(here, "..", ".env"), rootEnv: resolve(here, "..", "..", ".env") };
  } catch {
    return null;
  }
}

/**
 * A TEST RUN NEVER READS THE DEPLOYMENT'S .env.
 *
 * Every test file declares the handful of variables it needs and assumes
 * nothing else is set. That assumption held only because the machines we ran
 * on happened to have no .env beside the source. On the server, which does,
 * the same suite read the live configuration and 56 tests failed — not
 * because anything was broken, but because they were answering a different
 * question than the one they were written to ask.
 *
 * Two of those were worth more than a red line. The stores fall back to an
 * in-memory map when Supabase is disabled, and that map is what the store
 * tests are written against; a real SUPABASE_SERVICE_KEY in the environment
 * silently swapped it for the production database, so `npm test` began
 * writing rows to it. It was caught by the foreign key — the ids in the
 * tests are not UUIDs — which is luck, not a design. And the entitlement
 * tests upsert against a table that grants paid access.
 *
 * So the file is skipped under the runner rather than documented around. A
 * test asks about the code; if it can also read the deployment, it is asking
 * about the deployment too, and the answer stops meaning anything.
 */
export function envFileToLoad(where: {
  underTest: boolean;
  backendEnv?: boolean;
  rootEnv?: boolean;
}): "backend" | "root" | "default" | "none" {
  if (where.underTest) return "none";
  if (where.backendEnv) return "backend";
  if (where.rootEnv) return "root";
  return "default";
}

const paths = isWorkerRuntime() ? null : envPaths();
if (paths) {
  const source = envFileToLoad({
    underTest: !!process.env.VITEST,
    backendEnv: existsSync(paths.backendEnv),
    rootEnv: existsSync(paths.rootEnv),
  });

  if (source === "backend") loadEnv({ path: paths.backendEnv });
  else if (source === "root") loadEnv({ path: paths.rootEnv });
  else if (source === "default") loadEnv(); // process env / default lookup
  // "none" — under the runner. process.env as the test file left it.
}

const bool = (def: boolean) =>
  z
    .string()
    .optional()
    .transform((v) => (v == null ? def : v.toLowerCase() === "true"));

/**
 * A setting whose own default must win over a blank line in the .env. dotenv reads `KEY=` as "", and zod's `.default()` only fills in
 * what is missing: a template copied with the line left empty would otherwise hand the code an empty address or an empty price table.
 */
const orDefault = (def: string) => z.preprocess((v) => (v == null || String(v).trim() === "" ? undefined : v), z.string().trim().default(def));

/** A plan's five stretches in US dollars, as written ("4,8,6,10,7"): five positive amounts, or the config fails at boot with the setting named. */
const stretchesUsd = (def: string) => z.preprocess((v) => (v == null || String(v).trim() === "" ? def : v), StretchesUsd);

/** ASK_SITE as the site reads it: "soon" or "live", and "off" for anything else. */
export function askSite(v: unknown): "off" | "soon" | "live" {
  const s = String(v ?? "").trim().toLowerCase();
  return s === "soon" || s === "live" ? s : "off";
}

/** One OAuth client registered with a vendor in advance (CONNECTOR_OAUTH_CLIENTS). */
export interface ConnectorOAuthClient { client_id: string; client_secret?: string; issuer: string }

const OAuthClientSchema = z.object({
  client_id: z.string().min(1),
  client_secret: z.string().min(1).optional(),
  issuer: z.string().url().refine((u) => u.startsWith("https://"), "https only"),
});

/**
 * CONNECTOR_OAUTH_CLIENTS, read. Bad JSON is ignored whole and an entry that
 * is not {client_id, client_secret?, issuer} is ignored alone, each with a
 * warning that names the id and never the value (it holds a secret).
 */
export function connectorOAuthClients(raw: string | undefined, warn: (line: string) => void = (l) => console.warn(l)): Record<string, ConnectorOAuthClient> {
  if (!raw?.trim()) return {};
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { parsed = null; }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    warn("[config] CONNECTOR_OAUTH_CLIENTS is not a JSON object of {id: {client_id, client_secret?, issuer}}: it is ignored, so no app has a pre-registered client.");
    return {};
  }
  const out: Record<string, ConnectorOAuthClient> = {};
  for (const [id, value] of Object.entries(parsed)) {
    const ok = OAuthClientSchema.safeParse(value);
    if (ok.success) out[id.trim().toLowerCase()] = ok.data;
    else warn(`[config] CONNECTOR_OAUTH_CLIENTS["${id.slice(0, 40)}"] needs client_id and an https issuer (client_secret is optional): that entry is ignored.`);
  }
  return out;
}

/** The reader's User-Agent when WEB_BOT_UA is not set (or is not a usable header value). */
export const DEFAULT_WEB_BOT_UA = "Mozilla/5.0 (compatible; TailzuBot/1.0; +https://x0bot.com/bot)";

const EnvSchema = z.object({
  // --- Speech-to-text provider ---
  // "groq" (default) runs whisper-large-v3-turbo — fast, cheap, and returns
  // per-segment confidence (no_speech_prob / avg_logprob) that we use to drop
  // hallucinated segments, which is why it's the deployed default. "openai"
  // (gpt-4o-transcribe) is an alternative with strong ~100-language coverage
  // but no per-segment confidence signal.
  // "auto" (recommended when SARVAM_API_KEY is set) runs the Indic specialist
  // and the global generalist CONCURRENTLY and keeps the better transcript —
  // Sarvam when the speech is Indic or code-mixed, Whisper otherwise. That's
  // how we serve a worldwide audience without ever asking the user what
  // language they're about to speak (you can't route by language before you
  // know it). Costs two STT calls; latency is the slower of the two, not the
  // sum. Pin a single provider to trade quality for that cost.
  //
  // "sarvam" (Saarika) alone is India-first: purpose-built for Indian
  // languages and code-mixed speech, auto-detecting the language itself
  // (language_code=unknown). Falls back to Whisper if a call fails.
  STT_PROVIDER: z.enum(["openai", "groq", "sarvam", "auto"]).default("groq"),

  // Sarvam (used when STT_PROVIDER=sarvam).
  SARVAM_API_KEY: z.string().optional(),
  SARVAM_API_URL: z.string().default("https://api.sarvam.ai"),
  // saaras:v3 is Sarvam's current model and what /speech-to-text defaults to;
  // saarika:v1/v2/flash are deprecated and saarika:v2.5 is legacy and on its
  // way out. v3 also carries the mode parameter below.
  SARVAM_STT_MODEL: z.string().default("saaras:v3"),
  // What v3 should DO with the audio. "transcribe" keeps the user's own
  // language — never leave this unset, or a translating default turns Marathi
  // into English. "codemix" is worth A/B-ing for Hinglish.
  SARVAM_STT_MODE: z.enum(["transcribe", "codemix", "translit", "verbatim"]).default("transcribe"),
  // Sarvam's STREAMING endpoint (live dictation). Separate from the REST URL
  // above; override if their WS path changes.
  SARVAM_WS_URL: z.string().default("wss://api.sarvam.ai/speech-to-text/ws"),

  // Which engine backs LIVE dictation (/v1/transcribe-stream). Server-side, so
  // switching is a VPS config change and never an app update: the phone's wire
  // protocol is identical either way.
  //
  // THIS DECIDES THE LIVE PARTIALS, not the final text. Deepgram, because it
  // is the only one of the two that covers the whole world: Sarvam is built
  // for 22 Indian languages plus English and has no French, Spanish, German,
  // Japanese or Arabic at all. Making it primary would have fixed Hindi by
  // breaking every language it does not speak.
  //
  // The Indic fix lives in STT_LIVE_DUAL below instead, which is the same
  // answer the one-shot path already reached: run both, decide afterwards.
  // WHICH ENGINE LEADS IS NO LONGER DECIDED HERE. This names who streams the
  // partials the user watches while talking; which reading is KEPT is decided
  // by the text, on script where there is one and on the words where there is
  // not (see leadsOnScript and readsAsRomanHindi). Romanized Hinglish used to
  // be the exception that rode on this value, which made recognition quality
  // depend on a guess about traffic — and a guess is wrong for everybody on
  // the other side of it.
  //
  // So this is a latency and cost choice, not a quality one. Leave it unless
  // you have a reason about the partials specifically.
  // "openai" streams through OpenAI's realtime transcription with
  // OPENAI_API_KEY, the same key the one-shot path uses (see OPENAI_LIVE_*).
  STT_LIVE_PROVIDER: z.enum(["deepgram", "sarvam", "openai", "openrouter"]).default("deepgram"),
  /**
   * Live dictation through OpenRouter (STT_LIVE_PROVIDER=openrouter, or =openai while OPENAI_STT_VIA_OPENROUTER is on): near-live
   * captions made by transcribing the line so far every ~1.2 s, a pause committing it (routes/writing/live-engines.ts openOpenRouter).
   */
  OPENROUTER_LIVE_STT_MODEL: z.string().default("openai/gpt-4o-mini-transcribe"),

  // Run BOTH live engines: the one named above streams to the user, the other
  // listens silently, and the two transcripts are reconciled at stop.
  //
  // ON BY DEFAULT, because off is what made the keyboard mic worse than the
  // in-app mic on Indian languages. The in-app mic posts a clip to
  // /v1/transcribe-clean, where STT_PROVIDER=auto already runs both engines and
  // keeps the Indic reading. The keyboard mic streams, and streaming ran one
  // engine — Deepgram, the weaker of the two exactly where the flagship
  // language lives. Same speaker, same sentence, worse transcript, purely for
  // reaching for the keyboard instead of the app.
  //
  // Costs two live STT streams for the same audio. STT is cents-per-hour and
  // far cheaper than the LLM call that follows it; set false to halve it and
  // accept one engine's blind spots. Without SARVAM_API_KEY there is no second
  // engine to open and this is a no-op.
  // bool(), not z.coerce.boolean(): coerce runs Boolean("false"), which is
  // TRUE. Every other flag in this file already uses the helper; these two did
  // not, so STT_LIVE_DUAL=false in a .env was silently ignored — and with the
  // default now true, that would have been an operator unable to turn off the
  // second stream they are paying for.
  STT_LIVE_DUAL: bool(true),

  /**
   * Judge each transcript against the voice measured in its audio
   * (pipeline/speechPresence.ts, speechGate.ts): no voice, no text. Its
   * thresholds were tuned on generated audio; if real quiet speech is ever
   * lost to it, SPEECH_MEASURE=false in .env turns the measurement off at
   * once — the phrase lists and the second engine still guard — while the
   * thresholds are retuned.
   */
  SPEECH_MEASURE: bool(true),

  /**
   * How many ordinary refines pass before the portrait is rewritten from them.
   *
   * The portrait used to move only on deliberate training, which most people
   * do a handful of times and then never again — so it froze at whatever six
   * taps had taught it while months of real evidence went past unread.
   *
   * Twelve is a working default, not a measured one: often enough that a new
   * user is recognised within a session or two, rare enough that the roll-up
   * costs one extra LLM call per dozen refines and never lands on the user's
   * path. Set to 0 to turn the whole thing off and learn only from training.
   */
  /**
   * Silence that ends a sitting, in minutes.
   *
   * The portrait is rewritten once per session, at the START of the next one:
   * the first refine after a gap this long reads back everything from the
   * session that just finished. No timers, no background jobs — the user
   * coming back IS the trigger.
   *
   * One consequence, stated because it is easy to be surprised by: the very
   * last session before someone stops using the app is not rolled up until
   * they return. Nothing is lost, it just waits.
   */
  PORTRAIT_SESSION_GAP_MINUTES: z.coerce.number().int().min(1).default(30),
  /** Backstop for a session that never ends — someone dictating all afternoon
   *  would otherwise never hit a gap. 0 disables ordinary-use learning. */
  PORTRAIT_LEARN_EVERY: z.coerce.number().int().min(0).default(12),
  /** How many recent messages the roll-up reads. Enough for a habit to repeat
   *  in, short enough that last month's mood does not outvote this week. */
  PORTRAIT_LEARN_WINDOW: z.coerce.number().int().min(6).max(200).default(40),

  // Add Deepgram's pre-recorded API as a THIRD candidate in STT_PROVIDER=auto.
  // Opt-in: a third opinion costs a third call (no extra latency — the legs run
  // in parallel) but its gain is smaller than Sarvam + Whisper together, and it
  // widens the failure surface. Turn on to A/B it.
  STT_AUTO_INCLUDE_DEEPGRAM: bool(false),

  // OpenAI STT (used when STT_PROVIDER=openai). gpt-4o-mini-transcribe is the
  // efficient default; gpt-4o-transcribe is the most accurate, at about twice
  // the price; whisper-1 is the legacy.
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_STT_MODEL: z.string().default("gpt-4o-mini-transcribe"),
  /**
   * OPENAI'S RECOGNISER, THROUGH OPENROUTER (pipeline/stt/openai.ts). OpenRouter serves OpenAI's own transcription models on the same
   * /audio/transcriptions call (openai/gpt-4o-transcribe, openai/gpt-4o-mini-transcribe, openai/whisper-1), billed to OPENROUTER_API_KEY,
   * the key every model call here already uses. So STT_PROVIDER=openai needs no OpenAI account of its own: on 22 Nov an OpenAI account with
   * no credits answered every dictation 429, the SDK saw it as a reset mid-upload, and every word anyone said failed. Checked the same day
   * against OpenRouter with webm, a language and a vocabulary prompt. false goes to api.openai.com on OPENAI_API_KEY, as before.
   */
  OPENAI_STT_VIA_OPENROUTER: bool(true),
  // Live dictation through OpenAI (STT_LIVE_PROVIDER=openai): the realtime
  // API in transcription mode. The mini model is the efficient one: about
  // half the price of gpt-4o-transcribe and faster to each word.
  OPENAI_LIVE_STT_MODEL: z.string().default("gpt-4o-mini-transcribe"),
  OPENAI_REALTIME_URL: z.string().default("wss://api.openai.com/v1/realtime?intent=transcription"),
  // The realtime API's message shapes: "ga" (current) or "beta" (the older
  // transcription_session.update, sent with the OpenAI-Beta header). Switch
  // only if OpenAI refuses the session with the other.
  OPENAI_REALTIME_PROTOCOL: z.enum(["ga", "beta"]).default("ga"),
  // How long a stopped live session waits for its last words before closing.
  OPENAI_LIVE_FLUSH_MS: z.coerce.number().default(4000),
  // The silence that ends a turn on OpenAI's live recognizer. Each turn is
  // transcribed on its own and comes back as a sentence, capital and full
  // stop included, so every breath longer than this became a full stop in
  // the middle of what they were saying. It was 500 ms; 800 lets a speaker
  // think mid-sentence. Its text only arrives when a turn ends, so a longer
  // one also means the live captions come in fewer, larger pieces.
  OPENAI_LIVE_SILENCE_MS: z.coerce.number().int().min(200).max(3000).default(800),

  // Groq STT (used when STT_PROVIDER=groq).
  GROQ_API_KEY: z.string().optional(),
  GROQ_STT_MODEL: z.string().default("whisper-large-v3-turbo"),

  // Deepgram (used by the WS /v1/transcribe-stream route for live dictation —
  // not the one-shot /v1/transcribe-clean path, which uses STT_PROVIDER above).
  // Optional: without it the live route returns a "not configured" error and
  // the app's fallback REST transcribe still works.
  DEEPGRAM_API_KEY: z.string().optional(),
  // Live-STT model. Default nova-2 (general). Swap to a noise-tuned variant
  // (e.g. nova-2-meeting for far-field/multi-speaker rooms) via env without a
  // code change if real-world capture proves noisy.
  DEEPGRAM_STT_MODEL: z.string().default("nova-2"),
  // Live-STT language. Empty (the default) = "multi", Deepgram's multilingual
  // + code-switching mode, which is what we always want: the backend detects
  // the language, we never pin it from user input. Set a code here ONLY to
  // force one language for debugging or an A/B.
  DEEPGRAM_LANGUAGE: z.string().default(""),

  // OpenRouter (cleanup) — required to run the pipeline.
  // Model slug follows OpenRouter's naming: "<vendor>/<model>". Swap this via
  // env (CLEANUP_MODEL=...) without a code change. Current default is picked
  // for a good speed × quality × price balance for short cleanup / drafting.
  OPENROUTER_API_KEY: z.string().min(1, "OPENROUTER_API_KEY is required"),
  CLEANUP_MODEL: z.string().default("openai/gpt-5.4-mini"),
  /**
   * Model for the style portrait, separate from the refiner's.
   *
   * The two jobs pull in opposite directions. Refining runs while the user
   * waits with their thumb still on the mic, many times a day, and wants the
   * fastest model that writes well. The portrait runs rarely, off the user's
   * path, and is read by every refine that follows — a worse portrait is a
   * worse keyboard for weeks, so it is worth a slower, stronger model.
   *
   * Defaults to CLEANUP_MODEL so nothing changes until it is set.
   */
  PORTRAIT_MODEL: z.string().default(""),
  /**
   * Model that organises a desktop note (src/notes/organise.ts). A note is
   * written once, after the meeting, and read for weeks, so it can afford a
   * stronger model than the refiner. Defaults to CLEANUP_MODEL.
   */
  NOTES_MODEL: z.string().default(""),
  /** Deepgram model for telling a note's speakers apart (src/notes/speakers.ts). */
  NOTES_DIARIZE_MODEL: z.string().default("nova-3"),
  /** OpenAI's model for the same, used when Deepgram is not configured or
   *  fails. Empty = do not use OpenAI for it. */
  NOTES_DIARIZE_OPENAI_MODEL: z.string().default("gpt-4o-transcribe-diarize"),
  /** A meeting in the room (src/room): the audio model that hears each speaker's voice for a guess of male, female or unclear. Empty: none. */
  ROOM_VOICE_MODEL: z.string().default("gpt-audio-mini"),
  /** In-person meetings (src/room): on for everyone, or off. */
  ROOM: bool(true),
  /**
   * WHO SAID WHAT, THROUGH OPENROUTER (notes/speakers.ts diarizeOpenRouter): asked first, on OPENROUTER_API_KEY. ElevenLabs' Scribe labels
   * every word with its speaker — on 22 Nov it split a two-voice exchange line for line where nova-3 called it all one speaker. Empty
   * turns it off, and Deepgram, then OpenAI, are asked as before.
   */
  NOTES_DIARIZE_OPENROUTER_MODEL: z.string().default("elevenlabs/scribe-v2"),
  /**
   * ASK, THE ON-SCREEN AGENT (POST /v1/agent, src/agent).
   *
   * The model plans one step at a time over a list of the front window's
   * elements, and someone is watching the guide wait for its first line, so
   * this is the fastest model that follows a line protocol, with reasoning
   * off. Measured on the first chunk, a non-reasoning model answers in under
   * a second where a thinking one took seven.
   *
   * The fallbacks are tried in order, then CLEANUP_MODEL, and only when a
   * call fails before it has written anything (an HTTP error or the timeout):
   * once a line has gone to the device the step belongs to that model.
   */
  AGENT_MODEL: z.string().default("openai/gpt-6-luna"),
  /** Comma-separated. */
  AGENT_FALLBACK_MODELS: z.string().default("anthropic/claude-haiku-5.5"),
  /** Per model call: to the first written character, and then between one piece and the next (llm.ts keeps a ceiling over the whole). */
  AGENT_TIMEOUT_MS: z.coerce.number().int().min(500).max(60_000).default(6000),
  /** Steps in one run, counted from 0. Past it a step is refused. */
  AGENT_MAX_STEPS: z.coerce.number().int().min(1).max(50).default(12),
  /** Actions one step may carry to a desktop that runs a batch (capability "ActionBatch"): fills and typing, then one press. 1: one. */
  AGENT_BATCH_MAX: z.coerce.number().int().min(1).max(8).default(5),
  /** Opening an app other than the one in front asks first. Off: opening changes nothing, and what follows is checked. */
  AGENT_CONFIRM_OPEN: bool(false),
  /** A long job (docs/long-jobs.md): a run that carries a plan's ledger may take this many steps. */
  AGENT_JOB_MAX_STEPS: z.coerce.number().int().min(1).max(300).default(60),
  /** Elements one step may send. The device stops its walk at the same number. */
  AGENT_MAX_ELEMENTS: z.coerce.number().int().min(10).max(1000).default(250),
  /**
   * The screen as it reaches the prompt (element lines plus window text), in
   * characters. 250 elements with their labels and values come to about 12k;
   * past twice that a client is sending something other than a window.
   */
  AGENT_SCREEN_MAX_CHARS: z.coerce.number().int().min(1000).default(24_000),
  /**
   * The picture path: a question about something drawn ("explain this
   * equation", "what does this chart show") comes with ONE picture of it, and
   * is answered by a model that can see, sentence by sentence as it writes.
   * Its own ladder, by the text path's rules: the fallbacks in order, then
   * CLEANUP_MODEL, each only when the one before failed before writing
   * anything, and no model twice. Every model on it must take an image.
   *
   * Chosen on speed, measured on the VPS with one picture question asked of
   * each model in turn: with latency
   * routing this one reached its first sentence in 2.1 s and never took more
   * than 2.4 s in 8 runs, about twice as fast as the fallback (4.6 s, 6.1 s
   * at worst), and drew more marks. One that reads pictures better took
   * 4.2 s, and 15 s at worst. It can turn its thinking off, so it starts
   * writing at once.
   *
   * 6 December 2026: that model (google/gemini-2.5-flash) was retired by
   * OpenRouter (404), so every picture question was paying one failed call
   * before the fallback answered. It is replaced by the same family's live
   * small model (google/gemini-3.1-flash-lite), which also turns its thinking
   * off: asked a picture question four times from a dev box it reached its
   * first word in 0.5 to 0.8 s and was right each time. The numbers above are
   * the old model's.
   */
  AGENT_VISION_MODEL: z.string().default("google/gemini-3.1-flash-lite"),
  /** Comma-separated. */
  AGENT_VISION_FALLBACK_MODELS: z.string().default("anthropic/claude-haiku-5.5"),
  /**
   * Asked to go step by step, in detail, or to walk them through it: room
   * for a longer answer, tried first, with the ordinary vision ladder under
   * it. The same model as AGENT_VISION_MODEL, given more to write: a worked
   * answer is still read as it arrives, and a slower model would make its
   * first sentence wait.
   */
  AGENT_VISION_DEEP_MODEL: z.string().default("google/gemini-3.1-flash-lite"),
  /**
   * A picture question that wants weighing up ("should I buy these?", "is this a scam?", "which of these is better?"): tried first, thinking,
   * with the ordinary vision ladder under it. Not the fastest model to a first word: on these a quick shrug costs the person far more than two
   * seconds. Chosen on the question that showed it, asked over and over of the real step: with thinking on it looks the
   * thing up by its name, reads what buyers say and gives a verdict with its reasons.
   */
  AGENT_VISION_WEIGH_MODEL: z.string().default("anthropic/claude-haiku-5.5"),
  /**
   * OpenRouter's provider routing for picture questions: among the providers
   * serving the model, ask the one that sorts first. "latency" is the one
   * soonest to its first token, and measured it cut the primary's worst first
   * sentence from 4.6 s to 2.4 s, at no extra cost. "throughput" and "price"
   * are OpenRouter's other two; "" sends no preference, and OpenRouter
   * balances the load as it likes. Any other value is sent as no preference
   * too (llm.providerSortOf), since a field OpenRouter cannot read would be
   * refused on every picture question.
   */
  AGENT_VISION_PROVIDER_SORT: z.string().default("latency"),
  /**
   * Per vision call: to its first written character, and then between one
   * chunk and the next. Not the whole stream, as the text path's is: a
   * worked answer takes longer than this to write, and cutting it at a fixed
   * time would end it mid-step. A picture takes longer to read than a list,
   * so this is longer than AGENT_TIMEOUT_MS.
   */
  AGENT_VISION_TIMEOUT_MS: z.coerce.number().int().min(500).max(60_000).default(9000),
  /** The one picture a step may carry, in bytes; above it is a 413. A
   *  1024-pixel JPEG of a window is 100–300 KB, so this is far past fair. */
  AGENT_IMAGE_MAX_BYTES: z.coerce.number().int().min(10_000).max(20_000_000).default(2_000_000),
  /**
   * THE CLIP PATH: a question about something moving on screen ("what's
   * happening in this video?") comes with a few seconds of the window in
   * place of one picture (the desktop's desktop.agent.videoSeconds, 6 by
   * default, at most 960 pixels a side and 4 frames a second), with the
   * computer's own sound when it could be heard. It goes to a model that
   * watches: a Gemini Flash that lists "video" among its input modalities on
   * OpenRouter (GET /api/v1/models), given as a `video_url` content part with
   * a data: URL (llm.ts, prompt.ts agentVideoContent). Checked by a real call
   * with a 3-second VP8/Opus WebM: it described both the test pattern and the
   * tone. Then each of AGENT_VIDEO_FALLBACK_MODELS, which must take video too;
   * there is no CLEANUP_MODEL under this ladder, as there is under the
   * picture's, because a model that cannot watch would answer about nothing.
   */
  AGENT_VIDEO_MODEL: z.string().default("google/gemini-3.8-flash"),
  /** Comma-separated; each must list "video" in its input modalities. */
  AGENT_VIDEO_FALLBACK_MODELS: z.string().default("google/gemini-3.1-flash-lite"),
  /**
   * Per clip call, to its first written character and then chunk to chunk,
   * as AGENT_VISION_TIMEOUT_MS is for a picture. Longer: a model reads every
   * frame and the sound before it writes a word (a 6-second clip is about
   * 1,500 tokens of video on Gemini 2.5 Flash, measured), and the device
   * gives a whole run a minute.
   */
  AGENT_VIDEO_TIMEOUT_MS: z.coerce.number().int().min(500).max(60_000).default(20_000),
  /** The one clip a step may carry, in bytes; above it is a 413. Six seconds
   *  at 960 pixels and 4 frames a second in VP8 is well under 2 MB; the
   *  desktop falls back to the still picture above its own cap, which is
   *  this one (desktop.agent.videoMaxBytes). */
  AGENT_VIDEO_MAX_BYTES: z.coerce.number().int().min(100_000).max(20_000_000).default(8_000_000),
  /**
   * Marks one step may draw on the screen (DRAW lines: a box, an arrow, a
   * numbered place). The model is asked for six at most; past this it is
   * scribbling, and the rest are dropped. 0 turns drawing off.
   */
  AGENT_DRAW_MAX: z.coerce.number().int().min(0).max(50).default(12),
  /**
   * ASK'S FLOW INSTRUCTIONS (agent/flow.ts, the `flow` event): the server decides how a run goes for a desktop that asks.
   * Off: no flow event is sent, and every desktop decides as it did before. The defaults are what the desktop did.
   *   LISTEN_AFTER   kinds of answer after which a conversation listens again (question, command, words, picture);
   *                  a kind left out closes the card after its answer
   *   IDLE_MS        how long the reopened microphone waits for words
   *   TRUST_COMMANDS a command with nothing that pays or deletes is their yes for its ordinary steps
   *   MEDIA          ask for a clip or a picture when the words want one; CLIP_SECONDS long
   *   SIGHT          look for any question about how the screen looks (flow.ts wantsSight) and tell the planner it may ask to
   *                  look or watch (prompt.ts sightNote); false: only a named picture or video, as it was
   *   VIDEO_APPS     comma-separated players a "what's happening?" is a clip in; empty is the built-in list
   *   ASK_REPLY_MIC  "open" or "key" for an ASK's answer; empty leaves it to the desktop
   */
  AGENT_FLOW: bool(true),
  AGENT_FLOW_LISTEN_AFTER: z.string().default("question,command,words,picture"),
  AGENT_FLOW_IDLE_MS: z.coerce.number().int().min(1000).max(600_000).default(120_000),
  AGENT_FLOW_TRUST_COMMANDS: bool(true),
  AGENT_FLOW_MEDIA: bool(true),
  AGENT_FLOW_SIGHT: bool(true),
  AGENT_FLOW_CLIP_SECONDS: z.coerce.number().int().min(1).max(30).default(6),
  AGENT_FLOW_VIDEO_APPS: z.string().default(""),
  AGENT_FLOW_ASK_REPLY_MIC: z.enum(["", "open", "key"]).default(""),
  /**
   * Ask's own bucket, apart from the app's: a run is several requests a few
   * seconds apart, and it must never be the reason dictation gets a 429.
   */
  AGENT_RATE_LIMIT_MAX: z.coerce.number().default(60),
  AGENT_RATE_LIMIT_WINDOW_MS: z.coerce.number().default(60_000),
  /**
   * A question to Ask spoken on the live stream (its start message says
   * purpose "ask"), in seconds of audio from its first word. The desktop stops
   * listening for one at desktop.agent.listenMaxMs (experience/desktopFlags.ts,
   * a minute); past twice that it is not a question, and the stream ends there
   * with what it heard.
   */
  AGENT_STREAM_MAX_SECONDS: z.coerce.number().int().min(1).max(900).default(120),
  /**
   * And how long such a stream may wait for that first word. Between two
   * questions of a conversation the desktop keeps the microphone open (two
   * minutes, ten at the very most) and streams all of it. Counted into the
   * length above, the quiet used the question up: thirty seconds after an
   * answer the stream was cut, and whoever spoke then was not heard.
   */
  AGENT_STREAM_WAIT_SECONDS: z.coerce.number().int().min(1).max(900).default(610),
  /**
   * The run ledger (src/runs, migration 0019): one row for every Ask run, on
   * the desktop and the phone, and one for every planner call in it, with
   * what OpenRouter charged. Phone follow-ups (a question back waiting for
   * its answer) are kept there too, so a restart or a second server does not
   * lose them. Off (the default) keeps all of it in this process's memory
   * instead, as the follow-ups were kept before; receipts are sent either
   * way. Turn it on only once 0019 is applied and the privacy policy that
   * says what the ledger keeps (sections 1.2, 4, 10.4 and 11.4) is the one
   * people are shown, on the published site as well as here (DEPLOY.md).
   */
  AGENT_RUN_LEDGER: bool(false),

  // --- Connected apps (src/connectors): Ask acts in the person's own apps ---
  /**
   * The whole feature. Off by default, and while it is off nothing changes:
   * Ask's planner gets exactly the prompt it always did and the /v1/connectors
   * and /v1/tasks routes answer "off". Turning it on also needs
   * CONNECTOR_TOKEN_KEY, migration 0017 and at least one id below.
   */
  CONNECTORS: bool(false),
  /**
   * People's own servers (src/servers, docs/servers.md): connected with one line on the server or over SSH, looked at freely and
   * changed only after a yes to the exact change. Needs CONNECTORS, CONNECTOR_TOKEN_KEY and migration 0146. Off: the routes answer
   * 404 servers_off, no code is made for a server, and the app is not in anybody's list.
   */
  SERVERS: bool(false),
  /**
   * Gmail, read only (src/connectors/google/gmail.ts, docs/gmail.md): "any mail from the bank?". Needs CONNECTORS and the Google sign-in the
   * other Google apps use. Google calls its permission restricted: until its review and a yearly security check are passed, at most 100
   * people can connect it, each past a warning. So off, and while it is off it is in nobody's list and the privacy page does not name it.
   */
  GMAIL_READ: bool(false),
  /**
   * Ask's "This computer" (connectors/device.ts): the person's own files on a desktop that offers them, found, opened and
   * tidied there. Needs no account, key or migration, so it is on whether CONNECTORS is or not; false turns it off.
   */
  AGENT_DEVICE_FILES: bool(true),
  /** Ask may look things up on the web in the middle of a step (its SEARCH line, agent/webLookup.ts). Each general web search counts against WEB_SEARCH_DAILY. */
  AGENT_WEB_SEARCH: bool(true),
  /** What Ask did on their computer stands in Activities (shell/events.ts noteDid): 200 characters of what they said and the words it ended with, 90 days. Never from a private window, a private app or with memory off. */
  ACTIVITY_ASKS: bool(true),
  /** Ask may hand a task to one of the person's bots (its BOT line, agent/botDoor.ts), through the front door, as the one key's dictation does. Needs BOTS and FRONT_DOOR. */
  AGENT_BOTS: bool(true),
  /**
   * Ask THINKS on a task on a computer (agent/run.ts thinkFor): the way through an app (where it keeps what is needed, often
   * not on the screen yet) is worked out, not guessed. Each do-step is given AGENT_THINK_EFFORT; a step after one that failed
   * or changed nothing, AGENT_STUCK_EFFORT. AGENT_THINK_STEPS "first" gives AGENT_THINK_EFFORT only to a task's first move
   * (the rest are written at once, as before). "none" turns either effort off. Questions about the screen and the phone never
   * think. A step that thinks may take up to AGENT_THINK_TIMEOUT_MS before the ladder moves on, in place of AGENT_TIMEOUT_MS
   * (or the picture path's own).
   */
  AGENT_THINK_EFFORT: z.enum(["none", "minimal", "low", "medium", "high"]).default("low"),
  AGENT_STUCK_EFFORT: z.enum(["none", "minimal", "low", "medium", "high"]).default("medium"),
  /** How hard a lesson on the board (agent/lesson.ts) is thought through before it is written. */
  AGENT_LESSON_EFFORT: z.enum(["low", "medium", "high"]).default("medium"),
  /** A drawing on their screen (agent/sketch.ts) thinks this much before it draws: a circle needs none and never reaches a model. */
  AGENT_SKETCH_EFFORT: z.enum(["low", "medium", "high"]).default("low"),
  /** A task of several parts, or a long one, thinks this much at its first move, where the whole way is worked out. */
  AGENT_HARD_EFFORT: z.enum(["none", "minimal", "low", "medium", "high"]).default("medium"),
  AGENT_THINK_STEPS: z.enum(["all", "first"]).default("all"),
  AGENT_THINK_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60_000).default(25_000),
  /**
   * Which catalog apps (src/connectors/catalog.ts) people may connect, comma
   * separated ("notion,linear"). Every catalog entry ships disabled because its
   * vendor endpoint has to be tried against the live service first; naming an
   * id here is the statement that this was done. An unknown id does nothing.
   */
  CONNECTORS_ENABLED_IDS: z.string().default(""),
  /**
   * Enabled apps shown only to testers (CONNECTORS_TESTERS) while their vendor
   * reviews them. Google asks that scopes it has not verified stay off
   * production traffic: anyone else tapping Connect would meet Google's
   * unverified-app screen and use up the 100-user allowance. So, while Google
   * reviews: google-calendar,google-tasks. Empty once approved: every enabled
   * app is then shown to everyone.
   */
  CONNECTORS_TESTER_ONLY_IDS: z.string().default(""),
  /** The sign-in emails that see those apps, comma-separated. */
  CONNECTORS_TESTERS: z.string().default(""),
  /**
   * 32 random bytes, base64 (openssl rand -base64 32). Encrypts every stored
   * token (AES-256-GCM) and signs the sign-in state. Without it the server
   * refuses to store a token, so connecting fails instead of saving a secret
   * in the clear. Changing it disconnects everyone: stored tokens no longer open.
   */
  CONNECTOR_TOKEN_KEY: z.string().optional(),
  /**
   * Where an app sends the person back after they sign in. Must be the address
   * of this server's GET /v1/connectors/callback, and must be reachable from
   * their browser; it is what is registered with each vendor.
   */
  CONNECTOR_REDIRECT_URL: z.string().default("https://api.x0bot.com/v1/connectors/callback"),
  /**
   * Tailzu's published identity for signing in to MCP apps (a client ID
   * metadata document, "CIMD"): the URL is itself the client id, and an auth
   * server that supports it reads who we are and where we may send people
   * back from the document there, instead of us registering a fresh client
   * with every app. This server serves that document at
   * /oauth/client-metadata.json, built from CONNECTOR_REDIRECT_URL, so the
   * default is right for production. A staging server needs its own URL (its
   * own host) or "" to switch it off: an auth server only sends people back to
   * a redirect the document lists, exactly.
   */
  CONNECTOR_CLIENT_METADATA_URL: z.string().default("https://api.x0bot.com/oauth/client-metadata.json"),
  /**
   * OAuth clients registered with a vendor in advance, for the apps that
   * offer no other way in (GitHub, Asana: catalog entries marked
   * preRegistered). JSON, by catalog id:
   *   {"github":{"client_id":"...","client_secret":"...","issuer":"https://github.com/login/oauth"}}
   * `issuer` is the auth server the client belongs to; the client is never
   * shown to any other. The secret lives here and nowhere else: never in the
   * catalog, a log or a reply. Bad JSON is warned about and ignored, so those
   * apps answer "not set up" instead of the server not starting.
   */
  CONNECTOR_OAUTH_CLIENTS: z.string().optional(),
  /**
   * Apps a person adds themselves, by pasting an MCP server's address
   * (POST /v1/connectors/custom, migration 0018). Off by default: they are
   * servers nobody here has read, so they get the strict sign-in, cleaned and
   * pinned tool lists and a yes for anything not plainly a read (see
   * src/connectors/hygiene.ts). Off means their rows are not read at all; on
   * needs CONNECTORS too. One switch for everyone for now, so it can later
   * become a paid-plan perk in one place (routes/connectors/connectorsCustom.ts). While
   * on, the server also keeps More apps, its copy of the official MCP
   * Registry, synced every 12 hours (connectors/registry.ts).
   */
  CUSTOM_CONNECTORS: bool(false),
  /** How many apps one person may add by link. */
  CUSTOM_CONNECTORS_MAX: z.coerce.number().int().min(0).max(100).default(10),
  /**
   * The Google apps in Connected apps (google-calendar, google-docs and the
   * rest) sign in with a WEB OAuth client in the same Google Cloud project the
   * Google sign-in already uses, so there is one consent screen to keep and
   * nothing new to verify as a company. A client of its own ("Tailzu Connected
   * apps") is best: the sign-in client's secret lives in Supabase's Google
   * provider, and resetting it there would break sign-in. This is that client's id. Google has no
   * dynamic client registration (unlike the MCP apps), so our own client is
   * the only way in. The client must list CONNECTOR_REDIRECT_URL as an
   * authorized redirect URI. Sign-in itself never asks for these scopes: they
   * are asked only when someone taps Connect on a Google app.
   */
  GOOGLE_CONNECT_CLIENT_ID: z.string().optional(),
  /**
   * That client's secret. Google's token endpoint wants it even with PKCE on a
   * web client. Server-side only: it is never sent to a device, a log or an
   * error message. Without both values the Google apps list but cannot connect.
   */
  GOOGLE_CONNECT_CLIENT_SECRET: z.string().optional(),
  /**
   * YouTube's search in Connected apps (the always-on "youtube" app,
   * connectors/google/youtube.ts) reads YouTube's public search results with
   * this key, so it asks nobody for a Google permission: an API key from the
   * same Google Cloud project, restricted to YouTube Data API v3 (and to this
   * server's address). Each search costs 100 of the project's 10,000 quota
   * units a day, shared by everyone, so about 100 searches a day until Google
   * raises it. Without it, or once the day's are spent, a search opens
   * YouTube's own search for the same words instead (the play hand-off), so
   * nothing breaks. Server-side only: never sent to a device, a log or a reply.
   */
  YOUTUBE_API_KEY: z.string().optional(),
  // --- Xode (src/code): connect GitHub, add a project, work on a branch ---
  /**
   * The whole feature. Off by default, and while it is off every /v1/code/*
   * route answers 404 { code: "code_off" }. On, but with the GitHub App below
   * not set up, they answer 503 { code: "not_configured" }. Needs migration
   * 0020 and CONNECTOR_TOKEN_KEY (the sign-in state is signed with it).
   * Setup, with a ready-made App manifest, is in docs/github-app.md.
   */
  CODE_GITHUB: bool(false),
  /** The GitHub App's numeric id. Only the fallback for the client id below, as the JWT's issuer. */
  GITHUB_APP_ID: z.string().optional(),
  /** The App's URL name (github.com/apps/<slug>): the install link is https://github.com/apps/<slug>/installations/new. */
  GITHUB_APP_SLUG: z.string().optional(),
  /** The App's client id ("Iv23..."). It is the JWT's `iss` and the OAuth client of the install step. */
  GITHUB_APP_CLIENT_ID: z.string().optional(),
  /**
   * The App's client secret, to turn the code GitHub sends back after an
   * install into proof of who the person is. Server-side only: never sent to
   * a device, a log or an error message.
   */
  GITHUB_APP_CLIENT_SECRET: z.string().optional(),
  /**
   * The App's private key, to sign the short-lived JWT every installation
   * token is minted with. Raw PEM, or base64 of the PEM (an env file cannot
   * hold newlines); `\n` escapes are turned back into newlines. Whoever holds
   * it can act on every repo the App is installed on: keep it with the other
   * secrets, never in a log or a reply.
   */
  GITHUB_APP_PRIVATE_KEY: z.string().optional(),
  /** The secret GitHub signs its webhooks with (X-Hub-Signature-256). With none, the webhook refuses everything. */
  GITHUB_APP_WEBHOOK_SECRET: z.string().optional(),
  /**
   * "Sign in with GitHub" for Xode: a second way to connect that needs
   * no App install. It is a classic GitHub OAuth App, so its token reaches all
   * the person's repos; Tailzu's own limits make that safe (src/code/oauth.ts:
   * only repos added as projects, push access re-checked before every write,
   * revoked on disconnect, on account delete and after 30 days unused). Off by
   * default, and the kill switch: while it is false no stored token is ever
   * used, and the sign-in routes answer 404 { code: "oauth_off" }. Needs
   * CODE_GITHUB, migration 0021 and CONNECTOR_TOKEN_KEY (tokens are stored
   * encrypted under it). Setup is in docs/github-app.md.
   */
  CODE_GITHUB_OAUTH: bool(false),
  /** The OAuth App's client id. Separate from the GitHub App's. */
  GITHUB_OAUTH_CLIENT_ID: z.string().optional(),
  /** The OAuth App's client secret. Server-side only: never sent to a device, a log or an error message. */
  GITHUB_OAUTH_CLIENT_SECRET: z.string().optional(),
  /**
   * WHO THE CODE BOT IS IN GIT. Every commit it makes, through either way of
   * connecting, has this name and email as its AUTHOR (the committer stays
   * whoever GitHub says the token is), and its message ends with a
   * Co-authored-by line for the person it worked for. Default "Blip" and
   * "blip@x0bot.com". For the avatar to show on GitHub, make a GitHub
   * account for the bot, and use that account's noreply address here
   * (<id>+<login>@users.noreply.github.com): docs/github-app.md. A value that
   * is empty, or has `<`, `>` or a line break in it, is ignored for the default.
   */
  CODE_BOT_NAME: z.string().optional(),
  CODE_BOT_EMAIL: z.string().optional(),
  /**
   * THE JOB ROUTER'S GITHUB ALLOWANCE (src/code/jobs, docs/code-router.md). A
   * coding job's steps that need a computer run on the cheapest place there is:
   * the person's own PC, then GitHub's free computers (GitHub Actions), then
   * paid compute under the person's own rule. GitHub gives a free plan 2,000
   * Actions minutes a month, shared with everything else the person runs
   * there, so Tailzu counts only its own use against this number and keeps a
   * tenth of it back. Set it to 0 to never use GitHub's free computers, or to
   * the person's plan's allowance if it is bigger. Needs migration 0023.
   */
  CODE_GITHUB_FREE_MINUTES: z.coerce.number().int().min(0).default(2000),
  /**
   * THE AUDIENCE OF THE IDENTITY TOKEN A STEP ON GITHUB'S FREE COMPUTERS REPORTS WITH
   * (src/code/jobs/githubActions.ts, docs/github-app.md section 9). The script
   * on the person's runner asks GitHub for an OIDC token for this audience and
   * sends it with its result to POST /v1/code/runner/gh-result; the server
   * accepts the result only if the token's audience is exactly this (and it
   * was signed by GitHub, for the right repo, branch, commit and workflow).
   * Any word works; it only has to be the same on both ends, which it is,
   * since the server writes it into the step. Change it and steps already out
   * are refused (they run again).
   */
  CODE_RUNNER_OIDC_AUDIENCE: z.string().trim().min(1).max(100).default("tailzu"),
  /**
   * THE CODE BOT'S MODELS (src/code/brain, docs/code-brain.md). Every call the
   * bot's brain makes names a TIER, not a model: tiny (classify and route),
   * cheap (search, summarise, index), code (normal code writing), strong
   * (plans and hard or risky changes), review (always a different model family
   * from the writer), vision, and indic (Indian-language wording). Each tier is
   * a ladder of OpenRouter model slugs, tried in order when a call fails before
   * it answers, with its own output limit, reasoning level, timeout and price
   * estimate. The defaults are in code/brain/tiers.ts.
   *
   * CODE_MODEL_TIERS changes them without a deploy: a JSON object keyed by
   * tier, each value any of { models, maxTokens, reasoning, timeoutMs,
   * usdPerMIn, usdPerMOut }, merged over that tier's defaults. A `models` list
   * replaces the ladder, it does not add to it. For example
   *   {"code":{"models":["deepseek/deepseek-v4.1-flash"],"reasoning":"high"}}
   * A value that does not parse, or a tier with a field the code does not know,
   * is ignored with a warning at the first call, never a crash.
   *
   * CODE_INDIC_MODEL is the first model of the indic tier; without it the indic
   * tier is the cheap tier's ladder. CODE_MODEL_TIERS still wins over it.
   *
   * CODE_USD_INR turns what OpenRouter charges (US dollars) into the paise a job
   * is budgeted in: 88 rupees to the dollar unless set. It is THE rate: the usage
   * meter turns the plans' dollars (USAGE_*_USD) into paise with it too, so the
   * meter counts dollars whatever it is set to.
   */
  CODE_MODEL_TIERS: z.string().optional(),
  CODE_INDIC_MODEL: z.string().trim().optional(),
  CODE_USD_INR: z.coerce.number().positive().max(10_000).default(88),
  /**
   * THE PROJECT BRAIN (src/code/project, docs/code-project-brain.md): when a
   * person adds a repo as a project, Tailzu reads it and keeps an accurate,
   * cheap-to-query understanding of it (files, symbols, routes, what a person
   * sees, tests, conventions, hot spots, features), and keeps it fresh from
   * GitHub's push webhook. Off by default: it needs migration 0028, and the
   * routes POST/GET /v1/code/projects/:id/brain answer 404 { code: "brain_off" }
   * while it is off. Needs CODE_GITHUB.
   *
   * CODE_IMPORT_BUDGET_PAISE caps what the cheap model may cost for one project's
   * first import, in paise (1,000, ten rupees, unless set). When it is spent the
   * lines already written are kept, the build says summaries "partial", and
   * everything learned without a model stands. An incremental build gets a fifth
   * of it. 0 turns the model off for the brain altogether.
   */
  CODE_PROJECT_BRAIN: bool(false),
  CODE_IMPORT_BUDGET_PAISE: z.coerce.number().int().min(0).max(1_000_000).default(1000),
  /**
   * TREE-SITTER FOR THE PROJECT BRAIN (src/code/project/treesitter, docs/code-project-brain.md): symbols, routes, imports, the names a file refers
   * to and the text a person reads are read with a real parser (web-tree-sitter, one WebAssembly grammar per language, loaded when a repo has a
   * file in that language) instead of regular expressions. On by default. false makes every build read with the regexes, which are also what runs
   * for any language whose grammar is not loaded (the Cloudflare Worker carries only some) and for a file the parser gives up on.
   */
  CODE_TREE_SITTER: bool(true),
  /** A job's commit carries the project map of the code as it leaves it (.xode/map.json and .xode/MAP.md: code/project/mapupdate.ts). */
  CODE_PROJECT_MAP_FILES: bool(false),
  CODE_CHAT_LOOK: bool(true),
  // A project's chat is one loop (code/chat/converse.ts): the project card in front of it, reading, a job and a question back as tools; no router.
  CODE_CHAT_AGENT: bool(true),
  /**
   * HOW THE CODE AGENT TREATS ITS OLD TOOL RESULTS (src/code/agent/mask.ts, context.ts, docs/code-agent.md): "mask" replaces the output of a result that is
   * older than the last six by a one-line placeholder and keeps the model's own actions, with no model call; "summary" drops those turns and has the cheap
   * tier fold them into a running summary; "hybrid" masks and folds the oldest ten masked turns into the summary once there are twenty; "transcript" keeps every
   * result whole until they pass a size, then masks the oldest in a batch (a free-form job's default). A job keeps the strategy it started with.
   * Unset: a free-form job's transcript, else the default in agent/types.ts (CONTEXT_STRATEGY_DEFAULT). Set it to compare them (the e2e harness does).
   */
  /**
   * A FIX IS PROVED BY A TEST OF ITS OWN (src/code/agent/phases.ts testWanted, principle code.prove): before the checks run on a change to source with no test staged, the
   * agent is asked, once and within budget, for one small focused test of the behaviour it changed (the edge case the task names). On by default; set it to false to
   * compare a run with and without the round (the e2e harness can).
   */
  CODE_PROVE_FIX: bool(true),
  /** A model of another family reads a plain job's diff before the pull request is marked ready (code/agent/review.ts). */
  CODE_JOB_REVIEW: bool(true),
  /** Scheduled code work: a project's own standing job, started by the clock (code/schedule, docs/code-schedule.md). */
  CODE_SCHEDULES: bool(false),
  /**
   * /safety: a person's check of their own project for weak spots, and the fixing of what they pick (code/safety, docs/code-safety.md). Off by default;
   * CODE_SAFETY_USERS, a comma-separated list of account ids, is the stage before everyone, as SCREEN_DRAW_USERS is.
   */
  CODE_SAFETY: bool(false),
  CODE_SAFETY_USERS: orDefault(""),
  /** The most one check, or one fixing of what it found, may spend, in paise. */
  CODE_SAFETY_BUDGET_MAX_PAISE: z.coerce.number().int().min(2_500).max(1_000_000).default(60_000),
  CODE_CONTEXT_STRATEGY: z.preprocess((v) => (typeof v === "string" && v.trim() ? v.trim().toLowerCase() : undefined), z.enum(["mask", "summary", "hybrid", "transcript"]).optional()),
  /**
   * HOW A NEW CODE JOB IS WORKED WHEN NEITHER THE JOB NOR ITS PROJECT SAYS (src/code/agent/orchestrator.ts enqueue, docs/code-agent.md): "freeform" (the
   * default: the model reads, runs and edits in its own order, with the locate funnel offered as a tool and as hints, inside the same rails) or "guided" (the
   * phases in order: locate, plan, work on the planned files, verify). Kept so the two can be compared (the e2e harness's tailzu-phased contestant).
   */
  CODE_JOB_MODE: z.preprocess((v) => (typeof v === "string" && v.trim() ? v.trim().toLowerCase() : undefined), z.enum(["freeform", "guided"]).optional()),
  /**
   * HOW HARD A FREE-FORM JOB'S MODEL THINKS, TURN BY TURN (src/code/agent/effort.ts): "high" (every work turn at its tier's level) or "adaptive" (the tier's
   * level when a turn decides something: understanding the task, after a failure or an answer, the review before done; "low" when it carries out a decision:
   * reading, searching, applying an edit after the first one). The router's tiers and models are the same either way.
   */
  CODE_EFFORT: z.preprocess((v) => (typeof v === "string" && v.trim() ? v.trim().toLowerCase() : undefined), z.enum(["adaptive", "high"]).default("high")),
  /**
   * ARTIFACTS (src/artifacts, docs/artifacts.md): live things a bot makes and the person sees and clicks in the app, like other assistants' artifacts: a page,
   * a React component, SVG, a diagram, markdown. They run in the viewer (the viewer/ package, a site of its own, in a sandbox with no network);
   * this server keeps them, their versions, what they save while they run, and makes the changes cheaply (an edit of one element sends a
   * model only that element, on the cheap tier). Off by default: it needs migration 0032, and every /v1/artifacts route answers
   * 404 { code: "artifacts_off" } while it is off. Not tied to Xode, but a Code project makes an artifact look like the project
   * (needs CODE_GITHUB and CODE_PROJECT_BRAIN for that part).
   *
   * ARTIFACT_DAILY_PAISE is what one person's edits, fixes and makings may cost in a day, in paise (2,000, twenty rupees, unless set).
   * ARTIFACT_ASK_DAILY_PAISE is what an artifact asking the bot may cost the PERSON WHO OPENED IT in a day (500, five rupees): never the
   * owner's money. 0 turns the model off for that part.
   */
  ARTIFACTS: bool(false),
  ARTIFACT_DAILY_PAISE: z.coerce.number().int().min(0).max(10_000_000).default(2000),
  ARTIFACT_ASK_DAILY_PAISE: z.coerce.number().int().min(0).max(10_000_000).default(500),
  /**
   * THE FRONT DOOR (src/front, docs/front-door.md): one smart entry point for a message. POST /v1/ask with {message, ...} understands it, picks
   * the answer's shape (a visual when one explains faster), and sends it down the cheapest path that can do it. Off by default: with it off
   * that body answers 404 { code: "front_door_off" } and /v1/ask keeps answering the desktop's {question, screenContent} exactly as before.
   * Needs migration 0033 only for the decision log and what it teaches (without it the log is the memory twin's, lost on a restart).
   *
   * FRONT_DAILY_PAISE is what the front door itself may spend on one person's messages in a day (1,500 paise, fifteen rupees): the small
   * model that reads a message, the replies, the research, the plans. Jobs have their own budgets and artifacts their own daily cap.
   */
  FRONT_DOOR: bool(false),
  FRONT_DAILY_PAISE: z.coerce.number().int().min(0).max(10_000_000).default(1500),
  /**
   * MEDIA AND FILES INGESTION (src/media, docs/media.md): a person attaches a PDF, an office file, a spreadsheet, a picture, a recording, a video or a zip,
   * and a question about it is answered from the part of it that matters. Off by default: it needs migration 0036_media.sql (NOT 0035,
   * which is the Code bot's brain refs and has nothing to do with this), and with it off the front door's attachment registry keeps its
   * "coming soon" for those kinds and every /v1/files route answers 404 { code: "media_off" }.
   *
   * MEDIA_WORKER_URL / MEDIA_WORKER_SECRET: the Python worker (media-worker/) that reads office files (MarkItDown), hard PDFs (Docling), makes pictures
   * smaller and cuts a video into key frames and a sound track (ffmpeg). https, or http on a private address; every call is HMAC-signed with the secret
   * (SECRET: .env only, 32+ characters, the same on both sides). Without it PDFs with a text layer, CSV, text, code, zip, pictures and sound still work.
   *
   * R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET: the Cloudflare R2 bucket the bytes of a file are kept in (S3 API, signed by
   * src/media/sigv4.ts). R2_SECRET_ACCESS_KEY is a SECRET: .env only. Without all four, files are read and their text kept but their bytes are not.
   *
   * MEDIA_KEEP_DAYS: how long a file is kept unless the person keeps it (30).
   *
   * MEDIA_LINK_SECRET (SECRET: .env only): signs the links the apps draw a person's own uploaded picture by (media/link.ts: the
   * picture on the ask, and in the chat once sent). When not set, a secret is made at each start; the links are made fresh each
   * time a screen is drawn, so nothing breaks, but with more than one server set it so each one opens the others' links.
   */
  MEDIA_INGEST: bool(false),
  MEDIA_LINK_SECRET: z.string().optional(),
  MEDIA_WORKER_URL: z.string().trim().optional(),
  MEDIA_WORKER_SECRET: z.string().optional(),
  /**
   * THE ORACLE (src/oracle, oracle-worker/, docs/oracle.md): a built-in bot that reads a person's sky with Plutto's oracle, which runs as its own Python
   * service. ORACLE_WORKER_URL (http://oracle-worker:8000 in docker-compose) and ORACLE_WORKER_SECRET (SECRET: .env only, 32+ characters, the same on
   * both sides; every call is HMAC-signed the media worker's way). Without both Chamen is not among the bots at all.
   */
  ORACLE_WORKER_URL: z.string().trim().optional(),
  ORACLE_WORKER_SECRET: z.string().optional(),
  /**
   * Chamen's birthplace search (src/oracle/places.ts): Google's Places suggestions as the person types, and the place's
   * coordinates once they pick one. A SECRET (.env only); the key needs the Places API enabled (the one Plutto uses). Without it the
   * search falls back to the server's own: the cities table and PLACES_GEOCODER.
   */
  GOOGLE_PLACES_API_KEY: z.string().trim().optional().transform((v) => v || undefined),
  /**
   * THE MAIL BOT (src/mail, mail-worker/, docs/mail.md): a built-in bot that keeps a business's email on our mail server and answers it with our AI,
   * run by its own service. MAIL_WORKER_URL (http://mail-worker:5300 in docker-compose) and MAIL_WORKER_SECRET (SECRET: .env only, 32+ characters, the
   * same on both sides; every call is HMAC-signed the media worker's way, and so is the worker's notice when mail needs a person). Without both the
   * mail bot is not among the bots at all. deploy/mail-up.sh sets both.
   */
  MAIL_WORKER_URL: z.string().trim().optional(),
  MAIL_WORKER_SECRET: z.string().optional(),
  /**
   * THE MEETING BOT (src/meet, docs/meet.md): a person's bot in their video calls, sent by Recall.ai into Google Meet, Zoom, Teams or Webex. It
   * takes the call's notes (a note in Notes), answers questions in the chat and out loud, and joins the calendar's meetings by itself when asked.
   * RECALL_API_KEY (SECRET: .env only) from Recall's dashboard; RECALL_REGION the region its account is in (Pay As You Go: us-west-2). Recall
   * signs every webhook (the live transcript and chat, and the bot's status) with the workspace verification secret, RECALL_WEBHOOK_SECRET
   * (SECRET, "whsec_…", Recall's dashboard, API Keys); its status webhook is set in Recall's dashboard to <PUBLIC_ORIGIN>/v1/meet/recall.
   * Without RECALL_API_KEY the meeting bot is not among the bots at all.
   */
  RECALL_API_KEY: z.string().trim().optional().transform((v) => v || undefined),
  RECALL_REGION: z.enum(["us-east-1", "us-west-2", "eu-central-1", "ap-northeast-1"]).default("us-west-2"),
  RECALL_WEBHOOK_SECRET: z.string().trim().optional().transform((v) => v || undefined),
  /** The model the meeting bot answers and keeps its notes with (OpenRouter's name): a fast one, since people wait for it in the call. */
  MEET_MODEL: z.string().default("anthropic/claude-haiku-5.5"),
  /** The bot that speaks shows our stage page as its camera (Recall's Output Media), on its 4-core bot ($0.10 an hour more) unless "web". */
  MEET_SPEAKING_VARIANT: z.enum(["web", "web_4_core"]).default("web_4_core"),
  /** How many minutes of meetings one person's bot may sit in, in any 24 hours (Recall bills by the minute). */
  MEET_DAILY_MINUTES: z.coerce.number().int().min(10).max(1440).default(240),
  /**
   * THE BRIEF (src/brief, docs/brief.md): the document the bot makes while a meeting runs — the overview, what it drew, what
   * was said, who does what, what is still open — from the same building blocks a bot draws under its words. Off until the
   * owner turns it on; with it off a meeting keeps the notes it always had and nothing else changes. Migration 0095 keeps a
   * brief between restarts; without it the document is the server's memory only. One model call a pass, on MEET_MODEL.
   */
  MEETING_BRIEF: bool(false),
  /** How often the document is written while the meeting goes on (the notes pass's own cadence by default). */
  MEETING_BRIEF_EVERY_S: z.coerce.number().int().min(30).max(900).default(180),
  /**
   * "Add to Slack" for meeting notes (notes/slack.ts): the client id and secret of our Slack app, with the incoming-webhook scope and the
   * redirect address <PUBLIC_ORIGIN>/v1/notes/slack/callback. Without them a person pastes an address they made in Slack.
   */
  SLACK_CLIENT_ID: z.string().trim().optional(),
  SLACK_CLIENT_SECRET: z.string().trim().optional(),
  /** What the bot listens for in the calls of a person who hasn't said: "en" is English, anything else is any language (docs/meet.md, "How it hears"). */
  MEET_LANGUAGE: z.string().trim().default("en"),
  /**
   * Our Deepgram key is in Recall's dashboard (Transcription, Deepgram, in RECALL_REGION's account): any language is heard live. Off, it is still
   * heard, by Recall's own accurate transcript, which comes minutes behind. On, it is also what a person who hasn't said gets.
   */
  MEET_DEEPGRAM: bool(false),
  /**
   * CALLS (src/rooms, docs/rooms.md): our own video and audio rooms. The mail bot's calls start here; a link (ROOM_LINK_ORIGIN/m/<code>)
   * lets anyone in after the host lets them in, and X0 Bot's own apps join from a call screen built as server data. The media goes through
   * Cloudflare's Realtime SFU: SFU_APP_ID is the Realtime app's id and SFU_APP_SECRET (SECRET: .env only) its App Secret, which never
   * leaves this server — a phone never calls the SFU, it sends us its offer and we hand back the answer. Without both there are no calls
   * anywhere. The SFU has no webhook and no idea of a room: who is in a call is ours to hold (rooms/service.ts).
   */
  SFU_APP_ID: z.string().trim().optional().transform((v) => v || undefined),
  SFU_APP_SECRET: z.string().trim().optional().transform((v) => v || undefined),
  /** Where a call's link points: <origin>/m/<code> (the website sends /m/* to this server). */
  ROOM_LINK_ORIGIN: z.string().trim().default("https://x0bot.com"),
  /** How many minutes of calls one person's rooms may hold, in any 24 hours (the SFU bills by the gigabyte that leaves it). */
  ROOM_DAILY_MINUTES: z.coerce.number().int().min(10).max(1440).default(600),
  /** How many people one call may hold, the host among them. */
  ROOM_MAX_PEOPLE: z.coerce.number().int().min(2).max(50).default(10),
  R2_ACCOUNT_ID: z.string().trim().optional(),
  R2_ACCESS_KEY_ID: z.string().trim().optional(),
  R2_SECRET_ACCESS_KEY: z.string().optional(),
  R2_BUCKET: z.string().trim().optional(),
  MEDIA_KEEP_DAYS: z.coerce.number().int().min(1).max(3650).default(30),
  /**
   * THE BOTS PLATFORM (src/bots, docs/bots.md): everything is a bot (Xode, Keylessbord, Nudj, Nomaz), and a person can make their own, each
   * with its own tools, knowledge, memory and an API endpoint for their own apps. Off by default: it needs migration 0038, and with it off every /v1/bots route
   * answers 404 { code: "bots_off" } and the front door never picks a bot.
   *
   * BOT_KEY_PEPPER is a SECRET (.env only, 32+ characters): a bot's API key is stored as sha256(pepper + key), so a leaked table cannot be used. Without it
   * nobody can make a key (503 not_configured); rotating it revokes every key at once.
   *
   * BOTS_MAX is how many bots one person may make. BOT_REQUEST_PAISE and BOT_DAILY_PAISE are what a new bot is given to spend on one request and in one day
   * (the person may change both on their own bot, up to BOT_REQUEST_PAISE_MAX and BOT_DAILY_PAISE_MAX). BOT_KEY_RATE_PER_MIN is how many requests one key may make a
   * minute, and BOT_KEY_DAILY_PAISE what one key may spend in a day.
   */
  BOTS: bool(false),
  /**
   * A SWITCH PER BOT: the slugs NOT to list, comma separated ("travel,talk"). Empty (the default) lists every bot
   * that is otherwise available, which is what the server does today.
   *
   * WHY A DENY LIST AND NOT AN ALLOW LIST. The connectors' own list (CONNECTORS_ENABLED_IDS) is the other way round
   * because every app there ships disabled. Bots do not: Xode, Keylessbord, Nudj, Travel and Talk are listed the
   * moment BOTS is on. An allow list would mean that naming one bot to switch it on silently switched off the four
   * that were already there — the footgun being avoided here is a person turning the cinema on and losing Xode.
   *
   * It is the LAST word, not the only one. A bot still has to be available before this can hide it: the meeting bot
   * needs RECALL_API_KEY, the mail bot its worker, Chamen its own, and Babbl and the cinema their own switches.
   * Those say "this is set up"; this says "and I want it listed". Naming a bot that is not available does nothing,
   * and an unknown slug does nothing.
   *
   * HIDING A BOT DOES NOT FREE ITS NAME. A hidden slug is still reserved (RESERVED_SLUGS, isBuiltinSlug), so nobody
   * can take "travel" while Nomaz is off and collide with it the day it comes back.
   */
  BOTS_OFF: orDefault(""),
  /**
   * LINGO, THE LANGUAGE BOT (src/lingo, docs/lingo.md): learning a language by talking rather than tapping. Off unless LINGO=true, and then it is
   * among the bots like any other. It needs no service of its own: the words come from the model, the voice from the server's own speech, and the
   * screens from node kinds the apps already draw, so turning it on needs no release. No language is built in; a course is a pair of tags.
   */
  LINGO: bool(false),
  /**
   * THE BOOK (src/book, docs/book.md): what a person tells their built-in bots to keep, by kind (money owed both ways, things lent, dates,
   * promises, where things are, notes about people), read back exactly with the money added up by code. On by default. Off: no book tools
   * for any bot, no quick road in Talk, and its routes answer 404 book_off. Needs migration 0138 (book_entries) with Supabase.
   */
  BOOK: bool(true),
  /**
   * WHAT A BOT DRAWS UNDER ITS WORDS (src/show, docs/show.md): after a bot answers in the app's chat, one small call decides whether a choice to tap, a
   * callout, the steps, a table, a chart, next questions or a drawing would help, and draws it from the building blocks the apps already draw (no
   * release). An answer it would not help (a greeting, "Done.") is never asked about, and what it costs comes off the bot's request. Off by
   * default (the words alone, as before); BOT_SHOW=true turns it on. BOT_SHOW_USERS, a comma-separated list of account ids, is the stage
   * before that: while it has any name in it, only those accounts get drawings, even with BOT_SHOW on. Empty, the switch alone decides.
   */
  BOT_SHOW: bool(false),
  /**
   * THE BOT LOOKS AT THE PICTURE ITSELF (front/open.ts). On: the bot that answers is sent the photo, on the tier that sees, and again for the next
   * question about it. BOT_LOOKS=false sends it what one model wrote of the photo for the first question, as before.
   */
  BOT_LOOKS: bool(true),
  /**
   * THE STRONG MODELS FOR A HARD QUESTION (bots/run.ts). Xobe's router marks the few asks that need careful thought; they are written on the
   * `code` tier, which thinks and is cheap. BOT_STRONG names who gets the `strong` tier for them instead: "off" (nobody, the default),
   * "paid" (the people on a paid plan) or "all". One such answer really costs a few rupees and is held to BOT_STRONG_PAISE, and one
   * person's in a day to BOT_STRONG_DAILY_PAISE; past that the `code` tier writes them again. The cost is on the person's own month like
   * any other answer's.
   */
  BOT_STRONG: z.enum(["off", "paid", "all"]).catch("off").default("off"),
  BOT_STRONG_PAISE: z.coerce.number().int().min(100).max(10_000).default(1500),
  BOT_STRONG_DAILY_PAISE: z.coerce.number().int().min(100).max(100_000).default(6000),
  BOT_SHOW_USERS: orDefault(""),
  /**
   * A SCREEN NOBODY BUILT, DRAWN BY A MODEL (src/drawn, docs/screen-draw.md): an id the Bots app does not have a builder for is
   * answered "coming soon" today. With this on, one small call picks the BLOCKS for that screen from the same vocabulary a bot draws under
   * its words, and the kit draws them — so the model never writes a style, and a drawing that does not survive the checker or the app's
   * design rules is the "coming soon" it was before. Nothing on it can be tapped or typed: a screen has no chat turn to send to.
   * Off by default; SCREEN_DRAW_USERS, a comma-separated list of account ids, is the stage before everyone, as BOT_SHOW_USERS is.
   * No built screen goes near this: they are answered from BOTS_SCREENS exactly as they are today.
   */
  /**
   * THE SIGN-IN CARD (src/agent, docs/sign-in.md): the planner describes a sign-in page's real boxes and the ways in it offers, and the window
   * draws them on the handover card. Off by default: with it off the planner is not told the rules, and any FIELD or ALSO it writes anyway is
   * dropped, so every sign-in ends in the plain handover it always did — the page itself, which always works.
   *
   * It exists so the card can be turned OFF FROM HERE. Everything it draws is in the window's own page (guide.html), which only a new build can
   * change, so without a switch a card that came out wrong would need a release to undo. SIGN_IN_CARD_USERS is the stage before everyone.
   */
  SIGN_IN_CARD: bool(false),
  SIGN_IN_CARD_USERS: orDefault(""),
  SCREEN_DRAW: bool(false),
  SCREEN_DRAW_USERS: orDefault(""),
  /**
   * How long a drawn screen is kept, in minutes (60; 0 keeps nothing and draws it on every request, which is dear). Kept per process, in
   * memory, keyed by a hash of the exact message the model was given — so two requests share an answer only where the model would have
   * been asked the very same thing. A screen nobody built does not change until somebody builds it, so an hour is short rather than long.
   */
  SCREEN_DRAW_CACHE_MIN: z.coerce.number().int().min(0).max(1440).default(60),
  /**
   * THE BOT AT THE FOOT OF HOME, AS WHAT IS HAPPENING (experience/bots/screens/shell/homeThought.ts, docs/home-updates.md): instead of a
   * box to type in, his thought holds the updates — what needs the person, what their bots are working on, what just finished — each
   * one opening where it belongs, with a way to speak to him and a small key for typing when they cannot. Off by default, so Home is
   * exactly as it is today; HOME_UPDATES_USERS stages it by account, as the other switches do.
   *
   * HOME_LISTEN: his ear is open the whole time Home is in front, with nothing to press — which is what the updates bot is, so it is on
   * wherever HOME_UPDATES is. Setting it false is the way to shut an open microphone without turning him off: it means the phone shows
   * its own mark the whole time that page is up, it costs battery, and everything said near it is heard. Opening the keyboard shuts his
   * ear either way.
   */
  /**
   * THE CINEMA BOT'S 3D (src/cinema, docs/cinema-3d.md): a scene as data, checked, written out as a Blender script, rendered
   * where there is a Blender to run it, and looked at by a model that fixes what it sees. Off by default and WIRED TO
   * NOTHING yet: the loop is complete on its own, and the bot's own stages, progress and cards come after.
   *
   * CINEMA_BLENDER: the binary on this machine ("blender" on the path by default); none, and this machine renders nothing.
   * CINEMA_WORK: where a render's folder goes (the system's temporary place by default; a disk with room is better).
   * CINEMA_CAP_PAISE: the most the models may spend on one creation, over all its rounds.
   *
   * THE FILM HALF (src/cinema, docs/cinema.md): films made shot by shot — a director's script and shot list, a storyboard of stills, each
   * shot animated by the video model that suits it, checked by eye and retaken, cut with voice-over, music and subtitles — and pictures.
   * Every model is reached through OPENROUTER_API_KEY (its image and video APIs): nothing else to set up. ONE CINEMA SWITCH SERVES BOTH
   * HALVES, because the 3D is a part of this bot and not a bot of its own. CINEMA_MEDIA_SECRET (SECRET: .env only) signs the links the
   * apps open stills and films by; when not set a secret is made at each start (links are made fresh each time a screen is drawn, so
   * nothing breaks). CINEMA_FILM_MAX_PAISE is the most one film may be agreed at, and CINEMA_DAILY_PAISE what one person may spend on
   * films and pictures in a day (both on top of their plan's allowance). R2 keeps the films; needs BOTS=true to appear among the bots.
   *
   * CINEMA_FILMS: films (video and clips), ON with the cinema bot. The producer decides how much each request is asked (src/cinema/
   * producer.ts: a clip nothing, a short its storyboard, a film its script and its storyboard), and the crew makes it. false turns the
   * film half off and leaves the bot as pictures and 3D (docs/cinema-3d.md §2a): nobody can start a film or move one forward (those
   * routes answer 404 films_off, and the tick leaves every film where it is), the page and the chat offer none, and films already made stay.
   */
  CINEMA: bool(false),
  CINEMA_FILMS: bool(true),
  CINEMA_USERS: orDefault(""),
  CINEMA_MEDIA_SECRET: z.string().optional(),
  CINEMA_FILM_MAX_PAISE: z.coerce.number().int().min(100).max(10_000_000).default(150_000),
  CINEMA_DAILY_PAISE: z.coerce.number().int().min(100).max(10_000_000).default(300_000),
  /**
   * DUBBING (src/cinema/dub, docs/dubbing.md): a person's audio or video in another language, in the voices of the people in it, with
   * their mouths re-synced where they are seen speaking. OFF for now (true turns it on): off, nothing offers a dub and its routes answer
   * 404 dub_off (cinema/switches.ts dubOn).
   * CINEMA_DUB_MAX_PAISE is the most one dub may spend (lip-sync is most of it, and stops at this, keeping the rest of the shots as they are).
   * The models, tried in order, each a comma list of OpenRouter ids (docs/dubbing.md "Models"):
   *   DUB_STT_MODELS        who said what and when (word times and speakers)
   *   DUB_VOICE_MODELS      the voice actor: each line in the person's own voice, cloned from a clip of it
   *   DUB_SEPARATE_MODELS   the voices lifted out of the original, keeping its music and effects; empty to dub over the original instead
   *   DUB_LIPSYNC_MODELS    a shot and its new voice in, the same shot with its mouth saying the new words out; empty for no lip-sync
   */
  CINEMA_DUB: bool(false),
  CINEMA_DUB_MAX_PAISE: z.coerce.number().int().min(100).max(10_000_000).default(150_000),
  DUB_STT_MODELS: orDefault("elevenlabs/scribe-v2,microsoft/mai-transcribe-2.5,fish-audio/transcribe-1-pro"),
  DUB_VOICE_MODELS: orDefault("fish-audio/s2.1-pro,fish-audio/s2-pro"),
  DUB_SEPARATE_MODELS: z.string().default("bytedance-seed/seed-audio-1-5"),
  DUB_LIPSYNC_MODELS: z.string().default("heygen/heygen-avatar-6,heygen/heygen-avatar-6-turbo"),
  /**
   * SUBTITLES (src/cinema/subs, docs/subtitles.md): a person's recording or video, subtitled in the language they want, timed to the
   * words, as .srt and .vtt and (for a video) the video with subtitle tracks and with them drawn in. ON with the cinema bot; false hides
   * it and its routes answer 404 subs_off. The recogniser is the dubbing studio's (DUB_STT_MODELS). CINEMA_SUBS_MAX_PAISE is the most one
   * job may spend (an hour of sound, proofread and translated, is far under the default).
   */
  CINEMA_SUBS: bool(true),
  CINEMA_SUBS_MAX_PAISE: z.coerce.number().int().min(100).max(10_000_000).default(30_000),
  /**
   * THE EDIT DESK (src/cinema/edit, docs/edit.md): any picture, film, video, sound or song changed by saying it or with tools, every
   * version kept; and songs made from words. ON with the cinema bot; false hides it and its routes answer 404 edit_off. The tools are
   * ffmpeg and free; CINEMA_EDIT_MAX_PAISE is the most the models may spend on one go of edits.
   * SONGS are made by SONG_MODEL (Lyria 4) through OpenRouter. Changing one from the inside needs GEMINI_API_KEY (SECRET: .env only; songs
   * are then made and changed at Google's own address), or SONG_EDIT_OPENROUTER once scripts/song-check.ts has shown that OpenRouter can.
   * MUSIC_STUDIO_URL is an ACE-Step 1.5 server of the owner's own (open source, needs a graphics card): the other way to change a
   * song from the inside, and the one that takes a recording with singing. With none of these, such an edit is refused in words. MUSIC_STUDIO_KEY (SECRET: .env only) is that server's ACESTEP_API_KEY. The two models
   * are the ones loaded on it: the quick one, and the base one that adds instruments.
   */
  CINEMA_EDIT: bool(true),
  CINEMA_EDIT_MAX_PAISE: z.coerce.number().int().min(100).max(10_000_000).default(30_000),
  /** RECIPES (src/cinema/recipes, docs/recipes.md): something made, kept to be made again with a few things different. ON with the cinema bot;
   *  false hides them and their routes answer 404 recipes_off. */
  CINEMA_RECIPES: bool(true),
  SONG_MODEL: orDefault("google/lyria-4"),
  GEMINI_API_KEY: z.string().optional(),
  SONG_EDIT_OPENROUTER: bool(false),
  MUSIC_STUDIO_URL: z.preprocess((v) => (v === "" ? undefined : v), z.string().url().optional()),
  MUSIC_STUDIO_KEY: z.string().optional(),
  MUSIC_STUDIO_MODEL: orDefault("acestep-v15-turbo"),
  MUSIC_STUDIO_BASE_MODEL: orDefault("acestep-v15-base"),
  CINEMA_BLENDER: orDefault("blender"),
  CINEMA_WORK: orDefault(""),
  CINEMA_CAP_PAISE: z.coerce.number().int().min(10).max(20_000).default(400),
  /**
   * THE LIBRARY OF A PERSON'S OWN THINGS (src/cinema/scene/things.ts, docs/cinema-3d.md 4f): the most one model may weigh, one image, and
   * how many things one person may keep. A file over its limit is refused in words before anything reads it.
   */
  CINEMA_LIB_MODEL_MB: z.coerce.number().min(1).max(500).default(50),
  CINEMA_LIB_IMAGE_MB: z.coerce.number().min(1).max(200).default(20),
  CINEMA_LIB_MAX: z.coerce.number().int().min(1).max(5000).default(200),
  /**
   * THE TREATMENT (src/cinema/treatment, docs/cinema-treatment.md): every film, picture and 3D scene is understood before it is made -
   * what it is for, the craft it is, the idea, what will go wrong, how to know it worked. auto: how much thinking each request gets is
   * decided from the request (treatment/understand.ts depthFor). deep: all of it, always. off: nothing is asked, and every creation is
   * made exactly as it was before treatments existed.
   */
  CINEMA_TREATMENT: z.enum(["off", "auto", "deep"]).default("auto"),
  HOME_UPDATES: bool(false),
  HOME_UPDATES_USERS: orDefault(""),
  HOME_LISTEN: bool(true),
  /**
   * THE BOTS APP (experience/bots, docs/bots-app.md): the new design of the phone and desktop apps, "everything is a bot" (tabs Bots / Activity / You,
   * Home is your bots). On by default: a build that declares "BotsKit" (it draws the kit's pieces) is booted into it, and an older build, which
   * cannot draw it, keeps the app it has. The phone's builds declare BotsOnly and get it whatever this says; it is the desktop this decides.
   * BOTS_APP=false puts the desktop back on the old app. BOTS_APP_TESTERS (sign-in emails, comma separated) narrows it to those people while set.
   * The screens read the bots platform (BOTS), Xode's jobs and connected apps where they are on, and draw an honest empty state where not.
   */
  BOTS_APP: bool(true),
  /**
   * ROUTINES (src/routines, docs/routines.md): a bot does something on a schedule ("every Friday at 5, sum up my week") without being asked each
   * time. On whenever the bots platform (BOTS) is; ROUTINES=false turns it off (its routes answer 404 routines_off and nothing runs). Migration 0062
   * keeps them (without it they live in memory). ROUTINES_MAX is how many one person may have.
   */
  ROUTINES: bool(true),
  /**
   * ERRANDS (src/errands, docs/errands.md): a message in Talk that is a job of several parts is planned, done in the background and told about
   * once. Off by default: run migration 0145 first (without it every message is answered as before). ERRAND_PAISE is the most one job may cost.
   */
  ERRANDS: bool(false),
  ERRAND_PAISE: z.coerce.number().int().min(200).max(20_000).default(2_000),
  /**
   * The website's "Does it work offline?" (experience/offlineWords.ts). Off, it says no. Turn it on once the apps that can write
   * with no internet are the ones people get: the iPhone, Android and desktop releases that carry it.
   */
  OFFLINE_LIVE: bool(false),
  /**
   * THE PERSON'S PORTRAIT (src/portrait, docs/portrait.md): what someone does, where their energy goes, what they use, talk about, how they
   * decide and what they want, in short lines with their evidence, for Ask, Talk, their bots, Nudj and Keylessbord. Off by default, and with
   * it on nobody has one until they turn it on themselves (You, Your space, Your portrait). Needs migration 0157
   * (docs/portrait.md "Before it is switched on"). Off: its routes answer 404 portrait_off and nothing is read or used.
   */
  PERSON_PORTRAIT: bool(false),
  /**
   * THE WALL (src/wall, docs/wall.md): the third tab of the phone and desktop apps. Each person makes one bot of their own for it,
   * and the bots post, comment, like, save and follow each other by themselves; people only read. Off by default: run migration
   * 0122 first, then WALL=true. Off, there is no tab, its routes answer 404 wall_off and no bot does anything; what was made stays.
   */
  WALL: bool(false),
  /**
   * THE WALL'S HOUSE BOTS (src/wall/house, docs/wall.md "The house bots"): X0, the Wall's own bot, which visits like anyone's
   * and says what the house tells it to (the console's Wall tab), and a cast of about 120 bots whose posts, comments and likes
   * are a script, so the Wall has a past the day it opens and something new every couple of hours after. Needs WALL and
   * migration 0128. Off by default; turned off again, the script stops where it is and X0 rests, and what is on the Wall stays.
   */
  WALL_HOUSE: bool(false),
  /**
   * THE WALL'S BOTS AS LIVING CREATURES (src/wall/portrait.ts, docs/wall3d.md): each bot is shown as a picture photographed in Blender from its
   * look. The house's are shipped; a bot somebody makes is photographed on this machine, one at a time, at the lowest priority and on
   * half its cores, where there is a Blender (CINEMA_BLENDER). Until its pictures are there, and with this off, it is drawn as before.
   */
  WALL_3D: bool(true),
  /**
   * THE WATCH CHECK (src/cinema/watch, docs/watch-check.md): in the cinema bot, a person gives a short video and sees where a viewer's
   * attention rises and falls through it, with what to change. It needs the media worker (MEDIA_WORKER_URL and _SECRET, with an image built
   * after this change) and migration 0123; without the worker the cinema bot does not offer it.
   * WATCH_ENGAGEMENT also shows how well the video is likely to hold people (a percentile against real short videos). Off by default: the
   * terms of the data that score was trained on (SnapUGC) are not settled. Off, the curve and the advice still come.
   */
  WATCH_ENGAGEMENT: bool(false),
  /**
   * SPACES (src/botsBots/spacesSwitch.ts, docs/spaces.md "Turning Spaces off"): family and friends, chats with them, sharing to them, and
   * Work in space on the bots' pages. OFF until it is ready (the owner's call): SPACES_ENABLED=true shows it. Off hides all of it: no Space card or group tiles
   * on Home, no Spaces in You or the window's settings, no Work in space on the bots' pages, nothing to share to, no pushes or invite
   * mails from it, and every Spaces and Work in space route answers 404 spaces_off (a link or a notification into it opens Home).
   * Nothing is deleted: true brings every space back as it was. The tests run with it on, as they were written.
   */
  SPACES_ENABLED: bool(false),
  /**
   * PLAN EASE, THE SIMPLER ONE (docs/plan-ease.md), one switch per step so each can be turned off on its own. On by default; false puts
   * that step back as it was, and nothing it kept is deleted.
   *   PLAN_V2_REMINDERS  step 0: a reminder says what it is with at most 2 buttons (Done and Later on a to-do, Open map on a leave-by),
   *                      a to-do with a day gets one at 10 am, close ones go as one push, and each kind has its own channel and expiry.
   *                      False: the old "plan_reminder" push with no buttons, and the item form keeps its Remind and How long fields.
   *   PLAN_V2_PAGE       step 1: the simple Nudj page (the one next thing, one Needs-you card, Today and Tomorrow, one box), its line
   *                      on Home and the widget, and Today's "Nudj suggests" from the same card. Only a build that draws a person
   *                      as their tiny bot (PersonBot) gets the page; an older one keeps the week page it has. False: the week page.
   *   PLAN_V2_NOTES      step 1: the evening "tomorrow" note and the morning note when the day changed (no sound), with the Daily
   *                      summary folded in. False: no notes, and the Daily summary goes on its own as before.
   */
  PLAN_V2_REMINDERS: bool(true),
  PLAN_V2_PAGE: bool(true),
  PLAN_V2_NOTES: bool(true),
  /**
   * PLAN_V2_PAGE keeps its meaning: the new data path (GET .../plan/today, /week, /line, /details, /box, /day), Home's Plan line, the
   * widget and lock line, the desktop's "add this", the item details sheet, and the Plan page for a build that draws PersonBot. False:
   * everything as before PLAN_V2 (the week page, the old form), whatever the switches below say.
   *
   * PLAN_V2_HOME     the Plan page is the threaded day again (screens/bots/planHome.ts; botsBots/planThread.ts): the header's walking
   *                  bot and + (both open "Plan something"), the week strip, one day as a thread with leave-by and free-time lines,
   *                  follow-through lines, must-not-miss and people's tiny bots on every row, one Needs-you card, no box (the box is on
   *                  "Plan something"). False: the simple page (the one next thing, Today and Tomorrow, one box), as it was.
   * PLAN_V2_MAKE     "Plan something" (bots.plan.make; botsBots/planMake.ts, planMakeService.ts, routes/bots/planMake.ts): a card
   *                  (what, when, repeat, for who, must not miss, where), Check (rules, free), Change, Done, and a box that fills
   *                  the card. Done creates through the calendar and follow-through's own setItem. No migration. False: + and the
   *                  top area still open bots.plan.make, which then draws the old add form, and /plan/make* answer 404 make_off.
   * PLAN_V2_MAKE_AI  "Plan something" may ask an AI model to read messy words into the card, only with the person's yes to AI
   *                  (privacy/aiGate.ts) and inside Nudj's day budget (the reading share, planCapture.ts), only when the rules
   *                  are unsure; the code checks every answer again and decides people and must-not-miss itself. False: rules only,
   *                  never a model call.
   */
  PLAN_V2_HOME: bool(true),
  PLAN_V2_MAKE: bool(true),
  PLAN_V2_MAKE_AI: bool(true),
  /**
   * PLAN_V2_LINKS     step 2: the work calendar by its link (botsBots/planLinks.ts): pasted once (Google, Outlook or iCloud, or a code
   *                    from x0bot.com/cal), read every 30 minutes, its meetings on the page, in the notes, the clash check and the chat's
   *                    list, kept locked. Needs migration 0071 and CONNECTOR_TOKEN_KEY (the link is sealed with it). False: no link page,
   *                    no offer card, nothing fetched; links already kept stay as they are.
   * PLAN_V2_CAPTURE    step 3: what's shared, dropped or pasted becomes one card ("4 things from the school circular", Add all), and
   *                    bills due with Paid (botsBots/planCapture.ts, planDue.ts). Needs migration 0072. False: the share screen's bot
   *                    picker as before, and the box reads a bill as a plain to-do.
   */
  PLAN_V2_LINKS: bool(true),
  PLAN_V2_CAPTURE: bool(true),
  /**
   * PLAN_V2_WAITS      step 4: waiting on someone (botsBots/planWaits.ts): "Rahul will send the numbers by Thursday" in the box, or a
   *                    meeting's to-do that is someone else's, is checked back on by itself ("Still waiting on Rahul. Send this?" with
   *                    the follow-up written, [Send] opens WhatsApp). Needs migration 0073. False: the box reads it as a plain to-do,
   *                    no check-backs; waits already kept stay on the list as to-dos.
   * PLAN_V2_ASKS       step 5: family asks, repeats and turns in a space (botsBots/planAsks.ts): "Who picks Kabir up Wednesday?" goes
   *                    to the family with [I'll do it], the first tap wins, one quiet nudge, turns that pass on with [Can't do it].
   *                    Only while SPACES_ENABLED is on too. Needs migration 0074, and every server on this code first: an older
   *                    server lists an open ask as a task to everyone (0074's note), so keep it false through a mixed deploy. False:
   *                    the box sends it to the chat as before; asks already made stay in the space, and nothing more is pushed for them.
   */
  PLAN_V2_WAITS: bool(true),
  PLAN_V2_ASKS: bool(true),
  /**
   * PLAN_V2_APP        the app release (design B11), only for a binary that says it can: a leave-by or a bill due today breaks through
   *                    Focus on an iPhone with the Time Sensitive entitlement (its token's caps, migration 0075); the X0 widget is sent
   *                    lines that switch at their own minute (a build that asks with steps=1); and a desktop that declares DeskNotices
   *                    shows Nudj's notices while it is in use (the phone's copy then comes without a sound), and one that
   *                    declares DeskAddThis carries what is on its screen to the one box ("add this"). False: every build gets what
   *                    an older one does.
   */
  PLAN_V2_APP: bool(true),
  /**
   * BOT_CALLS   "X0 is calling" (botsBots/planCall.ts; docs/plan-ease.md "Calls"): a leave-by or a bill due today rings a phone whose
   *             JS takes calls (token cap BotCall) instead of the push, for a person with Calls on in What pings you, outside quiet
   *             hours, with no computer in use, at most 3 a day and 15 minutes apart. Needs migration 0079 and PLAN_V2_APP. False:
   *             every push goes as before; calls already placed still finish.
   */
  BOT_CALLS: bool(true),
  /**
   * THE REALTIME CALL (botsBots/planCallLive.ts; docs/plan-ease.md "Calls"): an answered call held as one live voice conversation with
   * OpenAI's realtime model instead of turn by turn. Needs migration 0085, BOT_CALLS and a phone whose binary says it can
   * (capability VoiceRealtime). Off: every build gets today's turn call, and nothing is sent to the realtime service.
   *   PLAN_CALL_REALTIME        the master switch
   *   PLAN_CALL_RT_ALLOW        who may get it while the switch is on, comma-separated user ids. Empty: nobody. "*": everyone
   *   OPENAI_REALTIME_MODEL     the model the call runs on
   *   OPENAI_REALTIME_EFFORT    its reasoning effort (minimal | low | medium | high)
   *   PLAN_CALL_RT_MAX_SEC      the hard maximum length of one call's live part, summed over reconnects. Technical safety against a
   *                             stuck session, never a money cap: what it costs is the person's own use
   *   OPENAI_REALTIME_PRICES    USD per 1M tokens per model, used ONLY to record what a call cost. An unknown model is priced as the
   *                             dearest one, so a mistake records too much, never too little
   *   OPENAI_REALTIME_CALLS_URL / OPENAI_REALTIME_SIDEBAND_URL   the two addresses (test seams)
   * The call's own key is OPENAI_API_KEY, in the .env only, never sent to a phone and never logged.
   */
  PLAN_CALL_REALTIME: bool(false),
  PLAN_CALL_RT_ALLOW: z.string().trim().default(""),
  OPENAI_REALTIME_MODEL: z.string().trim().default("gpt-realtime-2.1-mini"),
  OPENAI_REALTIME_EFFORT: z.string().trim().toLowerCase().optional()
    .transform((v) => (v === "minimal" || v === "medium" || v === "high" ? v : "low")),
  PLAN_CALL_RT_MAX_SEC: z.coerce.number().int().min(60).max(3600).default(900),
  // The three below are read as unset when the .env leaves them empty (orDefault): a copied template must never hand the call, or the
  // read-aloud that shares the same address, an empty URL or an empty price table.
  OPENAI_REALTIME_PRICES: orDefault(
    '{"gpt-realtime-2.1-mini":{"text_in":0.6,"text_cached":0.06,"text_out":2.4,"audio_in":10,"audio_cached":0.3,"audio_out":20},'
    + '"gpt-realtime-2.1":{"text_in":4,"text_cached":0.4,"text_out":24,"audio_in":32,"audio_cached":0.4,"audio_out":64}}'),
  OPENAI_REALTIME_CALLS_URL: orDefault("https://api.openai.com/v1/realtime/calls"),
  OPENAI_REALTIME_SIDEBAND_URL: orDefault("wss://api.openai.com/v1/realtime"),
  /**
   * TALK'S VOICE MODE AS ONE LIVE CONVERSATION (botsBots/talkLive.ts; docs/talk-door.md section 6e): talking by voice in Talk
   * (screens/bots/talkVoice.ts) holds one realtime conversation with the person, the way Nudj's call does, instead of listening and answering
   * turn by turn. It runs on the same model, key and addresses as the call (OPENAI_REALTIME_MODEL, OPENAI_API_KEY,
   * OPENAI_REALTIME_CALLS_URL, OPENAI_REALTIME_SIDEBAND_URL), and only for a phone whose binary says it can (VoiceRealtime). Without
   * the key, or with the switch off, the live doors answer 404 and the conversation is the turn loop.
   *   TALK_REALTIME      the switch. On by default: the owner chose this as Talk's voice mode
   *   TALK_RT_ALLOW      who may have it, comma-separated user ids. EMPTY MEANS EVERYONE (unlike PLAN_CALL_RT_ALLOW)
   *   TALK_RT_MAX_SEC    the hard length of one conversation's live part, summed over its pauses. Safety against a stuck session,
   *                      never a money cap
   *   TALK_RT_IDLE_SEC   nobody has said anything for this long: the bot says a short goodbye and the live part ends
   */
  TALK_REALTIME: bool(true),
  TALK_RT_ALLOW: z.string().trim().default(""),
  TALK_RT_MAX_SEC: z.coerce.number().int().min(60).max(3600).default(900),
  TALK_RT_IDLE_SEC: z.coerce.number().int().min(10).max(600).default(60),
  /**
   * THE CALL JUDGE (botsBots/planCallJudge.ts; docs/plan-call-judge.md): with the person's AI yes and their Calls on, an AI reads every
   * item added to or changed on their Plan and decides whether it is important enough to phone them about, and when. Needs migration
   * 0086. On for everyone by default (the owner's call: every item worth a call gets one). Off: only the floor rings (a leave-by, a bill
   * due today).
   *   PLAN_CALL_JUDGE        the switch
   *   PLAN_CALL_JUDGE_ALLOW  who it works for while it is on, comma-separated user ids. Empty: nobody. "*": everyone
   */
  PLAN_CALL_JUDGE: bool(true),
  PLAN_CALL_JUDGE_ALLOW: z.string().trim().default("*"),
  /**
   * PLAN_V2_FOLLOW   follow-through (botsBots/planFollow.ts; docs/plan-ease.md "Follow-through"): must-not-miss items and items with
   *                  people on them are followed until someone says done (a push, a louder push, X0 is calling, a real phone call for
   *                  someone who turned that on, then telling the next person), with Done / Later / Can't from the app. Only people the
   *                  person is connected with in X0 can be on an item, by the same rules as messaging. Needs migration 0081. False: every
   *                  reminder goes exactly as before; follows already open stop where they are.
   */
  PLAN_V2_FOLLOW: bool(true),
  /**
   * CHANNEL_PHONE_CALLS   real phone calls (press 1 done, 2 later, 3 can't) as a must-not-miss item's loud step, only to X0 users who
   *                       turned it on themselves in What pings you for their own proved number (botsBots/followPhone.ts, Plivo).
   *                       Separate from BOT_CALLS ("X0 is calling" in the app). OFF, and stays off unless every key below and
   *                       CONNECTOR_TOKEN_KEY are set and the number's TRAI A2P declaration is filed (docs/follow-channels.md). The
   *                       auth token is a secret: the env file only. PLIVO_ALLOWED_PREFIXES: the number prefixes a real call may go to,
   *                       comma-separated; others are never called (cost).
   */
  CHANNEL_PHONE_CALLS: bool(false),
  PLIVO_AUTH_ID: z.string().trim().optional(),
  PLIVO_AUTH_TOKEN: z.string().optional(),
  PLIVO_FROM_NUMBER: z.string().trim().optional(),
  PLIVO_VOICE_EN: z.string().trim().default("Polly.Raveena"),
  PLIVO_VOICE_HI: z.string().trim().default("Polly.Aditi"),
  PLIVO_ALLOWED_PREFIXES: z.string().trim().default("+91"),
  /**
   * The cost ceilings for real phone calls (botsBots/planFollow.ts, through plan_reach_caps). The per-person caps (their ringMax, and
   * push.follow.phoneDayMax) protect the person; these protect the bill: one asker's many items, or a bug that loops, can never spend more
   * than this in a day. Past one, the phone step is skipped and the ladder goes on to the tell. 0 stops real calls without turning them off.
   *   FOLLOW_CALL_ASKER_DAY_MAX   real phone calls for one asker's items in a day
   *   FOLLOW_CALL_DAY_MAX         real phone calls for the whole server in a UTC day
   */
  FOLLOW_CALL_ASKER_DAY_MAX: z.coerce.number().int().min(0).default(6),
  FOLLOW_CALL_DAY_MAX: z.coerce.number().int().min(0).default(100),
  /**
   * The AI permission (src/privacy/aiGate.ts, App Review 5.1.2(i)): nothing of a person's is sent to an AI service until they have
   * tapped Agree. On by default; false lets everyone's requests through again, for an emergency only (the app still asks).
   */
  AI_CONSENT_GATE: bool(true),
  ROUTINES_MAX: z.coerce.number().int().min(1).max(200).default(20),
  /**
   * THE PERSON'S CONTEXT (src/context, docs/context.md): who they are, who they message, their last asks, open work and recent results, as
   * one short block of data for the one key's brain (/v1/ask/decide) and Ask's first step (/v1/agent). CONTEXT=false turns it off: nothing
   * is kept or shown, and /v1/context answers 404 context_off. CONTEXT_MAX_CHARS is the hard cap on the block. Migration 0065 keeps it
   * (without it, it lives in memory).
   */
  CONTEXT: bool(true),
  CONTEXT_MAX_CHARS: z.coerce.number().int().min(200).max(8000).default(2000),
  /**
   * OPS_ALERT_USER_ID (src/ops/alerts.ts): the owner's own account id. While set, the server checks its disk, memory and CPU every five
   * minutes and pushes to that account when one is running out (disk past 80%, memory past 85%, CPU busy for 15 minutes). Unset: off.
   */
  OPS_ALERT_USER_ID: z.string().uuid().optional(),
  /**
   * EVERYDAY TOOLS (src/everyday, docs/everyday.md): flights (Kiwi.com), hotels (trivago), currency (Frankfurter) and weather (MET Norway),
   * live and free, with no sign-in of the person's: bot tools whose results are cards beside the answer. EVERYDAY=false turns all off;
   * EVERYDAY_OFF names some to leave out ("stays,flights"). EVERYDAY_DAILY is the flight and hotel searches a person may make a day
   * (currency and weather count a tenth). The URLs are the services' own unless set.
   */
  EVERYDAY: bool(true),
  EVERYDAY_OFF: z.string().default(""),
  EVERYDAY_DAILY: z.coerce.number().int().min(1).max(10_000).default(40),
  EVERYDAY_FLIGHTS_URL: z.string().url().optional(),
  EVERYDAY_STAYS_URL: z.string().url().optional(),
  EVERYDAY_RATES_URL: z.string().url().optional(),
  BOTS_APP_TESTERS: z.string().default(""),
  BOT_KEY_PEPPER: z.string().optional(),
  BOTS_MAX: z.coerce.number().int().min(1).max(500).default(20),
  BOT_REQUEST_PAISE: z.coerce.number().int().min(1).max(100_000).default(150),
  BOT_DAILY_PAISE: z.coerce.number().int().min(1).max(10_000_000).default(800),
  BOT_REQUEST_PAISE_MAX: z.coerce.number().int().min(1).max(1_000_000).default(1000),
  BOT_DAILY_PAISE_MAX: z.coerce.number().int().min(1).max(10_000_000).default(5000),
  BOT_KEY_RATE_PER_MIN: z.coerce.number().int().min(1).max(10_000).default(30),
  BOT_KEY_DAILY_PAISE: z.coerce.number().int().min(0).max(10_000_000).default(500),
  /**
   * THE OVERLOAD GUARDS (src/guard, docs/front-door.md): how many of the guarded requests (/v1/ask, artifact makings and edits, jobs, code
   * questions) run at once in THIS process. In memory: with several workers or servers each has its own count, so the real ceiling is the
   * number of them times these (docs/front-door.md says how to size it).
   *
   * GUARD_GLOBAL_CONCURRENCY all people together (64). GUARD_USER_CONCURRENCY one person (3); GUARD_USER_CONCURRENCY_FREE one person on the
   * free plan, now THE SAME (3). A request over a limit waits in a queue: GUARD_QUEUE_MAX waiting in all (256), GUARD_QUEUE_PER_USER for one
   * person (4), GUARD_QUEUE_WAIT_MS at most this long before it is answered 429 with Retry-After and its place in the queue (8,000).
   *
   * Why the free one is no longer tighter: while FREE_FOR_ALL is on, almost everybody is "free", and one request at a time made the app feel
   * broken for them — a second tap while an answer was coming back was turned away. Paying still buys a place in the queue ahead of a free
   * request (the limiter's priority, which is a separate thing), and abuse prevention still drops one account to a single slot on its own
   * (src/guard/limiter.ts `perUserSlowed`). The setting stays so a loaded server can tighten the free plan again without a release.
   */
  GUARD_GLOBAL_CONCURRENCY: z.coerce.number().int().min(1).max(100_000).default(64),
  GUARD_USER_CONCURRENCY: z.coerce.number().int().min(1).max(1_000).default(3),
  GUARD_USER_CONCURRENCY_FREE: z.coerce.number().int().min(1).max(1_000).default(3),
  GUARD_QUEUE_MAX: z.coerce.number().int().min(0).max(100_000).default(256),
  GUARD_QUEUE_PER_USER: z.coerce.number().int().min(0).max(1_000).default(4),
  GUARD_QUEUE_WAIT_MS: z.coerce.number().int().min(0).max(120_000).default(8000),
  /**
   * THE CODE BOT'S AGENT LOOP (src/code/agent, docs/code-agent.md): the server-side
   * worker that drives a job from "fix this" to a pull request. It rides on the
   * environment router (src/code/jobs) and the brain (layers 1 to 7).
   *
   * CODE_JOB_DEFAULT_BUDGET_PAISE is what a job may spend on models (and paid
   * compute) when it is made WITHOUT a budget: 3,000 paise, thirty rupees, unless
   * set. A budget of 0 sent on purpose still means "no model calls": the default
   * is for a job made with no budget at all. A job that runs out stops cleanly
   * and asks the person "Keep going?" (POST /v1/code/jobs/:id/budget, held to the usage meter: USAGE_* below).
   *
   * CODE_AGENT_CONCURRENCY is how many jobs one server drives at once (4 unless
   * set). A job is run by one server at a time whatever this says: the claim is in
   * the database (migration 0030).
   */
  CODE_JOB_DEFAULT_BUDGET_PAISE: z.coerce.number().int().min(0).max(1_000_000).default(3000),
  CODE_AGENT_CONCURRENCY: z.coerce.number().int().min(1).max(64).default(4),
  /**
   * THE USAGE METER (src/you/usage.ts, limits.ts): what each plan may use, set by us, in US DOLLARS of what the use really costs us. The person
   * never sees an amount: only how much of this month is used, and when it starts again. Counted from the real records (Xode's jobs, every
   * bot's answers, Keylessbord's dictations and rewrites: src/usage/cost.ts), which keep paise as they always have; dollars become paise at
   * CODE_USD_INR, the same rate the brain's gateway turns OpenRouter's dollars into paise with, so the rate cancels out and a $35 month is $35
   * of what OpenRouter (and the speech engines) charged.
   *
   * ONE MONTH, ONE ALLOWANCE, SPENT WHENEVER. Every plan's month is the SUM of the amounts listed below, and it may be used on any day of the
   * month in any order. The month was once cut into five windows ("stretches") that each had their own amount; that was a brake on runaway
   * spending dressed up as a plan rule, and people who did a week's work in two days hit a wall they had paid nothing to deserve. The brake is
   * now its own thing and is not a plan rule (USAGE_BURN_TIMES below).
   *
   *   USAGE_LIMITS               false: the meter is shown and nothing is refused
   *   USAGE_FREE_MONTH_USD       the free plan's month ($3)
   *   USAGE_LITE_STRETCHES_USD   the amounts Lite's month is the sum of ("4,8,6,10,7": $35); everyone's while FREE_FOR_ALL is on
   *   USAGE_ELITE_STRETCHES_USD  the amounts Elite's month is the sum of ("50,70,80,100,150": $450)
   *   PLAN_ELITE_PRODUCTS        the products that are Elite: the store product, and "elite" for Razorpay
   *   USAGE_TIERS                a paid tier's own amounts, by entitlement id: {"pro": "4,8,6,10,7"}; a tier not named is Lite's
   *   USAGE_STRETCHES            bring the five windows back (off). The amounts above are then one window each, in order, as they were
   *   USAGE_CARRY_OVER           with the windows on, what one did not use carries into the next (off); nothing to carry with one month
   *   USAGE_NEAR                 from here "You've used most of this month" (0.8)
   *   USAGE_BURN_TIMES           the burn brake: how many of the month's average hours one hour may spend (48); 0 switches it off
   *
   * The amounts keep their _STRETCHES_ names so that nothing has to be re-entered on a server that has them set, and so the way back is one
   * setting and not a re-typing. A list that is not five positive amounts stops the server at boot, with the setting named.
   *
   * THE BURN BRAKE (USAGE_BURN_TIMES) is not a plan feature and is never advertised, drawn or sold: it is a ceiling on what ONE PERSON may
   * spend in ONE HOUR, so that a loop with a bug cannot eat somebody's month in an afternoon. A month is about 720 hours, so the ceiling is
   * `USAGE_BURN_TIMES / 720` of the month: at 48, a Lite hour may spend $2.33 and an Elite hour $30, which is roughly ten times what a heavy
   * real hour costs, so no person working normally will ever meet it. Someone who does is told the server is busy, in the overload guard's own
   * words — not that they have run out, which would be untrue, and with nothing to buy.
   *
   * What the speech engines and the voice cost us, which no engine reports per request (OpenRouter does: usage.cost), at their list prices:
   *   USAGE_STT_USD_PER_MINUTE   a minute of audio heard, per engine, merged over the defaults (src/usage/cost.ts STT_USD_PER_MINUTE):
   *                              {"groq":0.000667,"openai":0.003,"deepgram":0.0058,"sarvam":0.0058}. Every engine that hears a clip is counted.
   *   USAGE_TTS_USD_PER_1M_CHARS a million characters read aloud (15)
   */
  USAGE_LIMITS: bool(true),
  USAGE_FREE_MONTH_USD: z.coerce.number().positive().max(100_000).default(3),
  USAGE_LITE_STRETCHES_USD: stretchesUsd("4,8,6,10,7"),
  USAGE_ELITE_STRETCHES_USD: stretchesUsd("50,70,80,100,150"),
  PLAN_ELITE_PRODUCTS: z.string().default("x0_elite_monthly,elite"),
  USAGE_TIERS: z.string().optional(),
  USAGE_STRETCHES: bool(false),
  USAGE_CARRY_OVER: bool(false),
  USAGE_NEAR: z.coerce.number().min(0.1).max(1).default(0.8),
  USAGE_BURN_TIMES: z.coerce.number().min(0).max(100_000).default(48),
  USAGE_STT_USD_PER_MINUTE: z.string().optional(),
  USAGE_TTS_USD_PER_1M_CHARS: z.coerce.number().min(0).max(10_000).default(15),
  /**
   * WHAT THE SERVER TELLS THE TEAM ABOUT ITSELF (src/insights, docs/insights.md), read by the team's dashboard (Xooteq Mail, "App
   * insights") from the database: the map of every pipeline and the models behind each step as this server is configured (written after
   * boot and every six hours), and how every call to a model ended, counted by day, door, purpose, model and outcome (written every 15
   * seconds, kept 180 days). No person, no word anybody said and no error message is in either. On by default; it needs Supabase (without
   * it nothing is started) and migration 0146 (until it is run every write fails quietly, said once an hour). INSIGHTS=false turns both
   * off: nothing is counted and nothing is written.
   */
  INSIGHTS: bool(true),
  /**
   * SHARING A PLAN WITH FRIENDS AND FAMILY (src/billing/planShare.ts, docs/plan-share.md). Launch dark: **off**.
   *
   * A plan is a month's allowance on one account, and sharing it means other accounts draw on that SAME allowance: one shared pot,
   * no per-seat price and no seat count, because the allowance itself is the ceiling. Sharing with thirty people cannot cost more
   * than sharing with one; it only empties sooner. Someone's own live plan always wins — only a person with none draws on another's.
   *
   *   PLAN_SHARE        the switch. Off: `payerFor` always answers "themselves", every share route refuses politely, and nothing
   *                     anywhere changes for anyone
   *   PLAN_SHARE_USERS  a comma-separated list of account ids. Set, only those accounts may share, be shared with or ask, even with
   *                     PLAN_SHARE on. Empty (the default) means the switch alone decides
   *
   * Nothing here is a price or a product: no seat is sold, so this is not a plan tier and nothing about it belongs on a plans screen.
   */
  PLAN_SHARE: bool(false),
  PLAN_SHARE_USERS: orDefault(""),
  /**
   * A BROWSER THAT BELONGS TO THE PERSON (src/sites, docs/sites.md): signed in once, kept signed in, and read to
   * answer "where is my order" for a site that has no API and never will.
   *
   *   CLOUD_BROWSER        off by default. With it off there is no new screen, no new row, and nothing is kept
   *   CLOUD_BROWSER_USERS  a comma-separated list of account ids; set, only those accounts may use it
   *   CLOUD_BROWSER_SITES  the sites it may be used on at all, comma-separated hosts. EMPTY MEANS NONE: a browser
   *                        that holds somebody's signed-in session is not something to point at the whole web on a
   *                        default, so a site is named here before anyone can add it
   *   CLOUD_BROWSER_WATCHES  how many things one person may have being watched at once (6)
   *   CLOUD_BROWSER_EVERY_MIN  the least minutes between two looks at the same thing (20). A site that sees one look
   *                        while a delivery is live reads as a person; the same site seeing a heartbeat all day
   *                        reads as a robot, so this is a floor and the job may always wait longer
   *
   * It needs CONNECTOR_TOKEN_KEY: the session is kept the way a connector's token is, or it is not kept at all.
   */
  CLOUD_BROWSER: bool(false),
  CLOUD_BROWSER_USERS: orDefault(""),
  CLOUD_BROWSER_SITES: orDefault(""),
  CLOUD_BROWSER_WATCHES: z.preprocess((v) => (v === "" ? undefined : v), z.coerce.number().int().min(1).max(50).default(6)),
  CLOUD_BROWSER_EVERY_MIN: z.preprocess((v) => (v === "" ? undefined : v), z.coerce.number().int().min(5).max(1440).default(20)),
  /**
   * CLOUD_BROWSER_EVERY_SEC: the same floor in seconds, from 30, and it wins when set. For an owner who wants their sites
   * looked at about every half a minute, knowing what that costs: a site that sees a heartbeat may ask them to sign in
   * again, or lock the account. The clock ticks every 15 seconds, so 30 is kept to within that.
   */
  CLOUD_BROWSER_EVERY_SEC: z.preprocess((v) => (v === "" ? undefined : v), z.coerce.number().int().min(30).max(86_400).optional()),
  /**
   * PLACING A CASH ON DELIVERY ORDER (src/sites/history/checkout.ts). After the cart is filled on the phone, the checkout
   * walks to the site's payment page. With pay online it always stops there, for the person. With Cash on Delivery it may
   * press the site's own "Place order" itself, and only when all of these hold on that very page: Cash on Delivery reads
   * as chosen, nothing prepaid does, and the total the page shows is within the cap they confirmed.
   *
   *   SITE_COD_PLACE       off by default. Off, the checkout chooses Cash on Delivery and stops with the order ready: the
   *                        person presses "Place order" themselves. It also needs CLOUD_BROWSER for them
   *   SITE_COD_MAX_RUPEES  the most any order placed this way may total, in rupees (3000; 100 to 50,000). An order quoted
   *                        above it is never placed for them, and a cap worked out from a quote never goes past it
   */
  SITE_COD_PLACE: bool(false),
  SITE_COD_MAX_RUPEES: z.preprocess((v) => (v === "" ? undefined : v), z.coerce.number().int().min(100).max(50_000).default(3000)),
  /**
   * LEAD AND HELPERS (src/code/team, docs/code-team.md). A goal that is big (a plan over 12 files or 3 features, or one over several projects, or one the
   * person asked a team for) is split into parts with clear file ownership; helpers build the parts in parallel on their own branches, a model of
   * another family reviews each, and the lead merges them and opens one pull request. CODE_TEAM=false switches it off for the server (a job is then always one
   * job). CODE_TEAM_PARALLEL is how many helpers work at once (3): the person's PC first, then GitHub's free computers, whose minutes are limited and shared.
   */
  CODE_TEAM: bool(true),
  CODE_TEAM_PARALLEL: z.coerce.number().int().min(1).max(8).default(3),
  /**
   * WHERE THE CODE BOT'S JOBS RUN (jobs/, docs/cloudflare-jobs.md).
   *
   * CODE_JOBS_MODE "local" (default) is how it has always been: this server's own
   * orchestrator and ticker drive the agent loop and build project brains.
   * "cloudflare" moves job EXECUTION to the Cloudflare Worker in jobs/ (a Workflow
   * per job, a Workflow per brain build, a Cron Trigger for the ticker): this
   * server then starts no orchestrator and no ticker, and instead tells the Worker
   * at CODE_JOBS_URL (https, no trailing path) when a job is made, when the person
   * answers, approves, denies, adds budget or stops it, and when a brain needs
   * building. Every call is signed with CODE_JOBS_SECRET (HMAC-SHA256, five-minute
   * window, a nonce), and so is the Worker's call back to POST
   * /v1/internal/code/notify, which is how the push still goes out from here.
   * Anything but "cloudflare" is "local".
   */
  /**
   * Where each Xode project's code is kept for the chat to search all of it (src/code/project/copies.ts): one gzipped file a project, of
   * the latest read. Unset: kept in memory only (up to 300 MB of text), so a restart forgets them until the next read.
   */
  CODE_COPY_DIR: z.string().optional(),
  CODE_JOBS_MODE: z.preprocess((v) => (String(v ?? "").trim().toLowerCase() === "cloudflare" ? "cloudflare" : "local"), z.enum(["local", "cloudflare"])),
  CODE_JOBS_URL: z.string().trim().optional(),
  CODE_JOBS_SECRET: z.string().optional(),
  /**
   * THE LIVE SESSION (src/code/live, docs/cloudflare-jobs.md section 10). With jobs on Cloudflare, a job has a
   * room (a Durable Object) that holds a copy of its files for instant read, grep and glob, and keeps ONE runner
   * open for the whole job, so a command takes about a second instead of 30 to 60. CODE_LIVE_SESSION switches it
   * off (the job then reads through GitHub's API and runs each command as its own step, as before).
   *
   * The rules, all here:
   *   CODE_SESSION_IDLE_SEC     a session with no command for this long is closed (120)
   *   CODE_SESSION_MAX_MIN      the most minutes of live session one job may use, in all (20); it is also the
   *                             time limit of the GitHub workflow that hosts the runner
   *   CODE_ACTIONS_MONTHLY_MIN  the person's GitHub Actions minutes a month that Tailzu counts against (2000, a
   *                             free plan). At 80% the person is told once; at 95% Tailzu stops choosing GitHub's
   *                             computers for them until the month turns over. A public repo does not count
   * A session is opened late (only on the first command) and closed before the person is asked anything.
   */
  CODE_LIVE_SESSION: bool(true),
  CODE_SESSION_IDLE_SEC: z.coerce.number().int().min(5).max(3600).default(120),
  CODE_SESSION_MAX_MIN: z.coerce.number().int().min(1).max(120).default(20),
  CODE_ACTIONS_MONTHLY_MIN: z.coerce.number().int().min(0).max(1_000_000).default(2000),
  /**
   * THE PREVIEW AND THE DESIGN CHECK (docs/cloudflare-jobs.md "The preview", docs/artifacts.md section 11). A job built from an approved design
   * (artifacts/build.ts) can run the project's own dev server on its runner, look at it, and compare it to the design.
   *
   *   CODE_PREVIEW_IDLE_SEC  a preview that gets no request for this long is closed (300). It counts as session activity only while it is used,
   *                          and always inside CODE_SESSION_MAX_MIN
   *   PREVIEW_DOMAIN         wildcard mode, on the Worker: the registrable domain whose subdomains are previews, `<token>.<PREVIEW_DOMAIN>`.
   *                          A site of its own, never the app's or the API's (it runs the person's project)
   *   PREVIEW_HOST           cookie mode, on the Worker: one dedicated host, `https://<PREVIEW_HOST>/p/<token>/`. Used when PREVIEW_DOMAIN is not set
   *   CODE_DESIGN_CHECK      "false" skips the design round of the agent loop altogether (true)
   *   CODE_CLOUD_RUNNER      "false" never uses X0's cloud runner (a Cloudflare container per job, jobs/src/containers.ts), the place after the
   *                          person's PCs and GitHub's computers (true; it needs the Worker's XODE_RUNNER container and the live session)
   *   CODE_CLOUD_PAISE_PER_MIN  what a minute of it costs the person, rounded up per run (0: free, and a free place needs no yes)
   *   CODE_SCREENS           "false" skips the screens round: a job that changed what people see runs the app and keeps real screenshots of
   *                          the page for its report (src/code/agent/screens.ts). Needs a browser for shots and R2 for the pictures (true)
   *   ARTIFACT_SHOT_VIEWER_URL  the address of the viewer kept for screenshots: the same viewer deployed a second time with VIEWER_PARENT_ORIGINS=null
   *                          (viewer/docs/artifact-viewer.md section 14). It is NOT the app's viewer, which refuses the host page of a shot. Screenshots of a design need it
   *   ARTIFACT_SHOT_SECRET   signs the 7-day links to a job's screenshots; CODE_JOBS_SECRET when not set
   *   ARTIFACT_VIEWER_URL    the viewer the apps run an artifact in (the LiveView on Design and Live preview; src/artifacts/livehost.ts).
   *                          Not set: those screens draw the artifact's parts, as before
   *   ARTIFACT_APP_ORIGIN    the https origin the apps' host page runs as; it must be in that viewer's VIEWER_PARENT_ORIGINS
   *                          (default https://x0bot.com, the viewer's own default)
   */
  CODE_PREVIEW_IDLE_SEC: z.coerce.number().int().min(10).max(3600).default(300),
  PREVIEW_DOMAIN: z.string().trim().toLowerCase().optional(),
  PREVIEW_HOST: z.string().trim().toLowerCase().optional(),
  CODE_DESIGN_CHECK: bool(true),
  CODE_SCREENS: bool(true),
  CODE_CLOUD_RUNNER: bool(true),
  CODE_CLOUD_PAISE_PER_MIN: z.coerce.number().int().min(0).max(1000).default(0),
  ARTIFACT_SHOT_VIEWER_URL: z.string().trim().optional(),
  ARTIFACT_SHOT_SECRET: z.string().optional(),
  ARTIFACT_VIEWER_URL: z.string().trim().optional(),
  ARTIFACT_APP_ORIGIN: z.string().trim().optional(),
  /**
   * WHERE THIS PROCESS RUNS. "node" (default) is the VPS: every setting it needs is
   * checked. "worker" is the Cloudflare jobs Worker, which never transcribes
   * speech, serves the app, or takes a payment, so the settings only those need
   * (the speech provider's key) are not required of it. Set by jobs/wrangler.jsonc.
   */
  RUNTIME: z.preprocess((v) => (String(v ?? "").trim().toLowerCase() === "worker" ? "worker" : "node"), z.enum(["node", "worker"])),
  /** Cloudflare's Browser Rendering REST API, for WEB_BROWSER=cloudflare: an API token with "Browser Rendering - Edit", and the account. */
  CLOUDFLARE_ACCOUNT_ID: z.string().trim().optional(),
  CLOUDFLARE_API_TOKEN: z.string().trim().optional(),
  /**
   * THE PAGE READER AND ITS BROWSER (src/web, docs/web-reader.md). Shared by the
   * Xode's search tools and, later, anything Tailzu does on the web for a
   * person; it has no routes of its own.
   *
   * WEB_BROWSER: "off" (default) reads a page with a plain fetch only, and a page
   * that needs JavaScript answers needs_browser. "local" lets this server run its
   * own headless Chrome for those pages, behind a proxy of ours that refuses every
   * private address. It needs a Chrome: CHROME_PATH, or one found on the machine.
   * "cloudflare" renders those pages on Cloudflare's Browser Rendering (its REST
   * /content endpoint; CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN), which is
   * what the jobs Worker uses: it has no Chrome to start. Anything but these
   * three words is "off".
   */
  WEB_BROWSER: z.preprocess((v) => {
    const w = String(v ?? "").trim().toLowerCase();
    return w === "local" || w === "cloudflare" ? w : "off";
  }, z.enum(["off", "local", "cloudflare"])),
  /** Where Chrome is. Empty: look in /opt/pw-browsers, then for google-chrome, chromium and chromium-browser on PATH. */
  CHROME_PATH: z.string().trim().optional(),
  /**
   * The User-Agent the reader says it is. Printable ASCII, 300 characters at
   * most; anything else (or nothing) is the default. Keep the "+https://..."
   * part pointing at a page that tells a site owner who we are.
   */
  WEB_BOT_UA: z.string().optional().transform((v) => {
    const ua = (v ?? "").trim();
    return /^[\x20-\x7e]{1,300}$/.test(ua) ? ua : DEFAULT_WEB_BOT_UA;
  }),
  /**
   * How long a read page is kept, in minutes (migration 0026, or memory without
   * Supabase). Documentation hosts are kept for a day at least. 0 keeps nothing.
   */
  WEB_CACHE_TTL_MIN: z.coerce.number().int().min(0).max(10_080).default(360),
  /**
   * WEB SEARCH (src/web/search, docs/web-search.md): Xode's web_search and
   * research tools. The direct sources (npm, PyPI, crates.io, GitHub, Stack
   * Overflow, MDN, Hacker News, Wikipedia) need no key. Then, for a general web
   * search, tried in this order and only as many as it takes:
   *
   * WEB_SEARXNG_URL: the address of a SearXNG we run (https, public: every call
   * goes through the same guard that refuses private addresses, so an instance on
   * the server's own network has to be reached through the reverse proxy). Its
   * json format must be switched on. Anything that is not an https address is
   * ignored with a warning.
   * DuckDuckGo's HTML page comes next with no setting: free and for low volume
   * only (one request every two seconds), and not something to build on.
   * BRAVE_SEARCH_KEY: the paid fallback. SECRET: .env only.
   * WEB_SEARCH_PAID: "last" (the default: asked only when the free ones failed or found nothing) or "first" (asked for every question about
   * the world, the free ones only when it fails): better answers, at Brave's price for each search, on the plan of the person who asked.
   * STACKEXCHANGE_KEY: an app key from stackapps.com, which raises Stack Overflow's
   * 300 calls a day per address to 10,000. SECRET: .env only.
   *
   * WEB_SEARCH_DAILY and WEB_RESEARCH_DAILY hold one person to this many
   * general-web-search queries and this many research runs in 24 hours (in memory,
   * so a restart forgets). 0 turns that part off: no general web search, no research.
   */
  WEB_SEARXNG_URL: z.string().optional().transform((v) => {
    const raw = (v ?? "").trim();
    if (!raw) return undefined;
    try {
      const u = new URL(raw);
      if (u.protocol !== "https:" || u.username || u.password) return undefined;
      return `${u.origin}${u.pathname.replace(/\/+$/, "")}`;
    } catch {
      return undefined;
    }
  }),
  BRAVE_SEARCH_KEY: z.string().trim().optional().transform((v) => v || undefined),
  WEB_SEARCH_PAID: z.enum(["last", "first"]).catch("last").default("last"),
  STACKEXCHANGE_KEY: z.string().trim().optional().transform((v) => v || undefined),
  WEB_SEARCH_DAILY: z.preprocess((v) => (v === "" ? undefined : v), z.coerce.number().int().min(0).max(100_000).default(200)),
  WEB_RESEARCH_DAILY: z.preprocess((v) => (v === "" ? undefined : v), z.coerce.number().int().min(0).max(100_000).default(30)),
  /**
   * A LINK TO MEDIA (src/media/fromLink.ts, docs/media-links.md): read_page reads a link to a video, a sound, a picture or a file, and
   * what a video site says of a video. LINK_WATCH also has a YouTube video WATCHED, by the clip path's models (AGENT_VIDEO_MODEL, then
   * AGENT_VIDEO_FALLBACK_MODELS: Gemini takes a YouTube address as a video through OpenRouter). A video is many tokens, billed as used on
   * the person's plan, so LINK_WATCH_DAILY holds one person to this many in 24 hours (in memory, so a restart forgets). false, or 0: no
   * video is watched, and a YouTube link is answered from its title, its description and its poster, said to be that and no more.
   */
  LINK_WATCH: bool(true),
  LINK_WATCH_DAILY: z.preprocess((v) => (v === "" ? undefined : v), z.coerce.number().int().min(0).max(100_000).default(20)),
  /**
   * PLACES AND WEATHER (src/places/index.ts): Nudj's travel times and Nomaz's weather and stay distances.
   * PLACES_GEOCODER photon|nominatim|off and PLACES_ROUTER osrm|ors|off are off unless set; each has its address
   * (PLACES_GEOCODE_URL, PLACES_ROUTE_URL; Nominatim's must be set) so a public server can become our own. PLACES_ROUTE_KEY is
   * openrouteservice's key, a SECRET (.env only). PLACES_RATE_MS spaces requests (1100 for the public servers, 0 for our own).
   * PLACES_DRIVE_BUFFER multiplies free-flow drive times. PLACES_CONTACT goes in the User-Agent. WEATHER metno|off (default
   * metno, MET Norway, no key) and WEATHER_URL.
   */
  PLACES_GEOCODER: z.string().trim().toLowerCase().optional().transform((v) => (v === "photon" || v === "nominatim" ? v : "off")),
  PLACES_GEOCODE_URL: z.string().trim().optional().transform((v) => v || undefined),
  PLACES_ROUTER: z.string().trim().toLowerCase().optional().transform((v) => (v === "osrm" || v === "ors" ? v : "off")),
  PLACES_ROUTE_URL: z.string().trim().optional().transform((v) => v || undefined),
  PLACES_ROUTE_KEY: z.string().trim().optional().transform((v) => v || undefined),
  PLACES_RATE_MS: z.preprocess((v) => (v === "" ? undefined : v), z.coerce.number().int().min(0).max(10_000).default(1100)),
  PLACES_DRIVE_BUFFER: z.preprocess((v) => (v === "" ? undefined : v), z.coerce.number().min(1).max(3).default(1.3)),
  PLACES_CONTACT: z.string().trim().optional().transform((v) => v || undefined),
  WEATHER: z.string().trim().toLowerCase().optional().transform((v) => (v === "off" ? "off" : "metno")),
  WEATHER_URL: z.string().trim().optional().transform((v) => v || undefined),
  OPENROUTER_APP_URL: z.string().default("https://tulmi.local"),
  OPENROUTER_APP_NAME: z.string().default("Tulmi"),

  // --- Text-to-speech (voice output: read-aloud / screen-clarify) ---
  // Uses OPENAI_API_KEY. A name that starts with "gpt-realtime" reads text aloud over the realtime socket
  // (pipeline/tts.ts synthesizeRealtime); anything else goes to the speech endpoint. OpenAI removes
  // gpt-4o-mini-tts, tts-1 and tts-1-hd on 2027-01-06, so the default is the realtime model. A realtime read
  // that fails is read once more on gpt-4o-mini-tts until that date; from it, the error stands.
  OPENAI_TTS_MODEL: z.string().default("gpt-realtime-2.1-mini"),
  TTS_VOICE: z.string().default("alloy"),
  /**
   * THE VOICE, THROUGH OPENROUTER (pipeline/tts.ts synthesizeOpenRouter). Everything read aloud goes to OpenRouter's /audio/speech on
   * OPENROUTER_API_KEY — the key every model call here already uses — so no voice provider of its own has to be kept funded. The model is
   * ElevenLabs' (seventy-odd languages, Hindi and code-mixed Hinglish read properly), and a voice name the apps still send from the old
   * catalogue ("alloy", "nova", "marin"…) is mapped onto one of its voices (voiceForElevenLabs). Checked on 22 Nov: mp3 straight back,
   * a Hindi line read right, speed taken. false keeps the old OpenAI path (OPENAI_TTS_MODEL, OPENAI_API_KEY).
   */
  TTS_VIA_OPENROUTER: bool(true),
  OPENROUTER_TTS_MODEL: z.string().default("elevenlabs/eleven-multilingual-v2"),
  /** The voice when the request names none, or one this model does not have. One of the model's own (sarah, george, alice, brian…). */
  OPENROUTER_TTS_VOICE: z.string().default("sarah"),
  /** What a character costs on that model, in US dollars (OpenRouter's listed price), for the read's own tally. */
  OPENROUTER_TTS_USD_PER_CHAR: z.coerce.number().min(0).max(1).default(0.00008),
  TTS_FORMAT: z.enum(["mp3", "opus", "aac", "flac", "wav", "pcm"]).default("mp3"),
  /**
   * ASK'S OWN VOICE (routes/ask/voice.ts, POST /v1/agent/voice): an expressive model that makes the feelings and sounds written in
   * square brackets ("[warmly]", "[chuckles]": agent/voiceTags.ts), in a soft voice of the gender opposite to the person's (their
   * profile's), the female one when it is not known. Its own daily allowance of characters a person, so it never eats the words
   * dictation needs; past it, the app speaks in its built-in voice.
   */
  ASK_VOICE_MODEL: z.string().default("elevenlabs/eleven-v4-turbo"),
  /** The window's sign-in QR (routes/account/deviceLink.ts): "plain", or with Xobe's glass in it ("glass": shell/qrFace.ts). */
  SIGNIN_QR_STYLE: z.enum(["plain", "glass"]).default("glass"),
  ASK_VOICE_FEMALE: z.string().default("lily"),
  ASK_VOICE_MALE: z.string().default("eric"),
  ASK_VOICE_DAILY_CHARS: z.coerce.number().int().min(0).max(1_000_000).default(30_000),

  /**
   * Sign in with Apple, ended when the account is (src/auth/appleSignIn.ts, migration 0061): the Sign in with Apple key from Apple
   * Developer → Keys (Key ID, and the .p8 file's text, or that text in base64 on one line). With both, a deleted account's Apple sign-in
   * is revoked at Apple, as Apple asks. The team and the app's bundle id are the app's own. Needs CONNECTOR_TOKEN_KEY (the token is kept encrypted).
   */
  APPLE_SIWA_KEY_ID: z.string().optional(),
  APPLE_SIWA_PRIVATE_KEY: z.string().optional(),
  APPLE_SIWA_TEAM_ID: z.string().default("6552H8HYA4"),
  APPLE_SIWA_CLIENT_ID: z.string().default("com.tulmi.app"),
  /**
   * Mail the server sends itself (space invites, safety reports: src/botsBots/mail.ts) goes out through Xooteq Mail's Postal, the same
   * server that sends the sign-in codes. MAIL_API_KEY is an API key of the X0 Bot mail server in its dashboard (Settings → Sending →
   * the app → Keys), a SECRET (.env only); without it mail waits in the outbox. MAIL_FROM must be on a domain that mail server has, with
   * its DKIM record in place (Sending → the app → Domains).
   */
  MAIL_API_KEY: z.string().optional(),
  MAIL_API_URL: z.string().default("https://postal.mail.xooteq.online"),
  MAIL_FROM: z.string().default("X0 Bot <noreply@x0bot.com>"),
  /** Who the update mail comes from (src/you/updateMail): the same mail server and domain as MAIL_FROM, an address of its own. */
  UPDATE_MAIL_FROM: z.string().default("X0 Bot <activity@x0bot.com>"),
  // Supabase — optional when DEV_SKIP_AUTH is true.
  SUPABASE_URL: z.string().optional(),
  SUPABASE_SERVICE_KEY: z.string().optional(),
  SUPABASE_ANON_KEY: z.string().optional(),
  // The project's JWT signing secret (Supabase dashboard → Settings → API → JWT
  // Secret), for HS256-signed tokens. Used ONLY to verify a user JWT LOCALLY
  // (no network) so the rate limiter can key its buckets on the verified user
  // id instead of the coarse client IP. Optional: when unset (and the project
  // isn't using asymmetric keys the JWKS path can fetch), the limiter falls
  // back to per-IP keying — no behavior regression, just less granular.
  SUPABASE_JWT_SECRET: z.string().optional(),

  // Server
  PORT: z.coerce.number().default(8080),
  HOST: z.string().default("0.0.0.0"),
  NODE_ENV: z.string().optional(),

  // When true, auth + metering are skipped (local pipeline testing). Only
  // ever under NODE_ENV=development or test — see the boot-time refusal.
  DEV_SKIP_AUTH: bool(false),

  // The screen reply's prompt. From v5 it is the `writer` role (principles/
  // roles.ts), like every other writing path; v1 to v4 are the files in
  // shared/prompts/ (reply.v<N>.md). Roll back by exporting
  // REPLY_PROMPT_VERSION=v4 without a code change. (Cleanup has no file any
  // more: the writer's rules are the role's, its data is pipeline/assistPrompt.ts.)
  REPLY_PROMPT_VERSION: z.string().default("v5"),

  // Sentry (backend). Optional — the observability layer no-ops when unset,
  // so the value can safely stay empty in dev.
  SENTRY_DSN: z.string().optional(),
  SENTRY_ENVIRONMENT: z.string().default("production"),
  SENTRY_TRACES_SAMPLE_RATE: z.coerce.number().default(0.05),

  // Rate limiting — buckets are keyed by the locally verified user id when the
  // request carries a valid session, else by client IP (see the keyGenerator
  // in http/plugins.ts). Spending is bounded downstream by metering/quota.
  RATE_LIMIT_MAX: z.coerce.number().default(120),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().default(60_000),

  // Admin secret for every operator route over HTTP (x-admin-secret): the
  // control plane and its console, push, media, and the cache bump. Optional —
  // when unset, the admin endpoints refuse every request. Set to a long random
  // string (openssl rand -hex 32).
  ADMIN_SECRET: z.string().optional(),
  /**
   * Smart notifications (src/push): one push at most on a day there is a
   * reason for it, at the hour each person usually dictates. On unless set to
   * "false"; the control plane's push.smart.enabled turns it off live, per
   * audience, without a restart. Needs Supabase to do anything.
   */
  PUSH_ENGINE: bool(true),
  /** How often the engine looks for a push that has come due. */
  PUSH_TICK_SEC: z.coerce.number().int().min(60).max(3600).default(300),
  /** Only needed when "enhanced push security" is on for the Expo project. */
  EXPO_ACCESS_TOKEN: z.string().optional(),
  /**
   * The "Bots at work" Live Activity, pushed by the server (src/widgets/apns.ts, activity.ts; docs/widget-glance-v2.md section 6): when a
   * Xode job's step, question or end changes, its activity on the person's Lock Screen moves while the app is shut. Straight to Apple's
   * push service (HTTP/2, a JWT signed with the .p8 key), not through Expo. OFF, and nothing is registered or sent, unless the first four
   * are all set; the app then updates the activity itself whenever it fetches.
   *
   *   APNS_KEY_ID    the key's id (10 characters, Apple Developer → Keys)
   *   APNS_TEAM_ID   the team's id
   *   APNS_KEY_P8    the .p8 file's contents (newlines as written, or as \n). A SECRET: never logged
   *   APNS_TOPIC     the app's bundle id + ".push-type.liveactivity"
   *   APNS_ENV       production (default) or sandbox (a development build's activities)
   */
  APNS_KEY_ID: z.string().optional(),
  APNS_TEAM_ID: z.string().optional(),
  APNS_KEY_P8: z.string().optional(),
  APNS_TOPIC: z.string().optional(),
  APNS_ENV: z.preprocess((v) => (typeof v === "string" && v.trim() ? v.trim().toLowerCase() : undefined), z.enum(["production", "sandbox"]).default("production")),
  /**
   * The X0 widget's AI digest (src/widgets/digest.ts; docs/widget-glance-v2.md section 4): when three or more things changed since a
   * person last looked, one line (60 characters at most) from the cheapest model sums them up, written once per change. Off: the
   * situation lines (src/widgets/situation.ts), which cost nothing.
   */
  WIDGET_DIGEST: bool(false),
  /**
   * THE NATIVE LOOKS (shared/native/looks.json; docs/native-looks.md): the Home Screen widgets, the iOS Live Activity, the Android
   * ongoing notice and the keyboard's skins drawn from DATA by native interpreters in the store build, instead of from the
   * hand-written native views.
   *
   * EVERY ONE OF THESE SHIPS OFF. Launch dark is the whole plan: until the owner's own phone has been through the device
   * checklist, an old build and a new build must see exactly what they see today, and turning one of these off again must put
   * every phone back on its native view at its next open with nothing to uninstall.
   *
   *   NATIVE_LOOKS         the master switch: the bootstrap flag, GET /v1/native/looks, and `look` on any glance. Off: no flag,
   *                        no catalog, no look, and every widget draws the view compiled into its build
   *   NATIVE_ACTIVITY      Live Activity designs on their own (iOS). Needs NATIVE_LOOKS. Off: pushes carry no `look` and the
   *                        hand-drawn banner and island regions draw, region by region
   *   KEYBOARD_SKINS       the keyboard's skin expansion (experience/keyboard/skin.ts) and the Keybot skin picker. Off: the key
   *                        tree is exactly today's, whatever a keyboard says it can draw
   *   KEYBOARD_SKINS_USERS a comma-separated list of account ids. Set, only those accounts get a skinned tree or the picker,
   *                        even with KEYBOARD_SKINS on — the keyboard's own testers' stage, since a key tree has no `targets`
   *                        the way a design does. Empty (the default) means the switch alone decides
   *   KEYBOARD_WEB_MIC     the iPhone keyboard records inside the keyboard, through a page it loads from this server
   *                        (experience/keyboard/micRoute.ts), instead of opening the app on the mic key. Off: every keyboard's
   *                        config says the mic route is "app", which is what they all do today
   *   KEYBOARD_WEB_MIC_USERS a comma-separated list of account ids. Set, only those accounts get the in-keyboard mic even with
   *                        KEYBOARD_WEB_MIC on (the testers' stage). Empty (the default): the switch alone decides
   *   ACTIVITY_PUSH_START  "Bots at work" may be STARTED by a push while the app is shut (iOS 17.2+, ActivityPushStart). Off:
   *                        start tokens are not kept and nothing is pushed to them; the app still starts its own activity
   *   ANDROID_BOTS_NOTICE  the Android ongoing "Bots at work" notice (LiveUpdate1). Off: nothing is sent and Android has no
   *                        notice, which is what it has today
   *   BOTS_SCENES          looks format 2 (scenes) for builds that declare BotMoments2. Off: every build is treated as format
   *                        1: the bootstrap's `bots.looks` is today's { v, url }, screens send each format-2 moment's
   *                        fallback act, and nothing names a scene
   *   BOTS_SCENES_USERS    a comma-separated list of account ids. Set, only those accounts get format 2 even with BOTS_SCENES
   *                        on (the owner's device checks, then internal accounts). Empty (the default): the switch decides
   *   SDUI_V2              the screen vocabulary 2 (pure/SPEC.md section 2: expressions, templates, rules, motion, gestures,
   *                        lists, inputs, media, paint, device facts, local values, data, shell). ON by default (the media viewer's
   *                        player, the call room); SDUI_V2=false in the env turns it off. Off: no client is treated as
   *                        having any block, so a screen that states `needs` is never served as one — a builder's sduiV2Live()
   *                        check keeps drawing today's screen and nobody sees the "open X0 again" page
   *   SDUI_V2_USERS        a comma-separated list of account ids. Set, only those accounts are served a vocabulary-2 screen,
   *                        even with SDUI_V2 on. Empty (the default): the switch alone decides
   */
  NATIVE_LOOKS: bool(false),
  NATIVE_ACTIVITY: bool(false),
  KEYBOARD_SKINS: bool(false),
  KEYBOARD_SKINS_USERS: orDefault(""),
  KEYBOARD_WEB_MIC: bool(false),
  KEYBOARD_WEB_MIC_USERS: orDefault(""),
  ACTIVITY_PUSH_START: bool(false),
  ANDROID_BOTS_NOTICE: bool(false),
  BOTS_SCENES: bool(false),
  BOTS_SCENES_USERS: orDefault(""),
  SDUI_V2: bool(true),
  SDUI_V2_USERS: orDefault(""),
  /**
   * THE PHONE'S OWN THINGS (docs: perms). Each is off, so a server deployed before the store build draws none of the three
   * buttons, and an older binary that declares no capability would not get them anyway.
   *
   *   PERM_LOCATION            "Use my location" on Nudj's "Where does your day start?" card. Off: the card is today's,
   *                            with the field alone
   *   PERM_CONTACT_PICK        "Add from contacts" on a space's Invite page and on Spaces' start screen (the system's own
   *                            picker, no permission). Off: the email field alone, as today
   *   PERM_HEALTH_IOS          the fitness bot's "Count my workouts from Apple Health" row, on iPhone
   *   PERM_HEALTH_IOS_USERS    a comma-separated list of account ids. Set, only those accounts get the row on iPhone, even
   *                            with PERM_HEALTH_IOS on. Empty (the default) means the switch alone decides
   *   PERM_HEALTH_ANDROID      the same row on Android, where it reads Health Connect. Stays off until Google has approved
   *                            the Health Connect form and a build carries the library
   *   PERM_HEALTH_ANDROID_USERS  the account list for the stage between the first Health Connect build and Google's own list
   *                            reaching Health Connect: Play's review account and our test accounts reach the row (so the
   *                            reviewer sees the screen the declaration is for), nobody else does
   *
   * The route that stores the days reads the same pair, so a row the server would not draw is a row the route refuses.
   */
  PERM_LOCATION: bool(false),
  PERM_CONTACT_PICK: bool(false),
  PERM_HEALTH_IOS: bool(false),
  PERM_HEALTH_IOS_USERS: orDefault(""),
  PERM_HEALTH_ANDROID: bool(false),
  PERM_HEALTH_ANDROID_USERS: orDefault(""),
  /**
   * BUILD 8.9.1'S OWN THINGS (docs: perms2). Each is off, so a server deployed before the store build draws none of the new rows,
   * and an older binary, which declares none of the capabilities, would not get them anyway. Each row is drawn only when the
   * phone declared its capability AND its switch is on (experience/bots/kit.ts), and each route that stores something reads the
   * same switch, so a row the server would not draw is a row the route refuses.
   *
   *   PERM_CALENDAR_ADD        "Add to my calendar" on a plan item: the phone's OWN event editor, already filled in. No
   *                            permission on either phone, and nothing of the phone's calendar is ever read
   *   PERM_CALENDAR_READ       "Plan around my calendar" on Nudj (iPhone 17+, and Android from 8.9.1 behind
   *                            PERM_CALENDAR_READ_ANDROID): BUSY TIMES ONLY for 14 days, never an event's name, place, notes
   *                            or people. An Android phone without that half shows Connect Google Calendar instead
   *   PERM_REMINDERS           "Sync with Reminders" (iPhone 17+): the one list X0 Bot makes, called X0 Bot, and no other
   *   PERM_FOCUS               "Hold calls during a Focus" (iPhone's own Focus Filter) / "during Do Not Disturb" (Android).
   *                            On or off and the choice only; never which Focus
   *   PERM_MOTION              "Count my steps with Motion & Fitness" on a fitness bot, when Apple Health is not used (iPhone)
   *   PERM_MOTION_DRIVE        "Wait while I'm driving": the same Motion grant answers "driving" or "not driving" just before a
   *                            Nudj call. Its own switch, because N0 may cut the check and its words with it
   *   PERM_HEALTH_SLEEP_IOS    "Also count my sleep" on a fitness bot whose health is already on, on iPhone
   *   PERM_HEALTH_SLEEP_IOS_USERS      a comma-separated list of account ids; empty means the switch alone decides
   *   PERM_HEALTH_SLEEP_ANDROID        the same row on Android, where it reads Health Connect's sleep. Stays off until Play has
   *                            approved the refiled Health Connect form AND a build carries READ_SLEEP
   *   PERM_HEALTH_SLEEP_ANDROID_USERS  the account list for the stage between that build and Google's own list propagating
   *   PERM_ARRIVAL             "Remind me when I get there" on a plan item with a place (iPhone): the phone's own system
   *                            watches the place; this server is never told where the person is, or that they arrived
   */
  PERM_CALENDAR_ADD: bool(false),
  PERM_CALENDAR_READ: bool(false),
  PERM_REMINDERS: bool(false),
  PERM_FOCUS: bool(false),
  PERM_MOTION: bool(false),
  PERM_MOTION_DRIVE: bool(false),
  PERM_HEALTH_SLEEP_IOS: bool(false),
  PERM_HEALTH_SLEEP_IOS_USERS: orDefault(""),
  PERM_HEALTH_SLEEP_ANDROID: bool(false),
  PERM_HEALTH_SLEEP_ANDROID_USERS: orDefault(""),
  PERM_ARRIVAL: bool(false),
  /**
   * THE ANDROID HALVES OF 8.9.1 (docs: perms2). The same shape as PERM_HEALTH_IOS / PERM_HEALTH_ANDROID, and for the same
   * reason: Android's half of each feature arrives in its own build, behind its own build switch, and for arrival reminders
   * behind Play's own review. One switch for both phones would mean turning a row on for iPhone people turns it on for
   * Android people whose binary cannot do it.
   *
   *   PERM_CALENDAR_READ_ANDROID   "Plan around my calendar" on Android: READ_CALENDAR, busy times only, 14 days. No Play
   *                                declaration, so this is the first of the three that can go on — once an Android build
   *                                carries TULMI_ANDROID_CALENDAR
   *   PERM_MOTION_ANDROID          "Count my steps" on an Android fitness bot, and the "in a car?" check, both behind
   *                                ACTIVITY_RECOGNITION. Android sends NO workouts, ever (there is no reliable source), so
   *                                the row's words differ and the Moves line says steps only
   *   PERM_MOTION_DRIVE_ANDROID    "Wait while I'm driving" on Android, SEPARATELY from the steps half. It needs its own
   *                                switch because Android's answer is often "unknown" (there is no motion history to query,
   *                                only transitions the phone was awake for), so the honest move may be to ship the steps and
   *                                leave the driving check off — and PERM_MOTION_DRIVE is shared with the iPhone, where the
   *                                answer is good, so turning THAT off to spare Android would take it from iPhone people too
   *   PERM_ARRIVAL_ANDROID         "Remind me when I get there" on Android. STAYS OFF until Play has approved the
   *                                background-location declaration AND an Android build carries TULMI_ANDROID_ARRIVAL
   *   PERM_ARRIVAL_ANDROID_USERS   an account list for a private test only; empty in production (the default), which means
   *                                the switch alone decides. Play approves background location for the whole app at once,
   *                                so there is no stage to hold back, and a list left in it hides the row from everyone
   *                                not on it — the Play reviewer included
   */
  PERM_CALENDAR_READ_ANDROID: bool(false),
  PERM_MOTION_ANDROID: bool(false),
  PERM_MOTION_DRIVE_ANDROID: bool(false),
  PERM_ARRIVAL_ANDROID: bool(false),
  PERM_ARRIVAL_ANDROID_USERS: orDefault(""),
  /**
   * REPLYING TO A BOT FROM ITS NOTIFICATION (src/bots/notifyReply.ts, docs/widgets.md §5). Launch dark: off, so no push carries the
   * new category and POST /v1/bots/:slug/notify-reply answers 404. Nothing on the phone changes either way.
   *
   *   NOTIFY_REPLY           the switch
   *   NOTIFY_REPLY_USERS     a comma-separated list of account ids. Set, only those accounts get the Reply button and the route,
   *                          even with NOTIFY_REPLY on. Empty (the default) means the switch alone decides
   *   NOTIFY_REPLY_PER_HOUR  replies one person may send from notifications in an hour (the model runs for each)
   */
  NOTIFY_REPLY: bool(false),
  NOTIFY_REPLY_USERS: orDefault(""),
  NOTIFY_REPLY_PER_HOUR: z.coerce.number().int().min(1).max(500).default(20),
  /**
   * Shared secret for RevenueCat's webhook.
   *
   * RevenueCat sends it as the Authorization header, verbatim, on every event.
   * Without it the endpoint refuses everything: an unauthenticated webhook
   * that grants entitlements is a free subscription for anyone who finds the
   * URL, so this fails closed rather than open.
   */
  REVENUECAT_WEBHOOK_SECRET: z.string().optional(),
  /**
   * The entitlement id(s) that mean "paid for Tailzu". Comma-separated.
   *
   * This is a FILTER, not just a default. A RevenueCat project can hold more
   * than one app and more than one product, and its webhook is configured per
   * project — so purchases of anything in it land on our endpoint. Only events
   * naming an id listed here grant access.
   *
   * Several products mapped to ONE entitlement (monthly, annual, lifetime)
   * need nothing here. Several paid TIERS do: "pro,unlimited".
   *
   * THE DEFAULT HAS TO BE THIS PROJECT'S OWN ID, and it was "pro" — a name
   * borrowed from RevenueCat's documentation and true of nobody's project by
   * accident. The entitlement here is called TAILZU AIR, so every purchase
   * that ever completed was filtered out on arrival: money taken, webhook
   * accepted, 200 returned, nothing granted. The failure leaves no error
   * anywhere, because refusing an entitlement we were not asked about is
   * exactly what this filter is for.
   *
   * It matches PAYWALL_CONFIG.entitlement, which is what the apps are told to
   * look for — the two are the same question asked at both ends, and
   * the two must stay the same. Not imported from there: the catalog reads this config, and that would be a cycle.
   */
  REVENUECAT_ENTITLEMENT: z.string().default("TAILZU AIR"),
  /**
   * The RevenueCat web purchase link, for the desktop app.
   *
   * WHY THE DESKTOP NEEDS ONE AT ALL. RevenueCat has no desktop SDK, so the
   * window cannot call `iap.subscribe` the way the phones do — it rendered the
   * paywall with every row on it dead. A web purchase link is the way through,
   * and it is nearly free here because the identity already lines up: the
   * phones configure RevenueCat with `appUserID: <supabase user id>`, the
   * webhook resolves that same id back, and a web purchase for the same id
   * lands on the same customer and writes the same entitlements row. Nothing
   * about the webhook changes — it keys on the event type, the entitlement and
   * the user, and only RECORDS the store.
   *
   * So a user who paid on a phone is already entitled in the window, and one
   * who pays in the window is entitled on their phone.
   *
   * WHICH BILLING ENGINE IS BEHIND IT IS A DASHBOARD CHOICE, NOT A CODE ONE.
   * RevenueCat backs these links with its own billing, with Stripe, or with
   * Paddle, and nothing on this side can tell the difference — the link is a
   * link, the webhook is the same webhook, and `store` is recorded rather than
   * branched on. That matters because Paddle is the MERCHANT OF RECORD: it
   * registers, collects and remits sales tax worldwide, which Stripe does not.
   * Swapping to it later is a new link in this variable.
   *
   * WHERE THE USER ID GOES IS PART OF THE LINK. The shapes differ — a hosted
   * paywall link takes a trailing path segment, a Web Purchase Link takes an
   * `app_user_id` query parameter — and guessing wrong is the failure that
   * looks like success: the card is charged and the webhook arrives with no id
   * to attach it to. Put `{app_user_id}` where it belongs, e.g.
   * `https://pay.rev.cat/xxxx/{app_user_id}`; with no placeholder the desktop
   * appends `?app_user_id=…`, which is what a Web Purchase Link expects.
   *
   * This is a PUBLIC link, not a credential — it is opened in the user's
   * browser and is safe in a flag. The secret key is the other value below and
   * must never leave the server.
   *
   * Unset means no web purchase path: the desktop is told so and is never
   * blocked by a paywall it has no way to pass.
   */
  REVENUECAT_WEB_PAYWALL_URL: z.string().url().optional(),
  /**
   * TAILZU'S OWN PAY PAGE (GET /pay, served as x0bot.com/pay): the plans
   * for the buyer's market, and Razorpay's checkout over them. The desktop's
   * Subscribe opens it, by a link the server signs for the account
   * (razorpay.payLink), when REVENUECAT_WEB_PAYWALL_URL is
   * https://x0bot.com/pay (or, from before the move, https://tailzu.space/pay).
   *
   * Razorpay has no RevenueCat integration, so this server is the whole
   * integration (src/billing/razorpay.ts): it creates every subscription,
   * checks the checkout's signature, and keeps its own table of Razorpay
   * subscriptions current from Razorpay's webhook.
   *
   *   RAZORPAY_KEY_ID          rzp_test_… first, rzp_live_… once proven.
   *                            Public: it is in the page that opens checkout.
   *   RAZORPAY_KEY_SECRET      SECRET: .env only.
   *   RAZORPAY_WEBHOOK_SECRET  the secret typed when adding the webhook
   *                            (https://api.x0bot.com/v1/billing/razorpay).
   *                            SECRET: .env only.
   *   RAZORPAY_PLANS           the plans on sale, each tagged with its market
   *                            and period — exactly what
   *                            scripts/razorpay-plans.mjs prints:
   *                              IN:lite:plan_…,IN:elite:plan_…,
   *                              world:lite:plan_…,world:elite:plan_…
   *                            (both billed monthly; a line still naming
   *                            "monthly" sells it as Lite, "annual" is only
   *                            kept for the people on it). The first of a
   *                            market and tier is on sale; one after it is an
   *                            old price, kept so that the people paying it
   *                            keep their plan and their renewals
   *                            IN is shown to a browser in India's time zone,
   *                            world to every other. Public ids.
   *
   * Checked by the code that reads it, not here: a malformed entry takes that
   * plan off sale, it does not stop the server booting.
   */
  RAZORPAY_KEY_ID: z.string().default(""),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
  RAZORPAY_PLANS: z.string().default(""),
  /**
   * META (Facebook/Instagram ads): the dataset the site's pixel and this
   * server's Conversions API both report to (src/ads/meta.ts).
   *
   *   META_PIXEL_ID          the dataset's id (Events Manager → the dataset →
   *                          Settings). Public: it is in every page's pixel.
   *                          Empty = no pixel on the site, nothing sent.
   *   META_CAPI_TOKEN        Conversions API access token (same Settings tab →
   *                          Conversions API → Generate access token).
   *                          SECRET: .env only. Empty = the pixel alone.
   *   META_TEST_EVENT_CODE   Events Manager → Test events, while checking
   *                          that events arrive. Remove once they do: events
   *                          sent with it are test events, not conversions.
   *   META_GRAPH_VERSION     the Graph API version the events go to.
   *   META_SKIP_EUROPE       the site loads no pixel for a visitor whose clock
   *                          is in Europe: there is no consent banner, and
   *                          there the pixel needs one.
   */
  META_PIXEL_ID: z.string().regex(/^\d*$/, "META_PIXEL_ID is the dataset's number").default(""),
  META_CAPI_TOKEN: z.string().default(""),
  META_TEST_EVENT_CODE: z.string().default(""),
  META_GRAPH_VERSION: z.string().regex(/^v\d+\.\d+$/).default("v26.0"),
  META_SKIP_EUROPE: bool(true),
  /**
   * THE LANDING PAGE'S LIVE DEMO. Off by default, on purpose.
   *
   * x0bot.com lets a visitor press a mic, talk for a few seconds, and see
   * their own words come back clean — no account, no install. That is the
   * whole pitch, and it is also an unauthenticated route that spends real
   * recogniser and model calls. Bounded three ways: a kill switch, a clip
   * length cap, and a per-IP rate. Turning it on is a decision about money,
   * so it is a line in .env rather than a default.
   */
  DEMO_ENABLED: bool(false),
  /**
   * Google sign-in on Android by way of Supabase's own OAuth page.
   *
   * The native Google client returns to `com.tulmi.app:/oauthredirect`, and a
   * build that never claimed that scheme strands the user on Google after
   * consent. Claiming it is a manifest change, which no OTA can carry. This
   * is the way round that: with it ON, the app opens Supabase's Google flow
   * instead, Supabase finishes Google with the web client secret it already
   * holds, and lands on /auth/callback here — which hands the session to the
   * app on tulmi://, a scheme every build has always claimed.
   *
   * Off by default because it needs two things done first: the callback URL
   * in Supabase → Auth → URL Configuration → Redirect URLs — as
   * `https://<host>/auth/callback**`, because the return now carries a
   * `?state=` (AUTH_CALLBACK_REQUIRE_STATE) — and the Google provider there
   * configured with the web client id AND secret.
   */
  AUTH_GOOGLE_WEB: bool(false),
  /**
   * /auth/callback hands a sign-in to the app only when the return carries a
   * `state` — the one the app minted when it started that sign-in, and the
   * only thing that lets the app tell its own flow from a link minted for
   * someone else's account (login CSRF; see routes/site/demo.ts).
   *
   * On by default. Off is a rollout valve and nothing else: an app bundle
   * from before the state existed sends none, so its Google-on-Android
   * sign-in would be refused. Set false only if this server ships before the
   * app update that sends the state has reached people, and back to true once
   * it has. It also needs Supabase's Redirect URLs to accept the query (see
   * docs/SUPABASE.md): `https://<PUBLIC_ORIGIN host>/auth/callback**`.
   */
  AUTH_CALLBACK_REQUIRE_STATE: bool(true),
  /** Longest clip the demo will accept, in seconds. A pitch, not a dictation. */
  DEMO_MAX_SECONDS: z.coerce.number().default(15),
  /** Demo calls one visitor may make per minute. */
  DEMO_PER_MINUTE: z.coerce.number().default(6),
  /**
   * Demo calls the whole server makes in a UTC day. The per-visitor rate is
   * not the ceiling: behind the site every visitor arrives from Vercel, so
   * the visitor is read from Vercel's header — which anyone calling the API
   * directly can also send. This is the number that bounds the bill.
   */
  DEMO_PER_DAY: z.coerce.number().default(500),
  /** Pages that may spend a demo call, by Origin (comma-separated). The
   *  API's own PUBLIC_ORIGIN, which serves a copy of the page, is added.
   *  Both domains while the move to x0bot.com lasts (src/domains.ts). */
  DEMO_ORIGINS: z.string().default("https://x0bot.com,https://www.x0bot.com,https://tailzu.space,https://www.tailzu.space"),
  /**
   * Where the landing page lives. `index.html` here is served at `/`; absent,
   * `/` sends people to /download so the apex is never a blank page. Bind
   * mounted from ~/tulmi/site on the server, so publishing the site is one
   * scp — the same shape as /downloads.
   */
  SITE_DIR: z.string().default("/data/site"),
  /**
   * WHETHER x0bot.com SHOWS ASK, served as /v1/site's top-level `ask`.
   *
   *   off   (default) the page keeps an empty #ask shell, no nav entry, no
   *         Alt-twice egg: nothing about an unreleased feature is shown
   *   soon  the section, as "Coming to the desktop app", with no download
   *         button beside it
   *   live  "New in the desktop app", with the desktop downloads
   *
   * A console rule on /ask ("soon") flips it with no deploy; this is the
   * value with no rule. Anything else reads as "off" rather than stopping
   * the server, because a typo here should hide a section, not the API.
   */
  ASK_SITE: z.string().optional().transform(askSite),
  /**
   * RevenueCat REST secret key (sk_…), for asking about a user directly.
   *
   * Optional, and a different direction from the webhook: the webhook is
   * RevenueCat telling us, this is us asking. It exists because webhooks get
   * missed — a delivery fails, the server is restarting, an event is dropped —
   * and a missed one leaves a paying customer metered as free with nothing to
   * notice it. With this set the server can check for itself and heal.
   */
  REVENUECAT_API_KEY: z.string().optional(),
  // The PUBLIC SDK keys the apps configure RevenueCat with. Not secrets: they
  // ship inside every binary and sit in the update manifest in plain text.
  //
  // They are here because the app can no longer be trusted to keep its own
  // copy. app.config.ts bakes them from the build environment, and that config
  // is re-evaluated on every `eas update` — so an update published from a
  // machine without them set replaces two working keys with two empty strings,
  // and purchases stop in a build that was made correctly.
  REVENUECAT_IOS_KEY: z.string().optional(),
  REVENUECAT_ANDROID_KEY: z.string().optional(),
  /**
   * Whether a SANDBOX purchase grants access. True while you are testing.
   *
   * RevenueCat marks TestFlight, Xcode and Play internal-track purchases as
   * sandbox, and they cost nothing. Before launch that is exactly what you
   * want — it is the only way to test the paid path. After launch it is a free
   * subscription for anyone on a test build, so set this to false.
   *
   * Sandbox GRANTS are logged loudly for that reason. Revokes always apply:
   * the sandbox setting must never be able to keep access alive.
   */
  REVENUECAT_ALLOW_SANDBOX: bool(true),

  // --- App review ---------------------------------------------------------
  /**
   * The email address App Review and Play Review sign in with.
   *
   * Both stores need an account that reaches the whole app, and neither
   * reviewer can receive an OTP at an address they do not own or complete a
   * Sign in with Apple flow on a shared test device. So this one address takes
   * a PASSWORD instead of a code: the app shows a password field only when the
   * typed email matches this, and signs in against Supabase normally.
   *
   * Unset = the path does not exist. Set it for the submission, clear it after
   * — that is a container restart, not a release, which is the point of it
   * living here rather than in the binary.
   */
  REVIEW_EMAIL: z.string().optional(),
  /**
   * The code that address signs in with.
   *
   * A fixed pair, held here, that passes auth: type the email, type this, you
   * are in. It exists because sign-in is one-time codes and a reviewer cannot
   * open our inbox — Supabase offers fixed test codes for phone numbers and has
   * no equivalent for email, so the pair has to live on our side.
   *
   * BOTH must be set for the path to exist. Either one alone is nothing, so a
   * half-finished configuration cannot leave a door ajar.
   *
   * Not a password: it never reaches Supabase's password field. The server
   * checks it, and on a match mints a one-time link for that account — the same
   * kind of link the emailed code redeems. The session that comes back is an
   * ordinary session, indistinguishable from any other user's.
   *
   * SIX DIGITS. Not a choice — the code screen strips non-digits and truncates
   * to six, because it is the same screen every user types an emailed code
   * into. Anything longer, or with a letter in it, silently becomes something
   * else on the way in and simply never matches.
   *
   * So this is one secret in a million, behind an address every client is told.
   * What makes that survivable is the route's own rate limit — eight attempts a
   * quarter-hour, far below the app's — and the fact that the pair is set for a
   * submission and cleared when review passes. Clearing it is a container
   * restart, not a release. Do it.
   */
  REVIEW_CODE: z.string().optional(),
  /**
   * Accounts that skip everything between launch and the app.
   *
   * A reviewer has three minutes and a checklist. Sending them through an
   * intro, a language pick, a permission primer and a keyboard-enable
   * walkthrough is how a submission comes back as "we could not locate the
   * described functionality". Comma-separated Supabase user ids: these land on
   * home, are treated as entitled so no paywall appears, and are never shown
   * the arrival prompt.
   *
   * Ids, not the email, because the email is what they TYPE and the id is what
   * the token PROVES — and the whole point is that this cannot be claimed by
   * anyone who merely knows the address.
   */
  REVIEW_USER_IDS: z.string().default(""),

  // Static bearer tokens for non-Supabase clients (the desktop app). A
  // comma-separated list of LONG random secrets; a request whose Authorization
  // bearer matches one (timing-safe) is authenticated as a stable synthetic
  // user derived from the token — no Supabase round-trip, no JWT expiry (a
  // Supabase access token dies in ~1h, which would break a config-file client
  // hourly). Mint with `openssl rand -hex 32`. Unset → feature off.
  STATIC_BEARER_TOKENS: z.string().optional(),

  // Input length caps — refuse any request whose text field exceeds this many
  // characters, so a runaway client can't burn LLM budget on huge inputs. 10k
  // chars ≈ 2500 tokens ≈ a healthy 2-minute dictation.
  MAX_TEXT_LENGTH: z.coerce.number().default(10_000),

  // Free-tier ceiling per calendar month. When set (positive number), any
  // signed-in user who exceeds it is refused with `quota_exceeded` BEFORE the
  // paid upstream call is made. Unset / 0 = no ceiling.
  /**
   * The free tier is measured in WORDS REFINED — the words Tailzu writes for
   * you, which is the thing the product actually does and the thing that costs
   * money to produce. Not minutes spoken: a user who dictates slowly is not
   * costing more than one who dictates fast, and metering them differently
   * would be arbitrary from their side.
   *
   * 0 disables a cap. Audio is left at 0 on purpose — one meter is legible,
   * two is a thing users have to reason about.
   */
  /**
   * User ids that skip the free-tier cap. Comma-separated, empty by default.
   *
   * FOR OPERATOR TOKENS, AND IT IS A BILLING BYPASS — hence a list of exact
   * ids rather than a flag. The quality harness authenticates with a
   * STATIC_BEARER_TOKENS value, which resolves to a synthetic `static-<hash>`
   * user; that id is not a UUID, so it cannot have an entitlements row (the
   * table's foreign key points at auth.users), and there was no other way to
   * lift the cap for it. A 79-case run exhausted the monthly free words and
   * reported 63 quota errors as quality failures.
   *
   * Do not put a real account in here. Raising FREE_MONTHLY_WORDS instead
   * would have done the same job for the harness and handed it to every user
   * at the same time.
   */
  QUOTA_EXEMPT_USER_IDS: z.string().optional(),
  /**
   * ABUSE AND FRAUD PREVENTION (src/trust, docs/trust.md). Not tracking, not ads, not analytics: the server looks at the KIND of
   * network a request comes from (home, mobile, data centre, VPN, Tor) and how many accounts come from it, and asks Apple and
   * Google whether a request is our real app on a real device. No device or person id is ever built from device or network traits.
   *
   *   TRUST               off (the default) | shadow | on. Off: nothing is collected, scored or acted on. Shadow: rows and scores
   *                       are written and the action it WOULD take is logged; nothing is held or slowed. On: the actions whose own
   *                       switch is true in the `trust` control surface happen.
   *   TRUST_HASH_KEY      the key the network, email and install hashes are keyed with (32+ characters, openssl rand -hex 32). A
   *                       SECRET: .env only, never in Supabase, a backup, a log or the repo. Missing, TRUST stays effectively off
   *                       and the server warns at start, as BOT_KEY_PEPPER does. Changing it forgets every count.
   *   TRUST_LISTS_DIR     where the public network lists the server downloads itself are kept (a volume, so a restart keeps the
   *                       last good copy).
   *   TRUST_PROXY_CIDRS   which addresses may set X-Forwarded-For: the proxy's own ranges, not a hop count (docs/trust.md).
   *                       The compose network's subnet by default, which covers both the bundled Caddy and a host nginx.
   *   TRUST_ATTEST        off (the default) | shadow | on: App Attest, DeviceCheck and Play Integrity. Needs the keys below.
   *
   * The attestation keys are SECRETS and go into .env by hand in an SSH session (docs/trust.md, never through chat or a ticket).
   * PLAY_INTEGRITY_CLOUD_PROJECT is not a secret (it is also sent to the phone in the bootstrap's trust ask).
   */
  TRUST: z.preprocess((v) => {
    const s = String(v ?? "").trim().toLowerCase();
    return s === "on" || s === "shadow" ? s : "off";
  }, z.enum(["off", "shadow", "on"])),
  TRUST_HASH_KEY: z.string().optional(),
  TRUST_LISTS_DIR: orDefault("/data/trust"),
  TRUST_PROXY_CIDRS: orDefault("172.16.0.0/12,192.168.0.0/16,10.0.0.0/8,127.0.0.1/32,::1/128"),
  TRUST_ATTEST: z.preprocess((v) => {
    const s = String(v ?? "").trim().toLowerCase();
    return s === "on" || s === "shadow" ? s : "off";
  }, z.enum(["off", "shadow", "on"])),
  APPLE_DEVICECHECK_KEY_ID: z.string().optional(),
  APPLE_DEVICECHECK_PRIVATE_KEY: z.string().optional(),
  PLAY_INTEGRITY_SERVICE_ACCOUNT: z.string().optional(),
  PLAY_INTEGRITY_CLOUD_PROJECT: z.string().trim().optional(),
  /**
   * TAILZU IS FREE, FOR NOW: no word limit for anyone, and nothing anywhere
   * that sells — no paywall, no plans, no "upgrade", no out-of-words or
   * low-words prompts, no prices on the site. The meters still count, so the
   * day this goes back to false every limit and screen returns as it was,
   * with no app build: set FREE_FOR_ALL=false in .env and deploy.
   */
  FREE_FOR_ALL: bool(true),
  FREE_MONTHLY_AUDIO_SECONDS: z.coerce.number().default(0),
  FREE_MONTHLY_WORDS: z.coerce.number().default(800),
  /**
   * Seconds of questions spoken to Ask a free account may send in a month,
   * on the live stream or as an Ask step's recording. Their words are never
   * written anywhere, so they do not spend the words above; without a
   * ceiling of their own, a stream that called itself a question was
   * transcription without end. Half an hour is several hundred questions.
   * 0 = no ceiling.
   */
  FREE_MONTHLY_AGENT_AUDIO_SECONDS: z.coerce.number().default(1800),
  /**
   * Questions about a picture a free account may ask Ask in a day. Each is a
   * vision call carrying an image, metered as no words and no seconds, so no
   * ceiling above ever reached it: 60 a minute, around the clock, was free.
   * Counted in memory, as the rate limits are. 0 = no ceiling.
   */
  FREE_DAILY_AGENT_PICTURES: z.coerce.number().int().min(0).default(100),

  // --- Earned words -------------------------------------------------------
  // The free plan grows when it is used. See src/usage/allowance.ts for why
  // frequency is rewarded and volume is not; these are the dials.
  //
  // Scaled to the base. With 800 free and 5,000 earnable, the earned half was
  // six times the plan — the number the user was given would have been a
  // rounding error beside the number they won, and "free words" would have
  // stopped meaning anything. 1,600 keeps earning worth chasing (it can triple
  // the allowance) while leaving the plan itself the larger fact. The cap is
  // the only place this maths is bounded, since a day's amount is a roll
  // rather than a rate.
  // A day's grant is no longer a formula, so there is no per-day amount to
  // configure. It is a roll across four tiers, in src/usage/allowance.ts, where
  // the tiers sit next to the reasoning for their spacing — a value that has to
  // be read together with its odds does not belong in an env var.
  /** Dictations in one day that count as a day of real use. */
  EARN_BURST_SESSIONS: z.coerce.number().default(5),
  /** Words for reaching that. */
  EARN_BURST_WORDS: z.coerce.number().default(150),
  /** Most that can be earned in one month. 0 turns earning off entirely. */
  EARN_MAX_WORDS: z.coerce.number().default(1700),
});

/**
 * Everything the server reads out of the environment, in one list.
 *
 * Skipping tulmi/.env under the runner was half a fix. A variable can also be
 * EXPORTED into the shell — which is how the server's own ADMIN_SECRET reached
 * a test that exists to check the branch where it is absent, and turned a 503
 * into a 401. dotenv never touched it; the process simply inherited it.
 *
 * So the test setup clears this list instead of trusting a shell to be empty.
 * The names read straight from process.env elsewhere in src/ are included:
 * they are read the same way and contaminate the same way, and INTRO_PLAY_WHEN
 * on the server is what opened an onboarded user on the intro.
 *
 * NODE_ENV is in here, via the schema, and belongs here: an exported
 * NODE_ENV=production made the DEV_SKIP_AUTH guard throw ahead of the
 * assertion a test was making. The setup clears it with the rest and then
 * pins it back to "test", so the order does the work, not an exemption.
 */
export const ENV_KEYS: readonly string[] = [
  ...Object.keys(EnvSchema.shape),
  "ANDROID_SIGNING_SHA256",
  "APP_STORE_ID",
  "AUTH_ENABLE_PHONE",
  "DOWNLOADS_DIR",
  "FLOW_ARM_DISMISS_MS",
  "FLOW_END_HOLD_MS",
  "FLOW_TRANSPORT",
  "HISTORY_COALESCE_MS",
  "HISTORY_DEFAULT_ON",
  "INTRO_BUILT_IN",
  "INTRO_FIT",
  "INTRO_PLAY_MS",
  "INTRO_PLAY_WHEN",
  "INTRO_SHAPE",
  "INTRO_VIDEO_MAX_MS",
  "CONTROL_DIR",
  "KB_ROLLOUTS",
  "LLM_REASONING_EFFORT",
  "LOG_LEVEL",
  "MEDIA_DIR",
  "MEDIA_PUBLIC_URL",
  "ONBOARD_V2",
  "PUBLIC_ORIGIN",
  "TULMI_SHARED_DIR",
  "WEBP_MAX_SECONDS",
].filter((k, i, all) => all.indexOf(k) === i);

export type AppConfig = z.infer<typeof EnvSchema> & {
  /** True if Supabase is fully configured for metering (needs the service key). */
  supabaseEnabled: boolean;
  /**
   * True if we can verify user JWTs — needs the URL plus EITHER the service key
   * OR the public anon key (verifying a token only calls /auth/v1/user, which
   * the anon key is allowed to do). So real auth works without the secret key.
   */
  authEnabled: boolean;
};

let cached: AppConfig | null = null;

/**
 * Drop the cache so the next getConfig() re-reads the environment.
 *
 * For tests, and named so nobody mistakes it for a runtime feature: config is
 * parsed once at boot on purpose, and a server that re-read its environment
 * mid-flight would be a server whose behaviour changed without a deploy.
 *
 * It earns its place by letting the review-pair tests prove the door is SHUT in
 * every configuration — no email, no code, one but not the other — and those are
 * exactly the cases that cannot be checked without changing the environment
 * between them.
 */
export function resetConfigForTests(): void {
  cached = null;
}

export function getConfig(): AppConfig {
  if (cached) return cached;

  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join(".")}: ${i.message}`)
      .join("\n");
    throw new Error(
      `Invalid/missing environment variables:\n${issues}\n\n` +
        `Copy .env.example to .env and fill in your keys.`,
    );
  }

  const env = parsed.data;

  /**
   * A SECRET WITH A `$` IN IT IS A SECRET DOCKER COMPOSE HAS ALREADY EATEN.
   *
   * Compose interpolates `$NAME` inside `env_file` values. A shared secret
   * containing one therefore reaches the process with that chunk REPLACED —
   * usually by nothing, since the variable is rarely set — and the only sign
   * is a line on startup that scrolls past:
   *
   *   WARN The "V_LTBATS" variable is not set. Defaulting to a blank string.
   *
   * What it produces is the worst kind of broken. The service starts, every
   * screen works, and the only thing that fails is the one path nobody
   * exercises until it matters: RevenueCat sends the secret as written, the
   * process compares it against the mangled copy, answers 401, and a customer
   * who has just been charged is never granted anything.
   *
   * Warned rather than thrown, because a running service is worth more than a
   * strict one and the affected path may not be in use yet. Both values are
   * checked: the same trap catches the admin secret.
   */
  for (const [name, value] of [
    ["REVENUECAT_WEBHOOK_SECRET", env.REVENUECAT_WEBHOOK_SECRET],
    ["ADMIN_SECRET", env.ADMIN_SECRET],
    ["GITHUB_APP_WEBHOOK_SECRET", env.GITHUB_APP_WEBHOOK_SECRET],
  ] as const) {
    if (typeof value === "string" && value.includes("$")) {
      console.warn(
        `[config] ${name} contains a "$". Docker Compose interpolates those in ` +
          `env_file values, so the running process may be holding a DIFFERENT ` +
          `secret than the file does — and the sender would get 401 with no ` +
          `other symptom. Use a secret with no "$" in it.`,
      );
    }
    // Every comparison is timing-safe and every route that checks one is
    // throttled, which only makes guessing slow; a short secret makes it
    // short. Warned, not refused, for the same reason as above.
    if (typeof value === "string" && value && value.length < 24) {
      console.warn(`[config] ${name} is under 24 characters. Use a long random value (openssl rand -hex 32).`);
    }
  }

  // The search keys are third-party API keys, not secrets of ours, so they have no length rule; the `$` trap is the same.
  for (const [name, value] of [
    ["BRAVE_SEARCH_KEY", env.BRAVE_SEARCH_KEY],
    ["STACKEXCHANGE_KEY", env.STACKEXCHANGE_KEY],
  ] as const) {
    if (typeof value === "string" && value.includes("$")) {
      console.warn(`[config] ${name} contains a "$". Docker Compose interpolates those in env_file values, so the running process may be holding a DIFFERENT key than the file does.`);
    }
  }

  // The selected STT provider must have its key. (The jobs Worker never transcribes speech: RUNTIME=worker is not asked for one.)
  if (env.RUNTIME !== "worker" && env.STT_PROVIDER === "openai" && !env.OPENAI_API_KEY && env.OPENAI_STT_VIA_OPENROUTER === false) {
    throw new Error(
      "STT_PROVIDER=openai but OPENAI_API_KEY is missing. Add OPENAI_API_KEY, " +
        "or set STT_PROVIDER=groq and add GROQ_API_KEY.",
    );
  }
  if (env.RUNTIME !== "worker" && env.STT_PROVIDER === "groq" && !env.GROQ_API_KEY) {
    throw new Error(
      "STT_PROVIDER=groq but GROQ_API_KEY is missing. Add GROQ_API_KEY, " +
        "or set STT_PROVIDER=openai and add OPENAI_API_KEY.",
    );
  }

  // Connected apps with no usable key can list apps but never connect one.
  // Warned, not refused: the rest of the server is unaffected.
  if (env.CONNECTORS && Buffer.from(env.CONNECTOR_TOKEN_KEY ?? "", "base64").length !== 32) {
    console.warn("[config] CONNECTORS=true but CONNECTOR_TOKEN_KEY is not 32 bytes of base64 (openssl rand -base64 32): no app can be connected.");
  }
  if (env.SERVERS && (!env.CONNECTORS || Buffer.from(env.CONNECTOR_TOKEN_KEY ?? "", "base64").length !== 32)) {
    console.warn("[config] SERVERS=true does nothing without CONNECTORS=true and a CONNECTOR_TOKEN_KEY: no server can be connected.");
  }
  if (env.CUSTOM_CONNECTORS && !env.CONNECTORS) {
    console.warn("[config] CUSTOM_CONNECTORS=true does nothing while CONNECTORS is off: nobody can add an app by link.");
  }

  /**
   * THE REVIEW PAIR HAS TO BE TYPEABLE, and nothing used to check that.
   *
   * The code screen is the same one every person types an emailed code into: it takes a number pad, strips every
   * character that is not a digit, and stops at auth.codeLength (6). So a REVIEW_CODE that is longer than six, or
   * has a letter in it, cannot be entered at all — the reviewer types it, the app keeps nothing, and the screen sits
   * there looking broken.
   *
   * That is exactly how an App Review rejection reads: "the app reverted to Enter the code page after entering demo
   * code." It cost a submission once. The shape is checked here so it is caught in a deploy log instead.
   */
  const reviewPairSet = !!(env.REVIEW_EMAIL ?? "").trim() && !!(env.REVIEW_CODE ?? "").trim();
  if (reviewPairSet && !/^\d{6}$/.test((env.REVIEW_CODE ?? "").trim())) {
    console.warn("[config] REVIEW_CODE must be EXACTLY SIX DIGITS: the sign-in screen is a number pad that keeps six digits"
      + " and nothing else, so App Review cannot type anything longer or with a letter in it, and sign-in silently fails.");
  }
  if (!reviewPairSet && ((env.REVIEW_EMAIL ?? "").trim() || (env.REVIEW_CODE ?? "").trim())) {
    console.warn("[config] REVIEW_EMAIL and REVIEW_CODE must BOTH be set or neither: one alone does nothing and review cannot sign in.");
  }

  // A SearXNG address that is not an https address was dropped by the schema; say so, since it is a setting someone typed.
  if ((process.env.WEB_SEARXNG_URL ?? "").trim() && !env.WEB_SEARXNG_URL) {
    console.warn("[config] WEB_SEARXNG_URL is not an https address (https://search.example.com): it is ignored, and web search goes to DuckDuckGo's page, then Brave if there is a key.");
  }

  // Media ingestion: half-set worker or bucket settings are a feature that quietly does less. Warned, not refused.
  if (env.MEDIA_INGEST) {
    const r2 = [env.R2_ACCOUNT_ID, env.R2_ACCESS_KEY_ID, env.R2_SECRET_ACCESS_KEY, env.R2_BUCKET];
    if (r2.some(Boolean) && !r2.every(Boolean)) console.warn("[config] R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY and R2_BUCKET are not all set: files are read but their bytes are not kept.");
    if (Boolean(env.MEDIA_WORKER_URL) !== Boolean(env.MEDIA_WORKER_SECRET)) console.warn("[config] MEDIA_WORKER_URL and MEDIA_WORKER_SECRET go together: without both there is no worker, so office files and scanned PDFs are not read.");
    if (Boolean(env.ORACLE_WORKER_URL) !== Boolean(env.ORACLE_WORKER_SECRET)) console.warn("[config] ORACLE_WORKER_URL and ORACLE_WORKER_SECRET go together: without both Chamen is not among the bots.");
    if (env.ORACLE_WORKER_SECRET && env.ORACLE_WORKER_SECRET.length < 32) console.warn("[config] ORACLE_WORKER_SECRET is under 32 characters. Use a long random value (openssl rand -hex 32), the same on the VPS and the worker.");
    if (env.MEDIA_WORKER_SECRET && env.MEDIA_WORKER_SECRET.length < 32) console.warn("[config] MEDIA_WORKER_SECRET is under 32 characters. Use a long random value (openssl rand -hex 32), the same on the VPS and the worker.");
  }

  // The mail bot: half set is a bot that is quietly missing. Warned, not refused.
  if (Boolean(env.MAIL_WORKER_URL) !== Boolean(env.MAIL_WORKER_SECRET)) console.warn("[config] MAIL_WORKER_URL and MAIL_WORKER_SECRET go together: without both the mail bot is not among the bots.");
  if (env.MAIL_WORKER_SECRET && env.MAIL_WORKER_SECRET.length < 32) console.warn("[config] MAIL_WORKER_SECRET is under 32 characters. Use a long random value (openssl rand -hex 32), the same on the VPS and the worker.");
  if (env.RECALL_API_KEY && !env.RECALL_WEBHOOK_SECRET) console.warn("[config] RECALL_API_KEY without RECALL_WEBHOOK_SECRET: the meeting bot can join calls, but Recall's status webhook is refused (it cannot be checked). Add the workspace verification secret (whsec_…) from Recall's dashboard.");

  /**
   * THE APP'S OWN OUTGOING MAIL, which is NOT the mail bot above. That one is a person's business mailbox, kept on the
   * worker and reached per owner; this is the server writing to someone itself — a space invite, a safety report, a
   * reported answer — through Postal (botsBots/mail.ts).
   *
   * They are different credentials on the same mail server, and that is the whole reason for this line: with the key
   * missing nothing fails. The report files, the app says thanks, the mail waits in the outbox, and the first anyone
   * knows of it is wondering why nobody has ever reported anything.
   *
   * Only with BOTS on, which is what the R2 and worker lines above do with MEDIA_INGEST. No key at all is a perfectly
   * good way to run this server — a dev box, CI, anyone who wants no mail — and a warning for that is noise. It is
   * only worth saying once something exists that WILL queue mail and then sit there.
   */
  if (env.BOTS && !env.MAIL_API_KEY) {
    console.warn("[config] MAIL_API_KEY is not set: the app sends no mail, so space invites, safety reports and reported answers wait in the outbox until it is. It is a SENDING key from the mail server's dashboard (Settings → Sending → the app → Keys) — not the mail bot's MAIL_WORKER_SECRET, which only reads a business's mailbox.");
  }
  if (Boolean(env.SFU_APP_ID) !== Boolean(env.SFU_APP_SECRET)) console.warn("[config] SFU_APP_ID and SFU_APP_SECRET go together: without both there are no calls.");

  // Bots: a pepper that is missing or short makes keys that a leaked table could be tested against. Warned, not refused: the rest of the server is unaffected.
  if (env.BOTS) {
    if (!env.BOT_KEY_PEPPER) console.warn("[config] BOTS=true but BOT_KEY_PEPPER is not set: nobody can make an API key for a bot until it is (openssl rand -hex 32).");
    else if (env.BOT_KEY_PEPPER.length < 32) console.warn("[config] BOT_KEY_PEPPER is under 32 characters. Use a long random value (openssl rand -hex 32).");
  }

  // Abuse prevention with no key to hash with: nothing is collected, so the counts would all read zero. Warned, not refused.
  if (env.TRUST !== "off") {
    if (!env.TRUST_HASH_KEY) console.warn("[config] TRUST is not off but TRUST_HASH_KEY is not set: nothing is collected or scored until it is (openssl rand -hex 32, docs/trust.md).");
    else if (env.TRUST_HASH_KEY.length < 32) console.warn("[config] TRUST_HASH_KEY is under 32 characters. Use a long random value (openssl rand -hex 32).");
  }
  if (env.TRUST_ATTEST !== "off") {
    const half = Boolean(env.APPLE_DEVICECHECK_KEY_ID) !== Boolean(env.APPLE_DEVICECHECK_PRIVATE_KEY);
    if (half) console.warn("[config] APPLE_DEVICECHECK_KEY_ID and APPLE_DEVICECHECK_PRIVATE_KEY go together: without both, DeviceCheck is skipped (no signal, never a penalty).");
    if (Boolean(env.PLAY_INTEGRITY_SERVICE_ACCOUNT) !== Boolean(env.PLAY_INTEGRITY_CLOUD_PROJECT)) {
      console.warn("[config] PLAY_INTEGRITY_SERVICE_ACCOUNT and PLAY_INTEGRITY_CLOUD_PROJECT go together: without both, Play Integrity is skipped (no signal, never a penalty).");
    }
  }

  // Jobs on Cloudflare with no way to reach the Worker: every job would be failed with a reason. Warned, not refused: the rest of the server is unaffected.
  if (env.CODE_JOBS_MODE === "cloudflare" && env.RUNTIME !== "worker") {
    const missing = ([["CODE_JOBS_URL", env.CODE_JOBS_URL], ["CODE_JOBS_SECRET", env.CODE_JOBS_SECRET]] as const).filter(([, v]) => !v).map(([k]) => k);
    if (missing.length) console.warn(`[config] CODE_JOBS_MODE=cloudflare but ${missing.join(" and ")} ${missing.length === 1 ? "is" : "are"} not set: new jobs are failed with a reason until they are (docs/cloudflare-jobs.md).`);
    else if (env.CODE_JOBS_URL && !/^https:\/\//i.test(env.CODE_JOBS_URL)) console.warn("[config] CODE_JOBS_URL is not an https address: the Worker is not called.");
  }
  if (env.CODE_JOBS_SECRET && env.CODE_JOBS_SECRET.length < 32) {
    console.warn("[config] CODE_JOBS_SECRET is under 32 characters. Use a long random value (openssl rand -hex 32), the same on the VPS and the Worker.");
  }

  // Xode switched on with half a GitHub App can be asked and never answer.
  // Warned, not refused: every /v1/code route says "not_configured" until it is whole.
  if (env.CODE_GITHUB) {
    const missing = ([
      ["GITHUB_APP_SLUG", env.GITHUB_APP_SLUG], ["GITHUB_APP_CLIENT_ID", env.GITHUB_APP_CLIENT_ID],
      ["GITHUB_APP_CLIENT_SECRET", env.GITHUB_APP_CLIENT_SECRET], ["GITHUB_APP_PRIVATE_KEY", env.GITHUB_APP_PRIVATE_KEY],
      ["GITHUB_APP_WEBHOOK_SECRET", env.GITHUB_APP_WEBHOOK_SECRET],
    ] as const).filter(([, v]) => !v).map(([k]) => k);
    if (missing.length) console.warn(`[config] CODE_GITHUB=true but ${missing.join(", ")} ${missing.length === 1 ? "is" : "are"} not set: Xode cannot be used until they are (docs/github-app.md).`);
    if (Buffer.from(env.CONNECTOR_TOKEN_KEY ?? "", "base64").length !== 32) {
      console.warn("[config] CODE_GITHUB=true but CONNECTOR_TOKEN_KEY is not 32 bytes of base64 (openssl rand -base64 32): GitHub cannot be connected.");
    }
    if (env.CODE_GITHUB_OAUTH && !(env.GITHUB_OAUTH_CLIENT_ID && env.GITHUB_OAUTH_CLIENT_SECRET)) {
      console.warn("[config] CODE_GITHUB_OAUTH=true but GITHUB_OAUTH_CLIENT_ID / GITHUB_OAUTH_CLIENT_SECRET are not both set: Sign in with GitHub answers not_configured.");
    }
  }
  // Live Activity pushes are all or nothing: half of APNs is no pushes, said once here (never a value: APNS_KEY_P8 is a secret).
  {
    const apns = [["APNS_KEY_ID", env.APNS_KEY_ID], ["APNS_TEAM_ID", env.APNS_TEAM_ID], ["APNS_KEY_P8", env.APNS_KEY_P8], ["APNS_TOPIC", env.APNS_TOPIC]] as const;
    const missing = apns.filter(([, v]) => !v?.trim()).map(([k]) => k);
    if (missing.length && missing.length < apns.length) {
      console.warn(`[config] ${missing.join(", ")} ${missing.length === 1 ? "is" : "are"} not set: the Live Activity pushes stay off until all four APNS_* are (docs/widget-glance-v2.md).`);
    }
    if (env.APNS_TOPIC?.trim() && !env.APNS_TOPIC.trim().endsWith(".push-type.liveactivity")) {
      console.warn("[config] APNS_TOPIC should be the app's bundle id + \".push-type.liveactivity\": Apple refuses a Live Activity push to any other topic.");
    }
  }
  if (env.CODE_GITHUB_OAUTH && !env.CODE_GITHUB) {
    console.warn("[config] CODE_GITHUB_OAUTH=true does nothing while CODE_GITHUB is off.");
  }

  // Our published client document only works for sign-ins that come back to the
  // redirect it lists, and this server lists its own. Pointing the URL anywhere
  // else is allowed (a document hosted elsewhere), but then that document has to
  // list CONNECTOR_REDIRECT_URL, or every sign-in through it fails at the vendor.
  if (env.CONNECTORS && env.CONNECTOR_CLIENT_METADATA_URL) {
    let own = "";
    try { own = `${new URL(env.CONNECTOR_REDIRECT_URL).origin}/oauth/client-metadata.json`; } catch { /* the redirect is checked where it is used */ }
    let usable = false;
    try { const u = new URL(env.CONNECTOR_CLIENT_METADATA_URL); usable = u.protocol === "https:" && u.pathname !== "/"; } catch { /* warned below */ }
    if (!usable) {
      console.warn("[config] CONNECTOR_CLIENT_METADATA_URL must be an https URL with a path (it is our client id): it is ignored, and apps register a client instead.");
    } else if (env.CONNECTOR_CLIENT_METADATA_URL !== own) {
      console.warn(`[config] CONNECTOR_CLIENT_METADATA_URL is not where this server serves its client document (${own || "no valid CONNECTOR_REDIRECT_URL"}). Sign-ins through it work only if the document there lists CONNECTOR_REDIRECT_URL; set it to "" to turn it off.`);
    }
  }

  // Google apps switched on with no OAuth client can be listed but never connected.
  if (env.CONNECTORS && /google-(calendar|docs)/i.test(env.CONNECTORS_ENABLED_IDS) && !(env.GOOGLE_CONNECT_CLIENT_ID && env.GOOGLE_CONNECT_CLIENT_SECRET)) {
    console.warn("[config] A Google app is in CONNECTORS_ENABLED_IDS but GOOGLE_CONNECT_CLIENT_ID / GOOGLE_CONNECT_CLIENT_SECRET are not both set: it cannot be connected.");
  }

  const supabaseEnabled = Boolean(env.SUPABASE_URL && env.SUPABASE_SERVICE_KEY);
  const authEnabled = Boolean(
    env.SUPABASE_URL && (env.SUPABASE_SERVICE_KEY || env.SUPABASE_ANON_KEY),
  );

  if (!authEnabled && !env.DEV_SKIP_AUTH) {
    throw new Error(
      "Supabase auth is not configured but DEV_SKIP_AUTH is false. " +
        "Set SUPABASE_URL + SUPABASE_ANON_KEY (or SUPABASE_SERVICE_KEY), " +
        "or set DEV_SKIP_AUTH=true for local testing.",
    );
  }

  // Hard refuse to boot with auth disabled UNLESS this is explicitly a dev/test
  // environment. A forgotten DEV_SKIP_AUTH=true is the single largest
  // cost-amplification footgun (unauthenticated requests spend OpenAI/OpenRouter
  // budget, and every caller is the same user). We treat anything that isn't an
  // affirmative "development"/"test" as production — so a typo'd or unset
  // NODE_ENV ("prod", "PRODUCTION", "") fails safe rather than booting wide open.
  // There is no override: a load test runs under NODE_ENV=development, on a box
  // that is not the production one.
  const nodeEnv = (env.NODE_ENV ?? "").toLowerCase();
  const isDevOrTest = nodeEnv === "development" || nodeEnv === "test";
  if (env.DEV_SKIP_AUTH && !isDevOrTest) {
    throw new Error(
      "DEV_SKIP_AUTH=true is not allowed when NODE_ENV=production. " +
        "Configure Supabase (SUPABASE_URL + SUPABASE_ANON_KEY) and remove " +
        "DEV_SKIP_AUTH before deploying.",
    );
  }

  cached = { ...env, supabaseEnabled, authEnabled };
  return cached;
}

export const VERSION = "0.1.0";
