/**
 * NOTES — the desktop's note-taker, server side.
 *
 *   POST   /v1/notes                start a note → { note }
 *   POST   /v1/notes/:id/audio      a stretch of one track, while it records
 *                                   (multipart: audio, track = mic | system,
 *                                   at = seconds from the start) → { kept, words }
 *   POST   /v1/notes/:id/track      one track whole, after it stops, to tell
 *                                   its speakers apart (multipart: audio,
 *                                   track, at) → { speakers }
 *   POST   /v1/notes/:id/finish     stop, and organise (JSON: durationSeconds?)
 *                                   → 202 { note }; the writer runs after
 *   POST   /v1/notes/:id/organise   organise again from the kept transcript
 *   GET    /v1/notes                the list → { notes } (each with its to-dos counted)
 *   GET    /v1/notes/stats          the week's meetings, hours and people, the open to-dos
 *   GET    /v1/notes/:id            one note → { note, finding, translating?, couldNotTranslate? } (finding: its to-dos are being read now)
 *   POST   /v1/notes/:id/translate  show it in another language (JSON: to, a code; "" = as it was said) → { state: shown | started } (notes/translate.ts)
 *   POST   /v1/notes/:id/find       read its to-dos and decisions if not yet read for this transcript → { finding }
 *   POST   /v1/notes/:id/todos/:todo  tick a to-do (JSON: done) → { todo }
 *   DELETE /v1/notes/:id            → { ok }
 *
 * A meeting's to-dos and decisions are read once, beside the writer, when it stops (notes/extract.ts).
 *
 * Nothing here is ever typed anywhere: notes are kept, and shown in the app.
 * The words heard count against the same allowance as dictation, a stretch at
 * a time, so running out stops the note where it is and keeps what it has.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { AudioFormat, Note, NoteSummary, Personality } from "../../../shared/types/api.js";
import { resolveUser, type AuthedUser } from "../auth/supabase.js";
import { appendHeard, diarize, labelSpeakers, type Track, type Utterance } from "../notes/speakers.js";
import { organiseNote } from "../notes/finish.js";
import { findOnce, findingNow, needsFinding, tickTodo } from "../notes/extract.js";
import { notesStats } from "../notes/stats.js";
import { isNoteLanguage, startTranslate, translateState } from "../notes/translate.js";
import {
  NotesNeedAccount, createNote, deleteNote, getNote, listNotes, msSinceTouched, updateNote,
} from "../notes/store.js";
import { getPersonality } from "../personality/store.js";
import { estimateDurationSeconds, transcribe } from "../pipeline/stt.js";
import { chargedTo } from "../usage/cost.js";
import { enforceQuota, quotaBody, quotaHeaders, recordUsage } from "../usage/metering.js";

export interface NotesRouteDeps {
  rateLimit: { rateLimit: { max: number; timeWindow: number } };
  /** The language to hear in: the hint, else the user's own (profile/language.ts). */
  effectiveLanguage: (user: AuthedUser, hint: string | undefined, p?: Personality) => Promise<string>;
}

const FORMATS: AudioFormat[] = ["wav", "m4a", "webm", "mp3", "ogg", "flac"];
const formatOf = (name?: string): AudioFormat | null => {
  const ext = name?.split(".").pop()?.toLowerCase() as AudioFormat | undefined;
  return ext && FORMATS.includes(ext) ? ext : null;
};
const countWords = (t: string) => (t.trim() ? t.trim().split(/\s+/).length : 0);

/** How far apart a stretch on each track can start and still be the same
 *  sentence heard twice: about one stretch. */
const ECHO_WINDOW_S = 40;

/** A track's speakers, held between its upload and the finish. In memory:
 *  a restart in between costs the speaker labels, never the note. */
