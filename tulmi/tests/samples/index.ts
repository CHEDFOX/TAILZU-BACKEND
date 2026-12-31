/**
 * THE SAMPLES: every Bots app screen (ids.ts) with the params and the route answers that draw it the way its boards do, the boards' day
 * (Aanya, Tuesday 28 October, Xode asking about the cart's rounding). showcase.ts renders them all; one screen's answers also work for
 * render.ts: `--api "$(npx tsx -e 'import(".././samples/scripts/bots-render/samples/index.ts").then(async (m) => console.log(JSON.stringify(await m.apiFor(m.sample("bots.plan")))))')"`.
 *
 * Each area keeps its own day (they were made by the area's own render checks): data/bots-bots-data.ts and data/bots-codework-data.ts
 * (shared with their tests), and here shell.ts, you.ts, keybot.json (the views in src/keybot/views.ts, as served), firstrun.json and
 * code.json (Xode's projects, jobs and PRs; `variants` are the few answers a step changes). A screen gets every area's answers, its
 * own area's last, since two areas answer some of the same routes differently (/v1/files, /v1/code/jobs).
 */
import { sampleApi as botsApi } from "./data/bots-bots-data.js";
import { CODEWORK_API, PROJECT, JOB_ASK, JOB_LEAD, JOB_DONE, JOB_FAILED, JOB_ANSWER, ART } from "./data/bots-codework-data.js";
import { keybotApi } from "./data/bots-keybot-data.js";
import { FEED_ROHAN, FULL_CREATE, FULL_FIRST, FULL_MADE } from "./data/spaces-data.js";
import { FIXED_NOW, SAMPLE_BOTS } from "../support/fixtures.js";
import type { FakeOpts } from "../support/fixtures.js";
import { SCREENS } from "../../src/experience/bots/ids.js";
import { shellApi, UPI, ASK } from "./shell.js";
import { NOTIFY_FOLLOW, YOU_API } from "./you.js";
import KEYBOT_API from "./keybot.json";
import FIRSTRUN_API from "./firstrun.json";
import CODE from "./code.json";
import { CALL_API } from "./planCall.js";
import { CAPTURE_API, CIRCULAR_WORDS, PHOTO_ID, RULES_ID, SELF_ID } from "./planCapture.js";
import { FOLLOW_API, TASK_ID } from "./planFollow.js";
import { phoneApi } from "./followPhone.js";
import { MAKE_API, MAKE_OFF_API, MAKE_PARAMS, MAKE_STATES, MADE_KEY, PLAN_DAY_API } from "./planMake.js";
import {
  ON_API, PERSON_ASK_API, PERSON_SHARE_API, REFUSED_API, SHARE_ASKED_FREE, SHARE_ASKED_OWNER, SHARE_EMPTY, SHARE_FREE,
  SHARE_ASKED_NEWEST, SHARE_ASKED_NEWEST_FREE, SHARE_OWNER, SHARE_WAITING, person, share,
} from "./planShare.js";
import { CINEMA_EDITS, EDITS_BY_HAND, EDIT_ID, TALK_MAKES } from "./cinemaEdit.js";
import { RECIPES_LIST, RECIPES_SEEN } from "./cinemaRecipe.js";
import { CINEMA_FILMS, CINEMA_OVERVIEW, CINEMA_PAGE_API, CINEMA_SESSION, CINEMA_SESSION_AT } from "./cinema.js";
import { TALK_API, TALK_EMPTY_API, TALK_ERRAND_API, TALK_SITES_API, TALK_THREADS_API, TALK_WELCOME_API } from "./talk.js";
import { AMAZON_PORTRAIT_API, orderParams, SITE_PORTRAIT_API, talkOrderApi } from "./sitePortrait.js";
import { AMAZON_DOSSIER, chargerParams, dossierApi, NEW_DOSSIER, talkResearchApi } from "./siteDossier.js";
import {
  ACTIVITIES_API, ACTIVITIES_BUSY_API, ACTIVITIES_CODE_API, ACTIVITIES_EMPTY_API, ACTIVITIES_MISSING_API, ACTIVITIES_SHARE_API, ACTIVITIES_SHARE_FREE_API, ACTIVITIES_WHERE_API, ACTIVITY_ONE, ALL_BOTS, APPROVE_CHANGE,
} from "./activities.js";
import { MEET_ADMIN, MEET_BOT, MEET_EMPTY, MEET_OVERVIEW, MEET_PAGE_API, MEET_STATES } from "./meet.js";
import { PORTRAIT, PORTRAIT_ASK, PORTRAIT_HELD, PORTRAIT_KEY, PORTRAIT_MAKING } from "../portrait-data.js";

export type Area = "shell" | "bots" | "you" | "keybot" | "firstrun" | "code" | "codework";
type Params = Record<string, string | number | boolean>;

const SITES_NOW = FIXED_NOW, SITES_MIN = 60_000, SITES_D = 24 * 60 * SITES_MIN;

