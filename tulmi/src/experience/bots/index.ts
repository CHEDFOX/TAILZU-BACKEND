/**
 * THE BOTS APP (docs/bots-app.md): the new design of the phone and desktop apps, "everything is a bot".
 *
 * BOTS_APP (config.ts) on, and a build that declares "BotsKit": the bootstrap gives it the Bots app's tabs (Bots,
 * Activity, You) and lands it on bots.talk, the one screen (docs/talk-door.md); every "bots.*" screen id is answered here, for the phone or the window by
 * the client's own word (capabilities.device.formFactor). Off, or an older build: nothing here runs, and the app is
 * today's.
 *
 * The screens live in screens/*.ts, one file per area, each a list this module joins. Add a screen to the file of
 * its area; this file does not change.
 */
import { tzOr } from "../../clock/clock.js";
import { vocab2 } from "../sdui2/build.js";
import { gateScreen } from "../sdui2/gate.js";
import { noteWhere } from "../../sites/whereabouts.js";
import { fitLongWords } from "./fit.js";
import type { NavigationShell, ScreenResponse, TabGlyph } from "../../../../shared/types/sdui.js";
import { BOTS_KIT_CAPABILITY } from "../../../../shared/types/sdui.js";
import { comingSoon, type BotsCtx, type Client } from "./kit.js";
import { setStageDrawer } from "./inChat.js";
import { drawScreen, drawnOn } from "../../drawn/draw.js";
import { loadLive, type BotsDeps, type BotsLive } from "./live.js";
import { isBotsScreen, type BotsScreen } from "./registry.js";
import { botsScreens } from "./screens/bots.js";
import { discoverScreens } from "./screens/discoverFeed.js";
import { journeyScreens } from "./screens/journey.js";
import { codeScreens } from "./screens/code.js";
import { keybotScreens } from "./screens/keybot.js";
import { shellScreens } from "./screens/shell.js";
import { youScreens } from "./screens/you.js";
import { codeWorkScreens } from "./screens/codeWork.js";
import { firstRunScreens } from "./screens/firstRun.js";
import { linkScreens } from "./screens/link.js";
import { LINGO_SCREENS } from "./screens/bots/lingoPage.js";
import { spacesScreens } from "./screens/spaces.js";
import { safetyScreens } from "./screens/safety.js";
import { notesScreens } from "./screens/notes.js";
import { noteSlackScreens } from "./screens/noteSlack.js";
import { routinesScreens } from "./screens/routines.js";
import { workScreens } from "./screens/work.js";
import { joinTopics, topicsForScreen } from "../../live/topics.js";
import { isSpacesScreen, spacesOn } from "../../botsBots/spacesSwitch.js";
import { wallOn } from "../../wall/switch.js";
import { filesOn } from "../../botsBots/mediaSwitch.js";

export { isBotsScreen, type BotsScreen } from "./registry.js";
export { botsDepsFor, emptyDeps } from "./deps.js";
export { botsFonts } from "./kit.js";

const ALL: BotsScreen[] = [...shellScreens, ...youScreens, ...botsScreens, ...discoverScreens, ...journeyScreens, ...keybotScreens, ...codeScreens, ...codeWorkScreens, ...firstRunScreens, ...linkScreens, ...notesScreens, ...noteSlackScreens, ...routinesScreens, ...spacesScreens, ...safetyScreens, ...workScreens, ...LINGO_SCREENS];

/** Every registered screen, by id. Two files claiming one id is a mistake caught when the server starts. */
export const BOTS_SCREENS: ReadonlyMap<string, BotsScreen> = (() => {
  const m = new Map<string, BotsScreen>();
  for (const s of ALL) {
    if (!isBotsScreen(s.id)) throw new Error(`bots app: "${s.id}" is not a bots.* id`);
    if (m.has(s.id)) throw new Error(`bots app: two screens claim "${s.id}"`);
    m.set(s.id, s);
  }
  return m;
})();

