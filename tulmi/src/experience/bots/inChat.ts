/**
 * EVERYTHING HAPPENS IN THE CHAT (docs/talk-door.md section 3d). What is pressed in Xobe's thread shows at once that it was pressed, goes
 * on under the answer it came with, and never opens another page.
 *
 *   stays(tree, o)        a turn as it was drawn, with every way out of the chat turned into a step inside it: a screen that can be drawn
 *                         here opens under the turn, a bot's own page becomes the question that page answers, asked here
 *   once(tree, o)         every button that sends something, pressed once: it says so at the press, and a second press does nothing
 *   stageNode(ctx, s, o)  what is open under a turn: the screen's own body in a card, with a way back and a way to close it
 *   drawStage(...)        that screen, built by the same builder its own page has (kit.ts page, ctx.inChat)
 *
 * THE PRESS IS SHOWN BY THE PHONE, NOT THE SERVER. A press writes what was pressed into the page's state before anything is sent, and the
 * turn draws from that: so the first thing seen is never a wait. What was pressed is written with the MARK of the page it was pressed on (what
 * the thread looked like then). When the page comes again with the work on it, its mark is another, and the pressed look is over by itself.
 *
 * What is open is kept by the server (botsBots/talkStage.ts), so the quiet reload that brings a message brings this too, with the thread,
 * the box and the scroll as they were. A step's own state starts when the step is first seen (`stageOn`), once for each opening.
 */
import { createHash } from "node:crypto";
import type { ActionRef, ActionSpec, Condition, Node, ScreenResponse } from "../../../../shared/types/sdui.js";
import { talkStages } from "../../botsBots/talkStage.js";
import { topicsForScreen, joinTopics } from "../../live/topics.js";
import { type BotsCtx, C, box, call, col, grow, icon, labelled, row, SCREENS, seq, statusMark, text, when } from "./kit.js";
import type { BotsDeps } from "./live.js";

/** What was pressed and is on its way: "<what>@<the page's mark>". */
export const GO = "stageGo";
/** The mark of the page on show, which the server writes on every draw. */
export const MARK = "talkMark";
/** The opening whose state has been started. */
const ON = "stageOn";
/** The page holds still while a step opens under the newest turn, then shows it from its top (the phone's Screen `holdEndWhile`). */
export const HOLD = "stageHold";
export const STAGE_PATH = "/v1/botsapp/talk/stage";

/**
 * THE SCREENS THAT OPEN IN THE CHAT. Each is a thing to finish, not a place to browse: a lesson, a calendar to link, an order, a sign-in.
 * Left out on purpose: editing by hand (a whole screen to draw on: cinemaEdit with `hand`) and the settings. A bot's own page is never
 * opened: what it holds is asked for here (askedFor).
 */
const S = SCREENS;
const IN_CHAT: ReadonlySet<string> = new Set([
  S.lingoSet, S.lingoWhy, S.lingoAdd, S.lingoDone,
  S.planCapture, S.planCaptureItem, S.planLink, S.meetMeeting,
  S.cinemaSubs, S.cinemaDub, S.cinemaWatch, S.cinemaScene, S.cinemaEdit, S.cinemaRecipe, S.media, S.design,
  S.oracleReel, S.travel, S.siteAct, S.siteOrder, S.sitePanel, S.appConnect, S.approve, S.make, S.job, S.codeJob, S.done, S.failed,
  S.mailBrief, S.mailDns, S.note, S.share, S.report, S.codeStart, S.newProject, S.apps, S.sites,
]);
/** A bot's page with one thing to do on it: that alone is drawn here (Chamen's birth details, the mail bot's set-up, a bot just made). */
const cardOn = (screen: string, p: Params): boolean =>
  (screen === S.chat && p.slug === "oracle" && (p.edit === "1" || p.add === "1")) || (screen === S.bot && ((p.slug === "mail" && (p.add === "1" || p.setup === "1")) || p.made === "1"));
/** A step of one of those screens that is a page after all: the editor by hand, and the list of projects (a bot's own page, with its own box to type in). */
const whole = (screen: string, p: Params): boolean => (screen === S.cinemaEdit && p.hand === "1") || (screen === S.codeStart && p.step === "home");
export const opensHere = (screen: string, p: Params = {}): boolean => (IN_CHAT.has(screen) && !whole(screen, p)) || cardOn(screen, p);

type Params = Record<string, unknown>;
type Nav = { kind: "navigate"; screenId: string; params?: Params; replace?: boolean };