export interface Sample {
  id: string;
  area: Area;
  /** What tells two samples of one id apart (a step), in file names and labels. */
  variant?: string;
  /** The phone's board and the window's (bots-design/project/<Name>.dc.html). */
  board?: string;
  deskBoard?: string;
  params?: Params;
  /** The window's params, when its board shows another moment than the phone's. */
  deskParams?: Params;
  /** Answers this sample adds or changes. */
  api?: Record<string, unknown>;
  /** fakeDeps overrides (the live reads every screen gets). */
  fake?: Omit<FakeOpts, "api" | "calls">;
  /** Merged into the built screen's state before drawing (a moment that is state, not params: "Plan something"'s check face). */
  state?: Record<string, unknown>;
  /** Names the build does not declare: drawn for an older build (render.ts --without). */
  without?: string[];
  /** Names it declares beyond the check's own lists (render.ts --with). */
  with?: string[];
}

/** Xode's project and jobs in code.json. */
const P = "11111111-1111-4111-8111-111111111111";
const J_REVIEW = "7c1d2e3f-0000-4000-8000-000000000001";
const J_PLAN = "7c1d2e3f-0000-4000-8000-000000000004";
const codeVariant = (v: keyof typeof CODE.variants): Record<string, unknown> => CODE.variants[v];

