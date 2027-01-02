/**
 * Tulmi backend HTTP/WS server.
 *
 *   GET  /healthz                 → liveness
 *   POST /v1/transcribe-clean     → voice: multipart audio → cleaned text
 *   WS   /v1/transcribe-stream    → voice (live): PCM up, partials/finals down
 *   POST /v1/refine               → typing: text → polished text (autocorrect)
 *   POST /v1/draft                → screen: screen content + intent → reply
 *   POST /v1/edit                 → selection: text + spoken instruction → rewrite
 *   POST /v1/ask                  → screen: screen content + question → answer
 *   POST /v1/agent                → Ask: one step of the on-screen agent (NDJSON)
 *   /v1/connectors, /v1/tasks     → connected apps and the assistant's tasks (CONNECTORS)
 *   /v1/code/*                    → Xode: connect GitHub, projects, work branches (CODE_GITHUB)
 *   GET  /oauth/client-metadata.json → Tailzu's published OAuth client, for the apps' sign-in (CIMD)
 *   POST /v1/assistant/ask        → the phone's Ask: one command, one JSON answer (CONNECTORS)
 *   POST /v1/speak                → voice out: text → spoken audio (TTS)
 *   GET  /v1/personality          → read the user's saved style profile
 *   PUT  /v1/personality          → save the user's style profile
 *
 * Every output is shaped by the user's personality + the target-app context,
 * resolved here on the backend (the app just sends the inputs).
 *
 * This file builds the app and wires it: the HTTP plumbing (src/http), the
 * services (connectors, Xode, artifacts, media, the front door, the bots), and
 * one register call per route module (src/routes). The routes themselves live
 * in those modules.
 */
// First: the addresses a server keeps until its .env says the move to x0bot.com is done (domainHold.ts).
import { onClock } from "./clock/clock.js";
import { startTokenLog } from "./usage/tokens.js";
import "./domainHold.js";
import Fastify, { type FastifyInstance } from "fastify";
import fastifyStatic from "@fastify/static";
import transcribeStream from "./routes/writing/transcribe-stream.js";
import { registerLiveRoutes } from "./routes/app/live.js";
import { installLiveWrites, liveJob, livePublish } from "./live/writes.js";
import { registerMediaRoutes, loadMediaRegistry, getMediaRegistry } from "./routes/app/media.js";
import { registerSeoRoutes } from "./routes/site/seo.js";
import { registerNotesRoutes } from "./routes/notes.js";
import { registerNotesSlackRoutes } from "./routes/notesSlack.js";
import { startSlackByItself } from "./notes/slack.js";
import { createConnectors, type Connectors } from "./connectors/index.js";
import { registerConnectorRoutes } from "./routes/connectors/connectors.js";
import { createCode } from "./code/index.js";
import { startOAuthSweeper } from "./code/oauth.js";
import { createArtifacts } from "./artifacts/index.js";
import { artifactStore } from "./artifacts/store.js";
import { registerArtifactRoutes } from "./routes/artifacts.js";
import { liveViewerOf } from "./artifacts/livehost.js";
import { AttachmentRegistry, createFront } from "./front/index.js";
import { talkResume, type TalkResume } from "./botsBots/talkResume.js";
import { needMet, onNeedMet } from "./botsBots/needs.js";
import { live } from "./live/bus.js";
import { TOPIC } from "./live/topics.js";
import { planOf } from "./http/guarded.js";
import type { AuthedUser } from "./auth/supabase.js";
import { createMedia, registerMedia, startMediaSweep } from "./media/index.js";
import { registerFilesRoutes } from "./routes/files.js";
import { registerFrontRoutes } from "./routes/ask/front.js";
import { registerCodeRoutes } from "./routes/code/code.js";
import { registerCodeJobRoutes } from "./routes/code/codeJobs.js";
import { registerCodeScheduleRoutes, scheduleDeps } from "./routes/code/codeSchedules.js";
import { CodeSchedules, codeScheduleStore, startCodeSchedules } from "./code/schedule/index.js";
import { registerCodeInternalRoutes } from "./routes/code/codeInternal.js";
import { createBots } from "./bots/index.js";
import { botPorts } from "./bots/wire.js";
import { registerBotRoutes } from "./routes/bots/bots.js";
import { registerBotHealthRoutes } from "./routes/bots/botHealth.js";
import { registerBotsShellRoutes } from "./routes/bots/botsShell.js";
import { registerBotsYouRoutes } from "./routes/bots/botsYou.js";
import { registerPlanShareRoutes } from "./routes/bots/botsPlanShare.js";
import { registerSitesRoutes } from "./routes/bots/botsSites.js";
import { startSitesClock } from "./sites/clock.js";
import { Panels } from "./sites/panel.js";
import { cloudBrowserOn, setServerBrowser, siteOf } from "./sites/gate.js";
import { SITE_READ_PAISE } from "./sites/read.js";
import { Sites } from "./sites/service.js";
import { onSignInFound, useSiteWalk } from "./sites/signInFind.js";
import { answers } from "./sites/standing.js";
import { getHolder, getVisitor } from "./web/browser/index.js";
import { registerBotsBotsRoutes } from "./routes/bots/botsBots.js";
import type { TalkOrders, TalkPictures } from "./routes/bots/botsTalk.js";
import { sinceGap, TALK_SLUG } from "./routes/bots/botsTalk.js";
import { makeTarget } from "./botsBots/makeAsk.js";
import { talkChat } from "./botsBots/chat.js";
import { registerSiteHistoryRoutes } from "./routes/bots/botsSiteHistory.js";
import { registerSiteDossierRoutes } from "./routes/bots/botsSiteDossier.js";
import { registerSiteResearchRoutes } from "./routes/bots/botsSiteResearch.js";
import { registerSiteActRoutes } from "./routes/bots/botsSiteAct.js";
import { SiteHistories } from "./sites/history/service.js";
import { ChangeStore, ChangeWatch } from "./sites/changes.js";
import { SITE_ORDERS_PAISE } from "./sites/history/orders.js";
import { orderLine, portraitLines } from "./sites/history/portrait.js";
import { usePortraitSources } from "./portrait/index.js";
import { countryFor } from "./sites/whereabouts.js";
import { historySite } from "./sites/history/service.js";
import { kindOf } from "./sites/history/kinds.js";
import { historyStore } from "./sites/history/store.js";
import { catalogFor } from "./sites/catalog.js";
import { planLine, planOrder, starterPicks, wantsNew } from "./sites/history/plan.js";
import { SITE_TASTE_PAISE } from "./sites/history/taste/profile.js";
import { SITE_DISCOVER_PAISE, nearWords, type Hit, type Page } from "./sites/history/taste/discover.js";
import { SiteDossiers } from "./sites/dossier/service.js";
import { SITE_FACTS_PAISE } from "./sites/dossier/facts.js";
import type { PayWay } from "./sites/dossier/types.js";
import { searchUrlOf } from "./sites/known.js";
import { SiteResearch } from "./sites/research/service.js";
import { SiteActs } from "./sites/act/service.js";
import { actKnown, actFinished } from "./sites/act/wire.js";
import { WayKeep } from "./sites/act/ways.js";
import { PictureReader } from "./sites/act/picture.js";
import { SITE_ACT_SCHEME, sealTask } from "./sites/act/token.js";
import { RunKeep } from "./sites/act/keep.js";
import { SITE_CANDIDATES_PAISE } from "./sites/research/candidates.js";
import { SITE_VERDICT_PAISE } from "./sites/research/reviews.js";
import { search as webSearch, searchEnvFromConfig } from "./web/search/engine.js";
import { readPage } from "./web/reader.js";
import { photosFromConfig } from "./discover/photos.js";
import type { BotSites, RecipePort } from "./bots/ports.js";
import { registerBotsKeybotRoutes } from "./routes/bots/botsKeybot.js";
import { registerBotsCodeRoutes } from "./routes/bots/botsCode.js";
import { registerXodeFlowRoutes } from "./routes/bots/botsXode.js";
import { registerBotsFirstRunRoutes } from "./routes/bots/botsFirstRun.js";
import { createAppleSignIn } from "./auth/appleSignIn.js";
import { registerBotsPushAskRoutes } from "./routes/bots/botsPushAsk.js";
import { registerNotifyReplyRoutes } from "./routes/bots/botsNotifyReply.js";
import { botSaidPush, setBotSaidHook } from "./bots/notifyReply.js";
import { registerRoutineRoutes } from "./routes/bots/routines.js";
import { registerAskDecideRoutes } from "./routes/ask/askDecide.js";
import { registerTalkRoutes } from "./routes/ask/talk.js";
import { registerContextRoutes } from "./routes/ask/context.js";
import { createPersonContext } from "./context/index.js";
import { registerEverydayRoutes } from "./routes/bots/everyday.js";
import { registerDiscoverRoutes } from "./routes/bots/discover.js";
import { discover } from "./discover/server.js";
import { everyday } from "./everyday/index.js";
import { createRoutines, routineStore, startRoutines } from "./routines/index.js";
import { installAiConsent, registerAiConsentRoutes } from "./privacy/aiConsent.js";
import { installAiFetchGuard } from "./privacy/aiGate.js";
import { openAiModeration, setModeration } from "./botsBots/filter.js";
import { startOpsAlerts } from "./ops/alerts.js";
import { SitePages } from "./sites/open.js";
import { lookStore } from "./bots/blueprint/looks.js";
import { eventStore as routineEvents } from "./shell/events.js";
import { registerBotLooksRoutes } from "./routes/bots/botLooks.js";
import { registerNativeLooksRoutes } from "./routes/app/nativeLooks.js";
import { registerOracleRoutes } from "./routes/bots/oracle.js";
import { setOracleSpaces } from "./oracle/people.js";
import { registerMailRoutes } from "./routes/bots/mail.js";
import { registerMeetRoutes } from "./routes/bots/meet.js";
import { joinCall } from "./meet/now.js";
import { registerRoomsRoutes } from "./routes/bots/rooms.js";
import { roomService } from "./rooms/service.js";
import { registerLingoRoutes } from "./routes/bots/lingo.js";
import { registerCinemaEditRoutes } from "./routes/bots/cinemaEdit.js";
import { registerCinemaRecipeRoutes } from "./routes/bots/cinemaRecipes.js";
import { registerCinemaRoutes } from "./routes/bots/cinema.js";
import { createWatchCheck, startWatchLearning } from "./cinema/watch/index.js";
import { createDubService } from "./cinema/dub/index.js";
import { createEditService } from "./cinema/edit/index.js";
import { filmsOn } from "./cinema/films.js";
import { createTalkMakes, type TalkMakes } from "./cinema/make.js";
import { createRecipes, recipePort } from "./cinema/recipes/index.js";
import { editOn } from "./cinema/switches.js";
import { createSubtitleService } from "./cinema/subs/index.js";
import { buildCinemaService } from "./cinema/index.js";
import { buildSceneService } from "./cinema/scene/service.js";
import { cinemaOn } from "./bots/builtin.js";
import { meetService } from "./meet/service.js";
import { meetStore } from "./meet/store.js";
import { spacePeople } from "./meet/people.js";
import { botsAreaParts, type BotsAreaParts } from "./botsBots/index.js";
import { Blocks } from "./botsBots/blocks.js";
import { googleEvents, startAutoJoin } from "./meet/calendar.js";
import { GoogleSession } from "./connectors/google/oauth.js";
import { registerBlipRoutes } from "./routes/bots/blipCatalog.js";
import { registerSurfaceRoutes } from "./routes/surfaces.js";
import { registerLaunchRoutes } from "./routes/app/launchMotion.js";
import { registerProblemRoutes } from "./routes/app/problem.js";
import { registerBotSoundsRoutes } from "./routes/bots/botSounds.js";
import { jobsHandoffFromConfig } from "./code/jobs/handoff/index.js";
import { sessionOffers } from "./code/live/offers.js";
import { jobStore } from "./code/jobs/store.js";
import { createAgent } from "./code/agent/index.js";
import { createPrCare, startCareSweep, type PrCare } from "./code/prcare/index.js";
import type { WebhookHooks } from "./code/webhook.js";
import { createGithubActions, createJobs, projectDepsOf } from "./code/jobs/index.js";
import { registerCustomConnectorRoutes } from "./routes/connectors/connectorsCustom.js";
import { registerOAuthClientMetadataRoute } from "./routes/connectors/oauthClientMetadata.js";
import { startDirectorySync } from "./connectors/registry.js";
import { registerAssistantRoutes } from "./routes/ask/assistant.js";
import { RunLedger, runStore, startRunSweeper } from "./runs/index.js";
import { registerDemoRoutes } from "./routes/site/demo.js";
import { initControl, registerControlRoutes } from "./control/index.js";
// Abuse and fraud prevention (src/trust, docs/trust.md): the kind of network a request comes from, the counts, and what
// Apple and Google answer about the app. Everything here is dark until TRUST / TRUST_ATTEST are moved off "off".
import { heldFreeUse as trustHeldFreeUse, slowedDown as trustSlowedDown, trustMode } from "./trust/actions.js";
import { startListRefresher } from "./trust/lists.js";
import { startTrustSweeper } from "./trust/sweeper.js";
import { TRUST_DEFAULTS } from "./trust/defaults.js";
import { registerTrustRoutes } from "./routes/trust/trust.js";
import { registerAdminTrustRoutes } from "./routes/admin/trust.js";
import { registerAdminSitesRoutes } from "./routes/admin/sites.js";
import { installSlowCheck } from "./guard/limiter.js";
import { startInsights } from "./insights/publish.js";
import { installHoldCheck } from "./you/usage.js";
import { initPush, notifyApproval, notifyBot, notifyCodeJob, pushEngine, registerPushRoutes } from "./push/index.js";
import { registerPushTokenRoutes, SupabasePushTokens } from "./push/tokens.js";
import { registerReviewCodeRoute } from "./routes/account/reviewCode.js";
import { registerDeviceLinkRoutes } from "./routes/account/deviceLink.js";
import { registerDeviceRoutes } from "./routes/account/devices.js";
import { registerServerRoutes } from "./routes/servers/servers.js";
import { SERVERS_ID, setServerHooks } from "./servers/service.js";
import { getConfig } from "./config.js";
import { bookService } from "./book/index.js";
import { resolveUser, supabase } from "./auth/supabase.js";
import { enforceQuota, recordUsage } from "./usage/metering.js";
import { captureException, fastifyLoggerOptions, initSentry } from "./observability.js";
import { getProfile } from "./profile/store.js";
import { isValidTtsVoice } from "./experience/ttsVoices.js";
import { cleanNickname } from "./experience/assistantName.js";
import { bumpCacheVersion } from "./experience/cacheVersion.js";
import { setMediaRegistryAccessor } from "./experience/mediaRegistry.js";
import type { Personality } from "../../shared/types/api.js";
import { planStream } from "./agent/llm.js";
import { registerHealthRoutes } from "./routes/site/health.js";
import { registerPolicyPageRoutes } from "./routes/site/policyPages.js";
import { registerDevicePageRoutes } from "./routes/site/devicePage.js";
import { registerBillingRoutes } from "./routes/billing/billing.js";
import { registerSitePageRoutes } from "./routes/site/sitePages.js";
import { registerWellKnownRoutes } from "./routes/site/wellKnown.js";
import { registerTranscribeRoutes } from "./routes/writing/transcribe.js";
import { registerRefineRoutes } from "./routes/writing/refine.js";
import { registerTrainRoutes } from "./routes/writing/train.js";
import { registerVocabularyRoutes } from "./routes/writing/vocabulary.js";
import { registerDraftRoutes } from "./routes/writing/draft.js";
import { registerEditRoutes } from "./routes/writing/edit.js";
import { registerAskRoutes } from "./routes/ask/ask.js";
import { registerAgentRoutes } from "./routes/ask/agent.js";
import { webLookupFor } from "./agent/webLookup.js";
import { registerSpeakRoutes } from "./routes/writing/speak.js";
import { makeAskVoice, registerAskVoiceRoutes } from "./routes/ask/voice.js";
import { registerRelaySurfaces, relay } from "./agent/relay.js";
import { createErrands, startErrands } from "./errands/index.js";
import { createMakers } from "./errands/makers.js";
import { registerComputerTaskRoutes } from "./routes/bots/computerTasks.js";
import { registerErrandRoutes } from "./routes/bots/errands.js";
import { OWN_BY as TALK_BY } from "./routes/bots/botsTalk.js";
import { onAiConsentOff } from "./botsBots/planCallSeam.js";
import { registerComputerTaskSurface, useComputerSay } from "./computer/index.js";
import { registerPersonalityRoutes } from "./routes/account/personality.js";
import { registerAppScreenRoutes } from "./routes/app/appScreens.js";
import { registerProfileRoutes } from "./routes/account/profile.js";
import { registerAccountRoutes } from "./routes/account/account.js";
import { registerKeyboardRoutes } from "./routes/app/keyboard.js";
import { registerHistoryRoutes } from "./routes/account/history.js";
import { effectiveLanguage } from "./profile/language.js";
import { registerErrorHandling } from "./http/errors.js";
import { registerRequestHooks } from "./http/hooks.js";
import { registerDeviceScope } from "./http/deviceScope.js";
import { registerPlugins, slowAwareMax } from "./http/plugins.js";
import { registerStaticFileRoutes } from "./routes/app/staticFiles.js";

