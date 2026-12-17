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
 * Held in this process (the server is one process: docker-compose). A restart forgets the queue, which holds only what
 * is for the next few seconds, and the presence, which the surfaces say again within RELAY_WAIT_MS.
 */
import type { AuthedUser } from "../auth/supabase.js";
import { registerSurface, unregisterSurface } from "../routes/surfaces.js";
import type { AskVoiceResult } from "../routes/ask/voice.js";
import type { AgentEvent } from "../../../shared/types/api.js";

export interface RelayMessage { to: string; data: unknown }

/** How long the relay's wait is held open: it asks again at once when it ends. */
export const RELAY_WAIT_MS = 20_000;
/** A surface not heard from in this long is taken as not running. */
const PRESENT_MS = 3 * 60_000;
/** Never more than this many messages waiting for one person: the oldest go first. */
const BOX_MAX = 64;
/** A message nobody fetched in this long is not worth delivering. */
const STALE_MS = 2 * 60_000;
/** The sentences remembered with their feelings, a person, for the relay's voice (spokenFor). */
const SPOKEN_MAX = 40;

const TO_RE = /^(?:guide|pill|relay|surface:[a-z][a-z0-9-]{0,31})$/;

export function makeRelay(now: () => number = Date.now) {
  const seen = new Map<string, Map<string, number>>();
  const boxes = new Map<string, { msgs: Array<RelayMessage & { at: number }>; waiters: Set<() => void> }>();
  const spoken = new Map<string, Array<{ shown: string; spoken: string }>>();

  const box = (user: string) => {
    let b = boxes.get(user);
    if (!b) { b = { msgs: [], waiters: new Set() }; boxes.set(user, b); }
    return b;
  };

  return {
    /** A surface on this person's computer is running. */
    present(user: string, surface: string): void {
      let m = seen.get(user);
      if (!m) { m = new Map(); seen.set(user, m); }
      m.set(surface, now());
    },
    /** Whether that surface has been heard from lately. */
    has(user: string, surface: string): boolean {
      const at = seen.get(user)?.get(surface);
      return at !== undefined && now() - at < PRESENT_MS;
    },
    /** A message for one of this person's pages. Dropped when nothing of theirs is listening, or `to` is not a page. */
    send(user: string, to: string, data: unknown): boolean {
      if (!TO_RE.test(to) || !this.has(user, "relay")) return false;
      const b = box(user);
      b.msgs.push({ to, data, at: now() });
      while (b.msgs.length > BOX_MAX) b.msgs.shift();
      for (const w of b.waiters) w();
      return true;
    },
    /** What is waiting for this person, at once; or the first of what comes within `waitMs`; or nothing. */
    async next(user: string, waitMs = RELAY_WAIT_MS): Promise<RelayMessage[]> {
      this.present(user, "relay");
      const b = box(user);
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
    remember(user: string, shownText: string, spokenText: string): void {
      let l = spoken.get(user);
      if (!l) { l = []; spoken.set(user, l); }
      l.push({ shown: shownText, spoken: spokenText });
      while (l.length > SPOKEN_MAX) l.shift();
    },
    /** The sentence with its feelings, for words the card was given; the words themselves when none was kept. */
    spokenFor(user: string, shownText: string): string {
      const l = spoken.get(user) ?? [];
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
 * What someone's computer can do through its surfaces, as the capabilities an app would declare itself:
 *   UiEvents   the relay carries "don't speak", "bigger", "open the card" to Ask's card
 *   UiBoard    the board surface draws a lesson
 *   VoiceTags  the relay plays Ask's own voice, feelings and all, for the card
 */
export function surfaceCaps(r: Relay, user: string): string[] {
  if (!r.has(user, "relay")) return [];
  return ["UiEvents", "VoiceTags", ...(r.has(user, "board") ? ["UiBoard"] : [])];
}

/**
 * WHICH OF A STEP'S EVENTS GO BY THE SURFACES (the agent route's sink, EventSink divert). `native`: what the app said it can
 * do itself. A lesson's board goes to the board surface unless the app draws boards; a command for Ask's card to its page
 * through the relay unless the app takes ui events; a sentence's feelings are kept for the relay's voice unless the app
 * plays them itself (the sentence still goes into the stream, words alone, as ever).
 */
export function relayDivert(r: Relay, user: string, native: ReadonlySet<string>): (e: AgentEvent) => boolean {
  return (e) => {
    if (e.t === "say" && e.spoken && !native.has("VoiceTags")) r.remember(user, e.text, e.spoken);
    if (e.t !== "ui") return false;
    if (e.act === "board" && !native.has("UiBoard")) { r.send(user, "surface:board", e.data ?? {}); return true; }
    if (e.act !== "board" && !native.has("UiEvents")) { r.send(user, "guide", { ui: { act: e.act, data: e.data ?? {} } }); return true; }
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
    const u = user as unknown as AuthedUser;
    if (path === "hello") { r.present(u.id, "relay"); return { ok: true, waitMs: RELAY_WAIT_MS }; }
    if (path === "next") return { messages: await r.next(u.id) };
    if (path === "voice") {
      const shown = String((body as { text?: unknown } | null)?.text ?? "").trim().slice(0, 400);
      if (!shown) return { ok: false, code: "bad_request" };
      const out = await say(u, r.spokenFor(u.id, shown), "opus");
      if ("status" in out) return { ok: false, code: out.code };
      return { ok: true, mime: out.contentType, audio: out.audio.toString("base64") };
    }
    return { ok: false, code: "not_found" };
  });
  registerSurface("board", ({ user, path }) => {
    if (path === "hello") { r.present((user as { id: string }).id, "board"); return { ok: true }; }
    return { ok: false, code: "not_found" };
  });
  return () => { unregisterSurface("relay"); unregisterSurface("board"); };
}