const S = SCREENS;
/** The cinema bot among the person's bots (it is listed only where CINEMA=true). */
const MEET_FAKE = { slug: MEET_BOT.slug, name: MEET_BOT.name, colour: MEET_BOT.colour, purpose: MEET_BOT.purpose, builtin: true } as (typeof SAMPLE_BOTS)[number];
const CINEMA_FAKE = { slug: "cinema", name: "Kutt", colour: "plum", purpose: "Makes films and videos shot by shot from your idea, and pictures.", builtin: true } as (typeof SAMPLE_BOTS)[number];
export const SAMPLES: Sample[] = [
  // screens/shell.ts
  { id: S.home, area: "shell", board: "Main", deskBoard: "DeskHome" },
  // Home with the cinema bot among the first tiles: the director clapping his board (samples/cinema.ts, screens/bots/cinemaPage.ts).
  { id: S.home, area: "shell", variant: "cinema", fake: { bots: [CINEMA_FAKE, ...SAMPLE_BOTS.slice(0, 2)], jobs: [], tasks: [] } },
  // The AI permission, due: signed in, not agreed, and not answered since the wording last changed (firstRun/aiConsentCard.ts).
  { id: S.home, area: "shell", variant: "ai", api: { "GET /v1/you/ai-consent": { agreed: false, asked: false } } },
  // TALK, the tab the app opens on (docs/talk-door.md): one thread, every bot answering in it — Nudj with the day
  // drawn under its words, Nomaz with what it found, Xode with a job and no words at all, a routine to save,
  // and a message that was for Mom with a choice to tap. And the empty thread a new account lands on.
  { id: S.talk, area: "shell", api: TALK_API },
  { id: S.talk, area: "shell", variant: "empty", api: TALK_EMPTY_API },
  { id: S.talk, area: "shell", variant: "welcome", api: TALK_WELCOME_API },
  { id: S.talk, area: "shell", variant: "errand", api: TALK_ERRAND_API },
  { id: S.talk, area: "shell", variant: "sites", api: TALK_SITES_API },
  { id: S.talkThreads, area: "shell", api: TALK_THREADS_API },
  // Talk asked "order my usual": the order card made from seven weeks of Swiggy orders (samples/sitePortrait.ts, docs/site-portrait.md).
  { id: S.talk, area: "shell", variant: "order", api: talkOrderApi() },
  { id: S.sitePortrait, area: "you", params: { site: "swiggy.com" }, api: SITE_PORTRAIT_API },
  // The same page on a shop: what is about to run out, and something new with a buyer's words (the pipeline is one, history/kinds.ts).
  { id: S.sitePortrait, area: "you", variant: "shop", params: { site: "amazon.in" }, api: AMAZON_PORTRAIT_API },
  { id: S.siteOrder, area: "you", params: orderParams(), api: {} },
  // Research (src/sites/research): Talk asked for the best phone charger, at each step: the site's search read unseen, the buyers' words
  // being read, and the best pick with the others under it (screens/sites/research.ts, orderCard.ts bestCard).
  { id: S.talk, area: "shell", variant: "research-reading", api: talkResearchApi("reading") },
  { id: S.talk, area: "shell", variant: "research-reviewing", api: talkResearchApi("reviewing") },
  { id: S.talk, area: "shell", variant: "research-done", api: talkResearchApi("done") },
  // Paying: cash on delivery asks first (the card that says what, where and the most it may come to), paying online goes straight on.
  { id: S.siteOrder, area: "you", variant: "cod", params: chargerParams("cod"), api: dossierApi(AMAZON_DOSSIER) },
  { id: S.siteOrder, area: "you", variant: "online", params: chargerParams("online"), api: dossierApi(AMAZON_DOSSIER) },
  // What is known of a site: the "On Amazon" card on its page, and the card of a site just connected, still being read.
  { id: S.sitePortrait, area: "you", variant: "known", params: { site: "amazon.in" }, api: { ...AMAZON_PORTRAIT_API, ...dossierApi(AMAZON_DOSSIER) } },
  { id: S.sitePortrait, area: "you", variant: "known-only", params: { site: "amazon.in" }, api: dossierApi(AMAZON_DOSSIER) },
  { id: S.sitePortrait, area: "you", variant: "learning", params: { site: "myntra.com" }, api: dossierApi(NEW_DOSSIER, [{ site: "myntra.com", page: "home", url: "https://www.myntra.com/" }]) },
  // THE REPORT CARD under a bot's answer (screens/safety.ts answerCard): it reads its params, so there is nothing to answer.
  {
    id: S.report, area: "shell", params: { kind: "answer", bot: "Nudj", text: "The 7:05 from Mumbai is \u20b94,180 each, and the caterer takes the advance by UPI." },
    api: {},
  },
  // ACTIVITIES, the second tab (samples/activities.ts): somebody's day at home, a salon's, a programmer's, the longest question, somebody asking for a share of the
  // plan, the mail not answering, and a first day; each part whole; and the page of one piece of work, a sample a kind.
  { id: S.activities, area: "shell", api: ACTIVITIES_API },
  { id: S.activities, area: "shell", variant: "busy", api: ACTIVITIES_BUSY_API },
  { id: S.activities, area: "shell", variant: "code", api: ACTIVITIES_CODE_API },
  { id: S.activities, area: "shell", variant: "where", api: ACTIVITIES_WHERE_API },
  { id: S.activities, area: "shell", variant: "share", api: ACTIVITIES_SHARE_API },
  { id: S.activities, area: "shell", variant: "share-free", api: ACTIVITIES_SHARE_FREE_API },
  { id: S.activities, area: "shell", variant: "missing", api: ACTIVITIES_MISSING_API },
  { id: S.activityAll, area: "shell", variant: "coming", params: { part: "coming" }, api: ACTIVITIES_BUSY_API },
  { id: S.activityAll, area: "shell", variant: "earlier", params: { part: "earlier" }, api: ACTIVITIES_BUSY_API },
  { id: S.activityAll, area: "shell", variant: "editing", params: { part: "earlier" }, api: ACTIVITIES_BUSY_API, state: { edit: true } },
  ...Object.entries(ACTIVITY_ONE).map(([variant, x]) => ({ id: S.activityOne, area: "shell" as const, variant, ...x })),
  // START SOMETHING: the bots as a launcher, with every built-in set up so each group is full and the one with three
  // of them scrolls sideways (screens/bots/botsStart.ts).
  { id: S.start, area: "shell", fake: { bots: ALL_BOTS, jobs: [], tasks: [] } },
  // The same, for a build that cannot scroll sideways: every group falls back to a row of two.
  { id: S.start, area: "shell", variant: "no-scrollx", fake: { bots: ALL_BOTS, jobs: [], tasks: [] }, without: ["ScrollX"] },
  { id: S.activities, area: "shell", variant: "empty", api: ACTIVITIES_EMPTY_API },
  { id: S.activity, area: "shell", board: "Activity", deskBoard: "DeskActivity" },
  { id: S.ask, area: "shell", board: "Ask", deskBoard: "DAsk", params: { message: ASK } },
  { id: S.search, area: "shell", board: "Search", deskBoard: "DSearch", params: { q: "salon" } },
  { id: S.tasks, area: "shell", board: "Tasks", deskBoard: "DTasks" },
  { id: S.approve, area: "shell", board: "Approve", deskBoard: "DApprove", params: { upi: UPI, bot: "plan" } },
  // A change in one of their apps, waiting for a yes: words with fields, and a sentence (shell/approveTask.ts).
  { id: S.approve, area: "shell", variant: "change", ...APPROVE_CHANGE },
  { id: S.approve, area: "shell", variant: "answered", params: APPROVE_CHANGE.params, api: { "GET /v1/tasks": { tasks: [] } } },
  { id: S.offline, area: "shell", board: "Offline", deskBoard: "DOffline" },
  // The first day: only the built-in bots, nothing done yet.
  { id: S.empty, area: "shell", board: "EmptyHome", deskBoard: "DEmptyHome", fake: { bots: SAMPLE_BOTS.filter((b) => b.builtin), jobs: [], tasks: [] } },
  { id: S.lock, area: "shell", board: "Lock" },
  { id: S.widgets, area: "shell", board: "Widgets", deskBoard: "DWidgets" },
  { id: S.today, area: "shell", deskBoard: "DeskToday" },
  { id: S.notes, area: "shell", deskBoard: "DeskNotes" },
  { id: S.note, area: "shell", deskBoard: "DeskNote", params: { id: "n1" } },
  // screens/firstRun.ts: the first run, Welcome to Code (bots.name-it is only a blank hand-off to Home now)...
  { id: S.welcome, area: "firstrun", board: "Welcome", deskBoard: "DWelcome" },
  { id: S.signIn, area: "firstrun", board: "SignIn", deskBoard: "DSignIn" },
  { id: S.signCode, area: "firstrun", board: "SignCode", deskBoard: "DSignCode" },
  { id: S.nameIt, area: "firstrun", board: "NameIt", deskBoard: "DNameIt" },
  // ...and the pages it used to lead through, reached from the app now: Language and Plans from You, Turn on Keylessbord
  // from the keyboard card, First words after the microphone card.
  { id: S.language, area: "firstrun", board: "Language", deskBoard: "DLanguage" },
  { id: S.keyOn, area: "firstrun", board: "KeyOn", deskBoard: "DKeyOn" },
  { id: S.firstWords, area: "firstrun", board: "FirstWords", deskBoard: "DFirstWords", params: { w: 5196, s: 1876 } },
  { id: S.plans, area: "firstrun", board: "Plans", deskBoard: "DPlans" },
  // screens/you.ts
  { id: S.you, area: "you", board: "You", deskBoard: "DYou" },
  { id: S.budget, area: "you", board: "Budget", deskBoard: "DBudget" },
  { id: S.billing, area: "you", board: "Billing", deskBoard: "DBilling" },
  // Sharing a plan (samples/planShare.ts; switch PLAN_SHARE): Plan and billing with two people on your plan, with
  // nobody on it yet, and while you are on Rahul's instead; the two readings of "Share with someone"; the refused
  // screen with both ways out; an ask waiting in Activity from someone with a plan and from someone on Free; and
  // someone's page read either way round.
  { id: S.billing, area: "you", variant: "sharing", api: share(SHARE_OWNER) },
  { id: S.billing, area: "you", variant: "sharing-none", api: share(SHARE_EMPTY) },
  { id: S.billing, area: "you", variant: "on-theirs", api: ON_API },
  { id: S.planShare, area: "you", api: share(SHARE_OWNER) },
  { id: S.planShare, area: "you", variant: "ask", params: { ask: "1" }, api: share(SHARE_FREE) },
  { id: S.usage, area: "you", variant: "refused", api: REFUSED_API },
  { id: S.activity, area: "you", variant: "plan-ask", api: share(SHARE_ASKED_OWNER) },
  { id: S.home, area: "you", variant: "plan-ask", api: share(SHARE_ASKED_NEWEST) },
  { id: S.home, area: "you", variant: "plan-ask-free", api: share(SHARE_ASKED_NEWEST_FREE) },
  { id: S.activity, area: "you", variant: "plan-ask-free", api: share(SHARE_ASKED_FREE) },
  { id: S.person, area: "you", variant: "share", params: { id: "i" }, api: PERSON_SHARE_API },
  { id: S.person, area: "you", variant: "ask", params: { id: "d" }, api: PERSON_ASK_API },
  { id: S.person, area: "you", variant: "asked", params: { id: "d" }, api: { ...person("d", "Dev", ["Studio"]), ...share(SHARE_WAITING) } },
  // screens/you/space.ts (data/space-data.ts): no boards of their own
  { id: S.youSpace, area: "you" },
  ...["about", "day", "people", "money", "timeline"].map((id) => ({ id: S.youSpaceSection, area: "you" as const, variant: id, params: { id } })),
  // Your portrait (screens/you/portrait.ts; portrait-data.ts): no board. Before their yes, being made, whole, and waiting on the other switch.
  ...Object.entries({ ask: PORTRAIT_ASK, making: PORTRAIT_MAKING, whole: PORTRAIT, held: PORTRAIT_HELD })
    .map(([variant, v]) => ({ id: S.youPortrait, area: "you" as const, variant, api: { [PORTRAIT_KEY]: v } })),
  { id: S.notify, area: "you", board: "Notify", deskBoard: "DNotify" },
  // What pings you with follow-through's Must not miss (and a real phone call set up, someone who may ring louder).
  { id: S.notify, area: "you", variant: "follow", api: { "GET /v1/you/notify?tz=330": NOTIFY_FOLLOW } },
  { id: S.privacy, area: "you", board: "Privacy", deskBoard: "DPrivacy" },
  { id: S.deleteAccount, area: "you", board: "DeleteAcct", deskBoard: "DDeleteAcct" },
  { id: S.apps, area: "you", board: "Apps", deskBoard: "DApps" },
  { id: S.appConnect, area: "you", board: "AppConnect", deskBoard: "DAppConnect", params: { id: "google-calendar" } },
  // An app whose sign-in is a link the person pastes: the words under the box, and the button to the page that makes it.
  { id: S.appConnect, area: "you", variant: "zapier", params: { id: "zapier" } },
  // Their own browser (docs/sites.md, CLOUD_BROWSER): what is being watched, what is signed in, and what is not yet.
  // It draws nothing unless CLOUD_BROWSER is on, so render with it set.
  {
    // Render with --with LiveView: without it the screen hides every "Sign in" on purpose (screens/sites.ts).
    id: S.sites, area: "you", api: {
      "GET /v1/botsapp/bots/sites": {
        logins: [
          { site: "swiggy.com", who: "aanya@example.in", usedAt: SITES_NOW - 12 * SITES_MIN },
          { site: "bescom.co.in", who: "9845•••210", usedAt: SITES_NOW - 3 * SITES_D, needsSignIn: true },
        ],
        watches: [
          {
            id: "w1", site: "swiggy.com", label: "Order 8812", state: "open", readAt: SITES_NOW - 4 * SITES_MIN,
            card: {
              title: "Biryani and two sides", line: "Out for delivery · 6 min away",
              stages: [{ name: "Placed", done: true }, { name: "Cooking", done: true }, { name: "Picked up", done: true }, { name: "Delivered", done: false }],
            },
          },
],
        canAdd: ["swiggy.com", "bescom.co.in", "indianrail.gov.in"],
        most: 5,
      },
    },
  },
  { id: S.settings, area: "you", deskBoard: "DeskSettings" },
  // screens/you/devicesPage.ts: no board of its own
  { id: S.devices, area: "you" },
  // screens/bots.ts
  { id: S.bot, area: "bots", board: "BotPage", deskBoard: "DBotPage", params: { slug: "gym-bot" } },
  // screens/bots/cinemaPage.ts and cinemaScreens.ts (samples/cinema.ts): the cinema bot's page, empty and with films, and one film at each step.
  // The meeting bot's page (screens/bots/meetPage.ts; samples/meet.ts): its meetings, the first day, the join card with a link in it
  // (now, and booked for Friday afternoon), and an admin's.
  ...([
    ["meet", MEET_OVERVIEW, undefined], ["meet-empty", MEET_EMPTY, undefined], ["meet-admin", MEET_ADMIN, undefined],
    ["meet-now", MEET_OVERVIEW, MEET_STATES.now], ["meet-later", MEET_ADMIN, MEET_STATES.later],
  ] as const).map(([variant, overview, state]) => ({
    id: S.bot, area: "bots" as const, variant, params: { slug: "meet" }, api: MEET_PAGE_API(overview),
    fake: { bots: [...SAMPLE_BOTS, MEET_FAKE] }, ...(state ? { state } : {}),
  })),
  { id: S.bot, area: "bots", variant: "cinema", params: { slug: "cinema" }, api: { ...CINEMA_PAGE_API(CINEMA_OVERVIEW), "GET /v1/cinema/edits": CINEMA_EDITS, "GET /v1/cinema/recipes": RECIPES_LIST }, fake: { bots: [...SAMPLE_BOTS, CINEMA_FAKE] } },
  { id: S.bot, area: "bots", variant: "cinema-empty", params: { slug: "cinema" }, api: CINEMA_PAGE_API({ ...CINEMA_OVERVIEW, films: [], pictures: [], cast: [], spentToday: 0 }), fake: { bots: [...SAMPLE_BOTS, CINEMA_FAKE] } },
  ...(Object.keys(CINEMA_FILMS) as (keyof typeof CINEMA_FILMS)[]).map((step) => ({
    id: S.cinemaFilm, area: "bots" as const, variant: step, params: { f: "f1" }, api: { "GET /v1/cinema/films/f1": CINEMA_FILMS[step]() }, fake: { bots: [...SAMPLE_BOTS, CINEMA_FAKE] },
  })),
  { id: S.cinemaFilm, area: "bots", variant: "cuts", params: { f: "f1" }, api: { "GET /v1/cinema/films/f1": CINEMA_FILMS.cuts() }, fake: { bots: [...SAMPLE_BOTS, CINEMA_FAKE] } },
  // screens/bots/cinemaEdit.ts: a picture, a video and a song opened to change, one being changed, and nothing open.
  ...(["picture", "video", "song", "working"] as const).map((variant) => ({
    id: S.cinemaEdit, area: "bots" as const, variant, without: ["LiveView"], params: { id: EDIT_ID[variant] }, api: { "GET /v1/cinema/edits": CINEMA_EDITS }, fake: { bots: [...SAMPLE_BOTS, CINEMA_FAKE] },
  })),
  // The same, on a build that runs a page: the thing itself, to touch (screens/bots/editByHand.ts).
  ...(["picture", "video", "song"] as const).map((k) => ({
    id: S.cinemaEdit, area: "bots" as const, variant: `hands-${k}`, params: { id: EDIT_ID[k] }, with: ["LiveView"],
    api: { "GET /v1/cinema/edits": CINEMA_EDITS, [`GET /v1/cinema/edits/${EDIT_ID[k]}`]: EDITS_BY_HAND[EDIT_ID[k]] }, fake: { bots: [...SAMPLE_BOTS, CINEMA_FAKE] },
  })),
  { id: S.cinemaEdit, area: "bots" as const, variant: "none", api: { "GET /v1/cinema/edits": CINEMA_EDITS }, fake: { bots: [...SAMPLE_BOTS, CINEMA_FAKE] } },
  // screens/bots/cinemaRecipe.ts: each kind of recipe, all of them, and none yet.
  ...Object.entries(RECIPES_SEEN).map(([variant, one]) => ({
    id: S.cinemaRecipe, area: "bots" as const, variant, params: { r: one.id }, api: { [`GET /v1/cinema/recipes/${one.id}`]: one }, fake: { bots: [...SAMPLE_BOTS, CINEMA_FAKE] },
  })),
  { id: S.cinemaRecipe, area: "bots" as const, variant: "all", api: { "GET /v1/cinema/recipes": RECIPES_LIST }, fake: { bots: [...SAMPLE_BOTS, CINEMA_FAKE] } },
  { id: S.cinemaRecipe, area: "bots" as const, variant: "none", api: { "GET /v1/cinema/recipes": { recipes: [] } }, fake: { bots: [...SAMPLE_BOTS, CINEMA_FAKE] } },
  // screens/bots/makeCard.ts: things made and changed in the talk.
  ...(Object.keys(TALK_MAKES) as (keyof typeof TALK_MAKES)[]).map((variant) => ({ id: S.talk, area: "bots" as const, variant, api: TALK_MAKES[variant] })),
  // screens/bots/cinemaSession.ts: one conversation, picked up twice, with a film being made in it and the card the bot proposed.
  { id: S.session, area: "bots" as const, params: { s: "s1" }, api: { "GET /v1/botsapp/bots/session/s1": CINEMA_SESSION }, fake: { bots: [...SAMPLE_BOTS, CINEMA_FAKE] } },
  // The making, as it shows in the talk: the script to say go to, the storyboard, filming, and the film itself.
  ...(["writing", "script", "board", "rendering", "cutting", "done"] as const).map((step) => ({
    id: S.session, area: "bots" as const, variant: `made-${step}`, params: { s: "s1" },
    api: {
      "GET /v1/botsapp/bots/session/s1": CINEMA_SESSION_AT(step, {
        ...(step === "rendering" ? { done: 2 } : step === "done" ? { done: 4, film: "https://api.local/v1/cinema/media/u/u1/cinema/films/f1/film.mp4?exp=1&sig=x" } : {}),
      }),
    },
    fake: { bots: [...SAMPLE_BOTS, CINEMA_FAKE] },
  })),
  { id: S.cinemaShot, area: "bots", variant: "board", params: { f: "f1", n: "2" }, api: { "GET /v1/cinema/films/f1": CINEMA_FILMS.board() }, fake: { bots: [...SAMPLE_BOTS, CINEMA_FAKE] } },
  { id: S.cinemaShot, area: "bots", variant: "needs-you", params: { f: "f1", n: "3" }, api: { "GET /v1/cinema/films/f1": CINEMA_FILMS.filming() }, fake: { bots: [...SAMPLE_BOTS, CINEMA_FAKE] } },
  { id: S.make, area: "bots", board: "MakeBot", deskBoard: "DMakeBot" },
  { id: S.edit, area: "bots", board: "BotEdit", deskBoard: "DBotEdit", params: { slug: "gym-bot" } },
  { id: S.keys, area: "bots", board: "BotKeys", deskBoard: "DBotKeys", params: { slug: "gym-bot" } },
  { id: S.store, area: "bots", board: "BotStore", deskBoard: "DBotStore" },
  // Nudj's home, the threaded day (screens/bots/planHome.ts; samples/planMake.ts): today in full, tomorrow, an empty Saturday, just
  // after "Plan something"'s Done; an older build (the week page, unchanged) and a build without the walking bot (the still avatar).
  { id: S.plan, area: "bots", variant: "home", board: "PlanBot", deskBoard: "DPlanBot", api: PLAN_DAY_API },
  { id: S.plan, area: "bots", variant: "tomorrow", params: { day: "2026-10-29" }, api: PLAN_DAY_API },
  { id: S.plan, area: "bots", variant: "empty", params: { day: "2026-10-31" }, api: PLAN_DAY_API },
  { id: S.plan, area: "bots", variant: "added", params: { day: "2026-10-28", made: MADE_KEY, n: 1 }, api: PLAN_DAY_API },
  { id: S.plan, area: "bots", variant: "old-build", api: PLAN_DAY_API, without: ["PersonBot"] },
  { id: S.plan, area: "bots", variant: "no-buddy", api: PLAN_DAY_API, without: ["BotBuddy", "BotsMotion"] },
  // "Plan something" (screens/bots/planMake.ts; samples/planMake.ts): the empty card from the home, the card filled, the check face
  // (looks good, notes with fixes, a stop, two drafts, the AI card, who is Nani, What still messy: Read it with AI), a bill's preview, a
  // day's answer, follow-through off, and an older build (the old add form).
  ...([
    ["edit", undefined], ["edit-filled", "filled"], ["check-good", "good"], ["check-notes", "notes"], ["check-stop", "stop"], ["check-multi", "multi"],
    ["who-is", "whoIs"], ["bill-preview", "bill"], ["box-answer", "boxDay"], ["check-messy", "messy"],
  ] as const).map(([variant, st]) => ({ id: S.planMake, area: "bots" as const, variant, params: MAKE_PARAMS, api: MAKE_API, ...(st ? { state: MAKE_STATES[st] } : {}) })),
  { id: S.planMake, area: "bots", variant: "follow-off", params: MAKE_PARAMS, api: MAKE_OFF_API },
  { id: S.planMake, area: "bots", variant: "old-build", params: MAKE_PARAMS, api: MAKE_API, without: ["PersonBot"] },
  // "X0 is calling" (screens/bots/planCall.ts; samples/planCall.ts): ringing (with AI, and a bill without it), missed, Call back pressed
  // on the notification (and on one whose call ended since: answered late, then hung up), ended. The window draws each as a record.
  { id: S.planCall, area: "bots", variant: "ringing", params: { call: "c1", state: "ringing", button: "p_answer" }, api: CALL_API },
  { id: S.planCall, area: "bots", variant: "bill", params: { call: "c2", state: "ringing" }, api: CALL_API },
  { id: S.planCall, area: "bots", variant: "missed", params: { call: "c3", state: "missed" }, api: CALL_API },
  { id: S.planCall, area: "bots", variant: "callback", params: { call: "c3", state: "missed", button: "p_callback" }, api: CALL_API },
  { id: S.planCall, area: "bots", variant: "callback-ended", params: { call: "c4", state: "missed", button: "p_callback" }, api: CALL_API },
  { id: S.planCall, area: "bots", variant: "ended", params: { call: "c4" }, api: CALL_API },
  // Follow-through (screens/bots/planFollow.ts; samples/planFollow.ts): the asker's view with every step, Mom holding Priya's pickup (the
  // Allow card), the next person once told, done; who does an item; a to-do's details with Must not miss and Who.
  { id: S.planFollow, area: "bots", variant: "asker", params: { follow: "f1" }, api: FOLLOW_API },
  { id: S.planFollow, area: "bots", variant: "holder", params: { follow: "f2" }, api: FOLLOW_API },
  { id: S.planFollow, area: "bots", variant: "backup", params: { follow: "f3" }, api: FOLLOW_API },
  { id: S.planFollow, area: "bots", variant: "done", params: { follow: "f4" }, api: FOLLOW_API },
  { id: S.planFollowPeople, area: "bots", params: { kind: "task", id: TASK_ID }, api: FOLLOW_API },
  { id: S.planItem, area: "bots", variant: "follow", params: { kind: "task", id: TASK_ID }, api: FOLLOW_API },
  // Follow-through's real phone call (screens/bots/followPhone.ts; samples/followPhone.ts): the person's own number in each state.
  ...(["none", "pending", "verified", "stopped", "off"] as const).map((v) => ({ id: S.planPhone, area: "bots" as const, variant: v, api: phoneApi(v) })),
  { id: S.travel, area: "bots", board: "TravelBot", deskBoard: "DTravelBot" },
  { id: S.chat, area: "bots", board: "Chat", params: { slug: "gym-bot" } },
  { id: S.spaces, area: "bots", board: "Spaces", deskBoard: "DSpaces" },
  // The new Spaces (screens/spaces/start.ts; famproto/motion's scenes, no boards): the first time, an invitation waiting in his thought,
  // calling your people, the moment it is made, his thought opened over your spaces.
  { id: S.spaces, area: "bots", variant: "first", api: { "GET /v1/botsapp/bots/spaces?full=1": FULL_FIRST } },
  { id: S.spaces, area: "bots", variant: "create", api: { "GET /v1/botsapp/bots/spaces?full=1": FULL_CREATE } },
  { id: S.spaces, area: "bots", variant: "made", params: { made: "s1" }, api: { "GET /v1/botsapp/bots/spaces?full=1": FULL_MADE } },
  { id: S.spaces, area: "bots", variant: "thought", params: { thought: "1" } },
  // screens/spaces.ts (data/spaces-data.ts, in the bots area's answers): no boards of their own, drawn in Spaces' look. Inside Home: the
  // feed (screens/spaces/feed.ts), and as Rohan before he tapped OK on the admin's line.
  { id: S.spaces, area: "bots", variant: "home", params: { id: "s1" } },
  { id: S.spaces, area: "bots", variant: "consent", params: { id: "s1" }, api: { "GET /v1/botsapp/bots/spaces/s1/feed": { ...FEED_ROHAN, space: { ...FEED_ROHAN.space, consented: false } } } },
  { id: S.spacePeople, area: "bots", params: { id: "s1" } },
  // Work in space (screens/work.ts): Mom's plans as Home's admin sees them, and her doctor's visit.
  { id: S.work, area: "bots", params: { bot: "plan", space: "s1", owner: "m" } },
  { id: S.work, area: "bots", variant: "item", params: { bot: "plan", space: "s1", owner: "m", item: "e:doctor@2026-11-14" } },
  { id: S.spaceBot, area: "bots", variant: "plan", params: { id: "s1", bot: "plan" } },
  { id: S.spaceBot, area: "bots", variant: "code", params: { id: "s1", bot: "code" } },
  { id: S.spaceMemory, area: "bots", params: { id: "s1" } },
  { id: S.spaceMember, area: "bots", params: { id: "s1", member: "r" } },
  { id: S.spaceInvite, area: "bots", params: { id: "s1" } },
  { id: S.spaceItem, area: "bots", params: { item: "i-groceries" } },
  { id: S.spacePay, area: "bots", params: { id: "s1" } },
  { id: S.spaceTasks, area: "bots" },
  { id: S.spaceTasks, area: "bots", variant: "plan", params: { id: "s1", new: "plan" } },
  { id: S.share, area: "bots", params: { kind: "list", title: "Packing for Pune", items: "Charger\nAadhaar" } },
  { id: S.chats, area: "bots" },
  { id: S.thread, area: "bots", params: { id: "th-home" } },
  { id: S.shareIn, area: "bots", board: "ShareIn", deskBoard: "DShareIn", params: { file: "f-9" } },
  // Nudj's capture card for someone without a yes to AI (samples/planCapture.ts): the rules' card at once, nothing asks.
  { id: S.shareIn, area: "bots", variant: "plan", params: { text: CIRCULAR_WORDS }, api: CAPTURE_API },
  { id: S.planCapture, area: "bots", variant: "rules", params: { id: RULES_ID }, api: CAPTURE_API },
  { id: S.planCapture, area: "bots", variant: "photo", params: { id: PHOTO_ID }, api: CAPTURE_API },
  { id: S.planCapture, area: "bots", variant: "self", params: { id: SELF_ID }, api: CAPTURE_API },
  { id: S.avatars, area: "bots", board: "Avatars" },
  // screens/keybot.ts
  { id: S.keybot, area: "keybot", board: "Keylessbord", deskBoard: "DKeybot" },
  { id: S.keyLive, area: "keybot", board: "KeyLive" },
  { id: S.keyReply, area: "keybot", board: "KeyReply", deskBoard: "DKeyReply" },
  { id: S.keyRewrite, area: "keybot", board: "KeyRewrite", deskBoard: "DKeyRewrite" },
  { id: S.keyTone, area: "keybot", board: "KeyTone", deskBoard: "DKeyTone" },
  { id: S.keyTrain, area: "keybot", board: "KeyTrain", deskBoard: "DKeyTrain" },
  { id: S.keyVoices, area: "keybot", board: "KeyVoices", deskBoard: "DKeyVoices" },
  { id: S.keyWords, area: "keybot", board: "KeyWords", deskBoard: "DKeyWords" },
  { id: S.keyHistory, area: "keybot", board: "KeyHistory", deskBoard: "DKeyHistory" },
  { id: S.keySettings, area: "keybot", board: "KeySettings", deskBoard: "DKeySettings" },
  { id: S.keyPill, area: "keybot", deskBoard: "DeskPill" },
  // The old Stats and You tabs' pages, in Keylessbord (no boards of their own; docs/bots-keybot-parity.md).
  { id: S.keyMonth, area: "keybot" },
  { id: S.keyDay, area: "keybot" },
  { id: S.keyDay, variant: "quiet", area: "keybot", params: { day: 19 } },
  { id: S.keyApps, area: "keybot" },
  { id: S.keyApps, variant: "gmail", area: "keybot", params: { app: "Gmail" } },
  { id: S.keySpeak, area: "keybot" },
  { id: S.keyDays, area: "keybot" },
  { id: S.keyStyle, area: "keybot" },
  { id: S.keyHaptics, area: "keybot" },
  { id: S.keyName, area: "keybot" },
  // screens/code.ts
  { id: S.codeStart, variant: "meet", area: "code", board: "Enter1", deskBoard: "DEnter1", params: { step: "meet" }, api: codeVariant("meet") },
  { id: S.codeStart, variant: "pick", area: "code", board: "Enter2", deskBoard: "DEnter2", params: { step: "pick" } },
  { id: S.codeStart, variant: "read", area: "code", board: "Enter3", deskBoard: "DEnter3", params: { step: "read", project: P }, api: codeVariant("building") },
  { id: S.codeStart, variant: "home", area: "code", board: "Enter4", deskBoard: "DEnter4", params: { step: "home" } },
  { id: S.code, area: "code", board: "CodeHome", deskBoard: "DCodeHome", params: { project: P } },
  { id: S.newProject, area: "code", board: "NewProject", deskBoard: "DNewProject", params: { project: P }, api: codeVariant("ask") },
  { id: S.codePlan, area: "code", board: "CodePlan", deskBoard: "DCodePlan", params: { id: J_PLAN } },
  { id: S.codeReview, area: "code", board: "CodeReview", deskBoard: "DCodeReview", params: { id: J_REVIEW } },
  { id: S.prCare, area: "code", board: "PRCare", deskBoard: "DPRCare", params: { project: P, pr: 128 } },
  { id: S.projectRules, area: "code", board: "ProjectRules", deskBoard: "DProjectRules", params: { project: P } },
  // screens/codeWork.ts
  { id: S.codeJob, area: "codework", board: "Job", deskBoard: "DeskWork", params: { id: JOB_ASK }, deskParams: { id: JOB_ANSWER } },
  { id: S.team, area: "codework", board: "TeamBoard", deskBoard: "DTeamBoard", params: { id: JOB_LEAD } },
  { id: S.design, area: "codework", board: "Design", deskBoard: "DeskDesign", params: { id: ART } },
  { id: S.preview, area: "codework", board: "Preview", deskBoard: "DPreview", params: { id: ART } },
  { id: S.attach, area: "codework", board: "Attach", deskBoard: "DAttach", params: { project: PROJECT } },
  { id: S.done, area: "codework", board: "Done", deskBoard: "DDone", params: { id: JOB_DONE } },
  { id: S.failed, area: "codework", board: "Failed", deskBoard: "DFailed", params: { id: JOB_FAILED } },
];

