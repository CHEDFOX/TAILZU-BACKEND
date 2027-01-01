/**
 * POST /v1/agent: Ask, the on-screen agent, one step at a time.
 *
 * The device owns the run: it reads the front window into a list of elements
 * with ids, posts one step at a time, and acts on what comes back. Each step
 * answers with NDJSON, one event per line, written the moment it is known, so
 * the guide points and talks while the planner is still writing. See
 * src/agent for the planner; this is the door to it.
 *
 * Before the stream starts, a bad request is an ordinary JSON 400/401/413/429.
 * After it starts there is no status left to set, so everything (a refusal,
 * a failed model, a thrown error) ends the stream as one terminal event, and
 * the stream always ends.
 *
 * What is written for the user (WRITE, REWRITE, a selection rewrite) counts
 * its words, like an edit; the planner's own words do not, like an answer.
 * No step writes a History entry: a run is a handful of clicks, not writing.
 *
 * A multipart step may carry one picture as well, an `image` part, which
 * sends it down the picture path. It is read up to AGENT_IMAGE_MAX_BYTES and
 * no further: past that the rest is read and thrown away, so a huge part
 * costs a refusal and not the memory to hold it. The picture is never logged,
 * and is gone with the request.
 *
 * Or, in its place, one clip, a `video` part (a WebM or an MP4 of the window
 * while something played in it, with the computer's sound when the desktop
 * could hear it): read the same way, up to AGENT_VIDEO_MAX_BYTES, sent down
 * the clip path to a model that watches, and counted against the same day's
 * pictures. Never logged either. A picture and a clip together is a 400:
 * the step is about one or the other.
 *
 * The person's context (src/context) is read at a run's first step and goes
 * into the planner's message; later steps have the run's own history. A step
 * that ends the run with DONE puts its last words on the ask the run came
 * from. Neither for an off-limits screen (privateField), a sensitive app or a
 * picture step. A private window (privateWindow) is answered like any other,
 * the context read for it too, but nothing of it is kept.
 */

import { tzOr } from "../../clock/clock.js";
import { computerTasks } from "../../computer/index.js";
import { quietly } from "../../computer/quiet.js";
import { computerOf, relay, relayDivert, surfaceCaps } from "../../agent/relay.js";
import { webLookupFor } from "../../agent/webLookup.js";
import type { FastifyInstance } from "fastify";
import { AI_CONSENT_CODE, AI_CONSENT_TEXT, aiAllowed } from "../../privacy/aiGate.js";
import type { AgentSystemAct, AudioFormat } from "../../../../shared/types/api.js";
import { planStream } from "../../agent/llm.js";
import { type AgentClip, type AgentImage, type Refusal, readClip, readPicture, audioFormatOf, readStepRequest, EventSink } from "../../agent/protocol.js";
import { type StepResult, runStep } from "../../agent/run.js";
import { flowPolicy } from "../../agent/flow.js";
import { resolveUser } from "../../auth/supabase.js";
import type { AppConfig } from "../../config.js";
import type { Connectors } from "../../connectors/index.js";
import type { PersonContext } from "../../context/index.js";
import { nicknameOf, ASSISTANT_NAME, NAME_HEARD, vocabularyWithNames } from "../../experience/assistantName.js";
import { getPersonality } from "../../personality/store.js";
import { assist, editSelection } from "../../pipeline/cleanup.js";
import { fieldKindOf, cleanLabel } from "../../pipeline/field.js";
import { sensitiveApp } from "../../pipeline/sensitive.js";
import { estimateDurationSeconds, transcribe } from "../../pipeline/stt.js";
import { nearWords } from "../../pipeline/stt/near.js";
import { goesOn, keepGoing } from "../../agent/recent.js";
import { endsTheRun } from "../../agent/system.js";
import { noteDid } from "../../shell/events.js";
import { effectiveLanguage } from "../../profile/language.js";
import { getProfile } from "../../profile/store.js";
import type { RunLedger } from "../../runs/ledger.js";
import { enforceQuota, quotaBody, quotaHeaders, recordPicture, recordUsage } from "../../usage/metering.js";
import { unauthorized } from "../../http/helpers.js";
import type { Bots } from "../../bots/index.js";
import { botDoor } from "../../agent/botDoor.js";
import { sitesDoor } from "../../agent/sites.js";
import type { BotSites } from "../../bots/ports.js";
import type { OrderPlanner } from "../../sites/history/orderTool.js";
import { shownText } from "../../agent/voiceTags.js";
import { fixedLine, readyLines, spokenCode } from "../../agent/theirLanguage.js";
import { createHash } from "node:crypto";
import { takeDecision, type Kept } from "../../askDecide/kept.js";
import { countryFor } from "../../sites/whereabouts.js";
import type { PageText } from "../../talk/page.js";
import type { Intent } from "../../agent/intent.js";