/** A bot's page, as the question it answers: asked here, of that bot. Null for a screen that is not one. */
function askedFor(screen: string, p: Params): { words: string; bot?: string } | null {
  if (screen === S.ask) return typeof p.message === "string" && p.message ? { words: p.message, ...(typeof p.bot === "string" ? { bot: p.bot } : {}) } : null;
  if (screen === S.plan) return { words: "What's on my plan this week?", bot: "plan" };
  if (screen !== S.bot && screen !== S.chat) return null;
  const slug = typeof p.slug === "string" ? p.slug : "";
  if (slug === "cinema") return { words: "Show me what I've made", bot: slug };
  if (slug === "mail") return p.part === "meetings" ? { words: "Which meetings do I have coming up?", bot: "mail" } : { words: "What's new in my mail?", bot: "mail" };
  return slug ? { words: "Show me what you have now", bot: slug } : null;
}

// ===================================================================== a press

/** How long a page that was told of nothing waits before it asks by itself (talkDoor.ts LAND_FALLBACK_MS). */
const LATE_MS = 4000;
const setState = (path: string, value: unknown): ActionSpec => ({ kind: "setState", path, value });
const went = (key: string, mark: string): Condition => ({ eq: [GO, `${key}@${mark}`] });
const short = (v: unknown): string => createHash("sha256").update(JSON.stringify(v) ?? "").digest("base64url").slice(0, 10);

/** What the thread looks like, in a few letters: another once anything pressed on it has been done. */
export const markOf = (v: unknown): string => short(v);

/** One press: shown at once, sent once, and let go of by itself if it fails or if nothing comes of it. */
export function press(key: string, mark: string, act: { path: string; body: Record<string, unknown>; fail?: string; /** It opens under the newest turn. */ hold?: boolean; /** Once it is begun: a box it was typed in is emptied then, so a refusal leaves the words there. */ begun?: ActionSpec }): ActionSpec {
  const off = seq(setState(GO, ""), ...(act.hold ? [setState(HOLD, false)] : []));
  return {
    kind: "condition", if: { not: went(key, mark) },
    then: seq(
      setState(GO, `${key}@${mark}`), ...(act.hold ? [setState(HOLD, true)] : []),
      call("POST", act.path, act.body, {
        ok: seq(act.begun, { kind: "delay", ms: LATE_MS }, { kind: "condition", if: { eq: [MARK, mark] }, then: seq(off, { kind: "refresh" }) }),
        fail: seq(off, {
          kind: "condition", if: { truthy: "lastError.message" }, then: { kind: "toast", message: "$state.lastError.message", tone: "error" },
          else: { kind: "toast", message: act.fail ?? "That didn't start. Try again.", tone: "error" },
        }),
      }),
    ),
  } as ActionSpec;
}
/** While it is on its way: `going` in place of `still`. */
export const pressed = (key: string, mark: string, still: Node[], going: Node[]): Node[] =>
  [...still.map((n) => when({ not: went(key, mark) }, n)), ...going.map((n) => when(went(key, mark), n))];

/** "Opening…", with the mark that moves. */
export const workingLine = (words: string, color: string = C.ink): Node =>
  row([statusMark("working", { color }), text(words, { size: 15, weight: 500, lineHeight: 20, style: { flexShrink: 1 } })], { gap: 10, alignItems: "center" });

// ===================================================================== nothing leaves the chat

export interface StayOpts {
  turn: string;
  mark: string;
  /** The newest turn of the thread. */
  newest?: boolean;
  /** Inside what is open already (stageNode): back and close are steps there. */
  inside?: boolean;
  /** Says words here, as if typed, to that bot where one is named. Null: nothing can be said just now (then a bot's page is no button at all). */
  say?: (words: string, bot?: string) => ActionRef;
  /** The chat's own state (talkDoor.ts TALK_STATE): a step never starts one of these, or what is typed and not sent would go with it. */
  keeps?: Readonly<Record<string, unknown>>;
}

const openStep = (o: StayOpts, screen: string, params: Params, instead: boolean): ActionSpec =>
  press(o.turn, o.mark, { path: STAGE_PATH, body: { turn: o.turn, screen, params, ...(instead ? { instead: true } : {}) }, fail: "Couldn't open that. Try again.", hold: !!o.newest && !o.inside });