/** A build that draws nothing else says so with this name: it is always given the Bots app, whatever the switch says. */
export const BOTS_ONLY_CAPABILITY = "BotsOnly";

const declares = (components: unknown, name: string): boolean =>
  components instanceof Set ? components.has(name) : Array.isArray(components) && components.includes(name);

/** Does this build draw only the Bots app (it has no old screens left to fall back on)? */
export function botsOnly(components: unknown): boolean {
  return declares(components, BOTS_ONLY_CAPABILITY);
}

/**
 * Is the Bots app on for this request? A build that draws only the Bots app always; any other: the switch, a build
 * that draws the kit, and (while set) the testers list.
 */
export function botsAppOn(o: { on: boolean; testers?: string; email?: string | null; components?: unknown }): boolean {
  if (botsOnly(o.components)) return true;
  if (!o.on) return false;
  if (!declares(o.components, BOTS_KIT_CAPABILITY)) return false;
  const testers = (o.testers ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  return !testers.length || (!!o.email && testers.includes(o.email.trim().toLowerCase()));
}

/** A circle as a path (the tab glyphs below are paths). */
const ring = (cx: number, cy: number, r: number) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;

/**
 * The tabs' still glyphs, for the native tab bar. A Bots page draws its own living tab bar (kit.tabBar) and hides
 * the app's; these show only under one of today's screens opened from the Bots app (keyboard settings, notes).
 */
const STILL: Record<string, TabGlyph> = {
  bots: { viewBox: "0 0 24 24", layers: [[7.5, 7.5], [16.5, 7.5], [7.5, 16.5], [16.5, 16.5]].map(([x, y]) => ({ d: ring(x!, y!, 3.2), stroke: 1.6, activeFill: true })) },
  // An open book, lines only, so nothing fills on the tab you are on (the same drawing as glyphs.ts activityGlyph, without the live marks).
  activity: { viewBox: "0 0 24 24", layers: [
    "M12 7C10.2 5.6 7.3 5 3.2 5.3v12.9c4.1-.3 7 .3 8.8 1.8", "M12 7c1.8-1.4 4.7-2 8.8-1.7v12.9c-4.1-.3-7 .3-8.8 1.8", "M12 7v13",
    "M5.6 9c1.6 0 3 .3 4.2.9", "M5.6 12c1.6 0 3 .3 4.2.9", "M14.2 9.9c1.2-.6 2.6-.9 4.2-.9", "M14.2 12.9c1.2-.6 2.6-.9 4.2-.9", "M14.2 15.9c1.2-.6 2.6-.9 4.2-.9",
  ].map((d) => ({ d, stroke: 1.6 })) },
  you: { viewBox: "0 0 24 24", layers: [{ d: ring(12, 12, 9), stroke: 2.2 }, { d: ring(12, 12, 3.4), fill: true, activeFill: true }] },
  // Three bricks: one long over two short. They fill on the tab you are on.
  wall: { viewBox: "0 0 24 24", layers: ["M3.5 4.5h17v6h-17z", "M3.5 13.5h7.5v6H3.5z", "M14 13.5h6.5v6H14z"].map((d) => ({ d, stroke: 1.6, activeFill: true })) },
  // Three balloons on one thread. The balloons fill on the tab you are on; the thread does not.
  talk: { viewBox: "0 0 24 24", layers: [
    { d: "M6.4 9.8C7.6 13.4 10.6 15.6 12 18.6M17.6 9.8C16.4 13.4 13.4 15.6 12 18.6M12 7.5C12.5 11.8 11.6 15.4 12 18.6M10.6 20.4c1-1.4 1.8-1.4 2.8 0", stroke: 1.5 },
    { d: ring(6.4, 7.1, 2.7), stroke: 1.6, activeFill: true },
    { d: ring(17.6, 7.1, 2.7), stroke: 1.6, activeFill: true },
    { d: ring(12, 4.8, 2.7), stroke: 1.6, activeFill: true },
  ] },
};

/**
 * THE BOTS APP'S TABS: TWO. You either SAY something or you LOOK at something — Talk and Activities
 * (docs/talk-door.md). With the Wall on (WALL, docs/wall.md) there is a third between them, which is the one place
 * that is not only about you: your own bot, among everyone else's.
 *
 * TALK HOLDS WHAT WAS SAID, ACTIVITIES WHAT IS TO DO, BEING DONE AND DONE (docs/activities.md): a conversation is never a
 * row there, and an answer to something asked is read in Talk.
 *
 * THERE IS NO BOTS TAB. A list of bots had one job left once nobody has to pick one to get an answer, which is
 * showing what you can start: that is a page (bots.start), not a room you live in. The bots are still everywhere they
 * matter: "/" in Talk, on what each of them did, and each with its own page.
 *
 * YOU IS NOT ONE EITHER. It is the person button in the header, which is where a profile belongs; a tab as well was
 * the same page twice.
 */
/**
 * SCREENS THAT ARE GONE, and what stands in their place. The app opens on Talk with Talk and Activities as its two tabs: the old
 * Bots home, its empty state and the old Activity ledger are reached by nothing any more, but an old link, a notification already
 * on a phone, a widget or a build from before can still ask for one. The screen route (routes/app/appScreens.ts) answers such a
 * request with the screen that replaced it, under the id that was asked for (so a build that matches answers to requests by id
 * draws it), and no button in the app may lead to one. The builders stay for their own tests.
 */
export const RETIRED_SCREENS: Readonly<Record<string, string>> = {
  "bots.home": "bots.talk",
  "bots.empty-home": "bots.talk",
  "bots.activity": "bots.activities",
};

export function botsNav(): NavigationShell {
  return {
    kind: "tabs",
    tabs: [
      { id: "talk", title: "Xobe", screenId: "bots.talk", glyph: STILL.talk },
      // The Wall (docs/wall.md), while it is on: everyone's own bot, among everyone else's.
      ...(wallOn() ? [{ id: "wall", title: "Wall", screenId: "bots.wall", glyph: STILL.wall }] : []),
      { id: "activity", title: "Activities", screenId: "bots.activities", glyph: STILL.activity },
    ],
    rail: false,
    initialTabId: "talk",
  };
}

/** Fetched at launch, before they are asked for: the three tab roots. */
// The tabs, then the bots Home leads to: fetched in the background at launch so the first tap on each is instant too.
/**
 * Every page the apps fetch at launch (and keep fresh after: SduiApp's warm pass and refreshCachedScreens), so no tap
 * waits on the network the first time: the tabs, the bots, the You pages and Keylessbord's. Only pages that need no
 * params and are kept (never a decision, a job in flight or the first run).
 */
export const BOTS_WARM_SCREEN_IDS = [
  "bots.talk", "bots.activities", "bots.start", "bots.you", "bots.ask", "bots.tasks", "bots.today", "bots.search", "bots.notes", "bots.chats",
  "bots.keybot", "bots.plan", "bots.travel", "bots.code", "bots.spaces", "bots.make", "bots.store",
  "bots.usage", "bots.billing", "bots.notify", "bots.apps", "bots.privacy", "bots.blocked", "bots.settings", "bots.language",
  "bots.keybot.style", "bots.keybot.tone", "bots.keybot.words", "bots.keybot.voices", "bots.keybot.settings", "bots.keybot.haptics", "bots.keybot.name",
  "bots.keybot.history", "bots.keybot.days", "bots.keybot.month", "bots.keybot.speak", "bots.keybot.apps",
];

/** The pages fetched at launch, for the bootstrap: without Spaces' own while Spaces is switched off (they would only be Home). */
export function botsWarmScreenIds(spaces: boolean = spacesOn()): string[] {
  const ids = wallOn() ? [...BOTS_WARM_SCREEN_IDS, "bots.wall"] : [...BOTS_WARM_SCREEN_IDS];
  return spaces ? ids : ids.filter((id) => !isSpacesScreen(id));
}

/** What a request says about itself (routes/app/appScreens.ts fills it in). */
export interface BotsRequest {
  screenId: string;
  client: Client;
  params?: Record<string, string | number | boolean | undefined>;
  user: BotsCtx["user"];
  can: ReadonlySet<string>;
  /** The vocabulary-2 blocks this client has (sdui2/gate.ts clientVocab). Absent or empty: every screen is vocabulary 1, as before. */
  blocks?: ReadonlySet<string>;
  desk: BotsCtx["desk"];
  tzOffsetMinutes?: number;
  /** Which phone is asking (capabilities.platform). Absent for the window and for a client that does not say. */
  platform?: BotsCtx["platform"];
  /** Is Spaces on (SPACES_ENABLED)? Absent: the server's switch. */
  spaces?: boolean;
  /** Is reading files on (MEDIA_INGEST)? Absent: the server's switch. */
  files?: boolean;
  /** The device's window in points (capabilities.device), when it said. */
  viewport?: BotsCtx["viewport"];
  /** The device's language tag (capabilities.device.locale), when it said. */
  locale?: string;
}

/**
 * A Bots app screen: the live reads, the screen's own `load`, its builder. An id nobody has built yet answers the
 * "on its way" page, so a link to it is never a dead end. A failed read draws the screen without it.
 */
export async function buildBotsScreen(req: BotsRequest, deps: BotsDeps, timing?: BotsTiming): Promise<ScreenResponse> {
  const tz = tzOr(req.tzOffsetMinutes);
  // Spaces switched off: a link, a widget row or a notification into one of its screens opens the app's landing
  // (Talk), with none of its params. It used to open Home, which is no longer a tab.
  const spaces = req.spaces ?? spacesOn();
  // Reading files off: an attach button would only send the person to 404 media_off, so no screen draws one (canUpload).
  const files = req.files ?? filesOn();
  const away = !spaces && isSpacesScreen(req.screenId);
  const screenId = away ? "bots.talk" : req.screenId;
  const def = BOTS_SCREENS.get(screenId);
  // THE LIVE READS AND THE SCREEN'S OWN `load` START TOGETHER. They never needed each other (a `load` reads through deps.api,
  // the live reads through deps.bots/jobs/...), so a page used to pay both one after the other. A `load` that reads ctx.live
  // says so (`usesLive`) and keeps waiting for it; any other is given a ctx whose `live` is not readable until it is in.
  const overlap = !!def?.load && !def.usesLive;
  const t0 = performance.now();
  const liveRead = (): Promise<BotsLive> => loadLive(deps, tz, req.user?.id).finally(() => { if (timing) timing.live = performance.now() - t0; });
  let livePromise: Promise<BotsLive> | undefined;
  if (overlap) { livePromise = liveRead(); livePromise.catch(() => undefined); } // a failure is rethrown below, where it always was
  const live = overlap ? undefined : await liveRead();
  const ctx = {
    screenId, client: req.client, params: away ? {} : req.params ?? {}, user: req.user, can: req.can,
    ...(req.blocks?.size ? { blocks: req.blocks } : {}), desk: req.desk, tzOffsetMinutes: tz, ...(req.platform ? { platform: req.platform } : {}), ...(spaces ? {} : { spaces: false }), ...(files ? {} : { files: false }),
    ...(req.viewport ? { viewport: req.viewport } : {}),
    ...(req.locale ? { locale: req.locale } : {}),
  } as BotsCtx;
  noteWhere(req.user?.id, req.locale ? { locale: req.locale } : {});
  // Whether the `load` reached for ctx.live before it was in (a screen that should be marked usesLive): then its result is not
  // trusted, even where the load caught the throw itself, and it runs again the old way, after the live reads.
  let early = false;
  if (live) ctx.live = live;
  else {
    // Not there yet: not an own enumerable property (a spread of ctx skips it), and reading it says which screen should be marked.
    Object.defineProperty(ctx, "live", { enumerable: false, configurable: true, get: () => { early = true; throw new Error(`ctx.live read before the live reads finished: mark ${screenId} usesLive`); } });
    ctx.liveLater = livePromise!;
  }
  if (timing) timing.overlapped = overlap;
  // An id nobody built. With SCREEN_DRAW on and a door to a model, it is drawn from the blocks a bot draws under its
  // words and the kit's own look (docs/screen-draw.md); anything short of a screen that passes the checker and the
  // app's design rules — the switch off, no door, no money, a model down — is the "coming soon" it has always been.
  if (!def) {
    const drawn = deps.drawn && req.user?.id && drawnOn(req.user.id)
      ? await drawScreen(ctx, { ...deps.drawn, userId: req.user.id }, { screenId, params: ctx.params, client: req.client }).catch(() => null)
      : null;
    return drawn ? withLiveTopics(drawn, ctx.params) : comingSoon(ctx);
  }
  const t1 = performance.now();
  const loaded = def.load ? def.load(ctx, deps).catch(() => undefined).finally(() => { if (timing) timing.load = performance.now() - t1; }) : undefined;
  const [liveIn, first] = await Promise.all([livePromise, loaded]);
  if (liveIn) {
    // Now it is a plain value, as it always was for the builder.
    Object.defineProperty(ctx, "live", { value: liveIn, enumerable: true, writable: true, configurable: true });
    delete ctx.liveLater;
  }
  // A load that read ctx.live too early: never a page drawn without its data for it, the load once more with live in hand.
  const data = early && def.load ? await def.load(ctx, deps).catch(() => undefined) : first;
  if (timing && early) timing.rerun = true;
  const t2 = performance.now();
  try {
    return await drawLoaded(def, ctx, data);
  } finally {
    if (timing) timing.build = performance.now() - t2;
  }
}

/** The builder, once the live reads and the load are in: long words fitted for a phone, and the gate's own question asked. */
async function drawLoaded(def: BotsScreen, ctx: BotsCtx, data: unknown): Promise<ScreenResponse> {
  const built = statingGestures(await def.build(ctx, data));
  // A phone's page that asks for a block holds every string to 8 KB: long words go in pieces (fit.ts) rather than cost the page.
  const made = ctx.client === "phone" && built.needs?.length ? fitLongWords(built) : built;
  // NEVER "OPEN X0 AGAIN" FOR A PAGE THAT HAS ONE TO GIVE, as a last resort: anything still too much for a phone (a thread past
  // a page's 512 KB, say) is the page again, plainly. The blocks a page asks for (the head that turns, the tab bar's moving
  // icons) make it vocabulary 2, and the server's gate then holds it to every block it uses and to the phone's limits: one the page
  // leaves out or this phone has not got, or too much of anything, and the phone is sent the "a piece of X0 is on its way" screen
  // instead of the page. So the page is asked the gate's own question here, and when the answer is still no it is built again
  // without the blocks: exactly the page it was before any of them, still, and whole.
  if (ctx.blocks?.size) {
    let tried = made, gate = gateOf(tried, ctx), shrunk = 0, d = data;
    // TOO MUCH OF SOMETHING, BUT ONLY BECAUSE THERE IS A LOT OF IT (a long chat: its nodes, its bytes, its expressions): the same
    // page with less in it, still with its blocks, before the page without them. Talk's face stopped turning on long chats because
    // this went straight to the plain page.
    while (gate.served !== "screen" && def.smaller && d !== undefined && shrunk < SHRINKS_MAX) {
      const less = def.smaller(d as never);
      if (less == null) break;
      d = less; shrunk += 1;
      const b = statingGestures(await def.build(ctx, d));
      tried = ctx.client === "phone" && b.needs?.length ? fitLongWords(b) : b;
      gate = gateOf(tried, ctx);
    }
    if (gate.served === "screen") {
      if (shrunk) gateLog.warn?.({ screen: def.id, shrunk, errors: firstErrors(gateOf(made, ctx)) }, "screen too much for the phone: sent smaller, blocks kept");
      return withLiveTopics(tried, ctx.params);
    }
    // Said in the log, with what it broke, so a page that lost its blocks is never a mystery again.
    gateLog.warn?.({ screen: def.id, shrunk, missing: gate.missing, errors: firstErrors(gate) }, "screen too much for the phone: sent without blocks");
    const { blocks: _asked, ...plain } = ctx;
    return withLiveTopics(statingGestures(await def.build(plain, data)), ctx.params);
  }
  return withLiveTopics(made, ctx.params);
}

/** A screen opened inside Xobe's chat (inChat.ts): its own load and its own builder, drawn as a part of Talk's page. */
setStageDrawer(async (ctx, deps, screenId, params) => {
  const def = BOTS_SCREENS.get(screenId);
  if (!def) return null;
  const live = ctx.liveLater ? await ctx.liveLater : ctx.live;
  const at = { ...ctx, screenId, params: params as BotsCtx["params"], live, inChat: true } as BotsCtx;
  delete at.liveLater;
  const data = def.load ? await def.load(at, deps).catch(() => undefined) : undefined;
  return statingGestures(await def.build(at, data));
});

/** How many times a page is made smaller before it goes without its blocks. */
const SHRINKS_MAX = 4;
const firstErrors = (g: ReturnType<typeof gateScreen>): string[] => g.errors.slice(0, 5).map((e) => String(e).slice(0, 200));

/** Where the gate's refusals are written: the server's log when it has handed one over (setGateLog), else the console. */
let gateLog: { warn?: (o: object, m: string) => void } = { warn: (o, m) => { if (process.env.NODE_ENV !== "test") console.warn(m, JSON.stringify(o)); } };
export function setGateLog(log: { warn?: (o: object, m: string) => void }): void { gateLog = log; }

/** Would the server's gate (sdui2/gate.ts) send this page to the phone it was built for, rather than its "open X0 again" screen? */
function gateOf(s: ScreenResponse, ctx: BotsCtx): ReturnType<typeof gateScreen> {
  const blocks = [...(ctx.blocks ?? [])] as Parameters<typeof gateScreen>[1]["blocks"];
  return gateScreen(s, { vocab: 2, blocks, client: ctx.client === "desktop" ? "desktop" : "phone", ...(ctx.platform ? { platform: ctx.platform } : {}) });
}

/** Where a screen's time went, in ms (filled in by buildBotsScreen when asked; never part of the screen). */
export interface BotsTiming { live?: number; load?: number; build?: number; overlapped?: boolean; rerun?: boolean }

/**
 * A screen that sends a gesture says so. The face you can turn (shell/modeHead.ts spun) is a drag and a tap as data, sent only to
 * a phone that has the gesture and motion blocks, in the head of Talk and of Xode's pages alike; a phone draws a gesture only on a
 * screen whose `needs` name its block, so a screen that has one and says nothing is stated here, once, for all of them.
 */
function statingGestures(s: ScreenResponse): ScreenResponse {
  if (s.needs?.includes("gesture")) return s;
  const queue: unknown[] = [s.root];
  for (let seen = 0; queue.length > 0 && seen < 4000; seen++) {
    const n = queue.shift() as { gestures?: unknown; children?: unknown } | null | undefined;
    if (!n || typeof n !== "object") continue;
    if (Array.isArray(n.gestures) && n.gestures.length) {
      // A page may already say what it needs (the tab bar's moving icons say `motion`, kit.ts phonePage): keep that, and add
      // what the gesture needs, rather than taking a stated list as the whole story.
      const v = vocab2(s);
      return { ...v, needs: [...new Set([...(s.needs ?? []), ...(v.needs ?? [])])] };
    }
    if (Array.isArray(n.children)) queue.push(...n.children);
  }
  return s;
}

/** The topics a screen listens to (live/topics.ts), joined with any its own page() named: a change to one reloads it. */
function withLiveTopics(s: ScreenResponse, params: Record<string, unknown>): ScreenResponse {
  const topics = joinTopics(topicsForScreen(s.screenId, params), s.liveTopics);
  return topics.length ? { ...s, liveTopics: topics } : s;
}