/** The context a run was given, for its later steps: in memory, minutes, never written down. */
const RUN_CONTEXT_MS = 10 * 60_000;
/** What only shows or sounds on the computer itself: never offered to a task from the phone. */
const SHOWN_HERE = new Set(["UiBoard", "UiEvents", "UiLook", "CardOnDemand", "VoiceTags"]);
const RUN_CONTEXT_MAX = 500;
const runContext = new Map<string, { text: string; until: number }>();
function keepRunContext(key: string, text: string): void {
  // Oldest first out: a Map keeps the order things were put in.
  while (runContext.size >= RUN_CONTEXT_MAX) runContext.delete(runContext.keys().next().value!);
  runContext.set(key, { text, until: Date.now() + RUN_CONTEXT_MS });
}

/** What each run was read as at its first request (agent/intent.ts), for the rest of it: a word a run, for as long. */
const RUN_INTENT_MAX = 5_000;
const runIntent = new Map<string, { intent: Intent; until: number }>();
function keepRunIntent(key: string, intent: Intent): void {
  while (runIntent.size >= RUN_INTENT_MAX) runIntent.delete(runIntent.keys().next().value!);
  runIntent.set(key, { intent, until: Date.now() + RUN_CONTEXT_MS });
}

/** What the one key's brain read the run's first words as: handed over once (askDecide/kept.ts), and kept here for its other steps, the first sent again with a picture among them. */
const runDecided = new Map<string, { kept: Kept | null; until: number }>();
function decisionOf(key: string, userId: string, first: string): Kept | null {
  const had = runDecided.get(key);
  if (had && had.until > Date.now()) return had.kept;
  const kept = takeDecision(userId, first);
  while (runDecided.size >= RUN_INTENT_MAX) runDecided.delete(runDecided.keys().next().value!);
  runDecided.set(key, { kept, until: Date.now() + RUN_CONTEXT_MS });
  return kept;
}

/**
 * THE PAGE A LOOK LEFT BEHIND. A run's first step carries the whole page they are on; when the answer needs a look, the device sends that same
 * step again with the picture and without the page, and what was read of it (the price, the reviews further down) was lost to the look. Kept
 * for that one step, a minute, in memory only, and never of a private window.
 */
const RUN_PAGE_MS = 60_000;
const RUN_PAGE_MAX = 200;
const runPage = new Map<string, { page: PageText; until: number }>();
function keepRunPage(key: string, page: PageText): void {
  while (runPage.size >= RUN_PAGE_MAX) runPage.delete(runPage.keys().next().value!);
  runPage.set(key, { page, until: Date.now() + RUN_PAGE_MS });
}
function takeRunPage(key: string): PageText | undefined {
  const had = runPage.get(key);
  runPage.delete(key);
  return had && had.until > Date.now() ? had.page : undefined;
}

export interface AgentRouteDeps {
  rateLimit: { rateLimit: { max: number; timeWindow: number } };
  cfg: AppConfig;
  ledger: RunLedger;
  connectors: Connectors | null;
  /** The person's context; null or absent when CONTEXT is off. */
  context?: PersonContext | null;
  /** The bots platform: with the front door on, Ask may hand a task to one of the person's bots (agent/botDoor.ts). Null or absent: it may not. */
  bots?: Bots | null;
  /** The sites they are signed in to, and the planner behind Talk's order card: Ask orders from them itself (agent/sites.ts). Null while sites are off. */
  sites?: () => Pick<BotSites, "logins"> | null;
  orders?: () => Pick<OrderPlanner, "plan"> | null;
}