const step = (o: StayOpts, body: Record<string, unknown>): ActionSpec => press(o.turn, o.mark, { path: STAGE_PATH, body: { turn: o.turn, ...body } });

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** One way out, as its step in the chat; the action itself where it is not one (a link to another app, a screen left out on purpose). */
function stayed(a: Record<string, unknown>, o: StayOpts): Record<string, unknown> {
  if (a.kind === "navigate" && typeof a.screenId === "string") {
    const nav = a as unknown as Nav, p = nav.params ?? {};
    if (opensHere(nav.screenId, p)) return openStep(o, nav.screenId, p, nav.replace === true) as never;
    const asked = askedFor(nav.screenId, p);
    // Inside a step, the way to a bot's page is the way out of it: it is over.
    if (o.inside && (asked || BOT_PAGES.has(nav.screenId))) return step(o, { close: true }) as never;
    if (asked && o.say) return o.say(asked.words, asked.bot) as never;
    // "Change", with nothing to ask again: they are already where it is said.
    if (nav.screenId === S.ask && !o.inside) return { kind: "toast", message: "Tell me here what to change." };
    return a;
  }
  if (!o.inside) return a;
  if (a.kind === "switchTab") return step(o, { close: true }) as never;
  if (a.kind === "navigateBack" || a.kind === "dismiss") return step(o, { back: true }) as never;
  if (a.kind === "refresh") return step(o, { again: true }) as never;
  return a;
}
/** Pages that are a bot's own, by another name: their list, their shelf. */
const BOT_PAGES: ReadonlySet<string> = new Set([S.lingo, S.plan, S.home, S.talk, S.cinemaFilm, S.sitePortrait, S.bot, S.chat, S.start, S.code, S.codeStart, S.ask, S.routines, S.notes]);

export function stays<T>(tree: T, o: StayOpts): T {
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (!isObj(v)) return v;
    if (typeof v.kind === "string") { const s = stayed(v, o); if (s !== v) return s; }
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) out[k] = walk(x);
    return out;
  };
  return walk(tree) as T;
}

// ===================================================================== pressed once

/** What is sent as words has its own look while it is out (askMoment.ts): the thread's door. */
const DOOR = "/v1/botsapp/talk";
const isWrite = (a: Record<string, unknown>): boolean => a.kind === "callEndpoint" && a.method !== "GET" && a.path !== STAGE_PATH && a.path !== DOOR;
/** Whether an action sends something (a write to us), anywhere in it. */
function sends(a: unknown): boolean {
  if (Array.isArray(a)) return a.some(sends);
  return isObj(a) && (isWrite(a) || Object.values(a).some(sends));
}
/**
 * The same action, saying it was pressed just before it sends (an action that only says "pick one first" is no press). A write that failed
 * gives the button back; one that went through keeps it until the page comes again, or for a moment.
 */
function marked(a: unknown, key: string, mark: string): unknown {
  if (Array.isArray(a)) return a.map((x) => marked(x, key, mark));
  if (!isObj(a)) return a;
  if (isWrite(a)) {
    const off = setState(GO, "");
    return seq(setState(GO, `${key}@${mark}`), {
      ...a, onError: seq(off, a.onError as ActionRef | undefined),
      onSuccess: seq(a.onSuccess as ActionRef | undefined, { kind: "delay", ms: LATE_MS }, { kind: "condition", if: went(key, mark), then: off }),
    } as unknown as ActionSpec);
  }
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(a)) out[k] = marked(x, key, mark);
  return out;
}
/** The same button, pressed: dimmed, its words "One moment…", and nothing to press. */
function spent(n: Node): Node {
  // Its words, and only those: a glyph beside them stays.
  const words = (x: Node): Node => (x.type === "Text" ? { ...x, props: { ...(x.props ?? {}), content: "One moment…" } } : x.children ? { ...x, children: x.children.map(words) } : x);
  const { on: _on, ...rest } = n;
  const button = typeof (n.style as { height?: unknown } | undefined)?.height === "number";
  return { ...(button ? words(rest as Node) : (rest as Node)), style: { ...(n.style as object), opacity: 0.45 } } as Node;
}

export function once(nodes: Node[], o: { turn: string; mark: string }): Node[] {
  let i = 0;
  const walk = (n: Node): Node[] => {
    const act = n.on?.onPress;
    // A node that is already shown only sometimes keeps its own rule; so does one that decides its own pressed look.
    if (act && typeof act === "object" && sends(act) && !JSON.stringify(act).includes(`"${GO}"`)) {
      const key = `${o.turn}:${i++}`;
      const first: Node = { ...n, on: { ...n.on, onPress: { kind: "condition", if: { not: went(key, o.mark) }, then: marked(act, key, o.mark) } as ActionSpec } };
      const only = (c: Condition): Condition => (n.visibleIf ? { all: [n.visibleIf as Condition, c] } : c);
      return [when(only({ not: went(key, o.mark) }), first), when(only(went(key, o.mark)), spent(n))];
    }
    return [n.children?.length ? { ...n, children: n.children.flatMap(walk) } : n];
  };
  return nodes.flatMap(walk);
}