/**
 * Build (but do NOT listen on) a fully-configured Fastify instance.
 *
 * Extracted so tests can `app.inject()` in-process without binding a port and
 * so the boot block below stays a single top-level try/catch.
 */
export async function buildApp(): Promise<FastifyInstance> {
const cfg = getConfig();

// Sentry — opt-in via SENTRY_DSN. Awaited so error hooks are registered
// before Fastify starts accepting traffic.
await initSentry();

const app = Fastify({
  // Redact Authorization/api-key headers out of every log line + trim the
  // request serializer so large multipart bodies never enter the log. See
  // observability.fastifyLoggerOptions() for the redaction list.
  logger: fastifyLoggerOptions(),
  // 1 MB ceiling for JSON/urlencoded bodies. Text endpoints cap at
  // MAX_TEXT_LENGTH (10k chars ≈ 40 KB), so 1 MB is very generous while
  // preventing a 50 MB JSON body from being parsed into memory. Audio uploads
  // do NOT use this limit — @fastify/multipart streams them under its own
  // `limits.fileSize` (50 MB) below.
  bodyLimit: 1 * 1024 * 1024,
  // Trust the ADDRESSES the reverse proxy in front of us comes from, not a hop
  // count (TRUST_PROXY_CIDRS; docs/trust.md 8.3 fix 3). A hop count stopped the
  // old `true`, where Fastify took the left-most client-supplied X-Forwarded-For
  // entry as req.ip and anyone could mint fresh rate-limit buckets — but a count
  // still believes whoever is one hop away, so if the backend's port were ever
  // exposed (FLOW_BIND=0.0.0.0) a direct caller could spoof the header again.
  // The default list is the compose network's own subnets, which covers both
  // proxy paths: the bundled Caddy (a container on that network) and a host
  // nginx (its calls to 127.0.0.1:8770 arrive from that network's gateway).
  // Another proxy or load balancer in front means adding its range here.
  trustProxy: cfg.TRUST_PROXY_CIDRS,
});
registerErrorHandling(app);
registerRequestHooks(app);
// A terminal's own sign-in (Xode in the terminal, auth/deviceTokens.ts) reaches Xode's routes only: 403 device_scope elsewhere.
registerDeviceScope(app);
await registerPlugins(app, { cfg });

// --- Media store -----------------------------------------------------------
// Serves /media/* as static files from MEDIA_DIR (mounted volume so uploads
// survive container recreation). Admin routes (/v1/media/*) handle upload +
// list + delete. The bootstrap response surfaces the registry as
// `bootstrap.media` so clients can resolve keys → URLs without a separate
// request. Registered AFTER rate-limit so admin endpoints can be throttled.
const MEDIA_DIR = process.env.MEDIA_DIR || "/data/media";
const MEDIA_PUBLIC_URL = process.env.MEDIA_PUBLIC_URL
  || `${process.env.PUBLIC_ORIGIN || "https://api.x0bot.com"}/media`;
await loadMediaRegistry(MEDIA_DIR);
// Let the SDUI catalog reach into the media registry (for e.g. surfacing
// the "mic.animation" media URL into the keyboard config's flags). Avoids a
// circular import between routes/app/media.ts and the screens (experience/mediaRegistry.ts).
setMediaRegistryAccessor(getMediaRegistry);
await app.register(fastifyStatic, {
  root: MEDIA_DIR,
  prefix: "/media/",
  decorateReply: false,
  cacheControl: true,
  maxAge: "365d",   // media files are content-addressed by SHA256; safe to cache aggressively
  immutable: true,
});
registerMediaRoutes(app, {
  mediaDir: MEDIA_DIR,
  publicUrlPrefix: MEDIA_PUBLIC_URL,
  // The rate-limit plugin is registered global:false, so the media admin
  // routes only get throttled if they opt in per-route. Hand the same
  // per-IP cap the app routes use (AUTHED_RL) down so they actually apply it.
  rateLimit: { max: cfg.RATE_LIMIT_MAX, timeWindow: cfg.RATE_LIMIT_WINDOW_MS },
});

// --- Desktop-app downloads ---------------------------------------------------
// Installer binaries under DOWNLOADS_DIR are served at /downloads/* with
// STABLE filenames (Tailzu-Setup.exe / Tailzu.dmg / Tailzu.AppImage), so the
// /download landing page's links never change — publishing a release is just
// replacing a file on the server. Short cache (files are replaced in place,
// unlike the sha-addressed /media files).
const DOWNLOADS_DIR = process.env.DOWNLOADS_DIR || "/data/downloads";
await registerStaticFileRoutes(app, { downloadsDir: DOWNLOADS_DIR });

await app.register(transcribeStream);
// Live updates (src/live, docs/bots-app.md "Live updates"): WS /v1/live carries "this changed" to every device a person has
// open, and every write the Bots app makes over HTTP says which topics it changed, after its response (live/writes.ts).
registerLiveRoutes(app);
installLiveWrites(app);

/** Refuse strings whose length exceeds the config-defined MAX_TEXT_LENGTH.
 *  Returns an error message when over-cap; null when ok. */
function tooLong(text: string | undefined): string | null {
  if (text == null) return null;
  if (text.length > cfg.MAX_TEXT_LENGTH) {
    return `text exceeds ${cfg.MAX_TEXT_LENGTH} chars (got ${text.length})`;
  }
  return null;
}

/**
 * Bound a personality the CLIENT sent, whether to save it (PUT /v1/personality)
 * or to use it for one request in place of the saved one (the `personality`
 * override on /v1/transcribe-clean, /v1/refine, /v1/draft). Either way its
 * text reaches the prompt, so it gets the same ceilings in both places — the
 * override used to skip them and carry up to the 1 MB body limit of unmetered
 * prompt. Normalises `languages` in place. Returns the refusal, or null.
 */
function personalityProblem(p: Personality | undefined): { status: 400 | 413; message: string } | null {
  if (p == null) return null;
  if (typeof p !== "object" || Array.isArray(p)) return { status: 400, message: "personality must be an object" };
  // Every selected language becomes an exemplar in the recognizer's prompt, so
  // an unbounded array is unbounded prompt. Twenty is far past any real answer.
  if (p.languages !== undefined) {
    if (!Array.isArray(p.languages)) return { status: 400, message: "languages must be an array" };
    p.languages = p.languages
      .filter((l): l is string => typeof l === "string")
      .map((l) => l.trim().toLowerCase().slice(0, 16))
      .filter(Boolean)
      .slice(0, 20);
  }
  // The read-aloud voice is forwarded to OpenAI verbatim, so only an id from
  // the curated set is ever let through. An invalid one is dropped in place
  // (like a bad language above) rather than rejected — a PUT that also changed
  // other fields still saves them, and the stored/default voice is kept — but
  // it is never stored, so arbitrary input can never reach the synthesis call.
  if (p.ttsVoice !== undefined && !isValidTtsVoice(p.ttsVoice)) {
    delete p.ttsVoice;
  }
  // Their name for the keyboard reaches every prompt, so it is a name and
  // nothing else: refused outright rather than dropped, so the Settings field
  // can say why. "" clears it.
  if (p.assistantName !== undefined) {
    const nick = cleanNickname(p.assistantName);
    if (nick === null) return { status: 400, message: "A name is letters, spaces, ' and -, up to 24 characters." };
    p.assistantName = nick;
  }
  const over = tooLong(p.tone) ?? tooLong(p.signature) ?? tooLong(p.customInstructions)
    ?? tooLong(p.vocabulary) ?? tooLong(p.snippets);
  return over ? { status: 413, message: over } : null;
}

// --- Pages and public endpoints ---------------------------------------------
registerHealthRoutes(app, { cfg });
registerPolicyPageRoutes(app, { cfg });
// x0bot.com/device: where `xode login` sends the person to approve the terminal.
registerDevicePageRoutes(app);
registerBillingRoutes(app, { cfg });
registerSitePageRoutes(app, { cfg });

// What search and answer engines read: the language pages, the questions, the
// sitemap and llms.txt. Served through the site's proxy, canonical at
// x0bot.com, built from seo/facts.ts like every other page's facts.
registerSeoRoutes(app);

// The landing page at /, its copy at /v1/site, and the live demo — a visitor's
// own voice written clean, no account. See routes/site/demo.ts for why the demo is
// off by default and how it is bounded when on.
registerDemoRoutes(app, {
  downloadsDir: DOWNLOADS_DIR,
  siteDir: cfg.SITE_DIR,
});
registerWellKnownRoutes(app);

// The tier every signed-in app route opts into. `max` is the slow-aware FUNCTION (http/plugins.ts slowAwareMax), not a
// plain number: @fastify/rate-limit merges a route's options over the plugin's, so a number here would win over the
// plugin's own function and an account abuse prevention has slowed down would quietly keep the full ceiling. The library
// takes a number or a function; the route modules' own `rateLimit` types say `number`, which is all the cast is for.
const AUTHED_RL = {
  rateLimit: { max: slowAwareMax(cfg.RATE_LIMIT_MAX) as unknown as number, timeWindow: cfg.RATE_LIMIT_WINDOW_MS },
};

// --- The control plane ------------------------------------------------------
// Live rules over every payload the server sends — see src/control. The
// console is GET /admin; the rules live on the tulmi_control volume.
initControl({ dir: process.env.CONTROL_DIR || "/data/control" });
registerControlRoutes(app, { bumpCache: bumpCacheVersion, rateLimit: AUTHED_RL });

// --- Abuse and fraud prevention (src/trust, docs/trust.md) -----------------
// Registered after the control plane, because its weights, thresholds and
// action switches are that plane's "trust" surface. Three things happen here:
// the two places that already decide how fast and how much a person may use
// are told how to ask whether an account is slowed or held (installed, so
// neither file has to import any of this); the 30-day sweeper starts; and the
// public network lists are loaded from their volume and refreshed daily.
// With TRUST=off nothing is collected, scored or acted on, and the two checks
// below always answer no — which is how this deploys.
installSlowCheck(trustSlowedDown);
installHoldCheck(trustHeldFreeUse);
registerTrustRoutes(app, { rateLimit: AUTHED_RL });
registerAdminTrustRoutes(app, { rateLimit: AUTHED_RL });
// The sweeper runs WHATEVER THE MODE IS, because it only ever deletes: the shadow period's rows, and anything the kill
// switch leaves behind, still have to go at 30 days as the policy says. Only the list downloads are behind the mode.
const stopTrustSweep = startTrustSweeper({ log: app.log });
app.addHook("onClose", async () => { stopTrustSweep(); });
if (trustMode() !== "off") {
  const stopLists = startListRefresher({
    dir: cfg.TRUST_LISTS_DIR,
    urls: TRUST_DEFAULTS.lists,
    log: app.log,
    everyMs: TRUST_DEFAULTS.lists.refreshHours * 3600_000,
  });
  app.addHook("onClose", async () => { stopLists(); });
}
// Smart notifications: the engine is built here (routes need it), started in
// main() once the server listens.
if (cfg.PUSH_ENGINE) initPush({ accessToken: cfg.EXPO_ACCESS_TOKEN });
registerPushRoutes(app, { rateLimit: AUTHED_RL });
// The desktop's note-taker: a hotkey, the room's audio, notes kept in the app.
registerNotesRoutes(app, { rateLimit: AUTHED_RL, effectiveLanguage });
registerNotesSlackRoutes(app, { rateLimit: AUTHED_RL });
const stopSlack = startSlackByItself();
app.addHook("onClose", async () => { stopSlack(); });
// Connected apps: Ask acting in the person's own apps through MCP. Off unless
// CONNECTORS is true; the routes then say so and the agent's planner is untouched.
const connectors: Connectors | null = cfg.CONNECTORS
  ? createConnectors({
      notify: async (userId, task, a) => notifyApproval(
        userId, task.id, (await connectors?.hub.resolve(userId, a.connector).catch(() => undefined))?.name ?? "an app",
      ),
    })
  : null;
if (connectors) app.addHook("onClose", async () => { await connectors.hub.close(); });
// More apps: the MCP Registry's remote servers, copied in every 12 hours, only
// while people may add apps by link (connectors/registry.ts). Never in a
// request's way; a failed run waits for the next one. The first run waits a
// minute, so a server that is only starting and stopping (a test) never crawls.
if (connectors?.custom.enabled) {
  const stop = startDirectorySync({ store: connectors.directory, log: app.log });
  app.addHook("onClose", async () => { stop(); });
}
// The run ledger (src/runs): every Ask run on the desktop and the phone,
// written down after its answer has gone, and its receipt. The sweep closes
// runs nobody will finish and lets go of people's words when their time is
// up; it never runs in a request's way.
const ledger = new RunLedger({ log: app.log });
const stopRuns = startRunSweeper({ store: runStore(), log: app.log });
app.addHook("onClose", async () => { stopRuns(); });
registerConnectorRoutes(app, { rateLimit: AUTHED_RL, connectors });
// The person's own servers (src/servers, SERVERS): looked at and, asked each time, changed. An ask waiting for one goes on once it is there.
setServerHooks({ onFirst: (userId) => needMet(userId, { kind: "app", ref: SERVERS_ID }), onChange: (userId) => live.publish([userId], TOPIC.you) });
registerServerRoutes(app, { rateLimit: AUTHED_RL });
// Xode's GitHub side: connect an install, pick a repo, start a work
// branch (src/code). Off unless CODE_GITHUB is true; the routes then answer
// 404 code_off, and with the GitHub App not set up, 503 not_configured.
// With CODE_JOBS_MODE=cloudflare the jobs (the agent loop, the project brain's builds) run on the Worker in jobs/: this server hands
// them over (signed calls, docs/cloudflare-jobs.md) and starts no orchestrator and no ticker. "local" (the default) is as it always was.
const jobsHandoff = jobsHandoffFromConfig(cfg, app.log);
const code = cfg.CODE_GITHUB ? createCode(jobsHandoff ? { brain: cfg.CODE_PROJECT_BRAIN ? { remote: jobsHandoff } : false } : {}) : null;
// PR care (src/code/prcare) is made after the jobs and the agent it uses; the webhook reads its hooks on each delivery, so they are filled in below.
const careHooks: WebhookHooks = {};
let care: PrCare | null = null;
// Talk picking up an ask once GitHub is connected (botsBots/talkResume.ts): made below, with the front door and Talk's chat.
let talkResumer: TalkResume | null = null;
registerCodeRoutes(app, { rateLimit: AUTHED_RL, code, hooks: careHooks, resume: () => talkResumer });
// The project brain (code/project): its lines go to the server's log, and its push timers stop with the server.
if (code?.brain) {
  code.brain.useLog(app.log);
  app.addHook("onClose", async () => { code.brain!.dispose(); });
}
// Xode's jobs and the environment router (src/code/jobs, docs/code-router.md): where each step that
// needs a computer runs (the person's PC, then GitHub's free minutes, then paid compute by their own rule), the
// runner protocol the desktop app will speak, and a ticker (every 15 s, started when the server is ready and
// stopped when it closes) that takes back leases that ran out and looks at the steps out on GitHub.
// GitHub's free computers are a real provider (code/jobs/githubActions.ts) whenever the App or the sign-in is
// set up: a step is a throwaway tailzu-run/ branch in the person's own repo, and its result comes back to
// POST /v1/code/runner/gh-result with GitHub's identity token. Whether a project can use it (the App's
// Workflows and Actions permissions, or the sign-in's `workflow` scope) and whether the person has it switched
// on (github_enabled) is decided per project and person when a step is placed. Paid compute has no provider
// yet. The person is told through the push engine.
// With the live session on (jobs on Cloudflare), this server's own router counts the month's Actions minutes too and can hand a runner the way
// into a job's room, so a step it places (a waiting job looked at again when a heartbeat arrives) is the same as one the Worker places.
const liveSession = !!(jobsHandoff?.configured && cfg.CODE_LIVE_SESSION);
const offerSession = liveSession ? sessionOffers({ secret: cfg.CODE_JOBS_SECRET!, jobsUrl: cfg.CODE_JOBS_URL!, idleSec: cfg.CODE_SESSION_IDLE_SEC }) : undefined;
const githubActions = code ? createGithubActions({ code, log: app.log, ...(offerSession ? { offerSession } : {}) }) : null;
// A job's news goes to the person (the push engine) and to PR care, which writes the end of a job it started on the pull request.
// Work Xode does as a part of a bigger job (src/errands) is that job's to tell, once: the phone is not told of it by both. Set where the jobs are made.
let partOfJob: ((userId: string, jobId: string) => Promise<boolean>) | null = null;
const notifyJob: typeof notifyCodeJob = async (userId, kind, data) => {
  liveJob(userId, data.jobId);
  if (!(data.jobId && await partOfJob?.(userId, data.jobId).catch(() => false))) await notifyCodeJob(userId, kind, data);
  care?.onJobEvent(userId, kind, data);
};
const codeJobs = code ? createJobs({ code, github: githubActions, notify: notifyJob, log: app.log, ...(liveSession ? { actions: true, ...(offerSession ? { offerSession } : {}) } : {}) }) : null;
// The agent loop (src/code/agent, docs/code-agent.md): the worker that drives a job made through POST /v1/code/jobs
// from the person's words to a pull request, claiming each job in the database so that no two servers run one, at
// most CODE_AGENT_CONCURRENCY at a time, checkpointing after every step so a restart carries on without redoing an
// edit or a commit. It needs the project brain (CODE_PROJECT_BRAIN) as well; without it jobs are left to whatever
// drives the router, as before. The ticker above hands back the claims of servers that went quiet.
// `kit` is what the project already LOOKS like (artifacts/kit.ts): read with no model from a dozen files, cached against the brain's head, and shown
// to a job on files people see so it builds to the project's own tokens and components instead of discovering them or inventing a look.
const codeAgent = code && codeJobs ? createAgent({ code, jobs: codeJobs, notify: notifyJob, log: app.log, kit: artifactStore(), ...(jobsHandoff ? { remote: jobsHandoff } : {}) }) : null;
// PR care (src/code/prcare, docs/pr-care.md): looks after the pull requests Tailzu opened (and ones the person hands over) after they are open: red CI, a reviewer's
// ask, a conflict with the default branch. GitHub's events reach it through the webhook; it needs the App subscribed to them (docs/github-app.md). It makes jobs on
// the agent above, so it exists only where that does.
if (code && codeJobs && codeAgent) {
  care = createPrCare({ code, jobs: codeJobs, agent: codeAgent, notify: notifyJob, log: app.log });
  if (care) {
    const c = care;
    careHooks.care = (event, payload) => c.onEvent(event, payload);
    careHooks.pushed = (project) => c.baseMoved(project);
    const stopCare = startCareSweep(c, { log: app.log });
    app.addHook("onClose", async () => { stopCare(); await c.idle(); });
  }
}
// Scheduled code work (src/code/schedule, docs/code-schedule.md): a project's own standing job, started by the clock instead of by a
// person asking. Off unless CODE_SCHEDULES is true (the routes then answer 404 schedules_off, and nothing ticks).
const codeSchedules = code && codeJobs && cfg.CODE_SCHEDULES
  ? new CodeSchedules(scheduleDeps({
    rateLimit: AUTHED_RL, code, jobs: codeJobs, agent: codeAgent, log: app.log,
    store: codeScheduleStore(),
  }))
  : null;
if (codeSchedules) {
  const stopSchedules = startCodeSchedules(codeSchedules, app.log);
  onClock((userId, tz) => { void codeSchedules.clockMoved(userId, tz).catch(() => undefined); });
  app.addHook("onClose", async () => { stopSchedules(); });
}
registerCodeScheduleRoutes(app, { rateLimit: AUTHED_RL, code, jobs: codeJobs, agent: codeAgent, schedules: codeSchedules, log: app.log });
registerCodeJobRoutes(app, {
  rateLimit: AUTHED_RL, code, jobs: codeJobs, githubActions, agent: codeAgent, care,
  // The live session's passes (docs/cloudflare-jobs.md section 10): only when the jobs run on the Worker, and it can be reached.
  ...(jobsHandoff?.configured && cfg.CODE_LIVE_SESSION ? { live: { jobsUrl: cfg.CODE_JOBS_URL!, secret: cfg.CODE_JOBS_SECRET! } } : {}),
  // On the Worker the ticker is the Cron Trigger: this server starts none.
  ...(jobsHandoff ? { tickEveryMs: null, onStepResult: (jobId: string) => { void jobsHandoff.wake(jobId, "runner"); } } : {}),
});
// Artifacts (src/artifacts, docs/artifacts.md): live things a bot makes and the person sees and clicks in the app, run by the viewer in a
// sandbox with no network. Off unless ARTIFACTS is true (the routes then answer 404 artifacts_off). With Xode on, a project's
// artifacts look like the project and "build it" makes a job (the routes use `code`, the job router and the agent above).
const artifacts = createArtifacts({ log: app.log });
registerArtifactRoutes(app, { rateLimit: AUTHED_RL, artifacts, code, jobs: codeJobs, agent: codeAgent, viewer: liveViewerOf(cfg) });
// The front door (src/front, docs/front-door.md): one smart entry point for a message, POST /v1/ask with a `message` (the desktop's old ask,
// with a `question`, is the route below as it always was). Off unless FRONT_DOOR is true: those bodies are then answered 404 front_door_off.
// The overload guards (src/guard) are on the routes that spend money either way; GET /v1/admin/guard shows them.
// Media and files (src/media, docs/media.md): a PDF, an office file, a spreadsheet, a picture, a recording, a video or a zip is read once and a question about it is
// answered from the few chunks that matter. Off unless MEDIA_INGEST is true: the attachment registry then keeps its "coming soon" for those kinds and /v1/files answers
// 404 media_off. Bytes go to R2, text and chunks to migration 0036_media.sql's tables, office files and hard PDFs to the worker (media-worker/).
const media = createMedia({ log: app.log });
// The projects' code copies (code/project/copies.ts): one unused for a month goes, and past the disk cap the longest unused. Looked at every six hours.
if (code?.copies) {
  const sweepCopies = () => { void code.copies!.sweep().then((n) => { if (n) app.log.info({ removed: n }, "code copies swept"); }).catch(() => undefined); };
  setTimeout(sweepCopies, 60_000).unref();
  setInterval(sweepCopies, 6 * 3_600_000).unref();
}
// Sign in with Apple, ended when the account is (src/auth/appleSignIn.ts): null until the Sign in with Apple key is set.
const appleSignIn = createAppleSignIn(supabase());
if (media) startMediaSweep(media, { log: app.log });
registerFilesRoutes(app, { rateLimit: AUTHED_RL, media, artifacts, code });
const attachments = new AttachmentRegistry();
if (media) registerMedia(attachments, media);
const front = createFront({ artifacts, code, jobs: codeJobs, agent: codeAgent, log: app.log, attachments });
// The bots platform (src/bots, docs/bots.md): everything is a bot (Code, Keylessbord, Plan, Travel), and a person makes their own, each with its tools, knowledge, memory and an
// API endpoint for their own apps. Off unless BOTS is true: /v1/bots answers 404 bots_off and "Ask any bot" on POST /v1/ask does too. It runs on what is above: the connected
// apps (same permission tiers), the files, the artifact core, Xode's chat and the web; migration 0038 keeps the bots, their keys (hashed), commands and memory.
// The person's signed-in sites, for the bots (read only): built further down, with the sites themselves.
let botSites: BotSites | null = null;
// The picture engine is the cinema bot's, built further down: Talk and the bots' make_picture tool ask for it at each message.
let talkPictures: TalkPictures | null = null;
// Videos, songs and changes to what is in the talk (cinema/make.ts), built with it.
let talkMakes: TalkMakes | null = null;
// Their recipes, made again by name (cinema/recipes), built with it too.
let talkRecipes: RecipePort | null = null;
// THE BOOK (src/book): one service for the bots' tools, Talk's quick road and the You routes, so they share one store. Null while BOOK is off.
const theBook = getConfig().BOOK ? bookService() : null;
const bots = createBots({ ports: botPorts({ connectors, media, artifacts, code, book: theBook, sites: () => botSites, pictures: () => talkPictures, makes: () => talkMakes, recipes: () => talkRecipes,
  // "It", for a bot's make_media tool: what they sent, else the newest thing in their talk of this sitting.
  makeTarget: async (userId, sent) => makeTarget(sent.map((f) => ({ ...f, kind: "file", bytes: 0 })), sinceGap(await talkChat()?.recent(userId, TALK_SLUG, 6).catch(() => []) ?? [], Date.now())) }), ...(front ? { guard: front.guard } : {}) });
registerBotRoutes(app, { rateLimit: AUTHED_RL, bots });
// A fitness bot's days, on their own, away from the file that hosts POST .../ask (docs: perms §4.6).
registerBotHealthRoutes(app, { rateLimit: AUTHED_RL, bots });
// Routines (src/routines, docs/routines.md): a bot does something on a schedule, without being asked each time. On with the bots platform
// unless ROUTINES=false; every minute the ones that are due run as their owner, through the bot's own road. Migration 0062 keeps them.
// The chat a routine's answer is kept in, so a reply typed into its notification has its subject: the bots area's own (botsParts
// below, made after the routines are). A routine runs on a tick, long after this file has finished, so it is always there by then.
let routineChat: BotsAreaParts["chat"] = null;
const routines = createRoutines({
  store: routineStore(), bots, events: routineEvents(), publish: livePublish,
  notify: async (userId, msg) => { try { await pushEngine()?.notify(userId, msg); } catch { /* the answer is still on the routine */ } },
  // With NOTIFY_REPLY on for the owner, the answer is kept as a quiet bot turn and pushed as the bot's own `bot_ask`, with a Reply
  // box on it (src/bots/notifyReply.ts, docs/widgets.md §5): the routine is answered from the lock screen. Off: `routine_done`.
  // The turn carries the run's own confirm card and links, so the chat the push opens shows what the app would.
  note: async (userId, slug, text, extra) => { await routineChat?.note(userId, slug, text, { quiet: true, ...(extra ? { extra } : {}) }); },
  askPush: (userId, p, key) => notifyBot(userId, "bot_ask", p, key),
});
// A made bot's jobs run as routines (src/bots/blueprint/service.ts syncJobs).
bots?.useRoutines(routines);
if (routines) {
  const stopRoutines = startRoutines(routines, app.log);
  onClock((userId, tz) => { void routines.clockMoved(userId, tz).catch(() => undefined); });
  app.addHook("onClose", async () => { stopRoutines(); });
}
registerRoutineRoutes(app, { rateLimit: AUTHED_RL, routines, jobs: bots });
// The server watches its own disk, memory and CPU, and tells its owner before one runs out (src/ops/alerts.ts; OPS_ALERT_USER_ID).
{
  const owner = getConfig().OPS_ALERT_USER_ID;
  const tellOwner = async (m: { title: string; body: string; key: string }) => { if (owner) await pushEngine()?.notify(owner, { kind: "ops_alert", key: m.key, vars: { title: m.title, body: m.body } }); };
  // The desktop app's own breaks (docs/app-problems.md). Open, so held to a few a minute.
  registerProblemRoutes(app, { rateLimit: { rateLimit: { max: 10, timeWindow: 60_000 } }, ...(owner ? { alert: tellOwner } : {}) });
  if (owner) {
    const stopOps = startOpsAlerts({
      send: tellOwner,
      log: app.log,
    });
    app.addHook("onClose", async () => { stopOps(); });
  }
}
// Everyday tools (src/everyday, docs/everyday.md): flights, hotels, currency and weather for every bot that fits, free, no sign-in.
registerEverydayRoutes(app, { rateLimit: AUTHED_RL, everyday: everyday() });
// Places worth keeping (src/discover): the six images, the feed, one place, a place built from the web, and what
// somebody did. The same Discover Nomaz's tools use, so a tap and a tool call move one profile.
registerDiscoverRoutes(app, { rateLimit: AUTHED_RL, discover: discover() });
// The person's context (src/context, docs/context.md): who they are, who they message, their last asks and open work, for the one key's
// brain and Ask's first step. Off with CONTEXT=false; migration 0065 keeps it.
const personContext = createPersonContext({
  jobs: codeJobs, connectors, routines: routineStore(),
  // Read when a step asks, by when `you` (below) is made.
  usage: (userId, tz) => you.spending.usage(userId, tz !== undefined ? { tz } : {}),
  ...(connectors ? { apps: async (userId: string) => {
    const names = new Map([...connectors.hub.catalog, ...await connectors.hub.customApps(userId).catch(() => [])].map((d) => [d.id, d.name]));
    return (await connectors.store.listConnections(userId)).filter((x) => x.tokensEnc).map((x) => names.get(x.connectorId)).filter((n): n is string => !!n);
  } } : {}),
});
registerContextRoutes(app, { rateLimit: AUTHED_RL, context: personContext });
// The one key's brain (src/askDecide, docs/ask-decide.md): what the person meant, in any language.
registerAskDecideRoutes(app, { rateLimit: AUTHED_RL, bots, context: personContext });
// The voice chat (src/talk, docs/talk.md): one key anywhere, turn after turn; the answer streamed as NDJSON.
registerTalkRoutes(app, { rateLimit: AUTHED_RL, bots, context: personContext });
const botsAreaDeps = { rateLimit: AUTHED_RL, bots, code, jobs: codeJobs, connectors, media, artifacts, agent: codeAgent, routines };
registerBotsShellRoutes(app, botsAreaDeps);
const you = registerBotsYouRoutes(app, botsAreaDeps);
// The token log (usage/tokens.ts): every model call's tokens, for the Usage page's Tokens, by task and by request. Written in batches.
{
  const stopTokens = startTokenLog({ log: app.log });
  app.addHook("onClose", async () => { stopTokens(); });
}
// What the server tells the team about itself (src/insights, docs/insights.md): the map of its pipelines and models, and how every call
// to a model ended, counted. No person and no word in either. Off with INSIGHTS=false; nothing without Supabase; migration 0146 keeps them.
if (cfg.INSIGHTS) {
  const stopInsights = startInsights({ log: app.log });
  app.addHook("onClose", async () => { stopInsights(); });
}
// The bots area's parts, made once here so the meeting bot reads the same Spaces (who is whose admin) as its routes do.
const botsParts = botsAreaParts({ bots, connectors });
// A routine's answer goes into the same chat the app's own shows (above).
routineChat = botsParts.chat;
// A change asked in Talk before GitHub was connected is picked up by itself once it is (routes/code/code.ts calls it from GitHub's
// return page): run again through the front door as theirs, its answer kept in Talk's thread, pushed and reloaded.
// The same for every bot (botsBots/needs.ts): birth details for Chamen, someone added, mail set up, an app connected. The route
// that saves the thing calls needMet; the ask is asked again of the bot that answered it, drawn, with every app, as Talk asks.
if (botsParts.chat) {
  const frontDoor = front;
  talkResumer = talkResume({
    front: frontDoor, chat: botsParts.chat, publish: livePublish, log: app.log,
    plan: (userId) => planOf({ id: userId } as AuthedUser),
    askBot: async (userId, slug, said) => {
      if (!bots) throw new Error("bots off");
      const a = await bots.ask(userId, slug, { message: said, pickedBy: "rules", draw: true, everyApp: true, cards: true, ctx: { attachments: [], recent: [], mode: "text" } });
      return { text: a.text, bot: { slug: a.bot.slug, name: a.bot.name }, opens: a.opens, ...(a.show ? { show: a.show } : {}), ...(a.order ? { order: a.order } : {}), ...(a.routine ? { routine: a.routine } : {}), paise: a.paise };
    },
    used: (userId, paise) => {
      frontDoor?.guard.daily.add(userId, paise);
      you.spending.record(userId, "tailzu", paise);
    },
  });
  const resumer = talkResumer;
  // A job that waited for it goes on (src/errands); otherwise the ask that did.
  onNeedMet((userId, given) => {
    void (async () => { if (!(await errands?.given(userId, given).catch(() => false))) await resumer.met(userId, given); })().catch(() => undefined);
  });
}
// What came of a task sent from the phone to their computer is answered in Talk, where it was asked (src/computer). Its push is its own.
if (botsParts.chat) {
  const chat = botsParts.chat;
  useComputerSay(async (userId, text) => {
    await chat.note(userId, TALK_BY.slug, text, { quiet: true, extra: { by: TALK_BY } });
    livePublish(userId, [`bot:${TALK_BY.slug}`, "home", "activity"]);
  });
}
// JOBS X0 DOES BY ITSELF (src/errands, docs/errands.md): a message in Talk that is several things to do is planned, done in the background and
// told about once. Off unless ERRANDS is true (migration 0145). Every ten seconds the ones that are due go on, on whichever server takes them.
const makerProjects = code ? projectDepsOf(code) : null;
const errands = createErrands({
  // A job may need a thing made, and given to the one who makes the next (docs/errands.md section 8): each by its own maker, built further down.
  makers: createMakers({
    cinema: () => cinema, scenes: () => scenes, edits: () => editing, films: filmsOn, editing: editOn, artifacts: artifacts?.service ?? null, log: app.log,
    code: makerProjects && codeJobs && codeAgent ? { projects: makerProjects, jobs: codeJobs, agent: codeAgent } : null,
  }),
  orders: () => talkOrders, sites: () => botSites, acts: () => siteActs,
  bots, connectors, chat: botsParts.chat, by: TALK_BY, spending: you.spending, publish: livePublish, log: app.log,
  push: async (userId, msg) => { await pushEngine()?.notify(userId, msg as Parameters<NonNullable<ReturnType<typeof pushEngine>>["notify"]>[1]); },
});
if (errands) {
  partOfJob = (userId, jobId) => errands.making(userId, jobId);
  // Talk's own bot takes one on (bots/talkTools.ts errand); it begins once the turn that says so is kept (routes/bots/botsTalk.ts).
  bots?.useErrands((userId, i) => errands.take(userId, i));
  const stopErrands = startErrands(errands, app.log);
  const offConsent = onAiConsentOff((userId) => errands.stopAll(userId));
  app.addHook("onClose", async () => { stopErrands(); offConsent(); });
}
// `files`: a file attached to a bot's chat is read exactly as one attached to Ask is — the SAME reader, so there is
// one set of caps, one secret scan and one cache by SHA-256 (front/index.ts). Null while FRONT_DOOR is off, and then a
// chat message's files are simply ignored and its words asked as before.
// Talk's orders: a food site's history and the planner over it (src/sites/history), made in the sites block below.
let talkOrders: TalkOrders | null = null;
// What X0 does on a site on their phone (src/sites/act), made there too: a job's step may be one of these, and hears how it went.
let siteActs: SiteActs | null = null;
const botsArea = registerBotsBotsRoutes(app, botsAreaDeps, {
  parts: botsParts, ...(front ? { files: front } : {}), makes: () => talkMakes, orders: () => talkOrders,
  // The person's book (src/book), for its page; built on first use, and nothing while BOOK is off.
  book: () => theBook, errands: () => errands,
});
registerErrandRoutes(app, { rateLimit: AUTHED_RL, errands });
registerComputerTaskRoutes(app, { rateLimit: AUTHED_RL });
// Sharing a plan with friends and family (src/billing/planShare.ts, docs/plan-share.md): a plan is a month's allowance on one
// account, and sharing it means other accounts draw on that same allowance. Over the same Spaces the rest of the area reads (a
// plan can only be shared with someone you already share a space with) and the same meter the You tab shows. Every route answers
// 404 while PLAN_SHARE is off, which is the default.
registerPlanShareRoutes(app, botsAreaDeps, { spaces: botsParts.spaces, spending: you.spending });
// A BROWSER THAT BELONGS TO THE PERSON (src/sites, docs/sites.md): signed in once, read while something is actually
// happening, so "where is my order" works on a site with no API. Read only — nothing in there can press, type or spend.
// Every route answers 404 while CLOUD_BROWSER is off, which is the default, and with no local Chrome there is no visitor
// and the whole thing stays dark however the switches are set.
//
// Signing in happens on the person's PHONE now, in the app's own WebView, and the phone reads the pages and sends the
// words (docs/sites.md "Signed in on the phone"). That needs no browser here at all, so the routes stand whenever the
// switch is on. A local Chrome, where there is one, still serves the old in-app panel for a build that cannot draw a
// SiteView, and reads any login that was kept here rather than on a phone.
{
  if (cloudBrowserOn()) {
    const visit = getVisitor();
    const sites = new Sites({ ...(visit ? { visit, asThem: (userId, site, url) => sitePages.whole(userId, site, url) } : {}), read: { maxPaise: SITE_READ_PAISE } });
    // One page of such a site, opened as them, for the bots they made (sites/open.ts, docs/made-bots.md).
    const sitePages = new SitePages(visit ? { visit } : {});
    // What their orders on a food site say about them (src/sites/history, docs/site-portrait.md): learned from the site's own
    // orders page, read on their phone, and what Talk orders from.
    // Their taste is worked out from the orders (taste/profile.ts), and new places are found for it on the web and vouched for
    // by reviewers' own words (taste/discover.ts): the same search and reader the review reader uses (discover/server.ts).
    const sitePhotos = photosFromConfig();
    // The open web, searched and read: for new places (discover) and for what buyers wrote about a thing (research).
    const webFind = async (query: string, limit: number): Promise<Hit[]> => {
      const out = await webSearch(query, { limit, depth: "quick", env: searchEnvFromConfig() });
      return out.results.map((r) => ({ title: r.title, url: r.url, ...(typeof r.published === "number" ? { published: r.published } : {}) }));
    };
    const webRead = async (url: string, maxChars: number): Promise<Page | null> => {
      const page = await readPage(url, { maxChars, purpose: "user" }).catch(() => null);
      return page ? { url: page.finalUrl || page.url, text: page.text } : null;
    };
    // One watch over every site's pages, shared by the orders reader and the dossier: when a site changes a page, the reads
    // that follow notice it, keep up with it, or rest it (sites/changes.ts, docs/sites.md "When a site changes").
    const siteChanges = new ChangeWatch({ store: new ChangeStore(), log: (level, fields, msg) => app.log[level](fields, `sites: ${msg}`) });
    await siteChanges.load();
    registerAdminSitesRoutes(app, { rateLimit: AUTHED_RL }, siteChanges);
    const histories = new SiteHistories({
      changes: siteChanges,
      read: { maxPaise: SITE_ORDERS_PAISE },
      taste: { maxPaise: SITE_TASTE_PAISE },
      discover: {
        maxPaise: SITE_DISCOVER_PAISE,
        // A free photo of a dish found for them, with its credit (src/discover/photos.ts): Wikimedia Commons, as the
        // travel catalogue uses. Absent when COMMONS is off, and then a new find is drawn with its kind's mark.
        ...(sitePhotos ? {
          async photo(query: string) {
            const got = (await sitePhotos.find(`${query} food`, { want: 1 }).catch(() => []))[0];
            return got ? { url: got.tile ?? got.url, ...(got.credit ? { credit: got.credit } : {}) } : null;
          },
        } : {}),
        find: webFind,
        read: webRead,
      },
    });
    // What is known of them on each site (src/sites/dossier, docs/sites.md "Knowing the site"): where it delivers to, how
    // they can pay, what they saved and have in the cart, read on their phone from time to time. What is known of the sites
    // themselves (what each is for, where its search is) is read into memory before the server listens.
    const dossiers = new SiteDossiers({ changes: siteChanges, facts: { maxPaise: SITE_FACTS_PAISE } });
    await dossiers.load();
    // Where they are, for a site: what the site delivers to or they said, else the area their orders went to (taste/profile.ts).
    const nearFor = async (userId: string, site: string): Promise<string | undefined> => {
      const said = await dossiers.near(userId, site).catch(() => undefined);
      if (said) return said;
      const others = (await histories.histories(userId).catch(() => [])).map((h) => h.site).filter((s) => s !== site);
      for (const s of [site, ...others]) {
        const taste = (await historyStore().insight(userId, s).catch(() => ({ taste: undefined }))).taste;
        const words = taste ? nearWords(taste) : "";
        if (words) return words;
      }
      return undefined;
    };
    // Research before an order (src/sites/research): the site's own search read on the phone, what buyers wrote read on the
    // open web with the same search and reader as discover, and the best of a few picked for them.
    const research = new SiteResearch({
      searchUrl: searchUrlOf,
      histories: (userId) => histories.histories(userId),
      taste: async (userId, site) => (await historyStore().insight(userId, site)).taste,
      logins: (userId) => sites.logins(userId),
      near: nearFor,
      saveNear: (userId, site, near) => dossiers.saveNear(userId, site, near),
      candidates: { maxPaise: SITE_CANDIDATES_PAISE },
      reviews: { find: webFind, read: webRead, maxPaise: SITE_VERDICT_PAISE },
    });
    // A site's dossier and research go with its orders, when they are forgotten and when they sign out of it; neither failing fails the other.
    const siteWays = new WayKeep();
    const forgetLearned = async (userId: string, site: string): Promise<void> => {
      sitePages.forget(userId, site);
      await Promise.allSettled([dossiers.forget(userId, site), research.forget(userId, siteOf(site)), lookStore().forgetSite(userId, siteOf(site)), siteWays.forget(userId, siteOf(site))]);
    };
    // The ways to pay a site showed, as a bot says them.
    const PAY_WORDS: Readonly<Record<PayWay, string>> = {
      cod: "cash on delivery", upi: "UPI", card: "card", netbanking: "net banking", wallet: "wallet", emi: "EMI", giftcard: "gift card",
    };
    // What Talk's bot knows of them, and the one thing it may do: watch one more page (read only, bots/ports.ts BotSites).
    botSites = {
      logins: (userId) => sites.logins(userId),
      snapshot: async (userId) => ({
        logins: await sites.logins(userId), watches: await sites.list(userId),
        habits: (await histories.portraits(userId).catch(() => [])).flatMap(portraitLines).slice(0, 12),
      }),
      watch: async (userId, url, label) => { const w = await sites.watch(userId, url, label); return { id: w.id, site: w.site, label: w.label }; },
      // What Xobe answers "what did I order" from (bots/tools.ts site_orders, bots/run.ts reachOf).
      orders: async (userId, q) => (await histories.ordersFor(userId, q)).map((h) => ({
        site: h.site, name: catalogFor(h.site)?.name ?? h.site, count: h.total,
        lines: h.orders.map((o) => orderLine(o, true)),
        ...(h.readAt ? { readAt: h.readAt } : {}), ...(h.outcome ? { outcome: h.outcome } : {}),
      })),
      readNow: (userId, site) => sites.readOrdersNow(userId, site),
      open: (userId, site, url) => sitePages.open(userId, site, url),
      // What is known of them on each site, for the bot's lines about a site and its site_about tool (bots/run.ts, bots/tools.ts).
      about: async (userId) => (await dossiers.dossiers(userId)).map((d) => ({
        site: d.site, name: d.name, category: d.category,
        ...(d.deliversTo ? { deliversTo: d.deliversTo } : {}),
        ...(d.pays?.length ? { pays: d.pays.map((p) => PAY_WORDS[p]) } : {}),
        ...(d.saved?.length ? { saved: d.saved.slice(0, 5).map((x) => x.name) } : {}),
        ...(d.cart?.length ? { cart: d.cart.slice(0, 5).map((x) => x.name) } : {}),
        canSearch: d.canSearch, canOrder: kindOf(d.site).cart !== null,
        ...(d.readAt ? { readAt: d.readAt } : {}),
      })),
      act: (userId, o) => {
        const s = sealTask({ userId, ...o });
        return s.ok ? { url: `${SITE_ACT_SCHEME}${s.token}`, name: catalogFor(s.task.site)?.name ?? s.task.site } : { error: s.error };
      },
    };
    const hold = getHolder();
    const panels = hold ? new Panels({ hold }) : undefined;
    // A browser of its own: orders pages teach their order history as the clock reads them (sites/gate.ts serverBrowserOn, service.ts onOrdersPage).
    setServerBrowser(!!visit && !!panels);
    sites.onAccountChange(forgetLearned);
    onSignInFound((site) => void dossiers.keepSignIn(site));
    useSiteWalk(hold);
    sites.onOrdersPage((userId, site, page) => histories.serverRead(userId, site, page));
    registerSitesRoutes(app, botsAreaDeps, {
      sites, ...(panels ? { panels } : {}),
      // A site's name we do not know, looked up on Find (the search in Your sites, sites/find.ts webSites).
      webSearch: (q, opts) => webSearch(q, { ...opts, env: searchEnvFromConfig() }),
      histories, forget: forgetLearned, there: answers, learnSignIn: (site, url) => dossiers.learnSignIn(site, url),
    });
    // Their usual food order, for whoever turned their portrait on (src/portrait/outside.ts takes the food sites alone).
    usePortraitSources({ food: (userId) => histories.portraits(userId) });
    registerSiteHistoryRoutes(app, botsAreaDeps, { histories, watches: (userId) => sites.list(userId), forget: forgetLearned });
    registerSiteDossierRoutes(app, botsAreaDeps, { dossiers });
    registerSiteResearchRoutes(app, botsAreaDeps, { research });
    // X0 doing a thing on a site, on their phone, while they watch (src/sites/act, docs/site-act.md).
    siteActs = new SiteActs({
      known: actKnown({ logins: (u) => sites.logins(u), dossiers: (u) => dossiers.dossiers(u), orders: (u, site) => histories.ordersFor(u, { site, limit: 12 }), ways: (u, site) => siteWays.of(u, site) }),
      signedIn: (u, site) => sites.believedAgain(u, site), keep: new RunKeep(), pictures: new PictureReader(), learn: (u, site, way) => siteWays.learn(u, site, way),
      finished: actFinished({ chat: () => botsParts.chat, by: TALK_BY, publish: livePublish, noteDone: (u, site, c) => histories.noteDone(u, site, c), job: async (u, task) => (await errands?.reported(u, task)) ?? false }),
    });
    registerSiteActRoutes(app, botsAreaDeps, { acts: siteActs });
    talkOrders = {
      plan: async (userId, words, tz, o) => {
        // The order comes as it was understood (`ask`): no word of it is read again here.
        const { ask } = o;
        const logins = (await sites.logins(userId).catch(() => [])).filter((l) => !l.needsSignIn);
        const had = await histories.histories(userId);
        const ordered = had.some((h) => h.orders.some((x) => !x.cancelled));
        // A THING THEY NAMED, new to them or asked for at its best: researched on the site, on the phone, before any card.
        // Only a phone can read the site's search; anything else is answered as it was before research existed.
        if (o.phone && ask.want.length && !ask.usual && !ask.last && (!ordered || wantsNew(had, ask) || o.best)) {
          const row = await research.start(userId, ask, words, tz).catch(() => null);
          if (row) {
            const name = catalogFor(row.site)?.name ?? row.site;
            const want = row.brief.want;
            const line = row.state === "asking"
              ? `Which area should it come to? Tell me your area and city, and I'll find the best ${want} near you.`
              : `Finding the best ${want} on ${name} for you. I'm looking at what ${name} has, then at what people who bought it say.`;
            return { options: [], research: row.id, line, ...(row.state === "asking" ? { asking: true as const } : {}) };
          }
        }
        // No orders read yet: the site they are signed in to, opened for them, rather than the door's "I can't".
        // "A record with no orders in it" is nothing to plan from either (the read ran and found none): the same road.
        if (!ordered) {
          // A site held on this phone whose orders can be read: read them now, on the phone, and answer with the picks then.
          const readable = logins.find((l) => l.onPhone && historySite(l.site) && (!ask.site || ask.site === l.site) && (!ask.kind || kindOf(l.site).kind === ask.kind));
          // Only while that read is really due: one that ran and found nothing is not waited on again.
          if (readable && (await histories.due(userId, readable.site).catch(() => false))) {
            const name = catalogFor(readable.site)?.name ?? readable.site;
            return { options: [], wait: { site: readable.site, words }, line: `Let me look at what you order on ${name}.` };
          }
          // Nothing known of them: picks for the hour, never a question back (plan.ts starterPicks).
          const opened = starterPicks(logins.map((l) => l.site), ask, Date.now(), tz);
          return opened.length ? { options: opened, line: planLine(opened) } : null;
        }
        // Something they have never ordered: a live look on the web for it, read through their taste, held to seconds.
        const live = wantsNew(had, ask) ? await histories.discoverFor(userId, ask.want.join(" ")).catch(() => []) : [];
        const options = planOrder(had, ask, Date.now(), tz, live);
        return options.length ? { options, line: planLine(options) } : null;
      },
      shown: async (userId, researchId) => {
        const v = await research.get(userId, researchId).catch(() => null);
        return v?.state === "done" ? { want: v.want, options: v.options } : null;
      },
      // The area a research run asked for, said in words: kept for that site, and the run carries on reading.
      answer: async (userId, researchId, said) => {
        const view = await research.answer(userId, researchId, said).catch(() => null);
        if (!view) return null;
        const near = (await dossiers.near(userId, view.site).catch(() => undefined))
          ?? said.replace(/[^\p{L}\p{N} ,-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80).trim();
        return { line: `Got it. Finding the best ${view.want} near ${near}.`, research: view.id };
      },
    };
    // The clock only has something to do with a browser of its own: logins held on a phone are read by the phone.
    const stopSites = visit ? startSitesClock({ sites, log: app.log }) : () => {};
    app.addHook("onClose", async () => { stopSites(); await panels?.closeAll(); });
    if (!visit) app.log.info("sites: no local browser, so sign-in and reading happen on the phone only");
  }
}
registerBotsKeybotRoutes(app, botsAreaDeps);
registerBotsCodeRoutes(app, botsAreaDeps);
// The Xode flow (code/flow, routes/bots/botsXode.ts): read and hear the direction, agree a plan, approve it, judge each message against it.
registerXodeFlowRoutes(app, botsAreaDeps);
registerBotsFirstRunRoutes(app, botsAreaDeps);
registerBotsPushAskRoutes(app, botsAreaDeps);
// Replying to a bot from its notification (src/bots/notifyReply.ts, docs/widgets.md §5): the words typed into the push go into that
// bot's own chat and its answer comes back as another push. 404 while NOTIFY_REPLY is off, which is the default.
registerNotifyReplyRoutes(app, { rateLimit: AUTHED_RL, bots, chat: botsParts.chat, shared: botsArea.chatShared });
// A bot that said something into a chat on its own (botsBots/chat.ts note, without `quiet`) pings the person with a Reply box on it,
// so they answer from the lock screen. The hook itself is notifyReply.ts's own (botSaidPush), so it is the same thing under test.
// Nothing while NOTIFY_REPLY is off (botSaid checks the switch itself); nothing today either, since both of note()'s callers are
// quiet — the routines above send a `bot_ask` of their own instead.
setBotSaidHook(botSaidPush(bots, notifyBot));
app.addHook("onClose", async () => { setBotSaidHook(null); });
// The bots' looks and moments: the catalog the apps draw and play, and pushing a new one (experience/bots/looks.ts).
registerBotLooksRoutes(app, { rateLimit: AUTHED_RL });
// The native looks: the nlook catalog the widgets and the Live Activity draw, and the art and fonts they draw with
// (experience/native/*, docs/native-looks.md). Answers 404 while NATIVE_LOOKS is off, which is the default.
registerNativeLooksRoutes(app, { rateLimit: AUTHED_RL });
// Chamen's card: when and where a person was born, for Chamen to read their sky from (src/oracle, docs/oracle.md).
registerOracleRoutes(app, { rateLimit: AUTHED_RL, bots });
// Chamen's shared charts (oracle/people.ts): the spaces a person is in, and what they call someone in one of them.
setOracleSpaces({
  mine: (userId) => botsParts.spaces.mine(userId),
  nameOf: async (viewerId, userId) => {
    for (const sp of await botsParts.spaces.mine(viewerId)) {
      const m = (await botsParts.spaces.membersOf(sp.id)).find((x) => x.userId === userId);
      if (m) return m.name;
    }
    return "";
  },
});
// Who is whose space admin (meet/people.ts; nobody while Spaces is off), made once from the bots area's Spaces: the meeting bot and the mail
// bot read the same people.
const spacesPeople = spacePeople({ spaces: botsParts.spaces, blocks: new Blocks(Date.now, { log: app.log }) });
// The mail bot's pages: a business's mail on our mail server, passed to its worker inside the account of the business's owner, and the
// worker's signed notice that mail needs a person (src/mail, docs/mail.md). In a space, an admin reaches a member's businesses whole, and a
// member answers only the addresses its owner gave them (mail/access.ts).
registerMailRoutes(app, { rateLimit: AUTHED_RL, bots, people: spacesPeople });
// Babbl (src/lingo, docs/lingo.md): the language bot. The course a person is on, the session in front of them, and the answers, which are
// marked here and never in the app. Off unless LINGO is set; it needs no service of its own.
registerLingoRoutes(app, { rateLimit: AUTHED_RL, bots });

// The meeting bot (src/meet, docs/meet.md): a bot in a person's video calls through Recall.ai, Recall's two signed webhooks and the stage page
// its voice plays through. With a Google Calendar connected it joins their calendar's meetings by itself (the sweep, every five minutes).
const meetEvents = connectors ? googleEvents(new GoogleSession({ store: connectors.store, google: connectors.google })) : undefined;
registerMeetRoutes(app, {
  rateLimit: AUTHED_RL, bots,
  calendarConnected: async (userId) => {
    if (!connectors) return false;
    return (await connectors.store.listConnections(userId)).some((c) => c.connectorId === "google-calendar" && Boolean(c.tokensEnc));
  },
  // "Take notes" with one key (`POST /v1/meet/now`): the same calendar the sweep reads, asked for the meeting running NOW rather
  // than the ones coming. Without a calendar connected the route asks for the link instead, which is why this may be absent.
  ...(meetEvents ? { events: meetEvents } : {}),
});
// Talk's own bot goes into a call when asked (bots/talkTools.ts join_call): by its link, else the one on that same calendar.
bots?.useJoin(joinCall(meetEvents ? { events: meetEvents } : {}));
// In a space, its admin sees the meetings of the members who agreed to the line about the admin, is told when they take the bot to one,
// and may send it to theirs (meet/people.ts; nobody while Spaces is off).
// Calls whose notes were still being written when the last process stopped (a release, a restart) are finished by this one.
void meetService()?.resumeEnded().catch((err) => app.log.warn({ err: (err as Error)?.message }, "meet: unfinished notes not resumed"));
if (connectors && meetService()) {
  const stopAutoJoin = startAutoJoin({
    store: meetStore(),
    source: googleEvents(new GoogleSession({ store: connectors.store, google: connectors.google })),
    schedule: (u, ev) => meetService()!.schedule(u, ev),
    cancel: (u, id) => meetService()!.cancel(u, id),
  });
  app.addHook("onClose", async () => { stopAutoJoin(); });
}
// Calls (src/rooms, docs/rooms.md): our own video and audio rooms, carried by Cloudflare's Realtime SFU. The mail bot makes its calls
// under a business (routes/bots/mail.ts); the host's call, the link's way in and each seat's signalling are here. Every minute: seats gone
// quiet dropped (the SFU has no webhook, so presence is ours to hold), calls too long or over the day's minutes closed, rooms unused for a
// month ended, the lobby swept.
registerRoomsRoutes(app, { rateLimit: AUTHED_RL });
if (roomService()) {
  const roomTick = setInterval(() => { void roomService()!.tick().catch((err) => app.log.warn({ err: (err as Error)?.message }, "rooms: tick failed")); }, 60_000);
  roomTick.unref();
  app.addHook("onClose", async () => { clearInterval(roomTick); });
}
// The cinema bot (src/cinema, docs/cinema.md): films made shot by shot and pictures, every model through OpenRouter. Its tick moves each film
// on (the stills, the takes, the checks, the cut) every few seconds; only while it is switched on (CINEMA=true) and BOTS is on.
const cinema = bots && cinemaOn() ? buildCinemaService() : null;
// The same bot's 3D (src/cinema/scene, docs/cinema-3d.md): a scene built as data and rendered by Blender on this machine. It is built
// alongside the film half under the one CINEMA switch, because the 3D is a part of this bot and not a bot of its own. Whether this
// machine can actually render is a question it answers for itself (blender.ts ready): with no Blender here the doors still exist and
// say so, which is the honest answer and the one a build can show.
const scenes = cinema ? buildSceneService() : null;
// The watch check (src/cinema/watch, docs/watch-check.md): a short video read for where a viewer's attention goes. It reads the person's
// own upload, so it needs the media service; with no media worker it says it is not set up.
// It learns from the app too: creators say how their checked videos did, and once a day the engagement model is retrained from that.
const watching = cinema ? createWatchCheck(media, cinema) : null;
// Dubbing (src/cinema/dub, docs/dubbing.md): a person's video or recording in another language, in the voices of the people in it, with
// the mouths re-synced where they are seen speaking. It reads their own upload, so it needs the media service. A dub that was going
// when the server stopped carries on from its step a minute after it starts.
const dubbing = cinema ? createDubService(media, cinema) : null;
// Subtitles (src/cinema/subs, docs/subtitles.md): a person's recording or video subtitled in the language they want, timed to the words.
// Like dubbing it reads their own upload, and a job that was going when the server stopped carries on a minute after it starts.
const subtitling = cinema ? createSubtitleService(media, cinema) : null;
registerCinemaRoutes(app, { rateLimit: AUTHED_RL, bots, service: cinema, scenes, watch: watching?.check ?? null, dubs: dubbing, subs: subtitling });
// The edit desk (src/cinema/edit, docs/edit.md): any picture, film, video, sound or song changed as the person likes, every version kept;
// songs from words. An edit that was going when the server stopped carries on a minute after it starts.
const editing = cinema ? createEditService(media, cinema) : null;
registerCinemaEditRoutes(app, { rateLimit: AUTHED_RL, bots, edits: editing });
// Recipes (src/cinema/recipes, docs/recipes.md): something made, kept so it can be made again with a few things different.
const recipes = cinema ? createRecipes(media, cinema, editing) : null;
talkRecipes = recipes ? recipePort(recipes) : null;
registerCinemaRecipeRoutes(app, { rateLimit: AUTHED_RL, bots, recipes });
if (dubbing || subtitling || editing) {
  const resume = setTimeout(() => {
    if (dubbing) void dubbing.recover().catch((err) => app.log.warn({ err: (err as Error)?.message }, "cinema: the dub recovery failed"));
    if (editing) void editing.recover().catch((err) => app.log.warn({ err: (err as Error)?.message }, "cinema: the edit recovery failed"));
    if (subtitling) void subtitling.recover().catch((err) => app.log.warn({ err: (err as Error)?.message }, "cinema: the subtitle recovery failed"));
  }, 60_000);
  resume.unref?.();
}
if (watching) {
  void watching.check.recover().catch((err) => app.log.warn({ err: (err as Error)?.message }, "cinema: the watch check recovery failed"));
  const stopLearning = startWatchLearning(watching.learner, app.log);
  app.addHook("onClose", async () => { stopLearning(); });
}
if (cinema) {
  // TALK MAKES PICTURES (docs/talk-door.md section 3b): "make a poster…" asked in Talk is the cinema bot's picture, with the
  // photos the person attached as its references, read from their own files here (pictures only, four at most).
  talkPictures = {
    make: async (userId, o) => {
      const photos: Array<{ url: string; type: string }> = [];
      for (const id of o.photoIds.slice(0, 4)) {
        const item = media ? await media.store.get(userId, id, { light: true }).catch(() => null) : null;
        const bytes = item && item.mime.startsWith("image/") ? await media!.bytesOf(item).catch(() => null) : null;
        if (item && bytes) photos.push({ url: `data:${item.mime};base64,${bytes.toString("base64")}`, type: item.mime });
      }
      const p = await cinema.picture(userId, { words: o.words, photos });
      return { id: p.id, type: p.type, note: p.note ?? null };
    },
  };
  talkMakes = createTalkMakes(cinema, editing, { films: filmsOn, edits: editOn }, scenes);
  const stopCinema = cinema.start();
  app.addHook("onClose", async () => { stopCinema(); });
  // A 3D build whose server went away is taken up again from the last part it had finished, by whichever server sees first that it went quiet.
  if (scenes) {
    const look = (): void => { void scenes.sweep().catch((err) => app.log.warn({ err: (err as Error)?.message }, "cinema: the 3D sweep failed")); };
    look();
    const every = setInterval(look, 60_000);
    every.unref();
    app.addHook("onClose", async () => { clearInterval(every); });
  }
}
registerBotSoundsRoutes(app, { rateLimit: AUTHED_RL });
// Blip on the desktop: his moves and poses, and pushing new ones (experience/bots/blip.ts).
registerBlipRoutes(app, { rateLimit: AUTHED_RL });
// New things on the desktop's screen: their pages' requests (routes/surfaces.ts), as the signed-in user.
registerSurfaceRoutes(app, { rateLimit: AUTHED_RL });
// The phone's launch motion, and pushing a new one (experience/phone/launch.ts).
registerLaunchRoutes(app, { rateLimit: AUTHED_RL });
const frontRoutes = registerFrontRoutes(app, {
  rateLimit: AUTHED_RL, front, bots,
  // "Ask any bot": a bot shared into a space reads what the space shared, as data, as in its chat.
  ...(bots ? { sharedFor: botsArea.sharedFor } : {}),
  quota: (user) => enforceQuota(user),
  // The model's words are not the person's: recorded at zero words, like the old ask, so the call still shows in usage. What the front
  // door's own calls cost goes on the usage meter (a bot's answer is written down by the bots platform).
  used: (user, paise) => {
    you.spending.record(user.id, "tailzu", paise);
    return recordUsage({ user, source: "rest", audioSeconds: 0, words: 0, model: "front" });
  },
});
// The Worker's way back to the push engine (the push credentials stay here).
registerCodeInternalRoutes(app, { rateLimit: AUTHED_RL, secret: jobsHandoff ? cfg.CODE_JOBS_SECRET : null, store: jobStore(), notify: notifyJob });
// "Sign in with GitHub" tokens unused for 30 days are revoked at GitHub (code/oauth.ts), on a timer, even
// with the switch off: revoking only destroys. Never in a request's way.
if (code?.oauth) {
  const stopOAuth = startOAuthSweeper({ oauth: code.oauth, log: app.log });
  app.addHook("onClose", async () => { stopOAuth(); });
}
// Apps a person adds by link (CUSTOM_CONNECTORS): adding, removing, and their tools one by one.
registerCustomConnectorRoutes(app, { rateLimit: AUTHED_RL, connectors });
// The page an app's auth server reads to learn who Tailzu is (oauth.ts). Only
// worth serving while connected apps are on; built from the same config the
// sign-in sends, so the two cannot disagree.
if (connectors) {
  registerOAuthClientMetadataRoute(app, {
    clientMetadataUrl: connectors.signIn.clientMetadataUrl ?? "", redirectUrl: connectors.redirectUrl, rateLimit: AUTHED_RL,
  });
}
// UNAUTH_RL removed — every previously-unauth route was gated on
// per-user hashed tokens anyway, so AUTHED_RL is the right cap and
// avoids the 429-storm we saw on /v1/keyboard/config launch traffic.

// The fixed review pair. 404s unless BOTH REVIEW_EMAIL and REVIEW_CODE are set,
// so in ordinary operation this route does not exist. See routes/account/reviewCode.ts.
//
// ITS OWN LIMIT, far below the app's.
//
// The code has to be SIX DIGITS — the code screen strips non-digits and
// truncates to six, because it is the same screen every user types an emailed
// code into, and giving the reviewer a different one would prove nothing about
// the flow being reviewed. So the secret is one of a million, standing behind
// an address that every client is told.
//
// A million falls to the app's ordinary limiter in days. Eight attempts a
// quarter-hour turns it into years, which is longer than the pair is meant to
// exist: it is set for a submission and cleared when review passes. The
// reviewer needs one attempt, and two if they fumble.
registerReviewCodeRoute(app, {
  rateLimit: { max: 8, timeWindow: 15 * 60_000 },
});
// Signing in on a computer with the phone: the window's QR, approved on the phone (routes/account/deviceLink.ts, migration 0049).
// Off (link_off) without the service key, which mints the window's session. Its own limits, per address and per person.
registerDeviceLinkRoutes(app);
// Xode in the terminal: its own sign-in (whoami, sign out) and the person's list of them (migration 0066). Limits of their own.
registerDeviceRoutes(app);

// --- Writing: dictation, typing, the screen and the person's voice ----------
registerTranscribeRoutes(app, { rateLimit: AUTHED_RL, tooLong, personalityProblem });
registerRefineRoutes(app, { tooLong, personalityProblem, cfg, rateLimit: AUTHED_RL });
registerTrainRoutes(app, { rateLimit: AUTHED_RL, tooLong, cfg });
registerVocabularyRoutes(app, { rateLimit: AUTHED_RL });
registerDraftRoutes(app, { rateLimit: AUTHED_RL, tooLong, personalityProblem, cfg });
registerEditRoutes(app, { rateLimit: AUTHED_RL, tooLong, personalityProblem, cfg });
registerAskRoutes(app, { rateLimit: AUTHED_RL, cfg, frontRoutes, tooLong, personalityProblem });

// Ask's own limit, shared by the desktop's on-screen agent and the phone's Ask. Slow-aware, as AUTHED_RL is above.
const AGENT_RL = {
  rateLimit: { max: slowAwareMax(cfg.AGENT_RATE_LIMIT_MAX) as unknown as number, timeWindow: cfg.AGENT_RATE_LIMIT_WINDOW_MS },
};
registerAgentRoutes(app, { rateLimit: AGENT_RL, cfg, ledger, connectors, context: personContext, bots, sites: () => botSites, orders: () => talkOrders });

// --- The phone's Ask (REST): one command, no screen ------------------------
//
// The same planner and connected apps as /v1/agent, for Tailzu on the phone:
// one JSON answer ({ say, open?, taskId?, receipt }) instead of a stream,
// since there is no screen to act on step by step. See src/routes/ask/assistant.ts.
registerAssistantRoutes(app, {
  rateLimit: AGENT_RL,
  connectors,
  ledger,
  // As the desktop's Ask looks things up and knows them (routes/ask/agent.ts): a static bearer is nobody's, and gets no search.
  search: (user, tz) => {
    if (!cfg.AGENT_WEB_SEARCH || user.id.startsWith("static-")) return null;
    const look = webLookupFor(user.id);
    return (query) => look(query, countryFor(user.id, tz));
  },
  context: personContext,
  plan: (system, userMessage, signal, picture, log, think) => planStream(system, userMessage, {
    signal, picture, ...(think ? { think } : {}),
    log: (call) => {
      app.log.info({ ask: call }, "assistant ask model call");
      log?.(call);
    },
  }),
  profileLanguage: (user) => getProfile(user).then((p) => p?.language),
  quota: (user) => enforceQuota(user),
  record: (user, result) => recordUsage({ user, source: "agent", audioSeconds: 0, words: result.words, model: result.model ?? "rules" }),
});
registerSpeakRoutes(app, { rateLimit: AUTHED_RL, tooLong, cfg });
// Ask's own voice: feelings and the sounds people make, in a voice of the opposite gender (routes/ask/voice.ts). One voice and
// one daily allowance for both ways in: this route (an app that plays it itself), and the relay (an app that plays it through
// its surfaces: agent/relay.ts, which also carries lessons and commands to apps built before them).
const askSay = makeAskVoice({ cfg });
registerAskVoiceRoutes(app, { rateLimit: AUTHED_RL, cfg, say: askSay });
registerRelaySurfaces(relay(), (user, text, format) => askSay(user, text, format, (why) => app.log.warn({ askVoice: why }, "ask voice failed")));
// Asked on the phone, done on the computer (src/computer): the computer's card for it, a surface of the bundle.
registerComputerTaskSurface();
registerPersonalityRoutes(app, { rateLimit: AUTHED_RL, personalityProblem, tooLong });

// Register an Expo push token for the current user (every launch and every
// sign-in), and give it up on sign-out. A token belongs to the PHONE, so
// registering it takes it from any other account that held it — see
// src/push/tokens.ts. Best-effort from the client's side either way.
registerPushTokenRoutes(app, {
  resolveUser,
  tokens: () => {
    const sb = supabase();
    return sb ? new SupabasePushTokens(sb, (msg, err) => app.log.warn({ err }, msg)) : null;
  },
  rateLimit: AUTHED_RL,
});

// --- The server-driven app, the person's account and the keyboards ----------
registerAppScreenRoutes(app, { rateLimit: AUTHED_RL, cfg, connectors, bots, jobs: codeJobs });
registerProfileRoutes(app, { rateLimit: AUTHED_RL, appleSignIn });
// The AI permission: GET/PUT /v1/you/ai-consent (privacy/aiConsent.ts).
registerAiConsentRoutes(app, { rateLimit: AUTHED_RL });
registerAccountRoutes(app, { rateLimit: AUTHED_RL, code, appleSignIn, media, jobs: codeJobs, agent: codeAgent });
registerKeyboardRoutes(app, { rateLimit: AUTHED_RL, cfg });
registerHistoryRoutes(app, { rateLimit: AUTHED_RL });

  return app;
}

// --- Boot -------------------------------------------------------------------

// Only bind a port when this module is the process entry point. Tests import
// buildApp() directly and drive the server in-process via app.inject().
if (process.env.NODE_ENV !== "test") {
  const cfg = getConfig();

  // Last-resort guards. Detached rejections/exceptions (e.g. a floating auth
  // promise on a WebSocket, a background timer) would otherwise terminate the
  // process on Node ≥20's default `--unhandled-rejections=throw`, dropping every
  // connected user. Log + report instead of crashing on a single stray error.
  process.on("unhandledRejection", (reason) => {
    console.error("[unhandledRejection]", reason);
    try { captureException(reason); } catch { /* observability optional */ }
  });
  process.on("uncaughtException", (err) => {
    console.error("[uncaughtException]", err);
    try { captureException(err); } catch { /* observability optional */ }
  });

  // The AI permission (privacy/aiGate.ts): every call to an AI service asks whether its person agreed. Installed here, not in
  // buildApp.
  if (cfg.AI_CONSENT_GATE) { installAiConsent(); installAiFetchGuard(); }
  // What is posted in Spaces is screened (botsBots/filter.ts): the word list always, OpenAI's moderation model too where there is a key.
  if (cfg.OPENAI_API_KEY) setModeration(openAiModeration(cfg.OPENAI_API_KEY));

  try {
    const app = await buildApp();
    await app.listen({ port: cfg.PORT, host: cfg.HOST });
    const push = pushEngine();
    if (push) {
      push.start(cfg.PUSH_TICK_SEC * 1000);
      console.log(`[push] smart notifications on, every ${cfg.PUSH_TICK_SEC}s` +
        ` expoToken=${cfg.EXPO_ACCESS_TOKEN ? "set" : "not set"}`);
    } else {
      console.log(`[push] smart notifications off (${cfg.PUSH_ENGINE ? "no Supabase" : "PUSH_ENGINE=false"})`);
    }

    /**
     * THE REVIEW SIGN-IN, OUT LOUD ON EVERY BOOT.
     *
     * App Review rejected build 85 under 2.1(a) — "the app reverted to Enter the code page after entering demo
     * code" — because the pair had lapsed. Nothing was broken and nothing said anything: unset is the normal state,
     * so silence meant both "nobody is reviewing" and "the reviewer cannot get in", and those read the same.
     *
     * Three different faults look identical to a reviewer (no pair, a stale account, a code the number pad cannot
     * take), so the only honest thing is to say which state this server is actually in. Never the code itself: the
     * email is public to every client, the code is the whole secret, and a log is not the place for it.
     */
    {
      const email = (cfg.REVIEW_EMAIL ?? "").trim();
      const code = (cfg.REVIEW_CODE ?? "").trim();
      if (!email && !code) {
        console.log("[review] sign-in OFF — no demo account. Normal, EXCEPT while an app build is in review.");
      } else if (!email || !code) {
        console.log(`[review] sign-in BROKEN — only ${email ? "REVIEW_EMAIL" : "REVIEW_CODE"} is set; both are needed, so nobody can sign in.`);
      } else if (!/^\d{6}$/.test(code)) {
        console.log(`[review] sign-in BROKEN — the code is ${code.length} characters${/\D/.test(code) ? " and not all digits" : ""};`
          + " the sign-in screen is a number pad that keeps six digits, so App Review cannot type it.");
      } else {
        console.log(`[review] sign-in ON for ${email} — six-digit code set. Clear both once the build is approved.`);
      }
    }
    // Announce the EFFECTIVE speech config on every boot.
    //
    // "no [stt] error lines" is ambiguous on its own: it means the Sarvam leg
    // never rejected, but it equally means the leg never RAN — with
    // STT_PROVIDER left at groq, nothing Sarvam-related executes and nothing
    // is logged, so a misconfiguration is indistinguishable from success.
    // Printing the resolved values once at startup makes "which engine is
    // actually serving dictation?" answerable from the first page of logs.
    console.log(
      `[stt] config: provider=${cfg.STT_PROVIDER}` +
      ` sarvamKey=${cfg.SARVAM_API_KEY ? "set" : "MISSING"}` +
      ` sarvamModel=${cfg.SARVAM_STT_MODEL} mode=${cfg.SARVAM_STT_MODE}` +
      ` groqKey=${cfg.GROQ_API_KEY ? "set" : "missing"}` +
      ` live=${cfg.STT_LIVE_PROVIDER} liveDual=${cfg.STT_LIVE_DUAL}`,
    );
    if (cfg.STT_PROVIDER !== "auto" && cfg.SARVAM_API_KEY) {
      console.warn(
        `[stt] WARNING: SARVAM_API_KEY is set but STT_PROVIDER=${cfg.STT_PROVIDER}` +
        " — Sarvam is NOT being used for one-shot dictation. Set STT_PROVIDER=auto" +
        " to run it alongside Whisper and keep the better transcript.",
      );
    }
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}