export function registerAgentRoutes(app: FastifyInstance, deps: AgentRouteDeps): void {
  const { rateLimit: AGENT_RL, cfg, ledger, connectors } = deps;
  const context = deps.context ?? null;
  /** Ask is told more of them than the one key's brain (context/more.ts), and has the room for it. */
  const ASK_CONTEXT_CHARS = 4_000;
  /** Words a step's says may come to on the ask they are kept on. */
  const RESULT_CHARS = 300;
  /** A spoken request, or an answer to a question. Two minutes is far past
   *  either, and well inside what a recogniser accepts. */
  const AGENT_AUDIO_MAX_SECONDS = 120;

  /** A file part, read to its end, kept only while it is within `max` bytes:
   *  null when it went past. */
  async function readUpTo(file: AsyncIterable<Buffer>, max: number): Promise<Buffer | null> {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of file) {
      size += chunk.length;
      if (size <= max) chunks.push(chunk);
      else chunks.length = 0;
    }
    return size <= max ? Buffer.concat(chunks) : null;
  }

  app.post("/v1/agent", { config: AGENT_RL }, async (req, reply) => {
    const user = await resolveUser(req.headers["authorization"]);
    if (!user) return unauthorized(reply);

    let raw: unknown;
    let audio: Buffer | null = null;
    let format: AudioFormat = "webm";
    let image: AgentImage | null = null;
    let video: AgentClip | null = null;
    let unreadable = false;
    let refused: Refusal | null = null;
    if (req.isMultipart()) {
      // Every part is read to the end, even after a bad one: a multipart stream
      // left half-read never finishes the request. Two files at most, the
      // recording and the picture (or the clip); a third is the plugin's 413.
      for await (const part of req.parts({ limits: { files: 2 } })) {
        if (part.type === "file") {
          if (part.fieldname === "image") {
            const data = await readUpTo(part.file, cfg.AGENT_IMAGE_MAX_BYTES);
            const pic = readPicture(part.mimetype, data, cfg.AGENT_IMAGE_MAX_BYTES);
            if (image) refused ??= { status: 400, code: "bad_request", message: "One picture per step" };
            else if (video) refused ??= { status: 400, code: "bad_request", message: "A picture or a clip, not both" };
            else if ("refusal" in pic) refused ??= pic.refusal;
            else image = pic.image;
            continue;
          }
          if (part.fieldname === "video") {
            const data = await readUpTo(part.file, cfg.AGENT_VIDEO_MAX_BYTES);
            const clip = readClip(part.mimetype, data, cfg.AGENT_VIDEO_MAX_BYTES);
            if (video) refused ??= { status: 400, code: "bad_request", message: "One clip per step" };
            else if (image) refused ??= { status: 400, code: "bad_request", message: "A picture or a clip, not both" };
            else if ("refusal" in clip) refused ??= clip.refusal;
            else video = clip.video;
            continue;
          }
          const buf = await part.toBuffer();
          if (part.fieldname === "audio") {
            if (audio) refused ??= { status: 400, code: "bad_request", message: "One recording per step" };
            audio = buf;
            format = audioFormatOf(part.filename, part.mimetype);
          }
        } else if (part.fieldname === "request") {
          try { raw = JSON.parse(String(part.value)); } catch { unreadable = true; }
        }
      }
    } else {
      raw = req.body;
    }
    if (unreadable) return reply.code(400).send({ code: "bad_request", message: "'request' is not JSON" });
    if (refused) return reply.code(refused.status).send({ code: refused.code, message: refused.message });

    const read = readStepRequest(
      raw,
      { maxElements: cfg.AGENT_MAX_ELEMENTS, screenMaxChars: cfg.AGENT_SCREEN_MAX_CHARS },
      !!audio,
      !!image,
      !!video,
    );
    if ("refusal" in read) return reply.code(read.refusal.status).send({ code: read.refusal.code, message: read.refusal.message });
    const step = read.req;
    // WHAT THIS COMPUTER CAN DO, ITS SURFACES INCLUDED (agent/relay.ts): an app built before a feature runs it through the
    // server's own pages on the screen, so the run treats those as the app's capabilities, and what only they can carry
    // (a lesson's board, a command for Ask's card, a sentence's feelings for Ask's voice) goes to them, not into the stream.
    // A TASK FROM THE PHONE is done with nothing of Ask's on the screen (src/computer): what would only be drawn or said there is not
    // offered, by the app or by its surfaces, nor sent, and the answer is words for the chat.
    const pc = computerOf(user);
    const phone = step.fromPhone = computerTasks().quiet(user.id, step.runId, step.step, pc);
    if (phone && step.capabilities) step.capabilities = step.capabilities.filter((c) => !SHOWN_HERE.has(c));
    const native = new Set(step.capabilities ?? []);
    const bySurface = phone ? [] : surfaceCaps(relay(), user.id, pc).filter((c) => !native.has(c));
    if (bySurface.length) step.capabilities = [...native, ...bySurface];
    if (audio && estimateDurationSeconds(audio, format) > AGENT_AUDIO_MAX_SECONDS) {
      return reply.code(413).send({ code: "audio_too_long", message: "That recording is too long for Ask." });
    }

    // A recording is a question spoken to Ask, held to Ask's own seconds too,
    // and a picture to the day's pictures. A clip is one of those too: one
    // vision call, a dearer one, and the same daily count keeps it simple.
    const quota = await enforceQuota(user, { agentAudio: !!audio, picture: !!image || !!video });
    if (quota) return reply.code(429).headers(quotaHeaders(quota)).send(quotaBody(quota));

    // NO YES TO AI SERVICES, NO STEP (privacy/aiGate.ts). Said here, before the stream, in the gate's own words — the desktop
    // shows a refusal's message on Ask's card. Left to the run, every model on the ladder was refused in a millisecond and the
    // card said "Ask can't think right now", so a person who had only to flip one switch was told to wait for nothing.
    if (!(await aiAllowed())) return reply.code(403).send({ code: AI_CONSENT_CODE, message: AI_CONSENT_TEXT });

    // The run ledger's eye on this step: how it ends (and the receipt that
    // says so, before a terminal that ends the run), what the apps did, and
    // each planner call. Written once the stream has closed.
    const watch = ledger.begin({
      userId: user.id, runId: step.runId, surface: "desktop", platform: step.platform, step: step.step,
      ...(step.utterance ? { said: step.utterance } : {}), ...(step.language ? { language: step.language } : {}),
    });

    // From here the reply is ours to write by hand.
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    });
    // The device hanging up (Esc, a new tap) stops the model mid-answer, so its
    // tokens are not paid for. A response this side finished is not a hang-up:
    // the planner's last chunk, with its token counts, may still be on its way.
    const gone = new AbortController();
    // The desktop lets go as soon as it has read the terminal event, often
    // before this side has finished; for the ledger, only a close before the
    // terminal event is the person stopping the run.
    let hungUp = false;
    res.on("close", () => {
      if (res.writableFinished) return;
      if (!sink.ended) hungUp = true;
      gone.abort();
    });
    // What the run was asked and what it said, for its result on the person's context.
    let heard = "";
    let says = "";
    // The language they are speaking (agent/theirLanguage.ts), for the lines the server says itself.
    let theirs: string | null = null;
    const expressive = !!step.capabilities?.includes("VoiceTags");
    /** The answer at the length a follow-up needs it (agent/recent.ts), and a task from the phone its message. */
    let answer = "";
    /** A task from the phone that this step ends, though the run would go on: its question for the chat, or a computer going off. */
    let endsHere: "asked" | "done" | undefined;
    const sink = new EventSink((line) => {
      if (!res.writableEnded && !res.destroyed) res.write(line);
    }, {
      beforeEnd: (terminal, code) => watch.sink.beforeEnd?.(terminal, code) ?? null,
      ...(phone ? { sent: quietly } : { divert: relayDivert(relay(), user.id, native, pc) }),
      ...(expressive ? { feelings: true } : {}),
      words: (text) => {
        const line = fixedLine(text, theirs);
        return line && !expressive ? shownText(line) : line;
      },
      asked: (shown, spoken) => relay().remember(user.id, shown, spoken, pc),
      seen: (e) => {
        watch.sink.seen?.(e);
        if (e.t === "heard") {
          heard = e.text;
          theirs = spokenCode(e.text, step.language);
          readyLines(theirs);
        }
        else if (e.t === "say") {
          if (says.length < RESULT_CHARS) says = `${says} ${e.text}`.trim();
          if (answer.length < 1_500) answer = `${answer} ${e.text}`.trim();
        }
        else if (phone && e.t === "ask") { answer = `${answer} ${e.text}`.trim(); endsHere = "asked"; }
        else if (phone && e.t === "done" && e.text) answer = `${answer} ${e.text}`.trim();
        else if (phone && e.t === "error") answer = answer || e.message;
        else if (phone && e.t === "action" && e.kind === "system" && e.act && e.risk === "free" && endsTheRun({ act: e.act as AgentSystemAct, ...(e.inS ? { inS: e.inS } : {}) })) endsHere = "done";
      },
    });
    const offLimits = !!step.privateField || sensitiveApp(step.app);
    // What X0 keeps about them goes with every step of a run, pictures too (a picture says nothing about who Rahul is), and is read once a run.
    const contextKey = `${user.id}:${step.runId}`;
    const contextOf = async (said: string): Promise<string> => {
      if (!context || offLimits) return "";
      const had = runContext.get(contextKey);
      if (had && had.until > Date.now()) return had.text;
      const built = await context.for(user, { about: said, all: true, max: Math.max(ASK_CONTEXT_CHARS, cfg.CONTEXT_MAX_CHARS), ...(step.tzOffsetMinutes !== undefined ? { tz: step.tzOffsetMinutes } : {}) }).catch(() => null);
      // A failed read is tried again at the next step; an empty one is an answer.
      if (built) keepRunContext(contextKey, built.text);
      return built?.text ?? "";
    };

    // By the words it began with too: a run id used again for another ask is another run. Only their digest is held.
    const intentKey = (first: string) => `${contextKey}:${createHash("sha256").update(first).digest("base64url")}`;

    // Looked at now, with the page read a moment ago beside it.
    if (step.step === 0 && image && !video && !step.page && !offLimits && !step.privateWindow) {
      const page = takeRunPage(contextKey);
      if (page) step.page = page;
    }
    // An ask that comes with no conversation (each one of the one key's is a run of its own) goes on from what was just answered here.
    // It was asked a while ago and its card is gone: "bigger" is about the app in front again (threadKept).
    if (!step.thread?.length && !offLimits && !step.privateWindow) {
      const before = await goesOn("desk", user.id, { id: step.runId, step: step.step });
      if (before.length) { step.thread = before; step.threadKept = true; }
    }

    const t0 = Date.now();
    let result: StepResult | undefined;
    try {
      const personality = await getPersonality(user);
      const lang = await effectiveLanguage(user, step.language, personality);
      const writer = {
        targetApp: step.app,
        fieldKind: fieldKindOf(step.screen.field?.kind),
        fieldLabel: cleanLabel(step.screen.field?.label, 60),
        language: lang,
        personality,
        tone: personality.activeTone,
        variables: { email: user.email, phone: user.phone },
      };
      const nick = nicknameOf(personality);
      result = await runStep(
        {
          req: step, userId: user.id, maxSteps: cfg.AGENT_MAX_STEPS, jobMaxSteps: cfg.AGENT_JOB_MAX_STEPS,
          ...(step.capabilities?.includes("ActionBatch") ? { batchMax: cfg.AGENT_BATCH_MAX } : {}), names: [ASSISTANT_NAME, ...NAME_HEARD, "Blip", ...(nick ? [nick] : [])],
          ...(image ? { image } : {}),
          ...(video ? { video } : {}),
          ...(context && !offLimits ? { context: contextOf } : {}),
          decided: (first) => decisionOf(intentKey(first), user.id, first),
          intent: {
            had: (first) => { const i = runIntent.get(intentKey(first)); return i && i.until > Date.now() ? i.intent : null; },
            keep: (first, intent) => keepRunIntent(intentKey(first), intent),
          },
          ...(cfg.AGENT_FLOW ? { flow: flowPolicy(cfg) } : {}),
        },
        {
          hear: audio
            ? async () => {
                const stt = await transcribe({
                  audio: audio!, format, language: lang,
                  vocabulary: vocabularyWithNames(personality),
                  portraitCore: personality.stylePortrait?.core,
                  portraitWords: personality.stylePortrait?.words,
                  languages: personality.languages?.map(String),
                  // The names on their screen and in what was just talked about: what they are likeliest to say.
                  near: offLimits ? [] : nearWords([...(step.thread ?? []).map((t) => `${t.asked}\n${t.answered ?? ""}`), ...step.screen.elements.map((e) => e.label ?? "")].join("\n")),
                });
                return { text: stt.text, seconds: stt.durationSeconds || estimateDurationSeconds(audio!, format), ...(stt.alternative ? { other: stt.alternative } : {}) };
              }
            : undefined,
          write: (instruction, context) => assist(instruction, { ...writer, context }),
          rewrite: (selection, instruction) => editSelection(selection, instruction, writer, { spoken: true }),
          plan: (system, userMessage, signal, picture, think, maxTokens) => planStream(system, userMessage, {
            signal,
            picture,
            ...(think ? { think } : {}),
            ...(maxTokens ? { maxTokens } : {}),
            // One line per model call: which model, how soon it started, what it
            // cost, and whether a picture went with it. Never the prompt, the
            // picture or the answer. The ledger keeps the same, per run.
            log: (call) => {
              req.log.info({ agent: { runId: step.runId, step: step.step, ...call } }, "agent model call");
              watch.call(call);
            },
          }),
          signal: gone.signal,
          // A static bearer is nobody's: its searches would all count against one made-up person, so it gets none.
          ...(cfg.AGENT_WEB_SEARCH && !user.id.startsWith("static-") ? { search: ((look) => (query: string) => look(query, countryFor(user.id, step.tzOffsetMinutes)))(webLookupFor(user.id)) } : {}),
          // A bot's task goes the way the one key's dictation sends one: POST /v1/shell/ask as the person (and, for Xode, the repo
          // brought in first). Not for a static bearer, which is nobody.
          ...(deps.bots && cfg.FRONT_DOOR && cfg.AGENT_BOTS && !user.id.startsWith("static-") ? {
            bots: botDoor({
              ...(step.tzOffsetMinutes !== undefined ? { tz: step.tzOffsetMinutes } : {}),
              ...(step.privateWindow ? { privateWindow: true } : {}),
              bots: () => deps.bots!.list(user.id),
              post: async (method, url, body) => {
                const r = await app.inject({
                  method, url, ...(body ? { payload: body } : {}),
                  headers: { authorization: String(req.headers["authorization"] ?? ""), ...(body ? { "content-type": "application/json" } : {}) },
                });
                let parsed: unknown = null;
                try { parsed = JSON.parse(r.body); } catch { /* not JSON: its status says enough */ }
                return { status: r.statusCode, body: parsed };
              },
            }),
          } : {}),
          // Their sites, and an order done on one of them in their browser. With the sites off there are none to tell of, and an order still
          // goes to a food site and not to Amazon. Not for a static bearer.
          ...(!user.id.startsWith("static-") ? {
            sites: sitesDoor({
              userId: user.id, run: contextKey, tz: tzOr(step.tzOffsetMinutes),
              logins: () => deps.sites?.()?.logins(user.id) ?? null, planner: () => deps.orders?.() ?? null,
              ...((cc) => (cc ? { country: cc } : {}))(countryFor(user.id, step.tzOffsetMinutes)),
            }),
          } : {}),
          ...(connectors ? { connectors: watch.watch(connectors.runtimeFor(user.id, () => getProfile(user).then((p) => p?.language)), connectors.hub) }
            // Connected apps off: "This computer" still is (deviceRuntime), since it needs nothing they do.
            // Loaded on first use, so a server with the apps off does not load them all at start.
            : cfg.AGENT_DEVICE_FILES ? { connectors: watch.watch((await import("../../connectors/index.js")).deviceRuntime(() => getProfile(user).then((p) => p?.language)), null) } : {}),
        },
        sink,
      );
    } catch (err) {
      req.log.error({ err, runId: step.runId, step: step.step }, "agent step failed");
      sink.emit({ t: "error", code: "internal", message: "Something went wrong. Try again in a moment." });
    } finally {
      if (!sink.ended) sink.emit({ t: "error", code: "internal", message: "Something went wrong. Try again in a moment." });
      res.end();
    }

    if (step.step === 0 && step.page && !image && !video && !offLimits && !step.privateWindow && sink.ending === "look") keepRunPage(contextKey, step.page);

    if (sink.ending === "done" && answer && !offLimits && !step.privateWindow && result?.code !== "nothing_usable") {
      void keepGoing("desk", user.id, { asked: step.history?.find((t) => t.said)?.said ?? heard, answered: answer, ...(step.app ? { app: step.app } : {}) });
    }

    // After the stream has closed: the device already has its answer, and a
    // slow metering or ledger write must not hold it open.
    void watch.end(result, { hungUp });
    // A task the phone asked this computer to do (src/computer): this run is it, or it has ended, and the phone is told how it went.
    void computerTasks().onStep(user.id, step.runId, step.step, endsHere ?? sink.ending, answer, pc).catch((err) => req.log.warn({ err: (err as Error)?.message }, "computer task: step not noted"));
    // A private window's is handed over marked so: keepResult keeps nothing of it.
    // What was answered about a picture or a clip of their screen is not kept (a question that went looking is one too); what a task came to is, though its last step saw one.
    // Something was done, now or on an earlier step: a question that went looking and a run that only answered did nothing, whatever words
    // it began with ("summarise this letter" opens as an order, and its answer is the letter's own words).
    const acted = watch.changed || !!step.history?.some((t) => t.did && !/^\s*(?:say|look|ask|search|focus|scroll)\b/i.test(t.did));
    if (context && sink.ending === "done" && !offLimits && !video && (!image || acted)) {
      const runSaid = step.history?.find((t) => t.said)?.said ?? heard;
      const did = says || (step.step > 0 ? "done" : "");
      // orNew: a question put to Ask directly has no ask from the one key's brain to go on, and is kept as one of its own, so the next
      // question has it in <context> (a continuing conversation rather than a string of first questions).
      if (runSaid && did) {
        void context.keepResult(user.id, { said: runSaid, result: did, app: step.app, orNew: acted ? "task" : "answer", ...(step.privateWindow ? { private: true } : {}) })
          // Kept, so it may be: it goes on their Activities too, held to the very same rules (shell/events.ts).
          .then((kept) => (kept && cfg.ACTIVITY_ASKS ? noteDid(user.id, { said: runSaid, result: did, acted }) : undefined))
          .catch((err) => req.log.warn({ err: (err as Error)?.message }, "context: result not kept"));
      }
    }
    if (result && result.path !== "refused") {
      if (result.path === "picture" || result.path === "video") recordPicture(user);
      await recordUsage({
        user,
        source: "agent",
        audioSeconds: result.audioSeconds,
        words: result.words,
        model: result.model ?? (result.path === "selection" ? cfg.CLEANUP_MODEL : "rules"),
      }).catch((err) => req.log.error({ err }, "agent usage not recorded"));
    }
    // One line per step, with no screen text and none of what was said in it.
    req.log.info({
      agent: {
        runId: step.runId, step: step.step, platform: step.platform,
        path: result?.path ?? "failed", mode: result?.mode, model: result?.model, ending: sink.ending,
        ...(watch.receipt ? { outcome: watch.receipt.outcome, reason: watch.receipt.reason } : {}),
        events: sink.count, elements: step.screen.elements.length, words: result?.words ?? 0,
        audioSeconds: result?.audioSeconds ?? 0, ms: Date.now() - t0,
        ...(image ? { picture: true, pictureBytes: image.data.length, region: step.picture?.region } : {}),
        ...(video ? { video: true, videoBytes: video.data.length, videoSeconds: step.video?.seconds, videoSound: step.video?.sound } : {}),
        // What the device could show, and what was asked for: a question answered without a look it could have had is seen here.
        ...(step.flow ? { can: step.flow.can ?? [] } : {}), ...(result?.asked ? { asked: result.asked } : {}),
        ...(result?.deep ? { deep: true } : {}),
        // The marks drawn, and the DRAW lines dropped (unreadable, at an id not
        // on this screen, at a picture place with no picture, past the cap): a
        // model that keeps missing is seen here, and nowhere else.
        ...(result?.draws ? { draws: result.draws } : {}),
        ...(result?.drawsDropped ? { drawsDropped: result.drawsDropped } : {}),
        // The same for a sign-in card: boxes the planner named that this screen does not have.
        ...(result?.cardDropped ? { cardDropped: result.cardDropped } : {}),
      },
    }, "agent step");
  });
}
