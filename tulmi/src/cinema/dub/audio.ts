/**
 * THE DUBBING STUDIO'S SPEECH MODELS, THROUGH OPENROUTER (docs/dubbing.md "Models"). The server's one key reaches all three:
 *
 *   transcribe   POST /api/v1/audio/transcriptions   base64 audio in JSON; `verbose_json` with word timestamps, and `diarize` for who said
 *                                                    each word (Scribe v2 labels words; some models tag speakers in the text instead,
 *                                                    which script.ts readTranscript also reads). The cost in `usage.cost`.
 *   speak        POST /api/v1/audio/speech           the line, and the person's own voice as a reference clip with its transcript
 *                                                    (`input_references`: stateless cloning, nothing kept at the provider). Raw MP3 back.
 *                                                    Fish Audio reads a direction in square brackets before the words ("[tired] ...").
 *   separate     POST /api/v1/audio/speech           `separate_tracks` on Seed Audio 1.5: one clip in, its speech, music and effects as
 *                                                    separate tracks (JSON, base64 each). What lets the dub keep the original's music and
 *                                                    sound under the new voices, as a studio's M&E track does.
 *
 * A live run (4 Dec 2026) confirmed the speech and cloning shapes and the answer of a model that tags speakers in its text. Each call has a
 * list of models to try in order (config DUB_*): a model refusing (400) or busy moves to the next; out of credit stops at once.
 * Nothing here logs words, voices or audio.
 */
import { BASE, fromStatus, headers, MediaError } from "../openrouter.js";

const TIMEOUT_MS = 240_000;

async function post(path: string, body: unknown, timeoutMs = TIMEOUT_MS): Promise<Response> {
  const res = await fetch(`${BASE}${path}`, { method: "POST", headers: headers(true), body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    let parsed: unknown = null;
    try { parsed = text ? JSON.parse(text) : null; } catch { parsed = null; }
    throw fromStatus(res.status, parsed);
  }
  return res;
}

/** Try each model in turn; a refusal or a busy provider moves on, being out of credit does not. */
export async function firstOf<T>(models: readonly string[], f: (model: string) => Promise<T>): Promise<{ model: string; out: T }> {
  let last: unknown = new MediaError("failed", "No model is set up for this.");
  for (const model of models) {
    try {
      return { model, out: await f(model) };
    } catch (err) {
      last = err;
      if (err instanceof MediaError && err.code === "no_credit") throw err;
    }
  }
  throw last;
}

export interface Heard { raw: unknown; usd: number }

/** A recording to text with word times; `diarize` asks who said each word. */
export async function transcribe(model: string, o: { audio: Buffer; format: "mp3" | "wav"; diarize: boolean; language?: string; keyterms?: string[] }): Promise<Heard> {
  const body = {
    model,
    input_audio: { data: o.audio.toString("base64"), format: o.format },
    response_format: "verbose_json",
    timestamp_granularities: ["word", "segment"],
    ...(o.diarize ? { diarize: true } : {}),
    ...(o.language ? { language: o.language } : {}),
    ...(o.keyterms?.length ? { keyterms: o.keyterms.slice(0, 50) } : {}),
  };
  const res = await post("/audio/transcriptions", body);
  const json = (await res.json()) as { usage?: { cost?: unknown; seconds?: unknown } };
  const usd = typeof json.usage?.cost === "number" ? json.usage.cost : 0;
  return { raw: json, usd };
}

export interface Said { bytes: Buffer; usd: number }

/**
 * One line in a cloned voice. `ref` is the person's own voice and what it says; `direction` goes in square brackets before the words, which
 * Fish Audio performs rather than says. `speed` asks for a faster (or slower) natural delivery, which sounds like a person talking faster
 * where speeding a recording up afterwards does not. `perChar` prices it (OpenRouter bills speech by the character and says nothing).
 */
export async function speak(model: string, o: { text: string; ref?: { audio: Buffer; text: string } | null; direction?: string; speed?: number; perChar: number }): Promise<Said> {
  const direction = (o.direction ?? "").replace(/[[\]]/g, "").trim().slice(0, 80);
  const input = direction ? `[${direction}] ${o.text}` : o.text;
  const body = {
    model,
    input,
    response_format: "mp3",
    ...(o.speed && Math.abs(o.speed - 1) >= 0.02 ? { speed: Math.round(Math.max(0.8, Math.min(1.3, o.speed)) * 100) / 100 } : {}),
    ...(o.ref ? {
      input_references: [
        { type: "input_audio", input_audio: { data: `data:audio/mpeg;base64,${o.ref.audio.toString("base64")}` } },
        ...(o.ref.text ? [{ type: "text", text: o.ref.text.slice(0, 9_000) }] : []),
      ],
    } : {}),
  };
  const res = await post("/audio/speech", body, 120_000);
  const type = res.headers.get("content-type") ?? "";
  if (type.includes("json")) throw new MediaError("failed", "The voice came back without any sound.");
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length < 200) throw new MediaError("failed", "The voice came back without any sound.");
  return { bytes, usd: Math.round(input.length * o.perChar * 1e6) / 1e6 };
}

export interface Stems { voice: Buffer; others: Buffer[]; usd: number }

const SEPARATE_HOW = "Put all speech and dialogue in one track. Put the music in one track. Put all sound effects and ambience in one track.";

/**
 * The original's sound split into its speech and everything else. The answer is JSON with a track each; the speech track is the one whose
 * type or description says speech, voice or dialogue, and every other track is the bed. `perSecond` prices it. `how` asks for a different
 * split (a song's singing and its music: cinema/edit).
 */
/** The most one separated track may be: an hour of sound is far under it. */
const TRACK_MAX = 200 * 1024 * 1024;

export async function separate(model: string, o: { audio: Buffer; seconds: number; perSecond: number; how?: string }): Promise<Stems> {
  const res = await post("/audio/speech", {
    model,
    input: o.how ?? SEPARATE_HOW,
    separate_tracks: true,
    response_format: "mp3",
    input_references: [{ type: "input_audio", input_audio: { data: `data:audio/mpeg;base64,${o.audio.toString("base64")}` } }],
  }, 300_000);
  const json = (await res.json().catch(() => null)) as { tracks?: { type?: unknown; description?: unknown; audio?: unknown; url?: unknown }[] } | null;
  const tracks = Array.isArray(json?.tracks) ? json!.tracks : [];
  const read = async (t: { audio?: unknown; url?: unknown }): Promise<Buffer | null> => {
    if (typeof t.audio === "string" && t.audio) return Buffer.from(t.audio, "base64");
    if (typeof t.url === "string" && /^https:\/\//.test(t.url)) {
      const r = await fetch(t.url, { signal: AbortSignal.timeout(120_000) });
      if (!r.ok || Number(r.headers.get("content-length") ?? 0) > TRACK_MAX) return null;
      const bytes = Buffer.from(await r.arrayBuffer());
      return bytes.length <= TRACK_MAX ? bytes : null;
    }
    return null;
  };
  let voice: Buffer | null = null;
  const others: Buffer[] = [];
  for (const t of tracks) {
    const what = `${String(t.type ?? "")} ${String(t.description ?? "")}`.toLowerCase();
    const bytes = await read(t);
    if (!bytes || bytes.length < 200) continue;
    if (!voice && /speech|voice|dialog|vocal/.test(what)) voice = bytes;
    else others.push(bytes);
  }
  if (!voice) throw new MediaError("failed", "The voices could not be lifted out of the sound.");
  return { voice, others, usd: Math.round(o.seconds * o.perSecond * 1e6) / 1e6 };
}