const diarized = new Map<string, { mic?: { at: number; us: Utterance[] }; system?: { at: number; us: Utterance[] }; t: number }>();
const DIARIZED_TTL_MS = 2 * 60 * 60_000;
function sweep(now = Date.now()) {
  for (const [k, v] of diarized) if (now - v.t > DIARIZED_TTL_MS) diarized.delete(k);
}

const SYSTEM_AUDIO = new Set(["ok", "denied", "unavailable"]);

/** A recording note written to this recently is still being recorded. */
const STILL_RECORDING_MS = 3 * 60_000;
/** An "organising" note this quiet lost its writer (a restart). */
const STUCK_ORGANISING_MS = 10 * 60_000;
/**
 * A note still "recording" this long after it started was left behind (the app quit, crashed or lost the connection before it
 * could say Stop): the desktop's whole tracks end at about four hours, so none is really still going. It is finished when the
 * list is read, so Notes never shows a recording that nothing is recording.
 */
const ABANDONED_MS = 6 * 60 * 60_000;

/** Background writes still running, by note. Tests await these. */
const work = new Map<string, Promise<void>>();
export function notesWork(id: string): Promise<void> { return work.get(id) ?? Promise.resolve(); }

function fail(reply: FastifyReply, err: unknown) {
  if (err instanceof NotesNeedAccount) {
    return reply.code(403).send({ code: "needs_account", message: err.message });
  }
  throw err;
}

/** Speakers in, then the writer (notes/finish.ts, the step the meeting bot's notes end with too). Runs after the finish has answered. */
async function organiseInBackground(user: AuthedUser, id: string): Promise<void> {
  const d = diarized.get(id);
  diarized.delete(id);
  const note = await getNote(user, id);
  if (!note) return;
  if (d && (d.mic?.us.length || d.system?.us.length)) {
    const labelled = labelSpeakers(d.mic?.us ?? null, d.system?.us ?? null, d.mic?.at ?? 0, d.system?.at ?? 0);
    // Only a pass that heard at least half of what the live stretches did
    // replaces them: a track that failed to upload must not erase its words.
    const live = note.transcript.reduce((s, x) => s + countWords(x.text), 0);
    const heard = labelled.reduce((s, x) => s + countWords(x.text), 0);
    if (labelled.length && heard >= live * 0.5) {
      await updateNote(user, id, (n) => ({ ...n, transcript: labelled }));
    }
  }
  await organiseNote(user, id);
}

function startWork(user: AuthedUser, id: string) {
  // After the request has answered: what organising cost goes on the person's meter when it is done (usage/cost.ts).
  const job = chargedTo(user.id, "keybot", () => organiseInBackground(user, id))
    .catch(async () => {
      await updateNote(user, id, (n) => ({ ...n, status: "failed" })).catch(() => {});
    })
    .finally(() => { if (work.get(id) === job) work.delete(id); });
  work.set(id, job);
}