// ===================================================================== what is open under a turn

/** A step, drawn: its screen's body, and what the chat has to start and listen to for it. */
export interface DrawnStage { turn: string; n: number; screen: string; title: string; root: Node; state: Record<string, unknown>; actions?: Record<string, ActionSpec>; live: string[]; needs?: string[]; deeper: boolean }

type Drawer = (ctx: BotsCtx, deps: BotsDeps, screen: string, params: Params) => Promise<ScreenResponse | null>;
let drawer: Drawer | null = null;
/** index.ts, which knows every screen, says how one is built. */
export function setStageDrawer(d: Drawer): void { drawer = d; }

/** What is open for this person, built; null when nothing is, or when it could not be. */
export async function drawStage(ctx: BotsCtx, deps: BotsDeps): Promise<DrawnStage | null> {
  const s = ctx.user?.id ? talkStages().at(ctx.user.id) : null;
  if (!s || !drawer) return null;
  const kept = (s.made as Partial<Record<string, DrawnStage>> | undefined)?.[ctx.client];
  if (kept) return kept;
  const r = await drawer(ctx, deps, s.screen, s.params).catch(() => null);
  if (!r?.root) return null;
  const live = joinTopics(topicsForScreen(s.screen, s.params), r.liveTopics);
  const drawn: DrawnStage = {
    turn: s.turn, n: s.n, screen: s.screen, title: r.title ?? "", root: r.root, state: r.state ?? {}, live, deeper: s.before.length > 0,
    ...(r.actions ? { actions: r.actions } : {}), ...(r.needs?.length ? { needs: r.needs } : {}),
  };
  // NOT READ AGAIN UNDER THEM. The thread is drawn again for any news in the app, and a step that listens to nothing (a lesson, a site being
  // worked on, an order) would be another one each time: it is the one they opened until they go on from it.
  // One that could not be read says to pull and try again, and then it is read again.
  if (!live.length && !/\bpull (?:down )?to try again/i.test(JSON.stringify(r.root))) talkStages().keep(ctx.user!.id, s.n, { ...(s.made as object | undefined), [ctx.client]: drawn });
  return drawn;
}

/** A lesson has its own pace: an answer, its mark, the next one. */
const OWN_PACE: ReadonlySet<string> = new Set([S.lingoSet]);

export function stageNode(s: DrawnStage, o: StayOpts): Node {
  const inside: StayOpts = { ...o, inside: true };
  const key = (name: "back" | "close", label: string, body: Record<string, unknown>): Node =>
    labelled(box([icon(name, { size: 18, color: C.meta })], { width: 36, height: 36, alignItems: "center", justifyContent: "center", flexShrink: 0 }, step(inside, body)), label);
  return col([
    row([
      ...(s.deeper ? [key("back", "Back", { back: true })] : []),
      text(s.title, { size: 15, weight: 600, lineHeight: 20, lines: 1, style: { flexShrink: 1 } }),
      grow(),
      key("close", "Close", { close: true }),
    ], { gap: 6, minHeight: 36 }),
    when(went(o.turn, o.mark), workingLine("One moment…")),
    // Its own state, started as it is first seen, and its body after: a step opened again starts again, and news that draws the thread
    // afresh leaves the one they are in the middle of alone.
    { type: "Stack", id: `stage-on-${s.n}`, style: { height: 0 }, on: { onAppear: {
      kind: "condition", if: { neq: [ON, s.n] },
      then: seq(...Object.entries(s.state).filter(([k]) => !(k in (o.keeps ?? {}))).map(([k, v]) => setState(k, v)), setState(ON, s.n), setState(HOLD, false)),
    } as ActionSpec } } as Node,
    when({ eq: [ON, s.n] }, { ...stays(OWN_PACE.has(s.screen) ? s.root : once([s.root], { turn: `${o.turn}:s`, mark: o.mark })[0]!, inside), id: `stage-${s.n}` }),
  ], { gap: 12, padding: 14, borderRadius: 20, borderWidth: 1, borderColor: C.line, backgroundColor: C.paper });
}
