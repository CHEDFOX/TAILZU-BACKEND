/**
 * THE SERVER'S WAY ONTO SOMEONE'S SCREEN, FOR ANY APP THAT HAS SURFACES (desktop 0.4.1443 and later). No release.
 *
 * A desktop app only does what its build knows: a new kind of event in Ask's stream is dropped by an app built before it.
 * But every app since 0.4.1443 runs SURFACES (routes/surfaces.ts): pages of the server's UI bundle, in windows of their
 * own, that can draw, play sound, ask this server for data, and pass a note to Ask's card or the pill. One of them, the
 * RELAY (desktop src/surfaces/relay/), is the server's messenger: it waits here (POST /v1/surface/relay/next, held up to
 * RELAY_WAIT_MS) for anything addressed to this person, and hands each message to the page it is for:
 *
 *   { to: "guide", data }            Ask's card page (its note handler): "don't speak", "bigger", open the card
 *   { to: "pill", data }             the pill's page
 *   { to: "surface:<name>", data }   another surface: the board's lesson, and whatever comes next
 *   { to: "relay", data }            the relay itself
 *
 * So a new thing on the screen, from the server, is: a page in the bundle, its name in desktop.surfaces, and
 * relay.send(user, …) here. Nothing in the app changes.
 *
 * PRESENCE. Each surface says it is running (its "hello", and the relay on every wait), and the server treats what is
 * running on someone's computer like what their app says it can do (capsFor): an app with the relay and the board takes
 * lessons, commands and Ask's own voice through them; an app whose own build does it is sent them in the stream as before.
 *
 * ONE COMPUTER IS NOT ANOTHER. A person may be signed in on several, each with its own relay waiting here. Everything below is by computer: the
 * sign-in its token names (auth/signIn.ts), "" where a token names none. A message goes to the one it is for (`pc`); without one, to every
 * computer of theirs that is listening. (They shared one box once: whichever asked first took what was meant for the other.)
 *
 * Held in this process (the server is one process: docker-compose). A restart forgets the queue, which holds only what
 * is for the next few seconds, and the presence, which the surfaces say again within RELAY_WAIT_MS.
 */
import { signInOf } from "../auth/signIn.js";
import type { AuthedUser } from "../auth/supabase.js";
import { registerSurface, unregisterSurface } from "../routes/surfaces.js";
import type { AskVoiceResult } from "../routes/ask/voice.js";
import type { AgentEvent } from "../../../shared/types/api.js";

export interface RelayMessage { to: string; data: unknown }

/** How long the relay's wait is held open: it asks again at once when it ends. */
export const RELAY_WAIT_MS = 20_000;
/** A surface not heard from in this long is taken as not running. */
const PRESENT_MS = 3 * 60_000;
/** A computer that is on asks again as soon as a wait ends: three waits with no word, and it is asleep, off, or off the network. */
export const ON_MS = 3 * RELAY_WAIT_MS;
/** Never more than this many messages waiting for one person: the oldest go first. */
const BOX_MAX = 64;
/** A message nobody fetched in this long is not worth delivering. */
const STALE_MS = 2 * 60_000;
/** The sentences remembered with their feelings, a person, for the relay's voice (spokenFor). */
const SPOKEN_MAX = 40;

const TO_RE = /^(?:guide|pill|relay|surface:[a-z][a-z0-9-]{0,31})$/;

/** The computer a request comes from: its sign-in, or "". */
export function computerOf(user: object): string {
  const token = (user as { token?: unknown }).token;
  return typeof token === "string" ? signInOf(token)?.id ?? "" : "";
}

