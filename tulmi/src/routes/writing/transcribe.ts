/**
 * POST /v1/transcribe-clean: a recording in, the cleaned text out.
 *
 * `privateField`: the screen is off limits (a sensitive app): written from what was said alone. `privateWindow`: said in a private
 * (incognito) window: written like any other, and nothing of it is kept (no History entry, nothing learned from it).
 */

import type { FastifyInstance } from "fastify";
import { deviceSaid, myTz } from "../../clock/clock.js";
import type { AudioFormat, TargetAppHint, LanguageHint, Personality, FieldKind } from "../../../../shared/types/api.js";
import { resolveUser } from "../../auth/supabase.js";
import { appendHistoryEntry } from "../../history/store.js";
import { learnFromUsage } from "../../personality/learn.js";
import { getPersonality } from "../../personality/store.js";
import { fieldKindOf, cleanLabel } from "../../pipeline/field.js";
import { CHAT_TAKE, forOwnChat, OWN_CHAT } from "../../pipeline/compose.js";
import { runPipeline } from "../../pipeline/index.js";
import { capSurroundings } from "../../pipeline/sensitive.js";
import { recentDictations } from "../../pipeline/session.js";
import { estimateDurationSeconds } from "../../pipeline/stt.js";
import { keepReading } from "../../pipeline/stt/otherReading.js";
import { effectiveLanguage } from "../../profile/language.js";
import { enforceQuota, quotaBody, quotaHeaders, recordUsage } from "../../usage/metering.js";
import { unauthorized, countWords, desktopDictated } from "../../http/helpers.js";
import { room, roomPartOf } from "../../room/service.js";
import { getConfig } from "../../config.js";

export interface TranscribeRouteDeps {
  rateLimit: { rateLimit: { max: number; timeWindow: number } };
  tooLong: (text: string | undefined) => string | null;
  personalityProblem: (p: Personality | undefined) => { status: 400 | 413; message: string } | null;
}

