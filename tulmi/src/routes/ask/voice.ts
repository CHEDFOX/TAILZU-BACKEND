/**
 * POST /v1/agent/voice: one of Ask's sentences, said in Ask's own voice.
 *
 * Not the read-aloud voice (/v1/speak, the voice chosen in Settings, under the month's words). Ask talks like a person:
 * with feeling and the sounds people make ("[warmly] Oh, that's a good one. [chuckles] Here's the trick…", agent/voiceTags.ts),
 * which only an expressive model makes (ASK_VOICE_MODEL). The voice is a soft one of the gender opposite to the person's,
 * as their profile has it, and the female one when it does not say (ASK_VOICE_FEMALE, ASK_VOICE_MALE).
 *
 * Its own allowance (ASK_VOICE_DAILY_CHARS a person a day, held in this process): Ask's voice never uses up the words their
 * dictation needs. Past it, or on any failure, the answer is a refusal and the app says it in its built-in voice instead;
 * the words were already on the card. What it cost goes on the request's tally; no words are counted, and none are logged.
 */
import type { FastifyInstance } from "fastify";
import { resolveUser, type AuthedUser } from "../../auth/supabase.js";
import type { AppConfig } from "../../config.js";
import { getProfile, type Gender } from "../../profile/store.js";
import { synthesize } from "../../pipeline/tts.js";
import { addCostUsd } from "../../usage/cost.js";
import { unauthorized } from "../../http/helpers.js";
import { shownText, spokenText } from "../../agent/voiceTags.js";

/** The longest sentence it reads: a card's sentence is 240 characters, and the sounds in it add a few. */
const MAX_CHARS = 600;

/** A model that makes the bracketed feelings and sounds rather than reading them out (ElevenLabs v3 and later). */
export const readsTags = (model: string): boolean => /^elevenlabs\/eleven-v(?:[3-9]|\d{2,})/.test(model);

/** The voice for this person: the opposite of theirs; the female voice when theirs is not known or is neither. */
export function askVoiceFor(gender: Gender | undefined, cfg: Pick<AppConfig, "ASK_VOICE_FEMALE" | "ASK_VOICE_MALE">): string {
  return gender === "female" ? cfg.ASK_VOICE_MALE : cfg.ASK_VOICE_FEMALE;
}

/** Characters said today, a person. A day is UTC's; a new day starts everyone again. */
export function makeAllowance(now: () => number = Date.now) {
  let day = "";
  const used = new Map<string, number>();
  return {
    take(user: string, chars: number, limit: number): boolean {
      // clock: a cap turns over at one moment for everybody, so nothing an app says about its clock moves it
      const d = new Date(now()).toISOString().slice(0, 10);
      if (d !== day) { day = d; used.clear(); }
      const had = used.get(user) ?? 0;
      if (had + chars > limit) return false;
      used.set(user, had + chars);
      return true;
    },
  };
}

export interface AskVoiceDeps {
  rateLimit: { rateLimit: { max: number; timeWindow: number } };
  cfg: AppConfig;
  /** For the tests: the voice service and the profile. */
  speak?: typeof synthesize;
  gender?: (user: AuthedUser) => Promise<Gender | undefined>;
}

/** What saying one sentence in Ask's voice gave: the audio, or why not (400 nothing to say, 429 the day's allowance, 502 failed). */
export type AskVoiceResult = { audio: Buffer; contentType: string } | { status: 400 | 429 | 502; code: string; message: string };

/**
 * ASK'S VOICE, FOR ANY WAY IN: this route, and the relay for an app that speaks through its surfaces (agent/relay.ts).
 * The model, the voice for the person, the day's allowance and the feelings or words alone, all decided here once.
 */
export function makeAskVoice(deps: Pick<AskVoiceDeps, "cfg" | "speak" | "gender">) {
  const { cfg } = deps;
  const speak = deps.speak ?? synthesize;
  const gender = deps.gender ?? (async (u: AuthedUser) => (await getProfile(u).catch(() => null))?.gender);
  const allowance = makeAllowance();
  // The person's gender, read once a while rather than on every sentence: a conversation is many sentences.
  const known = new Map<string, { g: Gender | undefined; at: number }>();
  const genderOf = async (u: AuthedUser) => {
    const hit = known.get(u.id);
    if (hit && Date.now() - hit.at < 10 * 60_000) return hit.g;
    const g = await gender(u);
    known.set(u.id, { g, at: Date.now() });
    if (known.size > 5000) known.delete(known.keys().next().value!);
    return g;
  };

  return async function say(user: AuthedUser, raw: string, format: "mp3" | "opus" = "mp3", onError?: (why: string) => void): Promise<AskVoiceResult> {
    const model = cfg.ASK_VOICE_MODEL;
    // The feelings and sounds for a model that makes them; the words alone for one that would read them out.
    const text = (readsTags(model) ? spokenText(raw) : shownText(raw)).slice(0, MAX_CHARS);
    if (!text) return { status: 400, code: "bad_request", message: "Nothing to say" };
    if (!allowance.take(user.id, text.length, cfg.ASK_VOICE_DAILY_CHARS)) {
      return { status: 429, code: "ask_voice_allowance", message: "Ask's voice is resting for today" };
    }
    try {
      const out = await speak({ text, model, voice: askVoiceFor(await genderOf(user), cfg), format });
      if (out.usd !== undefined) addCostUsd(out.usd);
      return { audio: out.audio, contentType: out.contentType };
    } catch (err) {
      // The reason only, never the words.
      onError?.((err as Error)?.message ?? "unknown");
      return { status: 502, code: "ask_voice_failed", message: "The voice did not answer" };
    }
  };
}

export function registerAskVoiceRoutes(app: FastifyInstance, deps: AskVoiceDeps & { say?: ReturnType<typeof makeAskVoice> }): void {
  const say = deps.say ?? makeAskVoice(deps);
  app.post("/v1/agent/voice", { config: deps.rateLimit }, async (req, reply) => {
    const user = await resolveUser(req.headers["authorization"]);
    if (!user) return unauthorized(reply);
    const raw = String((req.body as { text?: unknown } | null)?.text ?? "").trim();
    if (!raw) return reply.code(400).send({ code: "bad_request", message: "Missing 'text'" });
    if (raw.length > MAX_CHARS) return reply.code(413).send({ code: "bad_request", message: "Too long" });
    const out = await say(user, raw, "mp3", (why) => req.log.warn({ askVoice: why }, "ask voice failed"));
    if ("status" in out) return reply.code(out.status).send({ code: out.code, message: out.message });
    return reply.header("content-type", out.contentType).header("cache-control", "no-store").send(out.audio);
  });
}