export function makeRelay(now: () => number = Date.now) {
  /** Person, computer, surface: when it was last heard from. */
  const seen = new Map<string, Map<string, Map<string, number>>>();
  const boxes = new Map<string, { msgs: Array<RelayMessage & { at: number }>; waiters: Set<() => void> }>();
  const spoken = new Map<string, Array<{ shown: string; spoken: string }>>();
  const key = (user: string, pc: string): string => `${user} ${pc}`;

  const box = (user: string, pc: string) => {
    let b = boxes.get(key(user, pc));
    if (!b) { b = { msgs: [], waiters: new Set() }; boxes.set(key(user, pc), b); }
    return b;
  };
  const heard = (user: string, pc: string, surface: string, within: number): boolean => {
    const at = seen.get(user)?.get(pc)?.get(surface);
    return at !== undefined && now() - at < within;
  };
  const pcs = (user: string): string[] => [...(seen.get(user)?.keys() ?? [])];
  /** A sign-in that is over is never heard from again: what was held for it goes, or each one ever made would stay. */
  const forget = (user: string): void => {
    for (const [pc, m] of seen.get(user) ?? []) {
      const b = boxes.get(key(user, pc));
      if ([...m.values()].some((at) => now() - at < PRESENT_MS) || b?.waiters.size) continue;
      seen.get(user)!.delete(pc); boxes.delete(key(user, pc)); spoken.delete(key(user, pc));
    }
  };

  return {
    /** A surface on this computer of theirs is running. */
    present(user: string, surface: string, pc = ""): void {
      let m = seen.get(user);
      if (!m) { m = new Map(); seen.set(user, m); }
      let p = m.get(pc);
      if (!p) { forget(user); p = new Map(); m.set(pc, p); }
      p.set(surface, now());
    },
    /** Whether that surface has been heard from lately: on that computer, or, with none named, on any of theirs. */
    has(user: string, surface: string, pc?: string): boolean {
      return (pc === undefined ? pcs(user) : [pc]).some((x) => heard(user, x, surface, PRESENT_MS));
    },
    /** That computer is on, and can be sent a job this moment. */
    on(user: string, pc: string): boolean {
      return heard(user, pc, "relay", ON_MS) && heard(user, pc, "tasks", PRESENT_MS);
    },
    /** A message for one of this person's pages. Dropped where nothing of theirs is listening, or `to` is not a page. */
    send(user: string, to: string, data: unknown, pc?: string): boolean {
      if (!TO_RE.test(to)) return false;
      const there = (pc === undefined ? pcs(user) : [pc]).filter((x) => heard(user, x, "relay", PRESENT_MS));
      for (const x of there) {
        const b = box(user, x);
        b.msgs.push({ to, data, at: now() });
        while (b.msgs.length > BOX_MAX) b.msgs.shift();
        for (const w of b.waiters) w();
      }
      return there.length > 0;
    },
    /** What is waiting for this computer, at once; or the first of what comes within `waitMs`; or nothing. */
    async next(user: string, waitMs = RELAY_WAIT_MS, pc = ""): Promise<RelayMessage[]> {
      this.present(user, "relay", pc);
      const b = box(user, pc);
      const take = () => {
        const fresh = b.msgs.filter((m) => now() - m.at < STALE_MS).map(({ to, data }) => ({ to, data }));
        b.msgs.length = 0;
        return fresh;
      };
      if (b.msgs.length) return take();
      if (waitMs <= 0) return [];
      await new Promise<void>((resolve) => {
        const done = () => { clearTimeout(t); b.waiters.delete(done); resolve(); };
        const t = setTimeout(done, waitMs);
        (t as { unref?: () => void }).unref?.();
        b.waiters.add(done);
      });
      return take();
    },
    /** A sentence as the card shows it, and as it is to be heard: for the relay's voice, which is handed only the first. */
    remember(user: string, shownText: string, spokenText: string, pc = ""): void {
      let l = spoken.get(key(user, pc));
      if (!l) { l = []; spoken.set(key(user, pc), l); }
      l.push({ shown: shownText, spoken: spokenText });
      while (l.length > SPOKEN_MAX) l.shift();
    },
    /** The sentence with its feelings, for words the card was given; the words themselves when none was kept. */
    spokenFor(user: string, shownText: string, pc = ""): string {
      const l = spoken.get(key(user, pc)) ?? [];
      for (let i = l.length - 1; i >= 0; i--) if (l[i]!.shown === shownText) return l[i]!.spoken;
      return shownText;
    },
  };
}
export type Relay = ReturnType<typeof makeRelay>;

let shared: Relay | null = null;
/** The process's relay. */
export function relay(): Relay { return shared ?? (shared = makeRelay()); }

/**
 * What this computer of someone's can do through its surfaces, as the capabilities an app would declare itself:
 *   UiEvents   the relay carries "don't speak", "bigger", "open the card" to Ask's card
 *   UiBoard    the board surface draws a lesson
 *   VoiceTags  the relay plays Ask's own voice, feelings and all, for the card
 */
export function surfaceCaps(r: Relay, user: string, pc = ""): string[] {
  if (!r.has(user, "relay", pc)) return [];
  return ["UiEvents", "VoiceTags", ...(r.has(user, "board", pc) ? ["UiBoard"] : [])];
}

/**
 * WHICH OF A STEP'S EVENTS GO BY THE SURFACES (the agent route's sink, EventSink divert). `native`: what the app said it can
 * do itself. A lesson's board goes to the board surface unless the app draws boards; a command for Ask's card to its page
 * through the relay unless the app takes ui events; a sentence's feelings are kept for the relay's voice unless the app
 * plays them itself (the sentence still goes into the stream, words alone, as ever).
 */
export function relayDivert(r: Relay, user: string, native: ReadonlySet<string>, pc = ""): (e: AgentEvent) => boolean {
  return (e) => {
    if (e.t === "say" && e.spoken && !native.has("VoiceTags")) r.remember(user, e.text, e.spoken, pc);
    if (e.t !== "ui") return false;
    if (e.act === "board" && !native.has("UiBoard")) { r.send(user, "surface:board", e.data ?? {}, pc); return true; }
    if (e.act !== "board" && !native.has("UiEvents")) { r.send(user, "guide", { ui: { act: e.act, data: e.data ?? {} } }, pc); return true; }
    return false;
  };
}

/**
 * The surfaces' side here: the relay's wait and its voice, and the board's hello. `say` is Ask's voice (routes/ask/voice.ts
 * makeAskVoice), in opus: small enough for a surface's answer (256 KB) at a sentence's length.
 */
export function registerRelaySurfaces(r: Relay, say: (user: AuthedUser, text: string, format: "opus") => Promise<AskVoiceResult>): () => void {
  // A server made again in the same process (the tests make several) takes these over: they are this file's own.
  unregisterSurface("relay"); unregisterSurface("board");
  registerSurface("relay", async ({ user, path, body }) => {
    const u = user as unknown as AuthedUser, pc = computerOf(u);
    if (path === "hello") { r.present(u.id, "relay", pc); return { ok: true, waitMs: RELAY_WAIT_MS }; }
    if (path === "next") return { messages: await r.next(u.id, RELAY_WAIT_MS, pc) };
    if (path === "voice") {
      const shown = String((body as { text?: unknown } | null)?.text ?? "").trim().slice(0, 400);
      if (!shown) return { ok: false, code: "bad_request" };
      const out = await say(u, r.spokenFor(u.id, shown, pc), "opus");
      if ("status" in out) return { ok: false, code: out.code };
      return { ok: true, mime: out.contentType, audio: out.audio.toString("base64") };
    }
    return { ok: false, code: "not_found" };
  });
  registerSurface("board", ({ user, path }) => {
    if (path === "hello") { r.present(user.id, "board", computerOf(user)); return { ok: true }; }
    return { ok: false, code: "not_found" };
  });
  return () => { unregisterSurface("relay"); unregisterSurface("board"); };
}