export function registerTranscribeRoutes(app: FastifyInstance, deps: TranscribeRouteDeps): void {
  const { rateLimit: AUTHED_RL, tooLong, personalityProblem } = deps;
  // --- Voice (REST): one-shot transcribe + clean ------------------------------

  const ALLOWED_FORMATS: AudioFormat[] = [
    "wav",
    "m4a",
    "webm",
    "mp3",
    "ogg",
    "flac",
  ];

  const MAX_CLIP_SECONDS = 15 * 60;

  function formatFromFilename(name: string | undefined): AudioFormat | null {
    const ext = name?.split(".").pop()?.toLowerCase() as AudioFormat | undefined;
    return ext && ALLOWED_FORMATS.includes(ext) ? ext : null;
  }

  app.post("/v1/transcribe-clean", { config: AUTHED_RL }, async (req, reply) => {
    const user = await resolveUser(req.headers["authorization"]);
    if (!user) return unauthorized(reply);

    let audio: Buffer | null = null;
    let format: AudioFormat | null = null;
    let targetApp: TargetAppHint | undefined;
    let language: LanguageHint | undefined;
    let personalityOverride: Personality | undefined;
    let context: string | undefined; // whatever's already in the field, if any
    let fieldKind: FieldKind | undefined; // what kind of field, when the client read it
    let fieldLabel: string | undefined; // its label or placeholder, cleaned
    let surroundings: string | undefined; // what is on the screen around the field
    let privateField = false; // a sensitive app (or a private window the desktop has off): screen off limits
    let privateWindow = false; // a private (incognito) window: read as any other, nothing of it kept
    let tone: string | undefined; // active tone override from the client
    let tonePrompt: string | undefined; // the active tone's inline prompt text
    let selection: string | undefined; // the text selected in the field: what they say is about it
    let heldStop = false; // the desktop held back the full stop that ended `context` (a pause stretch)

    // Iterate multipart parts: one file ("audio") + optional text fields.
    for await (const part of req.parts()) {
      if (part.type === "file") {
        format = formatFromFilename(part.filename) ?? "m4a";
        audio = await part.toBuffer();
      } else if (part.fieldname === "targetApp") {
        targetApp = String(part.value);
      } else if (part.fieldname === "language") {
        language = String(part.value) as LanguageHint;
      } else if (part.fieldname === "context") {
        context = String(part.value);
      } else if (part.fieldname === "fieldKind") {
        fieldKind = fieldKindOf(part.value);
      } else if (part.fieldname === "fieldLabel") {
        fieldLabel = cleanLabel(part.value, 60);
      } else if (part.fieldname === "surroundings") {
        surroundings = capSurroundings(part.value);
      } else if (part.fieldname === "privateField") {
        privateField = part.value === "true" || part.value === "1";
      } else if (part.fieldname === "privateWindow") {
        privateWindow = part.value === "true" || part.value === "1";
      } else if (part.fieldname === "tzOffsetMinutes") {
        deviceSaid(part.value); // the device's current UTC offset
      } else if (part.fieldname === "tone") {
        tone = String(part.value);
      } else if (part.fieldname === "tonePrompt") {
        tonePrompt = String(part.value);
      } else if (part.fieldname === "selection") {
        selection = String(part.value);
      } else if (part.fieldname === "heldStop") {
        heldStop = part.value === "true" || part.value === "1";
      } else if (part.fieldname === "personality") {
        try {
          personalityOverride = JSON.parse(String(part.value)) as Personality;
        } catch {
          /* ignore malformed personality field */
        }
      }
    }

    if (!audio || !format) {
      return reply.code(400).send({ code: "bad_request", message: "Missing 'audio' file" });
    }
    // The live route's ceiling (~15 minutes), for the same reason: past it the
    // recognisers refuse the file anyway (OpenAI's cap is 25 MB), and a clear
    // answer beats a failed pipeline after the upload. Read from the container
    // header where there is one (wav, m4a); others are bounded by the 50 MB
    // multipart cap alone.
    // A PART OF A MEETING IN THE ROOM (src/room): the app records ten minutes at a time and sends each part here, marked "room:<id>".
    // It is kept for that meeting, which is heard whole once it ends (who said what needs it whole), and nothing is transcribed now:
    // the answer comes at once, so the next part starts recording with the least gap.
    const roomId = roomPartOf(language);
    if (roomId) {
      if (!getConfig().ROOM) return reply.code(404).send({ code: "room_off", message: "Meetings in the room are not switched on." });
      const kept = await room().keepPart(user.id, roomId, audio, format).catch(() => false);
      if (!kept) return reply.code(409).send({ code: "room_closed", message: "That meeting isn't recording any more." });
      return reply.send({ cleanedText: "·", transcript: "", usage: {} });
    }

    // SAID INTO THE APP'S OWN CHAT (pipeline/compose.ts OWN_CHAT): not a language, and nothing below is to read it as one.
    const toXobe = language === CHAT_TAKE;
    if (toXobe) language = undefined;

    if (estimateDurationSeconds(audio, format) > MAX_CLIP_SECONDS) {
      return reply.code(413).send({
        code: "audio_too_long",
        message: "That recording is longer than 15 minutes. Record it in shorter parts.",
      });
    }

    // The multipart text fields feed the LLM prompt exactly like /v1/refine's
    // JSON body does — cap them the same way (multipart's own fieldSize limit is
    // ~1 MiB, far above MAX_TEXT_LENGTH).
    const fieldOver = tooLong(context) ?? tooLong(tonePrompt) ?? tooLong(selection);
    if (fieldOver) return reply.code(413).send({ code: "bad_request", message: fieldOver });
    const badPersonality = personalityProblem(personalityOverride);
    if (badPersonality) return reply.code(badPersonality.status).send({ code: "bad_request", message: badPersonality.message });

    const quota = await enforceQuota(user);
    if (quota) return reply.code(429).headers(quotaHeaders(quota)).send(quotaBody(quota));

    const t0 = Date.now();
    try {
      // The session is read while everything else is: it waits on nothing.
      const recentRead = recentDictations(user);
      const personality = personalityOverride ?? await getPersonality(user);
      const lang = toXobe ? "auto" : await effectiveLanguage(user, language, personality);
      const { alternative, ...result } = await runPipeline({
        audio,
        format,
        targetApp: toXobe ? OWN_CHAT : targetApp,
        fieldKind,
        fieldLabel,
        surroundings,
        privateField,
        language: lang,
        personality: toXobe ? forOwnChat(personality) : personality,
        tone: toXobe ? "none" : tone ?? personality.activeTone,
        tonePrompt,
        context,
        // Nothing off an off-limits screen is read, and the client sends no
        // selection from one; a stray one is not used either.
        selection: privateField ? undefined : selection,
        variables: { email: user.email, phone: user.phone },
        // What they wrote to others a minute ago says nothing of the language this was said in; the chat has its own thread.
        recent: toXobe ? [] : await recentRead,
        tzOffsetMinutes: myTz(),
        heldStop,
      });
      // The same words may be on their way to the one key's brain or to Ask, which are told both readings.
      if (!privateWindow && !privateField) keepReading(user.id, result.transcript, alternative);
      await recordUsage({ user, source: "rest", ...result.usage });
      // A private window's dictation is not remembered: no History card, nothing learned from it.
      if (!privateWindow) await appendHistoryEntry(
        user,
        personality,
        {
          kind: "voice",
          targetApp,
          language,
          input: result.transcript,
          output: result.cleanedText,
          durationMs: Date.now() - t0,
          wordsIn: countWords(result.transcript),
          wordsOut: result.usage.words,
          // Whose voice wrote it. Without these the Voices card could only ever
          // show the tone currently selected, which is a setting, not a habit.
          tone: tone ?? personality.activeTone,
          presetId: personality.activePresetId,
          // Read only to tell the next stretch of this dictation from a new
          // one, so a dictation written pause by pause is one History card.
          // A rewrite carries on from the selection it rewrote, as /v1/edit's do.
          context: result.replacedSelection ? selection : context,
        },
        result.usage.audioSeconds,
      );
      if (!privateWindow) learnFromUsage(user, personality);
      desktopDictated(req, user, personality);
      // holdsStops: this server understands heldStop, so a desktop may hold back
      // the full stop that ends a pause stretch and let the next stretch decide
      // (assistPrompt's held stop). A desktop that is not told so holds nothing.
      return reply.send({ ...result, holdsStops: true });
    } catch (err) {
      req.log.error(err);
      return reply.code(500).send({ code: "internal", message: "Pipeline failed" });
    }
  });
}