/** One sample by id (and variant). */
export function sample(id: string, variant?: string): Sample {
  const s = SAMPLES.find((x) => x.id === id && (variant === undefined || x.variant === variant));
  if (!s) throw new Error(`samples: no sample for ${id}${variant ? ` (${variant})` : ""}`);
  return s;
}

let areas: Promise<Record<Area, Record<string, unknown>>> | undefined;
/** Every area's answers (built once). */
export function areaApis(): Promise<Record<Area, Record<string, unknown>>> {
  areas ??= (async () => ({
    bots: await botsApi(), shell: shellApi(), you: YOU_API, keybot: keybotAnswers(),
    firstrun: FIRSTRUN_API as Record<string, unknown>, codework: CODEWORK_API, code: CODE.base as Record<string, unknown>,
  }))();
  return areas;
}

/**
 * Keylessbord's answers: keybot.json (the views as served), with the home, the numbers, the words' spellings, shortcuts
 * and use, and the personality made from the last 30 days in data/bots-keybot-data.ts.
 */
function keybotAnswers(): Record<string, unknown> {
  const json = KEYBOT_API as Record<string, unknown>;
  const made = keybotApi();
  const words = "GET /v1/keybot/words?tz=330";
  const { added: _a, learned: _l, q: _q, total: _t, ...extra } = made[words] as Record<string, unknown>;
  return { ...json, ...made, [words]: { ...(json[words] as Record<string, unknown>), ...extra } };
}

/** The answers one sample's screen gets: every area's, its own area's over them, its own on top. */
export async function apiFor(s: Sample): Promise<Record<string, unknown>> {
  const a = await areaApis();
  const order: Area[] = ["bots", "shell", "you", "keybot", "firstrun", "codework", "code"];
  return Object.assign({}, ...order.filter((k) => k !== s.area).map((k) => a[k]), a[s.area], s.api ?? {});
}