export function registerNotesRoutes(app: FastifyInstance, deps: NotesRouteDeps): void {
  const RL = deps.rateLimit;

  app.post("/v1/notes", { config: RL }, async (req, reply) => {
    const user = await resolveUser(req.headers["authorization"]);
    if (!user) return reply.code(401).send({ code: "unauthorized", message: "Missing or invalid token" });
    const quota = await enforceQuota(user);
    if (quota) return reply.code(429).headers(quotaHeaders(quota)).send(quotaBody(quota));
    try {
      return reply.send({ note: await createNote(user) });
    } catch (err) { return fail(reply, err); }
  });

  // A stretch of one track, while the note records.
  app.post<{ Params: { id: string } }>("/v1/notes/:id/audio", { config: RL }, async (req, reply) => {
    const user = await resolveUser(req.headers["authorization"]);
    if (!user) return reply.code(401).send({ code: "unauthorized", message: "Missing or invalid token" });
    let audio: Buffer | null = null, format: AudioFormat | null = null;
    let track: Track = "mic", at = 0, language: string | undefined;
    for await (const part of req.parts()) {
      if (part.type === "file") { format = formatOf(part.filename) ?? "webm"; audio = await part.toBuffer(); }
      else if (part.fieldname === "track") track = String(part.value) === "system" ? "system" : "mic";
      else if (part.fieldname === "at") at = Math.max(0, Number(part.value) || 0);
      else if (part.fieldname === "language") language = String(part.value);
    }
    if (!audio || !format) return reply.code(400).send({ code: "bad_request", message: "Missing 'audio' file" });
    try {
      const note = await getNote(user, req.params.id);
      if (!note) return reply.code(404).send({ code: "not_found", message: "No such note" });
      if (note.status !== "recording") return reply.code(409).send({ code: "finished", message: "This note has stopped." });
      const quota = await enforceQuota(user);
      if (quota) return reply.code(429).headers(quotaHeaders(quota)).send(quotaBody(quota));
      const personality = await getPersonality(user);
      const lang = await deps.effectiveLanguage(user, language, personality);
      const stt = await transcribe({
        audio, format, language: lang,
        vocabulary: personality.vocabulary,
        languages: personality.languages?.map(String),
      });
      const text = stt.text.trim();
      const seconds = stt.durationSeconds || estimateDurationSeconds(audio, format);
      let kept = false;
      await updateNote(user, note.id, (n) => {
        const next = { ...n, durationSeconds: Math.max(n.durationSeconds, at + seconds) };
        if (!text) return next;
        const r = appendHeard(n.transcript, { at, text, track }, ECHO_WINDOW_S);
        kept = r.kept;
        return r.kept ? { ...next, transcript: r.transcript, words: n.words + countWords(text) } : next;
      });
      const words = kept ? countWords(text) : 0;
      // Words count like dictation's; an echo dropped here costs nothing. Time
      // is the microphone's alone: both tracks cover the same minutes.
      // Both tracks were heard by the engines, and both cost what they cost.
      await recordUsage({ user, source: "rest", audioSeconds: track === "mic" ? seconds : 0, sttSeconds: seconds, words, model: "notes" });
      return reply.send({ kept, words });
    } catch (err) { return fail(reply, err); }
  });

  // One track whole, after it stops: its speakers, for the finish.
  app.post<{ Params: { id: string } }>("/v1/notes/:id/track", { config: RL }, async (req, reply) => {
    const user = await resolveUser(req.headers["authorization"]);
    if (!user) return reply.code(401).send({ code: "unauthorized", message: "Missing or invalid token" });
    let audio: Buffer | null = null, format: AudioFormat | null = null;
    let track: Track = "mic", at = 0;
    for await (const part of req.parts()) {
      if (part.type === "file") { format = formatOf(part.filename) ?? "webm"; audio = await part.toBuffer(); }
      else if (part.fieldname === "track") track = String(part.value) === "system" ? "system" : "mic";
      else if (part.fieldname === "at") at = Math.max(0, Number(part.value) || 0);
    }
    if (!audio || !format) return reply.code(400).send({ code: "bad_request", message: "Missing 'audio' file" });
    try {
      const note = await getNote(user, req.params.id);
      if (!note) return reply.code(404).send({ code: "not_found", message: "No such note" });
      sweep();
      const us = await diarize(audio, format);
      if (us) {
        const cur = diarized.get(note.id) ?? { t: Date.now() };
        cur[track] = { at, us };
        cur.t = Date.now();
        diarized.set(note.id, cur);
      }
      return reply.send({ speakers: us ? new Set(us.map((u) => u.speaker)).size : null });
    } catch (err) { return fail(reply, err); }
  });

  const finish = (again: boolean) => async (req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const user = await resolveUser(req.headers["authorization"]);
    if (!user) return reply.code(401).send({ code: "unauthorized", message: "Missing or invalid token" });
    const body = (req.body ?? {}) as { durationSeconds?: unknown; systemAudio?: unknown };
    const dur = Number(body.durationSeconds);
    // Whether the computer's sound was heard, as the desktop saw it.
    const systemAudio = SYSTEM_AUDIO.has(body.systemAudio as string) ? (body.systemAudio as Note["systemAudio"]) : undefined;
    try {
      // Only the request that moves the note to "organising" starts the
      // writer: two finishes at once (a retry, a double press) start one.
      let started = false;
      const note = await updateNote(user, req.params.id, (n) => {
        if (work.has(n.id)) return null;
        const since = msSinceTouched(n.id) ?? Infinity;
        if (!again && n.status !== "recording") return null;
        // Organising again is for a note that stopped without being organised
        // (the app closed, the writer failed, a restart cut it off) — not one
        // still being recorded, and not one being organised right now.
        if (again && n.status === "recording" && since < STILL_RECORDING_MS) return null;
        if (again && n.status === "organising" && since < STUCK_ORGANISING_MS) return null;
        if (again && n.status === "ready" && n.organised) return null;
        started = true;
        return {
          ...n,
          status: "organising",
          endedAt: n.endedAt ?? new Date().toISOString(),
          durationSeconds: Number.isFinite(dur) && dur > 0 ? Math.max(n.durationSeconds, dur) : n.durationSeconds,
          ...(systemAudio && !again ? { systemAudio } : {}),
        };
      });
      if (!note) return reply.code(404).send({ code: "not_found", message: "No such note" });
      if (started) startWork(user, note.id);
      return reply.code(202).send({ note: { ...note, transcript: [] } });
    } catch (err) { return fail(reply, err); }
  };
  app.post<{ Params: { id: string } }>("/v1/notes/:id/finish", { config: RL }, finish(false));

  /** Notes left "recording" (ABANDONED_MS) are finished and written up; the list answers with them as they now are. */
  async function settleAbandoned(user: AuthedUser, notes: NoteSummary[], now = Date.now()): Promise<NoteSummary[]> {
    const left = notes.filter((n) => n.status === "recording" && now - Date.parse(n.startedAt) > ABANDONED_MS);
    if (!left.length) return notes;
    const settled = new Map<string, NoteSummary["status"]>();
    for (const n of left) {
      let started = false;
      await updateNote(user, n.id, (x) => {
        if (x.status !== "recording" || work.has(x.id)) return null;
        started = true;
        return { ...x, status: "organising", endedAt: x.endedAt ?? new Date(now).toISOString() };
      }).catch(() => null);
      if (started) { startWork(user, n.id); settled.set(n.id, "organising"); }
    }
    return notes.map((n) => (settled.has(n.id) ? { ...n, status: settled.get(n.id)! } : n));
  }
  app.post<{ Params: { id: string } }>("/v1/notes/:id/organise", { config: RL }, finish(true));

  app.get<{ Querystring: { limit?: string } }>("/v1/notes", { config: RL }, async (req, reply) => {
    const user = await resolveUser(req.headers["authorization"]);
    if (!user) return reply.code(401).send({ code: "unauthorized", message: "Missing or invalid token" });
    try {
      return reply.send({ notes: await settleAbandoned(user, await listNotes(user, Number(req.query.limit) || 100)) });
    } catch (err) { return fail(reply, err); }
  });

  app.get<{ Params: { id: string } }>("/v1/notes/:id", { config: RL }, async (req, reply) => {
    const user = await resolveUser(req.headers["authorization"]);
    if (!user) return reply.code(401).send({ code: "unauthorized", message: "Missing or invalid token" });
    try {
      const note = await getNote(user, req.params.id);
      return note ? reply.send({ note, finding: findingNow(note.id), ...translateState(note.id) }) : reply.code(404).send({ code: "not_found", message: "No such note" });
    } catch (err) { return fail(reply, err); }
  });

  // The week in numbers and the open to-dos (notes/stats.ts): Home's Notes tile.
  app.get("/v1/notes/stats", { config: RL }, async (req, reply) => {
    const user = await resolveUser(req.headers["authorization"]);
    if (!user) return reply.code(401).send({ code: "unauthorized", message: "Missing or invalid token" });
    try {
      return reply.send(notesStats(await settleAbandoned(user, await listNotes(user, 200))));
    } catch (err) { return fail(reply, err); }
  });

  // Look for a finished meeting's to-dos and decisions if they have not been found for its transcript (an older
  // note, a read that failed a while ago). Once per transcript, whoever asks: the answer says whether a read started.
  app.post<{ Params: { id: string } }>("/v1/notes/:id/find", { config: RL }, async (req, reply) => {
    const user = await resolveUser(req.headers["authorization"]);
    if (!user) return reply.code(401).send({ code: "unauthorized", message: "Missing or invalid token" });
    try {
      const note = await getNote(user, req.params.id);
      if (!note) return reply.code(404).send({ code: "not_found", message: "No such note" });
      const go = findingNow(note.id) || needsFinding(note);
      if (go) void findOnce(user, note.id);
      return reply.code(go ? 202 : 200).send({ finding: go });
    } catch (err) { return fail(reply, err); }
  });

  // The note in another language, its originals kept beside it (notes/translate.ts). One already made is only shown, and costs nothing.
  app.post<{ Params: { id: string }; Body: { to?: unknown } }>("/v1/notes/:id/translate", { config: RL }, async (req, reply) => {
    const user = await resolveUser(req.headers["authorization"]);
    if (!user) return reply.code(401).send({ code: "unauthorized", message: "Missing or invalid token" });
    const to = (req.body ?? {}).to;
    if (typeof to !== "string" || (to && !isNoteLanguage(to))) return reply.code(400).send({ code: "bad_request", message: "I can't translate into that language yet." });
    try {
      const quota = to ? await enforceQuota(user) : null;
      if (quota) return reply.code(429).headers(quotaHeaders(quota)).send(quotaBody(quota));
      const state = await startTranslate(user, req.params.id, to, (w) => chargedTo(user.id, "keybot", w));
      if (state === "none") return reply.code(404).send({ code: "not_found", message: "No such note" });
      if (state === "empty") return reply.code(409).send({ code: "empty", message: "There is nothing to translate yet." });
      if (state === "busy") return reply.code(409).send({ code: "busy", message: "It is being translated already." });
      return reply.code(state === "started" ? 202 : 200).send({ state });
    } catch (err) { return fail(reply, err); }
  });

  // Tick a to-do off (or back on): every device showing the meeting hears of it (store.ts publishes note:<id>).
  app.post<{ Params: { id: string; todo: string }; Body: { done?: unknown } }>("/v1/notes/:id/todos/:todo", { config: RL }, async (req, reply) => {
    const user = await resolveUser(req.headers["authorization"]);
    if (!user) return reply.code(401).send({ code: "unauthorized", message: "Missing or invalid token" });
    const done = (req.body ?? {}).done;
    if (typeof done !== "boolean") return reply.code(400).send({ code: "bad_request", message: "'done' must be true or false" });
    try {
      const todo = await tickTodo(user, req.params.id, req.params.todo, done);
      return todo ? reply.send({ todo }) : reply.code(404).send({ code: "not_found", message: "No such to-do" });
    } catch (err) { return fail(reply, err); }
  });

  app.delete<{ Params: { id: string } }>("/v1/notes/:id", { config: RL }, async (req, reply) => {
    const user = await resolveUser(req.headers["authorization"]);
    if (!user) return reply.code(401).send({ code: "unauthorized", message: "Missing or invalid token" });
    try {
      return (await deleteNote(user, req.params.id))
        ? reply.send({ ok: true })
        : reply.code(404).send({ code: "not_found", message: "No such note" });
    } catch (err) { return fail(reply, err); }
  });
}

/** For tests: forget held speaker passes. */
export function resetNotesRoutesForTests(): void { diarized.clear(); work.clear(); }
